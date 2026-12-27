import React, { useEffect, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { useFrameGesture } from '../../hooks/useFrameGesture';
import { imageErrorText, useImagePicker } from '../../hooks/useImagePicker';
import { trackEvent } from '../../utils/analytics';
import { isAnimatedImage, MAX_IMAGE_BYTES, processImageToBlob } from '../../utils/file';
import { coverBox, cropRect, movePose, REST, type Point, type Pose } from '../../utils/imageViewport';
import FullscreenLayer from './FullscreenLayer';
import './ImageCropDialog.css';

const MAX_ZOOM = 4;
const CENTER: Point = { x: 0, y: 0 };

/** 从哪里打开的裁剪。会随统计上报，只能是这里写死的几个 */
export type CropPlace = '角色头像' | '我的头像' | '专属头像' | 'Spark 头像' | '群头像' | '群友头像' | '剧场人物' | '店员头像'
    | '悬浮球' | '应用图标' | '主屏幕图标' | '自定义应用图标' | '桌宠背景';

export interface CropOptions {
    /** 画框宽高比，默认 1 */
    aspect?: number;
    /** 圆形遮罩，只影响预览，存下来的仍是方图 */
    round?: boolean;
    /** 成品长边上限，原图不够大时不放大 */
    maxSize?: number;
    /** 给出底色时透明处垫成这个颜色；不给则有透明存 PNG、没有存 JPEG */
    background?: string;
    /** 是否提供「使用原图」。关掉后动图也按第一帧裁剪 */
    allowOriginal?: boolean;
}

function hasAlpha(ctx: CanvasRenderingContext2D) {
    const { data } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
    return false;
}

async function exportCrop(img: HTMLImageElement, pose: Pose, aspect: number, maxSize: number, background?: string): Promise<Blob> {
    const { naturalWidth: width, naturalHeight: height } = img;
    const exact = cropRect(width, height, pose, coverBox(width, height, aspect));
    // 取整到像素：差一点点小数，边上会混进半透明，被当成透明图
    const x = Math.max(0, Math.round(exact.x)), y = Math.max(0, Math.round(exact.y));
    const w = Math.max(1, Math.min(width - x, Math.round(exact.width))), h = Math.max(1, Math.min(height - y, Math.round(exact.height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(Math.min(w, aspect >= 1 ? maxSize : maxSize * aspect)));
    canvas.height = Math.max(1, Math.round(canvas.width / aspect));
    try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法绘制图片');
        ctx.imageSmoothingQuality = 'high';
        if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
        // 不用 WebP：Safari 不能编码，会悄悄换成体积更大的 PNG
        const type = !background && hasAlpha(ctx) ? 'image/png' : 'image/jpeg';
        return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片压缩失败')), type, 0.88));
    } finally { canvas.width = canvas.height = 0; }
}

async function originalOf(file: Blob, animated: boolean) {
    if (animated && file.size > MAX_IMAGE_BYTES) throw new Error('图片不能超过 50 MB');
    return animated ? file : processImageToBlob(file);
}

/** 选图后拖动、缩放再确认。onDone 失败时留在这一页显示原因，成功后自动关闭。 */
export default function ImageCropDialog({ place, file, onDone, onClose, aspect = 1, round = false, maxSize = 1024, background, allowOriginal = true }: CropOptions & {
    place: CropPlace; file: Blob; onDone: (blob: Blob) => unknown; onClose: () => void;
}) {
    const frame = useRef<HTMLDivElement>(null), photo = useRef<HTMLImageElement>(null);
    const [src, setSrc] = useState('');
    const [animated, setAnimated] = useState<boolean>();
    const [size, setSize] = useState<{ width: number; height: number } | null>(null);
    const [pose, setPose] = useState<Pose>(REST);
    const unreadable = useRef(false);
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    useEffect(() => {
        let active = true;
        const url = URL.createObjectURL(file);
        setSrc(url); setSize(null); setPose(REST); setError('');
        if (allowOriginal) isAnimatedImage(file).then(value => { if (active) setAnimated(value); }, reason => {
            console.warn('[image-crop] 无法判断是否为动图，按静态图处理', reason);
            if (active) setAnimated(false);
        }); else setAnimated(false);
        return () => { active = false; URL.revokeObjectURL(url); };
    }, [file, allowOriginal]);

    const ready = !!size && animated !== undefined && !busy;
    const editable = ready && !animated;
    const box = size ? coverBox(size.width, size.height, aspect) : { w: 100, h: 100 };
    const move = (factor: number, from: Point, to: Point) => { if (editable) setPose(now => movePose(now, factor, from, to, box, MAX_ZOOM)); };
    const drag = useFrameGesture(frame, () => {}, move);

    const finish = async (result: '裁剪' | '使用原图', make: () => Promise<Blob>) => {
        if (!ready) return;
        setBusy(true); setError('');
        try { await onDone(await make()); }
        catch (reason) {
            trackEvent('调整图片', { 位置: place, 结果: '失败', 原因: '处理或保存' });
            console.warn(`[image-crop] ${place}处理或保存失败`, { type: file.type, size: file.size }, reason);
            setError(imageErrorText(reason)); setBusy(false);
            return;
        }
        trackEvent('调整图片', { 位置: place, 结果: result });
        onClose();
    };
    const reject = () => {
        unreadable.current = true;
        trackEvent('调整图片', { 位置: place, 结果: '失败', 原因: '无法打开' });
        console.warn(`[image-crop] ${place}图片无法打开`, { type: file.type, size: file.size });
        setError('图片无法打开，请更换为 JPG 或 PNG 图片');
    };
    const cancel = () => {
        if (busy) return;
        // 打不开的图只能从这里退出，已经记过失败
        if (!unreadable.current) trackEvent('调整图片', { 位置: place, 结果: '取消' });
        onClose();
    };
    const keepOriginal = () => void finish('使用原图', () => originalOf(file, !!animated));

    return <FullscreenLayer label="调整图片" onClose={cancel}>
        <header><button type="button" className="icon-button" disabled={busy} onClick={cancel} aria-label="取消"><X size={24} /></button></header>
        <div className="image-crop-area" onPointerDown={event => { if (editable) drag.start(event, 'background', CENTER); }} {...drag.handlers}>
            <div ref={frame} className="image-crop-frame" data-round={round || undefined} style={{ aspectRatio: aspect, '--crop-aspect': aspect } as React.CSSProperties}
                tabIndex={editable ? 0 : -1} role="group" aria-label="图片位置，可用方向键移动" onKeyDown={event => {
                    const step = event.shiftKey ? 10 : 2;
                    const by = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } }[event.key];
                    if (by) { event.preventDefault(); move(1, CENTER, by); }
                }}>
                <div style={{ transform: `translate(${pose.x}%, ${pose.y}%) scale(${pose.scale})` }}>
                    {src && <img ref={photo} src={src} alt="" draggable={false} style={{ width: `${box.w}%`, height: `${box.h}%`, left: `${(100 - box.w) / 2}%`, top: `${(100 - box.h) / 2}%`, visibility: size ? 'visible' : 'hidden' }}
                        onLoad={event => {
                            const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
                            if (width && height) setSize({ width, height }); else reject();
                        }}
                        onError={reject} />}
                </div>
            </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <footer className="image-crop-actions">
            {animated ? <p>动图不支持裁剪</p> : <label>缩放
                <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={pose.scale} disabled={!editable}
                    onChange={event => move(Number(event.target.value) / pose.scale, CENTER, CENTER)} /></label>}
            <div>
                {allowOriginal && <button type="button" disabled={!ready} onClick={keepOriginal} className={animated ? 'is-primary' : undefined}>使用原图</button>}
                {!animated && <button type="button" className="is-primary" disabled={!editable}
                    onClick={() => void finish('裁剪', () => exportCrop(photo.current!, pose, aspect, maxSize, background))}>{busy ? '处理中…' : '确定'}</button>}
            </div>
        </footer>
    </FullscreenLayer>;
}

/** 有透明区域的图。图标用：裁成方块会毁掉透明图标自己的轮廓。 */
async function isTransparent(file: Blob): Promise<boolean> {
    if (!/^image\/(png|webp|avif|svg\+xml)$/.test(file.type)) return false;
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve(); img.onerror = () => reject(new Error('图片无法打开，请更换为 JPG 或 PNG 图片')); img.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('无法绘制图片');
        ctx.drawImage(img, 0, 0, 64, 64);
        return hasAlpha(ctx);
    } finally { URL.revokeObjectURL(url); }
}

/** 选图后先裁剪再交出成品。element 要一直挂着，见 useImagePicker。 */
export function useCropPicker(place: CropPlace, onDone: (blob: Blob) => unknown, { skipTransparent, onError, ...options }: CropOptions & {
    /** 透明图不裁，直接交出原文件 */
    skipTransparent?: boolean; onError?: (message: string) => void;
} = {}) {
    const [file, setFile] = useState<File | null>(null);
    const picker = useImagePicker(place, async next => {
        if (skipTransparent && await isTransparent(next)) await onDone(next); else setFile(next);
    }, { onError });
    return {
        open: picker.open,
        reading: picker.reading,
        element: <>{picker.input}{file && <ImageCropDialog {...options} place={place} file={file} onDone={onDone} onClose={() => setFile(null)} />}</>,
    };
}
