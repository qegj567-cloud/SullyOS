/**
 * 桌面信息组件的取数 Hook。桌面是热路径（docs/performance.md）：每个 Hook 只读自己要的那一点，
 * effect 只依赖角色 id 这类原始值，不依赖整个角色数组，别的角色改个字段不会触发重查。
 * staticPreview（美化分享预览，renderToStaticMarkup）时不跑 effect，直接同步返回示例数据。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { AppID, type CharacterProfile, type Message } from '../../types';
import { DB, openDB } from '../../utils/db';
import { readLocalCursor } from '../../utils/localRead';
import { isChatPreviewMessage } from '../../utils/chatMessageVisibility';
import { chatPreviewText } from '../../utils/chatPreviewText';
import { CONTRACT_APPOINTMENTS_CHANGED } from '../../utils/contractAppointments';
import { getDailyScheduleForChar } from '../../utils/dailySchedule';
import { getCurrentScheduleSlotIndex } from '../../utils/scheduleTime';
import { isScheduleFeatureOn } from '../../utils/scheduleFeature';
import { homeEmotionEnabled } from '../../utils/homeEmotion';
import { SCHEDULE_LANDED_EVENT } from '../../utils/scheduleGenerator';
import { SCHEDULE_CHANGE_EVENT } from '../../utils/scheduleChange';
import { resolveCharTimeZone } from '../../utils/timezone';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { useBlobRefUrl } from '../../utils/blobRef';
import {
    PREVIEW_LEDGER,
    PREVIEW_MOOD,
    PREVIEW_SCHEDULE,
    PREVIEW_UNREAD,
    buildWidgetTemplateValues,
    monthLedgerTotals,
    pickAnniversary,
    previewAnniversary,
    previewMessage,
    resolveWidgetCharacter,
    scheduleCurrentAndNext,
    type AnniversaryPick,
    type WidgetMonthLedger,
} from '../../utils/launcherWidgetData';
import type { Anniversary, ScheduleSlot } from '../../types';

export { WIDGET_TEMPLATE_KEYS, type WidgetTemplateKey } from '../../utils/launcherWidgetData';

/** 实例对应的角色（规则见 resolveWidgetCharacter）。没有角色返回 null。 */
export function useWidgetCharacter(config: Readonly<Record<string, string>>): CharacterProfile | null {
    const { characters, activeCharacterId } = useOS();
    return useMemo(
        () => resolveWidgetCharacter(characters, config.charId, activeCharacterId),
        [characters, config.charId, activeCharacterId],
    );
}

/** 打开某个角色的聊天：先切当前角色，再开聊天 App。 */
export function useOpenCharacterChat(): (charId: string) => void {
    const { setActiveCharacterId, openApp } = useOS();
    return useCallback((charId: string) => {
        setActiveCharacterId(charId);
        openApp(AppID.Chat);
    }, [setActiveCharacterId, openApp]);
}

/** 未读数，只在内存里，刷新后清零。预览时给示例值。 */
export function useWidgetUnread(charId: string | undefined, staticPreview: boolean): number {
    const { unreadMessages } = useOS();
    if (staticPreview) return PREVIEW_UNREAD;
    return (charId && unreadMessages[charId]) || 0;
}

export type WidgetLastMessage = { text: string; timestamp: number };

/**
 * 角色私聊的末条消息（与聊天页同一套来源过滤）。charId 为空时不读。
 * 返回 undefined = 还在读，null = 没有消息。新消息的信号是 lastMsgTimestamp。
 */
export function useLastChatMessage(charId: string | undefined, staticPreview: boolean): WidgetLastMessage | null | undefined {
    const { lastMsgTimestamp, isDataLoaded } = useOS();
    // 结果带上是哪个角色的，换角色那一瞬间不会先闪一下上一个角色的消息
    const [loaded, setLoaded] = useState<{ charId: string; value: WidgetLastMessage | null } | null>(null);
    useEffect(() => {
        if (staticPreview || !charId || !isDataLoaded) return;
        let cancelled = false;
        // 和私聊列表一样按写入顺序倒读，找到首条可预览消息即停。组件不需要总条数。
        openDB().then(db => readLocalCursor<Message>(db, 'messages', {
            index: 'charId', query: charId, direction: 'prev', limit: 1, accept: isChatPreviewMessage,
        })).then(([last]) => {
            if (cancelled) return;
            setLoaded({ charId, value: last ? { text: chatPreviewText(last), timestamp: last.timestamp } : null });
        }).catch(error => console.warn('Widget last message could not load', error));
        return () => { cancelled = true; };
    }, [charId, lastMsgTimestamp, isDataLoaded, staticPreview]);
    const preview = useMemo(() => staticPreview ? previewMessage() : null, [staticPreview]);
    if (staticPreview) return preview;
    return loaded && loaded.charId === charId ? loaded.value : undefined;
}

export type WidgetScheduleState =
    | { status: 'noChar' | 'off' | 'loading' | 'empty' }
    | { status: 'ready'; current: ScheduleSlot | null; next: ScheduleSlot | null };

/**
 * 角色此刻的日程项和下一项。「现在」按角色时区算；跨午夜（角色那边的午夜）自动换成新一天的日程。
 * 日程功能没开时不读库。char 传 null 时不读。
 */
export function useCharSchedule(char: CharacterProfile | null, staticPreview: boolean): WidgetScheduleState {
    const { isDataLoaded, virtualTime } = useOS();
    const enabled = !!char && isScheduleFeatureOn(char);
    const charId = char?.id;
    const tzEnabled = char?.customTimezoneEnabled;
    const tz = char?.customTimezone;
    const dateKey = useLocalDateKey(resolveCharTimeZone(char));
    const loadKey = `${charId}|${dateKey}`;
    const [loaded, setLoaded] = useState<{ key: string; slots: ScheduleSlot[] } | null>(null);

    useEffect(() => {
        if (staticPreview || !enabled || !charId || !isDataLoaded) return;
        let cancelled = false;
        const load = () => {
            getDailyScheduleForChar({ id: charId, customTimezoneEnabled: tzEnabled, customTimezone: tz })
                .then(schedule => { if (!cancelled) setLoaded({ key: loadKey, slots: schedule?.slots || [] }); })
                .catch(error => console.warn('Widget schedule could not load', error));
        };
        // 事件里带的日程可能是别的日期的，统一回库按角色今天的日期重读
        const onChange = (event: Event) => {
            const detail = (event as CustomEvent<{ charId?: string; charIds?: string[] }>).detail;
            if (detail?.charId === charId || detail?.charIds?.includes(charId)) load();
        };
        load();
        window.addEventListener(CONTRACT_APPOINTMENTS_CHANGED, onChange);
        window.addEventListener(SCHEDULE_LANDED_EVENT, onChange);
        window.addEventListener(SCHEDULE_CHANGE_EVENT, onChange);
        return () => {
            cancelled = true;
            window.removeEventListener(CONTRACT_APPOINTMENTS_CHANGED, onChange);
            window.removeEventListener(SCHEDULE_LANDED_EVENT, onChange);
            window.removeEventListener(SCHEDULE_CHANGE_EVENT, onChange);
        };
    }, [charId, tzEnabled, tz, loadKey, enabled, isDataLoaded, staticPreview]);

    // virtualTime 每分钟变一次，当前时段跟着往前走
    return useMemo<WidgetScheduleState>(() => {
        if (staticPreview) return { status: 'ready', ...PREVIEW_SCHEDULE };
        if (!char) return { status: 'noChar' };
        if (!enabled) return { status: 'off' };
        if (!loaded || loaded.key !== loadKey) return { status: 'loading' };
        if (!loaded.slots.length) return { status: 'empty' };
        return { status: 'ready', ...scheduleCurrentAndNext(loaded.slots, getCurrentScheduleSlotIndex(loaded.slots, char)) };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [staticPreview, char, enabled, loaded, loadKey, virtualTime]);
}

/** 角色此刻的情绪：只有开了家园情绪的角色才有，取第一个 buff。 */
export function useCharMood(char: CharacterProfile | null, staticPreview: boolean) {
    if (staticPreview) return PREVIEW_MOOD;
    return char && homeEmotionEnabled(char) ? char.activeBuffs?.[0] ?? null : null;
}

/**
 * 本月收支（按设备时间的月份）。流水写入不派发事件，所以挂载时读一次、窗口 focus 时再读一次；
 * 桌面每次从别的 App 回来都会重新挂载。enabled 为 false 时不读。返回 undefined = 还在读。
 */
export function useMonthLedger(staticPreview: boolean, enabled = true): WidgetMonthLedger | undefined {
    const { isDataLoaded } = useOS();
    const monthKey = useLocalDateKey().slice(0, 7);
    const [loaded, setLoaded] = useState<{ month: string; value: WidgetMonthLedger } | null>(null);
    useEffect(() => {
        if (staticPreview || !enabled || !isDataLoaded) return;
        let cancelled = false;
        const refresh = async () => {
            try {
                // 流水表没有按日期的索引，只能整表读
                const [transactions, bank] = await Promise.all([DB.getAllTransactions(), DB.getBankState()]);
                if (cancelled) return;
                setLoaded({ month: monthKey, value: { currency: bank?.config?.currencySymbol || '¥', ...monthLedgerTotals(transactions, monthKey) } });
            } catch (error) { console.warn('Widget ledger could not load', error); }
        };
        void refresh();
        window.addEventListener('focus', refresh);
        return () => { cancelled = true; window.removeEventListener('focus', refresh); };
    }, [monthKey, enabled, isDataLoaded, staticPreview]);
    if (staticPreview) return PREVIEW_LEDGER;
    return loaded && loaded.month === monthKey ? loaded.value : undefined;
}

/** 组件与设置面板共用；指定了 ID 时只从 IndexedDB 读那一条。 */
export function useWidgetAnniversaryList(enabled: boolean, pinnedId?: string): Anniversary[] | undefined {
    const { isDataLoaded } = useOS();
    const [loaded, setLoaded] = useState<{ pinnedId?: string; events: Anniversary[] }>();
    useEffect(() => {
        if (!enabled || !isDataLoaded) return;
        let cancelled = false;
        let generation = 0;
        const refresh = async () => {
            const request = ++generation;
            try {
                const events = await DB.getAllAnniversaries(pinnedId);
                if (!cancelled && request === generation) setLoaded({ pinnedId, events });
            } catch (error) { console.warn('Widget anniversaries could not load', error); }
        };
        void refresh();
        window.addEventListener('time-contract-changed', refresh);
        window.addEventListener('focus', refresh);
        return () => {
            cancelled = true;
            window.removeEventListener('time-contract-changed', refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [enabled, isDataLoaded, pinnedId]);
    return enabled && isDataLoaded && loaded && loaded.pinnedId === pinnedId ? loaded.events : undefined;
}

export function useWidgetAnniversary(staticPreview: boolean, enabled = true, pinnedId?: string): AnniversaryPick | null | undefined {
    const todayKey = useLocalDateKey();
    const list = useWidgetAnniversaryList(enabled && !staticPreview, pinnedId);
    return useMemo(() => {
        if (staticPreview) return previewAnniversary(todayKey);
        return list ? pickAnniversary(list, todayKey, pinnedId) : undefined;
    }, [staticPreview, list, todayKey, pinnedId]);
}

const CHARACTER_NEEDS = ['char', 'chat', 'schedule', 'mood'];

/**
 * 模板占位符的取值。needs 是模板里用到的占位符前缀集合（如 'char'、'bank'），没用到的那几类数据不去读。
 * 返回的键正好是 WIDGET_TEMPLATE_KEYS。时间类跟着 virtualTime 每分钟更新。
 */
export function useWidgetTemplateData(
    config: Readonly<Record<string, string>>,
    needs: ReadonlySet<string>,
    staticPreview: boolean,
): Record<string, string> {
    const { userProfile, virtualTime } = useOS();
    const resolved = useWidgetCharacter(config);
    const char = CHARACTER_NEEDS.some(prefix => needs.has(prefix)) ? resolved : null;
    const avatarUrl = useBlobRefUrl(needs.has('char') ? char?.avatar : undefined);
    const lastMessage = useLastChatMessage(needs.has('chat') ? char?.id : undefined, staticPreview);
    const unread = useWidgetUnread(char?.id, staticPreview);
    const schedule = useCharSchedule(needs.has('schedule') ? char : null, staticPreview);
    const mood = useCharMood(char, staticPreview);
    const ledger = useMonthLedger(staticPreview, needs.has('bank'));
    const anniversary = useWidgetAnniversary(staticPreview, needs.has('anniversary'));

    return useMemo(() => buildWidgetTemplateValues({
        now: new Date(),
        userName: userProfile?.name,
        charName: char?.name,
        avatarUrl,
        unread: char ? unread : undefined,
        lastMessage,
        schedule: schedule.status === 'ready' ? schedule : null,
        mood,
        ledger,
        anniversary,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [virtualTime, userProfile?.name, char, avatarUrl, unread, lastMessage, schedule, mood, ledger, anniversary]);
}
