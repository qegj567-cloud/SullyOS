// 模板去重的契约：拆开再拼回必须逐字相等，拼不回来就当坏包，绝不能拿半份模板去生成。
import { describe, expect, it } from 'vitest';
import { FIRE_PACK_VERSION, parseFirePack } from './amsgFirePack';
import { compactFirePackTemplate } from './amsgTemplateParts';

const LINE = (n: number) => `第${n}条设定：这是一行足够长、值得引用的角色设定内容`;
const makePack = (template: string, messages: Array<{ role: string; content: unknown }>) => ({
  v: FIRE_PACK_VERSION, template, builtAt: 1, lastUserMessageAt: null, tzId: 'Asia/Shanghai', userTzId: 'Asia/Shanghai',
  targetName: '小明', pendingTasks: [], scene: null, selfScheduleEnabled: true, chat: { messages, builtAt: 1 },
});
const roundTrip = (pack: ReturnType<typeof makePack>) => {
  const wire = compactFirePackTemplate(pack) as any;
  return { wire, parsed: parseFirePack(JSON.stringify(wire)) };
};

describe('compactFirePackTemplate / parseFirePack', () => {
  it('相邻又连续的行并成一个引用，拼回来逐字相等', () => {
    const block = [LINE(1), '', '短', LINE(2)].join('\n');
    const template = `开头的说明\n${block}\n只有模板里有的一整行内容，聊天里没有\n[时间] 小满：${LINE(3)}`;
    const pack = makePack(template, [
      { role: 'system', content: `前言\n${block}\n结尾` },
      { role: 'assistant', content: `[时间] 小满：${LINE(3)}` },
    ]);
    const { wire, parsed } = roundTrip(pack);
    expect(wire.template).toBeUndefined();
    expect(wire.templateParts).toEqual([
      '开头的说明\n',
      [0, 3, block.length + 1], // 连着后面那个换行一起
      '只有模板里有的一整行内容，聊天里没有\n',
      [1, 0, `[时间] 小满：${LINE(3)}`.length],
    ]);
    expect(parsed).toEqual(pack);
  });

  it('同一行在多处出现时取能接得最长的那处', () => {
    const template = [LINE(1), LINE(2), LINE(3)].join('\n');
    const { wire } = roundTrip(makePack(template, [{ role: 'user', content: LINE(1) }, { role: 'system', content: template }]));
    expect(wire.templateParts).toEqual([[1, 0, template.length]]);
  });

  it('只引用纯文字消息；图文分段里的字不引用', () => {
    const pack = makePack(LINE(1), [{ role: 'user', content: [{ type: 'text', text: LINE(1) }] }]);
    expect(compactFirePackTemplate(pack)).toBe(pack);
  });

  it('两边从一个表情中间开始不同，也不会把它切成两半', () => {
    const { wire, parsed } = roundTrip(makePack(`${LINE(1)}\n😀`, [{ role: 'system', content: `${LINE(1)}\n😁` }]));
    expect(parsed?.template).toBe(`${LINE(1)}\n😀`);
    expect(new TextDecoder().decode(new TextEncoder().encode(wire.templateParts.at(-1)))).toBe('😀');
  });

  it('没有 chat 段的包不动', () => {
    const { chat: _chat, ...pack } = makePack(LINE(1), []);
    expect(compactFirePackTemplate(pack)).toBe(pack);
  });

  it.each([
    ['消息下标越界', [[9, 0, 5]]],
    ['超出那条消息的末尾', [[0, 0, 9999]]],
    ['指向图文消息', [[1, 0, 1]]],
    ['负数', [[0, -1, 5]]],
    ['不是数组', 'nope'],
    ['片段形状不对', [{ from: 0 }]],
  ])('引用读不出来（%s）→ 整包按格式不对打回', (_label, templateParts) => {
    const { template: _template, ...pack } = makePack(LINE(1), [
      { role: 'system', content: LINE(1) }, { role: 'user', content: [{ type: 'text', text: 'x' }] },
    ]);
    expect(parseFirePack(JSON.stringify({ ...pack, templateParts }))).toBeNull();
  });
});
