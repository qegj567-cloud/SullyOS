import JSZip from 'jszip';
import { expect, it } from 'vitest';
import type { FullBackupData, GalleryImage } from '../types';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';
import { assembleV2Backup, writeV2Backup } from '../test/fixtures/legacyBackupWriter';

const image: GalleryImage = {
    id: 'photo', charId: 'role', sourceMessageId: 7, timestamp: 12,
    url: 'data:image/png;base64,AQID', review: '原来的评论',
};

it('个人媒体包只给相符的相册空位补图，保留新的评论、其他照片和已清理状态', async () => {
    const db = await openSpaceDB('default');
    const empty = { ...image, url: '', review: '最新的评论' };
    const keep = [
        { ...empty, id: 'a', sourceMessageId: 8 },
        { ...empty, id: 'b', charId: 'another' },
        { ...empty, id: 'c', timestamp: 18 },
        { ...empty, id: 'd', url: 'data:image/png;base64,BAUG' },
        { ...empty, id: 'e' },
    ];
    const legacy = { ...empty, id: 'legacy', sourceMessageId: undefined };
    await commitSpaceRows(db, { gallery: [...keep, empty, legacy] }, true);
    const galleryImages = [
        ...['a', 'b', 'c', 'd', 'cleaned'].map(id => ({ ...image, id })),
        { ...legacy, url: image.url }, image,
    ];
    const zip = new JSZip();
    await writeV2Backup(zip, { galleryImages, collaborationBackupMode: 'media_only' });
    const saved = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }), { checkCRC32: true });
    const manifest = JSON.parse(await saved.file('manifest.json')!.async('string'));
    await DB.importFullData(await assembleV2Backup(saved, manifest) as FullBackupData);
    // A legacy empty patch must not clear the album either.
    await DB.importFullData({ timestamp: 1, version: 2, mediaAssets: [], galleryImages: [] });
    expect(await readSpaceStore(db, 'gallery')).toEqual([
        ...keep, { ...legacy, url: image.url }, { ...empty, url: image.url },
    ]);
});

it('全部用户的文字包保留相册空位，旧媒体包不会在已清理的空间重建照片和消息', async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_gallery', name: '乙' }]);
    const left = await openSpaceDB('default'), right = await openSpaceDB('u_gallery');
    const other = { ...image, charId: 'other' };
    for (const [db, photo] of [[left, image], [right, other]] as const) {
        const message = { id: photo.sourceMessageId, charId: photo.charId, role: 'user', type: 'image', content: photo.url, timestamp: 11 };
        await commitSpaceRows(db, { messages: [message], gallery: [photo] }, true);
    }
    const media = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'all')).arrayBuffer());
    const text = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'all')).arrayBuffer());
    await importUserSpaces(text);
    expect(await readSpaceStore(left, 'gallery')).toEqual([image]);
    for (const db of [left, right]) await commitSpaceRows(db, { messages: [], gallery: [] }, true); // 恢复到没有这些内容的设备，本机有的图会留下
    await importUserSpaces(text);
    expect(await readSpaceStore(left, 'gallery')).toEqual([{ ...image, url: '' }]);
    expect(await readSpaceStore(right, 'gallery')).toEqual([{ ...other, url: '' }]);
    await commitSpaceRows(left, { messages: [], gallery: [] }, true);
    await importUserSpaces(media);
    expect(await readSpaceStore(left, 'gallery')).toEqual([]);
    expect(await readSpaceStore(left, 'messages')).toEqual([]);
    expect(await readSpaceStore(right, 'gallery')).toEqual([other]);
    expect(await readSpaceStore(right, 'messages')).toMatchObject([{ id: 7, content: other.url }]);
});
