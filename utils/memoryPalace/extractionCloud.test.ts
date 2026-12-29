// 日常记忆提取交云端：什么时候交、在飞时怎么办、结果回来怎么入库、什么情况作废或留着重试。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    amsg2On: true,
    submit: vi.fn(),
    cancelTask: vi.fn(async () => ({ alreadyGone: false })),
    getRemoteTaskStatus: vi.fn(async (): Promise<unknown> => ({ state: 'pending' })),
    drain: vi.fn(async (): Promise<unknown[] | null> => []),
}));
vi.mock('../cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('../activeMsgClient', () => ({
    ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: async () => {}, getRemoteTaskStatus: h.getRemoteTaskStatus },
}));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://w.test', enabled: h.amsg2On }) } }));
/** 问云端时拉的那一趟账本；默认什么都没有 */
vi.mock('../activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));

import type { CloudGenSubmitInput } from '../cloudGen/types';
import { readCloudGenPending, writeCloudGenPending } from '../cloudGen/pending';
import { cancelCloudGenJob, closeCloudGenJob, endUnreachableCloudGenJobs, getCloudGenJob, isBackgroundCloudGenStalled, isCloudGenJobClosed, markCloudGenJobFailed, putCloudGenJob, updateCloudGenJob } from '../cloudGen/registry';
import { lander } from '../cloudGen/landers/memoryExtract';
import { DB } from '../db';
import * as safeApi from '../safeApi';
import { processNewMessagesWithAutoArchive } from './autoArchive';
import { EventBoxDB, MemoryNodeDB, MemoryVectorDB } from './db';
import { CLOUD_WAIT_LABEL, dropCloudMemoryWork } from './cloudWork';
import { MEMORY_EXTRACTION_STORED_EVENT, settlePendingExtraction, type PendingExtraction } from './extractionCloud';
import { getReliableMemoryPalaceHighWaterMark, setReliableMemoryPalaceHighWaterMark } from './highWaterMark';
import { syncHistoryToMemory } from './historySync';
import { EXTRACTION_RETRY_BACKOFF_MS, lockMemoryForTurnRevision, processMessageRange, processNewMessages } from './pipeline';
import * as related from './relatedMemories';
import { assertVectorizeSucceeded } from '../vectorizeFailure';
import * as cloudAnalytics from '../cloudGen/analytics';
import type { MemoryNode } from './types';
import { wipeAllMemoryPalace } from './wipe';

const embedding = { baseUrl: 'https://embedding.invalid', apiKey: 'k', model: 'embed', dimensions: 2 };
const llm = { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm', apiType: 'openai' as const };
// 60 条消息、热区 20：缓冲区 40 条，其中 20 条是用户说的
const waterline = { preset: 'custom', hotZoneSize: 20, bufferThreshold: 10 } as any;
const memory = (content: string, extra: object = {}) => ({ content, room: 'living_room', importance: 5, mood: 'happy', tags: [], ...extra });
const chatReply = (items: unknown) => ({ choices: [{ message: { role: 'assistant' as const, content: JSON.stringify(items) }, finish_reason: 'stop' as string | null }] });

let embedOk = true;
const embedRequests = vi.fn();
const dispatched: Event[] = [];
let seq = 0;
let charId = '';
let ids: number[] = [];

const seed = async (total: number, text = (i: number) => `第${i}句话，聊聊天`) => {
    for (let i = 0; i < total; i++) {
        ids.push(await DB.saveMessage({ charId, role: i % 2 ? 'assistant' : 'user', type: 'text', content: text(i), timestamp: Date.UTC(2026, 0, 5, 3, i) } as any));
    }
};
const daily = (progress?: (s: string) => void) =>
    processNewMessagesWithAutoArchive([], charId, '小梨', embedding, llm, '小明', false, progress, { waterline });
const manual = () => processNewMessages([], charId, '小梨', embedding, llm, '小明', true, undefined, { waterline });
const hwm = () => getReliableMemoryPalaceHighWaterMark(charId);
const nodes = () => MemoryNodeDB.getByCharId(charId);
const pending = () => readCloudGenPending<PendingExtraction>('memory-extract', charId);
const job = () => getCloudGenJob(charId, 'memory-extract');
/** 把现在拨到真实时刻之后多少毫秒 */
const later = (ms: number) => { const at = Date.now() + ms; vi.spyOn(Date, 'now').mockReturnValue(at); };
const broadcasts = (type: string) => dispatched.filter(event => event.type === type);

/** 交出一份，再让结果落地（走真的落地函数），等后台入库结束。 */
const landReply = async (items: unknown) => {
    const record = job()!;
    return lander.land(chatReply(items), record, {});
};
/** 入库是后台跑的：锁放开就是跑完了。 */
const settled = () => vi.waitFor(() => {
    const unlock = lockMemoryForTurnRevision(charId);
    expect(unlock).toBeTruthy();
    unlock!();
});
const submitAndLand = async (items: unknown) => {
    await daily();
    expect(await landReply(items)).toBe('landed');
    await settled();
};

beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm }));
    charId = `cloud-extract-${seq++}`;
    ids = [];
    embedOk = true;
    dispatched.length = 0;
    embedRequests.mockClear();
    h.amsg2On = true;
    h.cancelTask.mockClear();
    h.getRemoteTaskStatus.mockReset().mockResolvedValue({ state: 'pending' });
    h.drain.mockReset().mockResolvedValue([]);
    h.submit.mockReset().mockImplementation(async (input: CloudGenSubmitInput) => {
        const jobId = h.submit.mock.calls.length > 1 ? `job-${charId}-${h.submit.mock.calls.length}` : `job-${charId}`;
        putCloudGenJob({
            jobId, purpose: input.purpose, charId: input.char.id, charName: input.char.name, uuid: `u-${jobId}`,
            submittedAt: Date.now(), snapshotAt: input.snapshotAt ?? 0, status: 'running', notify: false,
            context: JSON.parse(JSON.stringify(input.context)),
        });
        return { route: 'cloud', jobId };
    });
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.stubGlobal('window', { dispatchEvent: (event: Event) => { dispatched.push(event); return true; }, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
        embedRequests(url);
        if (!embedOk) return new Response('{}', { status: 401 }); // 401 不自动重试
        return Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [1, index] })) });
    }));
    vi.spyOn(related, 'fetchRelatedMemoriesForExtraction').mockResolvedValue([]);
    await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true, autoArchiveEnabled: true } as any);
    await seed(60);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('交任务', () => {
    it('日常触发、只有一份请求：交云端，本机不调模型、不入库、不推水位', async () => {
        const localRequest = vi.spyOn(safeApi, 'safeFetchJson');
        const result = await daily();
        expect(result).toMatchObject({ stored: 0, skipReason: 'lock' });
        expect(localRequest).not.toHaveBeenCalled();
        expect(await nodes()).toEqual([]);
        expect(await hwm()).toBe(0);
        const input: CloudGenSubmitInput = h.submit.mock.calls[0][0];
        expect(input).toMatchObject({
            purpose: 'memory-extract', char: { id: charId, name: '小梨' }, api: llm,
            params: { temperature: 0.4, max_tokens: 12000 },
            apiMeta: { appId: 'memorypalace', purpose: '记忆提取', charId },
            context: { waterline: 0, messageIds: ids.slice(0, 40), relatedIds: [], pinned: [], charName: '小梨', userName: '小明' },
        });
        // 上下文进 localStorage，不能带正文
        expect(JSON.stringify(input.context)).not.toContain('聊聊天');
        // 锁放开了，别的整理照常能跑
        await settled();
    });

    it('交出去的消息与参数和本机请求体一致', async () => {
        const localRequest = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('一起看海')]));
        await daily();
        closeCloudGenJob(job()!.jobId);
        h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
        await daily();
        const { model, stream, messages, ...params } = JSON.parse((localRequest.mock.calls[0][1] as any).body);
        expect(h.submit.mock.calls[0][0]).toMatchObject({ messages, params });
        expect(params).toEqual({ temperature: 0.4, max_tokens: 12000 });
        expect({ model, stream }).toEqual({ model: 'm', stream: false });
        expect(localRequest.mock.calls[0][4]).toEqual(h.submit.mock.calls[0][0].apiMeta);
    });

    it.each([
        ['m', undefined, { temperature: 0.4, max_tokens: 12000, reasoning_effort: 'high' }],
        ['m', 16001, { temperature: 0.4, max_tokens: 16001, reasoning_effort: 'high' }],
        ['gpt-5.1', 1, { max_tokens: 1, reasoning_effort: 'high' }], // 思考时不收 temperature
    ] as const)('副 API 的额度和推理强度在云端和本机一致（%s, %s）', async (model, maxTokens, params) => {
        const localRequest = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('一起看海')]));
        const run = () => processNewMessagesWithAutoArchive([], charId, '小梨', embedding, { ...llm, model, maxTokens, reasoningEffort: 'high' }, '小明', false, undefined, { waterline });
        await run();
        closeCloudGenJob(job()!.jobId);
        h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
        await run();
        const { model: _model, stream: _stream, messages: _messages, ...local } = JSON.parse((localRequest.mock.calls[0][1] as any).body);
        expect(h.submit.mock.calls[0][0].params).toEqual(params);
        expect(local).toEqual(params);
    });

    describe('切完多于一份', () => {
        // 60 条长消息、热区 20：缓冲区 40 条，每条约 2000 字，要分好几份
        beforeEach(async () => {
            await setReliableMemoryPalaceHighWaterMark(charId, ids[59]);
            ids = [];
            await seed(60, i => `<${i}号>` + '甲'.repeat(2000));
        });
        const submitted = (n: number): CloudGenSubmitInput => h.submit.mock.calls[n][0];

        it.each([['有记忆', [memory('长谈')]], ['空数组', []], ['只有指令', [{ correct: 'O0', note: '已经搬家' }]]])('只交最前面一份，水位停在它的末尾，下一轮接着交下一份（%s）', async (_name, items) => {
            const localRequest = vi.spyOn(safeApi, 'safeFetchJson');
            expect(await daily()).toMatchObject({ stored: 0, skipReason: 'lock' });
            const { messageIds } = submitted(0).context as any;
            const size = messageIds.length;
            expect(size).toBeGreaterThan(5);
            expect(size).toBeLessThan(20);
            expect(messageIds).toEqual(ids.slice(0, size));
            const sent = JSON.stringify(submitted(0).messages);
            expect(sent).toContain(`<${size - 1}号>`);
            expect(sent).not.toContain(`<${size}号>`);

            await landReply(items);
            await settled();
            expect(await hwm()).toBe(ids[size - 1]);
            expect(h.submit).toHaveBeenCalledTimes(1); // 落地后不主动接着交

            await daily();
            expect((submitted(1).context as any).messageIds).toEqual(ids.slice(size, size * 2));
            expect(localRequest).not.toHaveBeenCalled();
        });

        it('交不上云端：本机跑完全部几份，全部成功才写', async () => {
            h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
            const before = await hwm();
            const request = vi.spyOn(safeApi, 'safeFetchJson')
                .mockResolvedValueOnce(chatReply([memory('第一份')])).mockRejectedValueOnce(new Error('接口超时'));
            await daily();
            expect(await nodes()).toEqual([]);
            expect(await hwm()).toBe(before);

            later(EXTRACTION_RETRY_BACKOFF_MS + 1);
            request.mockClear();
            request.mockResolvedValue(chatReply([memory('长谈')]));
            expect((await daily())?.stored).toBe(request.mock.calls.length);
            expect(request.mock.calls.length).toBeGreaterThan(2);
            expect(await hwm()).toBe(ids[39]);
        });

        it('本机跑：几份里有空有非空，照常入库并推进到末尾', async () => {
            h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
            vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([])).mockResolvedValueOnce(chatReply([memory('长谈')]));
            expect((await daily())?.stored).toBe(1);
            expect(await hwm()).toBe(ids[39]);
        });

        it('本机跑：全部是空数组也推进到末尾；有一份回了内容却用不上就不推进', async () => {
            h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
            const before = await hwm();
            const request = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([])).mockResolvedValueOnce(chatReply([{ room: 'study' }]));
            await daily();
            expect(await hwm()).toBe(before);
            later(EXTRACTION_RETRY_BACKOFF_MS + 1);
            request.mockResolvedValue(chatReply([]));
            await daily();
            expect(await hwm()).toBe(ids[39]);
        });
    });

    it('手动、带停止信号的不交云端', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('手动')]));
        expect((await manual())?.stored).toBe(1);
        await seed(40);
        expect((await processNewMessages([], charId, '小梨', embedding, llm, '小明', false, undefined,
            { waterline, manualMaintenanceStep: true }))?.stored).toBe(1);
        await seed(40);
        expect((await processNewMessages([], charId, '小梨', embedding, llm, '小明', false, undefined,
            { waterline, signal: new AbortController().signal }))?.stored).toBe(1);
        expect(h.submit).not.toHaveBeenCalled();
    });

    it('busy：跳过，本机不重复提取', async () => {
        h.submit.mockResolvedValue({ route: 'busy', jobId: 'other' });
        const localRequest = vi.spyOn(safeApi, 'safeFetchJson');
        expect(await daily()).toMatchObject({ stored: 0, skipReason: 'lock' });
        expect(localRequest).not.toHaveBeenCalled();
    });

    it.each(['local', '抛错'])('%s：照常在本机提取', async kind => {
        if (kind === 'local') h.submit.mockResolvedValue({ route: 'local', reason: 'worker-unsupported' });
        else h.submit.mockRejectedValue(new Error('图片令牌读不出来'));
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('一起看海')]));
        const result = await daily();
        expect(result).toMatchObject({ stored: 1, processedMessages: 40 });
        expect(result?.skipReason).toBeUndefined();
        expect(await hwm()).toBe(ids[39]);
        expect((await DB.getCharacter(charId))!.memories.map(m => m.summary)).toEqual(['一起看海']);
    });
});

describe('已有一份在飞', () => {
    it('日常路径跳过：不广播、不发向量请求、不再交', async () => {
        await daily();
        dispatched.length = 0;
        embedRequests.mockClear();
        vi.mocked(related.fetchRelatedMemoriesForExtraction).mockClear();
        const progress = vi.fn();
        expect(await daily(progress)).toMatchObject({ stored: 0, skipReason: 'lock' });
        expect(broadcasts('memory-palace-processing')).toEqual([]);
        expect(progress).not.toHaveBeenCalled();
        expect(related.fetchRelatedMemoriesForExtraction).not.toHaveBeenCalled();
        expect(embedRequests).not.toHaveBeenCalled();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('在飞再久、问不到云端：接着等，不撤掉也不重交', async () => {
        await daily();
        const old = job()!;
        putCloudGenJob({ ...old, submittedAt: Date.now() - 3 * 60 * 60_000 });
        h.getRemoteTaskStatus.mockRejectedValue(new Error('Worker 不通'));
        expect(await daily()).toMatchObject({ skipReason: 'lock' });
        expect(job()).toMatchObject({ jobId: old.jobId, status: 'running' });
        expect(h.cancelTask).not.toHaveBeenCalled();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    describe('连续问不到云端', () => {
        const day = 24 * 60 * 60_000;
        let local: ReturnType<typeof vi.spyOn>;
        beforeEach(async () => {
            local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('本机的')])) as typeof local;
            await daily();
            h.submit.mockResolvedValue({ route: 'local', reason: 'worker-unreachable' });
            h.getRemoteTaskStatus.mockRejectedValue(new Error('Worker 不通'));
            await daily();
            later(8 * day);
            expect(await daily()).toMatchObject({ skipReason: 'lock' });
        });

        it('交出超过 7 天仍不在本机重做，水位不动；恢复连接、结果取回后接着整理', async () => {
            expect(isBackgroundCloudGenStalled(charId)).toBe(true);
            expect(local).not.toHaveBeenCalled();
            expect(h.submit).toHaveBeenCalledTimes(1);
            expect(await hwm()).toBe(0);

            h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
            h.drain.mockImplementation(async () => { await landReply([memory('一起看海')]); return []; });
            expect(await daily()).toMatchObject({ skipReason: 'threshold' });
            expect(isBackgroundCloudGenStalled(charId)).toBe(false);
            expect(await hwm()).toBe(ids[39]);
            await seed(40);
            expect(await daily()).toMatchObject({ stored: 1 });
        });

        it('关掉 2.0：不再算停住，隔过失败间隔后在本机整理', async () => {
            h.amsg2On = false;
            await endUnreachableCloudGenJobs();
            expect(isBackgroundCloudGenStalled(charId)).toBe(false);
            expect(await daily()).toMatchObject({ skipReason: 'lock' });
            later(EXTRACTION_RETRY_BACKOFF_MS + 1);
            expect(await daily()).toMatchObject({ stored: 1 });
        });

        it('手动的照旧：先等云端那份，停止之后再点就在本机做', async () => {
            const progress = vi.fn();
            const stop = new AbortController();
            const run = processNewMessages([], charId, '小梨', embedding, llm, '小明', true, progress, { waterline, signal: stop.signal });
            await vi.waitFor(() => expect(progress).toHaveBeenCalledWith(CLOUD_WAIT_LABEL));
            stop.abort();
            await expect(run).rejects.toThrow();
            expect((await manual())?.stored).toBe(1);
            expect(isBackgroundCloudGenStalled(charId)).toBe(false);
        });
    });

    it('问的时候刚落地：先入库，再看剩下的够不够提取', async () => {
        await daily();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
        h.drain.mockImplementation(async () => { await landReply([memory('一起看海')]); return []; });
        expect(await daily()).toMatchObject({ skipReason: 'threshold' });
        expect((await nodes()).map(n => n.content)).toEqual(['一起看海']);
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('云端查不到了：这一轮记进失败间隔，登记留着供页面重开后接着算；间隔过后重新提取，取代那一份', async () => {
        await daily();
        const lost = job()!.jobId;
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        expect(await daily()).toMatchObject({ skipReason: 'lock' });
        // 重开后内存里的间隔没了，只剩这条登记，见「页面重开后，云端失败的间隔凭登记表里的记录接着算」
        expect(job()).toMatchObject({ jobId: lost, status: 'failed', error: { code: 'lost' } });
        later(EXTRACTION_RETRY_BACKOFF_MS + 1);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(2);
        expect(isCloudGenJobClosed(lost)).toBe(true);
    });

    it('别的标签页刚收下、正文还没同步过来：自动的让路，手动的等到它，都不在本机再付一次', async () => {
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('本机的')]));
        await daily();
        const record = job()!;
        updateCloudGenJob(record.jobId, { status: 'landed', settledAt: Date.now() });
        expect(await daily()).toMatchObject({ skipReason: 'lock' });
        expect(h.submit).toHaveBeenCalledTimes(1);

        const manual = processNewMessages([], charId, '小梨', embedding, llm, '小明', true);
        await new Promise(resolve => setTimeout(resolve, 80));
        writeCloudGenPending('memory-extract', charId, {
            jobId: record.jobId, content: JSON.stringify([memory('一起看海')]), finishReason: 'stop', resultAt: Date.now(), context: record.context,
        });
        await manual;
        expect((await nodes()).map(n => n.content)).toEqual(['一起看海']);
        expect(local).not.toHaveBeenCalled();
    });

    it('正文一直没来：过一会儿就当没有，不会一直让路', async () => {
        await daily();
        updateCloudGenJob(job()!.jobId, { status: 'landed', settledAt: Date.now() });
        later(60_000);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(2);
    });

    it('判丢之后结果晚到：照样入库', async () => {
        await daily();
        markCloudGenJobFailed(job()!.jobId, { code: 'lost', message: '云端任务已结束，但未收到结果' });
        expect(await landReply([memory('一起看海')])).toBe('landed');
        await settled();
        expect((await nodes()).map(n => n.content)).toEqual(['一起看海']);
        expect(await hwm()).toBe(ids[39]);
    });
});

describe('手动提取时云端已有一份', () => {
    const progress = vi.fn();
    beforeEach(() => { progress.mockClear(); });
    const waitForCloud = () => vi.waitFor(() => expect(progress).toHaveBeenCalledWith(CLOUD_WAIT_LABEL));
    const oneClick = (signal?: AbortSignal) => processNewMessages([], charId, '小梨', embedding, llm, '小明', true, progress, { waterline, drainBuffer: true, requireAllBatches: true, signal });

    it('接着等它，不撤掉；好了先入库，没覆盖到的在本机提取，两份合在一起报', async () => {
        await daily(); // 前 40 条交出去了
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('热区里的')]));
        const run = oneClick();
        await waitForCloud();
        expect(local).not.toHaveBeenCalled();
        await landReply([memory('一起看海'), memory('约好下周再去')]);
        expect(await run).toMatchObject({ stored: 3, processedMessages: 60, memories: [{ content: '一起看海' }, { content: '约好下周再去' }, { content: '热区里的' }] });
        expect(h.cancelTask).not.toHaveBeenCalled();
        const sent = JSON.stringify(JSON.parse((local.mock.calls[0][1] as any).body).messages);
        expect(sent).toContain('第40句话');
        expect(sent).not.toContain('第39句话');
        expect(await hwm()).toBe(ids[59]);
    });

    it('云端那份覆盖了全部：直接用它，本机不调模型，也不说没有可整理的', async () => {
        await daily();
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        const run = processNewMessages([], charId, '小梨', embedding, llm, '小明', true, progress, { waterline });
        await waitForCloud();
        await landReply([memory('一起看海')]);
        const result = await run;
        expect(result).toMatchObject({ stored: 1, processedMessages: 40 });
        expect(result?.skipReason).toBeUndefined();
        expect(local).not.toHaveBeenCalled();
    });

    it('问的时候它刚好落地、入库也做完了：照样算进这次的结果', async () => {
        await daily();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => { await landReply([memory('一起看海')]); await vi.waitFor(() => expect(pending()).toBeNull()); return []; });
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('热区里的')]));
        expect(await oneClick()).toMatchObject({ stored: 2, processedMessages: 60, cloudPart: { stored: 1, processedMessages: 40 } });
    });

    it('等的时候关掉了记忆宫殿：按中断处理，不在本机跑', async () => {
        await daily();
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        const onError = vi.fn();
        const run = processNewMessages([], charId, '小梨', embedding, llm, '小明', true, progress, { waterline, drainBuffer: true, onError });
        await waitForCloud();
        dropCloudMemoryWork(charId);
        expect(await run).toBeNull();
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
        expect(local).not.toHaveBeenCalled();
    });

    it.each([
        ['请求失败', () => vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'))],
        ['向量接口不通', () => { vi.spyOn(safeApi, 'safeFetchJson').mockImplementation(async () => { embedOk = false; return chatReply([memory('热区里的')]); }); }],
    ])('入库之后，接着在本机整理其余的没成（%s）：结果里有云端存入的，也说得出原因', async (_name, breakLocal) => {
        await daily();
        breakLocal();
        const onError = vi.fn();
        const run = processNewMessages([], charId, '小梨', embedding, llm, '小明', true, progress, { waterline, drainBuffer: true, requireAllBatches: true, onError });
        await waitForCloud();
        await landReply([memory('一起看海')]);
        const result = await run;
        expect(result).toMatchObject({ stored: 1, processedMessages: 40, cloudPart: { stored: 1, processedMessages: 40, restFailed: true } });
        expect(result!.batches.some(batch => !batch.ok) || onError.mock.calls.length > 0).toBe(true);
        expect(() => assertVectorizeSucceeded(result, onError.mock.calls[0]?.[0])).toThrow('云端已整理 40 条消息、存入 1 条记忆，其余消息未处理');
        expect(await hwm()).toBe(ids[39]);
    });

    it.each(['开始其余的之前', '其余的跑到一半'])('入库之后按了停止（%s）：返回已经存入的，标记停止', async when => {
        await daily();
        const stop = new AbortController();
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockImplementation(async () => { stop.abort(); throw new DOMException('停', 'AbortError'); });
        if (when === '开始其余的之前') vi.spyOn(window, 'dispatchEvent').mockImplementation(event => { if (event.type === MEMORY_EXTRACTION_STORED_EVENT) stop.abort(); return true; });
        const run = oneClick(stop.signal);
        await waitForCloud();
        await landReply([memory('一起看海')]);
        expect(await run).toMatchObject({ stored: 1, processedMessages: 40, stopped: true });
        expect(local).toHaveBeenCalledTimes(when === '开始其余的之前' ? 0 : 1);
        expect(await hwm()).toBe(ids[39]);
    });

    it('问云端的途中它入了库、随后按了停止：同样返回已经存入的', async () => {
        await daily();
        const stop = new AbortController();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => {
            await landReply([memory('一起看海')]);
            await vi.waitFor(() => expect(pending()).toBeNull());
            stop.abort();
            return [];
        });
        expect(await oneClick(stop.signal)).toMatchObject({ stored: 1, processedMessages: 40, stopped: true });
    });

    it('同步历史：云端那份存好了、接着在本机跑的失败，当场报失败，不再跑一轮', async () => {
        await DB.saveCharacter({ ...(await DB.getCharacter(charId))!, memoryPalaceWaterline: waterline });
        await daily();
        await seed(30);
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'));
        const onRound = vi.fn();
        const run = syncHistoryToMemory({ charId, charName: '小梨', embedding, llm, userName: '小明', onRound });
        await vi.waitFor(() => expect(onRound).toHaveBeenCalledWith(1, expect.any(Number), true));
        await landReply([memory('一起看海')]);
        expect(await run).toMatchObject({ status: 'failed', processed: 40, cause: new Error('接口超时') });
        expect(onRound.mock.calls.every(([round]) => round === 1)).toBe(true);
        expect(local).toHaveBeenCalledTimes(1);
    });

    it('同步历史：把云端那份算进已处理的条数', async () => {
        await DB.saveCharacter({ ...(await DB.getCharacter(charId))!, memoryPalaceWaterline: waterline });
        await daily();
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        const onRound = vi.fn();
        const run = syncHistoryToMemory({ charId, charName: '小梨', embedding, llm, userName: '小明', onRound });
        await vi.waitFor(() => expect(onRound).toHaveBeenCalledWith(1, 40, true));
        await landReply([memory('一起看海')]);
        expect(await run).toEqual({ status: 'done', processed: 40 });
        expect(local).not.toHaveBeenCalled();
    });

    it('等的时候停止：撤掉的就是在等的那一份，晚到的不入库；再点在本机跑', async () => {
        await daily();
        const { jobId } = job()!;
        const stop = new AbortController();
        const run = oneClick(stop.signal);
        await waitForCloud();
        stop.abort();
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
        expect(isCloudGenJobClosed(jobId)).toBe(true);
        await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledWith(`u-${jobId}`, { allowWhenDisabled: true }));
        h.getRemoteTaskStatus.mockClear();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('本机')]));
        expect((await oneClick())?.stored).toBe(1);
        expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
    });

    it.each(['失败', '查不到'])('云端%s：在本机跑', async kind => {
        await daily();
        if (kind === '查不到') h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('本机')]));
        const run = oneClick();
        if (kind === '失败') {
            await waitForCloud();
            markCloudGenJobFailed(job()!.jobId, { code: 'LLM_CALL_FAILED', message: '没成' });
        }
        expect(await run).toMatchObject({ stored: 1, processedMessages: 60 });
        expect(local).toHaveBeenCalledTimes(1);
    });

    it('云端那份回来了、向量接口不通：报原因，不在本机再付一次；通了就用它', async () => {
        embedOk = false;
        await submitAndLand([memory('一起看海')]);
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([]));
        const onError = vi.fn();
        const run = () => processNewMessages([], charId, '小梨', embedding, llm, '小明', true, undefined, { waterline, onError });
        expect(await run()).toBeNull();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(local).not.toHaveBeenCalled();
        embedOk = true;
        expect(await run()).toMatchObject({ stored: 1, processedMessages: 40 });
        expect(local).not.toHaveBeenCalled();
    });
});

describe('落地函数', () => {
    const response = (content: string, finish_reason = 'stop') => ({ choices: [{ message: { role: 'assistant' as const, content }, finish_reason }] });

    it('截断、没有正文：按失败收尾，不进待处理；失败进「查看报错」', async () => {
        await daily();
        const truncated = await lander.land(response('[{"content":"半', 'length'), job()!, {});
        expect(truncated).toMatchObject({ failed: { code: 'invalid-output' } });
        expect(await lander.land(response('  '), job()!, {})).toMatchObject({ failed: { code: 'invalid-output' } });
        expect(pending()).toBeNull();

        await lander.onFailed!(job()!, (truncated as any).failed);
        expect(vi.mocked(console.error).mock.calls).toHaveLength(1);
        expect(String((vi.mocked(console.error).mock.calls[0][0] as any).action ?? JSON.stringify(vi.mocked(console.error).mock.calls[0][0]))).toContain('模型输出被截断');
    });

    it('模型报错进「查看报错」；结果没送回来只是送达问题，不点亮', async () => {
        await daily();
        await lander.onFailed!(job()!, { code: 'lost', message: '云端任务已结束，但未收到结果' });
        expect(console.error).not.toHaveBeenCalled();
        await lander.onFailed!(job()!, { code: 'LLM_CALL_FAILED', message: 'invalid_api_key' });
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it('正常：放进待处理就返回，不等向量化', async () => {
        await daily();
        let release!: () => void;
        const gate = new Promise<void>(resolve => { release = resolve; });
        vi.mocked(fetch).mockImplementation(async (_url, init: any) => {
            await gate;
            return Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [1, index] })) });
        });
        expect(await landReply([memory('一起看海')])).toBe('landed');
        expect(pending()).toMatchObject({ jobId: `job-${charId}`, context: { waterline: 0 } });
        expect(await nodes()).toEqual([]);
        release();
        await vi.waitFor(async () => expect(await nodes()).toHaveLength(1));
        await settled();
    });
});

describe('入库', () => {
    it('入库、水位到覆盖的最后一条、档案写好、待处理清掉、报一次完成', async () => {
        await submitAndLand([memory('一起看海', { date: '2026-01-05' }), memory('约好下周再去')]);
        const saved = await nodes();
        expect(saved.map(n => [n.id, n.content, n.embedded]).sort()).toEqual([
            [`mn_job-${charId}_0`, '一起看海', true], [`mn_job-${charId}_1`, '约好下周再去', true],
        ]);
        expect((await MemoryVectorDB.getAllByCharId(charId))).toHaveLength(2);
        expect(await hwm()).toBe(ids[39]);
        const char = (await DB.getCharacter(charId))!;
        expect(char.memories.map(m => m.palaceMemoryId).sort()).toEqual(saved.map(n => n.id).sort());
        expect(char.hideBeforeMessageId).toBe(ids[39]);
        expect(pending()).toBeNull();
        expect(broadcasts(MEMORY_EXTRACTION_STORED_EVENT).map(e => (e as CustomEvent).detail)).toEqual([{ charId, charName: '小梨', stored: 2 }]);
    });

    it('等结果期间又聊了几句：水位只到这份请求覆盖的最后一条', async () => {
        await daily();
        await seed(30);
        await landReply([memory('一起看海')]);
        await settled();
        expect(await hwm()).toBe(ids[39]);
    });

    it('等结果期间才有转写的语音不算处理过：结果丢弃，下一轮连它一起提取', async () => {
        ids = [];
        await setReliableMemoryPalaceHighWaterMark(charId, await DB.saveMessage({ charId, role: 'user', type: 'text', content: '之前的', timestamp: 1 } as any));
        const voice = await DB.saveMessage({ charId, role: 'user', type: 'voice', content: '', timestamp: Date.UTC(2026, 0, 5, 3) } as any);
        await seed(60);
        await daily();
        expect((job()!.context as any).messageIds).toEqual(ids.slice(0, 40));
        await DB.updateMessageMetadata(voice, meta => ({ ...meta, transcript: '补上的转写' }));
        const before = await hwm();
        await landReply([memory('一起看海')]);
        await settled();
        expect(await hwm()).toBe(before);
        await daily();
        expect((job()!.context as any).messageIds).toEqual([voice, ...ids.slice(0, 40)]);
    });

    it('编号对回交任务时那份：旧记忆已删的不绑、不纠正，便利贴改过的不摘', async () => {
        const old = (id: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
            id: `${charId}-${id}`, charId, content: `旧的 ${id}`, room: 'user_room', tags: [], importance: 5, mood: 'neutral',
            embedded: true, createdAt: 1, lastAccessedAt: 1, accessCount: 0, eventBoxId: null, ...extra,
        });
        const until = Date.now() + 86_400_000;
        const gone = old('gone'), kept = old('kept'), pinnedPlain = old('pin-a', { pinnedUntil: until }), pinnedEdited = old('pin-b', { pinnedUntil: until });
        for (const n of [gone, kept, pinnedPlain, pinnedEdited]) await MemoryNodeDB.save(n);
        vi.mocked(related.fetchRelatedMemoriesForExtraction).mockResolvedValue([gone, kept].map(n => ({ id: n.id, room: n.room, content: n.content })));
        await daily();
        const pinnedOrder = (job()!.context as any).pinned.map((p: any) => p.id) as string[];
        await MemoryNodeDB.delete(gone.id);
        await MemoryNodeDB.save({ ...pinnedEdited, pinnedUntil: until + 1 });
        await landReply([
            memory('跟已删的有关', { relatedTo: ['O0'], eventName: '甲' }),
            memory('跟还在的有关', { relatedTo: ['O1'], eventName: '乙' }),
            { unpin: `P${pinnedOrder.indexOf(pinnedPlain.id)}` }, { unpin: `P${pinnedOrder.indexOf(pinnedEdited.id)}` },
            { correct: 'O0', note: '不该写到任何地方' }, { correct: 'O1', note: '已经搬家' },
        ]);
        await settled();
        const boxes = await EventBoxDB.getByCharId(charId);
        expect(boxes.map(b => [b.name, [...b.liveMemoryIds].sort()])).toEqual([['乙', [kept.id, `mn_job-${charId}_1`].sort()]]);
        expect((await MemoryNodeDB.getById(kept.id))!.content).toContain('已经搬家');
        expect(await MemoryNodeDB.getById(gone.id)).toBeUndefined();
        expect((await MemoryNodeDB.getById(pinnedPlain.id))!.pinnedUntil).toBeNull();
        expect((await MemoryNodeDB.getById(pinnedEdited.id))!.pinnedUntil).toBe(until + 1);
    });

    it('相对时间的来源编号对回消息', async () => {
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm, relativeTimeAnnotations: true }));
        await DB.updateMessage(ids[2], '我昨天去看海了');
        await submitAndLand([memory('小明昨天去看海了', { relativeTimeSource: 'M2' })]);
        expect((await nodes())[0].relativeTimeAnchor).toMatchObject({ source: 'message', messageId: ids[2] });
    });

    const drops: [string, () => Promise<unknown>][] = [
        ['水位变了', () => setReliableMemoryPalaceHighWaterMark(charId, ids[10])],
        ['水位被别处推到同一条', () => setReliableMemoryPalaceHighWaterMark(charId, ids[39])],
        ['消息被删', () => DB.deleteMessages([ids[5]])],
        ['消息被改', () => DB.updateMessage(ids[5], '改过的话')],
        ['宫殿关了', async () => DB.saveCharacter({ ...(await DB.getCharacter(charId))!, memoryPalaceEnabled: false })],
        ['角色没了', () => DB.deleteCharacter(charId)],
    ];
    it.each(drops)('%s：丢弃，不发向量请求、不写记忆', async (_name, change) => {
        await daily();
        await change();
        const before = await hwm();
        await landReply([memory('一起看海')]);
        await settled();
        expect(pending()).toBeNull();
        expect(await nodes()).toEqual([]);
        expect(await hwm()).toBe(before);
        expect(embedRequests).not.toHaveBeenCalled();
        const reasons = vi.mocked(console.warn).mock.calls.map(call => String(call[0])).filter(text => text.includes('丢弃一份提取结果'));
        expect(reasons).toHaveLength(1);
        expect(reasons[0]).not.toContain('一起看海');
    });

    it('格式不对：丢弃并进「查看报错」，水位不动', async () => {
        await daily();
        const record = job()!;
        await lander.land({ choices: [{ message: { role: 'assistant', content: '抱歉，我无法处理。' }, finish_reason: 'stop' }] }, record, {});
        await settled();
        expect(pending()).toBeNull();
        expect(await hwm()).toBe(0);
        expect(console.error).toHaveBeenCalledTimes(1);
    });

    it('回了内容却没有一条能用：不推进水位，也不当成处理完', async () => {
        await submitAndLand([{ room: 'study' }]);
        expect(pending()).toBeNull();
        expect(await hwm()).toBe(0);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });
});

describe('这一份没成：水位不动，之后的日常触发从同一条接着提取，连等待期间新到的一起', () => {
    it.each<[string, () => Promise<unknown>]>([
        ['原文被改，结果作废', async () => { await DB.updateMessage(ids[5], '改过的话'); await landReply([memory('一起看海')]); }],
        ['云端失败或超时', async () => {
            const failed = markCloudGenJobFailed(job()!.jobId, { code: 'timeout', message: '超时' })!;
            await lander.onFailed!(failed, failed.error!);
        }],
        ['任务撤回', async () => cancelCloudGenJob(job()!.jobId)],
        ['连续 5 次入不了库，放弃', async () => {
            embedOk = false;
            await landReply([memory('一起看海')]);
            await settled();
            for (let i = 0; i < 4; i++) await settlePendingExtraction(charId);
            embedOk = true;
        }],
    ])('%s', async (_name, fail) => {
        await daily();
        await seed(5);
        await fail();
        await settled();
        expect(pending()).toBeNull();
        expect(await hwm()).toBe(0);
        later(EXTRACTION_RETRY_BACKOFF_MS + 1);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(2);
        expect((h.submit.mock.calls[1][0].context as any).messageIds).toEqual(ids.slice(0, 45));
    });
});

describe('没处理成的留着', () => {
    it('向量化失败留着，下一次日常触发先入库，不再付提取的钱', async () => {
        embedOk = false;
        await submitAndLand([memory('一起看海')]);
        expect(pending()).not.toBeNull();
        expect(await nodes()).toEqual([]);
        expect(await hwm()).toBe(0);

        const localRequest = vi.spyOn(safeApi, 'safeFetchJson');
        expect(await daily()).toMatchObject({ skipReason: 'lock' }); // 还是不通：这一轮跳过
        expect(h.submit).toHaveBeenCalledTimes(1);

        embedOk = true;
        expect(await daily()).toMatchObject({ skipReason: 'threshold' }); // 入库后缓冲区已经空了
        expect((await nodes()).map(n => n.content)).toEqual(['一起看海']);
        expect(await hwm()).toBe(ids[39]);
        expect(pending()).toBeNull();
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect(localRequest).not.toHaveBeenCalled();
    });

    it('一直入不了库：试满次数后放弃并进「查看报错」，不再挡着这个角色的日常提取', async () => {
        embedOk = false;
        await submitAndLand([memory('一起看海')]);
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        // 向量接口自己每次也会报一条，这里只数「放弃」那一条
        const givenUp = () => error.mock.calls.filter(([text]) => String(text).includes('已放弃')).length;
        for (let i = 0; i < 3; i++) expect(await settlePendingExtraction(charId)).toMatchObject({ done: false });
        expect(pending()).toMatchObject({ failures: 4 });
        expect(givenUp()).toBe(0);
        expect(await settlePendingExtraction(charId)).toEqual({ done: true });
        expect(pending()).toBeNull();
        expect(givenUp()).toBe(1);
        expect(await hwm()).toBe(0);
        error.mockRestore();
    });

    it('锁被占着：留着', async () => {
        await daily();
        const unlock = lockMemoryForTurnRevision(charId)!;
        await landReply([memory('一起看海')]);
        expect(await settlePendingExtraction(charId)).toMatchObject({ done: false });
        expect(pending()).not.toBeNull();
        unlock();
        expect(await settlePendingExtraction(charId)).toEqual({ done: true });
        expect(await nodes()).toHaveLength(1);
    });

    it('入库后、推水位前被打断：再来一次是覆盖，不重复', async () => {
        await daily();
        const advance = vi.spyOn(MemoryNodeDB, 'getById').mockRejectedValueOnce(new Error('页面被杀'));
        await landReply([memory('一起看海'), memory('约好下周再去')]);
        await settled();
        expect(advance).toHaveBeenCalled();
        expect(await nodes()).toHaveLength(2);
        expect(await hwm()).toBe(0);
        expect(pending()).not.toBeNull();
        expect(await settlePendingExtraction(charId)).toEqual({ done: true });
        expect(await nodes()).toHaveLength(2);
        expect((await DB.getCharacter(charId))!.memories).toHaveLength(2);
        expect(await hwm()).toBe(ids[39]);
    });

    it('推完水位、写档案前被打断：下次补上档案，不再向量化', async () => {
        await daily();
        vi.spyOn(DB, 'saveCharacter').mockRejectedValueOnce(new Error('页面被杀'));
        await landReply([memory('一起看海')]);
        await settled();
        expect(await hwm()).toBe(ids[39]);
        expect((await DB.getCharacter(charId))!.memories).toEqual([]);
        expect(pending()).not.toBeNull();
        embedRequests.mockClear();
        expect(await settlePendingExtraction(charId)).toEqual({ done: true });
        expect((await DB.getCharacter(charId))!.memories.map(m => m.summary)).toEqual(['一起看海']);
        expect(embedRequests).not.toHaveBeenCalled();
        expect(await nodes()).toHaveLength(1);
    });
});

describe('清理', () => {
    it('关宫殿（按角色）、清空宫殿（全部）：待处理的清掉，在飞的撤回', async () => {
        embedOk = false;
        await submitAndLand([memory('一起看海')]);
        dropCloudMemoryWork('别的角色');
        expect(pending()).not.toBeNull();
        dropCloudMemoryWork(charId);
        expect(pending()).toBeNull();

        await daily();
        const { jobId } = job()!;
        await wipeAllMemoryPalace();
        expect(job()).toBeNull();
        expect(isCloudGenJobClosed(jobId)).toBe(true);
    });
});

describe('模型明确返回空数组', () => {
    const land = { 本机: async () => {
        h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([]));
        await daily();
    }, 云端: () => submitAndLand([]) };

    it.each(['本机', '云端'] as const)('%s：水位推进到这批末尾，隐藏线跟上，档案不添东西，下一轮不重提', async where => {
        await land[where]();
        expect(await hwm()).toBe(ids[39]);
        const char = (await DB.getCharacter(charId))!;
        expect(char.hideBeforeMessageId).toBe(ids[39]); // 与有记忆时相同
        expect(char.memories).toEqual([]);
        expect(await DB.getMessagesByCharId(charId, true)).toHaveLength(60); // 原文都在
        expect(await nodes()).toEqual([]);
        expect(pending()).toBeNull();
        expect(broadcasts(MEMORY_EXTRACTION_STORED_EVENT)).toEqual([]);
        expect(console.error).not.toHaveBeenCalled();
        h.submit.mockClear();
        expect(await daily()).toMatchObject({ skipReason: 'threshold' });
        expect(h.submit).not.toHaveBeenCalled();
    });

    it('没开全自动记忆：水位照推，不动隐藏线', async () => {
        await DB.saveCharacter({ ...(await DB.getCharacter(charId))!, autoArchiveEnabled: false });
        await land.本机();
        expect(await hwm()).toBe(ids[39]);
        expect((await DB.getCharacter(charId))!.hideBeforeMessageId).toBeUndefined();
    });

    const withReason = (content: string, finish_reason: string) => ({ choices: [{ message: { role: 'assistant' as const, content }, finish_reason }] });
    const notEmpty: [string, ReturnType<typeof withReason>][] = [
        ['截断', withReason('[]', 'length')],
        ['空正文', withReason('', 'stop')],
        ['解析不出来', withReason('抱歉，我无法处理。', 'stop')],
        ['被内容策略拦下', withReason('[]', 'content_filter')],
        ['写了内容却用不上', withReason('[{"room":"study"}]', 'stop')],
    ];
    it.each(notEmpty)('%s不算：本机和云端都不推进水位', async (_name, response) => {
        h.submit.mockResolvedValueOnce({ route: 'local', reason: 'amsg2-off' });
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(response);
        await daily();
        expect(await hwm()).toBe(0);

        later(EXTRACTION_RETRY_BACKOFF_MS + 1);
        await daily();
        const record = job()!;
        const outcome = await lander.land(response, record, {});
        if (typeof outcome === 'object') await lander.onFailed!(record, outcome.failed);
        await settled();
        expect(await hwm()).toBe(0);
        expect(pending()).toBeNull();
    });

    it('同步历史：没有可记的算同步完成，只问一次', async () => {
        await DB.saveCharacter({ ...(await DB.getCharacter(charId))!, memoryPalaceWaterline: waterline });
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([]));
        const sync = () => syncHistoryToMemory({ charId, charName: '小梨', embedding, llm, userName: '小明' });
        expect(await sync()).toEqual({ status: 'done', processed: 40 });
        expect(request).toHaveBeenCalledTimes(1);
        expect((await DB.getCharacter(charId))!.hideBeforeMessageId).toBe(ids[39]);
    });

    it('低频维护：不推进，原文留给用户决定', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([]));
        await processNewMessages([], charId, '小梨', embedding, llm, '小明', false, undefined, { waterline, manualMaintenanceStep: true });
        expect(await hwm()).toBe(0);
    });
});

describe('回复里只有指令、没有新记忆', () => {
    const correct = (target = 'O0') => ({ correct: target, note: '已经搬家' });
    let old: MemoryNode, pin: MemoryNode;
    beforeEach(async () => {
        const base = { charId, tags: [], importance: 5, mood: 'neutral', embedded: true, createdAt: 1, lastAccessedAt: 1, accessCount: 0, eventBoxId: null };
        old = { ...base, id: `${charId}-old`, content: '住在朝阳', room: 'user_room' };
        pin = { ...base, id: `${charId}-pin`, content: '感冒了', room: 'living_room', pinnedUntil: Date.now() + 86_400_000 };
        await MemoryNodeDB.save(old);
        await MemoryNodeDB.save(pin);
        vi.mocked(related.fetchRelatedMemoriesForExtraction).mockResolvedValue([{ id: old.id, room: old.room, content: old.content }]);
    });
    /** 走一轮日常提取，模型回的是 content 这段文字 */
    const reply = async (where: string, content: string, finish_reason = 'stop') => {
        const response = { choices: [{ message: { role: 'assistant' as const, content }, finish_reason }] };
        if (where === '本机') {
            h.submit.mockResolvedValueOnce({ route: 'local', reason: 'amsg2-off' });
            vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(response);
            await daily();
            return;
        }
        await daily();
        const record = job()!;
        await lander.land(response, record, {});
        await settled();
    };
    const corrections = async () => (await MemoryNodeDB.getById(old.id))!.content.split('已经搬家').length - 1;
    const pinned = async () => !!(await MemoryNodeDB.getById(pin.id))!.pinnedUntil;
    /** 这批处理完了：水位和隐藏线到末尾，没有多出记忆和档案，不弹新增提示，下一轮不会被间隔挡住也不重提 */
    const expectFinished = async () => {
        expect(await hwm()).toBe(ids[39]);
        const char = (await DB.getCharacter(charId))!;
        expect(char.hideBeforeMessageId).toBe(ids[39]);
        expect(char.memories).toEqual([]);
        expect(await nodes()).toHaveLength(2);
        expect(pending()).toBeNull();
        expect(broadcasts(MEMORY_EXTRACTION_STORED_EVENT)).toEqual([]);
        expect(await daily()).toMatchObject({ skipReason: 'threshold' });
    };
    /** 不当成处理完：水位不动，进失败间隔 */
    const expectFailed = async () => {
        expect(await hwm()).toBe(0);
        expect(await corrections()).toBe(0);
        const submits = h.submit.mock.calls.length;
        expect(await daily()).toMatchObject({ skipReason: 'lock' });
        expect(h.submit).toHaveBeenCalledTimes(submits);
    };

    describe.each(['本机', '云端'])('%s', where => {
        it.each([
            ['只有纠正', [correct()], 1, true],
            ['只有摘便利贴', [{ unpin: 'P0' }], 0, false],
            ['两者都有', [correct(), { unpin: 'P0' }], 1, false],
            ['编号全对不上', [correct('O9'), { unpin: 'P9' }], 0, true],
        ])('%s：指令照常执行，水位推进到末尾', async (_name, items, corrected, stillPinned) => {
            embedRequests.mockClear();
            await reply(where, JSON.stringify(items));
            expect(await corrections()).toBe(corrected);
            expect(await pinned()).toBe(stillPinned);
            expect(embedRequests).toHaveBeenCalledTimes(corrected); // 纠正过的重新向量化
            await expectFinished();
        });

        it('指令加新记忆：都生效', async () => {
            await reply(where, JSON.stringify([memory('一起看海'), correct(), { unpin: 'P0' }]));
            expect(await corrections()).toBe(1);
            expect(await pinned()).toBe(false);
            expect((await DB.getCharacter(charId))!.memories.map(m => m.summary)).toEqual(['一起看海']);
            expect(await hwm()).toBe(ids[39]);
        });

        it.each([
            ['纠正没写内容', JSON.stringify([{ correct: 'O0' }])],
            ['编号格式不对', JSON.stringify([{ correct: '那条旧的', note: '已经搬家' }])],
            ['夹着一条没写全的记忆', JSON.stringify([{ content: '一起看海' }, correct()])],
            ['夹着一条写坏的记忆', '[{"content":"他说"好"然后走了","room":"study"},{"correct":"O0","note":"已经搬家"}]'],
            ['后面还有一条没写完', '[{"correct":"O0","note":"已经搬家"},{"cont'],
        ])('%s：不当成处理完，纠正也不执行', async (_name, content) => {
            await reply(where, content);
            await expectFailed();
        });

        it('被内容策略拦下：不当成处理完', async () => {
            await reply(where, JSON.stringify([correct()]), 'content_filter');
            await expectFailed();
        });
    });

    it('云端：等结果期间改过的便利贴不摘，已删的旧记忆跳过，水位照推', async () => {
        await daily();
        await MemoryNodeDB.save({ ...pin, content: '感冒还没好' });
        await MemoryNodeDB.delete(old.id);
        await landReply([correct(), { unpin: 'P0' }]);
        await settled();
        expect(await pinned()).toBe(true);
        expect(await MemoryNodeDB.getById(old.id)).toBeUndefined();
        expect(await hwm()).toBe(ids[39]);
    });

    it('同步历史：执行指令，算同步完成', async () => {
        await DB.saveCharacter({ ...(await DB.getCharacter(charId))!, memoryPalaceWaterline: waterline });
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([correct()]));
        expect(await syncHistoryToMemory({ charId, charName: '小梨', embedding, llm, userName: '小明' })).toEqual({ status: 'done', processed: 40 });
        expect(request).toHaveBeenCalledTimes(1);
        expect(await corrections()).toBe(1);
    });

    it('一键存入：水位规则不变，纠正不再丢', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([correct()]));
        await processNewMessages([], charId, '小梨', embedding, llm, '小明', true, undefined, { waterline, drainBuffer: true, requireAllBatches: true });
        expect(await hwm()).toBe(ids[59]);
        expect(await corrections()).toBe(1);
    });

    it('低频维护：水位不动，反复跑也不往旧记忆上追加纠正', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([correct()]));
        for (let i = 0; i < 2; i++) await processNewMessages([], charId, '小梨', embedding, llm, '小明', false, undefined, { waterline, manualMaintenanceStep: true });
        expect(await hwm()).toBe(0);
        expect(await corrections()).toBe(0);
    });
});

describe('自动提取失败后的间隔', () => {
    const local = () => h.submit.mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
    /** 这一轮什么都没做：不广播、不报进度、不检索、不发向量请求、不调模型、不交云端、不打日志 */
    const expectSkipped = async (request: { mock: { calls: unknown[] } }) => {
        const calls = request.mock.calls.length, submits = h.submit.mock.calls.length;
        dispatched.length = 0;
        embedRequests.mockClear();
        vi.mocked(related.fetchRelatedMemoriesForExtraction).mockClear();
        for (const level of ['log', 'warn', 'error'] as const) vi.mocked(console[level]).mockClear();
        const progress = vi.fn();
        expect(await daily(progress)).toEqual({ stored: 0, skipped: 0, memories: [], batches: [], skipReason: 'lock' });
        expect(dispatched).toEqual([]);
        expect(progress).not.toHaveBeenCalled();
        expect(related.fetchRelatedMemoriesForExtraction).not.toHaveBeenCalled();
        expect(embedRequests).not.toHaveBeenCalled();
        expect(request.mock.calls).toHaveLength(calls);
        expect(h.submit.mock.calls).toHaveLength(submits);
        for (const level of ['log', 'warn', 'error'] as const) expect(console[level]).not.toHaveBeenCalled();
    };
    const waitNotes = () => vi.mocked(console.warn).mock.calls.map(call => String(call[0])).filter(text => text.includes('不再自动重试'));

    it('本机失败：报一次错、写明到什么时候，30 分钟内跳过，过后恢复', async () => {
        local();
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('invalid_api_key'));
        await daily();
        expect(request).toHaveBeenCalledTimes(1);
        expect(console.error).toHaveBeenCalledTimes(1);
        expect(waitNotes()).toHaveLength(1);
        expect(waitNotes()[0]).toContain(charId);
        expect(waitNotes()[0]).toMatch(/\d{4}-\d\d-\d\dT/);
        await expectSkipped(request);
        const start = Date.now();
        later(EXTRACTION_RETRY_BACKOFF_MS - 60_000);
        await expectSkipped(request);
        vi.mocked(Date.now).mockReturnValue(start + EXTRACTION_RETRY_BACKOFF_MS + 60_000);
        await daily();
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('只挡失败的那个角色', async () => {
        local();
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'));
        await daily();
        charId = `${charId}-other`;
        ids = [];
        await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true } as any);
        await seed(60);
        await daily();
        expect(request).toHaveBeenCalledTimes(2);
    });

    it.each(['模型报错', '结果没送回来', '回复解析失败'])('云端%s：同样隔 30 分钟', async kind => {
        await daily();
        const record = job()!;
        if (kind === '回复解析失败') {
            await lander.land({ choices: [{ message: { role: 'assistant', content: '抱歉' }, finish_reason: 'stop' }] }, record, {});
            await settled();
            closeCloudGenJob(record.jobId);
        } else {
            const error = { code: kind === '模型报错' ? 'LLM_CALL_FAILED' : 'lost', message: '没成' };
            await lander.onFailed!(markCloudGenJobFailed(record.jobId, error)!, error);
        }
        expect(waitNotes()).toHaveLength(1);
        await expectSkipped(vi.spyOn(safeApi, 'safeFetchJson')); // 间隔里也不去问云端
        expect(h.getRemoteTaskStatus).not.toHaveBeenCalled();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        later(EXTRACTION_RETRY_BACKOFF_MS + 1);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(2);
    });

    it('页面重开后，云端失败的间隔凭登记表里的记录接着算', async () => {
        await daily();
        markCloudGenJobFailed(job()!.jobId, { code: 'LLM_CALL_FAILED', message: '没成' }); // 内存里没有记录
        await expectSkipped(vi.spyOn(safeApi, 'safeFetchJson'));
        later(EXTRACTION_RETRY_BACKOFF_MS + 1);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(2);
    });

    it.each(['存入', '区间总结'])('手动%s不受限，成功后清掉间隔（内存和登记表都清）', async kind => {
        await daily();
        const error = { code: 'LLM_CALL_FAILED', message: '没成' };
        await lander.onFailed!(markCloudGenJobFailed(job()!.jobId, error)!, error);
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValueOnce(new Error('接口超时'));
        const run = () => kind === '存入' ? manual() : processMessageRange(charId, '小梨', embedding, llm, ids[0], ids[39], '小明');
        await run(); // 手动失败：照样发了请求，间隔还在
        expect(request).toHaveBeenCalledTimes(1);
        await expectSkipped(request);
        request.mockResolvedValue(chatReply([memory('手动')]));
        expect((await run())?.stored).toBe(1);
        await seed(40);
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(2);
    });

    it('手动失败不影响自动', async () => {
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'));
        await manual();
        expect(request).toHaveBeenCalled();
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it.each(['本机', '云端'])('自动提取在%s成功：间隔清掉', async where => {
        const start = Date.now();
        const now = vi.spyOn(Date, 'now');
        const cloud = h.submit.getMockImplementation()!;
        local();
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'));
        await daily();

        now.mockReturnValue(start + EXTRACTION_RETRY_BACKOFF_MS * 2);
        if (where === '云端') { h.submit.mockReset().mockImplementation(cloud); await submitAndLand([memory('一起看海')]); }
        else { request.mockResolvedValue(chatReply([memory('一起看海')])); await daily(); }
        expect(await hwm()).toBe(ids[39]);

        // 把钟拨回失败后一分钟：间隔没清掉的话，这一轮会被挡住
        now.mockReturnValue(start + 60_000);
        await seed(40);
        h.submit.mockClear();
        await daily();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('向量化失败不算：下一轮照常再试', async () => {
        local();
        embedOk = false;
        const request = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(chatReply([memory('一起看海')]));
        expect(await daily()).toBeNull();
        await daily();
        expect(request).toHaveBeenCalledTimes(2);
        expect(waitNotes()).toEqual([]);
        expect(await hwm()).toBe(0);
    });
});

it('收到之后没用上的补一条统计：现场变了、没有一条能用的；用上的不补', async () => {
    const unused = vi.spyOn(cloudAnalytics, 'trackMemoryResultUnused');
    await submitAndLand([memory('一起看海')]);
    expect(unused).not.toHaveBeenCalled();
    await seed(40);
    await submitAndLand([{ room: 'study' }]);
    expect(unused.mock.calls).toEqual([['memory-extract', 'unusable']]);
    later(EXTRACTION_RETRY_BACKOFF_MS + 1);
    await daily();
    await DB.saveCharacter({ ...(await DB.getCharacter(charId))!, memoryPalaceEnabled: false });
    await landReply([memory('晚到的')]);
    await settled();
    expect(unused).toHaveBeenLastCalledWith('memory-extract', 'voided');
});
