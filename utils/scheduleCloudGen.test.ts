import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, DailySchedule, UserProfile } from '../types';
import { DB } from './db';
import { editDailyScheduleSlot, getDailyScheduleForChar, scheduleRevision } from './dailySchedule';
import { ContextBuilder } from './context';
import { applyScheduleChangeDirectives } from './scheduleChange';
import { getScheduleKnownToChar } from './scheduleGenerating';
import { isScheduleStoppedToday } from './scheduleFeature';
import { noticeTarget } from './noticeTarget';
import { getScheduleDateKey } from './scheduleTime';
import {
    generateDailyScheduleForChar,
    getScheduleCloudJob,
    isScheduleGeneratingFor,
    isScheduleRetryBackedOff,
    requestDailySchedule,
    SCHEDULE_RETRY_BACKOFF_MS,
    scheduleStopper,
    scheduleSubject,
} from './scheduleGenerator';
import { getContractActivities, hideContractActivity, scheduleActivityKey } from './contractActivity';
import { cancelCloudGenJob, CLOUD_GEN_STALE_MS, getCloudGenJob, getCloudGenJobById, putCloudGenJob, sweepStaleCloudGenJobs } from './cloudGen/registry';
import { applyCloudGenResult } from './cloudGen/results';
import { lander } from './cloudGen/landers/schedule';
import { HOME_VISITS_KEY, readHomeVisits } from './homeVisits';
import type { CloudGenJobRecord, CloudGenResponse, CloudGenSubmitInput } from './cloudGen/types';

const mocks = vi.hoisted(() => ({ submit: vi.fn(), markDirty: vi.fn(), status: vi.fn(), readAttachment: vi.fn(), drain: vi.fn(), cancelTask: vi.fn(async () => ({})) }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: vi.fn() }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextRange: async () => ({ messages: [] }) }));
import { isShownInPlace, markSignalShownInPlace } from './requestFailure';
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: mocks.submit }));
vi.mock('./amsgStateSync', () => ({ markAmsgStateDirty: mocks.markDirty }));
vi.mock('./activeMsgRuntime', () => ({ loadRealtimeConfigFromLocalStorage: () => undefined, drainOutboxAndFlush: mocks.drain }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { getRemoteTaskStatus: mocks.status, readAttachment: mocks.readAttachment, cancelTask: mocks.cancelTask, clearClientStateValue: async () => {} } }));
vi.mock('./amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ workerUrl: 'https://worker.invalid', enabled: true }) } }));

const user = { name: '小明' } as UserProfile;
const config = { baseUrl: 'https://test.invalid', apiKey: 'test', model: 'test-model' };
const makeChar = (id: string, extra: Partial<CharacterProfile> = {}) =>
    ({ id, name: id, scheduleFeatureEnabled: true, timeAwarenessEnabled: false, ...extra } as unknown as CharacterProfile);

const PAYLOAD = {
    slots: [
        { startTime: '14:00', activity: '画草稿', description: '拖稿中', emoji: '🎨' },
        { startTime: '0:00', activity: '值夜班', emoji: '🌙' },
        { startTime: '09:00', activity: '买菜', emoji: '🥬' },
    ],
    flowNarrative: { preDawn: '  轮到我守夜了。  ', morning: '早上好困……', afternoon: '  下午在画画  ', evening: '' },
};
const reply = (payload: object): CloudGenResponse => ({
    choices: [{ message: { role: 'assistant', content: JSON.stringify(payload) }, finish_reason: 'stop' }],
});
const okFetch = (payload: object = PAYLOAD) =>
    vi.fn().mockImplementation(async () => new Response(JSON.stringify(reply(payload)), { headers: { 'Content-Type': 'application/json' } }));

/** subject 不给就是今天、生活系那份，与提交口登记的一致。 */
const record = (charId: string, context: unknown, extra: Partial<CloudGenJobRecord> = {}): CloudGenJobRecord => ({
    jobId: `job-${charId}`, purpose: 'schedule', charId, charName: charId, uuid: `uuid-${charId}`,
    submittedAt: Date.now() - 5 * 60_000, snapshotAt: Date.now() - 5 * 60_000,
    status: 'running', notify: false, context, subject: scheduleSubject((context as { date: string }).date, {}), ...extra,
});
/** 登记过的一份直接落地。 */
const land = (data: CloudGenResponse, job: CloudGenJobRecord) => { putCloudGenJob(job); return lander.land(data, job, {}); };
/** 结果真的送到：走与线上相同的收件路。 */
const arrive = ({ jobId, charId }: CloudGenJobRecord, payload: object = PAYLOAD) => {
    mocks.readAttachment.mockResolvedValue(JSON.stringify({ v: 1, content: JSON.stringify(payload), reasoning: '', finishReason: 'stop' }));
    return applyCloudGenResult({ resultKind: 'cloud-gen', v: 1, jobId, purpose: 'schedule', charId, ok: true,
        attachment: { version: 1, namespace: 'amsg:attachments', key: 'k', taskUuid: 'tu', occurrenceMs: 1, expiresAt: 2 } });
};
/** 云端查不到这份了，账本上也没有：判丢。 */
const lose = async () => { mocks.status.mockResolvedValue({ state: 'gone' }); await sweepStaleCloudGenJobs(Date.now() + CLOUD_GEN_STALE_MS + 1); };
const existingSchedule = (char: CharacterProfile): DailySchedule => {
    const date = getScheduleDateKey(char);
    return { id: `${char.id}_${date}`, charId: char.id, date, generatedAt: Date.now() - 60_000, slots: [{ startTime: '08:00', activity: '旧安排' }] };
};

beforeEach(() => {
    // 只假 Date：fake-indexeddb 和 vi.waitFor 要真定时器。固定在本地中午，测试不跨日。
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 24, 12, 0, 0));
    localStorage.clear();
    mocks.submit.mockReset().mockResolvedValue({ route: 'local', reason: 'amsg2-off' });
    mocks.markDirty.mockReset();
    mocks.status.mockReset().mockResolvedValue({ state: 'pending' });
    mocks.drain.mockReset().mockResolvedValue([]);
    mocks.cancelTask.mockClear();
    vi.spyOn(DB, 'getEmojis').mockResolvedValue([]);
    vi.spyOn(DB, 'getUserProfile').mockResolvedValue(user);
    vi.spyOn(DB, 'getGroups').mockResolvedValue([]);
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('本机与云端用同一份请求', () => {
    it('本机请求体的字段、参数和调用记录标签保持原样', async () => {
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        const char = makeChar('same-local');
        const result = await generateDailyScheduleForChar(char, user, config, true);
        const [url, init] = fetch.mock.calls[0];
        const body = JSON.parse(init.body);
        expect(url).toBe('https://test.invalid/chat/completions');
        expect(Object.keys(body)).toEqual(['model', 'messages', 'temperature', 'max_tokens']);
        expect(body).toMatchObject({ model: 'test-model', temperature: 0.85, max_tokens: 8000 });
        expect(init.__sullyMeta).toEqual({ appName: '日程系统', charId: char.id, charName: char.name, purpose: '生成当日日程' });
        expect(body.messages.at(-1).content).toContain('## Task: 生成角色的今日日程');
        // 解析结果：按时间排序、独白去空白、空段丢掉
        expect(result?.slots.map(s => s.activity)).toEqual(['值夜班', '买菜', '画草稿']);
        expect(result?.slots[0].startTime).toBe('00:00');
        expect(result?.flowNarrative).toEqual({ preDawn: '轮到我守夜了。', morning: '早上好困……', afternoon: '下午在画画' });
        expect(result?.id).toBe(`${char.id}_${getScheduleDateKey(char)}`);
    });

    it('交云端时 messages、参数、凭据和标签与本机那次完全一致，本机不再请求', async () => {
        const char = makeChar('same-cloud');
        // 不落库：否则第二次请求的上下文里会带上第一次生成的日程
        vi.spyOn(DB, 'saveDailySchedule').mockResolvedValue(undefined);
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        await generateDailyScheduleForChar(char, user, config, true);
        const localBody = JSON.parse(fetch.mock.calls[0][1].body);
        const localMeta = fetch.mock.calls[0][1].__sullyMeta;

        mocks.submit.mockResolvedValue({ route: 'cloud', jobId: 'j1' });
        expect(await requestDailySchedule(char, user, config, true)).toBeNull();
        expect(fetch).toHaveBeenCalledTimes(1);
        const input: CloudGenSubmitInput = mocks.submit.mock.calls[0][0];
        expect(input.purpose).toBe('schedule');
        expect(input.messages).toEqual(localBody.messages);
        expect(input.params).toEqual({ temperature: localBody.temperature, max_tokens: localBody.max_tokens });
        expect(input.api).toBe(config);
        expect(input.apiMeta).toEqual(localMeta);
        expect(input.context).toEqual({ date: getScheduleDateKey(char), force: true, base: '', homePrompt: false });
        // 文字与提交口的缺省一致，只多了点开后的去处
        expect(input.notifyCopy).toEqual({ title: 'same-cloud', body: '日程已生成', target: 'app:schedule:same-cloud' });
    });

    it('同一份响应，云端落地和本机解析出的日程一样（generatedAt 取交出时刻）', async () => {
        const char = makeChar('same-land');
        await DB.saveCharacter(char);
        vi.stubGlobal('fetch', okFetch());
        const local = await generateDailyScheduleForChar(char, user, config, true);
        const job = record(char.id, { date: getScheduleDateKey(char), force: true, base: scheduleRevision(local), homePrompt: false }, { submittedAt: Date.now() + 1000 });
        expect(await land(reply(PAYLOAD), job)).toBe('landed');
        const saved = await DB.getDailySchedule(char.id, getScheduleDateKey(char));
        expect({ ...saved, generatedAt: 0 }).toEqual({ ...local, generatedAt: 0 });
        expect(saved?.generatedAt).toBe(job.submittedAt);
        expect(mocks.markDirty).toHaveBeenCalledOnce();
    });

    it('云端在飞时改期，落地时插入新约定，重放的旧约定不变成普通时段', async () => {
        const char = makeChar('schedule-booking-race');
        await DB.saveCharacter(char);
        const date = getScheduleDateKey(char);
        const appointment = { charId: char.id, activity: '一起看展', time: '16:00', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };
        const entry = { id: 'cloud-booking', charId: char.id, title: '只给我看的标题', date, appointment };
        await DB.saveAnniversary(entry);
        await DB.saveAnniversary({ ...entry, id: 'private-note', appointment: undefined, title: '不要进入日程的私人待办' });
        mocks.submit.mockResolvedValue({ route: 'cloud', jobId: 'j-fixed' });
        await requestDailySchedule(char, user, config);
        const request: CloudGenSubmitInput = mocks.submit.mock.calls[0][0];
        const text = JSON.stringify(request.messages);
        expect(text).toContain('一起看展');
        expect(text).not.toContain('只给我看的标题');
        expect(text).not.toContain('不要进入日程的私人待办');

        await DB.saveAnniversary({ ...entry, appointment: { ...appointment, time: '17:00', activity: '一起喝茶' } });
        const job = record(char.id, request.context);
        const echoed = { ...PAYLOAD, slots: [...PAYLOAD.slots, { startTime: '16:00', activity: '一起看展' }] };
        expect(await land(reply(echoed), job)).toBe('landed');
        const { getDailyScheduleForChar } = await import('./dailySchedule');
        const result = await getDailyScheduleForChar(char);
        expect(result?.slots.map(slot => [slot.startTime, slot.activity])).toEqual([['00:00', '值夜班'], ['09:00', '买菜'], ['14:00','画草稿'], ['17:00','一起喝茶']]);
        expect(mocks.submit).toHaveBeenCalledOnce();
    });

    it.each(['busy', 'landed'])('%s 时既不交也不在本机生成', async route => {
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        mocks.submit.mockResolvedValue({ route, jobId: 'j0' });
        expect(await requestDailySchedule(makeChar('busy'), user, config, true)).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('落地规则', () => {
    it('「日程已完成 · 进入」和点完成通知是同一个去处', () => {
        const opened = vi.fn();
        vi.stubGlobal('window', new EventTarget());
        window.addEventListener('active-msg-open', event => opened((event as CustomEvent).detail));
        lander.open!(record('open:1', { date: '2026-11-24' }), () => {});
        expect(opened).toHaveBeenCalledWith({ charId: noticeTarget({ kind: 'schedule', charId: 'open:1' }) });
    });

    it('兼容旧包：零点留白，固定约定覆盖它；原有凌晨活动仍按原时刻开始', async () => {
        const char = makeChar('land-old-midnight');
        const date = getScheduleDateKey(char);
        await DB.saveCharacter(char);
        const entry = { id: 'midnight-booking', charId: char.id, title: '零点约定', date,
            appointment: { charId: char.id, activity: '生日电话', time: '00:00', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } };
        await DB.saveAnniversary(entry);
        const payload = {
            slots: [{ startTime: '02:30', activity: '看星星' }, { activity: '未给时间的聚餐' }],
            flowNarrative: { evening: '晚饭已经吃了。' },
        };
        expect(await land(reply(payload), record(char.id, { date, force: true, homePrompt: false }))).toBe('landed');
        const { getDailyScheduleForChar } = await import('./dailySchedule');
        const withBooking = await getDailyScheduleForChar(char);
        expect(withBooking?.slots.map(s => [s.startTime, s.activity])).toEqual([['00:00', '生日电话'], ['02:30', '看星星']]);
        // 约定改期后，原零点仍没有具体安排，不能把之后的活动或独白挪到这里。
        await DB.saveAnniversary({ ...entry, appointment: { ...entry.appointment, time: '16:00' } });
        const afterMove = await getDailyScheduleForChar(char);
        expect(afterMove?.slots[0]).toEqual({ startTime: '00:00', activity: '自由安排', unplanned: true });
        expect(afterMove?.flowNarrative).toEqual({ evening: '晚饭已经吃了。' });
    });

    it('角色当地已经翻到别的日子：丢弃', async () => {
        const char = makeChar('land-stale');
        await DB.saveCharacter(char);
        const save = vi.spyOn(DB, 'saveDailySchedule');
        expect(await land(reply(PAYLOAD), record(char.id, { date: '2026-11-23', force: true, homePrompt: false }))).toBe('discarded');
        expect(save).not.toHaveBeenCalled();
    });

    it('自动生成的那份回来时这一天已有日程：丢弃，原日程不动', async () => {
        const char = makeChar('land-existing');
        await DB.saveCharacter(char);
        const old = existingSchedule(char);
        await DB.saveDailySchedule(old);
        expect(await land(reply(PAYLOAD), record(char.id, { date: old.date, force: false, homePrompt: false }))).toBe('discarded');
        expect((await DB.getDailySchedule(char.id, old.date))?.slots).toEqual(old.slots);
    });

    it('手动重新生成 / 换风格（force）覆盖已有日程', async () => {
        const char = makeChar('land-force');
        await DB.saveCharacter(char);
        const old = { ...existingSchedule(char), generatedAt: Date.now() - 10 * 60_000, coverImage: 'blobref:b_existing_cover' };
        await DB.saveDailySchedule(old);
        expect(await land(reply(PAYLOAD), record(char.id, { date: old.date, force: true, base: scheduleRevision(old), homePrompt: false }))).toBe('landed');
        expect((await DB.getDailySchedule(char.id, old.date))?.slots.map(s => s.activity)).toEqual(['值夜班', '买菜', '画草稿']);
        expect((await DB.getDailySchedule(char.id, old.date))?.coverImage).toBe(old.coverImage);
    });

    /** 今天已有一份日程，用户点了重新生成：交出去的那一条登记。 */
    const regenerate = async (id: string, extra: Partial<DailySchedule> = {}) => {
        const char = makeChar(id);
        await DB.saveCharacter(char);
        const old = { ...existingSchedule(char), generatedAt: Date.now() - 60 * 60_000, slots: [{ startTime: '08:00', activity: '旧安排' }, { startTime: '23:00', activity: '睡觉' }], ...extra };
        await DB.saveDailySchedule(old);
        return { char, old, job: record(char.id, { date: old.date, force: true, base: scheduleRevision(old), homePrompt: false }) };
    };

    it.each<[string, (char: CharacterProfile, now: DailySchedule) => Promise<unknown>, string]>([
        ['用户改过时段', (_char, now) => DB.saveDailySchedule(editDailyScheduleSlot(now, 0, { ...now.slots[0], activity: '在家养病' })), '在家养病,睡觉'],
        ['用户删过时段', (_char, now) => DB.saveDailySchedule({ ...now, slots: now.slots.slice(1) }), '睡觉'],
        ['角色自己改过', char => applyScheduleChangeDirectives([{ startTime: '23:00', activity: '陪你聊天' }], char), '旧安排,陪你聊天'],
        ['另外生成过一份', (_char, now) => DB.saveDailySchedule({ ...now, generatedAt: Date.now() }), '旧安排,睡觉'],
    ])('等待期间日程动过（%s）：晚到的不写入，现在那份保留', async (label, change, kept) => {
        const { char, job } = await regenerate(`land-changed-${label}`);
        await change(char, (await getDailyScheduleForChar(char))!);
        expect(await land(reply(PAYLOAD), job)).toMatchObject({ failed: { code: 'schedule-changed' } });
        expect((await getDailyScheduleForChar(char))!.slots.map(s => s.activity).join()).toBe(kept);
        expect(isScheduleRetryBackedOff(char.id, getScheduleDateKey(char))).toBe(false);
    });

    it('重新生成期间角色没有日程：提示词里只剩固定约定，也改不了日程；停止后旧日程恢复', async () => {
        const { char, old, job } = await regenerate('hidden-while-running');
        await DB.saveAnniversary({ id: 'kept-booking', charId: char.id, title: '约', date: old.date,
            appointment: { charId: char.id, activity: '一起看展', time: '08:00', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } } as any);
        const clocked = { ...char, timeAwarenessEnabled: true };
        const prompt = () => ContextBuilder.buildCurrentScheduleContext(clocked, true);
        expect(await prompt()).toMatch(/睡觉[\s\S]*CHANGE_SCHEDULE/);

        putCloudGenJob(job);
        expect((await getScheduleKnownToChar(char))!.slots).toEqual([expect.objectContaining({ activity: '一起看展' })]);
        const during = await prompt();
        expect(during).toContain('一起看展');
        expect(during).not.toMatch(/旧安排|睡觉|CHANGE_SCHEDULE/);
        expect(await applyScheduleChangeDirectives([{ startTime: '23:00', activity: '陪你聊天' }], char))
            .toMatchObject({ changes: [], rejectedCount: 1, rejectedReason: 'generating' });

        await cancelCloudGenJob(job.jobId);
        expect(await prompt()).toMatch(/睡觉[\s\S]*CHANGE_SCHEDULE/);
        expect((await DB.getDailySchedule(char.id, old.date))!.slots).toEqual(old.slots);
    });

    it('等待期间只看了小剧场、换了看板图、定了约定：不算改过，照常覆盖', async () => {
        const { char, old, job } = await regenerate('land-unchanged');
        await DB.saveDailySchedule({ ...old, coverImage: 'blobref:b_new_cover', slots: old.slots.map(s => ({ ...s, theater: { lines: [], generatedAt: 1 } })) });
        await DB.saveAnniversary({ id: 'late-booking', charId: char.id, title: '约', date: old.date,
            appointment: { charId: char.id, activity: '看展', time: '16:00', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } } as any);
        expect(await land(reply(PAYLOAD), job)).toBe('landed');
    });

    it('写进去之后、记结论之前被打断：再到时认得出，用户之后改的留着', async () => {
        const { char, job } = await regenerate('land-twice');
        expect(await land(reply(PAYLOAD), job)).toBe('landed');
        const now = (await getDailyScheduleForChar(char))!;
        await DB.saveDailySchedule(editDailyScheduleSlot(now, 1, { ...now.slots[1], activity: '在家养病' }));
        expect(await lander.land(reply(PAYLOAD), job, {})).toBe('landed');
        expect((await getDailyScheduleForChar(char))!.slots[1].activity).toBe('在家养病');
    });

    it('本机生成同一条规矩：等待期间改过日程，这次报明原因，不盖掉', async () => {
        const { char, old } = await regenerate('local-changed');
        vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
            await DB.saveDailySchedule(editDailyScheduleSlot(old, 0, { ...old.slots[0], activity: '在家养病' }));
            return new Response(JSON.stringify(reply(PAYLOAD)));
        }));
        await expect(requestDailySchedule(char, user, config, true)).rejects.toThrow('日程已被修改');
        expect((await getDailyScheduleForChar(char))!.slots[0].activity).toBe('在家养病');
    });

    it('请求时要了家园位置、落地时房间已删：按失败收尾，计入退避', async () => {
        const char = makeChar('land-room', {
            homeDefinition: { kind: 'between-worlds', notes: '' },
            home3D: { version: 1, activeRoomId: 'kept', rooms: [{ id: 'kept', name: '客厅', level: 0, x: 0, z: 0, items: [] }] },
        } as any);
        await DB.saveCharacter(char);
        const payload = { slots: [{ startTime: '15:00', activity: '直播', homePosition: { kind: 'home', roomId: 'deleted' } }] };
        expect(await land(reply(payload), record(char.id, { date: getScheduleDateKey(char), force: true, homePrompt: true })))
            .toEqual({ failed: expect.objectContaining({ code: 'invalid-output' }) });
        expect(await DB.getDailySchedule(char.id, getScheduleDateKey(char))).toBeNull();
        expect(isScheduleRetryBackedOff(char.id, getScheduleDateKey(char))).toBe(true);
    });

    it('开始时间已过的串门申请只丢这一项，日程照常保存', async () => {
        await DB.saveAsset(HOME_VISITS_KEY, JSON.stringify({ version: 1, visits: [] }));
        const host = makeChar('visit-host', { home3D: { version: 1, activeRoomId: 'r', rooms: [{ id: 'r', name: '客厅', level: 0, x: 0, z: 0, items: [] }] } } as any);
        const guest = makeChar('visit-guest', { phoneState: { contacts: [{ kind: 'real', linkedCharId: host.id, status: 'friend', affinity: 80 }] } } as any);
        await DB.saveCharacter(host);
        await DB.saveCharacter(guest);
        const payload = { ...PAYLOAD, homeVisits: [{ hostId: host.id, startTime: '08:00', endTime: '09:00', purpose: '串门' }] };
        expect(await land(reply(payload), record(guest.id, { date: getScheduleDateKey(guest), force: true, homePrompt: false }))).toBe('landed');
        expect((await DB.getDailySchedule(guest.id, getScheduleDateKey(guest)))?.slots).toHaveLength(3);
        expect(await readHomeVisits()).toEqual([]);
    });
});

describe('上一份没等到的云端日程', () => {
    const lost = async (char: CharacterProfile, force = true) => {
        await DB.saveCharacter(char);
        const date = getScheduleDateKey(char);
        const job = record(char.id, { date, force, homePrompt: false }, { subject: scheduleSubject(date, char) });
        putCloudGenJob(job);
        await lose();
        expect(getCloudGenJob(char.id, 'schedule')?.status).toBe('failed');
        return job;
    };
    const activities = async (char: CharacterProfile) => (await DB.getDailySchedule(char.id, getScheduleDateKey(char)))?.slots.map(s => s.activity);

    it('判丢之后晚到：照样写入，失败不再显示', async () => {
        const char = makeChar('late');
        const job = await lost(char, false);
        expect(isScheduleRetryBackedOff(char.id, getScheduleDateKey(char))).toBe(true);
        expect(await arrive(job)).toBe(true);
        expect(await activities(char)).toEqual(['值夜班', '买菜', '画草稿']);
        expect(getCloudGenJob(char.id, 'schedule')?.status).toBe('landed');
    });

    it('交出去之后又生成过、或换了风格：晚到的不盖掉现在这份', async () => {
        const newer = makeChar('late-newer');
        const job = await lost(newer);
        await DB.saveDailySchedule(existingSchedule(newer)); // 比交出去的时刻晚
        expect(await arrive(job)).toBe(true);
        expect(await activities(newer)).toEqual(['旧安排']);

        const switched = makeChar('late-style', { scheduleStyle: 'lifestyle' });
        const styled = await lost(switched);
        await DB.saveCharacter({ ...switched, scheduleStyle: 'mindful' });
        expect(await arrive(styled)).toBe(true);
        expect(await activities(switched)).toBeUndefined();
    });

    it('家园补全日程：好了就用它，还在跑就等，确定没有了才在本机生成，旧的再到不收', async () => {
        const fetch = okFetch({ ...PAYLOAD, slots: [{ startTime: '08:00', activity: '本机写的' }] });
        vi.stubGlobal('fetch', fetch);
        const ready = makeChar('home-ready'), job = await lost(ready);
        mocks.drain.mockImplementationOnce(async () => { await arrive(job); return [{ push: { jobId: job.jobId } }]; });
        expect((await generateDailyScheduleForChar(ready, user, config, true))?.slots).toHaveLength(3);

        const running = makeChar('home-running');
        await lost(running);
        mocks.status.mockResolvedValue({ state: 'pending' });
        expect(await generateDailyScheduleForChar(running, user, config, true)).toBeNull();
        expect(isScheduleGeneratingFor(running)).toBe(true);
        expect(mocks.cancelTask).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();

        const gone = makeChar('home-gone'), old = await lost(gone);
        await generateDailyScheduleForChar(gone, user, config, true);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(await arrive(old)).toBe(true);
        expect(await activities(gone)).toContain('本机写的');
    });

    it('停止云端在跑的那份：马上不算在生成，之后到的不写入；当天不再自动生成，手动的照常，第二天恢复', async () => {
        const char = makeChar('cloud-stop'), date = getScheduleDateKey(char);
        await DB.saveCharacter(char);
        const job = record(char.id, { date, force: false, homePrompt: false });
        putCloudGenJob(job);
        scheduleStopper(char)!();
        expect(isScheduleGeneratingFor(char)).toBe(false);
        expect(await arrive(job)).toBe(true);
        expect(await activities(char)).toBeUndefined();

        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        for (let i = 0; i < 60; i++) putCloudGenJob(record(char.id, { date }, { jobId: `later-${i}`, status: 'closed', settledAt: Date.now() + i })); // 登记早已轮换掉
        expect(await requestDailySchedule(char, user, config, false)).toBeNull();
        expect(mocks.submit).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
        expect((await requestDailySchedule(char, user, config, true))?.slots).toHaveLength(3);
        vi.setSystemTime(new Date(2026, 10, 25, 9, 0, 0));
        expect((await requestDailySchedule(char, user, config, false))?.date).toBe('2026-11-25');
    });

    it('还在上传时停止：停止信号传给提交口，云端那份随之撤掉', async () => {
        const stop = new AbortController();
        let sent!: CloudGenSubmitInput;
        mocks.submit.mockImplementation((input: CloudGenSubmitInput) => new Promise((_, reject) => {
            sent = input;
            input.signal!.addEventListener('abort', () => reject(input.signal!.reason));
        }));
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        const char = makeChar('upload-stop');
        const turn = requestDailySchedule(char, user, config, true, stop.signal);
        await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalled());
        expect(sent.subject).toBe(`${getScheduleDateKey(char)}#lifestyle`);
        stop.abort();
        await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
        expect(sent.signal!.aborted).toBe(true);
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('生成闸门按角色', () => {
    it('一个角色在生成时，同一角色不重复跑，另一个角色照常', async () => {
        const pending: Array<() => void> = [];
        const fetch = vi.fn().mockImplementation(() => new Promise<Response>(resolve => {
            pending.push(() => resolve(new Response(JSON.stringify(reply(PAYLOAD)))));
        }));
        vi.stubGlobal('fetch', fetch);
        const a = makeChar('gate-a');
        const b = makeChar('gate-b');
        const first = requestDailySchedule(a, user, config, true);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        expect(isScheduleGeneratingFor(a)).toBe(true);
        expect(isScheduleGeneratingFor(b)).toBe(false);
        expect(getContractActivities()).toContain('正在生成角色日程');
        const panelClosed = hideContractActivity(scheduleActivityKey(a.id)); // 日程面板里已写着，胶囊收起
        expect(getContractActivities()).not.toContain('正在生成角色日程');
        panelClosed();
        expect(await requestDailySchedule(a, user, config, true)).toBeNull();
        expect(mocks.submit).toHaveBeenCalledTimes(1);

        const second = requestDailySchedule(b, user, config, true);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
        pending.forEach(release => release());
        expect((await first)?.charId).toBe(a.id);
        expect((await second)?.charId).toBe(b.id);
        expect(isScheduleGeneratingFor(a)).toBe(false);
    });

    it('云端有一份在飞：算正在生成，不再拼请求也不再交', async () => {
        const char = makeChar('gate-cloud');
        putCloudGenJob(record(char.id, { date: getScheduleDateKey(char), force: false, homePrompt: false }));
        expect(isScheduleGeneratingFor(char)).toBe(true);
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        expect(await requestDailySchedule(char, user, config, true)).toBeNull();
        expect(mocks.submit).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it.each([['家园补全日程', generateDailyScheduleForChar], ['聊天页', requestDailySchedule]] as const)('%s 先开始：另一边不再发请求，补全日程拿到同一轮的结果', async (_label, start) => {
        let release!: () => void;
        const fetch = vi.fn().mockImplementation(() => new Promise<Response>(resolve => {
            release = () => resolve(new Response(JSON.stringify(reply(PAYLOAD))));
        }));
        vi.stubGlobal('fetch', fetch);
        const char = makeChar(`gate-join-${start.name}`);
        const first = start(char, user, config, true);
        await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
        expect(isScheduleGeneratingFor(char)).toBe(true);
        const joined = generateDailyScheduleForChar(char, user, config, true);
        expect(await requestDailySchedule(char, user, config, true)).toBeNull();
        release();
        expect((await joined)?.slots).toHaveLength(3);
        expect(await joined).toBe(await first);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(isScheduleGeneratingFor(char)).toBe(false);
    });

    it('停止：请求中断、不写库、立即可以再点生成，当天不再自动生成；还有别处在等同一轮时只有停止的那处离开', async () => {
        const pending: Array<{ signal: AbortSignal; release: () => void }> = [];
        const fetch = vi.fn().mockImplementation((_url, init: RequestInit) => new Promise<Response>((resolve, reject) => {
            const signal = init.signal!;
            signal.addEventListener('abort', () => reject(signal.reason));
            pending.push({ signal, release: () => resolve(new Response(JSON.stringify(reply(PAYLOAD)))) });
        }));
        vi.stubGlobal('fetch', fetch);
        const char = makeChar('gate-stop');
        const chat = new AbortController(), home = new AbortController();

        const alone = requestDailySchedule(char, user, config, true, chat.signal);
        await vi.waitFor(() => expect(pending).toHaveLength(1));
        chat.abort();
        await expect(alone).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending[0].signal.aborted).toBe(true);
        expect(isScheduleGeneratingFor(char)).toBe(false);
        expect(isScheduleStoppedToday(char)).toBe(true);
        expect(await DB.getDailySchedule(char.id, getScheduleDateKey(char))).toBeNull();
        expect(await requestDailySchedule(char, user, config, false)).toBeNull();
        expect(pending).toHaveLength(1);

        const first = requestDailySchedule(char, user, config, true, home.signal);
        await vi.waitFor(() => expect(pending).toHaveLength(2));
        const second = generateDailyScheduleForChar(char, user, config, true, new AbortController().signal);
        home.abort();
        await expect(first).rejects.toMatchObject({ name: 'AbortError' });
        expect(pending[1].signal.aborted).toBe(false);
        pending[1].release();
        expect((await second)?.slots).toHaveLength(3);
        expect(await DB.getDailySchedule(char.id, getScheduleDateKey(char))).not.toBeNull();
    });

    it('原处已提示：用户发起的那一轮标上，自动生成的不标；中途接进来的标上，只剩自动那处时撤掉', async () => {
        const signals: AbortSignal[] = [];
        vi.stubGlobal('fetch', vi.fn().mockImplementation((_url, init: RequestInit) => new Promise<Response>((_, reject) => {
            init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
            signals.push(init.signal!);
        })));
        const marked = (signal: AbortSignal) => isShownInPlace({ signal });
        const userRun = () => { const controller = new AbortController(); markSignalShownInPlace(controller.signal); return controller; };

        // 停止那一刻仍带标记，拦截器才不会记一条「请求已取消」
        const manual = userRun();
        const alone = requestDailySchedule(makeChar('shown-manual'), user, config, true, manual.signal);
        await vi.waitFor(() => expect(signals).toHaveLength(1));
        expect(marked(signals[0])).toBe(true);
        let atAbort: boolean | undefined;
        signals[0].addEventListener('abort', () => { atAbort = marked(signals[0]); });
        manual.abort();
        await expect(alone).rejects.toMatchObject({ name: 'AbortError' });
        expect([atAbort, marked(signals[0])]).toEqual([true, true]);

        const char = makeChar('shown-auto');
        void requestDailySchedule(char, user, config, false);
        await vi.waitFor(() => expect(signals).toHaveLength(2));
        expect(marked(signals[1])).toBe(false);
        const home = userRun();
        const joined = generateDailyScheduleForChar(char, user, config, true, home.signal);
        await vi.waitFor(() => expect(marked(signals[1])).toBe(true));
        home.abort();
        await expect(joined).rejects.toMatchObject({ name: 'AbortError' });
        expect(signals[1].aborted).toBe(false);
        expect(marked(signals[1])).toBe(false);
    });

    it('云端有一份在飞：家园补全日程也不在本机另发', async () => {
        const char = makeChar('gate-cloud-home');
        putCloudGenJob(record(char.id, { date: getScheduleDateKey(char), force: false, homePrompt: false }));
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        expect(await generateDailyScheduleForChar(char, user, config, true)).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('只认今天这一份', () => {
    const stale = (char: CharacterProfile, date: string, style?: CharacterProfile['scheduleStyle']) => {
        const job = record(char.id, { date, force: false, homePrompt: false }, { subject: scheduleSubject(date, { scheduleStyle: style }) });
        putCloudGenJob(job);
        return job;
    };

    it.each([['昨天的', '2026-11-23', undefined], ['旧风格的', '2026-11-24', 'mindful']] as const)('云端在跑%s那份：不算正在生成，今天的照常发起，旧的随之停掉', async (_label, date, style) => {
        const char = makeChar(`stale-${date}`);
        const old = stale(char, date, style);
        expect(isScheduleGeneratingFor(char)).toBe(false);
        expect(getScheduleCloudJob(char)).toBeNull(); // 面板和停止键都不认它
        mocks.submit.mockImplementation(async (input: CloudGenSubmitInput) => {
            putCloudGenJob(record(char.id, input.context, { jobId: 'job-today', subject: input.subject }));
            return { route: 'cloud', jobId: 'job-today' };
        });
        await requestDailySchedule(char, user, config, false);
        expect(mocks.submit).toHaveBeenCalledOnce();
        expect(getCloudGenJobById(old.jobId)).toBeNull();
        await vi.waitFor(() => expect(mocks.cancelTask).toHaveBeenCalledWith(old.uuid, expect.anything()));
        expect(isScheduleGeneratingFor(char)).toBe(true);
        expect(getScheduleCloudJob(char)?.jobId).toBe('job-today');
    });

    it('家园补全日程：昨天那份不挡，也不拿来等', async () => {
        const char = makeChar('stale-home');
        const old = stale(char, '2026-11-23');
        vi.stubGlobal('fetch', okFetch());
        expect((await generateDailyScheduleForChar(char, user, config, true))?.date).toBe('2026-11-24');
        expect(getCloudGenJobById(old.jobId)).toBeNull();
    });

    it('本机在跑昨天那轮：过了零点今天的照常发起，昨天的中断，不当成故障', async () => {
        const signals: AbortSignal[] = [];
        const replies: Array<(response: Response) => void> = [];
        vi.stubGlobal('fetch', vi.fn().mockImplementation((_url, init: RequestInit) => new Promise<Response>((resolve, reject) => {
            signals.push(init.signal!);
            replies.push(resolve);
            init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
        })));
        const errors = vi.spyOn(console, 'error');
        const char = makeChar('stale-local');
        const yesterday = requestDailySchedule(char, user, config, false);
        await vi.waitFor(() => expect(signals).toHaveLength(1));
        vi.setSystemTime(new Date(2026, 10, 25, 0, 5, 0));
        expect(isScheduleGeneratingFor(char)).toBe(false);
        const today = requestDailySchedule(char, user, config, false);
        expect(await yesterday).toBeNull();
        expect(signals[0].aborted).toBe(true);
        await vi.waitFor(() => expect(signals).toHaveLength(2));
        expect(isScheduleGeneratingFor(char)).toBe(true);
        replies[1](new Response(JSON.stringify(reply(PAYLOAD))));
        expect((await today)?.date).toBe('2026-11-25');
        expect(errors).not.toHaveBeenCalledWith('[Schedule] Generation failed:', expect.anything());
    });
});

describe('什么时候自动生成', () => {
    const hanging = () => {
        const signals: AbortSignal[] = [];
        vi.stubGlobal('fetch', vi.fn().mockImplementation((_url, init: RequestInit) => new Promise<Response>((_, reject) => {
            signals.push(init.signal!);
            init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
        })));
        return signals;
    };

    it('生成方式：没设过按自动；手动时进聊天不生成，点生成才生成', async () => {
        const fetch = okFetch();
        vi.stubGlobal('fetch', fetch);
        expect(await requestDailySchedule(makeChar('mode-default'), user, config, false)).not.toBeNull();
        expect(await requestDailySchedule(makeChar('mode-auto', { scheduleGenerationMode: 'auto' }), user, config, false)).not.toBeNull();
        const manual = makeChar('mode-manual', { scheduleGenerationMode: 'manual' });
        expect(await requestDailySchedule(manual, user, config, false)).toBeNull();
        expect(fetch).toHaveBeenCalledTimes(2);
        expect((await requestDailySchedule(manual, user, config, true))?.slots).toHaveLength(3);
        // 已经生成过的照常读得到
        expect((await requestDailySchedule(manual, user, config, false))?.slots).toHaveLength(3);
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('自动生成在本机跑着也能停：不当成故障，当天不再自动生成', async () => {
        const signals = hanging(), errors = vi.spyOn(console, 'error');
        const char = makeChar('stop-auto-local');
        expect(scheduleStopper(char)).toBeNull();
        const turn = requestDailySchedule(char, user, config, false);
        await vi.waitFor(() => expect(signals).toHaveLength(1));
        scheduleStopper(char)!();
        expect(await turn).toBeNull();
        expect(signals[0].aborted).toBe(true);
        expect(isScheduleGeneratingFor(char)).toBe(false);
        expect(await requestDailySchedule(char, user, config, false)).toBeNull();
        expect(signals).toHaveLength(1);
        expect(errors).not.toHaveBeenCalled();
    });

    it('用户在原处等的那一轮不从这里停，由发起它的那一处停', async () => {
        const signals = hanging();
        const char = makeChar('stop-manual-local'), page = new AbortController();
        const turn = requestDailySchedule(char, user, config, true, page.signal);
        await vi.waitFor(() => expect(signals).toHaveLength(1));
        expect(scheduleStopper(char)).toBeNull();
        page.abort();
        await expect(turn).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('被新风格、第二天的那份取代，关了日程：不算停止过', async () => {
        const signals = hanging();
        const char = makeChar('superseded'), date = getScheduleDateKey(char);
        void requestDailySchedule(char, user, config, false);
        await vi.waitFor(() => expect(signals).toHaveLength(1));
        const styled = { ...char, scheduleStyle: 'mindful' as const };
        void requestDailySchedule(styled, user, config, false);
        await vi.waitFor(() => expect(signals).toHaveLength(2));
        expect(signals[0].aborted).toBe(true);
        expect(isScheduleStoppedToday(char)).toBe(false);

        const cloud = makeChar('superseded-cloud');
        putCloudGenJob(record(cloud.id, { date, force: false, homePrompt: false }, { subject: scheduleSubject(date, { scheduleStyle: 'mindful' }) }));
        vi.stubGlobal('fetch', okFetch());
        expect(await requestDailySchedule(cloud, user, config, false)).not.toBeNull();
        expect(getCloudGenJob(cloud.id, 'schedule')).toBeNull();
        expect(isScheduleStoppedToday(cloud)).toBe(false);
    });

    it('停止按角色当地的日子算', async () => {
        const char = makeChar('stop-timezone', { customTimezoneEnabled: true, customTimezone: 'Pacific/Kiritimati' });
        const date = getScheduleDateKey(char);
        putCloudGenJob(record(char.id, { date, force: false, homePrompt: false }));
        scheduleStopper(char)!();
        expect(isScheduleStoppedToday(char)).toBe(true);
        while (getScheduleDateKey(char) === date) vi.setSystemTime(Date.now() + 60 * 60_000);
        expect(isScheduleStoppedToday(char)).toBe(false);
    });
});

describe('失败退避', () => {
    it('本机失败后 30 分钟内不自动重试，手动重新生成不受限', async () => {
        const fetch = vi.fn().mockImplementation(async () => new Response('down', { status: 504 }));
        vi.stubGlobal('fetch', fetch);
        const char = makeChar('backoff-local');
        expect(await requestDailySchedule(char, user, config, false)).toBeNull();
        expect(fetch).toHaveBeenCalledTimes(1);
        await requestDailySchedule(char, user, config, false);
        expect(fetch).toHaveBeenCalledTimes(1);
        await expect(requestDailySchedule(char, user, config, true)).rejects.toMatchObject({ httpStatus: 504 });
        expect(fetch).toHaveBeenCalledTimes(2);
        vi.setSystemTime(Date.now() + SCHEDULE_RETRY_BACKOFF_MS + 1000);
        await requestDailySchedule(char, user, config, false);
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('云端失败（onFailed 或登记表里的 failed 记录）同样进退避，只管同一天', async () => {
        const char = makeChar('backoff-cloud');
        const date = getScheduleDateKey(char);
        await lander.onFailed!(record(char.id, { date, force: false, homePrompt: false }), { code: 'x', message: 'x' });
        expect(isScheduleRetryBackedOff(char.id, date)).toBe(true);
        expect(isScheduleRetryBackedOff(char.id, '2026-11-25')).toBe(false);

        // 刷新后内存没了，靠登记表那条 failed 撑住
        const other = makeChar('backoff-registry');
        putCloudGenJob(record(other.id, { date, force: false, homePrompt: false }, { status: 'failed', settledAt: Date.now() }));
        expect(isScheduleRetryBackedOff(other.id, date)).toBe(true);
        vi.setSystemTime(Date.now() + SCHEDULE_RETRY_BACKOFF_MS + 1000);
        expect(isScheduleRetryBackedOff(other.id, date)).toBe(false);
    });
});

describe('停止与作废时界面看到什么', () => {
    it('自动那份上传途中按停止：马上不算在生成', async () => {
        const char = makeChar('stop-uploading');
        let finish!: () => void;
        mocks.submit.mockImplementation((input: CloudGenSubmitInput) => new Promise((resolve) => {
            putCloudGenJob(record(char.id, input.context, { submittedAt: Date.now() }));
            finish = () => resolve({ route: 'cloud', jobId: `job-${char.id}` });
        }));
        const turn = requestDailySchedule(char, user, config, false);
        await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalled());
        const { signal } = mocks.submit.mock.calls[0][0] as CloudGenSubmitInput;
        signal!.addEventListener('abort', () => { void cancelCloudGenJob(`job-${char.id}`); }); // 提交口做的事
        scheduleStopper(char)!();
        await vi.waitFor(() => expect(isScheduleGeneratingFor(char)).toBe(false));
        expect(isScheduleStoppedToday(char)).toBe(true);
        finish();
        await turn;
    });

    it('手动重新生成等待期间日程被改过：不覆盖，并留下原因给面板显示', async () => {
        const char = makeChar('force-changed');
        await DB.saveCharacter(char);
        const old = existingSchedule(char);
        await DB.saveDailySchedule(old);
        const job = record(char.id, { date: old.date, force: true, base: scheduleRevision(await getDailyScheduleForChar(char)), homePrompt: false });
        await DB.saveDailySchedule({ ...old, slots: [{ startTime: '08:00', activity: '改过' }] });
        expect(await land(reply(PAYLOAD), job)).toEqual({ failed: { code: 'schedule-changed', message: expect.stringContaining('等待期间日程已被修改') } });
        expect((await getDailyScheduleForChar(char))?.slots[0].activity).toBe('改过');
    });
});
