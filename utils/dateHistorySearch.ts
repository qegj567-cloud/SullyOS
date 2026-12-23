import type { Message } from '../types';
import { getLocalDateKey, type DateHistoryGroup } from './dateHistory';
import { stripDateVoiceTranslations } from './dateVoiceText';
import { matchesSearch } from './textSearch';

/** 见面记录里显示的正文：译文和方括号里的立绘、声音指令都不显示，也就不参与搜索。 */
export const dateHistoryText = (message: Message): string =>
    stripDateVoiceTranslations(message.content || '').replace(/\[.*?\]/g, '').trim();

export interface DateHistoryMatch { group: DateHistoryGroup; hits: Message[] }

/** 年月、日期和关键词要落在同一句话上：一次见面可能跨日，分开判断会把别的日子说的话也算进来。 */
export function filterDateHistoryGroups(
    groups: DateHistoryGroup[],
    { month = '', day = '', query = '' }: { month?: string; day?: string; query?: string },
): DateHistoryMatch[] {
    const searching = !!query.trim();
    if (!month && !day && !searching) return groups.map(group => ({ group, hits: [] }));
    const inRange = (message: Message) => {
        const key = getLocalDateKey(message.timestamp);
        return (!month || key.startsWith(month)) && (!day || key === day);
    };
    return groups.flatMap(group => {
        if (!searching) return group.messages.some(inRange) ? [{ group, hits: [] }] : [];
        // 图片和表情的正文是地址，不参与搜索
        const hits = group.messages.filter(message => inRange(message)
            && message.type !== 'image' && message.type !== 'emoji'
            && matchesSearch(dateHistoryText(message), query));
        return hits.length ? [{ group, hits }] : [];
    });
}
