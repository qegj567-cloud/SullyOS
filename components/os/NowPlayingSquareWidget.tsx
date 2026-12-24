/**
 * 方形「正在播放」组件 — 桌面上占 2×2 格的音乐组件
 * — 全局 Music Context 驱动，点击跳到 Music App。
 * — 填满父容器（桌面把它放进一个居中的正方形区域）。
 */
import React from 'react';
import { isSpecialHome } from '../../utils/homeWidgetPage';
import { Play, Pause, SkipBack, SkipForward } from '@phosphor-icons/react';
import { isPaperWallpaper, useOS } from '../../context/OSContext';
import { useMusic, useMusicProgress } from '../../context/MusicContext';
import { AppID } from '../../types';
import { useBlobRefUrl } from '../../utils/blobRef';
import { parseColorLuminance } from '../../utils/blurPolicy';

const formatTime = (sec: number) => {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
};

const NowPlayingSquareWidget: React.FC<{ contentColor: string }> = ({ contentColor }) => {
  const { openApp, theme } = useOS();
  const { current, playing, duration, togglePlay, nextSong, prevSong } = useMusic();
  const { progress } = useMusicProgress();
  const acnh = theme.skin === 'animalcrossing'; // 动森：奶油卡片 + 薄荷进度
  const board = isSpecialHome(theme.skin);
  const paper = !board && !acnh && isPaperWallpaper(theme.wallpaper);

  const pct = duration > 0 ? (progress / duration) * 100 : 0;
  const hasSong = !!current;

  // 用户自己上传的封面存的是 blobref 令牌，得解析成可渲染的地址；网易云那种 http 直链原样透传。
  const albumPic = useBlobRefUrl(current?.albumPic);
  const title = current?.name || '抽一张来听';
  const artists = current?.artists || '— 轻触，进入';
  const statusText = !hasSong ? 'Standby' : (playing ? 'Now Playing' : 'Paused');
  const dotColor = paper ? (!hasSong ? '#a66f52' : '#788369') : (!hasSong ? '#fbbf24' : (playing ? '#4ade80' : '#fbbf24'));

  const stopProp = (e: React.MouseEvent) => { e.stopPropagation(); };
  const handlePlay = (e: React.MouseEvent) => { e.stopPropagation(); if (hasSong) togglePlay(); else openApp(AppID.Music); };
  const handleNext = (e: React.MouseEvent) => { e.stopPropagation(); if (hasSong) nextSong(); };
  const handlePrev = (e: React.MouseEvent) => { e.stopPropagation(); if (hasSong) prevSong(); };

  // 动森彩蛋：黑胶唱机布局（全新设计，非原版均衡器条）
  if (acnh) {
    return (
      <div
        onClick={() => openApp(AppID.Music)}
        className="relative w-full h-full rounded-[1.75rem] overflow-hidden cursor-pointer animate-fade-in transition-transform active:scale-[0.98] flex flex-col items-center justify-between p-3"
        style={{ background: 'rgb(247,243,223)', border: '2px solid #e8e2d6', boxShadow: '0 6px 18px rgba(61,52,40,0.12)', color: '#725d42' }}
      >
        {/* 唱片 + 唱臂 */}
        <div className="relative mt-0.5" style={{ width: '54%', aspectRatio: '1 / 1' }}>
          <div className="absolute inset-0 rounded-full"
            style={{
              background: 'repeating-radial-gradient(circle at 50% 50%, #2b231d 0 2px, #3a2e26 2px 3.5px)',
              boxShadow: 'inset 0 0 0 2px #1f1813, 0 4px 10px rgba(61,52,40,0.28)',
              animation: playing ? 'spin 6s linear infinite' : 'none',
            }}>
            <div className="absolute inset-[34%] rounded-full overflow-hidden flex items-center justify-center"
              style={{ background: '#F7CD67', boxShadow: '0 0 0 2px #e0b84a' }}>
              {albumPic
                ? <img src={albumPic} alt="" className="w-full h-full object-cover" />
                : <span className="text-[11px] font-black text-[#7a5c1e]">♪</span>}
            </div>
            <div className="absolute left-1/2 top-1/2 w-1.5 h-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: '#1f1813' }} />
          </div>
          {/* 唱臂 */}
          <div className="absolute -top-1 -right-1 w-3 h-3 rounded-full z-10" style={{ background: '#cdbfa0', boxShadow: '0 1px 2px rgba(61,52,40,0.3)' }} />
          <div className="absolute top-0 right-0 w-[3px] rounded-full z-10 origin-top-right transition-transform duration-500"
            style={{ height: '62%', background: '#b8a988', transform: playing ? 'rotate(22deg)' : 'rotate(42deg)', boxShadow: '0 1px 2px rgba(61,52,40,0.25)' }} />
        </div>

        {/* 曲名 */}
        <div className="text-center min-w-0 w-full px-1">
          <div className="text-[11px] font-bold truncate leading-tight">{title}</div>
          <div className="text-[9px] truncate leading-tight" style={{ color: '#9f927d' }}>{artists}</div>
        </div>

        {/* 控件：圆形 AC 按钮 */}
        <div className="flex items-center justify-center gap-3">
          {/* 组件的字号、结构供组件样式选用；点按范围由图标后的透明块扩大，不占位 */}
          <button aria-label="Previous" onClick={handlePrev} onMouseDown={stopProp} disabled={!hasSong}
            className="w-7 h-7 rounded-full flex items-center justify-center active:scale-90 transition disabled:opacity-30"
            style={{ background: '#fff', border: '2px solid #e0d6c0', color: '#725d42' }}>
            <SkipBack size={12} weight="fill" />
            <span aria-hidden="true" className="h-10 w-10 shrink-0 -ml-[26px] -mr-[14px]" />
          </button>
          <button aria-label={playing ? 'Pause' : 'Play'} onClick={handlePlay} onMouseDown={stopProp}
            className="w-9 h-9 rounded-full flex items-center justify-center active:scale-95 transition"
            style={{ background: '#19c8b9', color: '#fff', boxShadow: '0 3px 0 0 #12a89b' }}>
            {playing ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
          </button>
          <button aria-label="Next" onClick={handleNext} onMouseDown={stopProp} disabled={!hasSong}
            className="w-7 h-7 rounded-full flex items-center justify-center active:scale-90 transition disabled:opacity-30"
            style={{ background: '#fff', border: '2px solid #e0d6c0', color: '#725d42' }}>
            <SkipForward size={12} weight="fill" />
            <span aria-hidden="true" className="h-10 w-10 shrink-0 -ml-[26px] -mr-[14px]" />
          </button>
        </div>
      </div>
    );
  }

  // 浅色系变体（外观设置可切换）：白卡 + 深字，给不喜欢深色玻璃卡的用户。
  const light = !!theme.nowPlayingWidgetLight;
  const darkCardInk = (parseColorLuminance(contentColor) ?? 0) >= 0.5 ? contentColor : '#f5f2fa';
  const palette = board ? {
        textColor: 'var(--board-ink)', cardBg: 'var(--board-control)',
        cardBorder: '1px solid var(--board-line)', cardShadow: 'var(--board-shadow)',
        coverOpacity: 0.13, idleGlow: 'none', thumbBg: 'var(--board-tint)',
        thumbBorder:'1px solid var(--board-line)', trackBg: 'var(--board-tint)',
        playBg:'var(--board-accent)', playColor:'var(--board-glow)',
      } : paper
    ? {
        textColor: '#4b4136',
        cardBg: 'rgba(224,221,215,0.38)',
        cardBorder: '1px solid rgba(91,72,51,0.07)',
        cardShadow: '0 5px 16px rgba(91,72,51,0.055)',
        coverOpacity: 0.14,
        idleGlow:
          'radial-gradient(110% 90% at 100% 100%, rgba(166,111,82,0.08), transparent 58%),' +
          'radial-gradient(100% 80% at 0% 0%, rgba(120,131,105,0.10), transparent 62%)',
        thumbBg: 'rgba(120,131,105,0.08)',
        thumbBorder: '1px solid rgba(91,72,51,0.12)',
        trackBg: 'rgba(91,72,51,0.12)',
        playBg: '#5f684f',
        playColor: '#fffdf8',
      }
    : light ? {
        textColor: '#46415c',
        cardBg: 'rgba(255,255,255,0.74)',
        cardBorder: '1px solid rgba(120,110,150,0.18)',
        cardShadow: '0 8px 24px rgba(80,70,120,0.16), inset 0 1px 0 rgba(255,255,255,0.7)',
        coverOpacity: 0.2,
        idleGlow:
          'radial-gradient(120% 100% at 95% 100%, rgba(168,140,240,0.18), transparent 55%),' +
          'radial-gradient(100% 80% at 0% 0%, rgba(120,165,250,0.16), transparent 60%)',
        thumbBg: 'rgba(120,110,150,0.1)',
        thumbBorder: '1px solid rgba(120,110,150,0.22)',
        trackBg: 'rgba(70,65,92,0.14)',
        playBg: '#6b5fa8',
        playColor: '#ffffff',
      }
    : {
        textColor: darkCardInk,
        cardBg: 'rgba(20,18,24,0.82)',
        cardBorder: '1px solid rgba(255,255,255,0.14)',
        cardShadow: '0 8px 30px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.07)',
        coverOpacity: 0.35,
        idleGlow:
          'radial-gradient(120% 100% at 95% 100%, rgba(192,132,252,0.22), transparent 55%),' +
          'radial-gradient(100% 80% at 0% 0%, rgba(96,165,250,0.14), transparent 60%)',
        thumbBg: 'rgba(255,255,255,0.1)',
        thumbBorder: '1px solid rgba(255,255,255,0.18)',
        trackBg: 'rgba(255,255,255,0.15)',
        playBg: darkCardInk,
        playColor: 'rgba(20,18,24,0.95)',
      };

  return (
    <div
      onClick={() => openApp(AppID.Music)}
      className="relative w-full h-full rounded-[1.75rem] overflow-hidden cursor-pointer animate-fade-in group transition-transform active:scale-[0.98] flex flex-col justify-between"
      style={{
        background: palette.cardBg,
        border: palette.cardBorder,
        boxShadow: palette.cardShadow,
        padding: '12px',
        color: palette.textColor,
      }}
    >
      {/* 背景封面（不再实时 blur — 改用低透明度覆盖） */}
      {albumPic ? (
        <div className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `url(${albumPic})`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            transform: 'scale(1.1)',
            opacity: palette.coverOpacity,
          }}
        />
      ) : (
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: palette.idleGlow }}
        />
      )}

      {/* 顶部：封面 + 文字 */}
      <div className="relative flex items-center gap-2 z-10 min-w-0">
        <div
          className="w-9 h-9 shrink-0 rounded-lg overflow-hidden relative"
          style={{
            background: palette.thumbBg,
            border: palette.thumbBorder,
            boxShadow: paper ? '0 3px 9px rgba(91,72,51,0.10)' : light ? '0 2px 8px rgba(80,70,120,0.14)' : '0 2px 8px rgba(0,0,0,0.25)',
          }}
        >
          {albumPic ? (
            <img src={albumPic} alt="" className="w-full h-full object-cover"
              style={{ animation: playing ? 'spin 14s linear infinite' : 'none' }} />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <span className="text-[10px] font-bold opacity-50" style={{ letterSpacing: '0.15em' }}>♪</span>
            </div>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-0.5">
            <span className="w-1 h-1 rounded-full shrink-0"
              style={{
                background: dotColor,
                boxShadow: playing ? `0 0 6px ${dotColor}` : 'none',
                animation: playing ? 'pulse 2s ease-in-out infinite' : 'none',
              }} />
            <span className="text-[7.5px] uppercase font-bold opacity-55" style={{ letterSpacing: '0.22em' }}>
              {statusText}
            </span>
          </div>
          <div className="text-[11.5px] font-semibold truncate leading-tight">{title}</div>
          <div className="text-[9px] opacity-55 truncate leading-tight mt-[1px]">{artists}</div>
        </div>
      </div>

      {/* 中间：均衡器条 */}
      <div className="relative flex-1 flex items-center justify-center gap-[3px] z-10 opacity-40 py-1">
        {[5, 9, 4, 7, 5, 8, 4].map((h, i) => (
          <div
            key={i}
            className="w-[2px] rounded-full"
            style={{
              height: `${h * 1.2}px`,
              background: 'currentColor',
              // 延迟写进 animation 简写里：简写和 animationDelay 混用时，每次切换播放 React 都会报样式冲突警告
              animation: playing ? `pulse ${1.2 + (i * 0.1)}s ease-in-out ${i * 70}ms infinite` : 'none',
            }}
          />
        ))}
      </div>

      {/* 底部：进度 + 控件 */}
      <div className="relative z-10 flex flex-col gap-1.5">
        {/* 进度条 */}
        <div className="flex flex-col gap-0.5">
          <div className="h-[3px] w-full rounded-full overflow-hidden"
            style={{ background: acnh ? 'rgba(94,72,59,0.15)' : palette.trackBg }}>
            <div className="h-full rounded-full transition-[width] duration-150"
              style={{
                width: `${pct}%`,
                background: acnh ? 'linear-gradient(90deg, #82D5BB, #6fba2c)' : paper ? 'linear-gradient(90deg, #a66f52, #788369)' : 'linear-gradient(90deg, #60a5fa, #c084fc)',
                boxShadow: acnh || paper ? 'none' : '0 0 6px rgba(192,132,252,0.55)',
              }} />
          </div>
          <div className="flex justify-between text-[7.5px] uppercase font-medium opacity-50" style={{ letterSpacing: '0.15em' }}>
            <span>{formatTime(progress)}</span>
            <span>{hasSong ? `-${formatTime(Math.max(0, duration - progress))}` : '--:--'}</span>
          </div>
        </div>

        {/* 播放控件 */}
        <div className="flex justify-center items-center gap-3">
          <button
            aria-label="Previous"
            onClick={handlePrev}
            onMouseDown={stopProp}
            className="w-6 h-6 flex items-center justify-center opacity-70 hover:opacity-100 active:scale-90 transition disabled:opacity-30"
            disabled={!hasSong}
          >
            <SkipBack size={14} weight="fill" />
            <span aria-hidden="true" className="h-10 w-10 shrink-0 -ml-[27px] -mr-[13px]" />
          </button>
          <button
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={handlePlay}
            onMouseDown={stopProp}
            className="w-9 h-9 flex items-center justify-center rounded-full active:scale-95 transition"
            style={{
              background: palette.playBg,
              color: palette.playColor,
              boxShadow: '0 3px 10px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.3)',
            }}
          >
            {playing ? <Pause size={15} weight="fill" /> : <Play size={15} weight="fill" />}
          </button>
          <button
            aria-label="Next"
            onClick={handleNext}
            onMouseDown={stopProp}
            className="w-6 h-6 flex items-center justify-center opacity-70 hover:opacity-100 active:scale-90 transition disabled:opacity-30"
            disabled={!hasSong}
          >
            <SkipForward size={14} weight="fill" />
            <span aria-hidden="true" className="h-10 w-10 shrink-0 -ml-[27px] -mr-[13px]" />
          </button>
        </div>
      </div>
    </div>
  );
};

export default NowPlayingSquareWidget;
