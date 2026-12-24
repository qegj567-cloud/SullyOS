/**
 * 全局悬浮 Mini 播放器
 * 仅在 非 Music / 非 Launcher 应用里 显示，表示「后台正在放歌」。
 * Launcher 页让位给已有的 Dock，Music 页让位给页面内自带的 MiniPlayer。
 *
 * 默认折叠：只显示一个带封面的小圆球，点开才展开完整控制条；
 * 小球可拖动、可长按隐藏；切到新歌时会自动再出现。
 */
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Play, Pause, SkipForward, SkipBack, CaretDown, X, MusicNote } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { useMusic, useMusicProgress } from '../../context/MusicContext';
import { AppID } from '../../types';
import { readOverlaySafeInsets } from '../../utils/iosStandalone';
import {
  clampBubblePos,
  clampExpandedBottom,
  resolveInsets,
} from '../../utils/floatingBallBounds';
// 弹窗打开时压暗、关点击的规则和快捷导航悬浮球共用
import './NavigationBall.css';
import TokenImg from './TokenImg';

// 本地曲目没有封面（albumPic 为空），不渲染 <img>，免得露出浏览器裂图
const CoverFallback: React.FC<{ className: string }> = ({ className }) => (
  <div className={`${className} flex items-center justify-center bg-gradient-to-br from-violet-200 to-fuchsia-200`}>
    <MusicNote size={16} weight="duotone" className="text-violet-500" />
  </div>
);

const STORAGE_KEY = 'globalMiniPlayer.bubblePos.v1';
const HIDDEN_KEY = 'globalMiniPlayer.hidden.v1';
const EXPANDED_BOTTOM_KEY = 'globalMiniPlayer.expandedBottom.v1';
const DRAG_THRESHOLD = 4; // 像素：超过这个位移算拖动，不触发点击

type Pos = { x: number; y: number } | null;

const readPos = (): Pos => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p?.x === 'number' && typeof p?.y === 'number') return p;
  } catch {}
  return null;
};

const readExpandedBottom = (): number | null => {
  try {
    const raw = localStorage.getItem(EXPANDED_BOTTOM_KEY);
    if (!raw) return null;
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
};

// 把父容器（PhoneShell 外壳）的 padding 与安全区合成球要让出的高度。
// 只在每次拖拽手势开始（pointerdown）时调一次并缓存进 dragState：
// safe-area 读取可能触发样式计算 / 探针读取，放进高频 pointermove 会抖。
const computeInsets = (parent: HTMLElement) => {
  const cs = window.getComputedStyle(parent);
  const safe = readOverlaySafeInsets();
  return {
    ...resolveInsets({
      padTop: parseFloat(cs.paddingTop) || 0,
      padBottom: parseFloat(cs.paddingBottom) || 0,
      safeTop: safe.top,
    }),
    insetLeft: safe.left,
    insetRight: safe.right,
  };
};

const GlobalMiniPlayer: React.FC = () => {
  const { activeApp } = useOS();
  const { current, playing, togglePlay, nextSong, prevSong, duration } = useMusic();
  const { progress } = useMusicProgress();

  const [expanded, setExpanded] = useState(false); // 默认折叠
  const [pos, setPos] = useState<Pos>(() => readPos()); // null = 默认右下
  const [expandedBottom, setExpandedBottom] = useState<number | null>(() => readExpandedBottom()); // 展开态距底部像素
  const [hidden, setHidden] = useState<boolean>(() => {
    try { return sessionStorage.getItem(HIDDEN_KEY) === '1'; } catch { return false; }
  });

  const expandedRef = useRef<HTMLDivElement | null>(null);
  const expandedDragState = useRef<{
    startY: number;
    startBottom: number;
    parentH: number;
    selfH: number;
    insetTop: number;
    insetBottom: number;
    moved: boolean;
    pointerId: number;
  } | null>(null);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{
    startX: number; startY: number;
    offX: number; offY: number;
    parentW: number; parentH: number;
    insets: ReturnType<typeof computeInsets>;
    moved: boolean;
    pointerId: number | null;
  } | null>(null);
  const longPressTimer = useRef<number | null>(null);

  // 只有用户真正"重新按下播放"（playing 从 false → true）才自动取消隐藏。
  // 仅靠 current.id 判断会让组件每次挂载（比如打开聊天 App）就把上一首歌"复活"显示出来——
  // 即使用户上次已经手动关掉了球、并且当下并没有在听歌。
  // ref 初始化为当前 playing 值：避免挂载瞬间被误判为 false→true 跳变。
  const prevPlayingRef = useRef(playing);
  // 本次会话是否真正播放过。冷启动/重新进入项目时，MusicContext 会从 localStorage
  // 恢复 queue+idx（于是 current 非空），但新建的 <audio> 尚未播放（playing=false）。
  // 这种"恢复出来但没在放"的暂停态不应该弹出悬浮球——只有真正播放过之后，
  // 会话内的手动暂停才保留显示。
  const [everPlayed, setEverPlayed] = useState(playing);
  useEffect(() => {
    if (playing) {
      setEverPlayed(true);
      if (!prevPlayingRef.current) {
        setHidden(false);
        try { sessionStorage.removeItem(HIDDEN_KEY); } catch {}
      }
    }
    prevPlayingRef.current = playing;
  }, [playing]);

  // 持久化位置
  useEffect(() => {
    if (!pos) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(pos)); } catch {}
  }, [pos]);

  useEffect(() => {
    if (expandedBottom == null) return;
    try { localStorage.setItem(EXPANDED_BOTTOM_KEY, String(expandedBottom)); } catch {}
  }, [expandedBottom]);

  // 展开态：拖把手垂直拖动；点击则收起
  const onExpandedHandleDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const el = expandedRef.current;
    if (!el) return;
    const parent = el.parentElement as HTMLElement | null;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const selfRect = el.getBoundingClientRect();
    const currentBottom = parentRect.bottom - selfRect.bottom;
    const { insetTop, insetBottom } = computeInsets(parent);
    expandedDragState.current = {
      startY: e.clientY,
      startBottom: currentBottom,
      parentH: parentRect.height,
      selfH: selfRect.height,
      insetTop,
      insetBottom,
      moved: false,
      pointerId: e.pointerId,
    };
    try { (e.currentTarget as any).setPointerCapture?.(e.pointerId); } catch {}
  }, []);

  const onExpandedHandleMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const ds = expandedDragState.current;
    if (!ds) return;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.abs(dy) > DRAG_THRESHOLD) ds.moved = true;
    if (!ds.moved) return;
    const nextBottom = clampExpandedBottom(ds.startBottom - dy, {
      parentH: ds.parentH,
      selfH: ds.selfH,
      insetTop: ds.insetTop,
      insetBottom: ds.insetBottom,
    });
    setExpandedBottom(nextBottom);
  }, []);

  const onExpandedHandleUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const ds = expandedDragState.current;
    expandedDragState.current = null;
    try { (e.currentTarget as any).releasePointerCapture?.(e.pointerId); } catch {}
    if (ds && !ds.moved) {
      // 当作"收起到小球"
      setExpanded(false);
    }
  }, []);

  const hide = useCallback(() => {
    setHidden(true);
    setExpanded(false);
    try { sessionStorage.setItem(HIDDEN_KEY, '1'); } catch {}
  }, []);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const el = wrapRef.current;
    if (!el) return;
    const parent = el.parentElement as HTMLElement | null;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const bubbleRect = el.getBoundingClientRect();
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      offX: e.clientX - bubbleRect.left,
      offY: e.clientY - bubbleRect.top,
      parentW: parentRect.width,
      parentH: parentRect.height,
      insets: computeInsets(parent),
      moved: false,
      pointerId: e.pointerId,
    };

    // 长按隐藏
    if (longPressTimer.current) window.clearTimeout(longPressTimer.current);
    longPressTimer.current = window.setTimeout(() => {
      if (dragState.current && !dragState.current.moved) {
        hide();
        dragState.current = null;
      }
    }, 600);

    try { (e.currentTarget as any).setPointerCapture?.(e.pointerId); } catch {}
  }, [hide]);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragState.current;
    const el = wrapRef.current;
    if (!ds || !el) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      ds.moved = true;
      if (longPressTimer.current) {
        window.clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
      }
    }
    if (!ds.moved) return;

    const parent = el.parentElement as HTMLElement | null;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const next = clampBubblePos(
      e.clientX - parentRect.left - ds.offX,
      e.clientY - parentRect.top - ds.offY,
      {
        parentW: ds.parentW,
        parentH: ds.parentH,
        ...ds.insets,
      },
    );
    setPos(next);
  }, []);

  const endDrag = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    const ds = dragState.current;
    if (longPressTimer.current) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (ds && !ds.moved) {
      // 算作点击 → 展开
      setExpanded(true);
    }
    dragState.current = null;
    try { (e.currentTarget as any).releasePointerCapture?.(e.pointerId); } catch {}
  }, []);

  if (!current) return null;
  // 重新进入项目时音乐是暂停的（从未真正播放过本次会话）→ 不显示悬浮球
  if (!everPlayed && !playing) return null;
  if (activeApp === AppID.Music) return null;
  if (activeApp === AppID.Launcher) return null; // Launcher 的 dock 够用了
  if (activeApp === AppID.Call) return null;     // 通话中不打扰
  if (hidden) return null;

  const pct = duration > 0 ? (progress / duration) * 100 : 0;

  // 折叠态：小圆球（可拖动、长按隐藏、单击展开）
  if (!expanded) {
    const positional: React.CSSProperties = pos
      ? { left: pos.x, top: pos.y, '--ball-x': `${pos.x}px`, '--ball-y': `${pos.y}px` } as React.CSSProperties
      : { right: 'calc(var(--safe-right, 0px) + 12px)', bottom: 12 };
    return (
      <div
        ref={wrapRef}
        data-placed={pos ? 'ball' : undefined}
        className="sully-floating-ball absolute z-[55] pointer-events-none"
        style={positional}
      >
        <button
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onContextMenu={(e) => e.preventDefault()}
          className="sully-mini-player-ball pointer-events-auto relative w-10 h-10 rounded-full overflow-hidden active:scale-95 transition-transform touch-none select-none"
          style={{
            boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
            border: '1px solid rgba(255,255,255,0.25)',
          }}
          aria-label="音乐播放器（点击展开，拖动移位，长按隐藏）"
          title="点击展开 · 拖动移位 · 长按隐藏"
        >
          {current.albumPic ? (
            <TokenImg
              value={current.albumPic}
              alt=""
              draggable={false}
              className="sully-mini-player-cover w-full h-full object-cover pointer-events-none"
            />
          ) : <CoverFallback className="sully-mini-player-cover w-full h-full" />}
          {/* 播放/暂停小指示 */}
          <div
            className="sully-mini-player-state absolute inset-0 flex items-center justify-center pointer-events-none"
            style={{ background: 'rgba(0,0,0,0.25)' }}
          >
            {playing
              ? <Pause size={14} weight="fill" color="#fff" />
              : <Play size={14} weight="fill" color="#fff" />}
          </div>
          {/* 进度细条 */}
          <div className="absolute left-0 bottom-0 w-full h-[2px] bg-white/20 pointer-events-none">
            <div
              className="sully-mini-player-progress h-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
        </button>
      </div>
    );
  }

  // 展开态：原来的完整 Mini 播放器
  // 刻意不给外层 wrapper 绑 onClick —— 在别的 App 里点它不应该跳到 Music App
  // （会把用户正在做的事情弄丢），只有里面的按钮生效。
  return (
    <div
      ref={expandedRef}
      className="sully-floating-ball absolute left-[max(0.75rem,var(--safe-left,0px))] right-[max(0.75rem,var(--safe-right,0px))] z-[55] pointer-events-none"
      data-placed={expandedBottom != null ? 'bar' : undefined}
      style={expandedBottom != null ? { bottom: expandedBottom, '--bar-bottom': `${expandedBottom}px` } as React.CSSProperties : { bottom: 12 }}
    >
      <div
        className="sully-mini-player-panel pointer-events-auto flex items-center gap-2.5 rounded-2xl pl-1.5 pr-2.5 py-2 relative overflow-hidden animate-fade-in"
        style={{
          background: 'rgba(20, 24, 35, 0.65)',
          backdropFilter: 'blur(24px) saturate(1.6)',
          WebkitBackdropFilter: 'blur(24px) saturate(1.6)',
          border: '1px solid rgba(255,255,255,0.15)',
          boxShadow: '0 8px 32px rgba(0,0,0,0.35)',
        }}
      >
        {/* 拖动把手 — 垂直拖动整个条；点击则收起 */}
        <div
          onPointerDown={onExpandedHandleDown}
          onPointerMove={onExpandedHandleMove}
          onPointerUp={onExpandedHandleUp}
          onPointerCancel={onExpandedHandleUp}
          className="sully-mini-player-handle shrink-0 flex items-center justify-center px-1 cursor-grab active:cursor-grabbing touch-none select-none"
          style={{ alignSelf: 'stretch' }}
          aria-label="拖动调整位置（点击收起）"
          title="上下拖动 · 点击收起"
        >
          <div className="w-1 h-7 rounded-full" style={{ background: 'rgba(255,255,255,0.25)' }} />
        </div>
        {/* 封面 */}
        {current.albumPic ? (
          <TokenImg
            value={current.albumPic}
            alt=""
            className="sully-mini-player-cover w-9 h-9 rounded-lg object-cover shrink-0"
            style={{ border: '1px solid rgba(255,255,255,0.2)' }}
          />
        ) : <CoverFallback className="sully-mini-player-cover w-9 h-9 rounded-lg shrink-0" />}

        {/* 文字 */}
        <div className="flex-1 min-w-0 text-left">
          <div className="sully-mini-player-title text-[11px] font-medium truncate text-white">{current.name}</div>
          <div className="sully-mini-player-subtitle text-[9px] truncate text-white/60">{current.artists}</div>
        </div>

        {/* 控制。按钮样式供美化选用，点按范围由图标后的透明块扩到 32×40，不占位 */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={(e) => { e.stopPropagation(); prevSong(); }}
            data-mini-player-action="prev"
            className="sully-mini-player-action p-1.5 rounded-full text-white/80 active:scale-95 transition-transform"
          >
            <SkipBack size={14} weight="fill" />
            <span aria-hidden="true" className="block h-10 w-8 -mt-[27px] -mb-[13px] -mx-[9px]" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); togglePlay(); }}
            data-mini-player-action="play"
            className="sully-mini-player-action p-1.5 rounded-full text-white active:scale-95 transition-transform"
            style={{ background: 'rgba(255,255,255,0.15)' }}
          >
            {playing ? <Pause size={14} weight="fill" /> : <Play size={14} weight="fill" />}
            <span aria-hidden="true" className="block h-10 w-8 -mt-[27px] -mb-[13px] -mx-[9px]" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); nextSong(); }}
            data-mini-player-action="next"
            className="sully-mini-player-action p-1.5 rounded-full text-white/80 active:scale-95 transition-transform"
          >
            <SkipForward size={14} weight="fill" />
            <span aria-hidden="true" className="block h-10 w-8 -mt-[27px] -mb-[13px] -mx-[9px]" />
          </button>
          {/* 折叠按钮 */}
          <button
            onClick={(e) => { e.stopPropagation(); setExpanded(false); }}
            data-mini-player-action="collapse"
            className="sully-mini-player-action p-1.5 rounded-full text-white/70 active:scale-95 transition-transform ml-0.5"
            aria-label="收起播放器"
            title="收起为小球"
          >
            <CaretDown size={14} weight="bold" />
            <span aria-hidden="true" className="block h-10 w-8 -mt-[27px] -mb-[13px] -mx-[9px]" />
          </button>
          {/* 隐藏按钮 */}
          <button
            onClick={(e) => { e.stopPropagation(); hide(); }}
            data-mini-player-action="hide"
            className="sully-mini-player-action p-1.5 rounded-full text-white/70 active:scale-95 transition-transform"
            aria-label="隐藏播放器（切换到下一首时重新显示）"
            title="隐藏（下一首时重新显示）"
          >
            <X size={14} weight="bold" />
            <span aria-hidden="true" className="block h-10 w-8 -mt-[27px] -mb-[13px] -mx-[9px]" />
          </button>
        </div>

        {/* 底部细进度条 */}
        <div className="sully-mini-player-progress absolute left-0 bottom-0 h-[2px] bg-gradient-to-r from-sky-400 to-indigo-400 transition-all duration-150"
          style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

export default GlobalMiniPlayer;
