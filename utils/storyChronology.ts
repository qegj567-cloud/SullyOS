import type { Message, StoryTheaterEntry } from '../types';

/** Fictional labels such as “上元节前夜” are text, never wall-clock timestamps. */
export const storyFloorDate = (message: Pick<Message, 'metadata'>): string => {
    const date = message.metadata?.theaterStoryDate;
    return typeof date === 'string' ? date.trim() : '';
};

/** The caller passes only the chronological prefix actually available at this point in the story. */
export function currentStoryAnchor(entry: StoryTheaterEntry, rows: Pick<Message, 'metadata'>[]): string {
    if (entry.writesToCharacterMemory) return '';
    const fork = entry.branch;
    const afterFork = fork && (rows.length >= fork.forkFloor || rows.some(row => !row.metadata?.theaterInheritedFloor));
    for (let index = rows.length - 1; index >= 0; index--) {
        const row = rows[index];
        if (afterFork && fork.storyDate && row.metadata?.theaterInheritedFloor) break;
        // A previous fork may have started a different era immediately after this floor.
        const boundary = row.metadata?.theaterFollowingAnchor;
        const date = (typeof boundary === 'string' ? boundary.trim() : '') || storyFloorDate(row);
        if (date) return date;
    }
    return (afterFork ? fork.storyDate?.trim() : '') || fork?.openingDate || '';
}

export function storyTimelinePrompt(entry: StoryTheaterEntry, rows: Message[]): string {
    if (entry.writesToCharacterMemory) return '';
    const date = currentStoryAnchor(entry, rows);
    const name = entry.branch?.name;
    if (!name && !date) return '';
    const lines = ['### 本条虚构故事的时间轴'];
    if (name) lines.push(`当前分支：${name}`);
    if (date) lines.push(`最近的剧情时间标记：${date}`, '以这个标记为叙事参照，结合之后发生的正文自然推进。本轮用户明确指定的新日期或跳时优先。');
    return lines.join('\n');
}

export function storyArchiveTimeContext(entry: StoryTheaterEntry, history: Message[], batch: Message[]) {
    const prior = history.filter(row => row.id < batch[0].id);
    const previous = currentStoryAnchor(entry, prior);
    const crossesFork = batch.some(row => row.metadata?.theaterInheritedFloor) && batch.some(row => !row.metadata?.theaterInheritedFloor);
    return { previous, fork: crossesFork ? entry.branch?.storyDate : undefined };
}

/** Each extraction chunk can start in the middle of a scene. Record the preceding
 * marker on every floor, without reading the next floor or a real clock. */
export function storyArchiveFloorTimes(entry: StoryTheaterEntry, history: Message[], batch: Message[]): Map<number, string> {
    const time = storyArchiveTimeContext(entry, history, batch);
    let recent = time.previous, fork = time.fork;
    const dates = new Map<number, string>();
    for (const row of batch) {
        if (fork && !row.metadata?.theaterInheritedFloor) { recent = fork; fork = undefined; }
        recent = storyFloorDate(row) || recent;
        dates.set(row.id, recent);
        const after = row.metadata?.theaterFollowingAnchor;
        if (typeof after === 'string' && after.trim()) recent = after.trim();
    }
    return dates;
}
