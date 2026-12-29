/**
 * 角色对话请求的采样温度、输出上限和思考参数。本地私聊和云端定时类生成（定时主动消息、
 * 离开后消息、见面离开提醒）按同一套规则取值，同一个角色在两条路上用同一组参数。
 */
import type { APIConfig, CharacterProfile } from '../types';
import { isAmsg2EnabledForChar } from './amsg2Tasks';
import { dialogueMaxTokens } from './characterApi';
import { isAnthropicEndpoint } from './llmEndpoint';
import { MIN_THINKING_BUDGET, normalizeReasoningEffort, reasoningFields } from './reasoningEffort';
import { effortBlockedByTools, shouldSendThinkingParams } from './thinkingGate';

/**
 * 开思考时的模型名：packycode / anyrouter 等第三方 Claude 中转认模型名的 -thinking 后缀，
 * 原生 Anthropic 端点保留真实模型 ID。即时对话（请求体终值）和定时类（chat 凭据行）共用。
 */
export const withThinkingModelSuffix = (model: string, baseUrl: string): string =>
  !isAnthropicEndpoint(baseUrl) && /^claude-/i.test(model) && !/-thinking$/i.test(model)
    ? `${model}-thinking` : model;

export interface DialogueLlmParams {
  /** 请求体终值：兼容模式下 claude 系开思考时带 -thinking 后缀。 */
  model: string;
  /** 开思考时不带（Claude 系开思考只接受默认温度）；指定了推理强度时按模型决定。 */
  temperature?: number;
  maxTokens: number;
  /**
   * 思考参数。推理强度是「自动」且开着心象时是三件套（thinking / reasoning_effort / extra_body），
   * 不同代理认不同入口；指定了强度时只有这个模型认的那一种。
   */
  extraBody?: Record<string, unknown>;
}

/** 「自动」档的思考预算上限：超过 4000 对聊天回复没有必要，想要更多由用户指定强度。 */
const MAX_THINKING_BUDGET = 4000;

/**
 * 开思考时的思考预算：不超过输出上限的一半（也不超过 4000），正文至少留一半。
 * 思考也算进 max_tokens，预算贴着上限给的话，思考写满之后正文只剩几个 token。
 * 一半不到 1024 时（上限不到 2048）返回 null，不发思考参数。
 */
export const thinkingBudgetFor = (maxTokens: number): number | null => {
  const budget = Math.min(MAX_THINKING_BUDGET, Math.floor(maxTokens / 2));
  return budget >= MIN_THINKING_BUDGET ? budget : null;
};

export const resolveDialogueLlmParams = (input: {
  api: { baseUrl: string; model: string; temperature?: number; maxTokens?: number; reasoningEffort?: APIConfig['reasoningEffort'] };
  thinkingActive: boolean;
  legacyToolModeActive: boolean;
  amsg2ToolsInjected: boolean;
  staleWorker?: boolean;
}): DialogueLlmParams => {
  const maxTokens = dialogueMaxTokens(input.api);
  const model = input.api.model || '';
  const temperature = input.api.temperature ?? 0.85;
  const budget = thinkingBudgetFor(maxTokens);
  const blockedByTools = effortBlockedByTools({
    model, toolModeActive: input.legacyToolModeActive, amsg2ToolsInjected: input.amsg2ToolsInjected,
    staleWorker: input.staleWorker,
  });
  // 选了强度但这一轮被工具挡住时，也不退回「自动」那组参数，发了一样会被打回
  const effortBlocked = blockedByTools && !!normalizeReasoningEffort(input.api.reasoningEffort);
  const thinkingAllowed = budget !== null && !effortBlocked && shouldSendThinkingParams({
    thinkingActive: input.thinkingActive,
    legacyToolModeActive: input.legacyToolModeActive,
    amsg2ToolsInjected: input.amsg2ToolsInjected,
    model,
  });
  // 指定了强度就按强度发，跟心象开没开无关：心象只管显示。模型名后缀仍只跟心象走，
  // 没开心象的用户不一定有带后缀的模型可用。
  const effort = reasoningFields(input.api.reasoningEffort, {
    model, baseUrl: input.api.baseUrl, maxTokens, blockedByTools,
  });
  if (effort) {
    return {
      model: thinkingAllowed ? withThinkingModelSuffix(model, input.api.baseUrl) : model,
      ...(effort.dropSampling ? {} : { temperature }),
      maxTokens,
      extraBody: effort.body,
    };
  }
  if (!thinkingAllowed) return { model, temperature, maxTokens };
  const thinking = { type: 'enabled', budget_tokens: budget };
  return {
    model: withThinkingModelSuffix(model, input.api.baseUrl),
    maxTokens,
    extraBody: { thinking, reasoning_effort: 'medium', extra_body: { thinking } },
  };
};

/** 去掉 withThinkingModelSuffix 加上的后缀（救援导回本地时用）。 */
export const withoutThinkingModelSuffix = (model: string, baseUrl: string): string =>
  !isAnthropicEndpoint(baseUrl) && /^claude-.+-thinking$/i.test(model) ? model.replace(/-thinking$/i, '') : model;

/**
 * 定时类到点时的工具环境：这个角色会不会上云 MCP 工具、原生 tools 开关开没开。
 * 读的是浏览器里的设置，由 activeMsgClient 注册进来——这份文件经凭据行模块进了
 * worker bundle，不能直接依赖那些浏览器模块。没注册时按「没有 MCP、原生 tools」处理。
 */
export interface ScheduledToolEnv { cloudMcp: boolean; nativeTools: boolean }
let scheduledToolEnv: ((charId: string) => ScheduledToolEnv) | null = null;
export const registerScheduledToolEnv = (provider: ((charId: string) => ScheduledToolEnv) | null): void => {
  scheduledToolEnv = provider;
};

/**
 * 定时类云端生成（定时主动消息、离开后消息、见面离开提醒）的参数，思考门与本地私聊、即时对话
 * 同一套判定（useChatAI 的 toolModeActive 与 amsg2ToolMode）：
 *  - 会上云 MCP 工具 = 工具模式，思考让步（模型名也不加后缀）；
 *  - 2.0 排程工具只在原生 tools 时随请求带上，正文模式下没有「thinking + tools 同发」。
 */
export const resolveScheduledLlmParams = (
  char: Pick<CharacterProfile, 'id' | 'showThinkingChain' | 'activeMsg2Config'>,
  api: Pick<APIConfig, 'baseUrl' | 'model' | 'temperature' | 'maxTokens' | 'reasoningEffort'>,
  staleWorker = false,
): DialogueLlmParams => {
  const env = scheduledToolEnv?.(char.id) ?? { cloudMcp: false, nativeTools: true };
  return resolveDialogueLlmParams({
    api,
    thinkingActive: !!char.showThinkingChain,
    legacyToolModeActive: env.cloudMcp,
    amsg2ToolsInjected: isAmsg2EnabledForChar(char as CharacterProfile) && env.nativeTools,
    staleWorker,
  });
};
