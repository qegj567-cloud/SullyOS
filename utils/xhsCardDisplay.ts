import type { XhsNote } from './realtimeContext';

export function getXhsCardDisplay(note: Partial<XhsNote>, fromUser: boolean) {
    // 旧版基础卡写了占位的 0；单凭这张卡分不清当时没配详情，还是抓取失败。
    const legacyShareOnly = fromUser && !note.detailStatus && note.likesKnown === undefined
        && !note.author && !note.authorId && !note.desc && !note.coverUrl && !note.comments?.length
        && !note.likes && !note.collects && !note.commentCount && !note.shareCount;
    const detailHint = note.detailStatus === 'unavailable' ? '未读到笔记详情'
        : note.detailStatus === 'not_requested' || legacyShareOnly ? '仅含分享信息' : '';
    const likes = !detailHint && note.likesKnown !== false && typeof note.likes === 'number'
        && Number.isFinite(note.likes) && note.likes >= 0 ? note.likes : undefined;
    return { detailHint, likes };
}
