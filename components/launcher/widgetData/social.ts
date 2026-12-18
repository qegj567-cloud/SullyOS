/**
 * 桌面「社交」一组组件的取数 Hook。规矩同 components/launcher/widgetData.ts：
 * 只读用得到的那一点，effect 只依赖 id 这类原始值；没有专门事件的数据挂载时读一次、窗口回到前台（focus）时再读。
 * staticPreview 时不读库，直接返回示例数据。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import { DB } from '../../../utils/db';
import { AnticipationDB } from '../../../utils/memoryPalace/db';
import type { Anticipation } from '../../../utils/memoryPalace/types';
import { chatPreviewText } from '../../../utils/chatMessageVisibility';
import { launchNavigationShortcut } from '../../../utils/navigationShortcutLaunch';
import type { NavigationShortcut } from '../../../utils/navigationShortcuts';
import { readFirstPrivateMessageAt, readLatestMessageBySource } from '../../../utils/launcherWidgetReads/social';
import { groupSenderName } from '../../../utils/groupChat/npc';
import {
    PREVIEW_ANTICIPATIONS,
    PREVIEW_CALL,
    PREVIEW_CHAT_DAYS,
    PREVIEW_GROUP,
    PREVIEW_LAST_DATE_DAYS_AGO,
    PREVIEW_UNREAD_ENTRIES,
    sortAnticipations,
    summarizeUnread,
    type UnreadEntry,
    type WidgetCallInfo,
    type WidgetGroupMessage,
} from '../../../utils/launcherWidgetData/social';

/**
 * 按 key 读一份数据：挂载时读、key 或 signal 变了重读、窗口 focus 时再读。key 为 null 时不读。
 * 返回 undefined = 还在读；结果带着 key，换角色那一瞬间不会先闪上一个的数据。
 */
function useForegroundRead<T>(key: string | null, read: (key: string) => Promise<T>, signal?: unknown): T | undefined {
    const { isDataLoaded } = useOS();
    const [loaded, setLoaded] = useState<{ key: string; value: T } | null>(null);
    const readRef = useRef(read);
    readRef.current = read;
    useEffect(() => {
        if (!key || !isDataLoaded) return;
        let cancelled = false;
        const refresh = () => {
            readRef.current(key)
                .then(value => { if (!cancelled) setLoaded({ key, value }); })
                .catch(error => console.warn('Widget data could not load', error));
        };
        refresh();
        window.addEventListener('focus', refresh);
        return () => { cancelled = true; window.removeEventListener('focus', refresh); };
    }, [key, isDataLoaded, signal]);
    return loaded && loaded.key === key ? loaded.value : undefined;
}

/** 按快捷入口的口径打开 App 的某一页（指定角色、指定群），和悬浮球快捷入口同一套路由。 */
export function useOpenWidgetShortcut(): (shortcut: NavigationShortcut) => void {
    const { characters, openApp, setActiveCharacterId } = useOS();
    return useCallback((shortcut: NavigationShortcut) => launchNavigationShortcut(shortcut, {
        characters, openApp, setActiveCharacterId, onMissingTarget: () => {}, openSettingsPanel: () => {},
    }), [characters, openApp, setActiveCharacterId]);
}

/** 角色正在期待的事，新的在前。charId 为空（没开记忆宫殿）时不读。返回 undefined = 还在读。 */
export function useActiveAnticipations(charId: string | undefined, staticPreview: boolean): string[] | undefined {
    const list = useForegroundRead<Anticipation[]>(staticPreview ? null : charId || null, id => AnticipationDB.getActive(id));
    return useMemo(() => staticPreview
        ? PREVIEW_ANTICIPATIONS
        : list && sortAnticipations(list).map(item => item.content).filter(Boolean), [staticPreview, list]);
}

export interface WidgetChatDays { firstAt: number | null; count: number }
/** 第一条私聊消息的时间和消息条数（条数走索引计数，含这个角色在群里的发言）。新消息的信号是 lastMsgTimestamp。 */
export function useChatDays(charId: string | undefined, staticPreview: boolean): WidgetChatDays | undefined {
    const { lastMsgTimestamp } = useOS();
    const value = useForegroundRead(staticPreview ? null : charId || null, async id => {
        const [firstAt, count] = await Promise.all([readFirstPrivateMessageAt(id), DB.countMessagesByCharId(id)]);
        return { firstAt, count };
    }, lastMsgTimestamp);
    return staticPreview ? PREVIEW_CHAT_DAYS : value;
}

/** 上一次通话（通话结束时写进私聊的那条记录）。返回 undefined = 还在读，null = 没打过。 */
export function useLastCall(charId: string | undefined, staticPreview: boolean): WidgetCallInfo | null | undefined {
    const value = useForegroundRead(staticPreview ? null : charId || null, async id => {
        const message = await readLatestMessageBySource(id, 'call-end-popup');
        if (!message) return null;
        const meta = message.metadata || {};
        return {
            endedAt: Number(meta.endedAt) || message.timestamp,
            durationSec: Number(meta.durationSec) || 0,
            mode: meta.callMode === 'video' ? 'video' : 'voice',
            keepsake: typeof meta.keepsakeLine === 'string' ? meta.keepsakeLine : '',
        } satisfies WidgetCallInfo;
    });
    return staticPreview ? PREVIEW_CALL : value;
}

/** 最后一条见面消息的时间。charId 为空时不读。返回 undefined = 还在读，null = 没见过面。 */
export function useLastDateAt(charId: string | undefined, staticPreview: boolean): number | null | undefined {
    const value = useForegroundRead(staticPreview ? null : charId || null, async id => (await readLatestMessageBySource(id, 'date'))?.timestamp ?? null);
    return staticPreview ? Date.now() - PREVIEW_LAST_DATE_DAYS_AGO * 86_400_000 : value;
}

/** 群里最新一条消息。群消息不改 lastMsgTimestamp，挂载和回到前台时读。返回 undefined = 还在读，null = 群里没消息。 */
export function useGroupLatest(groupId: string | undefined, staticPreview: boolean): WidgetGroupMessage | null | undefined {
    const { characters, userProfile, groups } = useOS();
    const raw = useForegroundRead(staticPreview ? null : groupId || null, async id => {
        const last = (await DB.getRecentGroupMessagesWithCount(id, 1)).messages[0];
        return last ? { role: last.role, charId: last.charId, text: chatPreviewText(last), timestamp: last.timestamp } : null;
    });
    if (staticPreview) return PREVIEW_GROUP.message;
    if (!raw) return raw;
    const sender = raw.role === 'user' ? userProfile?.name || '我'
        : raw.role === 'system' ? '' : groupSenderName(groups.find(g => g.id === groupId), characters, raw.charId, '');
    return { sender, text: raw.text, timestamp: raw.timestamp };
}

/** 所有角色的未读，只在内存里，刷新后清零。 */
export function useUnreadSummary(staticPreview: boolean): { total: number; entries: UnreadEntry[] } {
    const { characters, unreadMessages } = useOS();
    return useMemo(() => staticPreview
        ? { total: PREVIEW_UNREAD_ENTRIES.reduce((sum, entry) => sum + entry.count, 0), entries: PREVIEW_UNREAD_ENTRIES }
        : summarizeUnread(characters, unreadMessages), [staticPreview, characters, unreadMessages]);
}
