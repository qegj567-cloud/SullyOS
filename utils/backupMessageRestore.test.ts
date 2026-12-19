import { expect, it, vi } from 'vitest';
import type { GalleryImage, Message } from '../types';
import { openDB } from './db';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { restoreBackupTablePages } from './backupTableRestore';
import { restoreGalleryMedia, restoreMessageMedia } from './backupMessageRows';

const photo = (id: number, content = ''): Message =>
    ({id, charId: 'a', timestamp: id, type: 'image', role: 'user', content});
async function* page(rows: Message[]) { yield rows; }

it('有序聊天核对前后缺口和跨页删除，跳过不变消息，不批量读取本机大图', async () => {
    const db = await openDB();
    const saved = Array.from({length: 520}, (_, i) => photo((i + 1) * 10, 'new'));
    const keep = new Set([1, 200, 511, 513]);
    const local = saved.flatMap((row, i) => [
        photo(row.id - 3), photo(row.id - 2),
        ...(keep.has(i) ? [row] : i % 3 ? [photo(row.id, 'old')] : []),
    ]);
    await commitSpaceRows(db, {messages: [photo(-1), ...local, photo(9000)]}, true);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const read = vi.spyOn(IDBObjectStore.prototype, 'openCursor');
    const bulk = vi.spyOn(IDBObjectStore.prototype, 'getAll');
    try {
        await restoreBackupTablePages(db, 'messages', page(saved), true, () => {});
        expect(bulk).not.toHaveBeenCalled();
        expect(read).toHaveBeenCalledTimes(2);
        expect(put.mock.calls.map(([row]) => row.id)).toEqual(saved.filter((_, i) => !keep.has(i)).map(row => row.id));
    } finally {
        put.mockRestore();
        read.mockRestore();
        bulk.mockRestore();
    }
    expect(await readSpaceStore(db, 'messages')).toEqual(saved);
});

it('后续一组消息写入出错时，当前事务内的补写和删除一起回滚', async () => {
    const db = await openDB();
    const before = [photo(1), photo(500)];
    await commitSpaceRows(db, {messages: before}, true);
    const incoming = Array.from({length: 400}, (_, i) => photo(i + 2));
    const original = IDBObjectStore.prototype.put;
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, row, key) {
        if (row.id === 250) throw Error('write failed');
        return original.call(this, row, key);
    });
    try {
        await expect(restoreBackupTablePages(db, 'messages', page(incoming), true, () => {})).rejects.toThrow('write failed');
    } finally { put.mockRestore(); }
    expect(await readSpaceStore(db, 'messages')).toEqual(before);
    await restoreBackupTablePages(db, 'messages', page(incoming), true, () => {});
    expect(await readSpaceStore(db, 'messages')).toEqual(incoming);
});

it('媒体补图在重复编号前等待旧写入，并把大图单独读取', async () => {
    const db = await openDB();
    const large = 'x'.repeat(300_000);
    await commitSpaceRows(db, {messages: Array.from({length: 7}, (_, i) => photo(i + 1))}, true);
    const original = IDBObjectStore.prototype.get;
    const requests: IDBRequest[] = [];
    const windows: number[][] = [];
    const get = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, id) {
        if (requests.every(request => request.readyState === 'done')) windows.push([]);
        windows[windows.length - 1].push(Number(id));
        const request = original.call(this, id);
        requests.push(request);
        return request;
    });
    try {
        await restoreMessageMedia(db, [
            photo(1, 'first'), photo(2, 'two'), photo(1, 'late'), photo(3, large),
            ...[4,5,6,7,8].map(id => photo(id, 'more')),
        ]);
        expect(windows).toEqual([[1,2], [1], [3], [4,5,6,7], [8]]);
    } finally { get.mockRestore(); }
    expect(await readSpaceStore(db, 'messages')).toEqual([
        photo(1, 'first'), photo(2, 'two'), photo(3, large), ...[4,5,6,7].map(id => photo(id, 'more')),
    ]);
});

it('相册重复项保留首次有效补图和本地评论，后续坏键使先前窗口回滚', async () => {
    const db = await openDB();
    const local: GalleryImage = {id:'a', charId:'c', timestamp:1, url:'', review:'keep'};
    const saved = {...local, url:'first', review:'old'};
    await commitSpaceRows(db, {gallery:[local]}, true);
    await expect(restoreGalleryMedia(db, [saved, {...saved, id:'b'}, {...saved, id:'c'}, {...saved, id:'d'},
        {...saved, id:undefined as never}])).rejects.toThrow();
    expect(await readSpaceStore(db, 'gallery')).toEqual([local]);
    await restoreGalleryMedia(db, [saved, {...saved, url:'late'}]);
    expect(await readSpaceStore(db, 'gallery')).toEqual([{...local, url:'first'}]);
});
