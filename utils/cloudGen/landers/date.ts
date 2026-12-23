/**
 * 见面「对话」「重掷回复」的代跑落地。
 *
 * 校验、拆行动建议、拆 SAR 信封、存回复的形状都与 DateApp 本机那条路一致。落地常在页面被关掉重开之后，
 * 所以写库、销账、推进 SAR 回合、埋点全在这里做完；记忆整理和提示留给还开着的页面（utils/dateCloudGen.ts）。
 *
 * 结果晚到时，触发这一轮的消息已经不在、或用户已经往下走了，就丢弃：把一句过时的回复插到新剧情后面，
 * 比少一句回复更糟。
 */

import { ActiveMsgStore } from '../../activeMsgStore';
import { trackEvent } from '../../analytics';
import { trackDateGeneration } from '../../dateAnalytics';
import { extractDateActionChoices } from '../../dateActionChoices';
import type { DateCloudContext } from '../../dateCloudGen';
import { DB } from '../../db';
import { createOutputLimitError, isEmptyCompletionAtOutputLimit, isTruncatedCompletionAtOutputLimit } from '../../outputLimit';
import { extractContent } from '../../safeApi';
import { parseAmsgSarSnapshot, settleMeetingSarAfterCloudReply } from '../../sarModuleCloudSettle';
import { createSARModuleSurfaceMeta, parseSARModuleReply, planFromSARModuleSnapshot } from '../../vrWorld/sarEnvelopeCore';
import type { CharacterProfile } from '../../../types';
import { getCloudGenJobById, updateCloudGenJob } from '../registry';
import type { CloudGenJobRecord, CloudGenLander, CloudGenResponse, CloudGenResultInfo } from '../types';

const HEADER = '[cloud-gen:date]';
/** 够看出触发这一轮的消息之后还有没有见面消息、这份结果是不是已经存过。 */
const RECENT_LIMIT = 50;
const NO_SAR_PLAN = { hasActiveEffect: false, hasAfterglow: false, requiresEnvelope: false };

const readContext = (record: CloudGenJobRecord): DateCloudContext | null => {
  const c = record.context as Partial<DateCloudContext> | null;
  if (!c || (c.kind !== 'send' && c.kind !== 'reroll') || typeof c.encounterId !== 'string' || typeof c.userMessageId !== 'number') return null;
  return c.kind === 'reroll' && typeof c.replacesMessageId !== 'number' ? null : c as DateCloudContext;
};

/** 记下落地的那条回复。以登记表此刻的内容为底：落地途中用户另开一场时，场次快照已经被去掉，不能写回来。 */
const noteReply = (jobId: string, replyMessageId: number, response: CloudGenResponse): void => {
  const current = getCloudGenJobById(jobId)?.context as DateCloudContext | undefined;
  if (current) updateCloudGenJob(jobId, { context: { ...current, replyMessageId, truncated: isTruncatedCompletionAtOutputLimit(response) } satisfies DateCloudContext });
};

const purposeOf = (context: DateCloudContext): string => (context.kind === 'send' ? '见面对话' : '重随见面回复');

/** 云端那份 fire_pack 里带着最近对话，落地后要刷新。不在 React 里，材料从本机读。 */
const markCloudStateDirty = async (char: CharacterProfile): Promise<void> => {
  const [userProfile, groups] = await Promise.all([DB.getUserProfile(), DB.getGroups()]);
  if (!userProfile) {
    console.warn(`${HEADER} 取不到用户资料，云端 fire_pack 这一轮没能打脏`, { charId: char.id });
    return;
  }
  const [{ markAmsgStateDirty }, { loadRealtimeConfigFromLocalStorage }] = await Promise.all([
    import('../../amsgStateSync'),
    import('../../activeMsgRuntime'),
  ]);
  markAmsgStateDirty({ char, userProfile, groups, realtimeConfig: loadRealtimeConfigFromLocalStorage() });
};

const land = async (
  response: CloudGenResponse, record: CloudGenJobRecord, context: DateCloudContext, info: CloudGenResultInfo,
): ReturnType<CloudGenLander['land']> => {
  const { jobId, charId } = record;
  const { kind, userMessageId, replacesMessageId } = context;
  const recent = await DB.getRecentMessagesByCharIdAndSource(charId, 'date', RECENT_LIMIT);

  // 存过的先认：重掷的旧回复这时可能已经删了，照下面的判断会当成现场变了。销账和埋点不再做第二遍。
  const saved = recent.find((m) => m.metadata?.deliveryId === jobId);
  if (saved) {
    if (replacesMessageId) await DB.deleteMessage(replacesMessageId);
    noteReply(jobId, saved.id, response);
    return 'landed';
  }

  const [char, userMessage, replaced] = await Promise.all([
    DB.getCharacter(charId),
    DB.getMessageById(userMessageId),
    replacesMessageId ? DB.getMessageById(replacesMessageId) : null,
  ]);
  if (!char || userMessage?.charId !== charId) return 'discarded';
  if (kind === 'reroll' && !replaced) return 'discarded';
  // 按写入先后认「更新」：时间戳可能来自云端的钟
  const target = replacesMessageId ?? userMessageId;
  if (recent.some((m) => m.id > target)) return 'discarded';

  const failed = (message: string) => ({ failed: { code: 'invalid-output', message } });
  // 8000 与 DateApp 请求里写死的 max_tokens 一致，和本机声明 __sullyFixedOutputLimit 时报的是同一句
  if (isEmptyCompletionAtOutputLimit(response)) return failed(createOutputLimitError({ fixed: true, maxTokens: 8000 }).message);
  const content = extractContent(response);
  if (!content) return failed('模型返回了空回复，请重试或检查渠道/模型设置');
  const { body, choices } = extractDateActionChoices(content);
  if (!body) return failed('模型未返回角色正文，请重试');

  const sar = parseAmsgSarSnapshot(context.sar);
  const parsed = parseSARModuleReply(body, planFromSARModuleSnapshot(sar) ?? NO_SAR_PLAN);
  const surface = sar?.character && parsed.assistantSurface
    ? createSARModuleSurfaceMeta(sar.character, parsed.assistantSurface) : undefined;

  // 云端的钟可能与本机有偏差：早于用户那句会在模型上下文里排到它前面，晚于此刻会挡在之后的消息后面
  const now = Date.now();
  const timestamp = Math.max(userMessage.timestamp + 1, Math.min(info.createdAt ?? now, now));

  if (getCloudGenJobById(jobId)?.status !== 'running') return 'discarded'; // 上面读库期间被停止
  const replyMessageId = await DB.saveMessageOnce(jobId, {
    charId, role: 'assistant', type: 'text', content: parsed.canonical, timestamp,
    metadata: {
      source: 'date', dateEncounterId: context.encounterId, dateActionChoices: context.actionChoices ? choices : [],
      ...(surface ? { sarModuleSurface: surface } : {}),
    },
  });
  // 写库那一下被停止：界面已经显示停止了，这条不能留在记录里。底账已记上，这份结果不会再来。
  if (getCloudGenJobById(jobId)?.status !== 'running') {
    await DB.deleteMessage(replyMessageId);
    return 'discarded';
  }
  noteReply(jobId, replyMessageId, response);

  if (sar) await settleMeetingSarAfterCloudReply({ charId, snapshot: sar, userSurface: parsed.userSurface });
  if (context.inPersonNoticeIds?.length) {
    await ActiveMsgStore.markExpiredNoticesNotified(charId, context.inPersonNoticeIds)
      .catch((error) => console.warn(`${HEADER} 见面回执没能销账，下一轮会再带一次`, { charId, error }));
  }
  if (replacesMessageId) await DB.deleteMessage(replacesMessageId); // 新回复已经在库里，旧的才删
  await markCloudStateDirty(char).catch((error) => console.warn(`${HEADER} 打脏云端状态失败`, { charId, error }));

  trackDateGeneration(purposeOf(context), true);
  if (context.actionChoices) trackEvent('见面行动建议结果', { 结果: choices.length === 4 ? '完整' : choices.length ? '部分' : '缺失' });
  if (kind === 'reroll') trackEvent('重掷见面回复', { 目标: '回复' });
  return 'landed';
};

export const lander: CloudGenLander = {
  async land(response, record, info) {
    const context = record && readContext(record);
    if (!record || !context) return 'discarded';
    const run = () => land(response, record, context, info);
    // 开着几个标签页时每页都会收到这份结果。排队之后，后到的看得见已经存好的那条，不会再推进一次 SAR 回合。
    return typeof navigator !== 'undefined' && navigator.locks?.request
      ? navigator.locks.request(`sully-date-cloud-gen:${record.jobId}`, run)
      : run();
  },

  // 云端报失败、附件取不回、内容不合格、超时点名都到这里；用户停止的不会来，由页面记「停止」或「退出」
  async onFailed(record) {
    const context = readContext(record);
    if (context) trackDateGeneration(purposeOf(context), false);
  },
};
