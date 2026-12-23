import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoryTheaterMask, TrackerEntry } from '../types';
import { collectBlobRefs, readBlobsIndex, restoreAssetFilesInPlace, restoreBlobsFromZip, writeBlobsToZip } from './backupBlobs';
import { extractImagesInPlace, stripBackupImages } from './backupExport';
import { assembleV2Backup, writeV2Backup } from './backupFormat';
import { streamBackupArrayStore } from './backupStoreStreaming';
import { rewriteBlobRefs } from './blobDedupe';
import { runBlobGc } from './blobGc';
import { deleteBlobRefIfUnreferenced, getBlobForRef, putImageBlob, restoreBlobRef } from './blobRef';
import { DB, openDB, openSpaceDB } from './db';
import { photoMediaRow } from './photoMediaRows';
import { removeSharedBlob } from './sharedBlobPool';
import { scanPictures } from './spaceManager';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';

const OLD_PHOTO = 'data:image/png;base64,QUJD';
const image = (text: string) => putImageBlob(new Blob([text], { type: 'image/png' }));
const entry = (values: Record<string, unknown>, id = 'te-1'): TrackerEntry => ({ id, trackerId: 'food', date: '2026-12-23', values, createdAt: 1, updatedAt: 2 });
const mask = (avatar?: string): StoryTheaterMask => ({ id: 'mask-1', name: '夜航员', description: '来自雨城', avatar, createdAt: 1, updatedAt: 2 });
const put = async (entries: TrackerEntry[], masks: StoryTheaterMask[]) =>
    commitSpaceRows(await openDB(), { tracker_entries: entries, story_theater_masks: masks }, true);
const stored = async () => {
    const db = await openDB();
    return { entries: await readSpaceStore(db, 'tracker_entries'), masks: await readSpaceStore(db, 'story_theater_masks') };
};
const bytes = async (token: string) => (await getBlobForRef(token))?.text();
const forget = async (...tokens: string[]) => {
    for (const token of tokens) { await removeSharedBlob(token.slice('blobref:'.length)); expect(await getBlobForRef(token)).toBeNull(); }
};

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }]);
    await put([], []);
});

/** 单用户包：读库、抽图、写 ZIP、读回、写库，和 OSContext 的导出导入用同一批函数。 */
async function packSingle(mode: 'full' | 'text_only' | 'media_only') {
    const zip = new JSZip(), refs = new Set<string>(), prewrittenStores: Record<string, any> = {};
    const fields = mode === 'media_only'
        ? { tracker_entries: 'trackerPhotos', story_theater_masks: 'storyMaskAvatars' }
        : { tracker_entries: 'trackerEntries', story_theater_masks: 'storyTheaterMasks' };
    let files = 0;
    for (const [store, field] of Object.entries(fields)) {
        prewrittenStores[field] = await streamBackupArrayStore(zip as any, store, field, {
            onSerialized: text => collectBlobRefs(text, refs),
            transform: item => {
                if (mode === 'text_only') return stripBackupImages(item);
                const row = mode === 'media_only' ? photoMediaRow(store, item) : item;
                if (row) extractImagesInPlace(row, dataUrl => {
                    const path = `assets/old_${files++}.png`;
                    zip.file(path, dataUrl.split(',')[1], { base64: true });
                    return path;
                });
                return row;
            },
        });
    }
    await writeV2Backup(zip as any, { collaborationBackupMode: mode }, { mode, prewrittenStores });
    expect((await writeBlobsToZip(zip as any, refs, getBlobForRef)).missing).toEqual([]);
    return JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }), { checkCRC32: true });
}
async function restoreSingle(zip: JSZip) {
    const data = await assembleV2Backup(zip as any, JSON.parse(await zip.file('manifest.json')!.async('string')));
    await restoreBlobsFromZip(zip as any, await readBlobsIndex(zip as any), restoreBlobRef);
    await DB.importFullData(data as any, { beforeWrite: rows => restoreAssetFilesInPlace(zip as any, rows, { skipDamaged: read => read() }) });
}
const packSpaces = async (mode: 'full' | 'text_only' | 'media_only') =>
    JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer(), { checkCRC32: true });

describe.each([
    ['单用户', packSingle, restoreSingle],
    ['多用户', packSpaces, async (zip: JSZip) => { await importUserSpaces(zip as any); }],
] as const)('%s备份里的打卡照片和剧场人物头像', (_name, pack, restore) => {
    it('整合备份恢复后两种图都在，旧的 base64 照片也在', async () => {
        const photo = await image('photo'), avatar = await image('avatar');
        const entries = [entry({ meal: photo, mood: '5' }), entry({ meal: OLD_PHOTO }, 'te-2')];
        await put(entries, [mask(avatar)]);
        const zip = await pack('full');
        await put([], []);
        await forget(photo, avatar);
        await restore(zip);
        expect(await stored()).toEqual({ entries, masks: [mask(avatar)] });
        expect([await bytes(photo), await bytes(avatar)]).toEqual(['photo', 'avatar']);
    });

    it('文字包不带图；媒体包只补同编号记录里空着的图，不盖后来的修改、不新建记录', async () => {
        const photo = await image('photo-2'), avatar = await image('avatar-2');
        await put([entry({ meal: photo, dessert: OLD_PHOTO, memo: '早餐' }), entry({ meal: photo }, 'te-deleted'), entry({ memo: '没有照片' }, 'te-plain')], [mask(avatar)]);
        const text = await pack('text_only'), media = await pack('media_only');
        await put([], []);
        await forget(photo, avatar);

        await restore(text);
        const bare = await stored();
        expect(bare.entries.find(row => row.id === 'te-1')!.values).toEqual({ meal: '', dessert: '', memo: '早餐' });
        expect(bare.masks[0].avatar).toBe('');

        const replaced = await image('photo-new');
        const plain = entry({ memo: '没有照片' }, 'te-plain');
        await put([entry({ meal: '', dessert: replaced, memo: '改过' }), plain], [mask('')]);
        await restore(media);
        expect(await stored()).toEqual({
            entries: [entry({ meal: photo, dessert: replaced, memo: '改过' }), plain], masks: [mask(avatar)],
        });
        expect([await bytes(photo), await bytes(avatar)]).toEqual(['photo-2', 'avatar-2']);
    });
});

it('多用户包迁入为独立用户时两种图照样能读', async () => {
    const photo = await image('photo-3'), avatar = await image('avatar-3');
    await put([entry({ meal: photo })], [mask(avatar)]);
    const [space] = await importUserSpaces(await packSpaces('full') as any, false, { asNewUsers: true });
    const db = await openSpaceDB(space.id);
    const [row] = await readSpaceStore(db, 'tracker_entries'), [person] = await readSpaceStore(db, 'story_theater_masks');
    expect([await bytes(row.values.meal), await bytes(person.avatar)]).toEqual(['photo-3', 'avatar-3']);
});

describe('正在被打卡记录和剧场人物引用的图', () => {
    it('孤儿清理和「没人引用才删」都不动它', async () => {
        const photo = await image('photo-4'), avatar = await image('avatar-4'), orphan = await image('orphan');
        await put([entry({ meal: photo })], [mask(avatar)]);
        expect(await deleteBlobRefIfUnreferenced(photo)).toBe(false);
        expect(await deleteBlobRefIfUnreferenced(avatar)).toBe(false);
        vi.spyOn(navigator.locks, 'query').mockResolvedValue({ held: [{ name: 'sully-user-space-session:default', mode: 'shared', clientId: 'this-page' }], pending: [] });
        expect((await runBlobGc({ minAgeMs: 0 })).aborted).toBe(false);
        vi.restoreAllMocks();
        expect([await bytes(photo), await bytes(avatar), await getBlobForRef(orphan)]).toEqual(['photo-4', 'avatar-4', null]);
    });

    it('合并重复图片时一起改成保留的那个令牌', async () => {
        const keep = await image('same'), photo = await image('same'), avatar = await image('same');
        await put([entry({ meal: photo })], [mask(avatar)]);
        await rewriteBlobRefs(new Map([[photo, keep], [avatar, keep]]));
        expect(await stored()).toEqual({ entries: [entry({ meal: keep })], masks: [mask(keep)] });
    });

    it('空间管家列得出来', async () => {
        const photo = await image('photo-5'), avatar = await image('avatar-5');
        await put([entry({ meal: photo }), entry({ meal: OLD_PHOTO }, 'te-2')], [mask(avatar)]);
        const found = (await scanPictures([])).filter(({ source }) => ['tracker_entries', 'story_theater_masks'].includes(source.store));
        expect(found.map(({ handle, title, category, missing }) => ({ token: handle === photo || handle === avatar, title, category, missing }))).toEqual(expect.arrayContaining([
            { token: true, title: '打卡照片', category: 'handbook', missing: false },
            { token: false, title: '打卡照片', category: 'handbook', missing: false },
            { token: true, title: '头像', category: 'date', missing: false },
        ]));
        expect(found).toHaveLength(3);
    });
});
