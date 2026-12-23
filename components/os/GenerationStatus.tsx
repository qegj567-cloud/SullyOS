import React from 'react';
import { ArrowClockwise, X } from '@phosphor-icons/react';
import type { GenerationView } from '../../hooks/useGeneration';

export interface GenerationStatusProps {
    /** useGeneration() 的返回值；自己管状态的页面照 GenerationView 的形状拼一份。 */
    generation: GenerationView;
    /** 重试：用页面当前的输入重新发起。不传则不显示重试按钮。 */
    onRetry?: () => void;
    /** inline 是一行，放在按钮旁、列表行里；默认 block 单独占一块。 */
    layout?: 'block' | 'inline';
    /** 深色背景的界面用 dark。 */
    tone?: 'light' | 'dark';
    className?: string;
    /** 有主题的 App 换成自己的口吻。lead 写在失败原因前面，例如「记忆像卡在薄雾里了。」 */
    text?: { stop?: string; retry?: string; lead?: string };
}

const TONES = {
    light: {
        running: 'bg-slate-50 text-slate-600', failed: 'bg-red-50 text-red-700',
        spinner: 'border-slate-200 border-t-primary', button: 'bg-white text-slate-700 ring-1 ring-slate-200',
    },
    dark: {
        running: 'bg-white/10 text-white', failed: 'bg-white/10 text-red-200',
        spinner: 'border-white/25 border-t-white', button: 'bg-white/15 text-white',
    },
};
const BUTTON = 'inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-xl px-3.5 text-[13px] font-bold transition-transform active:scale-95 touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-text';

/** 一轮生成在原处的状态：生成中（文案 + 停止）或失败（原因 + 重试 + 关闭）。空闲时不显示。规矩见 docs/ui-conventions.md 第六节。 */
export default function GenerationStatus({ generation, onRetry, layout = 'block', tone = 'light', className = '', text = {} }: GenerationStatusProps) {
    const { running, label, notice, failure, canStop = true, stop, dismiss } = generation;
    const colors = TONES[tone];
    const inline = layout === 'inline';

    if (running) {
        return (
            <div className={`flex items-center rounded-2xl ${colors.running} ${inline ? 'gap-2.5 px-3 py-1.5' : 'flex-col justify-center gap-3 px-4 py-8 text-center'} ${className}`}>
                <span aria-hidden="true" className={`shrink-0 rounded-full motion-safe:animate-spin ${colors.spinner} ${inline ? 'h-4 w-4 border-2' : 'h-7 w-7 border-[3px]'}`} />
                <p role="status" className={`text-[13px] leading-5 ${inline ? 'min-w-0 flex-1' : 'font-semibold'}`}>
                    {/* 等重试时进度可能较长，允许换行，末尾的「2 / 6」不能被截掉 */}
                    <span className={`block ${inline && !notice ? 'truncate' : '[overflow-wrap:anywhere]'}`}>{label}</span>
                    {notice && <span className="block text-xs font-normal">{notice}</span>}
                </p>
                {/* 不能停时只隐藏、仍占位，写库那一下版面不跳 */}
                <button type="button" onClick={stop} disabled={!canStop} className={`${BUTTON} ${colors.button} ${canStop ? '' : 'invisible'}`}>{text.stop ?? '停止'}</button>
            </div>
        );
    }
    if (!failure) return null;
    return (
        <div className={`rounded-2xl ${colors.failed} ${inline ? 'flex items-center gap-1 py-1.5 pl-3 pr-1' : 'relative px-4 py-3'} ${className}`}>
            <div role="alert" className={`text-[13px] leading-5 [overflow-wrap:anywhere] ${inline ? 'min-w-0 flex-1' : 'pr-8'}`}>
                {text.lead && <p>{text.lead}</p>}
                <p className="font-bold">{failure.title}</p>
                {failure.action && <p>{failure.action}</p>}
            </div>
            {onRetry && <button type="button" onClick={onRetry} className={`${BUTTON} ${colors.button} ${inline ? '' : 'mt-2.5'}`}><ArrowClockwise size={16} weight="bold" aria-hidden="true" />{text.retry ?? '重试'}</button>}
            <button type="button" onClick={dismiss} aria-label="关闭提示" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:scale-90 transition-transform ${inline ? '' : 'absolute right-1 top-1'}`}><X size={16} weight="bold" aria-hidden="true" /></button>
        </div>
    );
}
