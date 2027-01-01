import { materializeArtifact, type ParsedArtifactRequest } from './files';
import { COLLABORATION_MAKER_MAP, materializeInstallableArtifact, validateInstallableArtifact } from './makers';
import { parseReplyWorks, type WorkIssueReason } from './replyWorks';
import type {
  CollaborationAssetRecord,
  CollaborationAttachment,
  CollaborationOutcome,
  CollaborationOutcomeStatus,
} from './types';
import { collaborationId } from './types';
import { trackEvent } from '../../utils/analytics';
import { outputLimitAdvice, outputLimitTruncatedNote } from '../../utils/outputLimit';

/** 界面和使用统计共用的叫法，都写死在这里。 */
export const OUTCOME_LABELS: Record<CollaborationOutcomeStatus, string> = {
  done: '完成',
  unfinished: '未写完',
  malformed: '格式有误',
  invalid: '未通过检查',
  'export-failed': '导出失败',
};

/** 界面、历史记录和统计里对一件作品的叫法。 */
export const outcomeTypeLabel = ({ kind, format }: Pick<CollaborationOutcome, 'kind' | 'format'>): string => (
  kind ? COLLABORATION_MAKER_MAP[kind].label : format ? `${format.toUpperCase()} 文件` : '作品'
);

export interface SettledReply {
  /** 去掉作品块之后的正文，未做其他清理。 */
  text: string;
  attachments: CollaborationAttachment[];
  assets: CollaborationAssetRecord[];
  outcomes: CollaborationOutcome[];
  /** 与 outcomes 同序，只有格式有误、没写完的才有。给统计用，不存库。 */
  reasons: Array<WorkIssueReason | undefined>;
}

/** 报错原文会引用作品里的片段，写日志前去掉引号里的内容。 */
const withoutQuotedContent = (error: unknown): string => String((error as Error)?.message ?? error)
  .replace(/"[\s\S]*"/g, '"…"')
  .replace(/'[\s\S]*'/g, "'…'")
  .slice(0, 200);

/**
 * 一轮回复的结局：取出作品、做成附件、检查，并给每件作品记一条结局。
 * 单件作品出问题只影响它自己，正文和其他作品照常保存。
 */
export const settleReply = async (reply: { content: string; truncated?: boolean }): Promise<SettledReply> => {
  const { visibleText, files, installables, issues } = parseReplyWorks(reply.content);
  const settled: SettledReply = { text: visibleText, attachments: [], assets: [], outcomes: [], reasons: [] };
  const add = (outcome: Omit<CollaborationOutcome, 'id'>, reason?: WorkIssueReason) => {
    settled.outcomes.push({ id: collaborationId('outcome'), ...outcome });
    settled.reasons.push(reason);
  };
  const keep = ({ attachment, blob }: { attachment: CollaborationAttachment; blob: Blob }) => {
    settled.attachments.push(attachment);
    settled.assets.push({ id: attachment.assetId, blob, createdAt: attachment.createdAt });
    return attachment.id;
  };
  const attachmentIds = new Map<object, string>();

  for (const file of files) {
    const cutShort = issues.some(issue => issue.work === file);
    const { title, format } = file;
    try {
      const attachmentId = keep(await materializeArtifact(file));
      attachmentIds.set(file, attachmentId);
      if (!cutShort) add({ status: 'done', title, format, attachmentId });
    } catch (error) {
      console.warn('[协同工作] 文件导出失败，已保留正文', { format }, error);
      if (!cutShort) add({ status: 'export-failed', title, format, source: file.content });
    }
  }
  for (const artifact of installables) {
    const attachmentId = keep(materializeInstallableArtifact(artifact));
    attachmentIds.set(artifact, attachmentId);
    if (issues.some(issue => issue.work === artifact)) continue;
    const problems = validateInstallableArtifact(artifact);
    if (problems.length) console.warn('[协同工作] 作品未通过检查', { kind: artifact.kind, problems: problems.length });
    add({ status: problems.length ? 'invalid' : 'done', title: artifact.title, kind: artifact.kind, attachmentId, ...(problems.length ? { problems } : {}) });
  }
  const limitNote = `${outputLimitTruncatedNote()}。${outputLimitAdvice('small', 'collaboration')}`;
  // 接口报了达到上限时，只有一直延续到末尾的那件是被它打断的；前面写坏的就是写坏了
  const interrupted = reply.truncated ? issues.find(issue => issue.reachesEnd) : undefined;
  issues.forEach(issue => {
    const truncated = issue === interrupted;
    const { cause, source, title, kind, format } = issue;
    const status = truncated ? 'unfinished' : issue.status;
    const reason = truncated ? '达到输出上限' : issue.reason;
    console.warn(`[协同工作] 作品${OUTCOME_LABELS[status]}`, { reason, kind, format, ...(cause ? { detail: withoutQuotedContent(cause) } : {}) });
    const attachmentId = issue.work && attachmentIds.get(issue.work);
    add({
      status, title, kind, format, source,
      problems: [truncated ? limitNote : issue.problem],
      ...(attachmentId ? { attachmentId } : {}),
    }, reason);
  });
  if (reply.truncated && !interrupted) {
    console.warn('[协同工作] 回复达到输出上限，没有写完');
    add({ status: 'unfinished', problems: [limitNote] }, '达到输出上限');
  }
  return settled;
};

/** 用留下的正文重新导出，不再请求模型。失败时抛出，由调用方提示。 */
export const retryExport = async (outcome: CollaborationOutcome): Promise<{
  attachment: CollaborationAttachment;
  asset: CollaborationAssetRecord;
  outcome: CollaborationOutcome;
}> => {
  const request: ParsedArtifactRequest = { title: outcome.title!, format: outcome.format!, content: outcome.source! };
  const { attachment, blob } = await materializeArtifact(request);
  const { source: _source, problems: _problems, ...rest } = outcome;
  return {
    attachment,
    asset: { id: attachment.assetId, blob, createdAt: attachment.createdAt },
    outcome: { ...rest, status: 'done', attachmentId: attachment.id },
  };
};

/** 每件作品报一次结局。取值都写死在代码里，不带标题、问题原文和模型名。 */
export const trackOutcomes = ({ outcomes, reasons }: SettledReply): void => outcomes.forEach(({ status, kind, format, source }, index) => {
  trackEvent('协同作品结局', {
    类型: kind ?? (format ? '文件' : source ? 'unknown' : '回复'),
    结局: OUTCOME_LABELS[status],
    ...(reasons[index] ? { 原因: reasons[index] } : {}),
  });
});
