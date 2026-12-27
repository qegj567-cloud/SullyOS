// 看大图与裁剪的手动验收页：横图、竖图、长截图、坏图；从 <dialog> 里打开；各种格式的文件走一遍裁剪。
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OSPreviewProvider } from '../../context/OSContext';
import { useImageViewer, type ViewerImage } from '../../components/os/ImageViewer';
import { useCropPicker } from '../../components/os/ImageCropDialog';

function sample(width: number, height: number, alpha = false) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    if (!alpha) { ctx.fillStyle = '#dce9e4'; ctx.fillRect(0, 0, width, height); }
    for (let y = 0, n = 0; y < height; y += 200) for (let x = 0; x < width; x += 200, n++) {
        ctx.fillStyle = `hsl(${n * 37 % 360} 55% 60%)`; ctx.beginPath(); ctx.arc(x + 100, y + 100, 70, 0, 7); ctx.fill();
        ctx.fillStyle = '#123'; ctx.font = '40px sans-serif'; ctx.fillText(String(n), x + 80, y + 114);
    }
    return canvas.toDataURL('image/png');
}

function App({ toast }: { toast: string }) {
    const { show, viewer } = useImageViewer();
    const dialog = useRef<HTMLDialogElement>(null);
    const [images, setImages] = useState<ViewerImage[]>([]);
    const [result, setResult] = useState<{ url: string; type: string; size: number }>();
    useEffect(() => { setImages([sample(1600, 900), sample(900, 1600), sample(800, 6000), 'blobref:missing'].map(url => ({ sources: [url], name: '样图' }))); }, []);
    const done = (blob: Blob) => setResult({ url: URL.createObjectURL(blob), type: blob.type, size: blob.size });
    const avatar = useCropPicker('我的头像', done, { round: true }), icon = useCropPicker('应用图标', done, { skipTransparent: true });
    const wide = useCropPicker('桌宠背景', done, { aspect: 390 / 540, background: '#f9f8ff', allowOriginal: false, maxSize: 1620 });
    return <><div className="p-6 flex flex-col gap-3 items-start">
        <button id="view" onClick={() => show(images)}>看图</button>
        <button id="dialog" onClick={() => dialog.current!.showModal()}>打开弹窗</button>
        <dialog ref={dialog} className="p-10"><button id="nested" onClick={() => show(images, 1)}>弹窗里看图</button>{viewer}</dialog>
        <button id="avatar" onClick={avatar.open}>头像</button><button id="icon" onClick={icon.open}>图标</button><button id="wide" onClick={wide.open}>背景</button>
        <output id="toast">{toast}</output>
        {result && <><output id="result">{result.type} {result.size}</output><img id="out" src={result.url} alt="" style={{ maxWidth: 200, background: '#f0f' }} /></>}
    </div>{avatar.element}{icon.element}{wide.element}</>;
}

function Shell() {
    const [toast, setToast] = useState('');
    return <OSPreviewProvider value={{ addToast: setToast } as never}><App toast={toast} /></OSPreviewProvider>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Shell /></React.StrictMode>);
