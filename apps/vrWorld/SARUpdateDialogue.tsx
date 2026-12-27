import React, { useRef, useState } from 'react';
import { SAR_UPDATE_NOTICES, type SARUpdateNotice } from '../../utils/vrWorld/sarUpdateNotices';
import { SARDialogueWindow } from './SARDialogueWindow';

const finalHint: Record<SARUpdateNotice, string> = {
    renovation: '知道啦',
    board: '进入布告板',
    cabinet: '进入异格陈列柜',
};

export function SARUpdateDialogue({ notice, onComplete }: { notice: SARUpdateNotice; onComplete: () => void }) {
    const [index, setIndex] = useState(0);
    const complete = useRef(false);
    // Long author notes use consecutive pages with the same expression, like daily dialogue.
    const lines = SAR_UPDATE_NOTICES[notice].flatMap(line =>
        (typeof line.text === 'string' ? [line.text] : line.text).map(text => ({ ...line, text })));
    const line = lines[index];
    const next = () => {
        if (complete.current) return;
        if (index < lines.length - 1) { setIndex(index + 1); return; }
        complete.current = true;
        onComplete();
    };
    const offset = line.emphasis ? line.text.indexOf(line.emphasis) : -1;
    const text = offset < 0 ? line.text : <>{line.text.slice(0, offset)}<strong>{line.emphasis}</strong>{line.text.slice(offset + line.emphasis!.length)}</>;
    return <SARDialogueWindow modal notice={notice} npc="caian" label={notice === 'renovation' ? '凯恩的更新通知' : '凯恩的优化通知'} stepKey={index}
        expression={line.expression} text={line.quoted ? <em>{text}</em> : text} onAdvance={next}
        hint={index === lines.length - 1 ? finalHint[notice] : undefined}/>;
}
