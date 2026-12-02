import React, { useState } from 'react';
import type { DatabaseFailure } from '../utils/databaseHealth';
import { databaseDiagnosticReport } from '../utils/databaseOpenDiagnostics';
import { trackEvent } from '../utils/analytics';

/** History is read only when opened/copied, including after the archive recovers. */
export default function DatabaseDiagnosticDetails({ failure, initiallyOpen = false }: {
  failure?: DatabaseFailure; initiallyOpen?: boolean;
}) {
  const [diagnostic, setDiagnostic] = useState(() => initiallyOpen ? databaseDiagnosticReport(failure) : '');
  const [copyStatus, setCopyStatus] = useState('');
  return <details open={initiallyOpen || undefined} className="group w-full py-3 text-left" onToggle={event => {
    if (!event.currentTarget.open) return;
    setDiagnostic(databaseDiagnosticReport(failure));
    // 观察期埋点：只数设置页里手动展开的，故障页默认展开不算
    if (!initiallyOpen) trackEvent('展开本地数据库诊断');
  }}>
    <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-slate-600 [&::-webkit-details-marker]:hidden">本地数据库诊断（不含聊天、角色或密钥）<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor" aria-hidden="true" className="ml-auto h-3 w-3 shrink-0 text-slate-300 transition-transform group-open:rotate-180"><path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" /></svg></summary>
    <p className="mt-2 leading-relaxed">仅保存在本机，不自动上传；读取恢复后仍可复制最近的记录。</p>
    <textarea aria-label="数据库诊断" readOnly value={diagnostic}
      className="mt-2 h-44 w-full select-text rounded-lg border border-slate-200 bg-white p-2 font-mono font-normal text-xs" />
    <button type="button" className="mt-2 rounded-lg border border-slate-200 px-3 py-2" onClick={async () => {
      const latest = databaseDiagnosticReport(failure);
      setDiagnostic(latest);
      trackEvent('复制本地数据库诊断', { 位置: initiallyOpen ? '数据库故障页' : '设置页' });
      try { await navigator.clipboard.writeText(latest); setCopyStatus('已复制，可发给开发者排查'); }
      catch { setCopyStatus('请长按或选中上方文字复制'); }
    }}>复制诊断</button>
    <span role="status" className="mt-2 block">{copyStatus}</span>
  </details>;
}
