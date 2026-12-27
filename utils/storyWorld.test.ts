import { describe, expect, it } from 'vitest';
import type { Message, StoryWorldFact } from '../types';
import { createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import { storyMemorySettings } from './storyMemorySettings';
import { inspectStoryWorld, selectStoryWorld, splitStoryWorldReply, storyWorldFacts, storyWorldGuide, worldEdits } from './storyWorld';
import { saveStoryWorld } from './storyWorldStorage';
import { DB } from './db';
import { forkStoryBranch } from './storyTheaterBranches';
import { replaceStoryTheaterReply } from './storyTheaterReply';
import { saveStoryTheaterPreservingArchives, truncateStoryTheaterFrom } from './storyTheaterArchive';
import { storyDirectory, DIRECTORY_LIMIT } from './storyDirectory';
import { recallStory, storyRecallContext } from './storyRecall';

const item = (holder: string): StoryWorldFact => ({ topic: 'items', key: '兵符', value: holder });
const secret: StoryWorldFact = { topic: 'knowledge', key: '真相', value: '只有阿棠知情' };
const response = (facts: unknown[]) => '<story_text>渡口。</story_text><story_state>' + JSON.stringify(facts) + '</story_state>';

describe('剧情世界状态', () => {
    it('同一次回复更新所选分类，按姓名、物品和关系方向合并，标签不进入原文', () => {
        const settings = storyMemorySettings({ record: ['relations','mood','items','status'] });
        const guide = storyWorldGuide(settings);
        expect(guide).toContain('人物地位');
        expect(guide).not.toMatch(/知情范围|场景变化/);
        const result = splitStoryWorldReply(response([
            { topic: '人物关系', key: '甲 -> 乙', value: '信任' },
            { topic: '人物关系', key: '乙→甲', value: '猜疑' },
            { topic: '氛围变化', key: '城门', value: '紧张' },
            { topic: '人物地位', key: '甲', value: '新任城主' },
            item('谢衡'), item('沈舟'), secret,
        ]), settings);
        expect(result.content).toBe('<story_text>渡口。</story_text>');
        expect(result.incomplete).toBe(false);
        expect(result.changes.map(f => f.key)).toEqual(['甲→乙', '乙→甲', '当前氛围', '甲', '兵符']);
        expect(result.changes.at(-1)).toEqual(item('沈舟'));
        expect(storyWorldGuide({ ...settings, world: false })).toBe('');
        expect(splitStoryWorldReply(response([item('某人')]), { ...settings, world: false }).changes).toEqual([]);
    });
    it('截断和漏字段保留正文，拒绝空正文，不允许模型清除用户条目', () => {
        const prose = '<scene_header><time>冬至</time><place>渡口</place></scene_header>正文';
        const res = splitStoryWorldReply(prose + '<story_state>[{"topic":"物品去向"');
        expect(res).toMatchObject({ content: prose, incomplete: true, changes: [{ topic: 'scene', value: '冬至 · 渡口' }] });
        expect(splitStoryWorldReply(response([{ ...secret, value: null }])).changes).toEqual([]);
        expect(() => splitStoryWorldReply('<story_state>[]</story_state>')).toThrow('没有剧情正文');
        expect(() => worldEdits([], [item('甲'), item('乙')])).toThrow('重名');
        expect(() => worldEdits([], [item('')])).toThrow('补全');
    });
    it('固定与解锁只影响此后的变化，保留被挡下的更新供查证，模型不能自行锁定', () => {
        const entry = { ...createStoryTheaterDraft(), initialWorld: [{ ...secret, fixed: true as const }] };
        const next = { ...secret, value: '乙也得知真相' };
        const row = (id: number, manual?: StoryWorldFact[]): Message => ({
            id, timestamp: 1, role: 'assistant', type: 'text', content: '正文', charId: storyTheaterThreadId(entry.id),
            metadata: { source: 'story_theater', theaterWorld: [{ ...next, fixed: true }], theaterWorldManual: manual },
        });
        const { facts, changes } = inspectStoryWorld(entry, [row(1)]);
        expect(facts).toEqual(entry.initialWorld);
        expect(changes.get('knowledge/真相')?.at(-1)).toMatchObject({ blocked: true, floor: 1 });
        const unlocked = worldEdits(facts, [secret]);
        expect(unlocked).toEqual([secret]);
        expect(storyWorldFacts(entry, [row(1), row(2, unlocked)])).toEqual([secret]);
        expect(storyWorldFacts(entry, [row(1), row(2, unlocked), row(3)])).toEqual([next]);
    });
    it('保存开场设定，转交、手改、分叉、重写和回退都使用对应楼层，保护并发修改', async () => {
        const draft = createStoryTheaterDraft();
        await DB.saveStoryTheater(draft);
        const entry = await saveStoryWorld(draft, [], [item('甲')]);
        expect((await saveStoryTheaterPreservingArchives(draft)).initialWorld).toEqual([item('甲')]);
        const thread = storyTheaterThreadId(entry.id);
        const history = () => DB.getMessagesByCharId(thread, true);
        const add = (value: string) => DB.saveMessage({ role: 'assistant', type: 'text', charId: thread, content: value,
            metadata: { source: 'story_theater', theaterId: entry.id, theaterWorld: [item(value)] } });
        const id = await add('乙');
        const old = await history();
        await saveStoryWorld(entry, old, [item('丙'), secret]);
        await expect(saveStoryWorld(entry, old, [item('丁')])).rejects.toThrow('已变更');
        const second = await add('丁');
        expect(storyWorldFacts(entry, await history())).toEqual([secret, item('丁')]);
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: id, name: '过去' });
        expect(storyWorldFacts(child, await DB.getMessagesByCharId(storyTheaterThreadId(child.id), true))).toEqual([item('丙'), secret]);
        await replaceStoryTheaterReply((await history()).at(-1)!, '重写', { theaterWorld: [item('戊')] }, entry);
        expect(storyWorldFacts(entry, await history())).toEqual([secret, item('戊')]);
        await saveStoryWorld(entry, await history(), [item('戊')]);
        expect(storyWorldFacts(entry, await history())).toEqual([item('戊')]);
        await truncateStoryTheaterFrom(entry.id, { fromMessageId: second });
        expect(storyWorldFacts(entry, await history())).toEqual([item('丙'), secret]);
        await truncateStoryTheaterFrom(entry.id, { fromMessageId: id });
        expect(storyWorldFacts(entry, await history())).toEqual([item('甲')]);
    });
    it('仅把可召回状态用于本线查找，未归档时也带当前世界，禁用后不泄漏', async () => {
        const entry = { ...createStoryTheaterDraft(), initialWorld: [secret], storyMemory: storyMemorySettings({ recall: ['items'] }) };
        const row = (id: string): Message => ({ id: 1, role: 'assistant', type: 'text', timestamp: 1, charId: storyTheaterThreadId(id),
            content: '一切如常。', metadata: { source: 'story_theater', theaterWorld: [item(id === entry.id ? '沈舟' : '错误分支')] } });
        const floors = [row(entry.id), row('other')];
        const world = selectStoryWorld(entry, floors, '取兵符', '');
        expect(world.hint).toContain('沈舟');
        expect(world.text + world.hint).not.toMatch(/阿棠|错误分支/);
        expect(storyRecallContext(await recallStory(entry, '取兵符', floors))).toContain('沈舟');
        entry.storyMemory.recall = [];
        expect(storyRecallContext(await recallStory(entry, '取兵符', floors))).toBe('');
    });
});

describe('前情目录', () => {
    it('一批一条，超过 20 条按叙事顺序合卷，保留最近章节，超长文本总量有界', () => {
        const events = Array.from({ length: 250 }, (_, i) => ({ batch: i + 1, topic: 'plot' as const,
            text: '第' + (i + 1) + '幕在北门。' + '漫长章节。'.repeat(150), date: '冬至' }));
        const original = structuredClone(events);
        expect(storyDirectory(events.slice(0, 20)).split('\n')).toHaveLength(20);
        expect(storyDirectory(events.slice(0, 21))).toContain('1–5 合卷');
        const text = storyDirectory(events);
        expect(text.length).toBeLessThanOrEqual(DIRECTORY_LIMIT);
        expect(text.split('\n').length).toBeLessThanOrEqual(20);
        expect(text).toMatch(/第1幕[\s\S]+第249幕[\s\S]+第250幕/);
        expect(events).toEqual(original);
    });
    it('旧事没命中仍有目录，关闭分类不带入，修改和拆盒即时反映', async () => {
        const entry = createStoryTheaterDraft();
        entry.storyMemory = storyMemorySettings({ recall: ['plot', 'scene'] });
        entry.archives = Array.from({ length: 12 }, (_, i) => ({
            id: String(i), fromMessageId: i, toMessageId: i, messageCount: 1, createdAt: 0, strategy: 'summary',
            summary: '【主线】' + i + '年，北境雪夜。' + '市井喧闹。'.repeat(80) + '【知情范围】秘密。',
        }));
        const first = await recallStory(entry, '完全无关', []);
        expect(first.directory).toContain('0年，北境雪夜');
        expect(storyRecallContext(first)).not.toContain('秘密');
        entry.archives[0].summary = '【主线】南城。';
        entry.archives.pop();
        const edited = await recallStory(entry, '', []);
        expect(edited.directory).toContain('南城');
        expect(edited.directory).not.toContain('11年，北境');
        entry.storyMemory.directory = false;
        expect((await recallStory(entry, '', [])).directory).toBe('');
    });
});
