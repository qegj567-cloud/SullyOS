import type { Message } from '../types';
import { plainChatText } from './chatPlainText';
import { getVoiceTranscript, normalizeMessageContent } from './messageFormat';
import { cleanBubbleText } from './sanitize';
import { matchesFuzzy, normalizeSearchText, searchTerms } from './textSearch';

export type SearchableChatMessage = Pick<Message, 'type' | 'content'> & Partial<Message>;

/** 卡片正文里会写到双方的名字；不关心名字的地方不用传。 */
export interface ChatMessageNames { char: string; user: string }

const EMOJI_DIRECTIVE_PATTERN = /(?:\[\[?\s*(?:表情|emoji)\s*[:：][^\]\r\n]*\]\]?|［\s*(?:表情|emoji)\s*[:：][^］\r\n]*］|【\s*(?:表情|emoji)\s*[:：][^】\r\n]*】)/giu;
const MEDIA_CONTENT_PATTERN = /^(?:blobref:|blob:|data:|assets\/)/i;

/** Removes model-facing emoji commands so their English names do not crowd out real chat hits. */
const stripEmojiDirectivesFromSearchText = (value: string): string => (
    value.replace(EMOJI_DIRECTIVE_PATTERN, ' ')
);

const joinText = (...parts: unknown[]): string => parts
    .filter((part): part is string | number => (typeof part === 'string' && !!part.trim()) || typeof part === 'number')
    .join(' ');

const forwardPreviewText = (content: string): string => {
    try {
        const preview = JSON.parse(content)?.preview;
        return Array.isArray(preview) ? joinText(...preview.map(line => plainChatText(String(line)))) : '';
    } catch {
        return ''; // 坏掉的转发卡在聊天里也显示不出内容
    }
};

// 写给模型的附注和链接不是卡片上能看到的字
const cardText = (value: string): string => {
    const text = value
        .replace(/（注：[^）]*）/g, '')
        .replace(/^(?:原始)?链接：.*$/gm, '')
        .replace(/https?:\/\/\S+/g, '')
        .trim();
    return /^[{[]\s*["{\]}]/.test(text) ? '' : text;
};

/**
 * 一条消息里用户看得到、可以拿来搜的文字；返回原样的文字，没有可搜的返回空串。
 * 图片令牌、网址、卡片内部数据和语音标记都不在里面。表情是图，不参与。
 */
export const searchableChatMessageText = (message?: SearchableChatMessage | null, names: ChatMessageNames = { char: '角色', user: '用户' }): string => {
    if (!message) return '';
    const content = typeof message.content === 'string' ? message.content : '';
    const meta = message.metadata || {};
    switch (message.type) {
        case 'emoji': return '';
        case 'image': return typeof meta.visionDescription === 'string' ? meta.visionDescription.trim() : '';
        case 'voice': {
            const transcript = getVoiceTranscript(message as Message);
            return MEDIA_CONTENT_PATTERN.test(transcript) ? '' : cleanBubbleText(transcript);
        }
        case 'chat_forward': return forwardPreviewText(content);
        case 'transfer': return joinText(content, meta.amount, meta.note);
        case 'social_card': return joinText(meta.post?.authorName, meta.post?.title, meta.post?.content) || content;
        case 'social_profile_card': return joinText(meta.sparkProfile?.name, meta.sparkProfile?.sparkId, meta.sparkProfile?.bio) || content;
        case 'friend_feed_share_card': {
            const share = meta.friendFeedShare;
            return share ? joinText(share.authorName, share.text, ...(share.comments || []).map((entry: any) => joinText(entry?.authorName, entry?.text))) : content;
        }
        // 下面几种卡片的正文是写给模型的，只取卡片上显示的字
        case 'friend_feed_card': {
            const note = meta.friendFeedComment;
            if (!note) return cardText(content);
            const own = note.kind === 'post' || note.kind === 'repost';
            return joinText(note.accountName, !note.kind || note.kind === 'replied' ? note.postAuthor : '', note.postExcerpt, note.replyTo, own ? '' : note.comment, note.source?.author, note.source?.text);
        }
        case 'theater_card': return joinText(meta.activity, ...(Array.isArray(meta.theater?.lines) ? meta.theater.lines.map((line: any) => line?.text) : []));
        case 'phone_card': if (meta.phoneCard) return joinText(meta.phoneCard.app, meta.phoneCard.title, meta.phoneCard.detail, meta.phoneCard.value); break;
        case 'contract_card': {
            const card = meta.contractCard;
            return card ? joinText(card.title, card.date ?? card.unlockDate, card.time, card.body) : '';
        }
        case 'interaction':
        case 'system':
        case 'secret_note': return content;
    }
    if (message.type !== 'text') {
        // 个别旧卡片的附加数据残缺，读不出文字时当没有内容，不连累整页
        try { return cardText(normalizeMessageContent(message as Message, names.char, names.user)); } catch (error) {
            console.warn('[聊天记录] 消息内容无法解析', { id: message.id, type: message.type }, error);
            return '';
        }
    }
    // 模块改写过的话，气泡默认显示的是改写后的那句
    const shown = typeof meta.sarModuleSurface?.surface === 'string' && meta.sarModuleSurface.surface.trim() || content;
    if (MEDIA_CONTENT_PATTERN.test(shown)) return '';
    const plain = stripEmojiDirectivesFromSearchText(shown);
    const spoken = /<[语語]音/.test(plain) ? plainChatText(plain).replace(/(^|\n)\[语音\] ?/, '$1') : plain;
    return cleanBubbleText(spoken, { keepVoiceCues: message.role === 'user' });
};

const PLACEHOLDERS: Partial<Record<Message['type'], string>> = { image: '[图片]', emoji: '[表情]', voice: '[语音]', chat_forward: '[转发的聊天记录]' };

/** 列表里给人看的一行：没有文字的图片、表情、卡片写占位，不露出令牌和内部数据。空消息返回空串。 */
export const readableChatMessageText = (message: SearchableChatMessage, names?: ChatMessageNames): string => {
    const text = searchableChatMessageText(message, names);
    if (message.type === 'image') return text ? `[图片] ${text}` : '[图片]';
    if (text) return text;
    if (message.type !== 'text') return PLACEHOLDERS[message.type] ?? '[卡片]';
    const content = typeof message.content === 'string' ? message.content : '';
    return MEDIA_CONTENT_PATTERN.test(content) ? '[媒体]' : plainChatText(content);
};

type DateQuery = { year?: number; month?: number; day?: number; hour?: number; minute?: string };

/**
 * 带分隔符的数字才当日期或时刻：单个「20」「2026」几乎每条消息的日期里都有。
 * 拆成年月日时分逐段比对，不拿整串日期找子串：清理弹窗靠它选删除范围，「6/22」不能落到 6 日 22 点，「2026-01」不能带出 10 月。
 */
function parseDateTerm(term: string): DateQuery | null {
    const num = (value?: string) => value ? Number(value) : undefined;
    const time = /^(.*?)(\d{1,2}):(\d{0,2})$/.exec(term);
    const day = time ? time[1] : term;
    const clock = time ? { hour: num(time[2]), minute: time[3] } : {};
    if (!day) return clock;
    if (time && !/[日号]$/.test(day)) return null;
    const named = /^(?:(\d{4})年)?(?:(\d{1,2})月(?:(\d{1,2})[日号]?)?|(\d{1,2})[日号])?$/.exec(day);
    if (named) return { year: num(named[1]), month: num(named[2]), day: num(named[3] || named[4]), ...clock };
    const full = /^(\d{4})[-/](?:(\d{1,2})[-/]?(?:(\d{1,2})[-/]?)?)?$/.exec(day);
    if (full) return { year: num(full[1]), month: num(full[2]), day: num(full[3]) };
    const short = /^(\d{1,2})[-/](\d{1,2})?$/.exec(day);
    return short ? { month: num(short[1]), day: num(short[2]) } : null;
}

const matchesDate = (at: Date, { year, month, day, hour, minute }: DateQuery): boolean =>
    (year === undefined || at.getFullYear() === year)
    && (month === undefined || at.getMonth() + 1 === month)
    && (day === undefined || at.getDate() === day)
    && (hour === undefined || at.getHours() === hour)
    && (!minute || String(at.getMinutes()).padStart(2, '0').startsWith(minute));

/**
 * 聊天记录的匹配：公共的多关键词规则，加上按日期或时刻找，月、日、时前面的零可以省。
 * 关键词先拆好，逐条消息复用。fuzzy 只放宽文字，日期仍逐段比对。
 */
export function createChatMessageMatcher(query: string, fuzzy = false): (text: string, timestamp?: number) => boolean {
    const terms = searchTerms(query).map(term => ({ term, date: parseDateTerm(term) }));
    const hasDate = terms.some(({ date }) => date);
    return (text, timestamp) => {
        const content = normalizeSearchText(text);
        const at = hasDate && timestamp ? new Date(timestamp) : null;
        return terms.every(({ term, date }) => (fuzzy ? matchesFuzzy(content, term) : content.includes(term)) || (!!date && !!at && matchesDate(at, date)));
    };
}

/** 私聊消息的楼层就是消息编号：删掉别的消息也不会变。 */
export const formatChatFloor = (messageId: number): string => `#${messageId}`;

/** 填写的楼层，# 可省，全角数字也认；不是楼层返回 null。 */
export function parseChatFloor(input: string): number | null {
    const digits = /^#?(\d+)$/.exec(normalizeSearchText(input))?.[1];
    return digits ? Number(digits) : null;
}

/** 楼层在哪一页：messages 按编号从旧到新，列表从新到旧分页。不在这个聊天里返回 null。 */
export function locateChatFloor(messages: Pick<Message, 'id'>[], input: string, pageSize: number): { id: number; page: number } | null {
    const id = parseChatFloor(input);
    const index = id === null ? -1 : messages.findIndex(message => message.id === id);
    return index < 0 ? null : { id: id!, page: Math.floor((messages.length - 1 - index) / pageSize) };
}
