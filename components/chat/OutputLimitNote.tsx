import React, { useState } from 'react';
import { outputLimitTruncatedNote } from '../../utils/outputLimit';
import { tapArea } from './tapArea';

/**
 * 气泡下方的「回复被截断」说明（metadata.outputLimitTruncated）。是界面说明，不是消息正文：
 * 不进复制、上下文、语音和导出，那些都只读 content。
 * 样式照工具记录胶囊 .sully-chat-tool-trace：放在气泡列的正常文档流里，自带浅底深字，任何壁纸上都看得清；
 * 给了 hint 时点一下展开去处提示。去处提示同样写死深字（比标题深一档、字重轻一档来分层）：
 * 浅色字压在半透明白底上，深色装扮下底色被压灰，浅色字就读不清了。
 */
export default function OutputLimitNote({ hint }: { hint?: string }) {
    const [open, setOpen] = useState(false);
    const body = (
        <>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-px h-3 w-3 shrink-0" aria-hidden="true">
                <path d="M4 12h12M12 6l6 6-6 6M20 5v14" />
            </svg>
            <span className="min-w-0 break-words">
                {tapArea('-mr-[100%] w-full min-w-full', 'h-9 -mt-[13px] -mb-[23px]')}
                {outputLimitTruncatedNote()}
                {open && hint && <span className="sully-chat-output-limit-hint block font-normal text-slate-600">{hint}</span>}
            </span>
        </>
    );
    const className = 'sully-chat-output-limit-note mt-1 inline-flex max-w-full items-start gap-1 rounded-xl border border-slate-200/70 bg-white/80 px-2 py-0.5 text-left text-[10.5px] font-medium leading-snug text-slate-500 shadow-sm select-none';
    if (!hint) return <div className={className}>{body}</div>;
    return (
        <button
            type="button"
            className={className}
            aria-expanded={open}
            onClick={event => { event.stopPropagation(); setOpen(value => !value); }}
        >
            {body}
        </button>
    );
}
