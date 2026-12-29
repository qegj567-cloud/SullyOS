import React, { useRef, useState } from 'react';
import { ArrowLeft, Plus, Trash } from '@phosphor-icons/react';
import type { StoryArchiveReviewDraft, StoryArchiveReviewItem, StoryTheaterEntry } from '../../../types';
import { useOS } from '../../../context/OSContext';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import { useConfirmDialog } from '../../../hooks/useConfirmDialog';
import { makeStoryTheaterId } from '../../../utils/storyTheater';
import { STORY_TOPICS, storyEventParts } from '../../../utils/storyMemorySettings';
import { confirmStoryArchiveReview, discardStoryArchiveReview, saveStoryArchiveReview } from '../../../utils/storyArchiveReview';
import { useStoryTaskGuard } from '../../../hooks/useStoryTaskGuard';
import { trackEvent } from '../../../utils/analytics';
import { DB } from '../../../utils/db';

interface Props {
    entry: StoryTheaterEntry;
    draft: StoryArchiveReviewDraft;
    onClose: (updated?: StoryTheaterEntry) => void;
}

export default function StoryReviewPanel({ entry, draft, onClose }: Props) {
    const { memoryPalaceConfig, remoteVectorConfig, addToast } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const { ensureStoryFree, storyTaskDialog } = useStoryTaskGuard();
    const [items, setItems] = useState<StoryArchiveReviewItem[]>(draft.items);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [saveFailed, setSaveFailed] = useState(false);
    const lock = useRef(false);
    const inputs = useRef(new Map<string, HTMLTextAreaElement>());
    const blankIndex = items.findIndex(item => !storyEventParts(item.content).body.trim());
    const incompleteReason = items.length === 0 ? '请先添加一条记忆，再确认归档。'
        : blankIndex >= 0 ? `第 ${blankIndex + 1} 条记忆缺少正文，请填写或移除后再确认归档。` : '';

    function edit(id: string, change: Partial<Pick<StoryArchiveReviewItem, 'content' | 'storyDate'>>) {
        setItems(previous => previous.map(item => item.id === id ? { ...item, ...change } : item));
    }

    function split(item: StoryArchiveReviewItem) {
        const textarea = inputs.current.get(item.id);
        const cut = textarea?.selectionStart ?? 0;
        const { prefix, body } = storyEventParts(item.content);
        const before = body.slice(0, cut).trim();
        const after = body.slice(cut).trim();
        if (!before || !after) {
            textarea?.focus();
            setError('请先在正文中点选两段经历之间的位置，再点「从光标拆开」。');
            return;
        }
        setError('');
        setItems(previous => previous.flatMap(row => row.id === item.id
            ? [{ ...row, content: prefix + before }, { ...row, id: makeStoryTheaterId(), content: storyEventParts(after).prefix ? after : prefix + after }]
            : [row]));
    }

    async function remove(item: StoryArchiveReviewItem) {
        if (item.content.trim() && !await requestConfirm({
            title: '从草稿移除这条记忆？', message: '对应的剧情原文会保留。', confirmText: '移除', variant: 'warning',
        })) return;
        setItems(previous => previous.filter(row => row.id !== item.id));
    }

    async function finish(action: 'back' | 'confirm' | 'discard') {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        setError('');
        setSaveFailed(false);
        try {
            if (action === 'discard' && !await requestConfirm({
                title: '放弃这份归档草稿？', message: '已经修改的草稿会删除，原文仍为未归档，可再次提取。', confirmText: '放弃草稿', variant: 'danger',
            })) return;
            if (action === 'confirm' && !await ensureStoryFree(entry.id, '归档')) return;
            if (action === 'back' && items === draft.items) { onClose(); return; }
            let next: StoryTheaterEntry;
            if (action === 'back') {
                next = await saveStoryArchiveReview(entry.id, draft.id, draft.revision, items);
                addToast('这份归档草稿已保存', 'success');
            } else if (action === 'confirm') {
                next = await confirmStoryArchiveReview(entry.id, draft.id, draft.revision, items, memoryPalaceConfig.embedding, remoteVectorConfig);
                trackEvent('确认剧情归档', { 结果: '成功' });
                addToast(draft.strategy === 'vector' ? '记忆已存入本分支，可在续写时召回' : '记忆已收进本分支的事件盒', 'success');
            } else {
                next = await discardStoryArchiveReview(entry.id, draft.id, draft.revision);
            }
            onClose(next);
        } catch (reason) {
            if (action === 'confirm') trackEvent('确认剧情归档', { 结果: '失败' });
            setError(reason instanceof Error ? reason.message : '保存失败，请重试。');
            setSaveFailed(true);
        } finally {
            setBusy(false);
            lock.current = false;
        }
    }

    async function leaveAfterConflict() {
        if (lock.current || !await requestConfirm({
            title: '以已保存的版本为准？', message: '当前页面尚未保存的编辑会丢失。', confirmText: '重新读取并返回', variant: 'warning',
        })) return;
        try {
            const latest = (await DB.getStoryTheaters()).find(item => item.id === entry.id);
            onClose(latest);
        } catch { setError('读取失败，请重试。'); }
    }

    useLocalBackHandler(() => { void finish('back'); return true; }, 55);
    return <div className="h-full min-h-0 flex flex-col bg-stone-100 text-slate-800">
        <header className="sully-side-bleed story-safe-header shrink-0 border-b border-slate-200">
            <div className="h-16 flex items-center gap-3 px-3">
                <button type="button" disabled={busy} aria-label="保存草稿并返回" className="w-11 h-11 grid place-items-center" onClick={() => void finish('back')}><ArrowLeft size={20} /></button>
                <div className="min-w-0 flex-1"><h2 className="text-base font-semibold">归档前确认</h2><p className="text-xs text-slate-500 truncate">{entry.branch?.name || entry.title} · {draft.messageCount} 层原文</p></div>
                <button type="button" disabled={busy} onClick={() => void finish('discard')} className="p-2 text-xs text-slate-600">放弃草稿</button>
            </div>
        </header>
        <main className="story-page-scroll min-h-0 flex-1 overflow-y-auto px-5">
            <div className="mx-auto max-w-xl pb-6">
                <p className="py-4 text-xs leading-6 text-slate-600">{draft.strategy === 'vector' ? '确认后，每条记忆都会写入本分支的独立向量分区。' : '确认后，这些记忆会写入本分支的事件盒。'}返回可保留草稿。</p>
                <fieldset disabled={busy} className="min-w-0 border-t border-slate-200">
                    {items.map((item, index) => {
                        const { prefix, topic, body } = storyEventParts(item.content);
                        return <section key={item.id} className="border-b border-slate-200 py-4">
                        <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">记忆 {index + 1}</h3>
                            <select aria-label={'第 ' + (index + 1) + ' 条记忆分类'} className="ml-auto mr-2 h-10 rounded-lg bg-white border border-slate-300 px-2 text-xs"
                                value={topic} onChange={event => {
                                    const next = STORY_TOPICS.find(option => option.id === event.target.value)!;
                                    edit(item.id, { content: '【' + next.label + '】' + body });
                                }}>
                                {STORY_TOPICS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
                            </select>
                            <button type="button" aria-label={'移除第 ' + (index + 1) + ' 条记忆'} className="h-10 w-10 grid place-items-center text-slate-500" onClick={() => void remove(item)}><Trash size={16} /></button>
                        </div>
                        <label className="block text-xs text-slate-600">剧情日期（选填）
                            <input value={item.storyDate} onChange={event => edit(item.id, { storyDate: event.target.value })} placeholder="例如：永和三年，冬至前夜" className="mt-2 block w-full rounded-xl bg-white border border-slate-300 px-3 py-2 text-sm" />
                        </label>
                        <label className="mt-3 block text-xs text-slate-600">记忆正文
                            <textarea ref={element => { if (element) inputs.current.set(item.id, element); else inputs.current.delete(item.id); }}
                                value={body} onChange={event => edit(item.id, { content: prefix + event.target.value })}
                                className="mt-2 block w-full min-h-28 rounded-xl bg-white border border-slate-300 p-3 text-sm leading-6" />
                        </label>
                        <button type="button" className="min-h-10 px-1 text-xs font-semibold text-violet-700" onClick={() => split(item)}>从光标拆开</button>
                    </section>;
                    })}
                    <button type="button" className="min-h-12 inline-flex items-center gap-2 text-sm font-semibold text-violet-700" onClick={() => setItems(previous => [...previous, { id: makeStoryTheaterId(), content: '', storyDate: '' }])}><Plus size={16} />添加一条记忆</button>
                </fieldset>
            </div>
        </main>
        <footer className="sully-side-bleed shrink-0 px-5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] border-t border-slate-200 bg-stone-100">
            <div className="mx-auto max-w-xl">{error && <p role="alert" className="mb-2 text-xs text-rose-700">{error}</p>}
                {saveFailed && <button type="button" className="mb-2 min-h-10 text-xs text-violet-700" onClick={() => void leaveAfterConflict()}>重新读取本机草稿并返回</button>}
                {incompleteReason && <p role="status" className="mb-2 text-xs text-slate-600">{incompleteReason}</p>}
                <button type="button" disabled={busy || !!incompleteReason} onClick={() => void finish('confirm')} className="w-full h-12 rounded-xl text-white bg-violet-700 text-sm font-semibold disabled:opacity-40">{busy ? '处理中…' : '确认归档（' + items.length + ' 条）'}</button>
            </div>
        </footer>{confirmDialog}{storyTaskDialog}
    </div>;
}
