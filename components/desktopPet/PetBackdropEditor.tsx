import React, {useRef, useState} from 'react';
import {CaretLeft, ImageSquare} from '@phosphor-icons/react';
import {imageErrorText, useImagePicker} from '../../hooks/useImagePicker';
import {blobToDataUrl, dataUrlToBlob} from '../../utils/blobRef';
import ImageCropDialog from '../os/ImageCropDialog';
import './petBackdropEditor.css';

interface Props {
    initial: string | null;
    save: (data: string | null) => Promise<void>;
    close: () => void;
}

export default function PetBackdropEditor({initial, save, close}: Props) {
    const [photo, setPhoto] = useState<Blob | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const closed = useRef(false);
    const picker = useImagePicker('桌宠背景', file => {
        if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name)) throw new Error('请选择 JPG、PNG 或其他照片格式。');
        setError('');
        setPhoto(file);
    }, {accept: 'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif', onError: setError});
    const reset = async () => {
        if (saving) return;
        setSaving(true);
        setError('');
        try {
            await save(null);
            close();
        } catch (reason) {
            console.warn('[pet] 恢复默认背景失败', reason);
            setError(imageErrorText(reason));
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
            {picker.input}
            {initial ? <img className="pte-photo" src={initial} alt="当前背景"/> : (
                <button className="pte-empty" type="button" onClick={picker.open}>
                    <ImageSquare size={38} weight="duotone"/>添加背景图
                </button>
            )}
            <div className="pte-actions">
                <button type="button" disabled={saving} onClick={picker.open}>选择图片</button>
                {initial && <button type="button" disabled={saving} onClick={() => setPhoto(dataUrlToBlob(initial))}>调整位置</button>}
                {initial && <button type="button" disabled={saving} onClick={() => void reset()}>恢复默认</button>}
            </div>
            {error && <p role="alert">{error}</p>}
            {/* 舞台固定 390:540，背景只收 JPEG 和 WebP，所以垫底色、不提供原图 */}
            {photo && <ImageCropDialog place="桌宠背景" file={photo} aspect={390 / 540} maxSize={1620} background="#f9f8ff" allowOriginal={false}
                onDone={async blob => { await save(await blobToDataUrl(blob)); closed.current = true; }}
                onClose={() => { setPhoto(null); if (closed.current) close(); }}/>}
        </div>
    );
}
