/**
 * 应用内锁标签的容错解析 —— 纯函数，零依赖（连 type import 都没有），浏览器与
 * Cloudflare Worker 共用同一份。说明见 docs/app-lock.md。
 *
 * 为什么是叶子文件：云端生成的回复由 Worker 认出标签、转成指令随消息下发，手机再拼回标签
 * 走同一份执行代码。两边各写一份解析的话，前台认得的写法后台不认，同一个角色在聊天里
 * 锁得上、在主动消息里锁不上。同 utils/scheduleChangeParse.ts 是一条路子。
 */

export const APP_LOCK_MAX_MINUTES = 1440;

export type AppLockKind = 'app' | 'chat';

export type AppLockDirective =
    | { op: 'lock'; kind: AppLockKind; target: string; minutes: number; note?: string }
    | { op: 'unlock'; kind?: AppLockKind; target?: string };

export interface ExtractedAppLocks {
    cleanedText: string;
    directives: AppLockDirective[];
    malformedCount: number;
}

// UNLOCK / 解锁 / 解除 必须排在 LOCK / 锁定 前面，否则「UNLOCK」里的「LOCK」不会被整词认到。
const KEYWORD_RE = /^\s*(?:ACTION\s*[:：]\s*)?(UNLOCK|LOCK|解除(?:锁定)?|解锁|上锁|锁定)(?=\s|[:：|｜]|$)/iu;

const KIND_ALIASES: Record<string, AppLockKind> = {
    app: 'app', 应用: 'app',
    chat: 'chat', contact: 'chat', 联系人: 'chat', 聊天: 'chat', 窗口: 'chat', 聊天窗口: 'chat',
};

// 分隔符和括号不能留在字段里：拼回标签时它们会把一段切成两段、或提前闭合标签。
// 解析端也过一遍，保证「解析 → 拼回 → 再解析」得到同一条指令。
const cleanField = (value: string): string => value
    .replace(/[|｜]/gu, '/')
    .replace(/[\[\]【】]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();

const toHalfWidthDigits = (value: string): string =>
    value.replace(/[０-９．]/gu, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));

const parseMinutes = (input: string): number | null => {
    const match = toHalfWidthDigits(input.trim()).match(/^(\d+(?:\.\d+)?)\s*(?:分钟|分|mins?|minutes?|m)?$/iu);
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value <= 0) return null;
    return Math.min(APP_LOCK_MAX_MINUTES, Math.max(1, Math.round(value)));
};

type ParsedBody =
    | { recognized: false }
    | { recognized: true; directive: AppLockDirective | null };

// tagLike：带 `ACTION:` 前缀或用双层括号圈住，看得出是在写标签。只有单层括号、又没有前缀时
// （「【解锁】新成就」「[锁定] 目标」这类叙述里常见的写法），必须整条参数齐全才认，
// 否则原样留在正文里：既不能把正常文字剥掉，更不能把一句「【解锁】」当成解除全部锁。
const parseDirectiveBody = (input: string, tagLike: boolean): ParsedBody => {
    const parsed = parseDirectiveBodyLoose(input);
    if (tagLike || !parsed.recognized) return parsed;
    const full = parsed.directive && (parsed.directive.op === 'lock' || parsed.directive.kind);
    return full ? parsed : { recognized: false };
};

const parseDirectiveBodyLoose = (input: string): ParsedBody => {
    const body = input.replace(/^[\s【\[]+|[\s】\]]+$/gu, '').trim();
    const keyword = body.match(KEYWORD_RE);
    if (!keyword) return { recognized: false };

    const isUnlock = /^(?:unlock|解除|解锁)/iu.test(keyword[1]);
    const rest = body.slice(keyword[0].length).replace(/^\s*[:：|｜]+\s*/u, '').trim();
    const fields = rest ? rest.split(/[|｜]/u).map(f => f.trim()) : [];

    if (isUnlock) {
        if (fields.length === 0) return { recognized: true, directive: { op: 'unlock' } };
        const kind = KIND_ALIASES[fields[0].toLowerCase()];
        const target = cleanField(fields.slice(1).join('/'));
        if (!kind || !target) return { recognized: true, directive: null };
        return { recognized: true, directive: { op: 'unlock', kind, target: target.slice(0, 60) } };
    }

    if (fields.length < 3) return { recognized: true, directive: null };
    const kind = KIND_ALIASES[fields[0].toLowerCase()];
    const target = cleanField(fields[1]);
    const minutes = parseMinutes(fields[2]);
    if (!kind || !target || minutes == null) return { recognized: true, directive: null };
    // 留言显示在遮罩页上；截断异常长输出，避免一条标签撑坏界面。
    const note = cleanField(fields.slice(3).join('/')).slice(0, 120);
    return {
        recognized: true,
        directive: { op: 'lock', kind, target: target.slice(0, 60), minutes, ...(note ? { note } : {}) },
    };
};

/**
 * 从回复里取出应用内锁标签并隐藏标签本身。
 *
 * 正式格式：`[[ACTION:LOCK | app | 彼方 | 45 | 留言]]`、`[[ACTION:UNLOCK]]`。解析端额外接受：
 * 单层 / 中文括号、漏写 `ACTION:`、中文关键字与类型别名、全角竖线与数字、分钟数带单位、
 * 以及带 `ACTION:` 但漏了括号、独占一行的写法。带 `ACTION:` 或双层括号、但参数残缺的计入
 * malformedCount 并从正文剥掉；单层括号又没有前缀的，参数不齐就当普通文字留着。
 */
export const extractAppLockDirectives = (text: string): ExtractedAppLocks => {
    const directives: AppLockDirective[] = [];
    let malformedCount = 0;

    const consumeBody = (body: string, original: string): string => {
        const tagLike = /^\s*(?:\[\[|【【)/u.test(original) || /^[\s【\[]*ACTION\s*[:：]/iu.test(original);
        const parsed = parseDirectiveBody(body, tagLike);
        if (!parsed.recognized) return original;
        if (parsed.directive) directives.push(parsed.directive);
        else malformedCount += 1;
        return '';
    };

    let cleanedText = (text || '').replace(
        /(?:【{1,2}|\[{1,2})([^【】\[\]\r\n]{1,360})(?:】{1,2}|\]{1,2})/gu,
        (whole, body) => consumeBody(body ?? '', whole),
    );

    // 漏括号的兜底只认行首带 `ACTION:` 的写法：「上锁」「解除」这类词在叙述里太常见，
    // 不靠括号或 ACTION 前缀圈住的话，一句「解除了误会」都可能被当成解锁。
    // 空白用 `[ \t]` 而不是 `\s`，免得跨行吞掉下一段正文。
    cleanedText = cleanedText.replace(
        /^[ \t]*(?:【【?|\[\[?)?[ \t]*ACTION[ \t]*[:：][ \t]*(?:UN)?LOCK(?=[ \t]|[:：|｜]|$)[^\r\n]{0,360}/gimu,
        (whole) => consumeBody(whole, whole),
    );

    // 没认出任何标签时原样奉还，连空白都不碰（同 scheduleChangeParse 的理由）。
    if (directives.length === 0 && malformedCount === 0) {
        return { cleanedText: text || '', directives, malformedCount };
    }

    return {
        cleanedText: cleanedText
            .replace(/[ \t]+\r?\n/gu, '\n')
            .replace(/\n{3,}/gu, '\n\n')
            .trim(),
        directives,
        malformedCount,
    };
};

/** 把指令拼回规范标签。云端下发的指令在客户端拼回标签后，和本地回复走同一份执行。 */
export const formatAppLockTag = (directive: AppLockDirective): string => {
    if (directive.op === 'unlock') {
        const target = directive.target ? cleanField(directive.target) : '';
        return directive.kind && target
            ? `[[ACTION:UNLOCK | ${directive.kind} | ${target}]]`
            : '[[ACTION:UNLOCK]]';
    }
    const note = directive.note ? cleanField(directive.note) : '';
    const minutes = Math.min(APP_LOCK_MAX_MINUTES, Math.max(1, Math.round(directive.minutes)));
    return `[[ACTION:LOCK | ${directive.kind} | ${cleanField(directive.target)} | ${minutes}${note ? ` | ${note}` : ''}]]`;
};
