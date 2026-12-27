import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MagnifyingGlass, X } from '@phosphor-icons/react';
import { FIELD_CLASS } from './fieldStyles';
import { onOutsideGesture } from '../../utils/outsideGesture';
import './SearchField.css';

type SearchFieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'className'> & {
  value: string;
  onChange: (value: string) => void;
  /** 读屏用的名称，如「搜索角色」。 */
  'aria-label': string;
  /** 外层定位壳的类名：原来输入框在布局里占位（flex-1 之类）时写在这里 */
  className?: string;
  /** 输入框自己的类名，不传用系统页的样式。主题应用传自己的类名，外观完全由它决定 */
  inputClassName?: string;
  /** 外层已经画了放大镜时关掉 */
  icon?: boolean;
  /** 点搜索框以外的地方、滑动列表时收起键盘 */
  dismissOutside?: boolean;
  /** 部分 WebView 会在后台往输入框里填账号：没有焦点时冒出来的文字不收 */
  rejectAutofill?: boolean;
};

// 安卓键盘打英文时也一直处于组字状态，直到输完一个词；停顿这么久就先按当前文字筛选，否则搜英文名会没有反应。
const ANDROID_COMPOSING_IDLE_MS = 700;

/**
 * 全站的搜索框：放大镜、清空键、回车只收键盘。
 * 输入法组字期间不通知外面，组字结束报一次，列表不会按半截拼音跳动。
 */
const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { value, onChange, className = '', inputClassName = FIELD_CLASS, icon = true, dismissOutside = false, rejectAutofill = false, onKeyDown, ...rest }, forwardedRef,
) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(forwardedRef, () => input.current!, []);
  const composing = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  // 组字期间框里显示的文字；null 表示跟随 value
  const [draft, setDraft] = useState<string | null>(null);

  const report = useRef(onChange);
  report.current = onChange;
  // 组字期间 value 变了，只可能是外面改的（清空、换了一页），显示跟着走
  const reported = useRef(value);
  useEffect(() => {
    if (value === reported.current) return;
    reported.current = value;
    dropPending();
  }, [value]);

  const emit = (next: string) => {
    reported.current = next;
    report.current(next);
  };

  // 组字期间的文字先存着，停顿够久或组字结束再上报。没选字就去点结果时，mousedown 先让输入框失焦、把拼音当关键词提交，
  // 当场上报的话列表在 click 之前就换了。所以按着的时候不报，抬手后隔一个任务再报（触屏的 mousedown 和 click 在同一个任务里）。
  const pending = useRef<string | null>(null);
  const pressing = useRef(false);
  const flush = () => {
    if (pressing.current || pending.current === null) return;
    const next = pending.current;
    pending.current = null;
    if (!composing.current) setDraft(null);
    // 停顿时报过的不再报：调用处把每次上报当成换了关键词，会翻回第一页、清掉勾选
    if (next !== reported.current) emit(next);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const reportLater = (next: string, delay: number) => {
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flushRef.current(), delay);
  };
  const dropPending = () => {
    pending.current = null;
    window.clearTimeout(timer.current);
    setDraft(null);
  };
  useEffect(() => {
    // 只认左键和触摸；系统右键菜单弹出后可能不再派发 pointerup，等不到就一直不上报
    const down = (event: PointerEvent) => { pressing.current = event.button === 0; };
    const up = () => {
      pressing.current = false;
      if (pending.current !== null) reportLater(pending.current, composing.current ? ANDROID_COMPOSING_IDLE_MS : 0);
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    document.addEventListener('contextmenu', up, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      document.removeEventListener('contextmenu', up, true);
      window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => dismissOutside ? onOutsideGesture(
    target => !!input.current?.parentElement?.contains(target),
    () => { if (document.activeElement === input.current) input.current?.blur(); },
  ) : undefined, [dismissOutside]);

  return <span className={`search-field ${icon ? 'has-icon' : ''} ${className}`}>
    {icon && <MagnifyingGlass size={16} className="search-field-icon" aria-hidden="true" />}
    <input autoComplete="off" enterKeyHint="done" {...rest} ref={input} type="search" className={`search-field-input ${inputClassName}`} value={draft ?? value}
      onChange={event => {
        const next = event.target.value;
        if (!composing.current) {
          if (rejectAutofill && next && document.activeElement !== input.current) return;
          dropPending(); emit(next); return;
        }
        setDraft(next);
        if (/Android/i.test(navigator.userAgent)) reportLater(next, ANDROID_COMPOSING_IDLE_MS);
      }}
      onCompositionStart={event => { composing.current = true; setDraft(event.currentTarget.value); }}
      onCompositionEnd={event => {
        composing.current = false;
        setDraft(event.currentTarget.value);
        reportLater(event.currentTarget.value, 0);
      }}
      onKeyDown={event => {
        onKeyDown?.(event);
        // Safari 里确认候选词的回车 isComposing 已经是 false，只能靠 229 认出来
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        event.currentTarget.blur();
      }} />
    {(draft ?? value) && !rest.disabled && <button type="button" className="search-field-clear" aria-label="清空搜索" onClick={() => {
      composing.current = false;
      dropPending();
      emit('');
      input.current?.focus();
    }}><X size={14} aria-hidden="true" /></button>}
  </span>;
});

export default SearchField;
