/**
 * 「达到输出上限」的统一识别与文案。叶子文件（只引纯函数的 assistantThinking），任何地方都能引。
 *
 * 各家接口对同一件事的叫法不同：OpenAI 兼容 `finish_reason: "length"`、部分中转原样透传
 * `"max_tokens"`、Anthropic 原生 `stop_reason: "max_tokens"`（anthropicApi.ts 已映射成 length）、
 * Gemini `MAX_TOKENS`、还有 `max_output_tokens`。新调用点一律用这里的判断，不要自己比 `'length'`。
 *
 * 公共层（safeApi.ts）在「正文为空、没有 tool_calls、结束原因是上限」时抛 OutputLimitError，
 * 见 docs/api-call-log.md「达到输出上限且没有正文」。
 *
 * 读正文的口径与 safeApi.extractContent 一致。
 */

import { readAssistantMessage, splitInlineThinking } from './assistantThinking';

const OUTPUT_LIMIT_REASONS = new Set(['length', 'max_tokens', 'max_output_tokens']);

/** 结束原因是不是「达到输出上限」。大小写不敏感。 */
export function isOutputLimitReason(reason: unknown): boolean {
    return typeof reason === 'string' && OUTPUT_LIMIT_REASONS.has(reason.trim().toLowerCase());
}

/** 从 OpenAI 形状的响应里读结束原因：choices[0].finish_reason，没有时看 native_finish_reason。 */
export function readFinishReason(data: any): string | undefined {
    const choice = data?.choices?.[0];
    const reason = choice?.finish_reason || choice?.native_finish_reason;
    return typeof reason === 'string' && reason ? reason : undefined;
}

/**
 * 这份 OpenAI 形状的响应是不是「达到输出上限，正文为空，也没有 tool_calls」。
 * 只有思考、没有正文也算空。正文非空（话说到一半）不算，那份内容还能用。
 */
export function isEmptyCompletionAtOutputLimit(data: any): boolean {
    const choice = data?.choices?.[0];
    if (!choice || !isOutputLimitReason(readFinishReason(data))) return false;
    const message = choice.message ?? choice.delta;
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return false;
    return !splitInlineThinking(readAssistantMessage(message).content).content.trim();
}

/**
 * 代码里写死的输出上限（max_tokens）不低于这个数。带思考的模型把思考也算进上限，写小了思考就把额度用光、
 * 正文一个字都没有。上限只管「最多能写多少」，调大不会让不思考的模型多写；回答多长靠各自的提示词约束。
 * 只管功能自己的默认值：用户在设置里填的上限（如「最大生成 Token」）怎么用见 taskMaxTokens。
 * 接口本身对这个参数有更小的限制、或已经关掉思考的专用接口可以例外，例外登记在 outputLimit.test.ts 的守卫里。
 */
export const MIN_FIXED_OUTPUT_TOKENS = 4000;

/** taskMaxTokens 要的两个字段。把配置收窄成几个字段再往下传的地方，这两个要一起带上。 */
export interface OutputLimitSource {
    maxTokens?: number;
    /**
     * maxTokens 从哪来，由各解析函数写上；不带就是所跟随的主 API 或角色 API 自己填的。
     * - own：这项功能自己的 API 面板里填的。
     * - inherited：正在用的这套连接没填，数是从主 API 借来的。两边可能是不同的接口，主 API 放得下的数这边未必放得下。
     */
    maxTokensSource?: 'own' | 'inherited';
}

/**
 * 一项功能这次请求发多大的 max_tokens。各功能只报自己默认需要多少（defaultTokens），不直接把数写进请求体。
 * - 自己的 API 面板填了：按填的发。
 * - 跟随主 API 或角色 API：取「填的」和「默认」里大的。那个数是照聊天回复填的，填小了不该把日程、归档
 *   这类长输出截断；填大了说明接口放得下，一起放开。
 * - 都没填，或只有主 API 填了、而这次用的是另一套连接：用默认。
 * 聊天、见面、通话这类角色回复用 dialogueMaxTokens（填多少就是多少），记忆整理用 withMemoryLlmParams。
 */
export function taskMaxTokens(api: OutputLimitSource, defaultTokens: number): number {
    const set = Number.isSafeInteger(api.maxTokens) && api.maxTokens! > 0 ? api.maxTokens! : undefined;
    if (set === undefined || api.maxTokensSource === 'inherited') return defaultTokens;
    return api.maxTokensSource === 'own' ? set : Math.max(set, defaultTokens);
}

/**
 * 本来就不带 max_tokens 的功能（查手机、彼方、家园等，长度由接口自己定）用这个：自己的 API 面板填了才带上，
 * 没填或跟随主 API 时照旧不带，免得给原来不设限的输出套上一个照聊天填的数。展开进请求体。
 */
export function ownOutputLimit(api: OutputLimitSource): { max_tokens?: number } {
    return api.maxTokensSource === 'own' && api.maxTokens ? { max_tokens: api.maxTokens } : {};
}

/**
 * 写整份长文时，Anthropic 原生接口默认发多大的 max_tokens。它是原生接口的必填项，思考也算在里面；
 * 只是上限，调大不多计费。4.5 及以后的 Claude 单次最多能写 64K～128K，取都放得下的 64000；
 * 非流式时连接一直没有数据，写得太久会被中途断开，所以取 16000。认不出的模型用协议转换层原来的 8000，免得超过它的上限被拒。
 */
export function nativeLongOutputTokens(model: string, stream: boolean): number {
    if (!/(?:opus|sonnet|haiku)[-.](?:4[-.][5-9]|[5-9])(?!\d)|(?:fable|mythos)[-.]5(?!\d)/i.test(model)) return 8000;
    return stream ? 64000 : 16000;
}

/** 协同设置里的「单次最大输出」最少按这个数发：填得更小，一份作品都写不完。 */
export const MIN_COLLABORATION_OUTPUT_TOKENS = 8000;

/**
 * 协同工作正文发多大的 max_tokens，展开进请求体。只看协同自己的「单次最大输出」（filled），
 * 不读主 API、角色 API、预设和协同单独配置的接口里的「最大生成 Token」：那些数是照聊天回复填的，会把作品截断。
 * 没填时，Anthropic 原生接口必须带，按型号给；其他接口不带，由接口自己定。
 */
export function collaborationOutputLimit(
    filled: number | undefined, { native, model, stream }: { native: boolean; model: string; stream: boolean },
): { max_tokens?: number } {
    if (Number.isSafeInteger(filled) && filled! > 0) return { max_tokens: Math.max(MIN_COLLABORATION_OUTPUT_TOKENS, filled!) };
    return native ? { max_tokens: nativeLongOutputTokens(model, stream) } : {};
}

/**
 * 这次请求的上限归哪里调，由发请求的一方写在 ApiCallMeta 上。不写就是 API 配置「高级」里的「最大生成 Token」。
 * 上限太小（没写完、没写出正文、测试连接）和太大（服务商拒绝）的提示都按它说去处，见 outputLimitAdvice。
 */
export type OutputLimitOwner = 'collaboration';

/** native：走的是 Anthropic 原生接口。它必须带上限，清空那一项反而会发更大的默认值，所以不建议清空。 */
export function outputLimitAdvice(problem: 'small' | 'rejected', owner?: OutputLimitOwner, native = false): string {
    if (owner === 'collaboration') {
        return problem === 'small'
            ? '可在协同设置中为「单次最大输出」填写更大的数值，或调低、关闭思考。'
            : `该模型不接受当前的输出上限。请在协同设置中将「单次最大输出」改为 ${MIN_COLLABORATION_OUTPUT_TOKENS}（最低值）；仍不接受时，请${native ? '' : '清空此项，或'}更换模型。`;
    }
    return problem === 'small'
        ? '可调低思考或调大「最大生成 Token」。'
        : '该模型不接受当前的输出上限。请在 API 配置的「高级」中调小「最大生成 Token」，或留空使用默认值。';
}

/** 识别文案用的固定片段：自检（errorSelfCheck）按它认出这类错误，改文案时别动这几个字。 */
export const OUTPUT_LIMIT_MARKER = '输出上限（max_tokens）太小';

function limitPart(maxTokens?: number): string {
    return Number.isFinite(maxTokens) && Number(maxTokens) > 0 ? `（本次为 ${Math.floor(Number(maxTokens))}）` : '';
}

/**
 * 通用文案：公共层统一抛的就是它。走公共层的功能，上限有的来自用户能调的设置、有的写死在代码里，
 * 所以两条路都给：调思考对两种都有用，调设置对前一种有用，调过还出现就是写死的太小，请用户反馈。
 * 不把数值写进文案（数值在错误的 maxTokens 字段上）：用户可能填 400、429、502 这种数，
 * 别处按报错文字里的状态码判断要不要重试 / 降级（如 shouldRetryMcpWithoutTools），会被误触发。
 */
export function outputLimitMessage(owner?: OutputLimitOwner): string {
    const cause = `模型未写出正文：${OUTPUT_LIMIT_MARKER}，带思考的模型会优先将额度用于思考。`;
    if (owner) return `${cause}${outputLimitAdvice('small', owner)}调整后仍然出现，请向我们反馈。`;
    return cause
        + '可调低或关闭思考，或在 API 配置的「高级」中调大「最大生成 Token」；调整后仍然出现，请向我们反馈。';
}

/**
 * 推送横幅用的短句（主动消息 2.0 即时对话没写出回复时 Worker 直发的那条失败通知）。横幅放不下整段，
 * 详细的说法在聊天里那条系统消息上（outputLimitMessage）。
 */
export function outputLimitPushMessage(): string {
    return `模型未生成回复：${OUTPUT_LIMIT_MARKER}，${outputLimitAdvice('small')}`;
}

/** 短版文案里说明「上限写死、设置调不了」的那句。只用来写文案，识别走 isFixedOutputLimitText。 */
export const OUTPUT_LIMIT_FIXED_MARKER = '此功能的上限是固定的';

/**
 * 这段报错说的是不是「上限写死在功能里」。报错过了 Worker 或存进记录就只剩文字，只能按文字认。
 * 「这项功能」是 2026-12-22 之前的说法，还没更新的 Worker 和旧记录里仍是它；再改文案时把旧说法留在这里。
 */
export function isFixedOutputLimitText(text: string): boolean {
    return text.includes(OUTPUT_LIMIT_FIXED_MARKER) || text.includes('这项功能的上限是固定的');
}

/**
 * 一句话的短提示：提示条（toast）这类停几秒就消失的地方用。完整说明由报错日志进「查看报错」的自检。
 * fixed：这次的上限写死在功能里（错误上的 fixedLimit），不提用户调不到的设置。
 * 普通版与推送横幅同一句；推送那句由 Worker 打包，这里直接复用、不另写一份。
 */
export function outputLimitShortMessage(fixed = false, owner?: OutputLimitOwner): string {
    if (owner) return `模型未生成回复：${OUTPUT_LIMIT_MARKER}，${outputLimitAdvice('small', owner)}`;
    return fixed
        ? `模型未生成回复：${OUTPUT_LIMIT_MARKER}，${OUTPUT_LIMIT_FIXED_MARKER}，可调低或关闭思考。`
        : outputLimitPushMessage();
}

/** 报错只剩文字时，认出上限是协同自己的设置：outputLimitMessage 里写着那一项的名字。 */
export function outputLimitOwnerOfText(text: string): OutputLimitOwner | undefined {
    return text.includes('「单次最大输出」') ? 'collaboration' : undefined;
}

/** 私聊里落的那条系统消息：只说原因和完整说明在哪，完整说明由同时弹出的报错自检给（不在聊天里再说一遍）。 */
export function outputLimitChatNote(): string {
    return `[未生成回复：${OUTPUT_LIMIT_MARKER}。调整方法见顶部「查看报错」]`;
}

/** 短版本：上限是代码写死、用户调不了的调用点用。写死的都是四位数，带上数值不会撞状态码。 */
export function outputLimitMessageFixed(maxTokens?: number): string {
    return `模型未写出正文：${OUTPUT_LIMIT_MARKER}${limitPart(maxTokens)}，带思考的模型会优先将额度用于思考。`
        + `${OUTPUT_LIMIT_FIXED_MARKER}，可调低或关闭思考；如仍出现，请向我们反馈。`;
}

export interface OutputLimitError extends Error {
    __sullyOutputLimit: true;
    maxTokens?: number;
    /** 这次的上限写死在功能里（调用方声明的），消息是短版文案。 */
    fixedLimit?: true;
    /** 上限归哪里调，来自这次请求的 ApiCallMeta。 */
    limitOwner?: OutputLimitOwner;
}

export function createOutputLimitError(options: { maxTokens?: number; message?: string; fixed?: boolean; owner?: OutputLimitOwner } = {}): OutputLimitError {
    const { maxTokens, fixed, owner } = options;
    return Object.assign(new Error(options.message ?? (fixed ? outputLimitMessageFixed(maxTokens) : outputLimitMessage(owner))), {
        __sullyOutputLimit: true as const,
        ...(Number.isFinite(maxTokens) ? { maxTokens } : {}),
        ...(fixed ? { fixedLimit: true as const } : {}),
        ...(owner ? { limitOwner: owner } : {}),
    });
}

export function isOutputLimitError(error: unknown): error is OutputLimitError {
    return (error as { __sullyOutputLimit?: unknown } | null)?.__sullyOutputLimit === true;
}

/**
 * 提示条（toast）兜底：文字里出现整段的输出上限说明（通用版或短版）就换成一句话的短提示，其余原样。
 * 提示条只停三秒左右，读不完整段；完整说明靠调用点把原错误 console.error 出去，进「查看报错」的自检。
 * OSContext 的 addToast 统一过一遍，各处「X 失败：${e.message}」不用逐个改。
 */
export function shortenOutputLimitText(text: string): string {
    if (typeof text !== 'string' || !text.includes(OUTPUT_LIMIT_MARKER)) return text;
    // 两种版本都是「模型未写出正文：<片段>……请向我们反馈。」这一整段；「没有写出」是旧 Worker 和旧记录里的说法
    return text.replace(new RegExp(`模型(?:未|没有)写出正文：${OUTPUT_LIMIT_MARKER}[^\\n]*?请向我们反馈。`, 'g'),
        (message) => outputLimitShortMessage(isFixedOutputLimitText(message), outputLimitOwnerOfText(message)));
}

/** 请求体里的 max_tokens（或 max_completion_tokens）；拿不到返回 undefined。 */
export function readRequestMaxTokens(body: unknown): number | undefined {
    if (typeof body !== 'string') return undefined;
    try {
        const parsed = JSON.parse(body);
        const value = Number(parsed?.max_tokens ?? parsed?.max_completion_tokens);
        return Number.isFinite(value) && value > 0 ? value : undefined;
    } catch {
        return undefined;
    }
}

/**
 * 设置页「测试连接」专用：接口是通的，问题只在上限。
 * 写成函数：errorSelfCheck 会被打进 worker bundle，顶层拼出来的常量摇不掉。
 */
export function outputLimitTestMessage(owner?: OutputLimitOwner): string {
    if (owner) return `接口连通，但${OUTPUT_LIMIT_MARKER}，模型未写出正文。${outputLimitAdvice('small', owner)}调整后仍然出现，请向我们反馈。`;
    return `接口连通，但${OUTPUT_LIMIT_MARKER}，模型未写出正文。可调低或关闭思考，或在「高级」中调大「最大生成 Token」后重新测试；调整后仍然出现，请向我们反馈。`;
}

// ─── 有正文、但话说到一半就达到上限（回复被截断）───
// 这不算失败：内容照常保留、照常显示，只在界面上标一句。见 docs/api-call-log.md「回复被截断」。

/**
 * 这份 OpenAI 形状的响应是不是「有正文，结束原因是达到输出上限」，即话说到一半被截断。
 * 带 tool_calls 的中间轮不算；正文为空的归 isEmptyCompletionAtOutputLimit；只有思考被截断、正文完整的，
 * 结束原因不会是上限，也不算。
 */
export function isTruncatedCompletionAtOutputLimit(data: any): boolean {
    const choice = data?.choices?.[0];
    if (!choice || !isOutputLimitReason(readFinishReason(data))) return false;
    const message = choice.message ?? choice.delta;
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return false;
    return !!splitInlineThinking(readAssistantMessage(message).content).content.trim();
}

/**
 * 被截断时界面上的统一短说明（气泡下的小字、提示、调用记录都用它）。
 * 含「回复被截断」这几个字：查看报错的自检按它归到「回复被截断，多半是输出上限不够」。
 * 写成函数：本文件会被打进 worker bundle 的文件引用，函数没人用时能摇掉。
 */
export function outputLimitTruncatedNote(): string {
    return '达到输出上限（max_tokens），回复被截断';
}

/** 能展开、能点开的地方配的去处提示（上限来自用户能调的设置时用）。 */
export function outputLimitTruncatedHint(): string {
    return '可在 API 配置的「高级」中调大「最大生成 Token」，或调低、关闭思考。';
}

/**
 * 回复被截断、这份内容不能用时的一句话：要求返回 JSON 的任务因截断而解析失败（替换「格式无法解析，请重试」，
 * 被截断时原样重试没用），或记忆归档拿到半句摘要、不存。直接说原因和去处。
 * fixed：上限写死在功能里。含「回复被截断」，自检据此归类。
 */
export function outputLimitIncompleteMessage(fixed = false): string {
    return `${outputLimitTruncatedNote()}，内容不完整。`
        + (fixed ? `${OUTPUT_LIMIT_FIXED_MARKER}，可以调低或关闭思考。` : '可以调低思考或调大「最大生成 Token」。');
}

/**
 * 要求返回 JSON 等结构化结果的任务解析失败时，接在原报错后面：结束原因是达到上限就返回
 * 「（达到输出上限（max_tokens），回复被截断）」，否则空串，原报错一字不变。
 * 正文为空的也一并说明（声明了空正文可接受的调用点会走到这里）；带 tool_calls 的不算。
 */
export function describeOutputLimit(data: any): string {
    const message = data?.choices?.[0]?.message ?? data?.choices?.[0]?.delta;
    if (!isOutputLimitReason(readFinishReason(data))) return '';
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) return '';
    return `（${outputLimitTruncatedNote()}）`;
}

