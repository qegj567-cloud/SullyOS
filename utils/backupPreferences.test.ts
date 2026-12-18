import { afterEach, describe, expect, it } from 'vitest';
import { BACKUP_PREFERENCES_KEY, readBackupPreferences, resolveBackupInclude, updateBackupPreferences } from './backupPreferences';
import { isSharedSpaceKey } from './userSpaces';

describe('备份偏好', () => {
    afterEach(() => localStorage.removeItem(BACKUP_PREFERENCES_KEY));

    it('默认不带后端连接', () => {
        expect(readBackupPreferences().includeBackendConnection).toBe(false);
    });

    it('记住文件导出是否包含后端连接的选择', () => {
        updateBackupPreferences({ includeBackendConnection: true });
        expect(readBackupPreferences().includeBackendConnection).toBe(true);
        updateBackupPreferences({ includeBackendConnection: false });
        expect(readBackupPreferences().includeBackendConnection).toBe(false);
    });

    it('存的值损坏或不是严格的 true 时一律当作不带', () => {
        localStorage.setItem(BACKUP_PREFERENCES_KEY, '{oops');
        expect(readBackupPreferences().includeBackendConnection).toBe(false);
        localStorage.setItem(BACKUP_PREFERENCES_KEY, JSON.stringify({ includeBackendConnection: 'true' }));
        expect(readBackupPreferences().includeBackendConnection).toBe(false);
    });

    it('API 密钥默认带，只有严格的 false 才不带', () => {
        expect(readBackupPreferences().includeApiKeys).toBe(true);
        localStorage.setItem(BACKUP_PREFERENCES_KEY, JSON.stringify({ includeApiKeys: 'false' }));
        expect(readBackupPreferences().includeApiKeys).toBe(true);
        localStorage.setItem(BACKUP_PREFERENCES_KEY, '{oops');
        expect(readBackupPreferences().includeApiKeys).toBe(true);
        updateBackupPreferences({ includeApiKeys: false });
        expect(readBackupPreferences()).toEqual({ includeBackendConnection: false, includeApiKeys: false });
        updateBackupPreferences({ includeBackendConnection: true });
        expect(readBackupPreferences()).toEqual({ includeBackendConnection: true, includeApiKeys: false });
    });

    it('导出时没显式指定的一项按用户的开关，显式指定的（个人云备份）照用', () => {
        updateBackupPreferences({ includeApiKeys: false, includeBackendConnection: false });
        expect(resolveBackupInclude({})).toEqual({ includeBackendConnection: false, includeApiKeys: false });
        expect(resolveBackupInclude({ includeBackendConnection: true, includeApiKeys: true })).toEqual({ includeBackendConnection: true, includeApiKeys: true });
    });

    it('是设备级设置，切换用户空间不变', () => {
        expect(isSharedSpaceKey(BACKUP_PREFERENCES_KEY)).toBe(true);
    });
});
