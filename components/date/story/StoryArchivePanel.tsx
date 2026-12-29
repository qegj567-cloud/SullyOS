import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowClockwise, ArrowLeft, DownloadSimple, SpinnerGap } from '@phosphor-icons/react';
import type { StoryTheaterArchive, StoryTheaterEntry, StoryTheaterMask } from '../../../types';
import { useOS } from '../../../context/OSContext';
import { creationNoteText, saveStoryCreationNotes, storySources } from '../../../utils/storyTheaterMemoryConversion';
import { storyReceipt, storyArchiveRecipientIds } from '../../../utils/storySummaryBoxes';
import { trackStoryConversionOpen } from '../../../utils/storyTheaterUsage';
import StoryRoleMemoryPanel, { resumeStoryMemoryBatch, type StoryMemoryBatch } from './StoryRoleMemoryPanel';
import { listStoryVectorMemories } from '../../../utils/storyTheaterVectorMemory';
import type { MemoryNode } from '../../../utils/memoryPalace/types';
import { shareOrDownloadBlob } from '../../../utils/shareExport';
import { StoryAppearanceButton } from './StoryTheaterTheme';
import {
    buildRegenerateStoryArchivesConfirmMessage, buildUnpackStoryArchiveConfirmMessage, canRegenerateStoryArchive, getLatestUnpackableStoryArchive,
    regenerateStoryArchiveSummary, regenerateStoryVectorArchive, resolveStoryVectorApis, unpackLatestStoryArchive,
} from '../../../utils/storyTheaterArchive';
import { trackEvent } from '../../../utils/analytics';
import { isProviderConsentDeclined } from '../../../utils/providerConsent';
import { useConfirmDialog } from '../../../hooks/useConfirmDialog';
import { useGeneration } from '../../../hooks/useGeneration';
import GenerationStatus from '../../os/GenerationStatus';
import { useStoryTaskGuard } from '../../../hooks/useStoryTaskGuard';
import { runStoryTask } from '../../../utils/storyTasks';
import SearchField from '../../os/SearchField';
import { DB } from '../../../utils/db';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';

interface Props {
    entry: StoryTheaterEntry;
    /** 用户在本剧情中的身份名 */
    userName: string;
    masks?: StoryTheaterMask[];
    onBack: () => void;
    onUpdated: (entry: StoryTheaterEntry) => void;
}
export default function StoryArchivePanel({ entry, userName, masks = [], onBack, onUpdated }: Props) {
    const { characters, apiConfig, memoryPalaceConfig, remoteVectorConfig, addToast } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const { ensureStoryFree, storyTaskDialog } = useStoryTaskGuard();
    const actors = characters.filter(char => entry.characterIds.includes(char.id));
    const [charId, setCharId] = useState('');
    const [selected, setSelected] = useState<string[]>([]);
    const [notes, setNotes] = useState<Record<string, string>>({});
    const [page, setPage] = useState<'list' | 'notes' | 'conversion'>('list');
    const [resume, setResume] = useState<StoryMemoryBatch>();
    const writing = page === 'notes';
    const [search, setSearch] = useState('');
    const [vectors, setVectors] = useState<MemoryNode[]>([]);
    const generation = useGeneration(`story-archive:${entry.id}`, { onSettled: () => {
        // 任务可能由上次打开的页面发起；多批重新总结中途停止或失败时，前面完成的也已保存。一律从存档刷新。
        void DB.getStoryTheaters().then(rows => {
            const saved = rows.find(row => row.id === entry.id);
            if (saved) onUpdated(saved);
        }).catch(error => console.warn('[StoryTheater] 剧情档案刷新失败', error));
    } });
    const [retryIds, setRetryIds] = useState<string[]>([]);
    const [unpacking, setBusy] = useState(false), [status, setStatus] = useState(''), [error, setError] = useState('');
    const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
    const [unpackingId, setUnpackingId] = useState<string | null>(null);
    const busy = unpacking || generation.running;
    const running = useRef(false);
    const hasVectors = entry.archives.some(row => row.strategy === 'vector');
    useEffect(() => {
        if (!hasVectors) return;
        let current = true;
        void listStoryVectorMemories(entry.id).then(rows => { if (current) setVectors(rows); })
            .catch(() => { if (current) setError('暂时读不到本分支的向量档案，请重新打开。'); });
        return () => { current = false; };
    }, [entry.id, entry.archives, hasVectors]);
    const boxes = useMemo(() => storySources(entry, vectors), [entry, vectors]);
    const latestUnpackable = useMemo(() => getLatestUnpackableStoryArchive(entry), [entry]);
    const char = actors.find(c => c.id === charId && c.memoryPalaceEnabled);
    const visible = boxes.filter(row => (row.label + ' ' + (row.summary || '')).toLowerCase().includes(search.trim().toLowerCase()));
    const picked = boxes.filter(row => selected.includes(row.id));
    const chosen = picked.filter(row => row.summary?.trim());
    const rewritable = entry.archives.filter(archive => canRegenerateStoryArchive(archive) && selected.includes(archive.id));
    // 内容为空的批次仍可勾选来重新总结
    const selectable = (row: typeof boxes[number]) => !!row.summary?.trim() || !row.reviewItemId;
    const eligible = chosen.filter(row => !storyReceipt(row, charId, 'creationNote'));
    const drafts = eligible.map(source => ({ source, note: notes[source.id] || '' }));
    const toggle = (id: string) => setSelected(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
    const openConversion = () => {
        const previous = resumeStoryMemoryBatch(entry.id, actors.map(actor => actor.id), boxes, selected);
        if (previous) setSelected(Object.keys(previous.dates));
        setResume(previous);
        generation.dismiss();
        setRetryIds([]);
        setError('');
        setStatus('');
        setPage('conversion');
        trackStoryConversionOpen();
    };
    const unpack=async(id:string)=>{
        if(running.current||generation.running)return;
        const target=boxes.find(b=>b.id===id);
        if(!target)return;
        const batch=entry.archives.find(archive=>archive.id===target.batchId);
        if(!batch)return;
        const kind=target.strategy==='vector'?'独立向量':'事件盒';
        const ok=await requestConfirm({
            title:target.reviewItemId?'拆开这一批事件盒？':`拆开${target.label}？`,
            message:buildUnpackStoryArchiveConfirmMessage(entry,batch,actors),
            confirmText:'拆开还原',
            variant:'warning',
        });
        if(!ok||!await ensureStoryFree(entry.id,'拆开归档')||running.current)return;
        running.current=true;setBusy(true);setUnpackingId(id);setError('');setStatus('正在拆开归档并还原正文…');
        try{
            const result=await unpackLatestStoryArchive(entry.id,target.batchId);
            onUpdated(result.entry);
            setSelected(current=>current.filter(x=>!boxes.some(box=>box.id===x&&box.batchId===target.batchId)));
            setStatus(`${target.reviewItemId?'这一批事件盒':target.label}已拆开，${result.restoredCount} 层原文已恢复为普通正文。`);
            trackEvent('拆开剧情事件盒',{入口:'事件盒页',类型:kind,结果:'成功'});
            addToast('归档已拆开，原文已恢复为普通楼层','success');
        }catch(e:any){
            trackEvent('拆开剧情事件盒',{入口:'事件盒页',类型:kind,结果:'失败'});
            setError(e?.message||'拆开归档失败，原数据已保留');
            setStatus('');
        }finally{running.current=false;setBusy(false);setUnpackingId(null);}
    };
    /** 逐批重新总结，每批成功就保存；中途失败或停止时，已完成的保留，其余不变。 */
    const regenerate=async(ids:string[], confirmed=false)=>{
        if(running.current||generation.running)return;
        const targets=entry.archives.filter(archive=>ids.includes(archive.id)&&canRegenerateStoryArchive(archive));
        if(!targets.length)return;
        const labelOf=(id:string)=>boxes.find(box=>box.batchId===id)?.label||'归档';
        const replacing=targets.some(archive=>archive.strategy==='vector'||archive.summary?.trim());
        if(replacing&&!confirmed){
            const ok=await requestConfirm({
                title:targets.length>1?`重新总结选中的 ${targets.length} 批？`:`重新总结${labelOf(targets[0].id)}？`,
                message:buildRegenerateStoryArchivesConfirmMessage(targets),
                confirmText:'重新总结',
                variant:'warning',
            });
            if(!ok||running.current)return;
        }
        if(!await ensureStoryFree(entry.id,'重新总结'))return;
        const kind=(archive:StoryTheaterArchive)=>archive.strategy==='vector'?'独立向量':'事件盒';
        setRetryIds(targets.map(archive=>archive.id)); setError(''); setStatus('');
        let completed=0;
        // 停止时正在保存的那一批会写完，所以每批完成后和整轮结束时都要核对一次
        const reportPartial=()=>{if(completed)setStatus(`已重新总结 ${completed} 批${completed<targets.length?'，其余未变更':''}。`);};
        const done=await generation.run('正在从原文重新总结',gen=>runStoryTask(entry.id,{kind:'regenerate',label:'重新总结归档',signal:gen.signal,stop:generation.stop},async()=>{
            for(const [index,archive] of targets.entries()){
                gen.signal.throwIfAborted();
                if(targets.length>1)gen.progress(`正在重新总结（${index+1} / ${targets.length}）`);
                setRegeneratingId(archive.id);
                try{
                    const updated=archive.strategy==='vector'
                        ?await regenerateStoryVectorArchive(entry.id,archive.id,{...resolveStoryVectorApis(memoryPalaceConfig,apiConfig),userName},gen.signal)
                        :await regenerateStoryArchiveSummary(entry.id,archive.id,apiConfig,gen.signal);
                    trackEvent('重新总结剧情归档',{类型:kind(archive),结果:'成功'});
                    onUpdated(updated);
                }catch(error){
                    if(!gen.signal.aborted&&!isProviderConsentDeclined(error))trackEvent('重新总结剧情归档',{类型:kind(archive),结果:'失败'});
                    throw error;
                }
                setSelected(current=>current.filter(id=>id!==archive.id));
                setRetryIds(current=>current.filter(id=>id!==archive.id));
                completed++;
                if(gen.signal.aborted)reportPartial();
            }
            return true;
        }));
        setRegeneratingId(null);
        if(!done){reportPartial();return;}
        setStatus(targets.length>1?`${targets.length} 批归档已重新总结，续写将使用新内容。`:`${labelOf(targets[0].id)}已重新总结，续写将使用新内容。`);
        addToast('归档已重新总结','success');
    };

    const save = async () => {
        if (running.current || busy || !char || !drafts.length || drafts.some(d => !d.note.trim())) return;
        const ok = await requestConfirm({
            title: '保存到' + char.name + '的记忆宫殿？',
            message: '仅保存预览里的 ' + drafts.length + ' 条创作纪念，按实际保存时间记。之后普通聊天可能召回这些摘记。修改、删除剧情都不会撤回纪念。',
            confirmText: '确认保存纪念', variant: 'warning',
        });
        if (!ok || running.current) return;
        setRetryIds([]); setError(''); setStatus('');
        const updated = await generation.run('正在保存创作纪念', async gen => {
            try {
                const result = await saveStoryCreationNotes(entry, char, drafts, memoryPalaceConfig.embedding, remoteVectorConfig, gen.signal);
                trackEvent('保存剧情创作纪念', { 结果: '成功' });
                return result;
            } catch (error) {
                if (!gen.signal.aborted) trackEvent('保存剧情创作纪念', { 结果: '失败' });
                throw error;
            }
        });
        if (!updated) return;
        onUpdated(updated);
        setPage('list'); setSelected([]); setCharId(''); setNotes({});
        setStatus('已保存 ' + drafts.length + ' 条创作纪念。剧情仍然独立。');
    };
    const exportSelected = async () => {
        if (!chosen.length) return;
        try {
            const content = ['剧情档案 · ' + entry.title, ...chosen.map(row => '\n===== ' + row.label + ' · ' + row.messageCount + ' 层原文 =====\n' + row.summary)].join('\n');
            const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
            const outcome = await shareOrDownloadBlob({ blob, fileName: entry.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) + '-剧情档案.txt',
                nativeChunked: true, shareTitle: '剧情档案' });
            setStatus(outcome === 'cancelled' ? '已取消导出' : outcome === 'shared' ? '已分享档案' : '已导出档案');
        } catch (e) { setError(e instanceof Error ? e.message : '导出失败，请重试'); }
    };
    const back = async () => {
        if (unpacking) return;
        if (page !== 'list') { setPage('list'); setError(''); generation.dismiss(); }
        else if (!Object.values(notes).some(note => note.trim()) || await requestConfirm({
            title: '放弃未保存的摘记？', message: '退出档案后将丢弃这次填写的创作纪念，原剧情保留。', confirmText: '放弃摘记', variant: 'warning',
        })) onBack();
    };
    useLocalBackHandler(() => { void back(); return true; }, 55);
    if (page === 'conversion') return <StoryRoleMemoryPanel
        key={entry.id} entry={entry} masks={masks} sources={boxes} selected={selected} resume={resume} onSelect={setSelected}
        generation={generation} onBack={() => void back()} onUpdated={onUpdated}
    />;
    return <div className="flex h-full w-full flex-col bg-stone-100 text-slate-800">
        <header className="sully-side-bleed story-safe-header shrink-0 border-b border-slate-200">
            <div className="flex h-16 short:h-11 items-center gap-3 px-4">
                <button disabled={unpacking} onClick={back} aria-label={writing ? '返回档案' : '返回剧情'} className="grid h-11 w-11 place-items-center"><ArrowLeft size={20} /></button>
                <div className="min-w-0 flex-1">
                    <h1 className="font-semibold">{writing ? '创作纪念' : '剧情档案'}</h1>
                    <p className="truncate text-xs text-slate-500">{entry.title} · {entry.branch?.name || '主线'}</p>
                </div>
                <StoryAppearanceButton />
            </div>
            <GenerationStatus generation={generation} layout="inline" className="mx-5 mb-2"
                onRetry={writing ? () => void save() : retryIds.length ? () => void regenerate(retryIds, true) : undefined} />
            {error && <p role="alert" className="px-5 pb-3 text-xs text-rose-700">{error}</p>}
            {status && <p role="status" className="flex gap-2 px-5 pb-3 text-xs text-violet-700">{busy && <SpinnerGap className="animate-spin" />}{status}</p>}
        </header>
        <main key={writing ? 'notes' : 'list'} className="story-page-scroll flex-1 overflow-y-auto px-5 py-5">
            <div className="mx-auto max-w-xl space-y-4 text-xs leading-5">
                {writing ? <>
                    <p>按保存时的真实时间记在角色的记忆宫殿。只写你希望日常聊天能提到的作品摘记，剧情原文、虚构日期和世界状态不会自动转入。</p>
                    <select aria-label="接收纪念的角色" value={charId} disabled={busy} onChange={e => setCharId(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm">
                        <option value="">选择接收纪念的角色</option>
                        {actors.map(actor => <option key={actor.id} disabled={!actor.memoryPalaceEnabled} value={actor.id}>
                            {actor.name}{!actor.memoryPalaceEnabled && '（未开启记忆宫殿）'}
                        </option>)}
                    </select>
                    {char && chosen.length > eligible.length && <p>此角色已保存过其中 {chosen.length - eligible.length} 份，已跳过。</p>}
                    {char && drafts.map(draft => <section key={draft.source.id} className="space-y-2 rounded-xl bg-white p-4">
                        <details><summary className="cursor-pointer text-violet-700">{draft.source.label} · 对照原档</summary>
                            <p className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words">{draft.source.summary}</p>
                        </details>
                        <textarea aria-label={draft.source.label + ' 摘记'} disabled={busy} rows={3} maxLength={400} value={draft.note}
                            placeholder="写下想留下的创作片段，例如“我们为渡口的重逢写了两个结局”。"
                            onChange={e => setNotes(old => ({ ...old, [draft.source.id]: e.target.value }))}
                            className="block w-full rounded-lg border border-slate-200 p-3 text-sm" />
                        <p className="text-slate-500">将写入的内容</p>
                        <p className="whitespace-pre-wrap break-words">{creationNoteText(entry, draft)}</p>
                    </section>)}
                </> : <>
                    <p>只看这一条剧情线的档案。续写会用到这里的前情，普通聊天不会直接读取。</p>
                    {!boxes.length ? <p>还没有档案。自动归档或手动总结后，可以在这里查找。</p> : <>
                        <SearchField aria-label="搜索剧情档案" placeholder="搜人物、线索、剧情日期" value={search}
                            onChange={setSearch} inputClassName="rounded-xl border border-slate-200 bg-white p-3 text-sm" />
                        <div className="flex items-center justify-between">
                            <span>找到 {visible.length} 份 · 已选 {picked.length} 份</span>
                            <button disabled={busy} onClick={() => setSelected(selected.length ? [] : visible.filter(selectable).map(b => b.id))}
                                className="min-h-10 text-violet-700">{selected.length ? '取消全选' : '全选'}</button>
                        </div>
                        {visible.map(box => {
                            // 校对拆成的多条共用一段原文，只在最后一条上给出操作
                            const unpackable = latestUnpackable?.id === box.batchId && box === boxes.at(-1);
                            const recipients = storyArchiveRecipientIds(box);
                            return <section key={box.id} className="space-y-2 border-t border-slate-200 pt-3">
                                <label className="flex min-h-10 items-center gap-2">
                                    <input type="checkbox" className="h-5 w-5 accent-violet-700" disabled={busy || !selectable(box)}
                                        aria-label={'选择' + box.label} checked={selected.includes(box.id)} onChange={() => toggle(box.id)} />
                                    <strong className="text-sm">{box.label}</strong><span>{box.messageCount} 层原文</span>
                                </label>
                                {box.summary ? <details className="ml-7"><summary className="cursor-pointer break-words text-violet-700">{box.summary.slice(0, 56)}{box.summary.length > 56 && '…'}</summary>
                                    <p className="whitespace-pre-wrap break-words py-2">{box.summary}</p></details> :
                                    <p>{box.strategy === 'vector' ? '该批没有可显示的条目，可从原文重新总结。' : '暂无摘要，可从原文重新总结。'}</p>}
                                {recipients.map(id => {
                                    const name = actors.find(actor => actor.id === id)?.name || '原角色';
                                    const memory = storyReceipt(box, id, 'memory');
                                    const note = storyReceipt(box, id, 'creationNote');
                                    return <div key={id} className="ml-7 text-slate-600">
                                        {memory && <p>{name} · {memory.asRealPast ? '真实往事' : '剧情经历'} · {memory.date} · {memory.memoryIds.length} 条记忆{memory.skipped > 0 && ' · 去重跳过 ' + memory.skipped + ' 条'}</p>}
                                        {note && <p>{name} · 已存创作纪念 · {note.date}</p>}
                                    </div>;
                                })}
                                <div className="ml-7 flex flex-wrap gap-2">
                                    {!box.reviewItemId && <button disabled={busy} onClick={() => void regenerate([box.id])}
                                        aria-label={'重新总结' + box.label} className="inline-flex min-h-11 items-center gap-2 text-violet-700">
                                        <ArrowClockwise size={15} />{regeneratingId === box.id ? '正在重新总结…' : '重新总结'}
                                    </button>}
                                    {unpackable && <button disabled={busy} onClick={() => void unpack(box.id)}
                                        aria-label={box.reviewItemId ? '拆开本批事件盒' : '拆开' + box.label} className="inline-flex min-h-11 items-center gap-2">
                                        <Archive size={15} />{unpackingId === box.id ? '正在拆开…' : box.reviewItemId ? '拆开本批事件盒' : box.strategy === 'vector' ? '拆开该批归档' : '拆开事件盒'}
                                    </button>}
                                </div>
                            </section>;
                        })}
                    </>}
                </>}
            </div>
        </main>
        {!!boxes.length && <footer className="sully-side-bleed story-safe-footer flex shrink-0 gap-2 border-t border-slate-200 px-3 pt-3 text-xs">
            {writing ? <button disabled={busy || !char || !drafts.length || drafts.some(d => !d.note.trim())} onClick={() => void save()}
                className="min-h-11 flex-1 rounded-xl bg-violet-700 text-white disabled:opacity-30">核对并保存 {drafts.length} 条纪念</button> : <>
                <button disabled={busy || !chosen.length} onClick={() => void exportSelected()} className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 text-violet-700 disabled:opacity-30">
                    <DownloadSimple size={17} />导出选中</button>
                <button disabled={busy || !rewritable.length} onClick={() => void regenerate(rewritable.map(archive => archive.id))}
                    className="min-h-11 flex-1 rounded-xl border border-slate-300 disabled:opacity-30">重新总结</button>
                {!entry.writesToCharacterMemory && <>
                    <button disabled={busy || !chosen.length}
                        onClick={() => { generation.dismiss(); setPage('notes'); setError(''); setStatus(''); trackEvent('预览剧情创作纪念'); }}
                        className="min-h-11 flex-1 rounded-xl border border-slate-300 disabled:opacity-30">写创作纪念</button>
                    <button disabled={busy || !boxes.some(box => box.summary?.trim())}
                        onClick={openConversion}
                        className="min-h-11 flex-1 rounded-xl bg-violet-700 px-1 font-semibold text-white disabled:opacity-30">转为角色记忆</button>
                </>}
            </>}
        </footer>}
        {confirmDialog}
        {storyTaskDialog}
    </div>;
}
