// 群聊 LLM 输出解析：严格 JSON → 逐对象恢复 → 按群成员姓名恢复正文。
// 纯函数、无副作用，便于 vitest 直测。

import { readAssistantMessage, readAssistantThinking, splitInlineThinking } from '../assistantThinking';

export interface DirectorAction {
    charId: string;
    content: string;
    /** 这位成员此刻心里想的（心象）：导演模式来自 JSON 的 psyche 字段，轮询模式来自思考内容。不进正文。 */
    psyche?: string;
}

/** 导演模式 JSON 里承载成员心象的字段名，提示词与解析共用。 */
export const GROUP_PSYCHE_FIELD = 'psyche';

/**
 * 剥掉模型输出外面的包装：
 * - 思考块 <think> / <thinking> / <thought>（含没写完就断掉的，和私聊共用 splitInlineThinking）：推理模型和用户世界书里的
 *   CoT 都会让模型先想一段，不剥的话会被当成群聊发言，或者里面打的草稿被当成正式输出。
 * - markdown 代码围栏（```json / ```yaml / ``` 等），LLM 很爱裹这个。
 */
const stripFences = (raw: string): string =>
    splitInlineThinking(String(raw ?? '')).content
        .replace(/```[a-zA-Z]*\r?\n?/g, '')
        .replace(/```/g, '')
        .trim();

/** 逐字段规整导演动作：charId 强转 string，content 非 string 时兜底转换，空的丢弃 */
const normalizeAction = (a: any): DirectorAction | null => {
    if (!a || typeof a !== 'object') return null;
    const charId = a.charId == null ? '' : String(a.charId).trim();
    const content = (typeof a.content === 'string' ? a.content : String(a.content ?? '')).trim();
    // 正文为空时整条丢弃，心象不能顶替正文（docs/thinking-response.md）。
    if (!charId || !content) return null;
    const psyche = typeof a[GROUP_PSYCHE_FIELD] === 'string' ? a[GROUP_PSYCHE_FIELD].trim() : '';
    return psyche ? { charId, content, psyche } : { charId, content };
};

/**
 * 导演模式流式预览：从「到目前为止收到的全文」里取出顶层 JSON 数组中已经完整的元素。
 * 每次全量重扫（safeFetchJson 重试会让全文从头累计）；字符串里的括号、转义引号不算结构，
 * 没凑齐的最后一个元素不吐出。整包收完时结果与 parseDirectorActions 的严格层一致；
 * 逐对象抢救、按名字恢复只在落库时做，预览宁缺毋滥。
 */
export function extractStreamingDirectorActions(fullText: string): DirectorAction[] {
    const text = stripFences(fullText);
    const start = text.indexOf('[');
    if (start < 0) return [];
    const actions: DirectorAction[] = [];
    let depth = 0;
    let inString = false;
    let escaped = false;
    let elementStart = -1;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') {
            inString = true;
        } else if (ch === '[' || ch === '{') {
            depth++;
            if (depth === 2 && ch === '{') elementStart = i;
        } else if (ch === ']' || ch === '}') {
            depth--;
            if (depth === 1 && ch === '}' && elementStart >= 0) {
                try {
                    const action = normalizeAction(JSON.parse(text.slice(elementStart, i + 1)));
                    if (action) actions.push(action);
                } catch { /* 坏掉的元素不预览，落库时由抢救层处理 */ }
                elementStart = -1;
            }
            if (depth <= 0) break;
        }
    }
    return actions;
}

/**
 * 解析导演模式输出的 JSON 动作数组。
 * 第一层（严格）：剥围栏 → 截取最外层 [ ... ] → JSON.parse 整体。
 * 第二层（宽松）：正则逐个抠出含 "charId" 的对象逐个 parse，能救一个是一个。
 * 第三层：由调用方传入群成员，按唯一姓名识别「名字：正文」；不猜无署名内容的作者。
 * 皆空时返回 []，由调用方决定是否提示用户。
 */
export function parseDirectorActions(raw: string, members: ReadonlyArray<{id: string; name: string}> = []): DirectorAction[] {
    const text = stripFences(raw);
    if (!text) return [];

    const first = text.indexOf('[');
    const last = text.lastIndexOf(']');
    if (first !== -1 && last > first) {
        try {
            const arr = JSON.parse(text.substring(first, last + 1));
            if (Array.isArray(arr)) {
                const normalized = arr.map(normalizeAction).filter((a): a is DirectorAction => a !== null);
                if (normalized.length > 0) return normalized;
            }
        } catch { /* 掉进第二层 */ }
    }

    const objMatches = text.match(/\{[^{}]*?["']charId["'][\s\S]*?\}/g) || [];
    const rescued: DirectorAction[] = [];
    for (const m of objMatches) {
        try {
            const action = normalizeAction(JSON.parse(m));
            if (action) rescued.push(action);
        } catch { /* 这个对象坏了，跳过它救别的 */ }
    }
    if (rescued.length) return rescued;
    return parseNamedDialogue(text, members);
}

/** Recover history-shaped replies only when the speaker is an unambiguous member.
 * Never assign unlabelled prose, user turns, or reasoning to an arbitrary character.
 */
function parseNamedDialogue(text: string, members: ReadonlyArray<{id: string; name: string}>): DirectorAction[] {
    const names = new Map<string, string | null>();
    for (const member of members) {
        const name = member.name.trim();
        if (name) names.set(name, names.has(name) ? null : member.id);
    }
    const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const alternatives = [...names.keys()].sort((a, b) => b.length - a.length).map(escape).join('|');
    if (!alternatives) return [];
    // A model may put several [Name: content] bubbles on one line.
    const lines = text.replace(new RegExp(`\\[(${alternatives})[：:]`, 'g'), '\n[$1：')
        .replace(/\[(?:约\s*)?\d+\s*(?:秒|分钟|小时|天)前\]\s*/g, '\n')
        .replace(/\[([^\]\n]+?)\s+引用了\s+([^\]\n]+?)说的「([\s\S]*?)」\s*[，,]?\s*并回复了\s*↓\]/g,
            '\n$1：[[QUOTE: $3]]\n')
        .split(/\r?\n/);
    const header = new RegExp(`^\\[?(${alternatives})[：:]\\s*([\\s\\S]*)$`);
    const actions: DirectorAction[] = [];
    let current: DirectorAction | undefined;
    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        const match = line.match(header);
        if (match) {
            const charId = names.get(match[1]);
            current = undefined;
            if (!charId) continue;
            const content = (line.startsWith('[') ? match[2].replace(/\]$/, '') : match[2]).trim();
            const previous = actions[actions.length - 1];
            // Keep a recovered quote attached to the next bubble from its author.
            if (previous?.charId === charId && /^\[\[QUOTE: [\s\S]*\]\]$/.test(previous.content)) {
                previous.content += '\n' + content;
                current = previous;
            } else {
                current = {charId, content};
                actions.push(current);
            }
        } else if (/^\[?[^：:\n]{1,80}[：:]/.test(line)) {
            current = undefined; // Unknown speaker / user: do not absorb into last member.
        } else if (current) {
            current.content += '\n' + line;
        }
    }
    return actions.filter(action => action.content && !/^\[\[QUOTE: [\s\S]*\]\]$/.test(action.content));
}

/**
 * 轮询模式单个成员的输出清理：剥思考块 / 围栏 / [[SKIP]]，再剥模型自作主张加的
 * 「名字：」前缀（提示词禁止了，但仍要兜底；放在剥思考块之后，前缀才露得出来）。
 * 剥净后没剩正文 = 本轮跳过该成员。
 */
export function stripSkipMarker(raw: string, speakerName = ''): { skipped: boolean; content: string } {
    let content = stripFences(raw).replace(/\[\[\s*SKIP\s*\]\]/gi, '').trim();
    if (speakerName && (content.startsWith(`${speakerName}:`) || content.startsWith(`${speakerName}：`))) {
        content = content.slice(speakerName.length + 1).trim();
    }
    return { skipped: content === '', content };
}

/**
 * 轮询模式一位成员的回复：正文只取 content 通道（思考字段、thought 块、<think> 标签都不进正文），
 * 心象只在这位成员的心象生效时取（reasoning 字段 + 正文里的思考标签，docs/thinking-response.md）。
 * psycheOnly：有思考、正文为空且不是明确的 [[SKIP]]，照私聊不拿思考补正文。
 */
export function readRoundRobinReply(message: any, memberName: string, psycheActive: boolean): {
    skipped: boolean; content: string; psyche: string; psycheOnly: boolean;
} {
    const raw = readAssistantMessage(message).content;
    const { skipped, content } = stripSkipMarker(raw, memberName);
    const psyche = psycheActive ? readAssistantThinking(message) : '';
    const psycheOnly = skipped && !!psyche && !/\[\[\s*SKIP\s*\]\]/i.test(raw);
    return { skipped, content, psyche: skipped ? '' : psyche, psycheOnly };
}

export interface GroupTopicBoxParsed {
    title: string;
    summary: string;
}

/**
 * 解析「群公共话题盒」总结输出：提示词要求模型只吐 {"title","summary"} 的 JSON，
 * 但实际返回常常掉格式（summary 里带裸换行 / 未转义引号、外面裹一层 ```json、
 * 推理模型先来一段 <think>…</think>）。旧版 parseTopicBoxResponse 只做严格 JSON.parse，
 * 一旦 parse 失败就整轮报「总结格式无法解析」并抛错——而这会让
 * archivedThroughMessageId 永远推进不了，热区以前的消息越堆越多（用户实测卡到 649 条），
 * 归档队列被一条坏输出永久堵死。这里按家规做三层容错，宁可给个粗糙总结也绝不卡住队列。
 *
 * 第一层（严格）：剥围栏 / <think> 后，整体 or 最外层 {…} 直接 JSON.parse。
 * 第二层（宽松）：JSON 坏在字符串里的裸换行——直接正则抠 title / summary 字段值（允许含换行）。
 * 第三层（兜底）：模型压根没给结构，只要有实质文本，整段当 summary 用（截断防超长）。
 * 三层皆空返回 null，由调用方决定是否提示用户。
 */
export function parseGroupTopicBox(raw: string): GroupTopicBoxParsed | null {
    const text = stripFences(raw); // 推理模型的思考块会把 JSON 冲垮，一并剥掉
    if (!text) return null;

    const fromObj = (p: any): GroupTopicBoxParsed | null => {
        if (!p || typeof p !== 'object') return null;
        const summary = p.summary == null ? '' : String(p.summary).trim();
        if (!summary) return null;
        const title = p.title == null ? '' : String(p.title).trim();
        return { title: title || '一段群聊回忆', summary };
    };

    // 第一层：整体 JSON，或截取最外层 {…} 再 parse
    try {
        const hit = fromObj(JSON.parse(text));
        if (hit) return hit;
    } catch { /* 掉进下一层 */ }
    const braceStart = text.indexOf('{');
    const braceEnd = text.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
        try {
            const hit = fromObj(JSON.parse(text.slice(braceStart, braceEnd + 1)));
            if (hit) return hit;
        } catch { /* 掉进下一层 */ }
    }

    // 第二层：JSON 结构坏了，直接抠字段值（[\s\S] 容忍值里的裸换行）。
    // summary 抠到闭合引号后紧跟的 , / } / 文末为止。
    const summaryMatch = text.match(/["']?summary["']?\s*[:：]\s*["']([\s\S]*?)["']\s*(?:[,，}]|$)/i);
    if (summaryMatch && summaryMatch[1].trim()) {
        const titleMatch = text.match(/["']?title["']?\s*[:：]\s*["']([\s\S]*?)["']\s*(?:[,，}]|$)/i);
        return {
            title: (titleMatch?.[1] || '').trim() || '一段群聊回忆',
            summary: summaryMatch[1].trim(),
        };
    }

    // 第三层：完全没结构，但有实质文本——整段当总结用，好过永久卡死归档队列
    const plain = text.replace(/^[{[]+/, '').replace(/[}\]]+$/, '').trim();
    if (plain.length >= 10) {
        return { title: '一段群聊回忆', summary: plain.length > 800 ? `${plain.slice(0, 800)}…` : plain };
    }
    return null;
}

/**
 * 解析群总结输出里的 summary 字段。
 * 第一层（严格）：剥围栏后匹配 `summary:` + 引号闭合配对（或裸值取到文末）。
 * 第二层（宽松）：剥 `summary:` 前缀、剥首尾引号，取全文 trim——
 * 模型没按 YAML 输出时，整段就当总结正文用。
 */
export function parseSummaryYaml(raw: string): string {
    const text = stripFences(raw);
    if (!text) return '';

    const quoted = text.match(/(?:^|\n)\s*summary\s*[:：]\s*(["'])([\s\S]*?)\1\s*(?:\n|$)/i);
    if (quoted && quoted[2].trim()) return quoted[2].trim();

    const bare = text.match(/(?:^|\n)\s*summary\s*[:：]\s*([\s\S]+)$/i);
    const candidate = bare ? bare[1] : text;
    return candidate
        .replace(/^summary\s*[:：]\s*/i, '')
        .trim()
        .replace(/^["'“”]+|["'“”]+$/g, '')
        .trim();
}
