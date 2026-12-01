/**
 * 桌面组件共用的进度环 / 进度条。比例、完成度这类数字只画在 canvas 里，不进任何元素属性。
 */
import { useEffect, useRef } from 'react';

/**
 * 进度环 / 进度条。真实桌面上画在 canvas 里：比例算用户数据，不能写进 SVG 属性或内联样式（见 WidgetCard 的 label 注释），
 * canvas 的像素没有选择器读得到。静态预览不跑 effect、canvas 画不出来，用的又是示例数据，所以预览时直接用 SVG / 宽度百分比。
 * fraction 为 null 时只画底轨。
 */
export function WidgetMeter({ shape, fraction, color, trackColor, staticPreview, className = '' }: {
    shape: 'ring' | 'bar';
    fraction: number | null;
    color: string;
    trackColor: string;
    staticPreview: boolean;
    className?: string;
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        if (staticPreview || !canvas) return;
        const draw = () => {
            const { width, height } = canvas.getBoundingClientRect();
            const ctx = width && height ? canvas.getContext('2d') : null;
            if (!ctx) return;
            const dpr = window.devicePixelRatio || 1;
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);
            ctx.lineCap = 'round';
            const value = fraction == null ? 0 : Math.min(1, Math.max(0, fraction));
            const stroke = (style: string, alpha: number, path: () => void) => {
                ctx.globalAlpha = alpha;
                ctx.strokeStyle = style;
                ctx.beginPath();
                path();
                ctx.stroke();
            };
            if (shape === 'ring') {
                const size = Math.min(width, height);
                ctx.lineWidth = Math.max(4, size * 0.11);
                const radius = (size - ctx.lineWidth) / 2;
                const [cx, cy] = [width / 2, height / 2];
                stroke(trackColor, 0.16, () => ctx.arc(cx, cy, radius, 0, Math.PI * 2));
                if (value > 0) stroke(color, 1, () => ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * value));
            } else {
                ctx.lineWidth = height;
                const [start, end, y] = [height / 2, width - height / 2, height / 2];
                stroke(trackColor, 0.16, () => { ctx.moveTo(start, y); ctx.lineTo(end, y); });
                if (value > 0) stroke(color, 1, () => { ctx.moveTo(start, y); ctx.lineTo(start + (end - start) * value, y); });
            }
        };
        draw();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw);
        observer?.observe(canvas);
        return () => observer?.disconnect();
    }, [shape, fraction, color, trackColor, staticPreview]);

    if (staticPreview) {
        const value = Math.min(1, Math.max(0, fraction ?? 0));
        if (shape === 'bar') {
            return (
                <span className={`relative block overflow-hidden rounded-full ${className}`} aria-hidden="true"
                    style={{ background: `color-mix(in srgb, ${trackColor} 16%, transparent)` }}>
                    <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${value * 100}%`, background: color }} />
                </span>
            );
        }
        const circumference = 2 * Math.PI * 44;
        return (
            <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
                <circle cx="50" cy="50" r="44" fill="none" stroke={trackColor} strokeOpacity="0.16" strokeWidth="11" />
                <circle cx="50" cy="50" r="44" fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"
                    strokeDasharray={`${circumference * value} ${circumference}`} transform="rotate(-90 50 50)" />
            </svg>
        );
    }
    return <canvas ref={canvasRef} className={`block ${className}`} aria-hidden="true" />;
}
