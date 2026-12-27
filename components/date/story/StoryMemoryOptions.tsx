import React from 'react';
import { CaretDown } from '@phosphor-icons/react';
import type { StoryMemorySettings, StoryMemoryTopic } from '../../../types';
import { STORY_DEPTHS, STORY_TOPICS, storyMemorySettings } from '../../../utils/storyMemorySettings';

interface Props {
    value?: StoryMemorySettings;
    pending: boolean;
    onChange: (settings: StoryMemorySettings) => void;
}

export default function StoryMemoryOptions({ value, pending, onChange }: Props) {
    const settings = storyMemorySettings(value);
    const depth = STORY_DEPTHS[settings.depth];
    const toggle = (column: 'record' | 'recall', id: StoryMemoryTopic) => {
        const chosen = settings[column];
        onChange(storyMemorySettings({ ...settings, [column]: chosen.includes(id)
            ? chosen.filter(key => key !== id) : [...chosen, id] }));
    };
    const noRecall = !settings.recall.length;
    const state = (id: StoryMemoryTopic) => {
        const record = settings.record.includes(id);
        const recall = settings.recall.includes(id);
        if (record && recall) return '';
        if (record) return '只记录，续写时不主动带入';
        return recall ? '只召回，停止自动记录新变化' : '不记录、不召回，保留旧档';
    };
    return <details className="rounded-2xl border border-slate-200 bg-white">
        <summary className="flex min-h-[64px] list-none flex-wrap items-center justify-between gap-[8px] rounded-2xl px-[14px] py-[12px]">
            <span className="min-w-0">
                <strong className="block text-sm">剧情记忆</strong>
                <span className="mt-1 block text-xs leading-5 text-slate-500">
                    记录 {settings.record.length} 类 · {noRecall ? '不召回' : '召回 ' + settings.recall.length + ' 类 · ' + depth.label}
                </span>
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-[4px] text-xs font-semibold text-violet-700">
                <span>按类别调整</span><CaretDown aria-hidden="true" size={16} className="story-disclosure transition-transform" />
            </span>
        </summary>
        <div className="mx-[12px] border-t border-slate-200 pb-4">
            <label className="flex min-h-[48px] items-center gap-[12px] py-3">
                <span className="min-w-0 flex-1 text-sm"><strong>动态世界状态</strong>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">随剧情更新当前情况，可在「世界状态」手动修改。</span>
                </span>
                <input aria-label="动态世界状态" type="checkbox" className="h-[22px] w-[22px] shrink-0" checked={settings.world !== false}
                    onChange={event => onChange(storyMemorySettings({ ...settings, world: event.target.checked }))} />
            </label>
            <label className="flex min-h-[48px] items-center gap-[12px] border-t border-slate-100 py-3">
                <span className="min-w-0 flex-1 text-sm"><strong>每轮带上前情目录</strong>
                    <span className="mt-1 block text-xs leading-5 text-slate-500">按章节回顾主线。超过 20 批会合并早期提要，原档保留。</span>
                </span>
                <input aria-label="每轮带上前情目录" type="checkbox" className="h-[22px] w-[22px] shrink-0" checked={settings.directory !== false}
                    onChange={event => onChange(storyMemorySettings({ ...settings, directory: event.target.checked }))} />
            </label>
            <p className="rounded-xl bg-violet-50 px-3 py-2.5 text-xs leading-5 text-violet-700">
                <strong>记录</strong>决定以后整理什么，<strong>召回</strong>决定下次续写带入什么。取消勾选会保留旧档。
            </p>
            {pending && <p className="pt-2 text-xs leading-5 text-amber-800">有待校对的草稿，处理后可调整记录项。召回仍可修改。</p>}
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_50px_50px] items-center gap-x-[4px] text-center text-xs">
                <span className="py-2 pl-1 text-left text-slate-500">内容</span>
                <span className="font-semibold">记录</span><span className="font-semibold">召回</span>
                {STORY_TOPICS.map(topic => {
                    const effect = state(topic.id);
                    return <React.Fragment key={topic.id}>
                        <div className="col-span-3 border-t border-slate-100" />
                        <div className="min-w-0 py-3 pl-1 text-left">
                            <strong className="text-sm">{topic.label}</strong>
                            <p className="mt-0.5 leading-5 text-slate-500">{topic.hint}</p>
                            {effect && <p className="mt-1 font-semibold leading-5 text-violet-700">{effect}</p>}
                        </div>
                        {(['record', 'recall'] as const).map(column => <label key={column} className="grid min-h-[48px] cursor-pointer place-items-center self-stretch">
                            <input type="checkbox" className="h-[22px] w-[22px]"
                                aria-label={(column === 'record' ? '记录' : '召回') + topic.label}
                                disabled={column === 'record' && (pending || topic.id === 'plot')}
                                checked={settings[column].includes(topic.id)} onChange={() => toggle(column, topic.id)} />
                        </label>)}
                    </React.Fragment>;
                })}
            </div>
            <p className="border-t border-slate-200 px-1 py-3 text-xs leading-5 text-slate-500">主线始终记录。未分类的旧摘要和手写条目按主线处理。</p>
            <fieldset className="min-w-0" disabled={noRecall}>
                <legend className="pl-1 text-sm font-semibold">相关往事的篇幅</legend>
                <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,3.5rem),1fr))] gap-[4px] rounded-xl bg-slate-200 p-[4px]">
                    {(Object.keys(STORY_DEPTHS) as StoryMemorySettings['depth'][]).map(id =>
                        <button key={id} type="button" aria-pressed={settings.depth === id} onClick={() => onChange({ ...settings, depth: id })}
                            className="story-choice disabled:opacity-60">{STORY_DEPTHS[id].label}</button>)}
                </div>
                <p role="status" className="mt-2 px-1 text-xs leading-5 text-slate-500">{noRecall
                    ? '续写不带世界状态、目录或归档往事。未归档正文与角色记忆输入仍按原设置使用。'
                    : settings.depth === 'allSummaries' ? '带入选中的全部事件盒摘要，另带最多约 3,000 字相关往事。长篇可能超出模型上限。'
                    : '优先带上最近变化和本轮提到的往事，合计约 ' + depth.limit.toLocaleString() + ' 字以内。原文和存档完整保留。'}</p>
            </fieldset>
        </div>
    </details>;
}
