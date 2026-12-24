import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Checkbox from '../os/Checkbox';
import ImageViewer from '../os/ImageViewer';
import Switch from '../os/Switch';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { formatBytes } from '../../utils/format';
import { MAX_ALBUM_PHOTOS } from '../../utils/albumPhotoSend';

// 提醒内容是一次性交给确认框的节点，勾选状态只能放在自己的组件里
function DontRemindAgain({ onChange }: { onChange: (next: boolean) => void }) {
    const [checked, setChecked] = useState(false);
    return <Checkbox checked={checked} label="不再提示" onChange={next => { setChecked(next); onChange(next); }} />;
}

// 叠层预览里压在首图下面的几张：位移和角度写死，最多露出三张
const SPREAD = [{ x: -16, y: 6, r: -9 }, { x: 16, y: 8, r: 8 }, { x: 0, y: 12, r: -3 }];

export default function PhotoSendDialog({ files, truncated, onSend, onClose }: {
    files: File[]; truncated?: boolean; onSend: (originals: boolean[]) => void; onClose: () => void;
}) {
    const [originals, setOriginals] = useState(() => files.map(() => false));
    const [busy, setBusy] = useState(false);
    const [viewing, setViewing] = useState(false);
    // 预览地址放 effect 里建和回收：StrictMode 会先清理一遍再挂载，放 useMemo 会拿到已回收的地址
    const [urls, setUrls] = useState<string[]>([]);
    useEffect(() => {
        const created = files.map(file => URL.createObjectURL(file));
        setUrls(created);
        return () => created.forEach(url => URL.revokeObjectURL(url));
    }, [files]);
    const images = useMemo(() => urls.map(url => ({ sources: [url] })), [urls]);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    useLocalBackHandler(() => { if (!busy) onClose(); return true; }, 70, !viewing);
    const originalCount = originals.filter(Boolean).length;
    const allOriginal = originalCount === files.length;
    const multiple = files.length > 1;
    return createPortal(<>{confirmDialog}<div role="dialog" aria-modal="true" aria-label="发送相册图片" data-chat-dialog="photo-send" className="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center p-5 short:py-3 text-slate-800 sully-chat-dialog-backdrop">
        <div data-chat-dialog="photo-send" className="bg-white rounded-2xl p-5 short:py-3 w-full max-w-sm space-y-4 short:space-y-2 short:max-h-full short:overflow-y-auto [color-scheme:light] sully-chat-dialog">
            <h2 className="font-bold sully-chat-dialog-title">{multiple ? `发送 ${files.length} 张图片` : '发送相册图片'}</h2>
            <button type="button" aria-label="预览图片" onClick={() => setViewing(true)} className="relative mx-auto mt-3 mb-9 short:mt-2 short:mb-5 block w-36 h-36 short:w-28 short:h-28 active:scale-95 transition-transform">
                {urls.slice(1, 1 + SPREAD.length).map((url, i) => <img key={url} src={url} alt="" draggable={false}
                    className="absolute inset-0 w-full h-full object-cover rounded-xl border-4 border-white bg-slate-100 shadow-md sully-chat-dialog-image"
                    style={{ transform: `translate(${SPREAD[i].x}px, ${SPREAD[i].y}px) rotate(${SPREAD[i].r}deg)` }} />).reverse()}
                {urls[0] && <img src={urls[0]} alt="" draggable={false} className="relative w-full h-full object-cover rounded-xl border-4 border-white bg-slate-100 shadow-lg sully-chat-dialog-image" />}
                {multiple && <span className="absolute -right-2 -top-2 min-w-[1.5rem] h-6 px-1.5 rounded-full bg-primary-fill text-on-primary text-xs font-bold flex items-center justify-center shadow sully-chat-dialog-badge">{files.length}</span>}
            </button>
            {truncated && <p className="text-xs text-amber-600 sully-chat-dialog-note">一次最多 {MAX_ALBUM_PHOTOS} 张，已选前 {MAX_ALBUM_PHOTOS} 张。</p>}
            <label className="flex items-center gap-2 sully-chat-dialog-item">
                <Switch size="sm" className="sully-chat-dialog-switch" checked={allOriginal} disabled={busy} onChange={next => setOriginals(files.map(() => next))} />发送原图
                {multiple && originalCount > 0 && !allOriginal && <span className="text-xs text-slate-500 tabular-nums sully-chat-dialog-value">{originalCount}/{files.length}</span>}
            </label>
            <p className="text-xs text-slate-500 sully-chat-dialog-desc">{multiple ? '默认压缩后发送。点击图片可逐张选择原图。' : '默认压缩后发送，原图保留文件原始画质。'}</p>
            <div className="flex gap-3 sully-chat-dialog-footer"><button disabled={busy} onClick={onClose} className="flex-1 py-2 rounded-xl bg-slate-100 sully-chat-dialog-secondary">取消</button><button disabled={busy} className="flex-1 py-2 rounded-xl bg-primary-fill hover:bg-primary-fill-focus text-on-primary sully-chat-dialog-primary" onClick={async () => {
                setBusy(true);
                let skip = false;
                try { skip = localStorage.getItem('chat_original_photo_notice_dismissed') === '1'; } catch { /* Optional preference. */ }
                if (originalCount > 0 && !skip) {
                    let remember = false;
                    const accepted = await requestConfirm({ title: '发送原图提醒', variant: 'warning', confirmText: '仍然发送原图', message: <div className="space-y-3"><p>原图可能造成模型识图 Token 用量暴增，存储占用可能翻倍甚至更多。实际用量取决于图片和模型。</p><DontRemindAgain onChange={next => { remember = next; }} /></div> });
                    if (!accepted) { setBusy(false); return; }
                    if (remember) try { localStorage.setItem('chat_original_photo_notice_dismissed', '1'); } catch { /* Send still works. */ }
                }
                onSend(originals);
            }}>发送</button></div>
        </div>
    </div>
    {viewing && <ImageViewer images={images} saveable={false} onClose={() => setViewing(false)} footer={index => <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm">
            <Switch size="sm" checked={originals[index]} onChange={next => setOriginals(prev => prev.map((value, i) => i === index ? next : value))} />原图
            <span className="text-xs text-white/60">{formatBytes(files[index]?.size)}</span>
        </label>
        <button type="button" onClick={() => setViewing(false)} className="px-4 py-1.5 rounded-full bg-white/15 text-sm">完成</button>
    </div>} />}
    </>, document.body);
}
