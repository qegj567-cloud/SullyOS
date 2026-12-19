/**
 * fire_pack 里定时模板与聊天内容的去重。
 *
 * 同一份包里 template 的大部分行也原样出现在 chat.messages 里（角色设定、世界书、聊天记录），
 * 而两处相隔远超 gzip 的 32 KB 窗口，压缩去不掉。上传时把 template 拆成片段：原文，或
 * 「第几条消息、从哪个字符起、多长」的引用；worker 读包时拼回完整的 template。
 *
 * 前端打包和 worker 共用：零浏览器依赖（会被打进 worker bundle）。
 */

/** 原文片段，或引用 `[消息下标, 起点, 长度]`（UTF-16 单元）。 */
export type TemplatePart = string | [message: number, start: number, length: number];

type ChatMessages = ReadonlyArray<{ content: unknown }>;

/** 一行至少这么长才值得引用：再短的话，引用本身和 gzip 压过的原文差不多大。 */
const MIN_REF_LINE_CHARS = 12;
/** 同一行在聊天里出现多次时，最多比较这么多处、取能接得最长的那处。 */
const MAX_CANDIDATES = 8;

const matchLength = (a: string, aStart: number, b: string, bStart: number): number => {
  const max = Math.min(a.length - aStart, b.length - bStart);
  let length = 0;
  while (length < max && a.charCodeAt(aStart + length) === b.charCodeAt(bStart + length)) length += 1;
  // 别把一个代理对切成两半：落单的半个字符经不起 UTF-8 编码。
  const last = length > 0 ? a.charCodeAt(aStart + length - 1) : 0;
  return last >= 0xd800 && last <= 0xdbff ? length - 1 : length;
};

/** 只引用 content 是字符串的消息。没有可引用的内容时返回 null。 */
const encodeTemplate = (template: string, messages: ChatMessages): TemplatePart[] | null => {
  const lineStarts = new Map<string, Array<[message: number, start: number]>>();
  messages.forEach(({ content }, message) => {
    if (typeof content !== 'string') return;
    let start = 0;
    for (const line of content.split('\n')) {
      if (line.length >= MIN_REF_LINE_CHARS) {
        const places = lineStarts.get(line);
        if (!places) lineStarts.set(line, [[message, start]]);
        else if (places.length < MAX_CANDIDATES) places.push([message, start]);
      }
      start += line.length + 1;
    }
  });

  const parts: TemplatePart[] = [];
  let literal = '';
  let referenced = false;
  for (let at = 0; at < template.length;) {
    const newline = template.indexOf('\n', at);
    const lineEnd = newline < 0 ? template.length : newline;
    let best: [number, number, number] | null = null;
    for (const [message, start] of lineStarts.get(template.slice(at, lineEnd)) ?? []) {
      // 命中一整行之后按字符往后接，相邻又连续的行自然并成一个引用。
      const length = matchLength(template, at, messages[message].content as string, start);
      if (!best || length > best[2]) best = [message, start, length];
    }
    if (best) {
      if (literal) parts.push(literal);
      literal = '';
      parts.push(best);
      referenced = true;
      at += best[2];
      continue;
    }
    const next = Math.min(lineEnd + 1, template.length);
    literal += template.slice(at, next);
    at = next;
  }
  if (literal) parts.push(literal);
  return referenced ? parts : null;
};

/** 片段拼回完整模板；形状不对或引用越界返回 null。 */
const decodeTemplate = (parts: unknown, messages: unknown): string | null => {
  if (!Array.isArray(parts) || !Array.isArray(messages)) return null;
  let template = '';
  for (const part of parts) {
    if (typeof part === 'string') {
      template += part;
      continue;
    }
    if (!Array.isArray(part) || part.length !== 3 || !part.every((n) => Number.isInteger(n) && n >= 0)) return null;
    const [message, start, length] = part as [number, number, number];
    const content = (messages[message] as { content?: unknown } | undefined)?.content;
    if (typeof content !== 'string' || start + length > content.length) return null;
    template += content.slice(start, start + length);
  }
  return template;
};

/**
 * 上传前把 template 换成 templateParts。没有 chat 段、没有可引用的内容、或拼回来和原文不逐字
 * 相等时原样返回。chat.messages 必须是最终要上传的那一份：引用的下标和位置都按它算。
 */
export const compactFirePackTemplate = <T extends { template: string; chat?: { messages: ChatMessages } }>(
  pack: T,
): T | Omit<T, 'template'> & { templateParts: TemplatePart[] } => {
  const messages = pack.chat?.messages;
  const templateParts = messages ? encodeTemplate(pack.template, messages) : null;
  if (!templateParts || decodeTemplate(templateParts, messages) !== pack.template) return pack;
  const { template: _encoded, ...rest } = pack;
  return { ...rest, templateParts };
};

/**
 * 读回来的 fire_pack（解析过的 JSON）就地还原出完整的 template；本来就带 template 的不动。
 * 还原不了时不补 template，由调用方按缺字段处理。
 */
export const expandFirePackTemplate = (pack: unknown): void => {
  const record = pack as { template?: unknown; templateParts?: unknown; chat?: { messages?: unknown } } | null;
  if (!record || typeof record !== 'object' || record.templateParts === undefined) return;
  const template = record.template ?? decodeTemplate(record.templateParts, record.chat?.messages);
  if (template === null) return;
  record.template = template;
  delete record.templateParts;
};
