import GenerationStatus from '../../os/GenerationStatus';
import { describeGenerationError } from '../../../utils/generationRuns';
import { logShownInPlace } from '../../../utils/requestFailure';
import type { ErrorAdvice } from '../../../utils/errorSelfCheck';
import {meetingAppearance} from '../../../utils/meetingAppearance';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadStoryActorContext, replaceStoryTheaterReply, STORY_REROLL_INSTRUCTION } from '../../../utils/storyTheaterReply';
import { collectStoryRelatedMessageIds, usesStoryMirrors } from '../../../utils/storyTheaterMirrors';
import {
    buildDeleteActiveTailConfirmMessage,
    buildDeleteArchiveTailConfirmMessage,
    buildUnpackStoryArchiveConfirmMessage,
    describeStoryMessageFloorActions,
    resolveStoryVectorApis,
    generateStoryArchiveSummary,
    isStoryMessageArchived,
    restoreTrailingOrphanStoryMessages,
    runStoryAutoArchive,
    truncateStoryTheaterFrom,
    unpackLatestStoryArchive,
} from '../../../utils/storyTheaterArchive';
import { trackEvent } from '../../../utils/analytics';
import { prepareStoryArchiveReview } from '../../../utils/storyArchiveReview';
import { storyTimelinePrompt, storyArchiveFloorTimes, storyArchiveTimeContext } from '../../../utils/storyChronology';
import { recallStory, storyRecallContext, type StoryRecall } from '../../../utils/storyRecall';
import { splitStoryWorldReply, storyWorldGuide } from '../../../utils/storyWorld';
import StoryWorldPanel from './StoryWorldPanel';
import { MeetingGeneration } from '../../../utils/meetingGeneration';
import { Archive, ArrowBendDownRight, ArrowClockwise, ArrowLeft, Broadcast, CaretDown, CaretLeft, CaretRight, ChatCircleDots, Clock, Database, DownloadSimple, Eye, EyeSlash, FilmSlate, GearSix, HeartStraight, Key, MapPin, PencilSimple, SlidersHorizontal, SpinnerGap, Trash, X } from '@phosphor-icons/react';
import { StoryComposer } from './StoryComposer';
import { useOS } from '../../../context/OSContext';
import TokenImg from '../../os/TokenImg';
import { useLlmRetryNotice } from '../../../hooks/useLlmRetryNotice';
import { useConfirmDialog } from '../../../hooks/useConfirmDialog';
import type { CharacterProfile, Message, StoryTheaterArchive, StoryTheaterEntry, StoryTheaterMask, StoryTheaterPreset } from '../../../types';
import { DB } from '../../../utils/db';
import { ContextBuilder } from '../../../utils/context';
import { safeFetchJson, extractContent, type SafeFetchInit } from '../../../utils/safeApi';
import { withReasoningEffort } from '../../../utils/reasoningEffort';
import {
    appendStoryAffinityInputs,
    appendStoryUserTurn,
    buildBareTheaterActorContext,
    buildStoryAffinityAwarenessReminder,
    buildStoryBackstageAftermathReminder,
    buildStoryActorMemoryEnvelope,
    frameStoryBackground,
    storyActorContextLimit,
    buildStoryArchiveMemoryEnvelope,
    buildStoryMultiAffinityGuide,
    buildStoryHistory,
    buildStoryIdentityGuard,
    buildStoryMiniTheaterReminder,
    buildTheaterPersona,
    compileStoryPreset,
    prepareStoryGenerationSettings,
    reconcileStoryAffinityScores,
    dedupeTheaterWorldbooks,
    describeEmptyStoryCompletion,
    estimateStoryTokens,
    formatActorRecentMessages,
    formatStoryTheaterExport,
    getActiveStoryMiniTheaterPrompt,
    getPendingStoryRetryInput,
    isStoryUserLastCompatibilityError,
    makeStoryTheaterFileName,
    macroReplace,
    createStoryTheaterMirrorMessage,
    parseStoryDisplayBlocks,
    REAL_COMPANION_MEMORY_GUARD,
    RELATIONSHIP_TEXTURE_GUIDE,
    resolveStoryTheaterMask,
    hasStoryTheaterParticipant,
    resolveStoryPresetDocument,
    selectStoryArchiveBatch,
    storyTheaterMemoryRecipientIds,
    storyTheaterThreadId,
    type StoryAffinityInput,
    type StoryApiMessage,
    type StoryGenerationSettings,
} from '../../../utils/storyTheater';
import {
    hasRunnableMemoryPalaceLlm,
    storeStoryVectorArchive,
    resolveMemoryPalaceLlm,
    retrieveMemories,
} from '../../../utils/memoryPalace/pipeline';
import { processNewMessagesWithAutoArchive } from '../../../utils/memoryPalace/autoArchive';
import { incrementDigestRound, runCognitiveDigestion } from '../../../utils/memoryPalace';
import { useStoryTask, useStoryTaskGuard } from '../../../hooks/useStoryTaskGuard';
import { getStoryTask, isStoryEditing, runStoryTask, StoryBusyError } from '../../../utils/storyTasks';
import StoryQuickPresetPanel from './StoryQuickPresetPanel';
import { StoryAppearanceButton, useGameComposer } from './StoryTheaterTheme';
import { shareOrDownloadFile } from '../../../utils/shareExport';
import {
    buildStoryContinueInstruction,
    MEETING_CONTINUE_DISPLAY_TEXT,
} from '../../../utils/meetingContinue';

interface Props {
    entry: StoryTheaterEntry;
    preset: StoryTheaterPreset;
    masks: StoryTheaterMask[];
    onBack: () => void;
    onEdit: () => void;
    onOpenVectorMemory?: () => void;
    onOpenArchives?: () => void;
    onOpenTimeline?: (forkAfterMessageId?: number) => void;
    onOpenArchiveReview?: () => void;
    archiveError: string;
    onArchiveError: (entry: StoryTheaterEntry, reason: string) => void;
    onArchiveSaved: (entry: StoryTheaterEntry) => void;
    onEntryChange: (entry: StoryTheaterEntry) => Promise<void> | void;
}

const STORY_PAGE_SIZE = 10;

const StoryPagination: React.FC<{ page: number; pageCount: number; onChange: (page: number) => void; className?: string }> = ({ page, pageCount, onChange, className = '' }) => (
    <nav className={`${className} py-2 border-y border-slate-200 flex items-center justify-between`}>
        <button disabled={page === 0} onClick={() => onChange(Math.max(0, page - 1))} className='w-9 h-9 rounded-full grid place-items-center disabled:opacity-20' aria-label='更早一页'><CaretLeft size={17} /></button>
        <div className='text-center'><div className='text-[11px] font-bold text-slate-600'>第 {page + 1} / {pageCount} 页</div><div className='mt-0.5 text-[11px] text-slate-400'>每页最多 {STORY_PAGE_SIZE} 条内容</div></div>
        <button disabled={page >= pageCount - 1} onClick={() => onChange(Math.min(pageCount - 1, page + 1))} className='w-9 h-9 rounded-full grid place-items-center disabled:opacity-20' aria-label='更新一页'><CaretRight size={17} /></button>
    </nav>
);

const normalizeAffinityInput = (value: any, actor?: CharacterProfile): StoryAffinityInput | undefined => {
    if (!value || typeof value !== 'object') return undefined;
    const delta = Math.max(-100, Math.min(100, Math.round(Number(value.delta) || 0)));
    const reason = String(value.reason || '').trim().slice(0, 200);
    const awareness = value.awareness === 'noticed' ? 'noticed' : 'unnoticed';
    return delta !== 0 || reason ? {
        characterId: String(value.characterId || actor?.id || ''),
        characterName: String(value.characterName || actor?.name || '当前角色'),
        delta,
        reason,
        awareness,
    } : undefined;
};

const affinityInputsFromMessage = (message: Message | undefined, actors: CharacterProfile[]): StoryAffinityInput[] => {
    const values = message?.metadata?.theaterAffinityInputs;
    if (Array.isArray(values)) return values
        .map(value => normalizeAffinityInput(value, actors.find(actor => actor.id === value?.characterId)))
        .filter((value): value is StoryAffinityInput => Boolean(value));
    return [];
};

interface AffinityDraft { delta: number; reason: string; awareness: 'noticed' | 'unnoticed'; }
const EMPTY_AFFINITY_DRAFT: AffinityDraft = { delta: 0, reason: '', awareness: 'unnoticed' };

/** 没有角色会自动整理时，未归档正文估算达到这个数就提示用户去整理。 */
const LONG_STORY_TOKENS = 100_000;
const INTERACTIVE_PRESS_EXCLUDE = 'button, a, input, textarea, select, summary:not([data-story-archive-summary])';

interface DisplayLine { label?: string; value: string; }

const splitDisplayLines = (text: string): DisplayLine[] => text.split(/\n+/).map(row => row.trim()).filter(Boolean).map(row => {
    const match = row.match(/^([^：]{1,14})：(.*)$/);
    return match ? { label: match[1].trim(), value: match[2].trim() } : { value: row };
});

const LabeledRows: React.FC<{ lines: DisplayLine[] }> = ({ lines }) => <div className='divide-y divide-current/10'>
    {lines.map((line, index) => <div key={index} className='py-2.5 grid grid-cols-[76px_1fr] gap-3 items-start'>
        <span className='text-[11px] tracking-wide font-bold text-slate-400'>{line.label || '记录'}</span>
        <span className='text-[12px] leading-6 whitespace-pre-wrap text-slate-700'>{line.value || '—'}</span>
    </div>)}
</div>;

const AFFINITY_DIMENSIONS = ['信任', '安全感', '占有拉力', '情绪压强', '修复意愿'] as const;

const affinityNumber = (lines: DisplayLine[], labels: string[]): number | undefined => {
    const raw = lines.find(line => line.label && labels.includes(line.label))?.value;
    const value = Number(String(raw || '').match(/-?\d+/)?.[0]);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : undefined;
};

const StoryAffinityGroup: React.FC<{ group: DisplayGroup }> = ({ group }) => {
    const cToU = affinityNumber(group.lines, ['角色对你的温度', '关系温度']);
    const uToC = affinityNumber(group.lines, ['你对角色的温度', '你的关系温度']);
    const dimensions = AFFINITY_DIMENSIONS.map(label => ({ label, value: affinityNumber(group.lines, [label]) })).filter(item => item.value !== undefined);
    const compactLabels = new Set<string>(['角色对你的温度', '关系温度', '你对角色的温度', '你的关系温度', ...AFFINITY_DIMENSIONS]);
    const notes = group.lines.filter(line => !compactLabels.has(line.label || ''));
    return <section className='py-4 first:pt-0'>
        <div className='text-[11px] font-bold text-rose-700'>{group.title || '主要角色'}</div>
        {(cToU !== undefined || uToC !== undefined) && <div className='mt-2 grid grid-cols-2 gap-2'>
            <div className='rounded-xl bg-rose-50 px-3 py-2'><div className='text-[11px] font-bold text-rose-700'>{group.title || '角色'} → 你</div><div className='mt-0.5 text-lg font-serif font-semibold text-rose-700'>{cToU ?? '—'}<span className='ml-1 text-[10px] font-sans text-rose-700'>/ 100</span></div></div>
            <div className='rounded-xl bg-violet-50 px-3 py-2'><div className='text-[11px] font-bold text-violet-700'>你 → {group.title || '角色'}</div><div className='mt-0.5 text-lg font-serif font-semibold text-violet-700'>{uToC ?? '—'}<span className='ml-1 text-[10px] font-sans text-violet-600'>/ 100</span></div></div>
        </div>}
        {dimensions.length > 0 && <div className='mt-3 grid gap-2'>{dimensions.map(item => <div key={item.label} className='grid grid-cols-[56px_1fr_24px] items-center gap-2'><span className='text-[11px] font-bold text-slate-400'>{item.label}</span><span className='h-1.5 rounded-full bg-slate-200 overflow-hidden'><i className='block h-full rounded-full bg-gradient-to-r from-violet-300 to-rose-400' style={{ width: `${item.value}%` }} /></span><span className='text-[11px] text-right tabular-nums text-slate-400'>{item.value}</span></div>)}</div>}
        {notes.length > 0 && <div className='mt-3'><LabeledRows lines={notes} /></div>}
    </section>;
};

interface DisplayGroup { title: string; lines: DisplayLine[]; }

const groupDisplayLines = (lines: DisplayLine[], anchorLabel: string, ignoredLabels: string[] = [], ignoredValues: string[] = []): DisplayGroup[] => {
    const ignoredLabelSet = new Set(ignoredLabels);
    const ignoredValueSet = new Set(ignoredValues);
    const groups: DisplayGroup[] = [];
    let current: DisplayGroup | null = null;
    for (const line of lines) {
        if (line.label === anchorLabel) {
            if (current && (current.title || current.lines.length > 0)) groups.push(current);
            current = { title: line.value, lines: [] };
            continue;
        }
        if (ignoredLabelSet.has(line.label || '') || ignoredValueSet.has(line.value)) continue;
        if (!current) current = { title: '', lines: [] };
        current.lines.push(line);
    }
    if (current && (current.title || current.lines.length > 0)) groups.push(current);
    return groups;
};

const mergeDisplayGroupsByTitle = (groups: DisplayGroup[]): DisplayGroup[] => groups.reduce<DisplayGroup[]>((result, group) => {
    const existing = group.title && result.find(item => item.title === group.title);
    if (existing) existing.lines.push(...group.lines);
    else result.push({ title: group.title, lines: [...group.lines] });
    return result;
}, []);

const StorySceneRelationships: React.FC<{ inputs: StoryAffinityInput[] }> = ({ inputs }) => <div className='mt-4 pt-4 border-t border-violet-100'>
    <div className='flex items-center gap-2 text-[11px] font-bold text-slate-400'><HeartStraight size={13} weight='fill' className='text-rose-400' />本轮 U→C 关系变化</div>
    <div className='mt-2 divide-y divide-rose-100'>{inputs.map((input, index) => {
        const characterName = input.characterName || '当前角色';
        const movement = input.delta > 0 ? '更靠近了一点' : input.delta < 0 ? '退远了一点' : '有了新的变化';
        const noticed = input.awareness === 'noticed';
        return <div key={input.characterId || `${characterName}-${index}`} className='py-2.5 flex items-start gap-3'><div className='min-w-0 flex-1'><div className='text-[11px] font-bold text-slate-600'>你 → {characterName}</div><p className='mt-1 text-xs leading-5 text-slate-600'>你{movement}{input.reason ? `：${input.reason}` : '。'}</p></div><div className={`shrink-0 mt-0.5 inline-flex items-center gap-1 text-[10px] font-bold ${noticed ? 'text-violet-600' : 'text-slate-400'}`}>{noticed ? <Eye size={11} weight='fill' /> : <EyeSlash size={11} />}{characterName}【{noticed ? '已察觉！' : '未察觉'}】</div></div>;
    })}</div>
</div>;

export const StoryOutput: React.FC<{ content: string; onChoose?: (text: string) => void; affinityInputs: StoryAffinityInput[] }> = ({ content, onChoose, affinityInputs }) => {
    const {theme} = useOS();
    const reading = meetingAppearance(theme.storyAppearance).id !== 'none';
    const blocks = parseStoryDisplayBlocks(content);
    const relationshipSceneIndex = blocks.findIndex(block => block.kind === 'scene');
    const hasScene = relationshipSceneIndex >= 0;
    const relationship = affinityInputs.length > 0 ? <StorySceneRelationships inputs={affinityInputs} /> : null;
    const backstageIndex = blocks.findIndex(block => block.kind === 'backstage');
    const debtIndex = blocks.findIndex(block => block.kind === 'debts');
    const aftermathIndex = backstageIndex < 0 ? debtIndex : debtIndex < 0 ? backstageIndex : Math.min(backstageIndex, debtIndex);
    const backstageLines = backstageIndex >= 0 ? splitDisplayLines(blocks[backstageIndex].text) : [];
    const debtLines = debtIndex >= 0 ? splitDisplayLines(blocks[debtIndex].text) : [];
    const backstageGroups = mergeDisplayGroupsByTitle(groupDisplayLines(backstageLines, '主体', [], ['幕后暗格']));
    const debtGroups = groupDisplayLines(debtLines, '起因', ['镜头债'], ['镜头债', '镜头债 · 后果尚未到账']);
    const hasTrueMonologue = backstageLines.some(line => line.label === '心声' || line.label === '真正的独白');
    const rendered = <div className='space-y-6'>
        {!hasScene && relationship}
        {blocks.map((block, index) => {
            const lines = splitDisplayLines(block.text);
            if (block.kind === 'story' && reading) return null;
            if (block.kind === 'story') return <p key={index} className='font-serif text-[15px] leading-8 text-slate-800 whitespace-pre-wrap'>{block.text}</p>;
            if (block.kind === 'scene') return <section key={index} className='py-4 border-y border-slate-300'>
                <div className='flex items-center gap-2 text-[11px] tracking-[.22em] uppercase font-bold text-violet-600'><FilmSlate size={14} weight='fill' />{block.title}</div>
                <div className='mt-3 grid grid-cols-2 gap-x-5 gap-y-3'>{lines.map((line, lineIndex) => <div key={lineIndex} className={line.label === '场面' ? 'col-span-2' : ''}><div className='flex items-center gap-1 text-[11px] font-bold text-slate-400'>{line.label === '时间' ? <Clock size={11} /> : line.label === '地点' ? <MapPin size={11} /> : null}{line.label || '场景'}</div><div className='mt-1 text-[12px] leading-5 text-slate-700'>{line.value}</div></div>)}</div>
                {index === relationshipSceneIndex && relationship}
            </section>;
            if (block.kind === 'backstage' || block.kind === 'debts') {
                if (index !== aftermathIndex) return null;
                const countText = [backstageGroups.length > 0 ? `${backstageGroups.length} 位人物` : '', debtGroups.length > 0 ? `${debtGroups.length} 笔余波` : ''].filter(Boolean).join(' · ');
                return <details key={index} className='group border-y border-violet-200'>
                    <summary className='list-none cursor-pointer py-3.5 flex items-center gap-3'><span className='w-8 h-8 rounded-full bg-violet-100 grid place-items-center text-violet-600'><Key size={15} weight='fill' /></span><span className='min-w-0 flex-1'><strong className='block text-xs text-slate-700'>幕后与余波</strong><span className={`block mt-0.5 text-[11px] ${hasTrueMonologue ? 'text-violet-600 font-bold' : 'text-slate-400'}`}>{countText || '本轮暂无额外记录'}{hasTrueMonologue ? ' · 真话掉落' : ''}</span></span><CaretDown size={13} className='text-violet-500 transition-transform group-open:rotate-180' /></summary>
                    <div className='pb-4 pl-11'>
                        {backstageGroups.length > 0 && <section><div className='pb-2 text-[11px] tracking-[.16em] font-bold text-violet-500'>幕后暗格</div><div className='divide-y divide-violet-100'>{backstageGroups.map((group, groupIndex) => <div key={`${group.title}-${groupIndex}`} className='py-3 first:pt-1'><div className='text-xs font-bold text-slate-700'>{group.title || `人物 ${groupIndex + 1}`}</div><LabeledRows lines={group.lines} /></div>)}</div></section>}
                        {debtGroups.length > 0 && <section className={backstageGroups.length > 0 ? 'mt-3 pt-4 border-t border-amber-200' : ''}><div className='pb-2 text-[11px] tracking-[.16em] font-bold text-amber-700'>尚未到账</div><div className='divide-y divide-amber-100'>{debtGroups.map((group, groupIndex) => <div key={`${group.title}-${groupIndex}`} className='py-3 first:pt-1'><div className='flex items-start gap-2'><span className='mt-0.5 w-4 h-4 shrink-0 rounded-full bg-amber-100 text-amber-700 grid place-items-center text-[10px] font-bold'>{groupIndex + 1}</span><p className='text-xs leading-5 font-semibold text-slate-700'>{group.title || '未命名余波'}</p></div><div className='ml-6'><LabeledRows lines={group.lines} /></div></div>)}</div></section>}
                    </div>
                </details>;
            }
            if (block.kind === 'worldline') return <section key={index} className='py-4 border-y border-violet-200'>
                <div className='flex items-center gap-2 text-[11px] font-bold text-violet-700'><Broadcast size={15} weight='fill' />世界线仍在镜头外前进</div>
                <div className='mt-4 ml-1 border-l border-violet-300'>{lines.map((line, lineIndex) => <div key={lineIndex} className='relative pl-5 pb-4 last:pb-0'><span className='absolute -left-1 top-1.5 w-2 h-2 rounded-full bg-violet-500 ring-4 ring-stone-100' /><div className='text-[11px] font-bold text-violet-500'>{line.label || `节点 ${lineIndex + 1}`}</div><div className='mt-1 text-[12px] leading-6 text-slate-700'>{line.value}</div></div>)}</div>
            </section>;
            if (block.kind === 'theater') {
                const theater = block.theater;
                return <details key={index} className='group border-y border-violet-200'>
                    <summary className='list-none cursor-pointer py-4 flex items-center gap-3'><span className='w-8 h-8 rounded-full bg-violet-100 text-violet-600 grid place-items-center'><ChatCircleDots size={16} weight='fill' /></span><span className='min-w-0 flex-1'><span className='block text-[11px] tracking-[.16em] font-bold text-violet-500'>幕间频道</span><strong className='block mt-0.5 truncate text-sm font-semibold text-slate-700'>{theater?.title || block.title || '小剧场'}</strong></span><span className='shrink-0 text-[11px] text-slate-400'>{theater?.messages.length || 0} 条</span><CaretDown size={13} className='text-violet-500 transition-transform group-open:rotate-180' /></summary>
                    <div className='pb-5'>{theater?.system && <div className='ml-11 pl-3 border-l-2 border-violet-200 text-xs leading-5 text-slate-500'>{theater.system}</div>}
                    <div className='mt-4 space-y-3'>{(theater?.messages || []).map((message, messageIndex) => <div key={messageIndex} className={`flex ${message.side === 'right' ? 'justify-end' : 'justify-start'}`}><div className='max-w-[86%]'><div className={`mb-1 text-[11px] font-bold text-slate-400 ${message.side === 'right' ? 'text-right' : ''}`}>{message.name}</div><div className={`px-3 py-2 rounded-2xl text-xs leading-5 ${message.side === 'right' ? 'bg-violet-100 text-violet-700 rounded-br-sm' : 'bg-white border border-slate-200 text-slate-700 rounded-bl-sm'}`}>{message.text}</div></div></div>)}</div></div>
                </details>;
            }
            if (block.kind === 'choices') {
                const replies = lines.filter(line => line.label === '推进' && line.value).map(line => line.value);
                const options = replies.length > 0 ? replies : lines.filter(line => line.value).map(line => line.value);
                return <section key={index} className='py-4 border-y border-slate-300'><div className='flex items-center gap-2 text-xs font-bold text-slate-600'><ArrowBendDownRight size={15} />下一步可以这样写</div><div className='mt-3 divide-y divide-slate-200'>{options.map((option, optionIndex) => <button key={optionIndex} onClick={() => onChoose?.(option)} className='w-full py-3 flex items-start gap-3 text-left'><span className='w-5 h-5 shrink-0 rounded-full bg-violet-100 text-violet-700 grid place-items-center text-[11px] font-bold'>{optionIndex + 1}</span><span className='text-[12px] leading-5 text-slate-700'>{option}</span></button>)}</div></section>;
            }
            if (block.kind === 'affinity') {
                const personGroups = groupDisplayLines(lines, '人物', ['角色 ID']);
                const groups = personGroups.length > 0 ? personGroups : [{ title: '主要角色', lines: lines.filter(line => line.label !== '角色 ID') }];
                const preview = groups.slice(0, 3).map(group => {
                    const cToU = affinityNumber(group.lines, ['角色对你的温度', '关系温度']);
                    const uToC = affinityNumber(group.lines, ['你对角色的温度', '你的关系温度']);
                    return `${group.title}${cToU !== undefined ? `→你 ${cToU}` : ''}${uToC !== undefined ? ` · 你→${group.title} ${uToC}` : ''}`;
                }).join(' · ');
                return <details key={index} className='group border-y border-rose-200'>
                    <summary className='list-none cursor-pointer py-3.5 flex items-center gap-3'><span className='w-8 h-8 rounded-full bg-rose-50 text-rose-500 grid place-items-center'><HeartStraight size={15} weight='fill' /></span><span className='min-w-0 flex-1'><strong className='block text-xs text-rose-700'>双向关系 · {groups.length} 位角色</strong><span className='block mt-0.5 truncate text-[11px] text-slate-400'>{preview || '展开查看逐角色温度与关系维度'}</span></span><CaretDown size={13} className='text-rose-400 transition-transform group-open:rotate-180' /></summary>
                    <div className='pb-3 pl-11 divide-y divide-rose-100'>{groups.map((group, groupIndex) => <StoryAffinityGroup key={`${group.title}-${groupIndex}`} group={group} />)}</div>
                </details>;
            }
            return <section key={index} className='pl-4 border-l-2 border-slate-300'><div className='text-xs font-bold text-slate-500'>{block.title || '附加信息'}</div><div className='mt-2'><LabeledRows lines={lines} /></div></section>;
        })}
    </div>;
    return reading ? <div><div className='meeting-prose'>{blocks.filter(block=>block.kind==='story').map((block,index)=><p key={index}>{block.text}</p>)}</div>{(blocks.some(block=>block.kind!=='story')||relationship)&&<details className='mt-5 text-slate-500'><summary className='cursor-pointer text-xs py-2'>场景与补充</summary>{rendered}</details>}</div> : rendered;
};

const StoryTheaterSession: React.FC<Props> = ({ entry, preset, masks, onBack, onEdit, onOpenVectorMemory, onOpenArchives, onOpenTimeline, onOpenArchiveReview, archiveError, onArchiveError, onArchiveSaved, onEntryChange }) => {
    const { characters, userProfile, apiConfig, memoryPalaceConfig, remoteVectorConfig, addToast } = useOS();
    const gameComposer = useGameComposer();
    const threadId = storyTheaterThreadId(entry.id);
    const actors = useMemo(() => characters.filter(char => entry.characterIds.includes(char.id)), [characters, entry.characterIds]);
    const memoryActors = useMemo(() => {
        const recipientIds = new Set(storyTheaterMemoryRecipientIds(entry));
        return characters.filter(char => recipientIds.has(char.id));
    }, [characters, entry]);
    const mirrorArchived = useCallback((message: Message, scope: StoryTheaterEntry) => isStoryMessageArchived(message, scope, memoryActors), [memoryActors]);
    const mask = useMemo(() => resolveStoryTheaterMask(entry.mask, userProfile, characters, masks), [characters, entry.mask, masks, userProfile]);
    const theaterCharMeta = useMemo(() => {
        if (actors.length === 1) return { charId: actors[0].id, charName: actors[0].name };
        if (actors.length > 1) return { charId: actors[0].id, charName: actors.map(actor => actor.name).join('、') };
        const maskChar = mask.characterId ? characters.find(char => char.id === mask.characterId) : undefined;
        return { charId: maskChar?.id, charName: maskChar?.name };
    }, [actors, characters, mask.characterId]);
    const youLabel = mask.selection.type === 'user' ? '你' : `你（${mask.name}）`;
    const promptIdentityName = mask.name.trim() && mask.name.trim() !== '你' ? mask.name.trim() : '当前用户侧角色';
    const effectivePreset = useMemo<StoryTheaterPreset>(() => ({
        ...preset,
        document: resolveStoryPresetDocument(preset, entry.presetOverride),
    }), [entry.presetOverride, preset]);
    const activeMiniTheater = useMemo(() => getActiveStoryMiniTheaterPrompt(effectivePreset.document), [effectivePreset.document]);
    const affinityEnabled = useMemo(() => effectivePreset.document.prompts.some(prompt => prompt.id === 'nmj-v65-affinity-control' && prompt.enabled), [effectivePreset.document]);
    const selectedBooks = useMemo(() => dedupeTheaterWorldbooks(memoryActors).filter(book => entry.selectedWorldbookIds.includes(book.id)), [memoryActors, entry.selectedWorldbookIds]);
    const canStart = hasStoryTheaterParticipant(entry, characters);
    const [messages, setMessages] = useState<Message[]>([]);
    const [historyState, setHistoryState] = useState<'loading' | 'ready' | 'failed'>('loading');
    const [input, setInput] = useState('');
    const [sending, setSending] = useState(false);
    const retryNotice = useLlmRetryNotice(`story:${entry.id}`);
    const [canStop, setCanStop] = useState(false);
    const [sendFailure, setSendFailure] = useState<{ failure: ErrorAdvice; rerollTarget?: Message; continued: boolean } | null>(null);
    const generationRef = useRef<MeetingGeneration | null>(null);
    React.useLayoutEffect(() => () => { generationRef.current?.stop('退出'); }, [entry.id]);
    const [memoryStatus, setMemoryStatus] = useState('');
    const [lastRecall, setLastRecall] = useState<StoryRecall | null>(null);
    const [headerPanel, setHeaderPanel] = useState<'info' | 'recall' | null>(null);
    const [showWorld, setShowWorld] = useState(false);
    const [contextTokens, setContextTokens] = useState(0);
    const [contextTokensExact, setContextTokensExact] = useState(false);
    const [showAffinityInput, setShowAffinityInput] = useState(false);
    const [affinityDrafts, setAffinityDrafts] = useState<Record<string, AffinityDraft>>({});
    const [selectedAffinityActorId, setSelectedAffinityActorId] = useState('');
    const [messagePage, setMessagePage] = useState(0);
    const [expandedArchivedIds, setExpandedArchivedIds] = useState<Set<number>>(() => new Set());
    const [exporting, setExporting] = useState(false);
    const [showQuickPreset, setShowQuickPreset] = useState(false);
    const [rerollingId, setRerollingId] = useState<number | null>(null);
    const [messageMenu, setMessageMenu] = useState<Message | null>(null);
    const [editingMessage, setEditingMessage] = useState<Message | null>(null);
    const [deletingMessage, setDeletingMessage] = useState<Message | null>(null);
    const [editDraft, setEditDraft] = useState('');
    const [mutatingMessage, setMutatingMessage] = useState(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const { ensureStoryFree, storyTaskDialog } = useStoryTaskGuard();
    const storyTask = useStoryTask(entry.id);
    // React state does not update synchronously. A rapid double tap can enter send()
    // twice before `sending` re-renders the disabled button, creating two billable
    // completions. Keep the state for UI only and use this ref as the real mutex.
    const sendLock = useRef(false);
    const archiveLock = useRef(false);
    const failedArchiveThisTurn = useRef(false);
    const [newReviewId, setNewReviewId] = useState('');
    const memoryPipelineLock = useRef(false);
    const bottomRef = useRef<HTMLDivElement>(null);
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
    const suppressNextSummaryClickRef = useRef(false);
    // 归档可能由离开前的那份页面发起，本页的状态里没有，所以也看登记的操作
    const sessionBusy = historyState !== 'ready' || sending || Boolean(memoryStatus) || mutatingMessage
        || storyTask?.kind === 'archive' || storyTask?.kind === 'floors';
    useEffect(() => {
        if (newReviewId && !sessionBusy && entry.pendingArchiveReview?.id === newReviewId) {
            setNewReviewId('');
            onOpenArchiveReview?.();
        }
    }, [newReviewId, sessionBusy, entry.pendingArchiveReview?.id, onOpenArchiveReview]);

    const loadMessages = useCallback(async () => {
        try {
            const rows = await DB.getMessagesByCharId(threadId, true);
            setMessages(rows.filter(message => message.metadata?.source === 'story_theater').sort((a, b) => a.id - b.id));
            setHistoryState('ready');
        } catch (error) {
            setHistoryState('failed');
            throw error;
        }
    }, [threadId]);

    const reloadHistory = useCallback(() => {
        setHistoryState('loading');
        void loadMessages().catch(error => console.warn('[StoryTheater] 楼层读取失败', error));
    }, [loadMessages]);
    useEffect(reloadHistory, [reloadHistory]);
    const archiving = storyTask?.kind === 'archive';
    const wasArchiving = useRef(archiving);
    useEffect(() => {
        if (wasArchiving.current && !archiving) void loadMessages().catch(error => console.warn('[StoryTheater] 归档后楼层刷新失败', error));
        wasArchiving.current = archiving;
    }, [archiving, loadMessages]);
    useEffect(() => {
        setContextTokens(0);
        setContextTokensExact(false);
        setHeaderPanel(null);
        setLastRecall(null);
        setShowAffinityInput(false);
        setAffinityDrafts({});
        setSelectedAffinityActorId('');
        setExpandedArchivedIds(new Set());
        setMessageMenu(null);
        setEditingMessage(null);
        setDeletingMessage(null);
    }, [entry.id]);
    const patchAffinityDraft = useCallback((characterId: string, patch: Partial<AffinityDraft>) => {
        setAffinityDrafts(current => ({
            ...current,
            [characterId]: { ...(current[characterId] || EMPTY_AFFINITY_DRAFT), ...patch },
        }));
    }, []);
    const cancelLongPress = useCallback(() => {
        if (longPressTimer.current) clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
        longPressOrigin.current = null;
    }, []);
    const finishPointerGesture = useCallback(() => {
        cancelLongPress();
        if (suppressNextSummaryClickRef.current) {
            setTimeout(() => { suppressNextSummaryClickRef.current = false; }, 0);
        }
    }, [cancelLongPress]);
    useEffect(() => () => cancelLongPress(), [cancelLongPress]);
    const beginLongPress = useCallback((message: Message, event: React.PointerEvent<HTMLElement>) => {
        const targetEl = event.target as HTMLElement;
        if (targetEl.closest(INTERACTIVE_PRESS_EXCLUDE)) return;
        const onArchiveSummary = Boolean(targetEl.closest('summary[data-story-archive-summary]'));
        suppressNextSummaryClickRef.current = false;
        cancelLongPress();
        longPressOrigin.current = { x: event.clientX, y: event.clientY };
        longPressTimer.current = setTimeout(() => {
            if (onArchiveSummary) suppressNextSummaryClickRef.current = true;
            setMessageMenu(message);
            longPressTimer.current = null;
            longPressOrigin.current = null;
        }, 520);
    }, [cancelLongPress]);
    const moveLongPress = useCallback((event: React.PointerEvent<HTMLElement>) => {
        const origin = longPressOrigin.current;
        if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancelLongPress();
    }, [cancelLongPress]);
    const openMessageMenu = useCallback((message: Message, event?: React.MouseEvent<HTMLElement>) => {
        event?.preventDefault();
        if (event && (event.target as HTMLElement).closest(INTERACTIVE_PRESS_EXCLUDE)) return;
        cancelLongPress();
        setMessageMenu(message);
    }, [cancelLongPress]);
    const pressHandlersFor = (message: Message) => ({
        onPointerDown: (event: React.PointerEvent<HTMLElement>) => beginLongPress(message, event),
        onPointerMove: moveLongPress,
        onPointerUp: finishPointerGesture,
        onPointerCancel: finishPointerGesture,
        onPointerLeave: cancelLongPress,
        onContextMenu: (event: React.MouseEvent<HTMLElement>) => openMessageMenu(message, event),
    });

    const relatedMessageIds = useCallback((message: Message): number[] => collectStoryRelatedMessageIds([message], entry), [entry]);
    // Hold both sendLock and archiveLock during floor/box mutations so background post-reply archiving cannot interleave.
    const runExclusiveMutation = useCallback(async (work: () => Promise<void>): Promise<boolean> => {
        if (!await ensureStoryFree(entry.id, '修改楼层')) return false;
        if (sendLock.current || archiveLock.current || memoryPipelineLock.current || mutatingMessage) {
            addToast('当前正在生成或整理剧情，请稍候再操作', 'info');
            return false;
        }
        sendLock.current = true;
        archiveLock.current = true;
        setMutatingMessage(true);
        try {
            await work();
            return true;
        } finally {
            sendLock.current = false;
            archiveLock.current = false;
            setMutatingMessage(false);
        }
    }, [addToast, ensureStoryFree, entry.id, mutatingMessage]);
    const saveMessageEdit = useCallback(async () => {
        if (!editingMessage || !editDraft.trim() || mutatingMessage) return;
        await runExclusiveMutation(async () => {
            try {
                if (!entry.writesToCharacterMemory && editingMessage.role === 'assistant' && editingMessage.content !== editDraft.trim()) {
                    // A hand-edited floor cannot still assert the old reply's state.
                    await replaceStoryTheaterReply(editingMessage, editDraft.trim(), { theaterWorld: [], theaterWorldIncomplete: !!storyWorldGuide(entry.storyMemory) }, entry);
                } else {
                    await Promise.all(relatedMessageIds(editingMessage).map(id => DB.updateMessage(id, editDraft.trim())));
                }
                await loadMessages();
                setEditingMessage(null);
                setEditDraft('');
                addToast(entry.writesToCharacterMemory ? '该楼层和角色侧镜像记忆已同步修改' : '该楼层已修改', 'success');
            } catch (error: any) {
                addToast(`修改失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, editDraft, editingMessage, entry.storyMemory, entry.writesToCharacterMemory, loadMessages, mutatingMessage, relatedMessageIds, runExclusiveMutation]);
    const deleteStoryMessage = useCallback(async () => {
        if (!deletingMessage || mutatingMessage) return;
        const deletingLatest = deletingMessage.id === messages[messages.length - 1]?.id;
        await runExclusiveMutation(async () => {
            try {
                await DB.deleteMessages(relatedMessageIds(deletingMessage));
                if (deletingLatest) {
                    setContextTokens(0);
                    setContextTokensExact(false);
                }
                await loadMessages();
                setDeletingMessage(null);
                addToast(entry.writesToCharacterMemory ? '该楼层和角色侧镜像记忆已同步删除' : '该楼层已删除', 'success');
            } catch (error: any) {
                addToast(`删除失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, deletingMessage, entry.writesToCharacterMemory, loadMessages, messages, mutatingMessage, relatedMessageIds, runExclusiveMutation]);
    const confirmUnpackLatest = useCallback(async (archive: StoryTheaterArchive, label: string, restorableFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `拆开${label}？`,
            message: buildUnpackStoryArchiveConfirmMessage(entry, archive, actors, restorableFloorCount),
            confirmText: '拆开还原',
            variant: 'warning',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await unpackLatestStoryArchive(entry.id, archive.id);
                await onEntryChange(result.entry);
                await loadMessages();
                trackEvent('拆开剧情事件盒', { 入口: '剧情页', 类型: archive.strategy === 'vector' ? '独立向量' : '事件盒', 结果: '成功' });
                addToast(`已拆开${label}，还原 ${result.restoredCount} 层正文`, 'success');
            } catch (error: any) {
                trackEvent('拆开剧情事件盒', { 入口: '剧情页', 类型: archive.strategy === 'vector' ? '独立向量' : '事件盒', 结果: '失败' });
                addToast(`拆开失败：${error?.message || error}`, 'error');
            }
        });
    }, [actors, addToast, entry, loadMessages, onEntryChange, requestConfirm, runExclusiveMutation, sessionBusy]);
    const confirmDeleteFromMessage = useCallback(async (target: Message, tailFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `删除此楼层及之后共 ${tailFloorCount} 层？`,
            message: buildDeleteActiveTailConfirmMessage(entry, tailFloorCount),
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await truncateStoryTheaterFrom(entry.id, { fromMessageId: target.id });
                setContextTokens(0);
                setContextTokensExact(false);
                await onEntryChange(result.entry);
                await loadMessages();
                trackEvent('删除剧情后续楼层', { 起点: '普通楼层', 结果: '成功' });
                addToast(`已删除 ${result.deletedFloorCount} 层剧情`, 'success');
            } catch (error: any) {
                trackEvent('删除剧情后续楼层', { 起点: '普通楼层', 结果: '失败' });
                addToast(`删除失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, entry, loadMessages, onEntryChange, requestConfirm, runExclusiveMutation, sessionBusy]);
    const confirmDeleteFromArchive = useCallback(async (archive: StoryTheaterArchive, label: string, tailFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `删除${label}及之后共 ${tailFloorCount} 层？`,
            message: buildDeleteArchiveTailConfirmMessage(archive, tailFloorCount, actors),
            confirmText: '确认删除',
            variant: 'danger',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await truncateStoryTheaterFrom(entry.id, { archiveId: archive.id });
                setContextTokens(0);
                setContextTokensExact(false);
                await onEntryChange(result.entry);
                await loadMessages();
                trackEvent('删除剧情后续楼层', { 起点: archive.strategy === 'vector' ? '独立向量' : '事件盒', 结果: '成功' });
                addToast(`已移除${label}并删除 ${result.deletedFloorCount} 层剧情`, 'success');
            } catch (error: any) {
                const fresh = (await DB.getStoryTheaters()).find(item => item.id === entry.id);
                if (fresh) await onEntryChange(fresh);
                await loadMessages();
                trackEvent('删除剧情后续楼层', { 起点: archive.strategy === 'vector' ? '独立向量' : '事件盒', 结果: '失败' });
                addToast(`删除失败：${error?.message || error}`, 'error');
            }
        });
    }, [actors, addToast, entry.id, loadMessages, onEntryChange, requestConfirm, runExclusiveMutation, sessionBusy]);
    const confirmRestoreOrphans = useCallback(async (orphanFloorCount: number) => {
        if (sessionBusy) return;
        const ok = await requestConfirm({
            title: `恢复 ${orphanFloorCount} 层归档原文？`,
            message: '该批原文没有关联的归档批次，恢复为普通楼层后可正常参与续写、编辑或删除。',
            confirmText: '恢复正文',
        });
        if (!ok) return;
        await runExclusiveMutation(async () => {
            try {
                const result = await restoreTrailingOrphanStoryMessages(entry.id);
                await loadMessages();
                addToast(`已恢复 ${result.restoredCount} 层正文`, 'success');
            } catch (error: any) {
                addToast(`恢复失败：${error?.message || error}`, 'error');
            }
        });
    }, [addToast, entry.id, loadMessages, requestConfirm, runExclusiveMutation, sessionBusy]);
    const menuActionState = useMemo(
        () => messageMenu ? describeStoryMessageFloorActions(entry, messages, messageMenu, memoryActors) : null,
        [entry, memoryActors, messageMenu, messages],
    );
    useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, sending]);
    const pageCount = Math.max(1, Math.ceil(messages.length / STORY_PAGE_SIZE));
    useEffect(() => { setMessagePage(Math.max(0, pageCount - 1)); }, [messages.length, pageCount]);
    const pageMessages = useMemo(() => messages.slice(messagePage * STORY_PAGE_SIZE, (messagePage + 1) * STORY_PAGE_SIZE), [messagePage, messages]);
    const pageArchivedIds = useMemo(() => pageMessages.filter(message => mirrorArchived(message, entry)).map(message => message.id), [entry, mirrorArchived, pageMessages]);
    const allPageArchivesExpanded = pageArchivedIds.length > 0 && pageArchivedIds.every(id => expandedArchivedIds.has(id));
    const togglePageArchives = useCallback(() => {
        setExpandedArchivedIds(current => {
            const next = new Set(current);
            if (pageArchivedIds.every(id => next.has(id))) pageArchivedIds.forEach(id => next.delete(id));
            else pageArchivedIds.forEach(id => next.add(id));
            return next;
        });
    }, [pageArchivedIds]);
    const setArchiveExpanded = useCallback((messageId: number, open: boolean) => {
        setExpandedArchivedIds(current => {
            if (current.has(messageId) === open) return current;
            const next = new Set(current);
            if (open) next.add(messageId);
            else next.delete(messageId);
            return next;
        });
    }, []);
    const storedTokenInfo = useMemo(() => {
        const source = [...messages].reverse().find(message => Number(message.metadata?.theaterPromptTokens) > 0);
        return source ? {
            count: Number(source.metadata.theaterPromptTokens),
            exact: source.metadata.theaterPromptTokensExact === true,
        } : { count: 0, exact: false };
    }, [messages]);
    const displayedTokenInfo = contextTokens > 0 ? { count: contextTokens, exact: contextTokensExact } : storedTokenInfo;

    const exportStory = useCallback(async () => {
        if (messages.length === 0 || exporting) {
            if (messages.length === 0) addToast('暂无可导出的剧情原文', 'info');
            return;
        }
        setExporting(true);
        try {
            const result = await shareOrDownloadFile({
                content: formatStoryTheaterExport(entry, mask.name, actors.map(actor => actor.name), messages),
                fileName: makeStoryTheaterFileName(entry.title),
                mimeType: 'text/plain;charset=utf-8',
                shareTitle: `${entry.title || '未命名剧情'}的完整原文`,
            });
            addToast(result === 'shared' ? '已打开分享面板' : '剧情原文已导出', 'success');
        } catch (error: any) {
            console.error('[StoryTheater] export failed', error);
            addToast(`剧情原文导出失败：${error?.message || error}`, 'error');
        } finally {
            setExporting(false);
        }
    }, [actors, addToast, entry, exporting, mask.name, messages]);

    const callCompletion = useCallback(async (
        generation: MeetingGeneration,
        payload: Array<{ role: string; content: string }>,
        settings?: Partial<StoryGenerationSettings>,
        onPromptTokens?: (tokens: number) => void,
        purpose = '剧情见面生成',
    ): Promise<string> => {
        const generationSettings = prepareStoryGenerationSettings(settings, entry.omitSamplingParams === true);
        generation.signal.throwIfAborted();
        const data = await generation.wait(safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            signal: generation.signal,
            __sullyHandlesFailure: () => generation.signal.aborted,
            __sullyShownInPlace: true,
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify(withReasoningEffort({ model: apiConfig.model, messages: payload, stream: false, ...generationSettings }, apiConfig)),
            // describeEmptyStoryCompletion 自己认「达到输出上限」，并指向剧情自己的「最大输出」
            __sullyAllowEmptyOutput: true,
        } as SafeFetchInit, 0, 0, { appId: 'date', appName: '见面', ...theaterCharMeta, purpose }));
        const reportedPromptTokens = Number(data?.usage?.prompt_tokens);
        if (Number.isFinite(reportedPromptTokens) && reportedPromptTokens > 0) onPromptTokens?.(reportedPromptTokens);
        const content = extractContent(data).trim();
        if (!content) throw new Error(describeEmptyStoryCompletion(data), { cause: `finish_reason=${data?.choices?.[0]?.finish_reason ?? '无'}` });
        return content;
    }, [apiConfig, entry.omitSamplingParams, theaterCharMeta]);

    const saveCentralAndMirrors = useCallback(async (role: 'user' | 'assistant', content: string, centralMetadata: Record<string, unknown> = {}): Promise<number> => {
        const now = Date.now();
        const centralId = await DB.saveMessage({ charId: threadId, role, type: 'text', content, timestamp: now, metadata: { source: 'story_theater', theaterId: entry.id, ...centralMetadata } });
        if (!usesStoryMirrors(entry)) return centralId;
        const theaterMirrorIds: Record<string, number> = {};
        for (const actor of memoryActors) {
            theaterMirrorIds[actor.id] = await DB.saveMessage(createStoryTheaterMirrorMessage(
                entry, actor.id, { id: centralId, role, content, timestamp: now },
            ));
        }
        // 镜像消息已经存好，对照表写不进去不能拦住这一轮剧情
        await DB.updateMessageMetadata(centralId, previous => ({ ...previous, theaterMirrorIds }))
            .catch(error => console.warn('[StoryTheater] 镜像对照表写入失败', { messageId: centralId, error }));
        return centralId;
    }, [entry, memoryActors, threadId]);

    const realCompanion = usesStoryMirrors(entry);
    // 参演角色和角色面具走同一条输入路径，输出权限仍只看真实时间陪伴。
    const buildParticipantContext = useCallback(async (actor: CharacterProfile, query: string, isMask: boolean) => {
        const fictionalInput = !realCompanion;
        if (fictionalInput && entry.carryCharacterMemory !== true) {
            return isMask ? '' : buildBareTheaterActorContext(actor);
        }
        const limit = storyActorContextLimit(entry.characterContextLimits[actor.id]);
        const recent = await loadStoryActorContext(actor, entry.id, limit);
        const embedding = memoryPalaceConfig.embedding;
        let recalled = '';
        if (actor.memoryPalaceEnabled && embedding?.baseUrl && embedding?.apiKey) {
            const raw = await retrieveMemories(recent, actor.id, embedding, actor.activeBuffs?.[0]?.name,
                actor.personalityStyle || 'emotional', actor.ruminationTendency ?? 0.3, query, userProfile.name,
                remoteVectorConfig, actor.name, undefined, { fictionalInput, omitDates: actor.timeAwarenessEnabled === false });
            recalled = buildStoryActorMemoryEnvelope(actor.name, raw, userProfile.name, mask.name);
        }
        const theaterActor = {
            ...actor, memoryPalaceInjection: recalled,
            ...(fictionalInput ? { roomPlatesInjection: '' } : {}),
        };
        const participants = isMask ? [actor, ...actors] : actors;
        const core = await ContextBuilder.buildCoreContext(theaterActor, userProfile, true, recalled, {
            skipUserProfile: true,
            skipWorldbookIds: new Set(participants.flatMap(char => (char.mountedWorldbooks || []).map(book => book.id))),
            headerOverride: isMask ? `[你当前身份的既有记忆：${actor.name}]` : `[剧情角色：${actor.name}]`,
        }, { worldbookScene: 'apps.storyTheater', skipTimeAwareness: true });
        const background = `${core}\n${formatActorRecentMessages(actor, recent, userProfile.name, mask.name)}`.trim();
        return fictionalInput ? frameStoryBackground(actor.name, background) : background;
    }, [actors, entry.id, realCompanion, entry.carryCharacterMemory, entry.characterContextLimits,
        mask.name, memoryPalaceConfig.embedding, remoteVectorConfig, userProfile]);

    const buildActorContexts = useCallback(async (query: string): Promise<string> => {
        const blocks: string[] = [];
        for (const actor of actors) blocks.push(await buildParticipantContext(actor, query, false));
        return blocks.join('\n\n---\n\n');
    }, [actors, buildParticipantContext]);

    const buildMaskMemoryContext = useCallback(async (query: string): Promise<string> => {
        const actor = mask.characterId && characters.find(char => char.id === mask.characterId);
        return actor ? buildParticipantContext(actor, query, true) : '';
    }, [characters, mask.characterId, buildParticipantContext]);

    const applyActorMemoryPipeline = useCallback(async () => {
        if (!realCompanion || memoryPipelineLock.current) return;
        const embedding = memoryPalaceConfig.embedding;
        const light = resolveMemoryPalaceLlm(memoryPalaceConfig?.lightLLM, apiConfig);
        if (!embedding?.baseUrl || !embedding?.apiKey || !hasRunnableMemoryPalaceLlm(light)) return;
        memoryPipelineLock.current = true;
        try {
            for (const actor of memoryActors) {
                if (!actor.memoryPalaceEnabled) continue;
                try {
                    setMemoryStatus(`${actor.name}正在整理这段相处……`);
                    const recent = await DB.getRecentMessagesByCharId(actor.id, 50);
                    await processNewMessagesWithAutoArchive(recent, actor.id, actor.name, embedding, light, mask.name, false, setMemoryStatus);
                    if (incrementDigestRound(actor.id)) {
                        await runCognitiveDigestion(actor.id, actor.name, [actor.systemPrompt, actor.worldview].filter(Boolean).join('\n'), light, false, mask.name, embedding);
                    }
                } catch (error: any) {
                    console.warn('[StoryTheater] actor memory pipeline failed', actor.id, error?.message || error);
                }
            }
        } finally {
            memoryPipelineLock.current = false;
            setMemoryStatus('');
        }
        await loadMessages().catch(error => console.warn('[StoryTheater] 楼层刷新失败', error));
    }, [apiConfig, realCompanion, loadMessages, mask.name, memoryActors, memoryPalaceConfig]);

    const archiveIfNeeded = useCallback(async (lastKnownEntry = entry, generation?: MeetingGeneration): Promise<StoryTheaterEntry | null> => {
        if (entry.writesToCharacterMemory || entry.archiveMode === 'manual' || archiveLock.current) return null;
        if (lastKnownEntry.pendingArchiveReview || failedArchiveThisTurn.current) return null;
        // 自动归档给别的操作让路，下一轮再检查
        if (getStoryTask(entry.id) || isStoryEditing(entry.id)) { setMemoryStatus(''); return null; }
        archiveLock.current = true;
        const controller = new AbortController(), { signal } = controller;
        // 停止本次续写时一并停止；离开页面时让它在后台归完
        generation?.signal.addEventListener('abort', () => { if (!generation.left) controller.abort(); }, { once: true });
        let attemptedEntry = lastKnownEntry;
        let failureStage: '读取剧情' | '检查配置' | '提取或存储' = '读取剧情';
        try {
            return await runStoryTask(entry.id, { kind: 'archive', label: '归档剧情', signal, stop: () => controller.abort() }, async () => {
                if (entry.archiveReviewEnabled) {
                    const reviewApi = entry.archiveStrategy === 'vector'
                        ? resolveMemoryPalaceLlm(memoryPalaceConfig.lightLLM, apiConfig) : apiConfig;
                    setMemoryStatus('正在检查待校对的剧情…');
                    const next = await prepareStoryArchiveReview(entry.id, reviewApi, 'auto', signal);
                    if (next?.pendingArchiveReview) {
                        onArchiveSaved(next);
                        onArchiveError(entry, '');
                        setNewReviewId(next.pendingArchiveReview.id);
                    }
                    return next;
                }
                let usedStrategy: 'summary' | 'vector' = entry.archiveStrategy;
                const next = await runStoryAutoArchive(entry.id, async (latestEntry, rows, history) => {
                    attemptedEntry = latestEntry;
                    const batch = selectStoryArchiveBatch(rows, latestEntry.archiveAfter, latestEntry.archiveKeepRecent ?? 5);
                    if (batch.length === 0) return null;
                    usedStrategy = latestEntry.archiveStrategy;
                    if (latestEntry.archiveStrategy === 'summary') {
                        setMemoryStatus(`正在将 ${batch.length} 条正文总结为事件盒……`);
                        const time = storyArchiveTimeContext(latestEntry, history, batch);
                        const summary = await generateStoryArchiveSummary(latestEntry.title, batch, apiConfig, theaterCharMeta, false, time.fork, time.previous, latestEntry.storyMemory, signal);
                        return { strategy: 'summary', batch, summary };
                    }
                    failureStage = '检查配置';
                    const { embedding, llm } = resolveStoryVectorApis(memoryPalaceConfig, apiConfig);
                    failureStage = '提取或存储';
                    setMemoryStatus(`正在整理并存入「${latestEntry.title}」的专属剧情记忆……`);
                    return {
                        strategy: 'vector',
                        batch,
                        storeVectors: commit => storeStoryVectorArchive(batch, latestEntry.title, { ...embedding, signal }, { ...llm, signal },
                            mask.name, setMemoryStatus, storyArchiveFloorTimes(latestEntry, history, batch), commit, latestEntry.storyMemory),
                    };
                }, signal);
                if (!next) return null;
                // The archive transaction has already saved the entry and its floor flags.
                if (usedStrategy === 'vector') trackEvent('保存剧情独立向量');
                onArchiveSaved(next);
                onArchiveError(entry, '');
                try {
                    await loadMessages();
                } catch {
                    addToast('归档已保存，楼层显示未刷新，请重新打开剧情查看', 'info');
                    return next;
                }
                addToast(usedStrategy === 'summary' ? '旧正文已归入事件盒' : '旧正文已存入本剧情专属记忆', 'success');
                return next;
            });
        } catch (error: any) {
            if (error instanceof StoryBusyError) return null;
            if (signal.aborted) {
                // 本轮不再自动重发，免得刚停下又开始计费
                failedArchiveThisTurn.current = true;
                if (!generation) addToast('已停止归档，原文保留', 'info');
                return null;
            }
            if (attemptedEntry.archiveReviewEnabled || attemptedEntry.archiveStrategy === 'vector') failedArchiveThisTurn.current = true;
            if (entry.archiveReviewEnabled) trackEvent('生成剧情校对草稿失败');
            else if (attemptedEntry.archiveStrategy === 'vector') trackEvent('剧情独立向量归档失败', { 原因: failureStage });
            const reason = String(error?.message || error || '未能完成归档');
            if (attemptedEntry.archiveStrategy === 'vector') onArchiveError(attemptedEntry, reason);
            console.error('[StoryTheater] archive failed', error, ...(typeof error?.cause === 'string' ? [error.cause] : []));
            addToast(`「${attemptedEntry.title}」归档失败：${reason}`, 'error');
            return null;
        } finally {
            archiveLock.current = false;
            setMemoryStatus('');
        }
    }, [addToast, apiConfig, entry, loadMessages, mask.name, memoryPalaceConfig, onArchiveError, onArchiveSaved, theaterCharMeta]);

    const send = useCallback(async (rerollTarget?: Message, continueRequested = false) => {
        if (sendLock.current || !canStart) return;
        if (archiveLock.current) return;
        sendLock.current = true;
        failedArchiveThisTurn.current = false;
        setSendFailure(null);
        setSending(true);
        const generation = new MeetingGeneration(rerollTarget ? '重随剧情见面' : '剧情见面生成', `story:${entry.id}`);
        generationRef.current = generation;
        setCanStop(true);
        let savedInput = false;
        setRerollingId(rerollTarget?.id || null);
        try {
            const before = (await DB.getMessagesByCharId(threadId, true))
                .filter(message => message.metadata?.source === 'story_theater')
                .sort((a, b) => a.id - b.id);
            const latest = before[before.length - 1];
            const isReroll = Boolean(rerollTarget && latest?.id === rerollTarget.id && latest.role === 'assistant' && !mirrorArchived(latest, entry));
            if (rerollTarget && !isReroll) return;
            const openingPrompt = `请直接写出「${entry.title}」的第一幕。${entry.premise ? `剧情介绍：${entry.premise}` : '没有额外剧情介绍，请根据角色、世界与预设自然建立场景。'}直接开始，不要求补充信息，也不要替当前由你执笔的身份做重大决定。`;
            const typedText = input.trim();
            const rerollIndex = isReroll ? before.findIndex(message => message.id === rerollTarget?.id) : -1;
            const previousUser = rerollIndex > 0 ? [...before.slice(0, rerollIndex)].reverse().find(message => message.role === 'user') : undefined;
            const assistantOpening = !isReroll && !continueRequested && before.length === 0 && entry.openingMode === 'assistant' && !typedText;
            const text = isReroll
                ? (previousUser?.content.trim() || openingPrompt)
                : (continueRequested ? MEETING_CONTINUE_DISPLAY_TEXT : (typedText || getPendingStoryRetryInput(before) || (assistantOpening ? openingPrompt : '')));
            if (!text) return;
            const retry = !isReroll && latest?.role === 'user' && latest.content === text;
            // 重新生成与失败重试都从消息标记恢复“继续”，模型始终收到模式专属调度词；
            // 数据库、阅读页与角色镜像只留下简洁的“（继续）”。
            const isContinueTurn = isReroll
                ? previousUser?.metadata?.theaterContinue === true
                : continueRequested || (retry && latest?.metadata?.theaterContinue === true);
            const modelText = isContinueTurn ? buildStoryContinueInstruction(promptIdentityName) : text;
            const draftAffinityInputs = affinityEnabled ? actors.map(actor => {
                const draft = affinityDrafts[actor.id] || EMPTY_AFFINITY_DRAFT;
                return normalizeAffinityInput({ ...draft, characterId: actor.id, characterName: actor.name }, actor);
            }).filter((value): value is StoryAffinityInput => Boolean(value)) : [];
            const savedAffinityInputs = affinityInputsFromMessage(isReroll ? previousUser : retry ? latest : undefined, actors);
            const rerollAffinityInputs = isReroll ? affinityInputsFromMessage(rerollTarget, actors) : [];
            const affinityInputs = savedAffinityInputs.length > 0 ? savedAffinityInputs : rerollAffinityInputs.length > 0 ? rerollAffinityInputs : draftAffinityInputs;
            const userMessageId = isReroll
                ? (previousUser?.id || 0)
                : assistantOpening
                    ? 0
                    : retry
                        ? latest.id
                        : await saveCentralAndMirrors('user', text, {
                            ...(affinityInputs.length > 0 ? { theaterAffinityInputs: affinityInputs } : {}),
                            ...(isContinueTurn ? { theaterContinue: true } : {}),
                        });
            if (!isReroll && !assistantOpening) {
                savedInput = !continueRequested && !!typedText;
                await loadMessages();
            }
            generation.signal.throwIfAborted();

            // 归档不能只放在成功生成之后：一旦会话已经碰到上游上下文上限，正文永远生成
            // 不出来，后置归档也就永远没有机会执行。重试已有 user 楼层时先归档，窗口可自愈。
            const promptEntry = await archiveIfNeeded(undefined, generation) || entry;
            // 归档本身可能正在写事件盒，等它安全结束后再放开输入。
            generation.signal.throwIfAborted();

            const current = (await DB.getMessagesByCharId(threadId, true))
                .filter(message => message.metadata?.source === 'story_theater')
                .sort((a, b) => a.id - b.id);
            const history = current.filter(message => message.id !== userMessageId && message.id !== rerollTarget?.id);
            const visibleHistory = history.filter(message => !mirrorArchived(message, promptEntry));
            const hasScenario = effectivePreset.document.prompts.some(p => p.enabled && !p.section && p.marker === 'scenario');
            const worldGuide = !promptEntry.writesToCharacterMemory ? storyWorldGuide(promptEntry.storyMemory) : '';

            generation.signal.throwIfAborted();
            const [actorContext, maskMemoryContext, recall] = await generation.wait(Promise.all([
                buildActorContexts(modelText),
                buildMaskMemoryContext(modelText),
                hasScenario
                    ? recallStory(promptEntry, isContinueTurn ? '' : modelText, visibleHistory.slice(-8), memoryPalaceConfig.embedding,
                        remoteVectorConfig, isReroll ? current.filter(row => row.id !== rerollTarget?.id) : current)
                    : { text: '', count: 0, fallback: '当前预设没有启用剧情设定，已跳过前情检索。' },
            ]));
            const archiveContext = storyRecallContext(recall);
            const scenario = [
                `### 当前剧情\n标题：${entry.title}\n前提：${entry.premise || '沿用已经发生的正文自然继续。'}`,
                storyTimelinePrompt(promptEntry, current),
                buildStoryArchiveMemoryEnvelope(archiveContext),
            ].filter(Boolean).join('\n\n');
            const miniTheaterReminder = buildStoryMiniTheaterReminder(effectivePreset.document, promptIdentityName, actors.map(actor => actor.name));
            const backstageAftermathReminder = buildStoryBackstageAftermathReminder(effectivePreset.document);
            const multiAffinityGuide = affinityEnabled ? buildStoryMultiAffinityGuide(actors.map(actor => ({ id: actor.id, name: actor.name }))) : '';
            const affinityAwarenessReminder = affinityInputs.map(item => buildStoryAffinityAwarenessReminder(item, item.characterName || '当前角色')).filter(Boolean).join('\n\n');
            const identityGuard = buildStoryIdentityGuard(effectivePreset.document, promptIdentityName, actors.map(actor => actor.name));
            const modelInput = appendStoryAffinityInputs(modelText, affinityInputs);
            const historyMessages = buildStoryHistory(visibleHistory, !promptEntry.writesToCharacterMemory).map(message => ({
                ...message,
                content: '[' + (message.role === 'user' ? promptIdentityName + '给出的推进（用户侧）' : '上一层剧场正文') + ']\n' + message.content,
            }));
            const pendingTurn = { role: 'user' as const, content: modelInput };
            let compiled!: ReturnType<typeof compileStoryPreset>;
            const payload = ContextBuilder.buildWorldbookRequest<StoryApiMessage>({
                scene: 'apps.storyTheater',
                books: selectedBooks, userName: promptIdentityName, charName: actors.map(actor => actor.name).join('、'),
                history: [...(effectivePreset.document.prompts.some(prompt => prompt.enabled && prompt.marker === 'history') ? historyMessages : []), pendingTurn],
                render: slots => {
                    compiled = compileStoryPreset({
                        preset: effectivePreset, userName: promptIdentityName, characterNames: actors.map(actor => actor.name),
                        historyMessages,
                        slots: {
                            actors: actorContext,
                            persona: [buildTheaterPersona(mask), maskMemoryContext].filter(Boolean).join('\n\n'),
                            scenario, worldBefore: slots.before, worldAfter: slots.after, history: '',
                        },
                    });
                    const payloadBeforeTurn = [
                    ...compiled.messages,
                    ...(promptEntry.writesToCharacterMemory ? [{ role: 'system' as const, content: REAL_COMPANION_MEMORY_GUARD }] : []),
                    ...(backstageAftermathReminder ? [{ role: 'system' as const, content: backstageAftermathReminder }] : []),
                    ...(miniTheaterReminder ? [{ role: 'system' as const, content: miniTheaterReminder }] : []),
                    ...(multiAffinityGuide ? [{ role: 'system' as const, content: multiAffinityGuide }] : []),
                    ...(affinityEnabled ? [{ role: 'system' as const, content: RELATIONSHIP_TEXTURE_GUIDE }] : []),
                    ...(affinityAwarenessReminder ? [{ role: 'system' as const, content: affinityAwarenessReminder }] : []),
                    { role: 'system' as const, content: identityGuard },
                    ...(worldGuide ? [{ role: 'system' as const, content: worldGuide }] : []),
                    ...(isReroll ? [{ role: 'system' as const, content: STORY_REROLL_INSTRUCTION }] : []),
                ];
                    // appendStoryUserTurn 保留预填充/兼容规则，再替换本轮消息为公共管线认识的引用。
                    const assembled = appendStoryUserTurn(payloadBeforeTurn, modelInput, compiled.assistantPrefill, promptEntry.forceUserLastMessage === true);
                    const pendingIndex = compiled.assistantPrefill && !promptEntry.forceUserLastMessage ? assembled.length - 2 : assembled.length - 1;
                    assembled[pendingIndex] = pendingTurn;
                    return assembled;

                    },
            });
            if (promptEntry.forceUserLastMessage && payload[payload.length - 1]?.role !== 'user') {
                payload.push({ role: 'user', content: '请按以上要求继续本轮剧情。' });
            }
            let promptTokenCount = estimateStoryTokens(payload.map(message => `${message.role}\n${message.content}`).join('\n'));
            let promptTokenCountExact = false;
            setContextTokens(promptTokenCount);
            setContextTokensExact(false);
            const recalledText = macroReplace(archiveContext, promptIdentityName, actors.map(actor => actor.name));
            setLastRecall(recalledText && !payload.some(message => message.content.includes(recalledText))
                ? { text: '', count: 0, fallback: '当前预设没有带入剧情场景。' } : { ...recall, text: recalledText });
            const generated = await callCompletion(
                generation,
                payload,
                compiled.settings,
                reported => {
                    promptTokenCount = reported;
                    promptTokenCountExact = true;
                    setContextTokens(reported);
                    setContextTokensExact(true);
                },
                isReroll ? '重随剧情见面' : assistantOpening ? '剧情见面开场' : '剧情见面生成',
            );
            generation.finish(true);
            setCanStop(false);
            const prefill = compiled.assistantPrefill?.content || '';
            const update = promptEntry.writesToCharacterMemory ? null : splitStoryWorldReply(generated, promptEntry.storyMemory);
            const prose = update?.content ?? generated;
            const rawContent = prefill && !prose.startsWith(prefill) ? `${prefill}${prose}` : prose;
            // 关系绝对值要承接最近一轮，即使那轮刚被折叠进事件盒，也不能回退到 50。
            const previousAssistantContent = [...history].reverse().find(message => message.role === 'assistant')?.content || '';
            const content = affinityEnabled
                ? reconcileStoryAffinityScores(
                    rawContent,
                    previousAssistantContent,
                    affinityInputs,
                    actors.map(actor => ({ id: actor.id, name: actor.name })),
                )
                : rawContent;
            const replyMetadata = {
                ...(update ? { theaterWorld: update.changes, theaterWorldIncomplete: update.incomplete } : {}),
                theaterPromptTokens: promptTokenCount,
                theaterPromptTokensExact: promptTokenCountExact,
                ...(affinityInputs.length > 0 ? { theaterAffinityInputs: affinityInputs } : {}),
            };
            if (isReroll && rerollTarget) {
                if (mirrorArchived(rerollTarget, promptEntry)) throw new Error('这条回复已进入记忆归档，请刷新后查看');
                await replaceStoryTheaterReply(rerollTarget, content, replyMetadata, promptEntry);
            } else {
                await saveCentralAndMirrors('assistant', content, replyMetadata);
            }
            if (update?.incomplete) trackEvent('剧情状态更新不完整');
            if (!isContinueTurn || !typedText) setInput('');
            setAffinityDrafts({});
            setShowAffinityInput(false);
            await loadMessages();
            if (realCompanion) void applyActorMemoryPipeline();
            else void archiveIfNeeded(promptEntry);
        } catch (error: any) {
            if (generation.signal.aborted) {
                // 已发出的推进留在楼层里。清掉输入框中的副本，让用户只需写补充内容。
                if (savedInput) setInput(current => current === input ? '' : current);
                return;
            }
            generation.finish(false);
            // 接口给的结束原因不进提示，只留在日志里
            logShownInPlace('[StoryTheater] send failed', error);
            const message = String(error?.message || error);
            const failure = /load failed|failed to fetch|networkerror|network request failed/i.test(message)
                ? { title: '剧情请求被上游/网关断开，无法读取具体原因', action: '同一 API 在其他聊天中正常时，可在剧情设置中尝试“不发送高级采样参数”或“400 兼容模式”。请勿连续重发。' }
                : message.includes('API Error 400') && isStoryUserLastCompatibilityError(message) && !entry.forceUserLastMessage
                    ? { title: '接口返回 400', action: '若提示最后一条消息必须来自用户，可在右上角设置开启“400 兼容模式”；更建议更换模型。' }
                    : describeGenerationError(error);
            if (failure) setSendFailure({ failure, rerollTarget, continued: continueRequested });
        } finally {
            generationRef.current = null;
            setCanStop(false);
            sendLock.current = false;
            setSending(false);
            setRerollingId(null);
        }
    }, [canStart, actors, addToast, affinityDrafts, affinityEnabled, applyActorMemoryPipeline, archiveIfNeeded, buildActorContexts, buildMaskMemoryContext, callCompletion, effectivePreset, entry, memoryPalaceConfig.embedding, remoteVectorConfig, input, loadMessages, mask, mirrorArchived, promptIdentityName, realCompanion, saveCentralAndMirrors, selectedBooks, threadId]);

    const archivedCount = messages.filter(message => mirrorArchived(message, entry)).length;
    const floorCountLabel = historyState === 'failed' ? '楼层读取失败' : historyState === 'loading' ? '正在读取楼层'
        : `共 ${messages.length} 层` + (entry.writesToCharacterMemory ? '' : ` · ${messages.length - archivedCount} 层未归档`);
    const vectorArchiveDue = historyState === 'ready' && !entry.writesToCharacterMemory && entry.archiveMode !== 'manual' &&
        entry.archiveStrategy === 'vector' && !entry.pendingArchiveReview && messages.length - archivedCount >= entry.archiveAfter;
    const vectorBatchReady = vectorArchiveDue && selectStoryArchiveBatch(
        messages.filter(message => !message.metadata?.theaterArchived), entry.archiveAfter, entry.archiveKeepRecent ?? 5,
    ).length > 0;
    // 与 applyActorMemoryPipeline 同一条件：满足时会自动整理，旧正文随进度退出，不用提示
    const companionAutoSummarizes = Boolean(memoryPalaceConfig.embedding?.baseUrl && memoryPalaceConfig.embedding?.apiKey)
        && memoryActors.some(actor => actor.memoryPalaceEnabled);
    const unsummarizedTokens = useMemo(() => !realCompanion || companionAutoSummarizes ? 0
        : estimateStoryTokens(messages.filter(message => !mirrorArchived(message, entry)).map(message => message.content).join('\n')),
    [companionAutoSummarizes, entry, messages, mirrorArchived, realCompanion]);
    const archiveNow = async () => {
        if (!vectorBatchReady || sessionBusy || !await ensureStoryFree(entry.id, '归档') || sendLock.current || archiveLock.current) return;
        trackEvent('手动触发剧情向量归档', { 入口: archiveError ? '重试归档' : '立即归档' });
        failedArchiveThisTurn.current = false;
        setMemoryStatus('正在检查待归档的剧情…');
        void archiveIfNeeded();
    };
    const confirmReroll = useCallback(async (target: Message) => {
        if (sendLock.current) return;
        const ok = await requestConfirm({
            title: '换一种写法重写此楼层？',
            message: '将替换当前最新的剧情正文并重新生成，本次会重新发起一次 API 请求。',
            confirmText: '重新生成',
            variant: 'warning',
        });
        if (ok) void send(target);
    }, [requestConfirm, send]);
    const openSettings = async () => {
        if (sendLock.current) return;
        if (storyTask?.inEditor || await ensureStoryFree(entry.id, '编辑设置')) onEdit();
    };
    const pendingRetryInput = getPendingStoryRetryInput(messages);
    const canWriteOpening = historyState === 'ready' && messages.length === 0 && entry.openingMode === 'assistant';
    const filledAffinityActorIds = actors.filter(actor => {
        const draft = affinityDrafts[actor.id];
        return Boolean(draft && (draft.delta !== 0 || draft.reason.trim()));
    }).map(actor => actor.id);
    const selectedAffinityActor = actors.find(actor => actor.id === selectedAffinityActorId) || actors[0];
    const selectedAffinityDraft = selectedAffinityActor ? (affinityDrafts[selectedAffinityActor.id] || EMPTY_AFFINITY_DRAFT) : EMPTY_AFFINITY_DRAFT;

    return <>
    {showWorld && !entry.writesToCharacterMemory && <StoryWorldPanel entry={entry} history={messages}
        onClose={() => setShowWorld(false)}
        onSaved={next => {
            onArchiveSaved(next);
            setShowWorld(false);
            void loadMessages().catch(() => addToast('已保存，请重新读取楼层', 'error'));
            addToast('世界状态已保存', 'success');
        }} />}
    <div style={showWorld ? { display: 'none' } : undefined} className='story-session relative h-full w-full flex flex-col bg-stone-100 text-slate-800'>
        <header className="sully-side-bleed meeting-story-header story-toolbar story-safe-header z-10 shrink-0 border-b border-slate-200 bg-stone-100">
            <div className="mx-auto max-w-2xl px-[8px]">
                <div className="flex min-h-[56px] items-center gap-[8px]">
                    <button type="button" aria-label="返回剧情列表" onClick={onBack} className="grid shrink-0 place-items-center rounded-full">
                        <ArrowLeft aria-hidden="true" size={20} />
                    </button>
                    <div className="min-w-0 flex-1 py-1">
                        <div className="truncate text-[clamp(12px,.75rem,16px)] font-semibold leading-normal text-violet-700">{realCompanion ? '真实时间陪伴' : '虚构剧场'}</div>
                        <h1 title={entry.title} className="truncate font-serif text-[clamp(16px,1rem,22px)] font-semibold">{entry.title}</h1>
                    </div>
                    <div className="story-header-tools">
                        {onOpenArchives && <button disabled={sending || (!!memoryStatus && !storyTask)} onClick={onOpenArchives} className='text-violet-700 disabled:opacity-30' title='剧情档案' aria-label='剧情档案'><Archive size={20} /></button>}
                        <StoryAppearanceButton />
                        <button aria-label='剧情设置' disabled={sending || (!!memoryStatus && !storyTask)} onClick={() => void openSettings()}><GearSix size={19} /></button>
                    </div>
                </div>
                <div className="mb-1 flex items-center gap-[8px]">
                    <button type="button" aria-expanded={headerPanel === 'info'} aria-controls="story-session-info"
                        onClick={() => setHeaderPanel(current => current === 'info' ? null : 'info')}
                        className="meeting-story-summary story-header-info flex min-w-0 flex-1 items-center gap-[8px] rounded-xl px-[8px] py-1 text-left">
                        <span aria-hidden="true" className="story-cast flex shrink-0 -space-x-[6px]">
                            {[mask, ...actors.slice(0, 2)].map((person, i) => person.avatar
                                ? <TokenImg key={i} value={person.avatar} alt="" className="h-7 w-7 rounded-full border-2 border-stone-100 object-cover" />
                                : <span key={i} className="grid h-7 w-7 place-items-center rounded-full border-2 border-stone-100 bg-violet-100 text-xs font-semibold text-violet-700">{Array.from(person.name)[0]}</span>)}
                        </span>
                        <span className="min-w-0 flex-1">
                            <strong className="meeting-story-label block truncate text-slate-700">{youLabel}{actors.length > 0 && ' · ' + actors.map(actor => actor.name).join('、')}</strong>
                            <span className="meeting-story-meta block truncate text-slate-500">{floorCountLabel}{activeMiniTheater ? ' · ' + activeMiniTheater.name : ''}</span>
                        </span>
                        {displayedTokenInfo.count > 0 && <span className="meeting-story-meta shrink-0 text-slate-500"
                            title={displayedTokenInfo.exact ? '本轮实际使用的完整上下文' : '按本轮完整上下文估算'}>{(displayedTokenInfo.count / 1000).toFixed(displayedTokenInfo.count >= 10000 ? 0 : 1)}k</span>}
                        <CaretDown aria-hidden="true" size={16} className={`shrink-0 text-slate-500 transition-transform ${headerPanel === 'info' ? 'rotate-180' : ''}`} />
                    </button>
                    <div className="story-header-tools">
                        {onOpenVectorMemory && <button disabled={sessionBusy} onClick={onOpenVectorMemory} className='text-violet-700' title='本剧情向量记忆' aria-label='本剧情向量记忆'><Database size={20} /></button>}
                        <button disabled={exporting || messages.length === 0} onClick={() => void exportStory()} className='text-violet-700 disabled:opacity-30' title='导出全部剧情原文' aria-label='导出全部剧情原文'>{exporting ? <SpinnerGap size={20} className='animate-spin' /> : <DownloadSimple size={20} />}</button>
                    </div>
                </div>
                <div id="story-session-info" hidden={headerPanel !== 'info'} className="px-2 pb-3 text-xs leading-5">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-200 pt-2">
                        <div><dt className='text-slate-500'>你</dt><dd>{mask.selection.type === 'user' ? '本人' : mask.name}</dd></div>
                        <div><dt className='text-slate-500'>记忆方式</dt><dd>{realCompanion ? '写入角色记忆' : entry.archiveMode === 'manual' ? '手动总结' : entry.archiveStrategy === 'summary' ? '独立事件盒' : '独立向量分区'}</dd></div>
                        <div><dt className='text-slate-500'>结尾模块</dt><dd>{activeMiniTheater?.name || '未启用小剧场'}</dd></div>
                        <div><dt className='text-slate-500'>完整上下文</dt><dd>{displayedTokenInfo.count > 0 ? `${sending ? '本轮' : '上轮'}${displayedTokenInfo.exact ? '使用' : '估算'} ${displayedTokenInfo.count.toLocaleString()} tokens` : '推进时统计全部内容'}</dd></div>
                        <div><dt className='text-slate-500'>API 兼容</dt><dd>{entry.forceUserLastMessage ? '400 兼容模式' : '原生预填（推荐）'}</dd></div>
                        <div><dt className='text-slate-500'>采样参数</dt><dd>{entry.omitSamplingParams ? '不发送高级参数' : '完整发送预设参数'}</dd></div>
                    </dl>
                    {!realCompanion && <p className="mt-2 text-violet-700">{entry.carryCharacterMemory ? '单向读取日常记忆' : '不读取日常记忆'} · 剧情不会自动写回</p>}
                </div>
                {!realCompanion && <nav aria-label="剧情分支" className="flex flex-wrap items-center gap-x-2 border-t border-slate-200 px-1 text-[13px] font-semibold text-violet-700">
                    {onOpenTimeline && <button type="button" disabled={sessionBusy} onClick={() => onOpenTimeline()} className="flex min-w-0 flex-1 basis-28 items-center gap-1 rounded-lg disabled:opacity-40">
                        <ArrowBendDownRight aria-hidden="true" size={16} className="shrink-0" /><span className="shrink-0">分支时间轴</span>
                        <span className="min-w-0 truncate font-normal text-slate-500" title={entry.branch?.name || '主线'}>{entry.branch?.name || '主线'}</span>
                    </button>}
                    {lastRecall && <button type="button" aria-expanded={headerPanel === 'recall'} aria-controls="story-recall"
                        onClick={() => {
                            if (headerPanel !== 'recall') trackEvent('查看本轮剧情前情');
                            setHeaderPanel(current => current === 'recall' ? null : 'recall');
                        }} className="inline-flex items-center gap-1 rounded-lg px-1">
                        本轮前情<CaretDown aria-hidden="true" size={14} className={`transition-transform ${headerPanel === 'recall' ? 'rotate-180' : ''}`} />
                    </button>}
                    <button type="button" disabled={sessionBusy} onClick={() => { setShowWorld(true); trackEvent('查看剧情世界状态'); }}
                        className="rounded-lg px-1 disabled:opacity-40">
                        世界状态{messages.at(-1)?.metadata?.theaterWorldIncomplete && <span className="ml-1 text-amber-700">待核对</span>}
                    </button>
                    {entry.pendingArchiveReview && <button type="button" disabled={sessionBusy} onClick={onOpenArchiveReview} className="rounded-lg px-1 text-amber-700 disabled:opacity-40">校对归档（{entry.pendingArchiveReview.items.length}）</button>}
                </nav>}
                {!realCompanion && lastRecall && <section id="story-recall" aria-label="本轮带入的剧情内容" hidden={headerPanel !== 'recall'}
                    className="mb-3 rounded-xl border border-slate-200 bg-white p-3 text-sm leading-6">
                    <h2 className="text-xs font-semibold text-violet-700">{[lastRecall.directory && '前情目录', lastRecall.world && '世界状态', '相关往事 ' + lastRecall.count + ' 条'].filter(Boolean).join(' · ')}</h2>
                    {lastRecall.fallback && <p className="mt-1 text-xs leading-5 text-amber-800">{lastRecall.fallback}</p>}
                    <div className="story-page-scroll mt-1 max-h-[min(20dvh,15rem)] overflow-y-auto whitespace-pre-wrap break-words" tabIndex={0}
                        role="group" aria-label="本轮前情原文">{lastRecall.text || '这次没有带入归档前情。'}</div>
                </section>}
            </div>
        </header>

        <main className='meeting-reading-page story-page-scroll min-h-0 flex-1 overflow-y-auto px-5 short:basis-12'>
            <div className='max-w-2xl mx-auto py-7 short:py-3'>
                {historyState === 'failed' ? <div role='alert' className='mb-5 flex items-center justify-between gap-3 text-sm'>
                    <span>暂时读不到本剧情的楼层。</span>
                    <button type='button' onClick={reloadHistory} className='min-h-11 shrink-0 text-violet-700'>重新读取楼层</button>
                </div> : historyState === 'loading' ? <p role='status' className='mb-5 text-xs'>正在读取剧情楼层…</p> : messages.length === 0 ? <section className='py-10 border-y border-slate-200'>
                    <div className='text-[9px] tracking-[.25em] uppercase font-bold text-violet-500'>Opening note</div>
                    <h2 className='mt-3 text-3xl font-serif font-semibold leading-tight'>{entry.title}</h2>
                    <p className='mt-5 text-sm leading-7 text-slate-600 whitespace-pre-wrap'>{entry.premise || (canWriteOpening ? '人物与世界已经就位，可以让故事先写下第一幕。' : '写下第一句话，让人物走进这座只属于本条剧情的剧场。')}</p>
                    <p className='mt-6 text-xs text-slate-400'>{canWriteOpening ? '留空点「开场」，由故事写下第一幕' : '这一幕由你先落笔'}</p>
                </section> : realCompanion && <div className='mb-8 py-3 border-y border-amber-200 text-center text-xs text-amber-700'>和朋友们已经分别相处了一段时间……</div>}

                {pageCount > 1 && <StoryPagination className='mb-4' page={messagePage} pageCount={pageCount} onChange={setMessagePage} />}
                {pageArchivedIds.length > 0 && <div className='mb-7 px-1 flex items-center justify-between gap-3 text-xs text-slate-400'><span>本页共 {pageArchivedIds.length} 条已归档原文 · 点击可展开查看</span><button onClick={togglePageArchives} className='shrink-0 px-3 py-1.5 rounded-full bg-white border border-slate-200 font-bold text-violet-600'>{allPageArchivesExpanded ? '全部收起' : '全部展开'}</button></div>}

                <div className='space-y-8'>
                    {pageMessages.map(message => {
                        const archived = mirrorArchived(message, entry);
                        if (archived) {
                            const archiveLabel = entry.writesToCharacterMemory
                                ? '已作为正常记忆归档'
                                : message.metadata?.theaterArchiveStrategy === 'vector'
                                    ? '已存入本剧情专属记忆'
                                    : '已归入剧场事件盒';
                            const isExpanded = expandedArchivedIds.has(message.id);
                            return <details key={message.id} {...pressHandlersFor(message)} open={isExpanded} onToggle={event => setArchiveExpanded(message.id, event.currentTarget.open)} className='group border-y border-slate-200'>
                                <summary data-story-archive-summary='' onClick={event => { if (suppressNextSummaryClickRef.current) { suppressNextSummaryClickRef.current = false; event.preventDefault(); } }} className='list-none cursor-pointer select-none [-webkit-touch-callout:none] py-3 flex items-center gap-3 text-slate-400 [&::-webkit-details-marker]:hidden'>
                                    <Archive size={13} className='shrink-0' />
                                    <span className='min-w-0 flex-1'>
                                        <strong className='block text-xs font-semibold tracking-wide'>{archiveLabel}</strong>
                                        <span className='block mt-0.5 text-[11px]'>{message.role === 'user' ? '你的推进' : '剧场正文'} · 展开查看原文</span>
                                    </span>
                                    <CaretDown size={14} className='shrink-0 transition-transform group-open:rotate-180' />
                                </summary>
                                {isExpanded && <div className='pb-5 pl-7'>
                                    {message.role === 'user'
                                        ? <p className='text-sm leading-7 text-slate-600 whitespace-pre-wrap'>{message.content}</p>
                                        : <StoryOutput content={message.content} affinityInputs={affinityInputsFromMessage(message, actors)} />}
                                    <div className='mt-3 flex justify-end'>
                                        <button type='button' disabled={sessionBusy} onClick={() => setMessageMenu(message)} className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-500 disabled:opacity-40'>操作此楼层</button>
                                    </div>
                                </div>}
                            </details>;
                        }
                        if (message.role === 'user') return <section key={message.id} {...pressHandlersFor(message)} className='meeting-user-turn pl-4 border-l-2 border-violet-300'><div className='meeting-user-label text-[9px] tracking-[.16em] font-bold text-violet-500'>你写下</div><p className='meeting-prose mt-2 text-sm leading-7 text-slate-600 whitespace-pre-wrap'>{message.content}</p></section>;
                        const isLatest = message.id === messages[messages.length - 1]?.id;
                        return <article key={message.id} {...pressHandlersFor(message)}><StoryOutput content={message.content} onChoose={choice => setInput(choice)} affinityInputs={affinityInputsFromMessage(message, actors)} />{isLatest && <div className='mt-4 flex items-center justify-end gap-2'><span className='w-1.5 h-1.5 rounded-full bg-violet-400' /><button disabled={sessionBusy} onClick={() => void confirmReroll(message)} className='inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-500 disabled:opacity-40'>{rerollingId === message.id ? <SpinnerGap size={12} className='animate-spin' /> : <ArrowClockwise size={12} />}换一种写法</button></div>}</article>;
                    })}
                </div>
                {pageCount > 1 && <StoryPagination className='mt-8' page={messagePage} pageCount={pageCount} onChange={setMessagePage} />}
                {archivedCount > 0 && <div className='mt-10 flex items-center justify-center gap-2 text-xs text-slate-400'><Archive size={13} />{archivedCount} 条旧内容已归档，仍会通过所选记忆方式参与续写</div>}
                <div ref={bottomRef} className='h-6' />
            </div>
        </main>

        {/* 快速预设贴着底栏上沿浮在正文上，底栏多高都不压到备注；和底栏并列而不放进去，免得作品给底栏写 overflow 时被裁掉 */}
        <div className={gameComposer ? 'contents' : 'relative shrink-0'}>
            {!gameComposer && !showAffinityInput && <div className='story-quick-preset pointer-events-none absolute inset-x-0 bottom-full z-20 mb-2 px-4 short-kb:hidden'>
                <div className='max-w-2xl mx-auto flex justify-end pr-2'>
                    <button onClick={() => setShowQuickPreset(true)} className='pointer-events-auto w-11 h-11 rounded-xl bg-violet-600 text-white shadow-lg grid place-items-center active:scale-95 transition-transform' title='本剧情快速预设' aria-label='本剧情快速预设'><SlidersHorizontal size={19} weight='bold' /></button>
                </div>
            </div>}
            <footer className={!gameComposer
                ? 'sully-side-bleed meeting-story-footer story-safe-footer shrink-0 px-4 pt-3 short:pt-2 bg-stone-100/95 backdrop-blur border-t border-slate-200'
                : 'sully-side-bleed meeting-story-footer story-safe-footer meeting-story-v2 story-writing px-[12px] pt-[8px]'}>
                <div className={gameComposer ? "mx-auto max-w-2xl" : "mx-auto max-w-2xl short:flex short:flex-wrap short:items-center short:gap-x-2"}>
                    {vectorArchiveDue && !memoryStatus && <div className='meeting-story-note mb-2 short:basis-full short-kb:hidden flex items-center gap-3 rounded-xl border border-slate-200 px-3 py-1.5'>
                        <span className='meeting-story-label max-h-[20vh] min-w-0 flex-1 overflow-y-auto break-words leading-5' role={archiveError && vectorBatchReady ? 'alert' : 'status'}>
                            {vectorBatchReady
                                ? archiveError ? `独立向量归档失败，原文已保留。${archiveError}` : '已达到独立向量归档层数。'
                                : '已达到归档层数。为保留最近的完整对话，等下一层再归档。'}
                        </span>
                        {vectorBatchReady && <button type='button' disabled={sessionBusy} onClick={() => void archiveNow()} className='min-h-11 shrink-0 text-xs font-semibold text-violet-700 disabled:opacity-40'>
                            {archiveError ? '重试归档' : '立即归档'}
                        </button>}
                    </div>}
                    {unsummarizedTokens >= LONG_STORY_TOKENS && !memoryStatus && <p role='status'
                        className='meeting-story-note mb-2 short:basis-full short-kb:hidden rounded-xl border border-slate-200 px-3 py-1.5 leading-5'>
                        未整理的正文约 {Math.floor(unsummarizedTokens / 10_000)} 万 tokens，每轮均会全部发送。请为参演角色开启记忆宫殿并配置 Embedding API，由其自动整理。
                    </p>}
                    {(retryNotice || memoryStatus || storyTask) && <div className='mb-2 short:basis-full flex items-center gap-2 text-xs text-violet-600'>
                        <SpinnerGap size={13} className='shrink-0 animate-spin' /><span role='status' className='min-w-0 flex-1'>{retryNotice || memoryStatus || `正在${storyTask!.label}`}</span>
                        {!sending && storyTask?.stop && <button type='button' onClick={storyTask.stop} aria-label={`停止${storyTask.label}`} className='min-h-11 shrink-0 px-2 font-semibold'>停止</button>}
                    </div>}
                    <GenerationStatus tone='light' className='mb-2 short:basis-full'
                        generation={{ running: false, label: '', failure: sendFailure?.failure ?? null, stop: () => {}, dismiss: () => setSendFailure(null) }}
                        onRetry={() => void send(sendFailure?.rerollTarget, sendFailure?.continued)} />
                    {!sending && !memoryStatus && !sendFailure && !input.trim() && pendingRetryInput && <div className='mb-2 short:basis-full short-kb:hidden text-xs text-violet-600'>上次续写可能已中断，点开场即可继续</div>}
                    {affinityEnabled && (!gameComposer || showAffinityInput) && <div role="region" aria-label="本轮关系备注"
                        className={gameComposer ? 'meeting-story-note story-affinity story-page-scroll short-kb:[&:not(:focus-within)]:hidden' : `meeting-story-note mb-2 overflow-hidden rounded-2xl border border-rose-200 bg-rose-50/70 short-kb:[&:not(:focus-within)]:hidden ${showAffinityInput ? 'short:flex short:basis-full' : 'short:mb-0 short:shrink-0'}`}>
                            {!gameComposer ? <button type='button' aria-expanded={showAffinityInput} onClick={() => setShowAffinityInput(value => !value)} className={`w-full px-3 py-2.5 flex items-center gap-2 text-left ${showAffinityInput ? 'short:w-52 short:shrink-0 short:py-1 short-kb:hidden' : 'short:h-11'}`}>
                                <HeartStraight size={15} weight={filledAffinityActorIds.length > 0 ? 'fill' : 'regular'} className='text-rose-500' />
                                <span className={`min-w-0 flex-1 ${showAffinityInput ? '' : 'short:sr-only'}`}><strong className='meeting-story-label block text-rose-800'>这轮关系备注 · 可选</strong><span className='meeting-story-meta block mt-0.5 truncate short:line-clamp-2 short:whitespace-normal text-rose-700'>{filledAffinityActorIds.length > 0 ? `已填写 ${filledAffinityActorIds.length} 位：${actors.filter(actor => filledAffinityActorIds.includes(actor.id)).map(actor => actor.name).join('、')}` : '先选择角色，再分别填写你对 TA 的变化'}</span></span>
                                <span className={`meeting-story-meta shrink-0 font-bold text-rose-700 ${showAffinityInput ? '' : 'short:sr-only'}`}>{showAffinityInput ? '收起' : '填写'}</span>
                        </button> : <div className="flex items-center justify-between gap-2">
                            <h2 className="meeting-story-label font-semibold">本轮关系备注</h2>
                            <button type="button" aria-label="收起关系备注" className="grid w-11 place-items-center rounded-full" onClick={() => setShowAffinityInput(false)}><X size={18} /></button>
                        </div>}
                        {showAffinityInput && <div className={!gameComposer ? 'story-affinity-fields px-3 pb-3 border-t border-rose-200/70 max-h-[max(6rem,calc(var(--visual-viewport-height,100dvh)-27.5rem))] overflow-y-auto overscroll-contain short:min-w-0 short:flex-1 short:border-l short:border-t-0 short:max-h-[5.5rem] short-kb:max-h-[6rem]' : 'story-affinity-fields'}>
                        {actors.length > 1 && <div className="flex gap-2 overflow-x-auto">
                            {actors.map(actor => <button key={actor.id} type="button" aria-pressed={selectedAffinityActor?.id === actor.id}
                                onClick={() => setSelectedAffinityActorId(actor.id)} className="story-actor-choice inline-flex shrink-0 items-center gap-2 rounded-full px-3 text-sm">
                                {actor.avatar && <TokenImg value={actor.avatar} alt="" className="h-6 w-6 rounded-full object-cover" />}
                                {actor.name}
                                {filledAffinityActorIds.includes(actor.id) && <HeartStraight size={14} weight="fill" aria-label="已填" />}
                            </button>)}
                        </div>}
                        {selectedAffinityActor && <>
                            <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="truncate">你对{selectedAffinityActor.name}的好感变化</span>
                                <button type="button" disabled={sending || !filledAffinityActorIds.includes(selectedAffinityActor.id) && selectedAffinityDraft.awareness === 'unnoticed'}
                                    onClick={() => setAffinityDrafts(current => {
                                        const next = { ...current };
                                        delete next[selectedAffinityActor.id];
                                        return next;
                                    })} className="shrink-0 px-2 text-slate-500 disabled:opacity-50">清空这位</button>
                            </div>
                            <label className="flex items-center gap-3 text-xs">
                                疏远
                                <input disabled={sending} aria-label="好感变化" type="range" min={-10} max={10} step={1} value={selectedAffinityDraft.delta}
                                    onChange={event => patchAffinityDraft(selectedAffinityActor.id, { delta: Number(event.target.value) })} className="h-11 min-w-0 flex-1" />
                                亲近
                                <strong className="w-8 text-right text-sm tabular-nums text-violet-700">{selectedAffinityDraft.delta > 0 ? '+' : ''}{selectedAffinityDraft.delta}</strong>
                            </label>
                            <input disabled={sending} aria-label="关系变化原因" maxLength={200} value={selectedAffinityDraft.reason}
                                onChange={event => patchAffinityDraft(selectedAffinityActor.id, { reason: event.target.value })}
                                placeholder="是什么让你改变了感受？" className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-transparent px-3 text-base" />
                            <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                                {(['unnoticed', 'noticed'] as const).map(awareness =>
                                    <button key={awareness} type="button" disabled={sending} aria-pressed={selectedAffinityDraft.awareness === awareness}
                                        onClick={() => patchAffinityDraft(selectedAffinityActor.id, { awareness })}
                                        className="story-actor-choice flex items-center justify-center gap-1 rounded-lg text-xs font-medium">
                                        {awareness === 'noticed' ? <><Eye size={16} />已察觉</> : <><EyeSlash size={16} />未察觉</>}
                                    </button>)}
                            </div>
                            <p className="meeting-story-meta mt-2 leading-5 text-slate-500">{selectedAffinityDraft.awareness === 'noticed'
                                ? '对方会知道变化的数值和原因。' : '变化只体现在氛围里，对方不知道数值和原因。'}{actors.length > 1 && '未填写的角色保持原关系。'}</p>
                        </>}
                        </div>}
                    </div>}
                    <StoryComposer game={gameComposer} speaker={mask.name} value={input} onChange={setInput} busy={sessionBusy} sending={sending}
                        emptyAction={pendingRetryInput ? 'retry' : canWriteOpening ? 'opening' : 'continue'}
                        canStart={canStart} onSubmit={continueTurn => void send(undefined, continueTurn)}
                        onStop={canStop ? () => {
                            if (!generationRef.current?.stop('停止')) return;
                            setCanStop(false);
                            addToast('已停止生成', 'info');
                        } : undefined}
                        onPreset={() => setShowQuickPreset(true)}
                        note={affinityEnabled ? { open: showAffinityInput, count: filledAffinityActorIds.length, toggle: () => setShowAffinityInput(value => !value) } : undefined} />
                    {!gameComposer && <div className="mt-2 text-center text-xs short:hidden text-slate-400">Ctrl / ⌘ + Enter 推进 · 长按楼层可编辑或删除</div>}
                </div>
            </footer>
        </div>
        {showQuickPreset && <StoryQuickPresetPanel
            document={effectivePreset.document}
            hasOverride={Boolean(entry.presetOverride)}
            onApply={async document => { await onEntryChange({ ...entry, presetOverride: document, updatedAt: Date.now() }); addToast('快捷预设已应用到本剧情', 'success'); }}
            onReset={async () => {
                const ok = await requestConfirm({ title: '重新载入预设？', message: '本剧情保存的预设和快捷选项将替换为预设库中的当前版本。剧情记录会保留。', confirmText: '重新载入' });
                if (!ok) return false;
                await onEntryChange({ ...entry, presetOverride: preset.builtIn ? preset.document : undefined, updatedAt: Date.now() });
                addToast('已重新载入预设', 'info');
                return true;
            }}
            onClose={() => setShowQuickPreset(false)}
        />}
        {messageMenu && <div className='fixed inset-0 z-[70] flex items-end bg-slate-900/25' onClick={() => setMessageMenu(null)}>
            <div className='story-safe-sheet max-h-full w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-stone-100 pl-[max(1.25rem,var(--safe-left,0px))] pr-[max(1.25rem,var(--safe-right,0px))] pt-4 shadow-2xl' onClick={event => event.stopPropagation()}>
                <div className='mx-auto mb-4 h-1 w-9 rounded-full bg-slate-300' />
                <div className='flex items-start justify-between gap-4'><div><div className='text-[11px] tracking-[.18em] font-bold text-violet-500'>{messageMenu.role === 'user' ? '你的推进' : '剧场正文'}{menuActionState?.kind === 'latest_archive' ? ` · ${menuActionState.label}` : menuActionState?.kind === 'locked_archived' ? ` · ${menuActionState.title}` : ''}</div><p className='mt-1 max-w-[75vw] truncate text-xs text-slate-500'>{messageMenu.content.replace(/<[^>]+>/g, ' ').trim()}</p></div><button onClick={() => setMessageMenu(null)} className='w-8 relative before:absolute before:-inset-1 h-8 rounded-full grid place-items-center text-slate-400'><X size={16} /></button></div>
                {sessionBusy && <p className='mt-3 text-xs text-amber-700'>{storyTask?.stop && !sending ? `正在${storyTask.label}，停止或完成后才能操作楼层。` : '正在生成或整理剧情，请稍候再操作。'}</p>}
                {!entry.writesToCharacterMemory && onOpenTimeline && <button type='button' disabled={sessionBusy} onClick={() => {
                    setMessageMenu(null);
                    onOpenTimeline(messageMenu.id);
                }} className='w-full min-h-11 flex items-center gap-3 text-left text-xs font-semibold text-violet-700 disabled:opacity-40'><ArrowBendDownRight size={17} />从这一层开分支</button>}
                {menuActionState?.kind === 'active' && <div className='mt-5 divide-y divide-slate-200 border-y border-slate-200'>
                    <button disabled={sessionBusy} onClick={() => { setEditingMessage(messageMenu); setEditDraft(messageMenu.content); setMessageMenu(null); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><PencilSimple size={17} className='text-violet-600 shrink-0' /><span><strong className='block text-xs text-slate-700'>编辑此楼层</strong><span className='block mt-0.5 text-xs text-slate-400'>{entry.writesToCharacterMemory ? '同步修改每位角色的陪伴记录' : '仅修改当前剧情内容'}</span></span></button>
                    <button disabled={sessionBusy} onClick={() => { setDeletingMessage(messageMenu); setMessageMenu(null); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Trash size={17} className='text-rose-500 shrink-0' /><span><strong className='block text-xs text-rose-600'>删除此楼层</strong><span className='block mt-0.5 text-xs text-slate-400'>不会自动删除相邻的推进或正文</span></span></button>
                    {menuActionState.canDeleteFromHere && <button disabled={sessionBusy} onClick={() => { const target = messageMenu; const count = menuActionState.tailFloorCount; setMessageMenu(null); void confirmDeleteFromMessage(target, count); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Trash size={17} className='text-rose-600 shrink-0' /><span><strong className='block text-xs text-rose-600'>删除此楼层及之后全部（共 {menuActionState.tailFloorCount} 层）</strong><span className='block mt-0.5 text-xs text-slate-400'>从此楼层起往后回退，便于更换走向重新推进</span></span></button>}
                </div>}
                {menuActionState?.kind === 'latest_archive' && <div className='mt-5 divide-y divide-slate-200 border-y border-slate-200'>
                    <button disabled={sessionBusy} onClick={() => { const { archive, label, restorableFloorCount } = menuActionState; setMessageMenu(null); void confirmUnpackLatest(archive, label, restorableFloorCount); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Archive size={17} className='text-violet-600 shrink-0' /><span><strong className='block text-xs text-slate-700'>拆开{menuActionState.label}</strong><span className='block mt-0.5 text-pretty text-xs text-slate-400'>移除该批{menuActionState.archive.strategy === 'vector' ? '归档' : '摘要'}，将 {menuActionState.restorableFloorCount} 层原文恢复为普通正文以便删改或重写</span></span></button>
                    <button disabled={sessionBusy} onClick={() => { const { archive, label, tailFloorCount } = menuActionState; setMessageMenu(null); void confirmDeleteFromArchive(archive, label, tailFloorCount); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Trash size={17} className='text-rose-600 shrink-0' /><span><strong className='block text-xs text-rose-600'>删除{menuActionState.label}及之后全部（共 {menuActionState.tailFloorCount} 层）</strong><span className='block mt-0.5 text-xs text-slate-400'>移除该批{menuActionState.archive.strategy === 'vector' ? '归档' : '摘要'}，并一并删除该批原文及后续楼层</span></span></button>
                </div>}
                {menuActionState?.kind === 'trailing_orphan' && <div className='mt-5 divide-y divide-slate-200 border-y border-slate-200'>
                    <button disabled={sessionBusy} onClick={() => { const count = menuActionState.orphanFloorCount; setMessageMenu(null); void confirmRestoreOrphans(count); }} className='w-full py-4 flex items-center gap-3 text-left disabled:opacity-40'><Archive size={17} className='text-violet-600 shrink-0' /><span><strong className='block text-xs text-slate-700'>恢复为普通楼层（共 {menuActionState.orphanFloorCount} 层）</strong><span className='block mt-0.5 text-xs text-slate-400'>该批原文没有关联的归档批次，恢复后可编辑或删除</span></span></button>
                </div>}
                {menuActionState?.kind === 'locked_archived' && <div className='mt-4 mb-2 rounded-2xl border border-slate-200 bg-white p-4'>
                    <div className='text-xs font-semibold text-slate-700'>{menuActionState.title}</div>
                    <p className='mt-1.5 text-xs leading-5 text-slate-500'>{menuActionState.reason}</p>
                    {!entry.writesToCharacterMemory && menuActionState.inArchives && onOpenArchives && <button type='button' onClick={() => { setMessageMenu(null); onOpenArchives(); }} className='mt-3 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-50 border border-violet-200 text-xs font-bold text-violet-700'><Archive size={14} />打开剧情档案</button>}
                </div>}
            </div>
        </div>}
        {editingMessage && <div className='fixed inset-0 z-[75] flex items-end overflow-y-auto overscroll-contain bg-slate-900/30' onClick={() => !mutatingMessage && setEditingMessage(null)}>
            <div className='story-safe-sheet story-keyboard-sheet flex max-h-full w-full flex-col overflow-y-auto overscroll-contain rounded-t-3xl bg-stone-100 pl-[max(1.25rem,var(--safe-left,0px))] pr-[max(1.25rem,var(--safe-right,0px))] pt-5 short-kb:pt-2 shadow-2xl' onClick={event => event.stopPropagation()}>
                <div className='flex items-center justify-between short-kb:hidden'><div><div className='text-[9px] tracking-[.18em] font-bold text-violet-500'>编辑楼层</div><h2 className='mt-1 text-base font-semibold'>{editingMessage.role === 'user' ? '修改本次推进' : '修改此段正文'}</h2></div><button disabled={mutatingMessage} onClick={() => setEditingMessage(null)} className='w-9 relative before:absolute before:-inset-0.5 h-9 rounded-full grid place-items-center text-slate-400 disabled:opacity-30'><X size={17} /></button></div>
                {editingMessage.role === 'assistant' && <p className='mt-3 text-xs leading-5 text-amber-700 short-kb:hidden'>正文中的成对标签用于显示折叠卡片；修改文字时请保留标签完整，删改标签可能导致折叠区变为普通文字。</p>}
                <textarea autoFocus value={editDraft} onChange={event => setEditDraft(event.target.value)} className='mt-4 w-full min-h-48 short:min-h-32 short-kb:mt-0 short-kb:min-h-16 max-h-[48vh] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-4 text-xs leading-6 outline-none resize-y' />
                <button disabled={mutatingMessage || !editDraft.trim()} onClick={() => void saveMessageEdit()} className='mt-3 w-full h-12 short:shrink-0 short-kb:mt-2 short-kb:h-9 rounded-2xl bg-slate-900 text-white text-xs font-bold disabled:opacity-30'>{mutatingMessage ? '正在同步…' : '保存此楼层'}</button>
            </div>
        </div>}
        {deletingMessage && <div className='fixed inset-0 z-[75] flex items-end bg-slate-900/30' onClick={() => !mutatingMessage && setDeletingMessage(null)}>
            <div className='story-safe-sheet max-h-full w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-stone-100 pl-[max(1.25rem,var(--safe-left,0px))] pr-[max(1.25rem,var(--safe-right,0px))] pt-5 shadow-2xl' onClick={event => event.stopPropagation()}>
                <div className='text-[9px] tracking-[.18em] font-bold text-rose-500'>删除楼层</div><h2 className='mt-1 text-lg font-semibold'>仅删除选中的楼层？</h2><p className='mt-3 text-pretty text-xs leading-5 text-slate-500'>相邻楼层会保留。{entry.writesToCharacterMemory ? '尚未归档的角色陪伴记录会一并删除；已经整理进长期记忆的旧内容不受影响。' : '本剧情已生成的事件盒或归档记忆不受影响。'}</p>
                <div className='mt-5 grid grid-cols-2 gap-3'><button disabled={mutatingMessage} onClick={() => setDeletingMessage(null)} className='h-12 rounded-2xl border border-slate-200 bg-white text-xs font-bold text-slate-600 disabled:opacity-30'>取消</button><button disabled={mutatingMessage} onClick={() => void deleteStoryMessage()} className='h-12 rounded-2xl bg-rose-600 text-white text-xs font-bold disabled:opacity-30'>{mutatingMessage ? '正在删除…' : '确认删除'}</button></div>
            </div>
        </div>}
        {confirmDialog}
        {storyTaskDialog}
    </div>
    </>;
};

export default StoryTheaterSession;
