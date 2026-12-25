import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { isLargeValueReadError } from './indexedDbRead';
import { openBackupReadSnapshot, type BackupStoreScan } from './backupReadSnapshot';
import { forEachStorePage, PAGE_BYTE_BUDGET } from './backupPageReader';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';

const largeError = () => new DOMException('Failed to read large IndexedDB value', 'UnknownError');
const records = ['a', 'b', 'c'].map(id => ({ id, data: 'value-' + id }));

/** 导出读记忆三表用的快照扫描。 */
const scan: BackupStoreScan = async (store, visit, acceptKey) => {
    const snapshot = openBackupReadSnapshot(await openDB(), [store]);
    try { await snapshot.scan(store, visit, acceptKey); } finally { await snapshot.close(); }
};

// Throw inside fake-indexeddb's actual cursor operation so the error event,
// preventDefault, transaction lifetime and subsequent get requests are real.
function failCursorAt(id: string, error = largeError()) {
    const proto = IDBCursorWithValue.prototype as IDBCursorWithValue & {
        _iterate: (...args: any[]) => IDBCursorWithValue | null;
    };
    const iterate = proto._iterate;
    const hit = vi.fn();
    vi.spyOn(proto, '_iterate').mockImplementation(function (this: IDBCursorWithValue, ...args) {
        const row = iterate.apply(this, args);
        if (row?.source.name === 'assets' && row.primaryKey === id) {
            hit();
            throw error;
        }
        return row;
    });
    return hit;
}

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '测试' }]);
    await commitSpaceRows(await openDB(), { assets: records }, true);
});
afterEach(() => { vi.restoreAllMocks(); });

it('只识别大记录读取失败及导出包装的原始错误', () => {
    expect(isLargeValueReadError(new Error('导出失败', { cause: largeError() }))).toBe(true);
    expect(isLargeValueReadError(new Error('Failed to read large IndexedDB value [0]'))).toBe(true);
    expect(isLargeValueReadError(new DOMException(largeError().message, 'QuotaExceededError'))).toBe(false);
    expect(isLargeValueReadError(new DOMException('other', 'UnknownError'))).toBe(false);
    expect(isLargeValueReadError(new Error('写入 ZIP 失败 ' + largeError().message))).toBe(false);
});

it('降级期间异步写入不丢快照，并发更新只在本次导出后可见', async () => {
    failCursorAt('b');
    const rows: any[] = [];
    let update: Promise<unknown> | undefined;
    await scan('assets', async row => {
        if (row.id === 'b') update = DB.putStoreRows('assets', [{ id: 'c', data: 'new' }]);
        await new Promise(resolve => setTimeout(resolve, 2));
        rows.push(row);
    });
    expect(rows).toEqual(records);
    await update;
    expect(await DB.getAsset('c')).toBe('new');
});

it('重读时仅略过原本不导出的键，普通备份读不出的必需记录仍会中断', async () => {
    failCursorAt('b');
    const original = IDBObjectStore.prototype.get;
    const get = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
        if (this.name === 'assets' && key === 'b') throw largeError();
        return original.call(this, key);
    });
    const seen: string[] = [];
    await scan('assets', row => seen.push(row.id), key => key !== 'b');
    expect(seen).toEqual(['a', 'c']);
    expect(get).not.toHaveBeenCalledWith('b');
    await expect(scan('assets', () => {})).rejects.toThrow(largeError().message);
    await expect(forEachStorePage(await openDB(), 'assets', () => {})).rejects.toThrow(largeError().message);
});

it('写 ZIP 失败与其他读取错误均不重跑消费回调', async () => {
    const keys = vi.spyOn(IDBObjectStore.prototype, 'openKeyCursor');
    const write = vi.fn(async () => { throw largeError(); });
    await expect(scan('assets', write)).rejects.toThrow(largeError().message);
    expect(write).toHaveBeenCalledOnce();
    failCursorAt('b', new DOMException('unrelated', 'UnknownError'));
    await expect(scan('assets', () => {})).rejects.toThrow('unrelated');
    expect(keys).not.toHaveBeenCalled();
});

it('多空间分页从已读位置继续且超预算的行独占下一页', async () => {
    await DB.putStoreRows('assets', [{ id: 'b', data: 'b'.repeat(PAGE_BYTE_BUDGET + 1) }]);
    const hit = failCursorAt('b');
    const pages: string[][] = [];
    await forEachStorePage(await openDB(), 'assets', rows => { pages.push(rows.map(row => row.id)); });
    expect(hit).toHaveBeenCalled();
    expect(pages).toEqual([['a'], ['b'], ['c']]);
});

it('多空间导出可越过读不出的语音缓存，整合备份仍恢复其余记录', async () => {
    await DB.putStoreRows('assets', [{ id: 'tts_unused', data: 'cache' }, { id: 'z', data: 'tail' }]);
    const hit = failCursorAt('tts_unused');
    const get = vi.spyOn(IDBObjectStore.prototype, 'get');
    const blob = await exportUserSpaces('full', 'current');
    expect(hit).toHaveBeenCalled();
    expect(get).not.toHaveBeenCalledWith('tts_unused');
    vi.restoreAllMocks();
    await commitSpaceRows(await openDB(), { assets: [] }, true);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer(), { checkCRC32: true });
    const spaces = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    const contents = await Promise.all(spaces.spaces[0].stores.assets.map(async (file: string) =>
        JSON.parse(await zip.file(file)!.async('string'))));
    const expected = [...records, { id: 'z', data: 'tail' }];
    expect(contents.flat()).toEqual(expected);
    await importUserSpaces(zip);
    // Import recreates the local catalog mirror even though it is absent from the archive.
    const rows = await DB.getRawStoreData('assets');
    expect(rows.filter(row => row.id !== 'user_spaces_catalog_v1')).toEqual(expected);
});
