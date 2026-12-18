import { trackEvent } from './analytics';

/** 聊天相册一次最多发送的张数。 */
export const MAX_ALBUM_PHOTOS = 10;

/** 发送相册图片：只报张数档位和原图比例，取值都是写死的字面量，不碰文件名、尺寸或内容。 */
export function trackAlbumPhotoSend(originals: boolean[]) {
    const count = originals.length;
    if (!count) return;
    const originalCount = originals.filter(Boolean).length;
    trackEvent('发送相册图片', {
        张数: count === 1 ? '1张' : count <= 4 ? '2到4张' : '5到10张',
        原图: originalCount === 0 ? '无' : originalCount === count ? '全部' : '部分',
    });
}
