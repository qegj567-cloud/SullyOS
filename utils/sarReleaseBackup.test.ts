import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { restoreSARLocalBackup } from './vrWorld/sarBackup';
import { panelOrder, savePanelOrder, loadChatInputPreferences, saveChatInputPreferences, CHAT_INPUT_PREFERENCES_KEY, DEFAULT_CHAT_INPUT_PREFERENCES } from './chatInputPreferences';
import { assembleV2Backup, writeV2Backup } from '../test/fixtures/legacyBackupWriter';
import { collectSARLocalBackup } from '../test/fixtures/legacySarBackup';

beforeEach(() => localStorage.clear());
describe('SAR / 私聊偏好备份兼容', () => {
    it('完整还原已关闭的开关、配色和引导记录，不把 false 当成没保存', () => {
        localStorage.setItem('vr_fishing_simple_mode', 'false');
        localStorage.setItem('vr_sar_session_theme_v1', 'light');
        localStorage.setItem('sar-garden-guide-v1', 'done');
        const backup = collectSARLocalBackup();
        localStorage.clear();
        restoreSARLocalBackup(JSON.parse(JSON.stringify(backup)), { replaceMissing: true });
        expect(collectSARLocalBackup()).toEqual(backup);
    });
    it('旧主历史清理 SAR 偏好；仅媒体/局部备份不清理', () => {
        localStorage.setItem('vr_fishing_simple_mode', 'true');
        restoreSARLocalBackup(undefined, { replaceMissing: false });
        expect(localStorage.getItem('vr_fishing_simple_mode')).toBe('true');
        restoreSARLocalBackup(undefined, { replaceMissing: true });
        expect(localStorage.getItem('vr_fishing_simple_mode')).toBeNull();
    });
    it('备份中的未知键与非法值不能写入其他配置', () => {
        restoreSARLocalBackup({ version: 1, preferences: { os_api_config: 'poison', vr_sar_session_theme_v1: 'poison', vr_fishing_simple_mode: 'true' } }, { replaceMissing: true });
        expect(localStorage.getItem('os_api_config')).toBeNull();
        expect(localStorage.getItem('vr_sar_session_theme_v1')).toBeNull();
        expect(localStorage.getItem('vr_fishing_simple_mode')).toBe('true');
    });
    it('聊天偏好保留明确布尔值，旧字段缺省按用户指定默认值，忽略未知内容', () => {
        const prefs = { ...DEFAULT_CHAT_INPUT_PREFERENCES, sendButtonGenerates: true, enterToSend: false, autoReply: true, emojiSuggestions: true, voiceInMenuOnly: true };
        saveChatInputPreferences(prefs);
        expect(loadChatInputPreferences()).toEqual(prefs);
        saveChatInputPreferences({ enterToSend: false, private: 'poison', autoReply: 'true' } as any);
        expect(loadChatInputPreferences()).toEqual({ ...DEFAULT_CHAT_INPUT_PREFERENCES, enterToSend: false });
        expect(localStorage.getItem(CHAT_INPUT_PREFERENCES_KEY)).not.toContain('poison');
    });
    it('切换可用项时保留隐藏按钮位置，群聊独立，恢复时过滤异常编号', () => {
        saveChatInputPreferences({ ...DEFAULT_CHAT_INPUT_PREFERENCES, actionOrders: { private: ['voice','image','voice','__proto__','html','x'] } });
        expect(loadChatInputPreferences().actionOrders).toEqual({private:['voice','image','html']});
        savePanelOrder('private', ['html','image']);
        savePanelOrder('group', ['settings','image']);
        const orders = loadChatInputPreferences().actionOrders;
        expect(orders?.group).toEqual(['settings','image']);
        expect(panelOrder(['image','voice','html','archive'], orders?.private)).toEqual(['voice','html','image','archive']);
    });
    it('从备份 ZIP 还原只在加号菜单显示的私聊语音键', async () => {
        saveChatInputPreferences({ ...DEFAULT_CHAT_INPUT_PREFERENCES, voiceInMenuOnly: true });
        savePanelOrder('private', ['voice','image','settings']);
        const source = new JSZip();
        await writeV2Backup(source, { chatInputPreferences: loadChatInputPreferences() });
        const archive = await JSZip.loadAsync(await source.generateAsync({ type: 'uint8array' }));
        localStorage.clear();
        const manifest = JSON.parse(await archive.file('manifest.json')!.async('string'));
        const restored = await assembleV2Backup(archive, manifest);
        saveChatInputPreferences(restored.chatInputPreferences);
        expect(loadChatInputPreferences().voiceInMenuOnly).toBe(true);
        expect(loadChatInputPreferences().actionOrders?.private).toEqual(['voice','image','settings']);
    });
});


it('导出旧日期商店不刷新货架，也不消耗或重置当天次数', () => {
    const shop = { version:1, credits:0, inventory:{}, purchases:[], market:{ dayKey:'2020-01-01', offerIds:['saved-offer'], rollsRemaining:1 } };
    localStorage.setItem('vr_sar_module_shop_v1', JSON.stringify(shop));
    const before = localStorage.getItem('vr_sar_module_shop_v1');
    expect(collectSARLocalBackup().moduleShop).toEqual(shop);
    expect(collectSARLocalBackup().moduleShop).toEqual(shop);
    expect(localStorage.getItem('vr_sar_module_shop_v1')).toBe(before);
});
