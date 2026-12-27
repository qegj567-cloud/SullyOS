import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Message, StoryTheaterArchive, StoryTheaterEntry } from '../types';
import type { MemoryNode, ScoredMemory } from './memoryPalace/types';
import { MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import * as embeddings from './memoryPalace/embedding';
import * as hybrid from './memoryPalace/hybridSearch';
import { recallStory, storyRecallQueries } from './storyRecall';
import { storyMemorySettings, storyRecordingGuide } from './storyMemorySettings';
import { createStoryTheaterDraft, normalizeStoryTheater, storyTheaterThreadId } from './storyTheater';

const box = (n: number, summary: string): StoryTheaterArchive => ({
    id: String(n), strategy: 'summary', fromMessageId: n, toMessageId: n, messageCount: 1, createdAt: n, summary,
});
const story = (...archives: StoryTheaterArchive[]): StoryTheaterEntry => ({ ...createStoryTheaterDraft(), id: 'novel', archives });
const thread = storyTheaterThreadId('novel');
const chapter = (content: string): Message => ({
    id: 3, role: 'assistant', charId: thread, type: 'text', content, timestamp: 123, metadata: { source: 'story_theater' },
});
const node = (id: string, content: string, charId = thread) => ({ id, charId, content, embedded: true }) as MemoryNode;
const embedding = { baseUrl: 'https://example.invalid', apiKey: 'test', dimensions: 2, model: 'mock' };
const vectorBox = { ...box(2, ''), strategy: 'vector' as const, memoryNodeIds: ['v', 'missing', 'wrong'] };
afterEach(() => vi.restoreAllMocks());

describe('长篇前情', () => {
    it('保留旧摘要，主线必记，空召回不回退到全选，记录与召回互不覆盖', async () => {
        const entry = story(box(1, '旧事件'), box(2, '【人物关系】重归于好。\n【知情范围】只有叶青看见。'));
        const first = await recallStory(entry, '', []);
        expect(first.directory).toContain('旧事件');
        expect(first.text).not.toContain('旧事件');
        entry.storyMemory = { record: ['items'], recall: ['knowledge', 'knowledge'], depth: 'rich' };
        const normalized = normalizeStoryTheater(entry);
        expect(normalized.storyMemory).toEqual({ record: ['plot', 'items'], recall: ['knowledge'], depth: 'rich' });
        const guide = storyRecordingGuide(normalized.storyMemory, true);
        expect(guide).toContain('【物品去向】');
        expect(guide).not.toContain('【知情范围】');
        const result = await recallStory(normalized, '重归于好', []);
        expect(result.text).toContain('只有叶青看见');
        expect(result.text).not.toMatch(/重归于好|旧事件/);
        expect((await recallStory({ ...entry, storyMemory: storyMemorySettings({ recall: [] }) }, '', [])).count).toBe(0);
    });
    it('跨越百章找前因，保留最近状态、来源和顺序，不把全部旧摘要塞进请求', async () => {
        const entry = story(box(1, '【伏笔约定】渡口掌柜承诺凭白铜鱼符放行。'),
            ...Array.from({ length: 100 }, (_, i) => box(i + 2, '【主线】第' + i + '天，' + '市井喧闹。'.repeat(48))),
            box(102, '【场景变化】一行抵达北门。\n【人物关系】阿朔认叶青作师父。\n【伏笔约定】北门宵禁已解除。'));
        entry.storyMemory = storyMemorySettings({ depth: 'brief' });
        const result = await recallStory(entry, '把白铜鱼符递给掌柜', []);
        expect(result.text).toMatch(/事件盒 1【伏笔约定】渡口掌柜[\s\S]+事件盒 102【场景变化】一行抵达北门[\s\S]+作师父/);
        expect(result.text.length).toBeLessThanOrEqual(1200);
        expect(result.text).not.toContain('第0天');
        entry.storyMemory.depth = 'allSummaries';
        expect((await recallStory(entry, '', [])).count).toBe(104);
    });
    it('整段近景匹配时仍给本轮短线索留位置，向量库读取失败不丢摘要', async () => {
        const crowd = '月下的风车忽然停止转动，众人聚在断桥尽头等木匠修桥。';
        const entry = story(box(1, '掌柜收下鱼符。'), vectorBox,
            box(3, crowd + '甲'.repeat(900)), box(4, '乙'.repeat(900)));
        entry.storyMemory = storyMemorySettings({ depth: 'brief', directory: false });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(MemoryNodeDB, 'getByCharId').mockRejectedValue(new Error('read failed'));
        const result = await recallStory(entry, '鱼符', [chapter(crowd)]);
        expect(result.text).toContain('掌柜收下鱼符');
        expect(result.text).toContain('事件盒 3');
        expect(result.fallback).toContain('未能读取');
    });
    it('取本分支的场景和正文首尾，排除幕后、选择、隐藏原文、别线和媒体', () => {
        const entry = story();
        const queries = storyRecallQueries(entry, '梧桐巷 data:image/png;base64,secret', [
            { ...chapter('其他分支'), charId: 'story-theater:else' },
            { ...chapter('隐藏楼层'), metadata: { source: 'story_theater', theaterArchived: true } },
            { ...chapter('继续指令'), metadata: { source: 'story_theater', theaterContinue: true } },
            chapter('<scene_header>城西</scene_header><story_text>相遇' + '风'.repeat(5000) +
                '归还鱼符</story_text><mini_theater>番外</mini_theater><reply_choices>错误选项</reply_choices>'),
        ]);
        expect(queries.scene).toMatch(/城西[\s\S]+相遇[\s\S]+归还鱼符/);
        expect(queries.scene).not.toMatch(/隐藏|指令|番外|错误|其他/);
        expect(queries.advance).toBe('梧桐巷');
    });
    it('长摘要保留靠近章末的线索，保留跨章重复事件，截选不改变原文', async () => {
        const long = '灯火未熄。'.repeat(1100) + '钥匙藏在木鸢下面。';
        const entry = story(box(1, long), box(2, '【场景变化】夜渡。'), box(3, '【场景变化】夜渡。'));
        entry.storyMemory = storyMemorySettings({ depth: 'brief' });
        const result = await recallStory(entry, '去拿钥匙', []);
        expect(result.text).toMatch(/钥匙藏在木鸢下面。\n事件盒 2.*夜渡。\n事件盒 3.*夜渡。/);
        expect(result.text.length).toBeLessThanOrEqual(1200);
        expect(entry.archives[0].summary).toBe(long);
        entry.storyMemory.depth = 'allSummaries';
        expect((await recallStory(entry, '去拿钥匙', [])).text).toContain(long);
    });
    it('校对拆分沿用事件盒编号和剧情日期，混合向量归档取本地最新文本，不复活已删节点', async () => {
        const entry = story({ ...box(1, '旧稿'), reviewItems: [
            { id: 'a', storyDate: '十年后', content: '【场景变化】换了新城。' },
            { id: 'b', storyDate: '倒叙', content: '【物品去向】青瓷归还。' },
        ] }, vectorBox);
        const nodes = vi.spyOn(MemoryNodeDB, 'getByCharId').mockResolvedValue([
            node('v', '剧情时间：春末\n【物品去向】新主人是阿朔。'), node('wrong', '串线', 'story-theater:other'),
            node('unlinked', '孤立旧记忆'),
        ]);
        vi.spyOn(MemoryVectorDB, 'getAllByCharId').mockResolvedValue([]);
        const embed = vi.spyOn(embeddings, 'getEmbeddings').mockResolvedValue([Float32Array.of(1, 0), Float32Array.of(0, 1)]);
        vi.spyOn(hybrid, 'hybridSearch').mockResolvedValue([{ node: node('missing', '远端残留'), similarity: 1, bm25Score: 1 } as ScoredMemory]);
        const result = await recallStory(entry, '青瓷现在在哪里', [chapter('春末到了')], embedding);
        expect(nodes).toHaveBeenCalledWith(thread);
        expect(embed).toHaveBeenCalledTimes(1);
        expect(embed.mock.calls[0][0]).toEqual(['青瓷现在在哪里', '春末到了']);
        expect(result.directory).toContain('阿朔');
        expect(result.directory).not.toMatch(/旧稿|远端残留|串线|孤立旧记忆/);
        entry.initialWorld = [{ topic: 'items', key: '青瓷', value: '在北门' }, { topic: 'knowledge', key: '青瓷', value: '未公开' }];
        entry.storyMemory = storyMemorySettings({ recall: ['items'] });
        await recallStory(entry, '找青瓷', [], embedding);
        expect(embed.mock.calls[1][0]).toEqual(['找青瓷', '青瓷 在北门']);
        expect(result.text).toMatch(/事件盒 1.*十年后.*\n事件盒 2.*倒叙.*\n向量批次 1.*春末.*阿朔/);
        expect(result.text).not.toMatch(/旧稿|远端残留|串线|孤立旧记忆/);
        expect(result.fallback).toBeUndefined();
    });
    it('向量服务故障时可按本地原文找回，关闭召回与真实陪伴都不读库', async () => {
        const entry = story(vectorBox);
        const read = vi.spyOn(MemoryNodeDB, 'getByCharId').mockResolvedValue([node('v', '【人物关系】恢复盟约。')]);
        const error = new Error('offline');
        const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(embeddings, 'getEmbeddings').mockRejectedValue(error);
        vi.spyOn(MemoryVectorDB, 'getAllByCharId').mockResolvedValue([]);
        await recallStory({ ...entry, writesToCharacterMemory: true }, '盟约', [], embedding);
        await recallStory({ ...entry, storyMemory: storyMemorySettings({ recall: [] }) }, '盟约', [], embedding);
        expect(read).not.toHaveBeenCalled();
        const result = await recallStory(entry, '盟约', [], embedding);
        expect(result.fallback).toContain('向量查询失败');
        expect(result.text).toContain('恢复盟约');
        expect(log).toHaveBeenCalledWith(expect.any(String), error);
    });
});
