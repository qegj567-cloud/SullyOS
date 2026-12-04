import { describe, expect, it } from 'vitest';
import { grantedCharacterIds, revokeCustomAppCharacter, stepsWithCurrent } from './grantEdits';

describe('自定义 App 授权的收回', () => {
  it('收回一个角色时三处一起去掉，别的角色和其余授权不动', () => {
    const next = revokeCustomAppCharacter(
      { characters: ['a', 'b'], chatRead: ['a', 'b'], memoryRecall: ['a'], userProfile: true, modelNoAsk: true },
      'a',
    );
    expect(next).toEqual({ characters: ['b'], chatRead: ['b'], memoryRecall: [], userProfile: true, modelNoAsk: true });
  });

  it('只挂在读聊天或记忆里的角色也列得出来', () => {
    expect(grantedCharacterIds({ characters: ['a'], chatRead: ['a', 'b'], memoryRecall: ['c'] })).toEqual(['a', 'b', 'c']);
    expect(grantedCharacterIds({})).toEqual([]);
  });
});

describe('档位选项', () => {
  it('不在档位里的当前值插进去并排好序', () => {
    expect(stepsWithCurrent([0, 10, 25], 15)).toEqual([0, 10, 15, 25]);
    expect(stepsWithCurrent([0, 10, 25], 25)).toEqual([0, 10, 25]);
  });
});
