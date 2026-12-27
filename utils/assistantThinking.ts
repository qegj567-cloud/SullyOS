/** Provider-labelled thinking only. Ordinary prose is never classified by its language or tone. */
const isThinkingPart = (part: any): boolean => part?.thought === true
    || ['thinking','thought','reasoning','reasoning.text','reasoning.summary'].includes(part?.type);
const isOpaquePart = (part: any): boolean => ['redacted_thinking','reasoning.encrypted','thought_signature'].includes(part?.type);

function plainText(value: any): string {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map(plainText).join('');
    if (!value || typeof value !== 'object' || isOpaquePart(value)) return '';
    return plainText(value.text ?? value.thinking ?? value.summary ?? value.content ?? value.value);
}

function contentParts(value: any): {content: string; reasoning: string} {
    if (typeof value === 'string') return {content:value,reasoning:''};
    if (Array.isArray(value)) return value.map(contentParts).reduce((all,part) => ({
        content:all.content+part.content,reasoning:all.reasoning+part.reasoning,
    }),{content:'',reasoning:''});
    if (!value || typeof value !== 'object' || isOpaquePart(value)) return {content:'',reasoning:''};
    if (isThinkingPart(value)) return {content:'',reasoning:plainText(value)};
    return contentParts(value.text ?? value.content ?? value.value);
}

/** Aliases are mirrors, not extra copies. Empty placeholders must not mask a populated alias. */
export function readAssistantMessage(message: any): {content: string; reasoning: string} {
    const parts = contentParts(message?.content);
    const aliases = [message?.reasoning_content,message?.reasoning,message?.thinking].map(plainText);
    const native = aliases.find(text => text.trim().length > 0)
        || aliases.find(text => text.length > 0) || '';
    const details = Array.isArray(message?.reasoning_details)
        ? message.reasoning_details.filter(isThinkingPart).map(plainText).join('') : '';
    const reasoning = [native.trim() ? native : details || native,parts.reasoning].filter(Boolean);
    return {content:parts.content,reasoning:[...new Set(reasoning)].join('\n\n')};
}

/**
 * 思考已经明确标出来的响应（正文里的 <think>、Anthropic 原生思考块）。正文为空时就是没写出正文，
 * 不能按「少数中转把回复放错字段」处理、拿思考内容当回复。
 */
export const hasLabelledThinking = (message: any): boolean =>
    !!message?.inline_thinking || !!message?.anthropic_thinking?.length;

/** Closed or unfinished thinking blocks at the very start of the reply; anything later is left alone. */
function splitLeadingThinking(text: string): {content: string; reasoning: string} {
    let content = text;
    const blocks: string[] = [];
    let open: RegExpExecArray | null;
    while ((open = /^\s*<(think|thinking|thought)(?:\s[^>]*)?>/i.exec(content))) {
        const body = content.slice(open[0].length);
        const close = new RegExp(`<\\/\\s*${open[1]}\\s*>`,'i').exec(body);
        const block = (close ? body.slice(0,close.index) : body).trim();
        if (block) blocks.push(block);
        content = close ? body.slice(close.index + close[0].length).trimStart() : '';
    }
    return {content,reasoning:blocks.join('\n\n')};
}

/**
 * Preserve separate signed fields (e.g. anthropic_content) while normalizing readable channels.
 *
 * 混在正文开头的 <think> 块挪到 message.inline_thinking，读正文的地方不用各自再剥。
 * 只认开头：这一层还不知道正文是散文、JSON 还是代码，正文中间的 <think> 可能是用户要的内容，
 * 由知道格式的调用方用 extractContent / splitInlineThinking 处理。
 * 单放一个字段，不并进 reasoning_content：工具轮会把 reasoning_content 原样发回给模型，
 * 电话和协同工作在正文为空时会拿它当回答。
 */
export function normalizeAssistantCompletion(data: any): any {
    if (!Array.isArray(data?.choices)) return data;
    return {...data,choices:data.choices.map((choice: any) => {
        if (!choice?.message) return choice;
        const message = choice.message;
        const parts = readAssistantMessage(message);
        const inline = splitLeadingThinking(parts.content);
        const changed = message.content != null && inline.content !== message.content;
        return {...choice,message:{...message,
            ...(changed ? {content:inline.content} : {}),
            ...(inline.reasoning ? {inline_thinking:inline.reasoning} : {}),
            ...(parts.reasoning ? {reasoning_content:parts.reasoning} : {}),
        }};
    })};
}

/** Scan every explicit block, including an unfinished block after earlier closed ones. */
export function splitInlineThinking(text: string): {content: string; reasoning: string} {
    const open = /<(think|thinking|thought)(?:\s[^>]*)?>/gi;
    let content = '', cursor = 0;
    const blocks: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = open.exec(text))) {
        content += text.slice(cursor,match.index);
        const close = new RegExp(`<\\/\\s*${match[1]}\\s*>`,'gi');
        close.lastIndex = open.lastIndex;
        const end = close.exec(text);
        const block = text.slice(open.lastIndex,end ? end.index : text.length).trim();
        if (block) blocks.push(block);
        cursor = end ? close.lastIndex : text.length;
        open.lastIndex = cursor;
        if (!end) break;
    }
    return {content:content+text.slice(cursor),reasoning:blocks.join('\n\n')};
}

export function readAssistantThinking(message: any, override?: string): string {
    const parts = readAssistantMessage(message);
    return [override?.trim() || parts.reasoning.trim(),message?.inline_thinking,splitInlineThinking(parts.content).reasoning]
        .filter(Boolean).join('\n\n');
}
