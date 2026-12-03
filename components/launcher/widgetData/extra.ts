/**
 * 桌面组件 extra 分区的取数 Hook：笔友会、写歌、彼方三件、存储空间、电量。
 * 规矩同 components/launcher/widgetData.ts：只读用得到的那一点，effect 只依赖原始值；
 * staticPreview 时不跑 effect，直接同步返回 utils/launcherWidgetData/extra.ts 里的示例数据。
 */
import { useEffect, useMemo, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import type { CharacterProfile, SongSheet } from '../../../types';
import { DB } from '../../../utils/db';
import { readStorageOverview } from '../../../utils/storageStats';
import { VR_ROOMS } from '../../../utils/vrWorld/constants';
import { allowsAutomaticVR } from '../../../utils/vrWorld/participation';
import { readVRLoginSchedule, subscribeBattery, type VRLoginSchedule } from '../../../utils/launcherWidgetReads/extra';
import {
    PREVIEW_BATTERY,
    PREVIEW_GUESTBOOK,
    PREVIEW_MUSIC_ROOM,
    PREVIEW_NOVEL,
    PREVIEW_SONG,
    PREVIEW_STORAGE,
    PREVIEW_VR_RECENT,
    latestGuestbookEntries,
    novelExcerpt,
    pickLatestByActivity,
    songStyleText,
    storageView,
    type WidgetBatteryReading,
    type WidgetGuestbookEntry,
    type WidgetStorageView,
} from '../../../utils/launcherWidgetData/extra';

type Collaborator = Pick<CharacterProfile, 'name' | 'avatar'>;

/**
 * 挂载时读一次，窗口回到前台、或收到 events 里的任一事件时再读。key 变了重读，返回值带着 key，换 key 那一瞬间不闪旧值；
 * trigger 变了也重读，但期间照旧显示上一次的结果。返回 undefined = 还在读。
 */
function useRefreshingRead<T>(key: string | null, read: () => Promise<T>, events: readonly string[] = [], trigger?: unknown): T | undefined {
    const { isDataLoaded } = useOS();
    const [loaded, setLoaded] = useState<{ key: string; value: T } | null>(null);
    const eventsKey = events.join('|');
    useEffect(() => {
        if (key === null || !isDataLoaded) return;
        let cancelled = false;
        const refresh = () => {
            read().then(value => { if (!cancelled) setLoaded({ key, value }); })
                .catch(error => console.warn('Widget data could not load', error));
        };
        const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
        refresh();
        window.addEventListener('focus', refresh);
        document.addEventListener('visibilitychange', onVisible);
        for (const name of events) window.addEventListener(name, refresh);
        return () => {
            cancelled = true;
            window.removeEventListener('focus', refresh);
            document.removeEventListener('visibilitychange', onVisible);
            for (const name of events) window.removeEventListener(name, refresh);
        };
        // read 每次渲染都是新函数，读什么完全由 key 决定
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, isDataLoaded, eventsKey, trigger]);
    return loaded && key !== null && loaded.key === key ? loaded.value : undefined;
}

export interface WidgetNovel { title: string; excerpt: string; collaborators: Collaborator[] }

/** 最近动过的那本书（OSContext 里已经在内存）。没有书返回 null。 */
export function useLatestNovel(staticPreview: boolean): WidgetNovel | null {
    const { novels, characters } = useOS();
    return useMemo(() => {
        if (staticPreview) return PREVIEW_NOVEL;
        const book = pickLatestByActivity(novels || []);
        if (!book) return null;
        const collaborators = (book.collaboratorIds || [])
            .map(id => characters.find(char => char.id === id))
            .filter((char): char is CharacterProfile => !!char)
            .map(({ name, avatar }) => ({ name, avatar }));
        return { title: book.title, excerpt: novelExcerpt(book), collaborators };
    }, [staticPreview, novels, characters]);
}

export interface WidgetSong { title: string; style: string; status: SongSheet['status']; collaborator: Collaborator | null }

/** 最近动过的那首歌（OSContext 里已经在内存）。没有歌返回 null。 */
export function useLatestSong(staticPreview: boolean): WidgetSong | null {
    const { songs, characters } = useOS();
    return useMemo(() => {
        if (staticPreview) return PREVIEW_SONG;
        const song = pickLatestByActivity(songs || []);
        if (!song) return null;
        const char = characters.find(entry => entry.id === song.collaboratorId);
        return {
            title: song.title,
            style: songStyleText(song),
            status: song.status,
            collaborator: char ? { name: char.name, avatar: char.avatar } : null,
        };
    }, [staticPreview, songs, characters]);
}

export interface WidgetVRCard { room: string; activity: string; at: number }

export type WidgetVRRecent =
    | { status: 'off' }
    | {
        status: 'ready';
        /** 最近一张活动卡；undefined = 还在读，null = 还没去过 */
        card: WidgetVRCard | null | undefined;
        /** manual = 只等用户邀请，auto = 定时自己去 */
        mode: 'manual' | 'auto';
        schedule: VRLoginSchedule;
        /** 这会儿正在彼方里（只认组件挂载之后开始的那一轮） */
        running: boolean;
    };

/**
 * 角色上一次在彼方做了什么、下次什么时候来。角色没接入彼方时不读库。
 * 新卡片的信号：vr-session-done、lastMsgTimestamp（活动卡也是一条消息）、回到前台。
 */
export function useVRRecent(char: CharacterProfile | null, staticPreview: boolean): WidgetVRRecent | null {
    const { lastMsgTimestamp } = useOS();
    const enabled = !!char?.vrState?.enabled;
    const automatic = allowsAutomaticVR(char?.vrState);
    const charId = char?.id;
    const readKey = !staticPreview && enabled && charId ? charId : null;
    const loaded = useRefreshingRead<{ card: WidgetVRCard | null; schedule: VRLoginSchedule }>(readKey, async () => {
        const [message] = await DB.getVRCardsByCharId(charId!, 1);
        const meta = message?.metadata;
        const card = meta?.room
            ? { room: VR_ROOMS.find(room => room.id === meta.room)?.name || '彼方', activity: String(meta.activity || ''), at: message.timestamp }
            : null;
        return { card, schedule: readVRLoginSchedule(charId!) };
    }, ['vr-session-done'], lastMsgTimestamp);

    const [running, setRunning] = useState<string | null>(null);
    useEffect(() => {
        if (staticPreview || !enabled || !charId) return;
        const onStart = (event: Event) => { if ((event as CustomEvent<{ charId?: string }>).detail?.charId === charId) setRunning(charId); };
        const onEnd = (event: Event) => { if ((event as CustomEvent<{ charId?: string }>).detail?.charId === charId) setRunning(null); };
        window.addEventListener('vr-session-start', onStart);
        window.addEventListener('vr-session-end', onEnd);
        return () => {
            window.removeEventListener('vr-session-start', onStart);
            window.removeEventListener('vr-session-end', onEnd);
        };
    }, [charId, enabled, staticPreview]);

    if (staticPreview) {
        return {
            status: 'ready', card: { ...PREVIEW_VR_RECENT, at: Date.now() - 40 * 60_000 }, mode: 'auto',
            schedule: { nextAt: Date.now() + 80 * 60_000, failStreak: 0 }, running: false,
        };
    }
    if (!char) return null;
    if (!enabled) return { status: 'off' };
    return {
        status: 'ready',
        card: loaded?.card,
        mode: automatic ? 'auto' : 'manual',
        schedule: loaded?.schedule || { nextAt: null, failStreak: 0 },
        running: running === charId,
    };
}

export interface WidgetMusicRoom { title: string; artists: string; by: string; vibe: string }

/** 听歌房在放的歌。返回 undefined = 还在读，null = 没在放。 */
export function useVRMusicRoom(staticPreview: boolean): WidgetMusicRoom | null | undefined {
    const value = useRefreshingRead<WidgetMusicRoom | null>(staticPreview ? null : 'music', async () => {
        const playing = (await DB.getVRMusicRoom())?.nowPlaying;
        if (!playing?.song) return null;
        return { title: playing.song.name || '', artists: playing.song.artists || '', by: playing.charName || '', vibe: playing.vibe?.trim() || '' };
    }, ['vr-session-done']);
    return staticPreview ? PREVIEW_MUSIC_ROOM : value;
}

/** 留言簿最新的 count 条（新的在前），只把这几条留在 state。返回 undefined = 还在读。 */
export function useVRGuestbook(count: number, staticPreview: boolean): WidgetGuestbookEntry[] | undefined {
    const value = useRefreshingRead(staticPreview ? null : `guestbook|${count}`, async () =>
        latestGuestbookEntries((await DB.getVRGuestbook())?.messages, count), ['vr-guestbook-updated']);
    return staticPreview ? PREVIEW_GUESTBOOK.slice(0, count) : value;
}

/**
 * 存储空间：只问浏览器的估算（navigator.storage.estimate），不逐表统计。
 * 返回 undefined = 还在读，null = 这台设备读不到。
 */
export function useStorageView(staticPreview: boolean): WidgetStorageView | null | undefined {
    const value = useRefreshingRead(staticPreview ? null : 'storage', async () => storageView(await readStorageOverview()));
    return staticPreview ? PREVIEW_STORAGE : value;
}

/** 设备电量。返回 undefined = 还在读，null = 这台设备读不到。 */
export function useBattery(staticPreview: boolean): WidgetBatteryReading | null | undefined {
    const [reading, setReading] = useState<WidgetBatteryReading | null | undefined>(undefined);
    useEffect(() => {
        if (staticPreview) return;
        return subscribeBattery(setReading);
    }, [staticPreview]);
    return staticPreview ? PREVIEW_BATTERY : reading;
}
