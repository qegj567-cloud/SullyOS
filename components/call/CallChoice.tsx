import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { CaretDown, Check } from '@phosphor-icons/react';
import './callChoice.css';

export function CallChoice<T extends string>({ label, value, options, onChange, disabled, summaryRef }: {
  label: string; value: T; options: readonly {value: T; label: string; disabled?: boolean}[];
  onChange(value: T): void; disabled?: boolean; summaryRef?: React.Ref<HTMLElement>;
}) {
  const id = useId();
  const root = useRef<HTMLDetailsElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const selected = options.find(option => option.value === value)?.label || '请选择';
  const close = () => {
    if (!root.current) return;
    root.current.open = false;
    root.current.querySelector('summary')?.focus();
  };
  useLayoutEffect(() => {
    const menu = list.current;
    const anchor = root.current?.querySelector('summary');
    if (!open || !menu || !anchor) return;
    const topLayer = typeof menu.showPopover === 'function';
    if (topLayer) {
      menu.setAttribute('popover', 'manual');
      menu.showPopover();
    }
    const position = () => {
      const box = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
      const width = viewport?.width ?? window.innerWidth, height = viewport?.height ?? window.innerHeight;
      const below = top + height - box.bottom - 12, above = box.top - top - 12;
      const upwards = menu.scrollHeight > below && above > below;
      menu.style.maxHeight = Math.max(44, upwards ? above : below) + 'px';
      menu.style.left = Math.max(left + 8, Math.min(box.right - menu.offsetWidth, left + width - menu.offsetWidth - 8)) + 'px';
      menu.style.top = (upwards ? Math.max(top + 6, box.top - menu.offsetHeight - 4) : box.bottom + 4) + 'px';
    };
    position();
    const outside = (event: Event) => {
      if (root.current && !root.current.contains(event.target as Node)) root.current.open = false;
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', position);
    viewport?.addEventListener('scroll', position);
    return () => {
      if (topLayer) { menu.hidePopover(); menu.removeAttribute('popover'); }
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      viewport?.removeEventListener('resize', position);
      viewport?.removeEventListener('scroll', position);
    };
  }, [open]);
  return <details className="call-choice" ref={root} onToggle={event => setOpen(event.currentTarget.open)} onKeyDown={event => {
    if (event.key === 'Tab' && root.current?.open) requestAnimationFrame(() => {
      if (root.current && !root.current.contains(document.activeElement)) root.current.open = false;
    });
    if (event.key === 'Escape' && root.current?.open) { event.stopPropagation(); close(); }
  }}>
    <summary ref={summaryRef} aria-label={label + '，' + selected} data-choice-label={label} aria-disabled={disabled || undefined} onClick={event => { if (disabled) event.preventDefault(); }}>
      <span>{selected}</span><CaretDown size={14}/>
    </summary>
    <div ref={list} className="call-choice-options" role="radiogroup" aria-label={label}>{options.map(option =>
      <label key={option.value}>
        <input type="radio" name={id} value={option.value} disabled={disabled || option.disabled} checked={value === option.value}
          onClick={() => { if (option.value === value) close(); }}
          onChange={() => { onChange(option.value); close(); }}/>
        <span>{option.label}</span>{value === option.value && <Check size={15} aria-hidden="true"/>}
      </label>)}</div>
  </details>;
}
