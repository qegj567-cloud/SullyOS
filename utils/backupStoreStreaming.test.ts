import { expect, it, vi } from 'vitest';
import type { FullBackupData } from '../types';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { matchesStoredGraph, memoryGraphStores, openBackupReadSnapshot } from './backupReadSnapshot';
import { createBackupArchive } from './backupArchive';
import { streamBackupArrayStore, streamBackupVectors } from './backupStoreStreaming';
import { collectBlobRefs, createRestoreImageCache, hasLegacyPicture, restoreAssetFilesInPlace } from './backupBlobs';
import { groupGraphWrites } from './backupPageWriter';
import { assembleV2Backup, openLegacyBackup, pendingBackupField, writeV2Backup } from './backupFormat';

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

it('全备份分批读连接并保留原始精度，跨片零丢失，旧导入器可直接还原', async () => {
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
    const zip = createBackupArchive();
    let result;
    try { result = await streamBackupArrayStore(zip, 'memory_links', 'memoryLinks'); }
    finally { boundedRead.mockRestore(); }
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

it('逐条转换之后的序列化仍收集图片令牌，跳过记录不计入 manifest', async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('gallery', 'readwrite');
        const store = tx.objectStore('gallery'); store.clear();
        store.put({ id: 'g1', url: 'blobref:kept_picture' });
        store.put({ id: 'g2', url: 'blobref:skipped_picture' });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    const zip = createBackupArchive();
    const tokens = new Set<string>();
    const result = await streamBackupArrayStore(zip, 'gallery', 'galleryImages', {
        transform: item => item.id === 'g1' ? item : undefined,
        onSerialized: json => collectBlobRefs(json, tokens),
    });
    expect(result.count).toBe(1);
    expect([...tokens]).toEqual(['blobref:kept_picture']);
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

it('转换失败直接拒绝整次备份，不把半张表伪装为完成', async () => {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('gallery', 'readwrite');
        tx.objectStore('gallery').put({ id: 'failing-record', url: 'blobref:test_failure' });
        tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
    });
    const zip = createBackupArchive();
    await expect(streamBackupArrayStore(zip, 'gallery', 'galleryImages', {
        transform: () => { throw new Error('test transformation failure'); },
    })).rejects.toThrow('test transformation failure');
});

it('向量只扫描一次，单条跨过 4 MiB 边界时保留视图偏移和原始位模式', async () => {
    const words = new Uint32Array(1024 * 1024 + 4);
    words.fill(0x7fc00001); // distinct NaN payload, preserved as raw bytes
    words[words.length - 2] = 0x80000000;
    const bytes = new Uint8Array(words.buffer, 4, words.byteLength - 8);
    const scan = vi.spyOn(DB, 'streamRawStoreData').mockImplementation(async (_store, visit) => {
        await visit({ memoryId: 'a', charId: 'c', vector: [1] });
        await visit({ memoryId: 'b', charId: 'c', vector: bytes });
    });
    const zip = createBackupArchive();
    try {
        const prewrittenVectors = await streamBackupVectors(zip);
        expect(scan).toHaveBeenCalledTimes(1);
        await writeV2Backup(zip, {}, { prewrittenVectors });
    } finally { scan.mockRestore(); }
    const loaded = await JSZip.loadAsync(await (await zip.generateBlob()).arrayBuffer(), { checkCRC32: true });
    const index = JSON.parse(await loaded.file('stores/memory_vectors.index.json')!.async('string'));
    expect(index[1]).toMatchObject({ memoryId: 'b', byteOffset: 4, byteLength: bytes.length, dimensions: bytes.length / 4 });
    const bin = await loaded.file('stores/memory_vectors.bin')!.async('uint8array');
    expect(Buffer.compare(Buffer.from(bin.subarray(4)), Buffer.from(bytes))).toBe(0);
});

it('skips identical graphs only after comparing every stored field across pages', async () => {
    const db = await openDB();
    const rows = Array.from({ length: 517 }, (_, i) => ({
        id: String(i).padStart(4, '0'), sourceId: 'a', targetId: 'b', strength: 0.12345678901234,
        additional: { tags: [i] },
    }));
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('memory_links', 'readwrite');
        const store = tx.objectStore('memory_links');
        store.clear();
        for (const row of rows) store.put(row);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
    });
    async function* pages() { yield rows.slice(0, 300); yield rows.slice(300); }
    const matches = () => matchesStoredGraph(db, 'memory_links', rows.length, pages, () => {});
    expect(await matches()).toBe(true);
    rows[508].additional.tags.push(2);
    expect(await matches()).toBe(false);
    rows[508].additional.tags.pop();
    rows[516].strength += 1e-13;
    expect(await matches()).toBe(false);
    rows.pop();
    expect(await matches()).toBe(false);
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
