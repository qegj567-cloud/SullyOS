// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Message, SocialPost } from '../types';

const h = vi.hoisted(() => ({ os: {} as Record<string, any>, dirty: vi.fn(), track: vi.fn() }));
vi.mock('../context/OSContext', async importOriginal => ({ ...await importOriginal<typeof import('../context/OSContext')>(), useOS: () => h.os }));
vi.mock('./amsgStateSync', async importOriginal => ({ ...await importOriginal<typeof import('./amsgStateSync')>(), markAmsgStateDirty: h.dirty }));
vi.mock('./analytics', async importOriginal => ({ ...await importOriginal<typeof import('./analytics')>(), trackEvent: h.track }));

import SocialApp from '../apps/SocialApp';
import MessageItem from '../components/chat/MessageItem';
import { DB, openDB } from './db';
import { putImageBlob, isBlobRef } from './blobRef';
import { ChatPrompts } from './chatPrompts';
import { chatPreviewText } from './chatPreviewText';
import { searchableChatMessageText } from './chatMessageSearch';
import { buildReplySnapshotContent } from './applyAssistantPostProcessing';
import { normalizeMessageContent } from './messageFormat';
import { buildGroupHistoryBlock } from './groupChat/prompts';
import { messageLogText } from './groupChat/format';
import { sparkProfileShare, sparkProfileShareText } from './sparkShare';

const charA = { id: 'char-a', name: '阿一', avatar: '' } as any;
const charB = { id: 'char-b', name: '阿二', avatar: '' } as any;
const user = { name: '小明', avatar: '', bio: '' } as any;
const group = { id: 'g-spark', name: '深夜茶话会', members: ['char-a', 'char-b'], createdAt: 1 } as any;

const PROFILE_TEXT = `[用户分享了自己的 Spark 主页]
昵称: 晚风
Spark 号: 10240816
简介: 收集傍晚的云
关注: 86 | 粉丝: - | 获赞与收藏: -`;

const clear = async (...stores: string[]) => {
    const db = await openDB();
    await Promise.all(stores.map(store => new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        tx.objectStore(store).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    })));
};

describe('从 Spark 分享到聊天', () => {
    let host: HTMLDivElement;
    let root: Root;
    let avatar: string;
    const button = (text: string) => [...document.querySelectorAll('button')].find(node => node.getAttribute('aria-label') === text || node.textContent?.trim() === text);
    const click = async (text: string) => {
        const target = button(text);
        expect(target, text).toBeTruthy();
        await act(async () => { target!.click(); });
    };
    const open = async (posts: SocialPost[] = []) => {
        for (const post of posts) await DB.saveSocialPost(post);
        await act(async () => { root.render(React.createElement(SocialApp)); });
        await vi.waitFor(async () => { await act(async () => {}); expect(host.textContent).toContain(posts[0]?.title ?? '点击刷新推荐流'); });
    };

    beforeEach(async () => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
        await clear('messages', 'social_posts');
        avatar = await putImageBlob(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }));
        await DB.saveAsset('spark_social_profile', JSON.stringify({ name: '晚风', avatar, bio: '收集傍晚的云', followingCount: '86' }));
        localStorage.setItem('spark_user_id', '10240816');
        h.dirty.mockReset(); h.track.mockReset();
        Element.prototype.scrollTo ??= () => {}; // jsdom 没有这个方法
        h.os = { closeApp() {}, characters: [charA, charB], updateCharacter() {}, apiConfig: {}, addToast: vi.fn(), userProfile: user, groups: [group], characterGroups: [], realtimeConfig: {} };
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });
    afterEach(async () => {
        await act(async () => { root.unmount(); });
        host.remove();
        vi.restoreAllMocks();
    });
    const openMe = async () => {
        await open();
        const nav = [...host.querySelectorAll('button')].at(-1)!;
        await act(async () => { nav.click(); });
        expect(host.textContent).toContain('10240816');
    };

    it('主页发给角色：私聊里多一条卡片，头像只存引用，云端快照标记待更新', async () => {
        await openMe();
        await click('分享主页');
        await click('阿一');
        await vi.waitFor(() => expect(h.os.addToast).toHaveBeenCalledWith('分享成功', 'success'));
        const [message] = await DB.getMessagesByCharId('char-a', true);
        expect(message).toMatchObject({ role: 'user', type: 'social_profile_card', content: PROFILE_TEXT,
            metadata: { sparkProfile: { name: '晚风', avatar, sparkId: '10240816', bio: '收集傍晚的云', followingCount: '86', followerCount: '-', likeCount: '-' } } });
        expect(message.groupId).toBeUndefined();
        expect(h.dirty.mock.calls.map(([snapshot]) => snapshot.char.id)).toEqual(['char-a']);
        expect(h.track).toHaveBeenCalledWith('分享 Spark 主页到聊天', { 对象: '私聊' });
        expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it('主页发到群聊：写进群消息，群里每位成员的云端快照都标记待更新', async () => {
        await openMe();
        await click('分享主页');
        await click('深夜茶话会');
        await vi.waitFor(() => expect(h.os.addToast).toHaveBeenCalledWith('分享成功', 'success'));
        expect(await DB.getGroupMessages(group.id)).toEqual([expect.objectContaining({ charId: 'user', role: 'user', type: 'social_profile_card', content: PROFILE_TEXT })]);
        expect(h.dirty.mock.calls.map(([snapshot]) => snapshot.char.id)).toEqual(['char-a', 'char-b']);
    });

    it('资料里是整张 base64 的旧头像，写进消息前换成图片引用', async () => {
        await DB.saveAsset('spark_social_profile', JSON.stringify({ name: '晚风', avatar: 'data:image/png;base64,BAUG', bio: '' }));
        await openMe();
        await click('分享主页');
        await click('阿一');
        await vi.waitFor(async () => expect(await DB.getMessagesByCharId('char-a', true)).toHaveLength(1));
        expect(isBlobRef((await DB.getMessagesByCharId('char-a', true))[0].metadata.sparkProfile.avatar)).toBe(true);
    });

    it('没选对象就关掉不写任何消息；编辑资料时不提供分享', async () => {
        await openMe();
        await click('分享主页');
        await click('关闭');
        expect(await DB.getMessagesByCharId('char-a', true)).toEqual([]);
        await click('编辑资料');
        expect(button('分享主页')).toBeUndefined();
    });

    it('写入失败时提示并把原因写进日志', async () => {
        const failure = new Error('磁盘已满');
        vi.spyOn(DB, 'saveMessage').mockRejectedValue(failure);
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        await openMe();
        await click('分享主页');
        await click('阿一');
        await vi.waitFor(() => expect(h.os.addToast).toHaveBeenCalledWith('分享失败', 'error'));
        expect(logged.mock.calls.flat()).toContain(failure);
        expect(h.dirty).not.toHaveBeenCalled();
    });

    it('帖子发到群聊：群聊历史读得到标题、正文和评论，用户自己的名字带标注', async () => {
        const post: SocialPost = { id: 'p1', authorName: '晚风', authorAvatar: '', title: '傍晚', content: '今天的云很低', images: ['2728'], likes: 1, isCollected: false, isLiked: false,
            comments: [{ id: 'c1', authorName: '路过的猫', content: '好看', likes: 0 } as any], timestamp: 1, tags: [], authorType: 'user' };
        await open([post]);
        await act(async () => { ([...host.querySelectorAll('*')].reverse().find(node => node.textContent === '傍晚') as HTMLElement).click(); });
        const shareIcon = [...host.querySelectorAll('button')].find(node => node.className.includes('-m-2') && node.querySelector('svg.text-slate-800'))!;
        await act(async () => { shareIcon.click(); });
        await click('深夜茶话会');
        await vi.waitFor(async () => expect(await DB.getGroupMessages(group.id)).toHaveLength(1));
        const messages = await DB.getGroupMessages(group.id);
        expect(messages[0]).toMatchObject({ type: 'social_card', metadata: { post: { id: 'p1' } } });
        const { text } = buildGroupHistoryBlock(messages, [charA, charB], [], '小明', 3, { hideTimestamps: true });
        const shared = '[用户分享了 Spark 笔记]\n楼主: 晚风 (用户)\n标题: 傍晚\n内容: 今天的云很低\n热评: 路过的猫: 好看';
        expect(text).toBe('用户: ' + shared);
        // 同一张卡片在私聊里：系统里的名字是「小明」，仍认得出楼主是用户；角色自己的马甲另有标注
        const read = () => ChatPrompts.buildMessageHistory([{ ...messages[0], charId: 'char-a', groupId: undefined }], 50, { ...charA, timeAwarenessEnabled: false }, user, []).apiMessages[0].content;
        localStorage.setItem('spark_char_handles', '{}');
        expect(read()).toContain(shared + '\n(注意：这条 Spark 笔记是用户本人发的。)');
        localStorage.setItem('spark_char_handles', JSON.stringify({ 'char-a': [{ id: 'x', handle: '路过的猫' }] }));
        expect(read()).toContain('热评: 路过的猫 (你自己的马甲): 好看');
        expect(buildReplySnapshotContent(messages[0])).toBe('[分享帖子]');
    });
});

describe('主页卡片在聊天里', () => {
    const share = sparkProfileShare({ name: '晚风', avatar: 'https://example.com/a.png', bio: ' 收集傍晚的云 ', followingCount: '86' }, '10240816');
    const card = { id: 1, charId: 'char-a', role: 'user', type: 'social_profile_card', content: sparkProfileShareText(share), timestamp: 1, metadata: { sparkProfile: share } } as Message;
    const render = (message: Message) => renderToStaticMarkup(React.createElement(MessageItem, {
        msg: message, isFirstInGroup: true, isLastInGroup: true, charAvatar: '', charName: '阿一', userAvatar: '', onLongPress: vi.fn(), onReply: vi.fn(),
        activeTheme: { id: 't', name: 'T', type: 'preset', user: { textColor: '#fff', backgroundColor: '#8b5cf6' }, ai: { textColor: '#111', backgroundColor: '#fff' } },
        selectionMode: false, isSelected: false, onToggleSelect: vi.fn(),
    } as any));

    it('私聊、群聊、群话题整理和归档读到同一段文字', () => {
        const { apiMessages } = ChatPrompts.buildMessageHistory([card], 50, { ...charA, timeAwarenessEnabled: false }, user, []);
        expect(apiMessages).toEqual([{ role: 'user', content: `[聊天] ${PROFILE_TEXT}` }]);
        expect(buildGroupHistoryBlock([card], [charA], [], '小明', 3, { hideTimestamps: true }).text).toBe(`用户: ${PROFILE_TEXT}`);
        expect(messageLogText(card)).toBe(PROFILE_TEXT);
        expect(normalizeMessageContent(card, '阿一', '小明')).toBe(PROFILE_TEXT);
        expect(sparkProfileShareText({ ...share, bio: '' })).toContain('简介: (未填写)');
    });

    it('没有 metadata 时按文字显示，不崩溃', () => {
        const markup = render({ ...card, metadata: undefined });
        expect(markup).toContain('用户分享了自己的 Spark 主页');
        expect(markup).toContain('10240816');
    });

    it('卡片显示主页信息，列表摘要是短句，搜索只认卡片上的字', () => {
        const markup = render(card);
        expect(markup).toContain('data-card-kind="social_profile_card"');
        for (const text of ['晚风', 'Spark 号：10240816', '收集傍晚的云', '>86<', '>-<']) expect(markup).toContain(text);
        expect(markup).not.toMatch(/12\.5k|8902/); // 页面上的默认数不进卡片
        expect(markup).not.toContain('用户分享了');
        expect(chatPreviewText(card)).toBe('[分享 Spark 主页]');
        expect(buildReplySnapshotContent(card)).toBe('[分享 Spark 主页]');
        expect(searchableChatMessageText(card)).toBe('晚风 10240816 收集傍晚的云');
    });
});
