import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';

// A failed announcement must release the launcher without consuming the notice.
// Outside the startup queue (e.g. Settings or a design preview) just close it.
export const UpdateDialogExit = createContext<(() => void) | null>(null);

export function useUpdateDialog(onDone: () => void, onShown?: () => void) {
    const exit = useContext(UpdateDialogExit) ?? onDone;
    const callbacks = useRef({ exit, onShown });
    const dialog = useRef<HTMLDialogElement>(null);
    const shown = useRef(false);
    const aborted = useRef(false);
    useLayoutEffect(() => { callbacks.current = { exit, onShown }; });

    useEffect(() => {
        const node = dialog.current;
        if (aborted.current) return;
        const abort = () => {
            if (aborted.current) return;
            aborted.current = true;
            callbacks.current.exit();
        };
        // StrictMode can close and then re-open the same node before the old
        // native close event is dispatched. Ignore that stale event.
        const closed = () => { if (!node?.open) abort(); };
        try {
            node?.showModal();
            if (!node?.open) { abort(); return; }
        } catch (error) { console.warn('[更新弹窗] 打开失败，先进桌面', error); abort(); return; }
        node.addEventListener('close', closed);
        if (!shown.current) {
            shown.current = true;
            try { callbacks.current.onShown?.(); } catch { /* Analytics must never hold the dialog open. */ }
        }
        return () => {
            node.removeEventListener('close', closed);
            try { if (node.open) node.close(); } catch { /* Unmount also removes it from the top layer. */ }
        };
    }, []);
    return dialog;
}
