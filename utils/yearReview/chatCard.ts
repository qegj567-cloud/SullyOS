/**
 * 发到私聊里的年度报告卡片：整份或一页都是同一种。聊天里只占一小块，点开看全文；角色读到的是完整文字。
 * 存成 score_card。summary 就是给角色看的那段文字，归档、记忆整理和云端对没有专门处理的卡片都读 summary，
 * 所以这几处不用再各写一份。设计见 docs/year-review.md「发到聊天里的卡片」。
 */
import type { Message } from '../../types';
import { DB } from '../db';
import type { YearReviewPageText } from './copy';

export interface YearReviewChatCardPage {
    name: string;
    data: string[];
    speech: { speaker: string; text: string }[];
    reply: string | null;
}

export interface YearReviewChatCard {
    type: 'year_review_card';
    year: number;
    userName: string;
    /** 写点评的角色，不点评时为 null */
    charName: string | null;
    pages: YearReviewChatCardPage[];
    summary: string;
}

/** 「26 页 · 5 条评论」，只有一页时写页名 */
export function yearReviewCardDetail(card: Pick<YearReviewChatCard, 'pages'>): string {
    const replies = card.pages.filter(page => page.reply).length;
    return [card.pages.length === 1 ? card.pages[0].name : `${card.pages.length} 页`, replies ? `${replies} 条评论` : ''].filter(Boolean).join(' · ');
}

export function buildYearReviewCard(input: { year: number; userName: string; charName: string | null; pages: YearReviewPageText[] }): YearReviewChatCard {
    const user = input.userName || '用户';
    const pages = input.pages.map(({ name, data, speech, reply }) => ({ name, data, speech, reply }));
    const has = { speech: pages.some(page => page.speech.length), reply: pages.some(page => page.reply) };
    const intro = [
        `${user}发来了糯米机 ${input.year} 年度报告${pages.length === 1 ? '的一页' : `，共 ${pages.length} 页`}。`,
        has.speech && input.charName ? `「点评」是 ${input.charName} 看报告时写的。` : '',
        has.reply ? `「评论」是${user}看到那一页时写的。` : '',
    ].join('');
    const body = pages.map(page => [
        `【${page.name}】`, ...page.data,
        ...page.speech.map(s => `${s.speaker} 的点评：${s.text}`),
        ...(page.reply ? [`${user} 的评论：${page.reply}`] : []),
    ].join('\n'));
    return { type: 'year_review_card', year: input.year, userName: input.userName, charName: input.charName, pages, summary: [intro, ...body].join('\n\n') };
}

export function parseYearReviewCard(raw: unknown): YearReviewChatCard | null {
    const card = raw as Partial<YearReviewChatCard> | null;
    return card?.type === 'year_review_card' && Array.isArray(card.pages) && card.pages.length > 0 && typeof card.summary === 'string' ? card as YearReviewChatCard : null;
}

/** 作为用户发的一条消息写进和这个角色的私聊，不触发回复。返回新消息的编号。 */
export function sendYearReviewCard(charId: string, card: YearReviewChatCard, now = Date.now()): Promise<number> {
    return DB.saveMessage({
        charId, role: 'user', type: 'score_card', content: `${card.year} 年度报告 · ${yearReviewCardDetail(card)}`, timestamp: now,
        metadata: { scoreCard: card },
    } as Omit<Message, 'id'>);
}
