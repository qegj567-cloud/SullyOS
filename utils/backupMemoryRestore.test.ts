import { expect, it, vi } from 'vitest';
import type { FullBackupData } from '../types';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { memoryGraphStores, openBackupReadSnapshot } from './backupReadSnapshot';
import { createRestoreImageCache, hasLegacyPicture, restoreAssetFilesInPlace } from './backupBlobs';
import { groupGraphWrites } from './backupPageWriter';
import { openLegacyBackup, pendingBackupField } from './backupFormat';
import { createLegacyArchive } from '../test/fixtures/legacyBackupWriter';
import { assembleV2Backup, streamBackupArrayStore, writeV2Backup } from '../test/fixtures/legacyBackupWriter';

it('打包期间并发替换记忆时，节点、向量、连接都来自同一份快照', async () => {
    const db = await openDB();
    const write = (id: string) => new Promise<void>((resolve, reject) => {
        const tx = db.transaction([...memoryGraphStores], 'readwrite');
        for (const store of memoryGraphStores) {
            tx.objectStore(store).clear();
            tx.objectStore(store).put(store === 'memory_vectors' ? { memoryId: id } : { id });
        }
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
    await write('before');
    const snapshot = openBackupReadSnapshot(db, memoryGraphStores);
    const nextGeneration = write('after');
    const keys: IDBValidKey[] = [];
    try {
        for (const store of memoryGraphStores) {
            await snapshot.scan(store, async (_row, key) => {
                await new Promise(resolve => setTimeout(resolve, 2));
                keys.push(key);
            });
        }
    } finally { await snapshot.close(); }
    await nextGeneration;
    expect(keys).toEqual(['before', 'before', 'before']);
    expect((await DB.getRawStoreData('memory_vectors'))[0].memoryId).toBe('after');
});

it('分批读连接；旧包里的连接跨片零丢失，按原始精度还原', async () => {
    const db = await openDB();
    const count = 8203;
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('memory_links', 'readwrite');
        const store = tx.objectStore('memory_links');
        store.clear();
        for (let i = 0; i < count; i++) store.put({ id: `edge_${String(i).padStart(4, '0')}`, sourceId: 'a', targetId: `b${i}`, type: 'emotional', strength: 0.2789476291284245, extra: i });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    const original = IDBObjectStore.prototype.getAll;
    const boundedRead = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (this: IDBObjectStore, query, limit) {
        if (!limit || limit > 256) throw new Error('unbounded link read');
        return original.call(this, query, limit);
    });
    const zip = createLegacyArchive();
    let scanned = 0;
    const snapshot = openBackupReadSnapshot(db, ['memory_links']);
    try { await snapshot.scan('memory_links', () => { scanned++; }); }
    finally { await snapshot.close(); boundedRead.mockRestore(); }
    expect(scanned).toBe(count);
    const result = await streamBackupArrayStore(zip, 'memory_links', 'memoryLinks');
    expect(result.count).toBe(count);
    expect(result.parts).toBe(2);
    await writeV2Backup(zip, { characters: [] }, { mode: 'full', prewrittenStores: { memoryLinks: result } });
    const loaded = await JSZip.loadAsync(await (await zip.generateBlob()).arrayBuffer(), { checkCRC32: true });
    const manifest = JSON.parse(await loaded.file('manifest.json')!.async('string'));
    const restored: any = await assembleV2Backup(loaded as any, manifest);
    expect(restored.memoryLinks).toHaveLength(count);
    expect(restored.memoryLinks[1202]).toEqual({ id: 'edge_1202', sourceId: 'a', targetId: 'b1202', type: 'emotional', strength: 0.2789476291284245, extra: 1202 });
    expect((await DB.getRawStoreData('memory_links'))[0].strength).toBe(0.2789476291284245);
    const onFieldRead = vi.fn();
    const data = await openLegacyBackup(loaded as any, { onFieldReadFor: 'assets', onFieldRead }) as FullBackupData;
    const pending = pendingBackupField(data.memoryLinks)!;
    expect(pending.pages).toBeDefined();
    const eagerRead = vi.spyOn(pending, 'read');
    await DB.importFullData(data);
    expect(eagerRead).not.toHaveBeenCalled();
    expect(onFieldRead).not.toHaveBeenCalled();
    const saved = await DB.getRawStoreData('memory_links');
    expect(saved).toEqual(restored.memoryLinks);
});

it('记忆首片写入失败时清表一起回滚，重试后只留下备份里的节点', async () => {
    const old = { id: 'old', charId: 'c', content: '原记录' };
    const node = { id: 'new', charId: 'c', content: '导入记录' };
    await DB.importFullData({ memoryNodes: [old] } as any);
    const makeBackup = async (rows: any[]) => {
        const zip = new JSZip();
        await writeV2Backup(zip, { memoryNodes: rows }, { mode: 'full' });
        return await openLegacyBackup(zip) as FullBackupData;
    };
    const firstGroup = Array.from({ length: 1100 }, (_, i) => ({ ...node, id: 'new-' + i }));
    // Put a bad record in a later request group inside the same ZIP page.
    const broken = new JSZip();
    await writeV2Backup(broken, { memoryNodes: [...firstGroup, { content: '没有主键' }] },
        { mode: 'full', limits: { maxItems: 8192, maxLen: 4000000, hardMaxLen: 8000000 } });
    await expect(DB.importFullData(await openLegacyBackup(broken) as FullBackupData)).rejects.toThrow();
    expect(await DB.getRawStoreData('memory_nodes')).toEqual([old]);
    await DB.importFullData(await makeBackup([node]));
    expect(await DB.getRawStoreData('memory_nodes')).toEqual([node]);
});

it('restores duplicate legacy pictures across message pages from the same backup only', async () => {
    const read = vi.fn(async () => 'YQ==');
    const zip = { file: () => ({ async: read }) };
    const hooks = { cache: createRestoreImageCache(), skipDamaged: <T,>(get: () => Promise<T>) => get() };
    for (let i = 0; i < 2; i++) {
        const messages = [{ metadata: { picture: 'assets/example.png' } }];
        expect(hasLegacyPicture(messages)).toBe(true);
        await restoreAssetFilesInPlace(zip, messages, hooks);
        expect(messages[0].metadata.picture).toBe('data:image/png;base64,YQ==');
        expect(hasLegacyPicture(messages)).toBe(false);
    }
    expect(read).toHaveBeenCalledTimes(1);
    expect(createRestoreImageCache().get('example.png')).toBeUndefined();
});

it('coalesces legacy graph shards without splitting a source shard or exceeding the row limit', async () => {
    async function* oldShards() {
        for (let i = 0; i < 19; i++) yield Array.from({ length: 500 }, (_, j) => ({ id: i * 500 + j }));
    }
    const lengths = [];
    let checked = 0;
    for await (const rows of groupGraphWrites(oldShards())) {
        lengths.push(rows.length);
        for (const row of rows) expect(row.id).toBe(checked++);
    }
    expect(lengths).toEqual([8000, 1500]);
});
