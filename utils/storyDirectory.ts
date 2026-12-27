import type { StoryMemoryTopic } from '../types';

export interface DirectoryEvent { batch: number; topic: StoryMemoryTopic; text: string; date?: string }
interface Chapter { start: number; end: number; level: number; text: string; lead?: DirectoryEvent }
export const DIRECTORY_LIMIT = 3600;
export const DIRECTORY_ENTRIES = 20;

// The first sentence is the chapter turn. Prefer a sentence boundary and retain
// the outcome if there is room, including during second-level condensation.
function excerpt(text: string, budget: number) {
    if (text.length <= budget) return text;
    const sentences = text.match(/[^。！？；]+[。！？；]?/gu) || [text];
    const end = sentences.at(-1)!;
    const tail = sentences.length > 1 && end.length < budget * 0.4 ? end : '';
    const room = budget - tail.length - 1;
    const head = text.slice(0, room);
    const stop = Math.max(head.lastIndexOf('。'), head.lastIndexOf('；'));
    return (stop > room * 0.55 ? head.slice(0, stop + 1) : head) + '…' + tail;
}

function chapterText(events: DirectoryEvent[]) {
    const lead = events.find(e => e.topic === 'plot') ?? events[0];
    const date = lead.date;
    const parts = [date ? '〔' + date + '〕' + lead.text : lead.text];
    // Keep at most one ending per strand. The full text is still searchable.
    const last = new Map<StoryMemoryTopic, DirectoryEvent>();
    for (const e of events) if (e !== lead) last.set(e.topic, e);
    for (const kind of ['scene', 'relations', 'status', 'mood', 'plot'] as const) {
        const e = last.get(kind);
        if (e && e.text !== lead.text) parts.push((e.date && e.date !== date ? '〔' + e.date + '〕' : '') + excerpt(e.text, 70));
    }
    return { text: parts.join(' ').trim(), lead };
}

/** Rebuild only from eligible, live events. No stale copied directory can
 * outlive a node edit, deletion, recall preference change, or branch rollback. */
export function storyDirectory(events: DirectoryEvent[], covered = new Set<DirectoryEvent>()) {
    const groups = new Map<number, DirectoryEvent[]>();
    for (const item of events) {
        if (!groups.has(item.batch)) groups.set(item.batch, []);
        groups.get(item.batch)!.push(item);
    }
    const chapters: Chapter[] = [];
    for (const [batch, rows] of groups) {
        chapters.push({ start: batch, end: batch, level: 0, ...chapterText(rows) });
        if (chapters.length <= DIRECTORY_ENTRIES) continue;
        // Collapse comparable older spans together. Leave the latest ten intact.
        const head = chapters.slice(0, 11);
        const level = Math.min(...head.map(c => c.level));
        let start = head.findIndex(c => c.level === level);
        if (start > 8) start = 0;
        const group = chapters.splice(start, Math.min(5, 11 - start));
        const condensed = group.map(c => excerpt(c.text, 100)).join(' ');
        chapters.splice(start, 0, { start: group[0].start, end: group.at(-1)!.end,
            level: Math.max(...group.map(c => c.level)) + 1, text: condensed });
    }
    // Share a single context allowance. Short chapters return unused space.
    const weight = (c: Chapter) => c.level ? 1.6 : 1;
    let units = chapters.reduce((sum, c) => sum + weight(c), 0), left = DIRECTORY_LIMIT;
    return chapters.map(c => {
        const label = c.level ? c.start + '–' + c.end + ' 合卷' : c.start === 0 ? '早期' : String(c.start);
        const prefix = '〔' + label + '〕';
        const space = Math.min(680, Math.floor(left * weight(c) / units));
        const line = prefix + excerpt(c.text, space - prefix.length - 1);
        // Skip only a complete lead from this exact batch, never a similar event in another chapter.
        if (c.lead?.topic === 'plot' && line.includes(c.lead.text)) covered.add(c.lead);
        units -= weight(c);
        left -= line.length + 1;
        return line;
    }).join('\n');
}
