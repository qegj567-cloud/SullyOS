import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CharacterProfile } from '../../types';
import { useOS } from '../../context/OSContext';
import DateExtraEditor from './DateExtraEditor';

/** Key by character ID so leaving an editor flushes to the role that owned the draft. */
export default function DateSupplementField({ char, className, expandable = false }: {
    char: CharacterProfile;
    className: string;
    expandable?: boolean;
}) {
    const { updateCharacter } = useOS();
    const saved = char.dateStyleConfig?.extra || '';
    const [draft, setDraft] = useState(saved);
    const [expanded, setExpanded] = useState(false);
    const pending = useRef<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const update = useRef(updateCharacter);
    update.current = updateCharacter;
    const flush = useCallback(() => {
        clearTimeout(timer.current);
        const extra = pending.current;
        if (extra === null) return;
        pending.current = null;
        update.current(char.id, previous => ({ dateStyleConfig: { ...previous.dateStyleConfig, extra } }));
    }, [char.id]);
    useEffect(() => { if (pending.current === null) setDraft(saved); }, [saved]);
    useEffect(() => {
        const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', flush);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', flush);
            flush();
        };
    }, [flush]);
    const change = (text: string) => {
        setDraft(text);
        pending.current = text;
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, 500);
    };
    return <>
        <div className="relative">
            <textarea aria-label="自定义补充" value={draft} onChange={e => change(e.target.value)} onBlur={flush}
                rows={3} className={className} placeholder="例如：多些对白，少写心理活动。" />
            {expandable && <button type="button" aria-label="展开自定义补充" onClick={() => setExpanded(true)}
                className="absolute bottom-2 right-2 px-3 py-1.5 rounded-lg bg-white text-xs font-semibold text-primary shadow-sm">↗ 展开</button>}
        </div>
        <p className="date-writing__hint">自动保存到当前角色，从下一条回复起，每次见面都会使用。</p>
        {expanded && <DateExtraEditor value={draft} onChange={change} onClose={() => { flush(); setExpanded(false); }} />}
    </>;
}
