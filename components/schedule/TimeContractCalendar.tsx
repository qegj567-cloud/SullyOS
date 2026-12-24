import { BookOpen } from '@phosphor-icons/react';
import React, { useMemo, useState } from 'react';
import type { Anniversary, CharacterProfile, Task } from '../../types';
import { AppID } from '../../types';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { parseLocalDateKey } from '../../utils/localDate';
import { calendarEntries, isPersonalTodo, shiftCalendarMonth, type TimeContractTheme } from '../../utils/timeContract';
import { appShortcutLaunch } from '../../utils/appShortcutLaunch';
import { trackDiaryEvent } from '../../utils/analytics';
import './TimeContractCalendar.css';

interface Props {
    contractsOnly?: boolean;
    scopeLabel?: string;
    contentColor: string;
    openApp: (id: AppID) => void;
    anniversaries: Anniversary[];
    tasks: Task[];
    characters: CharacterProfile[];
    mode: TimeContractTheme;
    acnh?: boolean;
    paper?: boolean;
    dark?: boolean;
}

/**
 * 桌面上的时光契约日历组件，填满桌面给它的格子区域（竖屏 4×6、横屏 4×4）。
 * 只有事件列表自己滚动；切换月份或日期时列表回到第一页、滚动归零。
 */
export default function TimeContractCalendar({ contentColor, openApp, anniversaries, tasks, characters, mode, acnh, paper, dark, contractsOnly, scopeLabel }: Props) {
    const today = useLocalDateKey();
    const [month, setMonth] = useState(() => today.slice(0, 7));
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [page, setPage] = useState(0);
    const monthEntries = useMemo(() => calendarEntries(anniversaries, tasks, month), [anniversaries, tasks, month]);
    const [filter,setFilter] = useState<'all' | 'contract' | 'personal'>('all');
    const visibleEntries = monthEntries.filter(e => (!selectedDate || e.date === selectedDate)
        && (contractsOnly || filter === 'all' || !!e.personal === (filter === 'personal')));
    const pageCount = Math.max(1, Math.ceil(visibleEntries.length / 50));
    const safePage = Math.min(page, pageCount - 1);
    const first = parseLocalDateKey(`${month}-01`)!;
    const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const monthLabel = `${first.getFullYear()}年${first.getMonth() + 1}月`;
    const undated = tasks.filter(t=>!t.isCompleted && !t.deadline);
    function openEntry(personal: boolean, anniversary = false, resourceId?: string, characterId?: string) {
        const appId = personal ? AppID.LifeRecord : AppID.Schedule;
        appShortcutLaunch.request({ appId, entryId: personal ? 'life_todo' : anniversary ? 'server_events' : 'quest', resourceId, characterId });
        openApp(appId);
    }
    const translucent = mode === 'system' && !paper && !acnh;
    const changeMonth = (amount: number) => {
        setMonth(shiftCalendarMonth(month, amount)); setSelectedDate(null); setPage(0);
        trackDiaryEvent('浏览时光契约日历', { action: amount < 0 ? 'previous_month' : 'next_month' });
    };
    return <section aria-label="时光契约桌面日历" data-theme={mode} data-dark={mode === 'cyber' || (mode === 'system' && !!dark)} data-translucent={translucent}
        style={translucent && contentColor && contentColor !== 'currentColor' ? ({ '--ink': contentColor, '--accent': contentColor } as React.CSSProperties) : undefined}
        className="time-contract-calendar w-full h-full flex flex-col min-h-0 overflow-hidden">
        <div className="contract-month-panel shrink-0">
            <div className="contract-month-heading flex items-center gap-1">
                <h2 className="flex-1 min-w-0"><span>{first.getFullYear()}年</span>{first.getMonth() + 1}月 {scopeLabel && <small>{scopeLabel}</small>}</h2>
                <button aria-label="上个月" className="w-9 h-9 rounded-full" onClick={() => changeMonth(-1)}>‹</button>
                <button aria-label="下个月" className="w-9 h-9 rounded-full" onClick={() => changeMonth(1)}>›</button>
                <button aria-label="打开时光契约" title="打开时光契约" className="contract-open-book" onClick={() => openApp(AppID.Schedule)}><BookOpen size={19} weight="regular" aria-hidden="true" /></button>
            </div>
            <div className="contract-weekdays grid grid-cols-7 text-center">{['日','一','二','三','四','五','六'].map(d => <span key={d}>{d}</span>)}</div>
            <div className="contract-dates grid grid-cols-7">
                {Array.from({ length: 42 }, (_, index) => {
                    const day = index - first.getDay() + 1;
                    if (day < 1 || day > days) return <span key={index} className="contract-day h-7" />;
                    const date = `${month}-${String(day).padStart(2, '0')}`;
                    const anniversary = monthEntries.some(e => e.date === date && e.kind === 'anniversary');
                    const task = monthEntries.some(e => e.date === date && e.kind === 'task');
                    return <button key={index} aria-label={`${date}${anniversary ? ' 纪念日' : ''}${task ? ' 待办' : ''}`} aria-pressed={selectedDate === date}
                        onClick={() => { setSelectedDate(selectedDate === date ? null : date); setPage(0); trackDiaryEvent('浏览时光契约日历', { action: 'select_day' }); }}
                        aria-current={today === date ? 'date' : undefined}
                        className={`contract-day relative ${anniversary ? 'has-anniversary' : ''}`}>
                        <span className="contract-day-number">{day}</span>{task && <span aria-hidden className="contract-task-dot" />}
                    </button>;
                })}
            </div>
            <div className="contract-key flex justify-between"><span>○ 纪念日　· 约定{!contractsOnly && ' / 待办'}</span><button onClick={() => { setMonth(today.slice(0, 7)); setSelectedDate(today); setPage(0); }}>今天</button></div>
        </div>
        <div className="contract-agenda flex flex-col flex-1 min-h-0">
            <div className="contract-agenda-heading flex items-center gap-2 shrink-0">
                <h3 className="flex-1">{selectedDate ? `${monthLabel}${Number(selectedDate.slice(-2))}日` : '本月记事'} <span> / {visibleEntries.length} 项</span></h3>
                {!contractsOnly && <div className="contract-agenda-filter" aria-label="记事筛选">
                    {([['all','全部'],['contract','契约'],['personal','待办']] as const).map(([key,label])=><button key={key}
                        aria-pressed={key===filter} onClick={()=>{setFilter(key);setPage(0);}}>{label}</button>)}</div>}
                {selectedDate && <button className="relative before:absolute before:-inset-y-1 before:-left-1 before:-right-3 before:content-[''] text-xs py-2" onClick={() => { setSelectedDate(null); setPage(0); }}>整月</button>}
            </div>
            <div key={`${month}-${selectedDate}-${filter}-${safePage}`} data-calendar-list className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain no-scrollbar">
                {visibleEntries.slice(safePage * 50, safePage * 50 + 50).map(entry => <button key={`${entry.kind}-${entry.id}`} onClick={() => openEntry(!!entry.personal,entry.kind === 'anniversary',entry.id,entry.characterId)} className="contract-record flex gap-3 w-full py-3 text-left">
                    <span className="contract-entry-date shrink-0">{entry.date.slice(5).replace('-', '/')}</span>
                    <span className="min-w-0"><span className="block text-sm font-medium break-words">{entry.title}</span><span className="block text-[11px] mt-1 opacity-70">{entry.kind === 'anniversary' ? '纪念日' : entry.personal ? '待办' : '约定'}{characters.find(c => c.id === entry.characterId)?.name ? ` · ${characters.find(c => c.id === entry.characterId)?.name}` : ''}</span></span>
                </button>)}
                {!visibleEntries.length && <p className="text-xs opacity-70 py-5 text-center">{selectedDate ? '当天暂无安排' : '本月暂无安排'}</p>}
            </div>
            {pageCount > 1 && <div className="flex items-center justify-between text-xs shrink-0 pt-2"><button disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>上一页</button><span>{safePage + 1}/{pageCount}</span><button disabled={safePage + 1 >= pageCount} onClick={() => setPage(safePage + 1)}>下一页</button></div>}
            {[false,true].map(personal=>{
                const rows = undated.filter(t=>isPersonalTodo(t)===personal);
                if (!rows.length || (filter !== 'all' && !contractsOnly && (filter === 'personal') !== personal)) return null;
                return <button key={String(personal)} className="shrink-0 text-xs py-2 -mb-2 text-left opacity-75"
                    onClick={()=>openEntry(personal,false,undefined,contractsOnly ? rows[0].appointment?.charId || rows[0].supervisorId : undefined)}>另有 {rows.length} 项未设日期的{personal ? '待办' : '约定'} ›</button>;
            })}
        </div>
    </section>;
}
