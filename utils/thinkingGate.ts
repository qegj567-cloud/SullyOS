/**
 * 思考链参数（thinking / reasoning_effort）能不能和 tools 一起发。
 *
 * 背景：有的 Gemini 兼容接口收到 thinking 参数 + tools 会直接 400 INVALID_ARGUMENT，
 * 表现是「开了思考链的角色一用工具就报错，换个没开思考链的角色就好」。
 *
 * 两类工具的处理不一样：
 *  - 小程序点单 / 瑞幸聊天 / 通用 MCP：用户主动进入的模式，一律思考链让步（既有惯例，
 *    只影响这一轮对话）。
 *  - 主动消息 2.0：配了 worker 就常驻在每一轮请求里。要是也一刀切让步，等于所有配过
 *    worker 的角色永久失去思考链——代价比偶发 400 大得多。所以只对真会打回的渠道让步。
 */

/**
 * 这个渠道会不会因为「thinking + tools 同发」打回请求。
 * 目前只有 Gemini 系确认会（含各种带前缀的中转名，如 google/gemini-2.0-flash）。
 * 以后发现别的渠道也炸，往这里加就行。
 */
export const modelRejectsThinkingWithTools = (model: string): boolean =>
  /gemini/i.test(model || '');

/**
 * 用户指定了推理强度，这一轮又带着工具时，要不要放弃强度。强度为「自动」时不看这一条。
 *  - Gemini 一律照发：强度是用户亲手选的，悄悄不发就等于设置失效。少数接口不收，由公共网络出口
 *    去掉强度重发（thinkingCompat.ts）。例外是交给旧 Worker 的请求：它认不出笼统的拒收，不会重发，
 *    整条主动消息会失败，所以让步。
 *  - 点单、MCP：其余模型让步。
 *  - 主动消息 2.0 的常驻工具：只有 GPT-5.4 起的 OpenAI 模型让步，它们在 /chat/completions 带工具时
 *    reasoning_effort 只能是 none。
 */
export const effortBlockedByTools = (input: {
  model: string;
  /** 点单 / MCP，或应用自己给请求带了工具。 */
  toolModeActive: boolean;
  amsg2ToolsInjected?: boolean;
  /** 这一轮交给不会去掉强度重发的旧 Worker（activeMsgClient 的 workerRetriesRejectedEffort）。 */
  staleWorker?: boolean;
}): boolean => {
  if (/gemini/i.test(input.model)) return !!input.staleWorker && (input.toolModeActive || !!input.amsg2ToolsInjected);
  return input.toolModeActive
    || (!!input.amsg2ToolsInjected && /\bgpt-?(?:5\.(?:[4-9]|\d\d)|[6-9])/i.test(input.model));
};

export const shouldSendThinkingParams = (input: {
  /** 用户在角色设置里开的「思考过程展示」。 */
  thinkingActive: boolean;
  /** 小程序 / 瑞幸聊天 / 通用 MCP 这类用户主动进入的工具模式。 */
  legacyToolModeActive: boolean;
  /** 本轮是否注入了主动消息 2.0 的排程工具。 */
  amsg2ToolsInjected: boolean;
  model: string;
}): boolean => {
  if (!input.thinkingActive) return false;
  if (input.legacyToolModeActive) return false;
  if (input.amsg2ToolsInjected && modelRejectsThinkingWithTools(input.model)) return false;
  return true;
};
