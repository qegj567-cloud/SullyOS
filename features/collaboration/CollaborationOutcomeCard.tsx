import React, { useState } from 'react';
import { OUTCOME_LABELS, outcomeTypeLabel } from './outcomes';
import type { CollaborationOutcome } from './types';

/** 没能正常完成的作品在消息里的状态：是什么问题、全部原因、原文，导出失败的可以重试。 */
const CollaborationOutcomeCard: React.FC<{
  outcome: CollaborationOutcome;
  retryDisabled?: boolean;
  /** 重新导出；失败时抛出，原因写在卡片上。 */
  onRetryExport: () => Promise<void>;
  onCopySource: (source: string) => void;
}> = ({ outcome, retryDisabled, onRetryExport, onCopySource }) => {
  const [expanded, setExpanded] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [retryFailed, setRetryFailed] = useState(false);
  const retry = async () => {
    setExporting(true);
    setRetryFailed(false);
    try { await onRetryExport(); } catch (error) {
      console.error('[协同工作] 重试导出失败', { format: outcome.format }, error);
      setRetryFailed(true);
    } finally { setExporting(false); }
  };
  // 已经有附件的那件，名字在上面的附件卡上
  const name = outcome.attachmentId || !(outcome.title || outcome.kind || outcome.format) ? '' : `${outcome.title ? `${outcome.title} · ` : ''}${outcomeTypeLabel(outcome)}`;
  return (
    <section className="collab-outcome mt-2 w-full min-w-[210px] rounded-2xl border border-slate-200/80 bg-slate-50/80 px-3 py-2.5 text-xs leading-relaxed text-slate-600" data-outcome={outcome.status}>
      <p className="font-semibold text-amber-800">{OUTCOME_LABELS[outcome.status]}</p>
      {name && <p className="mt-0.5 break-words font-semibold text-slate-700">{name}</p>}
      {!!outcome.problems?.length && <ul className="mt-1 space-y-1">{outcome.problems.map((problem, index) => <li key={index} className="break-words [overflow-wrap:anywhere]">{problem}</li>)}</ul>}
      {retryFailed && <p role="alert" className="mt-1 text-rose-600">导出失败，请重试</p>}
      <div className="flex flex-wrap gap-x-4">
        {outcome.status === 'export-failed' && <button type="button" onClick={() => void retry()} disabled={exporting || retryDisabled} className="min-h-10 font-semibold text-indigo-600 disabled:opacity-40">{exporting ? '正在导出…' : '重试导出'}</button>}
        {outcome.source && <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} className="min-h-10 font-semibold text-indigo-600">{expanded ? '收起原文' : '查看原文'}</button>}
        {outcome.source && <button type="button" onClick={() => onCopySource(outcome.source!)} className="min-h-10 font-semibold text-indigo-600">复制原文</button>}
      </div>
      {/* 气泡的长按菜单跳过这一块，手机上才能选字（CollaborationWindow 的 useCollaborationLongPress） */}
      {expanded && <pre data-collab-selectable className="max-h-72 select-text overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-white px-3 py-2 font-mono text-[11px] leading-5 [overflow-wrap:anywhere]">{outcome.source}</pre>}
    </section>
  );
};

export default CollaborationOutcomeCard;
