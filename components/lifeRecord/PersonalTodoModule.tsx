import React, { useMemo, useState } from 'react';
import type { Task } from '../../types';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { DB } from '../../utils/db';
import { markAmsgStateDirtyForAll } from '../../utils/amsgStateSync';
import { addLocalDays } from '../../utils/localDate';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { todoCoversDate, isPersonalTodo, notifyTimeContractChanged } from '../../utils/timeContract';
import { trackDiaryEvent } from '../../utils/analytics';
import { isAndroidAlarm } from '../../utils/nativeAlarm';
import SystemAlarmDialog, { type AlarmTarget } from '../schedule/SystemAlarmDialog';
import { FourPointStar, LifeIcons } from './OrnatePrimitives';

const INK = 'var(--lf-ink, #2f4358)';
const FADE = 'var(--lf-muted, #5c7187)';
const FAINT = 'var(--lf-faint, #9cb1c7)';
const ACCENT = 'var(--lf-crimson, #4372a0)';
const RULE = 'var(--lf-rule, #d6eaf9)';
const RULE_STRONG = 'var(--lf-rule-strong, #b6d7f2)';
const CARD = 'var(--lf-card, #ffffff)';
const CARD_ALT = 'var(--lf-card-alt, #f2f8fe)';

const fmtRange = (start?: string, end?: string) => {
    const cleanEnd = end?.slice(0, 10);
    const parts = [start, cleanEnd].filter((d, i, a): d is string => !!d && a.indexOf(d) === i);
    return parts.map(d => d.slice(5).replace('-', '/')).join(' – ');
};

function TodoList({ tasks, render }: { tasks: Task[]; render: (task: Task, index: number) => React.ReactNode }) {
    const [selectedPage, setPage] = useState(0);
    const pages = Math.ceil(tasks.length / 40);
    const page = Math.min(selectedPage, Math.max(0, pages - 1));
    const first = page * 40;
    return <>
        <ul>{tasks.slice(first, first + 40).map((task, i) => render(task, first + i))}</ul>
        {pages > 1 && <div className="flex items-center justify-between text-xs">
            <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>上一页</button>
            <span>{page + 1} / {pages}</span>
            <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>下一页</button>
        </div>}
    </>;
}

export default function PersonalTodoModule({ allTasks, day, onSelectDay }: { allTasks: Task[]; day: string; onSelectDay: (day: string) => void }) {
    const { addToast, characters, userProfile, groups, realtimeConfig } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const tasks = useMemo(() => allTasks.filter(isPersonalTodo).sort((a,b) =>
        (a.deadline || '9999').localeCompare(b.deadline || '9999') || b.createdAt - a.createdAt), [allTasks]);
    const [showCompleted, setShowCompleted] = useState(false);
    const [showEditor, setShowEditor] = useState(false);
    const [editing, setEditing] = useState<Task | null>(null);
    const [title, setTitle] = useState('');
    const today = useLocalDateKey();
    const weekday = new Date(day + 'T12:00:00').getDay();
    const monday = addLocalDays(day, -((weekday + 6) % 7));
    const [start, setStart] = useState('');
    const [timeSlot, setTimeSlot] = useState('');
    const [deadline, setDeadline] = useState('');
    const [alarm, setAlarm] = useState<AlarmTarget | null>(null);
    const [saving, setSaving] = useState(false);

    function openCreateModal() {
        setEditing(null);
        setTitle('');
        setStart('');
        setDeadline(day);
        setTimeSlot('');
        setShowEditor(true);
    }

    function openEditModal(task: Task) {
        setEditing(task);
        setTitle(task.title || '');
        setStart(task.startDate || '');
        setDeadline(task.deadline?.slice(0, 10) || '');
        setTimeSlot(task.timeSlot || '');
        setShowEditor(true);
    }

    function closeEditor() {
        setShowEditor(false);
        setEditing(null);
    }

    async function write(action: 'create' | 'update' | 'delete', task: Task, expected?: Task) {
        if (saving) return false;
        setSaving(true);
        try {
            if (action === 'delete') await DB.deleteTask(task.id);
            else await DB.saveTask(task, expected);
            notifyTimeContractChanged();
            markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
            trackDiaryEvent('保存时光契约条目', { kind: 'task', action, outcome: 'success' });
            return true;
        } catch {
            addToast('待办未能保存，请重试', 'error');
            trackDiaryEvent('保存时光契约条目', { kind: 'task', action, outcome: 'failed' });
            return false;
        } finally { setSaving(false); }
    }

    function row(task: Task, idx: number) {
        const range = fmtRange(task.startDate, task.deadline);
        return (
            <li
                key={task.id}
                className="py-2.5 flex items-start gap-2.5 text-xs"
                style={{ borderBottom: `1px dashed ${RULE_STRONG}` }}
            >
                <button
                    type="button"
                    role="checkbox"
                    aria-label={task.title}
                    aria-checked={task.isCompleted}
                    disabled={saving || day > today}
                    onClick={() => void write('update', { ...task, isCompleted: !task.isCompleted, completedAt: task.isCompleted ? undefined : Date.now() }, task)}
                    className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] flex items-start gap-2.5 flex-1 min-w-0 text-left pt-0.5"
                >
                    <span
                        className="mt-0.5 w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0"
                        style={task.isCompleted ? {
                            background: 'var(--lf-chip-active-bg, #68a8dc)',
                            color: '#ffffff',
                        } : {
                            background: '#ffffff',
                            border: `1.5px solid ${RULE_STRONG}`,
                            color: 'transparent',
                        }}
                    >
                        ✓
                    </span>
                    <span className="min-w-0 flex-1 flex flex-col gap-1">
                        <span
                            className={`text-[13px] leading-snug break-words ${task.isCompleted ? 'line-through' : 'font-semibold'}`}
                            style={{ color: task.isCompleted ? FAINT : INK }}
                        >
                            <span className="text-[11px] font-bold tabular-nums mr-1.5" style={{ color: task.isCompleted ? FAINT : ACCENT }}>
                                {String(idx + 1).padStart(2, '0')}.
                            </span>
                            {task.title}
                        </span>
                        {(range || task.timeSlot) && (
                            <span className="flex flex-wrap items-center gap-1.5">
                                {range && (
                                    <time
                                        className="text-[11px] px-2 py-0.5 rounded-full tabular-nums"
                                        style={{ color: ACCENT, background: CARD_ALT, border: `1px solid ${RULE}` }}
                                    >
                                        {range}
                                    </time>
                                )}
                                {task.timeSlot && (
                                    <small
                                        className="text-[11px] px-2 py-0.5 rounded-full"
                                        style={{ color: FADE, background: CARD, border: `1px solid ${RULE}` }}
                                    >
                                        {task.timeSlot}
                                    </small>
                                )}
                            </span>
                        )}
                    </span>
                </button>
                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <button
                        type="button"
                        disabled={saving}
                        onClick={() => openEditModal(task)}
                        className="relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] px-2.5 py-0.5 rounded-full text-xs font-semibold active:scale-95"
                        style={{ color: ACCENT, border: `1px solid ${RULE}`, background: CARD_ALT }}
                    >
                        编辑
                    </button>
                    {isAndroidAlarm() && !task.isCompleted && (
                        <button
                            type="button"
                            onClick={() => setAlarm({ kind: 'task', title: task.title, date: task.deadline?.slice(0, 10) })}
                            className="relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] px-2.5 py-0.5 rounded-full text-xs font-semibold"
                            style={{ color: ACCENT, border: `1px solid ${RULE}`, background: CARD_ALT }}
                        >
                            闹钟
                        </button>
                    )}
                    <button
                        type="button"
                        disabled={saving}
                        onClick={async () => {
                            if (await requestConfirm({ title: '删除待办？', message: '删除「' + task.title + '」后无法恢复。', confirmText: '删除', variant: 'danger' })) {
                                if (await write('delete', task) && editing?.id === task.id) closeEditor();
                            }
                        }}
                        className="relative before:absolute before:-inset-y-2.5 before:-left-1 before:-right-3 before:content-[''] px-1.5 py-0.5 text-xs opacity-80 hover:opacity-100"
                        style={{ color: FADE }}
                    >
                        ✕
                    </button>
                </div>
            </li>
        );
    }

    const dayTasks = tasks.filter(t => todoCoversDate(t, day));
    const pendingTasks = tasks.filter(t => !t.isCompleted);
    const done = tasks.filter(t => t.isCompleted);

    return (
        <section className="space-y-3.5" style={{ color: INK }}>
            {/* 顶栏标题 + 右侧「＋ 新建待办」按钮（点击弹出，不再常驻表单） */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                    <FourPointStar size={9} color="var(--lf-chip-active-bg, #68a8dc)" />
                    <h2 className="text-[14.5px] font-bold" style={{ color: INK }}>我的区间待办</h2>
                </div>
                <button
                    type="button"
                    onClick={openCreateModal}
                    className="px-3.5 py-1.5 text-xs font-bold flex items-center gap-1 lf-btn-primary"
                >
                    {LifeIcons.plus ? LifeIcons.plus('currentColor') : '+'}
                    <span>新建待办</span>
                </button>
            </div>

            {/* 7 列轻柔周条 */}
            <div className="rounded-2xl p-2.5" style={{ background: CARD_ALT, border: `1px solid ${RULE}` }}>
                <div className="flex items-center justify-between mb-2 px-0.5 text-xs">
                    <button
                        type="button"
                        aria-label="上一周"
                        onClick={() => onSelectDay(addLocalDays(day, -7))}
                        className="px-2.5 py-0.5 rounded-full font-bold"
                        style={{ color: ACCENT, border: `1px solid ${RULE}`, background: CARD }}
                    >
                        ‹ 上周
                    </button>
                    <button
                        type="button"
                        onClick={() => onSelectDay(today)}
                        className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs font-bold px-2.5 py-0.5"
                        style={{ color: ACCENT }}
                    >
                        {day}{day !== today ? ' · 回今天' : ' · 今日'}
                    </button>
                    <button
                        type="button"
                        aria-label="下一周"
                        onClick={() => onSelectDay(addLocalDays(day, 7))}
                        className="px-2.5 py-0.5 rounded-full font-bold"
                        style={{ color: ACCENT, border: `1px solid ${RULE}`, background: CARD }}
                    >
                        下周 ›
                    </button>
                </div>
                <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: 7 }, (_, i) => {
                        const date = addLocalDays(monday, i);
                        const marked = tasks.some(t => todoCoversDate(t, date));
                        const active = date === day;
                        return (
                            <button
                                key={date}
                                type="button"
                                aria-label={date + (marked ? ' 有待办' : '')}
                                aria-pressed={active}
                                onClick={() => onSelectDay(date)}
                                className="flex flex-col items-center gap-0.5 py-1.5 rounded-xl text-xs"
                                style={active ? {
                                    background: 'var(--lf-chip-active-bg, #68a8dc)',
                                    color: '#ffffff',
                                } : {
                                    background: CARD,
                                    color: INK,
                                }}
                            >
                                <small className="text-[11px] opacity-90">{'一二三四五六日'[i]}</small>
                                <span className="text-xs font-bold tabular-nums leading-tight">{Number(date.slice(-2))}</span>
                                <span
                                    aria-hidden="true"
                                    className="h-1 w-2.5 rounded-full mt-0.5"
                                    style={{ background: marked ? (active ? '#ffffff' : ACCENT) : 'transparent' }}
                                />
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* 当日排期 */}
            <div className="rounded-2xl px-3.5 py-2.5" style={{ background: CARD_ALT, border: `1px solid ${RULE}` }}>
                <div className="flex items-center justify-between mb-1">
                    <h3 className="text-xs font-bold" style={{ color: ACCENT }}>
                        {day === today ? '今日排期' : `${day.slice(5).replace('-', '月')}日排期`}
                    </h3>
                    <span className="text-[11px] tabular-nums" style={{ color: FADE }}>{dayTasks.length} 项</span>
                </div>
                {dayTasks.length > 0 ? (
                    <TodoList key={day} tasks={dayTasks} render={row} />
                ) : (
                    <p className="py-3 text-center text-xs" style={{ color: FADE }}>
                        当天暂无排期，点击右上角「＋ 新建待办」添加
                    </p>
                )}
            </div>


            {pendingTasks.length > 0 && (
                <div>
                    <div className="flex items-center justify-between mb-1">
                        <h3 className="text-xs font-bold" style={{ color: ACCENT }}>全部未完成清单</h3>
                        <span className="text-[11px] tabular-nums" style={{ color: FADE }}>{pendingTasks.length} 项</span>
                    </div>
                    <TodoList tasks={pendingTasks} render={row} />
                </div>
            )}

            <details onToggle={e => setShowCompleted(e.currentTarget.open)} className="pt-1 text-xs group">
                <summary
                    className="cursor-pointer select-none py-1.5 text-xs font-semibold flex items-center justify-between list-none [&::-webkit-details-marker]:hidden"
                    style={{ color: FADE, borderTop: `1px dashed ${RULE}` }}
                >
                    <span>已完成 · {done.length}</span>
                    <span className="text-[10px] transition-transform group-open:rotate-90" style={{ color: FAINT }}>›</span>
                </summary>
                {done.length > 0 ? (
                    showCompleted && <TodoList tasks={done} render={row} />
                ) : (
                    <p className="py-2 text-center text-xs" style={{ color: FADE }}>暂无已完成项</p>
                )}
            </details>

            {/* 新建 / 编辑待办弹窗 */}
            {showEditor && (
                <div
                    role="dialog"
                    aria-label={editing ? '编辑待办' : '新建待办'}
                    className="fixed inset-0 z-[130] flex items-center justify-center short:items-start short:overflow-y-auto p-4 animate-fade-in"
                    style={{ background: 'var(--lf-overlay, rgba(40,62,86,0.28))', backdropFilter: 'blur(4px)' }}
                    onClick={closeEditor}
                >
                    <form
                        onClick={e => e.stopPropagation()}
                        className="lf-hero-note w-full max-w-[350px] space-y-3 text-xs short:my-auto"
                        onSubmit={async e => {
                            e.preventDefault();
                            if (!title.trim()) return;
                            const task: Task = editing || {
                                id: crypto.randomUUID(),
                                title: '',
                                pactKind: 'personal',
                                supervisorId: '',
                                tone: 'gentle',
                                isCompleted: false,
                                createdAt: Date.now(),
                            };
                            if (await write(editing ? 'update' : 'create', {
                                ...task,
                                title: title.trim(),
                                startDate: start || undefined,
                                timeSlot: timeSlot.trim() || undefined,
                                deadline: deadline === editing?.deadline?.slice(0, 10) ? editing.deadline : deadline || start || undefined,
                            }, editing || undefined)) {
                                closeEditor();
                            }
                        }}
                    >
                        <span aria-hidden className="lf-washi-tape" />
                        <div className="flex items-center justify-between">
                            <h3 className="text-[15px] font-bold" style={{ color: INK }}>
                                {editing ? '编辑待办事项' : '新建待办事项'}
                            </h3>
                            <button type="button" onClick={closeEditor} className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs px-2 py-0.5" style={{ color: FADE }}>
                                关闭 ✕
                            </button>
                        </div>

                        <input
                            autoFocus
                            className="lf-ruled-input w-full font-bold"
                            aria-label="我的待办名称"
                            placeholder="写下一件要完成的事（如：画稿、准备周报…）"
                            required
                            value={title}
                            onChange={e => setTitle(e.target.value)}
                        />

                        <div className="grid grid-cols-2 gap-2 pt-0.5">
                            <label className="flex flex-col gap-1 text-xs" style={{ color: FADE }}>
                                <span>起始日期（可选）</span>
                                <input
                                    className="min-w-0 w-full rounded-xl px-2.5 py-1.5 text-xs outline-none tabular-nums"
                                    style={{ background: CARD_ALT, border: `1px solid ${RULE}`, color: INK }}
                                    type="date"
                                    value={start}
                                    max={deadline || undefined}
                                    onChange={e => setStart(e.target.value)}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs" style={{ color: FADE }}>
                                <span>截止日期</span>
                                <input
                                    className="min-w-0 w-full rounded-xl px-2.5 py-1.5 text-xs outline-none tabular-nums"
                                    style={{ background: CARD_ALT, border: `1px solid ${RULE}`, color: INK }}
                                    type="date"
                                    min={start || undefined}
                                    value={deadline}
                                    onChange={e => setDeadline(e.target.value)}
                                />
                            </label>
                        </div>

                        <input
                            aria-label="待办时段"
                            placeholder="时段备注（可选，如：下午 / 20:00）"
                            className="w-full rounded-xl px-3 py-2 text-xs outline-none"
                            style={{ background: CARD_ALT, border: `1px solid ${RULE}`, color: INK }}
                            value={timeSlot}
                            onChange={e => setTimeSlot(e.target.value)}
                        />

                        <div className="flex gap-2 pt-1">
                            <button
                                type="button"
                                onClick={closeEditor}
                                className="flex-1 py-2 text-xs font-semibold lf-btn-brass"
                            >
                                取消
                            </button>
                            <button
                                type="submit"
                                disabled={!title.trim() || saving}
                                className="flex-1 py-2 text-xs font-bold lf-btn-primary disabled:opacity-45"
                            >
                                {editing ? '保存修改' : '✦ 记入待办'}
                            </button>
                        </div>
                    </form>
                </div>
            )}

            <SystemAlarmDialog target={alarm} onClose={() => setAlarm(null)} onOpened={() => addToast('已交给系统时钟，请核对是否保存', 'info')} />
            {confirmDialog}
        </section>
    );
}
