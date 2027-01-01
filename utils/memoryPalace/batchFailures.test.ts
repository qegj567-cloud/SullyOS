import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as safeApi from '../safeApi';
import { DB } from '../db';
import type { CharacterProfile } from '../../types';
import { EventBoxDB, MemoryNodeDB, RoomPlateDB } from './db';
import { detectPersonalityStyle, getLastDigestTs, runCognitiveDigestion, savePersonalityMemory } from './digestion';
import * as compression from './eventBoxCompression';
import * as extraction from './extraction';
import { SHOWN_IN_PLACE } from '../requestFailure';
import { getEmbeddings } from './embedding';
import { syncHistoryToMemory } from './historySync';
import { migrateOldMemories } from './migration';
import { getMemoryPalaceHighWaterMark, processMessageRange, processNewMessages } from './pipeline';
import * as related from './relatedMemories';
import { bootstrapPlatesFromHistory, getBootstrapResume, setBootstrapResume } from './roomPlates';
import * as vectorStore from './vectorStore';
import type { MemoryNode } from './types';

// 分批处理的记忆任务里有批次失败时：失败的批次不算已处理、能再补上，结果里带着失败的批数和原因，
// 不能当成「没有可整理的内容」。模型明确回空数组才是正常的「没有」。

const embedding = { baseUrl: 'https://embedding.invalid', apiKey: 'k', model: 'embed', dimensions: 2 };
const llm = { baseUrl: 'https://llm.invalid', apiKey: 'k', model: 'm' } as any;
const reply = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });

function node(id: string, charId: string, overrides: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id, charId, content: `原文 ${id}`, room: 'user_room', tags: [], importance: 5, mood: 'neutral',
        embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0, ...overrides,
    };
}

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('整理历史记忆到门牌', () => {
    const digested = async (charId: string) => (await MemoryNodeDB.getByCharId(charId)).filter(n => n.digestedAt).length;

    it('失败的批次不标成已看过，下次先补上；模型明确说没有的批次算完成', async () => {
        const charId = 'plate-batches';
        await MemoryNodeDB.saveMany(Array.from({ length: 36 }, (_, i) => node(`${charId}-${i}`, charId, { createdAt: i + 1 })));
        const request = vi.spyOn(safeApi, 'safeFetchJson')
            .mockRejectedValueOnce(new Error('余额不足'))
            .mockResolvedValueOnce(reply('抱歉，我无法处理。'))
            .mockResolvedValueOnce(reply('[]'));

        const first = await bootstrapPlatesFromHistory(charId, '小梨', '小明', llm);

        expect(first).toMatchObject({ batches: 1, nextBatch: 3, neededBatches: 3, failedBatches: [0, 1], complete: false });
        expect(first.failures.map(item => item.reason)).toEqual(['余额不足', expect.stringContaining('模型未返回有效')]);
        expect(await digested(charId)).toBe(12);

        request.mockResolvedValue(reply(JSON.stringify([{ room: 'user_room', text: '小明养了一只猫' }])));
        setBootstrapResume(charId, first.nextBatch, first.failedBatches);
        const second = await bootstrapPlatesFromHistory(charId, '小梨', '小明', llm, { ...getBootstrapResume(charId), maxBatches: 1 });
        // 补跑的材料比门牌上已有的认知早，要告诉模型
        const prompt = JSON.parse((request.mock.calls[3][1] as any).body).messages[0].content as string;
        expect(prompt).toContain('以下是较早的经历');
        expect(JSON.parse((request.mock.calls[0][1] as any).body).messages[0].content).not.toContain('以下是较早的经历');
        expect(second).toMatchObject({ batches: 1, failures: [], failedBatches: [1], complete: false });
        const third = await bootstrapPlatesFromHistory(charId, '小梨', '小明', llm, { startBatch: 3, retryBatches: second.failedBatches });
        expect(third).toMatchObject({ batches: 1, failedBatches: [], complete: true });
        expect(await digested(charId)).toBe(36);
        expect((await RoomPlateDB.getByCharId(charId)).flatMap(plate => plate.entries.map(e => e.text))).toContain('小明养了一只猫');
    });

    it('停在半路：已整理的计入进度，没轮到的下次接着', async () => {
        const charId = 'plate-stop';
        await MemoryNodeDB.saveMany(Array.from({ length: 36 }, (_, i) => node(`${charId}-${i}`, charId, { createdAt: i + 1 })));
        const stop = new AbortController();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValueOnce(reply('[]'))
            .mockImplementationOnce(async () => { stop.abort(); throw stop.signal.reason; });
        const result = await bootstrapPlatesFromHistory(charId, '小梨', '小明', { ...llm, signal: stop.signal });
        expect(result).toMatchObject({ batches: 1, nextBatch: 1, failures: [], failedBatches: [], complete: false });
        expect(await digested(charId)).toBe(12);
    });

    it('只存过进度数字的旧记录照样能续', () => {
        localStorage.setItem('mp_plateBootstrapBatch_old', '5');
        expect(getBootstrapResume('old')).toEqual({ startBatch: 5, retryBatches: [] });
        expect(getBootstrapResume('never')).toEqual({ startBatch: 0, retryBatches: [] });
    });
});

describe('旧记忆迁移', () => {
    const memories = [
        { id: 'a', date: '2026-03-01', summary: '一起去看了海边的日落', mood: 'auto' },
        { id: 'b', date: '2026-03-15', summary: '聊了很久关于工作的事', mood: 'auto' },
    ];
    beforeEach(() => { vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]); });

    it('全部失败时返回每批的原因', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValueOnce(new Error('密钥无效')).mockResolvedValueOnce(reply(''));
        const result = await migrateOldMemories('mig-all', '小梨', memories, llm, embedding);
        expect(result).toMatchObject({ migrated: 0, batches: 2 });
        expect(result.failures).toEqual([
            expect.objectContaining({ label: '2026-03 上旬', reason: '密钥无效' }), expect.objectContaining({ label: '2026-03 中旬', reason: '模型返回空内容' }),
        ]);
    });

    it('一批失败不影响另一批，写坏的回复也算失败', async () => {
        vi.spyOn(safeApi, 'safeFetchJson')
            .mockResolvedValueOnce(reply('[{"content": "没写完，"tags": []'))
            .mockResolvedValueOnce(reply(JSON.stringify([{ content: '我们聊了工作', room: 'study', importance: 5 }])));
        vi.spyOn(vectorStore, 'vectorizeAndStore').mockResolvedValue({ stored: 1, skipped: 0, storedIds: [] } as any);
        const result = await migrateOldMemories('mig-part', '小梨', memories, llm, embedding);
        expect(result).toMatchObject({ migrated: 1, batches: 2 });
        expect(result.failures.map(item => item.label)).toEqual(['2026-03 上旬']);
    });

    it('停止后返回没迁移的批次，传回来只跑这几批', async () => {
        const many = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, date: `2026-03-0${i + 1}`, summary: `第 ${i + 1} 天一起去了海边`, mood: 'auto' }));
        const stop = new AbortController();
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockImplementationOnce(async () => { stop.abort(); return reply('[]'); });
        const stopped = await migrateOldMemories('mig-stop', '小梨', many, { ...llm, signal: stop.signal }, embedding);
        expect(stopped.remaining).toEqual(['2026-03 上旬 (7-8/8)']);
        request.mockResolvedValue(reply('[]'));
        expect(await migrateOldMemories('mig-stop', '小梨', many, llm, embedding, undefined, undefined, stopped.remaining)).toMatchObject({ batches: 1, failures: [], remaining: [] });
        expect(JSON.parse((request.mock.calls[1][1] as any).body).messages[1].content).not.toContain('第 1 天');
    });
});

describe('旧记忆迁移：只剩收尾时停止', () => {
    it('返回没压缩的事件盒，接着做时只压缩这些盒子，不重新提取', async () => {
        vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
        const memories = [{ id: 'a', date: '2026-03-01', summary: '一起去看了海边的日落', mood: 'auto' }];
        const box = { id: 'mig-box', charId: 'mig-tail', name: '海边', tags: [], summaryNodeId: null, liveMemoryIds: ['1', '2', '3', '4'],
            archivedMemoryIds: [], compressionCount: 0, createdAt: 1, updatedAt: 1, lastCompressedAt: null };
        await EventBoxDB.save(box);
        const stop = new AbortController();
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('[]'));
        const compress = vi.spyOn(compression, 'maybeCompressEventBoxes').mockImplementationOnce(async () => { stop.abort(); return { compressed: 0, skipped: 0 }; });
        const stopped = await migrateOldMemories('mig-tail', '小梨', memories, { ...llm, signal: stop.signal }, embedding, undefined, undefined, undefined, undefined, undefined, [box.id]);
        expect(stopped).toMatchObject({ batches: 1, failures: [], remaining: [], unfinishedBoxIds: [box.id] });
        expect(request).toHaveBeenCalledTimes(1);

        compress.mockImplementationOnce(async ids => {
            expect([...ids]).toEqual([box.id]);
            await EventBoxDB.save({ ...box, liveMemoryIds: [] });
            return { compressed: 1, skipped: 0 };
        });
        const resumed = await migrateOldMemories('mig-tail', '小梨', memories, llm, embedding, undefined, undefined, stopped.remaining, undefined, undefined, stopped.unfinishedBoxIds);
        expect(resumed).toMatchObject({ batches: 0, failures: [], remaining: [], unfinishedBoxIds: [] });
        expect(compress).toHaveBeenCalledTimes(2);
        expect(request).toHaveBeenCalledTimes(1);
    });
});

describe('旧记忆迁移：收尾时读库失败', () => {
    it('已入库的批次照样算完成，读不出的盒子记为未整合', async () => {
        vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(JSON.stringify([{ content: '我们看了日落', room: 'study', importance: 5 }])));
        vi.spyOn(vectorStore, 'vectorizeAndStore').mockResolvedValue({ stored: 1, skipped: 0, storedIds: [] } as any);
        vi.spyOn(compression, 'maybeCompressEventBoxes').mockResolvedValue({ compressed: 0, skipped: 1 });
        const broken = new Error('read failed');
        vi.spyOn(EventBoxDB, 'getById').mockRejectedValue(broken);
        vi.spyOn(MemoryNodeDB, 'getByCharId').mockRejectedValue(broken);
        const result = await migrateOldMemories('mig-read', '小梨', [{ id: 'a', date: '2026-03-01', summary: '看日落', mood: 'auto' }], llm, embedding, undefined, undefined, undefined, undefined, undefined, ['box']);
        expect(result).toMatchObject({ migrated: 1, batches: 1, failures: [], remaining: [], unfinishedBoxIds: ['box'] });
        expect(vi.mocked(console.warn).mock.calls.filter(call => call.includes(broken)).length).toBeGreaterThanOrEqual(2);
    });
});

describe('旧记忆迁移：重试时档案变过', () => {
    it('标签对不上的批次改跑整个时段，不会一批没跑就算完成', async () => {
        vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
        const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, date: `2026-03-0${i + 1}`, summary: `第 ${i + 1} 天一起去了海边`, mood: 'auto' }));
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('[]'));
        // 失败时有 8 条，重试前又多了一条
        const result = await migrateOldMemories('mig-shift', '小梨', many, llm, embedding, undefined, undefined, ['2026-03 上旬 (7-8/8)']);
        expect(result).toMatchObject({ batches: 2, failures: [] });
        expect(request.mock.calls.map(call => JSON.parse((call[1] as any).body).messages[1].content).join()).toContain('第 9 天');
    });
});

describe('认知消化与认知风格评估', () => {
    it('回复无法解析时报失败，送审的记忆不标成已整理、不推进消化时间', async () => {
        const charId = 'digest-broken';
        const memory = node(`${charId}-1`, charId);
        await MemoryNodeDB.save(memory);
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('我想了很多。'));
        await expect(runCognitiveDigestion(charId, '小梨', '', llm, true)).rejects.toThrow('模型未返回有效的审视结果');
        expect((await MemoryNodeDB.getById(memory.id))?.digestedAt).toBeUndefined();
        expect(getLastDigestTs(charId)).toBe(0);
    });

    it('结果写不进去时报失败，不当成没有变化', async () => {
        const charId = 'digest-write';
        await MemoryNodeDB.save(node(`${charId}-1`, charId));
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('[]'));
        vi.spyOn(MemoryNodeDB, 'commitGuarded').mockRejectedValue(new Error('磁盘已满'));
        await expect(runCognitiveDigestion(charId, '小梨', '', llm, true)).rejects.toThrow('磁盘已满');
        expect(getLastDigestTs(charId)).toBe(0);
    });

    it('评估认知风格不写记忆，确认后才写', async () => {
        const charId = 'style';
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('{"style":"analytical","ruminationTendency":0.6,"reasoning":"冷静"}'));
        const result = await detectPersonalityStyle(charId, '小梨', '', llm);
        expect(await MemoryNodeDB.getByCharId(charId)).toEqual([]);
        await savePersonalityMemory(charId, result);
        expect((await MemoryNodeDB.getByCharId(charId)).map(n => n.content)).toEqual([expect.stringContaining('分析型')]);
    });
});

describe('从聊天提取', () => {
    const seed = async (charId: string, count: number) => {
        const ids: number[] = [];
        for (let i = 0; i < count; i++) {
            ids.push(await DB.saveMessage({ charId, role: i % 2 ? 'assistant' : 'user', type: 'text', content: `第${i}句`, timestamp: 1000 + i } as any));
        }
        return ids;
    };
    const character = (id: string): CharacterProfile => ({
        id, name: '小梨', avatar: '', description: '', systemPrompt: '', memoryPalaceEnabled: true, autoArchiveEnabled: true,
        memoryPalaceWaterline: { preset: 'custom', hotZoneSize: 20, bufferThreshold: 10 } as any,
        memories: [{ id: 'old', date: '2026-01-01', summary: '旧记忆', mood: 'auto' }, { id: 'to-delete', date: '2026-01-02', summary: '要删的', mood: 'auto' }],
    });
    const run = (charId: string) => syncHistoryToMemory({ charId, charName: '小梨', embedding, llm, userName: '小明' });
    beforeEach(() => { vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]); });

    it('手动区间总结：请求失败时报原因，不说成没有可记的内容', async () => {
        const ids = await seed('range-failed', 12);
        vi.spyOn(extraction, 'extractMemoriesFromBuffer').mockRejectedValue(new Error('接口超时'));
        const result = await processMessageRange('range-failed', '小梨', embedding, llm, ids[0], ids[11], '小明');
        expect(result.error).toContain('接口超时');
        expect(result.failedRanges).toEqual([{ from: ids[0], to: ids[11] }]);
        expect((result.cause as Error).message).toBe('接口超时');
    });

    it('记忆入库后摘便利贴失败：水位线照样推进，同一批不会重复入库', async () => {
        const charId = 'unpin-failed';
        await seed(charId, 60);
        await DB.saveCharacter(character(charId));
        const pinned = node(`${charId}-pinned`, charId, { pinnedUntil: Date.now() + 86_400_000 });
        await MemoryNodeDB.save(pinned);
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => Response.json({
            data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [1, index] })),
        })));
        vi.spyOn(extraction, 'extractMemoriesFromBuffer').mockResolvedValue({
            memories: [node(`${charId}-new`, charId)], crossTimeLinks: [], eventBoxHints: [], corrections: [], unpinIds: [pinned.id],
        });
        vi.spyOn(MemoryNodeDB, 'commitGuarded').mockRejectedValue(new Error('写库失败'));
        const result = await processNewMessages([], charId, '小梨', embedding, llm, '小明', true);
        expect(result?.stored).toBe(1);
        expect(getMemoryPalaceHighWaterMark(charId)).toBeGreaterThan(0);
    });

    it('同步历史消息：某轮失败报失败和原因，不报完成', async () => {
        await seed('sync-failed', 60);
        await DB.saveCharacter(character('sync-failed'));
        vi.spyOn(extraction, 'extractMemoriesFromBuffer').mockRejectedValue(new Error('接口超时'));
        expect(await run('sync-failed')).toMatchObject({ status: 'failed', processed: 0, reason: '接口超时' });
    });

    it('同步历史消息：日度档案并进最新的记忆，期间删掉的不恢复、新增的保留', async () => {
        const charId = 'sync-merge';
        await seed(charId, 60);
        await DB.saveCharacter(character(charId));
        vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
            const input = JSON.parse(init.body).input as string[];
            return { ok: true, json: async () => ({ data: input.map((_, index) => ({ index, embedding: [1, index] })) }) };
        }));
        vi.spyOn(extraction, 'extractMemoriesFromBuffer').mockImplementation(async () => {
            const now = (await DB.getCharacter(charId))!;
            await DB.saveCharacter({ ...now, memories: [now.memories[0], { id: 'from-elsewhere', date: '2026-02-01', summary: '别处写入的', mood: 'auto' }] });
            return { memories: [node(`${charId}-new`, charId, { content: '新提取的记忆' })], crossTimeLinks: [], eventBoxHints: [], corrections: [], unpinIds: [] };
        });
        expect(await run(charId)).toEqual({ status: 'done', processed: 40 });
        expect((await DB.getCharacter(charId))!.memories.map(item => item.summary)).toEqual(['旧记忆', '别处写入的', '新提取的记忆']);
    });

    it('同步历史消息：期间关掉全自动记忆后不再请求', async () => {
        await seed('sync-gone', 60);
        await DB.saveCharacter({ ...character('sync-gone'), autoArchiveEnabled: false });
        const extract = vi.spyOn(extraction, 'extractMemoriesFromBuffer');
        expect(await run('sync-gone')).toEqual({ status: 'stopped', processed: 0 });
        expect(extract).not.toHaveBeenCalled();
    });

    it('用户发起的失败只在原处提示，后台的照旧点亮「查看报错」', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'));
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
        const messages = [{ id: 1, charId: 'c', role: 'user', type: 'text', content: '今天去看海', timestamp: 1 }] as any;
        const { signal } = new AbortController();
        const firstArgs = () => vi.mocked(console.error).mock.calls.map(call => call[0]);
        await expect(extraction.extractMemoriesFromBuffer(messages, 'c', '小梨', { ...llm, signal })).rejects.toThrow();
        await expect(getEmbeddings(['文本'], { ...embedding, signal })).rejects.toThrow();
        expect(firstArgs()).toEqual([SHOWN_IN_PLACE, SHOWN_IN_PLACE]);
        vi.mocked(console.error).mockClear();
        await expect(extraction.extractMemoriesFromBuffer(messages, 'c', '小梨', llm)).rejects.toThrow();
        await expect(getEmbeddings(['文本'], embedding)).rejects.toThrow();
        expect(firstArgs()).toHaveLength(2);
        expect(firstArgs()).not.toContain(SHOWN_IN_PLACE);
    });

    describe('中途停止', () => {
        const memoryReply = reply(JSON.stringify([{ content: '新提取的记忆', room: 'living_room', importance: 5, mood: 'happy', tags: [] }]));
        /** 请求发出后停住，收到停止信号才拒绝 */
        const hang = (init: any) => new Promise<never>((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
        const embed = (init: any) => Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [1, index] })) });
        const start = (charId: string, signal: AbortSignal) =>
            processNewMessages([], charId, '小梨', embedding, llm, '小明', true, undefined, { signal });
        const setup = async (charId: string) => {
            await seed(charId, 60);
            await DB.saveCharacter(character(charId));
            return new AbortController();
        };
        const expectNothingWritten = async (charId: string) => {
            expect(await MemoryNodeDB.getByCharId(charId)).toEqual([]);
            expect(getMemoryPalaceHighWaterMark(charId)).toBe(0);
        };

        it('提取请求途中停止：请求中断、不写库、不推进水位线，锁释放后能重跑', async () => {
            const charId = 'stop-extract', stop = await setup(charId);
            const request = vi.spyOn(safeApi, 'safeFetchJson').mockImplementationOnce((_url, init) => hang(init) as any);
            const task = start(charId, stop.signal);
            await vi.waitFor(() => expect(request).toHaveBeenCalled());
            stop.abort();
            await expect(task).rejects.toMatchObject({ name: 'AbortError' });
            await expectNothingWritten(charId);

            request.mockResolvedValue(memoryReply);
            vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => embed(init)));
            expect(await start(charId, new AbortController().signal)).toMatchObject({ stored: 1, processedMessages: 40 });
        });

        it('向量化途中停止：同样整批不写，不报成失败', async () => {
            const charId = 'stop-embed', stop = await setup(charId);
            vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(memoryReply);
            const fetchMock = vi.fn((_url: string, init: any) => hang(init));
            vi.stubGlobal('fetch', fetchMock);
            const task = start(charId, stop.signal);
            await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
            stop.abort();
            await expect(task).rejects.toMatchObject({ name: 'AbortError' });
            await expectNothingWritten(charId);
            expect(console.error).not.toHaveBeenCalled();
        });

        it('已经入库后才停止：照常返回结果，水位线和档案建议都在', async () => {
            const charId = 'stop-late', stop = await setup(charId);
            vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(memoryReply);
            vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => embed(init)));
            const save = MemoryNodeDB.saveVectorizedMany;
            vi.spyOn(MemoryNodeDB, 'saveVectorizedMany').mockImplementation(async entries => { await save(entries); stop.abort(); });
            const result = await start(charId, stop.signal);
            expect(result?.stopped).toBe(true);
            expect(result?.autoArchive?.fragments).toHaveLength(1);
            expect(getMemoryPalaceHighWaterMark(charId)).toBeGreaterThan(0);
        });

        it('同步历史消息：停止后返回已停止', async () => {
            const charId = 'stop-sync', stop = await setup(charId);
            const request = vi.spyOn(safeApi, 'safeFetchJson').mockImplementation((_url, init) => hang(init) as any);
            const task = syncHistoryToMemory({ charId, charName: '小梨', embedding, llm, userName: '小明', signal: stop.signal });
            await vi.waitFor(() => expect(request).toHaveBeenCalled());
            stop.abort();
            expect(await task).toEqual({ status: 'cancelled', processed: 0 });
            expect((await DB.getCharacter(charId))!.memories).toHaveLength(2);
        });
    });
});

describe('服务商一直忙：停下，其余的记为未完成', () => {
    const busy = Object.assign(new Error('API Error 503: overloaded'), { httpStatus: 503 });
    beforeEach(() => { vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]); });

    it('旧记忆迁移', async () => {
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(busy);
        const result = await migrateOldMemories('mig-busy', '小梨', [
            { id: 'a', date: '2026-03-01', summary: '看日落', mood: 'auto' }, { id: 'b', date: '2026-03-15', summary: '聊工作', mood: 'auto' }, { id: 'c', date: '2026-04-15', summary: '下雨', mood: 'auto' },
        ], llm, embedding);
        expect(request).toHaveBeenCalledTimes(1);
        expect(result).toMatchObject({ batches: 3, migrated: 0 });
        expect(result.failures.map(item => item.cause)).toEqual([busy, busy, busy]);
    });

    it('余额不足不是忙，照旧跑完其余批次', async () => {
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(Object.assign(new Error('API Error 429: 余额不足'), { httpStatus: 429 }));
        await migrateOldMemories('mig-quota', '小梨', [
            { id: 'a', date: '2026-03-01', summary: '看日落', mood: 'auto' }, { id: 'b', date: '2026-03-15', summary: '聊工作', mood: 'auto' },
        ], llm, embedding);
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('整理历史记忆到门牌：没轮到的批次留给下次续传', async () => {
        const charId = 'plate-busy';
        await MemoryNodeDB.saveMany(Array.from({ length: 36 }, (_, i) => node(`${charId}-${i}`, charId, { createdAt: i + 1 })));
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(busy);
        expect(await bootstrapPlatesFromHistory(charId, '小梨', '小明', llm)).toMatchObject({ batches: 0, nextBatch: 1, failedBatches: [0], complete: false });
        expect(request).toHaveBeenCalledTimes(1);
    });

    it('从聊天提取：手动区间忙时停下，自动整理有一批失败就停，未跑的都算失败', async () => {
        const ids: number[] = [];
        for (let i = 0; i < 620; i++) ids.push(await DB.saveMessage({ charId: 'chat-busy', role: i % 2 ? 'assistant' : 'user', type: 'text', content: `第${i}句`, timestamp: 1000 + i } as any));
        const extract = vi.spyOn(extraction, 'extractMemoriesFromBuffer').mockRejectedValue(busy);
        const range = await processMessageRange('chat-busy', '小梨', embedding, llm, ids[0], ids.at(-1)!, '小明');
        expect(extract).toHaveBeenCalledTimes(1);
        expect([range.failedRanges?.length, range.failedRanges?.[0].from, range.failedRanges?.at(-1)?.to]).toEqual([3, ids[0], ids.at(-1)]);

        extract.mockClear().mockRejectedValue(new Error('回复格式不对'));
        const rows = await DB.getMessagesByCharId('chat-busy', true);
        const auto = await processNewMessages(rows, 'chat-busy', '小梨', embedding, llm, '小明', true);
        expect(extract).toHaveBeenCalledTimes(1);
        expect(auto?.batches.length).toBeGreaterThan(1);
        expect(auto?.batches.every(batch => !batch.ok)).toBe(true);
        expect(getMemoryPalaceHighWaterMark('chat-busy')).toBe(0);
    }, 15_000);
});
