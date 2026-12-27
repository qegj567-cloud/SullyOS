import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';

/** 识图前的预览：选错图也会产生费用，确认后才发给模型。选图框由调用方挂着，更换图片时预览不关。 */
export default function ImageSendConfirm({ file, title, action = '识别', onSend, onReplace, onClose }: {
    file: File; title: string; action?: string; onSend: () => void; onReplace: () => void; onClose: () => void;
}) {
    const [url, setUrl] = useState('');
    const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
    useLocalBackHandler(() => { onClose(); return true; }, 120);
    useEffect(() => {
        const next = URL.createObjectURL(file);
        setUrl(next);
        setState('loading');
        return () => URL.revokeObjectURL(next);
    }, [file]);

    // React 的点击会沿组件树冒泡到外层面板的遮罩，把面板也关掉
    return createPortal(<div onClick={event => event.stopPropagation()}>
        <Modal isOpen title={title} onClose={onClose} footer={<>
            <button type="button" onClick={onReplace} className={MODAL_SECONDARY_BUTTON_CLASS}>更换图片</button>
            <button type="button" disabled={state !== 'ready'} onClick={onSend} className={MODAL_PRIMARY_BUTTON_CLASS}>{action}</button>
        </>}>
            {state === 'failed'
                ? <p role="alert" className="py-8 text-center text-sm text-red-600">图片无法打开，请更换为 JPG 或 PNG 图片</p>
                : url && <img src={url} alt="所选图片" className="mx-auto max-h-[50vh] max-w-full rounded-xl object-contain"
                    onLoad={() => setState('ready')}
                    onError={() => {
                        console.warn('[image-send] 图片无法打开', { type: file.type, size: file.size });
                        setState('failed');
                    }} />}
        </Modal>
    </div>, document.body);
}
