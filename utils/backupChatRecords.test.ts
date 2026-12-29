import { expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { openLegacyBackup, pendingBackupField } from './backupFormat';
import { openDB, DB } from './db';
import { openLegacyMessageRows, prepareMessageBatches } from './backupMessageRows';
import { PAGE_BYTE_BUDGET } from './backupPageReader';
import { restoreAssetFilesInPlace } from './backupBlobs';
import { writeV2Backup } from '../test/fixtures/legacyBackupWriter';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { getXhsCardDisplay } from './xhsCardDisplay';
import { retrySharedXhsNote } from './sendSharedXhsNote';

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

it.each(['text_only', 'full'] as const)('%s 备份恢复后，小红书分享仍区分未知赞数、真实零赞和旧卡', async mode => {
    const charId = 'xhs-backup';
    const noteId = 'a'.repeat(24);
    const originalShareUrl = `https://www.xiaohongshu.com/explore/${noteId}`;
    const originalShareText = `今天想聊这篇 ${originalShareUrl}`;
    const notes = [
        { title: '旧基础卡', likes: 0 },
        { title: '旧完整卡', desc: '笔记正文', likes: 77 },
        { title: '详情未读到', likes: 0, likesKnown: false, detailStatus: 'unavailable' },
        { title: '仅分享链接', likes: 0, likesKnown: false, detailStatus: 'not_requested' },
        { title: '确实零赞', desc: '笔记正文', likes: 0, likesKnown: true, detailStatus: 'loaded' },
    ];
    const ids = [];
    for (const note of notes) {
        ids.push(await DB.saveMessage({
            charId, role: 'user', type: 'xhs_card', content: note.title,
            metadata: { originalShareUrl, originalShareText, xhsNote: { noteId, ...note } },
        }));
    }
    const before = await DB.getMessagesByIds(ids);
    const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());
    await DB.clearMessages(charId);
    expect(await DB.getMessagesByIds(ids)).toEqual([]);
    await importUserSpaces(zip);

    const restored = await DB.getMessagesByIds(ids);
    expect(restored).toEqual(before);
    expect(restored.map(row => getXhsCardDisplay(row.metadata!.xhsNote, true).likes))
        .toEqual([undefined, 77, undefined, undefined, 0]);
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
        data: { note: { desc: '恢复后补回的正文' } },
    }));
    try {
        const result = await retrySharedXhsNote(restored[2], 'https://bridge.test/api');
        expect(result?.message).toMatchObject({
            id: restored[2].id, timestamp: restored[2].timestamp,
            metadata: { originalShareText, originalShareUrl, xhsNote: { detailStatus: 'loaded', desc: '恢复后补回的正文' } },
        });
        expect((await DB.getMessagesByIds(ids)).map(row => row.id)).toEqual(ids);
    } finally {
        fetch.mockRestore();
    }
});
