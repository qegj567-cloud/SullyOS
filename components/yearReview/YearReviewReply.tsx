/** 用户在报告每一页写的评论：页面上的气泡，和轻量浮在底部的回复输入条。设计见 docs/year-review.md「每页的评论」。 */
import React, { useRef, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import YearReviewAvatar from './YearReviewAvatar';

export const REPLY_LIMIT = 500;

export function ReplyBubble({ text, name, avatar, replyTo, onEdit }: { text: string; name: string; avatar?: string; replyTo?: string; onEdit: () => void }) {
    return <button type="button" aria-label="修改评论" onClick={onEdit}
        className="yr-reply yr-step flex max-w-[88%] items-start gap-3 self-end rounded-3xl bg-[#66735a] p-4 text-left shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
        <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-right text-xs text-[#e3e9dc]">{replyTo ? `${name} · 回给 ${replyTo}` : `${name} · 留给这一页`}</span>
            <span className="whitespace-pre-wrap break-words text-[15px] leading-[1.7] text-white">{text}</span>
        </span>
        <YearReviewAvatar name={name} avatar={avatar} size={36} />
    </button>;
}

export default function ReplySheet({ title, speaker, saved, onSave, onClose }: {
    title: string;
    /** 这一页点评角色的称呼；有值时提示发给 TA 会一并看到 */
    speaker?: string;
    saved: string;
    /** 存好了返回 true；空串是删除 */
    onSave: (text: string) => Promise<boolean>;
    onClose: () => void;
}) {
    useModalOpenMarker(true);
    const [draft, setDraft] = useState(saved);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [removing, setRemoving] = useState(false);
    const working = useRef(false);
    const text = draft.trim();

    async function save(next: string) {
        if (working.current) return;
        working.current = true;
        setBusy(true);
        const done = await onSave(next);
        working.current = false;
        setBusy(false);
        setFailed(!done);
        if (done) onClose();
    }

    /** 点外面或按返回时，写了的先存下，免得丢掉；存不上再关一次就不存了。存着的时候不能关，避免两次保存交错。 */
    function close() {
        if (working.current) return;
        if (text && text !== saved && !failed) void save(text);
        else onClose();
    }
    useLocalBackHandler(() => { close(); return true; }, 21);

    return <div className="absolute inset-0 z-50 flex flex-col justify-end">
        {/* 极浅遮罩，保留上方一整页内容清晰可见 */}
        <button type="button" aria-label="关闭评论" className="absolute inset-0 bg-slate-900/12" onClick={close} />
        <div role="dialog" aria-modal="true" aria-labelledby="year-review-reply-title"
            className="relative mx-3 flex flex-col gap-2 rounded-[24px] border border-[#e6dfd2] bg-[#fffefb] px-3.5 pb-2.5 pt-2.5 text-slate-800 shadow-[0_12px_32px_rgba(15,23,42,0.16)] motion-safe:animate-slide-up"
            style={{ marginBottom: 'calc(var(--safe-bottom, 0px) + 12px)' }}>
            <div className="flex items-center justify-between gap-2 px-1">
                <h2 id="year-review-reply-title" className="m-0 min-w-0 truncate text-xs font-semibold text-[#5d6b58]">{title}</h2>
                <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] tabular-nums text-[#9a9285]">{draft.length}/{REPLY_LIMIT}</span>
                    {saved && <button type="button" disabled={busy} onClick={() => (removing ? void save('') : setRemoving(true))}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${removing ? 'bg-red-500 text-white' : 'bg-[#f5ece9] text-[#b44b48] active:bg-[#ebd9d3]'}`}>
                        {removing ? '确认删除' : '删除'}
                    </button>}
                </div>
            </div>

            {/* 字号不能小于 16，否则 iOS 聚焦时会放大整页 */}
            <div className="flex items-end gap-2 rounded-[18px] border border-[#ebe4d8] bg-[#faf8f3] py-1.5 pl-3 pr-1.5 focus-within:border-[#66735a]">
                <textarea autoFocus value={draft} readOnly={busy} maxLength={REPLY_LIMIT} rows={2} aria-label="评论内容"
                    placeholder={speaker ? `想对 ${speaker} 说点什么…` : '给这一页留一句此刻的心情…'}
                    onChange={event => { setDraft(event.target.value); setRemoving(false); setFailed(false); }}
                    className="max-h-24 min-w-0 flex-1 resize-none bg-transparent py-1 text-base leading-[1.5] text-[#28312b] placeholder:text-[#a69d8f] outline-none" />
                <button type="button" disabled={busy || !text || text === saved} onClick={() => void save(text)}
                    className="h-9 shrink-0 rounded-[14px] bg-[#5d6e58] px-4 text-sm font-bold text-white active:opacity-90 disabled:opacity-40">
                    {busy ? '保存中…' : '保存'}
                </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-[#8f877a]">
                <span className="min-w-0 truncate">{speaker ? `发给 ${speaker} 时，TA 会一并看到这句话` : '存图或发给 TA 时都会带着这句注脚'}</span>
                {failed && <span role="alert" className="shrink-0 font-medium text-red-600">没存上，再试一次</span>}
            </div>
        </div>
    </div>;
}
