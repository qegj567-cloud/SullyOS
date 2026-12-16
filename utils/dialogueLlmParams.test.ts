// utils/dialogueLlmParams.test.ts
//
// 回归守卫：定时类云端生成的思考门与本地私聊、即时对话同一套判定——
//   - 角色会上云 MCP 工具（工具模式）时思考让步，chat 行的模型名也不加 -thinking；
//   - 原生 tools 开关关着（正文模式）时请求里没有 tools，Gemini 不必让步；
//   - 普通角色照常带思考参数。
import { afterEach, describe, expect, it } from 'vitest';
import * as params from './dialogueLlmParams';

const relay = { baseUrl: 'https://relay.example/v1/chat/completions', model: 'claude-sonnet-4', maxTokens: 8000 };
const gemini = { baseUrl: 'https://relay.example/v1/chat/completions', model: 'gemini-2.5-pro', maxTokens: 8000 };
const char = (over: Record<string, unknown> = {}) => ({
  id: 'c-gate', showThinkingChain: true, activeMsg2Config: { enabled: true, tasks: [] }, ...over,
}) as any;
const withEnv = (env: { cloudMcp: boolean; nativeTools: boolean }) =>
  (params as any).registerScheduledToolEnv(() => env);

afterEach(() => { (params as any).registerScheduledToolEnv?.(null); });

describe('resolveScheduledLlmParams 的思考门', () => {
  it('会上云 MCP 工具的角色：思考让步，模型名不加后缀', () => {
    withEnv({ cloudMcp: true, nativeTools: true });
    const out = params.resolveScheduledLlmParams(char(), relay);
    expect(out.extraBody).toBeUndefined();
    expect(out.model).toBe('claude-sonnet-4');
    expect(out.temperature).toBe(0.85);
  });

  it('Gemini + 正文模式：请求不带 tools，照常带思考参数', () => {
    withEnv({ cloudMcp: false, nativeTools: false });
    expect(params.resolveScheduledLlmParams(char(), gemini).extraBody).toBeTruthy();
    withEnv({ cloudMcp: false, nativeTools: true });
    expect(params.resolveScheduledLlmParams(char(), gemini).extraBody).toBeUndefined();
  });

  it('普通角色：带思考参数，中转 claude 模型加后缀', () => {
    withEnv({ cloudMcp: false, nativeTools: true });
    const out = params.resolveScheduledLlmParams(char(), relay);
    expect(out.extraBody).toBeTruthy();
    expect(out.model).toBe('claude-sonnet-4-thinking');
  });
});

describe('思考预算：不超过输出上限的一半', () => {
  const run = (maxTokens: number) => params.resolveDialogueLlmParams({
    api: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4', maxTokens },
    thinkingActive: true, legacyToolModeActive: false, amsg2ToolsInjected: false,
  });

  it.each([
    [8000, 4000], [16000, 4000], [6000, 3000], [4500, 2250], [4000, 2000], [2048, 1024],
  ])('输出上限 %i → 思考预算 %i', (maxTokens, budget) => {
    expect((run(maxTokens).extraBody?.thinking as any)?.budget_tokens).toBe(budget);
  });

  it.each([2047, 1500, 1025, 1024, 512])('输出上限 %i：一半不到 1024，不发思考参数', (maxTokens) => {
    expect(run(maxTokens).extraBody).toBeUndefined();
  });

  it('输出上限较小时正文至少留一半', () => {
    for (let maxTokens = 2048; maxTokens <= 9000; maxTokens += 37) {
      const budget = (run(maxTokens).extraBody?.thinking as any).budget_tokens as number;
      expect(maxTokens - budget).toBeGreaterThanOrEqual(maxTokens / 2);
    }
  });
});
