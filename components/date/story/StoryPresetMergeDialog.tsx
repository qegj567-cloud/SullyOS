import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import type { StoryTheaterPreset } from '../../../types';
import { useLocalBackHandler } from '../../../hooks/useLocalBackHandler';
import { trackEvent } from '../../../utils/analytics';
import { BUILTIN_NIGHT_SCREENING_PRESET } from '../../../utils/storyTheater';
import { planStoryPresetMerge } from '../../../utils/storyPresetMerge';

interface Props {
    source: StoryTheaterPreset;
    presets: StoryTheaterPreset[];
    onSave: (copy: StoryTheaterPreset) => Promise<void>;
    onClose: () => void;
}

const currentName = BUILTIN_NIGHT_SCREENING_PRESET.name;
const roles = { system: '规则', user: '你', assistant: '正文' };

export default function StoryPresetMergeDialog({ source, presets, onSave, onClose }: Props) {
    const dialog = useRef<HTMLDialogElement>(null);
    const plan = useMemo(() => planStoryPresetMerge(source), [source]);
    const [name, setName] = useState(() => {
        const names = new Set(presets.map(p => p.name));
        const stem = `${currentName} · 合并版`;
        let value = stem;
        for (let n = 2; names.has(value); n++) value = `${stem} ${n}`;
        return value;
    });
    const [keep, setKeep] = useState(new Set<string>());
    const [useSwitches, setUseSwitches] = useState(false);
    const [useGeneration, setUseGeneration] = useState(false);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);
    const cancel = () => {
        if (saving) return;
        trackEvent('合并剧情预设', { 结果: '取消' });
        onClose();
    };
    useLocalBackHandler(() => { cancel(); return true; }, 120);

    const save = async () => {
        if (saving || !name.trim()) return;
        setSaving(true);
        setFailed(false);
        try {
            await onSave(plan.merge({ name, keep, useSwitches, useGeneration }));
            trackEvent('合并剧情预设', { 结果: '成功' });
        } catch (error) {
            console.error('[剧情] 合并副本写入 story_theater_presets 失败', error);
            trackEvent('合并剧情预设', { 结果: '失败', 原因: '保存副本' });
            setFailed(true);
            setSaving(false);
        }
    };

    return <dialog ref={dialog} aria-labelledby="merge-story-preset"
        onCancel={event => { event.preventDefault(); cancel(); }}
        onClick={event => { if (event.target === event.currentTarget) cancel(); }}
        className="fixed inset-0 mx-auto mt-auto mb-0 w-full max-w-md max-h-[90%] rounded-t-3xl bg-stone-100 text-slate-800 backdrop:bg-slate-950/40">
        <div className="flex flex-col max-h-[88dvh] text-xs leading-5">
            <header className="shrink-0 flex items-center justify-between pl-5 pr-3 pt-3 pb-2 border-b border-slate-200">
                <h2 id="merge-story-preset" className="text-base font-semibold">合并去重</h2>
                <button type="button" aria-label="关闭合并窗口" disabled={saving} onClick={cancel} className="w-10 h-10 grid place-items-center"><X size={18} /></button>
            </header>
            <div className="story-page-scroll min-h-0 overflow-y-auto px-5 py-4 break-words">
                <p className="text-slate-500">从「{source.name}」合入</p>
                <p className="mt-1 text-sm font-semibold">{currentName}</p>
                <p className="mt-3 text-violet-700 font-semibold">
                    新增 {plan.additions.length} 条 · 差异 {plan.conflicts.length} 条 · 合并后 {plan.total} 条
                </p>
                <p className="mt-1 text-slate-500">已去重 {plan.duplicates} 条。差异默认用新版，内置分组标记和资料占位沿用新版。</p>
                {(plan.additions.length > 0 || plan.sections.length > 0) && <details className="mt-2 border-t border-slate-200" open={plan.additions.length <= 5}>
                    <summary className="py-3 cursor-pointer font-semibold">带入的条目与分组</summary>
                    <ul className="pb-2 text-slate-600">
                        {plan.sections.map(group => <li key={group.key}>分组 · {group.label}</li>)}
                        {plan.additions.map(p => <li key={p.id}>{p.name}{!p.enabled && '（已关闭）'}</li>)}
                    </ul>
                </details>}
                {plan.conflicts.length > 0 && <details className="border-t border-slate-200 mt-2">
                    <summary className="py-3 cursor-pointer font-semibold">核对差异 · 已选用旧版 {keep.size} 条</summary>
                    <p className="text-slate-500 mb-2">勾选可保留旧版的名称、消息位置和正文。点「对比」查看两版内容。</p>
                    {plan.conflicts.map(({ current, previous }) => <div key={current.id} className="border-t border-slate-200 py-1">
                        <label className="flex gap-2 items-start py-2">
                            <input type="checkbox" className="shrink-0 w-4 h-4 mt-0.5 accent-violet-600" checked={keep.has(current.id)} onChange={e => {
                                const next = new Set(keep);
                                if (e.target.checked) next.add(current.id); else next.delete(current.id);
                                setKeep(next);
                            }} />
                            <span className="min-w-0">沿用旧版 · {previous.name}</span>
                        </label>
                        <details className="ml-6 pb-2">
                            <summary className="cursor-pointer text-violet-700">对比</summary>
                            {[current, previous].map((item, index) => <div key={index} className="mt-2">
                                <strong>{index ? '旧版' : '新版'} · {roles[item.role]} · {item.name}</strong>
                                <p className="whitespace-pre-wrap text-slate-500">{item.content || '（空）'}</p>
                            </div>)}
                        </details>
                    </div>)}
                </details>}
                {plan.switches.size > 0 && <label className="flex gap-2 items-center py-3 border-t border-slate-200">
                    <input type="checkbox" className="w-4 h-4 accent-violet-600" checked={useSwitches} onChange={e => setUseSwitches(e.target.checked)} />
                    沿用旧版条目开关（{plan.switches.size} 处不同）
                </label>}
                {plan.generationChanged && <label className="flex gap-2 items-center py-3 border-t border-slate-200">
                    <input type="checkbox" className="w-4 h-4 accent-violet-600" checked={useGeneration} onChange={e => setUseGeneration(e.target.checked)} />
                    沿用旧版续写参数和预填
                </label>}
                <label className="block border-t border-slate-200 pt-3 font-semibold">新副本名称
                    <input className="mt-2 w-full rounded-xl bg-white border border-slate-200 px-3 py-3 font-normal" value={name} onChange={e => setName(e.target.value)} />
                </label>
            </div>
            <footer className="story-safe-sheet shrink-0 px-5 pt-3 border-t border-slate-200">
                {failed && <p role="alert" className="text-rose-600">副本保存失败，请重试。原预设未改动。</p>}
                <p className="text-slate-500 mb-3">原预设和已有剧情不变。在「剧情设置 → 装载剧情预设」里可选用新副本。</p>
                <div className="flex gap-3">
                    <button disabled={saving} onClick={cancel} className="w-1/3 h-11 rounded-xl border border-slate-200">取消</button>
                    <button disabled={saving || !name.trim()} onClick={save} className="flex-1 h-11 rounded-xl bg-slate-900 font-bold disabled:opacity-40">{saving ? '正在保存…' : '合并并另存副本'}</button>
                </div>
            </footer>
        </div>
    </dialog>;
}
