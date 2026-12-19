import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DB, openSpaceDB } from './db';
import { BackupCorruptError } from './backupFormat';
import { importUserSpaces, type UserSpaceRestoreProgress } from './userSpaceBackup';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }]);
    await commitSpaceRows(await openSpaceDB('default'), { messages: [], memory_links: [], memory_nodes: [], blob_assets: [] }, true);
});
afterEach(() => { vi.restoreAllMocks(); });

type File = { uncompressedSize?: number; async: () => Promise<Uint8Array> };
const picture = (index: number, size = 3) => ({ id: `b_pic${index}`, type: 'image/png', path: `shared/pic${index}.bin`, size });
function archive(rows: Record<string, any[]>, blobs: ReturnType<typeof picture>[] = [], files: Record<string, File> = {}) {
    const data = new Map<string, string>();
    const stores: Record<string, string[]> = {};
    for (const [store, values] of Object.entries(rows)) {
        const path = `spaces/default/${store}.0.json`;
        stores[store] = [path];
        data.set(path, JSON.stringify(values));
    }
    data.set('user-spaces.json', JSON.stringify({ format: 'sully-user-spaces', version: 1, mode: 'full', blobs,
        spaces: [{ id: 'default', name: '甲', local: {}, stores }] }));
    return { file: (path: string) => data.has(path) ? { async: async () => data.get(path) } : files[path] ?? null };
}

function countPuts(name: string) {
    const transactions = new Map<IDBTransaction, number>();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: [any, IDBValidKey?]) {
        if (this.name === name) transactions.set(this.transaction, (transactions.get(this.transaction) ?? 0) + 1);
        return put.apply(this, args);
    });
    return transactions;
}

it('groups packed chat rows by decoded bytes and reports actual rows within a single page', async () => {
    const messages: any[] = Array.from({ length: 1030 }, (_, i) => ({ id: i + 1, charId: 'chat', content: i % 2 ? '[微笑]' : '文字' }));
    const image = { __spaceDataURL: 'shared/pic.bin', header: 'data:image/png;base64,' };
    messages[0].content = JSON.stringify({ image });
    messages.push({ id: 1031, content: { ...image, __spaceDataURL: 'shared/big.bin' } }, { id: 1032, content: '末尾' });
    const zip = archive({ messages }, [], {
        'shared/pic.bin': { async: async () => Uint8Array.of(1, 2, 3) },
        'shared/big.bin': { async: async () => new Uint8Array(1600000) },
    });
    const writes = countPuts('messages');
    const seen: UserSpaceRestoreProgress[] = [];
    await importUserSpaces(zip, false, { onProgress: progress => seen.push(progress) });
    expect([...writes.values()]).toEqual([512, 512, 6, 1, 1]);
    const rows = await readSpaceStore(await openSpaceDB('default'), 'messages');
    expect(rows[0].content).toEqual(JSON.stringify({ image: 'data:image/png;base64,AQID' }));
    expect(rows[1].content).toBe('[微笑]');
    expect(rows.at(-1).content).toBe('末尾');
    const page = seen.filter(p => p.stage === '正在写入');
    expect(page.every(p => p.current === '甲 · messages' && p.done === 1 && p.total === 1 && p.rowsTotal === 1032)).toBe(true);
    expect(page.map(p => p.rowsDone)).toEqual(expect.arrayContaining([0, 512, 1024, 1030, 1031, 1032]));
    expect(seen.every((p, i) => p.ratio >= (seen[i - 1]?.ratio ?? 0) && p.ratio <= 1)).toBe(true);
});

it('keeps graph remapping, nested packed values and last-write-wins on unordered rows', async () => {
    const memory_links = [
        { id: 'z', sourceId: 'node', strength: 1 },
        { id: 'a', targetId: 'node', extra: JSON.stringify({ image: { __spaceDataURL: 'shared/pic.bin', header: 'data:image/png;base64,' } }) },
        { id: 'z', sourceId: 'node', strength: 3 },
    ];
    const zip = archive({ memory_links, memory_nodes: [{ id: 'node', content: '记忆' }] }, [], {
        'shared/pic.bin': { async: async () => Uint8Array.of(1, 2, 3) },
    });
    const seen: UserSpaceRestoreProgress[] = [];
    const [user] = await importUserSpaces(zip, false, { asNewUsers: true, onProgress: p => seen.push(p) });
    const db = await openSpaceDB(user.id);
    const [node] = await readSpaceStore(db, 'memory_nodes');
    expect(node.id).not.toBe('node');
    expect(await readSpaceStore(db, 'memory_links')).toEqual([
        { id: 'a', targetId: node.id, extra: '{"image":"data:image/png;base64,AQID"}' },
        { id: 'z', sourceId: node.id, strength: 3 },
    ]);
    expect(seen.filter(p => p.current?.endsWith('memory_links') && p.stage === '正在写入').map(p => p.rowsDone)).toEqual([0, 3]);
});

it('rejects invalid keys and deeply serialized binary references before writing', async () => {
    for (const row of [{ id: null }, { id: 'a', extra: JSON.stringify({ x: [{ __spaceBinary: 'shared/absent.bin' }] }) }]) {
        const onBeforeWrite = vi.fn();
        const zip = archive({ memory_links: [{ id: 'z' }, row] });
        await expect(importUserSpaces(zip, false, { onBeforeWrite })).rejects.toThrow(/编号无效|二进制文件缺失/);
        expect(onBeforeWrite).not.toHaveBeenCalled();
    }
});

it('bounds both passes over shared pictures by directory sizes and keeps unknown sizes serial', async () => {
    const blobs = [3, 3, 3, 3, 600000, 600000, 3, 3, 3].map((size, i) => picture(i, size));
    const groups: number[][] = [];
    let active = 0;
    const files = Object.fromEntries(blobs.map(({ size, path }, i) => [path, {
        uncompressedSize: i === 7 ? undefined : size,
        async: async () => {
            if (!active++) groups.push([]);
            groups.at(-1)!.push(i);
            await Promise.resolve();
            active--;
            return new Uint8Array(size).fill(i);
        },
    }]));
    const writes = countPuts('blob_assets');
    await importUserSpaces(archive({}, blobs, files));
    const onePass = [[0, 1, 2, 3], [4], [5, 6], [7], [8]];
    expect(groups).toEqual([...onePass, ...onePass]);
    expect(writes.size).toBe(5);
    for (const { id, size } of blobs) expect((await DB.getBlobAsset(id))?.size).toBe(size);
});

it('surfaces a short read before a later corrupt picture and never starts the write phase', async () => {
    const blobs = [picture(0), picture(1), picture(2)];
    const zip = archive({}, blobs, {
        [blobs[0].path]: { uncompressedSize: 3, async: async () => Uint8Array.of(1, 2, 3) },
        [blobs[1].path]: { uncompressedSize: 3, async: async () => Uint8Array.of(1) },
        [blobs[2].path]: { uncompressedSize: 3, async: async () => { throw new BackupCorruptError('CRC'); } },
    });
    const onBeforeWrite = vi.fn(), onDamagedAsset = vi.fn();
    await expect(importUserSpaces(zip, false, { onBeforeWrite, onDamagedAsset })).rejects.toThrow('共享素材文件不完整');
    expect(onBeforeWrite).not.toHaveBeenCalled();
    expect(onDamagedAsset).not.toHaveBeenCalled();
    expect(await DB.getBlobAsset(blobs[0].id)).toBeNull();
});

it('stops at the first failed re-read, without writing later pictures from the same group', async () => {
    const blobs = [picture(0), picture(1), picture(2)];
    let writing = false;
    const files = Object.fromEntries(blobs.map(({ size, path }, i) => [path, {
        uncompressedSize: size,
        async: async () => {
            if (writing && i === 1) throw new DOMException('读失败', 'NotReadableError');
            return Uint8Array.of(i, 1, 2);
        },
    }]));
    await expect(importUserSpaces(archive({}, blobs, files), false, { onBeforeWrite: () => { writing = true; } })).rejects.toThrow('读失败');
    expect(await DB.getBlobAsset(blobs[0].id)).not.toBeNull();
    expect(await DB.getBlobAsset(blobs[1].id)).toBeNull();
    expect(await DB.getBlobAsset(blobs[2].id)).toBeNull();
});

it('keeps valid pictures around a corrupt one, but aborts when the source itself becomes unreadable', async () => {
    const blobs = [picture(0), picture(1), picture(2)];
    const zip = archive({}, blobs, {
        [blobs[0].path]: { uncompressedSize: 3, async: async () => Uint8Array.of(1, 2, 3) },
        [blobs[1].path]: { uncompressedSize: 3, async: async () => { throw new BackupCorruptError('CRC'); } },
        [blobs[2].path]: { uncompressedSize: 3, async: async () => Uint8Array.of(4, 5, 6) },
    });
    const onBeforeWrite = vi.fn(), onDamagedAsset = vi.fn();
    const unreadable = { file: (path: string) => path === 'manifest.json'
        ? { async: async () => { throw new BackupCorruptError('source'); } } : zip.file(path) };
    await expect(importUserSpaces(unreadable, false, { onBeforeWrite, onDamagedAsset })).rejects.toThrow('文件已经读不出来');
    expect(onBeforeWrite).not.toHaveBeenCalled();
    expect(onDamagedAsset).not.toHaveBeenCalled();
    await importUserSpaces(zip, false, { onDamagedAsset });
    expect(onDamagedAsset.mock.calls).toEqual([[blobs[1].id]]);
    expect(await DB.getBlobAsset(blobs[0].id)).not.toBeNull();
    expect(await DB.getBlobAsset(blobs[1].id)).toBeNull();
    expect(await DB.getBlobAsset(blobs[2].id)).not.toBeNull();
});
