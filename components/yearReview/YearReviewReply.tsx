/** 用户在报告每一页写的评论：页面上的气泡，和写评论的底部面板。设计见 docs/year-review.md「每页的评论」。 */
import React, { useRef, useState } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import YearReviewAvatar from './YearReviewAvatar';

export const REPLY_LIMIT = 500;

export function ReplyBubble({ text, name, avatar, onEdit }: { text: string; name: string; avatar?: string; onEdit: () => void }) {
    return <button type="button" aria-label="修改评论" onClick={onEdit}
        className="yr-reply flex max-w-[88%] items-start gap-3 self-end rounded-3xl bg-[#66735a] p-4 text-left shadow-[0_8px_24px_rgba(15,23,42,0.08)]">
        <span className="flex min-w-0 flex-col gap-1">
            <span className="truncate text-right text-xs text-[#e3e9dc]">{name}</span>
            <span className="whitespace-pre-wrap break-words text-[15px] leading-[1.7] text-white">{text}</span>
        </span>
        <YearReviewAvatar name={name} avatar={avatar} size={36} />
    </button>;
}

export default function ReplySheet({ title, saved, onSave, onClose }: {
    title: string;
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
        <button type="button" aria-label="关闭评论" className="absolute inset-0 bg-black/40" onClick={close} />
        <div role="dialog" aria-modal="true" aria-labelledby="year-review-reply-title"
            className="relative flex max-h-[93%] flex-col gap-3 no-scrollbar overflow-y-auto rounded-t-[28px] bg-[#fffefe] px-6 pt-6 shadow-[0_-12px_40px_rgba(15,23,42,0.18)] motion-safe:animate-slide-up"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 20px)' }}>
            <div className="flex items-center justify-between gap-3">
                <h2 id="year-review-reply-title" className="m-0 min-w-0 truncate text-lg font-bold text-slate-800">{title}</h2>
                {saved && <button type="button" disabled={busy} onClick={() => (removing ? void save('') : setRemoving(true))}
                    className="min-h-[44px] shrink-0 rounded-full px-2 text-sm font-semibold text-red-500">{removing ? '确认删除' : '删除'}</button>}
            </div>
            {/* 字号不能小于 16，否则 iOS 聚焦时会放大整页 */}
            <textarea autoFocus value={draft} readOnly={busy} maxLength={REPLY_LIMIT} rows={4} aria-label="评论内容"
                onChange={event => { setDraft(event.target.value); setRemoving(false); setFailed(false); }}
                className="w-full shrink-0 resize-none rounded-[20px] border border-slate-200 bg-white px-4 py-3 text-base leading-[1.7] text-slate-800 outline-none focus:border-[#66735a]" />
            <button type="button" disabled={busy || !text || text === saved} onClick={() => void save(text)}
                className="h-[52px] shrink-0 rounded-[18px] bg-[#66735a] text-base font-bold text-white disabled:opacity-50">{busy ? '保存中…' : '保存'}</button>
        </div>
    </div>;
}
