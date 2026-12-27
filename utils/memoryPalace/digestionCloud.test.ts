// 认知消化交云端：什么时候交、在飞时怎么办、结果回来怎么写回、什么情况作废或留着重试。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    submit: vi.fn(),
    cancelTask: vi.fn(async () => ({ alreadyGone: false })),
    getRemoteTaskStatus: vi.fn(async (): Promise<unknown> => ({ state: 'pending' })),
    drain: vi.fn(async (): Promise<unknown[] | null> => []),
    plates: vi.fn(async (): Promise<{ updated: string[]; cloudPending?: boolean }> => ({ updated: [], cloudPending: true })),
    keepSubmissions: vi.fn(async () => ({ updated: ['self_room'] })),
}));
vi.mock('../cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('../activeMsgClient', () => ({
    ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: async () => {}, getRemoteTaskStatus: h.getRemoteTaskStatus },
}));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://w.test', enabled: true }) } }));
/** 问云端时拉的那一趟账本；默认什么都没有 */
vi.mock('../activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));
vi.mock('./roomPlates', () => ({ consolidateAllPlates: h.plates, keepPlateSubmissions: h.keepSubmissions }));

import { readCloudGenPending } from '../cloudGen/pending';
import { closeCloudGenJob, getCloudGenJob, isCloudGenJobClosed, markCloudGenJobFailed, putCloudGenJob, updateCloudGenJob } from '../cloudGen/registry';
import * as cloudAnalytics from '../cloudGen/analytics';
import { lander } from '../cloudGen/landers/memoryDigest';
import type { CloudGenSubmitInput } from '../cloudGen/types';
import { DB } from '../db';
import * as safeApi from '../safeApi';
import { CLOUD_WAIT_LABEL, dropCloudMemoryWork, stashMemoryResult } from './cloudWork';
import { AnticipationDB, DigestReportDB, MemoryNodeDB } from './db';
import {
    AUTO_DIGEST_ROUNDS, getDigestRoundCount, getLastDigestTs, incrementDigestRound, lockDigestion,
    MEMORY_DIGEST_FINISHED_EVENT, runCognitiveDigestion,
} from './digestion';
import { settleCloudDigestion, type PendingDigestion } from './digestionCloud';
import { storeExtractedMemories } from './pipeline';
import type { Anticipation, MemoryNode } from './types';

const embedding = { baseUrl: 'https://embedding.invalid', apiKey: 'k', model: 'embed', dimensions: 2 };
const llm = { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm', apiType: 'openai' as const };
const reply = (content: unknown, finish_reason = 'stop') =>
    ({ choices: [{ message: { role: 'assistant' as const, content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason }] });

const events: CustomEvent[] = [];
let seq = 0;
let charId = '';
const id = (name: string) => `${charId}-${name}`;

const node = (name: string, extra: Partial<MemoryNode>): MemoryNode => ({
    id: id(name), charId, content: `正文-${name}`, room: 'living_room', tags: ['t'], importance: 5, mood: 'happy', embedded: true,
    createdAt: Date.UTC(2026, 0, 5), addedAt: Date.UTC(2026, 0, 10), lastAccessedAt: 0, accessCount: 0, ...extra,
} as MemoryNode);
/** 阁楼一条、期盼一条、书房一条、用户房两条、自我房一条、客厅经历两条 */
const seed = async () => {
    for (const n of [
        node('attic', { room: 'attic' }), node('study', { room: 'study', accessCount: 5 }),
        node('user1', { room: 'user_room', createdAt: Date.UTC(2026, 0, 7) }), node('user2', { room: 'user_room', createdAt: Date.UTC(2026, 0, 6) }),
        node('self', { room: 'self_room' }),
        node('ep1', { createdAt: Date.UTC(2026, 0, 8) }), node('ep2', { createdAt: Date.UTC(2026, 0, 9) }),
    ]) await MemoryNodeDB.save(n);
    await AnticipationDB.save({ id: id('ant'), charId, content: '去看海', status: 'active', createdAt: Date.now(), anchoredAt: null, resolvedAt: null } as Anticipation);
};
/** 每组各动一条 */
const ACTIONS = [
    { id: 'A0', action: 'deepen', reflection: '越想越重' },
    { id: 'W0', action: 'fulfill' },
    { id: 'S0', action: 'internalize', reflection: '学会了等待' },
    { id: 'U0', action: 'synthesize_user', category: '家庭', reflection: '有个妹妹' },
    { id: 'R0', action: 'self_confuse', reflection: '我到底是谁呢' },
    { id: 'E0', action: 'worry', reflection: '担心下次见面' },
    { id: 'E1', action: 'aspire', reflection: '再去一次海边' },
];
const digest = (manual = false, onProgress?: (s: string) => void) =>
    runCognitiveDigestion(charId, '小梨', '人设', llm, manual, '小明', embedding, onProgress);
const job = () => getCloudGenJob(charId, 'memory-digest');
const pending = () => readCloudGenPending<PendingDigestion>('memory-digest', charId);
const settled = () => vi.waitFor(() => {
    const unlock = lockDigestion(charId);
    expect(unlock).toBeTruthy();
    unlock!();
});
const land = async (response: ReturnType<typeof reply>) => {
    const record = job()!;
    const outcome = await lander.land(response, record, {});
    if (typeof outcome === 'object') await lander.onFailed!(markCloudGenJobFailed(record.jobId, outcome.failed)!, outcome.failed);
    await settled();
    return outcome;
};
const goLocal = () => h.submit.mockResolvedValue({ route: 'local', reason: 'worker-unsupported' });
const fresh = async (name: string) => (await MemoryNodeDB.getById(id(name)))!;
const reports = () => DigestReportDB.getByCharId(charId);

const newChar = async () => {
    charId = `cloud-digest-${seq++}`;
    await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true } as any);
    await seed();
};
beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm }));
    events.length = 0;
    h.plates.mockReset().mockResolvedValue({ updated: [], cloudPending: true });
    h.cancelTask.mockClear();
    h.getRemoteTaskStatus.mockReset().mockResolvedValue({ state: 'pending' });
    h.drain.mockReset().mockResolvedValue([]);
    h.submit.mockReset().mockImplementation(async (input: CloudGenSubmitInput) => {
        const jobId = h.submit.mock.calls.length > 1 ? `job-${input.char.id}-${h.submit.mock.calls.length}` : `job-${input.char.id}`;
        putCloudGenJob({
            jobId, purpose: input.purpose, charId: input.char.id, charName: input.char.name, uuid: `u-${jobId}`,
            submittedAt: Date.now(), snapshotAt: input.snapshotAt ?? 0, status: 'running', notify: false,
            context: JSON.parse(JSON.stringify(input.context)),
        });
        return { route: 'cloud', jobId };
    });
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.stubGlobal('window', { dispatchEvent: (event: CustomEvent) => { events.push(event); return true; }, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) =>
        Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [Math.cos(index * 2), Math.sin(index * 2)] })) })));
    await newChar();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('交任务', () => {
    it('自动触发：交云端，本机不调模型、不写回、不推进消化时间；计数归零；请求与本机一致，登记里没有正文', async () => {
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([]));
        for (let i = 0; i < AUTO_DIGEST_ROUNDS; i++) incrementDigestRound(charId);
        expect(await digest()).toBeNull();
        expect(local).not.toHaveBeenCalled();
        expect(getDigestRoundCount(charId)).toBe(0);
        expect(getLastDigestTs(charId)).toBe(0);
        expect(await reports()).toEqual([]);
        const input: CloudGenSubmitInput = h.submit.mock.calls[0][0];
        expect(input).toMatchObject({ purpose: 'memory-digest', api: llm, apiMeta: { purpose: '记忆消化', charId } });
        expect(JSON.stringify(input.context)).not.toMatch(/正文-|去看海/);

        closeCloudGenJob(job()!.jobId);
        goLocal();
        await digest();
        const { model, stream, messages, ...params } = JSON.parse((local.mock.calls[0][1] as any).body);
        expect(input).toMatchObject({ messages, params });
        expect({ model, stream }).toEqual({ model: 'm', stream: false });
        expect(local.mock.calls[0][4]).toEqual(input.apiMeta);
    });

    it('手动触发留在本机', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([{ id: 'A0', action: 'deepen', reflection: '手动' }]));
        expect((await digest(true))?.deepened).toHaveLength(1);
        expect(h.submit).not.toHaveBeenCalled();
    });

    it('已有一份在跑（跑了再久、问不到云端也算）：自动触发让路，不清计数、不撤掉、不重交', async () => {
        await digest();
        incrementDigestRound(charId);
        expect(await digest()).toBeNull();
        putCloudGenJob({ ...job()!, submittedAt: Date.now() - 3 * 60 * 60_000 });
        h.getRemoteTaskStatus.mockRejectedValue(new Error('Worker 不通'));
        expect(await digest()).toBeNull();
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect(h.cancelTask).not.toHaveBeenCalled();
        expect(getDigestRoundCount(charId)).toBe(1);
    });

    it('别的标签页刚收下、正文还没同步过来：自动触发让路，不再交一份', async () => {
        await digest();
        updateCloudGenJob(job()!.jobId, { status: 'landed', settledAt: Date.now() });
        expect(await digest()).toBeNull();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('云端查不到了：重新交；晚到的那份已经被取代，不收', async () => {
        await digest();
        const { jobId } = job()!;
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        await digest();
        expect(h.submit).toHaveBeenCalledTimes(2);
        expect(isCloudGenJobClosed(jobId)).toBe(true);
    });

    it('问的时候刚落地：先写回，再审视这之后新增的', async () => {
        await digest();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => { await lander.land(reply(ACTIONS), job()!, {}); return []; });
        await digest();
        expect((await fresh('attic')).content).toBe('越想越重');
        expect(h.submit).toHaveBeenCalledTimes(2);
        expect(h.submit.mock.calls[1][0].context.refs.U).toEqual([]);
    });
});

describe('手动消化时云端已有一份', () => {
    const progress = vi.fn();
    beforeEach(() => { progress.mockClear(); });
    const waitForCloud = () => vi.waitFor(() => expect(progress).toHaveBeenCalledWith(CLOUD_WAIT_LABEL));

    it('等它写回；没有剩下没审过的，直接给云端那份的结果，本机不调模型', async () => {
        await digest();
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        const run = digest(true, progress);
        await waitForCloud();
        await land(reply(ACTIONS));
        // 云端那次新长出来的困惑、期盼和卧室记忆也不再审
        expect(await run).toMatchObject({ deepened: [{ content: '越想越重' }], worries: [{ content: '担心下次见面' }], aspirations: [{ content: '再去一次海边' }], fulfilled: [{ content: '去看海' }] });
        expect(local).not.toHaveBeenCalled();
        expect(h.cancelTask).not.toHaveBeenCalled();
        expect(await reports()).toHaveLength(1);
    });

    it('等的时候又有新的：只把没审过的在本机再审，两份结果合在一起', async () => {
        await digest();
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([{ id: 'U0', action: 'synthesize_user', category: '家庭', reflection: '还有个弟弟' }]));
        const run = digest(true, progress);
        await waitForCloud();
        await storeExtractedMemories({
            charId, unpinNodes: [], messageCount: 2, embeddingConfig: embedding, skipDedup: true,
            memories: [node('late-user', { room: 'user_room', embedded: false, addedAt: undefined })],
        });
        await land(reply(ACTIONS));
        expect(await run).toMatchObject({ synthesizedUser: [{ content: '有个妹妹' }, { content: '还有个弟弟' }], deepened: [{ content: '越想越重' }] });
        const sent = JSON.stringify(JSON.parse((local.mock.calls[0][1] as any).body).messages);
        expect(sent).toContain('正文-late-user');
        expect(sent).not.toMatch(/正文-(attic|user1|study|self)|越想越重/);
        expect((await fresh('late-user')).digestedAt).toBeTruthy();
    });

    it('等的时候停止：撤掉的就是在等的那一份；再点在本机跑', async () => {
        await digest();
        const { jobId } = job()!;
        const stop = new AbortController();
        const run = runCognitiveDigestion(charId, '小梨', '人设', { ...llm, signal: stop.signal }, true, '小明', embedding, progress);
        await waitForCloud();
        stop.abort();
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
        expect(isCloudGenJobClosed(jobId)).toBe(true);
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([{ id: 'A0', action: 'deepen', reflection: '手动' }]));
        expect((await digest(true))?.deepened).toEqual([expect.objectContaining({ content: '手动' })]);
    });

    it('问的时候它刚好落地、写回也做完了：照样认得出，不把刚审过的和刚长出来的再送审', async () => {
        await digest();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => { await land(reply(ACTIONS)); await vi.waitFor(() => expect(pending()).toBeNull()); return []; });
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        expect(await digest(true)).toMatchObject({ deepened: [{ content: '越想越重' }], worries: [{ content: '担心下次见面' }] });
        expect(local).not.toHaveBeenCalled();
    });

    it('写回之后页面被杀、再手动消化：改过的和刚长出来的都不重复送审', async () => {
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        await digest();
        const record = job()!;
        const key = `amsg2_cloud_gen_pending_v1:memory-digest:${charId}`;
        let halfway = '';
        h.plates.mockImplementationOnce(async () => { halfway = localStorage.getItem(key)!; return { updated: [] }; });
        await land(reply(ACTIONS));
        // 停在整理门牌那一步的样子：记忆已经写回，「待处理」和登记都还在
        localStorage.clear();
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm }));
        localStorage.setItem(key, halfway);
        putCloudGenJob({ ...record, status: 'landed' });
        expect(await digest(true)).toMatchObject({ deepened: [{ content: '越想越重' }] });
        expect(local).not.toHaveBeenCalled();
    });

    it('写回了、接着在本机审剩下的失败：结果里是云端写回的那些，另带失败原因', async () => {
        await digest();
        vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('接口超时'));
        const run = digest(true, progress);
        await waitForCloud();
        await MemoryNodeDB.save(node('late', { room: 'user_room', addedAt: undefined }));
        await land(reply(ACTIONS));
        expect(await run).toMatchObject({ deepened: [{ content: '越想越重' }], restError: new Error('接口超时') });
        expect((await fresh('late')).digestedAt).toBeUndefined();
    });

    it('写回之后按了停止：返回已经写回的，不再审剩下的', async () => {
        await digest();
        const stop = new AbortController();
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        h.plates.mockImplementationOnce(async () => { stop.abort(); return { updated: [] }; });
        const run = runCognitiveDigestion(charId, '小梨', '人设', { ...llm, signal: stop.signal }, true, '小明', embedding, progress);
        await waitForCloud();
        await MemoryNodeDB.save(node('late', { room: 'user_room', addedAt: undefined }));
        await land(reply(ACTIONS));
        const result = await run;
        expect(result).toMatchObject({ deepened: [{ content: '越想越重' }] });
        expect(result?.restError).toBeUndefined();
        expect(local).not.toHaveBeenCalled();
    });

    it.each(['在跑', '刚落地、还没处理完'])('等的时候关掉了记忆宫殿（%s）：按中断处理，不在本机跑', async kind => {
        await digest();
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([]));
        const run = digest(true, progress);
        run.catch(() => {});
        await waitForCloud();
        if (kind === '在跑') dropCloudMemoryWork(charId);
        else {
            h.plates.mockImplementationOnce(async () => { dropCloudMemoryWork(charId); return { updated: [] }; });
            await land(reply(ACTIONS));
        }
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
        expect(local).not.toHaveBeenCalled();
    });

    it('云端失败：在本机审视', async () => {
        await digest();
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply([]));
        const run = digest(true, progress);
        await waitForCloud();
        markCloudGenJobFailed(job()!.jobId, { code: 'LLM_CALL_FAILED', message: '没成' });
        expect(await run).toBeTruthy();
        expect(local).toHaveBeenCalledTimes(1);
    });
});

describe('写回', () => {
    /** 去掉随机编号和时刻后，这个角色全部记忆、期盼和日志的样子 */
    const shape = async () => {
        const nodes = (await MemoryNodeDB.getByCharId(charId))
            .map(({ id: _id, createdAt, addedAt, lastAccessedAt: _l, digestedAt, ...rest }) => ({ ...rest, added: !!addedAt, digested: !!digestedAt, old: createdAt < Date.UTC(2026, 0, 10) }));
        const ants = (await AnticipationDB.getByCharId(charId)).map(({ content, status }) => ({ content, status }));
        const logs = (await reports()).map(({ id: _id, createdAt: _c, ...rest }) => rest);
        const sort = <T,>(list: T[]) => list.map(item => JSON.stringify(item).replaceAll(charId, 'CHAR')).sort();
        return { nodes: sort(nodes), ants: sort(ants), logs: sort(logs) };
    };

    it('与本机消化的写回形态一致：记忆、期盼、门牌候选、消化日志', async () => {
        await digest();
        expect(await land(reply(ACTIONS))).toBe('landed');
        const cloud = await shape();
        const cloudPlates = h.plates.mock.calls[0].slice(1, 3).concat([h.plates.mock.calls[0][4]] as any);
        expect(cloud.nodes.join()).toContain('越想越重');
        expect(pending()).toBeNull();

        await newChar();
        goLocal();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(ACTIONS));
        await digest();
        expect(cloud).toEqual(await shape());
        expect(h.plates.mock.calls[1].slice(1, 3).concat([h.plates.mock.calls[1][4]] as any)).toEqual(cloudPlates);
    });

    it('等结果期间改过、删掉的条目不参与写回也不打标，其余照写；期盼已有结局的不动', async () => {
        await digest();
        await MemoryNodeDB.save({ ...await fresh('attic'), content: '用户改过' });
        await MemoryNodeDB.save({ ...await fresh('user1'), content: '用户改过' });
        await MemoryNodeDB.delete(id('self'));
        await MemoryNodeDB.delete(id('ep1'));
        await AnticipationDB.save({ ...(await AnticipationDB.getById(id('ant')))!, status: 'disappointed' });
        await land(reply(ACTIONS));
        expect(await fresh('attic')).toMatchObject({ content: '用户改过', importance: 5 });
        expect(await fresh('user1')).toMatchObject({ content: '用户改过' });
        expect((await fresh('user1')).digestedAt).toBeUndefined();
        expect(await MemoryNodeDB.getById(id('self'))).toBeUndefined();
        expect((await AnticipationDB.getById(id('ant')))?.status).toBe('disappointed');
        const all = await MemoryNodeDB.getByCharId(charId);
        expect(all.some(n => n.content === '我到底是谁呢' || n.content === '担心下次见面')).toBe(false);
        // 没动过的照常
        expect((await fresh('user2')).digestedAt).toBeTruthy();
        expect((await fresh('study')).digestedAt).toBeTruthy();
        expect((await AnticipationDB.getByCharId(charId)).some(ant => ant.content === '再去一次海边')).toBe(true);
        expect((h.plates.mock.calls[0] as unknown[])[4]).toEqual({ self_room: ['学会了等待'] });
        expect(JSON.stringify((await reports())[0])).not.toContain('正文-ep1');
    });

    it('后台绑定事件盒、摘便利贴、期盼变锚点不算改过', async () => {
        await digest();
        await MemoryNodeDB.save({ ...await fresh('user1'), eventBoxId: 'box' });
        await AnticipationDB.save({ ...(await AnticipationDB.getById(id('ant')))!, status: 'anchor' });
        await land(reply(ACTIONS));
        expect(await fresh('user1')).toMatchObject({ eventBoxId: 'box', digestedAt: expect.any(Number) });
        expect((await AnticipationDB.getById(id('ant')))?.status).toBe('fulfilled');
    });

    it('消化时间推进到读材料的时刻：等结果期间的新经历留给下一次回看', async () => {
        const before = Date.now();
        await digest();
        const { snapshotAt } = job()!;
        expect(snapshotAt).toBeGreaterThanOrEqual(before);
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3_600_000);
        await land(reply([]));
        expect(getLastDigestTs(charId)).toBe(snapshotAt);
    });

    it.each(['云端', '云端、与读材料同一毫秒', '本机'])('等结果期间才提取入库的记忆不打标，下一次照样送审：对话发生在这次消化之前也不漏（%s）', async where => {
        // 提取总是落后于聊天，记忆的 createdAt 是对话发生的日期，早于读材料的时刻
        const talkedAt = Date.now() - 86_400_000;
        const extractWhileWaiting = () => storeExtractedMemories({
            charId, unpinNodes: [], messageCount: 2, embeddingConfig: embedding, skipDedup: true,
            memories: [node('late-ep', { createdAt: talkedAt, embedded: false, addedAt: undefined }), node('late-user', { room: 'user_room', createdAt: talkedAt, embedded: false, addedAt: undefined })],
        });
        if (where !== '本机') {
            const now = Date.now();
            const clock = where === '云端' ? null : vi.spyOn(Date, 'now').mockReturnValue(now);
            await digest();
            await extractWhileWaiting();
            clock?.mockRestore();
            await land(reply([]));
        } else {
            goLocal();
            vi.spyOn(safeApi, 'safeFetchJson').mockImplementationOnce(async () => { await extractWhileWaiting(); return reply([]); });
            await digest();
        }
        expect((await fresh('user1')).digestedAt).toBeTruthy();
        expect((await fresh('late-user')).digestedAt).toBeUndefined();

        await digest();
        const { refs } = h.submit.mock.lastCall![0].context;
        expect(refs.E.map(([ref]: [string]) => ref)).toEqual([id('late-ep')]); // 上次回看过的不再送
        expect(refs.U.map(([ref]: [string]) => ref)).toEqual([id('late-user')]);
    });

    it('写库失败：结果留着，下次重试，不再调模型；连续 5 次放弃', async () => {
        await digest();
        const commit = vi.spyOn(MemoryNodeDB, 'commitGuarded').mockRejectedValue(new Error('IDB 出错'));
        await land(reply(ACTIONS));
        expect(pending()?.failures).toBe(1);
        expect(await reports()).toEqual([]);
        for (let i = 0; i < 4; i++) await settleCloudDigestion(charId);
        expect(pending()).toBeNull();
        expect(getLastDigestTs(charId)).toBe(0);
        commit.mockRestore();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('写回没成、用户又手动消化：接着写回那一份，不在本机再付一次；写不进去时报原因', async () => {
        await digest();
        const commit = vi.spyOn(MemoryNodeDB, 'commitGuarded').mockRejectedValue(new Error('IDB 出错'));
        await land(reply(ACTIONS.filter(({ id }) => id !== 'W0')));
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        await expect(digest(true)).rejects.toThrow('IDB 出错');
        commit.mockRestore();
        expect(await digest(true)).toMatchObject({ deepened: [{ content: '越想越重' }] });
        expect(pending()).toBeNull();
        expect(local).not.toHaveBeenCalled();
    });

    it('别的标签页已经写回、本页缓存还留着那份：直接清掉', async () => {
        await digest();
        const record = job()!;
        await land(reply(ACTIONS));
        stashMemoryResult<PendingDigestion>('memory-digest', charId, { jobId: record.jobId, content: JSON.stringify(ACTIONS), snapshotAt: record.snapshotAt, context: record.context as any });
        await settleCloudDigestion(charId);
        expect(h.plates).toHaveBeenCalledTimes(1);
        expect(pending()).toBeNull();
    });

    it.each([['空正文', reply('')], ['解析不出来', reply('抱歉，做不到')]])('回复%s：送审的记忆不打标、不推进消化时间、不留待处理', async (_name, response) => {
        await digest();
        await land(response);
        expect((await fresh('user1')).digestedAt).toBeUndefined();
        expect(getLastDigestTs(charId)).toBe(0);
        expect(pending()).toBeNull();
        expect(await reports()).toEqual([]);
    });

    it('关掉记忆宫殿：待处理的和在飞的清掉；已经关了才回来的丢弃', async () => {
        await digest();
        dropCloudMemoryWork(charId);
        expect(job()).toBeNull();
        await digest();
        await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: false } as any);
        await land(reply(ACTIONS));
        expect(await fresh('attic')).toMatchObject({ content: '正文-attic' });
        expect(pending()).toBeNull();
    });

    it('只有聊天页（带进度回调）触发的那次才通知弹结果窗', async () => {
        await digest(false, () => {});
        await land(reply(ACTIONS));
        const finished = events.filter(event => event.type === MEMORY_DIGEST_FINISHED_EVENT);
        expect(finished).toHaveLength(1);
        expect(finished[0].detail).toMatchObject({ charId, result: { deepened: [{ content: '越想越重' }], plateCloudPending: true } });
        await newChar();
        await digest();
        await land(reply(ACTIONS));
        expect(events.filter(event => event.type === MEMORY_DIGEST_FINISHED_EVENT)).toHaveLength(1);
    });

    it('交出去之后切到低频维护：照常写回，门牌不自动整理，候选先并进去', async () => {
        await digest();
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm, manualMaintenance: true }));
        await land(reply(ACTIONS));
        expect((await fresh('attic')).content).toBe('越想越重');
        expect(h.plates).not.toHaveBeenCalled();
        expect(h.keepSubmissions).toHaveBeenCalledWith(charId, { self_room: ['学会了等待'], user_room: ['[家庭] 有个妹妹'] });
        expect((await reports())[0].plateUpdated).toEqual(['self_room']);
    });

    it('一次最多回看 30 条，超出的是最早那些，之后也不再送审：有意的，防止一次塞太多', async () => {
        for (let i = 0; i < 33; i++) await MemoryNodeDB.save(node(`more${i}`, { createdAt: Date.UTC(2026, 1, 1) + i }));
        await digest();
        const refs = (): string[] => h.submit.mock.lastCall![0].context.refs.E.map(([ref]: [string]) => ref);
        expect(refs()).toEqual(Array.from({ length: 30 }, (_, i) => id(`more${i + 3}`)));
        await land(reply([]));
        await digest();
        expect(refs()).toEqual([]);
    });

    it('收到之后没用上的补一条统计；用上的不补', async () => {
        const unused = vi.spyOn(cloudAnalytics, 'trackMemoryResultUnused');
        await digest();
        await land(reply(ACTIONS));
        expect(unused).not.toHaveBeenCalled();
        await digest();
        await land(reply('抱歉，做不到'));
        expect(unused.mock.calls).toEqual([['memory-digest', 'unusable']]);
        await digest();
        await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: false } as any);
        await land(reply(ACTIONS));
        expect(unused).toHaveBeenLastCalledWith('memory-digest', 'voided');
    });

    // 放在最后：重置模块之后，本文件里的动态引用拿到的是新的一份，前面打的桩对它不起作用
    it('同一份结果处理两次、写回之后被打断：不重复产出记忆、期盼和日志', async () => {
        await digest();
        const record = job()!;
        // 第一次在整理门牌时中断：写回已完成，后半程没走完
        h.plates.mockImplementationOnce(() => new Promise(() => {}));
        void lander.land(reply(ACTIONS), record, {});
        await vi.waitFor(() => expect(h.plates).toHaveBeenCalledTimes(1));
        expect(pending()?.executed?.plateSubmissions).toEqual({ self_room: ['学会了等待'], user_room: ['[家庭] 有个妹妹'] });
        const nodes = (await MemoryNodeDB.getByCharId(charId)).length;
        // 相当于重开页面：模块状态重来，「待处理」还在
        const stash = localStorage.getItem(`amsg2_cloud_gen_pending_v1:memory-digest:${charId}`)!;
        vi.resetModules();
        vi.stubGlobal('navigator', {}); // 关掉的页面不再占着跨页锁
        const reopened = await import('./digestionCloud');
        localStorage.setItem(`amsg2_cloud_gen_pending_v1:memory-digest:${charId}`, stash);
        const callsBefore = h.plates.mock.calls.length;
        await reopened.settleCloudDigestion(charId);
        expect(h.plates).toHaveBeenCalledTimes(callsBefore + 1);
        expect((h.plates.mock.calls.at(-1) as unknown[])[4]).toEqual({ self_room: ['学会了等待'], user_room: ['[家庭] 有个妹妹'] });
        expect(await MemoryNodeDB.getByCharId(charId)).toHaveLength(nodes);
        expect((await AnticipationDB.getByCharId(charId)).filter(ant => ant.content === '再去一次海边')).toHaveLength(1);
        expect(await reports()).toHaveLength(1);
        expect(h.submit).toHaveBeenCalledTimes(1);
    });
});
