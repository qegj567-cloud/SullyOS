import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ write: vi.fn(), append: vi.fn(), rename: vi.fn(), uri: vi.fn(), share: vi.fn(), remove: vi.fn() }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' }, CapacitorHttp: {} }));
vi.mock('@capacitor/filesystem', () => ({
    Filesystem: { writeFile: mocks.write, appendFile: mocks.append, rename: mocks.rename, getUri: mocks.uri, deleteFile: mocks.remove },
    Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: mocks.share } }));
import { handleRestoredBackupShare, shareOrDownloadBlob, shareOrDownloadFile } from './shareExport';
import { ANDROID_BACKUP_SHARE_KEY, getBackupReminderState, markBackupDone, shouldShowBackupReminder } from './backupReminder';
import { saveMemoryPalaceExport } from './memoryPalace/saveExport';

beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    mocks.uri.mockResolvedValue({ uri: 'file:///cache/分享.png' });
    mocks.share.mockResolvedValue({});
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('FileReader', class {
        result = ''; onload?: () => void; onloadend?: () => void;
        readAsDataURL(blob: Blob) { void blob.arrayBuffer().then(data => { this.result = `data:${blob.type};base64,${Buffer.from(data).toString('base64')}`; this.onload?.(); this.onloadend?.(); }); }
    });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('native binary share files', () => {
    it('文本分享文件里内嵌的照片不带拍摄信息', async () => {
        const image = (bytes: string) => `data:image/jpeg;base64,${btoa(bytes)}`;
        await shareOrDownloadFile({ content: JSON.stringify({ avatar: image('\xff\xd8\xff\xe1\0\x05GPS\xff\xd9') }), fileName: 'card.json' });
        expect(JSON.parse(mocks.write.mock.calls[0][0].data)).toEqual({ avatar: image('\xff\xd8\xff\xd9') });
    });

    const restored = { pluginId: 'Share', methodName: 'share', success: true };

    it('recovers a confirmed system backup after Android recreates the WebView, exactly once', async () => {
        const tenDaysAgo = Date.now() - 10 * 86400000;
        markBackupDone(tenDaysAgo);
        expect(shouldShowBackupReminder()).toBe(true);
        let complete!: () => void;
        mocks.share.mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
        const beforeRestart = shareOrDownloadBlob({ blob: new Blob(['zip']), fileName: 'backup.zip', systemBackup: true });
        await vi.waitFor(() => expect(mocks.share).toHaveBeenCalledOnce());
        expect(getBackupReminderState().lastBackupAt).toBe(tenDaysAgo);
        expect(Number(localStorage.getItem(ANDROID_BACKUP_SHARE_KEY))).toBeGreaterThan(tenDaysAgo);
        vi.resetModules(); // old JS callback is gone, device storage survives
        const reloaded = await import('./shareExport');
        reloaded.handleRestoredBackupShare({ ...restored, pluginId: 'Camera' });
        expect(getBackupReminderState().lastBackupAt).toBe(tenDaysAgo);
        reloaded.handleRestoredBackupShare(restored);
        const completedAt = getBackupReminderState().lastBackupAt;
        expect(completedAt).toBeGreaterThan(tenDaysAgo);
        expect(shouldShowBackupReminder()).toBe(false);
        expect(localStorage.getItem(ANDROID_BACKUP_SHARE_KEY)).toBeNull();
        reloaded.handleRestoredBackupShare(restored);
        expect(getBackupReminderState().lastBackupAt).toBe(completedAt);
        complete();
        await beforeRestart;
    });

    it('counts a restored system backup even when the recreated plugin reports Share canceled', () => {
        localStorage.setItem(ANDROID_BACKUP_SHARE_KEY, String(Date.now()));
        handleRestoredBackupShare({ ...restored, success: false, error: { message: 'Share canceled' } });
        expect(getBackupReminderState().lastBackupAt).toBeGreaterThan(0);
        expect(shouldShowBackupReminder()).toBe(false);
    });

    it('counts a system backup once the share sheet opened, even if it reports Share canceled; other files stay cancelled', async () => {
        mocks.share.mockRejectedValue(new Error('Share canceled'));
        expect(await shareOrDownloadBlob({ blob: new Blob(['model']), fileName: 'models.zip' })).toBe('cancelled');
        expect(await shareOrDownloadBlob({ blob: new Blob(['zip']), fileName: 'backup.zip', systemBackup: true })).toBe('shared');
    });

    it('does not count failed, unrelated, or superseded shares as backups', async () => {
        localStorage.setItem(ANDROID_BACKUP_SHARE_KEY, String(Date.now()));
        handleRestoredBackupShare({ ...restored, success: false, error: { message: 'No Activity found' } });
        handleRestoredBackupShare(restored);
        expect(getBackupReminderState().lastBackupAt).toBe(0);

        mocks.share.mockImplementation(async () => { expect(localStorage.getItem(ANDROID_BACKUP_SHARE_KEY)).toBeNull(); });
        for (const share of [
            () => shareOrDownloadFile({ content: 'card', fileName: 'card.json' }),
            () => shareOrDownloadBlob({ blob: new Blob(['model']), fileName: 'models.zip' }),
        ]) {
            localStorage.setItem(ANDROID_BACKUP_SHARE_KEY, String(Date.now()));
            await share();
            handleRestoredBackupShare(restored);
            expect(getBackupReminderState().lastBackupAt).toBe(0);
        }
        localStorage.setItem(ANDROID_BACKUP_SHARE_KEY, '1');
        markBackupDone(2);
        handleRestoredBackupShare(restored);
        expect(getBackupReminderState().lastBackupAt).toBe(2);
    });
    it('记忆 JSON 与全部备份一样写分享缓存并直接拉起系统面板', async () => {
        expect(await saveMemoryPalaceExport('{"记忆":"你好"}', 'memory.json', '记忆宫殿')).toEqual({ kind: 'shared' });
        const write = mocks.write.mock.calls[0][0];
        expect(write.directory).toBe('CACHE');
        expect(Buffer.from(write.data, 'base64').toString('utf8')).toBe('{"记忆":"你好"}');
        expect(mocks.share).toHaveBeenCalledTimes(1);
    });
    it('shares a cached PNG as binary instead of writing UTF-8 text', async () => {
        const bytes = Uint8Array.from([137, 80, 78, 71, 0, 255]);
        expect(await shareOrDownloadBlob({ blob: new Blob([bytes], { type: 'image/png' }), fileName: '分享.png' })).toBe('shared');
        const write = mocks.write.mock.calls[0][0];
        expect(write.encoding).toBeUndefined();
        expect(Buffer.from(write.data, 'base64')).toEqual(Buffer.from(bytes));
        expect(mocks.share).toHaveBeenCalledWith({ title: '分享.png', files: ['file:///cache/分享.png'] });
    });
    it.each(['Share canceled', 'Share cancelled'])('treats %s as cancellation without a second share/download', async message => {
        const webShare = vi.fn(); vi.stubGlobal('navigator', { share: webShare });
        mocks.share.mockRejectedValue(new Error(message));
        expect(await shareOrDownloadBlob({ blob: new Blob(['png']), fileName: '分享.png' })).toBe('cancelled');
        expect(webShare).not.toHaveBeenCalled();
        expect(mocks.share).toHaveBeenCalledTimes(1);
    });
    it('keeps large PNG payload bytes intact across native chunked writes', async () => {
        const bytes = new Uint8Array(3 * 1024 * 1024 + 11); bytes.fill(197); bytes[bytes.length - 1] = 255;
        expect(await shareOrDownloadBlob({ blob: new Blob([bytes]), fileName: 'large.png', nativeChunked: true })).toBe('shared');
        const parts = [mocks.write.mock.calls[0][0].data, ...mocks.append.mock.calls.map(call => call[0].data)];
        expect(Buffer.concat(parts.map(part => Buffer.from(part, 'base64'))).equals(Buffer.from(bytes))).toBe(true);
        expect(mocks.rename.mock.calls[0][0].to).toBe('large.png');
    });
    it('reports native failures instead of claiming a WebView downloaded the file', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.write.mockRejectedValue(new Error('disk full'));
        await expect(shareOrDownloadBlob({ blob: new Blob(['png']), fileName: '分享.png' })).rejects.toThrow('disk full');
        expect(mocks.share).not.toHaveBeenCalled();
    });
    it('调用方声明自己提示失败时，分享出错只记警告、照常抛给调用方；没声明的照旧进「查看报错」', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        mocks.write.mockRejectedValue(new Error('disk full'));
        await expect(shareOrDownloadBlob({ blob: new Blob(['png']), fileName: '分享.png', handlesFailure: true })).rejects.toThrow('disk full');
        expect(error).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledWith('Native Blob Share Error', expect.any(Error));
        await expect(shareOrDownloadBlob({ blob: new Blob(['png']), fileName: '分享.png' })).rejects.toThrow('disk full');
        expect(error).toHaveBeenCalledWith('Native Blob Share Error', expect.any(Error));
    });
});
