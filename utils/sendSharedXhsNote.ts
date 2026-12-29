import type { Message } from '../types';
import { trackEvent } from './analytics';
import { DB } from './db';
import { normalizeXhsLiteDetail, XhsMcpClient } from './xhsMcpClient';
import type { extractXhsNoteLink } from './webpageExtractor';

type ShareLink = NonNullable<ReturnType<typeof extractXhsNoteLink>>;

/** Each send records what was available for this specific share. */
async function readSharedXhsNote(link: ShareLink, shareTitle: string, serverUrl?: string) {
    const base = { ...link, title: shareTitle, likesKnown: false };
    if (!serverUrl) return { ...base, detailStatus: 'not_requested' as const };

    try {
        const result = await XhsMcpClient.getNoteDetail(serverUrl, link.url, link.xsecToken, { loadAllComments: true });
        if (result.success && result.data) {
            const { likes, detailReadStatus, ...detail } = normalizeXhsLiteDetail(result.data);
            if (detailReadStatus !== 'loaded') {
                return { ...base, title: shareTitle || detail.title, detailStatus: 'unavailable' as const };
            }
            return {
                ...detail,
                noteId: link.noteId,
                url: link.url,
                xsecToken: detail.xsecToken || link.xsecToken,
                xsecSource: link.xsecSource || detail.xsecSource,
                title: shareTitle || detail.title,
                ...(detail.likesKnown && { likes }),
                detailStatus: 'loaded' as const,
            };
        }
    } catch {
        // The pasted title and original link can still be sent when the service is unavailable.
    }
    return { ...base, detailStatus: 'unavailable' as const };
}

export async function sendSharedXhsNote(share: {
    link: ShareLink;
    title: string;
    serverUrl?: string;
    charId: string;
    originalShareText: string;
    originalShareUrl?: string;
    metadata?: Message['metadata'];
}, addToast: (message: string, level: 'info') => void) {
    const note = await readSharedXhsNote(share.link, share.title, share.serverUrl);
    await DB.saveMessage({
        charId: share.charId, role: 'user', type: 'xhs_card',
        content: note.title || '小红书笔记',
        metadata: { ...share.metadata, xhsNote: note, originalShareText: share.originalShareText, originalShareUrl: share.originalShareUrl },
    });
    if (note.detailStatus !== 'not_requested') {
        trackEvent('读取私聊小红书笔记详情', { 结果: note.detailStatus === 'loaded' ? '已读到' : '未读到' });
    }
    if (note.detailStatus === 'unavailable') {
        addToast('未读到小红书笔记详情，已保留分享链接，可点卡片查看原帖。', 'info');
    }
    return note;
}
