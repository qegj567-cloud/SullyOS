import type { Message } from '../types';
import { trackEvent } from './analytics';
import { DB } from './db';
import { logShownInPlace } from './requestFailure';
import { buildXhsNoteLink } from './xhsNoteLink';
import { readSharedXhsNote, type ShareLink } from './xhsShareRead';
import { extractXhsNoteLink } from './webpageExtractor';

export async function sendSharedXhsNote(share: {
    link: ShareLink;
    title: string;
    serverUrl?: string;
    charId: string;
    originalShareText: string;
    originalShareUrl?: string;
    metadata?: Message['metadata'];
}, addToast: (message: string, level: 'info') => void) {
    const { note, error } = await readSharedXhsNote(share.link, share.title, share.serverUrl);
    await DB.saveMessage({
        charId: share.charId, role: 'user', type: 'xhs_card',
        content: note.title || '小红书笔记',
        metadata: { ...share.metadata, xhsNote: note, originalShareText: share.originalShareText, originalShareUrl: share.originalShareUrl },
    });
    if (note.detailStatus !== 'not_requested') {
        trackEvent('读取私聊小红书笔记详情', { 结果: note.detailStatus === 'loaded' ? '已读到' : '未读到' });
    }
    if (note.detailStatus === 'unavailable') {
        addToast(`未读到小红书笔记详情，${error}。链接已保留，可在卡片上重新获取。`, 'info');
    }
    return note;
}

/** 手动补回原卡，不走发送、触发回复或刷新其他卡片的路径。 */
export async function retrySharedXhsNote(message: Message, serverUrl: string) {
    const old = message.metadata?.xhsNote;
    if (!serverUrl || message.type !== 'xhs_card' || message.role !== 'user' || message.groupId
        || old?.detailStatus !== 'unavailable') return null;
    const link = extractXhsNoteLink(buildXhsNoteLink(old) || '');
    if (!link || link.noteId !== old.noteId) {
        trackEvent('重新获取小红书笔记详情', { 结果: '链接无效' });
        return { error: '原卡缺少有效链接，请重新复制笔记分享文案。' };
    }
    const result = await readSharedXhsNote(link, old.title, serverUrl, '重新获取');
    if (result.note.detailStatus !== 'loaded') {
        trackEvent('重新获取小红书笔记详情', { 结果: '未读到' });
        return { error: `重新获取失败，${result.error}。原卡已保留。` };
    }
    try {
        const updated = await DB.fillSharedXhsNote(message, result.note);
        trackEvent('重新获取小红书笔记详情', { 结果: updated ? '已补回' : '原卡已变更' });
        return updated ? { message: updated } : { error: '原卡已更新或删除，这次没有改动。' };
    } catch (error) {
        const cause = error instanceof DOMException && ['QuotaExceededError', 'AbortError', 'TransactionInactiveError'].includes(error.name)
            ? error.name : 'IndexedDB 写入失败';
        logShownInPlace('小红书 · 重新获取后保存卡片失败', cause);
        trackEvent('重新获取小红书笔记详情', { 结果: '保存失败' });
        return { error: `已读到详情，但本机保存失败（${cause}）。原卡已保留。` };
    }
}
