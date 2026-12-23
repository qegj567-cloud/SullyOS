import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { CharacterProfile, SuspendedDate } from '../types';
import { subscribeCloudGenJobs } from '../utils/cloudGen/registry';
import { findRestorableDate, getOpenMeeting, hasDateCloudScene } from '../utils/dateCloudScene';

/**
 * 挂起的见面。存在内存里；启动后如果还有一场在等云端回复（或回复到了还没看），从登记表还原一条，
 * 顶部的「见面中」条随之出现，不自动打开见面。规则见 docs/date-leave-reminder.md。
 */
export function useSuspendedDate({ isDataLoaded, charactersRef, isDateAppOpen, openDate, notify }: {
    isDataLoaded: boolean;
    charactersRef: RefObject<CharacterProfile[]>;
    isDateAppOpen: () => boolean;
    openDate: () => void;
    notify: (message: string) => void;
}) {
    const [suspendedDate, setSuspendedDate] = useState<SuspendedDate | null>(null);
    const suspendedDateRef = useRef(suspendedDate);
    suspendedDateRef.current = suspendedDate;

    // 挂起由 DateApp 卸载时调用，不负责导航：用户已经在去别处的路上了。
    const suspendDate = useCallback((info: SuspendedDate) => {
        suspendedDateRef.current = info;
        setSuspendedDate(info);
    }, []);
    const takeSuspendedDate = useCallback(() => {
        const taken = suspendedDateRef.current;
        suspendedDateRef.current = null;
        setSuspendedDate(null);
        return taken;
    }, []);

    useEffect(() => {
        if (!isDataLoaded || suspendedDateRef.current) return;
        const restored = findRestorableDate(charactersRef.current ?? []);
        if (restored) suspendDate(restored);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDataLoaded]);

    // 还原出来的只在快照还在时有效：角色被删、回复落地时判定作废，都会让它消失；过期没有事件，回到前台时再看一次。
    const restoredJobId = suspendedDate?.restoredJobId;
    useEffect(() => {
        if (!restoredJobId) return;
        const check = () => {
            if (suspendedDateRef.current?.restoredJobId === restoredJobId && !hasDateCloudScene(restoredJobId)) takeSuspendedDate();
        };
        const unsubscribe = subscribeCloudGenJobs(check);
        document.addEventListener('visibilitychange', check);
        return () => { unsubscribe(); document.removeEventListener('visibilitychange', check); };
    }, [restoredJobId, takeSuspendedDate]);

    // 点完成通知冷启动时，数据可能还没读完：先记着是谁的，等上面还原好了再打开。
    const [openRequested, setOpenRequested] = useState<string | null>(null);
    const openDateReply = useCallback((charId: string) => setOpenRequested(charId), []);
    useEffect(() => {
        if (!isDataLoaded || !openRequested) return;
        setOpenRequested(null);
        if (getOpenMeeting() === openRequested) return; // 人已经在这一场里
        const suspended = suspendedDateRef.current;
        if (suspended ? suspended.charId !== openRequested : isDateAppOpen()) {
            // 挂着或正进行着别的见面：不打断，回复在那个角色的见面记录里
            const name = charactersRef.current?.find(c => c.id === openRequested)?.name;
            notify(`${name ? `${name}的` : ''}回复已存入见面记录`);
            return;
        }
        // 几个角色都留着快照时，启动只还原最近的一场，点到的这一场在这里补上
        const own = suspended ? null : findRestorableDate((charactersRef.current ?? []).filter(c => c.id === openRequested));
        if (own) suspendDate(own);
        openDate();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDataLoaded, openRequested]);

    return { suspendedDate, suspendedDateRef, suspendDate, takeSuspendedDate, openDateReply };
}
