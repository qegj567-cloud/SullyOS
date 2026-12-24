// 事件盒总结沉淀进门牌、和全量整理一起走云端时：同时只有一份在跑，其余排队，一份落地再交下一份。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
    schedule: vi.fn(),
    support: vi.fn(async () => 'supported'),
    cancelTask: vi.fn(async () => ({ alreadyGone: false })),
    clearValue: vi.fn(async () => {}),
}));
vi.mock('../activeMsgClient', () => ({
    ActiveMsgClient: {
        probeBackgroundJobSupportDetailed: h.support, getCronTriggerState: async () => null,
        scheduleBackgroundJob: h.schedule, cancelTask: h.cancelTask, clearClientStateValue: h.clearValue,
    },
    mayHaveCreatedBackgroundJob: () => false,
}));
vi.mock('../amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));

import { PLATE_CONSOLIDATE_RESULT_KIND, buildPlateJobMessages, type PlateJobInput } from '../amsgPlateJob';
import { purgeCloudGenJobsForChar } from '../cloudGen/registry';
import { DB } from '../db';
import * as safeApi from '../safeApi';
import { dropCloudMemoryWork } from './cloudWork';
import { MemoryNodeDB, RoomPlateDB, mutatePlate } from './db';
import { applyPlateConsolidateResult, hasPlateJobWaitingLongerThan, readPlateJobInFlight, readPlateQueue } from './roomPlateCloud';
import { consolidateAllPlates, drainPlateQueue, updatePlateFromBoxSummary } from './roomPlates';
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
const input = (n: number): PlateJobInput => h.schedule.mock.calls[n][0].jobInput;
const jobId = (n: number): string => h.schedule.mock.calls[n][0].jobId;
/** 第 n 次交出去的那份带着结果回来 */
const land = (n: number, texts: string[]) => {
    const { rooms, snapshotAt } = input(n);
    return applyPlateConsolidateResult({
        resultKind: PLATE_CONSOLIDATE_RESULT_KIND, v: 1, jobId: jobId(n), charId, snapshotAt,
        items: texts.map(text => ({ room: rooms[0].room, text })),
        rooms: rooms.map(({ room, entryIds }) => ({ room, entryIds })),
    });
};
const plate = async (room: PlateRoom) => (await RoomPlateDB.get(charId, room))?.entries.map(entry => entry.text) ?? [];

beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('os_memory_palace_config', JSON.stringify({ lightLLM: llm }));
    charId = `plate-queue-${seq++}`;
    h.schedule.mockReset().mockImplementation(async () => ({ uuid: `u-${h.schedule.mock.calls.length}` }));
    h.support.mockReset().mockResolvedValue('supported');
    h.cancelTask.mockClear();
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    vi.stubGlobal('window', { dispatchEvent: () => true, addEventListener() {}, removeEventListener() {} });
    await DB.saveCharacter({ id: charId, name: '小梨', memories: [], memoryPalaceEnabled: true } as any);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('盒子总结：只交它所在房间的那一块，提示词与本机相同', async () => {
    const node = await summary('a');
    const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '[]' } }] });
    expect(await settleBox(node)).toMatchObject({ cloudPending: true });
    expect(local).not.toHaveBeenCalled();
    expect(input(0).rooms.map(r => r.room)).toEqual(['bedroom']);

    h.support.mockResolvedValue('unsupported');
    dropCloudMemoryWork(charId);
    await settleBox(node);
    expect(JSON.parse((local.mock.calls[0][1] as any).body).messages).toEqual(buildPlateJobMessages(input(0)));
});

it('手动的（不给总结编号）留在本机', async () => {
    const node = await summary('a');
    const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '[]' } }] });
    await updatePlateFromBoxSummary(charId, node.room, node.content, llm, '小梨', '小明');
    expect(h.schedule).not.toHaveBeenCalled();
    expect(local).toHaveBeenCalledTimes(1);
});

it('接连几个盒子：一份落地再交下一份，后一份看得到前一份的结果，一条都不丢', async () => {
    const [a, b, c] = [await summary('a'), await summary('b'), await summary('c', 'user_room')];
    for (const node of [a, b, b, c]) await settleBox(node);
    expect(h.schedule).toHaveBeenCalledTimes(1);
    expect(readPlateQueue(charId)).toHaveLength(2);

    await land(0, ['第一条认知']);
    await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
    expect(input(1).rooms[0].entries).toEqual(['第一条认知']);
    expect(input(1).materials[0].lines).toEqual(['总结-b']);
    await vi.waitFor(() => expect(readPlateQueue(charId)).toHaveLength(1));

    await land(1, ['第一条认知', '第二条认知']);
    await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(3));
    expect(input(2).rooms.map(r => r.room)).toEqual(['user_room']);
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
    expect(input(1).materials[0].lines).toEqual(['改过的总结']);
    await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
});

it('等结果期间总结被删：结果丢弃，门牌不动；重放也不落地', async () => {
    const a = await summary('a');
    await settleBox(a);
    await MemoryNodeDB.delete(a.id);
    expect(await land(0, ['不该出现'])).toBe(true);
    expect(await land(0, ['不该出现'])).toBe(true);
    expect(await plate('bedroom')).toEqual([]);
    expect(readPlateJobInFlight(charId)).toBeNull();
});

describe('消化尾声的全量整理', () => {
    const consolidate = (extra: Partial<Record<PlateRoom, string[]>> = {}) => consolidateAllPlates(charId, '小梨', '小明', llm, extra, 123);

    it('在飞的是盒子总结：候选当场保底并入，全量整理排队，落地后照交四块', async () => {
        await settleBox(await summary('a'));
        expect(await consolidate({ user_room: ['[家庭] 有个妹妹'] })).toMatchObject({ cloudPending: true, updated: ['user_room'] });
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(await plate('user_room')).toEqual(['有个妹妹']);
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(input(1).rooms).toHaveLength(4);
        expect(input(1).materials.find(m => m.room === 'user_room')!.lines[0]).toBe('[家庭] 有个妹妹');
    });

    it('排队期间用户删掉的候选，轮到时不再并回门牌', async () => {
        await settleBox(await summary('a'));
        await consolidate({ user_room: ['[家庭] 有个妹妹'] });
        await RoomPlateDB.save({ ...(await RoomPlateDB.get(charId, 'user_room'))!, entries: [] });
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(await plate('user_room')).toEqual([]);
    });

    it('在飞的也是全量整理：照样排队，两次之间新增的记忆不会没人整理', async () => {
        await consolidateAllPlates(charId, '小梨', '小明', llm, {}, 0);
        const [between] = [{ ...await summary('between', 'user_room'), isBoxSummary: false, createdAt: 200 }];
        await MemoryNodeDB.save(between);
        await consolidate(); // 回看起点 123：这条是上次之后新增的
        await consolidate();
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(readPlateQueue(charId)).toEqual([expect.objectContaining({ kind: 'all', sinceTs: 123 })]);
        await land(0, ['第一条认知']);
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(2));
        expect(input(1).materials.find(m => m.room === 'user_room')!.lines).toEqual(['总结-between']);
        await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
    });
});

it('排队的轮到时交不上云端：在本机做完', async () => {
    const [a, b] = [await summary('a'), await summary('b')];
    for (const node of [a, b]) await settleBox(node);
    h.support.mockResolvedValue('unsupported');
    const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: JSON.stringify([{ room: 'bedroom', text: '本机整理的' }]) } }] });
    await land(0, ['第一条认知']);
    await vi.waitFor(async () => expect(await plate('bedroom')).toEqual(['本机整理的']));
    expect(local).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(readPlateQueue(charId)).toEqual([]));
});

it('关掉记忆宫殿：排队的清掉、在飞的撤回，晚到的结果不落地', async () => {
    const [a, b] = [await summary('a'), await summary('b')];
    for (const node of [a, b]) await settleBox(node);
    dropCloudMemoryWork();
    expect(readPlateQueue(charId)).toEqual([]);
    expect(readPlateJobInFlight(charId)).toBeNull();
    await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledWith('u-1', { allowWhenDisabled: true }));
    await land(0, ['不该出现']);
    expect(await plate('bedroom')).toEqual([]);
});

describe('上传途中关掉记忆宫殿', () => {
    const upload = async () => {
        let finish!: (end: { uuid: string } | Error) => void;
        h.schedule.mockImplementation(() => new Promise((resolve, reject) => { finish = end => end instanceof Error ? reject(end) : resolve(end); }));
        const local = vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({ choices: [{ message: { content: '[]' } }] });
        const turn = settleBox(await summary('a'));
        await vi.waitFor(() => expect(h.schedule).toHaveBeenCalled());
        dropCloudMemoryWork(charId);
        expect(h.cancelTask).not.toHaveBeenCalled(); // 任务还没建成，没有编号可取消
        return { finish, local, turn };
    };

    it('任务建成后补撤，本机也不再整理', async () => {
        const { finish, local, turn } = await upload();
        finish({ uuid: 'u-late' });
        await turn;
        await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledWith('u-late', { allowWhenDisabled: true }));
        expect(readPlateJobInFlight(charId)).toBeNull();
        expect(local).not.toHaveBeenCalled();
    });

    it('任务没建成：不退回本机整理', async () => {
        const { finish, local, turn } = await upload();
        finish(new Error('服务端答复了不行'));
        await turn;
        expect(local).not.toHaveBeenCalled();
    });
});

it('任务上传途中撤回：之后回来的结果不落地', async () => {
    let answer = (_value: { uuid: string }) => {};
    h.schedule.mockImplementationOnce(() => new Promise(resolve => { answer = resolve; }));
    const submitting = settleBox(await summary('a'));
    await vi.waitFor(() => expect(h.schedule).toHaveBeenCalledTimes(1));
    dropCloudMemoryWork(charId);
    answer({ uuid: 'late' });
    await submitting;
    expect(await land(0, ['不该出现'])).toBe(true);
    expect(await plate('bedroom')).toEqual([]);
    expect(readPlateJobInFlight(charId)).toBeNull();
});

it('等结果期间门牌上新增的条目：这份结果没见过，留着不淘汰', async () => {
    await settleBox(await summary('a'));
    await mutatePlate(charId, 'bedroom', current => ({
        ...current, entries: [{ id: 'late', text: '期间新增的', firstLearnedAt: 1, updatedAt: 1, sourceCount: 1 }],
    }));
    await land(0, ['第一条认知']);
    expect(await plate('bedroom')).toEqual(['第一条认知', '期间新增的']);
});

it('没有在飞的、队列里还有：日常整理开头接着做', async () => {
    const [a, b] = [await summary('a'), await summary('b')];
    for (const node of [a, b]) await settleBox(node);
    localStorage.removeItem(`mp_plateJobInFlight_${charId}`); // 那份再没回来，记号过期清掉了
    await drainPlateQueue(charId);
    expect(h.schedule).toHaveBeenCalledTimes(2);
    expect(input(1).materials[0].lines).toEqual(['总结-b']);
});

it('前台补收认得出交出满一分钟还没回来的整理', async () => {
    await settleBox(await summary('a'));
    expect(hasPlateJobWaitingLongerThan(60_000)).toBe(false);
    expect(hasPlateJobWaitingLongerThan(60_000, Date.now() + 61_000)).toBe(true);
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
        await Promise.all([settleBox(await summary('a')), consolidateAllPlates(charId, '小梨', '小明', llm, {}, 0)]);
        expect(await plate('bedroom')).toEqual(['盒子沉淀的', '全量整理的']);
    });

    it('都交云端：只交出去一份，另一份排队', async () => {
        await Promise.all([settleBox(await summary('a')), consolidateAllPlates(charId, '小梨', '小明', llm, {}, 0), settleBox(await summary('b'))]);
        expect(h.schedule).toHaveBeenCalledTimes(1);
        expect(readPlateQueue(charId).length).toBeGreaterThan(0);
    });
});

it('删角色：排队的门牌整理一并清掉', async () => {
    for (const name of ['a', 'b']) await settleBox(await summary(name));
    expect(readPlateQueue(charId)).toHaveLength(1);
    await purgeCloudGenJobsForChar(charId);
    expect(readPlateQueue(charId)).toEqual([]);
});
