import React, { useMemo, useState, useSyncExternalStore } from 'react';
import type { LifeRecordSettings, LifeReminderChoice } from '../../types';
import { useOS } from '../../context/OSContext';
import { isAmsg2EnabledForChar } from '../../utils/amsg2Tasks';
import { trackDiaryEvent } from '../../utils/analytics';
import {
    DEFAULT_WATER_REMINDER, LIFE_REMINDER_DEFAULT_TEXT, LIFE_REMINDER_TEXT_MAX, WATER_REMINDER_INTERVALS,
    waterReminderTimes, type LifeReminderType,
} from '../../utils/lifeReminderCore';
import { isLifeReminderScheduled, subscribeLifeReminderMarks } from '../../utils/lifeReminderMarks';
import { checkLifeReminderReadiness } from '../../utils/lifeReminders';
import { SESSION_SPACE_ID } from '../../utils/userSpaces';

const NOT_READY = {
    'no-worker': '请先在「设置 → 主动消息 2.0」完成连接',
    'worker-outdated': '请先在「设置 → 主动消息 2.0」点击「更新 Worker」',
    unreachable: '暂时无法连接 Worker，请稍后重试',
} as const;

const muted = { color: 'var(--lf-muted)' };
const pickStyle = { background: 'var(--lf-chip-bg)', border: '1px solid var(--lf-rule)', color: 'var(--lf-crimson)' };
const pickClass = 'text-xs px-2 py-1 rounded-full outline-none font-bold min-w-0';

interface FieldProps {
    type: LifeReminderType;
    /** 提醒编号里空间之后的那一段，如 `med:计划编号`。 */
    idTail: string;
    label: string;
    value: LifeReminderChoice | undefined;
    onChange: (next: LifeReminderChoice | undefined) => Promise<unknown>;
    /** 角色来说时每天最多几次，一次以上才提示用量。 */
    perDay?: number;
    children?: React.ReactNode;
}

/** 到点提醒的开关、发送方和应用通知文案。用药、饮水共用，见 docs/life-reminders.md。 */
const LifeReminderField: React.FC<FieldProps> = ({ type, idTail, label, value, onChange, perDay = 1, children }) => {
    const { characters, addToast } = useOS();
    const [checking, setChecking] = useState(false);
    const senders = useMemo(() => characters.filter(isAmsg2EnabledForChar), [characters]);
    const scheduled = useSyncExternalStore(
        subscribeLifeReminderMarks, () => isLifeReminderScheduled(`${SESSION_SPACE_ID}:${idTail}`), () => true,
    );
    // 选的角色已删除或关了 2.0 时，实际由应用发通知，这里照实显示。
    const sender = value && senders.some(c => c.id === value.sender) ? value.sender : 'app';

    const save = async (next: LifeReminderChoice | undefined) => {
        await onChange(next);
        if (type !== 'med') trackDiaryEvent('设置生活提醒', { type, sender: !next ? 'off' : next.sender === 'app' ? 'app' : 'character' });
    };
    const toggle = async (on: boolean) => {
        if (!on) return save(undefined);
        setChecking(true);
        try {
            const readiness = await checkLifeReminderReadiness();
            if (readiness !== 'ready') { addToast(NOT_READY[readiness], 'error'); return; }
            await save({ sender: 'app' });
        } finally {
            setChecking(false);
        }
    };

    return (
        <div className="w-full space-y-1.5 text-xs" style={muted}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <label className="flex items-center gap-1.5 py-2">
                    <input type="checkbox" className="shrink-0 accent-[var(--lf-crimson)]" aria-label={label}
                        checked={!!value} disabled={checking} onChange={e => void toggle(e.target.checked)} />
                    到点提醒
                </label>
                {value && (
                    <select aria-label={`${label}发送方`} value={sender} className={`${pickClass} ml-auto max-w-[60%]`} style={pickStyle}
                        onChange={e => void save({ ...value, sender: e.target.value })}>
                        <option value="app">应用通知</option>
                        {senders.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                )}
            </div>
            {value && children}
            {value && sender === 'app' && (
                <input key={value.text ?? ''} defaultValue={value.text ?? ''} maxLength={LIFE_REMINDER_TEXT_MAX}
                    aria-label={`${label}通知内容`} placeholder={LIFE_REMINDER_DEFAULT_TEXT[type]} className="lf-ruled-input w-full"
                    onBlur={e => {
                        const text = e.target.value.trim() || undefined;
                        if (text !== value.text) void onChange({ ...value, text });
                    }} />
            )}
            {value && sender !== 'app' && perDay > 1 && <p>每天最多提醒 {perDay} 次，每次至少调用一次模型</p>}
            {value && !scheduled && <p role="status">等待同步至云端</p>}
        </div>
    );
};

export const WaterReminderField: React.FC<{
    settings: LifeRecordSettings | null;
    onSaveSettings: (patch: Partial<LifeRecordSettings>) => Promise<void>;
}> = ({ settings, onSaveSettings }) => {
    const { addToast } = useOS();
    const current = { ...DEFAULT_WATER_REMINDER, enabled: false, sender: 'app', ...settings?.waterReminder };
    const patch = (next: Partial<typeof current>) => onSaveSettings({ waterReminder: { ...current, ...next } });
    const setRange = (next: { start?: string; end?: string }) => {
        const start = next.start ?? current.start, end = next.end ?? current.end;
        if (waterReminderTimes(start, end, current.intervalMinutes).length === 0) {
            addToast('结束时间需不早于开始时间', 'error');
            return;
        }
        void patch(next);
    };
    return (
        <LifeReminderField type="water" idTail="water" label="饮水提醒"
            value={current.enabled ? { sender: current.sender, text: current.text } : undefined}
            onChange={next => patch(next ? { ...next, enabled: true } : { enabled: false })}
            perDay={waterReminderTimes(current.start, current.end, current.intervalMinutes).length}>
            <div className="flex flex-wrap items-center gap-2">
                <input type="time" aria-label="饮水提醒开始时间" value={current.start} className="lf-ruled-input w-[84px] tabular-nums"
                    onChange={e => { if (e.target.value) setRange({ start: e.target.value }); }} />
                <span>至</span>
                <input type="time" aria-label="饮水提醒结束时间" value={current.end} className="lf-ruled-input w-[84px] tabular-nums"
                    onChange={e => { if (e.target.value) setRange({ end: e.target.value }); }} />
                <select aria-label="饮水提醒间隔" value={current.intervalMinutes} className={`${pickClass} ml-auto`} style={pickStyle}
                    onChange={e => void patch({ intervalMinutes: Number(e.target.value) })}>
                    {WATER_REMINDER_INTERVALS.map(n => <option key={n} value={n}>每 {n / 60} 小时</option>)}
                </select>
            </div>
        </LifeReminderField>
    );
};

export default LifeReminderField;
