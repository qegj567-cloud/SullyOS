import React, { useMemo, useState } from 'react';
import type { BankTransaction, LifeRecord, LifeRecordModule, LifeRecordSettings, Task } from '../../types';
import { DEFAULT_PERIOD_LENGTH, computePeriodStatus, getPeriodIntervals, lifeAddDays, weekStartOf } from '../../utils/lifeRecords';
import { todoCoversDate } from '../../utils/timeContract';
import { ledgerTotals } from '../../utils/bankLedger';
import { formatMoney } from '../../utils/format';
import { useHorizontalDragScroll } from '../../hooks/useHorizontalDragScroll';

export interface UnifiedLifeCalendarProps {
    selectedDate: string;
    today: string;
    onSelectDate: (date: string) => void;
    records: LifeRecord[];
    tasks: Task[];
    txs: BankTransaction[];
    settings: LifeRecordSettings | null;
    hiddenModules: LifeRecordModule[];
    activeCharacterCount: number;
    onPeriodDayTap?: (date: string) => void;
}

const fmtCN = (s: string): string => {
    const p = (s || '').split('-');
    return p.length === 3 ? `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日` : s;
};

const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;

const weekdayLabelCN = (dateStr: string): string => {
    const d = new Date(`${dateStr}T12:00:00`);
    return `周${'日一二三四五六'[d.getDay()]}`;
};

export const UnifiedLifeCalendar: React.FC<UnifiedLifeCalendarProps> = ({
    selectedDate,
    today,
    onSelectDate,
    records,
    tasks,
    txs,
    settings,
    hiddenModules,
    activeCharacterCount,
    onPeriodDayTap,
}) => {
    const [expanded, setExpanded] = useState(false);
    const [layerFilter, setLayerFilter] = useState<'all' | LifeRecordModule>('all');
    const [viewMonth, setViewMonth] = useState(() => selectedDate.slice(0, 7));

    const { dragScrollProps: layerDragProps } = useHorizontalDragScroll<HTMLDivElement>();

    const hiddenSet = useMemo(() => new Set(hiddenModules), [hiddenModules]);
    const effective = useMemo(() => records.filter(r => r.reviewStatus !== 'rejected'), [records]);

    const periodStatus = useMemo(() => computePeriodStatus(records, settings, today), [records, settings, today]);
    const periodIntervals = useMemo(() => getPeriodIntervals(records, today), [records, today]);
    const weekDays = useMemo(() => {
        const start = weekStartOf(selectedDate);
        return Array.from({ length: 7 }, (_, i) => lifeAddDays(start, i));
    }, [selectedDate]);

    const monthCells = useMemo(() => {
        const [y, m] = viewMonth.split('-').map(n => parseInt(n, 10));
        const first = `${viewMonth}-01`;
        const firstDow = new Date(`${first}T00:00:00Z`).getUTCDay();
        const lead = (firstDow + 6) % 7;
        const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const cells: (string | null)[] = Array.from({ length: lead }, () => null);
        for (let d = 1; d <= daysInMonth; d++) {
            cells.push(`${viewMonth}-${String(d).padStart(2, '0')}`);
        }
        while (cells.length % 7 !== 0) cells.push(null);
        return cells;
    }, [viewMonth]);

    const visibleDays = useMemo(() => Array.from(new Set([
        ...weekDays, ...(expanded ? monthCells.filter((d): d is string => d !== null) : []),
    ])).sort(), [weekDays, monthCells, expanded]);
    const todoDays = useMemo(() => new Set(hiddenSet.has('todo') ? [] :
        visibleDays.filter(date => tasks.some(task => todoCoversDate(task, date)))), [hiddenSet, tasks, visibleDays]);

    const periodDaySet = useMemo(() => {
        const set = new Set<string>();
        if (hiddenSet.has('period')) return set;
        let i = 0;
        for (const date of visibleDays) {
            while (i < periodIntervals.length && periodIntervals[i].end < date) i++;
            if (i < periodIntervals.length && periodIntervals[i].start <= date) set.add(date);
        }
        return set;
    }, [periodIntervals, visibleDays, hiddenSet]);

    const predictedDaySet = useMemo(() => {
        const first = periodStatus.nextPredicted;
        if (!first || hiddenSet.has('period')) return new Set<string>();
        const last = lifeAddDays(first, (settings?.periodLength || DEFAULT_PERIOD_LENGTH) - 1);
        return new Set(visibleDays.filter(d => first <= d && d <= last));
    }, [periodStatus.nextPredicted, settings?.periodLength, visibleDays, hiddenSet]);

    // 排卵期预测窗口（下次经期开始日前 14 天为排卵日，前 5 天～后 1 天为排卵窗）
    const ovulationDaySet = useMemo(() => {
        const set = new Set<string>();
        if (hiddenSet.has('period')) return set;
        if (periodStatus.ovulationStart && periodStatus.ovulationEnd) {
            for (let d = periodStatus.ovulationStart; d <= periodStatus.ovulationEnd; d = lifeAddDays(d, 1)) {
                set.add(d);
            }
        }
        return set;
    }, [periodStatus, hiddenSet]);

    const markersByDate = useMemo(() => {
        const map = new Map<string, {
            diet: boolean;
            exercise: boolean;
            med: boolean;
            waterMl: number;
            sleep: boolean;
            custom: boolean;
        }>();
        const ensure = (d: string) => {
            let cur = map.get(d);
            if (!cur) {
                cur = { diet: false, exercise: false, med: false, waterMl: 0, sleep: false, custom: false };
                map.set(d, cur);
            }
            return cur;
        };
        for (const r of effective) {
            if (!r.date) continue;
            const entry = ensure(r.date);
            if (r.module === 'diet') entry.diet = true;
            else if (r.module === 'exercise') entry.exercise = true;
            else if (r.module === 'med') entry.med = true;
            else if (r.module === 'water') entry.waterMl += Number(r.payload?.amountMl) || 0;
            else if (r.module === 'sleep') entry.sleep = true;
            else if (r.module === 'custom') entry.custom = true;
        }
        return map;
    }, [effective]);

    const txNetByDate = useMemo(() => {
        const map = new Map<string, { exp: number; inc: number }>();
        if (hiddenSet.has('expense')) return map;
        const grouped = new Map<string, BankTransaction[]>();
        for (const t of txs) {
            if (!t.dateStr) continue;
            const list = grouped.get(t.dateStr) || [];
            list.push(t);
            grouped.set(t.dateStr, list);
        }
        grouped.forEach((items, d) => {
            const tot = ledgerTotals(items);
            map.set(d, { exp: tot.expense, inc: tot.income });
        });
        return map;
    }, [txs, hiddenSet]);

    const shiftStep = (delta: number) => {
        if (expanded) {
            const [y, m] = viewMonth.split('-').map(n => parseInt(n, 10));
            const next = new Date(Date.UTC(y, m - 1 + delta, 1));
            setViewMonth(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`);
        } else {
            const nextDate = lifeAddDays(selectedDate, delta * 7);
            onSelectDate(nextDate);
            setViewMonth(nextDate.slice(0, 7));
        }
    };

    const layerOptions = useMemo(() => {
        const all: Array<[typeof layerFilter, string]> = [
            ['all', '全部'],
            ['todo', '待办'],
            ['diet', '饮食'],
            ['exercise', '锻炼'],
            ['period', '生理期与排卵'],
            ['med', '药盒'],
            ['water', '饮水'],
            ['sleep', '睡眠'],
            ['expense', '记账'],
            ...((settings?.customTrackers?.length || 0) > 0 ? [['custom', '自定义'] as [typeof layerFilter, string]] : []),
        ];
        return all.filter(([k]) => k === 'all' || !hiddenSet.has(k));
    }, [hiddenSet, settings?.customTrackers?.length]);

    const waterGoal = settings?.waterDailyGoalMl || 1600;
    const isTodaySelected = selectedDate === today;

    const hasAnyActivityOn = (dateStr: string): boolean => {
        const mk = markersByDate.get(dateStr);
        const hasTodo = !hiddenSet.has('todo') && todoDays.has(dateStr);
        return Boolean(
            hasTodo
            || (!hiddenSet.has('diet') && mk?.diet)
            || (!hiddenSet.has('exercise') && mk?.exercise)
            || (!hiddenSet.has('med') && mk?.med)
            || (!hiddenSet.has('water') && (mk?.waterMl || 0) >= waterGoal * 0.3)
            || (!hiddenSet.has('sleep') && mk?.sleep)
            || mk?.custom,
        );
    };

    // ─── 收起态：无外框轻盈串联圆泡周历 ───
    if (!expanded) {
        return (
            <section aria-label="全景生活总历" className="px-1 pt-0.5 pb-1">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-1 min-w-0">
                        <button
                            type="button"
                            aria-label="上一周"
                            onClick={() => shiftStep(-1)}
                            className="relative before:absolute before:-inset-2 before:content-[''] w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold bg-white/80 active:scale-90"
                            style={{ color: 'var(--lf-crimson)', border: '1px solid var(--lf-rule)' }}
                        >
                            ‹
                        </button>
                        <span className="text-[14px] font-bold px-1 truncate" style={{ color: 'var(--lf-ink)' }}>
                            {fmtCN(selectedDate)}
                            <span className="text-xs font-medium ml-1.5" style={{ color: 'var(--lf-muted)' }}>
                                {isTodaySelected ? `${weekdayLabelCN(selectedDate)} · 今天` : weekdayLabelCN(selectedDate)}
                            </span>
                        </span>
                        <button
                            type="button"
                            aria-label="下一周"
                            onClick={() => shiftStep(1)}
                            className="relative before:absolute before:-inset-2 before:content-[''] w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold bg-white/80 active:scale-90"
                            style={{ color: 'var(--lf-crimson)', border: '1px solid var(--lf-rule)' }}
                        >
                            ›
                        </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                        {!isTodaySelected && (
                            <button
                                type="button"
                                onClick={() => {
                                    onSelectDate(today);
                                    setViewMonth(today.slice(0, 7));
                                }}
                                className="text-xs font-bold px-2.5 py-1 rounded-full bg-white/85"
                                style={{ color: 'var(--lf-crimson)', border: '1px solid var(--lf-rule)' }}
                            >
                                回今天
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => {
                                setViewMonth(selectedDate.slice(0, 7));
                                setExpanded(true);
                            }}
                            className="text-xs font-semibold px-3 py-1 rounded-full bg-white/90 shadow-sm"
                            style={{ color: 'var(--lf-crimson)', border: '1px solid var(--lf-rule)' }}
                        >
                            月历 ▾
                        </button>
                    </div>
                </div>

                {/* 串联圆泡条 */}
                <div className="relative grid grid-cols-7 items-center">
                    <span
                        aria-hidden
                        className="pointer-events-none absolute left-6 right-6 top-[31px] border-t-[1.5px] border-dashed"
                        style={{ borderColor: 'var(--lf-rule-strong)' }}
                    />

                    {weekDays.map((dateStr, idx) => {
                        const dayNum = parseInt(dateStr.split('-')[2], 10);
                        const isSel = dateStr === selectedDate;
                        const isToday = dateStr === today;
                        const inPeriod = !hiddenSet.has('period') && periodDaySet.has(dateStr);
                        const inOvulation = !hiddenSet.has('period') && !inPeriod && ovulationDaySet.has(dateStr);
                        const checked = hasAnyActivityOn(dateStr);

                        return (
                            <button
                                key={dateStr}
                                type="button"
                                aria-label={dateStr}
                                aria-pressed={isSel}
                                onClick={() => onSelectDate(dateStr)}
                                className="relative z-[1] flex flex-col items-center gap-1 py-0.5 active:scale-95"
                            >
                                <span
                                    className="text-[11px] font-semibold"
                                    style={{ color: isSel ? 'var(--lf-crimson)' : 'var(--lf-muted)' }}
                                >
                                    {WEEK_LABELS[idx]}
                                </span>

                                <span
                                    className="relative w-9 h-9 rounded-full flex items-center justify-center text-[13px] font-bold tabular-nums"
                                    style={isSel ? {
                                        background: 'var(--lf-chip-active-bg)',
                                        color: '#ffffff',
                                        boxShadow: '0 6px 14px -4px var(--lf-rule-strong), 0 0 0 3px #ffffff',
                                    } : inPeriod ? {
                                        background: '#fff2f6',
                                        color: '#c96f89',
                                        border: '1.5px solid #f0b8c8',
                                    } : inOvulation ? {
                                        background: '#f5f0ff',
                                        color: '#7c68ba',
                                        border: '1.5px dashed #cabcf0',
                                    } : {
                                        background: 'rgba(255, 255, 255, 0.94)',
                                        color: 'var(--lf-ink)',
                                        border: isToday ? '1.5px solid var(--lf-chip-active-bg)' : '1px solid #ffffff',
                                        boxShadow: '0 3px 8px -4px rgba(80, 110, 150, 0.14)',
                                    }}
                                >
                                    {dayNum}
                                    {checked && (
                                        <span
                                            aria-hidden
                                            className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold"
                                            style={isSel ? {
                                                background: '#ffffff',
                                                color: 'var(--lf-crimson)',
                                            } : {
                                                background: 'var(--lf-chip-active-bg)',
                                                color: '#ffffff',
                                            }}
                                        >
                                            ✓
                                        </span>
                                    )}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </section>
        );
    }

    // ─── 展开态：清透浮起整月矩阵面板（含经期、预测经期与排卵期窗口） ───
    const renderMonthCell = (dateStr: string | null, idx: number) => {
        if (!dateStr) return <span key={`empty-${idx}`} className="min-h-[44px]" />;

        const dayNum = parseInt(dateStr.split('-')[2], 10);
        const isSel = dateStr === selectedDate;
        const isToday = dateStr === today;
        const f = layerFilter;

        const showPeriod = !hiddenSet.has('period') && (f === 'all' || f === 'period') && periodDaySet.has(dateStr);
        const showPred = !hiddenSet.has('period') && (f === 'all' || f === 'period') && !showPeriod && predictedDaySet.has(dateStr);
        const showOvul = !hiddenSet.has('period') && (f === 'all' || f === 'period') && !showPeriod && ovulationDaySet.has(dateStr);
        const isExactOvulDay = showOvul && periodStatus.ovulationDate === dateStr;
        const hasTodo = !hiddenSet.has('todo') && (f === 'all' || f === 'todo') && todoDays.has(dateStr);

        const mk = markersByDate.get(dateStr);
        const showDiet = !hiddenSet.has('diet') && (f === 'all' || f === 'diet') && !!mk?.diet;
        const showEx = !hiddenSet.has('exercise') && (f === 'all' || f === 'exercise') && !!mk?.exercise;
        const showMed = !hiddenSet.has('med') && (f === 'all' || f === 'med') && !!mk?.med;
        const showWater = !hiddenSet.has('water') && (f === 'all' || f === 'water') && (mk?.waterMl || 0) >= waterGoal * 0.5;
        const showSleep = !hiddenSet.has('sleep') && (f === 'all' || f === 'sleep') && !!mk?.sleep;
        const showCustom = !hiddenSet.has('custom') && (f === 'all' || f === 'custom') && !!mk?.custom;
        const txDay = txNetByDate.get(dateStr);
        const anyDot = showDiet || showEx || showMed || showWater || showSleep || showCustom;

        return (
            <button
                key={dateStr}
                type="button"
                aria-label={dateStr}
                aria-pressed={isSel}
                onClick={() => {
                    onSelectDate(dateStr);
                    setViewMonth(dateStr.slice(0, 7));
                    if (layerFilter === 'period' && dateStr <= today && onPeriodDayTap) {
                        onPeriodDayTap(dateStr);
                    }
                }}
                className="relative rounded-xl py-1.5 px-0.5 min-h-[44px] flex flex-col items-center justify-between active:scale-95"
                style={isSel ? {
                    background: 'var(--lf-chip-active-bg)',
                    color: '#ffffff',
                    boxShadow: '0 4px 12px -4px var(--lf-rule-strong)',
                } : showPeriod ? {
                    background: '#fff1f5',
                    color: '#c46c86',
                    border: '1px solid #f4c4d2',
                } : showOvul ? {
                    background: '#f5f0ff',
                    color: '#7a66b5',
                    border: isExactOvulDay ? '1.5px solid #a996e4' : '1px dashed #d3c6f4',
                } : {
                    background: isToday ? 'var(--lf-chip-bg)' : 'transparent',
                    color: 'var(--lf-ink)',
                    border: showPred
                        ? '1.5px dashed #e6a4b7'
                        : isToday
                            ? '1px solid var(--lf-rule-strong)'
                            : '1px solid transparent',
                }}
            >
                <span className="text-xs font-bold leading-none tabular-nums flex items-center gap-0.5">
                    {dayNum}
                    {isExactOvulDay && !isSel && <small className="text-[8px]">✦</small>}
                </span>

                {hasTodo ? (
                    <span
                        aria-hidden
                        className="w-3/5 h-[2.5px] rounded-full my-0.5"
                        style={{ background: isSel ? '#ffffff' : 'var(--lf-slate)' }}
                    />
                ) : (
                    <span aria-hidden className="h-[2.5px] my-0.5" />
                )}

                {f === 'expense' && txDay && (txDay.exp > 0 || txDay.inc > 0) ? (
                    <span
                        className="text-[10px] leading-none tabular-nums truncate max-w-full px-0.5 font-semibold"
                        style={{ color: isSel ? '#ffffff' : 'var(--lf-crimson)' }}
                    >
                        {txDay.exp > 0 ? `-${formatMoney(txDay.exp)}` : `+${formatMoney(txDay.inc)}`}
                    </span>
                ) : (
                    <span className="flex items-center justify-center gap-1 h-1.5">
                        {anyDot && (
                            <i
                                className="w-1.5 h-1.5 rounded-full inline-block"
                                style={{ background: isSel ? '#ffffff' : 'var(--lf-chip-active-bg)' }}
                            />
                        )}
                    </span>
                )}
            </button>
        );
    };

    return (
        <section aria-label="全景生活总历" className="lf-ticket-plaque !p-3.5">
            <div className="flex items-center justify-between gap-1.5 mb-2.5">
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        aria-label="上个月"
                        onClick={() => shiftStep(-1)}
                        className="relative before:absolute before:-inset-2 before:content-[''] w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold lf-btn-brass"
                    >
                        ‹
                    </button>
                    <span className="text-[13.5px] font-bold px-1.5 tabular-nums" style={{ color: 'var(--lf-ink)' }}>
                        {parseInt(viewMonth.split('-')[0], 10)} 年 {parseInt(viewMonth.split('-')[1], 10)} 月
                    </span>
                    <button
                        type="button"
                        aria-label="下个月"
                        onClick={() => shiftStep(1)}
                        className="relative before:absolute before:-inset-2 before:content-[''] w-6 h-6 rounded-full flex items-center justify-center text-sm font-bold lf-btn-brass"
                    >
                        ›
                    </button>
                </div>

                <div className="flex items-center gap-1.5">
                    {(!isTodaySelected || viewMonth !== today.slice(0, 7)) && (
                        <button
                            type="button"
                            onClick={() => {
                                onSelectDate(today);
                                setViewMonth(today.slice(0, 7));
                            }}
                            className="text-xs font-bold px-2.5 py-1 rounded-full lf-btn-brass"
                        >
                            回今天
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setExpanded(false)}
                        className="text-xs font-bold px-3 py-1 rounded-full lf-btn-primary"
                    >
                        收起周历 ▴
                    </button>
                </div>
            </div>

            <div {...layerDragProps} className="lf-drag-strip flex gap-1.5 pb-2 mb-1">
                {layerOptions.map(([key, label]) => {
                    const active = layerFilter === key;
                    return (
                        <button
                            key={key}
                            type="button"
                            onClick={() => setLayerFilter(key)}
                            className={`shrink-0 px-2.5 py-1 text-xs ${active ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                        >
                            {label}
                        </button>
                    );
                })}
            </div>

            <div className="grid grid-cols-7 text-center mb-1">
                {WEEK_LABELS.map(w => (
                    <span key={w} className="text-[11px] font-semibold" style={{ color: 'var(--lf-muted)' }}>{w}</span>
                ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
                {monthCells.map((d, i) => renderMonthCell(d, i))}
            </div>

            {/* 经期 / 预测经期 / 排卵期 清晰图例 */}
            <div
                className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 text-[11px] border-t border-dashed"
                style={{ borderColor: 'var(--lf-rule)', color: 'var(--lf-muted)' }}
            >
                <div className="flex flex-wrap items-center gap-2.5">
                    {!hiddenSet.has('period') && (
                        <>
                            <span className="inline-flex items-center gap-1">
                                <i className="w-2.5 h-2.5 rounded inline-block" style={{ background: '#fff1f5', border: '1px solid #f0b8c8' }} />经期
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <i className="w-2.5 h-2.5 rounded inline-block" style={{ border: '1.5px dashed #e6a4b7' }} />预测经期
                            </span>
                            <span className="inline-flex items-center gap-1">
                                <i className="w-2.5 h-2.5 rounded inline-block" style={{ background: '#f5f0ff', border: '1px dashed #cabcf0' }} />排卵期(✦排卵日)
                            </span>
                        </>
                    )}
                </div>
                <span>
                    {layerFilter === 'period'
                        ? '点击过去日期可补记经期'
                        : activeCharacterCount > 0
                            ? `${activeCharacterCount} 位角色感知中`
                            : '点击任意日期查阅'}
                </span>
            </div>
        </section>
    );
};

export default React.memo(UnifiedLifeCalendar);
