/**
 * 见面云端回复与见面离开提醒的衔接（docs/date-leave-reminder.md）。
 *
 * 云端代跑的见面回复要等页面写库、重传快照之后才进 fire_pack。页面被冻结或关掉时，离开提醒到点
 * 读到的快照停在用户那句话上。所以 Worker 收尾时自己记一份正文和完成时刻，提醒到点时接回对话末尾。
 */

import { AMSG_SLOT_SELF_LOG, wallClockPartsInZone, type AmsgFirePack } from '../../../utils/amsgFirePack';
import {
  CLOUD_GEN_KIND, CLOUD_GEN_NAMESPACE, CLOUD_GEN_PURPOSE_META_KEY, cloudGenDateReplyKey, type CloudGenJobInput,
} from '../../../utils/amsgCloudGenJob';
import { readTaskKind } from '../../../utils/amsgTaskKinds';
import { splitInlineThinking } from '../../../utils/assistantThinking';
import { extractDateActionChoices } from '../../../utils/dateActionChoices';
import { stripDateVoiceTranslations } from '../../../utils/dateVoiceText';
import { cleanApiMessages } from '../../../utils/promptMessageCleanup';
import { normalizeVoiceTags } from '../../../utils/sanitize';
import { parseSARModuleReply } from '../../../utils/vrWorld/sarEnvelopeCore';
import type { KindWriteState } from './fireKinds';

export interface DateCloudReply {
  v: 1;
  jobId: string;
  /** 与页面写进见面记录的正文相同。 */
  text: string;
  /** Worker 的钟（epoch ms）。 */
  completedAt: number;
  /** 重掷时被它换掉的那条回复，页面交来的库里正文。 */
  replaces?: string;
}

/**
 * 模型原文 → 页面写库的那段正文，拆法与 utils/cloudGen/landers/date.ts 相同。
 * 任务输入里没有 SAR 模块计划，信封按标签认：正文只取真意，不需要知道是谁身上的哪个模块。
 */
export const dateReplyText = (content: string): string => {
  const { body } = extractDateActionChoices(splitInlineThinking(content).content.trim());
  return parseSARModuleReply(body, { hasActiveEffect: true, hasAfterglow: false, requiresEnvelope: true }).canonical;
};

/** 记下刚送出去的见面回复，每个角色只留最新一条。写失败不影响这份结果，提醒退回只看快照。 */
export const recordDateCloudReply = async (
  writeState: KindWriteState | undefined, job: CloudGenJobInput, content: string,
): Promise<void> => {
  const text = dateReplyText(content);
  // 拆完没有正文的，页面也按失败处理、不写库。
  if (!text || !writeState) return;
  const reply: DateCloudReply = { v: 1, jobId: job.jobId, text, completedAt: Date.now(),
    ...(job.dateRerollReplaces ? { replaces: job.dateRerollReplaces } : {}) };
  try {
    await writeState(CLOUD_GEN_NAMESPACE, [{ key: cloudGenDateReplyKey(job.charId), value: JSON.stringify(reply) }]);
  } catch (error) {
    console.warn('[amsg:date-reply] 见面回复没记下来，离开提醒会看不到它', { charId: job.charId, jobId: job.jobId }, error);
  }
};

export const readDateCloudReply = async (
  readState: (namespace: string, options: { key: string }) => Promise<Array<{ key: string; value: string }>>,
  charId: string,
): Promise<DateCloudReply | null> => {
  const key = cloudGenDateReplyKey(charId);
  const value = (await readState(CLOUD_GEN_NAMESPACE, { key })).find((row) => row.key === key)?.value;
  if (!value) return null;
  try {
    const reply = JSON.parse(value) as DateCloudReply | null;
    if (reply?.v === 1 && typeof reply.text === 'string' && typeof reply.completedAt === 'number') return reply;
    console.warn('[amsg:date-reply] 记下的见面回复格式有误，按没有处理', { charId });
  } catch (error) {
    console.warn('[amsg:date-reply] 记下的见面回复无法解析，按没有处理', { charId }, error);
  }
  return null;
};

type ListPendingTasks = (options: { status: 'pending'; limit: number; offset: number; includeMetadata: true }) => Promise<{
  tasks: Array<{ metadata?: Record<string, unknown> | null }>;
  pagination: { hasMore: boolean };
}>;

/** 这个角色还有没有见面回复没跑完。正在跑的任务行也是 pending，结束后才删行或转 failed。 */
export const hasPendingDateReply = async (listTasks: ListPendingTasks | undefined, charId: string): Promise<boolean> => {
  if (!listTasks) return false;
  for (let offset = 0; ; offset += 100) {
    const page = await listTasks({ status: 'pending', limit: 100, offset, includeMetadata: true });
    if (page.tasks.some(({ metadata }) => readTaskKind(metadata) === CLOUD_GEN_KIND
      && metadata?.[CLOUD_GEN_PURPOSE_META_KEY] === 'date' && metadata.charId === charId)) return true;
    if (!page.pagination.hasMore || page.tasks.length === 0) return false;
  }
};

/** 见面正文进对话历史时的样子，不带时间：与 ChatPrompts.buildMessageHistory → cleanApiMessages 一致。 */
const renderSpoken = (text: string): string => String(cleanApiMessages([{
  role: 'assistant', content: `[约会] ${stripDateVoiceTranslations(normalizeVoiceTags(text))}`,
}])[0].content).trim();

/**
 * 去掉对话里被重掷换掉的那条旧回复。页面只能重掷见面的最后一条，所以只认最后一条见面消息：
 * 说话人和正文都对得上才去掉，更早说过的同一句不动。
 */
const dropReplacedReply = (transcript: string, replaces: string, charName: string): string => {
  const last = [...transcript.matchAll(/(?:^|\n)【([^\n]*)】\n(?:\[[\d :-]+\] )?(?=\[约会\] )/g)].at(-1);
  if (last?.[1] !== charName) return transcript;
  const bodyAt = last.index! + last[0].length;
  const old = renderSpoken(replaces);
  const after = transcript.slice(bodyAt + old.length);
  if (!transcript.startsWith(old, bodyAt) || (after && !after.startsWith('\n\n【'))) return transcript;
  return transcript.slice(0, last.index!).replace(/\n$/, '') + after;
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * 把快照里还没有的见面回复接在对话末尾，重掷的先去掉被换掉的那条；快照已经包含或比它新时返回 null。
 * 排版与打包时渲染见面消息一致（renderSpoken 之外还有 formatHistoryLine 的说话人标头）。
 */
export const appendDateReply = (
  template: string,
  reply: DateCloudReply,
  opts: { pack: Pick<AmsgFirePack, 'builtAt' | 'tzId'>; charName: string; showClock: boolean },
): string | null => {
  // 槽位紧贴最近对话的最后一行。
  const end = template.indexOf(AMSG_SLOT_SELF_LOG);
  if (end < 0) return null;
  const transcript = template.slice(0, end);
  const line = renderSpoken(reply.text);
  // builtAt 是手机的钟，走得慢时含有这条回复的新快照看起来仍比它旧，再按整条正文认一次，免得同一句出现两遍。
  if (reply.completedAt <= opts.pack.builtAt || `${transcript}\n\n【`.includes(`${line}\n\n【`)) return null;
  const t = wallClockPartsInZone(reply.completedAt, { tzId: opts.pack.tzId });
  const clock = opts.showClock ? `[${t.year}-${pad2(t.month)}-${pad2(t.day)} ${pad2(t.hour)}:${pad2(t.minute)}] ` : '';
  const history = reply.replaces ? dropReplacedReply(transcript, reply.replaces, opts.charName) : transcript;
  return `${history}\n\n【${opts.charName}】\n${clock}${line}${template.slice(end)}`;
};
