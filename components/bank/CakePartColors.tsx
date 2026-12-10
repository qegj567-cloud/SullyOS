import React, { useEffect, useState } from 'react';
import { resolvePatisserieAssetUrl, type PatisseriePartItem } from '../../utils/bankPatisseriePsd';

const palette = [
    ['草莓粉', '#f69fae'], ['奶油黄', '#ffe2a2'], ['薄荷绿', '#a8d8c3'],
    ['香芋紫', '#c5acd9'], ['可可棕', '#aa765d'],
] as const;

export function CakePartColors({ part, label, value, fallback, onChange }: {
    part: PatisseriePartItem;
    label: string;
    value?: string;
    fallback: string;
    onChange: (color?: string) => void;
}) {
    const [original, setOriginal] = useState(fallback);
    useEffect(() => {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 96;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;
            ctx.drawImage(image, 0, 0, 96, 96);
            const pixels = ctx.getImageData(0, 0, 96, 96).data;
            const counts = new Map<number, number>();
            let most = 0;
            let color = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i + 3] < 245) continue;
                const rgb = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
                const count = (counts.get(rgb) || 0) + 1;
                counts.set(rgb, count);
                if (count > most) { most = count; color = rgb; }
            }
            if (most) setOriginal('#' + color.toString(16).padStart(6, '0'));
        };
        image.src = resolvePatisserieAssetUrl(part.src);
        return () => { image.onload = null; };
    }, [part.src]);
    return <div className="atelier-palette" role="group" aria-label={label + '配色'}>
        <button type="button" aria-pressed={!value} onClick={() => onChange()}>原色</button>
        {palette.map(([name, color]) => <button type="button" key={color} title={name} aria-label={name}
            aria-pressed={value === color} style={{backgroundColor: color}} onClick={() => onChange(color)} />)}
        <label>自选色<input type="color" aria-label={part.name + '自选色'} value={value || original}
            onChange={e => onChange(e.target.value)} /></label>
    </div>;
}
