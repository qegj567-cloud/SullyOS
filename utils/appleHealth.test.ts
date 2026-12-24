import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile } from '../types';

const ios = vi.hoisted(() => ({ on: true }));
const native = vi.hoisted(() => ({ readDay: vi.fn(), requestAccess: vi.fn() }));
vi.mock('./iosPackage', () => ({ get IS_IOS_PACKAGE() { return ios.on; }, get IS_PACKAGED_APP() { return ios.on; }, packageHas: () => !ios.on }));
vi.mock('@capacitor/core', async (original) => {
    const actual = await original<typeof import('@capacitor/core')>();
    return { ...actual, registerPlugin: (name: string) => name === 'AppleHealth' ? native : actual.registerPlugin(name) };
});

import { ChatPrompts } from './chatPrompts';
import { DB } from './db';
import {
    APPLE_HEALTH_KEY, PROMPT_READ_TIMEOUT_MS, appleHealthUsage, buildAppleHealthInjection, formatAppleHealthSection,
    readAppleHealthSettings, summarizeSleep, toAppleHealthDay, writeAppleHealthSettings, type AppleHealthRawDay,
} from './appleHealth';
import { privateLocalExcluded } from './userSpaceBackup';

const at = (text: string) => new Date(`${text}:00`).getTime();
const seg = (kind: 'asleep' | 'inBed', start: string, end: string) => ({ kind, start: at(start), end: at(end) });
const mkChar = (over: Partial<CharacterProfile> = {}) => ({ id: 'c1', name: '阿一', lifeRecordEnabled: true, ...over }) as CharacterProfile;
const allOn = { connected: true, shareWithCharacters: true, shareInCloud: true };

const RAW: AppleHealthRawDay = {
    steps: 4321.4, activeKcal: 230.2,
    workouts: [{ name: '跑步', start: at('2026-12-22T08:00'), end: at('2026-12-22T08:32'), minutes: 32, kcal: 210 }],
    sleep: [seg('asleep', '2026-12-21T23:40', '2026-12-22T07:00')],
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
    ios.on = true;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.setSystemTime(new Date('2026-12-22T14:05:00'));
    localStorage.removeItem(APPLE_HEALTH_KEY);
    // 断开连接会清掉内存里那份，上一条用例读到的不带进来
    writeAppleHealthSettings({ connected: false, shareWithCharacters: false, shareInCloud: false });
    native.readDay.mockReset().mockResolvedValue(RAW);
    vi.spyOn(DB, 'getLifeRecordSettings').mockResolvedValue({ id: 'main' });
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('睡眠：合并区间、归到醒来那天', () => {
    it('手表和手机重叠的部分只算一次，中途醒来的不算', () => {
        const sleep = summarizeSleep([
            seg('asleep', '2026-12-21T23:30', '2026-12-22T03:00'),
            seg('asleep', '2026-12-22T02:00', '2026-12-22T04:00'),
            seg('asleep', '2026-12-22T04:30', '2026-12-22T07:30'),
            seg('inBed', '2026-12-21T22:00', '2026-12-22T08:30'),
        ], '2026-12-22')!;
        expect(sleep).toMatchObject({ minutes: 4.5 * 60 + 3 * 60, otherMinutes: 0, inBedOnly: false, start: at('2026-12-21T23:30'), end: at('2026-12-22T07:30') });
    });

    it('跨零点的一觉只属于醒来那天，零点附近醒了一会儿也不拆开', () => {
        const night = [seg('asleep', '2026-12-21T22:00', '2026-12-21T23:50'), seg('asleep', '2026-12-22T00:30', '2026-12-22T06:30')];
        expect(summarizeSleep(night, '2026-12-21')).toBeNull();
        expect(summarizeSleep(night, '2026-12-22')).toMatchObject({ minutes: 110 + 360, start: at('2026-12-21T22:00') });
    });

    it('午睡单列，不改夜间那一觉的起止', () => {
        expect(summarizeSleep([
            seg('asleep', '2026-12-22T00:00', '2026-12-22T07:00'), seg('asleep', '2026-12-22T13:00', '2026-12-22T13:40'),
        ], '2026-12-22')).toMatchObject({ minutes: 420, otherMinutes: 40, end: at('2026-12-22T07:00') });
    });

    it('只有卧床时间时标明', () => {
        expect(summarizeSleep([seg('inBed', '2026-12-21T23:00', '2026-12-22T07:00')], '2026-12-22')).toMatchObject({ minutes: 480, inBedOnly: true });
        expect(summarizeSleep([], '2026-12-22')).toBeNull();
    });
});

describe('一天的数据', () => {
    it('没有样本是 null，不当成 0', () => {
        expect(toAppleHealthDay({}, '2026-12-22', 0)).toMatchObject({ steps: null, activeKcal: null, workouts: [], sleep: null });
    });
    it('两个来源记的同一次锻炼只留一份，同名的两次都留', () => {
        const run = (start: string, end: string, minutes: number) => ({ name: '跑步', start: at(start), end: at(end), minutes });
        const day = toAppleHealthDay({ workouts: [
            run('2026-12-22T08:00', '2026-12-22T08:30', 30), run('2026-12-22T08:01', '2026-12-22T08:33', 32), run('2026-12-22T18:00', '2026-12-22T18:20', 20),
        ] }, '2026-12-22', 0);
        expect(day.workouts.map(w => w.minutes)).toEqual([32, 20]);
    });
});

describe('摘要', () => {
    const day = toAppleHealthDay(RAW, '2026-12-22', at('2026-12-22T14:05'));
    const base = { sleep: true, activity: true, absolute: false, withClock: true };

    it('本地聊天写昨晚和今天，注明来源和读取时间', () => {
        const text = formatAppleHealthSection(day, '小明', base);
        expect(text).toContain('昨晚到今天睡了7小时20分（23:40～07:00）');
        expect(text).toContain('今天到目前为止走了4321步，活动消耗230千卡，体能训练有跑步32分钟（210千卡）');
        expect(text).toMatch(/Apple 健康，读取于 12月22日 14:05/);
    });
    it('主动消息模板只写绝对日期', () => {
        const text = formatAppleHealthSection(day, '小明', { ...base, absolute: true });
        expect(text).toContain('12月22日醒来的这一觉睡了7小时20分');
        expect(text).toContain('12月22日截至读取时走了4321步');
        expect(text).not.toMatch(/昨晚|到目前为止/);
    });
    it('角色关了时间感知时不写钟点', () => {
        expect(formatAppleHealthSection(day, '小明', { ...base, withClock: false })).not.toMatch(/\d{2}:\d{2}/);
    });
    it('没有可写的整段不出现', () => {
        expect(formatAppleHealthSection(toAppleHealthDay({}, '2026-12-22', 0), '小明', base)).toBe('');
        expect(formatAppleHealthSection(toAppleHealthDay({ steps: 10 }, '2026-12-22', 0), '小明', { ...base, activity: false })).toBe('');
    });
});

describe('开关', () => {
    const local = { forFirePack: false, toCloud: false };
    const cloud = { forFirePack: true, toCloud: true };

    it('默认全关，没同意不读也不带', async () => {
        expect(readAppleHealthSettings()).toEqual({ connected: false, shareWithCharacters: false, shareInCloud: false });
        writeAppleHealthSettings({ connected: true, shareWithCharacters: false, shareInCloud: true });
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toBe('');
        expect(await buildAppleHealthInjection(mkChar(), '小明', cloud)).toBe('');
        expect(native.readDay).not.toHaveBeenCalled();
    });

    it('关掉云端开关后，交给 Worker 的不带，本机的照常带', async () => {
        writeAppleHealthSettings({ ...allOn, shareInCloud: false });
        expect(await buildAppleHealthInjection(mkChar(), '小明', cloud)).toBe('');
        expect(await buildAppleHealthInjection(mkChar(), '小明', { forFirePack: false, toCloud: true })).toBe('');
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toContain('4321步');
        expect(await buildAppleHealthInjection(mkChar(), '小明', { forFirePack: true, toCloud: false })).toContain('12月22日截至读取时');
    });

    it('跟着生活记录总开关、锻炼和睡眠分项、全局隐藏', async () => {
        writeAppleHealthSettings(allOn);
        expect(await buildAppleHealthInjection(mkChar({ lifeRecordEnabled: false }), '小明', local)).toBe('');
        const noSleep = await buildAppleHealthInjection(mkChar({ lifeRecordSleepEnabled: false }), '小明', local);
        expect(noSleep).toContain('4321步');
        expect(noSleep).not.toContain('睡了');
        vi.mocked(DB.getLifeRecordSettings).mockResolvedValue({ id: 'main', hiddenModules: ['exercise'] });
        const hidden = await buildAppleHealthInjection(mkChar(), '小明', local);
        expect(hidden).toContain('睡了');
        expect(hidden).not.toContain('4321步');
        vi.mocked(DB.getLifeRecordSettings).mockResolvedValue({ id: 'main', hiddenModules: ['exercise', 'sleep'] });
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toBe('');
        vi.mocked(DB.getLifeRecordSettings).mockRejectedValue(new Error('读不了'));
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toBe('');
    });

    it('不是 iOS 安装包时，存着已开启的开关也不生效', async () => {
        writeAppleHealthSettings(allOn);
        ios.on = false;
        expect(readAppleHealthSettings().connected).toBe(false);
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toBe('');
        expect(native.readDay).not.toHaveBeenCalled();
    });

    it('开关不进备份，恢复到别的设备要重新同意；统计只报四种固定值', () => {
        expect(privateLocalExcluded(APPLE_HEALTH_KEY)).toBe(true);
        const seen = [appleHealthUsage()];
        for (const patch of [{ shareWithCharacters: false, shareInCloud: false }, { shareInCloud: false }, {}]) {
            writeAppleHealthSettings({ ...allOn, ...patch });
            seen.push(appleHealthUsage());
        }
        expect(seen).toEqual(['健康未连接', '健康仅显示', '健康发给角色', '健康发给角色含云端']);
    });
});

describe('读取失败不影响发消息', () => {
    const local = { forFirePack: false, toCloud: false };
    const cloud = { forFirePack: true, toCloud: true };
    beforeEach(() => writeAppleHealthSettings(allOn));

    it('一分钟内复用，过后重新读取', async () => {
        await buildAppleHealthInjection(mkChar(), '小明', local);
        await buildAppleHealthInjection(mkChar(), '小明', cloud);
        expect(native.readDay).toHaveBeenCalledTimes(1);
        vi.setSystemTime(Date.now() + 61_000);
        await buildAppleHealthInjection(mkChar(), '小明', local);
        expect(native.readDay).toHaveBeenCalledTimes(2);
    });

    it('锁屏读不到时：本地不带，打包用最近一次读到的并保留它的读取时间；日志不含数值', async () => {
        await buildAppleHealthInjection(mkChar(), '小明', local);
        vi.setSystemTime(new Date('2026-12-23T01:00:00'));
        const locked = Object.assign(new Error('无法读取 Apple 健康数据'), { code: 'locked' });
        native.readDay.mockRejectedValue(locked);
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toBe('');
        const packed = await buildAppleHealthInjection(mkChar(), '小明', cloud);
        expect(packed).toContain('读取于 12月22日 14:05');
        expect(warn.mock.calls.every(args => args.includes(locked))).toBe(true);
        expect(JSON.stringify(warn.mock.calls)).not.toMatch(/4321|230|7小时/);
    });

    it('一直不回时等满两秒就放行，下一轮不再等，隔半分钟重新读', async () => {
        native.readDay.mockReturnValue(new Promise(() => {}));
        const first = buildAppleHealthInjection(mkChar(), '小明', local);
        await vi.advanceTimersByTimeAsync(PROMPT_READ_TIMEOUT_MS);
        expect(await first).toBe('');
        const second = buildAppleHealthInjection(mkChar(), '小明', local);
        await vi.advanceTimersByTimeAsync(0);
        expect(await second).toBe('');
        expect(native.readDay).toHaveBeenCalledTimes(1);
        native.readDay.mockResolvedValue(RAW);
        vi.setSystemTime(Date.now() + 31_000);
        expect(await buildAppleHealthInjection(mkChar(), '小明', local)).toContain('4321步');
    });
});

describe('接进系统提示词', () => {
    // 组装过程要读库，定时器留真的，只固定日期
    beforeEach(() => {
        vi.useRealTimers();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-22T14:05:00'));
    });
    const build = async (options: object) => ChatPrompts.buildSystemPromptParts(
        mkChar({ timeAwarenessEnabled: true }), { name: '小明' } as any, [], [], [], [],
        undefined, undefined, undefined, undefined, undefined, undefined, options as any,
    );
    it('放在易变段，不进稳定前缀；上云的三条路只认云端开关', async () => {
        writeAppleHealthSettings({ ...allOn, shareInCloud: false });
        const parts = await build({ scene: 'chat.private' });
        expect(parts.volatileState).toContain('Apple 健康数据');
        expect(parts.stable).not.toContain('Apple 健康');
        expect((await build({ scene: 'chat.private', timelyByWorker: true })).volatileState).not.toContain('Apple 健康');
        expect((await build({ forFirePack: true, firePackForCloud: true })).volatileState).not.toContain('Apple 健康');
        expect((await build({ forFirePack: true })).volatileState).toContain('Apple 健康数据');
        writeAppleHealthSettings(allOn);
        expect((await build({ forFirePack: true, firePackForCloud: true })).volatileState).toContain('12月22日醒来的这一觉');
    });
});
