import React, { useState } from 'react';
import { ArrowLeft } from '@phosphor-icons/react';
import type { StoryTheaterEntry, StoryTheaterMask } from '../../../types';
import { useOS } from '../../../context/OSContext';
import type { Generation } from '../../../hooks/useGeneration';
import { resolveMemoryPalaceLlm } from '../../../utils/memoryPalace/pipeline';
import { parseLocalDateKey } from '../../../utils/localDate';
import { resolveStoryTheaterMask } from '../../../utils/storyTheater';
import { storyReceipt } from '../../../utils/storySummaryBoxes';
import type { StorySource } from '../../../utils/storyTheaterMemoryConversion';
import { convertStoryArchiveToMemory } from '../../../utils/storyRoleMemoryConversion';
import { trackStoryConversionResult } from '../../../utils/storyTheaterUsage';
import { startStepTrace } from '../../../utils/taskTrace';
import { useStoryTaskGuard } from '../../../hooks/useStoryTaskGuard';
import { runStoryTask } from '../../../utils/storyTasks';
import { isProviderConsentDeclined } from '../../../utils/providerConsent';
import { SESSION_SPACE_ID } from '../../../utils/userSpaces';
import GenerationStatus from '../../os/GenerationStatus';
import { StoryAppearanceButton } from './StoryTheaterTheme';

export interface StoryMemoryBatch {
    charId: string;
    asFiction: boolean;
    dates: Record<string, string>;
}

const batchKey = (entryId: string) => 'sully:story-memory-batch:' + JSON.stringify([SESSION_SPACE_ID, entryId]);

function saveBatch(entryId: string, batch?: StoryMemoryBatch) {
    try {
        if (batch) sessionStorage.setItem(batchKey(entryId), JSON.stringify(batch));
        else sessionStorage.removeItem(batchKey(entryId));
    } catch { /* An unavailable tab store does not block saving a memory or its receipt. */ }
}

export function resumeStoryMemoryBatch(entryId: string, actorIds: string[], sources: StorySource[], selected: string[]): StoryMemoryBatch | undefined {
    try {
        const raw = sessionStorage.getItem(batchKey(entryId));
        if (!raw) return;
        const batch = JSON.parse(raw) as StoryMemoryBatch;
        if (!actorIds.includes(batch.charId) || typeof batch.asFiction !== 'boolean' || !batch.dates || typeof batch.dates !== 'object') return;
        const available = sources.filter(source => source.summary?.trim() && !storyReceipt(source, batch.charId, 'memory'));
        const pending = available.filter(source => Object.hasOwn(batch.dates, source.id) && parseLocalDateKey(batch.dates[source.id]));
        if (!pending.length) return;
        // An explicit new selection takes precedence over the interrupted batch.
        const selectedIds = new Set(selected);
        if (selectedIds.size && (available.filter(source => selectedIds.has(source.id)).length !== pending.length
            || pending.some(source => !selectedIds.has(source.id)))) return;
        return { charId: batch.charId, asFiction: batch.asFiction, dates: Object.fromEntries(pending.map(source => [source.id, batch.dates[source.id]])) };
    } catch { return; }
}

interface Props {
    entry: StoryTheaterEntry;
    masks: StoryTheaterMask[];
    sources: StorySource[];
    selected: string[];
    resume?: StoryMemoryBatch;
    onSelect: (ids: string[]) => void;
    generation: Generation;
    onBack: () => void;
    onUpdated: (entry: StoryTheaterEntry) => void;
}

export default function StoryRoleMemoryPanel({ entry, masks, sources, selected, resume, onSelect, generation, onBack, onUpdated }: Props) {
    const { characters, userProfile, apiConfig, memoryPalaceConfig, remoteVectorConfig } = useOS();
    const { ensureStoryFree, storyTaskDialog } = useStoryTaskGuard();
    const actors = characters.filter(char => entry.characterIds.includes(char.id));
    const [charId, setCharId] = useState(resume?.charId ?? (actors.length === 1 ? actors[0].id : ''));
    const [dates, setDates] = useState<Record<string, string>>(resume?.dates ?? {});
    const [asFiction, setAsFiction] = useState(resume?.asFiction ?? false);
    const [notice, setNotice] = useState(resume ? '已恢复上次未完成的转入，可核对后继续。' : '');
    const recipient = actors.find(actor => actor.id === charId);
    const available = sources.filter(source => source.summary?.trim() && !storyReceipt(source, charId, 'memory'));
    const selectedIds = new Set(selected);
    const pending = available.filter(source => selectedIds.has(source.id));
    const ready = !!recipient && pending.length > 0 && pending.every(source => parseLocalDateKey(dates[source.id] || ''));
    const userName = userProfile.name || '用户';
    const mask = resolveStoryTheaterMask(entry.mask, userProfile, characters, masks);
    const isSelf = !entry.mask || entry.mask.type === 'user';
    const identityName = isSelf || mask.selection.type !== 'user' ? mask.name : '已移除的剧情面具（姓名不详）';
    const identityText = isSelf ? '本场以' + userName + '本人身份参与。'
        : '本场扮演「' + identityName + '」。记忆会保留这个人物的身份。';
    const destination = recipient?.memoryPalaceEnabled ? '记忆宫殿和神经链接' : '神经链接';
    const busy = generation.running;
    const clearNotice = () => { setNotice(''); generation.dismiss(); };

    const convert = async () => {
        if (!ready || !recipient || busy || !await ensureStoryFree(entry.id, '转为角色记忆')) return;

        setNotice('');
        let completed = 0;
        const finished = await generation.run('正在转为角色记忆', gen => runStoryTask(entry.id, {
            kind: 'roleMemory', label: '转为角色记忆', signal: gen.signal, stop: generation.stop,
        }, async () => {
            saveBatch(entry.id, { charId, asFiction, dates: Object.fromEntries(pending.map(source => [source.id, dates[source.id]])) });
            const trace = startStepTrace('storyRoleMemory');
            try {
                const llm = resolveMemoryPalaceLlm(memoryPalaceConfig.lightLLM, apiConfig);
                for (const source of pending) {
                    gen.signal.throwIfAborted();
                    trace.step('转为角色记忆', completed, pending.length, '项');
                    gen.progress('正在转化 ' + (completed + 1) + '/' + pending.length + ' · ' + source.label);
                    const result = await convertStoryArchiveToMemory({
                        entry, source, recipient, date: dates[source.id], mode: asFiction ? 'story' : 'real',
                        userName, identityName, llm, embedding: memoryPalaceConfig.embedding, remote: remoteVectorConfig, signal: gen.signal,
                    });
                    onUpdated(result.entry);
                    if (!result.alreadyConverted) trackStoryConversionResult('success');
                    completed++;
                }
                if (!gen.signal.aborted) saveBatch(entry.id);
                return true;
            } catch (error) {
                if (!gen.signal.aborted && !isProviderConsentDeclined(error)) trackStoryConversionResult('failure');
                throw error;
            } finally {
                trace.clear();
            }
        }));
        if (finished) setNotice('已完成 ' + completed + ' 份，可在' + destination + '查看。');
        else if (completed) setNotice('已完成 ' + completed + ' 份。剩余档案保留所填日期，可以继续转化。');
    };

    return <div className="flex h-full w-full flex-col bg-stone-100 text-slate-800">
        <header className="sully-side-bleed story-safe-header shrink-0 border-b border-slate-200">
            <div className="flex h-16 short:h-11 items-center gap-3 px-4">
                <button aria-label="返回档案" onClick={onBack} className="grid h-11 w-11 place-items-center"><ArrowLeft size={20} /></button>
                <div className="min-w-0 flex-1"><h1 className="font-semibold">转为角色记忆</h1>
                    <p className="truncate text-xs text-slate-500">{entry.title} · {entry.branch?.name || '主线'}</p></div>
                <StoryAppearanceButton />
            </div>
            <GenerationStatus generation={generation} layout="inline" className="mx-5 mb-2"
                onRetry={ready ? () => void convert() : undefined} text={{ retry: '重试未完成项' }} />
            {notice && <p role="status" className="px-5 pb-3 text-xs text-violet-700">{notice}</p>}
        </header>
        <main className="story-page-scroll flex-1 overflow-y-auto px-5 py-5">
            <div className="mx-auto max-w-xl space-y-4 text-xs leading-5">
                <label className="block font-semibold">接收记忆的角色
                    <select aria-label="接收记忆的角色" disabled={busy} value={charId}
                        onChange={e => { setCharId(e.target.value); clearNotice(); }}
                        className="mt-1 block w-full rounded-xl border border-slate-200 bg-white p-3 text-sm">
                        <option value="">选择参演角色</option>
                        {actors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
                    </select>
                </label>
                {recipient && <>
                    <p>{identityText}转入时，AI 会提炼{recipient.name}亲历或知晓的内容，按每份档案填写的日期存入{destination}。</p>
                    <label className="flex min-h-11 items-start gap-2 rounded-xl bg-white p-3">
                        <input type="checkbox" aria-label="作为虚构剧情" aria-describedby="story-memory-mode"
                            className="mt-0.5 h-5 w-5 shrink-0 accent-violet-700" disabled={busy} checked={asFiction}
                            onChange={e => { setAsFiction(e.target.checked); clearNotice(); }} />
                        <span><strong>作为虚构剧情</strong><span id="story-memory-mode" className="block text-slate-600">
                            {asFiction ? '日常私聊会记得这是《' + entry.title + '》中的剧情经历。' : '默认按真实往事转入，日常私聊会记得这些事曾经发生过。'}
                        </span></span>
                    </label>
                    <div className="flex items-center justify-between gap-2">
                        <span>已选待转化 {pending.length} 份</span>
                        <button disabled={busy || !available.length} onClick={() => { onSelect(available.map(source => source.id)); clearNotice(); }}
                            className="min-h-10 text-violet-700 disabled:opacity-40">选择未转化</button>
                    </div>
                    {sources.map(source => {
                        const receipt = storyReceipt(source, charId, 'memory');
                        const checked = !!source.summary?.trim() && !receipt && selectedIds.has(source.id);
                        return <section key={source.id} className="space-y-2 border-t border-slate-200 pt-2">
                            <label className="flex min-h-10 items-center gap-2">
                                <input type="checkbox" aria-label={'选择' + source.label} checked={checked}
                                    disabled={busy || !!receipt || !source.summary?.trim()} className="h-5 w-5 accent-violet-700"
                                    onChange={() => { onSelect(checked ? selected.filter(id => id !== source.id) : [...selected, source.id]); clearNotice(); }} />
                                <strong>{source.label}</strong><span>{source.messageCount} 层原文</span>
                            </label>
                            {source.summary && <details className="ml-7">
                                <summary className="cursor-pointer text-violet-700">{source.summary.slice(0, 56)}{source.summary.length > 56 && '…'}</summary>
                                <p className="whitespace-pre-wrap break-words py-2">{source.summary}</p>
                            </details>}
                            {receipt && <p className="ml-7 text-slate-600">已转为{receipt.asRealPast ? '真实往事' : '剧情经历'} · {receipt.date} · {receipt.memoryIds.length} 条记忆{receipt.skipped > 0 && ' · 去重跳过 ' + receipt.skipped + ' 条'}</p>}
                            {checked && <label className="ml-7 block">记忆日期
                                <input aria-label={source.label + ' 记忆日期'} type="date" required disabled={busy} value={dates[source.id] || ''}
                                    onChange={e => { const date = e.target.value; setDates(current => ({ ...current, [source.id]: date })); clearNotice(); }}
                                    className="mt-1 block max-w-full rounded-xl border border-slate-200 bg-white p-2 text-sm" />
                            </label>}
                        </section>;
                    })}
                </>}
            </div>
        </main>
        <footer className="sully-side-bleed story-safe-footer shrink-0 border-t border-slate-200 px-5 pt-3 text-xs">
            <button disabled={busy || !ready} onClick={() => void convert()}
                className="min-h-11 w-full rounded-xl bg-violet-700 font-semibold text-white disabled:opacity-30">
                一键转为角色记忆{pending.length > 0 && '（' + pending.length + ' 份）'}
            </button>
        </footer>
        {storyTaskDialog}
    </div>;
}
