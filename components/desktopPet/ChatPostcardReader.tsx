import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowsClockwise, DownloadSimple, X } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import './ChatPostcardReader.css';

type ReaderProps = {
    source: string;
    title: string;
    archive: string;
    intro: string;
    note: string;
    names: string;
    date: string;
    souvenir: string;
    saving: boolean;
    save: () => void;
    close: () => void;
};

// Keep the reader outside the chat theme and its scroll container. Reuse the
// print source, so opening the card never assembles another portrait or rig.
export default function ChatPostcardReader(props: ReaderProps) {
    const { source, title, archive, intro, note, names, date, souvenir, saving, save, close } = props;
    const dialog = useRef<HTMLDialogElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const focus = useRef({ x: .5, y: .5 });
    const [url, setUrl] = useState('');
    const [back, setBack] = useState(false);
    const [zoom, setZoom] = useState(false);
    useModalOpenMarker(true);
    useLocalBackHandler(() => { close(); return true; }, 110);
    useLayoutEffect(() => {
        const target = dialog.current!;
        const image = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml' }));
        setUrl(image);
        try { target.showModal(); }
        catch { target.setAttribute('open', ''); }
        return () => {
            target.close?.();
            URL.revokeObjectURL(image);
        };
    }, [source]);

    // A tap on the inscription should still show the inscription after zooming.
    useLayoutEffect(() => {
        const pane = stage.current;
        if (!pane) return;
        if (!zoom) {
            pane.scrollLeft = pane.scrollTop = 0;
            return;
        }
        pane.scrollLeft = focus.current.x * pane.scrollWidth - pane.clientWidth / 2;
        pane.scrollTop = focus.current.y * pane.scrollHeight - pane.clientHeight / 2;
    }, [zoom]);
    function toggleZoom(e: React.MouseEvent<HTMLButtonElement>) {
        if (!zoom) {
            const rect = e.currentTarget.getBoundingClientRect();
            focus.current = e.detail && rect.width && rect.height
                ? { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height }
                : { x: .5, y: .5 };
        }
        setZoom(!zoom);
    }

    const stop = (e: React.SyntheticEvent) => e.stopPropagation();
    return createPortal(<dialog className="pet-postcard-reader" ref={dialog} aria-label={title + '明信片'}
        onPointerDown={stop} onPointerUp={stop} onPointerMove={stop} onPointerCancel={stop}
        onTouchStart={stop} onTouchEnd={stop} onContextMenu={stop}
        onClick={e => { stop(e); if (e.target === e.currentTarget) close(); }}
        onCancel={e => { e.preventDefault(); close(); }}
        onKeyDown={e => { stop(e); if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
        <header>
            <span>{title}</span>
            <button type="button" onClick={close} aria-label="关闭明信片"><X size={23} /></button>
        </header>
        <div ref={stage} className="pet-reader-stage" key={back ? 'back' : 'front'}
            onClick={e => { if (e.target === e.currentTarget) close(); }}>
            {back ? <article className="pet-reader-letter">
                <div className="pet-reader-postmark">{archive}</div>
                <h2>{title}</h2>
                <p className="pet-reader-intro">{intro}</p>
                {note && <p className="pet-reader-note">{note}</p>}
                <div className="pet-reader-signature">{names}<time>{date}</time></div>
                <p className="pet-reader-souvenir">随信附上 · {souvenir}</p>
            </article> :
                <button type="button" className="pet-reader-picture" aria-pressed={zoom}
                    aria-label={zoom ? '缩小明信片' : '放大明信片'} onClick={toggleZoom}>
                    {url && <img src={url} draggable={false} alt={title + '旅行明信片'} onError={() => { setZoom(false); setBack(true); }} />}
                </button>}
        </div>
        <footer>
            <button type="button" onClick={() => { setBack(!back); setZoom(false); }}>
                <ArrowsClockwise size={19} />{back ? '看正面' : '翻面'}
            </button>
            <button type="button" disabled={saving} onClick={save}>
                <DownloadSimple size={19} />{saving ? '导出中…' : '导出 PNG'}
            </button>
        </footer>
    </dialog>, document.body);
}
