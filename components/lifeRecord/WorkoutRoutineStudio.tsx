import React, { useEffect, useRef, useState } from 'react';
import type { APIConfig, WorkoutMove, WorkoutRoutine } from '../../types';
import {
    MAX_MOVE_THUMBS,
    extractWorkoutRoutineFromText,
    extractWorkoutRoutineFromVideo,
    formatSecondsClock,
    getMoveThumbs,
} from '../../utils/videoRoutineExtractor';
import { processImage } from '../../utils/file';
import { imageFailure } from '../../hooks/useImagePicker';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { deleteBlobRefIfUnreferenced, migrateDataUrlToRef } from '../../utils/blobRef';
import TokenImg from '../os/TokenImg';
import GenerationStatus from '../os/GenerationStatus';
import { useGeneration } from '../../hooks/useGeneration';
import { getGenerationState } from '../../utils/generationRuns';
import {
    FourPointStar,
    LifeIcons,
    OrnateFanCard,
    OrnateSectionTitle,
    OrnateTicketPlaque,
} from './OrnatePrimitives';

export interface WorkoutRoutineStudioProps {
    routines: WorkoutRoutine[];
    apiConfig: APIConfig;
    onSaveRoutine: (routine: WorkoutRoutine) => Promise<void>;
    onDeleteRoutine: (routine: WorkoutRoutine) => Promise<void>;
    onStartRoutine: (routine: WorkoutRoutine) => void;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

interface DraftMove {
    id: string;
    name: string;
    sec: string;
    cue: string;
    isRest: boolean;
    thumbRefs: string[];
}

export const ROUTINE_GENERATION = 'life-record:routine';
type RoutineSource = { text: string } | { video: File };
/** 放在模块里：生成期间切到别的分册或离开，回来仍能看到结果、重试原来的内容。 */
let lastSource: RoutineSource | undefined;
let lastRoutine: WorkoutRoutine | undefined;

const createDefaultDraftMoves = (): DraftMove[] => [
    { id: `dm-${Date.now()}-1`, name: '开肩沉肘热身', sec: '45', cue: '沉肩夹背，配合均匀呼吸', isRest: false, thumbRefs: [] },
    { id: `dm-${Date.now()}-2`, name: '组间调整呼吸', sec: '15', cue: '放松斜方肌', isRest: true, thumbRefs: [] },
];

export const WorkoutRoutineStudio: React.FC<WorkoutRoutineStudioProps> = ({
    routines,
    apiConfig,
    onSaveRoutine,
    onDeleteRoutine,
    onStartRoutine,
    addToast,
}) => {
    const [showComposer, setShowComposer] = useState(false);
    const [editingRoutine, setEditingRoutine] = useState<WorkoutRoutine | null>(null);
    const [draftTitle, setDraftTitle] = useState('');
    const [draftMoves, setDraftMoves] = useState<DraftMove[]>(createDefaultDraftMoves);

    const [showAiHelper, setShowAiHelper] = useState(false);
    const [aiHelperMode, setAiHelperMode] = useState<'text' | 'video'>('text');
    const [rawText, setRawText] = useState(() => lastSource && 'text' in lastSource
        && getGenerationState(ROUTINE_GENERATION).status === 'failed' ? lastSource.text : '');
    const [saveVideoThumbs, setSaveVideoThumbs] = useState(true);
    const [stage, setStage] = useState('');
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    // 每打开一份动作单换一次，生成结果只填回发起时的那一份
    const draftSession = useRef(0);
    const started = useRef<{ session: number; moves: DraftMove[] } | null>(null);
    const untouchedMoves = useRef(draftMoves);

    const [expandedId, setExpandedId] = useState<string | null>(null);

    // 编排草稿内为指定动作添加 1~4 张配图（支持一次多选）
    const movePhotoInputRef = useRef<HTMLInputElement>(null);
    const pendingDraftMoveIdxRef = useRef<number | null>(null);

    // 已保存动作单内直接为某个动作追加配图
    const quickAttachInputRef = useRef<HTMLInputElement>(null);
    const pendingQuickAttachRef = useRef<{ routineId: string; moveId: string } | null>(null);

    const videoInputRef = useRef<HTMLInputElement>(null);

    const openNewComposer = () => {
        setEditingRoutine(null);
        setDraftTitle('');
        draftSession.current++;
        untouchedMoves.current = createDefaultDraftMoves();
        setDraftMoves(untouchedMoves.current);
        setShowAiHelper(false);
        setShowComposer(true);
    };

    const openEditComposer = (routine: WorkoutRoutine) => {
        draftSession.current++;
        setEditingRoutine(routine);
        setDraftTitle(routine.title);
        setDraftMoves(
            routine.moves.map(m => ({
                id: m.id,
                name: m.name,
                sec: String(m.durationSec || 40),
                cue: m.cue || '',
                isRest: Boolean(m.isRest),
                thumbRefs: getMoveThumbs(m),
            })),
        );
        setShowAiHelper(false);
        setShowComposer(true);
    };

    const handlePickDraftMovePhotos = (idx: number) => {
        pendingDraftMoveIdxRef.current = idx;
        movePhotoInputRef.current?.click();
    };

    const onDraftMovePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        const idx = pendingDraftMoveIdxRef.current;
        pendingDraftMoveIdxRef.current = null;
        if (files.length === 0 || idx === null) return;

        const curCount = draftMoves[idx]?.thumbRefs.length || 0;
        const remain = MAX_MOVE_THUMBS - curCount;
        if (remain <= 0) {
            addToast(`每组动作最多可配 ${MAX_MOVE_THUMBS} 张图`, 'info');
            return;
        }

        try {
            const addedRefs: string[] = [];
            for (const file of files.slice(0, remain)) {
                const base64 = await processImage(file);
                const ref = await migrateDataUrlToRef(base64);
                addedRefs.push(ref);
            }
            setDraftMoves(list =>
                list.map((m, i) =>
                    i === idx ? { ...m, thumbRefs: [...m.thumbRefs, ...addedRefs].slice(0, MAX_MOVE_THUMBS) } : m,
                ),
            );
            addToast(`已添加 ${addedRefs.length} 张动作参考图`, 'success');
        } catch (err: any) {
            addToast(imageFailure('动作配图', err), 'error');
        }
    };

    const removeDraftMoveThumb = (moveIdx: number, thumbIdx: number) => {
        setDraftMoves(list =>
            list.map((m, i) =>
                i === moveIdx ? { ...m, thumbRefs: m.thumbRefs.filter((_, ti) => ti !== thumbIdx) } : m,
            ),
        );
    };

    const handleQuickAttachMovePhotos = (routineId: string, moveId: string) => {
        pendingQuickAttachRef.current = { routineId, moveId };
        quickAttachInputRef.current?.click();
    };

    const onQuickAttachFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        e.target.value = '';
        const target = pendingQuickAttachRef.current;
        pendingQuickAttachRef.current = null;
        if (files.length === 0 || !target) return;
        const routine = routines.find(r => r.id === target.routineId);
        const move = routine?.moves.find(m => m.id === target.moveId);
        if (!routine || !move) return;

        const existing = getMoveThumbs(move);
        const remain = MAX_MOVE_THUMBS - existing.length;
        if (remain <= 0) {
            addToast(`每组动作最多可配 ${MAX_MOVE_THUMBS} 张图`, 'info');
            return;
        }

        try {
            const added: string[] = [];
            for (const file of files.slice(0, remain)) {
                const base64 = await processImage(file);
                const ref = await migrateDataUrlToRef(base64);
                added.push(ref);
            }
            const nextThumbs = [...existing, ...added].slice(0, MAX_MOVE_THUMBS);
            const updated: WorkoutRoutine = {
                ...routine,
                updatedAt: Date.now(),
                moves: routine.moves.map(m =>
                    m.id === target.moveId
                        ? { ...m, thumbRef: nextThumbs[0], thumbRefs: nextThumbs }
                        : m,
                ),
            };
            await onSaveRoutine(updated);
            addToast(`已为「${move.name}」添加配图（${nextThumbs.length}/${MAX_MOVE_THUMBS}）`, 'success');
        } catch (err: any) {
            addToast(imageFailure('动作配图', err), 'error');
        }
    };

    const handleQuickRemoveSavedThumb = async (routine: WorkoutRoutine, moveId: string, thumbIdx: number) => {
        const move = routine.moves.find(m => m.id === moveId);
        if (!move) return;
        const prevThumbs = getMoveThumbs(move);
        const removedRef = prevThumbs[thumbIdx];
        const nextThumbs = prevThumbs.filter((_, i) => i !== thumbIdx);
        const updated: WorkoutRoutine = {
            ...routine,
            updatedAt: Date.now(),
            moves: routine.moves.map(m =>
                m.id === moveId
                    ? {
                        ...m,
                        thumbRef: nextThumbs[0],
                        thumbRefs: nextThumbs.length > 0 ? nextThumbs : undefined,
                    }
                    : m,
            ),
        };
        await onSaveRoutine(updated);
        if (removedRef) {
            await deleteBlobRefIfUnreferenced(removedRef).catch(() => {});
        }
    };

    const moveRowStep = (idx: number, dir: -1 | 1) => {
        setDraftMoves(list => {
            const nextIdx = idx + dir;
            if (nextIdx < 0 || nextIdx >= list.length) return list;
            const copy = [...list];
            const [picked] = copy.splice(idx, 1);
            copy.splice(nextIdx, 0, picked);
            return copy;
        });
    };

    const handleSaveDraft = async () => {
        const valid: WorkoutMove[] = draftMoves
            .map((m, i) => {
                const refs = m.thumbRefs.filter(Boolean).slice(0, MAX_MOVE_THUMBS);
                return {
                    id: m.id || `m-${Date.now()}-${i}`,
                    name: m.name.trim(),
                    durationSec: Math.min(1800, Math.max(5, parseInt(m.sec, 10) || 40)),
                    isRest: m.isRest || /^(休息|组间休息)/i.test(m.name.trim()),
                    cue: m.cue.trim() || undefined,
                    ...(refs[0] ? { thumbRef: refs[0] } : {}),
                    ...(refs.length > 0 ? { thumbRefs: refs } : {}),
                };
            })
            .filter(m => m.name);

        if (!draftTitle.trim() || valid.length === 0) {
            addToast('请填写动作单标题，并至少保留一组动作', 'error');
            return;
        }

        const now = Date.now();
        const prevRefs = new Set((editingRoutine?.moves || []).flatMap(m => getMoveThumbs(m)));
        const nextRefs = new Set(valid.flatMap(m => getMoveThumbs(m)));

        const saved: WorkoutRoutine = {
            id: editingRoutine?.id || `routine-${now}`,
            title: draftTitle.trim(),
            totalDurationSec: valid.reduce((s, x) => s + x.durationSec, 0),
            sourceNote: editingRoutine?.sourceNote || '图文动作编排',
            moves: valid,
            createdAt: editingRoutine?.createdAt || now,
            updatedAt: now,
            lastCompletedAt: editingRoutine?.lastCompletedAt,
        };

        await onSaveRoutine(saved);
        for (const oldRef of prevRefs) {
            if (!nextRefs.has(oldRef)) {
                await deleteBlobRefIfUnreferenced(oldRef).catch(() => {});
            }
        }
        draftSession.current++;
        setShowComposer(false);
        setEditingRoutine(null);
        setExpandedId(saved.id);
        addToast(editingRoutine ? `已更新「${saved.title}」` : `已保存动作单「${saved.title}」`, 'success');
    };

    const confirmReplaceMoves = async () => draftMoves === untouchedMoves.current || requestConfirm({
        title: '替换当前动作列表？',
        message: '生成完成后，将替换下方已编排的动作与配图。',
        confirmText: '生成',
        variant: 'warning',
    });

    /** 把生成结果填进发起时的那份草稿；发起它的页面已经离开时，另开一份新草稿。 */
    const fillDraft = () => {
        const routine = lastRoutine;
        const from = started.current;
        lastRoutine = undefined;
        started.current = null;
        if (!routine) return;
        if (from ? from.session !== draftSession.current : showComposer) {
            for (const ref of routine.moves.flatMap(m => getMoveThumbs(m))) {
                void deleteBlobRefIfUnreferenced(ref).catch(error => console.warn('[life-record] 未使用的动作小图清理失败', error));
            }
            addToast('动作单已切换，本次生成结果未填入', 'info');
            return;
        }
        if (!from) openNewComposer();
        const generated = routine.moves.map(m => ({
            id: m.id,
            name: m.name,
            sec: String(m.durationSec),
            cue: m.cue || '',
            isRest: Boolean(m.isRest),
            thumbRefs: getMoveThumbs(m),
        }));
        setDraftTitle(title => title.trim() ? title : routine.title);
        // 等待期间又改过列表的，生成的动作接在后面，不替换手改的内容
        setDraftMoves(list => !from || list === from.moves ? generated : [...list, ...generated]);
        setRawText(text => lastSource && 'text' in lastSource && lastSource.text === text ? '' : text);
        setShowAiHelper(false);
        setShowComposer(true);
        addToast(`已填入 ${routine.moves.length} 组动作草稿，可为任意动作配 0～4 张图后保存`, 'success');
    };
    const generation = useGeneration(ROUTINE_GENERATION, { onSettled: outcome => { if (outcome === 'done') fillDraft(); } });
    // 离开期间已经生成完的
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { fillDraft(); }, []);

    const generateDraft = async (source: RoutineSource) => {
        if (generation.running || !await confirmReplaceMoves()) return;
        started.current = { session: draftSession.current, moves: draftMoves };
        lastSource = source;
        setStage('');
        const titleHint = draftTitle.trim() || undefined;
        await generation.run('text' in source ? '正在整理动作草稿' : '正在拆解跟练视频', async gen => {
            const routine = 'text' in source
                ? await extractWorkoutRoutineFromText({ rawText: source.text, titleHint, apiConfig, signal: gen.signal })
                : await extractWorkoutRoutineFromVideo({
                    file: source.video, titleHint, saveThumbnails: saveVideoThumbs, apiConfig, signal: gen.signal,
                    onStage: text => { if (!gen.signal.aborted) setStage(text.replace(/…$/, '')); },
                });
            gen.commit();
            lastRoutine = routine;
        });
    };

    const handleAiTextToDraft = () => {
        if (!rawText.trim()) {
            addToast('请先粘贴动作清单或训练笔记', 'error');
            return;
        }
        void generateDraft({ text: rawText });
    };

    return (
        <OrnateTicketPlaque withTape className="space-y-3">
            <OrnateSectionTitle
                title="图文跟练动作本"
                subtitle="每组动作可附 0～4 张步骤图（如起始位、发力位、还原位），开练时同步展示方便记忆。"
                rightSlot={
                    <button
                        type="button"
                        onClick={() => (showComposer ? setShowComposer(false) : openNewComposer())}
                        className="px-3.5 py-1.5 text-xs font-bold lf-btn-primary"
                    >
                        {showComposer ? '收起编排' : '+ 新建动作单'}
                    </button>
                }
            />

            {/* 支持一次多选图片（最多补满 4 张） */}
            <input ref={movePhotoInputRef} type="file" accept="image/*" multiple className="hidden" onChange={onDraftMovePhotoFiles} />
            <input ref={quickAttachInputRef} type="file" accept="image/*" multiple className="hidden" onChange={onQuickAttachFiles} />
            <input ref={videoInputRef} type="file" accept="video/*" className="hidden" onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void generateDraft({ video: file });
            }} />
            {confirmDialog}
            <GenerationStatus generation={{ ...generation, label: stage || generation.label }} layout="inline"
                onRetry={lastSource && (() => void generateDraft(lastSource!))} />

            {/* ─── 图文动作编排工作台 ─── */}
            {showComposer && (
                <OrnateFanCard alt className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold" style={{ color: 'var(--lf-crimson)' }}>
                            ✦ {editingRoutine ? `编辑动作单：${editingRoutine.title}` : '新建图文跟练动作单'}
                        </span>
                        <button
                            type="button"
                            onClick={() => setShowAiHelper(v => !v)}
                            className="px-2.5 py-1 text-xs font-bold lf-btn-brass bg-white"
                        >
                            {showAiHelper ? '收起 AI 辅助 ▴' : '✦ AI 从文字/视频生成草稿 ▾'}
                        </button>
                    </div>

                    {showAiHelper && (
                        <div className="rounded-2xl p-3 space-y-2 bg-white" style={{ border: '1px dashed var(--lf-rule-strong)' }}>
                            <div className="flex gap-1.5">
                                <button
                                    type="button"
                                    onClick={() => setAiHelperMode('text')}
                                    className={`flex-1 py-1 text-xs font-bold ${aiHelperMode === 'text' ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                >
                                    粘贴动作文字生成草稿
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAiHelperMode('video')}
                                    className={`flex-1 py-1 text-xs font-bold ${aiHelperMode === 'video' ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                >
                                    本地视频抽帧草稿
                                </button>
                            </div>
                            {aiHelperMode === 'text' ? (
                                <div className="space-y-1.5">
                                    <textarea
                                        value={rawText}
                                        onChange={e => setRawText(e.target.value)}
                                        placeholder="粘贴训练清单（如：天鹅臂45秒、扩胸40秒、休息15秒…），自动拆分至下方列表后可自由配图"
                                        className="w-full h-16 p-2.5 rounded-xl text-xs outline-none resize-none"
                                        style={{ background: 'var(--lf-card-alt)', color: 'var(--lf-ink)', border: '1px solid var(--lf-rule)' }}
                                    />
                                    <button
                                        type="button"
                                        disabled={generation.running}
                                        onClick={handleAiTextToDraft}
                                        className="w-full py-1.5 text-xs font-bold lf-btn-primary disabled:opacity-50"
                                    >
                                        整理至下方动作列表
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--lf-muted)' }}>
                                        <input
                                            type="checkbox"
                                            checked={saveVideoThumbs}
                                            onChange={e => setSaveVideoThumbs(e.target.checked)}
                                        />
                                        <span>自动截取初始姿势图（不保存原视频，生成后可继续补充至 4 张步骤图）</span>
                                    </label>
                                    <button
                                        type="button"
                                        disabled={generation.running}
                                        onClick={() => videoInputRef.current?.click()}
                                        className="w-full py-1.5 text-xs font-bold lf-btn-primary disabled:opacity-50"
                                    >
                                        选择本地短跟练视频提取草稿
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    <input
                        value={draftTitle}
                        onChange={e => setDraftTitle(e.target.value)}
                        placeholder="动作单名称（如：睡前 8 分钟体态拉伸 / 臀腿弹力带）"
                        className="lf-ruled-input w-full font-bold"
                    />

                    {/* 逐动作卡片（每组动作支持 0~4 张步骤参考图） */}
                    <div className="space-y-2.5 max-h-80 overflow-y-auto pr-0.5">
                        {draftMoves.map((mv, idx) => (
                            <div
                                key={mv.id}
                                className="rounded-2xl p-3 space-y-2 bg-white"
                                style={{ border: '1px solid var(--lf-rule)' }}
                            >
                                <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] font-bold tabular-nums shrink-0" style={{ color: 'var(--lf-crimson)' }}>
                                        {String(idx + 1).padStart(2, '0')}.
                                    </span>
                                    <input
                                        value={mv.name}
                                        onChange={e => setDraftMoves(list => list.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))}
                                        placeholder={`动作 ${idx + 1} 名称`}
                                        className="lf-ruled-input flex-1 min-w-0 font-bold !py-0.5"
                                    />
                                    <label className="flex items-baseline gap-0.5 text-xs shrink-0" style={{ color: 'var(--lf-muted)' }}>
                                        <input
                                            type="number"
                                            min={5}
                                            max={1800}
                                            value={mv.sec}
                                            onChange={e => setDraftMoves(list => list.map((x, i) => (i === idx ? { ...x, sec: e.target.value } : x)))}
                                            className="lf-ruled-input w-11 text-center font-bold tabular-nums !py-0.5"
                                        />
                                        <span>秒</span>
                                    </label>
                                </div>

                                <input
                                    value={mv.cue}
                                    onChange={e => setDraftMoves(list => list.map((x, i) => (i === idx ? { ...x, cue: e.target.value } : x)))}
                                    placeholder="发力要领或呼吸提示（可选）"
                                    className="w-full bg-transparent text-xs outline-none"
                                    style={{ color: 'var(--lf-muted)' }}
                                />

                                {/* 0~4 张分步动作参考图横排槽位 */}
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    {mv.thumbRefs.map((ref, ti) => (
                                        <div key={`${ref}-${ti}`} className="relative group">
                                            <TokenImg
                                                value={ref}
                                                alt={`${mv.name || '动作'} 图${ti + 1}`}
                                                className="w-16 h-14 rounded-xl object-cover"
                                                style={{ border: '1px solid var(--lf-rule-strong)' }}
                                            />
                                            <span
                                                className="absolute bottom-0.5 left-1 px-1 rounded text-[10px] font-bold bg-black/45 text-white tabular-nums"
                                            >
                                                {ti + 1}
                                            </span>
                                            <button
                                                type="button"
                                                aria-label={`移除图 ${ti + 1}`}
                                                onClick={() => removeDraftMoveThumb(idx, ti)}
                                                className="before:absolute before:-top-1 before:right-0 before:-bottom-5 before:-left-6 before:content-[''] absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-black/65 text-white text-[9px] flex items-center justify-center"
                                            >
                                                ✕
                                            </button>
                                        </div>
                                    ))}

                                    {mv.thumbRefs.length < MAX_MOVE_THUMBS && (
                                        <button
                                            type="button"
                                            onClick={() => handlePickDraftMovePhotos(idx)}
                                            className="h-14 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-xs font-semibold"
                                            style={{
                                                background: 'var(--lf-card-alt)',
                                                border: '1px dashed var(--lf-rule-strong)',
                                                color: 'var(--lf-crimson)',
                                            }}
                                        >
                                            {LifeIcons.camera('currentColor')}
                                            <span>+ 配图 ({mv.thumbRefs.length}/{MAX_MOVE_THUMBS})</span>
                                        </button>
                                    )}
                                </div>

                                <div className="flex items-center justify-between pt-1 text-xs border-t border-dashed" style={{ borderColor: 'var(--lf-rule-soft)' }}>
                                    <button
                                        type="button"
                                        onClick={() => setDraftMoves(list => list.map((x, i) => (i === idx ? { ...x, isRest: !x.isRest } : x)))}
                                        className={`relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] px-2.5 py-0.5 text-xs ${mv.isRest ? 'lf-btn-primary' : 'lf-btn-brass'}`}
                                    >
                                        {mv.isRest ? '✓ 休息间隙' : '设为休息组'}
                                    </button>
                                    <div className="flex items-center gap-1.5" style={{ color: 'var(--lf-muted)' }}>
                                        <button type="button" disabled={idx === 0} onClick={() => moveRowStep(idx, -1)} className="relative before:absolute before:-inset-y-2.5 before:-inset-x-0.5 before:content-[''] px-2.5 disabled:opacity-30">↑</button>
                                        <button type="button" disabled={idx + 1 >= draftMoves.length} onClick={() => moveRowStep(idx, 1)} className="relative before:absolute before:-inset-y-2.5 before:-inset-x-0.5 before:content-[''] px-2.5 disabled:opacity-30">↓</button>
                                        <button
                                            type="button"
                                            onClick={() => setDraftMoves(list => (list.length > 1 ? list.filter((_, i) => i !== idx) : list))}
                                            className="relative before:absolute before:-inset-y-2.5 before:-left-0.5 before:-right-2 before:content-[''] px-2.5 hover:text-rose-500"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                        <button
                            type="button"
                            onClick={() => setDraftMoves(list => [...list, { id: `dm-${Date.now()}`, name: '', sec: '45', cue: '', isRest: false, thumbRefs: [] }])}
                            className="py-2 text-xs font-bold lf-btn-brass bg-white"
                        >
                            + 加动作
                        </button>
                        <button
                            type="button"
                            onClick={() => setDraftMoves(list => [...list, { id: `dm-${Date.now()}-r`, name: '组间休息', sec: '15', cue: '深呼吸放松', isRest: true, thumbRefs: [] }])}
                            className="py-2 text-xs font-bold lf-btn-brass bg-white"
                        >
                            + 插入休息15s
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveDraft}
                            className="py-2 text-xs font-bold lf-btn-primary"
                        >
                            ✦ 保存动作单
                        </button>
                    </div>
                </OrnateFanCard>
            )}

            {/* ─── 已保存动作单列表 ─── */}
            {routines.length === 0 ? (
                <div className="py-5 px-3 text-center rounded-2xl" style={{ background: 'var(--lf-card-alt)', border: '1px dashed var(--lf-rule-strong)' }}>
                    <p className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                        暂无跟练动作单，可点击右上角「+ 新建动作单」添加，每组动作可配 0～4 张步骤图。
                    </p>
                </div>
            ) : (
                <div className="space-y-2">
                    {routines.map(r => {
                        const isOpen = expandedId === r.id;
                        const totalThumbs = r.moves.reduce((sum, m) => sum + getMoveThumbs(m).length, 0);
                        return (
                            <OrnateFanCard key={r.id} alt={!isOpen} className="!p-3">
                                <div className="flex items-center justify-between gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setExpandedId(isOpen ? null : r.id)}
                                        className="min-w-0 flex-1 text-left"
                                    >
                                        <div className="text-[13.5px] font-bold truncate flex items-center gap-1.5" style={{ color: 'var(--lf-ink)' }}>
                                            <FourPointStar size={7} color="var(--lf-crimson)" />
                                            <span className="truncate">{r.title}</span>
                                        </div>
                                        <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--lf-muted)' }}>
                                            共 {r.moves.length} 组 · {formatSecondsClock(r.totalDurationSec)}
                                            {totalThumbs > 0 ? ` · ${totalThumbs} 张参考图` : ''}
                                        </div>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => onStartRoutine(r)}
                                        className="shrink-0 px-3.5 py-1.5 text-xs font-bold lf-btn-primary"
                                    >
                                        原地开练 ›
                                    </button>
                                </div>

                                {isOpen && (
                                    <div className="mt-2.5 pt-2.5 space-y-2 border-t border-dashed" style={{ borderColor: 'var(--lf-rule)' }}>
                                        {r.moves.map((mv, idx) => {
                                            const thumbs = getMoveThumbs(mv);
                                            return (
                                                <div
                                                    key={mv.id}
                                                    className="rounded-xl p-2.5 space-y-1.5 bg-white"
                                                    style={{ border: '1px solid var(--lf-rule)' }}
                                                >
                                                    <div className="flex items-center justify-between gap-2 text-xs">
                                                        <span className="font-bold truncate" style={{ color: 'var(--lf-ink)' }}>
                                                            <span className="tabular-nums mr-1" style={{ color: 'var(--lf-crimson)' }}>
                                                                {String(idx + 1).padStart(2, '0')}.
                                                            </span>
                                                            {mv.name}
                                                        </span>
                                                        <span className="tabular-nums shrink-0 font-bold" style={{ color: 'var(--lf-crimson)' }}>
                                                            {mv.durationSec}s
                                                        </span>
                                                    </div>

                                                    {mv.cue && (
                                                        <p className="text-xs leading-snug" style={{ color: 'var(--lf-muted)' }}>
                                                            {mv.cue}
                                                        </p>
                                                    )}

                                                    {/* 已存动作的 0~4 张配图展示与快捷增删 */}
                                                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                                        {thumbs.map((ref, ti) => (
                                                            <div key={`${ref}-${ti}`} className="relative">
                                                                <TokenImg
                                                                    value={ref}
                                                                    alt={`${mv.name} 图${ti + 1}`}
                                                                    className="w-16 h-12 rounded-lg object-cover"
                                                                    style={{ border: '1px solid var(--lf-rule-strong)' }}
                                                                />
                                                                <span className="absolute bottom-0.5 left-1 px-1 rounded text-[10px] font-bold bg-black/45 text-white tabular-nums">
                                                                    {ti + 1}
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => void handleQuickRemoveSavedThumb(r, mv.id, ti)}
                                                                    className="before:absolute before:-top-1 before:right-0 before:-bottom-5 before:-left-6 before:content-[''] absolute -top-1 -right-1 w-4 h-4 rounded-full bg-black/60 text-white text-[9px] flex items-center justify-center"
                                                                >
                                                                    ✕
                                                                </button>
                                                            </div>
                                                        ))}
                                                        {thumbs.length < MAX_MOVE_THUMBS && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleQuickAttachMovePhotos(r.id, mv.id)}
                                                                className="h-12 px-2.5 rounded-lg flex items-center gap-1 text-xs font-semibold"
                                                                style={{
                                                                    background: 'var(--lf-card-alt)',
                                                                    border: '1px dashed var(--lf-rule-strong)',
                                                                    color: 'var(--lf-crimson)',
                                                                }}
                                                            >
                                                                <span>+配图 ({thumbs.length}/{MAX_MOVE_THUMBS})</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}

                                        <div className="flex items-center justify-between pt-1">
                                            <button
                                                type="button"
                                                onClick={() => openEditComposer(r)}
                                                className="px-3 py-1 text-xs font-bold lf-btn-brass bg-white"
                                            >
                                                编辑编排与配图
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => onDeleteRoutine(r)}
                                                className="relative before:absolute before:-inset-y-2 before:inset-x-0 before:content-[''] text-xs px-2 py-1"
                                                style={{ color: 'var(--lf-muted)' }}
                                            >
                                                删除动作单
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </OrnateFanCard>
                        );
                    })}
                </div>
            )}
        </OrnateTicketPlaque>
    );
};

export default WorkoutRoutineStudio;
