import { ARTIFACT_FORMATS, type ParsedArtifactRequest } from './files';
import { COLLABORATION_MAKER_MAP, parseInstallablePayload } from './makers';
import type { CollaborationArtifactFormat, CollaborationInstallableArtifact, CollaborationMakerKind } from './types';

/** 作品没能完整生成的原因。固定取值，使用统计和日志直接用它。 */
export type WorkIssueReason =
  | '未收尾' | '达到输出上限' | '缺分隔线' | '类型不认识' | '缺标题' | '格式不认识' | '内容为空' | '内容无法解析' | '缺源码分隔线' | '可能被切断';

export interface WorkIssue {
  status: 'unfinished' | 'malformed';
  reason: WorkIssueReason;
  problem: string;
  /** 从作品块开头起的原文。 */
  source: string;
  title?: string;
  kind?: CollaborationMakerKind;
  format?: CollaborationArtifactFormat;
  /** 只有「可能被切断」时有：已经解析出来、但不能确定是否完整的那一件。 */
  work?: ParsedArtifactRequest | CollaborationInstallableArtifact;
  /** 问题一直延续到回复末尾。接口报达到输出上限时，断的就是它。 */
  reachesEnd: boolean;
  /** 原始错误，只给日志用。 */
  cause?: unknown;
}

export interface ParsedReplyWorks {
  /** 去掉所有作品块之后的聊天正文。 */
  visibleText: string;
  /** visibleText 再去掉可能属于作品的文字。拿回复去执行什么（文字工具调用）时只认这一份。 */
  spokenText: string;
  files: ParsedArtifactRequest[];
  installables: CollaborationInstallableArtifact[];
  issues: WorkIssue[];
}

/** 没收尾的作品块一直匹配到回复末尾，第三组为空。 */
const WORK_BLOCK = /```(sully-artifact|artifact)[ \t]*\r?\n([\s\S]*?)(```|$)/gi;

/**
 * 作品块后面的文字像不像被切下来的后半份。正文自带代码块时，里面的围栏会被当成作品块的结尾，
 * 正确的结尾在哪无法确定，所以只判断「可能不完整」，不去猜。
 * - certain：结尾那一行其实是 ```js 这样的开头，后面的文字一直到最后一个围栏都属于作品。
 * - possible：后面的围栏不成对，或第一个围栏不带语言名。聊天正文里另贴一段不带语言名的代码也是这个样子，
 *   两者分不开，所以照样标出来，但后面的文字仍留在气泡里。
 */
const cutShort = (tail: string): 'certain' | 'possible' | null => {
  const [sameLine, ...lines] = tail.split(/\r?\n/);
  if (/^[ \t]*[\w+#.-]+(?:\s|$)/.test(sameLine)) return 'certain';
  const languages = lines.flatMap(line => /^\s*```\s*([^\s`]*)\s*$/.exec(line)?.[1] ?? []);
  let open = false;
  for (const language of languages) open = language ? true : !open;
  return open || languages[0] === '' ? 'possible' : null;
};

const lineAt = (text: string, index: number): number => text.slice(0, index).split('\n').length;

interface BlockHeader {
  title?: string;
  kind?: string;
  format?: string;
}

const readHeader = (text: string): BlockHeader => {
  const value = (key: string) => new RegExp(`^[ \\t]*${key}[ \\t]*:[ \\t]*(.+)$`, 'im').exec(text)?.[1].trim();
  return { title: value('title'), kind: value('kind'), format: value('format')?.toLowerCase() };
};

type BlockResult =
  | { file: ParsedArtifactRequest }
  | { installable: CollaborationInstallableArtifact }
  | Pick<WorkIssue, 'reason' | 'problem' | 'cause'>;

const parseFileBlock = (body: string): BlockResult => {
  let json: Record<string, unknown> | undefined;
  try { json = JSON.parse(body.trim()); } catch { /* 常规写法是文件头加正文，不是 JSON */ }
  const divider = body.indexOf('\n---');
  if (!json && divider < 0) return { reason: '缺分隔线', problem: '缺少标题与正文之间的分隔线 ---' };
  const header = json ? {} : readHeader(body.slice(0, divider));
  const title = json ? String(json.title ?? '协同工作文件') : header.title;
  const format = json ? String(json.format ?? '').toLowerCase() : header.format;
  const content = json ? json.content : body.slice(divider + 4).replace(/^\s*\n/, '').trimEnd();
  if (!title) return { reason: '缺标题', problem: '缺少文件标题 title' };
  if (!format || !ARTIFACT_FORMATS.has(format)) {
    return { reason: '格式不认识', problem: format ? `不支持文件格式「${format.slice(0, 40)}」` : '缺少文件格式 format' };
  }
  if (typeof content !== 'string' || !content) return { reason: '内容为空', problem: '文件正文为空' };
  return { file: { title, format: format as CollaborationArtifactFormat, content } };
};

const parseInstallableBlock = (body: string, source: string): BlockResult => {
  const divider = body.indexOf('\n---');
  if (divider < 0) return { reason: '缺分隔线', problem: '缺少标题与内容之间的分隔线 ---' };
  const { kind: rawKind = '', title } = readHeader(body.slice(0, divider));
  if (!Object.hasOwn(COLLABORATION_MAKER_MAP, rawKind)) {
    return { reason: '类型不认识', problem: rawKind ? `无法识别作品类型「${rawKind.slice(0, 40)}」` : '缺少作品类型 kind' };
  }
  const kind = rawKind as CollaborationMakerKind;
  const text = body.slice(divider + 4).trim();
  try {
    const payload = parseInstallablePayload(kind, text);
    if (payload === null && kind === 'custom-app') return { reason: '缺源码分隔线', problem: '缺少 manifest 与源码之间的分隔线 --- app.js ---' };
    if (!payload || Array.isArray(payload) || typeof payload !== 'object') return { reason: '内容无法解析', problem: '作品内容不是 JSON 对象' };
    return { installable: { kind, title: title || COLLABORATION_MAKER_MAP[kind].label, payload: payload as Record<string, unknown> } };
  } catch (cause) {
    // 有的浏览器不给位置，给的时候换算成原文里的行号
    const position = /position (\d+)/.exec((cause as Error).message)?.[1];
    const line = position === undefined ? undefined : lineAt(source, source.indexOf(text) + Number(position));
    return { reason: '内容无法解析', problem: `${kind === 'custom-app' ? 'manifest' : '作品内容'}不是有效的 JSON${line ? `，问题在原文第 ${line} 行附近` : ''}`, cause };
  }
};

/** 生成途中显示的正文：只拿掉作品块，不解析也不判断切没切断，免得块后面的文字一会儿在一会儿不在。 */
export const streamingReplyText = (reply: string): { visibleText: string; working: boolean } => {
  let working = false;
  const visibleText = reply.replace(WORK_BLOCK, (_raw, _tag, _body, closing: string) => {
    working = !closing;
    return '';
  }).trim();
  return { visibleText, working };
};

/** 从回复里取出作品。没收尾和写坏的作品块也从正文里拿掉，原文和原因放进 issues。 */
export const parseReplyWorks = (reply: string): ParsedReplyWorks => {
  const parsed: ParsedReplyWorks = { visibleText: '', spokenText: '', files: [], installables: [], issues: [] };
  const blocks = [...reply.matchAll(WORK_BLOCK)];
  const opening = reply.slice(0, blocks[0]?.index ?? reply.length);
  const visible = [opening];
  const spoken = [opening];
  blocks.forEach((match, index) => {
    const [raw, tag, body, closing] = match;
    const end = match.index + raw.length;
    const tail = reply.slice(end, blocks[index + 1]?.index ?? reply.length);
    const header = readHeader(body.split('\n---')[0]);
    const known = {
      ...(header.title ? { title: header.title } : {}),
      ...(header.kind && Object.hasOwn(COLLABORATION_MAKER_MAP, header.kind) ? { kind: header.kind as CollaborationMakerKind } : {}),
      ...(header.format && ARTIFACT_FORMATS.has(header.format) ? { format: header.format as CollaborationArtifactFormat } : {}),
    };
    if (!closing) {
      parsed.issues.push({ status: 'unfinished', reason: '未收尾', problem: '作品没有写到结尾', source: raw, reachesEnd: true, ...known });
      return;
    }
    const result = tag.toLowerCase() === 'artifact' ? parseFileBlock(body) : parseInstallableBlock(body, raw);
    const work = 'file' in result ? result.file : 'installable' in result ? result.installable : undefined;
    if ('file' in result) parsed.files.push(result.file);
    if ('installable' in result) parsed.installables.push(result.installable);
    // 内容是一整段 JSON 的作品能解析出来就是完整的；文件和 App 源码是原文，被切断也可能解析得出来
    const wholeJson = 'installable' in result && result.installable.kind !== 'custom-app';
    const cut = wholeJson ? null : cutShort(tail);
    if (cut) {
      const lastFence = tail.lastIndexOf('```');
      // 最后一个围栏之后是角色接着说的话；没有围栏就一直属于作品
      visible.push(cut === 'possible' ? tail : lastFence < 0 ? '' : tail.slice(lastFence + 3));
      parsed.issues.push({
        status: 'malformed', reason: '可能被切断', problem: '正文里带有代码块标记，内容可能不完整', source: raw + tail,
        reachesEnd: index === blocks.length - 1, ...known, ...(work ? { work } : {}),
      });
      return;
    }
    if ('reason' in result) parsed.issues.push({ status: 'malformed', source: raw, reachesEnd: false, ...known, ...result });
    visible.push(tail);
    spoken.push(tail);
  });
  parsed.visibleText = visible.join('').trim();
  parsed.spokenText = spoken.join('').trim();
  return parsed;
};
