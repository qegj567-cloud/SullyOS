import { describe, expect, it } from 'vitest';
import { createUsageTimer, isUsageReminderEnabled, setUsageReminderEnabled, USAGE_REMINDER_KEY } from './usageReminder';

const MIN = 60 * 1000;

/** 每分钟检查一次，模拟页面一直开着；返回期间触发了几次。 */
function makeClock() {
    let t = 1_000_000;
    const timer = createUsageTimer(() => t);
    const runMinutes = (minutes: number, enabled = true) => {
        let fired = 0;
        for (let i = 0; i < minutes; i++) { t += MIN; if (timer.check(enabled)) fired++; }
        return fired;
    };
    const away = (minutes: number) => { timer.setVisible(false); t += minutes * MIN; timer.setVisible(true); };
    timer.setVisible(true);
    return { timer, runMinutes, away, advance: (ms: number) => { t += ms; } };
}

describe('连续使用提醒 · 计时', () => {
    it('累计满 2 小时触发一次，之后重新累计，再满 2 小时再触发', () => {
        const c = makeClock();
        expect(c.runMinutes(119)).toBe(0);
        expect(c.runMinutes(1)).toBe(1);
        expect(c.runMinutes(119)).toBe(0);
        expect(c.runMinutes(1)).toBe(1);
    });

    it('离开满 15 分钟算休息过，累计清零', () => {
        const c = makeClock();
        c.runMinutes(110);
        c.away(15);
        expect(c.runMinutes(110)).toBe(0);
        expect(c.runMinutes(10)).toBe(1);
    });

    it('短暂离开不清零，离开的时间也不计入', () => {
        const c = makeClock();
        c.runMinutes(110);
        c.away(14);
        expect(c.runMinutes(9)).toBe(0);
        expect(c.runMinutes(1)).toBe(1);
    });

    it('按真实时间差累计：定时器被降频时少几次 tick 也照样到点', () => {
        const c = makeClock();
        // 每 10 分钟才醒一次
        let fired = 0;
        for (let i = 0; i < 12; i++) { c.advance(10 * MIN); if (c.timer.check(true)) fired++; }
        expect(fired).toBe(1);
    });

    it('可见状态下两次检查隔了 15 分钟以上，说明页面被冻结过，按休息处理', () => {
        const c = makeClock();
        c.runMinutes(110);
        c.advance(30 * MIN);
        expect(c.timer.check(true)).toBe(false);
        expect(c.runMinutes(110)).toBe(0);
    });

    it('开关关闭时不触发，也不累计', () => {
        const c = makeClock();
        expect(c.runMinutes(300, false)).toBe(0);
        expect(c.runMinutes(119)).toBe(0);
        expect(c.runMinutes(1)).toBe(1);
    });
});

describe('连续使用提醒 · 开关', () => {
    it('默认开启，关掉后存 off，再打开就删掉这个键', () => {
        localStorage.removeItem(USAGE_REMINDER_KEY);
        expect(isUsageReminderEnabled()).toBe(true);
        setUsageReminderEnabled(false);
        expect(localStorage.getItem(USAGE_REMINDER_KEY)).toBe('off');
        expect(isUsageReminderEnabled()).toBe(false);
        setUsageReminderEnabled(true);
        expect(localStorage.getItem(USAGE_REMINDER_KEY)).toBeNull();
        expect(isUsageReminderEnabled()).toBe(true);
    });

    it('是按用户空间保存的普通设置：进多用户备份、随迁入独立用户带走', async () => {
        const { isSharedSpaceKey } = await import('./userSpaces');
        const { privateLocalExcluded } = await import('./userSpaceBackup');
        const { canMigrateLocalKey } = await import('./independentUserRemap');
        expect(isSharedSpaceKey(USAGE_REMINDER_KEY)).toBe(false);
        expect(privateLocalExcluded(USAGE_REMINDER_KEY)).toBe(false);
        expect(canMigrateLocalKey(USAGE_REMINDER_KEY)).toBe(true);
    });
});
