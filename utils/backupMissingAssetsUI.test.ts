// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Settings from '../apps/Settings';
import type { BackupRestorePlan } from './backupRestorePlan';
import { createOSStatusStore, OSStatusContext } from '../context/osStatus';
import { handleLocalBack } from './localBackHandlers';

const context = vi.hoisted(() => ({
    isDataLoaded: true, // 设置页要等数据读完才渲染
    apiConfig: { baseUrl: '', apiKey: '', model: '' }, theme: {}, realtimeConfig: {}, cloudBackupConfig: {}, characters: [], groups: [], userProfile: {},
    apiPresets: [], availableModels: [], sysOperation: { status: 'idle' }, addToast: vi.fn(), showError: vi.fn(), exportSystem: vi.fn(), importSystem: vi.fn(),
}));
const share = vi.hoisted(() => vi.fn());
vi.mock('../context/OSContext', () => ({ useOS: () => context }));
vi.mock('../components/os/Modal', () => ({ MODAL_PRIMARY_BUTTON_CLASS: '', MODAL_DANGER_BUTTON_CLASS: '', MODAL_SECONDARY_BUTTON_CLASS: '', default: () => null }));
vi.mock('../components/settings/VersionInfo', () => ({ default: () => null }));
vi.mock('../components/settings/StorageUsagePanel', () => ({ default: () => null }));
vi.mock('../components/settings/ActiveMsgGlobalSettingsModal', () => ({ default: () => null }));
vi.mock('../components/settings/PushVapidSettingsModal', () => ({ PushVapidSettingsModal: () => null }));
vi.mock('../components/settings/ApiCallLogModal', () => ({ default: () => null }));
vi.mock('./avatarModelBackup', () => ({ getAvatarModelBackupInventory: async () => ({ models: [], totalBytes: 0 }) }));
vi.mock('./shareExport', () => ({ shareOrDownloadBlob: share }));
let host: HTMLDivElement, root: Root;

beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('URL', class extends URL {
        static createObjectURL = () => 'blob:backup';
        static revokeObjectURL = vi.fn();
    });
    share.mockResolvedValue('cancelled');
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const clickButton = async (label: string) => {
    const target = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.trim() === label)!;
    expect(target).toBeTruthy();
    await act(async () => target.click());
};

it('keeps the missing-file warning visible after sharing is cancelled and clears it for the next healthy backup', async () => {
    const file = new Blob(['zip']);
    context.exportSystem.mockImplementation(async (_mode, options) => {
        options.onMissingAssets([{ id: 'img_missing', locations: ['用户「甲」 → 角色「小夏」 → 头像'] }]);
        return file;
    });
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const button = Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes('整合导出 (文字+媒体)'))!;
    await act(async () => button.click());
    await clickButton('继续导出');
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ blob: file }));
    expect(host.textContent).toContain('备份已生成，但有 1 份素材原文件缺失');
    const details = Array.from(host.querySelectorAll('details')).find(node => node.textContent?.includes('img_missing'))!;
    await act(async () => details.querySelector('summary')!.click());
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('用户「甲」 → 角色「小夏」 → 头像');
    context.exportSystem.mockImplementation(async (_mode, options) => { options.onMissingAssets([]); return file; });
    await act(async () => button.click());
    await clickButton('继续导出');
    expect(host.textContent).not.toContain('img_missing');
});

it('offers independent migration explicitly while the original import button keeps normal restore behavior', async () => {
    context.importSystem.mockResolvedValue(undefined);
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const independent = host.querySelector<HTMLInputElement>('input[aria-label="迁入独立用户备份"]')!;
    const picker = vi.spyOn(independent, 'click');
    await act(async () => Array.from(host.querySelectorAll('button')).find(node => node.textContent?.includes('从其他网址 / App 迁入独立用户'))!.click());
    expect(picker).toHaveBeenCalledOnce();
    const file = new File(['{}'], 'backup.json');
    Object.defineProperty(independent, 'files', { value: [file], configurable: true });
    await act(async () => independent.dispatchEvent(new Event('change', { bubbles: true })));
    expect(context.importSystem).toHaveBeenLastCalledWith(file, expect.objectContaining({ asNewUsers: true }));
    const normal = independent.previousElementSibling?.previousElementSibling as HTMLInputElement;
    expect(normal.type).toBe('file');
    Object.defineProperty(normal, 'files', { value: [file], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    expect(context.importSystem).toHaveBeenLastCalledWith(file, expect.objectContaining({ asNewUsers: false }));
});

it('lists exactly which users a backup touches before restoring it', async () => {
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    const ask = async (plan: BackupRestorePlan, answer: string) => {
        let confirmed: unknown;
        context.importSystem.mockImplementation(async (_file, options) => { confirmed = await options.confirmRestore(plan); });
        Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
        await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
        const text = host.querySelector('[role="dialog"],[role="alertdialog"]')?.textContent ?? host.textContent!;
        await clickButton(answer);
        return { text, confirmed };
    };
    const covering = await ask({ kind: 'spaces', mode: 'full', overwrite: [{ name: '甲', backupName: '旧名' }], create: ['乙'], sharedSettings: true }, '确认覆盖');
    expect(covering.confirmed).toBe(true);
    expect(covering.text).toContain('将覆盖的用户：甲（备份中的名字：旧名）');
    expect(covering.text).toContain('恢复后使用备份中的名字');
    expect(covering.text).toContain('将新建的用户：乙');
    expect(covering.text).toContain('各用户共用的设置会替换');
    expect(covering.text).not.toMatch(/当前用户|不含图片/);

    const creating = await ask({ kind: 'spaces', mode: 'text_only', overwrite: [], create: ['乙', '丙'], sharedSettings: false, leaves: { current: '甲', next: '乙' } }, '取消');
    expect(creating.confirmed).toBe(false);
    expect(creating.text).not.toMatch(/将覆盖的用户|不含图片/);
    expect(creating.text).toContain('备份不包含当前用户「甲」，当前用户的数据不受影响。恢复完成后将切换到「乙」');

    // 文字备份覆盖已有用户时，说明现有图片会清空。
    const noImages = '此备份不含图片，现有的图片会清空。恢复后可再导入同一时间导出的媒体备份补回';
    expect((await ask({ kind: 'spaces', mode: 'text_only', overwrite: [{ name: '甲' }], create: [], sharedSettings: false }, '确认覆盖')).text).toContain(noImages);
    expect((await ask({ kind: 'current', mode: 'text_only' }, '确认覆盖')).text).toContain(noImages);
    expect((await ask({ kind: 'current', mode: 'full' }, '确认覆盖')).text).not.toContain(noImages);

    const media = await ask({ kind: 'media', fill: ['甲'], skip: ['丁'], patched: true }, '确认导入');
    expect(media.text).toContain('将补充图片的用户：甲');
    expect(media.text).toContain('不在本机、将跳过的用户：丁');
    expect(media.text).toContain('不覆盖现有图片和文字，不新建用户');
    expect((await ask({ kind: 'current', mode: 'media_only', patched: true }, '确认导入')).text).toContain('仅补充空缺的图片与素材，不覆盖现有图片和文字，不新建用户。备份中有而本机没有的素材会补回，包括已删除的素材。');
    expect((await ask({ kind: 'current', mode: 'media_only', patched: false }, '确认导入')).text).toContain('替换为备份中的内容');
});

it('离开设置页后，等待确认的恢复按取消处理，不会一直挂着', async () => {
    const asked: Promise<unknown>[] = [];
    let options: any;
    context.importSystem.mockImplementation(async (_file, given) => { options = given; });
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    await act(async () => { asked.push(options.confirmRestore({ kind: 'current' })); });
    await act(async () => root.render(null));
    expect(await asked[0]).toBe(false);
    expect(await options.confirmRestore({ kind: 'current' })).toBe(false);
    // 「连接后端」答否是只导入数据、继续恢复；离开页面不能当成这个回答。
    await expect(options.confirmBackendRestore('https://worker.test')).rejects.toMatchObject({ name: 'BackupImportCancelledError' });
});

it('任务进行中不响应返回，结束后恢复', async () => {
    const status = createOSStatusStore();
    await act(async () => root.render(createElement(OSStatusContext.Provider, { value: status }, createElement(Settings))));
    expect(handleLocalBack()).toBe(false);
    await act(async () => status.setSysOperation({ status: 'processing', message: '', progress: 0 }));
    expect(handleLocalBack()).toBe(true);
    await act(async () => status.setSysOperation({ status: 'idle', message: '', progress: 0 }));
    expect(handleLocalBack()).toBe(false);
});

it('leaves logging a failed restore to importSystem, so one failure is one entry', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    context.importSystem.mockRejectedValue(new Error('媒体备份中的用户不在本机，请先导入对应的文字备份'));
    await act(async () => root.render(createElement(Settings)));
    const section = Array.from(host.querySelectorAll('section')).find(node => node.querySelector('h2')?.textContent === '备份与恢复')!;
    await act(async () => section.querySelector('button')!.click());
    const normal = host.querySelector('input[aria-label="迁入独立用户备份"]')!.previousElementSibling?.previousElementSibling as HTMLInputElement;
    Object.defineProperty(normal, 'files', { value: [new File(['zip'], 'users.zip')], configurable: true });
    await act(async () => normal.dispatchEvent(new Event('change', { bubbles: true })));
    expect(context.showError).toHaveBeenCalledWith('导入失败', expect.stringContaining('媒体备份中的用户不在本机'));
    expect(error).not.toHaveBeenCalled();
});
