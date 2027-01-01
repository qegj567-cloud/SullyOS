/**
 * 应用内锁的备份归属（docs/app-lock.md「存储与备份」）：
 * 可锁名单是用户设置，随备份和迁入独立用户走；当前的锁是设备状态，不进备份、恢复时不被改写；
 * 角色卡分享不带角色的两个开关。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { openSpaceDB } from './db';
import { isSharedSpaceKey, readSpaceLocal, saveUserSpaces } from './userSpaces';
import { commitSpaceRows } from './userSpaceData';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { canMigrateLocalKey } from './independentUserRemap';
import { openBackupZip } from './backupZipReader';
import { importLegacyAsIndependentUser } from './legacyIndependentUserImport';
import { stripSensitiveCardFields } from './characterCard';
import { APP_LOCKS_KEY, APP_LOCK_SETTINGS_KEY, PHONE_LOCK_KEY } from './appLock';
import { CHAT_UNREAD_KEY } from './chatUnread';
import { LATCH_CONNECTION_KEY } from './latchConnection';

const SETTINGS = JSON.stringify({ apps: ['vrworld'], chat: true, chatAlsoCall: false, chatAlsoDate: true });
const LOCKS = JSON.stringify([{ kind: 'app', targetId: 'vrworld', byCharId: 'c1', until: Date.now() + 3_600_000, at: Date.now() }]);

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '小明' }]);
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).filter(n => n !== 'blob_assets').map(n => [n, []])), true);
});

describe('应用内锁的备份归属', () => {
    it('两个键都按用户空间保存；只有可锁名单进备份、随迁入独立用户带走', () => {
        expect(isSharedSpaceKey(APP_LOCK_SETTINGS_KEY)).toBe(false);
        expect(isSharedSpaceKey(APP_LOCKS_KEY)).toBe(false);
        expect(privateLocalExcluded(APP_LOCK_SETTINGS_KEY)).toBe(false);
        expect(privateLocalExcluded(APP_LOCKS_KEY)).toBe(true);
        expect(canMigrateLocalKey(APP_LOCK_SETTINGS_KEY)).toBe(true);
    });

    it('多用户备份带可锁名单、不带当前的锁；恢复时名单写回，本机正在生效的锁不被改写', async () => {
        localStorage.setItem(APP_LOCK_SETTINGS_KEY, SETTINGS);
        localStorage.setItem(APP_LOCKS_KEY, LOCKS);
        localStorage.setItem(CHAT_UNREAD_KEY, '{"c1":4}');
        const blob = await exportUserSpaces('text_only', 'all');
        const manifest = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('user-spaces.json')!.async('string'));
        expect(manifest.spaces[0].local[APP_LOCK_SETTINGS_KEY]).toBe(SETTINGS);
        expect(manifest.spaces[0].local[APP_LOCKS_KEY]).toBeUndefined();
        expect(manifest.settings[APP_LOCKS_KEY]).toBeUndefined();
        expect(manifest.spaces[0].local[CHAT_UNREAD_KEY]).toBeUndefined();
        expect(manifest.settings[CHAT_UNREAD_KEY]).toBeUndefined();

        localStorage.removeItem(APP_LOCK_SETTINGS_KEY);
        const deviceLocks = JSON.stringify([]);
        localStorage.setItem(APP_LOCKS_KEY, deviceLocks);
        localStorage.setItem(CHAT_UNREAD_KEY, '{"c1":2}');
        const zip = await openBackupZip(blob);
        try { await importUserSpaces(zip, false); } finally { await zip.close(); }
        expect(localStorage.getItem(APP_LOCK_SETTINGS_KEY)).toBe(SETTINGS);
        expect(localStorage.getItem(APP_LOCKS_KEY)).toBe(deviceLocks);
        expect(localStorage.getItem(CHAT_UNREAD_KEY)).toBe('{"c1":2}');
    });

    it('手机锁的记录各空间共用，但属于这台设备：不进备份，恢复时不动', async () => {
        const record = JSON.stringify({ lock: null, seen: ['lock-1'], notes: [] });
        expect(isSharedSpaceKey(PHONE_LOCK_KEY)).toBe(true);
        localStorage.setItem(PHONE_LOCK_KEY, record);
        const blob = await exportUserSpaces('full', 'all');
        const manifest = JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('user-spaces.json')!.async('string'));
        expect(JSON.stringify(manifest)).not.toContain(PHONE_LOCK_KEY);
        const zip = await openBackupZip(blob);
        try { await importUserSpaces(zip, false); } finally { await zip.close(); }
        expect(localStorage.getItem(PHONE_LOCK_KEY)).toBe(record);
    });

    it('旧版单用户备份迁入独立用户：有名单就带过去，没有这一项的旧文件不凭空生成', async () => {
        const settings = JSON.parse(SETTINGS);
        const [withList] = await importLegacyAsIndependentUser({ characters: [{ id: 'c1', name: '阿澈' }], appLockSettings: settings } as any, null);
        expect(JSON.parse(readSpaceLocal(withList.id)[APP_LOCK_SETTINGS_KEY])).toEqual(settings);
        const [old] = await importLegacyAsIndependentUser({ characters: [{ id: 'c2', name: '阿澈' }] } as any, null);
        expect(readSpaceLocal(old.id)[APP_LOCK_SETTINGS_KEY]).toBeUndefined();
    });

    it('Latch 连接各空间共用、随备份带走；不带密钥的备份里整份没有，恢复时本机的连接留着', async () => {
        const connection = JSON.stringify({ key: 'latch-secret', presets: ['学习'] });
        expect(isSharedSpaceKey(LATCH_CONNECTION_KEY)).toBe(true);
        localStorage.setItem(LATCH_CONNECTION_KEY, connection);
        const settingsOf = async (blob: Blob) => JSON.parse(await (await JSZip.loadAsync(await blob.arrayBuffer())).file('user-spaces.json')!.async('string')).settings;
        expect((await settingsOf(await exportUserSpaces('text_only', 'all')))[LATCH_CONNECTION_KEY]).toBe(connection);

        const stripped = await exportUserSpaces('text_only', 'all', undefined, { includeApiKeys: false, includeBackendConnection: false });
        expect(JSON.stringify(await settingsOf(stripped))).not.toContain('latch-secret');
        const zip = await openBackupZip(stripped);
        try { await importUserSpaces(zip, false); } finally { await zip.close(); }
        expect(localStorage.getItem(LATCH_CONNECTION_KEY)).toBe(connection);
    });

    it('角色卡分享不带应用锁的两个开关', () => {
        const card = { name: '阿澈', systemPrompt: '你是阿澈', appLockEnabled: true, appLockProactive: true };
        expect(stripSensitiveCardFields(card)).toEqual({ name: '阿澈', systemPrompt: '你是阿澈' });
    });
});
