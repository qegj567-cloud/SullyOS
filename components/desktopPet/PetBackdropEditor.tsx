import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {CaretLeft, ImageSquare} from '@phosphor-icons/react';
import './petBackdropEditor.css';

interface Props {
    initial: string | null;
    save: (data: string | null) => Promise<void>;
    close: () => void;
}

const WIDTH = 390, HEIGHT = 540;
const centered = {x: 0, y: 0, zoom: 100};
type Crop = typeof centered;

// Use the same stage coordinates for a small preview and the full-resolution export.
function scaleFor(photo: HTMLImageElement, zoom: number) {
    return Math.max(WIDTH / photo.naturalWidth, HEIGHT / photo.naturalHeight) * zoom / 100;
}

function constrain(photo: HTMLImageElement, {x, y, zoom}: Crop): Crop {
    const scale = scaleFor(photo, zoom);
    const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));
    return {
        x: clamp(x, Math.max(0, (photo.naturalWidth * scale - WIDTH) / 2)),
        y: clamp(y, Math.max(0, (photo.naturalHeight * scale - HEIGHT) / 2)),
        zoom,
    };
}

function paint(canvas: HTMLCanvasElement, photo: HTMLImageElement, crop: Crop) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法绘制图片');
    const scale = scaleFor(photo, crop.zoom);
    const w = WIDTH / scale, h = HEIGHT / scale;
    const sx = (photo.naturalWidth - w) / 2 - crop.x / scale;
    const sy = (photo.naturalHeight - h) / 2 - crop.y / scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#f9f8ff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(photo, sx, sy, w, h, 0, 0, canvas.width, canvas.height);
}

async function exportCrop(photo: HTMLImageElement, crop: Crop): Promise<string> {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH * 3;
    canvas.height = HEIGHT * 3;
    try {
        paint(canvas, photo, crop);
        const encode = (mime: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, mime, .88));
        let blob = await encode('image/webp');
        // WebKit can return PNG when the requested encoder is unavailable.
        if (blob?.type !== 'image/webp') blob = await encode('image/jpeg');
        if (!blob) throw new Error('无法压缩图片');
        return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    } finally {
        canvas.width = canvas.height = 0;
    }
}

export default function PetBackdropEditor({initial, save, close}: Props) {
    const input = useRef<HTMLInputElement>(null);
    const preview = useRef<HTMLCanvasElement>(null);
    const drag = useRef<{id: number; x: number; y: number; start: Crop; unit: number} | null>(null);
    const [file, setFile] = useState<File | null>(null);
    const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
    const [crop, setCrop] = useState(centered);
    const [loading, setLoading] = useState(!!initial);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!file && !initial) return;
        const url = file ? URL.createObjectURL(file) : initial!;
        const img = new Image();
        let active = true;
        setLoading(true);
        setError('');
        img.onload = () => {
            if (!active) return;
            setPhoto(img);
            setCrop(centered);
            setLoading(false);
        };
        img.onerror = () => {
            if (!active) return;
            setLoading(false);
            setError('图片无法打开，请更换为 JPG 或 PNG 图片。');
        };
        img.src = url;
        return () => {
            active = false;
            img.onload = img.onerror = null;
            if (file) URL.revokeObjectURL(url);
        };
    }, [file, initial]);

    useLayoutEffect(() => {
        if (photo && preview.current) paint(preview.current, photo, crop);
    }, [photo, crop]);

    const commit = async (reset: boolean) => {
        if (saving || loading || (!photo && !reset)) return;
        setSaving(true);
        setError('');
        try {
            const unchanged = !file && crop.zoom === 100 && !crop.x && !crop.y;
            const data = reset ? null : unchanged ? initial : await exportCrop(photo!, crop);
            await save(data);
            close();
        } catch {
            setError('背景保存失败，请重试。');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="pet-tide-editor" data-pet-private>
            <header>
                <button type="button" aria-label="返回更多" disabled={saving} onClick={close}>
                    <CaretLeft size={22} weight="bold"/>
                </button>
                <h2>更换背景</h2>
            </header>
            <input hidden type="file" ref={input} accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif"
                onChange={event => {
                    const next = event.target.files?.[0];
                    event.target.value = '';
                    if (!next) return;
                    if (next.type === 'image/svg+xml' || /\.svgz?$/i.test(next.name)) {
                        setError('请选择 JPG、PNG 或其他照片格式。');
                        return;
                    }
                    setFile(next);
                }}/>
            {photo ? (
                <canvas ref={preview} width={WIDTH} height={HEIGHT} tabIndex={0}
                    aria-label="背景预览，拖动或用方向键调整位置"
                    onPointerDown={event => {
                        if (!event.isPrimary || event.button !== 0 || saving || loading) return;
                        const node = event.currentTarget;
                        node.setPointerCapture(event.pointerId);
                        drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY,
                            start: crop, unit: WIDTH / node.getBoundingClientRect().width};
                    }}
                    onPointerMove={event => {
                        const d = drag.current;
                        if (!d || d.id !== event.pointerId) return;
                        setCrop(constrain(photo, {
                            x: d.start.x + (event.clientX - d.x) * d.unit,
                            y: d.start.y + (event.clientY - d.y) * d.unit,
                            zoom: d.start.zoom,
                        }));
                    }}
                    onLostPointerCapture={() => {drag.current = null;}}
                    onKeyDown={event => {
                        const steps: Record<string, number[]> = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
                        const delta = steps[event.key];
                        if (!delta || saving || loading) return;
                        event.preventDefault();
                        const step = event.shiftKey ? 20 : 4;
                        setCrop(prev => constrain(photo, {...prev, x: prev.x + delta[0] * step, y: prev.y + delta[1] * step}));
                    }}/>
            ) : (
                <button className="pte-empty" type="button" disabled={loading || saving} onClick={() => input.current?.click()}>
                    <ImageSquare size={38} weight="duotone"/>
                    {loading ? '读取中…' : '添加背景图'}
                </button>
            )}
            {photo && <>
                <p>{loading ? '读取中…' : '拖动图片调整位置'}</p>
                <label>缩放
                    <input type="range" aria-label="缩放背景" min="100" max="350" value={crop.zoom}
                        disabled={saving || loading} onChange={event => {
                            const zoom = Number(event.target.value);
                            setCrop(prev => constrain(photo, {zoom, x: prev.x * zoom / prev.zoom, y: prev.y * zoom / prev.zoom}));
                        }}/>
                    <output>{crop.zoom}%</output>
                </label>
            </>}
            <div className="pte-actions">
                <button type="button" disabled={loading || saving} onClick={() => input.current?.click()}>选择图片</button>
                <button type="button" disabled={loading || saving || (!initial && !photo)} onClick={() => void commit(true)}>恢复默认</button>
            </div>
            {error && <p role="alert">{error}</p>}
            <button type="button" className="pte-apply" disabled={saving || loading || !photo} onClick={() => void commit(false)}>
                {saving ? '保存中…' : '确认使用'}
            </button>
        </div>
    );
}
