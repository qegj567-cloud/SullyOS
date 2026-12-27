import { describe, expect, it } from 'vitest';
import { findHitLine, highlightSegments, searchSnippet } from './searchHighlight';

const hits = (text: string, query: string) => highlightSegments(text, query).filter(s => s.hit).map(s => s.text);
const joined = (text: string, query: string) => searchSnippet(text, query).map(s => s.text).join('');

describe('命中处高亮', () => {
  it('多个词、大小写、全角都标在原文的位置上', () => {
    expect(hits('Ｌucy 过生日，lucy 很开心', 'lucy 生日')).toEqual(['Ｌucy', '生日', 'lucy']);
  });
  it('模糊匹配逐字标出；有连续命中的词仍整段标', () => {
    const fuzzy = (text: string, query: string) => highlightSegments(text, query, true).filter(s => s.hit).map(s => s.text);
    expect(fuzzy('今天生意不错，改日再聊', '生日')).toEqual(['生', '日']);
    expect(fuzzy('生日快乐，生意改日再谈', '生日')).toEqual(['生日']);
    expect(hits('今天生意不错，改日再聊', '生日')).toEqual([]);
  });
  it('规范化后长度变化时不错位', () => {
    expect(hits('重 5㎏ 的蛋糕😀蛋糕', '蛋糕')).toEqual(['蛋糕', '蛋糕']);
    expect(hits('重 5㎏ 的', 'kg')).toEqual(['㎏']);
  });
  it('拼回来就是原文', () => {
    const text = '今天\n和 TA 去看海';
    expect(highlightSegments(text, 'ta 海').map(s => s.text).join('')).toBe(text);
  });
});

describe('命中处片段', () => {
  it('长文后半段的命中也看得到，两头有省略号', () => {
    const text = `${'前'.repeat(200)}生日${'后'.repeat(200)}`;
    const snippet = joined(text, '生日');
    expect(snippet.startsWith(`…${'前'.repeat(12)}生日后`)).toBe(true);
    expect(snippet).toHaveLength(82);
    expect(snippet.endsWith('…')).toBe(true);
  });
  it('短文整段返回，换行并成空格', () => {
    expect(joined('生日\n快乐', '生日')).toBe('生日 快乐');
  });
  it('没命中时从开头取', () => {
    expect(joined('没有这个词', '生日')).toBe('没有这个词');
  });
});

it('多段记录优先选所有词都在的一段', () => {
  expect(findHitLine(['提到生日', '生日去看海', '看海'], '生日 看海')).toBe(1);
  expect(findHitLine(['无关', '生日'], '小明 生日')).toBe(1);
  expect(findHitLine(['无关'], '小明')).toBe(-1);
});
