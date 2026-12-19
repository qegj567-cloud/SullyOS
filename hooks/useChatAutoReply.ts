import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import type { ChatDraft } from './useChatDraft';

export const CHAT_AUTO_REPLY_DELAY_MS = 2000;

interface Options {
    enabled: boolean;
    conversationId: string | null;
    active: boolean;
    blocked: boolean;
    draft?: ChatDraft;
    generating: boolean;
    onGenerate: () => void;
}

const newWork = () => ({ pending: false, sends: new Set<symbol>(), cancelVersion: 0 });

/** 只处理本次聊天实际发送的消息；历史加载、切角色和取消都不会补触发。 */
export function useChatAutoReply(options: Options) {
    const current = useRef(options);
    useLayoutEffect(() => { current.current = options; });
    const workRef = useRef(newWork());
    const [revision, refresh] = useReducer(n => n + 1, 0);
    const [seconds, setSeconds] = useState<number | null>(null);
    const [visible, setVisible] = useState(() => !document.hidden);

    // The composer owns its focus UI. Don't re-render the whole conversation
    // while the keyboard opens unless there is a countdown to pause or resume.
    const inputFocused = useRef(false);
    const onInputFocusChange = useCallback((focused: boolean) => {
        if (inputFocused.current === focused) return;
        inputFocused.current = focused;
        if (workRef.current.pending) refresh();
    }, []);

    const cancel = useCallback(() => {
        const work = workRef.current;
        work.pending = false;
        work.cancelVersion++;
        setSeconds(null);
        refresh();
    }, []);

    useLayoutEffect(() => {
        workRef.current = newWork();
        setSeconds(null);
        refresh();
        return () => { workRef.current = newWork(); };
    }, [options.conversationId, options.enabled, options.active]);

    // 手动闪电、重生成或其他生成入口已经接手时，取消尚未执行的自动回复。
    useLayoutEffect(() => {
        if (options.generating) cancel();
    }, [options.generating, cancel]);

    useEffect(() => {
        const onVisibility = () => setVisible(!document.hidden);
        document.addEventListener('visibilitychange', onVisibility);
        return () => document.removeEventListener('visibilitychange', onVisibility);
    }, []);

    // 从发送开始就暂停计时，直到图片处理、落库和聊天刷新都结束。
    // 返回的完成函数绑定本次会话；切走或取消后，晚到的结果不会重新启动倒计时。
    const beginSend = useCallback((conversationId: string | null) => {
        if (!current.current.enabled || !current.current.active || conversationId !== current.current.conversationId) {
            return (_sent: boolean) => {};
        }
        const work = workRef.current;
        const token = Symbol();
        const version = work.cancelVersion;
        work.sends.add(token);
        setSeconds(null);
        refresh();
        return (sent: boolean) => {
            if (workRef.current !== work || !work.sends.delete(token)) return;
            if (sent && version === work.cancelVersion) work.pending = true;
            refresh();
        };
    }, []);

    // Only changes between empty and nonempty drafts can affect a pending
    // countdown. While editing, blur already schedules the readiness check.
    useEffect(() => {
        const draft = options.draft;
        if (!draft || !workRef.current.pending || inputFocused.current) return;
        let hadText = draft.hasText();
        return draft.subscribe(() => {
            const hasText = draft.hasText();
            if (hasText !== hadText) refresh();
            hadText = hasText;
        });
    }, [revision, options.draft]);

    useEffect(() => {
        const work = workRef.current;
        const ready = () => {
            const latest = current.current;
            return workRef.current === work && work.pending && work.sends.size === 0
                && latest.enabled && latest.active && !latest.blocked && !inputFocused.current && !latest.draft?.hasText() && !latest.generating
                && !document.hidden;
        };
        if (!visible || !ready()) {
            setSeconds(null);
            return;
        }
        setSeconds(2);
        const tick = window.setTimeout(() => { if (ready()) setSeconds(1); }, 1000);
        const timer = window.setTimeout(() => {
            if (!ready()) return;
            cancel();
            current.current.onGenerate();
        }, CHAT_AUTO_REPLY_DELAY_MS);
        return () => { window.clearTimeout(tick); window.clearTimeout(timer); };
    }, [revision, visible, options.enabled, options.active, options.blocked, options.draft, options.generating, options.conversationId, cancel]);

    return { seconds, beginSend, cancel, inputFocused, onInputFocusChange };
}
