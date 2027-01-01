import React, { useEffect, useRef, useState } from 'react';
import type { ReceiptMonth, SignatureClaim } from '../../../utils/supportReceiptQuery';
import { useBillFields } from './ReceiptLookupForm';

export function ClaimName({ name, number, onHold, disabled }: { name: string; number: string; onHold: () => void; disabled: boolean }) {
    const hold = useRef<{ id: number; x: number; y: number; timer: number } | null>(null);
    function cancel() {
        if (hold.current) window.clearTimeout(hold.current.timer);
        hold.current = null;
    }
    useEffect(() => cancel, [name, disabled]);
    return <button className="feeding-claim-name" type="button" aria-label={'认领署名 ' + name}
        disabled={disabled} title="长按认领，或按回车键" aria-haspopup="dialog"
        onPointerDown={e => {
            cancel();
            if (!e.isPrimary || e.button !== 0 || disabled) return;
            hold.current = { id:e.pointerId, x:e.clientX, y:e.clientY, timer:window.setTimeout(() => {
                hold.current = null;
                onHold();
            }, 520) };
        }}
        onPointerMove={e => {
            const start = hold.current;
            if (start && (start.id !== e.pointerId || Math.hypot(e.clientX-start.x,e.clientY-start.y) > 9)) cancel();
        }}
        onPointerUp={cancel} onPointerCancel={cancel} onPointerLeave={cancel} onLostPointerCapture={cancel}
        onBlur={cancel} onContextMenu={e => e.preventDefault()}
        onClick={e => { if (!e.detail) onHold(); }}>
        <small>{number}</small><strong>{name}</strong>
    </button>;
}

export function ClaimDialog({ name, month, index, version, error, busy, onClose, onConfirm, onSubmit, onClear, children }: {
    children: React.ReactNode;
    name: string; month: ReceiptMonth; index: number | 'unsigned'; version: string; error: string; busy: boolean;
    onClose: () => void; onConfirm: () => void; onSubmit: (q: SignatureClaim) => void; onClear: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const unsigned = index === 'unsigned';
    const [confirmed, setConfirmed] = useState(unsigned);
    const [invalid, setInvalid] = useState('');
    function clear() { setInvalid(''); onClear(); }
    const { paymentFields, readPayment } = useBillFields(month, clear, setInvalid);
    const feedback = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (invalid || error) feedback.current?.scrollIntoView?.({block:'nearest'});
    }, [invalid,error]);
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        return () => node.close();
    }, []);
    return <dialog ref={dialog} className="feeding-dialog support-safe-dialog feeding-claim" aria-labelledby="claim-title"
        onCancel={e => { e.preventDefault(); onClose(); }}
        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
        <header><h2 id="claim-title">{confirmed ? '核对付款信息' : '确认要认领这个署名吗？'}</h2>
            <button type="button" onClick={onClose}>取消</button></header>
        <div className="feeding-dialog-scroll">
            <div className="feeding-claim-caption"><small>{month.slice(4)} 月 · {unsigned ? '未署名投喂' : 'Nº ' + String(index+1).padStart(3, '0')}</small>
                <strong>{unsigned ? '找回我的小名' : name}</strong></div>
            {confirmed && <form id="claim-form" className="feeding-form"
                onSubmit={e => {
                    e.preventDefault();
                    if (busy) return;
                    const clues = readPayment();
                    if (!clues) return;
                    onSubmit(unsigned ? { ...clues, unsigned: true } : { ...clues, index, version });
                }}>
                <fieldset disabled={busy} className="feeding-fields">{paymentFields}</fieldset>
                <p>时间和金额匹配后，会一并取回打赏备注。</p>
                {(invalid || error) && <div ref={feedback}>
                    <p role="alert">{invalid || error}</p>
                    {error && children}
                </div>}
            </form>}
        </div>
        <footer>{confirmed ? <button key="submit" form="claim-form" type="submit" disabled={busy} className="feeding-primary">{busy ? '正在核对…' : '确认认领'}</button>
            : <button key="confirm" type="button" className="feeding-primary" onClick={() => { setConfirmed(true); onConfirm(); }}>这是我！</button>}</footer>
    </dialog>;
}
