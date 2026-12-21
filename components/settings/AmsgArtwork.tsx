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

export function AmsgIcon({ name, className = '' }: { name: 'message' | 'layers' | 'chevron' | 'bell' | 'device' | 'signal' | 'link' | 'settings' | 'info' | 'clock' | 'send'; className?: string }) {
  const paths = {
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" /></>,
    chevron: <path d="m9 5 7 7-7 7" />,
    message: <><path d="M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M8 10h.01M12 10h.01M16 10h.01" strokeWidth="3" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4M12 2V1" /></>,
    device: <><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M10 5h4M12 19h.01" /></>,
    signal: <><path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M12 14v8" /><circle cx="12" cy="11" r="2" /></>,
    link: <><path d="m10 14 4-4M9 16l-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M15 8l2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(0 -1)" /></>,
    settings: <><path d="M3 7h5M13 7h8M3 17h10M18 17h3" /><circle cx="10" cy="7" r="3" /><circle cx="16" cy="17" r="3" /></>,
    info: <><circle cx="12" cy="12" r="10" /><path d="M12 11v6M12 7h.01" /></>,
    clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 3" /></>,
    send: <><path d="m13 3 8 0 0 8M21 3 10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" /></>,
  };
  return <svg className={`amsg-icon ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
