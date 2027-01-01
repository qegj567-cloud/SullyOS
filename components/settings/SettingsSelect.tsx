import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { onSoftKeyboardChange } from '../../utils/iosStandalone';
import { matchesSearch } from '../../utils/textSearch';
import SearchField from '../os/SearchField';
import './settingsSelect.css';

export default function SettingsSelect({ label, value, options, onChange, searchPlaceholder }: {
  label: string;
  searchPlaceholder?: string;
  value: string;
  options: { value: string; label: string; description?: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const gesture = useRef({ x: 0, y: 0, moved: false });
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useState('');
  const shown = searchPlaceholder && query ? options.filter(o => matchesSearch(o.label + ' ' + (o.description || ''), query)) : options;
  const close = (restore = true) => { setOpen(false); if (restore) trigger.current?.focus({ preventScroll: true }); };
  useLocalBackHandler(() => { close(); return true; }, 110, open);
  const show = () => {
    setQuery('');
    setIndex(Math.max(0, options.findIndex(option => option.value === value)));
    setOpen(true);
  };
  const place = () => {
    const style = menu.current!.style;
    // 外壳、弹着键盘的 body 和原生弹窗都会成为 fixed 的定位范围，先放到左上角量出它的起点
    Object.assign(style, { left: '0', top: '0', transform: '' });
    const origin = menu.current!.getBoundingClientRect();
    const rect = trigger.current!.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop || 0;
    const bottom = top + (viewport?.height || window.innerHeight);
    const width = Math.min(Math.max(rect.width, 224), window.innerWidth - 24);
    const below = bottom - rect.bottom - 12;
    const above = rect.top - top - 12;
    const down = below >= Math.min(260, options.length * 52 + 12) || below >= above;
    Object.assign(style, {
      left: `${Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) - origin.left}px`,
      top: `${(down ? rect.bottom + 6 : rect.top - 6) - origin.top}px`,
      transform: down ? '' : 'translateY(-100%)',
      width: `${width}px`,
      maxHeight: `${Math.max(80, Math.min(300, down ? below : above))}px`,
    });
  };
  useLayoutEffect(() => {
    if (!open) return;
    place();
    // 打开菜单会让输入框失焦、收起键盘，页面随之变高、滚动，菜单跟着按钮重摆；手指在菜单外滑动前先有按下，由 outside 关掉
    let frame = 0;
    const stopKeyboard = onSoftKeyboardChange(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); });
    menu.current?.focus({ preventScroll: true });
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) close(false); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      stopKeyboard(); cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside, true); document.removeEventListener('scroll', place, true); window.removeEventListener('resize', place);
    };
  }, [open]);
  useEffect(() => {
    if (open) menu.current?.querySelectorAll('[role=option]')[index]?.scrollIntoView?.({ block: 'nearest' });
  }, [index, open]);
  const choose = (next: string) => { onChange(next); close(); };
  const items = open && shown.map((option, i) => <div key={option.value} id={`${id}-${i}`} role="option" aria-selected={value === option.value}
        data-focused={index === i || undefined} className="settings-select-option" onPointerMove={() => setIndex(i)}
        onPointerDown={event => { if (event.pointerType === 'mouse') event.preventDefault(); }} onClick={event => { if (!gesture.current.moved || event.detail === 0) choose(option.value); }}>
        <span><span className="settings-select-name">{option.label}</span>{option.description && <span className="settings-select-description">{option.description}</span>}</span>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" style={{ visibility: value === option.value ? 'visible' : 'hidden' }}><path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </div>);
  return <div ref={root} className="settings-select" data-settings-select-open={open || undefined}
    onBlur={event => {
      if (searchPlaceholder && !event.relatedTarget && event.target instanceof HTMLInputElement) {
        menu.current?.focus({ preventScroll: true });
      } else if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
    }}>
    <button ref={trigger} type="button" className="settings-select-trigger" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => open ? close() : show()} onKeyDown={event => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show(); } }}>
      <span>{options.find(option => option.value === value)?.label || '请选择'}</span>
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none"><path d="m6 8 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    {open && <div ref={menu} id={searchPlaceholder ? undefined : id} role={searchPlaceholder ? 'group' : 'listbox'} aria-label={label}
      aria-activedescendant={shown.length ? `${id}-${index}` : undefined} tabIndex={0}
      className="settings-select-menu overflow-y-auto"
      onPointerDown={event => { gesture.current = { x: event.clientX, y: event.clientY, moved: false }; }}
      onPointerMove={event => { if (Math.hypot(event.clientX - gesture.current.x, event.clientY - gesture.current.y) > 8) gesture.current.moved = true; }}
      onPointerCancel={() => { gesture.current.moved = true; }}
      onScroll={() => { gesture.current.moved = true; }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.target instanceof HTMLInputElement && !['Escape','ArrowDown','ArrowUp'].includes(event.key)) return;
        if (event.target instanceof HTMLButtonElement && event.key !== 'Escape') return;
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); }
        else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
          event.preventDefault();
          if (event.target instanceof HTMLInputElement) { menu.current?.focus({ preventScroll: true }); return; }
          if (shown.length) setIndex(current => event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
        } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (shown[index]) choose(shown[index].value); }
      }}>
      {searchPlaceholder && <SearchField aria-label={searchPlaceholder} placeholder={searchPlaceholder} className="settings-select-search"
        inputClassName="" value={query} onChange={text => { setQuery(text); setIndex(0); if (menu.current) menu.current.scrollTop = 0; }} />}
      {!shown.length && <span className="settings-select-option" role="status">未找到匹配项</span>}
      {searchPlaceholder ? <div id={id} role="listbox" aria-label={label}>{items}</div> : items}
    </div>}
  </div>;
}
