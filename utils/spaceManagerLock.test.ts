import { beforeEach, expect, it } from 'vitest';
import { AppID, type Message } from '../types';
import { APP_LOCKS_KEY } from './appLock';
import { putImageBlob } from './blobRef';
import { CONTENT_FAVORITES_INDEX_ASSET_ID, saveGalleryImageContentFavorite, saveMessageContentFavorite } from './contentFavorites';
import { DB, openDB } from './db';
import { picturePreview, scanPictures } from './spaceManager';
import { commitSpaceRows } from './userSpaceData';

beforeEach(async () => {
    localStorage.clear();
    await commitSpaceRows(await openDB(), { messages: [], assets: [], gallery: [] }, true);
});

function lock(targetId: string, kind: 'app' | 'chat' = 'app') {
    const at = Date.now();
    localStorage.setItem(APP_LOCKS_KEY, JSON.stringify([{ kind, targetId, byCharId: 'owner', at, until: at + 60000 }]));
}

const group = { id: 'group', name: '群聊' };
const picture = () => putImageBlob(new Blob(['group photo'], { type: 'image/png' }));
async function groupImage(): Promise<Message> {
    const message = { charId: 'owner', groupId: group.id, role: 'assistant', type: 'image', content: await picture(), timestamp: 100 } as const;
    return { ...message, id: await DB.saveMessage(message) };
}

it('群聊合并收藏保留群归属，原消息删除后群聊锁也遮住快照和同文件的其他令牌', async () => {
    const message = await groupImage();
    // 金丝雀与正式版共用数据库。模拟金丝雀保存过的群聊合并收藏。
    await DB.saveAssetRaw(CONTENT_FAVORITES_INDEX_ASSET_ID, { version: 1, items: [{
        id: 'group-snapshot', kind: 'chat', groupId: group.id, charId: message.charId, charName: group.name,
        messageId: message.id, sourceTimestamp: 100, favoritedAt: 110,
        conversation: [{ messageId: message.id, role: message.role, timestamp: message.timestamp,
            type: message.type, content: message.content, senderName: '甲' }],
    }] });
    // 正式版再收藏一条私聊消息，写回整个索引也不能丢掉原来的群聊锁归属。
    await saveMessageContentFavorite({ id: 88, charId: 'other', role: 'user', type: 'text', content: '文字', timestamp: 120 }, '乙');
    await DB.deleteMessage(message.id);
    await DB.saveGalleryImage({ id: 'alias', charId: 'other', url: await picture(), timestamp: 110 });
    const items = await scanPictures([]);
    expect(items).toHaveLength(2);
    expect(items.find(p => p.category === 'favorites')?.source).toMatchObject({ charId: 'owner', group: group.id });
    lock(AppID.GroupChat);
    expect(await scanPictures([])).toHaveLength(0);
    for (const item of items) expect(await picturePreview(item)).toBeUndefined();
});

it('群聊单图只剩独立收藏时仍受群聊锁保护', async () => {
    const message = await groupImage();
    await saveMessageContentFavorite(message, group.name);
    await DB.deleteMessage(message.id);
    expect(await scanPictures([])).toMatchObject([{ category: 'favorites', protected: true, source: { charId: 'owner' } }]);
    lock(AppID.GroupChat);
    expect(await scanPictures([])).toHaveLength(0);
});

it('独立图片先于索引被读到，也按原角色筛选并遵循对应私聊锁', async () => {
    const image = { id: 'photo', charId: 'owner', url: await picture(), timestamp: 100 };
    await DB.saveGalleryImage(image);
    await saveGalleryImageContentFavorite(image, '甲');
    await DB.deleteGalleryImage(image.id);
    lock('other', 'chat');
    expect(await scanPictures([])).toMatchObject([{ category: 'favorites', protected: true, source: { charId: 'owner' } }]);
    lock('owner', 'chat');
    expect(await scanPictures([])).toHaveLength(0);
});
