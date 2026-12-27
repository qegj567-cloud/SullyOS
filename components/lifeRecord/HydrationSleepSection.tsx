import React, { useMemo, useState } from 'react';
import type { LifeRecord, LifeRecordSettings } from '../../types';
import { WaterReminderField } from './LifeReminderField';
import {
    FourPointStar,
    LifeIcons,
    OrnateFanCard,
    OrnateSectionTitle,
    OrnateTicketPlaque,
    WaxSealStamp,
} from './OrnatePrimitives';

export interface HydrationPanelProps {
    dateLabel: string;
    records: LifeRecord[];
    settings: LifeRecordSettings | null;
    onSaveSettings: (patch: Partial<LifeRecordSettings>) => Promise<void>;
    onAddDrink: (amountMl: number, drinkType?: string) => Promise<void>;
    onEditRecord: (rec: LifeRecord) => void;
    onDeleteRecord: (rec: LifeRecord) => Promise<void>;
}

export const HydrationPanel: React.FC<HydrationPanelProps> = ({
    dateLabel,
    records,
    settings,
    onSaveSettings,
    onAddDrink,
    onEditRecord,
    onDeleteRecord,
}) => {
    const goal = settings?.waterDailyGoalMl || 1600;
    const totalMl = useMemo(
        () => records.reduce((sum, r) => sum + (Number(r.payload?.amountMl) || 0), 0),
        [records],
    );
    const pct = Math.min(100, Math.round((totalMl / goal) * 100));
    const [customMl, setCustomMl] = useState('');
    const [customDrink, setCustomDrink] = useState('');

    const handleCustomAdd = async () => {
        const ml = parseInt(customMl, 10);
        if (!Number.isFinite(ml) || ml < 10 || ml > 5000) return;
        await onAddDrink(ml, customDrink.trim() || undefined);
        setCustomMl('');
        setCustomDrink('');
    };

    return (
        <div className="space-y-3">
            <OrnateTicketPlaque className="space-y-3">
                <OrnateSectionTitle
                    numeral="01"
                    title={`${dateLabel}饮水刻度`}
                    rightSlot={
                        <label className="flex items-baseline gap-1 text-xs" style={{ color: 'var(--lf-muted)' }}>
                            <span>日目标</span>
                            <input
                                type="number"
                                min={400}
                                max={6000}
                                step={100}
                                defaultValue={goal}
                                onBlur={e => {
                                    const n = parseInt(e.target.value, 10);
                                    if (Number.isFinite(n) && n >= 400 && n <= 6000 && n !== goal) {
                                        void onSaveSettings({ waterDailyGoalMl: n });
                                    }
                                }}
                                className="lf-ruled-input w-14 text-center font-bold tabular-nums !py-0.5"
                            />
                            <span>ml</span>
                        </label>
                    }
                />

                <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2">
                        <span className="text-3xl font-bold tabular-nums" style={{ color: 'var(--lf-crimson)' }}>{totalMl}</span>
                        <span className="text-xs tabular-nums" style={{ color: 'var(--lf-muted)' }}>/ {goal} ml（{pct}%）</span>
                    </div>
                    {pct >= 100 && <WaxSealStamp text="饮水达标" active />}
                </div>

                {/* 菱格纹钟表进度条 */}
                <div className="lf-harlequin-track">
                    <div className="lf-harlequin-fill" style={{ width: `${pct}%` }} />
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                        type="button"
                        onClick={() => void onAddDrink(200, '温水')}
                        className="py-2 rounded-xl text-xs font-bold lf-btn-primary"
                    >
                        +200ml 温水
                    </button>
                    <button
                        type="button"
                        onClick={() => void onAddDrink(350, '大杯水')}
                        className="py-2 rounded-xl text-xs font-bold lf-btn-brass"
                    >
                        +350ml 大杯
                    </button>
                    <button
                        type="button"
                        onClick={() => void onAddDrink(250, '清茶/咖')}
                        className="py-2 rounded-xl text-xs font-bold lf-btn-brass"
                    >
                        +250ml 茶咖
                    </button>
                </div>

                <div className="flex items-end gap-2 pt-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                    <input
                        inputMode="numeric"
                        value={customMl}
                        onChange={e => setCustomMl(e.target.value)}
                        placeholder="毫升数"
                        className="lf-ruled-input w-20 tabular-nums"
                    />
                    <input
                        value={customDrink}
                        onChange={e => setCustomDrink(e.target.value)}
                        placeholder="饮品备注（如：柠檬水 / 花草茶）"
                        className="lf-ruled-input flex-1 min-w-0"
                    />
                    <button
                        type="button"
                        onClick={handleCustomAdd}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold lf-btn-brass shrink-0"
                    >
                        记一杯
                    </button>
                </div>

                <div className="pt-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                    <WaterReminderField settings={settings} onSaveSettings={onSaveSettings} />
                </div>
            </OrnateTicketPlaque>

            {records.length > 0 && (
                <OrnateFanCard alt>
                    <OrnateSectionTitle numeral="02" title={`${dateLabel}饮水明细（${records.length}）`} />
                    <div className="space-y-1">
                        {records.map(r => (
                            <div
                                key={r.id}
                                className="flex items-center justify-between text-xs py-1.5 border-b border-dashed last:border-0"
                                style={{ borderColor: 'var(--lf-rule-soft)' }}
                            >
                                <span className="flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                    {LifeIcons.water('var(--lf-slate)')}
                                    <span className="tabular-nums font-semibold">{r.payload?.amountMl || 200}ml</span>
                                    {r.payload?.drinkType ? <span>· {r.payload.drinkType}</span> : null}
                                    {r.recordedBy !== 'user' && (
                                        <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>
                                            （{r.recordedByName || '角色'}代记）
                                        </span>
                                    )}
                                </span>
                                <button type="button" onClick={() => onEditRecord(r)} className="text-xs py-1.5 px-1 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                <button
                                    type="button"
                                    onClick={() => void onDeleteRecord(r)}
                                    className="relative before:absolute before:-inset-y-3 before:-left-1 before:-right-3 before:content-[''] text-xs px-1.5 opacity-80 hover:opacity-100"
                                    style={{ color: 'var(--lf-muted)' }}
                                >
                                    ✕
                                </button>
                            </div>
                        ))}
                    </div>
                </OrnateFanCard>
            )}
        </div>
    );
};

export interface SleepPanelProps {
    dateLabel: string;
    records: LifeRecord[];
    settings: LifeRecordSettings | null;
    onSaveSettings: (patch: Partial<LifeRecordSettings>) => Promise<void>;
    onAddSleep: (kind: string, payload: Record<string, any>) => Promise<void>;
    onEditRecord: (rec: LifeRecord) => void;
    onDeleteRecord: (rec: LifeRecord) => Promise<void>;
    onOpenBandImport: () => void;
}

export function calcDurationMinutes(sleepAt: string, wakeAt: string): number | undefined {
    const m1 = sleepAt.match(/^(\d{1,2}):(\d{2})$/);
    const m2 = wakeAt.match(/^(\d{1,2}):(\d{2})$/);
    if (!m1 || !m2) return undefined;
    const sMin = parseInt(m1[1], 10) * 60 + parseInt(m1[2], 10);
    const wMin = parseInt(m2[1], 10) * 60 + parseInt(m2[2], 10);
    let diff = wMin - sMin;
    if (diff <= 0) diff += 24 * 60;
    return diff > 0 && diff <= 20 * 60 ? diff : undefined;
}

export const SleepPanel: React.FC<SleepPanelProps> = ({
    dateLabel,
    records,
    settings,
    onSaveSettings,
    onAddSleep,
    onEditRecord,
    onDeleteRecord,
    onOpenBandImport,
}) => {
    const targetBed = settings?.sleepTargetBedtime || '23:30';
    const [sleepAt, setSleepAt] = useState('23:30');
    const [wakeAt, setWakeAt] = useState('07:30');
    const [quality, setQuality] = useState<'精神不错' | '尚可' | '偏困'>('精神不错');

    const hasEarlyCheckIn = records.some(r => r.kind === 'early_bed');

    const handleEarlyBedCheck = async () => {
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        await onAddSleep('early_bed', {
            note: `准备入睡（${hhmm} 晚安签）`,
            targetBedtime: targetBed,
            source: 'manual',
        });
    };

    const handleLogSleepSpan = async () => {
        const durationMin = calcDurationMinutes(sleepAt, wakeAt);
        await onAddSleep('sleep_log', {
            sleepAt,
            wakeAt,
            ...(durationMin ? { durationMin } : {}),
            note: quality,
            source: 'manual',
        });
    };

    return (
        <div className="space-y-3">
            <OrnateTicketPlaque className="space-y-3">
                <OrnateSectionTitle
                    numeral="01"
                    title={`${dateLabel}睡眠与夜休`}
                    rightSlot={
                        <label className="flex items-center gap-1 text-xs" style={{ color: 'var(--lf-muted)' }}>
                            <span>早睡约定</span>
                            <input
                                type="time"
                                defaultValue={targetBed}
                                onBlur={e => {
                                    if (e.target.value && e.target.value !== targetBed) {
                                        void onSaveSettings({ sleepTargetBedtime: e.target.value });
                                    }
                                }}
                                className="lf-ruled-input font-bold tabular-nums !py-0.5"
                            />
                        </label>
                    }
                />

                <div className="flex gap-2">
                    <button
                        type="button"
                        disabled={hasEarlyCheckIn}
                        onClick={() => void handleEarlyBedCheck()}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-65 ${hasEarlyCheckIn ? 'lf-btn-brass' : 'lf-btn-primary'}`}
                    >
                        {LifeIcons.sleep('currentColor')}
                        <span>{hasEarlyCheckIn ? '已签今夜早睡卡 ✓' : '准备睡了 · 签晚安卡'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={onOpenBandImport}
                        className="px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 lf-btn-brass shrink-0"
                    >
                        {LifeIcons.watch('currentColor')}
                        <span>手环睡眠识图</span>
                    </button>
                </div>

                <div className="pt-2.5 space-y-2.5 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                    <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>补记整段入睡与晨起时刻：</div>
                    <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs" style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}>
                            <span style={{ color: 'var(--lf-muted)' }}>入睡</span>
                            <input type="time" value={sleepAt} onChange={e => setSleepAt(e.target.value)} className="bg-transparent font-bold outline-none tabular-nums" style={{ color: 'var(--lf-ink)' }} />
                        </label>
                        <label className="flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs" style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}>
                            <span style={{ color: 'var(--lf-muted)' }}>晨起</span>
                            <input type="time" value={wakeAt} onChange={e => setWakeAt(e.target.value)} className="bg-transparent font-bold outline-none tabular-nums" style={{ color: 'var(--lf-ink)' }} />
                        </label>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex gap-1">
                            {(['精神不错', '尚可', '偏困'] as const).map(q => (
                                <button
                                    key={q}
                                    type="button"
                                    onClick={() => setQuality(q)}
                                    className={`px-2.5 py-1 rounded-xl text-xs font-bold ${quality === q ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                >
                                    {q}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            onClick={() => void handleLogSleepSpan()}
                            className="px-4 py-1.5 rounded-xl text-xs font-bold lf-btn-primary"
                        >
                            记入睡眠
                        </button>
                    </div>
                </div>
            </OrnateTicketPlaque>

            {records.length > 0 && (
                <OrnateFanCard alt>
                    <OrnateSectionTitle numeral="02" title={`${dateLabel}睡眠留痕`} />
                    <div className="space-y-1">
                        {records.map(r => {
                            const dur = Number(r.payload?.durationMin);
                            const durStr = Number.isFinite(dur) && dur > 0 ? `${Math.floor(dur / 60)}小时${dur % 60 ? `${dur % 60}分` : ''}` : '';
                            return (
                                <div
                                    key={r.id}
                                    className="flex items-center justify-between text-xs py-1.5 border-b border-dashed last:border-0"
                                    style={{ borderColor: 'var(--lf-rule-soft)' }}
                                >
                                    <span className="flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                        <FourPointStar size={7} color="var(--lf-plum)" />
                                        <span>
                                            {[durStr, r.payload?.sleepAt && r.payload?.wakeAt ? `（${r.payload.sleepAt}~${r.payload.wakeAt}）` : '', r.payload?.note].filter(Boolean).join(' ')}
                                        </span>
                                        {r.recordedBy !== 'user' && (
                                            <span className="text-[11px]" style={{ color: 'var(--lf-muted)' }}>
                                                · {r.recordedByName || '角色'}代记
                                            </span>
                                        )}
                                    </span>
                                    <button type="button" onClick={() => onEditRecord(r)} className="text-xs py-1.5 px-1 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                    <button
                                        type="button"
                                        onClick={() => void onDeleteRecord(r)}
                                        className="relative before:absolute before:-inset-y-3 before:-left-1 before:-right-3 before:content-[''] text-xs px-1.5 opacity-80 hover:opacity-100"
                                        style={{ color: 'var(--lf-muted)' }}
                                    >
                                        ✕
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                </OrnateFanCard>
            )}
        </div>
    );
};
