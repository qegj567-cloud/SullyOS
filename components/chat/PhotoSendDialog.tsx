import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import BackButton from '../os/BackButton';
import Checkbox from '../os/Checkbox';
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
const PAGE_BUTTON = 'absolute top-1/2 -translate-y-1/2 hidden [@media(hover:hover)]:flex w-10 h-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25';

function PhotoViewer({ urls, files, originals, onToggle, onClose }: {
    urls: string[]; files: File[]; originals: boolean[];
    onToggle: (index: number, next: boolean) => void; onClose: () => void;
}) {
    const [index, setIndex] = useState(0);
    const pager = useRef<HTMLDivElement>(null);
    useLocalBackHandler(() => { onClose(); return true; }, 71);
    useLayoutEffect(() => { pager.current?.focus(); }, []);
    const current = Math.min(index, files.length - 1);
    const goTo = (next: number) => { const el = pager.current; el?.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' }); };
    return <div role="dialog" aria-modal="true" aria-label="预览图片" className="fixed inset-0 z-[10000] bg-black flex flex-col text-white">
        <div className="flex items-center justify-between px-4 pb-2" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 8px)' }}>
            <BackButton onClick={onClose} className="hover:bg-white/10" />
            {files.length > 1 && <span className="text-sm tabular-nums">{current + 1} / {files.length}</span>}
            <span className="w-10" />
        </div>
        <div className="relative flex-1 min-h-0">
            <div ref={pager} tabIndex={-1} onScroll={e => setIndex(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
                className="absolute inset-0 flex overflow-x-auto overflow-y-hidden snap-x snap-mandatory overscroll-x-contain no-scrollbar outline-none">
                {urls.map((url, i) => <div key={url} className="w-full h-full shrink-0 snap-center snap-always flex items-center justify-center p-2">
                    <img src={url} alt={`第 ${i + 1} 张`} className="max-w-full max-h-full object-contain" />
                </div>)}
            </div>
            {/* 鼠标没法横向拖动，有悬停能力的设备才露出翻页键；触屏直接左右滑 */}
            {current > 0 && <button type="button" aria-label="上一张" onClick={() => goTo(current - 1)} className={`${PAGE_BUTTON} left-3`}><CaretLeft size={20} weight="bold" /></button>}
            {current < files.length - 1 && <button type="button" aria-label="下一张" onClick={() => goTo(current + 1)} className={`${PAGE_BUTTON} right-3`}><CaretRight size={20} weight="bold" /></button>}
        </div>
        <div className="flex items-center justify-between px-5 pt-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)' }}>
            <label className="flex items-center gap-2 text-sm">
                <Switch size="sm" checked={originals[current]} onChange={next => onToggle(current, next)} />原图
                <span className="text-xs text-white/60">{formatBytes(files[current]?.size)}</span>
            </label>
            <button type="button" onClick={onClose} className="px-4 py-1.5 rounded-full bg-white/15 text-sm">完成</button>
        </div>
    </div>;
}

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
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    useLocalBackHandler(() => { if (!busy) onClose(); return true; }, 70, !viewing);
    const originalCount = originals.filter(Boolean).length;
    const allOriginal = originalCount === files.length;
    const multiple = files.length > 1;
    return createPortal(<>{confirmDialog}<div role="dialog" aria-modal="true" aria-label="发送相册图片" className="fixed inset-0 z-[9999] bg-black/40 flex items-center justify-center p-5 text-slate-800">
        <div className="bg-white rounded-2xl p-5 w-full max-w-sm space-y-4 [color-scheme:light]">
            <h2 className="font-bold">{multiple ? `发送 ${files.length} 张图片` : '发送相册图片'}</h2>
            <button type="button" aria-label="预览图片" onClick={() => setViewing(true)} className="relative mx-auto mt-3 mb-9 block w-36 h-36 active:scale-95 transition-transform">
                {urls.slice(1, 1 + SPREAD.length).map((url, i) => <img key={url} src={url} alt="" draggable={false}
                    className="absolute inset-0 w-full h-full object-cover rounded-xl border-4 border-white bg-slate-100 shadow-md"
                    style={{ transform: `translate(${SPREAD[i].x}px, ${SPREAD[i].y}px) rotate(${SPREAD[i].r}deg)` }} />).reverse()}
                {urls[0] && <img src={urls[0]} alt="" draggable={false} className="relative w-full h-full object-cover rounded-xl border-4 border-white bg-slate-100 shadow-lg" />}
                {multiple && <span className="absolute -right-2 -top-2 min-w-[1.5rem] h-6 px-1.5 rounded-full bg-primary-fill text-on-primary text-xs font-bold flex items-center justify-center shadow">{files.length}</span>}
            </button>
            {truncated && <p className="text-xs text-amber-600">一次最多 {MAX_ALBUM_PHOTOS} 张，已选前 {MAX_ALBUM_PHOTOS} 张。</p>}
            <label className="flex items-center gap-2">
                <Switch size="sm" checked={allOriginal} disabled={busy} onChange={next => setOriginals(files.map(() => next))} />发送原图
                {multiple && originalCount > 0 && !allOriginal && <span className="text-xs text-slate-500 tabular-nums">{originalCount}/{files.length}</span>}
            </label>
            <p className="text-xs text-slate-500">{multiple ? '默认压缩后发送。点击图片可逐张选择原图。' : '默认压缩后发送，原图保留文件原始画质。'}</p>
            <div className="flex gap-3"><button disabled={busy} onClick={onClose} className="flex-1 py-2 rounded-xl bg-slate-100">取消</button><button disabled={busy} className="flex-1 py-2 rounded-xl bg-primary-fill hover:bg-primary-fill-focus text-on-primary" onClick={async () => {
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
    {viewing && <PhotoViewer urls={urls} files={files} originals={originals} onClose={() => setViewing(false)}
        onToggle={(index, next) => setOriginals(prev => prev.map((value, i) => i === index ? next : value))} />}
    </>, document.body);
}
