/**
 * 角色发起来电、邀请见面的标签解析。纯函数，零依赖，浏览器与 Cloudflare Worker 共用同一份：
 * 云端生成的回复由 Worker 认出标签、转成指令随消息下发，手机拼回标签后和本地回复走同一套执行。
 * 说明见 docs/character-invites.md。
 */

export type CharInviteDirective =
    | { kind: 'call'; note?: string }
    | { kind: 'meet'; place: string; note?: string };

export interface ExtractedCharInvites {
    cleanedText: string;
    directives: CharInviteDirective[];
    malformedCount: number;
}

const MAX_NOTE = 120;
const MAX_PLACE = 40;

const KINDS: Record<string, CharInviteDirective['kind']> = {
    call: 'call', 打电话: 'call', 来电: 'call',
    meet: 'meet', 邀请见面: 'meet', 见面邀请: 'meet',
};
const KEYWORDS = 'CALL|MEET|打电话|来电|邀请见面|见面邀请';

// 有双层括号或 `ACTION:` 前缀才算标签：「[来电]」「【来电】」这类单层写法在叙述里太常见。
const BRACKETED_RE = new RegExp(
    `(\\[{1,2}|【{1,2})\\s*(ACTION\\s*[:：]\\s*)?(${KEYWORDS})\\s*(?:[:：|｜]([^\\[\\]【】\\r\\n]{0,360}))?(?:\\]{1,2}|】{1,2})`, 'giu');
const BARE_LINE_RE = new RegExp(
    `^[ \\t]*ACTION[ \\t]*[:：][ \\t]*(${KEYWORDS})[ \\t]*(?:[:：|｜]([^\\r\\n]{0,360}))?$`, 'gimu');

// 竖线和括号不能留在字段里：拼回标签时会把一段切成两段，或提前闭合标签。
const cleanField = (value: string, max: number): string => Array.from(value
    .replace(/[|｜]/gu, '/')
    .replace(/[[\]【】]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()).slice(0, max).join('');

const parseBody = (keyword: string, rest: string): CharInviteDirective | null => {
    const kind = KINDS[keyword.toLowerCase()];
    if (kind === 'call') {
        const note = cleanField(rest, MAX_NOTE);
        return { kind, ...(note ? { note } : {}) };
    }
    const [placePart = '', ...noteParts] = rest.split(/[|｜]/u);
    const place = cleanField(placePart, MAX_PLACE);
    const note = cleanField(noteParts.join('/'), MAX_NOTE);
    return place ? { kind, place, ...(note ? { note } : {}) } : null;
};

/** 正式格式：`[[ACTION:CALL | 理由]]`、`[[ACTION:MEET | 地点 | 一句话]]`。没有地点的见面邀请算写坏，剥掉、不执行。 */
export const extractCharInviteDirectives = (text: string): ExtractedCharInvites => {
    const directives: CharInviteDirective[] = [];
    let malformedCount = 0;
    const consume = (keyword: string, rest: string): string => {
        const directive = parseBody(keyword, rest);
        if (directive) directives.push(directive);
        else malformedCount += 1;
        return '';
    };
    const cleaned = (text || '')
        .replace(BRACKETED_RE, (whole, open: string, prefix: string | undefined, keyword: string, rest: string | undefined) =>
            open.length === 2 || prefix ? consume(keyword, rest ?? '') : whole)
        .replace(BARE_LINE_RE, (_whole, keyword: string, rest: string | undefined) => consume(keyword, rest ?? ''));
    // 没认出标签时原样奉还，连空白都不碰。
    if (!directives.length && !malformedCount) return { cleanedText: text || '', directives, malformedCount };
    return {
        cleanedText: cleaned.replace(/[ \t]+\r?\n/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim(),
        directives,
        malformedCount,
    };
};

/** 把指令拼回规范标签。 */
export const formatCharInviteTag = (directive: CharInviteDirective): string => {
    const note = cleanField(directive.note ?? '', MAX_NOTE);
    const fields = directive.kind === 'call'
        ? ['ACTION:CALL', note]
        : ['ACTION:MEET', cleanField(directive.place, MAX_PLACE), note];
    return `[[${fields.filter(Boolean).join(' | ')}]]`;
};
