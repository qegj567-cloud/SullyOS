// 「点预设 = 立刻切过去」的口径守卫。
//
// 为什么值得钉：这块出过的问题全是静默的——界面高亮着 B、请求发去 A，或者切了一下
// 温度被顺手重置。都不报错，只有对着账单或输出风格才看得出来。
import { describe, expect, it } from 'vitest';

import type { APIConfig, ApiPreset } from '../types';
import { presetMatchesConfig } from './apiPresetSwitch';
import { slotFromPreset } from './apiSlots';

const preset = (id: string, config: Partial<APIConfig>): ApiPreset => ({
  id,
  name: `preset-${id}`,
  config: { baseUrl: '', apiKey: '', model: '', ...config } as APIConfig,
});

describe('slotFromPreset', () => {
  it('带上三件套并归一化（末尾斜杠、粘贴带进来的空格）', () => {
    const patch = slotFromPreset(preset('a', {
      baseUrl: ' https://api.example.com/v1/ ',
      apiKey: ' sk-abc ',
      model: ' gpt-x ',
    }));

    expect(patch).toMatchObject({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-abc',
      model: 'gpt-x',
    });
  });

  it('预设没存 stream / temperature 时一个字都不带（老预设不许重置用户调过的温度）', () => {
    // 聊天面板存的预设只有三件套。旧实现在这里补 stream:false + temperature:0.85，
    // 切一次预设就把用户手调的温度打回默认。
    const patch = slotFromPreset(preset('a', { baseUrl: 'https://x', model: 'm' }));

    expect('stream' in patch).toBe(false);
    expect('temperature' in patch).toBe(false);
  });

  it('预设存了就照搬，包括 false / 0 这种容易被 falsy 判定吃掉的值', () => {
    const patch = slotFromPreset(preset('a', {
      baseUrl: 'https://x',
      model: 'm',
      stream: false,
      temperature: 0,
    }));

    expect(patch.stream).toBe(false);
    expect(patch.temperature).toBe(0);
  });
});

describe('presetMatchesConfig', () => {
  it('只看三件套，温度 / 流式不参与判定', () => {
    const p = preset('a', { baseUrl: 'https://x', apiKey: 'k', model: 'm', temperature: 0.85 });

    expect(presetMatchesConfig(p, { baseUrl: 'https://x', apiKey: 'k', model: 'm' })).toBe(true);
  });

  it('末尾斜杠不同不算换了一条，同站同模型只换了令牌就是两条', () => {
    const p = preset('a', { baseUrl: 'https://a.example.com/v1', apiKey: 'sk-1', model: 'm1' });

    expect(presetMatchesConfig(p, { baseUrl: 'https://a.example.com/v1/', apiKey: 'sk-1', model: 'm1' })).toBe(true);
    expect(presetMatchesConfig(p, { baseUrl: 'https://a.example.com/v1', apiKey: 'sk-2', model: 'm1' })).toBe(false);
  });
});
