import React, { useState } from 'react';
import Modal, { MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import Switch from '../os/Switch';

const MemoryEyeExplanation = () => (
    <div className="space-y-3 text-sm leading-relaxed text-slate-600">
        <p><strong className="text-slate-800">开启小眼睛：</strong>每次聊天都会附带该月已保存的全部详细记忆，会增加输入 Token。</p>
        <p><strong className="text-slate-800">关闭小眼睛：</strong>不再每次附带整月详细记忆，仍会按你的设置使用月度总结、记忆宫殿召回等内容。</p>
        <p>如果允许自主查阅，角色仍可临时查看该月的记忆。此处的详细记忆指已归档的记忆条目，不是整月聊天原文。</p>
    </div>
);

export const MemoryEyeHelpButton = () => {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500 active:scale-95 transition-transform">小眼睛说明</button>
        <Modal isOpen={open} title="小眼睛是什么？" onClose={() => setOpen(false)}><MemoryEyeExplanation /></Modal>
    </>;
};

export default function MonthlyRecallSetting({ enabled, onChange }: { enabled?: boolean; onChange: (enabled: boolean) => void }) {
    const [help, setHelp] = useState<'recall' | 'eye' | null>(null);
    return <>
        <div className="flex items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-slate-700">允许自主查阅月度记忆</span>
                    <button type="button" aria-label="自主查阅月度记忆说明" onClick={() => setHelp('recall')} className="relative before:absolute before:-inset-2 before:content-[''] flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-primary-text hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40">?</button>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">默认开启。角色可按需查看整月详细记忆，可能额外调用一次 API。</p>
            </div>
            <Switch aria-label="允许自主查阅月度记忆" checked={enabled !== false} onChange={next => onChange(next)} />
        </div>
        <Modal isOpen={help !== null} title={help === 'eye' ? '小眼睛是什么？' : '自主查阅月度记忆'} onClose={() => setHelp(null)} footer={help === 'eye' ? <button type="button" onClick={() => setHelp('recall')} className={MODAL_SECONDARY_BUTTON_CLASS}>返回查阅说明</button> : undefined}>
            {help === 'eye' ? <MemoryEyeExplanation /> : <div className="space-y-3 text-sm leading-relaxed text-slate-600">
                <p><strong className="text-slate-800">默认开启。</strong>角色觉得某个月的经历与当前话题有关时，可以查看该月已保存的全部详细记忆，再继续回复。</p>
                <p>即使该月的<button type="button" onClick={() => setHelp('eye')} className="relative before:absolute before:-inset-y-2 before:-inset-x-1 before:content-[''] mx-1 font-semibold text-primary-text">小眼睛</button>关闭，也可以临时查阅；已开启小眼睛时，这些记忆已包含在内。</p>
                <p><strong className="text-slate-800">查阅后继续回复可能额外调用一次 API，增加 Token 消耗。</strong></p>
                <p>关闭后，普通消息、即时对话和主动消息都不再自主按月查阅。月度总结、小眼睛和记忆宫殿召回仍按原设置工作。</p>
                <p className="text-xs text-slate-500">此开关仅控制按月查阅。搜索、主动消息排程等工具仍可能额外调用模型。</p>
            </div>}
        </Modal>
    </>;
}
