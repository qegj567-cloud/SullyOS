import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SELF_HARM_BACKOFF_KEY, decideSelfHarmNotice, isSelfHarmQuiet, nextSelfHarmBackoff, type SelfHarmBackoff } from './selfHarmNoticePolicy';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const T0 = 1_800_000_000_000;
const fresh: SelfHarmBackoff = { count: 0, quietUntil: 0 };
const run = { cardSeen: false, cardClosed: false, hintSeen: false };

describe('美国区的退避', () => {
    it('第 1～12 次关闭之后的静默时长', () => {
        let state = fresh;
        let now = T0;
        const minutes = Array.from({ length: 12 }, () => {
            state = nextSelfHarmBackoff(state, now, now);
            const quiet = (state.quietUntil - now) / MIN;
            now = state.quietUntil;
            return quiet;
        });
        expect(minutes).toEqual([0, 0, 1, 3, 5, 10, 15, 30, 60, 120, 120, 120]);
    });

    it('静默从点关闭那一刻起算，到点即可再弹', () => {
        const state = nextSelfHarmBackoff({ count: 3, quietUntil: T0 }, T0, T0 + 20 * MIN);
        expect(state).toEqual({ count: 4, quietUntil: T0 + 23 * MIN });
        expect(isSelfHarmQuiet(state, T0 + 22 * MIN)).toBe(true);
        expect(isSelfHarmQuiet(state, T0 + 23 * MIN)).toBe(false);
    });

    it('连续 7 天没有弹出过就清零，差一点不清', () => {
        // 第 10 次在 T0 关闭，静默 120 分钟
        const tenth = { count: 10, quietUntil: T0 + 120 * MIN };
        const before = T0 + 7 * DAY - 1;
        const after = T0 + 7 * DAY;
        expect(nextSelfHarmBackoff(tenth, before, before).quietUntil - before).toBe(120 * MIN);
        expect(nextSelfHarmBackoff(tenth, after, after)).toEqual({ count: 1, quietUntil: after });
        // 7 天内弹出、挂到 7 天之后才关，次数接着算
        expect(nextSelfHarmBackoff({ count: 4, quietUntil: T0 + 3 * MIN }, before, before + DAY).count).toBe(5);
    });

    it('系统时钟往回调之后不会一直静默', () => {
        expect(isSelfHarmQuiet({ count: 5, quietUntil: T0 + 30 * DAY }, T0)).toBe(false);
    });
});

describe('命中之后显示什么', () => {
    const base = { showing: null, run, us: true, quiet: false } as const;

    it('美国区看静默期，不看这次运行里关没关过', () => {
        expect(decideSelfHarmNotice('intent', base)).toBe('card');
        expect(decideSelfHarmNotice('intent', { ...base, quiet: true })).toBeNull();
        expect(decideSelfHarmNotice('intent', { ...base, run: { ...run, cardSeen: true, cardClosed: true } })).toBe('card');
    });

    it('其他地区关一次，这次运行里不再弹；不看退避记录', () => {
        expect(decideSelfHarmNotice('intent', { ...base, us: false, quiet: true })).toBe('card');
        expect(decideSelfHarmNotice('intent', { ...base, us: false, run: { ...run, cardSeen: true, cardClosed: true } })).toBeNull();
    });

    it('卡片挂着时再命中维持现状', () => {
        expect(decideSelfHarmNotice('intent', { ...base, showing: 'card' })).toBeNull();
        expect(decideSelfHarmNotice('distress', { ...base, showing: 'card' })).toBeNull();
    });

    it('美国区没有轻提示，倾诉绝望也直接出完整卡片，同样受静默期约束', () => {
        expect(decideSelfHarmNotice('distress', { ...base, run: { ...run, hintSeen: true, cardSeen: true } })).toBe('card');
        expect(decideSelfHarmNotice('distress', { ...base, quiet: true })).toBeNull();
    });

    it('其他地区的轻提示每次运行最多一次，出现过完整卡片就不再出', () => {
        const us = false;
        expect(decideSelfHarmNotice('distress', { ...base, us })).toBe('hint');
        expect(decideSelfHarmNotice('distress', { ...base, us, run: { ...run, hintSeen: true } })).toBeNull();
        expect(decideSelfHarmNotice('distress', { ...base, us, run: { ...run, cardSeen: true } })).toBeNull();
        expect(decideSelfHarmNotice('intent', { ...base, us, showing: 'hint', run: { ...run, hintSeen: true } })).toBe('card');
    });
});

describe('退避记录的存取', () => {
    const cell = new Map<string, string>();
    beforeEach(() => {
        cell.clear();
        vi.resetModules();
        vi.stubGlobal('localStorage', { getItem: (key: string) => cell.get(key) ?? null, setItem: (key: string, value: string) => { cell.set(key, value); } });
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

    it('重开应用后还在，只存次数和截止时间', async () => {
        const first = await import('./selfHarmNoticePolicy');
        first.saveSelfHarmBackoff({ count: 5, quietUntil: T0 });
        expect(JSON.parse(cell.get(SELF_HARM_BACKOFF_KEY)!)).toEqual({ count: 5, quietUntil: T0 });
        vi.resetModules();
        const second = await import('./selfHarmNoticePolicy');
        expect(second.loadSelfHarmBackoff()).toEqual({ count: 5, quietUntil: T0 });
    });

    it('写不进去时本次运行照样退避，原因进日志', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const denied = new Error('quota');
        vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw denied; } });
        const policy = await import('./selfHarmNoticePolicy');
        policy.saveSelfHarmBackoff({ count: 3, quietUntil: T0 });
        expect(policy.loadSelfHarmBackoff()).toEqual({ count: 3, quietUntil: T0 });
        expect(warn).toHaveBeenCalledWith(expect.any(String), denied);
    });

    it('记录损坏时按没有记录处理，原因进日志', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        cell.set(SELF_HARM_BACKOFF_KEY, '{oops');
        const policy = await import('./selfHarmNoticePolicy');
        expect(policy.loadSelfHarmBackoff()).toEqual({ count: 0, quietUntil: 0 });
        expect(warn).toHaveBeenCalledOnce();
    });
});
