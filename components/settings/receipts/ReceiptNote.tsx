import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowsOutSimple, Check } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import './ReceiptNote.css';

export default function ReceiptNote({ label, value, onChange, placeholder, fits = true }: {
    label: string; value: string; onChange: (text: string) => void; placeholder: string; fits?: boolean;
}) {
    const [expanded, setExpanded] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);
    const inline = useRef<HTMLTextAreaElement>(null);
    const editor = useRef<HTMLTextAreaElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const selection = useRef([0,0]);
    function close() {
        const field = editor.current;
        if (field) inline.current?.setSelectionRange(field.selectionStart, field.selectionEnd);
        dialog.current?.close();
        setExpanded(false);
        trigger.current?.focus({preventScroll:true});
    }
    useLocalBackHandler(() => { close(); return true; }, 105, expanded);
    useLayoutEffect(() => {
        if (!expanded) return;
        dialog.current?.showModal();
        editor.current?.focus({preventScroll:true});
        editor.current?.setSelectionRange(selection.current[0], selection.current[1]);
    }, [expanded]);
    const props = { value, placeholder, onChange:(event:React.ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value) };
    return <div className="receipt-note-field">
        <textarea {...props} rows={4} ref={inline} aria-label={label} />
        <button className="receipt-note-expand" type="button" ref={trigger} aria-label={'展开编辑'+label} onClick={()=>{
            if (inline.current) selection.current = [inline.current.selectionStart, inline.current.selectionEnd];
            setExpanded(true);
        }}><ArrowsOutSimple size={16}/>展开</button>
        {expanded && <dialog ref={dialog} className="receipt-note-full" aria-label={'全屏编辑'+label}
            onCancel={e=>{ e.preventDefault(); e.stopPropagation(); close(); }}>
            <header><h2>{label}</h2><button type="button" onClick={close}><Check size={17}/>完成</button></header>
            <textarea ref={editor} aria-label={'编辑'+label} {...props}/>
            <div aria-live="polite">{!fits && '寄语放不下了，请精简文字或减少换行。'}<span>{Array.from(value).length} 字</span></div>
        </dialog>}
    </div>;
}
