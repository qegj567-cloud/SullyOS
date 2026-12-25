// @vitest-environment jsdom
// 抢救时设置可能只读出一部分。这样的包不能标成完整快照，否则覆盖恢复会把漏掉的设置当成「导出时没有」清掉。
import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readSpaceArchive } from '../test/helpers/spaceArchive';
import { ActiveMsgStore } from './activeMsgStore';
import { openBackupZip } from './backupZipReader';
import { exportDamagedDatabaseRescue } from './databaseRescueExport';
import { openSpaceDB } from './db';
import { documentStorage, LocalDocuments, localDocumentsReady } from './localDocuments';
import { importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { prepareSpaceDocuments } from './userSpaces';

const rescue = async () => (await exportDamagedDatabaseRescue(undefined, { scope: 'current', includeApiKeys: true })).blob;
beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: '角色' }], messages: [{ id: 1, charId: 'c', content: '话', timestamp: 1 }] }, true);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('设置的文档库没打开过：不标完整，恢复时保留本机多出来的设置', async () => {
    localStorage.setItem('schedule_app_theme', 'dark');
    expect(localDocumentsReady()).toBe(false);
    const pack = await rescue(), { manifest } = await readSpaceArchive(pack);
    expect(manifest).toMatchObject({ settingsIncomplete: true });
    expect(manifest).not.toHaveProperty('settingsComplete');
    expect(manifest).not.toHaveProperty('localDocumentsVersion');

    localStorage.setItem('schedule_app_theme', 'light');
    localStorage.setItem('handbook_lifestream_depth', 'deep'); // 包里没有的
    localStorage.setItem('bm25_mode', 'jieba'); // 包里没有的共用设置
    const zip = await openBackupZip(pack);
    await importUserSpaces(zip).finally(() => zip.close());
    expect(localStorage.getItem('schedule_app_theme')).toBe('dark');
    expect(localStorage.getItem('handbook_lifestream_depth')).toBe('deep');
    expect(localStorage.getItem('bm25_mode')).toBe('jieba');
});

it('文档库读得全时照常标成完整；中途读不出时不标', async () => {
    await prepareSpaceDocuments([]);
    expect(documentStorage).toBeDefined();
    expect((await readSpaceArchive(await rescue())).manifest).toMatchObject({ settingsComplete: true, localDocumentsVersion: 1 });
    vi.spyOn(LocalDocuments.prototype, 'prepare').mockRejectedValue(new DOMException('坏了', 'UnknownError'));
    const { manifest } = await readSpaceArchive(await rescue());
    expect(manifest).toMatchObject({ settingsIncomplete: true });
    expect(manifest).not.toHaveProperty('settingsComplete');
});

it('主动消息配置或定位设置没读出来时，同样不标完整', async () => {
    await prepareSpaceDocuments([]);
    const broken = vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockRejectedValue(new Error('坏了'));
    expect((await readSpaceArchive(await rescue())).manifest).not.toHaveProperty('settingsComplete');
    broken.mockRestore();
    localStorage.setItem('os_user_location_privacy_v1', '{"enabled":"坏"}');
    expect((await readSpaceArchive(await rescue())).manifest).not.toHaveProperty('settingsComplete');
    localStorage.removeItem('os_user_location_privacy_v1');
});
