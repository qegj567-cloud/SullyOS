import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Plus, Trash } from '@phosphor-icons/react';
import type { Message, StoryTheaterEntry, StoryWorldFact } from '../../../types';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import { useConfirmDialog } from '../../../hooks/useConfirmDialog';
import SearchField from '../../os/SearchField';
import { trackEvent } from '../../../utils/analytics';
import { storyMemorySettings } from '../../../utils/storyMemorySettings';
import { factId, inspectStoryWorld, singleWorldKey, worldEdits, WORLD_KEY_HINTS, WORLD_TOPICS } from '../../../utils/storyWorld';
import { saveStoryWorld } from '../../../utils/storyWorldStorage';

interface Props {
    entry: StoryTheaterEntry;
    history: Message[];
    onClose: () => void;
    onSaved: (entry: StoryTheaterEntry) => void;
}

// Only on a failed save, find the first rejected prefix using the storage validator.
// This keeps names, directional relationships and duplicate detection in sync.
function firstInvalidIndex(facts: StoryWorldFact[]): number {
    let start = 0, end = facts.length;
    while (start < end) {
        const mid = Math.floor((start + end) / 2);
        try {
            worldEdits([], facts.slice(0, mid + 1));
            start = mid + 1;
        } catch {
            end = mid;
        }
    }
    return start;
}

function FloorSource({ message }: { message: Message }) {
    const [open, setOpen] = useState(false);
    return <details onToggle={event => setOpen(event.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 text-violet-700 active:opacity-70">这一层原文</summary>
        {open && <p className="max-h-56 overflow-y-auto overscroll-contain whitespace-pre-wrap break-words text-sm leading-6">{message.content}</p>}
    </details>;
}

export default function StoryWorldPanel({ entry, history, onClose, onSaved }: Props) {
    const [{ facts: original, changes }] = useState(() => inspectStoryWorld(entry, history));
    const [draft, setDraft] = useState(() => original.map((fact, id) => ({ id, fact })));
    const nextId = useRef(original.length);
    const [query, setQuery] = useState('');
    const search = query.trim().toLowerCase();
    // Keep a matching row in the results while editing the text that matched.
    const [editing, setEditing] = useState<number>();
    const visible = draft.filter(({ id, fact: row }) => id === editing || !search ||
        [row.key, row.value, WORLD_TOPICS.find(t => t.id === row.topic)?.label].join(' ').toLowerCase().includes(search));
    const [error, setError] = useState('');
    const [target, setTarget] = useState<{ id: number; field: 'key' | 'value' }>();
    const targetRow = useRef<HTMLDivElement>(null);
    const [busy, setBusy] = useState(false);
    useLayoutEffect(() => {
        if (!target || busy) return;
        const input = targetRow.current?.querySelector<HTMLElement>(target.field === 'key' ? 'input[type="text"]' : 'textarea');
        input?.focus({ preventScroll: true });
        input?.scrollIntoView?.({ block: 'center' });
    }, [target, busy]);
    const lock = useRef(false);
    const { requestConfirm, confirmDialog } = useConfirmDialog();
    const settings = storyMemorySettings(entry.storyMemory);
    const needsCheck = history.at(-1)?.metadata?.theaterWorldIncomplete === true;
    const dirty = draft.length !== original.length || draft.some(({ fact }, i) => fact !== original[i]);
    async function back() {
        if (lock.current) return;
        if (!dirty || await requestConfirm({ title: '放弃未保存的修改？', message: '已保存的状态和剧情原文都会保留。', confirmText: '放弃修改', variant: 'warning' })) onClose();
    }
    useLocalBackHandler(() => { void back(); return true; }, 55);
    function add(topic: StoryWorldFact['topic']) {
        const id = nextId.current++;
        const key = singleWorldKey(topic);
        setDraft(rows => [...rows, { id, fact: { topic, key, value: '' } }]);
        setError('');
        setTarget({ id, field: key ? 'value' : 'key' });
    }
    function edit(id: number, change: Partial<StoryWorldFact>) {
        setError('');
        setEditing(id);
        setDraft(rows => rows.map(old => old.id === id ? { id, fact: { ...old.fact, ...change } } : old));
    }
    async function remove(row: StoryWorldFact) {
        if ((row.value || '').trim() && !await requestConfirm({
            title: '移除这条现状？', message: '保存后这条现状不再参与续写。旧事件和原文仍会保留。', confirmText: '移除', variant: 'warning',
        })) return;
        setError('');
        if (draft.length === 1) setQuery('');
        setDraft(rows => rows.filter(old => old.fact !== row));
    }
    async function save() {
        if (lock.current) return;
        lock.current = true;
        setBusy(true);
        const facts = draft.map(row => row.fact);
        try {
            const saved = await saveStoryWorld(entry, history, facts);
            trackEvent('保存剧情世界状态', { 结果: '成功' });
            onSaved(saved);
        } catch (reason) {
            trackEvent('保存剧情世界状态', { 结果: '失败' });
            const invalid = draft[firstInvalidIndex(facts)];
            if (invalid) {
                const { topic, key, value } = invalid.fact;
                setQuery('');
                setEditing(undefined);
                setTarget({ id: invalid.id, field: singleWorldKey(topic) || (key.trim() && !value?.trim()) ? 'value' : 'key' });
            } else {
                setTarget(undefined);
            }
            setError(reason instanceof Error ? reason.message : '未能保存，请重试。');
        } finally { lock.current = false; setBusy(false); }
    }
    return <div className="story-world flex h-full min-h-0 flex-col bg-stone-100 text-slate-800">
        <header className="story-safe-header shrink-0 border-b border-slate-200">
            <div className="flex min-h-16 items-center gap-2 px-3 py-2">
                <button type="button" disabled={busy} aria-label="返回剧情" onClick={() => void back()} className="grid h-11 w-11 shrink-0 place-items-center"><ArrowLeft size={20} /></button>
                <div className="min-w-0 flex-1"><h2 className="font-semibold">世界状态</h2>
                    <p className="truncate text-xs leading-5 text-slate-500">{entry.branch?.name || entry.title} · {history.length ? '第 ' + history.length + ' 层后' : '开场前'}</p>
                </div>
                <button type="button" disabled={busy || (!needsCheck && !dirty)} onClick={() => void save()}
                    className="min-h-11 shrink-0 rounded-full bg-[var(--story-accent-ink)] px-4 text-sm font-semibold text-[color:var(--story-on-accent)] disabled:opacity-40">
                    {busy ? '保存中' : needsCheck ? '核对并保存' : '保存'}
                </button>
            </div>
            {error && !target && <p role="alert" className="break-words px-5 pb-3 text-sm text-rose-700">{error}</p>}
        </header>
        <main className="story-page-scroll min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
            <div className="mx-auto max-w-xl pb-16">
                {needsCheck && <p className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-800">最近一层的状态更新不完整，请核对有变化的条目。正文已保留。</p>}
                <p className="py-4 text-sm leading-6 text-slate-600">{settings.world === false
                    ? '动态世界状态已停用，可在剧情设置里重新开启。'
                    : !draft.length ? '还没有现状。点下方「添加」记录当前设定，也可以等剧情推进时自动更新。'
                    : '修改从当前层生效。固定后模型不能覆盖这条设定，取消固定后从下次变化起更新。同名人物可加身份区分。'}</p>
                {!!draft.length && <label className="mb-4 block">
                    <span className="mb-1.5 flex justify-between gap-2 text-xs text-slate-500">
                        <span>查找世界状态</span>
                        <span>{search ? '匹配 ' + visible.length + ' / ' : '共 '}{draft.length} 条</span>
                    </span>
                    <SearchField aria-label="查找世界状态" disabled={busy} value={query} onChange={next => { setEditing(undefined); setQuery(next); }}
                        inputClassName="min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base" placeholder="搜人物、物品、现状或分类" />
                </label>}
                {search && !visible.length && <div className="py-5 text-center text-sm">
                    <p role="status" className="text-slate-600">没有匹配的现状</p>
                    <button type="button" disabled={busy} onClick={() => { setQuery(''); setEditing(undefined); }}
                        className="mt-2 min-h-11 px-3 font-semibold text-violet-700">清空搜索，查看全部</button>
                </div>}
                <fieldset disabled={busy} className="min-w-0">
                    {WORLD_TOPICS.map(({ id, label, hint }) => {
                        const rows = visible.filter(row => row.fact.topic === id);
                        if (search && !rows.length) return null;
                        const key = singleWorldKey(id);
                        return <section key={id} className="border-t border-slate-200 py-3">
                            <div className="flex min-h-11 items-center justify-between gap-2">
                                <h3 className="min-w-0 font-semibold">{label}
                                    <span className="ml-2 text-xs font-normal text-slate-500">{!settings.record.includes(id) && '不自动记录 '}{!settings.recall.includes(id) && '不召回'}</span>
                                </h3>
                                {!search && (!key || !rows.length) && <button type="button" aria-label={'添加' + label}
                                    onClick={() => add(id)} className="inline-flex min-h-11 shrink-0 items-center gap-1 px-2 text-sm font-semibold text-violet-700">
                                    <Plus size={16} aria-hidden="true" />添加
                                </button>}
                            </div>
                            <p className="text-xs leading-5 text-slate-500">{hint}</p>
                            {rows.map(({ id: rowId, fact: row }, index) => {
                                const log = changes.get(factId(row));
                                const selected = target?.id === rowId;
                                const invalid = selected && error ? target?.field : undefined;
                                return <div key={rowId} ref={selected ? targetRow : undefined}
                                    className="mt-3 rounded-xl border border-slate-200 bg-white px-3 pb-1 pt-1">
                                    <div className="flex items-center gap-2">
                                        {key ? <strong className="flex-1 text-sm text-violet-700">{key}</strong> :
                                            <label className="flex min-w-0 flex-1 items-center gap-2">
                                                <span className="shrink-0 text-xs text-slate-500">对象</span>
                                                <input type="text" aria-label={label + '对象 ' + (index + 1)} maxLength={60} value={row.key} placeholder={WORLD_KEY_HINTS[id]}
                                                    aria-invalid={invalid === 'key'} aria-describedby={invalid === 'key' ? 'story-world-error' : undefined}
                                                    className="h-11 min-w-0 flex-1 rounded-lg bg-transparent px-1 text-base font-semibold" onChange={event => edit(rowId, { key: event.target.value })} />
                                            </label>}
                                        <button type="button" aria-label={'移除' + label + ' ' + (index + 1)} className="grid h-11 w-11 shrink-0 place-items-center text-slate-500"
                                            onClick={() => void remove(row)}><Trash size={17} /></button>
                                    </div>
                                    {invalid && <p role="alert" id="story-world-error" className="break-words py-2 text-sm leading-5 text-rose-700">{error}</p>}
                                    <label className="block border-t border-slate-100 pt-2">
                                        <span className="block text-xs text-slate-500">现状</span>
                                        <textarea aria-label={label + '现状 ' + (index + 1)} rows={2} maxLength={400} placeholder="写下目前的情况"
                                            aria-invalid={invalid === 'value'} aria-describedby={invalid === 'value' ? 'story-world-error' : undefined}
                                            className="mt-1 block w-full resize-y rounded-lg bg-transparent text-base leading-6 text-slate-700"
                                            value={row.value || ''} onChange={event => edit(rowId, { value: event.target.value })} />
                                    </label>
                                    <label className="mt-2 flex min-h-11 items-center gap-2 text-sm text-violet-700">
                                        <input type="checkbox" className="h-5 w-5 accent-violet-600" checked={!!row.fixed}
                                            onChange={event => edit(rowId, { fixed: event.target.checked ? true : undefined })} />
                                        固定这条设定
                                    </label>
                                    {log && <details className="border-t border-slate-100 text-sm leading-5 text-slate-600">
                                        <summary className="min-h-11 cursor-pointer py-3">查看变化与原文 · {log.length} 次</summary>
                                        {log.slice().reverse().map(({ floor, fact, manual, blocked }, i) => {
                                            const message = history[floor - 1];
                                            return <div key={i} className="mb-3 break-words">
                                                <strong className="text-xs">{floor ? '第 ' + floor + ' 层' : '开场前'} · {manual ? '手动' : '剧情'}{blocked && ' · 固定中，未采用'}</strong>
                                                <p className="mt-1 leading-6">{fact.value || '已移除'}</p>
                                                {message && <FloorSource message={message} />}
                                            </div>;
                                        })}
                                    </details>}
                                </div>;
                            })}
                        </section>;
                    })}
                </fieldset>
            </div>
        </main>{confirmDialog}
    </div>;
}
