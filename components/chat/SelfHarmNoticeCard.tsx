import React from 'react';
import { X } from '@phosphor-icons/react';

/**
 * 求助卡片：挂在 .sully-chat-root 之外，自带浅底深字，任何聊天美化下都清晰可读。
 * 不进聊天记录、不发给模型、不埋点；号码的核实来源见 docs/in-use-notices.md。
 */
export default function SelfHarmNoticeCard({ onClose }: { onClose: () => void }) {
    return (
        <section
            role="status"
            aria-live="polite"
            aria-label="求助信息"
            className="sully-system-ui absolute inset-x-3 z-[190] mx-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xl animate-fade-in"
            style={{ top: 'calc(var(--safe-top, 0px) + 64px)' }}
        >
            <div className="flex items-start gap-3">
                <p className="flex-1 text-sm leading-relaxed">如果你正在经历很难熬的时刻，可以找人说说，有人愿意听。</p>
                <button type="button" aria-label="关闭求助信息" onClick={onClose}
                    className="-m-1 shrink-0 rounded-full p-1 text-slate-500 hover:bg-slate-100">
                    <X size={18} />
                </button>
            </div>
            <ul className="mt-3 space-y-1.5 text-sm">
                <li>心理援助热线 <a href="tel:12356" className="font-bold text-slate-900 underline">12356</a></li>
                <li>情况紧急请拨急救电话 <a href="tel:120" className="font-bold text-slate-900 underline">120</a></li>
            </ul>
            <p className="mt-2 text-xs leading-relaxed text-slate-500">不在中国大陆时，请联系当地的急救电话或心理援助热线。</p>
        </section>
    );
}
