/**
 * 桌面组件「档案」一组的取数 Hook：记忆便利贴、哔哔新动态、学习进度、冒险进度、攻略进度、API 用量。
 * 读法都在 utils/launcherWidgetReads/archive.ts，只读要显示的那一点；这里只管什么时候读。
 * 有专门信号的跟信号走（记忆变了、哔哔变了），其余挂载时读一次、窗口回到前台再读一次。
 * staticPreview 时不读库，直接给 utils/launcherWidgetData/archive.ts 里的示例数据。
 */
import { useEffect, useMemo, useState } from 'react';
import { useOS } from '../../../context/OSContext';
import type { CharacterProfile } from '../../../types';
import type { ApiUsageDay } from '../../../utils/db';
import { MEMORY_NODES_CHANGED } from '../../../utils/memoryPalace/nodeChanges';
import { subscribeFriendFeed } from '../../../utils/friendFeed';
import { useLocalDateKey } from '../../../hooks/useLocalDateKey';
import {
    readApiUsageDay,
    readFriendFeedDigest,
    readLatestCourseDigest,
    readLatestGameDigest,
    readLatestGuidebookSession,
    readMemoryNote,
} from '../../../utils/launcherWidgetReads/archive';
import {
    PREVIEW_API_USAGE,
    PREVIEW_FRIEND_FEED,
    PREVIEW_GUIDEBOOK,
    PREVIEW_MEMORY_NOTE,
    PREVIEW_STUDY,
    PREVIEW_TRPG,
    guidebookProgressView,
    memoryNoteView,
    studyProgressView,
    trpgProgressView,
    type FriendFeedWidgetDigest,
    type GuidebookProgressView,
    type MemoryNoteView,
    type StudyProgressView,
    type TrpgProgressView,
} from '../../../utils/launcherWidgetData/archive';

const subscribeFocus = (refresh: () => void) => {
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
};

/**
 * 读一次，再按 subscribe 给的信号重读。key 为 null 时不读；key 里编进了 read 依赖的所有原始值，
 * 所以 effect 只认 key。结果带着 key，换角色那一瞬间不会先闪上一个角色的数据。返回 undefined = 还在读。
 */
function useWidgetRead<T>(key: string | null, read: () => Promise<T>, subscribe: (refresh: () => void) => () => void = subscribeFocus): T | undefined {
    const { isDataLoaded } = useOS();
    const [loaded, setLoaded] = useState<{ key: string; value: T } | null>(null);
    useEffect(() => {
        if (key === null || !isDataLoaded) return;
        let cancelled = false;
        const refresh = () => {
            read().then(value => { if (!cancelled) setLoaded({ key, value }); })
                .catch(error => console.warn('Widget data could not load', error));
        };
        refresh();
        const unsubscribe = subscribe(refresh);
        return () => { cancelled = true; unsubscribe(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, isDataLoaded]);
    return loaded && loaded.key === key ? loaded.value : undefined;
}

export type MemoryNoteState =
    | { status: 'noChar' | 'off' | 'loading' | 'empty' }
    | { status: 'ready'; note: MemoryNoteView };

/** 记忆便利贴：置顶的优先，否则按小时换一条随机回忆。角色没开记忆宫殿时不读库。 */
export function useMemoryNote(char: CharacterProfile | null, staticPreview: boolean): MemoryNoteState {
    const { virtualTime } = useOS();
    const charId = char?.id;
    const enabled = !!char?.memoryPalaceEnabled;
    // virtualTime 每分钟变一次，跨过整点时换一条
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const hour = useMemo(() => Math.floor(Date.now() / 3_600_000), [virtualTime]);
    const key = !staticPreview && charId && enabled ? `${charId}|${hour}` : null;
    const note = useWidgetRead(key, async () => {
        const now = Date.now();
        const node = await readMemoryNote(charId!, now);
        return node ? memoryNoteView(node, now) : null;
    }, refresh => {
        const onChange = (event: Event) => {
            const changed = (event as CustomEvent<{ charId?: string }>).detail?.charId;
            if (!changed || changed === charId) refresh();
        };
        window.addEventListener(MEMORY_NODES_CHANGED, onChange);
        const offFocus = subscribeFocus(refresh);
        return () => { window.removeEventListener(MEMORY_NODES_CHANGED, onChange); offFocus(); };
    });
    if (staticPreview) return { status: 'ready', note: PREVIEW_MEMORY_NOTE };
    if (!char) return { status: 'noChar' };
    if (!enabled) return { status: 'off' };
    if (note === undefined) return { status: 'loading' };
    return note ? { status: 'ready', note } : { status: 'empty' };
}

/** 哔哔的最新动态和未读回复。哔哔写入会派发信号（含别的标签页），窗口回到前台也重读。 */
export function useFriendFeedDigest(staticPreview: boolean): FriendFeedWidgetDigest | undefined {
    const digest = useWidgetRead(staticPreview ? null : 'feed', readFriendFeedDigest, subscribeFriendFeed);
    return staticPreview ? PREVIEW_FRIEND_FEED : digest;
}

/** 最近学的课程。返回 null = 一门课都没有。 */
export function useStudyProgress(staticPreview: boolean): StudyProgressView | null | undefined {
    const view = useWidgetRead(staticPreview ? null : 'study', async () => {
        const digest = await readLatestCourseDigest();
        return digest ? studyProgressView(digest) : null;
    });
    return staticPreview ? PREVIEW_STUDY : view;
}

/** 最近玩的一局跑团。返回 null = 还没开过局。 */
export function useTrpgProgress(staticPreview: boolean): TrpgProgressView | null | undefined {
    const view = useWidgetRead(staticPreview ? null : 'trpg', async () => {
        const digest = await readLatestGameDigest();
        return digest ? trpgProgressView(digest) : null;
    });
    return staticPreview ? PREVIEW_TRPG : view;
}

/** 某个角色最近一局攻略。charId 为空时不读；返回 null = 这个角色没玩过。 */
export function useGuidebookProgress(charId: string | undefined, staticPreview: boolean): GuidebookProgressView | null | undefined {
    const view = useWidgetRead(staticPreview || !charId ? null : `guidebook|${charId}`, async () => {
        const session = await readLatestGuidebookSession(charId!);
        return session ? guidebookProgressView(session) : null;
    });
    return staticPreview ? PREVIEW_GUIDEBOOK : view;
}

/** 今天（设备时间）的 API 调用汇总。过了午夜自动换成新一天。 */
export function useApiUsageToday(staticPreview: boolean): ApiUsageDay | undefined {
    const dateKey = useLocalDateKey();
    const usage = useWidgetRead(staticPreview ? null : `api|${dateKey}`, () => readApiUsageDay(dateKey));
    return staticPreview ? PREVIEW_API_USAGE : usage;
}
