import React from 'react';
import { CaretRight } from '@phosphor-icons/react';
import { ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';

/** 卡片里进入下一级的一行：标题、可选说明，行尾 CaretRight。危险操作只把标题标红，说明保持灰色。 */
export function AmsgNavRow({ title, sub, meta, danger = false, disabled, onClick }: {
  title: React.ReactNode; sub?: React.ReactNode; meta?: React.ReactNode; danger?: boolean; disabled?: boolean; onClick?: () => void;
}) {
  return <button type="button" disabled={disabled} onClick={onClick} className={`${ROW_CLASS} disabled:opacity-50`}>
    <span className="min-w-0 flex-1">
      <strong className={danger ? `${ROW_TITLE_CLASS} !text-red-700` : ROW_TITLE_CLASS}>{title}</strong>
      {sub ? <small className={ROW_SUB_CLASS}>{sub}</small> : null}
    </span>
    {meta}
    <CaretRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
  </button>;
}

export function AmsgIcon({ className = '' }: { className?: string }) {
  return <svg className={`amsg-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;
}
