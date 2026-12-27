import { describe, expect, it } from 'vitest';
import { fuzzyHits, matchesFuzzy, matchesSearch, searchTerms } from './textSearch';

describe('列表搜索的匹配规则', () => {
  it('忽略大小写、全半角和首尾空格，多个词都要命中', () => {
    expect(matchesSearch('Message CHAT 聊天', '  ＣＨＡＴ  聊天 ')).toBe(true);
    expect(matchesSearch('Message CHAT 聊天', 'chat 电话')).toBe(false);
    expect(searchTerms('　Ａ　b ')).toEqual(['a', 'b']);
  });

  it('按连续子串匹配，隔开的字不算命中', () => {
    expect(matchesSearch('今天生意不错，改日再聊', '生日')).toBe(false);
    expect(matchesSearch('小小窝', '家园')).toBe(false);
  });

  it('标点按原样匹配，空关键词全部命中', () => {
    expect(matchesSearch('v3.0 (Ambient)', '(ambient)')).toBe(true);
    expect(matchesSearch('任意', '   ')).toBe(true);
  });
});

describe('模糊匹配', () => {
  it('每个字按顺序出现就算，缺字或顺序反了不算', () => {
    expect(matchesFuzzy('今天生意不错，改日再聊', '生日')).toBe(true);
    expect(matchesFuzzy('改日再谈生意', '生日')).toBe(false);
    expect(matchesFuzzy('生意不错', '生日')).toBe(false);
  });
  it('标出的字尽量挨在一起；凑不齐时只有前面对上的', () => {
    expect(fuzzyHits('生意好，过生这一日', '生日')).toEqual([5, 8]);
    expect(fuzzyHits('去看海', '去海边')).toEqual([0, 2]);
  });
});
