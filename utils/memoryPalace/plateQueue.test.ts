// 门牌整理交云端（代跑用途 memory-plate）：交了什么、什么时候交、排队、结果怎么合并。提交和结果分发都走真的那一套。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    schedule: vi.fn(),
    support: vi.fn(async () => 'supported'),
    cancelTask: vi.fn(async () => ({ alreadyGone: false })),
    clearValue: vi.fn(async () => {}),
    status: vi.fn(async (): Promise<unknown> => ({ state: 'pending' })),
    reply: '',
    drain: vi.fn(async (): Promise<unknown[] | null> => []),
    ready: true,
}));
vi.mock('../activeMsgClient', () => ({
    ActiveMsgClient: {
        probeCloudGenSupportDetailed: h.support, scheduleBackgroundJob: h.schedule, cancelTask: h.cancelTask, clearClientStateValue: h.clearValue,
        getRemoteTaskStatus: h.status, readAttachment: async () => h.reply,
    },
    mayHaveCreatedBackgroundJob: (error: { maybe?: boolean }) => !!error?.maybe,
    resolveChatMessagesForUpload: async (messages: unknown) => messages,
}));
vi.mock('../amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => h.ready }));
vi.mock('../activeMsgRuntime', () => ({ drainOutboxAndFlush: h.drain }));

import { buildCloudGenResult } from '../amsgCloudGenJob';
import {
    CLOUD_GEN_JOBS_KEY, endCloudGenJobsWithoutWorker, getCloudGenJob, getCloudGenJobById, isCloudGenJobClosed, markCloudGenJobFailed, purgeCloudGenJobsForChar,
} from '../cloudGen/registry';
import { applyCloudGenResult } from '../cloudGen/results';
import { DB } from '../db';
import * as safeApi from '../safeApi';
import { dropCloudMemoryWork } from './cloudWork';
import { MemoryNodeDB, RoomPlateDB, mutatePlate } from './db';
import { readPlateQueue, waitForCloudPlates, type PlateCloudContext } from './roomPlateCloud';
import { PLATE_LLM_MAX_TOKENS, PLATE_LLM_TEMPERATURE } from './roomPlateCore';
import { consolidateAllPlates, drainPlateQueue, plateApiMeta, updatePlateFromBoxSummary } from './roomPlates';
import type { MemoryNode, PlateRoom } from './types';

const llm = { baseUrl: 'https://llm.invalid/v1', apiKey: 'k', model: 'm', apiType: 'openai' as const };
let seq = 0;
let charId = '';

const summary = async (name: string, room: PlateRoom = 'bedroom') => {
    const node = {
        id: `${charId}-${name}`, charId, content: `总结-${name}`, room, tags: [], importance: 7, mood: 'happy', embedded: true,
        createdAt: Date.now(), lastAccessedAt: 0, accessCount: 0, isBoxSummary: true, archived: false,
    } as unknown as MemoryNode;
    await MemoryNodeDB.save(node);
    return node;
};
/** 日常自动压缩之后的那一步 */
const settleBox = (node: MemoryNode) => updatePlateFromBoxSummary(charId, node.room, node.content, llm, '小梨', '小明', node.id);
const consolidate = (extra: Partial<Record<PlateRoom, string[]>> = {}, sinceTs = 123) => consolidateAllPlates(charId, '小梨', '小明', llm, extra, sinceTs);

const task = (n: number) => h.schedule.mock.calls[n][0];
const jobId = (n: number): string => task(n).jobId;
/** 第 n 次交出去的提示词 */
const prompt = (n: number): string => task(n).jobInput.messages[0].content;
/** 第 n 次交出去的登记上下文，和那次涉及的房间 */
const contexts: PlateCloudContext[] = [];
const rooms = (n: number): PlateRoom[] => contexts[n].rooms.map(r => r.room);
const job = () => getCloudGenJob(charId, 'memory-plate');
const running = () => job()?.status === 'running';

/** 第 n 次交出去的那份带着模型的回复回来 */
const reply = (n: number, content: string) => {
    h.reply = JSON.stringify({ v: 1, content, reasoning: '', finishReason: 'stop' });
    return applyCloudGenResult(buildCloudGenResult({ ok: true, jobId: jobId(n), purpose: 'memory-plate', charId, attachment: REF }));
};
const land = (n: number, texts: string[]) => reply(n, JSON.stringify(texts.map(text => ({ room: rooms(n)[0], text }))));
const fail = (n: number) => applyCloudGenResult(buildCloudGenResult({
    ok: false, jobId: jobId(n), purpose: 'memory-plate', charId, error: { code: 'LLM_CALL_FAILED', message: 'AI API error: 500' },
}));
const REF = { version: 1, namespace: 'amsg:attachments', key: 'k', taskUuid: 'tu', occurrenceMs: 1, expiresAt: 2 } as const;
const plate = async (room: PlateRoom) => (await RoomPlateDB.get(charId, room))?.entries.map(entry => entry.text) ?? [];
const localReply = (items: unknown[]) => vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: JSON.stringify(items) } }] });

beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('os_memory_palace_config', JSON.stringify({ lightLLM: llm }));
    charId = `plate-queue-${seq++}`;
    contexts.length = 0;
    h.ready = true;
    h.schedule.mockReset().mockImplementation(async ({ uuid }: { uuid: string }) => {
        contexts.push(job()!.context as PlateCloudContext);
        return { uuid, dispatch: 'kicked' };
    });
    h.support.mockReset().mockResolvedValue('supported');
    h.status.mockReset().mockResolvedValue({ state: 'pending' });
    h.drain.mockReset().mockResolvedValue([]);
    h.cancelTask.mockClear();
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener() {}, removeEventListener() {} });
    await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true } as any);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('交任务', () => {
    it('盒子总结只交它所在房间的那一块；消息、参数、调用记录标签与本机请求相同，登记里没有正文', async () => {
        await mutatePlate(charId, 'bedroom', p => ({ ...p, entries: [{ id: 'e1', text: '原有的认知', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }] }));
        const node = await summary('a');
        const local = localReply([]);
        expect(await settleBox(node)).toMatchObject({ cloudPending: true });
        expect(local).not.toHaveBeenCalled();
        expect(contexts[0]).toEqual({ rooms: [{ room: 'bedroom', entryIds: ['e1'] }], boxSummaryId: node.id });
        expect(task(0)).toMatchObject({ kind: 'cloud-gen', temperature: PLATE_LLM_TEMPERATURE, maxTokens: PLATE_LLM_MAX_TOKENS, credRow: { credId: `char:${charId}/gen-memory-plate` } });

        h.support.mockResolvedValue('unsupported');
        dropCloudMemoryWork(charId);
        await settleBox(node);
        const { messages, temperature, max_tokens } = JSON.parse((local.mock.calls[0][1] as any).body);
        expect(messages).toEqual(task(0).jobInput.messages);
        expect({ temperature, maxTokens: max_tokens }).toEqual({ temperature: PLATE_LLM_TEMPERATURE, maxTokens: PLATE_LLM_MAX_TOKENS });
        expect(local.mock.calls[0][4]).toEqual(plateApiMeta(charId, '小梨'));
    });

    it('手动的（不给总结编号）留在本机', async () => {
        const node = await summary('a');
        const local = localReply([]);
        await updatePlateFromBoxSummary(charId, node.room, node.content, llm, '小梨', '小明');
        expect(h.schedule).not.toHaveBeenCalled();
        expect(local).toHaveBeenCalledTimes(1);
    });

    it('没开 2.0：照本机的规矩整理完，候选不先并进门牌，云端一个请求都不发', async () => {
        h.ready = false;
        const local = localReply([{ room: 'user_room', text: '有个妹妹' }]);
        expect(await consolidate({ user_room: ['[家庭] 有个妹妹，粗糙的原话'] })).toEqual({ updated: ['user_room'] });
        expect(JSON.parse((local.mock.calls[0][1] as any).body).messages[0].content).not.toContain('[U0]');
        expect(await plate('user_room')).toEqual(['有个妹妹']);
        expect(h.support).not.toHaveBeenCalled();
    });

    it('Worker 太旧（交不上）：在本机做完，已经保底并入的房间照样报出来', async () => {
        h.support.mockResolvedValue('unsupported');
        const local = localReply([]);
        expect(await consolidate({ user_room: ['[家庭] 有个妹妹'] })).toEqual({ updated: ['user_room'] });
        expect(local).toHaveBeenCalledTimes(1);
        expect(await plate('user_room')).toEqual(['有个妹妹']);
    });

    it('没等到 Worker 答复：按已交出算，本机不再整理一遍', async () => {
        h.schedule.mockRejectedValueOnce(Object.assign(new Error('Failed to fetch'), { maybe: true }));
        const local = localReply([]);
        expect(await settleBox(await summary('a'))).toMatchObject({ cloudPending: true });
        expect(local).not.toHaveBeenCalled();
        expect(running()).toBe(true);
    });

    it('快照时刻是读门牌之前，不是交出去那一刻：这之间改过的不会被结果盖回去', async () => {
        await mutatePlate(charId, 'bedroom', p => ({ ...p, entries: [{ id: 'e1', text: '旧的说法', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }] }));
        let edited = 0;
        h.support.mockImplementationOnce(async () => {
            await new Promise(resolve => setTimeout(resolve, 5));
            edited = Date.now();
            await mutatePlate(charId, 'bedroom', p => ({ ...p, entries: [{ ...p.entries[0], text: '用户刚改的', updatedAt: edited }] }));
            await new Promise(resolve => setTimeout(resolve, 5));
            return 'supported';
        });
        await settleBox(await summary('a'));
        expect(job()!.snapshotAt).toBeLessThan(edited);
        await reply(0, JSON.stringify([{ room: 'bedroom', text: '整理过的说法', basedOn: 'B0' }]));
        expect(await plate('bedroom')).toEqual(['用户刚改的']);
    });
});

describe('排队', () => {
    it('接连几个盒子：一份落地再交下一份，后一份看得到前一份的结果，一条都不丢', async () => {
        const [a, b, c] = [await summary('a'), await summary('b'), await summary('c', 'user_room')];
        for (const node of [a, b, b, c]) await settleBox(node);
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(readPlateQueue(charId)).toHaveLength(2);

        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(prompt(1)).toContain('第一条认知');
        expect(prompt(1)).toContain('总结-b');
        await vi.waitFor(() => expect(readPlateQueue(charId)).toHaveLength(1));

        await land(1, ['第一条认知', '第二条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(3));
        expect(rooms(2)).toEqual(['user_room']);
        expect(await plate('bedroom')).toEqual(['第一条认知', '第二条认知']);
        await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
    });

    it('排队时总结被删：不再沉淀；内容被改：用改过的', async () => {
        const [a, b, c] = [await summary('a'), await summary('b'), await summary('c')];
        for (const node of [a, b, c]) await settleBox(node);
        await MemoryNodeDB.delete(b.id);
        await MemoryNodeDB.save({ ...c, content: '改过的总结' });
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(prompt(1)).toContain('改过的总结');
        await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
    });

    it('在飞的是盒子总结：候选当场保底并入，全量整理排队，落地后照交四块', async () => {
        await settleBox(await summary('a'));
        expect(await consolidate({ user_room: ['[家庭] 有个妹妹'] })).toMatchObject({ cloudPending: true, updated: ['user_room'] });
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(await plate('user_room')).toEqual(['有个妹妹']);
        // 候选已经在门牌上、一条都没并进去时也要说「结果在路上」，不能写成没整理
        expect(await consolidate({ user_room: ['[家庭] 有个妹妹'] })).toMatchObject({ cloudPending: true, updated: [] });
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(rooms(1)).toHaveLength(4);
        expect(prompt(1)).toContain('[家庭] 有个妹妹');
    });

    it('排队期间用户删掉的候选，轮到时不再并回门牌', async () => {
        await settleBox(await summary('a'));
        await consolidate({ user_room: ['[家庭] 有个妹妹'] });
        await RoomPlateDB.save({ ...(await RoomPlateDB.get(charId, 'user_room'))!, entries: [] });
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(await plate('user_room')).toEqual([]);
    });

    it('两次全量整理并成一份：候选取并集、回看起点取早的，两次之间新增的记忆不会没人整理', async () => {
        await summary('a');
        await consolidate({}, 0);
        await MemoryNodeDB.save({ ...await summary('between', 'user_room'), isBoxSummary: false, createdAt: 200 });
        await consolidate({ user_room: ['[家庭] 有个妹妹'], study: ['会画画'] }, 150);
        await consolidate({ user_room: ['[居住] 搬了家'] }, 300);
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(readPlateQueue(charId)).toEqual([expect.objectContaining({
            kind: 'all', sinceTs: 150, extra: { user_room: ['[家庭] 有个妹妹', '[居住] 搬了家'], study: ['会画画'] },
        })]);
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        for (const text of ['[家庭] 有个妹妹', '[居住] 搬了家', '会画画', '总结-between']) expect(prompt(1)).toContain(text);
        await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
    });

    it('排队的轮到时交不上云端：在本机做完', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        h.support.mockResolvedValue('unsupported');
        const local = localReply([{ room: 'bedroom', text: '本机整理的' }]);
        await land(0, ['第一条认知']);
        await vi.waitFor(async () => expect(await plate('bedroom')).toEqual(['本机整理的']));
        expect(local).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
    });

    it('云端跑失败：本机当场知道、门牌不动，排队的接着交', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        expect(await fail(0)).toBe(true);
        expect(await plate('bedroom')).toEqual([]);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(prompt(1)).toContain('总结-b');
    });

    it('模型没给出有效条目：按失败收尾，不当成清空，排队的接着交', async () => {
        await mutatePlate(charId, 'bedroom', p => ({ ...p, entries: [{ id: 'e1', text: '原有的认知', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }] }));
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        for (const [n, content] of ['[]', '抱歉，做不到'].entries()) {
            await reply(n, content);
            expect(await plate('bedroom')).toEqual(['原有的认知']);
            if (n === 0) await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        }
        expect(getCloudGenJobById(jobId(1))).toMatchObject({ status: 'failed', error: { code: 'invalid-output' } });
    });

    it('没有在飞的、队列里还有：日常整理开头接着做', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        localStorage.removeItem(CLOUD_GEN_JOBS_KEY);
        await drainPlateQueue(charId);
        expect(h.schedule).toHaveBeenCalledTimes(2);
        expect(prompt(1)).toContain('总结-b');
    });
});

describe('先问上一份', () => {
    it('还在跑、问不到云端：排队，不撤掉也不重交，等再久都一样', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        await settleBox(a);
        const at = Date.now();
        vi.spyOn(Date, 'now').mockReturnValue(at + 3 * 60 * 60_000);
        await settleBox(b);
        h.status.mockRejectedValue(new Error('Worker 不通'));
        await drainPlateQueue(charId);
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(h.cancelTask).not.toHaveBeenCalled();
        expect(running()).toBe(true);
        expect(readPlateQueue(charId)).toHaveLength(1);
    });

    it('问的时候刚落地：先合并完再读门牌，交出去的那份看得到它', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        await settleBox(a);
        h.status.mockResolvedValueOnce({ state: 'completed' });
        h.drain.mockImplementationOnce(async () => { await land(0, ['第一条认知']); return []; });
        expect(await settleBox(b)).toMatchObject({ cloudPending: true });
        expect(h.schedule).toHaveBeenCalledTimes(2);
        expect(prompt(1)).toContain('第一条认知');
    });

    it('云端查不到了：接着交下一份；那一份晚到了照样合并，后来的内容不丢', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        await settleBox(a);
        h.status.mockResolvedValue({ state: 'gone' });
        await settleBox(b);
        expect(h.schedule).toHaveBeenCalledTimes(2);
        await land(1, ['第二条认知']);
        expect(getCloudGenJobById(jobId(0))).toMatchObject({ status: 'failed', error: { code: 'lost' } });
        await land(0, ['第一条认知']);
        expect(await plate('bedroom')).toEqual(['第一条认知', '第二条认知']);
        expect(isCloudGenJobClosed(jobId(0))).toBe(true);
    });

    it('等待期间关掉 2.0：巡查收掉在飞的、撤掉云端那份，排队的在本机做完', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        const { uuid } = job()!;
        const local = localReply([{ room: 'bedroom', text: '本机整理的' }]);
        h.ready = false;
        await endCloudGenJobsWithoutWorker();
        await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledWith(uuid, { allowWhenDisabled: true }));
        await vi.waitFor(async () => expect(await plate('bedroom')).toEqual(['本机整理的']));
        expect(local).toHaveBeenCalledTimes(1);
        await land(0, ['不该出现']);
        expect(await plate('bedroom')).toEqual(['本机整理的']);
    });
});

describe('合并', () => {
    it('等结果期间总结被删：结果丢弃，门牌不动；重放也不落地；排队的接着交', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        await MemoryNodeDB.delete(a.id);
        for (let i = 0; i < 2; i++) expect(await land(0, ['不该出现'])).toBe(true);
        expect(await plate('bedroom')).toEqual([]);
        expect(isCloudGenJobClosed(jobId(0))).toBe(true);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
    });

    it.each(['删了角色', '关了记忆宫殿'])('等结果期间%s：丢弃，不新建门牌', async kind => {
        await settleBox(await summary('a'));
        if (kind === '删了角色') await DB.deleteCharacter(charId);
        else await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: false } as any);
        await land(0, ['不该出现']);
        expect(await plate('bedroom')).toEqual([]);
    });

    it('同一份到两次：只合并一次，「印证 N 次」不虚增', async () => {
        await mutatePlate(charId, 'bedroom', p => ({ ...p, entries: [{ id: 'e1', text: '原有的认知', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }] }));
        await settleBox(await summary('a'));
        const content = JSON.stringify([{ room: 'bedroom', text: '原有的认知', basedOn: 'B0' }]);
        for (let i = 0; i < 2; i++) expect(await reply(0, content)).toBe(true);
        expect((await RoomPlateDB.get(charId, 'bedroom'))!.entries[0].sourceCount).toBe(2);
    });

    it('写库中途出错：不销账，登记还在跑，下次重来', async () => {
        await settleBox(await summary('a'));
        const save = vi.spyOn(RoomPlateDB, 'save').mockRejectedValueOnce(new Error('IDB 配额满了'));
        expect(await land(0, ['第一条认知'])).toBe(false);
        expect(running()).toBe(true);
        save.mockRestore();
        expect(await land(0, ['第一条认知'])).toBe(true);
        expect(await plate('bedroom')).toEqual(['第一条认知']);
    });

    it('等结果期间门牌上新增的条目：这份结果没见过，留着不淘汰', async () => {
        await settleBox(await summary('a'));
        await mutatePlate(charId, 'bedroom', current => ({
            ...current, entries: [{ id: 'late', text: '期间新增的', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }],
        }));
        await land(0, ['第一条认知']);
        expect(await plate('bedroom')).toEqual(['第一条认知', '期间新增的']);
    });
});

describe('撤回', () => {
    it('关掉记忆宫殿：排队的清掉、在飞的撤回，晚到的结果不落地', async () => {
        const [a, b] = [await summary('a'), await summary('b')];
        for (const node of [a, b]) await settleBox(node);
        const { uuid } = job()!;
        dropCloudMemoryWork();
        expect(readPlateQueue(charId)).toEqual([]);
        expect(job()).toBeNull();
        await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledWith(uuid, { allowWhenDisabled: true }));
        await land(0, ['不该出现']);
        expect(await plate('bedroom')).toEqual([]);
    });

    it.each(['任务建成', '没建成'])('上传途中关掉记忆宫殿（%s）：补撤，本机也不再整理', async kind => {
        let finish!: () => void;
        h.schedule.mockImplementation(({ uuid }: { uuid: string }) => new Promise((resolve, reject) => {
            finish = () => kind === '任务建成' ? resolve({ uuid, dispatch: 'kicked' }) : reject(new Error('服务端答复了不行'));
        }));
        const local = localReply([]);
        const turn = settleBox(await summary('a'));
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalled());
        dropCloudMemoryWork(charId);
        await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledTimes(1));
        finish();
        await turn;
        await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledTimes(2));
        expect(job()).toBeNull();
        expect(local).not.toHaveBeenCalled();
    });

    it('删角色：在飞的撤掉，排队的一并清掉', async () => {
        for (const name of ['a', 'b']) await settleBox(await summary(name));
        await purgeCloudGenJobsForChar(charId);
        expect(readPlateQueue(charId)).toEqual([]);
        expect(job()).toBeNull();
        expect(h.cancelTask).toHaveBeenCalledTimes(1);
    });

    it('切到低频维护：排队的清掉，不在后台接着做', async () => {
        for (const name of ['a', 'b']) await settleBox(await summary(name));
        localStorage.setItem('os_memory_palace_config', JSON.stringify({ lightLLM: llm, manualMaintenance: true }));
        const local = localReply([]);
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(local).not.toHaveBeenCalled();
    });

    it('手动整理门牌之前：云端还在跑的等它合并完', async () => {
        await settleBox(await summary('a'));
        const onWait = vi.fn();
        const waiting = waitForCloudPlates(charId, { onWait });
        await vi.waitFor(() => expect(onWait).toHaveBeenCalled());
        await land(0, ['第一条认知']);
        await waiting;
        expect(await plate('bedroom')).toEqual(['第一条认知']);
        expect(h.cancelTask).not.toHaveBeenCalled();
    });
});

describe('几条后台路径同时来整理同一角色', () => {
    it('都在本机跑：后一份看得到前一份写的，不会互相淘汰', async () => {
        h.support.mockResolvedValue('unsupported');
        const prompts: string[] = [];
        vi.spyOn(safeApi, 'safeFetchJson').mockImplementation(async (_url, init: any) => {
            const system: string = JSON.parse(init.body).messages[0].content;
            prompts.push(system);
            // 像模型那样：保留看得到的，再加一条
            const items = [...(system.includes('盒子沉淀的') ? ['盒子沉淀的'] : []), prompts.length === 1 ? '盒子沉淀的' : '全量整理的'];
            await new Promise(resolve => setTimeout(resolve, 5));
            return { choices: [{ message: { content: JSON.stringify([...new Set(items)].map(text => ({ room: 'bedroom', text }))) } }] };
        });
        await Promise.all([settleBox(await summary('a')), consolidate({}, 0)]);
        expect(await plate('bedroom')).toEqual(['盒子沉淀的', '全量整理的']);
    });

    it('都交云端：只交出去一份，另外的排队', async () => {
        await Promise.all([settleBox(await summary('a')), consolidate({}, 0), settleBox(await summary('b'))]);
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(readPlateQueue(charId)).toHaveLength(2);
    });
});
