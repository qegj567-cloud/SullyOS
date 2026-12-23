import {useLayoutEffect, useState} from 'react';

// The foreground private chat owns the visible tail. Never send a Message, a
// streaming preview, or the contents of a notification to the floating stage.
type ChatView = {charId: string; waiting: boolean; messageId?: number};
let view: ChatView | undefined;
const listeners = new Set<(completedId?: number) => void>();

export function usePetChatView(charId: string | undefined, waiting: boolean, messageId?: number) {
    useLayoutEffect(() => {
        if (!charId) return;
        view = {charId, waiting, messageId};
        listeners.forEach(update => update());
    }, [charId, waiting, messageId]);
    useLayoutEffect(() => () => {
        if (!charId || view?.charId !== charId) return;
        view = undefined;
        listeners.forEach(update => update());
    }, [charId]);
}

// Only called on local success or when the matching final instant-chat
// segment settles. A typing indicator going out can also mean a cancellation.
export function notifyPetChatReply(charId: string, messageId?: number) {
    if (messageId === undefined || view?.charId !== charId || document.hidden) return;
    listeners.forEach(update => update(messageId));
}

type Activity = {waiting: boolean; reply: number; messageId?: number};
const idle: Activity = {waiting: false, reply: 0};
let sequence = 0;

export function usePetChatActivity(charId: string | undefined): Activity {
    const [activity, setActivity] = useState<{charId: string; value: Activity}>();
    useLayoutEffect(() => {
        if (!charId) {
            setActivity(undefined);
            return;
        }
        let pending: number | undefined;
        let delivered: number | undefined;
        let wasWaiting = false;
        const clear = () => {
            pending = undefined;
            wasWaiting = false;
            setActivity(undefined);
        };
        const update = (completedId?: number) => {
            if (document.hidden || view?.charId !== charId) return clear();
            if (view.waiting && !wasWaiting) pending = undefined;
            wasWaiting = view.waiting;
            if (completedId !== undefined && completedId > (delivered ?? 0)) pending = completedId;
            if (pending !== undefined && view.messageId !== undefined && view.messageId > pending) pending = undefined;
            // Delivery and the React commit can arrive in either order. Wait
            // for this exact bubble, including the stream-to-history handoff.
            if (pending !== undefined && !view.waiting && pending === view.messageId) {
                delivered = pending;
                pending = undefined;
                setActivity({charId, value: {waiting: false, reply: ++sequence, messageId: delivered}});
                return;
            }
            const {waiting, messageId} = view;
            setActivity(previous => previous?.charId === charId && previous.value.waiting === waiting
                && (!previous.value.reply || previous.value.messageId === messageId)
                ? previous : {charId, value: {waiting, reply: 0}});
        };
        // A restored WebView may send only pageshow or resume. A previously
        // committed reply must not play when a history refresh catches up.
        const onVisibility = () => {
            clear();
            if (!document.hidden) update();
        };
        listeners.add(update);
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('resume', onVisibility);
        window.addEventListener('pageshow', onVisibility);
        update();
        return () => {
            listeners.delete(update);
            document.removeEventListener('visibilitychange', onVisibility);
            document.removeEventListener('resume', onVisibility);
            window.removeEventListener('pageshow', onVisibility);
        };
    }, [charId]);
    return activity && activity.charId === charId ? activity.value : idle;
}
