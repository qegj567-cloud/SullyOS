import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackEvent } from './analytics';
import { DB } from './db';
import { extractXhsNoteLink } from './webpageExtractor';
import { retrySharedXhsNote, sendSharedXhsNote } from './sendSharedXhsNote';
import { normalizeMessageContent } from './messageFormat';

vi.mock('./analytics', async importOriginal => ({
    ...await importOriginal<typeof import('./analytics')>(),
    trackEvent: vi.fn(),
}));

const link = extractXhsNoteLink('https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa?xsec_source=pc_share')!;
const bridge = 'https://bridge.test/api';
const share = { link, title: '分享标题', originalShareUrl: link.url, originalShareText: '分享标题 ' + link.url, charId: 'repeat-share', serverUrl: bridge };

describe('private chat shares of the same XHS note', () => {
    afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

    it('keeps each send independent when details disappear and later return', async () => {
        const reply = (note: object) => Response.json({ success: true, data: { note: { note_id: link.noteId, ...note } } });
        const fetch = vi.spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(reply({ desc: '笔记正文', liked_count: '77', user: { nickname: '作者' } }))
            .mockResolvedValueOnce(reply({ title: '接口只返回标题' }))
            .mockResolvedValueOnce(reply({ desc: '笔记正文', liked_count: '0' }))
            .mockResolvedValueOnce(reply({ desc: '点赞数未公开' }));

        const toast = vi.fn();
        const first = await sendSharedXhsNote(share, toast);
        expect(toast).not.toHaveBeenCalled();
        const second = await sendSharedXhsNote(share, toast);
        expect(toast).toHaveBeenCalledWith(expect.stringContaining('未读到小红书笔记详情'), 'info');
        const zero = await sendSharedXhsNote(share, toast);
        const hidden = await sendSharedXhsNote(share, toast);
        expect(first).toMatchObject({ ...link, title: '分享标题', desc: '笔记正文', likes: 77, detailStatus: 'loaded' });
        expect(second).toMatchObject({ ...link, title: '分享标题', detailStatus: 'unavailable', likesKnown: false });
        expect(second).not.toHaveProperty('likes');
        expect(zero).toMatchObject({ detailStatus: 'loaded', likesKnown: true, likes: 0 });
        expect(hidden).toMatchObject({ detailStatus: 'loaded', likesKnown: false });
        expect(hidden).not.toHaveProperty('likes');
        expect(fetch).toHaveBeenCalledTimes(4);
        expect(toast).toHaveBeenCalledTimes(1);
        const messages = await DB.getMessagesByCharId(share.charId);
        expect(messages.map(m => m.metadata.xhsNote)).toEqual([first, second, zero, hidden]);
        expect(messages[1].metadata).toMatchObject({ originalShareUrl: link.url, originalShareText: share.originalShareText });
        expect(vi.mocked(trackEvent).mock.calls.filter(([event]) => event === '读取私聊小红书笔记详情')).toEqual(
            ['已读到', '未读到', '已读到', '已读到'].map(结果 => ['读取私聊小红书笔记详情', { 结果 }])
        );
    });

    it('keeps the original link on a failed read and skips reading when disabled', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
        const toast = vi.fn();
        expect(await sendSharedXhsNote({ ...share, serverUrl: undefined }, toast)).toEqual({ ...link, title: '分享标题', likesKnown: false, detailStatus: 'not_requested' });
        expect(fetch).not.toHaveBeenCalled();
        expect(toast).not.toHaveBeenCalled();
        expect(vi.mocked(trackEvent).mock.calls.some(([event]) => event === '读取私聊小红书笔记详情')).toBe(false);
        expect(await sendSharedXhsNote(share, toast)).toEqual({ ...link, title: '分享标题', likesKnown: false, detailStatus: 'unavailable' });
        expect(toast).toHaveBeenCalledTimes(1);
    });

    it('only confirms that the link was kept after the message is actually saved', async () => {
        const toast = vi.fn();
        vi.spyOn(DB, 'saveMessage').mockRejectedValue(new Error('storage unavailable'));
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ success: false }));
        await expect(sendSharedXhsNote(share, toast)).rejects.toThrow('storage unavailable');
        expect(toast).not.toHaveBeenCalled();
        expect(trackEvent).not.toHaveBeenCalled();
    });

    const saveFailedCard = async () => {
        const id = await DB.saveMessage({
            charId: 'retry-xhs', type: 'xhs_card', role: 'user', content: '原分享',
            metadata: { originalShareText: '看看这篇', originalShareUrl: link.url,
                xhsNote: { ...link, title: '原分享', likesKnown: false, detailStatus: 'unavailable' } },
        });
        return (await DB.getMessageById(id))!;
    };
    const success = () => Response.json({ success: true, data: { note: {
        title: '接口标题', desc: '补回的正文', liked_count: 0, user: { nickname: '作者' },
    } } });

    it('重新获取只补原卡，保留分享原文、顺序和并发变更，后续上下文能读到正文', async () => {
        const original = await saveFailedCard();
        const before = await DB.getMessagesByCharId(original.charId);
        const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () => {
            await DB.updateMessageMetadata(original.id, prev => ({ ...prev, anotherChange: true }));
            return success();
        });
        const result = await retrySharedXhsNote(original, bridge);
        const current = await DB.getMessageById(original.id);
        expect(current).toEqual(result?.message);
        expect(current).toMatchObject({
            ...original, metadata: { ...original.metadata, anotherChange: true,
                xhsNote: { ...link, title: '原分享', desc: '补回的正文', likes: 0, likesKnown: true, detailStatus: 'loaded' } },
        });
        expect(normalizeMessageContent(current!, '角色', '我')).toContain('补回的正文');
        expect(await DB.getMessagesByCharId(original.charId)).toHaveLength(before.length);
        expect(await retrySharedXhsNote(current!, bridge)).toBeNull();
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(trackEvent).toHaveBeenCalledWith('重新获取小红书笔记详情', { 结果: '已补回' });
    });

    it('失败、删除和另一窗口已经补回时均不覆盖，禁用和其他来源不发请求', async () => {
        const original = await saveFailedCard();
        const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ error: 'PRIVATE' }, { status: 429 }))
            .mockResolvedValueOnce(success()).mockResolvedValueOnce(success()).mockResolvedValueOnce(success());
        expect(await retrySharedXhsNote(original, '')).toBeNull();
        expect(await retrySharedXhsNote({ ...original, role: 'assistant' }, bridge)).toBeNull();
        expect(await retrySharedXhsNote({ ...original, groupId: 'group' }, bridge)).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
        expect((await retrySharedXhsNote(original, bridge))?.error).toContain('HTTP 429');
        expect(await DB.getMessageById(original.id)).toEqual(original);
        await DB.deleteMessage(original.id);
        expect((await retrySharedXhsNote(original, bridge))?.message).toBeUndefined();
        expect(await DB.getMessageById(original.id)).toBeNull();
        const next = await saveFailedCard();
        const [a, b] = await Promise.all([retrySharedXhsNote(next, bridge), retrySharedXhsNote(next, bridge)]);
        expect([a, b].filter(result => result?.message)).toHaveLength(1);
        expect(JSON.stringify(vi.mocked(trackEvent).mock.calls)).not.toMatch(/PRIVATE|看看这篇|原分享|HTTP|xiaohongshu|retry-xhs/);
    });

    it('写入失败不显示补回成功', async () => {
        const original = await saveFailedCard();
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(success());
        vi.spyOn(DB, 'fillSharedXhsNote').mockRejectedValueOnce(new DOMException('private', 'QuotaExceededError'));
        expect((await retrySharedXhsNote(original, bridge))?.error).toContain('QuotaExceededError');
        expect(await DB.getMessageById(original.id)).toEqual(original);
        expect(trackEvent).toHaveBeenCalledWith('重新获取小红书笔记详情', { 结果: '保存失败' });
    });
});
