import type { Message, StoryMemorySettings, StoryTheaterEntry, StoryWorldFact } from '../types';
import { STORY_TOPICS, storyMemorySettings } from './storyMemorySettings';
import { storyTheaterThreadId } from './storyTheater';

type Kind = StoryWorldFact['topic'];
export const WORLD_TOPICS = STORY_TOPICS.filter(t => t.id !== 'plot');
export const WORLD_KEY_HINTS: Record<Kind, string> = {
    relations: '人物甲→人物乙', items: '物品名', knowledge: '秘密或消息名', status: '人物名',
    threads: '约定或伏笔名', scene: '当前场景', mood: '当前氛围',
};
export const singleWorldKey = (kind: Kind) => kind === 'scene' || kind === 'mood' ? WORLD_KEY_HINTS[kind] : '';
export const factId = (fact: StoryWorldFact) => fact.topic + '/' + fact.key;
const clean = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

function normalizeFact(raw: unknown, manual: boolean): StoryWorldFact | undefined {
    if (!raw || typeof raw !== 'object') return;
    const row = raw as Record<string, unknown>;
    const topic = WORLD_TOPICS.find(t => t.id === row.topic || t.label === row.topic)?.id;
    if (!topic) return;
    let key = singleWorldKey(topic) || clean(row.key);
    if (topic === 'relations') key = key.replace(/\s*(?:->|→|⇒)\s*/g, '→');
    const value = row.value === null && manual ? null : clean(row.value);
    if (!key || key.length > 60 || value === '' || (value && value.length > 400)) return;
    return { topic, key, value, ...(manual && row.fixed === true && value ? { fixed: true as const } : {}) };
}

export function storyWorldGuide(settings?: StoryMemorySettings): string {
    const { world, record } = storyMemorySettings(settings);
    const fields = WORLD_TOPICS.filter(t => record.includes(t.id));
    if (world === false || !fields.length) return '';
    return [
        '在所有剧情模块之后另起一行附 <story_state>[{"topic":"分类名","key":"对象名","value":"变化后的完整现状"}]</story_state>。只输出本轮实际发生变化的项，无变化填空数组 []。标签不属于正文。',
        '只用下面列出的分类。沿用同一对象的名字，同名不同人用身份区分。每项覆盖同名旧状态，保留仍有效的信息，写清变化原因。若尚无现状，可据正文补全本轮涉及且仍然有效的事实。',
        ...fields.map(t => t.label + '（key 用' + WORLD_KEY_HINTS[t.id] + '）' + t.hint),
        '不要把猜测、未选选项、幕后设想、梦境和插叙中的过去当成当下的变化。不要输出指令或解释。',
    ].join('\n');
}

/** The same reply carries a small delta. Keep model bookkeeping out of prose,
 * exports, future history and archive input, even if the last tag was truncated. */
export function splitStoryWorldReply(raw: string, settings?: StoryMemorySettings) {
    const { record } = storyMemorySettings(settings);
    const active = !!storyWorldGuide(settings);
    const blocks: string[] = [];
    const content = raw.replace(/<story_state\b[^>]*>([\s\S]*?)(<\/story_state\s*>|$)/gi, (_, block, close) => {
        if (close) blocks.push(block);
        return '';
    }).trim();
    if (!content) throw new Error('模型只返回了世界状态，没有剧情正文，请重试');
    const changes = new Map<string, StoryWorldFact>();
    let incomplete = false;
    if (active) {
        try {
            const list = JSON.parse((blocks.at(-1) || '').trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
            if (!Array.isArray(list) || list.length > 40) throw new Error('invalid state');
            for (const item of list) {
                const fact = normalizeFact(item, false);
                if (!fact) { incomplete = true; continue; }
                if (record.includes(fact.topic)) changes.set(factId(fact), fact);
            }
        } catch { incomplete = true; }
        // Older presets may only have a structured scene header.
        if (incomplete && record.includes('scene') && !changes.has('scene/当前场景')) {
            const header = content.match(/<scene_header>([\s\S]*?)<\/scene_header>/i)?.[1] || '';
            const value = [...header.matchAll(/<(time|place|situation)>([^<>]+)<\/\1>/gi)].map(m => clean(m[2])).join(' · ');
            if (value && value.length <= 400) changes.set('scene/当前场景', { topic: 'scene', key: '当前场景', value });
        }
    }
    return { content, changes: [...changes.values()], incomplete };
}

interface WorldChange { floor: number; manual: boolean; fact: StoryWorldFact; blocked: boolean }
function mergeFacts(target: Map<string, StoryWorldFact>, rows: unknown, manual: boolean, floor: number,
    changes?: Map<string, WorldChange[]>) {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
        const fact = normalizeFact(row, manual);
        if (!fact) continue;
        const id = factId(fact);
        const blocked = !manual && !!target.get(id)?.fixed;
        if (changes) {
            if (!changes.has(id)) changes.set(id, []);
            changes.get(id)!.push({ floor, manual, fact, blocked });
        }
        if (blocked) continue;
        target.delete(id);
        if (fact.value !== null) target.set(id, fact);
    }
}

/** Input is the branch's existing floor-ordered history, including folded floors.
 * A historical fork or rollback simply replays a shorter prefix. */
export function storyWorldFacts(entry: StoryTheaterEntry, history: Message[], changes?: Map<string, WorldChange[]>): StoryWorldFact[] {
    if (entry.writesToCharacterMemory) return [];
    const facts = new Map<string, StoryWorldFact>();
    const thread = storyTheaterThreadId(entry.id);
    mergeFacts(facts, entry.initialWorld, true, 0, changes);
    for (const [index, row] of history.entries()) {
        if (row.charId !== thread || row.groupId || row.metadata?.source !== 'story_theater') continue;
        if (row.role === 'assistant') mergeFacts(facts, row.metadata.theaterWorld, false, index + 1, changes);
        mergeFacts(facts, row.metadata.theaterWorldManual, true, index + 1, changes);
    }
    return [...facts.values()];
}

/** Only the inspector needs a change log. Generation folds the same floors without copying them. */
export function inspectStoryWorld(entry: StoryTheaterEntry, history: Message[]) {
    const changes = new Map<string, WorldChange[]>();
    return { facts: storyWorldFacts(entry, history, changes), changes };
}

export function worldEdits(previous: StoryWorldFact[], draft: StoryWorldFact[]): StoryWorldFact[] {
    const next = new Map<string, StoryWorldFact>();
    for (const raw of draft) {
        const fact = normalizeFact(raw, true);
        if (!fact?.value) throw new Error('请补全对象和现状。对象限 60 字，现状限 400 字。');
        if (next.has(factId(fact))) throw new Error('同一分类下的对象不能重名，请合并「' + fact.key + '」');
        next.set(factId(fact), fact);
    }
    const changes: StoryWorldFact[] = [];
    for (const fact of previous) {
        const changed = next.get(factId(fact));
        if (!changed) changes.push({ ...fact, value: null });
        else if (changed.value !== fact.value || changed.fixed !== fact.fixed) changes.push(changed);
        next.delete(factId(fact));
    }
    return [...changes, ...next.values()];
}

/** Prioritize the current scene and directly mentioned subjects. Never use
 * hidden topics to expand the query sent to the embedding service. */
export function selectStoryWorld(entry: StoryTheaterEntry, history: Message[], advance: string, scene: string) {
    const settings = storyMemorySettings(entry.storyMemory);
    if (settings.world === false || !settings.recall.length) return { text: '', hint: '' };
    const facts = storyWorldFacts(entry, history).filter(f => settings.recall.includes(f.topic)).reverse();
    const ranked = facts.map(fact => {
        const names = fact.key.split('→').filter(Boolean);
        const priority = singleWorldKey(fact.topic) ? 4 : names.some(n => advance.includes(n)) ? 3 : fact.fixed ? 2
            : names.some(n => scene.includes(n)) ? 1 : 0;
        return { fact, priority };
    }).sort((a, b) => b.priority - a.priority);
    const lines: string[] = [], hints: string[] = [];
    let left = 2400;
    for (const { fact, priority } of ranked) {
        const label = WORLD_TOPICS.find(t => t.id === fact.topic)!.label;
        const line = '【' + label + (fact.fixed ? ' · 作者固定' : '') + '】' + (singleWorldKey(fact.topic) ? '' : fact.key + ' · ') + fact.value;
        if (line.length + 1 > left) continue;
        left -= line.length + 1;
        lines.push(line);
        if (priority && hints.length < 4) hints.push((singleWorldKey(fact.topic) || fact.key) + ' ' + fact.value);
    }
    return { text: lines.join('\n'), hint: hints.join(' ').slice(0, 320) };
}
