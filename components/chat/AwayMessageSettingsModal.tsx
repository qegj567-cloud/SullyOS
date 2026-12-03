import React, { useEffect, useState } from 'react';
import Modal from '../os/Modal';
import Switch from '../os/Switch';
import { confirmButtonClass } from '../os/ConfirmDialog';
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
        <Modal isOpen={isOpen} title="离开后消息" onClose={onClose} footer={
            <>
                {/* 按钮尺寸跟 ConfirmDialog 一档（px-4 py-2 / text-sm），颜色跟主题色走。 */}
                <button onClick={onClose} className="flex-1 px-4 py-2 rounded-xl bg-slate-100 text-slate-600 text-sm font-bold active:scale-95 transition-transform">
                    取消
                </button>
                <button onClick={handleSave} className={`flex-1 ${confirmButtonClass('info')}`}>
                    保存
                </button>
            </>
        }>
            <div className="space-y-4">
                <p className="text-xs text-slate-400 leading-relaxed">
                    你超过设定的时间没说话，{char.name} 就会来找你。一次离开只找一次，你开口后重新计时。
                </p>

                <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-700">启用离开后消息</span>
                    <Switch aria-label="启用离开后消息" checked={enabled} onChange={next => setEnabled(next)} />
                </div>

                {enabled && (
                    <>
                        <div>
                            <label className="text-sm font-bold text-slate-700 block mb-2">离开多久后</label>
                            <div className="grid grid-cols-4 gap-2">
                                {AWAY_DELAY_OPTIONS.map(minutes => (
                                    <button
                                        key={minutes}
                                        onClick={() => setDelay(minutes)}
                                        className={`py-2 px-1 rounded-lg text-xs font-bold transition-all ${delay === minutes
                                            ? 'bg-primary text-white shadow-md'
                                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                        }`}
                                    >
                                        {formatDelay(minutes)}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-700">勿扰时间</span>
                                <Switch aria-label="勿扰时间" checked={!!quiet} onChange={next => setQuiet(next ? quietDraft : null)} />
                            </div>
                            {quiet && (
                                <>
                                    <div className="mt-2 grid grid-cols-2 gap-2">
                                        {(['start', 'end'] as const).map(key => (
                                            <label key={key} className="block text-xs text-slate-500">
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
                                                    className={timeInputClass}
                                                />
                                            </label>
                                        ))}
                                    </div>
                                    {canPickZone && (
                                        <div className="mt-2 grid grid-cols-2 gap-2">
                                            {([undefined, 'char'] as const).map(zone => (
                                                <button
                                                    key={zone ?? 'user'}
                                                    onClick={() => updateQuiet(zone ? { ...quiet, zone } : { start: quiet.start, end: quiet.end })}
                                                    className={`py-2 px-1 rounded-lg text-xs font-bold transition-all ${quiet.zone === zone
                                                        ? 'bg-primary text-white shadow-md'
                                                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                                    }`}
                                                >
                                                    {zone ? `按 ${char.name} 的时间（${tzShortLabel(charTz!)}）` : `按我的时间（${tzShortLabel(deviceTz)}）`}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                    <p className="mt-2 text-[11px] text-slate-400 leading-relaxed">
                                        这段时间里该来的消息推迟到勿扰结束时再发。
                                    </p>
                                </>
                            )}
                        </div>

                        <p className="pt-2 border-t border-slate-100 text-[11px] text-slate-400 leading-relaxed">
                            {cloud === null ? '' : cloud
                                ? `${char.name} 开着主动消息 2.0：到时间会直接推送给你。这一次算作「没回时找你」，受主动频率里的上限管。`
                                : `你下次打开 SullyOS 时，${char.name} 会补上你不在时发的消息。每次打开，每个开了这项的角色会调一次聊天 API。`}
                        </p>
                    </>
                )}
            </div>
        </Modal>
    );
};

export default React.memo(AwayMessageSettingsModal);
