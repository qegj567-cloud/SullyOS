import { describe, expect, it } from 'vitest';
import { editCustomAppSecret, grantedCharacterIds, parseWriteNoAsk, revokeCustomAppCharacter, revokeCustomAppMediaNoAsk, revokeCustomAppNetworkHost, revokeCustomAppWriteNoAsk, setCustomAppShortcutCharacter, setCustomAppShortcutGroup, stepsWithCurrent } from './grantEdits';
import {
  MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_DAY_STEPS, MODEL_KIND_LIMITS, WRITE_AUTO_PER_DAY_DEFAULT, WRITE_AUTO_PER_DAY_STEPS,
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

  it('收回一个角色时，它名下语音合成的「不再提醒」一起去掉；识图的不动', () => {
    const next = revokeCustomAppCharacter({ characters: ['a', 'b'], mediaNoAsk: ['read|a', 'read|b', 'look'] }, 'a');
    expect(next.mediaNoAsk).toEqual(['read|b', 'look']);
  });

  it('「供角色使用」的开关：开、关、重复开；收回一个角色时连带关掉，群的不动', () => {
    const on = setCustomAppShortcutGroup(setCustomAppShortcutCharacter(setCustomAppShortcutCharacter({ characters: ['a', 'b'] }, 'a', true), 'b', true), 'g1', true);
    expect(on).toEqual({ characters: ['a', 'b'], shortcutCharacters: ['a', 'b'], shortcutGroups: ['g1'] });
    expect(setCustomAppShortcutCharacter(on, 'b', true).shortcutCharacters).toEqual(['a', 'b']);
    expect(setCustomAppShortcutGroup(on, 'g1', false).shortcutGroups).toEqual([]);
    expect(revokeCustomAppCharacter(on, 'a')).toMatchObject({ characters: ['b'], shortcutCharacters: ['b'], shortcutGroups: ['g1'] });
    expect(revokeCustomAppCharacter({ characters: ['a'] }, 'a')).not.toHaveProperty('shortcutCharacters');
  });

  it('识图、语音合成的「不再提醒」可以逐项收回', () => {
    expect(revokeCustomAppMediaNoAsk({ mediaNoAsk: ['read|a', 'look'], writeNoAsk: ['note'] }, 'look')).toEqual({ mediaNoAsk: ['read|a'], writeNoAsk: ['note'] });
  });

  it('写入的「不再询问」可以逐项收回', () => {
    expect(revokeCustomAppWriteNoAsk({ writeNoAsk: ['say|a', 'note'], modelNoAsk: true }, 'say|a')).toEqual({ writeNoAsk: ['note'], modelNoAsk: true });
    expect(parseWriteNoAsk('say|a|b')).toEqual({ purposeId: 'say', characterId: 'a|b' });
    expect(parseWriteNoAsk('note')).toEqual({ purposeId: 'note' });
  });

  it('同意过连接的主机可以逐个收回；收回角色时不动它们', () => {
    expect(revokeCustomAppNetworkHost({ networkHosts: ['a.example.com', 'b.example.com'], userProfile: true }, 'a.example.com')).toEqual({ networkHosts: ['b.example.com'], userProfile: true });
    expect(revokeCustomAppCharacter({ characters: ['a'], networkHosts: ['a.example.com'] }, 'a').networkHosts).toEqual(['a.example.com']);
  });

  it('密钥逐把改、删，别的不动，传进来的那份不改', () => {
    const secret = { id: 'key', label: 'Key', host: 'a.example.com' };
    const values = { 'key|a.example.com': 'old', 'other|a.example.com': 'x' };
    expect(editCustomAppSecret(undefined, secret, ' v ')).toEqual({ 'key|a.example.com': 'v' });
    expect(editCustomAppSecret(values, secret, 'new')).toEqual({ 'key|a.example.com': 'new', 'other|a.example.com': 'x' });
    expect(editCustomAppSecret(values, secret, '  ')).toEqual({ 'other|a.example.com': 'x' });
    expect(values['key|a.example.com']).toBe('old');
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
    // 对话、识图、语音合成各三个
    const pairs: [number, number[]][] = [
      ...Object.values(MODEL_KIND_LIMITS).flatMap((limits) => Object.values(limits).map(({ fallback, steps }): [number, number[]] => [fallback, steps])),
      [MEMORY_RECALL_PER_DAY_DEFAULT, MEMORY_RECALL_PER_DAY_STEPS], [WRITE_AUTO_PER_DAY_DEFAULT, WRITE_AUTO_PER_DAY_STEPS],
    ];
    expect(pairs).toHaveLength(11);
    for (const [value, steps] of pairs) expect(steps).toContain(value);
  });
});
