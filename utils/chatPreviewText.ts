import type { Message } from '../types';
import { plainChatText } from './chatPlainText';
import { cleanBubbleText } from './sanitize';

/** Media references are storage identifiers, not user-visible message summaries. */
export const chatPreviewText = (message: Pick<Message, 'type' | 'content'> & { role?: Message['role'] }): string => {
    if (message.type === 'image') return '[图片]';
    if (message.type === 'emoji') return '[表情]';
    if (message.type === 'friend_feed_share_card') return '[分享好友圈帖子]';
    if (message.type === 'social_card') return '[分享帖子]';
    if (message.type === 'social_profile_card') return '[分享 Spark 主页]';
    // 正文整句就是一个方括号里的占位文字，原样给
    if (message.type === 'app_shortcut_card' || message.type === 'invite_card') return message.content;
    if (/^(blobref:|data:image\/|blob:)/i.test(message.content)) return '[图片]';
    // 双语消息只预览原文，分隔标记和译文留给私聊页解析。
    const original = plainChatText(message.content.split('%%BILINGUAL%%')[0]);
    return cleanBubbleText(original, { keepVoiceCues: message.role === 'user' }) || '[消息]';
};
