import React, { useEffect, useRef, useState } from 'react';
import type { BankTransaction, LifeRecord, LifeRecordSettings } from '../../types';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { parseLedgerAmount, transactionType } from '../../utils/bankLedger';
import { countsAsWorkout, LIFE_MODULE_LABELS } from '../../utils/lifeRecords';
import { DIET_METRIC_DEFS, normalizeVisibleDietMetrics } from '../../utils/lifeAiParser';
import { LifeIcons } from './OrnatePrimitives';
import './LifeRecordEditor.css';
import { isRecordableLifeDate, parseLocalDateKey } from '../../utils/localDate';
import { MEAL_SLOTS } from './DietModuleCard';
import { calcDurationMinutes } from './HydrationSleepSection';

// Small stationery illustration. All colours except the yolk follow the active diary theme.
function MealIllustration() {
    return <svg aria-hidden="true" className="lf-edit-art" viewBox="0 0 124 86" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g transform="rotate(-12 60 41)">
            <rect x="17" y="22" width="82" height="49" rx="7" fill="var(--lf-rule)" />
            <path d="M22 32h72M22 46h72M22 60h72M33 24v45M49 24v45M65 24v45M81 24v45" stroke="white" strokeWidth="2" opacity=".68"/>
        </g>
        <circle cx="61" cy="45" r="32" fill="var(--lf-rule-strong)" />
        <circle cx="61" cy="41" r="32" fill="white" stroke="var(--lf-rule-strong)" strokeWidth="1.6" />
        <circle cx="61" cy="41" r="26" stroke="var(--lf-rose)" strokeDasharray="1.8 4" strokeWidth="2.3" />
        <g transform="rotate(16 60 40)">
            <path d="M47 55V36c-6-6 0-13 13-13s19 7 13 13v19q0 4-4 4H51q-4 0-4-4Z" fill="#ffdfab" stroke="#dba26f" strokeWidth="1.8" />
            <path d="M49 39c1-6 8-12 15-8 9 4 3 10 8 14 4 5-4 12-11 9-5-3-13 4-14-6-.3-3 1-6 2-9Z" fill="white"/>
            <circle cx="59" cy="42" r="6.9" fill="#ffc14f"/><path d="M55 41q.5-2 3-3" stroke="#fff3bf" strokeWidth="1.8"/>
        </g>
        <g stroke="var(--lf-crimson)" strokeWidth="2.3">
            <path d="m19 21 2 11q1 5 6 4t4-6l-2-11m-5 1 2 11m1 5 6 28" />
            <path d="M104 17c-4 1-10 11-8 17q2 4 5 3l-5 28m5-28c9-1 9-20 3-20Z" fill="var(--lf-chip-bg)" />
        </g>
        <path d="M35 9v8m-4-4h8m65 42v10m-5-5h10M9 45v6m-3-3h6" stroke="var(--lf-rose)" strokeWidth="2"/>
    </svg>;
}

const mealLabels = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' };

function MealFields({ second, initial, metrics, split }: {
    second?: boolean; initial: LifeRecord['payload']; metrics: string[]; split: boolean;
}) {
    const prefix = second ? 'second' : '';
    const [slot, setSlot] = useState<string>(second ? '' : initial.mealSlot || '');
    const label = second ? '第二餐' : split ? '第一餐' : '餐次';
    const visible = DIET_METRIC_DEFS.filter(m => metrics.includes(m.key));
    return <fieldset className="lf-edit-meal" hidden={second && !split} disabled={second && !split}>
        <div className="lf-edit-meal-head">
            <strong>{label}</strong>
            <div role="group" aria-label={split ? label + '餐次' : label} className="lf-edit-slots">
                {MEAL_SLOTS.map(s => <button key={s.key} type="button" aria-pressed={slot === s.key}
                    onClick={() => setSlot(slot === s.key ? '' : s.key)}>{mealLabels[s.key]}</button>)}
            </div>
        </div>
        <input type="hidden" name={prefix + 'slot'} value={slot} />
        <textarea required rows={2} name={prefix + 'text'} aria-label={second ? '第二餐内容' : '餐食内容'}
            placeholder={second ? '请填写第二餐内容' : '请填写餐食内容'} defaultValue={second ? '' : initial.text} />
        {!!visible.length && <div className="lf-edit-metrics">
            {visible.map(m => <label key={m.key}>
                <span>{m.shortLabel}</span>
                <input name={prefix + m.key} type="number" inputMode="decimal" min={0} max={50000} step="any"
                    placeholder="—" defaultValue={second ? '' : initial.metrics?.[m.key] ?? ''} />
                <small>{m.unit}</small>
            </label>)}
        </div>}
    </fieldset>;
}

type EditTarget = LifeRecord | BankTransaction;
interface Props {
    item: EditTarget;
    settings: LifeRecordSettings | null;
    onClose: () => void;
    onSave: (item: EditTarget, second?: LifeRecord) => Promise<void>;
}

export default function LifeRecordEditor({ item, settings, onClose, onSave }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const [split, setSplit] = useState(false);
    const today = useLocalDateKey();
    const [dateKey, setDateKey] = useState('module' in item ? item.date : item.dateStr);
    const day = parseLocalDateKey(dateKey);
    const dateLabel = day
        ? day.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) + ' · 周' + '日一二三四五六'[day.getDay()]
        : '选择日期';
    const record = 'module' in item ? item : undefined;
    const module = record?.module || 'expense';
    const data = record?.payload || {};
    const tracker = settings?.customTrackers?.find(t => t.id === data.trackerId);
    const metrics = normalizeVisibleDietMetrics(settings?.dietVisibleMetrics);
    useEffect(() => {
        const el = dialog.current!;
        el.querySelector('h3')?.setAttribute('autofocus', '');
        el.showModal();
        // Only respond to viewport/layout changes. Typing does not update React state.
        const scroll = el.querySelector<HTMLElement>('.lf-edit-scroll')!;
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
            const focus = document.activeElement;
            if (focus instanceof HTMLElement && scroll.contains(focus) && focus.matches('input, textarea, select')) {
                focus.scrollIntoView({ block: 'nearest' });
            }
        });
        observer?.observe(scroll);
        return () => { observer?.disconnect(); el.close(); };
    }, []);
    useLocalBackHandler(() => { if (!saving) onClose(); return true; }, 115);

    const submit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving) return;
        const form = new FormData(event.currentTarget);
        const value = (key: string) => String(form.get(key) || '').trim();
        const date = value('date');
        const fail = (msg: string) => setError(msg);
        if (!isRecordableLifeDate(date)) return fail('请选择今天或更早的日期');
        const payload = { ...data };
        let second: LifeRecord | undefined;
        switch (module) {
            case 'diet': {
                const meal = (prefix: string) => {
                    const values = prefix ? {} : { ...data.metrics };
                    for (const key of metrics) {
                        const text = value(prefix + key);
                        if (!text) delete values[key];
                        else values[key] = Number(text);
                    }
                    return { text: value(prefix + 'text'), mealSlot: value(prefix + 'slot') || undefined, metrics: values };
                };
                if (!value('text') || (split && !value('secondtext'))) return fail('请填写每餐的内容');
                Object.assign(payload, meal(''));
                if (split) second = {
                    id: 'life-' + crypto.randomUUID(), date, timestamp: Date.now(), module: 'diet', kind: 'meal',
                    payload: { ...meal('second'), source: 'manual' }, recordedBy: 'user', reviewStatus: 'confirmed',
                };
                break;
            }
            case 'exercise':
                if (!value('activity')) return fail('请填写运动项目');
                payload.activity = value('activity');
                payload.duration = value('duration') || undefined;
                payload.activeKcal = Number(value('activeKcal')) || undefined;
                payload.steps = Number(value('steps')) || undefined;
                payload.countsAsWorkout = form.has('count');
                break;
            case 'med':
                if (!value('name')) return fail('请填写药名');
                payload.name = value('name');
                payload.time = value('time') || undefined;
                payload.dosage = value('dosage') || undefined;
                if (payload.name !== data.name) delete payload.planId;
                break;
            case 'water':
                payload.amountMl = Number(value('amountMl'));
                payload.drinkType = value('drinkType') || undefined;
                break;
            case 'sleep': {
                const start = value('sleepAt'), end = value('wakeAt');
                payload.note = value('note');
                payload.sleepAt = start || undefined;
                payload.wakeAt = end || undefined;
                const changed = start !== (data.sleepAt || '') || end !== (data.wakeAt || '');
                if (changed && !!start !== !!end) return fail('请同时填写入睡和起床时间');
                payload.durationMin = changed && start && end ? calcDurationMinutes(start, end) : Number(value('durationMin')) || undefined;
                if (changed && start && !payload.durationMin) return fail('请核对入睡和起床时间');
                if (!payload.note && !payload.durationMin) return fail('请填写睡眠情况或时长');
                break;
            }
            case 'custom':
                if (record?.kind !== 'check') {
                    if (!value('value')) return fail('请填写记录值');
                    payload.value = record?.kind === 'number' ? Number(value('value')) : value('value');
                }
                break;
        }
        let next: EditTarget;
        if ('module' in item) next = { ...item, date, payload };
        else {
            const amount = parseLedgerAmount(value('amount'));
            if (amount === null || !value('note')) return fail('请填写正数金额（最多两位小数）和备注');
            next = { ...item, amount, dateStr: date, type: value('type') === 'income' ? 'income' : 'expense', note: value('note') };
        }
        setSaving(true);
        try { await onSave(next, second); }
        catch { setSaving(false); fail('未能保存，请重试。若记录已在别处更改，请重新打开核对。'); }
    };

    const field = (label: string, name: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
        <label className="flex flex-col min-w-0 gap-1">{label}
            <input name={name} defaultValue={data[name] ?? ''} className="lf-edit-input w-full min-w-0" {...props} />
        </label>;
    return <dialog ref={dialog} aria-label="编辑生活记录" onCancel={e => { e.preventDefault(); if (!saving) onClose(); }}
        className="lf-edit" onClick={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
        <form onSubmit={submit}>
            <div className="lf-edit-scroll">
                <header>
                    <h3 tabIndex={-1}>{module !== 'diet' && LifeIcons[module]()}编辑{LIFE_MODULE_LABELS[module]}记录</h3>
                    <label className="lf-edit-date">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                            <rect x="3" y="5" width="18" height="16" rx="4"/><path d="M7.5 3v4m9-4v4M3 10h18m-13 5h2" />
                        </svg>
                        {dateLabel}
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="m2 4 4 4 4-4"/></svg>
                        <input type="date" aria-label="记录日期" name="date" required max={today} value={dateKey}
                            onChange={e => setDateKey(e.target.value)} onClick={e => {
                                try { e.currentTarget.showPicker?.(); } catch { /* Native picker remains available. */ }
                            }}/>
                    </label>
                    {module === 'diet' && <MealIllustration />}
                </header>
                <div className="lf-edit-fields">
                    {module === 'diet' && <>
                        <MealFields initial={data} metrics={metrics} split={split} />
                        <div className="lf-edit-split">
                            <label className="lf-edit-toggle">
                                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                                    <circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="m8.5 8 12 11M8.5 16l12-11"/>
                                </svg>
                                拆成两餐
                                <input type="checkbox" checked={split} onChange={e => setSplit(e.target.checked)} />
                            </label>
                            {split && <p>请将第二餐内容移至下方。原图和营养数据保留在第一餐。</p>}
                        </div>
                        <MealFields second initial={data} metrics={metrics} split={split} />
                    </>}
                    {module === 'exercise' && record && <>
                        {field('运动项目', 'activity', { required: true })}
                        {field('时长', 'duration')}
                        <div className="grid grid-cols-2 gap-3">
                            {field('步数', 'steps', { type: 'number', min: 0 })}
                            {field('活动消耗 (kcal)', 'activeKcal', { type: 'number', min: 0, step: 'any' })}
                        </div>
                        <label className="lf-edit-toggle">计入周目标 1 次<input type="checkbox" name="count" defaultChecked={countsAsWorkout(record)} /></label>
                    </>}
                    {module === 'med' && <>
                        {field('药名', 'name', { required: true })}
                        {field('时间', 'time', { type: 'time' })}
                        {field('剂量', 'dosage')}
                        <p>仅修改本次记录。更改药名后会重新匹配计划。</p>
                    </>}
                    {module === 'water' && <>
                        {field('饮品', 'drinkType')}
                        {field('饮用量 (ml)', 'amountMl', { type: 'number', required: true, min: 1 })}
                    </>}
                    {module === 'sleep' && <>
                        <div className="grid grid-cols-2 gap-3">
                            {field('入睡', 'sleepAt', { type: 'time' })}
                            {field('起床', 'wakeAt', { type: 'time' })}
                        </div>
                        {field('睡眠分钟数（更改时段后自动重算）', 'durationMin', { type: 'number', min: 1, max: 1440 })}
                        {field('睡眠情况', 'note')}
                    </>}
                    {module === 'custom' && record?.kind !== 'check' && (tracker?.kind === 'choice'
                        ? <select name="value" aria-label="状态" className="lf-edit-input w-full" defaultValue={data.value}>
                            {tracker.choices?.map(option => <option key={option}>{option}</option>)}
                        </select> : field(data.name || '记录值', 'value', { required: true, type: record?.kind === 'number' ? 'number' : 'text', step: 'any' }))}
                    {'dateStr' in item && <>
                        <select name="type" aria-label="收支类型" defaultValue={transactionType(item)} className="lf-edit-input w-full">
                            <option value="expense">支出</option><option value="income">收入</option>
                        </select>
                        {field('金额', 'amount', { inputMode: 'decimal', defaultValue: item.amount, required: true })}
                        {field('备注', 'note', { defaultValue: item.note, required: true })}
                    </>}
                </div>
            </div>
            {error && <p className="lf-edit-error" role="alert">{error}</p>}
            <footer>
                <button type="button" disabled={saving} onClick={onClose}>取消</button>
                <button type="submit" disabled={saving}>
                    <svg aria-hidden width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m4 10 4 4 8-9"/></svg>
                    {saving ? '保存中…' : split ? '保存两餐' : '保存修改'}
                </button>
            </footer>
        </form>
    </dialog>;
}
