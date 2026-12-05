import React, { useRef, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';

export default function WardrobeConfirmAction({ label, confirm, children, disabled, onConfirm }: {
    label: string;
    confirm: string;
    children: React.ReactNode;
    disabled?: boolean;
    onConfirm: () => Promise<void>;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pending = useRef(false);
    const cancel = () => { if (!pending.current) setOpen(false); };
    useLocalBackHandler(() => { cancel(); return true; }, 65, open);

    const apply = async () => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        setError('');
        try {
            await onConfirm();
            setOpen(false);
        } catch (e) {
            setError(e instanceof Error ? e.message : '操作失败，请重试');
        } finally {
            pending.current = false;
            setBusy(false);
        }
    };

    if (!open) return <button type="button" className="is-danger" disabled={disabled} onClick={() => { setError(''); setOpen(true); }}>{label}</button>;
    return <div className="wardrobe-inline-confirm" role="group" aria-label={confirm}>
        <p>{children}</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" disabled={busy} onClick={cancel}>取消</button>
        <button type="button" className="is-danger" disabled={busy || disabled} onClick={apply}>{busy ? '处理中…' : confirm}</button>
    </div>;
}
