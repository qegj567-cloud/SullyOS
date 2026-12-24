import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { APIConfig, BarcodeFoodItem, DietMetricKey, LifeRecordSettings } from '../../types';
import {
    CHINA_FOOD_CATEGORIES,
    searchChinaQuickFoods,
    type ChinaFoodCategory,
    type QuickFoodEntry,
} from '../../utils/chinaFoodQuickDb';
import {
    describeBarcodeRegion,
    detectBarcodeFromFile,
    detectBarcodeFromImageSource,
    hasNativeBarcodeDetector,
    lookupOpenFoodFacts,
    normalizeBarcode,
    scaleFoodMetrics,
} from '../../utils/foodBarcodeApi';
import {
    DIET_METRIC_DEFS,
    parseNutritionLabelWithAi,
} from '../../utils/lifeAiParser';
import { processImage } from '../../utils/file';
import { useImagePicker } from '../../hooks/useImagePicker';
import { useHorizontalDragScroll } from '../../hooks/useHorizontalDragScroll';
import { useGeneration } from '../../hooks/useGeneration';
import { DB } from '../../utils/db';
import GenerationStatus from '../os/GenerationStatus';
import SearchField from '../os/SearchField';
import ImageSendConfirm from './ImageSendConfirm';
import { FourPointStar, LifeIcons, OrnateFanCard } from './OrnatePrimitives';

export interface FoodQuickLookupModalProps {
    initialTab: 'barcode' | 'quickdb';
    mealSlot: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    visibleMetrics: DietMetricKey[];
    settings: LifeRecordSettings | null;
    apiConfig: APIConfig;
    onSaveSettings: (patch: Partial<LifeRecordSettings>) => Promise<void>;
    onClose: () => void;
    onLogFood: (payload: {
        text: string;
        mealSlot: 'breakfast' | 'lunch' | 'dinner' | 'snack';
        metrics: Partial<Record<DietMetricKey, number>>;
        source: string;
        barcode?: string;
    }) => Promise<void>;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

const MAX_BARCODE_CACHE = 150;
export const LABEL_GENERATION = 'life-record:label';
type LabelPhoto = { file: File; code: string | null };
/** 放在模块里：识读期间关掉弹窗或离开，再打开时仍能看到结果、重试原来的照片。 */
let lastPhoto: LabelPhoto | undefined;
let lastResult: BarcodeFoodItem | undefined;

export const FoodQuickLookupModal: React.FC<FoodQuickLookupModalProps> = ({
    initialTab,
    mealSlot,
    visibleMetrics,
    settings,
    apiConfig,
    onSaveSettings,
    onClose: closeModal,
    onLogFood,
    addToast,
}) => {
    const onClose = () => { lastResult = undefined; closeModal(); };
    const [tab, setTab] = useState<'barcode' | 'quickdb'>(initialTab);

    // ─── 条码同步状态 ───
    const [barcodeInput, setBarcodeInput] = useState(lastResult?.barcode ?? '');
    const [busyMsg, setBusyMsg] = useState<string | null>(null);
    const [matchedItem, setMatchedItem] = useState<BarcodeFoodItem | null>(lastResult ?? null);
    const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
    const [amount, setAmount] = useState<string>(String(lastResult?.defaultAmount ?? 100));
    const [cameraActive, setCameraActive] = useState(false);
    // 没能靠条码查到商品的包装照片，等用户确认后识图
    const [labelPhoto, setLabelPhoto] = useState<LabelPhoto | null>(null);

    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const scanTimerRef = useRef<number | null>(null);

    // ─── 常见中式食物库状态 ───
    const [searchQuery, setSearchQuery] = useState('');
    const [category, setCategory] = useState<'all' | ChinaFoodCategory>('all');
    const [portionScale, setPortionScale] = useState<number>(1);
    const { dragScrollProps: catDragProps } = useHorizontalDragScroll<HTMLDivElement>();

    const canLiveScan = useMemo(
        () => hasNativeBarcodeDetector() && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
        [],
    );

    const stopCamera = () => {
        if (scanTimerRef.current !== null) {
            window.clearInterval(scanTimerRef.current);
            scanTimerRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(t => t.stop());
            streamRef.current = null;
        }
        setCameraActive(false);
    };

    useEffect(() => () => stopCamera(), []);

    const cacheBarcodeItem = async (item: BarcodeFoodItem) => {
        if (!item.barcode) return;
        // 识读可能在弹窗关闭后才完成，以库里最新的为准
        const prev = (await DB.getLifeRecordSettings())?.barcodeFoodCache || {};
        const merged: Record<string, BarcodeFoodItem> = {
            ...prev,
            [item.barcode]: item,
        };
        const entries = Object.values(merged).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        const trimmed: Record<string, BarcodeFoodItem> = {};
        for (const it of entries.slice(0, MAX_BARCODE_CACHE)) {
            trimmed[it.barcode] = it;
        }
        await onSaveSettings({ barcodeFoodCache: trimmed });
    };

    const applyFoundItem = (item: BarcodeFoodItem) => {
        setMatchedItem(item);
        setNotFoundCode(null);
        setAmount(String(item.defaultAmount || (item.basis === '100g' ? 100 : 1)));
    };

    const queryBarcode = async (rawCode: string) => {
        const code = normalizeBarcode(rawCode);
        if (!code) {
            addToast('请输入 8～14 位有效商品条码数字', 'error');
            return;
        }
        setBarcodeInput(code);
        setNotFoundCode(null);

        // 1. 本机已扫缓存秒出
        const cached = settings?.barcodeFoodCache?.[code];
        if (cached) {
            applyFoundItem(cached);
            addToast('已从本机条码记录同步', 'success');
            return;
        }

        // 2. 查询 Open Food Facts 全球与中国开源商品库
        setBusyMsg(`正在公开库检索条码 ${code}…`);
        try {
            const remote = await lookupOpenFoodFacts(code);
            if (remote) {
                applyFoundItem(remote);
                await cacheBarcodeItem(remote);
                addToast(`已同步：${remote.name}`, 'success');
            } else {
                setMatchedItem(null);
                setNotFoundCode(code);
            }
        } catch (err: any) {
            setNotFoundCode(code);
            addToast(err?.message || '公开条码库暂时无法连接，可拍摄包装背面的营养成分表进行识读', 'info');
        } finally {
            setBusyMsg(null);
        }
    };

    const startLiveCameraScan = async () => {
        if (!canLiveScan) {
            labelPicker.open();
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: 'environment' } },
                audio: false,
            });
            streamRef.current = stream;
            setCameraActive(true);
            window.setTimeout(() => {
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    videoRef.current.play().catch(() => {});
                }
            }, 40);

            scanTimerRef.current = window.setInterval(async () => {
                const video = videoRef.current;
                if (!video || video.readyState < 2) return;
                const detected = await detectBarcodeFromImageSource(video);
                if (detected) {
                    stopCamera();
                    void queryBarcode(detected);
                }
            }, 380);
        } catch {
            stopCamera();
            addToast('无法获取摄像头权限，可改用「拍包装 / 营养表」', 'info');
        }
    };

    const labelPicker = useImagePicker('食品包装照片', async file => {
        setLabelPhoto(null);
        setBusyMsg('正在识读照片中的条码…');
        try {
            // 第一步：先尝试本机原生条码解码（不耗 Token）
            const localCode = await detectBarcodeFromFile(file);
            if (localCode) {
                setBarcodeInput(localCode);
                const cached = settings?.barcodeFoodCache?.[localCode];
                if (cached) {
                    applyFoundItem(cached);
                    addToast(`已从本机记录读取：${cached.name}`, 'success');
                    return;
                }
                const offHit = await lookupOpenFoodFacts(localCode).catch(error => {
                    console.warn('[life-record] 公开条码库查询失败，改用识图', error);
                    return null;
                });
                if (offHit) {
                    applyFoundItem(offHit);
                    await cacheBarcodeItem(offHit).catch(error => { throw new Error('条码记录未保存，请重试', { cause: error }); });
                    addToast(`扫码同步成功：${offHit.name}`, 'success');
                    return;
                }
            }

            // 第二步：未收录国货或拍的是背面《营养成分表（千焦 kJ / NRV%）》，确认后走视觉解析并缓存
            setLabelPhoto({ file, code: localCode });
        } finally {
            setBusyMsg(null);
        }
    });

    const generation = useGeneration(LABEL_GENERATION, {
        onSettled: outcome => {
            if (outcome === 'done' && lastResult) {
                applyFoundItem(lastResult);
                if (lastResult.barcode) setBarcodeInput(lastResult.barcode);
            }
            if (outcome === 'stopped') setLabelPhoto(lastPhoto ?? null); // 回到预览，可重新识读或更换图片
        },
    });

    const recognizeLabel = async (photo: LabelPhoto) => {
        setLabelPhoto(null);
        lastPhoto = photo;
        const typedCode = normalizeBarcode(barcodeInput);
        const item = await generation.run('正在识读营养成分表', async gen => {
            const imageUrl = await gen.wait(processImage(photo.file));
            const parsed = await parseNutritionLabelWithAi({
                imageUrl,
                barcodeHint: photo.code || typedCode || undefined,
                apiConfig,
                signal: gen.signal,
            });
            gen.commit();
            const found: BarcodeFoodItem = {
                barcode: parsed.barcode || photo.code || typedCode || '',
                name: parsed.name,
                brand: parsed.brand,
                basis: parsed.basis,
                servingHint: parsed.servingHint,
                defaultAmount: parsed.basis === '100g' ? 100 : 1,
                metrics: parsed.metrics,
                source: 'ai_label',
                updatedAt: Date.now(),
            };
            lastResult = found;
            return found;
        });
        if (!item?.barcode) return;
        try {
            await cacheBarcodeItem(item);
            addToast(`已识读营养表：${item.name}（已记住该条码）`, 'success');
        } catch (err) {
            console.warn('[life-record] 条码记录保存失败', err);
            addToast('条码记录未保存，请重试', 'error');
        }
    };
    const busy = !!busyMsg || generation.running;

    const scaledMatchedMetrics = useMemo(() => {
        if (!matchedItem) return {};
        const numAmt = parseFloat(amount);
        const factor = matchedItem.basis === '100g'
            ? ((Number.isFinite(numAmt) && numAmt > 0 ? numAmt : 100) / 100)
            : (Number.isFinite(numAmt) && numAmt > 0 ? numAmt : 1);
        return scaleFoodMetrics(matchedItem.metrics, factor);
    }, [matchedItem, amount]);

    const handleConfirmMatched = async () => {
        if (!matchedItem) return;
        const numAmt = parseFloat(amount);
        const suffix = matchedItem.basis === '100g'
            ? `${Number.isFinite(numAmt) && numAmt > 0 ? numAmt : 100}g`
            : `${Number.isFinite(numAmt) && numAmt > 0 ? numAmt : 1}份`;
        const fullTitle = `${matchedItem.brand ? `${matchedItem.brand} ` : ''}${matchedItem.name}（${suffix}）`;
        await onLogFood({
            text: fullTitle,
            mealSlot,
            metrics: scaledMatchedMetrics,
            source: matchedItem.source === 'ai_label' ? 'ai_label' : 'barcode',
            ...(matchedItem.barcode ? { barcode: matchedItem.barcode } : {}),
        });
        onClose();
    };

    const quickFoods = useMemo(
        () => searchChinaQuickFoods(searchQuery, category),
        [searchQuery, category],
    );

    const handleQuickPick = async (entry: QuickFoodEntry) => {
        const scaled = scaleFoodMetrics(entry.metrics, portionScale);
        const label = portionScale === 1
            ? `${entry.name}（${entry.portionLabel}）`
            : `${entry.name} ×${portionScale}份`;
        await onLogFood({
            text: label,
            mealSlot,
            metrics: scaled,
            source: 'quick_db',
        });
        addToast(`已记入：${label}`, 'success');
        onClose();
    };

    const metricKeysToPreview: DietMetricKey[] = visibleMetrics.length > 0
        ? visibleMetrics
        : ['kcal', 'carb', 'protein'];

    const cachedList = useMemo(() => {
        const map = settings?.barcodeFoodCache || {};
        return Object.values(map).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 6);
    }, [settings?.barcodeFoodCache]);

    return (
        <div
            role="dialog"
            aria-label="条码同步与常见食物速查"
            className="absolute inset-0 z-[115] flex items-center justify-center short:items-start short:overflow-y-auto p-3.5 animate-fade-in"
            style={{ background: 'var(--lf-overlay)', backdropFilter: 'blur(3px)' }}
            onClick={() => {
                stopCamera();
                onClose();
            }}
        >
            <div
                onClick={e => e.stopPropagation()}
                className="lf-ticket-plaque w-full max-w-[390px] max-h-[88%] short:my-auto short:max-h-full short-kb:!max-h-none short-kb:shrink-0 flex flex-col overflow-hidden rounded-2xl"
            >
                {labelPicker.input}
                {labelPhoto && <ImageSendConfirm file={labelPhoto.file} title="包装照片" onSend={() => void recognizeLabel(labelPhoto)} onReplace={labelPicker.open} onClose={() => setLabelPhoto(null)} />}
                {/* 顶栏 */}
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: 'var(--lf-rule)' }}>
                    <div className="flex items-center gap-1.5">
                        <FourPointStar size={8} color="var(--lf-crimson)" />
                        <h3 className="text-[14px] font-bold tracking-[0.04em]" style={{ color: 'var(--lf-crimson)' }}>
                            免手填饮食同步册
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={() => { stopCamera(); onClose(); }}
                        className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] px-2 py-0.5 text-xs font-semibold"
                        style={{ color: 'var(--lf-muted)' }}
                    >
                        关闭 ✕
                    </button>
                </div>

                {/* 双模式切换 */}
                <div className="grid grid-cols-2 gap-1.5 my-2.5">
                    <button
                        type="button"
                        onClick={() => setTab('barcode')}
                        className={`py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${tab === 'barcode' ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                    >
                        {LifeIcons.barcode('currentColor')}
                        <span>条码 / 包装营养表</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => { stopCamera(); setTab('quickdb'); }}
                        className={`py-1.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 ${tab === 'quickdb' ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                    >
                        {LifeIcons.diet('currentColor')}
                        <span>中式常见食物库</span>
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
                    {tab === 'barcode' ? (
                        <>
                            <p className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                                支持中国 690–699 及全球商品条码检索（开源 Open Food Facts 公开库）。若遇未收录的新款国货零食，拍摄背面<strong>「营养成分表」</strong>即可自动将千焦 (kJ) 换算为 kcal，并永久保存该条码。
                            </p>

                            {/* 扫码与拍包装双入口 */}
                            <div className="grid grid-cols-2 gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => cameraActive ? stopCamera() : void startLiveCameraScan()}
                                    className="py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 lf-btn-primary disabled:opacity-50"
                                >
                                    {LifeIcons.barcode('currentColor')}
                                    <span>{cameraActive ? '停止摄像头' : (canLiveScan ? '摄像头扫条码' : '拍条码识读')}</span>
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => labelPicker.open()}
                                    className="py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 lf-btn-brass disabled:opacity-50"
                                >
                                    {LifeIcons.camera('currentColor')}
                                    <span>拍包装 / 营养表</span>
                                </button>
                            </div>

                            {cameraActive && (
                                <div className="relative rounded-2xl overflow-hidden border" style={{ borderColor: 'var(--lf-brass)', background: '#0e0b0b' }}>
                                    <video ref={videoRef} playsInline muted className="w-full h-36 object-cover" />
                                    <div className="pointer-events-none absolute inset-x-6 top-1/2 -translate-y-1/2 h-0.5 bg-rose-400/80 shadow-[0_0_8px_#fb7185]" />
                                    <div className="text-center text-xs py-1 text-amber-100/90 bg-black/65">
                                        将商品条形码对准横线即可自动识别
                                    </div>
                                </div>
                            )}

                            {/* 手输条码框 */}
                            <div className="flex items-end gap-2">
                                <input
                                    inputMode="numeric"
                                    value={barcodeInput}
                                    onChange={e => setBarcodeInput(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') void queryBarcode(barcodeInput); }}
                                    placeholder="或输入条码数字（如 6901285991240）"
                                    className="lf-ruled-input flex-1 min-w-0 tabular-nums"
                                />
                                <button
                                    type="button"
                                    disabled={busy || !barcodeInput.trim()}
                                    onClick={() => void queryBarcode(barcodeInput)}
                                    className="px-3.5 py-1.5 rounded-xl text-xs font-bold lf-btn-brass shrink-0 disabled:opacity-45"
                                >
                                    查询
                                </button>
                            </div>

                            {busyMsg && (
                                <div className="py-3 text-center text-xs italic" style={{ color: 'var(--lf-crimson)' }}>
                                    ✦ {busyMsg}
                                </div>
                            )}

                            <GenerationStatus generation={generation} layout="inline"
                                onRetry={lastPhoto && (() => void recognizeLabel(lastPhoto!))} />

                            {/* 未收录国货一键拍营养表引导 */}
                            {notFoundCode && !busy && (
                                <OrnateFanCard alt className="space-y-2">
                                    <div className="text-xs font-bold" style={{ color: 'var(--lf-crimson)' }}>
                                        公开库暂未收录条码 {notFoundCode}
                                    </div>
                                    <div className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                                        {describeBarcodeRegion(notFoundCode)}部分新款零食尚未被社区录入。请点击下方按钮，拍摄包装背面的<strong>营养成分表</strong>，AI 会自动换算千焦并绑定至此条码，再次扫描时可直接显示。
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => labelPicker.open()}
                                        className="w-full py-2 rounded-xl text-xs font-bold lf-btn-primary"
                                    >
                                        拍摄背面「营养成分表」，自动提取并绑定条码
                                    </button>
                                </OrnateFanCard>
                            )}

                            {/* 命中的商品卡片 */}
                            {matchedItem && (
                                <OrnateFanCard className="space-y-2.5">
                                    <div>
                                        <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--lf-muted)' }}>
                                            <span>{matchedItem.barcode ? describeBarcodeRegion(matchedItem.barcode) : '包装营养识读'}</span>
                                            <span>基准：{matchedItem.servingHint || (matchedItem.basis === '100g' ? '每100g' : '每1份')}</span>
                                        </div>
                                        <div className="text-[13.5px] font-bold mt-0.5" style={{ color: 'var(--lf-ink)' }}>
                                            {matchedItem.brand ? `${matchedItem.brand} · ` : ''}{matchedItem.name}
                                        </div>
                                    </div>

                                    {/* 食用分量快速点选 */}
                                    <div className="space-y-1.5">
                                        <div className="flex items-center justify-between text-xs">
                                            <span style={{ color: 'var(--lf-muted)' }}>
                                                本次食用{matchedItem.basis === '100g' ? '克/毫升数' : '份数'}：
                                            </span>
                                            <label className="flex items-baseline gap-1">
                                                <input
                                                    inputMode="decimal"
                                                    value={amount}
                                                    onChange={e => setAmount(e.target.value)}
                                                    className="lf-ruled-input w-16 text-right font-bold tabular-nums"
                                                />
                                                <span className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                                                    {matchedItem.basis === '100g' ? 'g/ml' : '份'}
                                                </span>
                                            </label>
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {(matchedItem.basis === '100g' ? ['50', '100', '150', '250'] : ['0.5', '1', '1.5', '2']).map(preset => (
                                                <button
                                                    key={preset}
                                                    type="button"
                                                    onClick={() => setAmount(preset)}
                                                    className="relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] px-2.5 py-0.5 rounded-xl text-xs font-semibold tabular-nums"
                                                    style={amount === preset ? {
                                                        background: 'var(--lf-crimson)',
                                                        color: '#fdf9f1',
                                                    } : {
                                                        background: 'var(--lf-chip-bg)',
                                                        color: 'var(--lf-muted)',
                                                        border: '1px solid var(--lf-rule)',
                                                    }}
                                                >
                                                    {preset}{matchedItem.basis === '100g' ? 'g' : '份'}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* 按关注指标实时预览 */}
                                    <div className="flex flex-wrap gap-1.5 pt-1">
                                        {metricKeysToPreview.map(k => {
                                            const def = DIET_METRIC_DEFS.find(d => d.key === k);
                                            const val = scaledMatchedMetrics[k];
                                            if (!def || val === undefined) return null;
                                            return (
                                                <span
                                                    key={k}
                                                    className="px-2 py-0.5 rounded-xl text-[11px] font-semibold tabular-nums"
                                                    style={{
                                                        background: 'var(--lf-chip-bg)',
                                                        color: 'var(--lf-crimson)',
                                                        border: '1px solid var(--lf-rule)',
                                                    }}
                                                >
                                                    {def.shortLabel} {val}{def.unit}
                                                </span>
                                            );
                                        })}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => void handleConfirmMatched()}
                                        className="w-full py-2 rounded-xl text-xs font-bold lf-btn-primary"
                                    >
                                        ✦ 记入本餐手札
                                    </button>
                                </OrnateFanCard>
                            )}

                            {/* 最近扫过的条码历史 */}
                            {!matchedItem && cachedList.length > 0 && (
                                <div className="pt-1 space-y-1.5">
                                    <div className="text-xs font-bold tracking-[0.12em]" style={{ color: 'var(--lf-muted)' }}>
                                        最近扫描的常购商品（点按选用）
                                    </div>
                                    <div className="space-y-1">
                                        {cachedList.map(it => (
                                            <button
                                                key={it.barcode}
                                                type="button"
                                                onClick={() => applyFoundItem(it)}
                                                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-left text-xs"
                                                style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}
                                            >
                                                <span className="truncate font-medium" style={{ color: 'var(--lf-ink)' }}>
                                                    {it.brand ? `${it.brand} · ` : ''}{it.name}
                                                </span>
                                                <span className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--lf-muted)' }}>
                                                    {it.barcode}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    ) : (
                        /* ═══ Tab 2: 内置中式常见食物速查库 ═══ */
                        <>
                            <SearchField
                                value={searchQuery}
                                onChange={setSearchQuery}
                                aria-label="搜索常见食物"
                                placeholder="搜索食物，如茶叶蛋、豆浆、螺蛳粉"
                                inputClassName="lf-ruled-input"
                            />

                            {/* 分类横滑条（支持鼠标左键按住拖拽滑动） */}
                            <div {...catDragProps} className="lf-drag-strip flex items-center gap-1.5 py-1">
                                {CHINA_FOOD_CATEGORIES.map(cat => {
                                    const active = category === cat.key;
                                    return (
                                        <button
                                            key={cat.key}
                                            type="button"
                                            onClick={() => setCategory(cat.key)}
                                            className="shrink-0 px-2.5 py-1 rounded-xl text-xs font-semibold"
                                            style={active ? {
                                                background: 'var(--lf-crimson)',
                                                color: '#fdf9f1',
                                            } : {
                                                background: 'var(--lf-chip-bg)',
                                                color: 'var(--lf-muted)',
                                                border: '1px solid var(--lf-rule)',
                                            }}
                                        >
                                            {cat.label}
                                        </button>
                                    );
                                })}
                            </div>

                            {/* 份量倍率 */}
                            <div className="flex items-center justify-between text-xs px-0.5">
                                <span style={{ color: 'var(--lf-muted)' }}>点选分量倍率：</span>
                                <div className="flex gap-1">
                                    {[0.5, 1, 1.5, 2].map(sc => (
                                        <button
                                            key={sc}
                                            type="button"
                                            onClick={() => setPortionScale(sc)}
                                            className="relative before:absolute before:-inset-y-2 before:-inset-x-0.5 before:content-[''] px-2 py-0.5 rounded-xl font-bold tabular-nums"
                                            style={portionScale === sc ? {
                                                background: 'var(--lf-crimson)',
                                                color: '#fffdf7',
                                            } : {
                                                background: 'var(--lf-chip-bg)',
                                                color: 'var(--lf-muted)',
                                            }}
                                        >
                                            {sc}×
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {/* 食物列表 */}
                            <div className="space-y-1.5 max-h-[290px] overflow-y-auto pr-0.5">
                                {quickFoods.map(item => {
                                    const scaled = scaleFoodMetrics(item.metrics, portionScale);
                                    const badges = metricKeysToPreview
                                        .map(k => {
                                            const def = DIET_METRIC_DEFS.find(d => d.key === k);
                                            const v = scaled[k];
                                            return def && v !== undefined && v > 0 ? `${def.shortLabel}${v}${def.unit}` : null;
                                        })
                                        .filter(Boolean)
                                        .slice(0, 3);
                                    return (
                                        <div
                                            key={item.id}
                                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl"
                                            style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="text-xs font-bold truncate" style={{ color: 'var(--lf-ink)' }}>
                                                    {item.name}
                                                    <span className="text-[11px] font-normal ml-1.5" style={{ color: 'var(--lf-muted)' }}>
                                                        {item.portionLabel}{portionScale !== 1 ? ` ×${portionScale}` : ''}
                                                    </span>
                                                </div>
                                                {badges.length > 0 && (
                                                    <div className="text-[11px] mt-0.5 tabular-nums truncate" style={{ color: 'var(--lf-muted)' }}>
                                                        {badges.join(' · ')}
                                                    </div>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => void handleQuickPick(item)}
                                                className="shrink-0 px-2.5 py-1 rounded-xl text-xs font-bold lf-btn-primary"
                                            >
                                                + 记入
                                            </button>
                                        </div>
                                    );
                                })}
                                {quickFoods.length === 0 && (
                                    <div className="py-6 text-center text-xs italic" style={{ color: 'var(--lf-muted)' }}>
                                        未找到匹配的食物，可返回上一层填写名称并使用「AI 估算」
                                        {searchQuery.trim() && category !== 'all' && (
                                            <button type="button" className="mt-2 block mx-auto px-2 py-1 not-italic underline"
                                                onClick={() => setCategory('all')}>显示全部</button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default FoodQuickLookupModal;
