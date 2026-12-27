/**
 * 年度报告里「记忆」后面那四页的数字：点评角色今年记下的事连了多少条线、想起过多少次、最长的一个故事、实现了的期盼。
 * 全部从记忆宫殿现有的几张表里数，随快照存进历史。口径见 docs/year-review.md「和 TA 的记忆」。
 */
import { AnticipationDB, EventBoxDB, MemoryLinkDB, MemoryNodeDB } from '../memoryPalace/db';
import type { Anticipation, EventBox, MemoryNode } from '../memoryPalace/types';
import { isYearReviewMemory } from './memory';

export interface YearReviewBond {
    /** 生成时的角色名 */
    name: string;
    /** 今年记下的条数，不算整合出来的总结；是 0 时其余各项都不出 */
    memories: number;
    /** 从今年这些记忆连出去的线 */
    links: number;
    /** 第 100 件、第 1000 件这样的整数记在哪天 */
    milestone: { count: number; at: number } | null;
    /** 记忆标签里最常出现的词，从多到少 */
    words: string[];
    /** 每个词出现在几件事里，和 words 对应 */
    wordCounts: number[];
    /** 一起出现过的两个词，数字是 words 的下标 */
    wordLinks: [number, number][];
    /** 想起的次数只有累计值，分不了年 */
    recalled: { total: number; top: { count: number; text: string; at: number | null } } | null;
    story: { name: string; from: number; to: number; pieces: number; /** 每段在起止之间的位置，0 到 1 */ marks: number[] } | null;
    /** 今年的事归成了几个故事 */
    stories: number;
    wishes: { fulfilled: number; /** 最近实现的几件，按时间先后 */ items: { at: number; text: string }[]; waiting: number };
}

const WORD_LIMIT = 16;
const TEXT_LIMIT = 60;
const WISH_LIMIT = 3;
const MILESTONES = [5000, 2000, 1000, 500, 200, 100, 50, 10];
/** 期盼有结果、认知消化时程序自己加的标签，不是从聊天里来的 */
const SYSTEM_TAGS = new Set(['期盼实现', '期盼落空', '温暖', '遗憾', '回看', '担忧', '自我困惑', '反刍', '人格风格', '自我认知']);
const UNNAMED_BOX = '未命名事件';

/** 事件盒的整合总结。盒子合并或拆开后旧总结会变成普通记忆，只剩 summaryDateRange 认得出，它的日期是整理那天。 */
const isSummary = (node: MemoryNode) => !!node.isBoxSummary || node.summaryDateRange !== undefined;
const isOwn = (node: MemoryNode, year: number) => !isSummary(node) && yearOf(node.createdAt) === year;
const yearOf = (at: number) => new Date(at).getFullYear();
const dayOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);
function clip(text: string | undefined): string {
    const chars = Array.from((text ?? '').replace(/\s+/g, ' ').trim());
    return chars.length > TEXT_LIMIT ? `${chars.slice(0, TEXT_LIMIT).join('')}…` : chars.join('');
}

/** 一个汉字算两格、一个字母算一格，中英文的词按同样的宽度取舍 */
const widthOf = (text: string) => Array.from(text).reduce((sum, char) => sum + (char.charCodeAt(0) < 256 ? 1 : 2), 0);

/** 今年的记忆里出现最多的词，和哪两个词常在同一条记忆里。两个人的名字几乎条条都有，不算。 */
function pickWords(nodes: MemoryNode[], names: string[]): Pick<YearReviewBond, 'words' | 'wordCounts' | 'wordLinks'> {
    const skipped = new Set([...SYSTEM_TAGS, ...names.map(name => name.trim())]);
    const tagsOf = (node: MemoryNode) => [...new Set((Array.isArray(node.tags) ? node.tags : [])
        .filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()))]
        .filter(tag => !skipped.has(tag) && Array.from(tag).length >= 2 && widthOf(tag) <= 16);
    const counts = new Map<string, number>();
    for (const node of nodes) for (const tag of tagsOf(node)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    const words = [...counts].sort((a, b) => b[1] - a[1]).slice(0, WORD_LIMIT).map(([word]) => word);
    const at = new Map(words.map((word, i) => [word, i]));
    const pairs = new Map<string, number>();
    for (const node of nodes) {
        const here = tagsOf(node).flatMap(tag => at.get(tag) ?? []).sort((a, b) => a - b);
        here.forEach((a, i) => here.slice(i + 1).forEach(b => pairs.set(`${a}-${b}`, (pairs.get(`${a}-${b}`) ?? 0) + 1)));
    }
    const wordLinks = [...pairs].sort((a, b) => b[1] - a[1]).slice(0, WORD_LIMIT * 2)
        .map(([key]) => key.split('-').map(Number) as [number, number]);
    return { words, wordCounts: words.map(word => counts.get(word)!), wordLinks };
}

/** 满员封盒后接着开的新盒算同一个故事，沿着前一盒一路找到头。 */
function pickStories(boxes: EventBox[], nodes: Map<string, MemoryNode>, year: number): Pick<YearReviewBond, 'story' | 'stories'> {
    const byId = new Map(boxes.map(box => [box.id, box]));
    const rootOf = (box: EventBox) => {
        const seen = new Set<string>();
        let root = box;
        while (root.predecessorBoxId && byId.has(root.predecessorBoxId) && !seen.has(root.id)) {
            seen.add(root.id);
            root = byId.get(root.predecessorBoxId)!;
        }
        return root;
    };
    const stories = new Map<EventBox, number[]>();
    for (const box of boxes) {
        const days = [...new Set([...(box.archivedMemoryIds ?? []), ...(box.liveMemoryIds ?? [])])].flatMap(id => {
            const node = nodes.get(id);
            return node && isOwn(node, year) ? [node.createdAt] : [];
        });
        if (!days.length) continue;
        const root = rootOf(box);
        stories.set(root, [...(stories.get(root) ?? []), ...days]);
    }
    const longest = [...stories]
        .map(([box, days]) => ({ name: box.name?.trim(), days: days.sort((a, b) => a - b) }))
        // 名字要显示成大字；当天说完的画不出时间线
        .filter(({ name, days }) => name && name !== UNNAMED_BOX && dayOf(days[0]) !== dayOf(days[days.length - 1]))
        .sort((a, b) => b.days.length - a.days.length || (b.days[b.days.length - 1] - b.days[0]) - (a.days[a.days.length - 1] - a.days[0]))[0];
    if (!longest) return { story: null, stories: stories.size };
    const { name, days } = longest;
    const from = days[0], to = days[days.length - 1];
    return { story: { name, from, to, pieces: days.length, marks: days.map(at => (at - from) / (to - from)) }, stories: stories.size };
}

/** 纯函数：几张表的原始行 → 数字。 */
export function buildYearReviewBond(src: {
    year: number; name: string; userName: string;
    nodes: MemoryNode[]; links: number; boxes: EventBox[]; anticipations: Anticipation[];
}): YearReviewBond {
    const { year, nodes } = src;
    const own = nodes.filter(node => isOwn(node, year)).sort((a, b) => a.createdAt - b.createdAt);
    const reached = MILESTONES.find(count => own.length >= count);
    const total = nodes.reduce((sum, node) => sum + (node.accessCount || 0), 0);
    const top = nodes.reduce<MemoryNode | null>((best, node) => ((node.accessCount || 0) > (best?.accessCount || 0) ? node : best), null);
    // 总结是几百字的整段，改用那一组的名字；没有名字就还用总结的开头
    const topBox = top?.isBoxSummary ? src.boxes.find(box => box.id === top.eventBoxId && box.name && box.name !== UNNAMED_BOX) : undefined;
    const fulfilled = src.anticipations
        .filter(a => a.status === 'fulfilled' && a.resolvedAt && yearOf(a.resolvedAt) === year)
        .sort((a, b) => a.resolvedAt! - b.resolvedAt!);
    return {
        name: src.name,
        memories: own.length,
        links: src.links,
        milestone: reached ? { count: reached, at: own[reached - 1].createdAt } : null,
        ...pickWords(own, [src.name, src.userName]),
        recalled: top ? { total, top: { count: top.accessCount, text: clip(topBox?.name ?? top.content), at: isSummary(top) ? null : top.createdAt } } : null,
        ...pickStories(src.boxes, new Map(nodes.map(node => [node.id, node])), year),
        wishes: {
            fulfilled: fulfilled.length,
            items: fulfilled.slice(-WISH_LIMIT).map(a => ({ at: a.resolvedAt!, text: clip(a.content) })),
            waiting: src.anticipations.filter(a => a.status === 'active' || a.status === 'anchor').length,
        },
    };
}

export async function readYearReviewBond(char: { id: string; name: string }, year: number, userName: string): Promise<YearReviewBond> {
    const [nodes, boxes, anticipations] = await Promise.all([
        MemoryNodeDB.getByCharId(char.id).then(all => all.filter(node => !isYearReviewMemory(node))), EventBoxDB.getByCharId(char.id), AnticipationDB.getByCharId(char.id),
    ]);
    // 新记忆连向旧记忆，线的起点是新的那条，所以按起点分年
    const links = await MemoryLinkDB.countBySourceIds(nodes.filter(node => isOwn(node, year)).map(node => node.id));
    return buildYearReviewBond({ year, name: char.name, userName, nodes, links, boxes, anticipations });
}
