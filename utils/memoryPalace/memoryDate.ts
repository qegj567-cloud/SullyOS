import type { EventBox, MemoryDateRange, MemoryNode } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

function localDayNumber(date: Date): number {
    // Date.UTC treats the years 0–99 as 1900–1999.
    const day = new Date(0);
    return day.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

function calendarDate(date: Date): string {
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function isValidMemoryTimestamp(ts: unknown): ts is number {
    return typeof ts === 'number'
        && ts !== 0 // zero is the missing-date sentinel in older records
        && Number.isFinite(ts)
        && !Number.isNaN(new Date(ts).getTime());
}

/**
 * 这条记忆是不是在 since 或之后才进库的。消化的回看窗口和门牌原料都按它挑「新增」。
 * 同一毫秒进库的算新增：since 是读材料之前取的时刻，那次可能没读到它，不算的话就再也轮不到；读到了的最多多看一次。
 */
export const isMemoryAddedAfter = (node: MemoryNode, since: number): boolean => (node.addedAt ?? node.createdAt) >= since;

export function isValidMemoryDateRange(range: unknown): range is MemoryDateRange {
    return Boolean(
        range
        && typeof range === 'object'
        && isValidMemoryTimestamp((range as MemoryDateRange).start)
        && isValidMemoryTimestamp((range as MemoryDateRange).end),
    );
}

export function normalizeMemoryDateRange(range: MemoryDateRange): MemoryDateRange {
    return range.start <= range.end
        ? { start: range.start, end: range.end }
        : { start: range.end, end: range.start };
}

export function mergeDateRanges(a: MemoryDateRange | null, b: MemoryDateRange | null): MemoryDateRange | null {
    if (!a || !b) return null;
    return {
        start: Math.min(a.start, a.end, b.start, b.end),
        end: Math.max(a.start, a.end, b.start, b.end),
    };
}

export function isSameDateRange(a: MemoryDateRange | null, b: MemoryDateRange | null): boolean {
    if (!a || !b) return a === b;
    const na = normalizeMemoryDateRange(a);
    const nb = normalizeMemoryDateRange(b);
    return na.start === nb.start && na.end === nb.end;
}

/**
 * 给记忆日期补上相对今天的距离，避免模型把有明确年份的旧事仍误判成“最近”。
 *
 * 按本地日历日计算，而不是直接拿毫秒相除；这样跨夏令时或午夜附近也不会偏一天。
 */
export function formatMemoryDateWithDistance(
    createdAt: number,
    now: number = Date.now(),
): string {
    const date = new Date(createdAt);
    const today = new Date(now);
    if (Number.isNaN(date.getTime()) || Number.isNaN(today.getTime())) return '日期不详';

    const dayDistance = localDayNumber(today) - localDayNumber(date);
    const relative = dayDistance === 0
        ? '今天'
        : dayDistance > 0
            ? `距今约${dayDistance}天`
            : `约${Math.abs(dayDistance)}天后`;

    return `${calendarDate(date)}（${relative}）`;
}

/**
 * 格式化多日事件区间及其相对今天的距离；落在同一日时自动退化为单日格式。
 */
export function formatMemoryDateRange(
    start: number,
    end: number,
    now: number = Date.now(),
): string {
    if (!isValidMemoryTimestamp(start) || !isValidMemoryTimestamp(end)) return '日期不详';
    const today = new Date(now);
    if (Number.isNaN(today.getTime())) return '日期不详';

    const minTs = Math.min(start, end);
    const maxTs = Math.max(start, end);
    const first = new Date(minTs);
    const last = new Date(maxTs);
    const todayDay = localDayNumber(today);
    const oldest = todayDay - localDayNumber(first);
    const newest = todayDay - localDayNumber(last);
    if (oldest === newest) return formatMemoryDateWithDistance(minTs, now);

    let endLabel = calendarDate(last);
    if (first.getFullYear() === last.getFullYear()) {
        const month = first.getMonth() === last.getMonth() ? '' : `${last.getMonth() + 1}月`;
        endLabel = `${month}${last.getDate()}日`;
    }
    let distance: string;
    if (newest > 0) {
        distance = `距今约${newest}～${oldest}天`;
    } else if (oldest < 0) {
        distance = `约${-oldest}～${-newest}天后`;
    } else {
        const startRel = oldest === 0 ? '今天' : `${oldest}天前`;
        const endRel = newest === 0 ? '今天' : `${-newest}天后`;
        distance = `${startRel}至${endRel}`;
    }
    return `${calendarDate(first)}至${endLabel}（${distance}）`;
}

/**
 * 计算一批原始节点（可包含合盒降级下来的旧摘要）的真实事件日期区间。
 * 任一节点缺少可靠事件日期时返回 null（不猜测、不用整理时间兜底）。
 */
export function computeNodesDateRange(nodes: MemoryNode[]): MemoryDateRange | null {
    if (nodes.length === 0) return null;
    let first = Infinity;
    let last = -Infinity;
    for (const node of nodes) {
        if (node.summaryDateRange === null) return null;
        if (isValidMemoryDateRange(node.summaryDateRange)) {
            const range = normalizeMemoryDateRange(node.summaryDateRange);
            first = Math.min(first, range.start);
            last = Math.max(last, range.end);
            continue;
        }
        if (node.isBoxSummary) return null;
        if (!isValidMemoryTimestamp(node.createdAt)) return null;
        first = Math.min(first, node.createdAt);
        last = Math.max(last, node.createdAt);
    }
    return Number.isFinite(first) && Number.isFinite(last) ? { start: first, end: last } : null;
}

/**
 * 从事件盒的归档原始成员推算其摘要对应的事件日期区间。
 * 归档列表为空或存在缺失/无可靠日期的成员时返回 null。
 */
export function computeBoxArchivedDateRange(
    box: EventBox,
    nodeLookup: (id: string) => MemoryNode | undefined,
): MemoryDateRange | null {
    if (!box.archivedMemoryIds?.length) return null;
    const sources: MemoryNode[] = [];
    for (const id of box.archivedMemoryIds) {
        if (id === box.summaryNodeId) return null;
        const source = nodeLookup(id);
        if (!source) return null;
        sources.push(source);
    }
    return computeNodesDateRange(sources);
}

/**
 * 解析记忆节点在召回/核对中应使用的事件日期来源：
 * - `{ start, end }`：整合回忆或合盒旧摘要的真实事件日期区间
 * - `null`：整合回忆或旧摘要但无法确定原始日期，调用方应省略日期
 * - `'use_created_at'`：普通记忆节点，直接使用 createdAt
 */
export function resolveNodeDateRange(
    node: MemoryNode,
    box?: EventBox | null,
    nodeLookup?: (id: string) => MemoryNode | undefined,
): MemoryDateRange | null | 'use_created_at' {
    if (node.summaryDateRange === null) return null;
    if (isValidMemoryDateRange(node.summaryDateRange)) {
        return normalizeMemoryDateRange(node.summaryDateRange);
    }
    if (node.isBoxSummary) {
        if (box && box.summaryNodeId === node.id && nodeLookup) {
            return computeBoxArchivedDateRange(box, nodeLookup);
        }
        return null;
    }
    return 'use_created_at';
}

export function formatMemoryNodeDate(
    node: MemoryNode,
    now: number = Date.now(),
    box?: EventBox | null,
    nodeLookup?: (id: string) => MemoryNode | undefined,
): string | null {
    const resolved = resolveNodeDateRange(node, box, nodeLookup);
    if (resolved === null) return null;
    if (resolved === 'use_created_at') return formatMemoryDateWithDistance(node.createdAt, now);
    return formatMemoryDateRange(resolved.start, resolved.end, now);
}

export function effectiveNodeEventTime(node: MemoryNode): number {
    if (isValidMemoryDateRange(node.summaryDateRange)) {
        return Math.max(node.summaryDateRange.start, node.summaryDateRange.end);
    }
    return node.createdAt;
}
