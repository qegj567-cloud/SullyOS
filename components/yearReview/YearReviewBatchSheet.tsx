/**
 * 「按板块保存」：末页的集中保存入口。报告在面板底下一页页翻过去，每页走和右上角分享同一套截图，
 * 出来的就是要保存的原图，面板里看到的是它的小图。设计见 docs/year-review.md「按板块保存」。
 */
import React, { useEffect, useRef, useState } from 'react';
import { HOST } from '../../utils/platformWording';
import { trackEvent } from '../../utils/analytics';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { shareOrDownloadImages } from '../../utils/shareExport';
import { YEAR_REVIEW_PAGE_NAMES, type YearReviewPageId, type YearReviewPageText } from '../../utils/yearReview/copy';
import { YEAR_REVIEW_YEAR } from '../../utils/yearReview/opening';
import type { YearPhoto } from '../../utils/yearReview/photo';
import BackButton from '../os/BackButton';
import Checkbox from '../os/Checkbox';
import Switch from '../os/Switch';
import { canvasBlob, makePageImage } from './capturePage';

/** 小图的宽度。原图一张 1000 多像素宽，二十几张同时解码很占内存 */
const THUMB_WIDTH = 420;

const pageName = (id: YearReviewPageId) => (id === 'summary' ? '年度海报' : YEAR_REVIEW_PAGE_NAMES[id]);

interface PageImage { blob: Blob; thumb: string }

/** 等新的一页排好版：背景要先量出内容上方留了多少白，才知道景物往不往下沉 */
const settled = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50))));

async function pageImage(canvas: HTMLCanvasElement): Promise<PageImage> {
    const blob = await canvasBlob(canvas);
    const small = document.createElement('canvas');
    small.width = THUMB_WIDTH;
    small.height = Math.round(canvas.height * THUMB_WIDTH / canvas.width);
    small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
    const thumb = URL.createObjectURL(await canvasBlob(small, 'image/jpeg'));
    // iOS 上画布的总内存有上限，用完马上放掉
    canvas.width = canvas.height = 0;
    return { blob, thumb };
}

export default function YearReviewBatchSheet({ pages, photo, showPage, captureTarget, onClose }: {
    pages: YearReviewPageText[];
    photo: YearPhoto;
    /** 让报告翻到第几页，open 是显不显示具体内容，withReply 是带不带评论 */
    showPage: (index: number, open: boolean, withReply: boolean) => void;
    captureTarget: () => HTMLElement | null;
    onClose: () => void;
}) {
    useModalOpenMarker(true);
    const [images, setImages] = useState<Partial<Record<YearReviewPageId, PageImage | 'failed'>>>({});
    const [picked, setPicked] = useState<ReadonlySet<YearReviewPageId>>(new Set());
    const [open, setOpen] = useState(false);
    const [withReply, setWithReply] = useState(true);
    const [attempt, setAttempt] = useState(0);
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState('');
    const made = useRef(images);
    made.current = images;
    const panel = useRef<HTMLDivElement>(null);

    useEffect(() => {
        panel.current?.focus({ preventScroll: true });
        return () => { for (const image of Object.values(made.current)) if (image && image !== 'failed') URL.revokeObjectURL(image.thumb); };
    }, []);

    useEffect(() => {
        let live = true;
        void (async () => {
            // showPage 会立刻重新渲染，不能在 effect 里当场调
            await null;
            for (const [index, page] of pages.entries()) {
                if (!live) return;
                const done = made.current[page.id];
                if (done && done !== 'failed') continue;
                let image: PageImage | 'failed' = 'failed';
                try {
                    showPage(index, open, withReply);
                    await settled();
                    const target = live && captureTarget();
                    const canvas = target && await makePageImage(target, photo, () => live);
                    if (canvas) image = await pageImage(canvas);
                } catch (error) {
                    console.warn('年度报告有一页没能生成图片', error);
                }
                if (!live) { if (image !== 'failed') URL.revokeObjectURL(image.thumb); return; }
                setImages(current => ({ ...current, [page.id]: image }));
            }
        })();
        return () => { live = false; };
        // 报告、合影和徽章在面板打开期间不会变，只有开关和重试要接着生成
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, withReply, attempt]);

    /** 开关只影响其中几页，丢掉这几页的图重新生成 */
    function redo(affected: (page: YearReviewPageText) => boolean) {
        const kept = { ...images };
        for (const page of pages) {
            const { id } = page;
            const image = affected(page) && kept[id];
            if (!image) continue;
            if (image !== 'failed') URL.revokeObjectURL(image.thumb);
            delete kept[id];
        }
        made.current = kept;
        setImages(kept);
        setStatus('');
    }

    function toggle(id: YearReviewPageId) {
        if (images[id] === 'failed') { setAttempt(n => n + 1); setImages(({ [id]: _failed, ...rest }) => rest); return; }
        setPicked(current => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
        setStatus('');
    }

    const chosen = pages.flatMap((page, index) => (picked.has(page.id) ? [{ page, index, image: images[page.id] }] : []));
    const waiting = chosen.some(({ image }) => !image || image === 'failed');
    const ready = pages.filter(page => images[page.id]).length;
    const all = picked.size === pages.length;

    async function save() {
        // 分享要紧跟着这一次点击，图片都是提前生成好的
        const files = chosen.flatMap(({ page, index, image }) => (image && image !== 'failed'
            ? [new File([image.blob], `糯米机${YEAR_REVIEW_YEAR}年度报告-${String(index + 1).padStart(2, '0')}-${pageName(page.id)}.png`, { type: 'image/png' })] : []));
        setSaving(true); setStatus('');
        try {
            const result = await shareOrDownloadImages(files, `糯米机 ${YEAR_REVIEW_YEAR} 年度报告`);
            trackEvent('分享年度报告', { 方式: '按板块保存', 结果: result === 'shared' ? '分享' : result === 'downloaded' ? '下载' : '取消' });
            setStatus(result === 'downloaded' ? `图片已交给${HOST}下载。` : result === 'shared' ? '已完成分享。' : '');
        } catch (error) {
            console.error('[YearReview] 按板块保存失败', error);
            trackEvent('分享年度报告', { 方式: '按板块保存', 结果: '失败' });
            setStatus('没能保存，可以重试。');
        } finally {
            setSaving(false);
        }
    }

    return <div ref={panel} tabIndex={-1} data-html2canvas-ignore="true" role="dialog" aria-modal="true" aria-labelledby="year-review-batch-title"
        className="absolute inset-0 z-50 flex flex-col bg-[#f5f6f4] outline-none" style={{ paddingTop: 'var(--chrome-top)' }}>
        <header className="flex shrink-0 items-center gap-1 px-5 pb-2 pt-3 text-slate-700">
            <BackButton onClick={onClose} />
            <h2 id="year-review-batch-title" className="m-0 flex-1 text-lg font-bold text-slate-800">按板块保存</h2>
            <button type="button" onClick={() => { setPicked(all ? new Set() : new Set(pages.map(page => page.id))); setStatus(''); }}
                className="min-h-[44px] px-1 text-sm font-semibold text-[#4d5744]">{all ? '取消全选' : '全选'}</button>
        </header>
        <div className="min-h-0 flex-1 no-scrollbar overflow-y-auto overscroll-contain px-5 pb-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {pages.map(({ id }) => {
                    const image = images[id];
                    return <button key={id} type="button" role="checkbox" aria-checked={picked.has(id)} onClick={() => toggle(id)}
                        className={`flex min-w-0 flex-col gap-2 rounded-[20px] border-2 bg-[#fffefe] p-2 ${picked.has(id) ? 'border-[#66735a]' : 'border-transparent'}`}>
                        <span className="flex aspect-[9/16] w-full items-center justify-center overflow-hidden rounded-xl bg-[#e8ebe4] text-xs text-slate-500">
                            {image === 'failed' ? '没能生成，点一下重试' : image ? <img src={image.thumb} alt="" className="h-full w-full object-contain" /> : '生成中…'}
                        </span>
                        <span className="flex w-full items-center gap-2 px-1 pb-0.5">
                            <Checkbox checked={picked.has(id)} />
                            <span className="min-w-0 truncate text-[13px] font-semibold text-slate-700">{pageName(id)}</span>
                        </span>
                    </button>;
                })}
            </div>
        </div>
        <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-[#fffefe] px-5 pt-3" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 16px)' }}>
            {pages.some(page => page.secret) && <div className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-semibold text-slate-700">显示具体内容</span>
                <Switch checked={open} onChange={next => { redo(page => page.secret); setOpen(next); }} aria-label="显示具体内容" />
            </div>}
            {pages.some(page => page.reply) && <div className="flex items-center justify-between gap-3">
                <span className="text-[15px] font-semibold text-slate-700">带上评论</span>
                <Switch checked={withReply} onChange={next => { redo(page => !!page.reply); setWithReply(next); }} aria-label="带上评论" />
            </div>}
            {status && <p role="status" className="m-0 text-center text-xs text-slate-500">{status}</p>}
            <button type="button" disabled={!chosen.length || waiting || saving} onClick={() => void save()}
                className="h-[52px] rounded-[18px] bg-[#66735a] text-base font-bold text-white disabled:opacity-50">
                {saving ? '处理中…' : !chosen.length ? (ready < pages.length ? `正在生成 ${ready} / ${pages.length}` : '选好要保存的') : waiting ? `正在生成 ${ready} / ${pages.length}` : `保存 ${chosen.length} 张`}
            </button>
        </footer>
    </div>;
}
