import { describe, expect, it } from 'vitest';
import { grantedCharacterIds, parseWriteNoAsk, revokeCustomAppCharacter, revokeCustomAppWriteNoAsk, stepsWithCurrent } from './grantEdits';
import {
  MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_DAY_STEPS, MODEL_AUTO_PER_DAY_DEFAULT, MODEL_AUTO_PER_DAY_STEPS, MODEL_USER_PER_DAY_DEFAULT,
  MODEL_USER_PER_DAY_STEPS, MODEL_USER_PER_MINUTE_DEFAULT, MODEL_USER_PER_MINUTE_STEPS, WRITE_AUTO_PER_DAY_DEFAULT, WRITE_AUTO_PER_DAY_STEPS,
} from './limits';

describe('自定义 App 授权的收回', () => {
  it('收回一个角色时三处一起去掉，别的角色和其余授权不动', () => {
    const next = revokeCustomAppCharacter(
      { characters: ['a', 'b'], chatRead: ['a', 'b'], memoryRecall: ['a'], calendarRead: ['a', 'b'], userProfile: true, modelNoAsk: true },
      'a',
    );
    expect(next).toEqual({ characters: ['b'], chatRead: ['b'], memoryRecall: [], calendarRead: ['b'], userProfile: true, modelNoAsk: true });
  });

  it('收回一个角色时，它名下写入的「不再询问」一起去掉；别的角色和不分角色的入口不动', () => {
    const next = revokeCustomAppCharacter({ characters: ['a', 'b'], writeNoAsk: ['say|a', 'say|b', 'card|a', 'note'] }, 'a');
    expect(next.writeNoAsk).toEqual(['say|b', 'note']);
    expect(revokeCustomAppCharacter({ characters: ['a'] }, 'a')).not.toHaveProperty('writeNoAsk');
  });

  it('写入的「不再询问」可以逐项收回', () => {
    expect(revokeCustomAppWriteNoAsk({ writeNoAsk: ['say|a', 'note'], modelNoAsk: true }, 'say|a')).toEqual({ writeNoAsk: ['note'], modelNoAsk: true });
    expect(parseWriteNoAsk('say|a|b')).toEqual({ purposeId: 'say', characterId: 'a|b' });
    expect(parseWriteNoAsk('note')).toEqual({ purposeId: 'note' });
  });

  it('只挂在读聊天或记忆里的角色也列得出来', () => {
    expect(grantedCharacterIds({ characters: ['a'], chatRead: ['a', 'b'], memoryRecall: ['c'], calendarRead: ['d'] })).toEqual(['a', 'b', 'c', 'd']);
    expect(grantedCharacterIds({})).toEqual([]);
  });
});

describe('档位选项', () => {
  it('不在档位里的当前值插进去并排好序', () => {
    expect(stepsWithCurrent([0, 10, 25], 15)).toEqual([0, 10, 15, 25]);
    expect(stepsWithCurrent([0, 10, 25], 25)).toEqual([0, 10, 25]);
  });

  it('每项上限的默认值都在自己的档位里，没调过的 App 下拉框不会多出一档', () => {
    const pairs: [number, number[]][] = [
      [MODEL_AUTO_PER_DAY_DEFAULT, MODEL_AUTO_PER_DAY_STEPS], [MODEL_USER_PER_DAY_DEFAULT, MODEL_USER_PER_DAY_STEPS],
      [MODEL_USER_PER_MINUTE_DEFAULT, MODEL_USER_PER_MINUTE_STEPS], [MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_DAY_STEPS],
      [WRITE_AUTO_PER_DAY_DEFAULT, WRITE_AUTO_PER_DAY_STEPS],
    ];
    for (const [value, steps] of pairs) expect(steps).toContain(value);
  });
});
