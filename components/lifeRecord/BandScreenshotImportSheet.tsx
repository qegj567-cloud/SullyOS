import React, { useRef, useState } from 'react';
import type { APIConfig } from '../../types';
import { parseBandScreenshotWithAi, type ParsedBandSummary } from '../../utils/lifeAiParser';
import { isRecordableLifeDate } from '../../utils/localDate';
import { useLocalDateKey } from '../../hooks/useLocalDateKey';
import { useImagePicker } from '../../hooks/useImagePicker';
import { processImage } from '../../utils/file';
import { useGeneration } from '../../hooks/useGeneration';
import GenerationStatus from '../os/GenerationStatus';
import ImageSendConfirm from './ImageSendConfirm';
import { FourPointStar, LifeIcons, OrnateFanCard } from './OrnatePrimitives';

export interface BandScreenshotImportSheetProps {
    defaultDate: string;
    apiConfig: APIConfig;
    onClose: () => void;
    onConfirmImport: (summary: ParsedBandSummary, countsAsWorkout: boolean) => Promise<void>;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

export const BAND_GENERATION = 'life-record:band';
/** 放在模块里：识别期间关掉面板或离开，再打开时仍能看到结果、重试原来的截图。 */
let lastFile: File | undefined;
let lastResult: ParsedBandSummary | undefined;

export const BandScreenshotImportSheet: React.FC<BandScreenshotImportSheetProps> = ({
    defaultDate,
    apiConfig,
    onClose: closeSheet,
    onConfirmImport,
    addToast,
}) => {
    const onClose = () => { lastResult = undefined; closeSheet(); };
    const today = useLocalDateKey();
    const saving = useRef(false);
    const [photo, setPhoto] = useState<File | null>(null);
    const picker = useImagePicker('手环截图', setPhoto);
    const [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState<ParsedBandSummary | null>(lastResult ?? null);

    const [countOverride, setCountOverride] = useState<boolean>();
    const count = countOverride ?? !!(draft?.activityName?.trim() || (draft?.activeKcal || 0) > 0 || (draft?.exerciseMinutes || 0) > 0);

    const generation = useGeneration(BAND_GENERATION, {
        onSettled: outcome => {
            if (outcome === 'done') { setCountOverride(undefined); setDraft(lastResult ?? null); }
            if (outcome === 'stopped') setPhoto(lastFile ?? null); // 回到预览，可重新识别或更换图片
        },
    });

    const recognize = (file: File) => {
        setPhoto(null);
        lastFile = file;
        return generation.run('正在识别手环截图', async gen => {
            const imageUrl = await gen.wait(processImage(file));
            const parsed = await parseBandScreenshotWithAi({ imageUrl, today: defaultDate, apiConfig, signal: gen.signal });
            gen.commit();
            lastResult = parsed;
        });
    };

    const handleSave = async () => {
        if (!draft || saving.current || !isRecordableLifeDate(draft.date)) return;
        if (!draft.steps && !draft.activeKcal && !draft.exerciseMinutes && !draft.sleepDurationMin && !(draft.sleepAt && draft.wakeAt)) {
            addToast('请至少填写或识别出步数、消耗、运动时长或睡眠中的一项', 'error');
            return;
        }
        saving.current = true;
        setBusy(true);
        try {
            if ([draft.steps, draft.activeKcal, draft.exerciseMinutes, draft.sleepDurationMin].some(n => n != null && n < 0)) {
                throw new Error('步数、消耗和时长不能为负数');
            }
            await onConfirmImport(draft, count);
            onClose();
        } catch (error) {
            addToast(error instanceof Error ? error.message : '保存失败，请重试', 'error');
        } finally {
            saving.current = false;
            setBusy(false);
        }
    };

    return (
        <div
            role="dialog"
            aria-label="手环与健康截图导入"
            className="absolute inset-0 z-[110] flex items-center justify-center short:items-start short:overflow-y-auto p-4 animate-fade-in"
            style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(3px)' }}
            onClick={onClose}
        >
            <div
                onClick={e => e.stopPropagation()}
                className="lf-ticket-plaque w-full max-w-[360px] rounded-2xl space-y-3 short:my-auto"
            >
                <div className="flex items-center justify-between pb-2 border-b" style={{ borderColor: 'var(--lf-rule)' }}>
                    <h3 className="text-[14px] font-bold flex items-center gap-1.5" style={{ color: 'var(--lf-crimson)' }}>
                        {LifeIcons.watch('currentColor')}
                        <span>手环 / 健康圆环识图</span>
                    </h3>
                    <button type="button" onClick={onClose} className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs px-2 py-0.5" style={{ color: 'var(--lf-muted)' }}>
                        关闭 ✕
                    </button>
                </div>

                <p className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                    上传小米运动健康、华为运动健康、Apple 健身圆环、Keep 或睡眠页截图，自动提取当日步数、消耗与睡眠时长，原截图不占数据库空间。
                </p>

                {picker.input}
                {photo && <ImageSendConfirm file={photo} title="手环截图" onSend={() => void recognize(photo)} onReplace={picker.open} onClose={() => setPhoto(null)} />}
                <button
                    type="button"
                    disabled={busy || generation.running}
                    onClick={picker.open}
                    className="w-full py-2.5 rounded-xl text-xs font-bold lf-btn-primary disabled:opacity-60"
                >
                    {draft ? '重新选择截图' : '✦ 选择手环 / 健康 App 截图'}
                </button>
                <GenerationStatus generation={generation} layout="inline" onRetry={lastFile && (() => void recognize(lastFile!))} />

                {!draft && !generation.running && (
                    <button
                        type="button"
                        onClick={() => setDraft({ date: defaultDate, sourceApp: '手动录入' })}
                        className="w-full py-1 text-xs underline underline-offset-2"
                        style={{ color: 'var(--lf-muted)' }}
                    >
                        没有截图？可手动填写步数与消耗
                    </button>
                )}

                {draft && (
                    <OrnateFanCard alt className="space-y-2.5">
                        <div className="text-xs font-bold flex items-center gap-1" style={{ color: 'var(--lf-crimson)' }}>
                            <FourPointStar size={7} color="currentColor" />
                            <span>核对或微调后记入手札</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <label className="col-span-2 flex items-center justify-between px-2.5 py-1.5 rounded-xl" style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}>
                                <span style={{ color: 'var(--lf-muted)' }}>归属日期</span>
                                <input
                                    type="date" max={today}
                                    value={draft.date}
                                    onChange={e => setDraft({ ...draft, date: e.target.value })}
                                    className="bg-transparent font-bold outline-none tabular-nums"
                                    style={{ color: 'var(--lf-ink)' }}
                                />
                            </label>
                            <label className="flex flex-col px-2.5 py-1.5 rounded-xl" style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}>
                                <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>步数</span>
                                <input
                                    inputMode="numeric"
                                    value={draft.steps ?? ''}
                                    onChange={e => setDraft({ ...draft, steps: parseInt(e.target.value, 10) || undefined })}
                                    placeholder="如 6840"
                                    className="bg-transparent font-bold text-sm outline-none tabular-nums mt-0.5"
                                    style={{ color: 'var(--lf-ink)' }}
                                />
                            </label>
                            <label className="flex flex-col px-2.5 py-1.5 rounded-xl" style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}>
                                <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>活动消耗 (kcal)</span>
                                <input
                                    inputMode="numeric"
                                    value={draft.activeKcal ?? ''}
                                    onChange={e => setDraft({ ...draft, activeKcal: parseInt(e.target.value, 10) || undefined })}
                                    placeholder="如 320"
                                    className="bg-transparent font-bold text-sm outline-none tabular-nums mt-0.5"
                                    style={{ color: 'var(--lf-ink)' }}
                                />
                            </label>
                            <label className="flex flex-col px-2.5 py-1.5 rounded-xl" style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}>
                                <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>锻炼时长 (分钟)</span>
                                <input
                                    inputMode="numeric"
                                    value={draft.exerciseMinutes ?? ''}
                                    onChange={e => setDraft({ ...draft, exerciseMinutes: parseInt(e.target.value, 10) || undefined })}
                                    placeholder="可选"
                                    className="bg-transparent font-bold text-sm outline-none tabular-nums mt-0.5"
                                    style={{ color: 'var(--lf-ink)' }}
                                />
                            </label>
                            <label className="flex flex-col px-2.5 py-1.5 rounded-xl" style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}>
                                <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>睡眠总分钟</span>
                                <input
                                    inputMode="numeric"
                                    value={draft.sleepDurationMin ?? ''}
                                    onChange={e => setDraft({ ...draft, sleepDurationMin: parseInt(e.target.value, 10) || undefined })}
                                    placeholder="如 460"
                                    className="bg-transparent font-bold text-sm outline-none tabular-nums mt-0.5"
                                    style={{ color: 'var(--lf-ink)' }}
                                />
                            </label>
                        </div>
                        {!!(draft.steps || draft.activeKcal || draft.exerciseMinutes) && (
                            <label className="flex items-center gap-2 text-xs py-2" style={{ color: 'var(--lf-ink)' }}>
                                <input type="checkbox" checked={count} onChange={e => setCountOverride(e.target.checked)} />
                                计入周目标 1 次（已打卡可取消）
                            </label>
                        )}
                        <button
                            type="button"
                            disabled={busy || !isRecordableLifeDate(draft.date, today)}
                            onClick={() => void handleSave()}
                            className="w-full py-2 rounded-xl text-xs font-bold lf-btn-primary"
                        >
                            {!isRecordableLifeDate(draft.date, today) ? '请选择今天或更早的日期' : '确认记入生活手札'}
                        </button>
                    </OrnateFanCard>
                )}
            </div>
        </div>
    );
};

export default BandScreenshotImportSheet;
