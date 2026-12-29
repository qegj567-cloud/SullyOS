import JSZip from 'jszip';
import { expect, it } from 'vitest';
import type { SongSheet } from '../types';
import { getContentFavoriteById, resolveContentFavorite, saveGalleryImageContentFavorite } from './contentFavorites';
import { DB, openSpaceDB } from './db';
import { readScheduleCover } from './scheduleCover';
import { putSharedImage } from './spaceAssets';
import { cleanPictures, groupScheduleCovers, scanPictures } from './spaceManager';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';

it('日程头图随整合备份或文字加媒体恢复，共用文件和已清除的日期保持不变', async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }]);
    const db = await openSpaceDB('default');
    const charId = 'schedule-backup';
    const days = ['2026-12-01','2026-12-02','2026-12-03'];
    const day = (date: string) => ({
        id: charId + '_' + date, charId, date, generatedAt: 1, slots: [{ startTime: '10:00', activity: '散步' }],
    });
    await DB.saveDailySchedule({ ...day(days[0]), coverImage: 'data:image/png;base64,AQID' });
    await DB.saveDailySchedule(day(days[1]));
    await DB.saveDailySchedule(day(days[2]));
    const latest = (await scanPictures([])).find(p => p.source.key === day(days[2]).id)!;
    expect((await cleanPictures([latest], [])).removed).toBe(1);
    const pack = async (mode: 'full'|'text_only'|'media_only') =>
        JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer(), { checkCRC32: true });
    const full = await pack('full'), text = await pack('text_only'), media = await pack('media_only');
    for (const archives of [[full], [text, media]]) {
        await commitSpaceRows(db, { daily_schedule: [], blob_assets: [] }, true);
        for (const archive of archives) await importUserSpaces(archive);
        const restored = (await scanPictures([])).filter(p => p.source.charId === charId);
        expect(groupScheduleCovers(restored)).toMatchObject([{ scheduleDays: 2, missing: false }]);
        expect(restored[0].handle).toBe(restored[1].handle);
        expect(await DB.getDailySchedule(charId, days[2])).toEqual({ ...day(days[2]), coverImage: '' });
        expect(await readScheduleCover(db, charId)).toBeNull();
    }
});

it('空间管家清理后重新打包，已清理的图不随包迁移，独立收藏、歌词和音频仍能恢复', async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_manager', name: '乙' }]);
    const db = await openSpaceDB('default');
    const empty = { characters: [], gallery: [], messages: [], songs: [], assets: [], daily_schedule: [] };
    await commitSpaceRows(db, empty, true);
    const charId = 'removed-character';
    const image = (bytes: string) => putSharedImage(new Blob([bytes], { type: 'image/png' }));
    const photo = await image('discard-photo-bytes');
    const cover = await image('discard-cover-bytes');
    const saved = await image('keep-favorite-bytes');
    const sourceMessageId = await DB.saveMessage({ charId, role: 'user', type: 'image', content: photo, timestamp: 100 });
    await DB.saveGalleryImage({ id: 'photo', charId, url: photo, sourceMessageId, timestamp: 101 });
    const independent = { id: 'saved', charId, url: saved, timestamp: 102 };
    await DB.saveGalleryImage(independent);
    const favorite = await saveGalleryImageContentFavorite(independent, '甲');
    await DB.deleteGalleryImage(independent.id);

    const audio = {
        assetKey: 'acestep_123', mimeType: 'audio/mpeg', generatedAt: 200, provider: 'ace-step',
        promptHash: 'abc', tagsUsed: 'pop', lyricsLineCount: 1,
    } as const;
    const song: SongSheet = {
        id: 'song', title: '春天', collaboratorId: charId, createdAt: 104, lastActiveAt: 201,
        genre: 'pop', mood: 'happy', status: 'completed', comments: [], coverStyle: 'blue', coverImage: cover, audio,
        lines: [{ id: 'line', authorId: 'user', content: '今天开花了', section: 'verse', timestamp: 105 }],
    };
    await DB.saveAssetRaw(audio.assetKey, {
        blob: new Blob(['keep-audio-bytes'], { type: audio.mimeType }), mimeType: audio.mimeType, createdAt: 200, lastUsedAt: 201,
    });
    await DB.saveSong(song);

    const selected = (await scanPictures([])).filter(({ source }) =>
        (source.store === 'gallery' && source.key === 'photo') || (source.store === 'songs' && source.key === song.id));
    expect(selected).toHaveLength(2);
    expect(selected.every(picture => !picture.protected)).toBe(true);
    await cleanPictures(selected, []);
    expect(await DB.getMessageById(sourceMessageId)).toBeNull();
    expect(await DB.getGalleryImageById('photo')).toBeNull();

    const archive = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer(), { checkCRC32: true });
    const parts = await Promise.all(Object.values(archive.files).filter(file => !file.dir).map(file => file.async('string')));
    const contents = parts.join('\n');
    for (const removed of [photo, cover, 'discard-photo-bytes', 'discard-cover-bytes']) expect(contents).not.toContain(removed);
    expect(contents).toContain('keep-favorite-bytes');
    expect(contents).toContain('keep-audio-bytes');

    await commitSpaceRows(db, empty, true);
    await importUserSpaces(archive);
    expect(await DB.getMessageById(sourceMessageId)).toBeNull();
    expect(await DB.getGalleryImageById('photo')).toBeNull();
    const [restored] = await DB.getAllSongs();
    expect(restored).toMatchObject({ id: song.id, lines: song.lines, audio });
    expect(restored.coverImage).toBeFalsy();
    expect(await (await DB.getAssetRaw(audio.assetKey)).blob.text()).toBe('keep-audio-bytes');
    const restoredFavorite = await getContentFavoriteById(favorite.id);
    expect(restoredFavorite).toBeTruthy();
    expect(await resolveContentFavorite(restoredFavorite!)).toMatchObject({ imageUrl: saved, reference: { source: 'favorite_asset' } });
});
