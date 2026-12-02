import React, { useEffect, useRef } from 'react';

export default function ContractEntryRow({ id, title, onOptions, children }: {
    id: string; title: string; onOptions: () => void; children: React.ReactNode;
}) {
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const origin = useRef({ x: 0, y: 0 });
    const cancel = () => clearTimeout(timer.current);
    useEffect(() => cancel, []);
    return <article className="tc-row" id={id} tabIndex={0} aria-label={title + '，条目操作'} aria-haspopup="dialog"
        onContextMenu={e => { e.preventDefault(); cancel(); onOptions(); }}
        onKeyDown={e => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
                e.preventDefault(); onOptions();
            }
        }}
        onPointerDown={e => {
            cancel();
            if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('button,summary,input,label')) return;
            origin.current = { x: e.clientX, y: e.clientY };
            timer.current = setTimeout(onOptions, 500);
        }}
        onPointerMove={e => {
            if (Math.hypot(e.clientX - origin.current.x, e.clientY - origin.current.y) > 9) cancel();
        }}
        onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}>{children}</article>;
}
