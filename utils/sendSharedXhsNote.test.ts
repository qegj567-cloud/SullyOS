import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackEvent } from './analytics';
import { DB } from './db';
import { extractXhsNoteLink } from './webpageExtractor';
import { sendSharedXhsNote } from './sendSharedXhsNote';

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
});
