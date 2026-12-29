// utils/dateSessionHistory.test.ts
// 见面（DateApp）会话历史的窗口逻辑。
import { describe, it, expect } from 'vitest';

import { trimHistoryThrough } from './dateSessionHistory';

const msg = (id: number, source: string) => ({ id, metadata: { source } } as any);

// ── 重掷时的历史裁剪 ──
// 见面里重掷最后一条 AI 回复时，传给提示词的历史是「全来源」的最近窗口，而被重掷的那轮
// user 消息是从 date 子集里挑的。要是这中间用户还在普通聊天里发过消息，全来源历史的尾巴
// 就不是那条 date user 了：buildDateHistory 固定砍掉最后一条（本该砍掉待重发的 user），
// 结果砍掉了那条聊天消息，而 date user 又被 buildSessionPayload 追加了一次——聊天消息丢了，
// date 回合重复了。裁到目标那条为止，两个毛病一起没。
describe('trimHistoryThrough', () => {
  it('目标之后还有别处来源的新消息 → 裁掉（回归：丢聊天消息 + 重复 date 回合）', () => {
    const msgs = [msg(1, 'date'), msg(2, 'date'), msg(3, 'chat'), msg(4, 'chat')];
    expect(trimHistoryThrough(msgs, 2).map((m) => m.id)).toEqual([1, 2]);
  });

  it('目标就是最后一条 → 原样返回', () => {
    const msgs = [msg(1, 'date'), msg(2, 'date')];
    expect(trimHistoryThrough(msgs, 2).map((m) => m.id)).toEqual([1, 2]);
  });

  it('目标不在列表里 → 原样返回，不把历史裁没', () => {
    const msgs = [msg(1, 'date'), msg(2, 'date')];
    expect(trimHistoryThrough(msgs, 99).map((m) => m.id)).toEqual([1, 2]);
  });

  it('空历史不炸', () => {
    expect(trimHistoryThrough([], 1)).toEqual([]);
  });
});
