/**
 * 点评写好后给角色落一条记忆：报告里的主要数字，加上 TA 自己写的话。口径见 docs/year-review.md「角色记得这份报告」。
 * 开了记忆宫殿的写进宫殿，没开的写进当天的日度记忆；同一年同一个角色只留最新一条。
 */
import type { CharacterProfile, MemoryFragment } from '../../types';
import { getLocalDateKey } from '../localDate';
import { MemoryNodeDB } from '../memoryPalace/db';
import type { MemoryNode } from '../memoryPalace/types';
import type { YearReviewAi } from './ai';
import type { YearReviewNumbers } from './numbers';

const PREFIX = 'year_review_memory_';
/** 固定编号，再生成时直接盖掉上一条 */
const memoryId = (charId: string, year: number) => `${PREFIX}${year}_${charId}`;
/** 报告自己落的那条。数「TA 记下多少事」、挑年度回忆时要跳过，不然下一份报告会讲到上一份 */
export const isYearReviewMemory = (memory: { id: string }) => memory.id.startsWith(PREFIX);

const TEXT_LIMIT = 900;
const fmt = (n: number) => n.toLocaleString('en-US');
const clip = (text: string, limit: number) => {
    const chars = Array.from(text.replace(/\s+/g, ' ').trim());
    return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : chars.join('');
};
const day = (at: number) => { const d = new Date(at); return `${d.getMonth() + 1} 月 ${d.getDate()} 日`; };

/** 角色自己的口吻，只写数字和 TA 写过的话；聊天原文、口头禅这类具体内容不写进来。 */
export function yearReviewMemoryText(input: { numbers: YearReviewNumbers; ai: YearReviewAi; userName: string; now: number }): string {
    const { numbers: n, ai, now } = input;
    const user = input.userName || '用户';
    const w = n.withChar;
    const night = n.hours.latestNight;
    const facts = [
        w ? `这一年我和${user}说了 ${fmt(w.messages)} 条，聊了 ${fmt(w.chatDays)} 天` : '',
        w?.first ? `第一次说话是 ${new Date(w.first.at).getFullYear()} 年 ${day(w.first.at)}` : '',
        w?.streak && w.streak.days > 1 ? `最长连着说了 ${fmt(w.streak.days)} 天` : '',
        n.chat?.apart ? `最久一次隔了 ${fmt(n.chat.apart.days)} 天没来，从 ${day(n.chat.apart.from)}到 ${day(n.chat.apart.to)}` : '',
        n.bond?.memories ? `我记下了 ${fmt(n.bond.memories)} 件事` : '',
        `${user}这一年在糯米机一共说了 ${fmt(n.total.messages)} 条、${fmt(n.total.chatDays)} 天`,
        night ? `最晚的一次是 ${day(night.at)}凌晨，和${w && night.name === w.name ? '我' : ` ${night.name}`}` : '',
        n.hours.busiestDay ? `话最多的一天是 ${Number(n.hours.busiestDay.date.slice(5, 7))} 月 ${Number(n.hours.busiestDay.date.slice(8, 10))} 日，${fmt(n.hours.busiestDay.messages)} 条` : '',
        n.meet.encounters ? `见面 ${fmt(n.meet.encounters)} 次` : '',
        n.meet.calls ? `通话 ${fmt(n.meet.calls)} 次` : '',
    ].filter(Boolean).join('；');
    const { total, topChar, time, habits, meet, life } = ai.comments;
    const said = ([['开场', ai.opening], ['说了多少', total], ['最常聊的人', topChar], ['聊天时间', time], ['小习惯', habits], ['见面与通话', meet], ['生活记录', life]] as const)
        .filter(([, text]) => text).map(([label, text]) => `${label}：「${clip(text!, 60)}」`).join('；');
    return clip([
        `${getLocalDateKey(new Date(now))}，${user}打开了糯米机的 ${n.year} 年度报告，请我写点评。`,
        `报告里的数字：${facts}。`,
        said ? `我写的点评：${said}。` : '',
        ai.title ? `我给${user}的年度称号是「${ai.title}」。` : '',
        ai.keywords.length ? `我选的关键词是${ai.keywords.map(k => `「${k.word}」`).join('')}。` : '',
        `我在最后的寄语里写：「${clip(ai.letter, 220)}」`,
    ].filter(Boolean).join(''), TEXT_LIMIT);
}

type MemoryChar = Pick<CharacterProfile, 'id' | 'memoryPalaceEnabled' | 'embeddingConfig'>;

/**
 * 写失败时抛错。宫殿那条先落库再做向量：向量接口没配好或请求失败时记忆仍在，只是要等补上向量才搜得到。
 */
export async function saveYearReviewMemory(input: {
    char: MemoryChar;
    numbers: YearReviewNumbers;
    ai: YearReviewAi;
    userName: string;
    updateCharacter: (id: string, update: (char: CharacterProfile) => Partial<CharacterProfile>) => void;
    now?: number;
}): Promise<void> {
    const { char, numbers, now = Date.now() } = input;
    const id = memoryId(char.id, numbers.year);
    const text = yearReviewMemoryText({ ...input, now });
    if (!char.memoryPalaceEnabled) {
        const memory: MemoryFragment = { id, date: getLocalDateKey(new Date(now)), summary: text, mood: 'nostalgic' };
        input.updateCharacter(char.id, current => ({ memories: [...(current.memories ?? []).filter(old => old.id !== id), memory] }));
        return;
    }
    const { getEmbeddingConfig, getRemoteVectorConfig } = await import('../memoryPalace/pipeline');
    const { deleteMemoryNode } = await import('../memoryPalace/deleteMemoryNode');
    // 上一条可能已经连了线、进了事件盒，走正规的删除把这些一起断开再写新的
    await deleteMemoryNode(id, { archiveChoice: 'delete', remoteVectorConfig: getRemoteVectorConfig() });
    const node: MemoryNode = {
        accessCount: 0, pinnedUntil: null, eventBoxId: null,
        id, charId: char.id, content: text, room: 'bedroom', tags: ['年度报告', String(numbers.year)], importance: 7, mood: 'nostalgic',
        origin: 'system', embedded: false, createdAt: now, lastAccessedAt: now,
    };
    await MemoryNodeDB.save(node);
    const embedding = getEmbeddingConfig(char.embeddingConfig);
    if (!embedding) { console.warn('[YearReview] 没有配置向量接口，年度报告这条记忆暂时搜不到'); return; }
    try {
        const { vectorizeAndStore } = await import('../memoryPalace/vectorStore');
        await vectorizeAndStore([node], embedding, getRemoteVectorConfig(), { skipDedup: true });
    } catch (error) {
        console.warn('[YearReview] 年度报告这条记忆已存下，向量没能生成', error);
    }
}
