import { expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { openLegacyBackup, pendingBackupField, writeV2Backup } from './backupFormat';
import { openDB, DB } from './db';
import { isPlainBackupMessage, openLegacyMessageRows, prepareMessageBatches } from './backupMessageRows';
import { PAGE_BYTE_BUDGET } from './backupPageReader';
import { restoreAssetFilesInPlace } from './backupBlobs';

it('rewrites only changed numeric message IDs after expanding old image references', async () => {
    const expected = [
        { id: 2, charId: 'c', type: 'text', content: '原文', metadata: { tone: ['轻声'] } },
        { id: 10, charId: 'c', type: 'image', content: 'assets/photo.png' },
        { id: 100, charId: 'c', type: 'score_card', content: '{ "cover": "data:image/png;base64,YQ==" }' },
    ];
    const zip = new JSZip();
    zip.file('assets/photo.png', 'a');
    await writeV2Backup(zip, { characters: [], messages: structuredClone(expected) }, {
        mode: 'full', limits: { maxItems: 1, maxLen: 4096, hardMaxLen: 65536 },
    });
    const restore = async () => {
        const data = await openLegacyBackup(zip);
        expect(pendingBackupField(data.messages)?.orderedRows).toBe(true);
        await DB.importFullData(data as any, { beforeWriteOnlyForLegacyPictures: true,
            beforeWrite: (rows: any) => restoreAssetFilesInPlace(zip, rows, { skipDamaged: read => read() }) });
    };
    await restore();
    const db = await openDB();
    const tx = db.transaction('messages', 'readwrite'), store = tx.objectStore('messages');
    store.delete(2); store.put({ ...expected[2], content: '已编辑' }); store.put({ id: 9, charId: 'c', content: '包外旧消息' });
    await new Promise<void>((ok, fail) => { tx.oncomplete = () => ok(); tx.onabort = () => fail(tx.error); });
    const writes: any[] = [];
    const original = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function(this: IDBObjectStore, row, key) {
        if (this.name === 'messages') writes.push(row.id);
        return original.call(this, row, key);
    });
    try {
        await restore();
        expect(writes).toEqual([2,100]);
        expect(await DB.getRawStoreData('messages')).toEqual([
            expected[0], { ...expected[1], content: 'data:image/png;base64,YQ==' }, expected[2],
        ]);
        writes.length = 0;
        await restore();
        expect(writes).toEqual([]);
    } finally { spy.mockRestore(); }
});

it('keeps unordered legacy duplicates in archive order and preserves unrelated messages in merge imports', async () => {
    const zip = new JSZip();
    await writeV2Backup(zip, { messages: [
        { id: 7, content: 'first' }, { id: 5, content: 'other' }, { id: 7, content: 'last' },
    ] }, { mode: 'full', limits: { maxItems: 1, maxLen: 4096, hardMaxLen: 65536 } });
    const data = await openLegacyBackup(zip);
    expect(pendingBackupField(data.messages)?.orderedRows).toBe(false);
    const db = await openDB(), tx = db.transaction('messages', 'readwrite');
    tx.objectStore('messages').put({ id: 200, content: 'keep' });
    await new Promise<void>((ok, fail) => { tx.oncomplete = () => ok(); tx.onabort = () => fail(tx.error); });
    await DB.importFullData(data as any);
    expect(await DB.getRawStoreData('messages')).toEqual(expect.arrayContaining([
        { id: 200, content: 'keep' }, { id: 7, content: 'last' }, { id: 5, content: 'other' },
    ]));
});

it('retains archive order for unsharded JSON and releases rows after reading', async () => {
    for (const [ids, ordered] of [[[2, 10, 100], true], [[7, 5, 7], false]] as const) {
        const rows = ids.map(id => ({ id }));
        const source = await openLegacyMessageRows(rows);
        expect(source.orderedRows).toBe(ordered);
        const restored = [];
        for await (const page of source.pages()) restored.push(...page.map(row => row.id));
        expect(restored).toEqual(ids);
        expect(rows.every(row => row === undefined)).toBe(true);
    }
});

it('budgets nested, repeated, oversized and unknown ZIP pictures before hydrating either import mode', async () => {
    const sizeOf = (path: string) => path === 'assets/big' ? PAGE_BYTE_BUDGET : path === 'assets/a' ? 1024 : undefined;
    for (const mediaOnly of [false, true]) {
        const input = [
            {content:'assets/a'}, {metadata:{list:['assets/a']}}, {content:'text'},
            {content:'assets/big'}, {content:'assets/unknown'}, {content:'end'},
        ];
        const hydrated: number[] = [], writes: number[] = [];
        async function* source() { yield input; }
        const open = async (batch: any[]) => { hydrated.push(batch.length); };
        for await (const batch of prepareMessageBatches(source(), mediaOnly ? undefined : open, true, sizeOf)) writes.push(batch.length);
        expect(writes).toEqual([3,1,1,1]);
        expect(hydrated).toEqual(mediaOnly ? [] : [3,1,1]);
        expect(input.every(x => x === undefined)).toBe(true);
    }
});

it('gives an oversized restored photo its own write and releases processed input slots', async () => {
    const input = [{ content: 'one' }, { content: 'assets/large.png' }, { content: 'three' }];
    const hydrate = vi.fn(async ([row]) => { row.content = 'x'.repeat(PAGE_BYTE_BUDGET); });
    const counts = [];
    async function* source() { yield input; }
    for await (const batch of prepareMessageBatches(source(), hydrate, true)) counts.push(batch.length);
    expect(counts).toEqual([1,1,1]);
    expect(input.every(x => x === undefined)).toBe(true);
    expect(hydrate).toHaveBeenCalledTimes(1);
});

it('keeps format-sensitive strings, nested media, snapshot expiry and binary fields on the existing media path', () => {
    expect(isPlainBackupMessage({content:'ordinary', metadata:{ read:true }}, false)).toBe(true);
    expect(isPlainBackupMessage({content:'blobref:img_1'}, false)).toBe(true);
    expect(isPlainBackupMessage({content:'blobref:img_1'}, true)).toBe(false);
    expect(isPlainBackupMessage({metadata:{cameraSnapshotRef:null}}, true)).toBe(false);
    expect(isPlainBackupMessage({metadata:{nested:{a:'data:image/png;base64,A'}}}, false)).toBe(false);
    expect(isPlainBackupMessage({content:'{"card":"value"}'}, false, true)).toBe(false);
    expect(isPlainBackupMessage({content:'some blobref:img_1'}, false, true)).toBe(false);
    expect(isPlainBackupMessage({assetId:'shared'}, false, true)).toBe(false);
    expect(isPlainBackupMessage({attachment:new Uint8Array(4)}, false, true)).toBe(false);
});
