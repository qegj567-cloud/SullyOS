import type { StickerData } from '../types';
import { twemojiRemoteUrl, twemojiUrl } from './twemoji';

const DEFAULT_CODES = [
    '2728', '1f496', '1f338', '1f380', '1f370', '1f431', '1f436', '2601', '1f319', '2b50',
    '1f3b5', '1f33f', '1f353', '1f9f8', '1f388', '1f48c', '1f4a4', '1f97a', '1f621', '1f62d',
];

/** 贴纸面板的默认贴纸。选中后地址写进日记和备份，所以是外部地址，显示时过一遍 stickerImageUrl。 */
export const DEFAULT_STICKERS = DEFAULT_CODES.map(twemojiRemoteUrl);

const bundled = new Map(DEFAULT_CODES.map(code => [twemojiRemoteUrl(code), twemojiUrl(code)]));
/** 默认贴纸换成随应用发布的图，用户自己导入的原样返回。旧日记里的云朵存成了带 fe0f 的文件名，一并认。 */
export const stickerImageUrl = (url: string): string => bundled.get(url.replace(/-fe0f\.png$/, '.png')) ?? url;

/** 回信页带贴纸时，正文只排到页高的这个百分比，下面一条留给贴纸 */
export const REPLY_STICKER_STRIP_TOP = 84;

/** 回信附带的贴纸：横向均分后各自随机偏移，落在页脚那一条里，不压正文。 */
export const placeReplyStickers = (urls: string[]): StickerData[] => urls.map((url, i) => ({
    id: `st-${Math.random()}`,
    url,
    x: 10 + (i + 0.3 + Math.random() * 0.4) * 80 / urls.length,
    y: 90 + Math.random() * 3,
    rotation: (Math.random() - 0.5) * 40,
    scale: 1.0,
}));
