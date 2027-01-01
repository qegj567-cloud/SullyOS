import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GalleryImage, Message } from '../types';
import { DB, openDB } from './db';
import JSZip from 'jszip';
import { stripBackupImages } from './backupExport';
import { collectBlobRefs, readBlobsIndex, restoreBlobsFromZip } from './backupBlobs';
import { claimSaveFailureNotice } from './saveFailureNotice';
import { getBlobForRef, deleteBlobRef, restoreBlobRef } from './blobRef';
import {
    CONTENT_FAVORITES_INDEX_ASSET_ID,
    contentFavoriteIdForMessage,
    favoriteImageAssetId,
    listContentFavorites,
    removeContentFavoriteById,
    resolveContentFavorite,
    saveGalleryImageContentFavorite,
    saveMessageContentFavorite,
    saveConversationContentFavorite,
    saveGroupConversationContentFavorite,
} from './contentFavorites';
import { readLegacyFullData } from '../test/fixtures/legacyBackupWriter';
import { assembleV2Backup, writeV2Backup, writeBlobsToZip } from '../test/fixtures/legacyBackupWriter';

const CHAR_ID = 'content-favorite-test-char';

const message = (overrides: Partial<Message> = {}): Message => ({
    id: 701,
    charId: CHAR_ID,
    role: 'assistant',
    type: 'text',
    content: '只存在于原消息里的正文',
    timestamp: 100,
    ...overrides,
});

beforeEach(async () => {
    await DB.deleteAsset(CONTENT_FAVORITES_INDEX_ASSET_ID).catch(() => undefined);
    await DB.clearMessages(CHAR_ID).catch(() => undefined);
    const images = await DB.getGalleryImages(CHAR_ID).catch(() => []);
    await Promise.all(images.map(image => DB.deleteGalleryImage(image.id)));
});

describe('content favorites reference index', () => {
    it.each(['full', 'text_only'])('keeps a selected conversation after source deletion and %s ZIP restoration', async mode => {
        const user = message({ id: 901, role: 'user', content: '值得纪念的约定' });
        const reply = message({ id: 902, content: '我会记得', timestamp: 101 });
        const picture = message({ id: 903, type: 'image', content: 'data:image/png;base64,QUJDREVGRw==', timestamp: 102 });
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            [user, reply, picture].forEach(row => tx.objectStore('messages').put(row));
            tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
        });
        const selected = [picture, reply, user, user, message({ id: 904, charId: 'another', content: '不可串进收藏' })];
        const saved = await saveConversationContentFavorite(selected, CHAR_ID, 'Sully', '小明');
        await saveConversationContentFavorite(selected, CHAR_ID, 'Sully', '小明');
        expect(await listContentFavorites()).toHaveLength(1);
        expect(saved.conversation?.map(entry => entry.messageId)).toEqual([901, 902, 903]);
        expect(saved.conversation?.map(entry => entry.senderName)).toEqual(['小明', 'Sully', 'Sully']);
        expect(saved.snapshot?.content).toContain('我会记得');
        expect(saved.snapshot?.content).not.toContain('不可串进收藏');
        const imageRef = saved.conversation![2].content;
        expect(imageRef).toMatch(/^blobref:/);
        await DB.clearMessages(CHAR_ID);
        expect(await DB.getMessageById(user.id)).toBeFalsy();
        const data = mode === 'full' ? await readLegacyFullData() : {
            contentFavoritesIndex: stripBackupImages(await DB.getAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID)),
        };
        const zip = new JSZip();
        const refs = new Set<string>();
        await writeV2Backup(zip, data as any, { onSerialized: json => collectBlobRefs(json, refs) });
        if (mode === 'full') await writeBlobsToZip(zip, refs, getBlobForRef);
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        await DB.deleteAsset(CONTENT_FAVORITES_INDEX_ASSET_ID);
        await deleteBlobRef(imageRef);
        await DB.saveAssetRaw('unrelated-asset', { keep: true });
        await DB.importFullData(await assembleV2Backup(loaded, JSON.parse(await loaded.file('manifest.json')!.async('string'))) as any);
        if (mode === 'full') await restoreBlobsFromZip(loaded, await readBlobsIndex(loaded), restoreBlobRef);
        const restored = (await listContentFavorites())[0];
        expect(restored.kind).toBe('chat');
        if (restored.kind !== 'chat') throw new Error('wrong kind');
        expect(restored.conversation?.slice(0, 2)).toEqual(saved.conversation?.slice(0, 2));
        const resolved = await resolveContentFavorite(restored);
        expect('message' in resolved && resolved.message?.content).toContain('值得纪念的约定');
        if (mode === 'full') expect(await getBlobForRef(restored.conversation![2].content)).not.toBeNull();
        else {
            expect(restored.conversation![2].content).toBe('');
            expect(await DB.getAssetRaw('unrelated-asset')).toEqual({ keep: true });
        }
        await removeContentFavoriteById(restored.id);
        expect(await listContentFavorites()).toEqual([]);
    });
    it('keeps a lightweight chat snapshot readable after the original is deleted', async () => {
        const sourceId = await DB.saveMessage({
            charId: CHAR_ID,
            role: 'assistant',
            type: 'text',
            content: '只存在于原消息里的正文',
        });
        const source = message({ id: sourceId });
        await saveMessageContentFavorite(source, 'Sully');

        const items = await listContentFavorites();
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({
            kind: 'chat',
            messageId: source.id,
            charId: CHAR_ID,
        });
        expect(items[0].kind === 'chat' && items[0].snapshot?.content).toBe(source.content);

        await DB.deleteMessage(source.id);
        const resolved = await resolveContentFavorite((await listContentFavorites())[0]);
        expect('message' in resolved && resolved.message?.content).toBe(source.content);
        expect('sourceAvailable' in resolved && resolved.sourceAvailable).toBe(false);
    });

    it('deduplicates the same image across chat and gallery without storing media', async () => {
        const url = 'data:image/png;base64,QUJDREVGRw==';
        const sourceMessageId = await DB.saveMessage({
            charId: CHAR_ID,
            role: 'assistant',
            type: 'image',
            content: url,
        });
        const sourceMessage = message({ id: sourceMessageId, type: 'image', content: url });
        const galleryImage: GalleryImage = {
            id: 'favorite-gallery-702',
            charId: CHAR_ID,
            url,
            timestamp: 101,
        };

        await DB.saveGalleryImage(galleryImage);
        await saveMessageContentFavorite(sourceMessage, 'Sully');
        const linkedFromChat = (await listContentFavorites())[0];
        expect(linkedFromChat.kind === 'image' ? linkedFromChat.references : []).toHaveLength(2);
        await saveGalleryImageContentFavorite(galleryImage, 'Sully');

        const items = await listContentFavorites();
        expect(items).toHaveLength(1);
        expect(items[0]).toMatchObject({ kind: 'image', id: contentFavoriteIdForMessage(sourceMessage) });
        expect(items[0].kind === 'image' && items[0].references).toHaveLength(2);
        const retainedAssetId = favoriteImageAssetId(items[0].kind === 'image' ? items[0].fingerprint : '');
        const rawIndex = JSON.stringify(await DB.getAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID));
        expect(rawIndex).not.toContain(url);
        expect(rawIndex).not.toContain('base64');
        expect(await DB.getAssetRaw(retainedAssetId)).toBeNull();

        await DB.deleteMessage(sourceMessage.id);
        expect(await DB.getAssetRaw(retainedAssetId)).toBeNull();
        await DB.deleteGalleryImage(galleryImage.id);

        const retained = (await listContentFavorites())[0];
        const resolved = await resolveContentFavorite(retained);
        expect(resolved.favorite.kind).toBe('image');
        expect('imageUrl' in resolved && resolved.imageUrl).toBe(url);
        expect('reference' in resolved && resolved.reference?.source).toBe('favorite_asset');
        expect(await DB.getAssetRaw(retainedAssetId)).toMatchObject({ imageUrl: url });

        // If the same live image returns later, ownership moves back to that source and
        // the temporary favorite-owned media row is removed instead of duplicating it.
        await DB.saveGalleryImage(galleryImage);
        await saveGalleryImageContentFavorite(galleryImage, 'Sully');
        expect(await DB.getAssetRaw(retainedAssetId)).toBeNull();
        await DB.deleteGalleryImage(galleryImage.id);
        expect(await DB.getAssetRaw(retainedAssetId)).toMatchObject({ imageUrl: url });

        await removeContentFavoriteById(retained.id);
        expect(await DB.getAssetRaw(retainedAssetId)).toBeNull();
    });
});

describe('收藏名单读取失败', () => {
    afterEach(() => { vi.restoreAllMocks(); });
    /** 只让收藏名单读不出来，其余资源照常读。 */
    const breakIndexRead = (cause: Error) => {
        const read = DB.getAssetRaw;
        vi.spyOn(DB, 'getAssetRaw').mockImplementation(async id => {
            if (id === CONTENT_FAVORITES_INDEX_ASSET_ID) throw cause;
            return read(id);
        });
    };

    it('不写库、不覆盖原有收藏，并带上原始错误', async () => {
        await saveMessageContentFavorite(message(), 'Sully');
        const cause = new Error('Internal error opening backing store');
        breakIndexRead(cause);
        const save = vi.spyOn(DB, 'saveAssetRaw');

        const blocked = { message: '无法读取收藏，请稍后重试', cause };
        await expect(saveMessageContentFavorite(message({ id: 702 }), 'Sully')).rejects.toMatchObject(blocked);
        await expect(saveConversationContentFavorite([message({ id: 703 })], CHAR_ID, 'Sully', '小明')).rejects.toMatchObject(blocked);
        await expect(saveGalleryImageContentFavorite({ id: 'g', charId: CHAR_ID, url: 'data:image/png;base64,QQ==', timestamp: 1 }, 'Sully')).rejects.toMatchObject(blocked);
        await expect(removeContentFavoriteById('x')).rejects.toMatchObject(blocked);
        await expect(listContentFavorites()).rejects.toMatchObject(blocked);
        expect(save).not.toHaveBeenCalled();

        vi.restoreAllMocks();
        expect((await listContentFavorites()).map(item => item.kind === 'chat' && item.messageId)).toEqual([701]);
    });

    it('删除消息和相册图片会中止，原件保留，没人接住时有书面提示', async () => {
        const url = 'data:image/png;base64,QUJDREVGRw==';
        const id = await DB.saveMessage({ charId: CHAR_ID, role: 'assistant', type: 'image', content: url });
        await DB.saveGalleryImage({ id: 'kept-image', charId: CHAR_ID, url, timestamp: 1 });
        await saveMessageContentFavorite(message({ id, type: 'image', content: url }), 'Sully');
        breakIndexRead(new Error('read failed'));

        const failure = await DB.deleteMessage(id).then(() => null, error => error);
        expect(failure).toBeInstanceOf(Error);
        expect(claimSaveFailureNotice(failure)).toBe('无法读取收藏，已取消删除');
        await expect(DB.clearMessages(CHAR_ID)).rejects.toThrow('已取消删除');
        await expect(DB.deleteGalleryImage('kept-image')).rejects.toThrow('已取消删除');

        vi.restoreAllMocks();
        expect((await DB.getMessageById(id))?.content).toBe(url);
        expect((await DB.getGalleryImageById('kept-image'))?.url).toBe(url);
    });
});

describe('仅恢复文字备份后，已收藏图片的原图是空的', () => {
    const url = 'data:image/png;base64,QUJDREVGRw==';
    const gallery: GalleryImage = { id: 'text-only-image', charId: CHAR_ID, url, timestamp: 1 };
    /** 收藏一张聊天和相册里都有的图，再像文字备份那样把两处原图置空。 */
    const seed = async () => {
        const id = await DB.saveMessage({ charId: CHAR_ID, role: 'assistant', type: 'image', content: url });
        await DB.saveGalleryImage(gallery);
        const favorite = await saveMessageContentFavorite(message({ id, type: 'image', content: url }), 'Sully');
        await DB.updateMessage(id, '');
        await DB.saveGalleryImage({ ...gallery, url: '' });
        return { id, favorite };
    };
    afterEach(() => { vi.restoreAllMocks(); });

    it.each(['单条', '多选', '清空'])('%s删除放行，收藏和引用原样保留，相册补回图片后能再看到', async way => {
        const { id, favorite } = await seed();
        const text = await DB.saveMessage({ charId: CHAR_ID, role: 'user', type: 'text', content: '一起删的文字' });
        if (way === '单条') await DB.deleteMessage(id);
        else if (way === '多选') await DB.deleteMessages([text, id]);
        else await DB.clearMessages(CHAR_ID);
        expect(await DB.getMessageById(id)).toBeNull();
        expect(await listContentFavorites()).toEqual([favorite]);

        await DB.saveGalleryImage(gallery);
        expect(await resolveContentFavorite(favorite)).toMatchObject({ imageUrl: url, reference: { source: 'gallery' } });
    });

    it('相册里的空图可以删；有一处读取失败时仍中止', async () => {
        const { id, favorite } = await seed();
        const cause = new Error('read failed');
        vi.spyOn(DB, 'getGalleryImageById').mockRejectedValue(cause);
        await expect(DB.deleteMessage(id)).rejects.toMatchObject({ message: '无法读取已收藏的图片，已取消删除', cause });
        expect(await DB.getMessageById(id)).not.toBeNull();
        vi.restoreAllMocks();
        await DB.deleteGalleryImage(gallery.id);
        expect(await DB.getGalleryImageById(gallery.id)).toBeNull();
        expect(await listContentFavorites()).toEqual([favorite]);
    });
});

describe('群聊收藏', () => {
    const GROUP_ID = 'content-favorite-test-group';
    const putRows = async (rows: Message[]) => {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            rows.forEach(row => tx.objectStore('messages').put(row));
            tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
        });
    };

    it('单条收藏记下群和发言人，文字备份恢复后还在，并能认回群里的原消息', async () => {
        const source = message({ id: 1201, groupId: GROUP_ID, content: '群里的一句话' });
        await putRows([source]);
        await saveMessageContentFavorite(source, '周末群', { senderName: 'Sully' });
        const saved = (await listContentFavorites())[0];
        expect(saved).toMatchObject({ kind: 'chat', groupId: GROUP_ID, charName: '周末群', senderName: 'Sully', charId: CHAR_ID });
        expect(saved.id).toBe(contentFavoriteIdForMessage(source));

        const backup = stripBackupImages(await DB.getAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID));
        await DB.deleteAsset(CONTENT_FAVORITES_INDEX_ASSET_ID);
        await DB.saveAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID, backup);
        const restored = (await listContentFavorites())[0];
        expect(restored).toMatchObject({ groupId: GROUP_ID, senderName: 'Sully' });
        const resolved = await resolveContentFavorite(restored);
        expect('sourceAvailable' in resolved && resolved.sourceAvailable).toBe(true);
    });

    it('多选合并收藏只收这个群，每条带自己的发言人', async () => {
        const rows = [
            message({ id: 1301, groupId: GROUP_ID, charId: 'user', role: 'user', content: '大家好' }),
            message({ id: 1302, groupId: GROUP_ID, charId: 'member-a', content: '你好' }),
            message({ id: 1303, groupId: GROUP_ID, charId: 'member-b', content: '晚上好' }),
        ];
        await putRows(rows);
        const names: Record<string, string> = { user: '小明', 'member-a': '甲', 'member-b': '乙' };
        const saved = await saveGroupConversationContentFavorite(
            [...rows, message({ id: 1304, groupId: 'another-group', content: '别的群' })],
            { id: GROUP_ID, name: '周末群' }, m => names[m.charId],
        );
        expect(saved).toMatchObject({ groupId: GROUP_ID, charName: '周末群', messageId: 1301 });
        expect(saved.conversation?.map(entry => entry.senderName)).toEqual(['小明', '甲', '乙']);
        expect(saved.snapshot?.content).not.toContain('别的群');
        const resolved = await resolveContentFavorite(saved);
        expect('sourceAvailable' in resolved && resolved.sourceAvailable).toBe(true);
    });

    it('群里的图片引用带上群编号', async () => {
        const picture = message({ id: 1401, groupId: GROUP_ID, type: 'image', content: 'https://example.com/group-picture.png' });
        await putRows([picture]);
        await saveMessageContentFavorite(picture, '周末群', { senderName: 'Sully' });
        const saved = (await listContentFavorites())[0];
        expect(saved.kind === 'image' && saved.references).toEqual([{ source: 'chat', charId: CHAR_ID, messageId: 1401, groupId: GROUP_ID }]);
    });

    it('私聊收藏不带群字段', async () => {
        const source = message({ id: 1501 });
        await putRows([source]);
        await saveMessageContentFavorite(source, 'Sully');
        const saved = (await listContentFavorites())[0];
        expect(saved).not.toHaveProperty('groupId');
        expect(saved).not.toHaveProperty('senderName');
    });
});
