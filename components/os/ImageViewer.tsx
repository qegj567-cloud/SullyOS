import React, { useEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight, DownloadSimple, MagnifyingGlassMinus, MagnifyingGlassPlus, X } from '@phosphor-icons/react';
import { useFrameGesture } from '../../hooks/useFrameGesture';
import { movePose, REST, type Point, type Pose } from '../../utils/imageViewport';
import { fetchBlobForShare, shareOrDownloadBlob } from '../../utils/shareExport';
import { useChatMediaMissing, useChatMediaUrl } from '../chat/chatMedia';
import FullscreenLayer from './FullscreenLayer';
import './ImageViewer.css';

export interface ViewerImage {
    /** 图片令牌、data: 或网址。依次尝试，前一个打不开就换下一个 */
    sources: readonly string[];
    /** 保存时的文件名，扩展名按实际格式补 */
    name?: string;
    /** 全部打不开时给出的网页地址 */
    link?: string;
    noReferrer?: boolean;
}

type Shown = { src?: string; rest: readonly string[] };

function Slide({ image, alt, report }: { image: ViewerImage; alt: string; report?: React.MutableRefObject<Shown> }) {
    const [step, setStep] = useState(0), [loaded, setLoaded] = useState('');
    const source = image.sources[step];
    const src = useChatMediaUrl(source), missing = useChatMediaMissing(source);
    useEffect(() => { if (missing) setStep(n => n + 1); }, [missing, source]);
    useEffect(() => { if (report) report.current = { src, rest: image.sources.slice(step + 1) }; });
    if (step >= image.sources.length) return <span className="image-stage-note">图片无法显示
        {image.link && <a href={image.link} target="_blank" rel="noopener noreferrer">查看原图</a>}</span>;
    return <>{loaded !== src && <span className="image-stage-note is-loading" role="status">正在读取图片…</span>}{src && <img src={src} alt={alt} draggable={false} decoding="async" referrerPolicy={image.noReferrer ? 'no-referrer' : undefined}
        onLoad={() => setLoaded(src)} onError={() => setStep(n => n + 1)} />}</>;
}

async function saveImage({ src, rest }: Shown, image: ViewerImage) {
    let blob: Blob | undefined, failure: unknown;
    // 能显示的外链不一定允许读取，读不到就换后面的地址（例如走代理的那条）
    for (const url of [src!, ...rest.filter(value => /^https?:/i.test(value))]) {
        try {
            blob = await fetchBlobForShare(url, 'image/png', { __sullyHandlesFailure: true, ...(image.noReferrer && { referrerPolicy: 'no-referrer' as const }) });
            break;
        } catch (error) { failure ??= error; }
    }
    if (!blob) throw failure;
    // 名称可能来自用户填写：斜杠会被安装包当成目录，写不进去
    const name = (image.name || '').replace(/[\\/:*?"<>|]/g, ' ').trim() || '图片';
    const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/\+.*$/, '');
    const fileName = /\.(jpe?g|png|gif|webp|avif|svg|bmp|heic)$/i.test(name) ? name : `${name}.${ext}`;
    await shareOrDownloadBlob({ blob, fileName, shareTitle: name, preferDownloadOnWeb: true, handlesFailure: true });
}

export interface ImageStageView {
    /** 可滑动、可缩放的图片区，放进一个有确定大小的容器 */
    stage: React.ReactNode;
    go: (step: 1 | -1) => void;
    zoomed: boolean;
    toggleZoom: () => void;
    save: () => Promise<void>;
    saving: boolean;
    saveError: boolean;
}

type View = Pose & { index: number; pull: number; settle: boolean };

/** 图片区本身，不带外框：全屏看图用 ImageViewer，相册这类自带操作的页面直接用它。 */
export function ImageStage({ images, index, onIndexChange, onTapOutside, children }: {
    images: readonly ViewerImage[]; index: number; onIndexChange: (index: number) => void;
    onTapOutside?: () => void; children: (view: ImageStageView) => React.ReactNode;
}) {
    const frame = useRef<HTMLDivElement>(null);
    const shown = useRef<Shown>({ rest: [] });
    const [saving, setSaving] = useState(false), [failedAt, setFailedAt] = useState<number>();
    const [state, setState] = useState<View>({ ...REST, index, pull: 0, settle: false });
    // 换图后上一张的缩放和位移作废
    const view = state.index === index ? state : { ...REST, index, pull: 0, settle: true };
    const live = useRef(view);
    live.current = view;
    const update = (next: Partial<View>) => { live.current = { ...live.current, ...next }; setState(live.current); };

    // 没加载完的图宽高是 0，不能拿来算倍数
    const picture = () => { const img = frame.current?.querySelector<HTMLImageElement>('[data-current] img'); return img?.naturalWidth ? img : null; };
    const measure = () => {
        const el = frame.current!, img = picture();
        return { w: (img?.offsetWidth || 1) / (el.clientWidth || 1) * 100, h: (img?.offsetHeight || 1) / (el.clientHeight || 1) * 100 };
    };
    const zoomBy = (factor: number, from: Point, to: Point) => {
        const box = measure();
        // 长截图缩在屏幕里只有细细一条，上限要够它铺满宽度后再放大
        return movePose(live.current, factor, from, to, box, Math.max(4, 200 / box.w));
    };
    const toggleAt = (point: Point) => {
        if (!picture()) return;
        update(live.current.scale > 1 ? { ...REST, settle: true } : { ...zoomBy(Math.max(2, 100 / measure().w), point, point), settle: true });
    };
    const go = (step: 1 | -1) => { if (images[index + step]) onIndexChange(index + step); };

    const tap = useRef<{ x: number; y: number; at: number; onImage: boolean } | null>(null);
    const outside = useRef(false);
    const lastTap = useRef<{ x: number; y: number; at: number } | null>(null);
    const drag = useFrameGesture(frame, () => {}, (factor, from, to) => {
        const { scale, pull } = live.current;
        if (scale === 1 && factor === 1) {
            if (images.length < 2) return;
            const next = pull + to.x - from.x;
            // 第一张往右、最后一张往左拉不动，只跟一点点手
            update({ pull: images[index + (next < 0 ? 1 : -1)] ? next : pull + (to.x - from.x) / 4, settle: false });
        } else if (picture()) update({ ...zoomBy(factor, from, to), pull: 0, settle: false });
    });
    const down = (event: React.PointerEvent) => {
        outside.current = false;
        if ((event.target as Element).closest('a')) return;
        tap.current = drag.active() ? null : { x: event.clientX, y: event.clientY, at: event.timeStamp, onImage: event.target instanceof HTMLImageElement };
        drag.start(event, 'background', { x: 0, y: 0 });
    };
    const up = (event: React.PointerEvent) => {
        if (!drag.active()) return;
        drag.handlers.onPointerUp(event);
        if (drag.active()) return;
        const start = tap.current;
        tap.current = null;
        const { pull, scale } = live.current;
        // 误捏一点点时归位，否则单指滑动会变成拖动图片，翻不了页
        if (scale > 1 && scale < 1.05) { update({ ...REST, settle: true }); return; }
        if (pull) {
            const quick = start && event.timeStamp - start.at < 250;
            const step = pull < 0 ? 1 : -1;
            if (event.type === 'pointerup' && Math.abs(pull) > (quick ? 5 : 25) && images[index + step]) { go(step); return; }
            update({ pull: 0, settle: true });
            return;
        }
        if (event.type !== 'pointerup' || !start || event.timeStamp - start.at > 300 || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) return;
        // 等 click 再关：这里就关的话，随后的 click 会落到底下的界面上
        if (!start.onImage) { outside.current = true; return; }
        const last = lastTap.current;
        const double = last && start.at - last.at < 350 && Math.hypot(start.x - last.x, start.y - last.y) < 30;
        lastTap.current = double ? null : start;
        if (!double) return;
        const rect = frame.current!.getBoundingClientRect();
        toggleAt({ x: (event.clientX - rect.left) / rect.width * 100 - 50, y: (event.clientY - rect.top) / rect.height * 100 - 50 });
    };
    const save = async () => {
        if (saving) return;
        if (!shown.current.src) { setFailedAt(index); return; }
        setSaving(true); setFailedAt(undefined);
        try { await saveImage(shown.current, images[index]); }
        catch (error) { console.warn('[image-viewer] 保存图片失败', error); setFailedAt(index); }
        finally { setSaving(false); }
    };

    const stage = <div className="image-stage" data-settle={view.settle || undefined}>
        <div ref={frame} className="image-stage-frame" onPointerDown={down} {...drag.handlers}
            onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
            onClick={() => { if (outside.current) { outside.current = false; onTapOutside?.(); } }}>
            {/* 只挂前后各一张：十张原图同时解码会撑爆内存 */}
            {[index - 1, index, index + 1].map(i => images[i] && <div key={`${i}:${images[i].sources[0]}`} className="image-stage-slide" aria-hidden={i !== index}
                data-current={i === index || undefined} style={{ transform: `translateX(${(i - index) * 104 + view.pull}%)` }}>
                <div style={i === index ? { transform: `translate(${view.x}%, ${view.y}%) scale(${view.scale})` } : undefined}>
                    <Slide image={images[i]} alt={images.length > 1 ? `第 ${i + 1} 张图片` : '图片预览'} report={i === index ? shown : undefined} />
                </div>
            </div>)}
        </div>
        {/* 触屏直接左右滑，能悬停的设备才露出翻页键 */}
        {images[index - 1] && <button type="button" className="image-stage-turn" style={{ left: 12 }} aria-label="上一张" onClick={() => go(-1)}><CaretLeft size={20} weight="bold" /></button>}
        {images[index + 1] && <button type="button" className="image-stage-turn" style={{ right: 12 }} aria-label="下一张" onClick={() => go(1)}><CaretRight size={20} weight="bold" /></button>}
    </div>;
    return <>{children({
        stage, go, zoomed: view.scale > 1,
        // 从上边放大：长截图要从头看
        toggleZoom: () => toggleAt({ x: 0, y: -50 }),
        save, saving, saveError: failedAt === index,
    })}</>;
}

/** 全站共用的全屏看图：左右滑动、双指或双击缩放、保存，返回键先关图。 */
export default function ImageViewer({ images, initial = 0, onClose, saveable = true, footer }: {
    images: readonly ViewerImage[]; initial?: number; onClose: () => void; saveable?: boolean; footer?: (index: number) => React.ReactNode;
}) {
    const [index, setIndex] = useState(initial);
    const current = Math.min(index, images.length - 1);
    return <ImageStage images={images} index={current} onIndexChange={setIndex} onTapOutside={onClose}>{view =>
        <FullscreenLayer label="图片预览" onClose={onClose} onKeyDown={event => {
            if (event.key === 'ArrowLeft') view.go(-1);
            if (event.key === 'ArrowRight') view.go(1);
        }}>
            <header>
                <button type="button" className="icon-button" onClick={onClose} aria-label="关闭图片预览"><X size={24} /></button>
                {images.length > 1 && <span className="text-sm tabular-nums" aria-live="polite">{current + 1} / {images.length}</span>}
                <div>
                    <button type="button" className="icon-button" onClick={view.toggleZoom} aria-label={view.zoomed ? '缩小图片' : '放大图片'}>
                        {view.zoomed ? <MagnifyingGlassMinus size={24} /> : <MagnifyingGlassPlus size={24} />}</button>
                    {saveable && <button type="button" className="icon-button" disabled={view.saving} onClick={() => void view.save()} aria-label="保存图片"><DownloadSimple size={24} /></button>}
                </div>
            </header>
            {view.saveError && <p role="alert">保存失败，请重试</p>}
            {view.stage}
            {footer && <footer>{footer(current)}</footer>}
        </FullscreenLayer>}</ImageStage>;
}

/** 点图看大图：把 viewer 放在界面里，点击时调 show。 */
export function useImageViewer() {
    const [open, setOpen] = useState<{ images: readonly ViewerImage[]; initial: number } | null>(null);
    return {
        show: (images: readonly ViewerImage[], initial = 0) => setOpen({ images, initial }),
        viewer: open && <ImageViewer {...open} onClose={() => setOpen(null)} />,
    };
}
