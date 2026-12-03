import { describe, expect, it } from 'vitest';
import {
  AWAY_SEGMENT_MARK,
  awayQuietHoursEndAt,
  decideAwayTaskAction,
  deferAwaySlotsPastQuietHours,
  findAwayGapStart,
  getLastAwayAnchorAt,
  planAwaySlots,
  readAwayQuietHours,
  splitAwaySegments,
} from './awayMessageCore';

const MIN = 60_000;
const NOW = 1_800_000_000_000;
const DELAY = 90 * MIN;

describe('findAwayGapStart（本地版这次上线补不补）', () => {
  it('对方超过等待时长没开口 → 返回最后那次开口的时刻', () => {
    const msgs = [
      { role: 'user', timestamp: NOW - 120 * MIN },
      { role: 'assistant', timestamp: NOW - 119 * MIN },
    ];
    expect(findAwayGapStart(msgs, DELAY, NOW)).toBe(NOW - 120 * MIN);
  });

  it('还没到等待时长 → 不补', () => {
    expect(findAwayGapStart([{ role: 'user', timestamp: NOW - 30 * MIN }], DELAY, NOW)).toBeNull();
  });

  it('一次离开只补一次：最后开口之后已经有补过的消息 → 不再补', () => {
    const msgs = [
      { role: 'user', timestamp: NOW - 300 * MIN },
      { role: 'assistant', timestamp: NOW - 200 * MIN, metadata: { awayMessage: true } },
    ];
    expect(findAwayGapStart(msgs, DELAY, NOW)).toBeNull();
  });

  it('对方开口后重新计时：上一段补过的不影响这一段', () => {
    const msgs = [
      { role: 'assistant', timestamp: NOW - 400 * MIN, metadata: { awayMessage: true } },
      { role: 'user', timestamp: NOW - 200 * MIN },
    ];
    expect(findAwayGapStart(msgs, DELAY, NOW)).toBe(NOW - 200 * MIN);
  });

  it('隐藏提示不算对方开口；从没开过口 → 不补', () => {
    expect(findAwayGapStart([{ role: 'user', timestamp: NOW - 500 * MIN, metadata: { proactiveHint: true } }], DELAY, NOW)).toBeNull();
  });

  it('用户删掉推进词只留角色见面正文、且见面刚发生不久 → 按见面时刻算，不误触发', () => {
    const msgs = [
      { role: 'user', timestamp: NOW - 360 * MIN },
      { role: 'assistant', timestamp: NOW - 7 * MIN, metadata: { source: 'date' } },
    ];
    expect(findAwayGapStart(msgs, DELAY, NOW)).toBeNull();
  });

  it('线下见面或通话记录超过等待时长 → 从最后一条在场记录起算，不摸回更早的线上发言', () => {
    const dateMsgs = [
      { role: 'user', timestamp: NOW - 500 * MIN },
      { role: 'assistant', timestamp: NOW - 120 * MIN, metadata: { source: 'date' } },
    ];
    expect(findAwayGapStart(dateMsgs, DELAY, NOW)).toBe(NOW - 120 * MIN);

    const callMsgs = [
      { role: 'user', timestamp: NOW - 500 * MIN },
      { role: 'assistant', timestamp: NOW - 130 * MIN, metadata: { source: 'call' } },
      { role: 'system', timestamp: NOW - 110 * MIN, metadata: { source: 'call-end-popup' } },
    ];
    expect(findAwayGapStart(callMsgs, DELAY, NOW)).toBe(NOW - 110 * MIN);
  });

  it('线上单方面消息（见面离开提醒、手机卡片等）不重置离开计时', () => {
    const msgs = [
      { role: 'user', timestamp: NOW - 120 * MIN },
      { role: 'assistant', timestamp: NOW - 10 * MIN, metadata: { dateLeaveReminder: true } },
      { role: 'assistant', timestamp: NOW - 5 * MIN, metadata: { source: 'phone' } },
    ];
    expect(findAwayGapStart(msgs, DELAY, NOW)).toBe(NOW - 120 * MIN);
    expect(getLastAwayAnchorAt(msgs)).toBe(NOW - 120 * MIN);
    expect(getLastAwayAnchorAt([
      ...msgs,
      { role: 'assistant', timestamp: NOW - 2 * MIN, metadata: { source: 'date' } },
    ])).toBe(NOW - 2 * MIN);
  });
});

describe('planAwaySlots', () => {
  it('离开不到两个等待时长 → 一次，落在等待时长刚满的时候', () => {
    expect(planAwaySlots(NOW - 100 * MIN, DELAY, NOW)).toEqual([NOW - 10 * MIN]);
  });

  it('离开很久 → 最多三次，按时间先后、都在现在之前', () => {
    const slots = planAwaySlots(NOW - 24 * 60 * MIN, DELAY, NOW);
    expect(slots).toHaveLength(3);
    expect(slots[0]).toBe(NOW - 24 * 60 * MIN + DELAY);
    expect(slots[1]).toBeGreaterThan(slots[0]);
    expect(slots[2]).toBeGreaterThan(slots[1]);
    expect(slots[2]).toBeLessThan(NOW);
  });
});

describe('splitAwaySegments', () => {
  it('按标记切开、去空段', () => {
    expect(splitAwaySegments(`在干嘛\n${AWAY_SEGMENT_MARK}\n\n${AWAY_SEGMENT_MARK}\n人呢`, 3)).toEqual(['在干嘛', '人呢']);
  });

  it('多出来的并进最后一段，不丢内容', () => {
    expect(splitAwaySegments(`a${AWAY_SEGMENT_MARK}b${AWAY_SEGMENT_MARK}c`, 2)).toEqual(['a', 'b\nc']);
  });
});

describe('decideAwayTaskAction（云端版每轮发不发请求）', () => {
  it('没有任务 → 新建', () => {
    expect(decideAwayTaskAction(null, NOW + DELAY, NOW)).toBe('create');
  });

  it('排期离目标不到 10 分钟 → 不发请求，差的由 worker 推迟兜住', () => {
    expect(decideAwayTaskAction(NOW + DELAY - 5 * MIN, NOW + DELAY, NOW)).toBe('keep');
  });

  it('排早了 → 原地改期', () => {
    expect(decideAwayTaskAction(NOW + 30 * MIN, NOW + DELAY, NOW)).toBe('renew');
  });

  it('排期已经过了（可能发过，也可能被 worker 推迟着）→ 去改期，远端没了再新建', () => {
    expect(decideAwayTaskAction(NOW - MIN, NOW + DELAY, NOW)).toBe('renew');
  });
});

describe('勿扰时段（按用户时区）', () => {
  const TZ = { userTzId: 'Asia/Shanghai', charTzId: 'Asia/Shanghai' };
  const at = (iso: string) => Date.parse(iso);
  const night = { start: 23 * 60, end: 7 * 60 };

  it('跨零点的时段：23:30 推到次日 07:00，07:00 整与 22:59 不在里面', () => {
    expect(awayQuietHoursEndAt(at('2026-07-25T15:30:20Z'), night, TZ)).toBe(at('2026-07-25T23:00:00Z'));
    expect(awayQuietHoursEndAt(at('2026-07-25T18:00:00Z'), night, TZ)).toBe(at('2026-07-25T23:00:00Z'));
    expect(awayQuietHoursEndAt(at('2026-07-25T23:00:00Z'), night, TZ)).toBeNull();
    expect(awayQuietHoursEndAt(at('2026-07-25T14:59:00Z'), night, TZ)).toBeNull();
  });

  it('不跨零点的时段同样生效；没设、首尾相同或不合法都当没设', () => {
    expect(awayQuietHoursEndAt(at('2026-07-25T05:10:00Z'), { start: 13 * 60, end: 14 * 60 }, TZ)).toBe(at('2026-07-25T06:00:00Z'));
    expect(awayQuietHoursEndAt(at('2026-07-25T15:30:00Z'), null, TZ)).toBeNull();
    expect(readAwayQuietHours({ start: 600, end: 600 })).toBeNull();
    expect(readAwayQuietHours({ start: 1440, end: 60 })).toBeNull();
    expect(readAwayQuietHours(undefined)).toBeNull();
    expect(readAwayQuietHours(night)).toEqual(night);
  });

  it('选了角色时区就按角色的钟算：上海 23:30 是东京 00:30，东京勿扰 00:00–08:00 推到东京 08:00', () => {
    const clocks = { userTzId: 'Asia/Shanghai', charTzId: 'Asia/Tokyo' };
    const ms = at('2026-07-25T15:30:00Z');
    const tokyoNight = { start: 0, end: 8 * 60 };
    expect(awayQuietHoursEndAt(ms, { ...tokyoNight, zone: 'char' }, clocks)).toBe(at('2026-07-25T23:00:00Z'));
    // 同一个时段按用户的钟：上海 23:30 不在 00:00–08:00 里
    expect(awayQuietHoursEndAt(ms, tokyoNight, clocks)).toBeNull();
    expect(readAwayQuietHours({ start: 0, end: 480, zone: 'char' })).toEqual({ start: 0, end: 480, zone: 'char' });
    expect(readAwayQuietHours({ start: 0, end: 480, zone: 'bogus' })).toEqual({ start: 0, end: 480 });
  });

  it('本地补发：落在勿扰里的时刻挪到结束、重合的并成一次；勿扰还没结束就先不补', () => {
    const slots = [at('2026-07-25T15:30:00Z'), at('2026-07-25T18:00:00Z'), at('2026-07-26T01:00:00Z')];
    expect(deferAwaySlotsPastQuietHours(slots, night, TZ, at('2026-07-26T02:00:00Z')))
      .toEqual([at('2026-07-25T23:00:00Z'), at('2026-07-26T01:00:00Z')]);
    expect(deferAwaySlotsPastQuietHours(slots.slice(0, 1), night, TZ, at('2026-07-25T20:00:00Z'))).toEqual([]);
    expect(deferAwaySlotsPastQuietHours(slots, null, TZ, at('2026-07-26T02:00:00Z'))).toEqual(slots);
  });
});
