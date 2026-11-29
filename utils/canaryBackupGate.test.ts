import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openSpaceDB } from './db';
import { isSharedSpaceKey, saveUserSpaces } from './userSpaces';
import { commitSpaceRows } from './userSpaceData';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { openBackupZip } from './backupZipReader';
import { canMigrateLocalKey } from './independentUserRemap';
import {
  BackupImportCancelledError,
  buildBackupChannelMeta,
  detectCanaryBackupOrigin,
  enforceCanaryBackupGate,
} from './backupImportPolicy';
import {
  CANARY_BOOT_ATTEMPTS_KEY,
  CANARY_DOT_HIDDEN_KEY,
  CANARY_FALLBACK_NOTICE_KEY,
  CANARY_WELCOMED_KEY,
  CHANNEL_ARRIVAL_KEY,
  RELEASE_CHANNEL_STORAGE_KEY,
} from './releaseChannel';
import { CANARY_CHANGELOG_SEEN_KEY } from './canaryChangelog';

const CANARY_DEVICE_KEYS = [
  RELEASE_CHANNEL_STORAGE_KEY,
  CHANNEL_ARRIVAL_KEY,
  CANARY_BOOT_ATTEMPTS_KEY,
  CANARY_FALLBACK_NOTICE_KEY,
  CANARY_WELCOMED_KEY,
  CANARY_DOT_HIDDEN_KEY,
  CANARY_CHANGELOG_SEEN_KEY,
] as const;

beforeEach(async () => {
  localStorage.clear();
  saveUserSpaces([{ id: 'default', name: '主空间' }]);
  const db = await openSpaceDB('default');
  await commitSpaceRows(
    db,
    Object.fromEntries(Array.from(db.objectStoreNames).filter(n => n !== 'blob_assets').map(n => [n, []])),
    true,
  );
});

describe('canary 通道状态键隔离与备份恢复门禁', () => {
  it('所有 canary 设备状态键均跨空间共享、排除在备份与独立用户迁入之外', () => {
    for (const key of CANARY_DEVICE_KEYS) {
      expect(isSharedSpaceKey(key), `${key} should be shared across spaces`).toBe(true);
      expect(privateLocalExcluded(key), `${key} should be excluded from backup`).toBe(true);
      expect(canMigrateLocalKey(key), `${key} should not migrate into independent user`).toBe(false);
    }
  });

  it('导出不携带 canary 设备状态键，且写入当前通道标记', async () => {
    localStorage.setItem(RELEASE_CHANNEL_STORAGE_KEY, 'canary');
    localStorage.setItem(CANARY_WELCOMED_KEY, '1');
    localStorage.setItem(CANARY_DOT_HIDDEN_KEY, '1');
    localStorage.setItem(CANARY_CHANGELOG_SEEN_KEY, '["2026-11-28:x"]');

    const archive = await exportUserSpaces('full', 'all');
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));

    expect(manifest.releaseChannel).toBe('stable');
    for (const key of CANARY_DEVICE_KEYS) {
      expect(manifest.settings?.[key]).toBeUndefined();
      expect(manifest.spaces[0]?.local?.[key]).toBeUndefined();
    }
  });

  it('正式版导入普通 canary 备份：点取消在写库前中止，点确认正常恢复且不篡改本机通道', async () => {
    const sampleChar = { id: 'canary-char', name: '金丝雀测试角', memories: [] };
    await commitSpaceRows(await openSpaceDB('default'), { characters: [sampleChar] }, true);
    const archive = await exportUserSpaces('full', 'all');

    // 将包头改为 canary 导出，并模拟存量旧包残留在 settings 里的通道键
    const jszip = await JSZip.loadAsync(await archive.arrayBuffer());
    const manifest = JSON.parse(await jszip.file('user-spaces.json')!.async('string'));
    Object.assign(manifest, buildBackupChannelMeta('canary', false));
    manifest.settings = { ...manifest.settings, [RELEASE_CHANNEL_STORAGE_KEY]: 'canary' };
    jszip.file('user-spaces.json', JSON.stringify(manifest));
    const canaryBlob = await jszip.generateAsync({ type: 'blob' });

    await commitSpaceRows(await openSpaceDB('default'), { characters: [] }, true);
    localStorage.removeItem(RELEASE_CHANNEL_STORAGE_KEY);

    // 1. 用户在二次确认中点取消：写库前中止，数据库保持为空
    const onBeforeWriteCancel = vi.fn();
    const zipForCancel = await openBackupZip(canaryBlob);
    try {
      await expect(
        importUserSpaces(zipForCancel, false, {
          currentChannel: 'stable',
          confirmCanaryRestore: () => false,
          onBeforeWrite: onBeforeWriteCancel,
        }),
      ).rejects.toBeInstanceOf(BackupImportCancelledError);
    } finally {
      await zipForCancel.close();
    }
    expect(onBeforeWriteCancel).not.toHaveBeenCalled();
    expect(await DB.getCharacter('canary-char')).toBeUndefined();
    expect(localStorage.getItem(RELEASE_CHANNEL_STORAGE_KEY)).toBeNull();

    // 2. 用户点确认继续：数据恢复成功，且旧包里的 sullyos_release_channel 不会写入本机
    const confirmSpy = vi.fn(() => true);
    const zipForConfirm = await openBackupZip(canaryBlob);
    try {
      await importUserSpaces(zipForConfirm, false, {
        currentChannel: 'stable',
        confirmCanaryRestore: confirmSpy,
      });
    } finally {
      await zipForConfirm.close();
    }
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(await DB.getCharacter('canary-char')).toMatchObject({ id: 'canary-char', name: '金丝雀测试角' });
    expect(localStorage.getItem(RELEASE_CHANNEL_STORAGE_KEY)).toBeNull();
  });

  it('正式版导入标了 canaryOnly 的不兼容备份：写库前直接硬拦拒收；在 canary 内正常放行', async () => {
    const sampleChar = { id: 'breaking-char', name: '实验结构角色', memories: [] };
    await commitSpaceRows(await openSpaceDB('default'), { characters: [sampleChar] }, true);
    const archive = await exportUserSpaces('full', 'all');

    const jszip = await JSZip.loadAsync(await archive.arrayBuffer());
    const manifest = JSON.parse(await jszip.file('user-spaces.json')!.async('string'));
    Object.assign(manifest, buildBackupChannelMeta('canary', true));
    expect(manifest).toMatchObject({ releaseChannel: 'canary', canaryOnly: true });
    jszip.file('user-spaces.json', JSON.stringify(manifest));
    const breakingBlob = await jszip.generateAsync({ type: 'blob' });

    await commitSpaceRows(await openSpaceDB('default'), { characters: [] }, true);

    // 正式版：即便 confirmCanaryRestore 返回 true 也直接拦截，一行不写
    const onBeforeWrite = vi.fn();
    const confirmSpy = vi.fn(() => true);
    const zipStable = await openBackupZip(breakingBlob);
    try {
      await expect(
        importUserSpaces(zipStable, false, {
          currentChannel: 'stable',
          confirmCanaryRestore: confirmSpy,
          onBeforeWrite,
        }),
      ).rejects.toThrow(/不兼容数据改动的 canary 测试版/);
    } finally {
      await zipStable.close();
    }
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onBeforeWrite).not.toHaveBeenCalled();
    expect(await DB.getCharacter('breaking-char')).toBeUndefined();

    // canary 通道自身恢复：直接放行不弹窗
    const zipCanary = await openBackupZip(breakingBlob);
    try {
      await importUserSpaces(zipCanary, false, {
        currentChannel: 'canary',
        confirmCanaryRestore: confirmSpy,
      });
    } finally {
      await zipCanary.close();
    }
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(await DB.getCharacter('breaking-char')).toMatchObject({ id: 'breaking-char' });
  });

  it('兼容识别未写顶层 releaseChannel 但带旧通道键的存量单用户与多空间备份', async () => {
    expect(detectCanaryBackupOrigin({ eventNotifFlags: { [RELEASE_CHANNEL_STORAGE_KEY]: 'canary' } })).toEqual({
      fromCanary: true,
      canaryOnly: false,
    });
    expect(detectCanaryBackupOrigin({ spaces: [{ local: { [RELEASE_CHANNEL_STORAGE_KEY]: 'canary' } }] })).toEqual({
      fromCanary: true,
      canaryOnly: false,
    });
    const confirm = vi.fn(() => false);
    await expect(
      enforceCanaryBackupGate(
        { eventNotifFlags: { [RELEASE_CHANNEL_STORAGE_KEY]: 'canary' } },
        { currentChannel: 'stable', confirmCanaryRestore: confirm },
      ),
    ).rejects.toBeInstanceOf(BackupImportCancelledError);
    expect(confirm).toHaveBeenCalledTimes(1);
  });
});
