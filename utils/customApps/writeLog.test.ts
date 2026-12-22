import { describe, expect, it } from 'vitest';
import { describeWriteRecord, formatWriteTime, showWriteLog, WRITE_UNDO_LOSSES } from './writeLog';
import { WRITE_TARGET_RULES } from './writeTargets';
import type { CustomAppWritePurpose, CustomAppWriteRecord, CustomAppWriteTarget } from './types';

describe('写入记录的时间', () => {
  const now = new Date(2026, 11, 10, 20, 0).getTime();
  it('今天、昨天、今年、往年分开写', () => {
    expect(formatWriteTime(new Date(2026, 11, 10, 9, 5).getTime(), now)).toBe('今天 09:05');
    expect(formatWriteTime(new Date(2026, 11, 9, 23, 59).getTime(), now)).toBe('昨天 23:59');
    expect(formatWriteTime(new Date(2026, 2, 1, 8, 0).getTime(), now)).toBe('3月1日 08:00');
    expect(formatWriteTime(new Date(2025, 11, 31, 8, 0).getTime(), now)).toBe('2025年12月31日 08:00');
  });
  it('跨年的昨天也算昨天', () => {
    expect(formatWriteTime(new Date(2025, 11, 31, 22, 0).getTime(), new Date(2026, 0, 1, 1, 0).getTime())).toBe('昨天 22:00');
  });
});

describe('撤销时收不回的部分', () => {
  it('每个已经开放的目标都登记了一句，确认框里不会漏写', () => {
    for (const target of Object.keys(WRITE_TARGET_RULES) as CustomAppWriteTarget[]) expect(WRITE_UNDO_LOSSES[target]).toBeTruthy();
  });
});

describe('记录上「写到哪、以谁的名义」', () => {
  const base: CustomAppWriteRecord = {
    id: 'w1', appId: 'demo', appName: '写字板', purposeId: 'note', purposeLabel: '角色留言', target: 'chat.text',
    trigger: 'user', asked: true, createdAt: 0, content: '在吗', characterId: 'c1', effects: [],
  };
  const current: CustomAppWritePurpose[] = [{ id: 'note', label: '角色留言', target: 'chat.text', as: 'user', trigger: 'user' }];

  it('用记录里存的身份，不看当前包；包更新后入口没了也照样显示', () => {
    const record = { ...base, as: 'character' as const };
    expect(describeWriteRecord(record, current, '角色甲')).toBe('在与「角色甲」的私聊中，以「角色甲」的名义发送一条消息');
    expect(describeWriteRecord(record, [], '角色甲')).toBe('在与「角色甲」的私聊中，以「角色甲」的名义发送一条消息');
  });

  it('早先没存身份的私聊记录退回当前包里的同名入口，入口没了就不显示', () => {
    expect(describeWriteRecord(base, current, '角色甲')).toBe('在与「角色甲」的私聊中，以你的名义发送一条消息');
    expect(describeWriteRecord(base, [], '角色甲')).toBe('');
  });

  it('私聊之外的目标不分身份，不依赖当前包', () => {
    expect(describeWriteRecord({ ...base, target: 'memory.daily' }, [], '角色甲')).toBe('在「角色甲」的日度记忆中追加一条');
    expect(describeWriteRecord({ ...base, target: 'bank.transaction', characterId: undefined }, [], '')).toBe('在银行中记录一笔收支');
  });
});

describe('详情页显不显示写入记录', () => {
  it('申请了 write 就显示；更新后不再申请的，库里有记录照样显示，没有才不显示', () => {
    expect(showWriteLog(true, undefined)).toBe(true);
    expect(showWriteLog(true, 0)).toBe(true);
    expect(showWriteLog(false, 2)).toBe(true);
    expect(showWriteLog(false, 0)).toBe(false);
    expect(showWriteLog(false, undefined)).toBe(false);
  });
});
