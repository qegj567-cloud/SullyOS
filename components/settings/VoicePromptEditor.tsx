import { ApiTextarea } from './ApiInput';
import React, { useId } from 'react';

export default function VoicePromptEditor({ title, hint, value, template, onChange, onBlur, onApply }: {
  title: string;
  hint: string;
  value: string;
  template: string;
  onChange: (text: string) => void;
  onBlur: () => void;
  onApply: (text: string) => void;
}) {
  const inputId = useId();
  return (
    <details className="rounded-xl border border-slate-200/70 px-3 py-2.5">
      <summary className="cursor-pointer text-xs font-semibold text-slate-600">{title}</summary>
      <div className="mt-3 space-y-2">
        <label htmlFor={inputId} className="block text-[11px] text-slate-500">{hint}</label>
        <ApiTextarea id={inputId} aria-label={title} value={value}
          placeholder="留空使用内置指南，也可以载入模板后修改。" rows={6}
          onChange={event => onChange(event.target.value)} onBlur={onBlur}
          className="w-full resize-y rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs leading-relaxed" />
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-500">{value.trim() ? `已自定义 · ${value.length} 字` : '使用内置默认'}</span>
          <div className="flex gap-3">
            <button type="button" onClick={() => onApply(template)} className="font-semibold text-slate-600">载入默认模板</button>
            <button type="button" onClick={() => onApply('')} disabled={!value.trim()}
              className="text-rose-600 disabled:opacity-40">清空（恢复默认）</button>
          </div>
        </div>
      </div>
    </details>
  );
}
