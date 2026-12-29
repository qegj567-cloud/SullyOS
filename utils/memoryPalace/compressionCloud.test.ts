// 事件压缩交云端：什么时候交、排队、结果回来怎么落库、什么情况作废或留着重试。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    submit: vi.fn(),
    cancelTask: vi.fn(async () => ({ alreadyGone: false })),
    getRemoteTaskStatus: vi.fn(async (): Promise<unknown> => ({ state: 'pending' })),
    drain: vi.fn(async (): Promise<unknown[] | null> => []),
    plate: vi.fn(async () => {}),
}));
vi.mock('../cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('../activeMsgClient', () => ({
    ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: async () => {}, getRemoteTaskStatus: h.getRemoteTaskStatus },
}));
vi.mock('../activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://w.test', enabled: true }) } }));
/** 问云端时拉的那一趟账本；默认什么都没有 */
vi.mock('../activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));
vi.mock('./roomPlates', () => ({ isPlateRoom: (room: string) => room === 'bedroom', updatePlateFromBoxSummary: h.plate }));

import { readCloudGenPending } from '../cloudGen/pending';
import { askCloudGenSlot, cancelCloudGenJob, closeCloudGenJob, getCloudGenJob, getCloudGenJobById, isCloudGenJobClosed, listCloudGenJobs, markCloudGenJobFailed, putCloudGenJob } from '../cloudGen/registry';
import * as cloudAnalytics from '../cloudGen/analytics';
import { lander } from '../cloudGen/landers/memoryCompress';
import { CLOUD_GEN_JOBS_KEY, type CloudGenSubmitInput } from '../cloudGen/types';
import { DB } from '../db';
import * as safeApi from '../safeApi';
import { CLOUD_WAIT_LABEL, dropCloudMemoryWork, holdMemoryResult, stashMemoryResult } from './cloudWork';
import { resumeCloudCompression, takeCloudCompression, type PendingCompression } from './compressionCloud';
import { EventBoxDB, MemoryNodeDB, MemoryVectorDB } from './db';
import { manuallyBindMemories, unbindAllLiveMemories } from './eventBox';
import { maybeCompressEventBoxes, regenerateEventBoxSummary } from './eventBoxCompression';
import { applyMemorySideEffects, lockMemoryForTurnRevision, processNewMessages } from './pipeline';
import type { EventBox, MemoryNode } from './types';

const embedding = { baseUrl: 'https://embedding.invalid', apiKey: 'k', model: 'embed', dimensions: 2 };
const llm = { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm', apiType: 'openai' as const };
const summaryOf = (content: string, extra: object = {}) => ({ content, name: '看海', tags: ['海'], room: 'bedroom', importance: 7, mood: 'tender', ...extra });
const reply = (content: unknown, finish_reason = 'stop') =>
    ({ choices: [{ message: { role: 'assistant' as const, content: typeof content === 'string' ? content : JSON.stringify(content) }, finish_reason }] });

let embedOk = true;
let seq = 0;
let charId = '';
let jobSeq = 0;

const node = (id: string, extra: Partial<MemoryNode> = {}): MemoryNode => ({
    id, charId, content: `正文-${id}`, room: 'living_room', tags: [], importance: 5, mood: 'happy', embedded: true,
    createdAt: Date.UTC(2026, 0, Number(id.slice(-1)) + 1), lastAccessedAt: 0, accessCount: 0, archived: false, ...extra,
} as MemoryNode);
/** 一个有 4 条活节点的盒子；withSummary 时另有旧总结和一条已归档的 */
const seedBox = async (name: string, { withSummary = false } = {}): Promise<EventBox> => {
    const id = `${charId}-${name}`;
    const live = [1, 2, 3, 4].map(i => `${id}-${i}`);
    for (const nodeId of live) await MemoryNodeDB.save(node(nodeId, { eventBoxId: id }));
    if (withSummary) {
        await MemoryNodeDB.save(node(`${id}-old0`, { eventBoxId: id, archived: true }));
        await MemoryNodeDB.save(node(`${id}-sum0`, { eventBoxId: id, isBoxSummary: true, content: '旧总结' }));
    }
    const box: EventBox = {
        id, charId, name: '旧名', tags: ['旧'], summaryNodeId: withSummary ? `${id}-sum0` : null,
        liveMemoryIds: live, archivedMemoryIds: withSummary ? [`${id}-old0`] : [], compressionCount: withSummary ? 1 : 0,
        createdAt: 1, updatedAt: 1, lastCompressedAt: withSummary ? 5 : null,
    };
    await EventBoxDB.save(box);
    return box;
};
const auto = (...boxes: EventBox[]) => maybeCompressEventBoxes(boxes.map(box => box.id), llm, embedding, '小梨', '小明', { automatic: true });
const job = () => getCloudGenJob(charId, 'memory-compress');
const pending = () => readCloudGenPending<PendingCompression>('memory-compress', charId);
const queued = () => (readCloudGenPending<{ boxId: string }[]>('memory-compress-queue', charId) ?? []).map(item => item.boxId);
const expectNothingLeft = () => { expect(pending()).toBeNull(); expect(queued()).toEqual([]); };
const submitted = (n: number): CloudGenSubmitInput => h.submit.mock.calls[n][0];
const settled = () => vi.waitFor(() => {
    const unlock = lockMemoryForTurnRevision(charId);
    expect(unlock).toBeTruthy();
    unlock!();
});
/** 让在飞的那份带着结果落地（走真的落地函数），等后台落库结束。 */
const land = async (response: ReturnType<typeof reply>, createdAt?: number) => {
    const record = job()!;
    const outcome = await lander.land(response, record, createdAt ? { createdAt } : {});
    if (typeof outcome === 'object') await lander.onFailed!(markCloudGenJobFailed(record.jobId, outcome.failed)!, outcome.failed);
    await settled();
    return outcome;
};
const goLocal = () => h.submit.mockResolvedValue({ route: 'local', reason: 'worker-unsupported' });

beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm }));
    charId = `cloud-compress-${seq++}`;
    embedOk = true;
    h.plate.mockClear();
    h.cancelTask.mockClear();
    h.submit.mockReset().mockImplementation(async (input: CloudGenSubmitInput) => {
        // 与真的提交口一样：同一件事在跑是 busy，另一件在跑是 local（occupied）
        const running = listCloudGenJobs().find(r => r.charId === input.char.id && r.purpose === input.purpose && r.status === 'running');
        if (running) return running.subject === input.subject ? { route: 'busy', jobId: running.jobId } : { route: 'local', reason: 'occupied' };
        const jobId = `job-${++jobSeq}`;
        putCloudGenJob({
            jobId, purpose: input.purpose, charId: input.char.id, charName: input.char.name, uuid: `u-${jobId}`,
            submittedAt: Date.now(), snapshotAt: input.snapshotAt ?? 0, status: 'running', notify: false,
            context: JSON.parse(JSON.stringify(input.context)), subject: input.subject,
        });
        return { route: 'cloud', jobId };
    });
    h.getRemoteTaskStatus.mockReset().mockResolvedValue({ state: 'pending' });
    h.drain.mockReset().mockResolvedValue([]);
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
        if (!embedOk) return new Response('{}', { status: 401 });
        return Response.json({ data: (JSON.parse(init.body).input as string[]).map((_, index) => ({ index, embedding: [1, index] })) });
    }));
    await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true } as any);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('交任务', () => {
    it('日常整理：交云端，本机不调模型、盒子不动；请求与本机请求体一致，登记里没有正文', async () => {
        const box = await seedBox('a', { withSummary: true });
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('一起看海')));
        await auto(box);
        expect(local).not.toHaveBeenCalled();
        expect(await EventBoxDB.getById(box.id)).toEqual(box);
        const input = submitted(0);
        expect(input).toMatchObject({ purpose: 'memory-compress', char: { id: charId, name: '小梨' }, api: llm, apiMeta: { purpose: '事件压缩', charId } });
        expect(JSON.stringify(input.context)).not.toMatch(/正文-|旧总结/);

        closeCloudGenJob(job()!.jobId);
        goLocal();
        await auto(box);
        const { model, stream, messages, ...params } = JSON.parse((local.mock.calls[0][1] as any).body);
        expect(input).toMatchObject({ messages, params });
        expect({ model, stream }).toEqual({ model: 'm', stream: false });
        expect(local.mock.calls[0][4]).toEqual(input.apiMeta);
    });

    it('旧版 Worker（交不上）：在本机压掉', async () => {
        goLocal();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('一起看海')));
        const box = await seedBox('a');
        expect(await auto(box)).toMatchObject({ compressed: 1 });
        expect((await EventBoxDB.getById(box.id))?.liveMemoryIds).toEqual([]);
    });

    it('手动的（不带 automatic）不交云端；只是排着队的拿掉，在本机压', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('本机压的')));
        expect(await maybeCompressEventBoxes([b.id], llm, embedding, '小梨')).toMatchObject({ compressed: 1 });
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect((job()!.context as any).box.id).toBe(a.id);
        expect(queued()).toEqual([]);
    });

    it('手动提取顺带碰到云端正在压的盒子：不撤掉也不另压一份，排到它后面', async () => {
        const box = await seedBox('a');
        await auto(box);
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        expect(await maybeCompressEventBoxes([box.id], llm, embedding, '小梨')).toMatchObject({ compressed: 0, skipped: 1 });
        expect(local).not.toHaveBeenCalled();
        expect(h.cancelTask).not.toHaveBeenCalled();
        expect(queued()).toEqual([box.id]);
        await land(reply(summaryOf('一起看海')));
        await vi.waitFor(expectNothingLeft); // 压完不够 4 条了，排队的那次不再压
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('几个盒子：先交一个，落库后接着交下一个，每个只交一次', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        await auto(b); // 下一轮又碰到 b，还在排队，不重复排
        expect(h.submit).toHaveBeenCalledTimes(1);
        await land(reply(summaryOf('a 的总结')));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2));
        await settled();
        expect((submitted(1).context as any).box.id).toBe(b.id);
        await land(reply(summaryOf('b 的总结')));
        for (const box of [a, b]) expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(1);
        expectNothingLeft();
    });

    it('排队的盒子轮到时交不上云端：在本机压', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        goLocal();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('b 的总结')));
        await land(reply(summaryOf('a 的总结')));
        await vi.waitFor(async () => expect((await EventBoxDB.getById(b.id))?.compressionCount).toBe(1));
        expectNothingLeft();
    });
});

describe('排队的用轮到那一刻的内容，看到多少就归档多少', () => {
    const join = async (box: EventBox, id: string) => {
        await MemoryNodeDB.save(node(id, { eventBoxId: box.id }));
        const saved = (await EventBoxDB.getById(box.id))!;
        await EventBoxDB.save({ ...saved, liveMemoryIds: [...saved.liveMemoryIds, id] });
    };
    const sent = (n: number) => JSON.stringify(submitted(n).messages);

    it('排队期间加入的进请求、随之归档；交出去之后才加入的留在活池，凑够 4 条再压一次', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        await join(b, `${b.id}-5`);
        await land(reply(summaryOf('a 的总结')));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2));
        await settled();
        expect(sent(1)).toContain(`正文-${b.id}-5`);

        const late = [6, 7, 8, 9].map(i => `${b.id}-${i}`);
        for (const id of late) await join(b, id);
        await auto(b); // 又碰到它，前一份还在飞：排队
        await land(reply(summaryOf('b 的总结')));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(3));
        await settled();
        expect(await EventBoxDB.getById(b.id)).toMatchObject({ archivedMemoryIds: [...b.liveMemoryIds, `${b.id}-5`], liveMemoryIds: late });
        for (const id of late) {
            expect((await MemoryNodeDB.getById(id))!.archived).toBe(false);
            expect(sent(2)).toContain(`正文-${id}`);
        }
    });

    it('等精简期间加入的同样留在活池', async () => {
        const box = await seedBox('a');
        await auto(box);
        await land(reply(summaryOf('长'.repeat(2000))));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2));
        await settled();
        await join(box, `${box.id}-5`);
        await land(reply('精简后的总结'));
        expect(await EventBoxDB.getById(box.id)).toMatchObject({ archivedMemoryIds: box.liveMemoryIds, liveMemoryIds: [`${box.id}-5`] });
    });

    it('排队期间盒子并进另一个：成员一条不少，跟着新盒子压', async () => {
        const [a, b, c] = [await seedBox('a'), await seedBox('b'), await seedBox('c')];
        await auto(a, b, c);
        const merged = (await manuallyBindMemories(charId, b.liveMemoryIds[0], c.liveMemoryIds[0]))!;
        await auto(merged);
        await land(reply(summaryOf('a 的总结')));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2));
        await settled();
        for (const id of [...b.liveMemoryIds, ...c.liveMemoryIds]) expect(sent(1)).toContain(`正文-${id}`);
        await land(reply(summaryOf('合并后的总结')));
        await vi.waitFor(expectNothingLeft);
        expect(h.submit).toHaveBeenCalledTimes(2);
        expect((await EventBoxDB.getById(merged.id))!.archivedMemoryIds).toHaveLength(8);
    });

    it('排队期间盒子被拆开或删掉：不再压，原来的记忆都没归档', async () => {
        const [a, b, c] = [await seedBox('a'), await seedBox('b'), await seedBox('c')];
        await auto(a, b, c);
        await unbindAllLiveMemories(b.id);
        await EventBoxDB.delete(c.id);
        await land(reply(summaryOf('a 的总结')));
        await vi.waitFor(expectNothingLeft);
        await settled();
        expect(h.submit).toHaveBeenCalledTimes(1);
        for (const id of [...b.liveMemoryIds, ...c.liveMemoryIds]) expect((await MemoryNodeDB.getById(id))!.archived).toBe(false);
    });

    it('还没轮到页面就关了：在飞的登记过期之后，下一次日常整理开头接着交', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        closeCloudGenJob(job()!.jobId);
        await processNewMessages([], charId, '小梨', embedding, llm, '小明');
        expect((submitted(1).context as any).box.id).toBe(b.id);
    });

    it.each<[string, (box: EventBox) => Promise<unknown>]>([
        ['原料被改，结果作废', async box => {
            await MemoryNodeDB.save(node(box.liveMemoryIds[0], { eventBoxId: box.id, content: '用户改过' }));
            await land(reply(summaryOf('过期的')));
        }],
        ['云端失败或超时', async () => {
            const failed = markCloudGenJobFailed(job()!.jobId, { code: 'timeout', message: '超时' })!;
            await lander.onFailed!(failed, failed.error!);
        }],
        ['任务撤回', async () => cancelCloudGenJob(job()!.jobId)],
        ['连续 5 次落不了库，放弃', async () => {
            embedOk = false;
            await land(reply(summaryOf('一起看海')));
            for (let i = 0; i < 4; i++) await resumeCloudCompression(charId);
        }],
    ])('%s：什么都没归档，下次碰到这个盒子整盒重压', async (_name, fail) => {
        const box = await seedBox('a');
        await auto(box);
        await fail(box);
        await settled();
        expect((await EventBoxDB.getById(box.id))!.liveMemoryIds).toEqual(box.liveMemoryIds);
        await auto(box);
        expect((submitted(1).context as any).sources.map((s: any) => s.id)).toEqual(box.liveMemoryIds);
    });
});

describe('落库', () => {
    /** 除了随机编号和时刻，盒子与记忆的最终样子 */
    const shape = async (box: EventBox) => {
        const saved = (await EventBoxDB.getById(box.id))!;
        const strip = (value: unknown) => JSON.parse(JSON.stringify(value).replaceAll(box.id, 'BOX').replaceAll(saved.summaryNodeId!, 'SUM').replaceAll(charId, 'CHAR'));
        const { updatedAt, lastCompressedAt, ...rest } = saved;
        const nodes = (await MemoryNodeDB.getByCharId(charId)).filter(n => n.eventBoxId === box.id)
            .map(n => ({ ...n, addedAt: !!n.addedAt, lastAccessedAt: 0, createdAt: n.isBoxSummary ? 0 : n.createdAt })).sort((x, y) => x.id < y.id ? -1 : 1);
        return strip({ rest, nodes, vector: !!await MemoryVectorDB.getByMemoryId(saved.summaryNodeId!) });
    };

    it.each([false, true])('与本机压缩的落库形态一致，随后沉淀门牌（已有旧总结：%s）', async withSummary => {
        const cloud = await seedBox('a', { withSummary });
        await auto(cloud);
        await land(reply(summaryOf('一起看海')));
        const fromCloud = await shape(cloud);
        expect(h.plate).toHaveBeenCalledWith(charId, 'bedroom', '一起看海', expect.anything(), '小梨', '小明', (await EventBoxDB.getById(cloud.id))!.summaryNodeId);

        goLocal();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('一起看海')));
        const local = await seedBox('b', { withSummary });
        await auto(local);
        expect(fromCloud).toEqual(await shape(local));
    });

    it('落库之后、收尾之前被打断：再来时不重复建总结、不重复计次，只补门牌那一步', async () => {
        const box = await seedBox('a');
        await auto(box);
        const record = job()!;
        const at = Date.now();
        await land(reply(summaryOf('一起看海')), at);
        const [saved, nodes] = [await EventBoxDB.getById(box.id), await MemoryNodeDB.getByCharId(charId)];
        embedOk = false; // 再落一次不该需要向量请求
        localStorage.removeItem(CLOUD_GEN_JOBS_KEY); // 收尾那一笔没来得及记
        putCloudGenJob(record);
        await land(reply(summaryOf('一起看海')), at);
        expect(await EventBoxDB.getById(box.id)).toEqual(saved);
        expect(await MemoryNodeDB.getByCharId(charId)).toHaveLength(nodes.length);
        expect(h.plate).toHaveBeenCalledTimes(2);
        expectNothingLeft();
    });

    it('别的标签页已经做完、本页缓存还留着那份：直接清掉，不再做一遍', async () => {
        const box = await seedBox('a');
        await auto(box);
        const record = job()!;
        await land(reply(summaryOf('一起看海')));
        stashMemoryResult<PendingCompression>('memory-compress', charId, { jobId: record.jobId, content: JSON.stringify(summaryOf('一起看海')), resultAt: Date.now(), context: record.context as any });
        await resumeCloudCompression(charId);
        expect(h.plate).toHaveBeenCalledTimes(1);
        expectNothingLeft();
    });

    it('等结果期间别的盒子并了进来：新总结的日期只算这次压进去的几条，不随并进来的成员变宽', async () => {
        const box = await seedBox('a');
        await auto(box);
        await MemoryNodeDB.save(node('merged-9', { eventBoxId: box.id, archived: true, createdAt: Date.UTC(2020, 0, 1) }));
        await EventBoxDB.save({ ...box, archivedMemoryIds: ['merged-9'] });
        await land(reply(summaryOf('一起看海')));
        const saved = (await EventBoxDB.getById(box.id))!;
        expect(saved.archivedMemoryIds).toContain('merged-9');
        const range = (await MemoryNodeDB.getById(saved.summaryNodeId!))!.summaryDateRange!;
        expect(new Date(range.start).getFullYear()).toBe(2026);
    });

    it('前一份在跑或问不到：排队的接着等，不撤掉它', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        const stuck = job()!;
        putCloudGenJob({ ...stuck, submittedAt: Date.now() - 20 * 60_000 });
        h.getRemoteTaskStatus.mockRejectedValueOnce(new Error('Worker 不通'));
        for (let i = 0; i < 2; i++) await resumeCloudCompression(charId);
        expect(job()).toMatchObject({ jobId: stuck.jobId, status: 'running' });
        expect(h.cancelTask).not.toHaveBeenCalled();
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect(queued()).toEqual([b.id]);
    });

    it('前一份云端查不到了：排队的接着交；下一次再问仍没有，登记收走', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        const lost = job()!;
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        await resumeCloudCompression(charId);
        expect((job()!.context as any).box.id).toBe(b.id);
        await askCloudGenSlot({ purpose: 'memory-compress', charId });
        expect(isCloudGenJobClosed(lost.jobId)).toBe(true);
        expect((await EventBoxDB.getById(a.id))?.liveMemoryIds).toHaveLength(4);
    });

    it('判丢之后结果晚到：照样落库', async () => {
        const box = await seedBox('a');
        await auto(box);
        markCloudGenJobFailed(job()!.jobId, { code: 'lost', message: '云端任务已结束，但未收到结果' });
        await land(reply(summaryOf('晚到的')));
        await vi.waitFor(async () => expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(1));
    });

    it('上一份还没落库，又来了一份：不盖掉，后来的不销账', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a);
        const first = job()!;
        embedOk = false;
        await land(reply(summaryOf('a 的总结')));
        expect(pending()?.context.box.id).toBe(a.id);
        putCloudGenJob({ ...first, jobId: 'b-job', uuid: 'u-b', subject: b.id, status: 'running', context: { ...(first.context as any), box: b, sources: (first.context as any).sources.map((s: any) => ({ ...s, id: s.id.replace(a.id, b.id) })) } });
        await expect(lander.land(reply(summaryOf('b 的总结')), getCloudGenJobById('b-job')!, {})).rejects.toThrow('还没处理完');
        expect(pending()?.context.box.id).toBe(a.id);
        embedOk = true;
        await resumeCloudCompression(charId);
        expect((await EventBoxDB.getById(a.id))?.compressionCount).toBe(1);
        expect(await lander.land(reply(summaryOf('b 的总结')), getCloudGenJobById('b-job')!, {})).toBe('landed');
        await vi.waitFor(() => expect(pending()).toBeNull());
    });

    it('排队的盒子转本机压时服务商一直忙：停下，其余的不再各撞一次', async () => {
        const boxes = [await seedBox('a'), await seedBox('b'), await seedBox('c'), await seedBox('d')];
        await auto(...boxes);
        goLocal();
        const busy = Object.assign(new Error('HTTP 429'), { httpStatus: 429 });
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(busy);
        await land(reply(summaryOf('a 的总结')));
        await vi.waitFor(expectNothingLeft);
        await settled();
        expect(local).toHaveBeenCalledTimes(1);
        expect(await EventBoxDB.getById(boxes[3].id)).toEqual(boxes[3]);
    });

    it.each<[string, (box: EventBox) => Promise<unknown>]>([
        ['原始记忆被改', async box => MemoryNodeDB.save(node(box.liveMemoryIds[0], { eventBoxId: box.id, content: '用户改过' }))],
        ['原始记忆被删', async box => MemoryNodeDB.delete(box.liveMemoryIds[0])],
        ['旧总结被改', async box => MemoryNodeDB.save(node(box.summaryNodeId!, { eventBoxId: box.id, isBoxSummary: true, content: '用户改过总结' }))],
        ['盒子被删', async box => EventBoxDB.delete(box.id)],
        ['原始记忆被移出盒子', async box => EventBoxDB.save({ ...box, liveMemoryIds: box.liveMemoryIds.slice(1) })],
        ['盒子被别处整合过', async box => EventBoxDB.save({ ...box, lastCompressedAt: 99 })],
    ])('等结果期间%s：整份作废，什么都不写，也不再调模型', async (_name, change) => {
        const box = await seedBox('a', { withSummary: true });
        await auto(box);
        await change(box);
        const [before, nodes] = [await EventBoxDB.getById(box.id), await MemoryNodeDB.getByCharId(charId)];
        await land(reply(summaryOf('过期的总结')));
        expect(await EventBoxDB.getById(box.id)).toEqual(before);
        expect(await MemoryNodeDB.getByCharId(charId)).toEqual(nodes);
        expectNothingLeft();
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect(h.plate).not.toHaveBeenCalled();
    });

    it('等结果期间新加入盒子的记忆留在活池里', async () => {
        const box = await seedBox('a');
        await auto(box);
        await MemoryNodeDB.save(node('late-9', { eventBoxId: box.id }));
        await EventBoxDB.save({ ...box, liveMemoryIds: [...box.liveMemoryIds, 'late-9'] });
        await land(reply(summaryOf('一起看海')));
        expect((await EventBoxDB.getById(box.id))?.liveMemoryIds).toEqual(['late-9']);
        expect((await MemoryNodeDB.getById('late-9'))?.archived).toBe(false);
    });

    it.each([
        ['无法解析', reply('他们在海边说了悄悄话')],
        ['没写完', reply(summaryOf('他们在海边说了悄悄话'), 'length')],
        ['正常、落库成功', reply(summaryOf('他们在海边说了悄悄话'))],
    ])('回复%s：日志只带盒子编号，不带盒名、角色名和正文', async (_name, response) => {
        const box = await seedBox('a');
        await auto(box);
        await land(response);
        const logged = (['log', 'warn', 'error'] as const).flatMap(level => vi.mocked(console[level]).mock.calls).flat().map(String).join('\n');
        expect(logged).toContain(box.id);
        expect(logged).not.toMatch(/旧名|小梨|悄悄话/);
    });

    it('后台把原料和旧总结从客厅挪去卧室，不算被改', async () => {
        const box = await seedBox('a', { withSummary: true });
        await auto(box);
        for (const id of [box.liveMemoryIds[0], box.summaryNodeId!]) await MemoryNodeDB.save({ ...(await MemoryNodeDB.getById(id))!, room: 'bedroom' });
        await land(reply(summaryOf('一起看海')));
        expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(2);
    });

    it('向量化失败：结果留着，下一次日常整理开头重试，不再调模型；连续 5 次放弃', async () => {
        const box = await seedBox('a');
        await auto(box);
        embedOk = false;
        await land(reply(summaryOf('一起看海')));
        expect(pending()?.failures).toBe(1);
        expect(await EventBoxDB.getById(box.id)).toEqual(box);
        embedOk = true;
        await processNewMessages([], charId, '小梨', embedding, llm, '小明');
        expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(1);
        expect(h.submit).toHaveBeenCalledTimes(1);

        const other = await seedBox('b');
        await auto(other);
        embedOk = false;
        await land(reply(summaryOf('b')));
        for (let i = 0; i < 4; i++) await resumeCloudCompression(charId);
        expectNothingLeft();
        expect(await EventBoxDB.getById(other.id)).toEqual(other);
    });

    it.each([['截断', reply(summaryOf('半截'), 'length')], ['空正文', reply('')], ['解析不出来', reply('抱歉，做不到')], ['混入推理', reply(summaryOf("Wait, let's count: Paragraph 1: 31 chars. Still too long. Need to get under 700."))]])('回复%s：盒子原样保留，不留待处理', async (_name, response) => {
        const box = await seedBox('a');
        await auto(box);
        await land(response);
        expect(await EventBoxDB.getById(box.id)).toEqual(box);
        expectNothingLeft();
        expect(h.submit).toHaveBeenCalledTimes(1);
    });

    it('canary 上一版留下的状态（{ queue, result }）：当场清掉，不算失败、不点亮报错，之后照常压', async () => {
        const box = await seedBox('a');
        localStorage.setItem(`amsg2_cloud_gen_pending_v1:memory-compress:${charId}`, JSON.stringify({ queue: [{ boxId: box.id, charName: '小梨' }], result: { jobId: 'x' } }));
        await resumeCloudCompression(charId);
        expectNothingLeft();
        expect(console.error).not.toHaveBeenCalled();
        await auto(box);
        expect(h.submit).toHaveBeenCalledTimes(1);
        await land(reply(summaryOf('一起看海')));
        expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(1);
    });

    it('切到低频维护：排队的清掉、在飞的照常落库、不自动整理门牌；切回来之后，排过队的盒子照样压得到', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm, manualMaintenance: true }));
        await land(reply(summaryOf('一起看海')));
        await vi.waitFor(() => expectNothingLeft());
        expect((await EventBoxDB.getById(a.id))?.compressionCount).toBe(1);
        expect(h.submit).toHaveBeenCalledTimes(1);
        expect((await EventBoxDB.getById(b.id))?.liveMemoryIds).toHaveLength(4);
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: llm }));
        await auto(b);
        expect((submitted(1).context as any).box.id).toBe(b.id);
    });

    it('收到之后没用上的补一条统计：原料变了、内容不可用、一直写不进库；用上的不补', async () => {
        const unused = vi.spyOn(cloudAnalytics, 'trackMemoryResultUnused');
        const [a, b, c] = [await seedBox('a'), await seedBox('b'), await seedBox('c')];
        await auto(a);
        await MemoryNodeDB.save({ ...(await MemoryNodeDB.getById(a.liveMemoryIds[0]))!, content: '用户改过' });
        await land(reply(summaryOf('作废的')));
        expect(unused.mock.calls).toEqual([['memory-compress', 'voided']]);
        await auto(b);
        await land(reply('抱歉，做不到'));
        expect(unused).toHaveBeenLastCalledWith('memory-compress', 'unusable');
        await auto(b);
        await land(reply(summaryOf('用上的')));
        expect(unused).toHaveBeenCalledTimes(2);
        embedOk = false;
        await auto(c);
        await land(reply(summaryOf('写不进去')));
        for (let i = 0; i < 4; i++) await resumeCloudCompression(charId);
        expect(unused.mock.calls.slice(2)).toEqual([['memory-compress', 'write-failed']]);
    });

    it('云端失败：盒子原样保留，排队的接着交', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        const { jobId } = job()!;
        const error = { code: 'LLM_CALL_FAILED', message: 'HTTP 500' };
        await lander.onFailed!(markCloudGenJobFailed(jobId, error)!, error);
        await vi.waitFor(() => expect((job()?.context as any)?.box.id).toBe(b.id));
        expect(await EventBoxDB.getById(a.id)).toEqual(a);
    });

    it('云端报服务商一直忙：排队的不再接着撞', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        const error = { code: 'LLM_CALL_FAILED', message: 'AI API error: 429 Too Many Requests. Request URL: https://llm.invalid' };
        await lander.onFailed!(markCloudGenJobFailed(job()!.jobId, error)!, error);
        await settled();
        expect(h.submit).toHaveBeenCalledTimes(1);
        expectNothingLeft();
        expect(await EventBoxDB.getById(b.id)).toEqual(b);
    });

    it('角色删了或记忆宫殿关了：丢弃', async () => {
        const box = await seedBox('a');
        await auto(box);
        await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: false } as any);
        await land(reply(summaryOf('一起看海')));
        expect(await EventBoxDB.getById(box.id)).toEqual(box);
        expectNothingLeft();
    });
});

describe('二次压缩', () => {
    const long = '海'.repeat(1000);
    it.each([
        [undefined, 8000, 4000], [17001, 17001, 17001], [1, 1, 1],
    ])('本机和云端的两次压缩均按实际记忆 API 发送额度 %s', async (maxTokens, first, second) => {
        const api = { ...llm, maxTokens };
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ embedding, lightLLM: api }));
        const [cloudBox, localBox] = [await seedBox('cloud'), await seedBox('local')];
        await maybeCompressEventBoxes([cloudBox.id], api, embedding, '小梨', '小明', { automatic: true });
        await land(reply(summaryOf(long)));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2));
        expect([submitted(0).params.max_tokens, submitted(1).params.max_tokens]).toEqual([first, second]);
        await land(reply('云端精简'));

        const budgets: number[] = [];
        const ordinaryFetch = vi.mocked(fetch).getMockImplementation()!;
        vi.mocked(fetch).mockImplementation(async (url, init) => {
            if (!String(url).endsWith('/chat/completions')) return ordinaryFetch(url, init);
            budgets.push(JSON.parse(String(init!.body)).max_tokens);
            return Response.json(reply(budgets.length === 1 ? summaryOf(long) : '本机精简'));
        });
        await maybeCompressEventBoxes([localBox.id], api, embedding, '小梨', '小明');
        expect(budgets).toEqual([first, second]);
    });
    const start = async () => {
        const box = await seedBox('a');
        await auto(box);
        await land(reply(summaryOf(long)));
        await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2));
        await settled();
        return box;
    };
    const summary = async (box: EventBox) => (await MemoryNodeDB.getById((await EventBoxDB.getById(box.id))!.summaryNodeId!))?.content;

    it('正文太长时精简的那次请求也交云端，用精简后的正文落库', async () => {
        const box = await start();
        expect(await EventBoxDB.getById(box.id)).toEqual(box); // 精简回来之前不落库
        expect(submitted(1)).toMatchObject({ params: { temperature: 0.3, max_tokens: 4000 }, apiMeta: { purpose: '事件压缩-二次压缩' } });
        expect(submitted(1).messages[1].content).toBe(long);
        await land(reply('短一点的回忆'));
        expect(await summary(box)).toBe('短一点的回忆');
    });

    it('精简失败或被截断：保留完整正文', async () => {
        const box = await start();
        await land(reply('半', 'length'));
        expect(await summary(box)).toBe(long);
    });

    it('精简已经交出去、提交还没返回，结果先到：先不收，等第一份收完尾再落', async () => {
        const box = await seedBox('a');
        await auto(box);
        h.submit.mockImplementationOnce(async (input: CloudGenSubmitInput) => {
            const record = {
                jobId: 'fast', purpose: input.purpose, charId, charName: '小梨', uuid: 'u-fast', submittedAt: Date.now(),
                snapshotAt: 0, status: 'running' as const, notify: false, context: JSON.parse(JSON.stringify(input.context)), subject: input.subject,
            };
            putCloudGenJob(record);
            await expect(holdMemoryResult<PendingCompression>(record, { content: '短一点的回忆', resultAt: Date.now(), context: record.context })).rejects.toThrow('还没处理完');
            return { route: 'cloud', jobId: 'fast' };
        });
        await land(reply(summaryOf(long)));
        await vi.waitFor(() => expect(pending()).toBeNull());
        await land(reply('短一点的回忆'));
        expect(await summary(box)).toBe('短一点的回忆');
    });

    it('在飞的精简没了下文：拿第一次的完整正文落库，接着交排队的', async () => {
        const [box, other] = [await seedBox('a'), await seedBox('b')];
        await auto(box, other);
        await land(reply(summaryOf(long)));
        await vi.waitFor(() => expect((job()?.context as any)?.draft).toBeTruthy());
        await settled();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        await resumeCloudCompression(charId);
        await vi.waitFor(async () => expect(await summary(box)).toBe(long));
        await vi.waitFor(() => expect((job()!.context as any).box.id).toBe(other.id));
    });

    it('日常整理又碰到这个盒子，问的途中精简才判丢：完整正文已经在手，不把同一个盒子再交一次', async () => {
        const box = await start();
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'gone' });
        await auto(box);
        expect(h.submit).toHaveBeenCalledTimes(2);
        await resumeCloudCompression(charId);
        expect(await summary(box)).toBe(long);
        expect(h.submit).toHaveBeenCalledTimes(2);
    });

    it('要精简时云端正忙着别的盒子：在本机精简，不互相等', async () => {
        const box = await seedBox('a');
        await auto(box);
        const record = job()!;
        putCloudGenJob({ ...record, jobId: 'other-job', uuid: 'u-other', subject: 'other-box' }); // 另一个标签页交的
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('本机精简'));
        await lander.land(reply(summaryOf(long)), record, {});
        await vi.waitFor(async () => expect(await summary(box)).toBe('本机精简'));
        expect(local).toHaveBeenCalledTimes(1);
    });

    it('精简交不上云端：在本机精简', async () => {
        const box = await seedBox('a');
        await auto(box);
        goLocal();
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply('本机精简'));
        await land(reply(summaryOf(long)));
        expect(local).toHaveBeenCalledTimes(1);
        expect(await summary(box)).toBe('本机精简');
    });
});

describe('手动整合时云端已有这个盒子的一份', () => {
    const progress = vi.fn();
    beforeEach(() => { progress.mockClear(); });
    const take = (box: EventBox, signal?: AbortSignal) => takeCloudCompression(box, { signal, onWait: () => progress(CLOUD_WAIT_LABEL) });
    const waitForCloud = () => vi.waitFor(() => expect(progress).toHaveBeenCalledWith(CLOUD_WAIT_LABEL));

    it('接着等到它落库，算云端压好了；不撤掉、本机不调模型', async () => {
        const box = await seedBox('a');
        await auto(box);
        const local = vi.spyOn(safeApi, 'safeFetchJson');
        const run = take(box);
        await waitForCloud();
        await land(reply(summaryOf('一起看海')));
        expect(await run).toBe(true);
        expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(1);
        expect(local).not.toHaveBeenCalled();
        expect(h.cancelTask).not.toHaveBeenCalled();
    });

    it('问的时候它刚好落地、库也写完了：照样算压好了', async () => {
        const box = await seedBox('a');
        await auto(box);
        h.getRemoteTaskStatus.mockResolvedValue({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => { await land(reply(summaryOf('一起看海'))); await vi.waitFor(() => expect(pending()).toBeNull()); return []; });
        expect(await take(box)).toBe(true);
    });

    it('问的时候第一份刚好落地、又交了一份精简：接着等精简，不当成没有', async () => {
        const box = await seedBox('a');
        await auto(box);
        h.getRemoteTaskStatus.mockResolvedValueOnce({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => { await land(reply(summaryOf('长'.repeat(2000)))); await vi.waitFor(() => expect(h.submit).toHaveBeenCalledTimes(2)); await vi.waitFor(() => expect(pending()).toBeNull()); return []; });
        const run = take(box);
        await waitForCloud();
        await land(reply('短一点的回忆'));
        expect(await run).toBe(true);
    });

    it('等的时候关掉了记忆宫殿：按中断处理', async () => {
        const box = await seedBox('a');
        await auto(box);
        const run = take(box);
        run.catch(() => {});
        await waitForCloud();
        dropCloudMemoryWork(charId);
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('落库之后才按停止：照样算压好了', async () => {
        const box = await seedBox('a');
        await auto(box);
        const stop = new AbortController();
        h.plate.mockImplementationOnce(async () => stop.abort());
        const run = take(box, stop.signal);
        await waitForCloud();
        await land(reply(summaryOf('一起看海')));
        expect(await run).toBe(true);
    });

    it('正文太长、又交了一份精简：一直等到精简落库', async () => {
        const box = await seedBox('a');
        await auto(box);
        const run = take(box);
        await waitForCloud();
        await land(reply(summaryOf('长'.repeat(2000))));
        await vi.waitFor(() => expect(progress).toHaveBeenCalledTimes(2));
        await land(reply('短一点的回忆'));
        expect(await run).toBe(true);
    });

    it('云端在跑的是别的盒子：不等；这个盒子排着队的拿掉', async () => {
        const [a, b] = [await seedBox('a'), await seedBox('b')];
        await auto(a, b);
        expect(await take(b)).toBe(false);
        expect(progress).not.toHaveBeenCalled();
        expect(queued()).toEqual([]);
        expect((job()!.context as any).box.id).toBe(a.id);
    });

    it.each(['失败', '作废'])('云端那份%s：由调用方在本机压', async kind => {
        const box = await seedBox('a');
        await auto(box);
        const run = take(box);
        await waitForCloud();
        if (kind === '失败') markCloudGenJobFailed(job()!.jobId, { code: 'LLM_CALL_FAILED', message: '没成' });
        else {
            await MemoryNodeDB.save(node(box.liveMemoryIds[0], { eventBoxId: box.id, content: '用户改过' }));
            await land(reply(summaryOf('过期的')));
        }
        expect(await run).toBe(false);
    });

    it('等的时候停止：撤掉的就是在等的那一份', async () => {
        const box = await seedBox('a');
        await auto(box);
        const { jobId } = job()!;
        const stop = new AbortController();
        const run = take(box, stop.signal);
        await waitForCloud();
        stop.abort();
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
        expect(isCloudGenJobClosed(jobId)).toBe(true);
        expect(await take(box)).toBe(false);
    });

    it('结果回来了、向量接口不通：抛出原因，不让调用方再付一次', async () => {
        const box = await seedBox('a');
        await auto(box);
        embedOk = false;
        await land(reply(summaryOf('一起看海')));
        await expect(take(box)).rejects.toThrow();
        embedOk = true;
        expect(await take(box)).toBe(true);
    });

    it('重新整合全部回忆：先等云端那份落库，再用全部原文重写', async () => {
        const box = await seedBox('a');
        await auto(box);
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('重新整合的')));
        const run = regenerateEventBoxSummary(box.id, llm, embedding, '小梨', '小明', undefined, progress);
        await waitForCloud();
        expect(local).not.toHaveBeenCalled();
        await land(reply(summaryOf('云端压的')));
        expect((await run).summary.content).toBe('重新整合的');
        expect(progress).toHaveBeenLastCalledWith('正在重新整合回忆');
        expect(await EventBoxDB.getById(box.id)).toMatchObject({ archivedMemoryIds: box.liveMemoryIds, liveMemoryIds: [] });
        expect(h.cancelTask).not.toHaveBeenCalled();
    });
});

describe('与「应用纠正」的次序', () => {
    const run = async (box: EventBox, note: string) => {
        const target = box.liveMemoryIds[0];
        // 新记忆与盒里那条相关：触达盒子；同一轮又纠正了那条
        const fresh = node(`${charId}-new9`);
        await MemoryNodeDB.save(fresh);
        await applyMemorySideEffects(charId, '小梨', [fresh], [{ newMemoryId: fresh.id, existingMemoryId: target }], [],
            [{ targetId: target, note }], embedding, llm, '小明', true);
        return target;
    };

    it('同一轮的纠正不让刚交出去的那份作废；没压成时纠正留在原记忆上', async () => {
        const box = await seedBox('a');
        const target = await run(box, '其实是湖');
        expect((await MemoryNodeDB.getById(target))?.content).toContain('纠正：其实是湖');
        await land(reply(summaryOf('一起看海')));
        expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(1);
    });

    it('上传途中用户另外改过那条：同一轮的纠正不把这处改动一起认下，结果作废', async () => {
        const box = await seedBox('a');
        const handOver = h.submit.getMockImplementation()!;
        h.submit.mockImplementation(async input => {
            const outcome = await handOver(input);
            await MemoryNodeDB.save(node(box.liveMemoryIds[0], { eventBoxId: box.id, content: '用户改过' }));
            return outcome;
        });
        const target = await run(box, '其实是湖');
        await land(reply(summaryOf('过期的总结')));
        expect(await MemoryNodeDB.getById(target)).toMatchObject({ content: expect.stringMatching(/^用户改过\n（.*其实是湖）$/), archived: false });
    });

    it('同一轮纠正的是旧总结：与本机一样，纠正落在新总结末尾', async () => {
        const runOnSummary = async (box: EventBox) => {
            const fresh = node(`${box.id}-new9`);
            await MemoryNodeDB.save(fresh);
            await applyMemorySideEffects(charId, '小梨', [fresh], [{ newMemoryId: fresh.id, existingMemoryId: box.summaryNodeId! }], [],
                [{ targetId: box.summaryNodeId!, note: '其实是湖' }], embedding, llm, '小明', true);
        };
        const content = async (box: EventBox) => (await MemoryNodeDB.getById(box.summaryNodeId!))!;
        const cloud = await seedBox('a', { withSummary: true });
        await runOnSummary(cloud);
        await land(reply(summaryOf('一起看海')));
        expect((await EventBoxDB.getById(cloud.id))?.compressionCount).toBe(2);
        expect((await content(cloud)).content).toMatch(/^一起看海\n（.* 纠正：其实是湖）$/);
        expect((h.plate.mock.calls[0] as unknown[])[2]).toBe('一起看海');

        goLocal();
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue(reply(summaryOf('一起看海')));
        const local = await seedBox('b', { withSummary: true });
        await runOnSummary(local);
        expect((await content(local)).content).toBe((await content(cloud)).content);
    });

    it('之后几轮再来的纠正算原料变了：作废，纠正后的记忆照常参与召回', async () => {
        const box = await seedBox('a');
        await auto(box);
        await applyMemorySideEffects(charId, '小梨', [], [], [], [{ targetId: box.liveMemoryIds[0], note: '其实是湖' }], embedding, llm, '小明', true);
        await land(reply(summaryOf('一起看海')));
        expect((await EventBoxDB.getById(box.id))?.compressionCount).toBe(0);
        expect((await MemoryNodeDB.getById(box.liveMemoryIds[0]))?.archived).toBe(false);
    });
});

it('关掉记忆宫殿：排队的和待处理的清掉，在飞的撤回', async () => {
    const [a, b] = [await seedBox('a'), await seedBox('b')];
    await auto(a, b);
    const { jobId } = job()!;
    dropCloudMemoryWork(charId);
    expectNothingLeft();
    expect(job()).toBeNull();
    expect(isCloudGenJobClosed(jobId)).toBe(true);
});
