// 会随票存档，也会复制给用户。错误原文可能含有私聊、接口地址或密钥，只保留分类和状态码。
const messages = {
    network: '没连上接口，请检查网络和 API 地址后重试。',
    timeout: '等待回复超时，请稍后重试，或换用响应更快的模型。',
    api: '接口返回错误，请查看设置里的 API 调用记录，确认服务可用后重试。',
    auth: '接口拒绝访问，请检查 API 密钥和模型访问权限。',
    quota: '可用额度不足，请检查 API 余额和用量上限。',
    rate: '接口限制了请求频率，请稍等一会儿再重试。',
    contextLimit: '请求超出模型的上下文容量，请换用上下文更长的模型，或精简角色和世界书内容。',
    maxTokens: '接口不接受当前的输出上限，请按模型支持的范围调整 API 输出上限。',
    limit: '回复达到了输出上限。已写好的部分会保留。如果 API 输出上限设得较低，可先调高再重试。',
    blocked: '模型拒绝了这次请求或拦截了回复，请检查输入内容和模型限制。',
    empty: '接口没有返回可用正文，请重试或检查模型能否正常回复。',
    stream: '流式回复中断或没有有效数据，请检查网络和接口的流式支持后重试。',
    format: '模型回复的格式无法识别，请重试或换用支持 JSON 输出的模型。',
    json: '接口未返回有效的 JSON 数据，请检查 API 地址和接口类型。',
    plan: '模型没按要求给出回忆清单，或清单里的编号无法匹配。已写好的内容会保留，请先重试这一步。',
    opening: '开场对话不完整，请重试。',
    shop: '双人百货的商品或对话不完整，请重试。',
    portrait: '研究所的观察记录或对话不完整，请重试。',
    cinema: '电影院的短片或对话不完整，请重试。',
    awards: '颁奖台的奖项或对话不完整，请重试。',
    theatre: '木偶戏的剧本或对话不完整，请重试。',
    letter: '回信内容不完整，请重试。',
    window: '窗边的旁白或对话不完整，请重试。',
    memory: '准备角色资料或记忆时出错，请重新打开特别时光后重试。',
    storage: '未能确认进度已保存，请检查本机剩余空间和存储权限后重试。',
    capture: '请先到「设置 → API 调用记录」关闭「本次发送统计」，再回来重试。此步尚未请求模型。',
    setup: '请检查角色使用的 API 地址、模型名称和请求参数是否与接口匹配。',
    interrupted: '上次生成未完成，没有留下具体原因。可以单独重试这一步。',
};

export type IssueCode = keyof typeof messages;
export type FifthIssue = { code: IssueCode; status?: number };

function isStatus(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;
}

export function validIssue(value: unknown): value is FifthIssue {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) return false;
    if (Reflect.ownKeys(value).some(k => k !== 'code' && k !== 'status')) return false;
    const code = Object.getOwnPropertyDescriptor(value, 'code')?.value;
    return typeof code === 'string' && Object.hasOwn(messages, code) &&
        (!('status' in value) || isStatus(Object.getOwnPropertyDescriptor(value, 'status')?.value));
}

export function issueText(issue: FifthIssue): string {
    if (!validIssue(issue)) return messages.api;
    return messages[issue.code] + (issue.status ? '（HTTP ' + issue.status + '）' : '');
}

function fields(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function apiIssue(error: unknown, status?: number): FifthIssue {
    const outer = fields(error);
    const inner = fields(outer.error);
    // 有些服务商在 HTTP 200 的响应体或 SSE 帧中才给出错误码。
    const upstream = [outer.httpStatus, inner.status, inner.code, outer.status, outer.code]
        .map(n => typeof n === 'string' && /^\d{3}$/.test(n) ? Number(n) : n)
        .filter(isStatus);
    const http = isStatus(status) && status >= 400 ? status : upstream.find(n => n >= 400) ?? status ?? upstream[0];
    const result = (code: IssueCode): FifthIssue => isStatus(http) ? { code, status: http } : { code };
    const text = [error, outer.error, ...[outer, inner].flatMap(e =>
        [e.name, e.code, e.status, e.type, e.param, e.message, e.msg, e.detail])]
        .filter((v): v is string => typeof v === 'string')
        .map(v => v.slice(0, 2048)).join(' ').toLowerCase();

    if (outer.__sullyOutputLimit) return result('limit');
    // safeResponseJson 会在解析错误后附上原文预览，不用预览里的关键词判断业务错误。
    if (error instanceof Error && /^API返回了(?:无效JSON|HTML而非JSON|空响应)/i.test(error.message)) {
        if (isStatus(http) && http >= 400) return apiIssue(null,http);
        return result(error.message.startsWith('API返回了空响应')?'empty':'json');
    }
    if (error instanceof Error && /^API流式响应未返回有效数据/.test(error.message)) return result('stream');
    if (http === 401 || /invalid.api.key|unauthorized|authentication.error|密钥无效|无效的令牌/.test(text)) return result('auth');
    if (http === 402 || /insufficient.(quota|balance|credits)|exceeded your current quota|billing.hard.limit|credit balance|余额不足|额度不足|欠费/.test(text)) return result('quota');
    if (http === 413 || /context.length|context.window|prompt is too long|input.{0,30}(too long|exceeds)|too many input tokens|上下文.{0,10}(超|长)|超[过出].{0,10}上下文|输入过长/.test(text)) return result('contextLimit');
    if (/max[ _]?(?:completion[ _]?|output[ _]?)?tokens|最大输出|输出上限/.test(text)) return result('maxTokens');
    if (/content.filter|content.policy|safety|prohibited.content|blocked.prompt|内容审核|安全策略/.test(text)) return result('blocked');
    if (http === 403 || /permission.denied|forbidden|无权访问/.test(text)) return result('auth');
    if (http === 429 || /rate.limit|too many requests|请求过于频繁|限流/.test(text)) return result('rate');
    if (http === 408 || http === 504 || http === 524 || /timeout|timed out|aborterror|超时/.test(text)) return result('timeout');
    if (http === 404 || /model.{0,80}(not.found|does not exist|not supported|unavailable)|invalid.model|unsupported.parameter|invalid.argument|模型不存在|不支持的模型|参数错误/.test(text)) return result('setup');
    if (outer.__sullyUpstreamStreamError) return result('api');
    if (/流式响应未返回有效数据|流式连接提前结束|空流|stream.{0,16}(interrupted|terminated|closed)|message_stop/.test(text)) return result('stream');
    if (/空响应|empty response/.test(text)) return result('empty');
    if (/无效json|html而非json|无效 messages 响应|syntaxerror|invalid json|^\s*<(?:html|!doctype)/.test(text)) return result('json');
    if (/failed to fetch|fetch failed|networkerror|network request failed|load failed|econnreset|网络错误/.test(text)) return result(http === 200 ? 'stream' : 'network');
    return result('api');
}
