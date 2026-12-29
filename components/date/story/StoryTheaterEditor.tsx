import GenerationStatus from '../../os/GenerationStatus';
import { useGeneration } from '../../../hooks/useGeneration';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, DownloadSimple, LockSimple, UploadSimple, UserCircle } from '@phosphor-icons/react';
import { DB } from '../../../utils/db';
import { storySummaryBoxes } from '../../../utils/storySummaryBoxes';
import StoryMemoryOptions from './StoryMemoryOptions';
import { storyActorContextLimit, storyTheaterThreadId } from '../../../utils/storyTheater';
import TokenImg from '../../os/TokenImg';
import type { CharacterProfile, StoryTheaterEntry, StoryTheaterMask, StoryTheaterPreset, UserProfile } from '../../../types';
import { dedupeTheaterWorldbooks, downloadStoryPreset, estimateStoryTokens, getPresetPromptStats, resolveStoryPresetDocument, resolveStoryTheaterMask, hasStoryTheaterParticipant } from '../../../utils/storyTheater';

interface Props {
    initial: StoryTheaterEntry;
    characters: CharacterProfile[];
    user: UserProfile;
    masks: StoryTheaterMask[];
    maskLocked: boolean;
    modeLocked?: boolean;
    presets: StoryTheaterPreset[];
    onCancel: () => void;
    onManualArchive: (entry: StoryTheaterEntry, signal: AbortSignal) => Promise<void>;
    /** 总结落库后用最新的剧情刷新；发起它的可能是离开前的那份页面。 */
    onArchived: (entry: StoryTheaterEntry) => void;
    onSave: (entry: StoryTheaterEntry) => Promise<void> | void;
    onImportPreset: (file: File) => Promise<StoryTheaterPreset | null>;
    onEditPreset: (preset: StoryTheaterPreset, draft: StoryTheaterEntry) => void;
    onOpenMaskBox: (draft: StoryTheaterEntry) => void;
}

const Toggle: React.FC<{ value: boolean; onChange: (value: boolean) => void; label: string }> = ({ value, onChange, label }) =>
    <button type="button" aria-label={label} aria-pressed={value} onClick={() => onChange(!value)} className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-xl">
        <span aria-hidden="true" className="story-switch-track"><span /></span>
    </button>;

const StoryTheaterEditor: React.FC<Props> = ({ initial, characters, user, masks, maskLocked, modeLocked, presets, onCancel, onSave, onManualArchive, onArchived, onImportPreset, onEditPreset, onOpenMaskBox }) => {
    const [draft, setDraft] = useState<StoryTheaterEntry>({ ...initial });
    const [saving, setSaving] = useState(false);
    const summary = useGeneration(`story-archive:manual:${initial.id}`, { onSettled: outcome => {
        if (outcome === 'done') void DB.getStoryTheaters().then(rows => {
            const latest = rows.find(row => row.id === initial.id);
            if (latest) { setDraft(latest); onArchived(latest); }
        }).catch(error => console.warn('[StoryTheater] 总结后刷新失败', error));
    } });
    const summarizing = summary.running;
    const [summaryError, setSummaryError] = useState('');
    const [pendingLayers, setPendingLayers] = useState<number | null>(null);
    const [hasCompleteReply, setHasCompleteReply] = useState(false);
    useEffect(() => {
        let cancelled = false;
        void DB.getMessagesByCharId(storyTheaterThreadId(initial.id), true).then(rows => {
            if (cancelled) return;
            const pending = rows.filter(row => row.metadata?.source === 'story_theater' && !row.metadata.theaterArchived).sort((a, b) => a.id - b.id);
            setPendingLayers(pending.length);
            setHasCompleteReply(pending[pending.length - 1]?.role === 'assistant');
        }).catch(() => { if (!cancelled) setSummaryError('剧情读取失败，请重新打开'); });
        return () => { cancelled = true; };
    }, [initial.id, initial.updatedAt]);
    const summarize = () => {
        if (!saving) void summary.run('正在总结', gen => onManualArchive(draft, gen.signal));
    };
    const fileInput = useRef<HTMLInputElement>(null);
    const titleInput = useRef<HTMLInputElement>(null);
    const memorySection = useRef<HTMLElement>(null);
    const actors = useMemo(() => characters.filter(char => draft.characterIds.includes(char.id)), [characters, draft.characterIds]);
    const resolvedMask = useMemo(() => resolveStoryTheaterMask(draft.mask, user, characters, masks), [characters, draft.mask, masks, user]);
    const memoryParticipants = useMemo(() => {
        const participantIds = new Set(draft.characterIds);
        if (draft.mask?.type === 'character') participantIds.add(draft.mask.id);
        return characters.filter(char => participantIds.has(char.id));
    }, [characters, draft.characterIds, draft.mask]);
    const books = useMemo(() => dedupeTheaterWorldbooks(memoryParticipants), [memoryParticipants]);
    const canStart = hasStoryTheaterParticipant(draft, characters);
    const preset = presets.find(item => item.id === draft.presetId) || presets[0] || null;
    const effectivePreset = preset ? { ...preset, document: resolveStoryPresetDocument(preset, draft.presetOverride) } : null;
    const presetStats = getPresetPromptStats(effectivePreset);

    const update = <K extends keyof StoryTheaterEntry>(key: K, value: StoryTheaterEntry[K]) => setDraft(current => ({ ...current, [key]: value, updatedAt: Date.now() }));
    const toggleCharacter = (char: CharacterProfile) => setDraft(current => {
        const adding = !current.characterIds.includes(char.id);
        const characterIds = adding ? [...current.characterIds, char.id] : current.characterIds.filter(id => id !== char.id);
        const remaining = characters.filter(item => characterIds.includes(item.id) || (current.mask?.type === 'character' && current.mask.id === item.id));
        const validBooks = new Set(dedupeTheaterWorldbooks(remaining).map(book => book.id));
        return {
            ...current,
            characterIds,
            selectedWorldbookIds: adding ? Array.from(new Set([...current.selectedWorldbookIds, ...(char.mountedWorldbooks || []).map(book => book.id)])) : current.selectedWorldbookIds.filter(id => validBooks.has(id)),
            characterContextLimits: { ...current.characterContextLimits, ...(adding && current.characterContextLimits[char.id] == null ? { [char.id]: 100 } : {}) },
            updatedAt: Date.now(),
        };
    });
    const tokenPreview = useMemo(() => {
        const actorText = [resolvedMask.name, resolvedMask.description, resolvedMask.coreInstruction, resolvedMask.worldview,
            ...actors.map(char => [char.name, char.systemPrompt, char.worldview].join('\n')),
            ...(draft.carryCharacterMemory ? memoryParticipants.map(char => JSON.stringify(char.memories || [])) : []),
        ].join('\n');
        const bookText = books.filter(book => draft.selectedWorldbookIds.includes(book.id)).map(book => book.content).join('\n');
        const presetText = effectivePreset ? effectivePreset.document.prompts.filter(prompt => prompt.enabled).map(prompt => prompt.content).join('\n') : '';
        const archiveText = storySummaryBoxes(draft.archives).map(box => box.summary).join('\n');
        return { actor: estimateStoryTokens(actorText), book: estimateStoryTokens(bookText), preset: estimateStoryTokens(presetText), archive: estimateStoryTokens(archiveText) };
    }, [actors, books, draft, effectivePreset, memoryParticipants, resolvedMask]);
    const save = async () => {
        if (summarizing || saving || !draft.title.trim() || !canStart) return;
        setSaving(true);
        const archiveAfter = Math.max(2, Math.min(200, Number(draft.archiveAfter) || 40));
        const archiveKeepRecent = Math.max(1, Math.min(archiveAfter - 1, Number(draft.archiveKeepRecent) || 5));
        try { await onSave({ ...draft, title: draft.title.trim(), premise: draft.premise.trim(), archiveAfter, archiveKeepRecent, presetId: preset?.id || presets[0]?.id, presetOverride: draft.presetOverride ?? (preset?.builtIn ? preset.document : undefined), updatedAt: Date.now() }); }
        finally { setSaving(false); }
    };

    return <div className="story-setup flex h-full w-full flex-col bg-stone-100 text-slate-800">
        <header className="sully-side-bleed story-safe-header shrink-0 border-b border-slate-200">
            <div className="mx-auto flex min-h-[64px] short:min-h-11 max-w-2xl items-center gap-[6px] whitespace-nowrap px-[8px]">
                <button type="button" aria-label="返回" disabled={saving} onClick={onCancel} className="grid h-[44px] w-[44px] shrink-0 place-items-center rounded-full"><ArrowLeft size={20} /></button>
                <h1 className="min-w-0 flex-1 truncate text-[clamp(16px,1rem,22px)] font-semibold">{initial.title ? '剧情设置' : '新增剧情'}</h1>
                <button type="button" className="min-h-[44px] shrink-0 px-[4px] text-[13px] font-semibold text-violet-700"
                    onClick={() => { memorySection.current?.focus({ preventScroll: true }); memorySection.current?.scrollIntoView({ block: 'start' }); }}>记忆设置</button>
                <button onClick={save} disabled={saving || summarizing || !draft.title.trim() || !canStart} className="min-h-[44px] shrink-0 rounded-full bg-slate-900 px-[10px] text-[13px] font-bold text-white disabled:opacity-50">{saving ? '保存中' : '保存并进入'}</button>
            </div>
        </header>
        {summary.running && <GenerationStatus generation={summary} layout='inline' className='mx-5 mt-3 shrink-0' />}
        <main className='story-page-scroll min-w-0 flex-1 overflow-y-auto px-[16px] py-6 pb-28 [overflow-wrap:anywhere] sm:px-5'><fieldset disabled={summarizing || saving} className='min-w-0 max-w-2xl mx-auto space-y-8'>
            <section>
                <div className='text-xs tracking-[.22em] uppercase font-bold text-violet-500'>01 / Story</div>
                <label className='block mt-2'><span className='text-xs font-bold text-slate-500'>标题 · 必填</span><input ref={titleInput} value={draft.title} onChange={event => update('title', event.target.value)} placeholder='剧情名称' className='mt-1 w-full bg-transparent story-title font-serif font-semibold outline-none placeholder:text-slate-300' /></label>
                <label className='block mt-5'><span className='text-xs font-bold text-slate-500'>剧情介绍 · 可选</span><textarea value={draft.premise} onChange={event => update('premise', event.target.value)} placeholder='不填写也能直接开场；也可以写地点、冲突或必须守住的设定……' className='mt-2 w-full min-h-28 p-4 rounded-2xl bg-white border border-slate-200 text-sm leading-7 resize-y outline-none' /></label>
                <div className='mt-5'><div className='text-xs font-bold text-slate-500'>谁先落笔</div><div className='mt-2 grid grid-cols-2 p-1 rounded-xl bg-slate-200'><button disabled={maskLocked} aria-pressed={draft.openingMode !== 'assistant'} onClick={() => update('openingMode', 'user')} className={`py-2.5 rounded-lg text-xs font-bold disabled:opacity-60 ${(draft.openingMode || 'user') === 'user' ? 'bg-white shadow-sm text-violet-700' : 'text-slate-500'}`}>我先写</button><button disabled={maskLocked} aria-pressed={draft.openingMode === 'assistant'} onClick={() => update('openingMode', 'assistant')} className={`py-2.5 rounded-lg text-xs font-bold disabled:opacity-60 ${draft.openingMode === 'assistant' ? 'bg-white shadow-sm text-violet-700' : 'text-slate-500'}`}>故事先写</button></div><p className='mt-2 text-xs text-slate-400'>{draft.openingMode === 'assistant' ? '进入后可直接让故事根据标题与介绍写出第一幕。' : '进入后由你用当前身份写下第一句话。'}</p></div>
            </section>
            <section className='pt-6 border-t border-slate-200'>
                <div className='text-xs tracking-[.22em] uppercase font-bold text-violet-500'>02 / Cast</div><h2 className='mt-1 text-lg font-semibold'>让谁参与</h2>
                <p className='text-xs text-slate-500'>先决定你是谁，再一次选好这段剧情里的角色。你选择的身份只由你控制，不会自行行动。选已有角色作身份时，可不加其他人，直接开始个人线。</p>
                <button disabled={maskLocked || draft.writesToCharacterMemory} onClick={() => onOpenMaskBox(draft)} className='mt-4 w-full p-[12px] rounded-2xl bg-slate-900 text-white flex flex-wrap items-center gap-[8px] text-left disabled:cursor-not-allowed'>
                    {resolvedMask.avatar ? <TokenImg value={resolvedMask.avatar} alt='' className='w-[44px] h-[44px] rounded-full object-cover' /> : <span className='w-[44px] h-[44px] rounded-full bg-white/10 grid place-items-center'><UserCircle size={24} /></span>}
                    <span className='min-w-0 grow basis-[6rem]'><span className='block text-xs uppercase tracking-[.18em] opacity-90'>你</span><strong className='block mt-1 text-sm truncate'>{resolvedMask.selection.type === 'user' ? '本人' : resolvedMask.name}</strong><span className='block mt-1 text-xs opacity-90'>{resolvedMask.selection.type === 'user' ? '以真实的自己进入剧场' : resolvedMask.selection.type === 'character' ? '扮演已有角色' : '扮演原创人物'}</span></span>
                    <span className='text-xs font-bold opacity-90'>{draft.writesToCharacterMemory ? <span className='inline-flex items-center gap-1'><LockSimple size={13} />真实身份</span> : maskLocked ? <span className='inline-flex items-center gap-1'><LockSimple size={13} />剧情中锁定</span> : '面具箱'}</span>
                </button>
                {(maskLocked || draft.writesToCharacterMemory) && <p className='mt-2 text-xs leading-5 text-slate-500'>{draft.writesToCharacterMemory ? '真实时间陪伴只能使用真实的你，不能扮演已有角色或原创人物。' : '第一段内容发出后，当前身份会锁定，避免中途更换导致人物记忆与叙事视角错位。'}</p>}
                <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-[10px]">
                    {characters.map(char => {
                        const selected = draft.characterIds.includes(char.id);
                        const isMask = draft.mask?.type === 'character' && draft.mask.id === char.id;
                        return <button key={char.id} aria-pressed={selected} disabled={isMask} onClick={() => toggleCharacter(char)}
                            className={`flex min-w-0 items-center gap-[8px] rounded-2xl border p-[10px] text-left disabled:opacity-45 ${selected ? 'bg-violet-50 border-violet-300' : 'bg-white border-slate-200'}`}>
                            {char.avatar ? <TokenImg value={char.avatar} alt="" className="h-[40px] w-[40px] shrink-0 rounded-full object-cover" />
                                : <span aria-hidden="true" className="grid h-[40px] w-[40px] shrink-0 place-items-center rounded-full bg-slate-100 text-sm font-semibold text-violet-700">
                                    {Array.from(char.name?.trim() || '？')[0]}
                                </span>}
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold">{char.name}</span>
                                {isMask && <span className="block text-xs text-violet-500">当前由你扮演</span>}
                            </span>
                            <span className={`h-[16px] w-[16px] shrink-0 rounded-full border-2 ${selected ? 'story-primary border-transparent' : 'border-slate-300'}`} />
                        </button>;
                    })}
                </div>
            </section>
            <section ref={memorySection} tabIndex={-1} aria-label="记忆设置" className="scroll-mt-3 border-t border-slate-200 pt-6">
                <div className="text-xs font-bold tracking-widest text-violet-700">03 / MEMORY</div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-1">
                    <h2 className="text-lg font-semibold">剧情与记忆</h2>
                    {(maskLocked || modeLocked) && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><LockSimple aria-hidden="true" size={14} />模式已锁定</span>}
                </div>
                <div role="group" aria-label="剧情模式" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-200 p-1">
                    <button type="button" className="story-choice" disabled={maskLocked || modeLocked} aria-pressed={draft.writesToCharacterMemory}
                        onClick={() => setDraft(current => current.writesToCharacterMemory ? current : {
                            ...current, mask: { type: 'user' }, writesToCharacterMemory: true, carryCharacterMemory: true, updatedAt: Date.now(),
                        })}>真实时间陪伴</button>
                    <button type="button" className="story-choice" disabled={maskLocked || modeLocked} aria-pressed={!draft.writesToCharacterMemory}
                        onClick={() => setDraft(current => !current.writesToCharacterMemory ? current : {
                            ...current, writesToCharacterMemory: false, carryCharacterMemory: false, updatedAt: Date.now(),
                        })}>虚构剧场</button>
                </div>
                {(maskLocked || modeLocked) && <p className="mt-2 text-xs leading-5 text-slate-500">已有楼层或分支，不能切换模式。{!draft.writesToCharacterMemory && '仍可调整下方记忆设置。'}</p>}
                {draft.writesToCharacterMemory ? <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-800">
                    <h3 className="text-sm font-semibold">记忆输入与输出都会开启</h3>
                    <p className="mt-2 text-[13px] leading-6">会读取角色的既有记忆。你的输入和回复会写入每位角色的日常记录，成为共同经历。</p>
                    <p className="mt-2 text-xs leading-5 text-amber-700">按实际收发时间记录，故事里的日期不改变聊天顺序。角色不得编造或夸大共同经历。</p>
                </div> : <div className="mt-4 space-y-5">
                    <div className="rounded-2xl border border-violet-200 bg-violet-50 px-[12px] py-3">
                        <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <h3 className="text-sm font-semibold">记忆输入</h3>
                                <p role="status" className="mt-1 text-xs font-semibold leading-5 text-violet-700">
                                    {draft.carryCharacterMemory ? '单向读取日常记忆' : '不读取日常记忆'}
                                </p>
                            </div>
                            <Toggle label="记忆输入" value={draft.carryCharacterMemory === true} onChange={value => update('carryCharacterMemory', value)} />
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-700">{draft.carryCharacterMemory
                            ? '续写时将角色已有记忆和选定的聊天原文作为人物背景发送给模型。'
                            : '开启后，角色可带着已有记忆和最近的聊天原文进入故事。'}剧情不会自动写回聊天或记忆宫殿。想把某段往事留给角色，可在「剧情档案」勾选后转为角色记忆。</p>
                        {draft.carryCharacterMemory && memoryParticipants.length > 0 && <div className="mt-3 space-y-2 border-t border-violet-200 pt-3">
                            {memoryParticipants.map(char => <label key={char.id} className="flex items-center gap-[8px] text-sm">
                                <span className="min-w-0 flex-1 break-words">{char.name}{draft.mask?.type === 'character' && draft.mask.id === char.id ? '（当前身份）' : ''} <span className="block text-xs leading-5 text-slate-500">最近原文</span></span>
                                <input type="number" inputMode="numeric" min={0} max={500} value={storyActorContextLimit(draft.characterContextLimits[char.id])}
                                    onChange={event => update('characterContextLimits', { ...draft.characterContextLimits, [char.id]: storyActorContextLimit(Number(event.target.value)) })}
                                    className="min-w-0 w-[clamp(80px,5rem,108px)] rounded-xl border border-slate-200 bg-white px-[8px] py-2 text-right tabular-nums" />
                                <span>条</span>
                            </label>)}
                            <p className="text-xs leading-5 text-slate-600">每人 0–500 条。填 0 只带记忆，不附聊天原文。</p>
                        </div>}
                    </div>
                    <StoryMemoryOptions value={draft.storyMemory} pending={!!draft.pendingArchiveReview}
                        onChange={value => update('storyMemory', value)} />
                    <div>
                        <h3 className="text-base font-semibold">归档方式</h3>
                        <div role="group" aria-label="归档方式" className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-200 p-1">
                            {(['summary', 'vector', 'manual'] as const).map(mode => <button key={mode} type="button"
                                className="story-choice" aria-pressed={(draft.archiveMode === 'manual' ? 'manual' : draft.archiveStrategy) === mode}
                                disabled={summarizing || !!draft.pendingArchiveReview}
                                onClick={() => setDraft(current => ({ ...current, archiveMode: mode === 'manual' ? 'manual' : 'auto', archiveStrategy: mode === 'vector' ? 'vector' : 'summary' }))}>
                                {mode === 'summary' ? '事件盒' : mode === 'vector' ? '独立向量' : '手动总结'}
                            </button>)}
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-500">{draft.archiveMode === 'manual'
                            ? '由你决定何时断章。手动总结会把全部未归档楼层（含最新回复）整理成事件盒，保留原文。'
                            : draft.archiveStrategy === 'vector'
                                ? '按语义查找本分支的前情。使用已配置的 Embedding，整理时优先用副 API，未设置时用主 API。'
                                : '用主 API 整理章节摘要，续写时在本机查找相关往事。'}</p>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                        <div><div className="text-sm font-semibold">归档前确认</div><p className="mt-1 text-xs leading-5 text-slate-500">{draft.pendingArchiveReview ? '请先确认或放弃当前草稿，再更换归档方式。' : '先校对剧情日期和内容，可拆分、增删条目。确认后才用于续写。'}</p></div>
                        <fieldset disabled={!!draft.pendingArchiveReview}><Toggle label="归档前确认" value={!!draft.archiveReviewEnabled} onChange={value => update('archiveReviewEnabled', value)} /></fieldset>
                    </div>
                    {draft.archiveMode === 'manual' ? <div className="space-y-2">
                        <p className="text-xs text-slate-600">{pendingLayers === null ? '正在读取剧情…' : pendingLayers + ' 层未归档'}（一条输入或回复算一层）</p>
                        <button type="button" onClick={() => void summarize()} disabled={summarizing || saving || !pendingLayers || !hasCompleteReply || !draft.title.trim()} className="story-primary w-full rounded-xl py-3 text-sm font-bold disabled:opacity-50">{summarizing ? '正在总结…' : '手动总结'}</button>
                        {!!pendingLayers && !hasCompleteReply && <p className="text-xs text-slate-500">请先完成本轮回复，再总结。</p>}
                        {summary.failure && <GenerationStatus generation={summary} onRetry={summarize} />}
                        {summaryError && <p role="alert" className="text-xs text-rose-700">{summaryError}</p>}
                    </div> : <div>
                        <div className="grid grid-cols-2 items-end gap-3">
                            <label className="min-w-0"><span className="mb-2 block text-xs font-semibold">累计多少层后归档</span>
                                <input type="number" inputMode="numeric" min={2} max={200} value={draft.archiveAfter} onChange={event => update('archiveAfter', Number(event.target.value))} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5" /></label>
                            <label className="min-w-0"><span className="mb-2 block text-xs font-semibold">至少保留最近几层</span>
                                <input type="number" inputMode="numeric" min={1} max={Math.max(1, Number(draft.archiveAfter) - 1)} value={draft.archiveKeepRecent ?? 5} onChange={event => update('archiveKeepRecent', Number(event.target.value))} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5" /></label>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-500">一条输入或回复算一层。归档后保留最近的完整对话。</p>
                    </div>}
                </div>}
            </section>
            <section className='pt-6 border-t border-slate-200'>
                <div className='text-xs tracking-[.22em] uppercase font-bold text-violet-500'>04 / Lore</div><h2 className='mt-1 text-lg font-semibold'>世界书沙盒</h2><p className='text-xs text-slate-500'>从角色挂载项同步并去重；勾选只属于本剧情。</p>
                <div className='mt-3 divide-y divide-slate-100 border-y border-slate-200'>{books.length === 0 ? <div className='py-6 text-center text-xs text-slate-400'>所选角色没有挂载世界书</div> : books.map(book => { const selected = draft.selectedWorldbookIds.includes(book.id); return <button key={book.id} aria-pressed={selected} onClick={() => update('selectedWorldbookIds', selected ? draft.selectedWorldbookIds.filter(id => id !== book.id) : [...draft.selectedWorldbookIds, book.id])} className='w-full py-3 flex items-center gap-3 text-left'><span className={`w-4 h-4 rounded border text-xs text-center text-white ${selected ? 'story-primary border-transparent' : 'border-slate-300'}`}>{selected ? '✓' : ''}</span><span className='min-w-0'><span className='block text-xs font-semibold truncate'>{book.title}</span><span className='block text-xs text-slate-400'>{book.category || '未分类'}</span></span></button>; })}</div>
            </section>
            <section className='pt-6 border-t border-slate-200'>
                <div className='text-xs tracking-[.22em] uppercase font-bold text-violet-500'>05 / Preset</div><h2 className='mt-1 text-lg font-semibold'>装载剧情预设</h2><p className='text-xs text-slate-500'>只支持糯米机专属剧情预设文件；内置预设复制后可编辑。</p>
                <div className="mt-3 flex gap-[8px]">
                    <select aria-label="剧情预设" value={preset?.id || ''} onChange={event => setDraft(current => ({ ...current, presetId: event.target.value, presetOverride: undefined, updatedAt: Date.now() }))}
                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-[12px] py-[10px] text-xs">
                        {presets.map(item => <option key={item.id} value={item.id}>{item.id === preset?.id ? effectivePreset?.document.name || item.name : item.name}</option>)}
                    </select>
                    <button aria-label="导入剧情预设" onClick={() => fileInput.current?.click()} className="grid w-[44px] shrink-0 place-items-center rounded-xl border border-slate-200 bg-white"><UploadSimple size={18} /></button>
                    <button aria-label="导出剧情预设" disabled={!preset} onClick={() => { if (effectivePreset) void downloadStoryPreset(effectivePreset); }} className="grid w-[44px] shrink-0 place-items-center rounded-xl border border-slate-200 bg-white disabled:opacity-30"><DownloadSimple size={18} /></button>
                </div>
                <input ref={fileInput} type='file' accept='.json,.png,application/json,image/png' className='hidden' onChange={async event => { const file = event.target.files?.[0]; event.currentTarget.value = ''; if (!file) return; const imported = await onImportPreset(file); if (imported) setDraft(current => ({ ...current, presetId: imported.id, presetOverride: undefined, updatedAt: Date.now() })); }} />
                {preset && <div className="mt-3 flex flex-wrap items-center justify-between gap-[8px]">
                    <span className="min-w-0 text-xs text-slate-500">启用 {presetStats.enabled}/{presetStats.total} 条 · 按当前顺序与插入位置发送</span>
                    <button onClick={() => onEditPreset(preset, draft)} className="ml-auto shrink-0 text-xs font-bold text-violet-600">打开制作器</button>
                </div>}
                <div className='mt-5 pt-4 border-t border-slate-200'>
                    <div className='flex items-start justify-between gap-5'>
                        <div><div className='text-sm font-semibold'>不发送高级采样参数</div><p className='mt-1 text-xs leading-5 text-slate-500'>默认关闭。仅当接口不接受这些字段时开启；开启后不发送 top_p、frequency_penalty 和 presence_penalty。</p></div>
                        <Toggle label='不发送高级采样参数' value={draft.omitSamplingParams === true} onChange={value => update('omitSamplingParams', value)} />
                    </div>
                    {draft.omitSamplingParams && <p className='mt-3 border-l-2 border-amber-400 pl-3 text-xs leading-5 text-amber-700'>开启后会忽略当前预设中的三项参数，包括非默认值。正常支持酒馆参数的接口请保持关闭。</p>}
                </div>
                <div className='mt-5 pt-4 border-t border-slate-200'>
                    <div className='flex items-start justify-between gap-5'>
                        <div><div className='text-sm font-semibold'>400 兼容模式</div><p className='mt-1 text-xs leading-5 text-slate-500'>仅当接口提示“最后一条消息必须是 user”时开启。</p></div>
                        <Toggle label='400 兼容模式' value={draft.forceUserLastMessage === true} onChange={value => update('forceUserLastMessage', value)} />
                    </div>
                    {draft.forceUserLastMessage && <p className='mt-3 border-l-2 border-amber-400 pl-3 text-xs leading-5 text-amber-700'>开启后会用系统指令代替原生助手预填，可能削弱格式与文风效果。优先建议更换支持该预设的模型。</p>}
                </div>
            </section>
            <section className='pt-6 border-t border-slate-200'>
                <div className='text-xs tracking-[.22em] uppercase font-bold text-violet-500'>06 / Budget</div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-[8px]">
                    <h2 className="text-lg font-semibold">静态配置预算</h2>
                    <strong className="font-serif text-2xl">{Object.values(tokenPreview).reduce((sum, value) => sum + value, 0).toLocaleString()}</strong>
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">这里按角色、世界书、预设与全部事件盒摘要估算。剧场内按实际使用的历史、召回前情和本轮输入等统计完整上下文。</p>
                <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,4rem),1fr))] gap-[8px]">
                    {Object.entries({ '角色': tokenPreview.actor, '世界书': tokenPreview.book, '预设': tokenPreview.preset, '归档': tokenPreview.archive }).map(([label, value]) =>
                        <div key={label} className="rounded-xl border border-slate-200 bg-white py-3 text-center">
                            <div className="text-xs text-slate-400">{label}</div>
                            <div className="mt-1 text-xs font-bold">{value.toLocaleString()}</div>
                        </div>)}
                </div>
            </section>
            <div className='space-y-3'>
                {!draft.title.trim() && <button type='button' onClick={() => {
                    titleInput.current?.focus({ preventScroll: true });
                    titleInput.current?.scrollIntoView({ block: 'center' });
                }} className='block w-full py-2 text-center text-xs font-semibold text-violet-600 underline underline-offset-4'>剧情尚未命名，点击填写名称</button>}
                <button onClick={save} disabled={saving || !draft.title.trim() || !canStart} className='w-full py-4 rounded-2xl bg-slate-900 text-white text-sm font-bold disabled:opacity-30'>{saving ? '正在保存……' : '保存并进入剧情'}</button>
            </div>
        </fieldset></main>
    </div>;
};

export default StoryTheaterEditor;
