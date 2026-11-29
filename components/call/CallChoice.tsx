import React, { useId, useRef } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import './callChoice.css';

export function CallChoice<T extends string>({ label, value, options, onChange, disabled, summaryRef }: {
  label: string; value: T; options: readonly {value: T; label: string; disabled?: boolean}[];
  onChange(value: T): void; disabled?: boolean; summaryRef?: React.Ref<HTMLElement>;
}) {
  const id = useId();
  const root = useRef<HTMLDetailsElement>(null);
  const close = () => {
    if (!root.current) return;
    root.current.open = false;
    root.current.querySelector('summary')?.focus();
  };
  return <details className="call-choice" ref={root} onKeyDown={event => {
    if (event.key === 'Escape' && root.current?.open) { event.stopPropagation(); close(); }
  }}>
    <summary ref={summaryRef} aria-label={label + '，' + (options.find(option => option.value === value)?.label || '请选择')} data-choice-label={label} aria-disabled={disabled || undefined} onClick={event => { if (disabled) event.preventDefault(); }}>
      <span>{options.find(option => option.value === value)?.label || '请选择'}</span><CaretDown size={14}/>
    </summary>
    <div role="radiogroup" aria-label={label}>{options.map(option =>
      <label key={option.value}>
        <input type="radio" name={id} value={option.value} disabled={disabled || option.disabled} checked={value === option.value}
          onClick={() => { if (option.value === value) close(); }}
          onChange={() => { onChange(option.value); close(); }}/>
        <span>{option.label}</span>{value === option.value && <Check size={15} aria-hidden="true"/>}
      </label>)}</div>
  </details>;
}
