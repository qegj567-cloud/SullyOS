import React from 'react';
import JournalThemeArtwork from '../journal/JournalThemeArtwork';
import { BEAUTY_PREVIEW_AVATAR } from '../../utils/beautyPreviewAssets';
import type { JournalAppearancePresetId } from '../../types';

export type JournalPreviewScene = 'select' | 'calendar' | 'write';

const ENTRIES = [
  ['09', '27', '书店靠窗的位置今天空着，我坐了一下午。', true],
  ['09', '21', '下雨，把没说完的话写在这里。', false],
] as const;
const PAPERS = ['bg-white', 'bg-[#fffdf5]', 'bg-[#fefce8]', 'bg-slate-800'];

/**
 * 交换日记三个页面的静态样例，给装扮预览和协同工作的作品预览用。结构和类名照 apps/JournalApp.tsx，
 * 改那边的页面结构时同步这里（utils/journalPreviewSample.test.ts 核对类名都在真实页面里）。文字是虚构的。
 */
export default function JournalPreviewSample({ preset, scene }: { preset: JournalAppearancePresetId; scene: JournalPreviewScene }) {
  const theme = preset === 'original' ? '' : ` sully-journal-designed sully-journal-theme-${preset}`;
  if (scene === 'calendar') return <main className={`sully-journal-root sully-journal-calendar h-full w-full bg-white flex flex-col font-light relative${theme}`}>
    <JournalThemeArtwork preset={preset} scene="calendar" />
    <div className="sully-journal-calendar-hero pb-6 px-6 bg-amber-500 shadow-lg shrink-0 rounded-b-[2rem] z-20" style={{ paddingTop: 28 }}>
      <span className="sully-journal-back text-white/80">‹</span>
      <div className="sully-journal-calendar-heading text-white">
        <div className="sully-journal-calendar-kicker text-xs opacity-70 uppercase tracking-widest font-bold mb-1">Exchange Diary</div>
        <div className="sully-journal-calendar-title text-3xl font-bold tracking-tight">示例角色</div>
      </div>
    </div>
    <div className="sully-journal-calendar-list flex-1 overflow-y-auto p-5 pb-20 no-scrollbar">
      <span className="sully-journal-new-entry w-full py-5 mb-8 border-2 border-dashed border-amber-200 rounded-2xl text-amber-500 font-bold flex items-center justify-center gap-2">写今天的日记</span>
      <div className="space-y-4">{ENTRIES.map(([month, day, text, replied]) => <div key={day} className="sully-journal-entry flex items-center gap-4 p-4 rounded-2xl bg-white border border-slate-100 shadow-sm relative overflow-hidden">
        <div className="sully-journal-entry-accent absolute left-0 top-0 bottom-0 w-1 bg-amber-400" />
        <div className="sully-journal-entry-date w-14 h-14 bg-amber-50 rounded-xl flex flex-col items-center justify-center text-amber-800 shrink-0 border border-amber-100">
          <span className="text-[10px] font-bold opacity-60">{month}月</span><span className="text-xl font-bold leading-none">{day}</span>
        </div>
        <div className="flex-1 min-w-0">
          <p className="sully-journal-entry-text text-sm text-slate-700 truncate font-medium">{text}</p>
          <div className="flex justify-between items-center mt-1">
            <p className="sully-journal-entry-year text-xs text-slate-400 font-mono">2026</p>
            <div className="sully-journal-entry-badges flex gap-2">{replied && <span className="px-2 py-0.5 bg-green-100 text-green-600 rounded-full text-[9px] font-bold">已回复</span>}</div>
          </div>
        </div>
      </div>)}</div>
    </div>
  </main>;

  if (scene === 'write') {
    const paper = (side: 'user' | 'char', title: string, text: string) => <div className={`sully-journal-paper sully-journal-paper-${side} relative w-full h-full shadow-md overflow-hidden bg-white flex flex-col rounded-3xl`}>
      <div className="sully-journal-page-content flex-1 p-6 relative z-10 flex flex-col">
        <div className="sully-journal-page-meta flex justify-between items-center mb-4 pb-2 border-b border-black/5 shrink-0">
          <span className="sully-journal-page-title text-xs font-bold uppercase tracking-widest opacity-50 text-slate-700">{title}</span>
          <span className="sully-journal-page-date text-[10px] opacity-40 font-mono text-slate-700">2026-09-27</span>
        </div>
        <textarea readOnly aria-label={title} defaultValue={text} className="sully-journal-textarea flex-1 w-full bg-transparent resize-none outline-none leading-loose text-[16px] font-normal text-slate-700 no-scrollbar" />
        <span className="sully-journal-sticker absolute text-6xl select-none drop-shadow-md z-20" style={{ right: 24, bottom: 28 }}>🌿</span>
      </div>
      <div className="sully-journal-texture absolute inset-0 bg-[image:var(--journal-paper-fibers)] opacity-10 pointer-events-none z-0 mix-blend-multiply" />
    </div>;
    const user = paper('user', '我的日记', '书店靠窗的位置今天空着，我坐了一下午。\n\n回来的路上风很轻。');
    return <main className={`sully-journal-root sully-journal-write h-full w-full bg-[#1a1a1a] flex flex-col relative overflow-hidden${theme}`}>
      <JournalThemeArtwork preset={preset} scene="write" />
      <div className="sully-journal-editor-header bg-[#1a1a1a]/90 text-white shrink-0 z-30"><div className="h-12 px-6 flex items-center justify-between"><span className="sully-journal-back text-white/60">‹</span><b className="text-sm">9月27日</b><span>⋯</span></div></div>
      <div className="sully-journal-editor-stage flex-1 relative w-full overflow-hidden flex flex-col"><div className="flex-1 w-full mx-auto px-2 pb-4 pt-2 flex flex-col relative"><div className="flex-1 relative rounded-3xl">
        {preset === 'original' ? user : <div className="sully-journal-spread">
          <div className="sully-journal-spread-page sully-journal-spread-user is-active">{user}</div>
          <div className="sully-journal-spread-page sully-journal-spread-char is-inactive">{paper('char', '示例角色', '你坐的那个位置，下午的光最好。')}</div>
        </div>}
      </div></div></div>
      <div className="sully-journal-bottom-controls shrink-0 bg-[#222] border-t border-white/5 pt-2 z-30">
        <div className="sully-journal-tabs flex justify-center gap-4 mb-4 px-4">
          <span className="sully-journal-tab sully-journal-tab-active flex-1 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider relative overflow-hidden bg-white text-black shadow-lg text-center">我</span>
          <span className="sully-journal-tab flex-1 py-3 rounded-2xl text-xs font-bold uppercase tracking-wider relative overflow-hidden bg-white/5 text-white/40 text-center">示例角色</span>
        </div>
        <div className="flex items-center justify-between px-6 pb-4">
          <div className="sully-journal-paper-picker flex gap-3 bg-[#111] p-1.5 rounded-full border border-white/10">{PAPERS.map(css => <span key={css} className={`sully-journal-paper-swatch w-8 h-8 rounded-full border border-white/10 ${css}`} />)}</div>
          <span className="sully-journal-sticker-button w-11 h-11 rounded-full flex items-center justify-center text-xl shadow-lg bg-gradient-to-br from-amber-400 to-orange-500 text-white">✦</span>
        </div>
      </div>
    </main>;
  }

  return <main className={`sully-journal-root sully-journal-select h-full w-full bg-amber-50 flex flex-col font-light${theme}`}><JournalThemeArtwork preset={preset} scene="select"/><header className="sully-journal-header border-b border-amber-100 bg-amber-50/80 relative z-20"><div className="h-12 px-6 flex items-center justify-between"><span className="sully-journal-back">‹</span><b className="sully-journal-header-title text-amber-900">选择日记本</b><span>⋯</span></div></header><div className="sully-journal-notebook-grid p-6 grid grid-cols-2 gap-5 overflow-y-auto">{['示例角色','另一本日记'].map(name=><div key={name} className="sully-journal-notebook aspect-[3/4] bg-white rounded-r-2xl rounded-l-md border-l-4 border-l-amber-800 shadow-lg p-4 flex flex-col items-center justify-center gap-3 relative overflow-hidden"><div className="sully-journal-notebook-avatar w-16 h-16 rounded-full border border-amber-100 bg-amber-50"><img src={BEAUTY_PREVIEW_AVATAR} className="w-full h-full rounded-full object-cover" alt="示例头像"/></div><b className="sully-journal-notebook-name text-amber-900 text-sm">{name}</b><span className="sully-journal-notebook-label text-[9px] text-amber-600">JOURNAL</span></div>)}</div></main>;
}
