import { describe, expect, it } from 'vitest';
import { toAnthropicRequest } from './anthropicApi';
import { autoBindUniquePreset, resolveAuxiliaryApi, slotFromPreset } from './apiSlots';
import { resolveAppDialogueApi, resolveDialogueApi } from './characterApi';
import { resolveDialogueLlmParams } from './dialogueLlmParams';
import { REASONING_EFFORTS, withReasoningEffort, type ReasoningEffort } from './reasoningEffort';
import type { APIConfig, ApiPreset } from '../types';

const RELAY = 'https://relay.example/v1';
const NATIVE = 'https://api.anthropic.com/v1/messages';
const body = (model: string, extra: Record<string, unknown> = {}) =>
  ({ model, messages: [{ role: 'user', content: 'x' }], temperature: 0.8, max_tokens: 8000, ...extra });
const sentLevels = (model: string) => REASONING_EFFORTS.map(reasoningEffort =>
  (withReasoningEffort(body(model), { baseUrl: RELAY, reasoningEffort }) as any).reasoning_effort);

describe('各家模型的档位换算', () => {
  it.each([
    ['gpt-5', ['minimal', 'low', 'medium', 'high', 'high']],
    ['gpt-5.2', ['low', 'low', 'medium', 'high', 'high']],
    ['openai/gpt-5.6-sol', ['none', 'low', 'medium', 'high', 'xhigh']],
    ['gpt-6-astra', ['low', 'low', 'medium', 'high', 'max']],
    ['gpt-6-luna', ['none', 'low', 'medium', 'high', 'max']],
    ['claude-opus-5-6', ['low', 'low', 'medium', 'high', 'max']],
    ['claude-sonnet-4-5-20250929', ['low', 'low', 'medium', 'high', 'high']],
    ['google/gemini-3-flash-preview', ['minimal', 'low', 'medium', 'high', 'high']],
    ['gemini-2.5-pro', ['low', 'low', 'medium', 'high', 'high']],
    ['deepseek-chat', ['low', 'low', 'high', 'high', 'max']],
    ['kimi-k3', ['low', 'low', 'high', 'high', 'max']],
    ['glm-5.4', ['low', 'low', 'high', 'high', 'max']],
    ['some-unknown-model', ['low', 'low', 'medium', 'high', 'high']],
  ])('%s', (model, expected) => expect(sentLevels(model)).toEqual(expected));

  it.each(['gpt-4o', 'gpt-35-turbo', 'chatgpt-4o-latest', 'gpt-5-chat', 'gpt-5-chat-latest', 'claude-3-5-sonnet-20241022', 'gemini-2.0-flash', 'kimi-k2.6', 'glm-4.6', 'grok-4'])(
    '%s 不能按档调，请求体原样', model => {
      const original = body(model);
      expect(withReasoningEffort(original, { baseUrl: RELAY, reasoningEffort: 'high' })).toBe(original);
    });

  it('自动、认不出的值：请求体原样', () => {
    const original = body('gpt-5');
    for (const reasoningEffort of [undefined, 'auto', 'huge']) {
      expect(withReasoningEffort(original, { baseUrl: RELAY, reasoningEffort })).toBe(original);
    }
  });

  it('只发一种写法；开着思考不收温度的模型去掉温度，其余保留', () => {
    expect(withReasoningEffort(body('claude-opus-4-6'), { baseUrl: RELAY, reasoningEffort: 'high' }))
      .toEqual({ model: 'claude-opus-4-6', messages: [{ role: 'user', content: 'x' }], max_tokens: 8000, reasoning_effort: 'high' });
    expect(withReasoningEffort(body('deepseek-chat'), { baseUrl: RELAY, reasoningEffort: 'high' }).temperature).toBe(0.8);
  });

  it('带工具时 Gemini 照发强度', () => {
    const tools = [{ type: 'function', function: { name: 'f' } }];
    expect(withReasoningEffort(body('pg-gemini-4-neon', { tools }), { baseUrl: RELAY, reasoningEffort: 'low' }))
      .toMatchObject({ reasoning_effort: 'low', tools });
  });

  it('带工具的请求，其余模型不指定强度，明确不思考的照发', () => {
    const tools = [{ type: 'function', function: { name: 'f' } }];
    const original = body('gpt-5.6-sol', { tools });
    expect(withReasoningEffort(original, { baseUrl: RELAY, reasoningEffort: 'high' })).toBe(original);
    expect(withReasoningEffort(original, { baseUrl: RELAY, reasoningEffort: 'min' })).toMatchObject({ reasoning_effort: 'none' });
  });
});

describe('Anthropic 接口', () => {
  it('新模型换成 output_config.effort，最高档能传到', () => {
    const request = toAnthropicRequest(withReasoningEffort(body('claude-opus-5-6'), { baseUrl: NATIVE, reasoningEffort: 'max' }));
    expect(request.thinking).toEqual({ type: 'adaptive', display: 'summarized' });
    expect(request.output_config).toEqual({ effort: 'max' });
    expect(request).not.toHaveProperty('temperature');
  });

  it('旧模型换成思考额度，任何一档都给正文留至少一半', () => {
    const budgets = REASONING_EFFORTS.map(reasoningEffort =>
      (withReasoningEffort(body('claude-sonnet-4-5'), { baseUrl: NATIVE, reasoningEffort }) as any).thinking.budget_tokens);
    expect(budgets).toEqual([1024, 1024, 2000, 4000, 4000]);
    const small = body('claude-sonnet-4-5', { max_tokens: 1500 });
    expect(withReasoningEffort(small, { baseUrl: NATIVE, reasoningEffort: 'max' })).toBe(small);
  });

  it('官方的 OpenAI 兼容接口会忽略 reasoning_effort，改发思考额度', () => {
    const sent = withReasoningEffort(body('claude-sonnet-4-5'), { baseUrl: 'https://api.anthropic.com/v1', reasoningEffort: 'high' });
    expect(sent).toMatchObject({ thinking: { type: 'enabled', budget_tokens: 4000 } });
    expect(sent).not.toHaveProperty('reasoning_effort');
  });
});

describe('私聊参数', () => {
  const run = (reasoningEffort: ReasoningEffort | undefined, thinkingActive: boolean, over: Partial<Parameters<typeof resolveDialogueLlmParams>[0]> = {}, model = 'gpt-5.6-sol') =>
    resolveDialogueLlmParams({ api: { baseUrl: RELAY, model, reasoningEffort }, thinkingActive, legacyToolModeActive: false, amsg2ToolsInjected: false, ...over });

  it('指定强度后，心象开关不改变发出去的强度', () => {
    expect(run('high', false).extraBody).toEqual({ reasoning_effort: 'high' });
    expect(run('high', true).extraBody).toEqual({ reasoning_effort: 'high' });
  });

  it('自动：心象开着发原来的三件套，关着什么都不发', () => {
    expect(run(undefined, true).extraBody).toMatchObject({ reasoning_effort: 'medium', thinking: { budget_tokens: 4000 } });
    expect(run(undefined, false).extraBody).toBeUndefined();
  });

  it('自动加排程工具：GPT 仍发原来的三件套，和没有这项设置时一样', () => {
    expect(run(undefined, true, { amsg2ToolsInjected: true }).extraBody).toMatchObject({ reasoning_effort: 'medium' });
  });

  it('-thinking 后缀只跟心象走', () => {
    expect(run('high', false, {}, 'claude-opus-4-6').model).toBe('claude-opus-4-6');
    expect(run('high', true, {}, 'claude-opus-4-6').model).toBe('claude-opus-4-6-thinking');
  });

  it('点单、MCP 轮不发；排程工具只在会退回的模型上不发', () => {
    expect(run('high', true, { legacyToolModeActive: true }).extraBody).toBeUndefined();
    expect(run('high', true, { amsg2ToolsInjected: true }).extraBody).toBeUndefined();
    expect(run('high', true, { amsg2ToolsInjected: true }, 'deepseek-chat').extraBody).toEqual({ reasoning_effort: 'high' });
  });

  it('Gemini 带着哪种工具都照发指定的强度；自动时心象那组参数仍让步', () => {
    for (const tools of [{ amsg2ToolsInjected: true }, { legacyToolModeActive: true }]) {
      for (const thinkingActive of [true, false]) {
        expect(run('low', thinkingActive, tools, 'pg-gemini-4-neon').extraBody).toEqual({ reasoning_effort: 'low' });
      }
      expect(run(undefined, true, tools, 'pg-gemini-4-neon').extraBody).toBeUndefined();
      // 旧 Worker 不会去掉强度重发，带着工具时让步
      expect(run('low', true, { ...tools, staleWorker: true }, 'pg-gemini-4-neon').extraBody).toBeUndefined();
    }
    expect(run('low', true, { staleWorker: true }, 'pg-gemini-4-neon').extraBody).toEqual({ reasoning_effort: 'low' });
  });
});

describe('强度跟着哪一份配置走', () => {
  const main: APIConfig = { baseUrl: RELAY, apiKey: 'k', model: 'gpt-5', reasoningEffort: 'high' };
  const slot = { baseUrl: 'https://own.example/v1', apiKey: 'k2', model: 'gpt-5' };

  it('角色回复跟随主 API；角色自己的配置是自动时不沿用主 API 的', () => {
    expect(resolveDialogueApi(main, null, null, []).reasoningEffort).toBe('high');
    expect(resolveDialogueApi(main, { dialogueApi: slot }, null, []).reasoningEffort).toBeUndefined();
    expect(resolveDialogueApi(main, { dialogueApi: { ...slot, reasoningEffort: 'low' } }, null, []).reasoningEffort).toBe('low');
  });

  it('副 API 和独立应用只认自己配的', () => {
    for (const own of [undefined, slot]) {
      expect(resolveAuxiliaryApi(own, main, []).reasoningEffort).toBeUndefined();
      expect(resolveAppDialogueApi(main, null, own, []).reasoningEffort).toBeUndefined();
    }
    const own = { ...slot, reasoningEffort: 'low' as const };
    expect(resolveAuxiliaryApi(own, main, []).reasoningEffort).toBe('low');
    expect(resolveAppDialogueApi(main, null, own, []).reasoningEffort).toBe('low');
  });

  it('单独填写的强度与预设不同时，不自动绑到那条预设上', () => {
    const preset: ApiPreset = { id: 'p', name: 'p', config: { ...slot, reasoningEffort: 'max' } };
    expect(autoBindUniquePreset({ ...slot, reasoningEffort: 'low' as const }, [preset], { credentialsOnly: true })?.boundPresetId).toBeNull();
    expect(autoBindUniquePreset({ ...slot, reasoningEffort: 'max' as const }, [preset], { credentialsOnly: true })?.boundPresetId).toBe('p');
  });

  it('切到没设强度的预设会清掉上一条的', () => {
    const preset: ApiPreset = { id: 'p', name: 'p', config: { baseUrl: RELAY, apiKey: 'k', model: 'gpt-5' } };
    expect({ ...main, ...slotFromPreset(preset) }.reasoningEffort).toBeUndefined();
    expect(slotFromPreset({ ...preset, config: { ...preset.config, reasoningEffort: 'max' } }).reasoningEffort).toBe('max');
  });
});
