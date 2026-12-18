import React, { useState } from 'react';
import type { VRCardMeta } from '../../types';
import { stripLeakedAttrs } from '../../utils/vrWorld/leakedAttrs';

const PREVIEW_COUNT = 3;

export function VRFeedAnnotations({ meta, manageMode, onJump }: {
    meta: VRCardMeta;
    manageMode?: boolean;
    onJump: (novelId: string | undefined, segIdx: number) => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const notes: { id?: string; text: string; segIdx?: number }[] = meta.annotationRefs?.length
        ? meta.annotationRefs
        : (meta.annotationExcerpts ?? []).map(text => ({ text }));
    if (!notes.length) return null;

    const visible = expanded ? notes : notes.slice(0, PREVIEW_COUNT);
    return (
        <div className="mt-1 space-y-0.5">
            {visible.map(({ id, text, segIdx }, i) => {
                const note = stripLeakedAttrs(text);
                const style = 'block w-full text-left text-[10.5px] text-indigo-200/80 pl-2 border-l-2 border-amber-300/50 leading-snug';
                return segIdx != null && !manageMode ? (
                    <button type="button" key={id ?? i} onClick={() => onJump(meta.novelId, segIdx)}
                        className={style + ' active:opacity-60 hover:text-amber-100'}>
                        {note} <span className="text-amber-300/60">↗原文</span>
                    </button>
                ) : <div key={id ?? i} className={style}>{note}</div>;
            })}
            {!manageMode && notes.length > PREVIEW_COUNT && (
                <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}
                    className="min-h-8 px-2 text-[11px] text-amber-200/90 active:opacity-60">
                    {expanded ? '收起批注' : `展开其余 ${notes.length - PREVIEW_COUNT} 条批注`}
                </button>
            )}
        </div>
    );
}
