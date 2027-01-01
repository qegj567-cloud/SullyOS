import React, { useLayoutEffect, useRef, useState } from 'react';
import { CalendarBlank, CaretDown } from '@phosphor-icons/react';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import type { ReceiptMonth } from '../../../utils/supportReceiptQuery';
import './BillTimePicker.css';

const ROW = 44;
const numbers = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const hours = numbers.slice(0, 24);

// Calendar labels only. The Worker converts the stored payment to the selected bill zone.
function billDates(month: ReceiptMonth, overseas: boolean) {
    const year = Number(month.slice(0, 4));
    const m = Number(month.slice(4));
    const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
    // A payment near midnight in Beijing may be on an adjacent date abroad.
    return Array.from({ length: days + (overseas ? 2 : 0) }, (_, i) =>
        new Date(Date.UTC(year, m - 1, i + (overseas ? 0 : 1))).toISOString().slice(0, 10));
}

function dateLabel(date: string) {
    return Number(date.slice(5, 7)) + '月' + date.slice(8) + '日';
}

function position(node: HTMLDivElement, size: number) {
    return Math.max(0, Math.min(size - 1, Math.round(node.scrollTop / ROW)));
}

function Wheel({ label, values, initial, wheelRef, format = v => v }: {
    label: string; values: string[]; initial: string; wheelRef: React.RefObject<HTMLDivElement>;
    format?: (value: string) => string;
}) {
    const [index, setIndex] = useState(() => Math.max(0, values.indexOf(initial)));
    function move(next: number) {
        const i = Math.max(0, Math.min(values.length - 1, next));
        wheelRef.current!.scrollTop = i * ROW;
        setIndex(i);
    }
    const isDate = format === dateLabel;
    return <div className="bill-wheel" ref={wheelRef} role="spinbutton" tabIndex={0} aria-label={label}
        aria-valuemin={isDate ? 1 : 0} aria-valuemax={values.length - (isDate ? 0 : 1)}
        aria-valuenow={isDate ? index + 1 : index} aria-valuetext={isDate ? values[index] : format(values[index])}
        onScroll={e => setIndex(position(e.currentTarget, values.length))}
        onKeyDown={e => {
            const steps: Record<string, number> = { ArrowUp: -1, ArrowDown: 1, PageUp: -5, PageDown: 5, Home: -values.length, End: values.length };
            if (Object.hasOwn(steps, e.key)) { e.preventDefault(); move(index + steps[e.key]); }
        }}>
        {values.map((value, i) => <span aria-hidden="true" key={value} data-value={value} className={i === index ? 'selected' : ''}
            onClick={() => move(i)}>{format(value)}</span>)}
    </div>;
}

function BillClock({ month, zone, value, onDone }: {
    month: ReceiptMonth; zone: string; value: string; onDone: (stamp?: string) => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const day = useRef<HTMLDivElement>(null);
    const hour = useRef<HTMLDivElement>(null);
    const minute = useRef<HTMLDivElement>(null);
    const dates = billDates(month, zone !== 'Asia/Shanghai');
    const initialDate = value.slice(0, 10) || month.slice(0, 4) + '-' + month.slice(4) + '-01';
    const initialHour = value.slice(11, 13) || '12';
    const initialMinute = value.slice(14) || '00';
    useLayoutEffect(() => {
        const modal = dialog.current!;
        modal.showModal();
        day.current!.scrollTop = Math.max(0, dates.indexOf(initialDate)) * ROW;
        hour.current!.scrollTop = Number(initialHour) * ROW;
        minute.current!.scrollTop = Number(initialMinute) * ROW;
        return () => modal.close();
    }, []);
    useLocalBackHandler(() => { onDone(); return true; }, 106);
    function confirm() {
        // Read the visible rows even if a final momentum scroll event has not fired yet.
        const date = dates[position(day.current!, dates.length)];
        const hh = hours[position(hour.current!, hours.length)];
        const mm = numbers[position(minute.current!, numbers.length)];
        onDone(date + 'T' + hh + ':' + mm);
    }
    return <dialog className="bill-clock support-safe-dialog" ref={dialog} aria-label="选择付款时间"
        onCancel={e => { e.stopPropagation(); e.preventDefault(); onDone(); }}
        onKeyDown={e => {
            e.stopPropagation();
            if (e.key === 'Escape') { e.preventDefault(); onDone(); }
            if (e.key === 'Enter' && (e.target as Element).getAttribute('role') === 'spinbutton') { e.preventDefault(); confirm(); }
        }}>
        <div className="bill-clock-title">选择付款时间</div>
        <p>按账单上下滑动或点选，忽略秒数</p>
        <div className="bill-columns" aria-hidden="true"><span>日期</span><span>时</span><span>分</span></div>
        <div className="bill-columns bill-wheels" style={{ '--bill-row': ROW + 'px' } as React.CSSProperties}>
            <Wheel label="付款日期" wheelRef={day} values={dates} initial={initialDate} format={dateLabel} />
            <Wheel label="小时" wheelRef={hour} values={hours} initial={initialHour} />
            <Wheel label="分钟" wheelRef={minute} values={numbers} initial={initialMinute} />
        </div>
        <div className="bill-clock-actions">
            <button type="button" onClick={() => onDone()}>取消</button>
            <button type="button" className="feeding-primary" onClick={confirm}>确认时间</button>
        </div>
    </dialog>;
}

export default function BillTimePicker({ month, zone, value, onChange }: {
    month: ReceiptMonth; zone: string; value: string; onChange: (stamp: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const displayId = React.useId();
    return <div className="bill-time">账单付款时间
        <button type="button" ref={trigger} aria-label="账单付款时间" aria-describedby={displayId} aria-haspopup="dialog" aria-expanded={open}
            className="bill-trigger" onClick={() => setOpen(true)}>
            <CalendarBlank size={20} />
            <span id={displayId}>{value ? value.slice(0, 4) + '年' + dateLabel(value.slice(0, 10)) + '　' + value.slice(11) : '选择日期、小时和分钟'}</span>
            <CaretDown size={16} />
        </button>
        {open && <BillClock month={month} zone={zone} value={value} onDone={stamp => {
            setOpen(false);
            if (stamp) onChange(stamp);
            trigger.current?.focus({ preventScroll: true });
        }} />}
    </div>;
}
