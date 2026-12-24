// utils/amsgCloudGenJob.test.ts
// 代跑输入的契约：Worker 读回时收纯文本和「文本段 + 图片段」，认不出的形态整份判坏。
import { describe, expect, it } from 'vitest';
import { buildCloudGenJobInput, parseCloudGenJobInput } from './amsgCloudGenJob';

const parse = (messages: unknown) => parseCloudGenJobInput(JSON.stringify(buildCloudGenJobInput({
  jobId: 'j1', purpose: 'date', charId: 'c1', messages: messages as any, notify: null,
})))?.messages;

describe('parseCloudGenJobInput 的消息', () => {
  it('纯文本、文本段加图片段原样读回，分段上的其他字段不丢', () => {
    const messages = [
      { role: 'system', content: '设定' },
      { role: 'user', content: [{ type: 'text', text: '' }, { type: 'image_url', image_url: { url: 'https://img.example/a.png', detail: 'low' } }] },
    ];
    expect(parse(messages)).toEqual(messages);
  });

  it.each([
    ['不认识的分段', [{ type: 'input_audio', input_audio: { data: 'AA' } }]],
    ['认识和不认识的混在一起', [{ type: 'text', text: '看' }, { type: 'file', file: {} }]],
    ['图片段没有 url', [{ type: 'image_url', image_url: {} }]],
    ['图片段的 image_url 是空的', [{ type: 'image_url', image_url: null }]],
    ['文本段没有文字', [{ type: 'text' }]],
    ['空分段', [null]],
    ['空数组', []],
    ['对象', { type: 'text', text: '看' }],
    ['null', null],
  ])('%s → 整份判坏', (_name, content) => {
    expect(parse([{ role: 'user', content }])).toBeUndefined();
  });
});

it('点通知的去处随文案原样读回；没带、空的或类型不对时没有这个字段', () => {
  const read = (notify: unknown) => parseCloudGenJobInput({ v: 1, jobId: 'j1', purpose: 'dream', charId: 'c1', messages: [{ role: 'user', content: '你好' }], notify })?.notify;
  expect(read({ title: 't', body: 'b', target: 'app:date:c1' })).toEqual({ title: 't', body: 'b', target: 'app:date:c1' });
  for (const target of [undefined, '', 1, null]) expect(read({ title: 't', body: 'b', target })).toStrictEqual({ title: 't', body: 'b' });
});

describe('见面重掷换掉的旧正文 dateRerollReplaces', () => {
  const base = { jobId: 'j1', purpose: 'date' as const, charId: 'c1', messages: [{ role: 'user' as const, content: '你好' }], notify: null };
  const read = (extra: Record<string, unknown>) => parseCloudGenJobInput({ v: 1, ...base, ...extra });

  it('原样读回；没带时读回的输入里没有这个字段', () => {
    expect(read({ dateRerollReplaces: '旧回复' })).toEqual({ v: 1, ...base, dateRerollReplaces: '旧回复' });
    expect(read({})).toStrictEqual({ v: 1, ...base });
  });

  it.each([[1], [null], [''], [{ text: '旧' }]])('类型不对（%j）只忽略这个字段，不判坏整份输入', (value) => {
    expect(read({ dateRerollReplaces: value })).toStrictEqual({ v: 1, ...base });
  });

  it('别的用途带了也不认', () => {
    expect(read({ purpose: 'dream', dateRerollReplaces: '旧回复' })).not.toHaveProperty('dateRerollReplaces');
  });
});
