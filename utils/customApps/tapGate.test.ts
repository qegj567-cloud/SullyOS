import { describe, expect, it } from 'vitest';
import { createTapGate } from './tapGate';

const setup = () => {
  let time = 1_000_000;
  const gate = createTapGate(5_000, () => time);
  return { gate, advance: (ms: number) => { time += ms; } };
};
const click = { type: 'click', isTrusted: true };
const enter = { type: 'keydown', isTrusted: true, key: 'Enter' };

describe('用户触发的认定', () => {
  it('没点过不算', () => {
    expect(setup().gate.take()).toBe(false);
  });

  it('一次点按只抵一次', () => {
    const { gate } = setup();
    gate.note(click);
    expect(gate.take()).toBe(true);
    expect(gate.take()).toBe(false);
  });

  it('过了时限不算', () => {
    const { gate, advance } = setup();
    gate.note(click);
    advance(5_001);
    expect(gate.take()).toBe(false);
  });

  it('回车算，打字、按住回车连发、输入法选词的回车不算', () => {
    const { gate } = setup();
    gate.note(enter);
    expect(gate.take()).toBe(true);
    gate.note({ ...enter, key: 'a' });
    gate.note({ ...enter, repeat: true });
    gate.note({ ...enter, isComposing: true });
    expect(gate.take()).toBe(false);
  });

  it('脚本造出来的事件不算', () => {
    const { gate } = setup();
    gate.note({ ...click, isTrusted: false });
    expect(gate.take()).toBe(false);
  });
});
