import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, GitBranch } from '@phosphor-icons/react';
import type { Message, StoryTheaterEntry } from '../../../types';
import { DB } from '../../../utils/db';
import { storyTheaterThreadId } from '../../../utils/storyTheater';
import { forkStoryBranch, getStoryBranchFamily } from '../../../utils/storyTheaterBranches';
import { setStoryFloorDate, storyFloorDate } from '../../../utils/storyFloorDates';
import { listStoryVectorMemories, storyVectorTimelineItems } from '../../../utils/storyTheaterVectorMemory';
import type { MemoryNode } from '../../../utils/memoryPalace/types';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import { useStoryTaskGuard } from '../../../hooks/useStoryTaskGuard';
import { trackEvent } from '../../../utils/analytics';

interface Props {
    entry: StoryTheaterEntry;
    entries: StoryTheaterEntry[];
    initialFloorId?: number;
    onBack: () => void;
    onSwitch: (entry: StoryTheaterEntry) => Promise<void>;
    onFork: (entry: StoryTheaterEntry) => void;
}

function branchTree(family: StoryTheaterEntry[]) {
    const byId = new Map(family.map(item => [item.id, item]));
    const visited = new Set<string>();
    const rows: { entry: StoryTheaterEntry; depth: number; parent?: StoryTheaterEntry }[] = [];
    function visit(entry: StoryTheaterEntry, depth: number) {
        if (visited.has(entry.id)) return;
        visited.add(entry.id);
        rows.push({ entry, depth, parent: entry.branch ? byId.get(entry.branch.parentId) : undefined });
        for (const child of family) if (child.branch?.parentId === entry.id) visit(child, depth + 1);
    }
    for (const item of family) if (!item.branch || !byId.has(item.branch.parentId)) visit(item, 0);
    return rows;
}

export default function StoryTimelinePanel({ entry, entries, initialFloorId, onBack, onSwitch, onFork }: Props) {
    const { ensureStoryFree, storyTaskDialog } = useStoryTaskGuard();
    const [messages, setMessages] = useState<Message[] | null>(null);
    const [floorNumber, setFloorNumber] = useState('');
    const [floorDate, setFloorDate] = useState('');
    const [branchName, setBranchName] = useState('');
    const [branchDate, setBranchDate] = useState('');
    const [forkOpen, setForkOpen] = useState(initialFloorId !== undefined);
    const [error, setError] = useState('');
    const [working, setWorking] = useState(false);
    const [vectorNodes, setVectorNodes] = useState<Map<string, MemoryNode>>(() => new Map());
    const lock = useRef(false);
    const floorInput = useRef<HTMLInputElement>(null);
    const nameInput = useRef<HTMLInputElement>(null);
    const family = useMemo(() => branchTree(getStoryBranchFamily(entry, entries)), [entry, entries]);
    const selectedIndex = floorNumber === '' ? -1 : Number(floorNumber);
    const selected = messages?.[selectedIndex - 1];
    const floorValid = !!messages && Number.isInteger(selectedIndex) && selectedIndex >= 0 && selectedIndex <= messages.length;
    const hasVectorEvents = entry.archives.some(archive => archive.strategy === 'vector' && archive.memoryNodeIds?.length);
    useEffect(() => {
        if (!hasVectorEvents) return;
        let active = true;
        void listStoryVectorMemories(entry.id).then(nodes => {
            if (active) setVectorNodes(new Map(nodes.map(node => [node.id, node])));
        }).catch(() => { if (active) setError('未能读取当前分支的向量记忆，请返回后重试。'); });
        return () => { active = false; };
    }, [entry.id, hasVectorEvents]);
    useEffect(() => {
        let active = true;
        void DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true).then(all => {
            if (!active) return;
            const floors = all.filter(row => !row.groupId && row.metadata?.source === 'story_theater').sort((a, b) => a.id - b.id);
            const index = initialFloorId === undefined ? floors.length : floors.findIndex(row => row.id === initialFloorId) + 1;
            setMessages(floors);
            if (initialFloorId && index === 0) { setError('选择的楼层已变更，请重新选择分岔位置。'); return; }
            setFloorNumber(String(index));
            setFloorDate(index ? storyFloorDate(floors[index - 1]) : '');
        }).catch(() => { if (active) setError('未能读取本分支的楼层，请返回后重试。'); });
        return () => { active = false; };
    }, [entry.id, initialFloorId]);

    function chooseFloor(value: string) {
        setFloorNumber(value);
        const row = messages?.[Number(value) - 1];
        setFloorDate(row ? storyFloorDate(row) : '');
        setError('');
    }
    async function switchBranch(target: StoryTheaterEntry) {
        if (lock.current) return;
        lock.current = true;
        setWorking(true);
        setError('');
        try { await onSwitch(target); }
        catch (reason) { setError(reason instanceof Error ? reason.message : '切换分支失败，请重试。'); }
        finally { lock.current = false; setWorking(false); }
    }
    async function create() {
        if (lock.current || !floorValid || !branchName.trim()) return;
        setError('');
        lock.current = true;
        setWorking(true);
        try {
            const next = await forkStoryBranch({ entryId: entry.id, afterMessageId: selected?.id ?? null, name: branchName.trim(), storyDate: branchDate.trim() });
            trackEvent('创建剧情分支', { 结果: '成功' });
            onFork(next);
        } catch (reason) {
            trackEvent('创建剧情分支', { 结果: '失败' });
            setError(reason instanceof Error ? reason.message : '分支创建失败，请重试。');
        } finally { lock.current = false; setWorking(false); }
    }
    async function saveDate() {
        if (lock.current || !selected || !await ensureStoryFree(entry.id, '标注剧情时间') || lock.current) return;
        lock.current = true;
        setWorking(true);
        setError('');
        try {
            const saved = await setStoryFloorDate(entry.id, selected.id, floorDate);
            setMessages(previous => previous?.map(row => row.id === saved.id ? saved : row) ?? null);
            setFloorDate(storyFloorDate(saved));
            trackEvent('标注剧情时间', { 结果: '成功' });
        } catch (reason) {
            trackEvent('标注剧情时间', { 结果: '失败' });
            setError(reason instanceof Error ? reason.message : '日期保存失败，请重试。');
        }
        finally { lock.current = false; setWorking(false); }
    }
    useLocalBackHandler(() => { if (!lock.current) onBack(); return true; }, 55);
    const events = useMemo(() => {
        if (!messages) return [];
        const byId = new Map(messages.map((row, index) => [row.id, index + 1]));
        const rows = messages.filter(row => storyFloorDate(row)).map(row => ({
            key: 'floor-' + row.id, floor: byId.get(row.id)!, label: storyFloorDate(row), content: row.content,
        }));
        if (entry.branch?.storyDate) rows.push({
            key: 'fork', floor: messages.filter(row => row.metadata?.theaterInheritedFloor).length, label: entry.branch.storyDate, content: '分支起点',
        });
        for (const archive of entry.archives) {
            const floor = byId.get(archive.toMessageId);
            if (floor === undefined) continue;
            const events = archive.strategy === 'vector' && archive.memoryNodeIds
                ? storyVectorTimelineItems(archive, vectorNodes) : archive.reviewItems;
            if (events) {
                for (const item of events) rows.push({
                    key: archive.id + '-' + item.id, floor, label: item.storyDate || (archive.reviewedVector || archive.reviewItems ? '日期未定' : '向量记忆'), content: item.content,
                });
            } else rows.push({
                key: archive.id, floor, label: archive.strategy === 'summary' ? '事件盒' : '独立向量归档',
                content: archive.summary || ('已归档 ' + archive.messageCount + ' 层原文'),
            });
        }
        return rows.sort((a, b) => a.floor - b.floor);
    }, [messages, entry, vectorNodes]);
    const [visibleCount, setVisibleCount] = useState(24);
    return <div className="h-full min-h-0 flex flex-col bg-stone-100 text-slate-800">
        <header className="sully-side-bleed story-safe-header shrink-0 border-b border-slate-200">
            <div className="h-16 flex items-center gap-3 px-3">
                <button disabled={working} type="button" aria-label="返回剧情" onClick={onBack} className="h-11 w-11 grid place-items-center"><ArrowLeft size={20} /></button>
                <div className="min-w-0"><h2 className="text-base font-semibold">分支时间轴</h2><p className="text-xs truncate text-slate-500">{entry.title}</p></div>
            </div>
        </header>
        <main className="story-page-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-24">
          <fieldset disabled={working} className="min-w-0 mx-auto max-w-xl">
            <section className="py-5 border-b border-slate-200">
                <h3 className="mb-2 font-semibold">故事分支</h3>
                {family.some(item => item.entry.branch) && <p className="mb-2 text-xs leading-5 text-slate-500">要删除分支，请返回剧情列表，点对应分支的垃圾桶。其他线会保留。</p>}
                {family.map(({ entry: item, depth, parent }) => <button key={item.id} type="button" disabled={working || item.id === entry.id} aria-current={item.id === entry.id ? 'true' : undefined}
                    onClick={() => void switchBranch(item)} style={{ paddingLeft: Math.min(depth, 4) * 12 }}
                    className="flex min-h-12 w-full items-center gap-2 text-left">
                    <GitBranch className="shrink-0 text-violet-600" size={18} />
                    <span className="min-w-0 flex-1"><strong className="block text-sm break-words">{item.branch?.name || '主线'}</strong>
                        {item.branch && <span className="text-xs text-slate-500">从{parent ? parent.branch?.name || '主线' : '已删除的分支'} · {item.branch.forkFloor ? '第 ' + item.branch.forkFloor + ' 层后' : '开场前'}分出</span>}</span>
                    <span className="shrink-0 text-xs text-violet-700">{item.id === entry.id ? '当前' : '切换'}</span>
                </button>)}
            </section>
            <section className="py-5 border-b border-slate-200">
                <h3 className="font-semibold">{entry.branch?.name || '主线'}的剧情节点</h3>
                <p className="my-2 text-xs text-slate-500">按楼层排列，可标记倒叙、梦境或回到同一天。</p>
                {messages === null ? <p className="text-sm">正在读取楼层…</p> : <>
                    <div className="mt-3 flex items-center gap-2 text-sm"><label htmlFor="story-timeline-floor">选择楼层</label>
                        <input id="story-timeline-floor" ref={floorInput} type="number" min={0} max={messages.length} value={floorNumber} onChange={e => chooseFloor(e.target.value)} className="w-20 px-2 py-2 rounded-lg bg-white border border-slate-300 text-center" />
                        <span className="text-xs text-slate-500">/ {messages.length}</span>
                        <button type="button" onClick={() => chooseFloor('0')} className="ml-auto min-h-10 text-xs text-violet-700">开场前</button>
                        <button type="button" onClick={() => chooseFloor(String(messages.length))} className="min-h-10 text-xs text-violet-700">最新层</button>
                    </div>
                    {selected && <>
                        <details className="mt-2 text-xs"><summary className="py-2.5 cursor-pointer text-slate-600">查看第 {selectedIndex} 层原文</summary><p className="mt-2 whitespace-pre-wrap break-words leading-6">{selected.content}</p></details>
                        <div className="mt-3 flex items-end gap-2">
                            <label className="min-w-0 flex-1 text-xs text-slate-600">这一层的剧情日期
                                <input value={floorDate} onChange={e => setFloorDate(e.target.value)} placeholder="例如：重回冬至夜" className="mt-1 w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm" /></label>
                            <button type="button" disabled={working || floorDate.trim() === storyFloorDate(selected)} onClick={() => void saveDate()} className="min-h-10 px-2 text-xs font-semibold text-violet-700 disabled:opacity-40">保存日期</button>
                        </div>
                    </>}
                    {!forkOpen ? <button type="button" disabled={!floorValid} onClick={() => { setForkOpen(true); requestAnimationFrame(() => nameInput.current?.focus()); }} className="mt-4 min-h-11 px-4 rounded-lg bg-violet-700 text-white text-sm font-semibold disabled:opacity-40">从此处分支</button> :
                    <div className="mt-4 space-y-3 border-l-2 border-violet-300 pl-4">
                        <label className="block text-xs">新分支名称<input ref={nameInput} value={branchName} onChange={e => setBranchName(e.target.value)} placeholder="例如：梦境线" className="block mt-1 w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm" /></label>
                        <label className="block text-xs">分支起始日期（选填）<input value={branchDate} onChange={e => setBranchDate(e.target.value)} placeholder="例如：梦境第一天" className="block mt-1 w-full px-3 py-2 rounded-lg bg-white border border-slate-300 text-sm" /></label>
                        <p className="text-xs text-slate-500">{floorValid && selectedIndex > 0 ? '承接至第 ' + selectedIndex + ' 层，之后各自续写。' : '从开场前另写一条线。'}</p>
                        <div className="flex items-center gap-4"><button type="button" disabled={working || !floorValid || !branchName.trim()} onClick={() => void create()} className="min-h-11 px-4 rounded-lg bg-violet-700 text-sm font-semibold text-white disabled:opacity-40">创建并进入</button><button type="button" onClick={() => setForkOpen(false)} className="min-h-11 px-2 text-sm">收起</button></div>
                    </div>}
                </>}
                {error && <p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
            </section>
            <section className="py-5">
                {messages && !events.length && <p className="text-sm text-slate-500">标记楼层日期或归档记忆后，会显示在这里。</p>}
                <ol className="space-y-4">{events.slice(0, visibleCount).map(event => <li key={event.key} className="border-l-2 border-violet-300 pl-4">
                    <div className="flex items-start justify-between gap-3"><strong className="text-sm break-words">{event.label}</strong>
                        <button type="button" className="shrink-0 min-h-8 text-xs text-violet-700" onClick={() => { chooseFloor(String(event.floor)); floorInput.current?.focus(); }}>{event.floor ? '第 ' + event.floor + ' 层' : '开场前'}</button></div>
                    <p className="whitespace-pre-wrap break-words text-sm leading-6">{event.content}</p>
                </li>)}</ol>
                {visibleCount < events.length && <button type="button" className="mt-3 min-h-11 text-sm text-violet-700" onClick={() => setVisibleCount(count => count + 24)}>显示更多节点</button>}
            </section>
          </fieldset>
        </main>
        {storyTaskDialog}
    </div>;
}
