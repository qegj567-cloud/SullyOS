import React, { useEffect, useMemo, useState } from 'react';
import type { APIConfig, DietMetricKey, LifeRecord, LifeRecordSettings, MealPreset } from '../../types';
import {
    DIET_METRIC_DEFS,
    normalizeVisibleDietMetrics,
    parseMealWithAi,
    sanitizeDietMetrics,
} from '../../utils/lifeAiParser';
import { processImageToBlob } from '../../utils/file';
import { putImageBlob, blobToDataUrl, deleteBlobRefIfUnreferenced } from '../../utils/blobRef';
import { imageFailure, useImagePicker } from '../../hooks/useImagePicker';
import { useHorizontalDragScroll } from '../../hooks/useHorizontalDragScroll';
import { useImageViewer } from '../os/ImageViewer';
import TokenImg from '../os/TokenImg';
import GenerationStatus from '../os/GenerationStatus';
import { useGeneration } from '../../hooks/useGeneration';
import { getGenerationState } from '../../utils/generationRuns';
import FoodQuickLookupModal from './FoodQuickLookupModal';
import ImageSendConfirm from './ImageSendConfirm';
import {
    FourPointStar,
    LifeIcons,
    OrnateFanCard,
    OrnateSectionTitle,
    OrnateTicketPlaque,
} from './OrnatePrimitives';

const compressMealPhoto = (file: File) => processImageToBlob(file, {
    maxWidth: 960, quality: 0.7, forceJpeg: true, flattenGif: true,
});

export const MEAL_SLOTS = [
    { key: 'breakfast', label: '晨食 · 早' },
    { key: 'lunch', label: '午膳 · 午' },
    { key: 'dinner', label: '暮食 · 晚' },
    { key: 'snack', label: '茶点 · 加餐' },
] as const;

type MealSlotKey = typeof MEAL_SLOTS[number]['key'];

export const MEAL_GENERATION = 'life-record:meal';
interface MealRequest {
    text: string;
    photo?: Blob;
    mealSlot: MealSlotKey;
    source: 'ai' | 'ai_photo';
    /** 发起时的写入函数，带着当时选中的日期；重试仍记在那一天。 */
    save: DietModuleCardProps['onAddMeal'];
}
/** 正在识别或识别失败的那一餐。放在模块里，离开再回来仍能重试。 */
let lastMeal: MealRequest | undefined;
const failedMeal = () => getGenerationState(MEAL_GENERATION).status === 'failed' ? lastMeal : undefined;

export interface DietModuleCardProps {
    dateLabel: string;
    records: LifeRecord[];
    settings: LifeRecordSettings | null;
    apiConfig: APIConfig;
    onSaveSettings: (patch: Partial<LifeRecordSettings>) => Promise<void>;
    onAddMeal: (payload: Record<string, any>, photoRef?: string) => Promise<void>;
    onEditRecord: (rec: LifeRecord) => void;
    onDeleteRecord: (rec: LifeRecord) => Promise<void>;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

export const DietModuleCard: React.FC<DietModuleCardProps> = ({
    dateLabel,
    records,
    settings,
    apiConfig,
    onSaveSettings,
    onAddMeal,
    onEditRecord,
    onDeleteRecord,
    addToast,
}) => {
    const visibleMetrics = useMemo(
        () => normalizeVisibleDietMetrics(settings?.dietVisibleMetrics),
        [settings?.dietVisibleMetrics],
    );
    const presets = useMemo(() => settings?.mealPresets || [], [settings?.mealPresets]);

    const [showMetricConfig, setShowMetricConfig] = useState(false);
    const [mealSlot, setMealSlot] = useState<MealSlotKey>('lunch');
    const [mealText, setMealText] = useState(() => failedMeal()?.text ?? '');
    const [photo, setPhoto] = useState<Blob | undefined>(() => failedMeal()?.photo);
    const [previewUrl, setPreviewUrl] = useState<string>();
    useEffect(() => {
        const url = photo && URL.createObjectURL(photo);
        setPreviewUrl(url);
        return () => { if (url) URL.revokeObjectURL(url); };
    }, [photo]);
    const [manualMetrics, setManualMetrics] = useState<Record<string, string>>({});
    const [showManualInputs, setShowManualInputs] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const generation = useGeneration(MEAL_GENERATION, {
        // 没记成的，把文字和照片放回输入区，可改用「直接记下」
        onSettled: outcome => {
            if (outcome === 'done') return;
            setMealText(text => text || lastMeal?.text || '');
            setPhoto(current => current ?? lastMeal?.photo);
        },
    });
    const aiBusy = generation.running;
    const [lookupTab, setLookupTab] = useState<'barcode' | 'quickdb' | null>(null);

    const [instantPhoto, setInstantPhoto] = useState<File | null>(null);
    const instantPicker = useImagePicker('餐食照片', setInstantPhoto);
    const attachPicker = useImagePicker('餐食配图', async file => setPhoto(await compressMealPhoto(file)));
    const { show: showImage, viewer } = useImageViewer();

    const { dragScrollProps: presetDragProps } = useHorizontalDragScroll<HTMLDivElement>();
    const { dragScrollProps: slotDragProps } = useHorizontalDragScroll<HTMLDivElement>();

    const toggleMetric = async (key: DietMetricKey) => {
        const exists = visibleMetrics.includes(key);
        const next = exists
            ? visibleMetrics.filter(k => k !== key)
            : [...visibleMetrics, key];
        await onSaveSettings({ dietVisibleMetrics: next });
    };

    const clearAllMetrics = async () => {
        await onSaveSettings({ dietVisibleMetrics: [] });
    };

    const saveMeal = async (payload: Record<string, any>, attachment?: Blob, save = onAddMeal) => {
        const ref = attachment && await putImageBlob(attachment);
        try {
            await save(payload, ref);
        } catch (error) {
            if (ref) await deleteBlobRefIfUnreferenced(ref).catch(() => {});
            throw error;
        }
    };

    /** 识别或估算一餐并入库。 */
    const recordWithAi = async (meal: MealRequest) => {
        if (generation.running) return;
        lastMeal = meal;
        const parsed = await generation.run(meal.photo ? '正在识别餐食' : '正在估算营养', async gen => {
            const result = await parseMealWithAi({
                text: meal.text || undefined,
                imageUrl: meal.photo ? await blobToDataUrl(meal.photo) : undefined,
                apiConfig,
                signal: gen.signal,
            });
            gen.commit();
            await saveMeal(
                {
                    text: result.summaryText,
                    mealSlot: result.mealSlot || meal.mealSlot,
                    metrics: result.metrics,
                    source: meal.source,
                },
                meal.photo,
                meal.save,
            );
            return result;
        });
        if (!parsed) return;
        // 只清掉本次提交的内容，等待期间新填的保留
        setMealText(text => text.trim() === meal.text ? '' : text);
        setPhoto(current => current === meal.photo ? undefined : current);
        addToast(meal.photo ? `AI 已识图记入：${parsed.summaryText}` : 'AI 已估算并记入饮食手札', 'success');
    };

    /**
     * 一键拍餐食直记：确认照片后调 AI 识别菜品与营养并直接入库，不用先填文字。
     */
    const handleInstantPhotoAiLog = async (file: File) => {
        setInstantPhoto(null);
        try {
            const attachment = await compressMealPhoto(file);
            await recordWithAi({ text: mealText.trim(), photo: attachment, mealSlot, source: 'ai_photo', save: onAddMeal });
        } catch (err) {
            addToast(imageFailure('餐食照片', err, file), 'error');
        }
    };

    const readTypedMetrics = (): Partial<Record<DietMetricKey, number>> => {
        const raw: Record<string, number> = {};
        for (const key of visibleMetrics) {
            const v = parseFloat(manualMetrics[key] || '');
            if (Number.isFinite(v) && v >= 0) raw[key] = v;
        }
        return sanitizeDietMetrics(raw);
    };

    /** 只清掉本次提交的内容，等待期间新填的保留。 */
    const resetForm = () => {
        setMealText(text => text === mealText ? '' : text);
        setPhoto(current => current === photo ? undefined : current);
        setManualMetrics(metrics => metrics === manualMetrics ? {} : metrics);
        setShowManualInputs(false);
    };

    const handleDirectSave = async () => {
        if (!mealText.trim() && !photo) {
            addToast('请填写餐食内容，或使用上方「拍餐食」「扫条码」', 'error');
            return;
        }
        setIsSaving(true);
        try {
            const metrics = readTypedMetrics();
            await saveMeal(
                {
                    text: mealText.trim() || '餐食留影记录',
                    mealSlot,
                    ...(Object.keys(metrics).length > 0 ? { metrics } : {}),
                    source: 'manual',
                },
                photo,
            );
            resetForm();
            generation.dismiss();
            addToast('已记录此餐', 'success');
        } catch (err: any) {
            addToast(err?.message || '餐食保存失败，可重试', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleAiSave = async () => {
        if (!mealText.trim() && !photo) {
            addToast('请先填写餐食内容或附图，也可使用「拍餐食」', 'error');
            return;
        }
        await recordWithAi({ text: mealText.trim(), photo, mealSlot, source: 'ai', save: onAddMeal });
    };

    const handleAddFromPreset = async (preset: MealPreset) => {
        await onAddMeal({
            text: preset.name,
            mealSlot: preset.mealSlot || mealSlot,
            ...(preset.metrics ? { metrics: preset.metrics } : {}),
            source: 'preset',
        });
        addToast(`已一键复刻：${preset.name}`, 'success');
    };

    const handleSaveAsPreset = async (rec: LifeRecord) => {
        const name = (rec.payload?.text || '').trim();
        if (!name) return;
        if (presets.some(p => p.name === name)) {
            addToast('已在「常吃清单」中', 'info');
            return;
        }
        const next: MealPreset[] = [
            ...presets,
            {
                id: `mp-${Date.now()}`,
                name,
                mealSlot: rec.payload?.mealSlot,
                metrics: rec.payload?.metrics,
            },
        ];
        await onSaveSettings({ mealPresets: next });
        addToast(`已加入常吃：${name}`, 'success');
    };

    const handleRemovePreset = async (id: string) => {
        await onSaveSettings({ mealPresets: presets.filter(p => p.id !== id) });
    };

    const totals = useMemo(() => {
        return visibleMetrics.map(key => {
            const def = DIET_METRIC_DEFS.find(d => d.key === key)!;
            const sum = records.reduce((acc, r) => acc + (Number(r.payload?.metrics?.[key]) || 0), 0);
            return { ...def, sum: Math.round(sum * 10) / 10 };
        });
    }, [records, visibleMetrics]);

    const slotLabel = (s?: string) => MEAL_SLOTS.find(x => x.key === s)?.label.split(' · ')[0] || '餐食';

    return (
        <div className="space-y-3">
            {/* 01 — 关注指标与当日汇总 */}
            <OrnateTicketPlaque>
                <OrnateSectionTitle
                    numeral="01"
                    title={`${dateLabel}三餐与关注营养`}
                    rightSlot={
                        <button
                            type="button"
                            onClick={() => setShowMetricConfig(v => !v)}
                            className="px-2.5 py-1 rounded-xl text-xs font-bold lf-btn-brass"
                        >
                            {visibleMetrics.length === 0 ? '纯手账模式 ▾' : `仅看 ${visibleMetrics.length} 项指标 ▾`}
                        </button>
                    }
                />

                <div className="flex flex-wrap items-center gap-1.5">
                    {visibleMetrics.length === 0 ? (
                        <span className="text-xs italic" style={{ color: 'var(--lf-muted)' }}>
                            已开启「零数字纯手账模式」——仅记录三餐风味，不显示任何热量与克重。
                        </span>
                    ) : (
                        totals.map(t => (
                            <span
                                key={t.key}
                                className="px-2.5 py-1 rounded-xl text-[11px] font-bold tabular-nums"
                                style={{
                                    background: 'var(--lf-chip-bg)',
                                    color: 'var(--lf-crimson)',
                                    border: '1px solid var(--lf-rule)',
                                }}
                            >
                                {t.shortLabel} {t.sum}{t.unit}
                            </span>
                        ))
                    )}
                </div>

                {showMetricConfig && (
                    <div className="mt-3 pt-2.5 space-y-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                            请勾选需要关注的指标；未勾选的指标在卡片、扫码结果与角色潜意识中均会隐藏：
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                            <button
                                type="button"
                                onClick={clearAllMetrics}
                                className={`px-2.5 py-1 rounded-xl text-xs font-bold ${visibleMetrics.length === 0 ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                            >
                                纯文字（全隐）
                            </button>
                            {DIET_METRIC_DEFS.map(def => {
                                const on = visibleMetrics.includes(def.key);
                                return (
                                    <button
                                        key={def.key}
                                        type="button"
                                        onClick={() => toggleMetric(def.key)}
                                        className={`px-2.5 py-1 rounded-xl text-xs font-bold ${on ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                    >
                                        {def.shortLabel} ({def.unit})
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </OrnateTicketPlaque>

            {/* 常吃横向复刻条（鼠标左键可拖拽滑动） */}
            {presets.length > 0 && (
                <div className="lf-luggage-tag">
                    <span className="lf-luggage-grommet" />
                    <div className="text-[11px] font-bold tracking-[0.16em] mb-1" style={{ color: 'var(--lf-crimson)' }}>
                        FAVORITES · 常吃一键复刻
                    </div>
                    <div {...presetDragProps} className="lf-drag-strip flex items-center gap-1.5 py-2 -my-1.5">
                        {presets.map(p => (
                            <span
                                key={p.id}
                                className="shrink-0 inline-flex items-center gap-1 rounded-xl pl-2.5 pr-1.5 py-1 text-xs"
                                style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}
                            >
                                <button type="button" onClick={() => handleAddFromPreset(p)} className="relative before:absolute before:-inset-y-2.5 before:-left-2.5 before:right-0 before:content-[''] font-semibold" style={{ color: 'var(--lf-ink)' }}>
                                    + {p.name}
                                </button>
                                <button
                                    type="button"
                                    aria-label={`移除常吃 ${p.name}`}
                                    onClick={() => handleRemovePreset(p.id)}
                                    className="relative before:absolute before:-inset-y-3 before:-left-1 before:-right-3 before:content-[''] text-[10px] px-2 opacity-80 hover:opacity-100"
                                    style={{ color: 'var(--lf-muted)' }}
                                >
                                    ✕
                                </button>
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* 02 — 免打字快捷入口 + 手写录入 */}
            <OrnateFanCard className="space-y-3">
                <OrnateSectionTitle numeral="02" title="记录餐食" />

                {/* 餐次选择（支持横滑） */}
                <div {...slotDragProps} className="lf-drag-strip flex items-center gap-1">
                    {MEAL_SLOTS.map(s => {
                        const active = mealSlot === s.key;
                        return (
                            <button
                                key={s.key}
                                type="button"
                                onClick={() => setMealSlot(s.key)}
                                className={`shrink-0 px-2 py-1 rounded-xl text-xs font-bold ${active ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                            >
                                {s.label}
                            </button>
                        );
                    })}
                </div>

                {/* 三大零输入懒人入口 */}
                <div className="lf-meal-tools">
                    <button
                        type="button"
                        disabled={aiBusy || isSaving}
                        onClick={instantPicker.open}
                        className="rounded-xl text-xs font-bold lf-btn-primary disabled:opacity-60"
                    >
                        {LifeIcons.camera('currentColor')}
                        <span>拍餐食</span>
                    </button>
                    <button
                        type="button"
                        disabled={aiBusy || isSaving}
                        onClick={() => setLookupTab('barcode')}
                        className="rounded-xl text-xs font-bold lf-btn-brass"
                    >
                        {LifeIcons.barcode('currentColor')}
                        <span>扫条码</span>
                    </button>
                    <button
                        type="button"
                        disabled={aiBusy || isSaving}
                        onClick={() => setLookupTab('quickdb')}
                        className="rounded-xl text-xs font-bold lf-btn-brass"
                    >
                        {LifeIcons.diet('currentColor')}
                        <span>食物库</span>
                    </button>
                </div>
                {instantPicker.input}
                {attachPicker.input}
                {instantPhoto && <ImageSendConfirm file={instantPhoto} title="餐食照片" action="识别并记录" onSend={() => void handleInstantPhotoAiLog(instantPhoto)} onReplace={instantPicker.open} onClose={() => setInstantPhoto(null)} />}

                {/* 手写横线输入区 */}
                <div className="pt-1 space-y-2">
                    <div className="flex items-end gap-2">
                        <span className="text-xs font-bold pb-1 select-none" style={{ color: 'var(--lf-rose)' }}>1.</span>
                        <input
                            value={mealText}
                            onChange={e => setMealText(e.target.value)}
                            aria-label="餐食内容"
                            placeholder="或直接填写（如：全麦贝果 + 水煮蛋 + 冰美式）"
                            className="lf-ruled-input flex-1 min-w-0"
                        />
                        <button
                            type="button"
                            onClick={attachPicker.open}
                            className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] shrink-0 px-2 py-1 rounded-xl text-xs font-bold lf-btn-brass"
                        >
                            {photo ? '换图' : '+附图'}
                        </button>
                    </div>

                    {previewUrl && (
                        <div className="relative inline-block mt-1">
                            <button type="button" aria-label="查看大图" onClick={() => showImage([{ sources: [previewUrl], name: '餐食配图' }])} className="block">
                                <img src={previewUrl} alt="餐食配图" className="w-20 h-20 object-cover rounded-xl border" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setPhoto(undefined)}
                                className="before:absolute before:-top-0.5 before:-inset-x-2.5 before:-bottom-[18px] before:content-[''] absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/70 text-white text-[10px] flex items-center justify-center"
                            >
                                ✕
                            </button>
                        </div>
                    )}

                    {visibleMetrics.length > 0 && (
                        <div>
                            <button
                                type="button"
                                onClick={() => setShowManualInputs(v => !v)}
                                className="text-xs relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] underline underline-offset-2"
                                style={{ color: 'var(--lf-muted)' }}
                            >
                                {showManualInputs ? '收起营养数值 ▴' : '手动填写营养数值 ▾'}
                            </button>
                            {showManualInputs && (
                                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2">
                                    {visibleMetrics.map(k => {
                                        const def = DIET_METRIC_DEFS.find(d => d.key === k)!;
                                        return (
                                            <label key={k} className="flex items-baseline gap-1.5 px-2 py-1 rounded-xl" style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}>
                                                <span className="text-xs shrink-0" style={{ color: 'var(--lf-muted)' }}>{def.shortLabel}</span>
                                                <input
                                                    inputMode="decimal"
                                                    value={manualMetrics[k] || ''}
                                                    onChange={e => setManualMetrics(prev => ({ ...prev, [k]: e.target.value }))}
                                                    placeholder={def.unit}
                                                    className="w-full min-w-0 bg-transparent text-xs font-bold text-right outline-none tabular-nums"
                                                    style={{ color: 'var(--lf-ink)' }}
                                                />
                                            </label>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    <GenerationStatus generation={generation} layout="inline"
                        onRetry={lastMeal && (() => void recordWithAi(lastMeal!))} />
                    <div className="flex gap-2 pt-1">
                        <button
                            type="button"
                            disabled={aiBusy || isSaving}
                            onClick={handleDirectSave}
                            className="flex-1 py-2 rounded-xl text-xs font-bold lf-btn-brass disabled:opacity-50"
                        >
                            直接记下
                        </button>
                        <button
                            type="button"
                            disabled={aiBusy || isSaving}
                            onClick={handleAiSave}
                            className="flex-1 py-2 rounded-xl text-xs font-bold lf-btn-primary disabled:opacity-60"
                        >
                            ✦ 文字/附图 AI 估算
                        </button>
                    </div>
                </div>
            </OrnateFanCard>

            {/* 03 — 当日餐食手札 */}
            <OrnateFanCard alt>
                <OrnateSectionTitle numeral="03" title={`${dateLabel}已记餐食（${records.length}）`} />
                {records.length === 0 ? (
                    <p className="text-xs text-center py-4 italic" style={{ color: 'var(--lf-muted)' }}>
                        ✦ 尚无记录 · 拍张照片、扫个条码或和角色顺口提一句皆可 ✦
                    </p>
                ) : (
                    <div className="space-y-2">
                        {records.map(rec => {
                            const m = rec.payload?.metrics || {};
                            const shownBadges = visibleMetrics
                                .map(k => {
                                    const def = DIET_METRIC_DEFS.find(d => d.key === k);
                                    const val = Number(m[k]);
                                    return def && Number.isFinite(val) && val > 0
                                        ? `${def.shortLabel} ${val}${def.unit}`
                                        : null;
                                })
                                .filter(Boolean);
                            const srcTag = rec.recordedBy !== 'user'
                                ? `${rec.recordedByName || '角色'}代记`
                                : rec.payload?.source === 'barcode'
                                    ? '条码同步'
                                    : rec.payload?.source === 'ai_label'
                                        ? '营养表识读'
                                        : rec.payload?.source === 'quick_db'
                                            ? '常见食物库'
                                            : (rec.payload?.source === 'ai' || rec.payload?.source === 'ai_photo')
                                                ? 'AI 估算'
                                                : '';

                            return (
                                <div
                                    key={rec.id}
                                    className="rounded-xl p-2.5 flex items-start gap-2.5"
                                    style={{ background: 'var(--lf-card)', border: '1px solid var(--lf-rule)' }}
                                >
                                    {rec.photoRef && (
                                        <button type="button" aria-label="查看大图" onClick={() => showImage([{ sources: [rec.photoRef!], name: '餐食配图' }])} className="shrink-0">
                                            <TokenImg
                                                value={rec.photoRef}
                                                alt=""
                                                className="w-14 h-14 rounded-xl object-cover border"
                                            />
                                        </button>
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center justify-between gap-1">
                                            <span
                                                className="text-[11px] font-bold px-1.5 py-0.5 rounded-lg"
                                                style={{ background: 'var(--lf-chip-bg)', color: 'var(--lf-crimson)', border: '1px solid var(--lf-rule)' }}
                                            >
                                                <FourPointStar size={6} color="currentColor" className="inline mr-1 -mt-0.5" />
                                                {slotLabel(rec.payload?.mealSlot)}
                                                {srcTag ? ` · ${srcTag}` : ''}
                                            </span>
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSaveAsPreset(rec)}
                                                    className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs px-1 py-0.5 font-semibold"
                                                    style={{ color: 'var(--lf-crimson)' }}
                                                >
                                                    +常吃
                                                </button>
                                                <button type="button" onClick={() => onEditRecord(rec)} className="text-xs py-1.5 px-1 shrink-0" style={{ color: 'var(--lf-crimson)' }}>编辑</button>
                                                <button
                                                    type="button"
                                                    onClick={() => onDeleteRecord(rec)}
                                                    className="relative before:absolute before:-inset-y-3 before:-left-1 before:-right-5 before:content-[''] text-[11px] px-1 opacity-80 hover:opacity-100"
                                                    style={{ color: 'var(--lf-muted)' }}
                                                >
                                                    ✕
                                                </button>
                                            </div>
                                        </div>
                                        <div className="text-xs font-semibold mt-1 leading-snug" style={{ color: 'var(--lf-ink)' }}>
                                            {rec.payload?.text || '餐食记录'}
                                        </div>
                                        {shownBadges.length > 0 && (
                                            <div className="flex flex-wrap gap-1 mt-1.5">
                                                {shownBadges.map((b, i) => (
                                                    <span
                                                        key={i}
                                                        className="text-[11px] px-1.5 py-0.5 rounded-lg tabular-nums"
                                                        style={{ background: 'var(--lf-card-alt)', color: 'var(--lf-muted)', border: '1px solid var(--lf-rule-soft)' }}
                                                    >
                                                        {b}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </OrnateFanCard>

            {viewer}
            {lookupTab && (
                <FoodQuickLookupModal
                    initialTab={lookupTab}
                    mealSlot={mealSlot}
                    visibleMetrics={visibleMetrics}
                    settings={settings}
                    apiConfig={apiConfig}
                    onSaveSettings={onSaveSettings}
                    onClose={() => setLookupTab(null)}
                    onLogFood={async payload => {
                        await onAddMeal(payload);
                    }}
                    addToast={addToast}
                />
            )}
        </div>
    );
};

export default DietModuleCard;
