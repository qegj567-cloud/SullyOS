import { expect, it, vi } from 'vitest';
import { openDB } from './db';
import { restoreBackupTablePages } from './backupTableRestore';
import { openLegacyBackup, pendingBackupField } from './backupFormat';
import JSZip from 'jszip';
import { writeV2Backup } from '../test/fixtures/legacyBackupWriter';

async function* pages(rows: unknown[]) {
    for (let i = 0; i < rows.length; i += 300) yield rows.slice(i, i + 300);
}

it('repairs absent, changed and obsolete IDs but leaves equal edges and nested metadata untouched', async () => {
    const db = await openDB(), table = 'memory_links';
    const rows = Array.from({ length: 1030 }, (_, i) => ({
        id: 'edge' + String(i).padStart(4, '0'), sourceId: 'a', targetId: 'b',
        strength: 0.1234567890123, meta: { tags: ['a', 'b'] },
    }));
    const stale = rows.filter((_, i) => i !== 511);
    stale[2] = { ...stale[2], strength: stale[2].strength + 1e-13, targetId: 'old-target' };
    stale[1025] = { ...stale[1025], meta: { tags: ['a'] } };
    const extra = ['a', 'edge0510x', 'zz'].map(id => ({...rows[0], id}));
    await restoreBackupTablePages(db, table, pages([...stale, ...extra]), false, () => {});
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    try {
        await restoreBackupTablePages(db, table, pages(rows), true, () => {});
        expect(put.mock.calls.map(([row]) => row.id)).toEqual([rows[2].id, rows[511].id, rows[1026].id]);
        put.mockClear();
        await restoreBackupTablePages(db, table, pages(rows), true, () => {});
        expect(put).not.toHaveBeenCalled();
        const actual = await new Promise<any[]>((resolve, reject) => {
            const q = db.transaction(table).objectStore(table).getAll();
            q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
        });
        expect(actual).toEqual(rows);
        const lookup = db.transaction(table).objectStore(table).index('targetId').count('old-target');
        expect(await new Promise(resolve => { lookup.onsuccess = () => resolve(lookup.result); })).toBe(0);
    } finally { put.mockRestore(); }
    await restoreBackupTablePages(db, table, pages([]), true, () => {});
    const count = db.transaction(table).objectStore(table).count();
    expect(await new Promise(resolve => { count.onsuccess = () => resolve(count.result); })).toBe(0);
});

it('weights verification by data instead of empty fields, including albums', async () => {
    const zip = new JSZip();
    const messages = Array.from({length:100}, (_,i)=>({id:i+1,content:'hello'}));
    await writeV2Backup(zip as any, {messages, galleryImages:[{id:'g'}], memoryLinks:[], memoryNodes:[]},
        {mode:'full', limits:{maxItems:25,maxLen:2048,hardMaxLen:8192}});
    const progress = new Map<string,number>();
    await openLegacyBackup(zip as any,{onVerifyRows:(name,n,total,ratio)=>{if (n===total) progress.set(name,ratio);}});
    expect(progress.get('messages')).toBeGreaterThan(.9);
    expect(progress.get('galleryImages')).toBe(1);
});

it('detects duplicate or decreasing IDs across ZIP shards before selecting a restore strategy', async () => {
    for (const [ids, sorted] of [
        [['a','b','c'],true], [['a','b','b'],false], [['a','c','b'],false], [['a',3],false],
    ] as const) {
        const zip = new JSZip();
        await writeV2Backup(zip as any, { memoryLinks: ids.map(id => ({ id })) }, { mode: 'full', limits: { maxItems: 1, maxLen: 2048, hardMaxLen: 8192 } });
        const data = await openLegacyBackup(zip as any);
        expect(pendingBackupField(data.memoryLinks)?.orderedRows).toBe(sorted);
    }
});

it('keeps the unprocessed tail on a read failure and converges when the same backup is retried', async () => {
    const db = await openDB(), table = 'memory_links';
    const rows = Array.from({ length: 4100 }, (_, i) => ({ id: String(i).padStart(5, '0'), strength: 0.5 }));
    const extra = { id: 'tail', strength: 1 };
    await restoreBackupTablePages(db, table, pages([extra]), false, () => {});
    async function* interrupted() {
        yield rows.slice(0, 4096);
        throw new Error('Interrupted file read');
    }
    await expect(restoreBackupTablePages(db, table, interrupted(), true, () => {})).rejects.toThrow('Interrupted file read');
    const tail = db.transaction(table).objectStore(table).get('tail');
    expect(await new Promise(ok => { tail.onsuccess = () => ok(tail.result); })).toEqual(extra);
    await restoreBackupTablePages(db, table, pages(rows), true, () => {});
    const all = db.transaction(table).objectStore(table).getAll();
    expect(await new Promise(ok => { all.onsuccess = () => ok(all.result); })).toEqual(rows);
});


it('compares vector bytes and metadata, including a single float payload bit', async () => {
    const db = await openDB(), table = 'memory_vectors';
    const saved = ['a','b','c'].map(memoryId => ({ memoryId, charId: 'char', dimensions: 1,
        model: 'm', vector: new Uint8Array([1,0,192,127]) }));
    await restoreBackupTablePages(db, table, pages(saved), false, () => {});
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    try {
        await restoreBackupTablePages(db, table, pages(saved), true, () => {});
        expect(put).not.toHaveBeenCalled();
        saved[1].vector[0] = 2;
        saved[2].model = 'legacy';
        await restoreBackupTablePages(db, table, pages(saved), true, () => {});
        expect(put.mock.calls.map(([row]) => row.memoryId)).toEqual(['b','c']);
        const q = db.transaction(table).objectStore(table).getAll();
        expect(await new Promise(ok => { q.onsuccess = () => ok(q.result); })).toEqual(saved);
    } finally { put.mockRestore(); }
});
