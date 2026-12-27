import MeetingAppearanceControl from '../MeetingAppearanceControl';
import composerCss from './storyComposer.css?raw';
import {meetingAppearance, MEETING_READING_CSS, storyComposerAppearance, STORY_TEXT_SIZE_CSS} from '../../../utils/meetingAppearance';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Moon, Palette, Sparkle, SquaresFour, Sun, X } from '@phosphor-icons/react';
import { STORY_THEATER_APPEARANCE_STORAGE_KEY } from '../../../utils/storyTheaterBackup';
import { useOS } from '../../../context/OSContext';

export type StoryColorMode = 'light' | 'dark';
export type StoryDecorMode = 'plain' | 'cinema';

interface StoryAppearance {
    color: StoryColorMode;
    decor: StoryDecorMode;
}

interface StoryThemeContextValue {
    appearance: StoryAppearance;
    gameComposer: boolean;
    setColor: (value: StoryColorMode) => void;
    setDecor: (value: StoryDecorMode) => void;
}

const STORAGE_KEY = STORY_THEATER_APPEARANCE_STORAGE_KEY;
const STORY_APPEARANCE_HISTORY_KEY = '__sullyStoryAppearance';
const DEFAULT_APPEARANCE: StoryAppearance = { color: 'light', decor: 'plain' };
const StoryThemeContext = createContext<StoryThemeContextValue | null>(null);
export const useGameComposer = () => useContext(StoryThemeContext)?.gameComposer ?? true;

function readAppearance(): StoryAppearance {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_APPEARANCE;
        const value = JSON.parse(raw) as Partial<StoryAppearance>;
        return {
            color: value.color === 'dark' ? 'dark' : 'light',
            decor: value.decor === 'cinema' ? 'cinema' : 'plain',
        };
    } catch {
        return DEFAULT_APPEARANCE;
    }
}

const STORY_THEME_CSS = `
.story-theme {
  --story-bg: #f6f4ef;
  --story-surface: #fffdfa;
  --story-raised: #ffffff;
  --story-ink: #243047;
  --story-muted: #57657a;
  --story-faint: #aeb7c6;
  --story-line: #dce1e8;
  --story-soft: #e9edf2;
  --story-accent: #7c3aed;
  --story-accent-soft: #ede9fe;
  --story-accent-ink: #6d28d9;
  --story-on-accent: #fff;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  background: var(--story-bg);
  color: var(--story-ink);
  color-scheme: light;
}
.story-theme-dark {
  --story-bg: #111519;
  --story-surface: #181e24;
  --story-raised: #202831;
  --story-ink: #edf1f5;
  --story-muted: #a3afbe;
  --story-faint: #6f7b89;
  --story-line: #303a45;
  --story-soft: #252e37;
  --story-accent: #ad8bff;
  --story-accent-soft: #2e2548;
  --story-accent-ink: #c8b4ff;
  --story-on-accent: #211533;
  color-scheme: dark;
}
.story-theme.story-decor-cinema {
  --story-bg: #faf4f0;
  --story-surface: #fffaf4;
  --story-raised: #fffdf9;
  --story-line: #eadbd5;
  --story-accent: #8b5cf6;
  --story-accent-soft: #f0e7ff;
  --story-accent-ink: #7c3aed;
}
.story-theme-dark.story-decor-cinema {
  --story-bg: #0d1020;
  --story-surface: #15182b;
  --story-raised: #1d2037;
  --story-line: #343854;
  --story-accent: #bd9cff;
  --story-accent-soft: #30264d;
  --story-accent-ink: #d5c3ff;
}
.story-theme::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity 240ms ease;
}
.story-theme.story-decor-cinema::before {
  opacity: 1;
  background:
    radial-gradient(circle at 10% 4%, color-mix(in srgb, var(--story-accent) 17%, transparent) 0, transparent 28%),
    radial-gradient(circle at 92% 34%, rgba(251, 191, 36, .12) 0, transparent 25%),
    linear-gradient(115deg, transparent 0 47%, rgba(255,255,255,.035) 48% 49%, transparent 50% 100%);
}
.story-theme > * { position: relative; z-index: 1; }
.story-theme .bg-stone-100 { background-color: var(--story-bg) !important; }
.story-theme .bg-stone-100\\/95 { background-color: var(--story-bg) !important; }
.story-theme .bg-white { background-color: var(--story-raised) !important; }
.story-theme .bg-slate-50, .story-theme .bg-slate-100 { background-color: var(--story-surface) !important; }
.story-theme .bg-slate-200 { background-color: var(--story-soft) !important; }
.story-theme .bg-slate-900 { background-color: var(--story-ink) !important; color: var(--story-bg) !important; }
.story-theme .text-slate-900, .story-theme .text-slate-800, .story-theme .text-slate-700, .story-theme .text-slate-600 { color: var(--story-ink) !important; }
.story-theme .text-slate-500, .story-theme .text-slate-400 { color: var(--story-muted) !important; }
.story-theme .text-slate-300 { color: var(--story-faint) !important; }
.story-theme .border-slate-100, .story-theme .border-slate-200, .story-theme .border-slate-300 { border-color: var(--story-line) !important; }
/* 横屏铺底靠左右透明边框占位（index.html 的 .sully-side-bleed），别让上面的分隔线颜色染上去。竖屏和自写过剧情美化的不管，边框颜色按作品来 */
:where(html[data-sully-side-notch]) .story-theme:not(:where([data-sully-own-chrome])) .sully-side-bleed.sully-side-bleed { border-inline-color: transparent !important; }
.story-theme .divide-slate-200 > :not([hidden]) ~ :not([hidden]) { border-color: var(--story-line) !important; }
.story-theme .text-violet-500, .story-theme .text-violet-600, .story-theme .text-violet-700 { color: var(--story-accent-ink) !important; }
.story-theme .bg-violet-50, .story-theme .bg-violet-100 { background-color: var(--story-accent-soft) !important; }
.story-theme .bg-violet-500, .story-theme .bg-violet-600 { background-color: var(--story-accent) !important; }
.story-theme .border-violet-100, .story-theme .border-violet-200 { border-color: color-mix(in srgb, var(--story-accent) 34%, var(--story-line)) !important; }
.story-theme-dark .bg-rose-50, .story-theme-dark .bg-rose-50\\/70 { background-color: rgba(78, 35, 55, .72) !important; }
.story-theme-dark .text-rose-800, .story-theme-dark .text-rose-700, .story-theme-dark .text-rose-600, .story-theme-dark .text-rose-500 { color: #f4a8bd !important; }
.story-theme-dark .border-rose-200, .story-theme-dark .border-rose-200\\/70 { border-color: rgba(244, 168, 189, .28) !important; }
.story-theme-dark .bg-amber-50, .story-theme-dark .bg-amber-100 { background-color: rgba(82, 54, 18, .55) !important; }
.story-theme-dark .text-amber-800, .story-theme-dark .text-amber-700, .story-theme-dark .text-amber-600 { color: #fcd38d !important; }
.story-theme-dark .border-amber-200, .story-theme-dark .border-amber-100 { border-color: rgba(252, 211, 141, .28) !important; }
.story-theme-dark .text-emerald-700 { color: #6ee7b7 !important; }
.story-theme :is(input, textarea, select) { color: var(--story-ink); }
.story-theme :is(input, textarea)::placeholder { color: var(--story-muted); opacity: 1; }
.story-theme-dark select option { background-color: var(--story-raised); color: var(--story-ink); }
.story-theme .story-safe-header { padding-top: max(1.25rem, var(--chrome-top)); }
.story-theme .story-safe-footer { padding-bottom: calc(var(--safe-bottom) + 12px); }
.story-theme .story-safe-sheet { padding-bottom: calc(var(--safe-bottom) + 18px); }
.story-theme .story-writing {
  display: flex;
  flex-direction: column;
  flex: 0 0 auto;
  max-height: 65%;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: var(--story-bg);
}
.story-theme .story-writing > div {
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
}
.story-theme .story-writing .story-composer { flex-shrink: 0; }
.story-theme .story-affinity {
  margin-bottom: 8px;
  min-height: 0;
  padding: 2px 14px 14px;
  overflow-y: auto;
  background: var(--story-raised);
  border: 1px solid var(--story-line);
  border-radius: 20px;
  accent-color: var(--story-accent-ink);
}
.story-theme :is(.story-affinity, .story-affinity-fields) button { min-height: 44px; }
.story-theme .story-affinity input[type=range] { cursor: pointer; }
.story-theme .story-actor-choice[aria-pressed=true] { color: var(--story-accent-ink); background: var(--story-accent-soft); font-weight: 600; }
.story-theme :is(button, summary, input, textarea, select, [tabindex]):focus-visible {
  outline: 2px solid var(--story-accent-ink);
  outline-offset: 2px;
}
.story-theme :is(button, summary, label:has(input[type="checkbox"])) {
  touch-action: manipulation;
}
.story-theme :is(.story-toolbar, .story-setup, .story-world) :is(button:not(:disabled), summary) {
  cursor: pointer;
  transition: background-color .14s, opacity .12s;
}
.story-theme :is(.story-toolbar, .story-setup, .story-world) :is(button:not(:disabled), summary):active {
  opacity: .7;
}
.story-theme .story-toolbar :is(button,summary) { min-height: 44px; }
.story-theme .story-toolbar button { min-width: 44px; }
.story-theme .story-toolbar :is(.meeting-story-label,.meeting-story-meta) { line-height: 1.45; }
.story-theme .story-setup :is(input:not([type="checkbox"]), textarea, select) { font-size: max(1rem, 16px); }
.story-theme .story-setup input.story-title { font-size: 1.75rem; }
.story-theme .story-setup :is(button,select,input:not([type="checkbox"])) { min-height: 44px; }
.story-theme .story-setup input[type="checkbox"] { accent-color: var(--story-accent-ink); }
.story-theme .story-setup .story-primary { background: var(--story-accent-ink); color: var(--story-on-accent); }
.story-theme .story-setup .story-choice {
  min-width: 0; padding: .5rem .125rem; border-radius: .65rem; font-size: .8125rem; line-height: 1.4;
  color: var(--story-ink); overflow-wrap: anywhere;
}
.story-theme .story-setup .story-choice[aria-pressed="true"] {
  background: var(--story-raised); color: var(--story-accent-ink); font-weight: 700;
  box-shadow: inset 0 0 0 1.5px var(--story-accent-ink);
}
.story-theme .story-setup .story-choice:disabled:not([aria-pressed="true"]) { color: var(--story-muted); }
.story-theme .story-setup .story-switch-track {
  display: flex; width: 42px; padding: 3px; background: var(--story-muted); border-radius: 9999px;
}
.story-theme .story-setup .story-switch-track > span {
  width: 18px; height: 18px; background: var(--story-on-accent); border-radius: 50%; transition: transform .15s;
}
.story-theme .story-setup [aria-pressed="true"] .story-switch-track { background: var(--story-accent-ink); }
.story-theme .story-setup [aria-pressed="true"] .story-switch-track > span { transform: translateX(18px); }
.story-theme .story-setup button:disabled .story-switch-track { opacity: .6; }
.story-theme .story-setup summary::-webkit-details-marker { display: none; }
.story-theme .story-setup details[open] > summary .story-disclosure { transform: rotate(180deg); }
.story-theme .story-toolbar .story-header-tools { display: flex; align-items: center; gap: 8px; }
.story-theme .story-toolbar .story-header-tools button { display: grid; place-items: center; border-radius: 50%; }
.story-theme .story-toolbar .story-header-tools button:not(:disabled):active { background: var(--story-accent-soft); }
.story-theme .story-toolbar {
  container: story-bar / inline-size;
  flex-shrink: 1;
  min-height: 0;
  max-height: min(54dvh, 54%);
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding: 8px;
}
.story-theme .story-toolbar :is(button,dt,dd) { overflow-wrap: anywhere; }
.story-theme .story-toolbar .story-header-tools button { flex-shrink: 0; }
.story-theme .story-toolbar .story-header-info[aria-expanded="true"] { background: var(--story-accent-soft); }
.story-theme .story-toolbar .story-header-info { min-height: 48px; }
.story-theme .story-toolbar .story-cast > * { border-color: var(--story-bg); width: 28px; height: 28px; font-size: 12px; }
@container story-bar (max-width: 20rem) {
  .story-theme .story-toolbar .story-header-tools { gap: 2px; }
  .story-theme .story-header-info .story-cast > :nth-child(n+2) { display: none; }
}
@container story-bar (max-width: 16rem) {
  .story-theme .story-header-info .story-cast { display: none; }
}
@media (max-height: 480px) {
  .story-theme .story-toolbar { max-height: 40%; }
  .story-theme .story-writing { max-height: 57%; }
  .story-theme .story-writing.story-safe-footer { padding-bottom: calc(var(--safe-bottom) + 6px); }
}
@media (max-height: 480px) and (min-width: 620px) {
  .story-theme .story-toolbar { max-height: 47%; min-height: min(47%, calc(var(--chrome-top) + 56px + 1px)); }
  .story-theme .story-toolbar > div > :nth-child(2) { margin-bottom: 0; }
  .story-theme .story-toolbar > div {
    max-width: none;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
    align-items: center;
  }
  .story-theme .story-toolbar > div > * { min-width: 0; }
  .story-theme .story-toolbar > div > :nth-child(n+3) { grid-column: 1 / -1; }
  .story-theme .story-toolbar nav { justify-content: center; gap: 1.5rem; }
}
.story-theme .story-page-scroll {
  scroll-padding-block: 12px;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: var(--story-line) transparent;
}
.story-theme .story-page-scroll:hover,
.story-theme .story-page-scroll:focus-within { scrollbar-color: var(--story-faint) transparent; }
/* WebKit styling also removes the Windows arrow buttons and opaque track. */
@supports selector(::-webkit-scrollbar) {
  .story-theme .story-page-scroll { scrollbar-width: auto; scrollbar-color: auto; }
  .story-theme .story-page-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
  .story-theme .story-page-scroll::-webkit-scrollbar-track,
  .story-theme .story-page-scroll::-webkit-scrollbar-corner { background: transparent; }
  .story-theme .story-page-scroll::-webkit-scrollbar-thumb { background: var(--story-line); border-radius: 999px; }
  .story-theme .story-page-scroll:hover::-webkit-scrollbar-thumb,
  .story-theme .story-page-scroll:focus-within::-webkit-scrollbar-thumb { background: var(--story-faint); }
  .story-theme .story-page-scroll::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
.story-theme.story-decor-plain .shadow-sm { box-shadow: none !important; }
.story-theme.story-decor-cinema .story-cinema-rule { position: relative; }
.story-theme.story-decor-cinema .story-cinema-rule::after {
  content: '✦  ·  ✦';
  position: absolute;
  right: 0;
  bottom: -5px;
  padding-left: 10px;
  color: var(--story-accent);
  background: var(--story-bg);
  font-size: 8px;
  letter-spacing: .24em;
}
body.ios-keyboard-open .story-theme .story-safe-footer { padding-bottom: 12px !important; }
body.ios-keyboard-open .story-theme .story-safe-sheet { padding-bottom: 18px !important; }
/* 手机横屏：顶栏不留最小边距，底栏和面板的下边距只让开安全区，把高度留给正文 */
html[data-sully-short] .story-theme .story-safe-header { padding-top: var(--chrome-top); }
html[data-sully-short] .story-theme .story-safe-footer { padding-bottom: max(8px, var(--safe-bottom)); }
html[data-sully-short] .story-theme .story-safe-sheet { padding-bottom: max(12px, var(--safe-bottom)); }
/* 弹出键盘后只剩一百多像素高，顶栏整条收起 */
html[data-sully-short] body.ios-keyboard-open .story-theme .story-safe-header { display: none; }
html[data-sully-short] body.ios-keyboard-open .story-theme :is(.story-safe-footer, .story-safe-sheet) { padding-bottom: 6px !important; }
@media (prefers-reduced-motion: reduce) {
  .story-theme *, .story-theme *::before, .story-theme *::after { scroll-behavior: auto !important; transition-duration: .01ms !important; animation-duration: .01ms !important; }
}
`;

export const StoryTheaterThemeProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
    const [appearance, setAppearance] = useState<StoryAppearance>(readAppearance);
    const {theme} = useOS();
    const reading = meetingAppearance(theme.storyAppearance);
    const { game, customCss } = useMemo(() => storyComposerAppearance(theme.storyAppearance), [theme.storyAppearance]);
    const color = reading.id === 'none' ? appearance.color : reading.id === 'night' ? 'dark' : 'light';

    useEffect(() => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
    }, [appearance]);

    const value = useMemo<StoryThemeContextValue>(() => ({
        appearance,
        gameComposer: game,
        setColor: color => setAppearance(current => ({ ...current, color })),
        setDecor: decor => setAppearance(current => ({ ...current, decor })),
    }), [appearance, game]);

    return <StoryThemeContext.Provider value={value}>
        <div data-sully-own-chrome={customCss ? '' : undefined} className={`story-theme story-theme-${color} story-decor-${appearance.decor} h-full w-full min-h-0 ${reading.id!=='none'?'meeting-reading':''}`} data-reading-preset={reading.id} data-statusbar-tone={color === 'dark' ? 'light' : undefined}>
            <style>{STORY_THEME_CSS + STORY_TEXT_SIZE_CSS + (game ? composerCss : '') + MEETING_READING_CSS + '\n' + customCss}</style>
            {children}
        </div>
    </StoryThemeContext.Provider>;
};

export const StoryAppearanceButton: React.FC<{ className?: string }> = ({ className = '' }) => {
    const context = useContext(StoryThemeContext);
    const { registerBackHandler, theme } = useOS();
    const [open, setOpen] = useState(false);
    const closePanel = useCallback(() => {
        setOpen(false);
        try {
            if (window.history.state?.[STORY_APPEARANCE_HISTORY_KEY]) window.history.back();
        } catch { /* history 不可用时仍正常关闭 */ }
    }, []);

    useEffect(() => {
        if (!open) return;

        try {
            const previous = window.history.state && typeof window.history.state === 'object'
                ? window.history.state
                : {};
            if (!previous[STORY_APPEARANCE_HISTORY_KEY]) {
                window.history.pushState({ ...previous, [STORY_APPEARANCE_HISTORY_KEY]: true }, '');
            }
        } catch { /* 某些内嵌 WebView 禁用 history，保留其它关闭方式 */ }

        const unregister = registerBackHandler(() => {
            closePanel();
            return true;
        });
        const handlePopState = () => setOpen(false);
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') closePanel();
        };
        window.addEventListener('popstate', handlePopState);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            unregister();
            window.removeEventListener('popstate', handlePopState);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [closePanel, open, registerBackHandler]);
    if (!context) return null;
    const { appearance, setColor, setDecor } = context;
    const reading = meetingAppearance(theme.storyAppearance);
    const effectiveColor: StoryColorMode = reading.id === 'none' ? appearance.color : reading.id === 'night' ? 'dark' : 'light';

    return <>
        <button type='button' onClick={() => setOpen(true)} className={`w-9 h-9 rounded-full grid place-items-center ${className}`} title='剧情外观' aria-label='剧情外观'>
            <Palette size={18} weight={appearance.decor === 'cinema' ? 'fill' : 'regular'} />
        </button>
        {open && createPortal(<div
            className={`story-theme story-theme-${effectiveColor} story-decor-${appearance.decor} fixed inset-0 z-[90] flex items-end sm:items-center justify-center overflow-y-auto overscroll-contain`}
            style={{ position: 'fixed', paddingTop: 'max(12px, var(--safe-top))', paddingBottom: 'max(0px, var(--safe-bottom))', backgroundColor: 'rgba(2, 6, 23, .35)' }}
            onClick={closePanel}
            role='presentation'
        >
            <div
                className='story-safe-sheet relative flex w-full max-h-full flex-col overflow-hidden sm:max-w-sm rounded-t-[28px] sm:rounded-[28px] bg-stone-100 px-5 pt-5 shadow-2xl'
                onClick={event => event.stopPropagation()}
                role='dialog'
                aria-modal='true'
                aria-labelledby='story-appearance-title'
            >
                <div className='shrink-0 flex items-start gap-4'>
                    <div className='min-w-0 flex-1'><div className='text-[9px] tracking-[.22em] uppercase font-bold text-violet-500'>Story appearance</div><h2 id='story-appearance-title' className='mt-1 text-lg font-semibold'>剧情放映厅外观</h2><p className='mt-1 text-xs leading-5 text-slate-500'>仅影响剧情模式，普通聊天与记忆宫殿保持原样。</p></div>
                    <button type='button' onClick={closePanel} className='w-10 h-10 shrink-0 rounded-full bg-white border border-slate-200 grid place-items-center' aria-label='关闭剧情外观'><X size={17} /></button>
                </div>
                <div className='mt-5 min-h-0 overflow-y-auto overscroll-contain border-t border-slate-200'><MeetingAppearanceControl surface='story' /><div hidden={meetingAppearance(theme.storyAppearance).id !== 'none'}>
                    <div className='py-4 flex items-center gap-3'><span className='text-xs font-semibold w-16'>明暗</span><div className='min-w-0 flex-1 grid grid-cols-2 p-1 rounded-xl bg-slate-200'><button onClick={() => setColor('light')} className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${appearance.color === 'light' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500'}`}><Sun size={14} />浅色</button><button onClick={() => setColor('dark')} className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${appearance.color === 'dark' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500'}`}><Moon size={14} />深色</button></div></div>
                    <div className='py-4 border-t border-slate-200 flex items-center gap-3'><span className='text-xs font-semibold w-16'>装饰</span><div className='min-w-0 flex-1 grid grid-cols-2 p-1 rounded-xl bg-slate-200'><button onClick={() => setDecor('plain')} className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${appearance.decor === 'plain' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500'}`}><SquaresFour size={14} />素雅</button><button onClick={() => setDecor('cinema')} className={`py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${appearance.decor === 'cinema' ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-500'}`}><Sparkle size={14} />花里胡哨</button></div></div>
                </div></div>
            </div>
        </div>, document.body)}
    </>;
};
