import type { StoryMemorySettings, StoryMemoryTopic } from '../types';

export const STORY_TOPICS = [
    { id: 'plot', label: '主线', hint: '事情的起因、选择和已经发生的后果' },
    { id: 'relations', label: '人物关系', hint: '谁对谁的立场或称呼发生变化，因何改变' },
    { id: 'status', label: '人物地位', hint: '身份、职务、阵营、权力或处境的变化' },
    { id: 'scene', label: '场景变化', hint: '当前场景的时间与地点落点、在场者、进出及可到达范围' },
    { id: 'mood', label: '氛围变化', hint: '现场气氛、情绪转折和触发原因' },
    { id: 'threads', label: '伏笔约定', hint: '承诺、疑点和任务，标明尚未解决或如何兑现' },
    { id: 'items', label: '物品去向', hint: '重要物品的持有人、位置和状态变化' },
    { id: 'knowledge', label: '知情范围', hint: '谁目睹、谁听说、谁误解、谁尚不知情，区分事实和猜测' },
] as const;

export const STORY_DEPTHS = {
    brief: { label: '精简', limit: 1200 },
    balanced: { label: '均衡', limit: 3000 },
    rich: { label: '丰富', limit: 6000 },
    allSummaries: { label: '全部摘要', limit: 3000 },
} as const;

const topics = STORY_TOPICS.map(topic => topic.id);
const markers = STORY_TOPICS.map(topic => '【' + topic.label + '】');
const sections = new RegExp('(?=' + markers.join('|') + ')', 'g');

/** Keep labels in the existing editable text format. Old prose has no prefix. */
export function storyEventParts(content: string) {
    const index = markers.findIndex(label => content.startsWith(label));
    const prefix = markers[index] || '';
    return { topic: topics[index] ?? 'plot', prefix, body: content.slice(prefix.length) };
}

export function storyEventSections(content: string) {
    return content.trim().split(sections).map(storyEventParts).filter(part => part.body.trim());
}

/** An invalid model response must not advance the archive boundary. */
export function checkStoryRecording(content: string, settings?: StoryMemorySettings) {
    const { record } = storyMemorySettings(settings);
    const events = storyEventSections(content);
    if (!events.length) throw new Error('剧情归档只有分类，缺少事件正文，请重试');
    const excluded = events.find(part => !record.includes(part.topic));
    if (excluded) throw new Error('模型返回了未选的分类' + excluded.prefix + '，本次未归档，请重试');
}

export function storyMemorySettings(raw?: Partial<StoryMemorySettings>): StoryMemorySettings {
    const pick = (values: StoryMemoryTopic[] | undefined) =>
        topics.filter(id => !Array.isArray(values) || values.includes(id));
    const record = pick(raw?.record);
    return {
        record: record.includes('plot') ? record : ['plot', ...record],
        recall: pick(raw?.recall),
        depth: typeof raw?.depth === 'string' && Object.hasOwn(STORY_DEPTHS, raw.depth) ? raw.depth : 'balanced',
        ...(raw?.world === false ? { world: false } : {}),
        ...(raw?.directory === false ? { directory: false } : {}),
    };
}

export function sameStoryRecording(a?: StoryMemorySettings, b?: StoryMemorySettings) {
    return storyMemorySettings(a).record.join() === storyMemorySettings(b).record.join();
}

export function storyRecordingGuide(settings: StoryMemorySettings | undefined, separate: boolean): string {
    const { record } = storyMemorySettings(settings);
    const selected = STORY_TOPICS.filter(topic => record.includes(topic.id));
    const fields = selected.map(topic => '【' + topic.label + '】' + topic.hint).join('；');
    const changes = selected.filter(t => ['relations', 'status', 'mood'].includes(t.id)).map(t => t.label).join('、');
    return [
        '只根据本段已经写出的剧情整理，推进指令、备选走向、幕后设想和作者要求不算事实。保留梦境、倒叙与假设的限定。区分读者所知与角色所知。',
        '严格保留故事内已确立的时间线，主线按因果顺序记。其余只记录有实质变化的选中项，写清对象、变化前后和依据。不要补齐空项，不要重复同一件事。',
        '可用分类为 ' + fields + '。',
        '首项【主线】写成本章的连贯前情提要，按剧情时间交代何时、何地、谁做了什么、为何这样做、后果和本章落点。长段可用约 200–400 字，短段按需。时间不明就留白。首句概括关键转折，末句点明对后续有影响的变化' +
            (changes ? '，尤其是' + changes : '') + '。',
        '提要以外，按所选类别另记具体变化和起因。不要把未选类别的细节塞进主线。' +
            (separate ? '每条 content 以一个上述【分类】开头，提要之后一条一事。' : '每项另起一行，以一个上述【分类】开头，提要之后一行一事。'),
    ].join('\n');
}
