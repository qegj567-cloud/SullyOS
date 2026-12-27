/**
 * 年度报告「分享这一页」的底部面板：保存图片、复制文字、发给某个角色。设计见 docs/year-review.md「分享每一页」。
 * 保存图片照投喂小票那套（components/settings/receipts/ReceiptDialog.tsx）：先等图片解码、生成好 Blob，
 * 再让用户点「保存」，这样系统分享拿得到这一次点击；分享、下载、取消、失败四种结果分开处理。
 */
import React, { useEffect, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { HOST } from '../../utils/platformWording';
import { trackEvent } from '../../utils/analytics';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { YEAR_REVIEW_PAGE_NAMES, type YearReviewPageText } from '../../utils/yearReview/copy';
import { YEAR_REVIEW_YEAR } from '../../utils/yearReview/opening';
import { sendYearReviewCard, type YearReviewChatCard } from '../../utils/yearReview/chatCard';
import type { YearPhoto } from '../../utils/yearReview/photo';
import Switch from '../os/Switch';
import { canvasBlob, makePageImage } from './capturePage';
import YearReviewAvatar from './YearReviewAvatar';

export interface ShareTarget { id: string; name: string; avatar?: string }

/** 发给 TA 一栏先露出几个，其余点「全部」展开 */
const PREVIEW_TARGETS = 3;

export default function YearReviewShareSheet({ page, open, onOpenChange, photo, captureTarget, startWithImage, targets, card, reply, bundle, onClose }: {
    page: YearReviewPageText;
    /** 分享出去的带不带具体内容，每次打开面板都从不带开始 */
    open: boolean;
    onOpenChange: (open: boolean) => void;
    photo: YearPhoto;
    /** 要截成图的那一块（不含进度条、分享按钮和「轻触继续」） */
    captureTarget: () => HTMLElement | null;
    /** 汇总卡上的「导出年度海报」直接进图片这一步 */
    startWithImage: boolean;
    /** 可以发给的角色，按今年聊得多少排好 */
    targets: ShareTarget[];
    /** 这一页写过评论时，分享出去的带不带它 */
    reply: { on: boolean; onChange: (on: boolean) => void } | null;
    /** 发给角色的卡片，只含这一页；整份发送时含全部页 */
    card: YearReviewChatCard;
    /** 从末页进来、发送整份报告 */
    bundle: { secret: boolean; text: string } | null;
    onClose: () => void;
}) {
    const { addToast } = useOS();
    const text = bundle ? bundle.text : page.plainText;
    const secret = bundle ? bundle.secret : page.secret;
    const secretLabel = page.id === 'neural' ? '显示网上的词' : '显示具体内容';
    const poster = page.id === 'summary';
    useModalOpenMarker(true);
    const [mode, setMode] = useState<'menu' | 'image'>(startWithImage ? 'image' : 'menu');
    const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState('');
    const [showAll, setShowAll] = useState(false);
    const [sendingId, setSendingId] = useState<string | null>(null);
    const live = useRef(true);
    const working = useRef(false);
    const panel = useRef<HTMLDivElement>(null);

    useEffect(() => {
        live.current = true;
        panel.current?.focus({ preventScroll: true });
        return () => { live.current = false; };
    }, []);
    useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

    async function makeImage() {
        const target = captureTarget();
        if (working.current) return;
        working.current = true; setBusy(true); setStatus('');
        try {
            if (!target) throw Error('missing capture target');
            const canvas = await makePageImage(target, photo, () => live.current);
            if (!canvas) return;
            const blob = await canvasBlob(canvas);
            if (live.current) setImage({ blob, url: URL.createObjectURL(blob) });
        } catch (error) {
            console.error('[YearReview] 分享图生成失败', error);
            if (live.current) setStatus('图片没能生成，可以重试，或者直接截屏。');
            trackEvent('分享年度报告', { 方式: '保存图片', 结果: '失败' });
        } finally {
            working.current = false;
            if (live.current) setBusy(false);
        }
    }

    useEffect(() => {
        if (mode === 'image' && !image) void makeImage();
        // 只在进入图片这一步时生成一次
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode]);

    async function saveImage() {
        if (!image || working.current) return;
        working.current = true; setBusy(true); setStatus('');
        try {
            const result = await shareOrDownloadBlob({
                blob: image.blob,
                preferDownloadOnWeb: poster,
                nativeChunked: true,
                handlesFailure: true,
                fileName: poster ? '糯米机' + YEAR_REVIEW_YEAR + '年度海报.png' : `糯米机${YEAR_REVIEW_YEAR}年度报告-${YEAR_REVIEW_PAGE_NAMES[page.id]}.png`,
                shareTitle: `糯米机 ${YEAR_REVIEW_YEAR} 年度报告`,
            });
            trackEvent('分享年度报告', { 方式: '保存图片', 结果: result === 'shared' ? '分享' : result === 'downloaded' ? '下载' : '取消' });
            if (live.current) setStatus(result === 'downloaded' ? `图片已交给${HOST}下载。` : result === 'shared' ? '已完成分享。' : '');
        } catch (error) {
            console.error('[YearReview] 分享图保存失败', error);
            trackEvent('分享年度报告', { 方式: '保存图片', 结果: '失败' });
            if (live.current) setStatus('没能保存，可以重试。');
        } finally {
            working.current = false;
            if (live.current) setBusy(false);
        }
    }

    async function copyText() {
        try {
            await navigator.clipboard.writeText(text);
            trackEvent('分享年度报告', { 方式: '复制文字' });
            addToast(bundle ? '已复制整份报告的文字' : '已复制这一页的文字', 'success');
            onClose();
        } catch (error) {
            console.warn('[YearReview] 复制年度报告文字失败', error);
            addToast('没能复制，可以换个方式分享', 'error');
        }
    }

    async function sendTo(target: ShareTarget) {
        if (sendingId) return;
        setSendingId(target.id);
        try {
            // 只写成一条用户消息，不触发回复、不跳去聊天
            await sendYearReviewCard(target.id, card);
            trackEvent('分享年度报告', { 方式: bundle ? '发送整份报告' : '发给角色' });
            addToast(`已发到和 ${target.name} 的聊天里`, 'success');
            onClose();
        } catch (error) {
            console.error('[YearReview] 年度报告卡片发送失败', error);
            addToast('没能发出去，可以再试一次', 'error');
            if (live.current) setSendingId(null);
        }
    }

    const visibleTargets = showAll ? targets : targets.slice(0, PREVIEW_TARGETS);
    const option = 'flex h-[76px] flex-col items-center justify-center gap-0.5 rounded-[20px] border border-slate-200 bg-[#f5f6f4] text-slate-800 active:bg-[#eef1ea]';

    return <div className="absolute inset-0 z-50 flex flex-col justify-end">
        <button type="button" aria-label="关闭分享" className="absolute inset-0 bg-black/40" onClick={onClose} />
        <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="year-review-share-title"
            className="relative flex max-h-[93%] flex-col gap-3 no-scrollbar overflow-y-auto rounded-t-[28px] bg-[#fffefe] px-6 pt-6 shadow-[0_-12px_40px_rgba(15,23,42,0.18)] outline-none motion-safe:animate-slide-up"
            style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 28px)' }}>
            <h2 id="year-review-share-title" className="m-0 text-lg font-bold text-slate-800">{mode === 'image' ? (poster ? '年度分享海报' : '保存图片') : bundle ? '发送整份报告' : '分享这一页'}</h2>

            {mode === 'image' ? <>
                <div className="flex min-h-[160px] shrink-0 items-center justify-center rounded-[20px] bg-[#f5f6f4] p-3">
                    {image
                        ? <img src={image.url} alt={poster ? "年度海报预览" : "这一页的图片预览"} className="max-h-[45vh] w-auto max-w-full rounded-xl object-contain shadow-sm" />
                        : busy ? <span role="status" className="text-xs font-semibold text-slate-500">正在生成图片…</span> : null}
                </div>
                {poster && image && !status && <p className="m-0 text-center text-xs text-slate-500">PNG · 1080 × 1620</p>}
                {status && <p role="status" className="m-0 text-center text-xs text-slate-500">{status}</p>}
                <button type="button" disabled={busy} onClick={image ? saveImage : makeImage}
                    className="h-[52px] shrink-0 rounded-[18px] bg-[#66735a] text-base font-bold text-white disabled:opacity-50">
                    {busy ? '处理中…' : image ? (poster ? '保存海报' : '保存') : '重新生成'}
                </button>
            </> : <>
                {secret && <div className="flex items-center justify-between gap-3 rounded-[20px] bg-[#f5f6f4] px-4 py-3">
                    <span className="text-[15px] font-semibold text-slate-700">{secretLabel}</span>
                    <Switch checked={open} onChange={onOpenChange} aria-label={secretLabel} />
                </div>}
                {reply && <div className="flex items-center justify-between gap-3 rounded-[20px] bg-[#f5f6f4] px-4 py-3">
                    <span className="text-[15px] font-semibold text-slate-700">带上评论</span>
                    <Switch checked={reply.on} onChange={reply.onChange} aria-label="带上评论" />
                </div>}
                <div className={`grid gap-2.5 ${bundle ? 'grid-cols-1' : 'grid-cols-2'}`}>
                    {!bundle && <button type="button" className={option} onClick={() => setMode('image')}>
                        <span className="text-[15px] font-bold">{poster ? '导出年度海报' : '保存图片'}</span><span className="text-xs text-slate-500">{poster ? '高清 PNG' : '这一页的样子'}</span>
                    </button>}
                    <button type="button" className={option} onClick={() => void copyText()}>
                        <span className="text-[15px] font-bold">复制文字</span><span className="text-xs text-slate-500">{bundle ? '数据、点评和评论' : '数字和这页的话'}</span>
                    </button>
                </div>
                {targets.length > 0 && <div className="flex flex-col gap-3">
                    <span className="text-[13px] font-semibold text-slate-600">发给 TA</span>
                    <div className="flex flex-wrap gap-4">
                        {visibleTargets.map((target, i) => <button key={target.id} type="button" disabled={!!sendingId}
                            onClick={() => void sendTo(target)} aria-label={`发给 ${target.name}`}
                            className="flex w-14 flex-col items-center gap-1.5 disabled:opacity-50">
                            <YearReviewAvatar name={target.name} avatar={target.avatar} size={56} tone={i === 0 ? 'deep' : 'light'} />
                            <span className="w-full truncate text-center text-xs text-slate-700">{target.name}</span>
                        </button>)}
                        {!showAll && targets.length > PREVIEW_TARGETS && <button type="button" onClick={() => setShowAll(true)}
                            className="flex w-14 flex-col items-center gap-1.5">
                            <span className="flex h-14 w-14 items-center justify-center rounded-full border border-slate-300 text-[13px] font-semibold text-slate-600">全部</span>
                            <span className="text-xs text-slate-700">其他人</span>
                        </button>}
                    </div>
                    <p className="m-0 text-xs leading-[1.7] text-slate-500">会以卡片的形式出现在和 TA 的聊天里，TA 能读到全文。发给谁都行，不限于写这份点评的人。</p>
                </div>}
            </>}

            <button type="button" onClick={onClose} className="h-12 shrink-0 rounded-2xl bg-[#f1f3ef] text-[15px] font-semibold text-slate-600">取消</button>
        </div>
    </div>;
}
