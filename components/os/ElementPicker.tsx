import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DotsSixVertical } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackElementPick } from '../../utils/beautyAnalytics';
import { workshopScope } from '../../utils/decorationWorkshop';
import { pickDown, pickForAi, pickUnder, pickUp, resolvePick, TAP_THROUGH_NAMES, type PickResult } from '../../utils/elementPicker';
import { noteUnnamedPick, openModals, type PickEditor } from '../../utils/elementPickSession';
import { clampBubblePos, resolveSafeTopInset } from '../../utils/floatingBallBounds';
import { isIOSStandaloneWebApp, readSafeAreaInsets } from '../../utils/iosStandalone';

/**
 * 「选择元素」的浮条、高亮框和信息面板。见 docs/beauty-element-picker.md。
 * 自己的界面在 Shadow DOM 里，宿主样式全部内联 !important：正在改的白框 CSS 再坏也藏不掉它。
 * 对应用的 DOM 只读，高亮框画在自己这一层，不往被选元素上写任何东西。
 */
const HOST_STYLE = 'all:initial!important;position:fixed!important;inset:0!important;display:block!important;pointer-events:none!important;z-index:2147483647!important;';

/**
 * 模态 <dialog> 会让自己以外的整个页面 inert，连顶层的 popover 也点不了，只有它的后代例外。
 * 所以有弹窗时把宿主搬进最上层的弹窗，关掉后再搬出来；宿主同时是 popover，位置按视口算，不受弹窗的 transform 和 overflow 影响。
 */
function usePickerHost() {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  // 观察器回调里的错误到不了错误边界，转到渲染里抛
  if (failure) throw failure.error;
  useLayoutEffect(() => {
    const element = document.createElement('div');
    element.style.cssText = HOST_STYLE;
    // 聊天的加号面板点到外面会收起，它把 role=dialog 里的点按当作面板内操作；有这个角色才能在面板开着时切到「选择」
    element.setAttribute('role', 'dialog');
    element.setAttribute('aria-label', '选择元素');
    const popover = typeof element.showPopover === 'function';
    if (popover) element.setAttribute('popover', 'manual');
    element.attachShadow({ mode: 'open' });
    // 自己的点按不能冒泡给所在的弹窗，很多弹窗点到就关
    const swallow = (event: Event) => event.stopPropagation();
    const kinds = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchmove', 'touchend', 'keydown', 'keyup', 'wheel'];
    kinds.forEach(kind => element.addEventListener(kind, swallow));

    let order: HTMLDialogElement[] = [];
    const place = () => {
      const opened = openModals();
      // 打开顺序就是层叠顺序，DOM 顺序不是；新出现的排在最后
      order = [...order.filter(dialog => opened.includes(dialog)), ...opened.filter(dialog => !order.includes(dialog))];
      const parent = order[order.length - 1] ?? document.documentElement;
      if (element.parentNode !== parent) parent.append(element);
      if (popover && !element.matches(':popover-open')) element.showPopover();
    };
    try { place(); } catch (error) { element.remove(); /* 这里抛出后 React 不会执行清理 */ throw error; }
    const observer = new MutationObserver(() => { try { place(); } catch (error) { setFailure({ error }); } });
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    setHost(element);
    return () => { observer.disconnect(); element.remove(); };
  }, []);
  return host;
}

const BLOCKED = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'touchstart', 'touchmove', 'touchend',
  'click', 'dblclick', 'auxclick', 'contextmenu', 'dragstart', 'selectstart'];
const TAP_SLOP = 10;
type Point = { x: number; y: number };

/** 选择状态：在捕获阶段的最前面截住点按。只停止分发，不取消 touchstart / touchmove 的默认行为，原生滚动照常。 */
function useTapCapture(host: HTMLElement | null, active: boolean, onTap: (target: Element, point: Point) => void) {
  const latest = useRef(onTap);
  useLayoutEffect(() => { latest.current = onTap; });
  useEffect(() => {
    if (!host || !active) return;
    // iOS 点按钮不会带走输入框的焦点，不收回的话键盘还在，按回车会把消息发出去
    if (document.activeElement !== host) (document.activeElement as HTMLElement | null)?.blur?.();
    const style = document.createElement('style');
    // iframe 里的点按到不了外层页面，让它不接点按，才选得到它外面那层；长按时不弹系统预览、不选字
    style.textContent = `iframe{pointer-events:none!important}${TAP_THROUGH_NAMES.map(name => `:root .${name}`).join()}{pointer-events:auto!important}`
      + '*{-webkit-touch-callout:none!important;-webkit-user-select:none!important;user-select:none!important}';
    document.head.append(style);
    let down: (Point & { id: number }) | null = null;
    const handle = (event: Event) => {
      const path = event.composedPath();
      if (path.includes(host)) return;
      event.stopImmediatePropagation();
      // 取消 touchend 的默认行为：不聚焦输入框弹键盘，也不会补一次点按落到刚出现的面板上
      if (!event.type.startsWith('pointer') && event.type !== 'touchstart' && event.type !== 'touchmove' && event.cancelable) event.preventDefault();
      if (!(event instanceof PointerEvent)) return;
      if (event.type === 'pointerdown') down = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
      else if (!down || down.id !== event.pointerId) return;
      else if (event.type === 'pointercancel' || Math.hypot(event.clientX - down.x, event.clientY - down.y) > TAP_SLOP) down = null;
      else if (event.type === 'pointerup') {
        down = null;
        // 用 pointerup 而不是 click：未输入内容时的发送键是 disabled，收不到 click，但它是常被美化的元素
        if (path[0] instanceof Element) latest.current(path[0], { x: event.clientX, y: event.clientY });
      }
    };
    BLOCKED.forEach(type => window.addEventListener(type, handle, { capture: true, passive: type === 'touchstart' || type === 'touchmove' }));
    return () => { style.remove(); BLOCKED.forEach(type => window.removeEventListener(type, handle, true)); };
  }, [host, active]);
}

/** 高亮框逐帧跟随滚动和布局变化；元素离开页面时通知清掉。 */
function useHighlight(host: HTMLElement | null, element: Element | null, onGone: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(onGone);
  useLayoutEffect(() => { latest.current = onGone; });
  useLayoutEffect(() => {
    if (!host || !element) return;
    let frame = 0, last = '';
    const follow = () => {
      if (!element.isConnected) { latest.current(); return; }
      const rect = element.getBoundingClientRect(), origin = host.getBoundingClientRect();
      const next = `transform:translate(${rect.left - origin.left}px,${rect.top - origin.top}px);width:${rect.width}px;height:${rect.height}px`;
      if (next !== last && box.current) box.current.style.cssText = last = next;
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [host, element]);
  return box;
}

// 界面在 Shadow DOM 里，Tailwind 和 components/os 的 SegmentedControl 都进不来，所以样式和「浏览 / 选择」在这里自己写。
// 高亮框用固定的蓝色加白边，不跟主题色：聊天常被改成和主题同色，跟着走就看不出框在哪里。
const STYLE = `
  * { box-sizing:border-box; }
  .bar, .panel { position:absolute; pointer-events:auto; background:#fff; color:#1e293b; border:1px solid #e2e8f0; border-radius:16px;
    box-shadow:0 6px 24px #0f172a33; font:14px/1.45 system-ui,sans-serif; color-scheme:light; user-select:none; -webkit-user-select:none; -webkit-tap-highlight-color:transparent; }
  /* 宽度不能随 left 收缩：居中和拖到右侧时可用宽度变小，按钮文字会被挤成竖排 */
  .bar { display:flex; align-items:center; padding:4px; width:max-content; }
  .bar.home { left:50%; transform:translateX(-50%); bottom:calc(var(--safe-bottom, 0px) + var(--keyboard-inset, 0px) + 96px); }
  .panel { left:8px; right:8px; margin:0 auto; max-width:480px; max-height:46%; overflow-y:auto; overscroll-behavior:contain; padding:8px 12px 0; }
  .panel > :last-child { padding-bottom:12px; }
  .panel.top { top:calc(var(--chrome-top, 0px) + 8px); }
  .panel.bottom { bottom:calc(var(--safe-bottom, 0px) + var(--keyboard-inset, 0px) + 8px); }
  button { font:inherit; font-weight:600; min-height:44px; min-width:44px; padding:0 14px; border:0; border-radius:12px; background:#f1f5f9; color:#475569; touch-action:manipulation; cursor:pointer; }
  button:disabled { opacity:.4; cursor:default; }
  button:focus-visible { outline:2px solid var(--primary-text, #626e53); outline-offset:1px; }
  .primary, .modes [aria-checked=true] { background:var(--primary-fill, #6c7a5c); color:var(--on-primary, #fff); }
  .plain { background:transparent; }
  .grip { display:flex; align-items:center; justify-content:center; padding:0; background:transparent; color:#64748b; touch-action:none; cursor:grab; }
  .modes { display:flex; background:#f1f5f9; border-radius:12px; }
  .head { display:flex; justify-content:space-between; gap:8px; }
  .close { display:flex; }
  .name { margin:10px 0 0; font-size:16px; font-weight:700; }
  code { display:block; font:12px/1.5 ui-monospace,Menlo,monospace; color:#475569; overflow-wrap:anywhere; }
  .levels, .actions { display:flex; gap:8px; margin-top:10px; }
  /* 选择器长时面板要滚动，「使用」固定在底边，不会滚到看不见的地方 */
  .actions { position:sticky; bottom:0; margin:10px -12px 0; padding:10px 12px; background:#fff; border-top:1px solid #e2e8f0; flex-wrap:wrap; }
  .actions p { flex-basis:100%; margin:0; text-align:center; }
  .levels button, .actions button { flex:1; }
  .choices { margin-top:10px; }
  .choices button { display:block; width:100%; text-align:left; padding:8px 10px; border-radius:10px; background:transparent; color:#1e293b; }
  .choices [aria-checked=true] { background:hsl(var(--primary-hue, 88), var(--primary-sat, 14%), 92%); color:var(--primary-text, #626e53); }
  p { margin:8px 0 0; font-size:13px; color:#475569; }
  .box { position:absolute; left:0; top:0; border-radius:4px; background:#3b82f61f; box-shadow:0 0 0 2px #2563eb, 0 0 0 4px #fff; }
`;

export default function ElementPicker({ editor, onFinish }: { editor: PickEditor; onFinish: (selector?: string) => void }) {
  const scope = useMemo(() => workshopScope(editor), [editor]);
  const host = usePickerHost();
  const [selecting, setSelecting] = useState(false);
  const [pick, setPick] = useState<(PickResult & { tapped: Element; point: Point; side: 'top' | 'bottom' }) | null>(null);
  const [choice, setChoice] = useState(0);
  const [status, setStatus] = useState('');
  const [position, setPosition] = useState<Point | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<(Point & { id: number }) | null>(null);

  const show = (result: PickResult, tapped: Element, point: Point) => {
    // 面板放在空余更多的一侧，不挡住选中的元素；没有选中元素时按点到的位置放
    const rect = result.element?.getBoundingClientRect();
    const above = rect ? rect.top : point.y, below = window.innerHeight - (rect ? rect.bottom : point.y);
    setPick({ ...result, tapped, point, side: above > below ? 'top' : 'bottom' });
    // 默认最窄的一条：只改点到的这一种，不会顺带改到其他卡片或另一方的消息
    setChoice(Math.max(0, result.candidates.length - 1)); setStatus('');
  };
  useTapCapture(host, selecting, (tapped, point) => {
    // 再点同一处：换成被它盖住的那个，头像框下面的头像图片只有这样才选得到
    const target = (pick?.tapped === tapped && pickUnder(tapped, point)) || tapped;
    const result = resolvePick(target, scope, point);
    if (!result.element) noteUnnamedPick();
    show(result, target, point);
  });
  const box = useHighlight(host, pick?.element ?? null, () => setPick(null));
  const setMode = (next: boolean) => { setSelecting(next); setPick(null); };

  // 浏览状态不接管返回，用户要靠它在应用间走动；选择状态先收起面板，再按一次等于「取消」
  useLocalBackHandler(() => { if (pick) setPick(null); else onFinish(); return true; }, 9000, selecting);

  // 选中聊天界面这种大范围时，找下一层要扫过全部消息，不能每次渲染都做
  const { up, down } = useMemo(() => pick?.element ? { up: pickUp(pick.element), down: pickDown(pick.element, pick.tapped, pick.point) } : { up: null, down: null }, [pick]);
  const step = (element: Element | null) => { if (element && pick) show(resolvePick(element, scope), pick.tapped, pick.point); };
  const selected = pick?.candidates[choice];

  const moveTo = (x: number, y: number) => {
    const rect = bar.current?.getBoundingClientRect();
    if (!rect) return;
    const safe = readSafeAreaInsets(), viewport = window.visualViewport;
    const insetTop = resolveSafeTopInset({
      standaloneSafeTop: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--standalone-safe-area-top')) || 0,
      probedSafeTop: safe.top, isIOSStandalone: isIOSStandaloneWebApp(),
    });
    setPosition(clampBubblePos(x, y, {
      // clampBubblePos 按正方形的球算，浮条更宽，把多出来的宽度从容器里扣掉
      parentW: window.innerWidth - (rect.width - rect.height), bubble: rect.height,
      parentH: viewport ? Math.min(window.innerHeight, viewport.offsetTop + viewport.height) : window.innerHeight,
      insetTop, insetBottom: safe.bottom,
    }));
  };
  const constrain = useRef(() => {});
  useLayoutEffect(() => { constrain.current = () => { if (position) moveTo(position.x, position.y); }; });
  useEffect(() => {
    const run = () => constrain.current(), viewport = window.visualViewport;
    window.addEventListener('resize', run); viewport?.addEventListener('resize', run);
    return () => { window.removeEventListener('resize', run); viewport?.removeEventListener('resize', run); };
  }, []);

  const copy = async () => {
    if (!pick) return;
    try {
      await navigator.clipboard.writeText(pickForAi(pick, scope));
      setStatus('已复制，可发送给任意 AI'); trackElementPick('copy', editor);
    } catch (error) { console.warn('[ElementPick] 复制元素说明失败', error); setStatus('复制失败，请重试'); }
  };

  if (!host?.shadowRoot) return null;
  const modes = <div className="modes" role="radiogroup" aria-label="点按方式">
    {([[false, '浏览'], [true, '选择']] as const).map(([value, label]) => <button key={label} type="button" role="radio" aria-checked={selecting === value}
      onClick={() => { if (selecting !== value) setMode(value); }}>{label}</button>)}
  </div>;
  const cancel = <button type="button" className="plain" onClick={() => onFinish()}>取消</button>;
  return createPortal(<>
    <style>{STYLE}</style>
    {pick?.element && <div ref={box} className="box" />}
    {!pick && <div ref={bar} className={position ? 'bar' : 'bar home'} style={position ? { left: position.x, top: position.y } : undefined}>
      <button type="button" className="grip" aria-label="移动浮条"
        onPointerDown={event => {
          const rect = bar.current!.getBoundingClientRect();
          drag.current = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => { if (drag.current?.id === event.pointerId) moveTo(event.clientX - drag.current.x, event.clientY - drag.current.y); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <DotsSixVertical size={20} weight="bold" aria-hidden="true" />
      </button>
      {modes}{cancel}
    </div>}
    {pick && <div className={`panel ${pick.side}`}>
      {/* 面板在上方时会盖住顶栏，收起后才点得到 */}
      <div className="head">{modes}<span className="close"><button type="button" className="plain" onClick={() => setPick(null)}>收起</button>{cancel}</span></div>
      {pick.element && <>
        <div className="name" role="status">{pick.title}</div>
        {!pick.candidates.length && <code>.{pick.className}</code>}
        <div className="levels">
          <button type="button" disabled={!up} onClick={() => step(up)}>上一层</button>
          <button type="button" disabled={!down} onClick={() => step(down)}>下一层</button>
        </div>
      </>}
      {pick.notices.map(text => <p key={text}>{text}</p>)}
      {!!pick.candidates.length && <div className="choices" role="radiogroup" aria-label="选择器范围">
        {/* 默认选中的是最窄的一条，排在最上面，面板要滚动时也看得到 */}
        {pick.candidates.map((item, index) => <button key={item.selector} type="button" role="radio" aria-checked={index === choice} onClick={() => setChoice(index)}>
          {item.label}<code>{item.selector}</code>
        </button>).reverse()}
      </div>}
      {pick.element && <div className="actions">
        {status && <p role="status">{status}</p>}
        <button type="button" disabled={!selected} onClick={() => void copy()}>复制给 AI</button>
        <button type="button" className="primary" disabled={!selected}
          onClick={() => { if (selected) onFinish(selected.selector); }}>使用</button>
      </div>}
    </div>}
  </>, host.shadowRoot);
}
