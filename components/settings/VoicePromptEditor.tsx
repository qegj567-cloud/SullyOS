import { ApiTextarea } from './ApiInput';
import React, { useId } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { COLLAPSE_ROW_CLASS, FIELD_CLASS } from '../os/fieldStyles';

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
    <details className="group border-t border-slate-100">
      <summary className={COLLAPSE_ROW_CLASS}>{title}<CaretDown size={16} aria-hidden="true" className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" /></summary>
      <div className="space-y-2 pb-3">
        <label htmlFor={inputId} className="mx-1 block text-xs leading-relaxed text-slate-500">{hint}</label>
        <ApiTextarea id={inputId} aria-label={title} value={value}
          placeholder="留空使用内置指南，也可以载入模板后修改。" rows={6}
          onChange={event => onChange(event.target.value)} onBlur={onBlur}
          className={`${FIELD_CLASS} resize-y font-mono leading-relaxed`} />
        <div className="mx-1 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-500">{value.trim() ? `已自定义 · ${value.length} 字` : '使用内置默认'}</span>
          <div className="flex gap-4">
            <button type="button" onClick={() => onApply(template)} className="relative before:absolute before:-inset-x-2 before:-top-2 before:-bottom-3 before:content-[''] font-semibold text-primary-text">载入默认模板</button>
            <button type="button" onClick={() => onApply('')} disabled={!value.trim()}
              className="relative before:absolute before:-inset-x-2 before:-top-2 before:-bottom-3 before:content-[''] font-semibold text-red-600 disabled:opacity-40">清空（恢复默认）</button>
          </div>
        </div>
      </div>
    </details>
  );
}
