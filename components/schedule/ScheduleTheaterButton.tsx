import React, { useEffect, useRef, useState } from 'react';
import type { ScheduleSlot } from '../../types';
import './ScheduleTheaterButton.css';

export default function ScheduleTheaterButton({ slot, future, onPlay, onPress, className }: {
    slot: ScheduleSlot;
    future: boolean;
    onPlay: () => void;
    onPress?: () => void;
    className?: string;
}) {
    const [hint, setHint] = useState(false);
    const timer = useRef<number>();
    useEffect(() => () => window.clearTimeout(timer.current), []);
    const cached = !!slot.theater?.lines.length;
    const label = future ? '还没到这个时间哦' : cached ? '重看小剧场' : '窥视这一刻';
    // 外面的 label 把空白边的点击转给按钮，点按区域变大而按钮本身不变；停住冒泡，免得同时触发外层卡片或日程行
    return <div className={`sully-schedule-play${className ? ` ${className}` : ''}`}>
        <label className="grid p-[5px] -m-[5px] cursor-pointer" onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}>
            <button type="button" title={label} aria-label={`${slot.startTime} ${slot.activity} · ${label}`}
                aria-disabled={future} data-cached={cached && !future}
                onPointerDown={event => { event.stopPropagation(); onPress?.(); }}
                onClick={event => {
                    event.stopPropagation();
                    if (!future) { onPlay(); return; }
                    setHint(true);
                    window.clearTimeout(timer.current);
                    timer.current = window.setTimeout(() => setHint(false), 1800);
                }}>{cached && !future ? '↻' : '▶'}</button>
        </label>
        {future && hint && <span role="status">{label}</span>}
    </div>;
}
