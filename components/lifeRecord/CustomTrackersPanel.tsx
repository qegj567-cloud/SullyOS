import React, { useState } from 'react';
import type { CustomLifeTracker, LifeRecord } from '../../types';
import {
    FourPointStar,
    OrnateFanCard,
    OrnateSectionTitle,
    OrnateTicketPlaque,
    WaxSealStamp,
} from './OrnatePrimitives';

const QUICK_TAB_PRESETS: ReadonlyArray<{
    name: string;
    kind: 'check' | 'choice' | 'number';
    unit?: string;
    choices?: string[];
}> = [
    { name: '心情', kind: 'choice', choices: ['晴朗元气', '平静柔和', '微困放空', '想充充电'] },
    { name: '体重', kind: 'number', unit: 'kg' },
    { name: '护肤', kind: 'choice', choices: ['晨间防晒', '晚间修护', '敷面膜'] },
    { name: '控糖', kind: 'check' },
    { name: '阅读', kind: 'number', unit: '页' },
    { name: '早起', kind: 'check' },
];

export interface AddCustomTabModalProps {
    existingTrackers: CustomLifeTracker[];
    onClose: () => void;
    onCreateTracker: (tracker: CustomLifeTracker) => Promise<void>;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

/**
 * 点击便签栏末尾「＋」弹出的新建自定义便签面板。
 * 创建后直接作为独立页签挂在便签栏上，随时可切换或长按移除。
 */
export const AddCustomTabModal: React.FC<AddCustomTabModalProps> = ({
    existingTrackers,
    onClose,
    onCreateTracker,
    addToast,
}) => {
    const [name, setName] = useState('');
    const [kind, setKind] = useState<'check' | 'choice' | 'number'>('check');
    const [unit, setUnit] = useState('kg');
    const [choicesRaw, setChoicesRaw] = useState('已完成, 一般, 休息');
    const [injectToChar, setInjectToChar] = useState(false);

    const applyPreset = (p: typeof QUICK_TAB_PRESETS[number]) => {
        setName(p.name);
        setKind(p.kind);
        if (p.unit) setUnit(p.unit);
        if (p.choices) setChoicesRaw(p.choices.join(', '));
    };

    const handleSubmit = async () => {
        const trimmed = name.trim();
        if (!trimmed) {
            addToast('请先填写便签名称', 'error');
            return;
        }
        if (existingTrackers.some(t => t.name === trimmed)) {
            addToast(`已有「${trimmed}」便签`, 'info');
            return;
        }
        const parsedChoices = choicesRaw
            .split(/[,，/、\s]+/)
            .map(s => s.trim())
            .filter(Boolean)
            .slice(0, 8);

        const tracker: CustomLifeTracker = {
            id: `ct-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            name: trimmed.slice(0, 10),
            kind,
            ...(kind === 'number' ? { unit: unit.trim() || '' } : {}),
            ...(kind === 'choice' ? { choices: parsedChoices.length > 0 ? parsedChoices : ['棒棒的', '一般'] } : {}),
            showInOverview: true,
            injectToChar,
        };
        await onCreateTracker(tracker);
        onClose();
    };

    return (
        <div
            role="dialog"
            aria-label="新建自定义便签"
            className="absolute inset-0 z-[115] flex items-center justify-center short:items-start short:overflow-y-auto p-4 animate-fade-in"
            style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(4px)' }}
            onClick={onClose}
        >
            <div
                onClick={e => e.stopPropagation()}
                className="lf-hero-note w-full max-w-[355px] space-y-3.5 short:my-auto"
            >
                <span aria-hidden className="lf-washi-tape" />

                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                        <FourPointStar size={9} color="var(--lf-chip-active-bg)" />
                        <h3 className="text-[15px] font-bold" style={{ color: 'var(--lf-ink)' }}>
                            添加新便签
                        </h3>
                    </div>
                    <button type="button" onClick={onClose} className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs px-2 py-0.5" style={{ color: 'var(--lf-muted)' }}>
                        关闭 ✕
                    </button>
                </div>

                {/* 常用灵感小标签（点一下自动填入，也可任意手写） */}
                <div className="space-y-1.5">
                    <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>点选灵感，或直接在下方输入任意名字：</div>
                    <div className="flex flex-wrap gap-1.5">
                        {QUICK_TAB_PRESETS.map(p => (
                            <button
                                key={p.name}
                                type="button"
                                onClick={() => applyPreset(p)}
                                className={`px-2.5 py-1 text-xs ${name === p.name ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                            >
                                {p.name}
                            </button>
                        ))}
                    </div>
                </div>

                <input
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="便签标题（如：练琴、背单词、拉伸、喝花茶…）"
                    className="lf-ruled-input w-full font-bold"
                />

                <div className="space-y-1.5">
                    <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>记录方式：</div>
                    <div className="grid grid-cols-3 gap-1.5">
                        {([
                            ['check', '轻点打卡'],
                            ['choice', '状态标签'],
                            ['number', '数字记录'],
                        ] as const).map(([k, lbl]) => (
                            <button
                                key={k}
                                type="button"
                                onClick={() => setKind(k)}
                                className={`py-1.5 text-xs ${kind === k ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                            >
                                {lbl}
                            </button>
                        ))}
                    </div>
                </div>

                {kind === 'number' && (
                    <div className="flex items-baseline gap-2 text-xs">
                        <span style={{ color: 'var(--lf-muted)' }}>单位（可选）：</span>
                        <input
                            value={unit}
                            onChange={e => setUnit(e.target.value)}
                            placeholder="如 kg / 页 / 分钟"
                            className="lf-ruled-input w-28 font-bold"
                        />
                    </div>
                )}

                {kind === 'choice' && (
                    <div className="space-y-1">
                        <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>可选状态（逗号或空格隔开）：</span>
                        <input
                            value={choicesRaw}
                            onChange={e => setChoicesRaw(e.target.value)}
                            placeholder="如：元气满满, 平静, 小困"
                            className="lf-ruled-input w-full"
                        />
                    </div>
                )}

                <label
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer"
                    style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}
                >
                    <span style={{ color: 'var(--lf-ink)' }}>允许开启「生活记录注入」的角色感知此便签</span>
                    <input
                        type="checkbox"
                        checked={injectToChar}
                        onChange={e => setInjectToChar(e.target.checked)}
                    />
                </label>

                <button
                    type="button"
                    onClick={() => void handleSubmit()}
                    className="w-full py-2.5 text-xs font-bold lf-btn-primary"
                >
                    ✦ 夹上便签栏
                </button>
            </div>
        </div>
    );
};

export interface CustomTrackerSheetProps {
    tracker: CustomLifeTracker;
    dateLabel: string;
    dayRecords: LifeRecord[];
    allTrackerRecords: LifeRecord[];
    onLogValue: (value: string | number | boolean) => Promise<void>;
    onEditRecord: (rec: LifeRecord) => void;
    onDeleteRecord: (rec: LifeRecord) => Promise<void>;
    onToggleShareWithChar: () => Promise<void>;
    onDeleteTracker: () => Promise<void>;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

/**
 * 单个自定义便签页签的专属手账页。
 */
export const CustomTrackerSheet: React.FC<CustomTrackerSheetProps> = ({
    tracker,
    dateLabel,
    dayRecords,
    allTrackerRecords,
    onLogValue,
    onEditRecord,
    onDeleteRecord,
    onToggleShareWithChar,
    onDeleteTracker,
    addToast,
}) => {
    const [numInput, setNumInput] = useState('');
    const latestToday = dayRecords[0];
    const recentIds = new Set(allTrackerRecords.slice(0, 12).map(r => r.id));
    const visibleRecords = [...dayRecords.filter(r => !recentIds.has(r.id)), ...allTrackerRecords.slice(0, 12)];

    const fmtCN = (s: string): string => {
        const p = (s || '').split('-');
        return p.length === 3 ? `${parseInt(p[1], 10)}月${parseInt(p[2], 10)}日` : s;
    };

    return (
        <div className="space-y-3.5">
            <OrnateTicketPlaque withTape className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <FourPointStar size={9} color="var(--lf-chip-active-bg)" />
                        <h3 className="text-[15px] font-bold truncate" style={{ color: 'var(--lf-ink)' }}>
                            {dateLabel} · {tracker.name}
                        </h3>
                        {latestToday && <WaxSealStamp text="已记" active />}
                    </div>

                    <div className="ml-auto flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            onClick={() => void onToggleShareWithChar()}
                            className="px-2.5 py-1 rounded-full text-xs font-semibold"
                            style={tracker.injectToChar ? {
                                background: 'var(--lf-chip-bg)',
                                color: 'var(--lf-crimson)',
                                border: '1px solid var(--lf-rule-strong)',
                            } : {
                                background: 'var(--lf-card-alt)',
                                color: 'var(--lf-muted)',
                                border: '1px dashed var(--lf-rule-strong)',
                            }}
                        >
                            {tracker.injectToChar ? '角色可感知' : '仅自己可见'}
                        </button>
                        <button
                            type="button"
                            onClick={() => void onDeleteTracker()}
                            className="relative before:absolute before:-inset-y-2.5 before:-right-2 before:left-0 before:content-[''] text-xs px-1.5 py-0.5"
                            style={{ color: 'var(--lf-muted)' }}
                            title="移除此自定义便签"
                        >
                            移除便签
                        </button>
                    </div>
                </div>

                {tracker.kind === 'check' && (
                    <button
                        type="button"
                        onClick={() => (latestToday ? void onDeleteRecord(latestToday) : void onLogValue('已完成'))}
                        className={`w-full py-3 text-xs font-bold ${latestToday ? 'lf-btn-brass' : 'lf-btn-primary'}`}
                    >
                        {latestToday ? `✓ ${dateLabel}已打卡（轻点可撤销）` : `✦ 今日打卡「${tracker.name}」`}
                    </button>
                )}

                {tracker.kind === 'choice' && (
                    <div className="flex flex-wrap gap-2">
                        {(tracker.choices || ['已完成']).map(ch => {
                            const active = latestToday?.payload?.value === ch;
                            return (
                                <button
                                    key={ch}
                                    type="button"
                                    onClick={() => void onLogValue(ch)}
                                    className={`px-4 py-2 text-xs ${active ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                >
                                    {active ? `✦ ${ch}` : ch}
                                </button>
                            );
                        })}
                    </div>
                )}

                {tracker.kind === 'number' && (
                    <div className="flex items-end gap-2.5 pt-1">
                        <input
                            inputMode="decimal"
                            value={numInput}
                            onChange={e => setNumInput(e.target.value)}
                            placeholder={latestToday ? `当前已记：${latestToday.payload?.value}${tracker.unit || ''}` : `输入${tracker.name}数值`}
                            className="lf-ruled-input flex-1 min-w-0 text-base font-bold tabular-nums"
                        />
                        {tracker.unit && (
                            <span className="text-xs font-semibold pb-1.5" style={{ color: 'var(--lf-muted)' }}>
                                {tracker.unit}
                            </span>
                        )}
                        <button
                            type="button"
                            onClick={async () => {
                                const n = parseFloat(numInput);
                                if (!Number.isFinite(n)) {
                                    addToast('请输入有效数字', 'error');
                                    return;
                                }
                                await onLogValue(n);
                                setNumInput('');
                            }}
                            className="px-5 py-2 text-xs font-bold lf-btn-primary shrink-0"
                        >
                            记一笔
                        </button>
                    </div>
                )}
            </OrnateTicketPlaque>

            {allTrackerRecords.length > 0 && (
                <OrnateFanCard className="space-y-2">
                    <OrnateSectionTitle title={`「${tracker.name}」近期留痕`} />
                    <div className="space-y-1">
                        {visibleRecords.map(rec => (
                            <div
                                key={rec.id}
                                className="flex items-center justify-between text-xs py-2 border-b border-dashed last:border-0"
                                style={{ borderColor: 'var(--lf-rule)' }}
                            >
                                <span style={{ color: 'var(--lf-muted)' }}>{fmtCN(rec.date)}</span>
                                <div className="flex items-center gap-2.5">
                                    <span className="font-bold tabular-nums" style={{ color: 'var(--lf-ink)' }}>
                                        {String(rec.payload?.value ?? '已打卡')}{rec.payload?.unit || ''}
                                    </span>
                                    <button type="button" onClick={() => onEditRecord(rec)} className="text-xs py-1.5 px-1 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                    <button
                                        type="button"
                                        onClick={() => void onDeleteRecord(rec)}
                                        className="relative before:absolute before:-inset-y-3 before:-left-2 before:-right-3 before:content-[''] text-xs px-1 opacity-80 hover:opacity-100"
                                        style={{ color: 'var(--lf-muted)' }}
                                    >
                                        ✕
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                </OrnateFanCard>
            )}
        </div>
    );
};
