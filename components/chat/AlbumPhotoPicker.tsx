import React, { useLayoutEffect, useRef, useState } from 'react';
import PhotoSendDialog from './PhotoSendDialog';
import { MAX_ALBUM_PHOTOS, trackAlbumPhotoSend } from '../../utils/albumPhotoSend';

/** 聊天相册选图：隐藏的多选 input + 发送确认框，私聊和群聊共用。input 由外部 ref 拉起。 */
export default function AlbumPhotoPicker({ inputRef, onImageSelect }: {
    inputRef: React.RefObject<HTMLInputElement>;
    onImageSelect: (file: File, original: boolean) => void | Promise<void>;
}) {
    const [pending, setPending] = useState<{ files: File[]; truncated: boolean } | null>(null);
    // 逐张发送时每次都取最新的发送函数：前一张发完后引用回复、消息列表已经刷新，
    // 用点「发送」那一刻的旧闭包会让每张图都带上同一条引用。
    const latestSelect = useRef(onImageSelect);
    useLayoutEffect(() => { latestSelect.current = onImageSelect; });
    const sendAll = async (files: File[], originals: boolean[]) => {
        trackAlbumPhotoSend(originals);
        for (let i = 0; i < files.length; i++) await latestSelect.current(files[i], originals[i]);
    };
    return <>
        <input type="file" ref={inputRef} className="hidden" accept="image/*" multiple onChange={e => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            if (files.length) setPending({ files: files.slice(0, MAX_ALBUM_PHOTOS), truncated: files.length > MAX_ALBUM_PHOTOS });
        }} />
        {pending && <PhotoSendDialog files={pending.files} truncated={pending.truncated} onClose={() => setPending(null)}
            onSend={originals => { const { files } = pending; setPending(null); void sendAll(files, originals); }} />}
    </>;
}
