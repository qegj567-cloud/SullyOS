import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Launcher from '../../apps/Launcher';
import { OSPreviewProvider, DEFAULT_WALLPAPER } from '../../context/OSContext';
import { MusicPreviewProvider } from '../../context/MusicContext';
import { validateBeautyPackage } from '../../utils/beautyShareContract';
import { resolveBlobRefsDeep } from '../../utils/blobRef';
import type { CharacterProfile } from '../../types';
import {BEAUTY_PREVIEW_AVATAR} from '../../utils/beautyPreviewAssets';
import baseCss from '../chat/chatPreview.generated.css?inline';

const noop = () => {};

/** 缩略图的壁纸底：图片地址包成 url()，渐变（默认壁纸就是渐变）原样用，没设壁纸按默认壁纸画。 */
export function sampleWallpaperBackground(wallpaper: unknown): string {
    if (typeof wallpaper !== 'string' || !wallpaper.trim()) return DEFAULT_WALLPAPER;
    if (/^(https?:\/\/|data:image\/|blob:|\/(?!\/))/.test(wallpaper)) return `url(${JSON.stringify(wallpaper)}) center / cover no-repeat`;
    // 只认 CSS 渐变函数开头，免得把任意字符串塞进 style
    if (/^(repeating-)?(linear|radial|conic)-gradient\(/.test(wallpaper.trim())) return wallpaper;
    return '#e5e5e5';
}

/** Render only: React effects, DB reads and real desktop actions never mount. */
export async function renderDesktopDecorationSample(value: unknown, page: number) {
    const result = validateBeautyPackage(value);
    if (result.kind !== 'appearance') return null;
    const data = structuredClone(result.data);
    if (data.theme.skin && !['default', 'animalcrossing'].includes(data.theme.skin)) return null;
    await resolveBlobRefsDeep(data);
    const character = { id: 'preview-character', name: '示例角色', avatar: BEAUTY_PREVIEW_AVATAR } as CharacterProfile;
    const os = {
        theme: data.theme, customIcons: data.customIcons || {}, characters: [character],
        activeCharacterId: character.id, unreadMessages: {}, isDataLoaded: false,
        virtualTime: { hours: 9, minutes: 41 }, openApp: noop, updateTheme: noop,
    } as unknown as React.ComponentProps<typeof OSPreviewProvider>['value'];
    const music = { current: null, playing: false, progress: 0, duration: 0, togglePlay: noop, nextSong: noop, prevSong: noop } as React.ComponentProps<typeof MusicPreviewProvider>['value'];
    const background = sampleWallpaperBackground(data.theme.wallpaper);
    const markup = renderToStaticMarkup(<OSPreviewProvider value={os}><MusicPreviewProvider value={music}>
        <div style={{ width: 360, height: 720, background, position: 'relative' }}>
            <div style={{ position: 'absolute', top: 8, left: 24, right: 24, zIndex: 40, color: data.theme.contentColor || '#fff', fontSize: 11 }}>09:41<span style={{ float: 'right' }}>● ▰</span></div>
            <Launcher staticPreview />
        </div>
    </MusicPreviewProvider></OSPreviewProvider>);
    return { markup, css: `${baseCss}
        .beauty-preview-body{width:360px;height:720px;font:14px/1.5 system-ui;--app-font:system-ui;--chrome-top:24px;--safe-top:0px;--safe-bottom:0px}
        .launcher-pages{overflow-x:hidden!important}
        .launcher-pages>div{display:none!important;content-visibility:visible!important}
        .launcher-pages>div:nth-child(${page + 1}){display:flex!important}
        .launcher-desktop>div[aria-hidden="true"]>div>div{width:6px!important;opacity:.4!important}
        .launcher-desktop>div[aria-hidden="true"]>div:nth-child(${page + 1})>div{width:16px!important;opacity:1!important}
        .launcher-page{pointer-events:auto!important}
        .no-scrollbar{scrollbar-width:none}
        .no-scrollbar::-webkit-scrollbar{display:none}
    ` };
}
