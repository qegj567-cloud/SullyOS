import React, { useEffect, useRef, useState } from 'react';
import { hasEmojiCacheStorage, isRemoteEmoji, loadEmojiOriginal } from '../../utils/emojiOriginals';
import { useBlobRefUrl } from '../../utils/blobRef';
import { MessageImage } from './chatMedia';

type Props = React.ImgHTMLAttributes<HTMLImageElement> & { value: string };
const stickerPlaceholder = (stroke: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><g fill="none" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"><rect x="9" y="10" width="30" height="28" rx="6"/><circle cx="18" cy="19" r="2"/><path d="m11 32 8-8 5 5 5-7 9 11"/></g></svg>`);
const missingSticker = stickerPlaceholder('#969aa2');
// 还没读出图片时 <img> 没有 src，浏览器会露出裂图图标和 alt 文字；先垫一张浅色占位。
const pendingSticker = stickerPlaceholder('#d4d7dc');

function RemoteImage({ value, loading, ...props }: Props) {
    const element = useRef<HTMLImageElement>(null);
    const [source, setSource] = useState<string>();
    useEffect(() => {
        let active = true;
        let objectUrl: string | undefined;
        let observer: IntersectionObserver | undefined;
        const load = async () => {
            observer?.disconnect();
            const { blob } = await loadEmojiOriginal(value);
            if (!active) return;
            try { if (blob) objectUrl = URL.createObjectURL(blob); } catch { /* use the original URL */ }
            setSource(objectUrl ? objectUrl + new URL(value).hash : value);
        };
        if (loading === 'lazy' && element.current && typeof IntersectionObserver !== 'undefined') {
            observer = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) void load();
            }, { rootMargin: '160px' });
            observer.observe(element.current);
        } else { void load(); }
        return () => {
            active = false;
            observer?.disconnect();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [value, loading]);
    return <img ref={element} src={source ?? pendingSticker} loading={loading} {...props} />;
}

/** 本地表情（blobref 令牌、data:）和没有缓存能力时的远程表情。 */
function LocalImage({ value, ...props }: Props) {
    const source = useBlobRefUrl(value);
    return <img src={source || (value ? pendingSticker : missingSticker)} {...props} />;
}

function EmojiImage({ inMessage, eager, ...props }: Props & { inMessage?: boolean; eager?: boolean }) {
    // 本地表情读不出来时同样换成占位，不留裂图。
    const onError: React.ReactEventHandler<HTMLImageElement> = event => {
        const img = event.currentTarget;
        if (img.getAttribute('src') !== missingSticker) {
            img.src = missingSticker;
            if (!img.alt) img.alt = '表情暂不可用';
        }
        props.onError?.(event);
    };
    if (inMessage) return <MessageImage {...props} eager={eager} stickerPlaceholder={pendingSticker} onError={onError} />;
    const Image = isRemoteEmoji(props.value) && hasEmojiCacheStorage() ? RemoteImage : LocalImage;
    return <Image key={props.value} {...props} onError={onError} />;
}

export default React.memo(EmojiImage);
