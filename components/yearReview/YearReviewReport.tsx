/**
 * 年度报告的翻页：顶部分段进度条和页码，右上角常驻分享，轻触左右半屏、左右滑动、键盘左右键翻页。
 * 页数以 yearReviewPageIds 实际给出的为准，进度条段数跟着变。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { trackEvent } from '../../utils/analytics';
import type { YearReviewAi } from '../../utils/yearReview/ai';
import { buildYearReviewPage, buildYearReviewPages } from '../../utils/yearReview/copy';
import type { YearReviewNumbers } from '../../utils/yearReview/numbers';
import { perching } from './YearPerch';
import YearPhotoScene from './YearPhotoScene';
import YearSnowBackdrop, { snowSky } from './YearSnowBackdrop';
import YearPhotoEditor, { PhotoButton } from './YearPhotoEditor';
import type { YearPhoto } from '../../utils/yearReview/photo';
import BackButton from '../os/BackButton';
import YearReviewBatchSheet from './YearReviewBatchSheet';
import YearReviewPageView, { type LetterState, type YearReviewCharInfo } from './YearReviewPageView';
import YearReviewShareSheet, { type ShareTarget } from './YearReviewShareSheet';

/** 点评没写成时页面上那条提示 */
export type YearReviewFailure = 'noApi' | 'requestFailed' | 'badFormat';
const FAILURE_TEXT: Record<YearReviewFailure, string> = {
    noApi: '还没有配置对话 API，这份报告没有点评。在「设置」里配好后可以重试。',
    requestFailed: '请求没有成功，这份报告没有点评。',
    badFormat: '模型的回复格式不对，这份报告没有点评。',
};

/** 整页雪景上，内容上方留白不到这么多像素就算字多的一页 */
const ROOMY_GAP = 130;
/** 拆信动画的长度，和 yearPhoto.css 里 .yr-opening 那几段对上 */
const LETTER_OPENING_MS = 1400;
/** 横向滑动超过这么多像素才算翻页 */
const SWIPE_DISTANCE = 50;

export default function YearReviewReport({ initialPhoto, onPhotoChange, preferredId, numbers, ai, userName, char, failure, topCharAvatar, targets, onExit, onRetry, onChangeChar, onHistory }: {
    initialPhoto?: YearPhoto;
    onPhotoChange?: (photo: YearPhoto) => void;
    preferredId?: string;
    numbers: YearReviewNumbers;
    ai: YearReviewAi | null;
    userName: string;
    /** 点评角色；不点评或点评没写成时为 null */
    char: YearReviewCharInfo | null;
    failure: { kind: YearReviewFailure; charName: string } | null;
    topCharAvatar?: string;
    targets: ShareTarget[];
    onExit: () => void;
    onRetry: () => void;
    onChangeChar: () => void;
    onHistory: () => void;
}) {
    const charName = ai && char ? char.name : null;
    const pages = useMemo(() => buildYearReviewPages(numbers, ai, { userName, charName }), [numbers, ai, userName, charName]);
    const [photo, setPhoto] = useState<YearPhoto>(preferredId && initialPhoto ? initialPhoto : {});
    const [editingPhoto, setEditingPhoto] = useState(false);
    const [index, setIndex] = useState(0);
    const [share, setShare] = useState<'menu' | 'image' | null>(null);
    const [noticeShown, setNoticeShown] = useState(true);
    const captureRef = useRef<HTMLDivElement>(null);
    const pointer = useRef<{ x: number; y: number } | null>(null);
    const swiped = useRef(false);
    const reachedEnd = useRef(false);
    const pageId = pages[index].id;
    // 具体的记忆翻页就收起来，打开分享面板时也先收起来，要露出得在面板里再打开。神经链接里只是一些词，看的时候一直亮着
    const [secretOpen, setSecretOpen] = useState(false);
    useEffect(() => setSecretOpen(false), [pageId]);
    // 按板块保存：面板盖着，底下一页页翻过去截图，open 跟着面板里的开关
    const [exporting, setExporting] = useState<{ open: boolean } | null>(null);
    const open = exporting ? exporting.open : secretOpen || (pageId === 'neural' && !share);
    const page = useMemo(() => (open ? buildYearReviewPage(pageId, numbers, ai, { userName, charName, open }) : pages[index]),
        [open, pages, index, pageId, numbers, ai, userName, charName]);
    const openShare = (mode: 'menu' | 'image') => { setSecretOpen(false); if (pageId === 'letter') setLetter('open'); setShare(mode); };
    const closeShare = () => { setSecretOpen(false); setShare(null); };
    const last = pages.length - 1;
    const closeExport = () => { setExporting(null); setIndex(last); };

    // 成就已经按等级从高到低排好，默认挂第一枚，点一下换下一枚
    const badges = numbers.achievements ?? [];
    const [badgeAt, setBadgeAt] = useState(0);

    // 信拆过一次就一直开着。封着时往后翻先拆信，免得没看到就翻过去了
    const [letter, setLetter] = useState<LetterState>('sealed');
    const openLetter = () => setLetter(state => (state !== 'sealed' ? state : window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'open' : 'opening'));
    useEffect(() => {
        if (letter !== 'opening') return;
        const timer = setTimeout(() => setLetter('open'), LETTER_OPENING_MS);
        return () => clearTimeout(timer);
    }, [letter]);

    const go = (step: number) => (step > 0 && pageId === 'letter' && letter !== 'open' ? openLetter() : setIndex(current => Math.max(0, Math.min(last, current + step))));

    useEffect(() => {
        if (index !== last || reachedEnd.current) return;
        reachedEnd.current = true;
        trackEvent('看完年度报告');
    }, [index, last]);

    useEffect(() => {
        if (share || exporting || editingPhoto) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'ArrowRight') { event.preventDefault(); go(1); }
            else if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
        // go 只依赖 last、当前页和信的状态
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [share, exporting, last, editingPhoto, pageId, letter]);

    useLocalBackHandler(() => { closeShare(); return true; }, 21, !!share);
    useLocalBackHandler(() => { closeExport(); return true; }, 21, !!exporting);

    const onTap = (event: React.MouseEvent<HTMLElement>) => {
        if (swiped.current) { swiped.current = false; return; }
        if ((event.target as Element).closest('button, a, input')) return;
        const rect = event.currentTarget.getBoundingClientRect();
        go(event.clientX < rect.left + rect.width / 2 ? -1 : 1);
    };
    const onPointerUp = (event: React.PointerEvent) => {
        const start = pointer.current;
        pointer.current = null;
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5) {
            swiped.current = true;
            go(dx < 0 ? 1 : -1);
        }
    };

    const pad = (n: number) => String(n).padStart(2, '0');
    const isSummary = page.id === 'summary';
    // 末页是自带雪景的海报，其余各页都铺整页雪景
    const snowy = !isSummary;
    const [full, setFull] = useState(false);
    useEffect(() => {
        const content = captureRef.current;
        if (!snowy || !content) return;
        // 同一页的长短随数据和点评差很多，按实际留白判断，不按页名写死；字体后到会重新折行，所以一直量着
        const observer = new ResizeObserver(() => {
            const first = content.firstElementChild;
            if (first) setFull(first.getBoundingClientRect().top - content.getBoundingClientRect().top < ROOMY_GAP);
        });
        Array.from(content.children, child => observer.observe(child));
        return () => observer.disconnect();
    }, [page, snowy, editingPhoto]);

    if (editingPhoto && preferredId) return <YearPhotoEditor photo={photo} preferredId={preferredId}
        onCancel={() => setEditingPhoto(false)} onApply={next => {
            setPhoto(next);
            onPhotoChange?.(next);
            setEditingPhoto(false);
        }} />;

    return <div className={`relative isolate flex h-full flex-col bg-[#f5f6f4] ${snowy ? 'yr-snowy' : ''} ${exporting ? 'yr-exporting' : ''}`}
        style={{ paddingTop: 'var(--chrome-top)', backgroundColor: snowy ? snowSky(page.id) : undefined }}>
        {snowy && <YearSnowBackdrop page={page.id} full={full} />}
        <header className="shrink-0 px-6 pt-3">
            <div aria-hidden="true" className="flex gap-1">
                {pages.map((p, i) => <div key={p.id} className="h-[3px] flex-1 rounded-sm" style={{ background: i <= index ? '#66735a' : 'var(--yr-track, #dfe3da)' }} />)}
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex min-w-0 items-center gap-1">
                    <BackButton onClick={onExit} aria-label="退出年度报告" className="text-slate-600" />
                    <span className="truncate tabular-nums">{numbers.year} 年度报告 · {pad(index + 1)} / {pad(pages.length)}</span>
                </div>
                {preferredId && <PhotoButton photo={photo} onOpen={() => setEditingPhoto(true)} />}
                <button type="button" aria-label="分享这一页" onClick={() => openShare('menu')}
                    className="-mr-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-600 active:bg-black/5">
                    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 15V4" /><path d="M8 8l4-4 4 4" /><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
                    </svg>
                </button>
            </div>
            {failure && noticeShown && <div role="status" className="mt-1 flex items-start gap-2 rounded-2xl bg-[#eef1ea] py-2 pl-3 pr-1 text-xs leading-relaxed text-slate-600">
                <p className="m-0 min-w-0 flex-1 py-1">{FAILURE_TEXT[failure.kind]}</p>
                <button type="button" onClick={onRetry} className="shrink-0 rounded-full px-3 py-1 font-bold text-[#4d5744] active:bg-black/5">重试</button>
                <button type="button" aria-label="收起提示" onClick={() => setNoticeShown(false)} className="shrink-0 rounded-full px-2 py-1 text-slate-500 active:bg-black/5">×</button>
            </div>}
        </header>

        <main className="min-h-0 flex-1 select-none no-scrollbar overflow-y-auto overflow-x-hidden overscroll-contain" aria-live={exporting ? 'off' : 'polite'} style={isSummary ? { containerType: 'size' } : undefined}
            onClick={onTap}
            onPointerDown={event => { pointer.current = { x: event.clientX, y: event.clientY }; }}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { pointer.current = null; }}>
            {/* 截图只截这一块；字号里的 cqw 跟着这一块的宽度走，手机外壳在电脑上也不会被视口宽度带偏 */}
            <div key={page.id} ref={captureRef} className={isSummary ? "yr-poster-frame" : "flex min-h-full flex-col justify-center gap-6 px-6 py-5 motion-safe:animate-fade-in"}
                style={{ containerType: 'inline-size' }}>
                {!isSummary && page.id !== 'cover' && (photo.user || photo.char) && !perching(page.id, numbers, photo) && <YearPhotoScene photo={photo} page={page.id} compact />}
                <YearReviewPageView photo={photo} page={page} numbers={numbers} char={ai ? char : null} topCharAvatar={topCharAvatar}
                    letter={letter} onOpenLetter={openLetter}
                    badge={badges[badgeAt % badges.length]} onSwapBadge={badges.length > 1 ? () => setBadgeAt(at => at + 1) : undefined}
                    open={open} onToggleSecret={pageId === 'neural' || share || exporting ? undefined : () => setSecretOpen(value => !value)} />
            </div>
        </main>

        <footer className="shrink-0 px-6 pt-2" style={{ paddingBottom: 'calc(var(--safe-bottom, 0px) + 20px)' }}>
            {isSummary ? <div className="flex flex-col gap-1.5">
                <div className="flex gap-2.5">
                    <button type="button" onClick={() => openShare('image')} className="h-[50px] flex-1 rounded-2xl bg-[#66735a] text-[15px] font-bold text-white">导出年度海报</button>
                    <button type="button" onClick={onChangeChar} className="h-[50px] flex-1 rounded-2xl bg-[#e8ebe4] text-[15px] font-semibold text-slate-700">{ai ? '换一个人点评' : '请 TA 点评'}</button>
                </div>
                <div className="flex gap-2.5 text-[13px] font-semibold text-[#66735a]">
                    <button type="button" onClick={() => setExporting({ open: false })} className="flex-1 py-1.5">按板块保存</button>
                    <button type="button" onClick={onHistory} className="flex-1 py-1.5">看以前生成的报告</button>
                </div>
            </div> : <p aria-hidden="true" className="m-0 text-center text-xs text-slate-500">轻触继续</p>}
            {/* 读屏和键盘用的翻页按钮，看不见 */}
            <div className="sr-only">
                <button type="button" onClick={() => go(-1)} disabled={index === 0}>上一页</button>
                <button type="button" onClick={() => go(1)} disabled={index === last}>下一页</button>
            </div>
        </footer>

        {exporting && <YearReviewBatchSheet pages={pages} photo={photo} onClose={closeExport}
            showPage={(at, show) => flushSync(() => { setIndex(at); setExporting({ open: show }); })}
            captureTarget={() => captureRef.current?.querySelector<HTMLElement>('.yr-poster') ?? captureRef.current} />}
        {share && <YearReviewShareSheet page={page} open={open} onOpenChange={setSecretOpen} photo={photo} startWithImage={share === 'image'} targets={targets}
            captureTarget={() => isSummary ? captureRef.current?.querySelector<HTMLElement>('.yr-poster') ?? null : captureRef.current} onClose={closeShare} />}
    </div>;
}
