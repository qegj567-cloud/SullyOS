import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    AppID,
    BankTransaction,
    CustomLifeTracker,
    LifeRecord,
    LifeRecordModule,
    LifeRecordSettings,
    LifeRecordThemeId,
    MedPlan,
    Task,
    WorkoutRoutine,
} from '../../types';
import { useOS } from '../../context/OSContext';
import { DB } from '../../utils/db';
import { isExpense, ledgerTotals, parseLedgerAmount } from '../../utils/bankLedger';
import {
    DEFAULT_CYCLE_LENGTH,
    computePeriodStatus,
    isLifeRecordOn,
    buildMedSchedule,
    lifeAddDays,
    medFreqLabel,
    weeklyWorkoutCount,
    countsAsWorkout,
} from '../../utils/lifeRecords';
import { DIET_METRIC_DEFS, normalizeVisibleDietMetrics, type ParsedBandSummary } from '../../utils/lifeAiParser';
import { getMoveThumbs } from '../../utils/videoRoutineExtractor';
import { isPersonalTodo, notifyTimeContractChanged, todoCoversDate } from '../../utils/timeContract';
import { getLocalDateKey, isRecordableLifeDate } from '../../utils/localDate';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { useHorizontalDragScroll } from '../../hooks/useHorizontalDragScroll';
import { markAmsgStateDirtyForAll } from '../../utils/amsgStateSync';
import { formatMoney } from '../../utils/format';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { deleteBlobRefIfUnreferenced } from '../../utils/blobRef';
import { trackDiaryEvent } from '../../utils/analytics';
import LifeRecordEditor from './LifeRecordEditor';
import PersonalTodoModule from './PersonalTodoModule';
import UnifiedLifeCalendar from './UnifiedLifeCalendar';
import DietModuleCard, { MEAL_GENERATION } from './DietModuleCard';
import { useGeneration } from '../../hooks/useGeneration';
import WorkoutRoutineStudio from './WorkoutRoutineStudio';
import RoutineIntervalPlayer from './RoutineIntervalPlayer';
import { HydrationPanel, SleepPanel } from './HydrationSleepSection';
import { AppleHealthCard, useAppleHealth } from './AppleHealthSection';
import BandScreenshotImportSheet from './BandScreenshotImportSheet';
import LifeReminderField from './LifeReminderField';
import { AddCustomTabModal, CustomTrackerSheet } from './CustomTrackersPanel';
import {
    BotanicalSprig,
    CenteredEditorialHead,
    FourPointStar,
    LifeIcons,
    OrnateFanCard,
    OrnateSectionTitle,
    OrnateTicketPlaque,
    WaxSealStamp,
} from './OrnatePrimitives';

type BuiltinModule = Exclude<LifeRecordModule, 'custom'>;
type BinderTab = 'overview' | BuiltinModule | `custom:${string}`;

interface ModuleMeta {
    cn: string;
    icon: (color?: string) => React.ReactNode;
}

const MODULE_META: Record<BuiltinModule, ModuleMeta> = {
    diet: { cn: '饮食', icon: LifeIcons.diet },
    exercise: { cn: '锻炼', icon: LifeIcons.exercise },
    todo: { cn: '待办', icon: LifeIcons.todo },
    water: { cn: '饮水', icon: LifeIcons.water },
    sleep: { cn: '睡眠', icon: LifeIcons.sleep },
    period: { cn: '生理期', icon: LifeIcons.period },
    med: { cn: '药盒', icon: LifeIcons.med },
    expense: { cn: '记账', icon: LifeIcons.expense },
};

const BUILTIN_ORDER: BuiltinModule[] = [
    'diet',
    'exercise',
    'todo',
    'water',
    'sleep',
    'period',
    'med',
    'expense',
];

const VALID_THEMES = new Set<string>([
    'mizuiro',
    'lilac',
    'sakura',
    'mint',
    'peach',
    'butter',
    'starlight',
    'ios',
]);
const normalizeTheme = (raw?: string): LifeRecordThemeId =>
    (raw && VALID_THEMES.has(raw) ? raw : 'mizuiro') as LifeRecordThemeId;

const fmtCN = (s: string): string => {
    const p = (s || '').split('-');
    return p.length === 3 ? `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日` : s;
};
const fmtMD = (s: string): string => {
    const p = (s || '').split('-');
    return p.length === 3 ? `${parseInt(p[1], 10)}/${parseInt(p[2], 10)}` : s;
};

const newId = (prefix: string) => `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;

const useLongPress = (onLongPress: () => void, ms = 700) => {
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cleanupRef = useRef<(() => void) | null>(null);
    const clear = () => {
        if (timer.current) {
            clearTimeout(timer.current);
            timer.current = null;
        }
        if (cleanupRef.current) {
            cleanupRef.current();
            cleanupRef.current = null;
        }
    };
    useEffect(() => clear, []);
    return {
        onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
            if (e.button !== 0 && e.pointerType === 'mouse') return;
            const startX = e.clientX;
            const startY = e.clientY;
            const el = e.currentTarget;
            clear();

            const stripEl = el.closest('.lf-drag-strip');
            const onWinMove = (ev: MouseEvent | PointerEvent) => {
                if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5 || el.closest('[data-dragging="true"]')) {
                    clear();
                }
            };
            const onWinEnd = () => clear();

            window.addEventListener('pointermove', onWinMove, { passive: true });
            window.addEventListener('mousemove', onWinMove, { passive: true });
            window.addEventListener('pointerup', onWinEnd);
            window.addEventListener('mouseup', onWinEnd);
            window.addEventListener('wheel', onWinEnd, { passive: true });
            stripEl?.addEventListener('scroll', onWinEnd, { passive: true });
            cleanupRef.current = () => {
                window.removeEventListener('pointermove', onWinMove);
                window.removeEventListener('mousemove', onWinMove);
                window.removeEventListener('pointerup', onWinEnd);
                window.removeEventListener('mouseup', onWinEnd);
                window.removeEventListener('wheel', onWinEnd);
                stripEl?.removeEventListener('scroll', onWinEnd);
            };

            timer.current = setTimeout(() => {
                if (el.closest('[data-dragging="true"]')) {
                    clear();
                    return;
                }
                clear();
                onLongPress();
            }, ms);
        },
        onPointerUp: clear,
        onPointerCancel: clear,
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    };
};

const DieCutBinderTab: React.FC<{
    label: string;
    icon?: React.ReactNode;
    active: boolean;
    onSelect: () => void;
    onLongPress?: () => void;
}> = ({ label, icon, active, onSelect, onLongPress }) => {
    const lp = useLongPress(() => { onLongPress?.(); });
    return (
        <button
            type="button"
            {...(onLongPress ? lp : {})}
            onClick={onSelect}
            aria-pressed={active}
            data-active={active ? 'true' : 'false'}
            className="lf-binder-tab select-none touch-manipulation"
        >
            {icon}
            <span>{label}</span>
        </button>
    );
};

export interface LifeRecordPanelProps {
    todoLaunch?: number;
    launchModule?: 'overview' | LifeRecordModule | null;
    externalBandTrigger?: number;
    onFutureDayChange?: (future: boolean) => void;
    onHiddenCountChange?: (count: number, openRestore: () => void) => void;
    onThemeSync?: (theme: LifeRecordThemeId, applyTheme: (next: LifeRecordThemeId) => void) => void;
}

const LifeRecordPanel: React.FC<LifeRecordPanelProps> = ({
    todoLaunch,
    launchModule,
    externalBandTrigger,
    onFutureDayChange,
    onHiddenCountChange,
    onThemeSync,
}) => {
    const { addToast, characters, userProfile, groups, realtimeConfig, apiConfig, openApp } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const { dragScrollProps: binderDragProps } = useHorizontalDragScroll<HTMLDivElement>();

    const [tab, setTab] = useState<BinderTab>('overview');
    const [records, setRecords] = useState<LifeRecord[]>([]);
    const [plans, setPlans] = useState<MedPlan[]>([]);
    const [settings, setSettings] = useState<LifeRecordSettings | null>(null);
    const [txs, setTxs] = useState<BankTransaction[]>([]);
    const [tasks, setTasks] = useState<Task[]>([]);
    const [routines, setRoutines] = useState<WorkoutRoutine[]>([]);
    const [loaded, setLoaded] = useState(false);
    const [loadFailed, setLoadFailed] = useState(false);

    const [shortcutTodo, setShortcutTodo] = useState(false);
    const [hideCandidate, setHideCandidate] = useState<BuiltinModule | null>(null);
    const [showRestore, setShowRestore] = useState(false);
    const [showBandSheet, setShowBandSheet] = useState(false);
    const [showAddCustomModal, setShowAddCustomModal] = useState(false);
    const [showHeroPicker, setShowHeroPicker] = useState(false);
    const [showQuickTodoModal, setShowQuickTodoModal] = useState(false);
    const [quickTodoText, setQuickTodoText] = useState('');
    const [quickTodoStart, setQuickTodoStart] = useState('');
    const [quickTodoEnd, setQuickTodoEnd] = useState('');
    const [quickTodoSlot, setQuickTodoSlot] = useState('');
    const [playingRoutine, setPlayingRoutine] = useState<WorkoutRoutine | null>(null);
    const [periodBackfillDay, setPeriodBackfillDay] = useState<string | null>(null);

    useEffect(() => {
        if (todoLaunch) {
            setShortcutTodo(true);
            setTab('todo');
        }
    }, [todoLaunch]);

    useEffect(() => {
        if (launchModule) {
            if (launchModule === 'todo') setShortcutTodo(true);
            if (launchModule === 'custom') {
                const first = settings?.customTrackers?.[0];
                if (first) setTab(`custom:${first.id}`);
                else setShowAddCustomModal(true);
            } else {
                setTab(launchModule);
            }
        }
    }, [launchModule]);

    useEffect(() => {
        if (externalBandTrigger) setShowBandSheet(true);
    }, [externalBandTrigger]);

    const today = useLocalDateKey();
    const [recordDate, setRecordDate] = useState(today);
    const recordDateLabel = recordDate === today
        ? '今日'
        : recordDate === lifeAddDays(today, -1)
            ? '昨日'
            : fmtCN(recordDate);
    const recordMonthLabel = recordDate.slice(0, 7) === today.slice(0, 7)
        ? '本月累计'
        : `${parseInt(recordDate.slice(0, 4), 10)}年${parseInt(recordDate.slice(5, 7), 10)}月累计`;

    const appleHealth = useAppleHealth(recordDate);

    const dirty = () => markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
    const readRecords = async () => setRecords((await DB.getAllLifeRecords()).sort((a, b) => b.timestamp - a.timestamp));
    const readPlans = async () => setPlans((await DB.getAllMedPlans()).sort((a, b) => a.time.localeCompare(b.time)));
    const readTransactions = async () => setTxs((await DB.getAllTransactions()).sort((a, b) => b.timestamp - a.timestamp));
    const readTasks = async () => setTasks(await DB.getAllTasks());
    const readRoutines = async () => setRoutines(await DB.getAllWorkoutRoutines());
    // 离开期间发起、回来后才识别完的餐食，由发起时那份页面写库，这里重新读
    useGeneration(MEAL_GENERATION, { onSettled: outcome => {
        if (outcome === 'done') void readRecords().catch(error => console.warn('[life-record] 餐食刷新失败', error));
    } });
    const loadDiary = () => {
        setLoadFailed(false);
        void Promise.all([readRecords(), readPlans(), readTransactions(), readTasks(), readRoutines(),
            DB.getLifeRecordSettings().then(setSettings)]).then(() => setLoaded(true)).catch(() => {
            setLoadFailed(true);
        });
    };
    useEffect(() => {
        loadDiary();
        const onTasksChanged = () => { void readTasks().catch(() => addToast('待办读取失败', 'error')); };
        window.addEventListener('time-contract-changed', onTasksChanged);
        return () => window.removeEventListener('time-contract-changed', onTasksChanged);
    }, []);

    const saveSettings = async (patch: Partial<LifeRecordSettings>, mutated = true) => {
        const next = await DB.patchLifeRecordSettings(patch);
        setSettings(next);
        if (mutated) dirty();
    };
    // 和银行 App 同一本账，金额前的货币符号也跟银行设置走
    const [currency, setCurrency] = useState('¥');
    useEffect(() => { DB.getBankState().then(b => { if (b?.config?.currencySymbol) setCurrency(b.config.currencySymbol); }).catch(() => {}); }, []);

    const currentTheme = normalizeTheme(settings?.uiTheme);
    useEffect(() => {
        if (!onThemeSync) return;
        onThemeSync(currentTheme, (nextTheme: LifeRecordThemeId) => {
            void saveSettings({ uiTheme: nextTheme }, false);
        });
    }, [currentTheme, settings, onThemeSync]);

    const hiddenModules = useMemo(() => settings?.hiddenModules || [], [settings]);
    const hiddenBuiltin = useMemo(
        () => hiddenModules.filter((m): m is BuiltinModule => m !== 'custom'),
        [hiddenModules],
    );
    const visibleModules = useMemo(
        () => BUILTIN_ORDER.filter(m => !hiddenModules.includes(m) || (m === 'todo' && shortcutTodo)),
        [hiddenModules, shortcutTodo],
    );
    const customTrackers = useMemo(() => settings?.customTrackers || [], [settings?.customTrackers]);

    useEffect(() => {
        onHiddenCountChange?.(hiddenBuiltin.length, () => setShowRestore(true));
    }, [hiddenBuiltin.length, onHiddenCountChange]);

    useEffect(() => {
        if (tab === 'overview') return;
        if (tab.startsWith('custom:')) {
            const cid = tab.slice('custom:'.length);
            if (!customTrackers.some(t => t.id === cid)) setTab('overview');
            return;
        }
        if (!visibleModules.includes(tab as BuiltinModule)) {
            setTab('overview');
        }
    }, [tab, visibleModules, customTrackers]);

    const activeCharCount = useMemo(() => characters.filter(isLifeRecordOn).length, [characters]);

    const confirmHide = async (m: BuiltinModule) => {
        const next = Array.from(new Set([...(settings?.hiddenModules || []), m]));
        if (m === 'todo') setShortcutTodo(false);
        await saveSettings({ hiddenModules: next });
        setHideCandidate(null);
        addToast(m === 'todo' ? '已收起待办便签' : '已收起该便签，不再向任何角色注入', 'success');
    };

    const restoreModule = async (m: BuiltinModule) => {
        await saveSettings({ hiddenModules: (settings?.hiddenModules || []).filter(x => x !== m) });
        addToast(`已恢复「${MODULE_META[m].cn}」便签`, 'success');
    };

    const effectiveRecords = useMemo(() => records.filter(r => r.reviewStatus !== 'rejected'), [records]);

    const addUserRecord = async (module: LifeRecordModule, kind: string, payload: Record<string, any>, extra?: Partial<LifeRecord>) => {
        const targetDate = extra?.date ?? recordDate;
        const rec: LifeRecord = {
            id: newId('life'),
            module,
            kind,
            date: targetDate,
            timestamp: Date.now(),
            payload,
            recordedBy: 'user',
            reviewStatus: 'confirmed',
            ...extra,
        };
        await DB.saveLifeRecord(rec);
        // 服药不进使用统计：打卡、药盒计划和用药提醒都不上报，见 docs/analytics.md
        if (module !== 'med') trackDiaryEvent('记录生活条目', { module });
        setRecords(current => [rec, ...current]);
        dirty();
        return rec;
    };

    const [editing, setEditing] = useState<LifeRecord | BankTransaction | null>(null);
    const saveEdit = async (next: LifeRecord | BankTransaction, second?: LifeRecord) => {
        if (!editing) return;
        const action = second ? 'split' : 'update';
        try {
            if ('module' in editing && 'module' in next) {
                await DB.editLifeRecord(editing, next, second);
                setRecords(current => [...(second ? [second] : []), ...current.map(r => r.id === next.id ? next : r)]);
                setRecordDate(next.date);
            } else if ('dateStr' in editing && 'dateStr' in next) {
                const mirror = effectiveRecords.find(r => r.bankTxId === next.id);
                await DB.editLifeTransaction(editing, next, mirror);
                setTxs(current => current.map(t => t.id === next.id ? next : t));
                if (mirror) setRecords(current => current.map(r => r.id === mirror.id
                    ? { ...r, date: next.dateStr, kind: next.type || 'expense', payload: { ...r.payload, amount: next.amount, note: next.note } } : r));
                setRecordDate(next.dateStr);
            } else return;
        } catch (error) {
            trackDiaryEvent('编辑生活条目', { action, outcome: 'write_failed' });
            throw error;
        }
        trackDiaryEvent('编辑生活条目', { action, outcome: 'success' });
        setEditing(null);
        dirty();
        addToast(second ? '已分别记录两餐' : '修改已保存', 'success');
    };

    const removeRecord = async (rec: LifeRecord) => {
        const label = rec.module === 'med'
            ? (rec.payload?.name || '用药记录')
            : rec.module === 'diet'
                ? (rec.payload?.text || '餐食记录')
                : rec.module === 'exercise'
                    ? `${fmtCN(rec.date)} · ${rec.payload?.activity || '锻炼记录'}`
                    : rec.module === 'custom'
                        ? `${rec.payload?.name || '自定义记录'}（${rec.payload?.value ?? '已打卡'}）`
                        : '此记录';
        const confirmed = await requestConfirm({
            title: '删除此记录？',
            message: `确定删除「${label}」吗？`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!confirmed) return;
        if (rec.bankTxId) await DB.deleteTransaction(rec.bankTxId).catch(() => {});
        await DB.deleteLifeRecord(rec.id);
        if (rec.photoRef) await deleteBlobRefIfUnreferenced(rec.photoRef).catch(() => {});
        setRecords(current => current.filter(r => r.id !== rec.id));
        if (rec.bankTxId) await readTransactions();
        dirty();
        addToast('记录已删除', 'success');
    };

    const recordedByLabel = (r: LifeRecord) => r.recordedBy === 'user' ? '' : ` · ${r.recordedByName || '角色'}代记`;

    // ─── 各模块按选中日期过滤 ───
    const futureDay = recordDate > today;
    useEffect(() => { onFutureDayChange?.(futureDay); }, [futureDay, onFutureDayChange]);
    const dayRecords = useMemo(() => effectiveRecords.filter(r => r.date === recordDate), [effectiveRecords, recordDate]);
    const dayDiet = useMemo(() => dayRecords.filter(r => r.module === 'diet'), [dayRecords]);
    const dayWater = useMemo(() => dayRecords.filter(r => r.module === 'water'), [dayRecords]);
    const daySleep = useMemo(() => dayRecords.filter(r => r.module === 'sleep'), [dayRecords]);
    const dayCustom = useMemo(() => dayRecords.filter(r => r.module === 'custom'), [dayRecords]);
    const dayAllTodos = useMemo(() => {
        const matched = tasks.filter(task => {
            if (!isPersonalTodo(task)) return false;
            const end = task.deadline?.slice(0, 10) || task.startDate;
            const start = task.startDate || end;
            if (start && end) return start <= recordDate && recordDate <= end;
            return !task.isCompleted && recordDate === today;
        });
        return matched.sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted) || b.createdAt - a.createdAt);
    }, [tasks, recordDate, today]);
    const dayOpenTodoCount = useMemo(() => dayAllTodos.filter(t => !t.isCompleted).length, [dayAllTodos]);

    const handleToggleTodoItem = async (task: Task) => {
        const next: Task = {
            ...task,
            isCompleted: !task.isCompleted,
            completedAt: task.isCompleted ? undefined : Date.now(),
        };
        await DB.saveTask(next, task);
        notifyTimeContractChanged();
        markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
        trackDiaryEvent('保存时光契约条目', { kind: 'task', action: 'update', outcome: 'success' });
    };

    const openQuickTodoModal = () => {
        setQuickTodoText('');
        setQuickTodoStart(recordDate);
        setQuickTodoEnd(recordDate);
        setQuickTodoSlot('');
        setShowQuickTodoModal(true);
    };

    const handleQuickAddTodo = async () => {
        const trimmed = quickTodoText.trim();
        if (!trimmed) {
            addToast('请先填写待办事项内容', 'error');
            return;
        }
        const s = quickTodoStart || recordDate;
        const e = quickTodoEnd || s;
        if (s && e && s > e) {
            addToast('开始日期不能晚于截止日期', 'error');
            return;
        }
        const created: Task = {
            id: crypto.randomUUID(),
            title: trimmed,
            pactKind: 'personal',
            supervisorId: '',
            tone: 'gentle',
            startDate: s !== e ? s : undefined,
            deadline: e || recordDate,
            timeSlot: quickTodoSlot.trim() || undefined,
            isCompleted: false,
            createdAt: Date.now(),
        };
        await DB.saveTask(created);
        setQuickTodoText('');
        setQuickTodoSlot('');
        setShowQuickTodoModal(false);
        notifyTimeContractChanged();
        markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig });
        trackDiaryEvent('保存时光契约条目', { kind: 'task', action: 'create', outcome: 'success' });
        addToast(`已记入${recordDateLabel}待办`, 'success');
    };

    // ─── 自定义便签页签动作 ───
    const handleCreateCustomTab = async (tracker: CustomLifeTracker) => {
        await saveSettings({ customTrackers: [...customTrackers, tracker] });
        setTab(`custom:${tracker.id}`);
        addToast(`已添加「${tracker.name}」便签`, 'success');
    };

    const handleLogCustomTracker = async (tracker: CustomLifeTracker, value: string | number | boolean) => {
        const existing = dayCustom.find(r => r.payload?.trackerId === tracker.id);
        if (existing && (tracker.kind === 'choice' || tracker.kind === 'check')) {
            await DB.saveLifeRecord({
                ...existing,
                timestamp: Date.now(),
                payload: {
                    ...existing.payload,
                    trackerId: tracker.id,
                    name: tracker.name,
                    value,
                    ...(tracker.unit ? { unit: tracker.unit } : {}),
                },
            });
            await readRecords();
            dirty();
            addToast(`已记入：${tracker.name} · ${value}`, 'success');
            return;
        }
        await addUserRecord('custom', tracker.kind, {
            trackerId: tracker.id,
            name: tracker.name,
            value,
            ...(tracker.unit ? { unit: tracker.unit } : {}),
        }, { date: recordDate });
        addToast(`已记入：${tracker.name} · ${value}${tracker.unit || ''}`, 'success');
    };

    const handleDeleteCustomTrackerDef = async (tracker: CustomLifeTracker) => {
        const ok = await requestConfirm({
            title: `移除「${tracker.name}」便签？`,
            message: `确定从便签栏取下「${tracker.name}」吗？以往已记录的历史条目会保留。`,
            confirmText: '取下',
            variant: 'danger',
        });
        if (!ok) return;
        await saveSettings({
            customTrackers: customTrackers.filter(t => t.id !== tracker.id),
        });
        if (tab === `custom:${tracker.id}`) setTab('overview');
        addToast(`已取下「${tracker.name}」便签`, 'success');
    };

    // ─── 生理期 ───
    const periodStatus = useMemo(() => computePeriodStatus(records, settings, recordDate), [records, settings, recordDate]);
    const editingBoundaries = periodBackfillDay ? dayBoundaries(periodBackfillDay) : [];
    function dayBoundaries(date: string) {
        return effectiveRecords.filter(r => r.module === 'period' && r.date === date);
    }
    const periodBusy = useRef(false);
    const changePeriod = async (date: string, kind: 'start' | 'end' | 'clear', append = false) => {
        if (periodBusy.current || !isRecordableLifeDate(date)) return;
        const existing = dayBoundaries(date);
        if (append && existing.some(r => r.kind === kind)) {
            addToast('当天已有此节点的记录，可点击「更正生理期记录」修改', 'info');
            return;
        }
        const label = kind === 'start' ? '开始' : kind === 'end' ? '结束' : '清除';
        periodBusy.current = true;
        try {
            const previousStart = kind === 'end' && effectiveRecords.some(r => r.module === 'period' && r.kind === 'start'
                && (r.date < date || (append && r.date === date)));
            const endNote = kind === 'end' && !previousStart ? '此前没有开始记录，仅保存结束日期。' : '';
            const ok = await requestConfirm({
                title: kind === 'clear' ? '清除当日生理期记录？' : '确认生理期日期',
                message: kind === 'clear' ? `清除 ${date} 的生理期开始和结束记录？`
                    : `${date} · ${!append && existing.length ? '将当天已有节点更正为' : '记录生理期'}${label}。${endNote}`,
                confirmText: kind === 'clear' ? '确认清除' : '确认保存',
                ...(kind === 'clear' ? { variant: 'danger' as const } : {}),
            });
            if (!ok) return;
            const replacement: LifeRecord | null = kind === 'clear' ? null : {
                id: newId('life'), module: 'period', kind, date, timestamp: Date.now(),
                payload: {}, recordedBy: 'user', reviewStatus: 'confirmed',
            };
            await DB.correctPeriodDay(date, existing.map(r => r.id), replacement, append);
            await readRecords();
            dirty();
            setPeriodBackfillDay(null);
            addToast(`已保存 ${date} 的更改`, 'success');
        } catch (error) {
            await readRecords();
            addToast(error instanceof Error ? error.message : '保存失败，请重试', 'error');
        } finally {
            periodBusy.current = false;
        }
    };

    // ─── 药盒 ───
    const [planName, setPlanName] = useState('');
    const [planTime, setPlanTime] = useState('08:00');
    const [planDosage, setPlanDosage] = useState('');
    const [planKind, setPlanKind] = useState<'longterm' | 'course'>('longterm');
    const [planInterval, setPlanInterval] = useState(1);
    const [planStart, setPlanStart] = useState(today);
    const [planEnd, setPlanEnd] = useState(today);
    const [planCarryForward, setPlanCarryForward] = useState(false);

    const previousToday = useRef(today);
    useEffect(() => {
        const previous = previousToday.current;
        previousToday.current = today;
        if (recordDate === previous && (tab === 'med' || tab === 'overview')) setRecordDate(today);
    }, [today, recordDate, tab]);

    const { entries: medEntries, otherRecords: otherMeds } = useMemo(
        () => buildMedSchedule(plans, records, recordDate, today), [plans, records, recordDate, today],
    );
    const duePlans = medEntries.filter(entry => entry.due);
    const planRows = useMemo(() => {
        const nextDates = new Map(medEntries.map(({ plan, nextDate }) => [plan.id, nextDate]));
        const longTerm = plans.filter(p => p.planKind !== 'course');
        const courses = plans.filter(p => p.planKind === 'course');
        return [...longTerm, ...courses].map(plan => ({ plan, next: nextDates.get(plan.id) }));
    }, [plans, medEntries]);

    const handleTogglePlanTaken = async (p: MedPlan, taken?: LifeRecord) => {
        if (taken) {
            await removeRecord(taken);
        } else {
            await addUserRecord('med', 'taken', { name: p.name, planId: p.id, time: p.time, dosage: p.dosage }, { date: recordDate });
            addToast(recordDate === today ? `已打卡：${p.name}` : `已补记：${fmtCN(recordDate)} ${p.name}`, 'success');
        }
    };

    const writeMedPlan = async (write: () => Promise<void>) => {
        try {
            await write();
            dirty();
            await readPlans();
            return true;
        } catch (error) {
            console.warn('[life-record] 药盒计划未能更新', error);
            addToast('药盒计划未能更新，请重新打开核对', 'error');
            return false;
        }
    };

    /** 只传改了的字段：列表和编辑表单能同时开着，整条写回会盖掉另一处刚改的内容。 */
    const updateMedPlan = (id: string, patch: Partial<Omit<MedPlan, 'id'>>) => writeMedPlan(() => DB.updateMedPlan(id, patch));

    const [editingPlan, setEditingPlan] = useState<Pick<MedPlan, 'id' | 'name'>>();
    const planForm = useRef<HTMLDivElement>(null);
    const loadPlan = (plan?: MedPlan) => {
        setEditingPlan(plan);
        setPlanName(plan?.name || '');
        setPlanTime(plan?.time || '08:00');
        setPlanDosage(plan?.dosage || '');
        setPlanKind(plan?.planKind || 'longterm');
        setPlanInterval(plan?.intervalDays || 1);
        setPlanStart(plan?.startDate || (plan ? getLocalDateKey(new Date(plan.createdAt)) : today));
        setPlanEnd(plan?.endDate || today);
        setPlanCarryForward(!!plan?.carryForward);
        if (plan) planForm.current?.scrollIntoView({ block: 'center' });
    };

    // 顺延在列表和编辑表单里各有一个勾选框，在列表里改了，正在编辑的这一项跟着变
    const changeCarryForward = (id: string, carryForward: boolean) => {
        if (editingPlan?.id === id) setPlanCarryForward(carryForward);
        return updateMedPlan(id, { carryForward });
    };

    const handleAddPlan = async () => {
        if (!planTime || !planStart || (planKind === 'course' && !planEnd)) { addToast('请补全计划日期和时间', 'error'); return; }
        if (!planName.trim()) { addToast('请先填写药名或保健品名', 'error'); return; }
        if (planKind === 'course' && planEnd < planStart) { addToast('疗程结束日期需不早于起始日期', 'error'); return; }
        const fields = {
            name: planName.trim(),
            time: planTime,
            dosage: planDosage.trim() || undefined,
            planKind,
            intervalDays: planInterval,
            carryForward: planCarryForward,
            startDate: planKind === 'course' || editingPlan ? planStart : today,
            endDate: planKind === 'course' ? planEnd : undefined,
        };
        const saved = await (editingPlan ? updateMedPlan(editingPlan.id, fields)
            : writeMedPlan(() => DB.saveMedPlan({ id: newId('med'), enabled: true, createdAt: Date.now(), ...fields })));
        if (!saved) return;
        loadPlan();
        addToast(editingPlan ? '已更新计划，历史打卡保留' : '已放入药盒，将按频率出现在待服清单', 'success');
    };

    // ─── 记账 ───
    const [txAmount, setTxAmount] = useState('');
    const [txType, setTxType] = useState<'expense' | 'income'>('expense');
    const [txNote, setTxNote] = useState('');
    const dayTxs = useMemo(() => txs.filter(t => t.dateStr === recordDate), [txs, recordDate]);
    const dayTotal = useMemo(() => ledgerTotals(dayTxs).expense, [dayTxs]);
    const dayIncome = useMemo(() => ledgerTotals(dayTxs).income, [dayTxs]);
    const monthTotal = useMemo(() => {
        const monthKey = recordDate.slice(0, 7);
        return ledgerTotals(txs.filter(t => (t.dateStr || '').startsWith(monthKey))).expense;
    }, [txs, recordDate]);

    const handleAddTx = async () => {
        if (!isRecordableLifeDate(recordDate)) return;
        const amount = parseLedgerAmount(txAmount);
        if (amount === null || !txNote.trim()) { addToast('请填写正数金额（最多两位小数）和备注', 'error'); return; }
        await DB.saveTransaction({
            id: newId('tx-life'),
            amount,
            type: txType,
            category: 'general',
            note: txNote.trim(),
            timestamp: Date.now(),
            dateStr: recordDate,
        });
        setTxAmount('');
        setTxNote('');
        trackDiaryEvent('记录生活条目', { module: 'expense' });
        await readTransactions();
        dirty();
        addToast(recordDate === today ? '已入账' : `已补记至 ${fmtCN(recordDate)}`, 'success');
    };

    // ─── 锻炼与跟练 ───
    const [exActivity, setExActivity] = useState('');
    const [exDuration, setExDuration] = useState('');
    const exerciseRecords = useMemo(() => effectiveRecords.filter(r => r.module === 'exercise'), [effectiveRecords]);
    const dayBandRecord = useMemo(
        () => exerciseRecords.find(r => r.kind === 'band_summary' && r.date === recordDate),
        [exerciseRecords, recordDate],
    );
    const weekSessions = useMemo(() => weeklyWorkoutCount(exerciseRecords, recordDate, today), [exerciseRecords, recordDate, today]);
    const dayExercises = exerciseRecords.filter(r => r.date === recordDate);
    const weekGoal = settings?.exerciseWeeklyGoal || 0;

    const plansForExercise = settings?.exercisePlans || [];
    const [editingExercise, setEditingExercise] = useState<string>();
    const [exerciseBusy, setExerciseBusy] = useState(false);
    const resetExercise = () => { setExActivity(''); setExDuration(''); setEditingExercise(undefined); };
    const exerciseForm = useRef<HTMLInputElement>(null);
    const saveExercisePlans = async (next: typeof plansForExercise, action: 'create' | 'update' | 'delete') => {
        if (exerciseBusy) return;
        setExerciseBusy(true);
        try {
            await saveSettings({ exercisePlans: next }, false);
            if (action !== 'delete' || (editingExercise && !next.some(p => p.id === editingExercise))) resetExercise();
            trackDiaryEvent('维护固定运动项目', { action, outcome: 'success' });
        } catch {
            trackDiaryEvent('维护固定运动项目', { action, outcome: 'write_failed' });
            addToast('项目保存失败，请重试', 'error');
        } finally { setExerciseBusy(false); }
    };
    const saveExercisePlan = () => {
        const activity = exActivity.trim(), duration = exDuration.trim() || undefined;
        if (!activity) { addToast('请填写运动项目名称', 'error'); return; }
        if (plansForExercise.some(p => p.id !== editingExercise && p.activity === activity && p.duration === duration)) {
            addToast('已有相同项目和时长', 'info'); return;
        }
        const plan = { id: editingExercise || newId('sport'), activity, duration };
        return saveExercisePlans(editingExercise ? plansForExercise.map(p => p.id === plan.id ? plan : p)
            : [...plansForExercise, plan], editingExercise ? 'update' : 'create');
    };
    const handleAddExercise = async (plan?: typeof plansForExercise[number]) => {
        if (exerciseBusy || !isRecordableLifeDate(recordDate)) return;
        const activity = plan?.activity ?? exActivity.trim();
        const duration = plan ? plan.duration : exDuration.trim();
        if (!activity) { addToast('请填写运动项目名称', 'error'); return; }
        const mode = plan ? 'plan' : 'manual';
        setExerciseBusy(true);
        try {
            await addUserRecord('exercise', 'session', { activity, ...(duration ? { duration } : {}) }, { date: recordDate });
            if (!plan) resetExercise();
            trackDiaryEvent('运动打卡结果', { mode, outcome: 'success' });
            addToast(`${recordDateLabel}已记 · 本周 ${weekSessions + 1}${weekGoal ? '/' + weekGoal : ''} 次`, 'success');
        } catch {
            trackDiaryEvent('运动打卡结果', { mode, outcome: 'write_failed' });
            addToast('打卡失败，请重试', 'error');
        } finally { setExerciseBusy(false); }
    };

    const handleSaveRoutine = async (routine: WorkoutRoutine) => {
        await DB.saveWorkoutRoutine(routine);
        trackDiaryEvent('保存跟练动作单', {
            mode: routine.moves.some(m => getMoveThumbs(m).length > 0) ? 'with_thumb' : 'text_only',
        });
        await readRoutines();
    };

    const handleDeleteRoutine = async (routine: WorkoutRoutine) => {
        const ok = await requestConfirm({
            title: '删除跟练动作单？',
            message: `确定删除「${routine.title}」吗？以往已完成的锻炼打卡会保留。`,
            confirmText: '删除',
            variant: 'danger',
        });
        if (!ok) return;
        await DB.deleteWorkoutRoutine(routine.id);
        for (const mv of routine.moves) {
            for (const ref of getMoveThumbs(mv)) {
                await deleteBlobRefIfUnreferenced(ref).catch(() => {});
            }
        }
        await readRoutines();
        addToast('已删除跟练动作单', 'success');
    };

    const handleCompleteRoutineWorkout = async (routine: WorkoutRoutine, elapsedMinutes: number) => {
        if (!isRecordableLifeDate(recordDate)) return;
        await DB.saveWorkoutRoutine({ ...routine, lastCompletedAt: Date.now(), updatedAt: Date.now() });
        await addUserRecord('exercise', 'session', {
            activity: routine.title,
            duration: `${elapsedMinutes}分钟`,
            routineId: routine.id,
        }, { date: recordDate });
        await readRoutines();
        trackDiaryEvent('完成原地跟练');
        setPlayingRoutine(null);
        addToast(`已完成跟练「${routine.title}」 ✓`, 'success');
    };

    // ─── 手环截图导入落库 ───
    const handleConfirmBandImport = async (summary: ParsedBandSummary, countsAsWorkout: boolean) => {
        const targetDate = summary.date;
        if (!isRecordableLifeDate(targetDate)) throw new Error('请选择今天或更早的记录日期');
        const entries: LifeRecord[] = [];
        const collect = (module: LifeRecordModule, kind: string, payload: LifeRecord['payload']) => entries.push({
            id: newId('life'), module, kind, date: targetDate, timestamp: Date.now(), payload,
            recordedBy: 'user', reviewStatus: 'confirmed',
        });
        if (summary.steps || summary.activeKcal || summary.exerciseMinutes) {
            collect('exercise', summary.activityName ? 'session' : 'band_summary', {
                countsAsWorkout,
                activity: summary.activityName || `${summary.sourceApp || '手环'}活动汇总`,
                ...(summary.steps ? { steps: summary.steps } : {}),
                ...(summary.activeKcal ? { activeKcal: summary.activeKcal } : {}),
                ...(summary.exerciseMinutes ? { duration: `${summary.exerciseMinutes}分钟` } : {}),
            });
        }
        if (summary.sleepDurationMin || (summary.sleepAt && summary.wakeAt)) {
            collect('sleep', 'band_sleep', {
                ...(summary.sleepDurationMin ? { durationMin: summary.sleepDurationMin } : {}),
                ...(summary.sleepAt ? { sleepAt: summary.sleepAt } : {}),
                ...(summary.wakeAt ? { wakeAt: summary.wakeAt } : {}),
                note: `${summary.sourceApp || '手环'}同步`,
                source: 'band',
            });
        }
        if (!entries.length) throw new Error('请至少填写一项运动或睡眠数据');
        await DB.saveLifeRecords(entries);
        setRecords(current => [...entries, ...current]);
        dirty();
        trackDiaryEvent('导入手环健康截图');
        setRecordDate(targetDate);
        addToast(`已将手环数据记入 ${fmtCN(targetDate)}`, 'success');
    };

    if (!loaded) {
        return (
            <div className="py-16 text-center text-xs" style={{ color: 'var(--lf-muted)' }}>
                {loadFailed ? <button type="button" onClick={loadDiary}>生活记录读取失败 · 点击重试</button> : '✦ 正在翻开手账页… ✦'}
            </div>
        );
    }

    const waterGoal = settings?.waterDailyGoalMl || 1600;
    const dayWaterTotal = dayWater.reduce((s, r) => s + (Number(r.payload?.amountMl) || 0), 0);
    const waterPct = Math.min(100, Math.round((dayWaterTotal / waterGoal) * 100));
    const visibleDietMetrics = normalizeVisibleDietMetrics(settings?.dietVisibleMetrics);

    const activeCustomTracker = tab.startsWith('custom:')
        ? customTrackers.find(t => t.id === tab.slice('custom:'.length)) || null
        : null;

    type HeroModuleKey = 'todo' | 'water' | 'diet' | 'exercise' | 'sleep';
    const heroCandidates = (
        [
            ['todo', '待办'],
            ['water', '饮水'],
            ['diet', '三餐'],
            ['exercise', '跟练'],
            ['sleep', '睡眠'],
        ] as Array<[HeroModuleKey, string]>
    ).filter(([k]) => !hiddenModules.includes(k));

    const preferredHero = settings?.overviewHeroModule || 'todo';
    const effectiveHero: HeroModuleKey | null = heroCandidates.some(([k]) => k === preferredHero)
        ? preferredHero
        : (heroCandidates[0]?.[0] || null);
    const effectiveHeroLabel = heroCandidates.find(([k]) => k === effectiveHero)?.[1] || '待办';

    const renderHeroSwitcherBtn = () =>
        heroCandidates.length > 1 ? (
            <button
                type="button"
                onClick={() => setShowHeroPicker(v => !v)}
                className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] px-2.5 py-0.5 rounded-full text-xs font-semibold lf-btn-brass"
                title="自选首页置顶主卡"
            >
                置顶 · {effectiveHeroLabel} ▾
            </button>
        ) : null;

    const renderHeroPickerRow = () =>
        showHeroPicker && heroCandidates.length > 1 ? (
            <div
                className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-xs"
                style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}
            >
                <span style={{ color: 'var(--lf-muted)' }}>置顶主卡：</span>
                <div className="flex flex-wrap gap-1">
                    {heroCandidates.map(([k, lbl]) => (
                        <button
                            key={k}
                            type="button"
                            onClick={() => {
                                setShowHeroPicker(false);
                                void saveSettings({ overviewHeroModule: k }, false);
                            }}
                            className={`relative before:absolute before:-inset-y-2 before:-inset-x-0.5 before:content-[''] px-2.5 py-0.5 text-xs ${effectiveHero === k ? 'lf-btn-primary' : 'lf-btn-brass bg-white'}`}
                        >
                            {lbl}
                        </button>
                    ))}
                </div>
            </div>
        ) : null;

    const renderCeremonialTodoCard = (asHero: boolean) => (
        <div className={asHero ? 'lf-hero-note space-y-2.5' : 'lf-fan-card space-y-2.5'}>
            {asHero && <span aria-hidden className="lf-washi-tape" />}

            <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <FourPointStar size={8} color="var(--lf-brass)" />
                    <span className="text-[13.5px] font-bold whitespace-nowrap" style={{ color: 'var(--lf-ink)' }}>
                        {recordDateLabel}待办
                    </span>
                    <span
                        className="text-[11px] px-2 py-0.5 rounded-full font-semibold tabular-nums whitespace-nowrap"
                        style={{ background: 'var(--lf-chip-bg)', color: 'var(--lf-crimson)' }}
                    >
                        {dayOpenTodoCount > 0 ? `${dayOpenTodoCount} 项待办` : (dayAllTodos.length > 0 ? '全部达成 ✓' : '轻手账')}
                    </span>
                    {asHero && !hiddenModules.includes('period') && periodStatus.inPeriod && (
                        <button
                            type="button"
                            onClick={() => setTab('period')}
                            className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] px-2 py-0.5 rounded-full text-xs font-semibold whitespace-nowrap"
                            style={{ background: '#fff1f5', color: '#a34d68', border: '1px solid #f2c2d0' }}
                        >
                            经期 D{periodStatus.dayN}
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    {asHero && renderHeroSwitcherBtn()}
                    <button
                        type="button"
                        aria-label="新建待办"
                        onClick={openQuickTodoModal}
                        className="w-7 h-7 rounded-full flex items-center justify-center lf-btn-primary active:scale-90 transition-transform"
                        title="新建待办事项"
                    >
                        {LifeIcons.plus ? LifeIcons.plus('currentColor') : '+'}
                    </button>
                </div>
            </div>

            {asHero && renderHeroPickerRow()}

            {/* 仪式感编号横线手账清单 */}
            <div
                className="rounded-2xl px-3 py-1.5"
                style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}
            >
                {dayAllTodos.length > 0 ? (
                    dayAllTodos.slice(0, 5).map((task, idx) => (
                        <div
                            key={task.id}
                            className="flex items-center gap-2.5 py-2 border-b border-dashed last:border-0"
                            style={{ borderColor: 'var(--lf-rule-strong)' }}
                        >
                            <span
                                className="text-[11px] font-bold tabular-nums w-5 shrink-0"
                                style={{ color: task.isCompleted ? 'var(--lf-faint)' : 'var(--lf-rose)' }}
                            >
                                {String(idx + 1).padStart(2, '0')}.
                            </span>
                            <button
                                type="button"
                                disabled={futureDay}
                                onClick={() => void handleToggleTodoItem(task)}
                                className="relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] flex items-center gap-2.5 flex-1 min-w-0 text-left group"
                            >
                                <span
                                    className="w-4 h-4 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0"
                                    style={task.isCompleted ? {
                                        background: 'var(--lf-chip-active-bg)',
                                        color: '#ffffff',
                                    } : {
                                        background: '#ffffff',
                                        border: '1.5px solid var(--lf-rule-strong)',
                                        color: 'transparent',
                                    }}
                                >
                                    ✓
                                </span>
                                <span
                                    className={`text-[13px] truncate ${task.isCompleted ? 'line-through' : 'font-semibold'}`}
                                    style={{ color: task.isCompleted ? 'var(--lf-faint)' : 'var(--lf-ink)' }}
                                >
                                    {task.title}
                                </span>
                            </button>
                            {task.timeSlot && (
                                <span
                                    className="text-[11px] px-1.5 py-0.5 rounded-full shrink-0"
                                    style={{ background: '#ffffff', color: 'var(--lf-muted)', border: '1px solid var(--lf-rule)' }}
                                >
                                    {task.timeSlot}
                                </span>
                            )}
                        </div>
                    ))
                ) : (
                    <button
                        type="button"
                        onClick={openQuickTodoModal}
                        className="w-full py-2.5 text-left"
                    >
                        <div
                            className="flex items-center gap-2 pb-2 border-b border-dashed text-xs"
                            style={{ borderColor: 'var(--lf-rule-strong)', color: 'var(--lf-muted)' }}
                        >
                            <span className="text-[11px] font-bold tabular-nums" style={{ color: 'var(--lf-rose)' }}>01.</span>
                            <span>{recordDateLabel}还没有排期，轻点「＋ 记待办」添一件小目标吧</span>
                        </div>
                    </button>
                )}
            </div>

            <div className="flex items-center justify-between pt-0.5 px-0.5">
                <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>
                    {dayAllTodos.length > 5 ? `还有 ${dayAllTodos.length - 5} 项待办收在分册内` : '轻点圆圈即可勾选完成'}
                </span>
                <button
                    type="button"
                    onClick={() => setTab('todo')}
                    className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs font-semibold"
                    style={{ color: 'var(--lf-crimson)' }}
                >
                    区间排期与闹钟 ›
                </button>
            </div>
        </div>
    );

    return (
        <div className="space-y-3.5">
            {/* Layer 0：悬浮串联圆泡周历（点「月历 ▾」展开整月） */}
            <UnifiedLifeCalendar
                selectedDate={recordDate}
                today={today}
                onSelectDate={setRecordDate}
                records={records}
                tasks={tasks}
                txs={txs}
                settings={settings}
                hiddenModules={hiddenModules}
                activeCharacterCount={activeCharCount}
                onPeriodDayTap={setPeriodBackfillDay}
            />

            {/* Layer 1：半透柔光活页纸面 + 顶部便签栏（末位带「＋」直建自定义便签） */}
            <div>
                <div
                    {...binderDragProps}
                    role="tablist"
                    aria-label="生活记录分册"
                    className="lf-drag-strip flex items-end gap-1.5 px-2 pt-1"
                >
                    <DieCutBinderTab
                        label="今日"
                        icon={LifeIcons.overview('currentColor')}
                        active={tab === 'overview'}
                        onSelect={() => setTab('overview')}
                    />
                    {visibleModules.map(m => (
                        <DieCutBinderTab
                            key={m}
                            label={MODULE_META[m].cn}
                            icon={MODULE_META[m].icon('currentColor')}
                            active={tab === m}
                            onSelect={() => {
                                if (m !== 'todo') setShortcutTodo(false);
                                setTab(m);
                            }}
                            onLongPress={() => setHideCandidate(m)}
                        />
                    ))}
                    {customTrackers.map(ct => (
                        <DieCutBinderTab
                            key={ct.id}
                            label={ct.name}
                            icon={LifeIcons.custom('currentColor')}
                            active={tab === `custom:${ct.id}`}
                            onSelect={() => setTab(`custom:${ct.id}`)}
                            onLongPress={() => void handleDeleteCustomTrackerDef(ct)}
                        />
                    ))}
                    <button
                        type="button"
                        aria-label="新建自定义便签"
                        onClick={() => setShowAddCustomModal(true)}
                        className="lf-binder-tab lf-binder-tab-add select-none touch-manipulation"
                        title="添加自定义便签页"
                    >
                        {LifeIcons.plus ? LifeIcons.plus('currentColor') : '+'}
                    </button>
                </div>

                {/* 柔雾活页纸面（承载浮起的纯白手贴卡片，形成鲜明的前后景深） */}
                <div
                    className="rounded-b-[24px] rounded-tr-[24px] rounded-tl-[16px] p-3.5 space-y-3.5"
                    style={{
                        background: 'var(--lf-sheet)',
                        border: '1px solid rgba(255, 255, 255, 0.85)',
                        boxShadow: 'var(--lf-sheet-shadow)',
                    }}
                >
                    {/* 非今日查阅/补记条 */}
                    {recordDate !== today && (
                        <div className="lf-luggage-tag flex items-center justify-between gap-2 text-xs">
                            <span className="lf-luggage-grommet" />
                            <span style={{ color: 'var(--lf-ink)' }}>
                                {recordDate < today
                                    ? `正在查阅 / 补记 ${fmtCN(recordDate)} 的记录`
                                    : `正在查看 ${fmtCN(recordDate)} 的排期`}
                            </span>
                            <button
                                type="button"
                                onClick={() => setRecordDate(today)}
                                className="px-3 py-1 text-xs font-bold lf-btn-primary shrink-0"
                            >
                                回今天
                            </button>
                        </div>
                    )}

                    {futureDay && tab !== 'todo' ? (
                        <div className="space-y-3">
                            {tab === 'overview' && !hiddenModules.includes('todo') && renderCeremonialTodoCard(false)}
                            {tab === 'med' && duePlans.map(({ plan }) => <div key={plan.id}>{plan.time} · {plan.name}</div>)}
                            <button type="button" disabled className="w-full rounded-xl py-3 text-xs lf-btn-brass opacity-60">待记录 · 当天可填写</button>
                        </div>
                    ) : <>
                    {/* ═════════ 分册 0：今日（默认置顶仪式感待办手账，支持用户自选任意置顶主卡，药盒/待办/账本各自独立） ═════════ */}
                    {tab === 'overview' && (
                        <div className="space-y-3.5">
                            {/* ─── 1. 用户自选置顶主卡（默认：仪式感编号横线待办） ─── */}
                            {effectiveHero === 'todo' && !hiddenModules.includes('todo') && renderCeremonialTodoCard(true)}

                            {effectiveHero === 'water' && !hiddenModules.includes('water') && (
                                <div className="lf-hero-note space-y-3">
                                    <span aria-hidden className="lf-washi-tape" />
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[13.5px] font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                            {LifeIcons.water('var(--lf-crimson)')}
                                            <span>{recordDateLabel}元气补水</span>
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                            {!hiddenModules.includes('period') && periodStatus.inPeriod && (
                                                <button
                                                    type="button"
                                                    onClick={() => setTab('period')}
                                                    className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] px-2 py-0.5 rounded-full text-xs font-semibold"
                                                    style={{ background: '#fff1f5', color: '#a34d68', border: '1px solid #f2c2d0' }}
                                                >
                                                    经期 D{periodStatus.dayN}
                                                </button>
                                            )}
                                            {renderHeroSwitcherBtn()}
                                        </div>
                                    </div>
                                    {renderHeroPickerRow()}
                                    <div className="flex items-end justify-between gap-3">
                                        <button type="button" onClick={() => setTab('water')} className="text-left">
                                            <div className="flex items-baseline gap-1.5">
                                                <span className="text-[30px] font-extrabold leading-none tabular-nums" style={{ color: 'var(--lf-ink)' }}>
                                                    {dayWaterTotal}
                                                </span>
                                                <span className="text-xs font-medium tabular-nums" style={{ color: 'var(--lf-muted)' }}>
                                                    / {waterGoal} ml
                                                </span>
                                            </div>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                await addUserRecord('water', 'drink', { amountMl: 200, drinkType: '温水' }, { date: recordDate });
                                                addToast('+200ml 饮水已打卡', 'success');
                                            }}
                                            className="px-4 py-2 text-xs font-bold lf-btn-primary"
                                        >
                                            +200ml 喝一杯
                                        </button>
                                    </div>
                                    <div className="lf-harlequin-track">
                                        <div className="lf-harlequin-fill" style={{ width: `${waterPct}%` }} />
                                    </div>
                                </div>
                            )}

                            {effectiveHero === 'diet' && !hiddenModules.includes('diet') && (
                                <div className="lf-hero-note space-y-3">
                                    <span aria-hidden className="lf-washi-tape" />
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[13.5px] font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                            {LifeIcons.diet('var(--lf-crimson)')}
                                            <span>{recordDateLabel}三餐风味</span>
                                        </span>
                                        {renderHeroSwitcherBtn()}
                                    </div>
                                    {renderHeroPickerRow()}
                                    <div className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                                        {dayDiet.length > 0
                                            ? dayDiet.map(r => r.payload?.text).filter(Boolean).join(' · ')
                                            : '支持拍照 AI 直记、扫商品条码与常见食物速查'}
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs tabular-nums font-semibold" style={{ color: 'var(--lf-sage)' }}>
                                            {visibleDietMetrics.length > 0 && dayDiet.length > 0
                                                ? visibleDietMetrics.slice(0, 3).map(k => {
                                                    const def = DIET_METRIC_DEFS.find(d => d.key === k)!;
                                                    const sum = Math.round(dayDiet.reduce((s, r) => s + (Number(r.payload?.metrics?.[k]) || 0), 0));
                                                    return `${def.shortLabel} ${sum}${def.unit}`;
                                                }).join(' · ')
                                                : `已记 ${dayDiet.length} 餐`}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setTab('diet')}
                                            className="px-4 py-2 text-xs font-bold lf-btn-primary"
                                        >
                                            拍餐食 / 扫码 ›
                                        </button>
                                    </div>
                                </div>
                            )}

                            {effectiveHero === 'exercise' && !hiddenModules.includes('exercise') && (
                                <div className="lf-hero-note space-y-3">
                                    <span aria-hidden className="lf-washi-tape" />
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[13.5px] font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                            {LifeIcons.exercise('var(--lf-crimson)')}
                                            <span>跟练与运动</span>
                                        </span>
                                        {renderHeroSwitcherBtn()}
                                    </div>
                                    {renderHeroPickerRow()}
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="text-sm font-bold truncate" style={{ color: 'var(--lf-ink)' }}>
                                                {routines[0] ? routines[0].title : '逐动作配图跟练本'}
                                            </div>
                                            <div className="text-xs mt-0.5" style={{ color: 'var(--lf-muted)' }}>
                                                本周已练 {weekSessions}{weekGoal ? ` / ${weekGoal}` : ''} 次
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => (routines[0] ? setPlayingRoutine(routines[0]) : setTab('exercise'))}
                                            className="px-4 py-2 text-xs font-bold lf-btn-primary shrink-0"
                                        >
                                            {routines[0] ? '原地开练 ›' : '新建动作单 ›'}
                                        </button>
                                    </div>
                                </div>
                            )}

                            {effectiveHero === 'sleep' && !hiddenModules.includes('sleep') && (
                                <div className="lf-hero-note space-y-3">
                                    <span aria-hidden className="lf-washi-tape" />
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[13.5px] font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                            {LifeIcons.sleep('var(--lf-crimson)')}
                                            <span>睡眠与早睡约定</span>
                                        </span>
                                        {renderHeroSwitcherBtn()}
                                    </div>
                                    {renderHeroPickerRow()}
                                    <div className="flex items-center justify-between gap-3">
                                        <div>
                                            <div className="text-base font-bold" style={{ color: 'var(--lf-ink)' }}>
                                                {daySleep.length > 0
                                                    ? (daySleep[0].payload?.durationMin
                                                        ? `${Math.floor(daySleep[0].payload.durationMin / 60)}小时${daySleep[0].payload.durationMin % 60 ? `${daySleep[0].payload.durationMin % 60}分` : ''}`
                                                        : (daySleep[0].payload?.note || '已签晚安 ✓'))
                                                    : `目标入睡 ${settings?.sleepTargetBedtime || '23:30'}`}
                                            </div>
                                            <div className="text-xs mt-0.5" style={{ color: 'var(--lf-muted)' }}>温柔收尾，规律作息</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setTab('sleep')}
                                            className="px-4 py-2 text-xs font-bold lf-btn-primary shrink-0"
                                        >
                                            晚安 / 补记 ›
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* ─── 2. 若置顶切到了其他项，待办仍作为独立仪式感横格卡展示，绝不塞进药盒 ─── */}
                            {effectiveHero !== 'todo' && !hiddenModules.includes('todo') && renderCeremonialTodoCard(false)}

                            {/* ─── 3. 独立的待服药盒贴片（仅在有待服药时独立显示） ─── */}
                            {!hiddenModules.includes('med') && duePlans.length > 0 && (
                                <OrnateFanCard className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-crimson)' }}>
                                            {LifeIcons.med('currentColor')}
                                            <span>{recordDateLabel}待服药盒</span>
                                        </span>
                                        <button type="button" onClick={() => setTab('med')} className="text-xs relative before:absolute before:-inset-y-2.5 before:-left-3 before:right-0 before:content-['']" style={{ color: 'var(--lf-muted)' }}>
                                            管理 ›
                                        </button>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {duePlans.map(({ plan: p, taken, carried }) => {
                                            return (
                                                <button
                                                    key={p.id}
                                                    type="button"
                                                    onClick={() => void handleTogglePlanTaken(p, taken)}
                                                    className={`px-3 py-1 text-xs ${taken ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                                >
                                                    {taken ? '✓ ' : '○ '}{taken?.payload.time || p.time} {taken?.payload.name || p.name}{carried ? ' · 顺延待核对' : ''}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </OrnateFanCard>
                            )}

                            {/* ─── 4. 清爽横版手账票券（自动跳过已升为置顶主卡的那一项，不重复堆叠） ─── */}
                            {effectiveHero !== 'water' && !hiddenModules.includes('water') && (
                                <div className="lf-vow-card flex items-center justify-between gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setTab('water')}
                                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                                    >
                                        <span
                                            className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                                            style={{ background: 'var(--lf-chip-bg)', color: 'var(--lf-crimson)' }}
                                        >
                                            {LifeIcons.water('currentColor')}
                                        </span>
                                        <span className="min-w-0 flex-1 space-y-1">
                                            <span className="flex items-center justify-between gap-2">
                                                <strong className="text-[13px] font-bold" style={{ color: 'var(--lf-ink)' }}>
                                                    {recordDateLabel}饮水
                                                </strong>
                                                <small className="text-xs font-bold tabular-nums" style={{ color: 'var(--lf-crimson)' }}>
                                                    {dayWaterTotal} <span className="font-normal" style={{ color: 'var(--lf-muted)' }}>/ {waterGoal}ml</span>
                                                </small>
                                            </span>
                                            <div className="lf-harlequin-track !h-2">
                                                <div className="lf-harlequin-fill" style={{ width: `${waterPct}%` }} />
                                            </div>
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={async () => {
                                            await addUserRecord('water', 'drink', { amountMl: 200, drinkType: '温水' }, { date: recordDate });
                                            addToast('+200ml 饮水已打卡', 'success');
                                        }}
                                        className="shrink-0 px-3 py-2 text-xs lf-btn-primary"
                                    >
                                        +200ml
                                    </button>
                                </div>
                            )}

                            {effectiveHero !== 'diet' && !hiddenModules.includes('diet') && (
                                <div className="lf-vow-card flex items-center justify-between gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setTab('diet')}
                                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                                    >
                                        <span
                                            className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                                            style={{ background: 'var(--lf-chip-bg)', color: 'var(--lf-crimson)' }}
                                        >
                                            {LifeIcons.diet('currentColor')}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center gap-1.5">
                                                <strong className="text-[13px] font-bold" style={{ color: 'var(--lf-ink)' }}>
                                                    {recordDateLabel}三餐
                                                </strong>
                                                {dayDiet.length > 0 && (
                                                    <small className="text-[11px] px-2 py-0.5 rounded-full font-semibold" style={{ background: 'var(--lf-chip-bg)', color: 'var(--lf-crimson)' }}>
                                                        已记 {dayDiet.length} 餐
                                                    </small>
                                                )}
                                            </span>
                                            <span className="block text-xs truncate mt-0.5" style={{ color: 'var(--lf-muted)' }}>
                                                {dayDiet.length > 0
                                                    ? dayDiet[0].payload?.text
                                                    : '拍照直记 · 扫条码 · 常见食物库'}
                                            </span>
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTab('diet')}
                                        className="shrink-0 px-3.5 py-2 text-xs lf-btn-brass bg-white"
                                    >
                                        记餐食 ›
                                    </button>
                                </div>
                            )}

                            {effectiveHero !== 'exercise' && !hiddenModules.includes('exercise') && (
                                <div className="lf-vow-card flex items-center justify-between gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setTab('exercise')}
                                        className="flex items-center gap-3 min-w-0 flex-1 text-left"
                                    >
                                        <span
                                            className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                                            style={{ background: 'var(--lf-chip-bg)', color: 'var(--lf-crimson)' }}
                                        >
                                            {LifeIcons.exercise('currentColor')}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                            <span className="flex items-center gap-1.5">
                                                <strong className="text-[13px] font-bold" style={{ color: 'var(--lf-ink)' }}>
                                                    跟练与运动
                                                </strong>
                                                <small className="text-[11px] tabular-nums" style={{ color: 'var(--lf-muted)' }}>
                                                    本周 {weekSessions}{weekGoal ? `/${weekGoal}` : ''} 次
                                                </small>
                                            </span>
                                            <span className="block text-xs truncate mt-0.5" style={{ color: 'var(--lf-muted)' }}>
                                                {routines[0]
                                                    ? routines[0].title
                                                    : (dayBandRecord?.payload?.steps ? `今日 ${dayBandRecord.payload.steps} 步` : '逐动作配图编排，免开视频跟练')}
                                            </span>
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => (routines[0] ? setPlayingRoutine(routines[0]) : setTab('exercise'))}
                                        className="shrink-0 px-3.5 py-2 text-xs lf-btn-brass bg-white"
                                    >
                                        {routines[0] ? '开练 ›' : '去编排 ›'}
                                    </button>
                                </div>
                            )}

                            {/* 没连接时不占「今日」的位置，入口在锻炼和睡眠分册 */}
                            {appleHealth.connected && !(hiddenModules.includes('exercise') && hiddenModules.includes('sleep')) && (
                                <AppleHealthCard health={appleHealth} dateLabel={recordDateLabel}
                                    show={{ sleep: !hiddenModules.includes('sleep'), activity: !hiddenModules.includes('exercise') }} />
                            )}

                            {/* 若用户通过「＋」自建了便签页，独立展示一行快捷入口 */}
                            {customTrackers.length > 0 && (
                                <OrnateFanCard className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold" style={{ color: 'var(--lf-crimson)' }}>
                                            我的自定义便签
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setShowAddCustomModal(true)}
                                            className="relative before:absolute before:-inset-y-2.5 before:-left-3 before:right-0 before:content-[''] text-xs font-semibold"
                                            style={{ color: 'var(--lf-muted)' }}
                                        >
                                            + 添加
                                        </button>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {customTrackers.map(ct => {
                                            const hit = dayCustom.find(r => r.payload?.trackerId === ct.id || r.payload?.name === ct.name);
                                            return (
                                                <button
                                                    key={ct.id}
                                                    type="button"
                                                    onClick={() => setTab(`custom:${ct.id}`)}
                                                    className={`px-3 py-1.5 text-xs ${hit ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                                >
                                                    {ct.name}
                                                    {hit ? ` · ${hit.payload?.value ?? '✓'}${ct.unit || ''}` : ' ›'}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </OrnateFanCard>
                            )}

                            {/* ─── 5. 底部轻便签条（睡眠与账本各自清爽收尾） ─── */}
                            {(effectiveHero !== 'sleep' && !hiddenModules.includes('sleep')) || !hiddenModules.includes('expense') ? (
                                <div className="lf-luggage-tag flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="lf-luggage-grommet" />
                                    {effectiveHero !== 'sleep' && !hiddenModules.includes('sleep') && (
                                        <button
                                            type="button"
                                            onClick={() => setTab('sleep')}
                                            className="font-medium text-left"
                                            style={{ color: 'var(--lf-ink)' }}
                                        >
                                            <strong style={{ color: 'var(--lf-crimson)' }}>夜休：</strong>
                                            {daySleep.length > 0
                                                ? (daySleep[0].payload?.durationMin
                                                    ? `${Math.floor(daySleep[0].payload.durationMin / 60)}h`
                                                    : '已签晚安 ✓')
                                                : `晚安约定 ${settings?.sleepTargetBedtime || '23:30'} ›`}
                                        </button>
                                    )}
                                    {!hiddenModules.includes('expense') && (
                                        <button
                                            type="button"
                                            onClick={() => setTab('expense')}
                                            className="tabular-nums font-medium text-right ml-auto"
                                            style={{ color: 'var(--lf-ink)' }}
                                        >
                                            <strong style={{ color: 'var(--lf-crimson)' }}>账本：</strong>
                                            支出 {currency}{formatMoney(dayTotal)} ›
                                        </button>
                                    )}
                                </div>
                            ) : null}
                        </div>
                    )}

                    {/* ═════════ 分册 1：饮食 ═════════ */}
                    {tab === 'diet' && visibleModules.includes('diet') && (
                        <DietModuleCard
                            dateLabel={recordDateLabel}
                            records={dayDiet}
                            settings={settings}
                            apiConfig={apiConfig}
                            onSaveSettings={saveSettings}
                            onAddMeal={async (payload, photoRef) => {
                                await addUserRecord('diet', 'meal', payload, {
                                    date: recordDate,
                                    ...(photoRef ? { photoRef } : {}),
                                });
                            }}
                            onEditRecord={setEditing}
                            onDeleteRecord={removeRecord}
                            addToast={addToast}
                        />
                    )}

                    {/* ═════════ 分册 2：锻炼与图文跟练动作本 ═════════ */}
                    {tab === 'exercise' && visibleModules.includes('exercise') && (
                        <div className="space-y-3.5">
                            {IS_IOS_PACKAGE && <AppleHealthCard health={appleHealth} dateLabel={recordDateLabel} show={{ activity: true }} />}

                            <WorkoutRoutineStudio
                                routines={routines}
                                apiConfig={apiConfig}
                                onSaveRoutine={handleSaveRoutine}
                                onDeleteRoutine={handleDeleteRoutine}
                                onStartRoutine={r => setPlayingRoutine(r)}
                                addToast={addToast}
                            />

                            <OrnateFanCard className="space-y-3">
                                <OrnateSectionTitle title={`${recordDateLabel}运动打卡`} rightSlot={
                                    <strong aria-live="polite" className="text-sm tabular-nums" style={{ color: 'var(--lf-crimson)' }}>
                                        本周 {weekSessions}{weekGoal ? '/' + weekGoal : ''} 次
                                    </strong>
                                } />
                                {weekGoal > 0 && <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--lf-rule-soft)' }}>
                                    <div className="h-full rounded-full" style={{ width: Math.min(100, weekSessions / weekGoal * 100) + '%', background: 'var(--lf-crimson)' }} />
                                </div>}
                                {plansForExercise.map(plan => (
                                    <div key={plan.id} className="flex items-center gap-2 text-xs border-b pb-2" style={{ borderColor: 'var(--lf-rule-soft)' }}>
                                        <div className="flex-1 min-w-0 break-words" style={{ color: 'var(--lf-ink)' }}>
                                            <strong>{plan.activity}</strong>
                                            {plan.duration && <div style={{ color: 'var(--lf-muted)' }}>{plan.duration}</div>}
                                        </div>
                                        <button type="button" disabled={exerciseBusy} className="py-2" style={{ color: 'var(--lf-crimson)' }}
                                            onClick={() => {
                                                setEditingExercise(plan.id); setExActivity(plan.activity); setExDuration(plan.duration || '');
                                                exerciseForm.current?.focus();
                                            }}>编辑</button>
                                        <button type="button" disabled={exerciseBusy} className="relative px-1 before:absolute before:-inset-y-1 before:-inset-x-1 before:content-[''] py-2" style={{ color: 'var(--lf-muted)' }}
                                            onClick={async () => {
                                                if (await requestConfirm({ title: '移除固定项目？', message: `移除「${plan.activity}」后，历史打卡仍会保留。`, confirmText: '移除', variant: 'danger' })) {
                                                    await saveExercisePlans(plansForExercise.filter(p => p.id !== plan.id), 'delete');
                                                }
                                            }}>移除</button>
                                        <button type="button" disabled={exerciseBusy} className="lf-btn-primary px-3 py-2" aria-label={`打卡 ${plan.activity} ${plan.duration || ''}`}
                                            onClick={() => handleAddExercise(plan)}>打卡</button>
                                    </div>
                                ))}
                                <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                                    {editingExercise ? '编辑固定项目，不更改过去的打卡' : '零散运动直接打卡，常练项目可存为固定项目。'}
                                </div>
                                <div className="flex items-end gap-2">
                                    <input
                                        ref={exerciseForm} aria-label="运动项目"
                                        value={exActivity}
                                        onChange={e => setExActivity(e.target.value)}
                                        placeholder="项目（如慢跑）"
                                        className="lf-ruled-input flex-1 min-w-0"
                                    />
                                    <input
                                        value={exDuration}
                                        onChange={e => setExDuration(e.target.value)}
                                        placeholder="时长"
                                        className="lf-ruled-input w-16 text-center"
                                    />
                                    <button
                                        type="button"
                                        disabled={exerciseBusy}
                                        onClick={() => editingExercise ? resetExercise() : handleAddExercise()}
                                        className="shrink-0 px-4 py-1.5 text-xs font-bold lf-btn-primary"
                                    >
                                        {editingExercise ? '取消' : '打卡'}
                                    </button>
                                </div>
                                <button type="button" className="lf-btn-brass text-xs w-full py-2" disabled={exerciseBusy} onClick={saveExercisePlan}>
                                    {editingExercise ? '保存项目' : '＋ 存为固定项目'}
                                </button>

                                <div className="lf-luggage-tag flex items-center justify-between gap-2">
                                    <span className="lf-luggage-grommet" />
                                    <span className="text-xs flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                        {LifeIcons.watch('var(--lf-crimson)')}
                                        <span>
                                            {dayBandRecord?.payload && (dayBandRecord.payload.steps || dayBandRecord.payload.activeKcal || dayBandRecord.payload.duration)
                                                ? [
                                                    dayBandRecord.payload.duration,
                                                    dayBandRecord.payload.steps ? `${dayBandRecord.payload.steps} 步` : '',
                                                    dayBandRecord.payload.activeKcal ? `${dayBandRecord.payload.activeKcal} kcal` : '',
                                                ].filter(Boolean).join(' · ')
                                                : '有运动手环或圆环截图？'}
                                        </span>
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setShowBandSheet(true)}
                                        className="shrink-0 text-xs font-bold px-2.5 py-1 lf-btn-brass"
                                    >
                                        识图导入 ›
                                    </button>
                                </div>

                                {dayExercises.length > 0 && (
                                    <div className="space-y-1 pt-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                                        {dayExercises.map(r => (
                                            <div
                                                key={r.id}
                                                className="flex items-center gap-2 py-1.5 text-xs border-b border-dashed last:border-0"
                                                style={{ borderColor: 'var(--lf-rule-soft)' }}
                                            >
                                                <FourPointStar size={7} color="var(--lf-chip-active-bg)" className="shrink-0" />
                                                <span className="flex-1 min-w-0 break-words" style={{ color: 'var(--lf-ink)' }}>
                                                    {[r.payload.activity, r.payload.duration, r.payload.steps && r.payload.steps + '步', r.payload.activeKcal && r.payload.activeKcal + 'kcal'].filter(Boolean).join(' · ')}
                                                    {!countsAsWorkout(r) && ' · 不计次'}
                                                    <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>{recordedByLabel(r)}</span>
                                                </span>
                                                <button type="button" onClick={() => setEditing(r)} className="text-xs py-1.5 px-1 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                                <button type="button" onClick={() => removeRecord(r)} className="relative before:absolute before:-inset-y-3 before:-left-2 before:-right-3 before:content-[''] px-1 opacity-80 hover:opacity-100" style={{ color: 'var(--lf-muted)' }}>✕</button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </OrnateFanCard>

                            <OrnateFanCard alt className="space-y-2">
                                <OrnateSectionTitle title="每周运动小目标（角色陪伴鼓励）" />
                                <div className="flex items-center justify-between">
                                    <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                                        每周目标次数（0 关闭，最多 21）
                                    </span>
                                    <input
                                        type="number"
                                        min={0}
                                        max={21}
                                        aria-label="每周运动目标次数"
                                        defaultValue={weekGoal}
                                        onBlur={async e => {
                                            const input = e.currentTarget;
                                            const n = Number(input.value);
                                            if (!Number.isInteger(n) || n < 0 || n > 21) {
                                                input.value = String(weekGoal);
                                                addToast('请填写 0 到 21 的整数', 'error');
                                            } else if (n !== weekGoal) {
                                                try { await saveSettings({ exerciseWeeklyGoal: n }); }
                                                catch { input.value = String(weekGoal); addToast('周目标保存失败', 'error'); }
                                            }
                                        }}
                                        className="lf-ruled-input w-12 text-center font-bold tabular-nums !py-0.5"
                                    />
                                </div>
                                <textarea
                                    defaultValue={settings?.exercisePlanNote || ''}
                                    onBlur={async e => {
                                        const v = e.target.value.trim();
                                        if (v !== (settings?.exercisePlanNote || '')) await saveSettings({ exercisePlanNote: v });
                                    }}
                                    placeholder="写下每周运动约定（如：周二周四拉伸 / 周末散步）——开启注入的角色会自然陪伴督促"
                                    className="w-full h-16 text-xs leading-relaxed rounded-xl p-2.5 outline-none resize-none bg-white"
                                    style={{ color: 'var(--lf-ink)', border: '1px solid var(--lf-rule)' }}
                                />
                            </OrnateFanCard>
                        </div>
                    )}

                    {/* ═════════ 自定义便签独立页 ═════════ */}
                    {activeCustomTracker && (
                        <CustomTrackerSheet
                            tracker={activeCustomTracker}
                            dateLabel={recordDateLabel}
                            dayRecords={dayCustom.filter(
                                r => r.payload?.trackerId === activeCustomTracker.id || r.payload?.name === activeCustomTracker.name,
                            )}
                            allTrackerRecords={effectiveRecords.filter(
                                r => r.module === 'custom'
                                    && (r.payload?.trackerId === activeCustomTracker.id || r.payload?.name === activeCustomTracker.name),
                            )}
                            onLogValue={val => handleLogCustomTracker(activeCustomTracker, val)}
                            onEditRecord={setEditing}
                            onDeleteRecord={removeRecord}
                            onToggleShareWithChar={async () => {
                                const next = customTrackers.map(t =>
                                    t.id === activeCustomTracker.id ? { ...t, injectToChar: !t.injectToChar } : t,
                                );
                                await saveSettings({ customTrackers: next });
                                addToast(
                                    !activeCustomTracker.injectToChar
                                        ? `已允许角色感知「${activeCustomTracker.name}」`
                                        : `已将「${activeCustomTracker.name}」设为仅自己可见`,
                                    'info',
                                );
                            }}
                            onDeleteTracker={() => handleDeleteCustomTrackerDef(activeCustomTracker)}
                            addToast={addToast}
                        />
                    )}

                    {/* ═════════ 分册 4：区间待办 ═════════ */}
                    {tab === 'todo' && visibleModules.includes('todo') && (
                        <OrnateTicketPlaque withTape>
                            <PersonalTodoModule allTasks={tasks} day={recordDate} onSelectDay={setRecordDate} />
                        </OrnateTicketPlaque>
                    )}

                    {/* ═════════ 分册 5：饮水 ═════════ */}
                    {tab === 'water' && visibleModules.includes('water') && (
                        <HydrationPanel
                            dateLabel={recordDateLabel}
                            records={dayWater}
                            settings={settings}
                            onSaveSettings={saveSettings}
                            onAddDrink={async (ml, drinkType) => {
                                await addUserRecord('water', 'drink', { amountMl: ml, ...(drinkType ? { drinkType } : {}) }, { date: recordDate });
                                addToast(`+${ml}ml 已记入饮水`, 'success');
                            }}
                            onEditRecord={setEditing}
                            onDeleteRecord={removeRecord}
                        />
                    )}

                    {/* ═════════ 分册 6：睡眠与夜休 ═════════ */}
                    {tab === 'sleep' && visibleModules.includes('sleep') && (<>
                        {IS_IOS_PACKAGE && <AppleHealthCard health={appleHealth} dateLabel={recordDateLabel} show={{ sleep: true }} />}
                        <SleepPanel
                            dateLabel={recordDateLabel}
                            records={daySleep}
                            settings={settings}
                            onSaveSettings={saveSettings}
                            onAddSleep={async (kind, payload) => {
                                await addUserRecord('sleep', kind, payload, { date: recordDate });
                                addToast('睡眠记录已保存', 'success');
                            }}
                            onEditRecord={setEditing}
                            onDeleteRecord={removeRecord}
                            onOpenBandImport={() => setShowBandSheet(true)}
                        />
                    </>)}

                    {/* ═════════ 分册 7：生理期 ═════════ */}
                    {tab === 'period' && visibleModules.includes('period') && (
                        <OrnateTicketPlaque withTape>
                            <CenteredEditorialHead label="身体周期与预测" en="CYCLE CARE" />
                            <div className="text-center py-2">
                                {periodStatus.inPeriod ? (
                                    <>
                                        <div className="text-xs mb-1" style={{ color: 'var(--lf-muted)' }}>
                                            {fmtCN(periodStatus.lastStart!)} 开始
                                        </div>
                                        <div style={{ color: 'var(--lf-crimson)' }}>
                                            <span className="text-sm mr-1">第</span>
                                            <span className="text-[40px] font-extrabold leading-none tabular-nums">{periodStatus.dayN}</span>
                                            <span className="text-sm ml-1">天</span>
                                        </div>
                                        <div className="mt-2">
                                            <WaxSealStamp text="生理期中 · 多喝温热饮" active />
                                        </div>
                                    </>
                                ) : periodStatus.lastStart ? (
                                    <>
                                        <div className="text-[15px] font-bold" style={{ color: 'var(--lf-ink)' }}>当前不在生理期</div>
                                        <div className="text-xs mt-1" style={{ color: 'var(--lf-muted)' }}>
                                            上次 {fmtCN(periodStatus.lastStart)}{periodStatus.lastEnd ? ` ～ ${fmtCN(periodStatus.lastEnd)}` : ''}
                                        </div>
                                    </>
                                ) : (
                                    <>
                                        <div className="text-[15px] font-bold" style={{ color: 'var(--lf-ink)' }}>尚无周期记录</div>
                                        <div className="text-xs mt-1" style={{ color: 'var(--lf-muted)' }}>经期开始时轻点下方按钮；以往日期也可补记</div>
                                    </>
                                )}

                                {periodStatus.lastStart && periodStatus.daysUntilNext !== undefined && (
                                    <div className="flex flex-wrap justify-center gap-1.5 mt-3">
                                        <span
                                            className="text-xs px-3 py-1 rounded-full font-semibold"
                                            style={{ color: 'var(--lf-crimson)', background: 'var(--lf-chip-bg)' }}
                                        >
                                            {periodStatus.daysUntilNext >= 0
                                                ? `下次经期约 ${fmtCN(periodStatus.nextPredicted!)} · ${periodStatus.daysUntilNext} 天后`
                                                : `较预测推迟 ${-periodStatus.daysUntilNext} 天`}
                                        </span>
                                        {periodStatus.ovulationDate && (
                                            <span
                                                className="text-xs px-3 py-1 rounded-full font-semibold"
                                                style={{ color: '#6b5aa8', background: '#f5f2ff', border: '1px solid #d5cef0' }}
                                            >
                                                排卵期预测 {fmtMD(periodStatus.ovulationStart!)}~{fmtMD(periodStatus.ovulationEnd!)}（✦排卵日 {fmtMD(periodStatus.ovulationDate)}）
                                            </span>
                                        )}
                                    </div>
                                )}

                                <div className="flex flex-wrap justify-center gap-2 mt-4">
                                    <button
                                        type="button"
                                        onClick={() => void changePeriod(recordDate, periodStatus.inPeriod ? 'end' : 'start', true)}
                                        className="px-6 py-2.5 text-xs font-bold lf-btn-primary"
                                    >
                                        {recordDateLabel} · 记录{periodStatus.inPeriod ? '结束' : '开始'}
                                    </button>
                                    <button
                                            type="button"
                                            onClick={() => setPeriodBackfillDay(recordDate)}
                                            className="px-4 py-2.5 text-xs font-bold lf-btn-brass"
                                        >
                                            更正生理期记录
                                    </button>
                                </div>
                            </div>

                            <div className="mt-4 pt-3 flex items-center justify-between border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                                <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>平均周期天数（参考估算）</span>
                                <span className="flex items-baseline gap-1">
                                    <input
                                        type="number"
                                        defaultValue={settings?.cycleLength || DEFAULT_CYCLE_LENGTH}
                                        onBlur={e => {
                                            const n = parseInt(e.target.value, 10);
                                            if (!isNaN(n) && n >= 15 && n <= 90) void saveSettings({ cycleLength: n });
                                        }}
                                        className="lf-ruled-input w-12 text-center font-bold tabular-nums !py-0.5"
                                    />
                                    <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>天</span>
                                </span>
                            </div>
                        </OrnateTicketPlaque>
                    )}

                    {/* ═════════ 分册 8：药盒 ═════════ */}
                    {tab === 'med' && visibleModules.includes('med') && (
                        <div className="space-y-3.5">
                            <OrnateTicketPlaque withTape className="space-y-2.5">
                                <OrnateSectionTitle title={`${recordDateLabel}待服清单`} />
                                {duePlans.length === 0 ? (
                                    <p className="text-xs text-center py-3" style={{ color: 'var(--lf-muted)' }}>
                                        {plans.filter(p => p.enabled).length === 0
                                            ? '药盒还是空的，可在下方添加常服维生素或短期药方'
                                            : `${recordDateLabel}暂无待打卡的计划`}
                                    </p>
                                ) : (
                                    <div className="space-y-2">
                                        {duePlans.map(({ plan: p, taken, carried, nextDate }) => {
                                            return (
                                                <div key={p.id} className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => handleTogglePlanTaken(p, taken)}
                                                    className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left"
                                                    style={{
                                                        background: taken ? 'var(--lf-chip-bg)' : 'var(--lf-card-alt)',
                                                        border: `1px solid ${taken ? 'var(--lf-rule-strong)' : 'var(--lf-rule)'}`,
                                                    }}
                                                >
                                                    <span className="text-xs font-bold tabular-nums shrink-0 w-11" style={{ color: 'var(--lf-crimson)' }}>
                                                        {taken?.payload.time || p.time}
                                                    </span>
                                                    <span className="min-w-0 flex-1">
                                                        <span className="block text-xs font-bold truncate" style={{ color: 'var(--lf-ink)' }}>
                                                            {taken ? [taken.payload.name, taken.payload.dosage].filter(Boolean).join(' · ') : [p.name, p.dosage].filter(Boolean).join(' · ')}
                                                        </span>
                                                        <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>
                                                            {medFreqLabel(p)}{p.planKind === 'course' && p.endDate ? ` · 疗程至${fmtCN(p.endDate)}` : ' · 长期'}
                                                            {taken && p.carryForward === true && nextDate && ` · 下次 ${fmtMD(nextDate)}`}
                                                        </span>
                                                        {carried && <span className="block text-xs" style={{ color: 'var(--lf-crimson)' }}>未打卡，已顺延</span>}
                                                    </span>
                                                    <WaxSealStamp text={taken ? '已服' : carried ? '核对' : '待服'} active={!!taken} />
                                                </button>
                                                {taken && <button type="button" className="shrink-0 text-xs py-2" style={{ color: 'var(--lf-crimson)' }}
                                                    aria-label={`编辑${taken.payload.name}打卡`} onClick={() => setEditing(taken)}>编辑</button>}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                                {otherMeds.length > 0 && (
                                    <div className="pt-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                                        <div className="text-xs mb-1" style={{ color: 'var(--lf-muted)' }}>其他用药记录</div>
                                        {otherMeds.map(r => (
                                            <div key={r.id} className="flex items-center justify-between text-xs py-1">
                                                <span style={{ color: 'var(--lf-ink)' }}>
                                                    {[r.payload.name, r.payload.time, r.payload.dosage].filter(Boolean).join(" · ")}
                                                    <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>{recordedByLabel(r)}</span>
                                                </span>
                                                <button type="button" onClick={() => setEditing(r)} className="text-xs py-1.5 px-1 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                                <button type="button" onClick={() => removeRecord(r)} className="relative before:absolute before:-inset-y-3 before:-left-1 before:-right-3 before:content-[''] px-1.5 opacity-80 hover:opacity-100" style={{ color: 'var(--lf-muted)' }}>✕</button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </OrnateTicketPlaque>

                            <OrnateFanCard className="space-y-2.5">
                                <OrnateSectionTitle title="我的药盒计划" />
                                {planRows.map(({ plan: p, next }) => (
                                    <div
                                        key={p.id}
                                        className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs py-2 border-b border-dashed"
                                        style={{ opacity: p.enabled ? 1 : 0.45, borderColor: 'var(--lf-rule-soft)' }}
                                    >
                                        <span className="tabular-nums w-10 shrink-0 font-bold" style={{ color: 'var(--lf-crimson)' }}>{p.time}</span>
                                        <span className="flex-1 min-w-0 truncate font-semibold" style={{ color: 'var(--lf-ink)' }}>
                                            {p.name}{p.dosage ? ` · ${p.dosage}` : ''}
                                            <span className="text-[11px] ml-1 font-normal" style={{ color: 'var(--lf-muted)' }}>
                                                {medFreqLabel(p)}{p.planKind === 'course' && p.endDate ? ` · ${fmtMD(p.startDate || '')}~${fmtMD(p.endDate)}` : ''}
                                            </span>
                                        </span>
                                        <button type="button" onClick={() => loadPlan(p)} aria-label={`编辑${p.name}计划`}
                                            className="py-2" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                        <button
                                            type="button"
                                            onClick={() => void updateMedPlan(p.id, { enabled: !p.enabled })}
                                            className="relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] text-xs px-2.5 py-0.5 lf-btn-brass shrink-0"
                                        >
                                            {p.enabled ? '启用' : '停用'}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={async () => {
                                                const confirmed = await requestConfirm({
                                                    title: '移除此用药计划？',
                                                    message: `确定从药盒移除「${p.name}」吗？已打卡历史会保留。`,
                                                    confirmText: '移除',
                                                    variant: 'danger',
                                                });
                                                if (!confirmed) return;
                                                await DB.deleteMedPlan(p.id);
                                                if (editingPlan?.id === p.id) loadPlan();
                                                await readPlans(); dirty();
                                            }}
                                            className="relative before:absolute before:-top-3 before:-bottom-2 before:-left-2 before:-right-3 before:content-[''] px-1 opacity-80 hover:opacity-100 shrink-0"
                                            style={{ color: 'var(--lf-muted)' }}
                                        >
                                            ✕
                                        </button>
                                        <label className="w-full flex items-center gap-1.5 text-xs py-2" style={{ color: 'var(--lf-muted)' }}>
                                            <input type="checkbox" className="shrink-0 accent-[var(--lf-crimson)]"
                                                aria-label={`${p.name} ${p.time} 未打卡顺延`}
                                                checked={p.carryForward === true}
                                                onChange={e => void changeCarryForward(p.id, e.target.checked)} />
                                            未打卡顺延
                                            {p.carryForward === true && next && next > recordDate &&
                                                <span className="ml-auto tabular-nums">下次 {fmtMD(next)}</span>}
                                        </label>
                                        {p.enabled && <LifeReminderField type="med" idTail={`med:${p.id}`} label={`${p.name} ${p.time} 用药提醒`}
                                            value={p.reminder} onChange={reminder => updateMedPlan(p.id, { reminder })} />}
                                    </div>
                                ))}

                                <div className="space-y-2.5 pt-1" ref={planForm}>
                                    {editingPlan && <div className="text-xs font-bold" style={{ color: 'var(--lf-crimson)' }}>编辑计划 · {editingPlan.name}</div>}
                                    <div className="flex gap-1.5">
                                        {([['longterm', '长期常服'], ['course', '短期疗程']] as const).map(([k, label]) => (
                                            <button
                                                key={k}
                                                type="button"
                                                onClick={() => setPlanKind(k)}
                                                className={`flex-1 py-1.5 text-xs ${planKind === k ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                            >
                                                {label}
                                            </button>
                                        ))}
                                        <select
                                            value={planInterval}
                                            onChange={e => setPlanInterval(parseInt(e.target.value, 10))}
                                            className="w-[84px] text-xs px-2 rounded-full outline-none font-bold"
                                            style={{ background: 'var(--lf-chip-bg)', border: '1px solid var(--lf-rule)', color: 'var(--lf-crimson)' }}
                                        >
                                            <option value={1}>每天</option>
                                            <option value={2}>隔天</option>
                                            <option value={3}>每3天</option>
                                            <option value={7}>每周</option>
                                        </select>
                                    </div>

                                    <div className="flex items-end gap-2">
                                        <input type="time" value={planTime} onChange={e => setPlanTime(e.target.value)} className="lf-ruled-input w-[84px] tabular-nums" />
                                        <input value={planName} onChange={e => setPlanName(e.target.value)} placeholder="药名 / 维生素" className="lf-ruled-input flex-1 min-w-0" />
                                        <input value={planDosage} onChange={e => setPlanDosage(e.target.value)} placeholder="剂量" className="lf-ruled-input w-16" />
                                    </div>

                                    {planKind === 'course' && (
                                        <div className="flex items-end gap-2">
                                            <span className="text-xs pb-1" style={{ color: 'var(--lf-muted)' }}>自</span>
                                            <input type="date" value={planStart} onChange={e => setPlanStart(e.target.value)} className="lf-ruled-input flex-1 min-w-0 tabular-nums" />
                                            <span className="text-xs pb-1" style={{ color: 'var(--lf-muted)' }}>至</span>
                                            <input type="date" value={planEnd} onChange={e => setPlanEnd(e.target.value)} className="lf-ruled-input flex-1 min-w-0 tabular-nums" />
                                        </div>
                                    )}

                                    <div className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                                        <label className="flex items-center gap-1.5 text-xs font-semibold py-1" style={{ color: 'var(--lf-ink)' }}>
                                            <input type="checkbox" checked={planCarryForward} onChange={e => setPlanCarryForward(e.target.checked)}
                                                className="accent-[var(--lf-crimson)]" />
                                            未打卡顺延
                                        </label>
                                        未打卡时只保留一项待核对，按实际打卡日重新计算间隔，疗程结束日不变。仅用于记录，是否补服请遵医嘱。
                                    </div>
                                    <div className="flex justify-end gap-2">
                                        {editingPlan && <button type="button" className="lf-btn-brass px-4 text-xs" onClick={() => loadPlan()}>取消</button>}
                                        <button
                                            type="button"
                                            onClick={handleAddPlan}
                                            className="px-5 py-2 text-xs font-bold lf-btn-primary"
                                        >
                                            {editingPlan ? '保存计划' : '放进药盒'}
                                        </button>
                                    </div>
                                </div>
                            </OrnateFanCard>
                        </div>
                    )}

                    {/* ═════════ 分册 9：记账（与存钱罐同本账） ═════════ */}
                    {tab === 'expense' && visibleModules.includes('expense') && (
                        <div className="space-y-3.5">
                            <OrnateTicketPlaque withTape className="space-y-2.5">
                                <OrnateSectionTitle
                                    title={`${recordDateLabel}收支账页`}
                                    rightSlot={
                                        <button
                                            type="button"
                                            onClick={() => openApp(AppID.Bank)}
                                            className="px-3 py-1 text-xs font-bold lf-btn-brass"
                                        >
                                            打开存钱罐 ›
                                        </button>
                                    }
                                />

                                <div className="flex items-stretch px-1">
                                    <div className="flex-1">
                                        <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>{recordDateLabel}支出</div>
                                        <div className="text-3xl font-extrabold tabular-nums mt-0.5" style={{ color: 'var(--lf-ink)' }}>
                                            {currency}{formatMoney(dayTotal)}
                                        </div>
                                    </div>
                                    <span className="w-px mx-3" style={{ background: 'var(--lf-rule)' }} />
                                    <div className="text-right flex flex-col justify-end">
                                        <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>{recordMonthLabel}支出</div>
                                        <div className="text-sm font-bold tabular-nums" style={{ color: 'var(--lf-crimson)' }}>{currency}{formatMoney(monthTotal)}</div>
                                    </div>
                                </div>

                                <p className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                                    当日收入 {currency}{formatMoney(dayIncome)} · 结余 {currency}{formatMoney(dayIncome - dayTotal)} · 与存钱罐实时同步
                                </p>

                                <div role="radiogroup" aria-label="生活记录收支类型" className="flex items-center gap-1.5 pt-1">
                                    {([['expense', '支出'], ['income', '收入']] as const).map(([value, label]) => (
                                        <button key={value} type="button" role="radio" aria-checked={txType === value} onClick={() => setTxType(value)}
                                            className={`px-3 py-1 text-xs font-bold transition-colors ${txType === value ? 'lf-btn-primary' : 'rounded-full'}`}
                                            style={txType === value ? undefined : { background: 'var(--lf-chip-bg)', border: '1px solid var(--lf-rule)', color: 'var(--lf-muted)' }}>
                                            {label}
                                        </button>
                                    ))}
                                </div>

                                <div className="flex items-end gap-2 pt-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                                    <input
                                        value={txAmount}
                                        onChange={e => setTxAmount(e.target.value)}
                                        inputMode="decimal"
                                        placeholder="金额"
                                        className="lf-ruled-input w-20 tabular-nums font-bold"
                                    />
                                    <input
                                        value={txNote}
                                        onChange={e => setTxNote(e.target.value)}
                                        placeholder={txType === 'income' ? '来源（稿费 / 工资…）' : '用途（午饭 / 咖啡…）'}
                                        className="lf-ruled-input flex-1 min-w-0"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleAddTx}
                                        className="shrink-0 px-4 py-2 text-xs font-bold lf-btn-primary"
                                    >
                                        入账
                                    </button>
                                </div>
                            </OrnateTicketPlaque>

                            <OrnateFanCard>
                                <OrnateSectionTitle title={`${recordDateLabel}账目明细`} />
                                {dayTxs.length === 0 ? (
                                    <p className="text-xs text-center py-3" style={{ color: 'var(--lf-muted)' }}>当日暂无收支记录</p>
                                ) : (
                                    <div>
                                        {dayTxs.map(t => (
                                            <div
                                                key={t.id}
                                                className="flex items-center gap-2 py-2 text-xs border-b border-dashed last:border-0"
                                                style={{ borderColor: 'var(--lf-rule-soft)' }}
                                            >
                                                <span className="flex-1 truncate" style={{ color: 'var(--lf-ink)' }}>{t.note || '未备注'}</span>
                                                <span
                                                    className="font-bold tabular-nums"
                                                    style={{ color: isExpense(t) ? 'var(--lf-crimson)' : 'var(--lf-sage)' }}
                                                >
                                                    {isExpense(t) ? '−' : '+'}{currency}{formatMoney(t.amount)}
                                                </span>
                                                <button type="button" onClick={() => setEditing(t)} className="py-1.5 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                                <button
                                                    type="button"
                                                    onClick={async () => {
                                                        const confirmed = await requestConfirm({
                                                            title: '删除此账目？',
                                                            message: `确定删除「${t.note || '未备注'}」（${currency}${formatMoney(t.amount)}）吗？`,
                                                            confirmText: '删除',
                                                            variant: 'danger',
                                                        });
                                                        if (!confirmed) return;
                                                        await DB.deleteTransaction(t.id);
                                                        await readTransactions(); dirty();
                                                        addToast('账目已删除', 'success');
                                                    }}
                                                    aria-label="删除此账目"
                                                    className="relative before:absolute before:-inset-y-3 before:-left-2 before:-right-3 before:content-[''] px-1 opacity-80 hover:opacity-100"
                                                    style={{ color: 'var(--lf-muted)' }}
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </OrnateFanCard>
                        </div>
                    )}
                    </>}
                </div>
            </div>

            {/* 轻巧页脚提示 */}
            <footer className="text-center space-y-1 pt-1 pb-2">
                <div className="flex items-center justify-center gap-2" style={{ color: 'var(--lf-rose)' }}>
                    <BotanicalSprig />
                    <span className="text-xs text-balance" style={{ color: 'var(--lf-muted)' }}>
                        轻点便签栏「＋」可自建任意日常页签 · 长按便签可收起
                    </span>
                    <BotanicalSprig flip />
                </div>
                {hiddenBuiltin.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setShowRestore(true)}
                        className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs font-semibold underline underline-offset-2"
                        style={{ color: 'var(--lf-crimson)' }}
                    >
                        已收起 {hiddenBuiltin.length} 枚便签 · 点击恢复
                    </button>
                )}
            </footer>

            {/* 新建自定义便签弹窗（点击便签栏末位「＋」） */}
            {showAddCustomModal && (
                <AddCustomTabModal
                    existingTrackers={customTrackers}
                    onClose={() => setShowAddCustomModal(false)}
                    onCreateTracker={handleCreateCustomTab}
                    addToast={addToast}
                />
            )}

            {/* 生理期过去日期补记弹窗 */}
            {periodBackfillDay && (
                <div
                    className="absolute inset-0 z-[105] flex items-center justify-center short:items-start short:overflow-y-auto p-5 animate-fade-in"
                    style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(4px)' }}
                    onClick={() => setPeriodBackfillDay(null)}
                >
                    <div onClick={e => e.stopPropagation()} className="lf-hero-note w-[285px] text-center space-y-3 short:my-auto">
                        <span aria-hidden className="lf-washi-tape" />
                        <div>
                            <h3 className="text-sm font-bold" style={{ color: 'var(--lf-ink)' }}>{fmtCN(periodBackfillDay)}</h3>
                            <p className="text-xs mt-0.5" style={{ color: 'var(--lf-muted)' }}>当前记录 · {editingBoundaries.length ? editingBoundaries.map(r => r.kind === 'start' ? '开始' : '结束').join('、') : '未记录'}</p>
                        </div>
                        <label className="block text-xs">更正日期 <input type="date" max={today} value={periodBackfillDay}
                            onChange={e => { if (isRecordableLifeDate(e.target.value)) setPeriodBackfillDay(e.target.value); }} /></label>
                        <div className="space-y-2">
                            <button
                                type="button"
                                onClick={() => changePeriod(periodBackfillDay, 'start')}
                                className="w-full py-2 text-xs font-bold lf-btn-primary"
                            >
                                记为生理期开始
                            </button>
                            <button
                                type="button"
                                onClick={() => changePeriod(periodBackfillDay, 'end')}
                                className="w-full py-2 text-xs font-bold lf-btn-brass"
                            >
                                记为生理期结束
                            </button>
                            {editingBoundaries.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => changePeriod(periodBackfillDay, 'clear')}
                                    className="w-full py-2 text-xs font-bold lf-btn-brass"
                                >
                                    清除当日记录
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => setPeriodBackfillDay(null)}
                                className="w-full py-2.5 text-xs"
                                style={{ color: 'var(--lf-muted)' }}
                            >
                                取消
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 长按内置便签收起确认弹窗 */}
            {hideCandidate && (
                <div
                    className="absolute inset-0 z-[105] flex items-center justify-center short:items-start short:overflow-y-auto p-5 animate-fade-in"
                    style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(4px)' }}
                    onClick={() => setHideCandidate(null)}
                >
                    <div onClick={e => e.stopPropagation()} className="lf-hero-note w-[295px] text-center space-y-3 short:my-auto">
                        <span aria-hidden className="lf-washi-tape" />
                        <div className="flex justify-center" style={{ color: 'var(--lf-crimson)' }}>
                            {MODULE_META[hideCandidate].icon('currentColor')}
                        </div>
                        <h3 className="text-[15px] font-bold" style={{ color: 'var(--lf-ink)' }}>
                            收起「{MODULE_META[hideCandidate].cn}」便签？
                        </h3>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                            收起后便签栏与日历不再展示该模块，也不会向任何角色注入或代记。随时可在底部恢复。
                        </p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setHideCandidate(null)}
                                className="flex-1 py-2 text-xs font-bold lf-btn-brass"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                onClick={() => confirmHide(hideCandidate)}
                                className="flex-1 py-2 text-xs font-bold lf-btn-primary"
                            >
                                确认收起
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* 恢复已收起便签弹窗 */}
            {showRestore && (
                <div
                    className="absolute inset-0 z-[105] flex items-center justify-center short:items-start short:overflow-y-auto p-5 animate-fade-in"
                    style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(4px)' }}
                    onClick={() => setShowRestore(false)}
                >
                    <div onClick={e => e.stopPropagation()} className="lf-hero-note w-[295px] space-y-3 short:my-auto">
                        <span aria-hidden className="lf-washi-tape" />
                        <h3 className="text-sm font-bold text-center" style={{ color: 'var(--lf-ink)' }}>
                            已收起的便签模块
                        </h3>
                        <div className="space-y-2">
                            {hiddenBuiltin.map(m => (
                                <div
                                    key={m}
                                    className="flex items-center justify-between px-3 py-2 rounded-xl"
                                    style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}
                                >
                                    <span className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--lf-ink)' }}>
                                        {MODULE_META[m]?.icon('var(--lf-crimson)')}
                                        <span>{MODULE_META[m]?.cn || m}</span>
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => restoreModule(m)}
                                        className="text-xs px-3 py-1 font-bold lf-btn-primary"
                                    >
                                        恢复
                                    </button>
                                </div>
                            ))}
                            {hiddenBuiltin.length === 0 && (
                                <p className="text-xs text-center py-2" style={{ color: 'var(--lf-muted)' }}>暂无已收起的便签</p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowRestore(false)}
                            className="w-full py-2 text-xs font-bold lf-btn-brass"
                        >
                            关闭
                        </button>
                    </div>
                </div>
            )}

            {/* 点击「＋ 记待办」弹出的新建待办手贴弹窗 */}
            {showQuickTodoModal && (
                <div
                    className="fixed inset-0 z-[108] flex items-center justify-center short:items-start short:overflow-y-auto p-5 animate-fade-in"
                    style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(4px)' }}
                    onClick={() => setShowQuickTodoModal(false)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="新建待办事项"
                        onClick={e => e.stopPropagation()}
                        className="lf-hero-note w-full max-w-[332px] space-y-3 short:my-auto"
                    >
                        <span aria-hidden className="lf-washi-tape" />
                        <div className="flex items-center justify-between">
                            <span className="text-[14px] font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                <FourPointStar size={8} color="var(--lf-brass)" />
                                <span>新建待办要事</span>
                            </span>
                            <button
                                type="button"
                                aria-label="关闭新建待办弹窗"
                                onClick={() => setShowQuickTodoModal(false)}
                                className="relative before:absolute before:-inset-y-2.5 before:-inset-x-2 before:content-[''] text-xs px-1.5 py-0.5 rounded-full hover:bg-black/5"
                                style={{ color: 'var(--lf-muted)' }}
                            >
                                ✕
                            </button>
                        </div>

                        <div className="space-y-2.5">
                            <input
                                autoFocus
                                value={quickTodoText}
                                onChange={e => setQuickTodoText(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') void handleQuickAddTodo(); }}
                                placeholder="写下一件想完成的小事…"
                                className="lf-ruled-input w-full !text-[13px] font-semibold"
                            />
                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <label className="block">
                                    <span className="block text-xs mb-1" style={{ color: 'var(--lf-muted)' }}>开始日期</span>
                                    <input
                                        type="date"
                                        value={quickTodoStart}
                                        onChange={e => {
                                            const v = e.target.value;
                                            setQuickTodoStart(v);
                                            if (quickTodoEnd && v > quickTodoEnd) setQuickTodoEnd(v);
                                        }}
                                        className="lf-ruled-input w-full !text-xs"
                                    />
                                </label>
                                <label className="block">
                                    <span className="block text-xs mb-1" style={{ color: 'var(--lf-muted)' }}>截止日期</span>
                                    <input
                                        type="date"
                                        value={quickTodoEnd}
                                        onChange={e => setQuickTodoEnd(e.target.value)}
                                        className="lf-ruled-input w-full !text-xs"
                                    />
                                </label>
                            </div>
                            <label className="block text-xs">
                                <span className="block text-xs mb-1" style={{ color: 'var(--lf-muted)' }}>具体时段（选填）</span>
                                <input
                                    value={quickTodoSlot}
                                    onChange={e => setQuickTodoSlot(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') void handleQuickAddTodo(); }}
                                    placeholder="如 14:30、午饭后、睡前"
                                    className="lf-ruled-input w-full !text-xs"
                                />
                            </label>
                        </div>

                        <div className="flex gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setShowQuickTodoModal(false)}
                                className="flex-1 py-2 text-xs font-bold lf-btn-brass"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                onClick={() => void handleQuickAddTodo()}
                                className="flex-1 py-2 text-xs font-bold lf-btn-primary"
                            >
                                添入待办
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {editing && <LifeRecordEditor item={editing} settings={settings} onSave={saveEdit} onClose={() => setEditing(null)} />}

            {/* 手环截图识别弹窗 */}
            {showBandSheet && !futureDay && (
                <BandScreenshotImportSheet
                    defaultDate={recordDate}
                    apiConfig={apiConfig}
                    onClose={() => setShowBandSheet(false)}
                    onConfirmImport={handleConfirmBandImport}
                    addToast={addToast}
                />
            )}

            {/* 原地节拍跟练计时器 */}
            {playingRoutine && (
                <RoutineIntervalPlayer
                    routine={playingRoutine}
                    onClose={() => setPlayingRoutine(null)}
                    onCompleteWorkout={handleCompleteRoutineWorkout}
                />
            )}

            {appleHealth.dialogs}
            {confirmDialog}
        </div>
    );
};

export default LifeRecordPanel;
