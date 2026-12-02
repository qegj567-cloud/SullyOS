/**
 * 生活类桌面组件的取数 Hook。规矩同 components/launcher/widgetData.ts：只读要用的那一点，
 * effect 只依赖角色 id 这类原始值；没有专门事件的数据挂载时读一次、窗口回到前台时再读；
 * staticPreview 时不读库，直接同步返回示例数据。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import type { AppID, CharacterProfile, CharCurrentListening, Task } from '../../../types';
import { DB } from '../../../utils/db';
import { useLocalDateKey } from '../../../hooks/useLocalDateKey';
import { computeCurrentListening } from '../../../utils/charMusicSchedule';
import { getDailyScheduleForChar } from '../../../utils/dailySchedule';
import { isScheduleFeatureOn } from '../../../utils/scheduleFeature';
import { SCHEDULE_LANDED_EVENT } from '../../../utils/scheduleGenerator';
import { CONTRACT_APPOINTMENTS_CHANGED } from '../../../utils/contractAppointments';
import { SCHEDULE_CHANGE_EVENT } from '../../../utils/scheduleChange';
import { resolveCharTimeZone } from '../../../utils/timezone';
import { getHourlyGalleryImage } from '../../../utils/launcherWidgetReads/life';
import {
    PREVIEW_BANK_TODAY,
    PREVIEW_GALLERY_REVIEW,
    PREVIEW_GOALS,
    PREVIEW_LISTENING,
    PREVIEW_ROOM_TODO,
    dayExpense,
    localHourNumber,
    latestDiary,
    latestRoomNote,
    pendingTasks,
    pickGoals,
    pickHotNewsRows,
    previewDiary,
    previewHotNews,
    previewRoomNote,
    previewTasks,
    roomDayKey,
    type WidgetBankToday,
    type WidgetDiary,
    type WidgetGoal,
    type WidgetHotNews,
    type WidgetRoomNote,
    type WidgetRoomTodoItem,
    type WidgetTask,
} from '../../../utils/launcherWidgetData/life';

const NO_EVENTS: readonly string[] = [];

/** 先切到这个角色，再打开 App（照 useOpenCharacterChat）。 */
export function useOpenCharacterApp(): (charId: string, app: AppID) => void {
    const { setActiveCharacterId, openApp } = useOS();
    return useCallback((charId: string, app: AppID) => {
        setActiveCharacterId(charId);
        openApp(app);
    }, [setActiveCharacterId, openApp]);
}

/**
 * 通用的「挂载时读、回到前台再读、收到这些事件再读」。key 为 null 时不读；
 * 返回 undefined = 这个 key 还没读到（换 key 的那一下不会先闪上一个 key 的结果）。
 */
function useWidgetRead<T>(key: string | null, read: () => Promise<T>, events: readonly string[] = NO_EVENTS, label = 'Widget data'): T | undefined {
    const { isDataLoaded } = useOS();
    const readRef = useRef(read);
    readRef.current = read;
    const [loaded, setLoaded] = useState<{ key: string; value: T } | null>(null);
    const eventsKey = events.join('|');
    useEffect(() => {
        if (key === null || !isDataLoaded) return;
        let cancelled = false;
        const refresh = async () => {
            try {
                const value = await readRef.current();
                if (!cancelled) setLoaded({ key, value });
            } catch (error) { console.warn(`${label} could not load`, error); }
        };
        const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
        void refresh();
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', onVisible);
        for (const name of events) window.addEventListener(name, refresh);
        return () => {
            cancelled = true;
            window.removeEventListener('focus', refresh);
            document.removeEventListener('visibilitychange', onVisible);
            for (const name of events) window.removeEventListener(name, refresh);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, isDataLoaded, eventsKey]);
    return loaded && loaded.key === key ? loaded.value : undefined;
}

/**
 * 今天（设备日期）花了多少、日预算多少。今天的支出从流水自己算：存钱罐里的 todaySpent 只在打开存钱罐时按天重置，不准。
 * 流水表没有按日期的索引，只能整表读。
 */
export function useBankToday(staticPreview: boolean): WidgetBankToday | undefined {
    const todayKey = useLocalDateKey();
    const value = useWidgetRead(staticPreview ? null : todayKey, async () => {
        const [transactions, bank] = await Promise.all([DB.getAllTransactions(), DB.getBankState()]);
        const budget = Number(bank?.config?.dailyBudget);
        return { currency: bank?.config?.currencySymbol || '¥', spent: dayExpense(transactions, todayKey), budget: budget > 0 ? budget : 0 };
    }, NO_EVENTS, 'Widget bank today');
    return staticPreview ? PREVIEW_BANK_TODAY : value;
}

/** 存钱目标，最多 count 个（挑法见 pickGoals）。 */
export function useBankGoals(staticPreview: boolean, count: number): { currency: string; goals: WidgetGoal[] } | undefined {
    const value = useWidgetRead(staticPreview ? null : `goals|${count}`, async () => {
        const bank = await DB.getBankState();
        return { currency: bank?.config?.currencySymbol || '¥', goals: pickGoals(bank?.goals || [], count) };
    }, NO_EVENTS, 'Widget bank goals');
    return staticPreview ? { currency: '¥', goals: PREVIEW_GOALS.slice(0, count) } : value;
}

/** 某个角色交换日记的最新一篇。null = 一篇都没有。 */
export function useLatestDiary(charId: string | undefined, staticPreview: boolean): WidgetDiary | null | undefined {
    const value = useWidgetRead(staticPreview || !charId ? null : charId, async () => latestDiary(await DB.getDiariesByCharId(charId!)), NO_EVENTS, 'Widget diary');
    const preview = useMemo(() => staticPreview ? previewDiary() : null, [staticPreview]);
    return staticPreview ? preview : value;
}

/** 没完成的待办（排法见 pendingTasks）。时光契约改了数据时重读。 */
export function usePendingTasks(staticPreview: boolean): WidgetTask[] | undefined {
    const todayKey = useLocalDateKey();
    const tasks = useWidgetRead<Task[]>(staticPreview ? null : 'tasks', () => DB.getAllTasks(), ['time-contract-changed'], 'Widget tasks');
    return useMemo(() => {
        if (staticPreview) return previewTasks(todayKey);
        return tasks ? pendingTasks(tasks, todayKey) : undefined;
    }, [staticPreview, tasks, todayKey]);
}

/** 本机存着的最近一次热点快照，只留前 count 条。只读库，不联网（拉新热点是热点 App 和聊天的事）。null = 一次都没抓到过。 */
export function useHotNews(staticPreview: boolean, count: number): WidgetHotNews | null | undefined {
    const value = useWidgetRead(staticPreview ? null : `hot|${count}`, async () => {
        const snapshot = await DB.getLatestHotNewsSnapshot();
        return snapshot ? { fetchedAt: snapshot.fetchedAt, rows: pickHotNewsRows(snapshot.items || [], count) } : null;
    }, NO_EVENTS, 'Widget hot news');
    const preview = useMemo(() => {
        if (!staticPreview) return null;
        const sample = previewHotNews();
        return { ...sample, rows: sample.rows.slice(0, count) };
    }, [staticPreview, count]);
    return staticPreview ? preview : value;
}

export type WidgetListening = Pick<CharCurrentListening, 'songName' | 'artists' | 'vibe'>;

/**
 * 角色此刻在听的歌（computeCurrentListening，纯计算不联网），要角色今天（角色时区）的完整日程。
 * 没有音乐人格或没开日程功能时不读库，直接是 null。歌单改了 OSContext 会换掉内存里的 musicProfile，这里跟着重算；
 * 日程生成或修改时回库重读；virtualTime 每分钟变一次，换时段跟着换歌。
 */
export function useCharListening(char: CharacterProfile | null, staticPreview: boolean): WidgetListening | null | undefined {
    const { virtualTime } = useOS();
    const needsSchedule = !!char?.musicProfile && isScheduleFeatureOn(char);
    const charId = char?.id;
    const tzEnabled = char?.customTimezoneEnabled;
    const tz = char?.customTimezone;
    const dateKey = useLocalDateKey(resolveCharTimeZone(char));
    const schedule = useWidgetRead(
        staticPreview || !needsSchedule || !charId ? null : `${charId}|${dateKey}`,
        () => getDailyScheduleForChar({ id: charId!, customTimezoneEnabled: tzEnabled, customTimezone: tz }),
        [SCHEDULE_LANDED_EVENT, SCHEDULE_CHANGE_EVENT, CONTRACT_APPOINTMENTS_CHANGED],
        'Widget listening schedule',
    );
    return useMemo(() => {
        if (staticPreview) return PREVIEW_LISTENING;
        if (!char || !needsSchedule) return null;
        if (schedule === undefined) return undefined;
        const listening = computeCurrentListening(char, schedule);
        return listening ? { songName: listening.songName, artists: listening.artists, vibe: listening.vibe } : null;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [staticPreview, charId, char?.musicProfile, tzEnabled, tz, needsSchedule, schedule, virtualTime]);
}

/** 角色小屋里今天（角色时区、6 点分界）的待办。null = 今天还没列（用户今天没进过小屋）。 */
export function useRoomTodo(char: CharacterProfile | null, staticPreview: boolean): WidgetRoomTodoItem[] | null | undefined {
    const { virtualTime } = useOS();
    const charId = char?.id;
    const tzEnabled = char?.customTimezoneEnabled;
    const tz = char?.customTimezone;
    // virtualTime 每分钟变一次，过了 6 点自动换成新一天
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const day = useMemo(() => roomDayKey({ customTimezoneEnabled: tzEnabled, customTimezone: tz }), [tzEnabled, tz, virtualTime]);
    const value = useWidgetRead(staticPreview || !charId ? null : `${charId}|${day}`, async () => {
        const todo = await DB.getRoomTodo(charId!, day);
        return todo?.items?.length ? todo.items.map(({ text, done }) => ({ text, done })) : null;
    }, NO_EVENTS, 'Widget room todo');
    return staticPreview ? PREVIEW_ROOM_TODO : value;
}

/** 角色在小屋里留的最新一张纸条。null = 一张都没有。 */
export function useLatestRoomNote(charId: string | undefined, staticPreview: boolean): WidgetRoomNote | null | undefined {
    const value = useWidgetRead(staticPreview || !charId ? null : charId, async () => latestRoomNote(await DB.getRoomNotes(charId!)), NO_EVENTS, 'Widget room note');
    const preview = useMemo(() => staticPreview ? previewRoomNote() : null, [staticPreview]);
    return staticPreview ? preview : value;
}

export interface WidgetGalleryPhoto { url: string; review: string }

/**
 * 角色相册里这一小时的那张（挑法见 hourlyPickIndex）。只把挑中的那条留在 state 里。
 * virtualTime 每分钟变一次，过了整点换下一张。null = 相册是空的。静态预览没有图，只给示例点评。
 */
export function useHourlyGalleryPhoto(charId: string | undefined, staticPreview: boolean): WidgetGalleryPhoto | null | undefined {
    const { virtualTime } = useOS();
    // 小时编号只拿来做 key：同一小时里不换图，跨小时重读；挑哪张由读法按读的那一刻算
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const hour = useMemo(() => localHourNumber(), [virtualTime]);
    const value = useWidgetRead(staticPreview || !charId ? null : `${charId}|${hour}`, async () => {
        const image = await getHourlyGalleryImage(charId!);
        return image ? { url: image.url, review: image.review?.trim() || '' } : null;
    }, NO_EVENTS, 'Widget gallery');
    return staticPreview ? { url: '', review: PREVIEW_GALLERY_REVIEW } : value;
}
