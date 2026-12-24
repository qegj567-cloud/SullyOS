import React, { useEffect, useState } from 'react';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import Switch from '../os/Switch';
import SegmentedControl from '../os/SegmentedControl';
import { CharacterProfile } from '../../types';
import { AWAY_DELAY_OPTIONS, DEFAULT_AWAY_QUIET_HOURS, readAwayQuietHours, resolveAwayDelayMinutes, type AwayQuietHours } from '../../utils/awayMessageCore';
import { isAwayCloudRoute } from '../../utils/awayMessage';
import { resolveCharTimeZone, tzShortLabel } from '../../utils/timezone';

interface AwayMessageSettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    char: CharacterProfile;
    onSave: (config: NonNullable<CharacterProfile['awayMessage']>) => void;
}

const formatDelay = (minutes: number) => minutes < 60 ? `${minutes} 分钟` : `${minutes / 60} 小时`;

const toTimeValue = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const fromTimeValue = (value: string): number | null => {
    const [h, m] = value.split(':').map(Number);
    return Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null;
};
const timeInputClass = 'mt-1 block w-full min-w-0 rounded-xl border border-slate-200 bg-white p-2 text-sm text-slate-800 [color-scheme:light]';

const AwayMessageSettingsModal: React.FC<AwayMessageSettingsModalProps> = ({ isOpen, onClose, char, onSave }) => {
    const [enabled, setEnabled] = useState(!!char.awayMessage?.enabled);
    const [delay, setDelay] = useState(resolveAwayDelayMinutes(char));
    const [quiet, setQuiet] = useState<AwayQuietHours | null>(readAwayQuietHours(char.awayMessage?.quietHours));
    // 关掉勿扰再打开时回到上次填的时段，而不是默认值。
    const [quietDraft, setQuietDraft] = useState<AwayQuietHours>(quiet ?? DEFAULT_AWAY_QUIET_HOURS);
    const [cloud, setCloud] = useState<boolean | null>(null);

    const updateQuiet = (next: AwayQuietHours) => { setQuiet(next); setQuietDraft(next); };
    // 角色没开自定义时区、或和设备同一时区时两只钟一样，不给选。
    const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const charTz = resolveCharTimeZone(char);
    const canPickZone = !!charTz && charTz !== deviceTz;

    useEffect(() => {
        if (!isOpen) return;
        setEnabled(!!char.awayMessage?.enabled);
        setDelay(resolveAwayDelayMinutes(char));
        const savedQuiet = readAwayQuietHours(char.awayMessage?.quietHours);
        setQuiet(savedQuiet);
        setQuietDraft(savedQuiet ?? DEFAULT_AWAY_QUIET_HOURS);
        let cancelled = false;
        void isAwayCloudRoute(char).then(v => { if (!cancelled) setCloud(v); });
        return () => { cancelled = true; };
    }, [isOpen, char]);

    const handleSave = () => {
        // 首尾相同的时段等于没设，readAwayQuietHours 会滤掉。
        const quietHours = readAwayQuietHours(quiet);
        onSave({ enabled, delayMinutes: delay, ...(quietHours ? { quietHours } : {}) });
        onClose();
    };

    return (
        <Modal chatDialog="away-message" isOpen={isOpen} title="离开后消息" onClose={onClose} footer={
            <button onClick={handleSave} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>
                保存
            </button>
        }>
            <div className="space-y-4">
                <p className="text-xs text-slate-400 leading-relaxed sully-chat-dialog-desc">
                    你超过设定时间未发送消息时，{char.name} 会主动联系你。每次离开仅联系一次，再次发送消息后重新计时。
                </p>

                <div className="flex items-center justify-between sully-chat-dialog-item">
                    <span className="text-sm font-bold text-slate-700 sully-chat-dialog-item-title">启用离开后消息</span>
                    <Switch className="sully-chat-dialog-switch" aria-label="启用离开后消息" checked={enabled} onChange={next => setEnabled(next)} />
                </div>

                {enabled && (
                    <>
                        <div>
                            <label className="text-sm font-bold text-slate-700 block mb-2 sully-chat-dialog-label">离开时长</label>
                            <div className="grid grid-cols-4 gap-2">
                                {AWAY_DELAY_OPTIONS.map(minutes => (
                                    <button
                                        key={minutes}
                                        onClick={() => setDelay(minutes)}
                                        data-selected={delay === minutes || undefined} className={`py-2 px-1 rounded-lg text-xs font-bold transition-all ${delay === minutes
                                            ? 'bg-primary-fill text-on-primary shadow-md'
                                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                        } sully-chat-dialog-choice`}
                                    >
                                        {formatDelay(minutes)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center justify-between sully-chat-dialog-item">
                                <span className="text-sm font-bold text-slate-700 sully-chat-dialog-item-title">勿扰时间</span>
                                <Switch className="sully-chat-dialog-switch" aria-label="勿扰时间" checked={!!quiet} onChange={next => setQuiet(next ? quietDraft : null)} />
                            </div>
                            {quiet && (
                                <>
                                    <div className="mt-2 grid grid-cols-2 gap-2">
                                        {(['start', 'end'] as const).map(key => (
                                            <label key={key} className="block text-xs text-slate-500 sully-chat-dialog-label">
                                                {key === 'start' ? '开始' : '结束'}
                                                <input
                                                    type="time"
                                                    aria-label={key === 'start' ? '勿扰开始时间' : '勿扰结束时间'}
                                                    value={toTimeValue(quiet[key])}
                                                    onChange={e => {
                                                        const minutes = fromTimeValue(e.target.value);
                                                        if (minutes == null) return;
                                                        updateQuiet({ ...quiet, [key]: minutes });
                                                    }}
                                                    className={`${timeInputClass} sully-chat-dialog-input`}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                    {canPickZone && (
                                        <SegmentedControl
                                            className="mt-2 sully-chat-dialog-choice-group" optionClassName="sully-chat-dialog-choice"
                                            aria-label="勿扰时间使用的时区"
                                            options={[
                                                { value: 'user', label: `按我的时间（${tzShortLabel(deviceTz)}）` },
                                                { value: 'char', label: `按 ${char.name} 的时间（${tzShortLabel(charTz!)}）` },
                                            ]}
                                            value={quiet.zone === 'char' ? 'char' : 'user'}
                                            onChange={zone => updateQuiet(zone === 'char' ? { ...quiet, zone } : { start: quiet.start, end: quiet.end })}
                                        />
                                    )}
                                    <p className="mt-2 text-[11px] text-slate-400 leading-relaxed sully-chat-dialog-note">
                                        此时段内的消息将推迟到勿扰结束时发送。
                                    </p>
                                </>
                            )}
                        </div>

                        <p className="pt-2 border-t border-slate-100 text-[11px] text-slate-400 leading-relaxed sully-chat-dialog-note">
                            {cloud === null ? '' : cloud
                                ? `${char.name} 已开启主动消息 2.0：到时会直接推送给你，计入「未回复时主动联系」的次数，受主动频率中的上限限制。`
                                : `下次打开 SullyOS 时，${char.name} 会补发你离开期间的消息。每次打开时，每个开启此项的角色会调用一次聊天 API。`}
                        </p>
                    </>
                )}
            </div>
        </Modal>
    );
};

export default React.memo(AwayMessageSettingsModal);
