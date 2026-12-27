// @vitest-environment jsdom
// iOS 包的页面来源是 capacitor://localhost。随应用发布的图在这里也要换成 / 开头的站内路径：
// 带 capacitor:// 的完整地址通不过各处「http 或 / 开头才是图片」的判断，墙纸会被当成渐变串而不显示。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import TokenImg from '../components/os/TokenImg';
import { MessageImage } from '../components/chat/chatMedia';
import { isImageValue } from './blobRef';
import { isRoomImageUrl, resolveBuiltinRoomAssetUrl } from './roomTemplateAssets';
import { resolveBuiltinSullyAssetUrl } from './builtinSullyAssets';
import { loadEmojiOriginal } from './emojiOriginals';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const CDN = 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/';

beforeEach(() => { vi.stubGlobal('location', new URL('capacitor://localhost/')); });
afterEach(() => { vi.unstubAllGlobals(); });

const IMAGES = [
    ['墙纸', CDN + 'b.png', '/sully/character/b.webp'],
    ['家具', CDN + 'BED.png', '/sully/character/BED.webp'],
    ['见面立绘', CDN + '01.png', '/sully/character/01.webp'],
    ['Q 版形象', CDN + 'S2.png', '/sully/character/S2.webp'],
    ['表情', CDN + 'night.png', '/sully/character/night.webp'],
    ['头像', CDN + 'head.png', '/sully/head.png'],
    ['样板房墙纸', 'builtin-room-asset://forest-cottage/assets/wall.png', '/room-templates/forest-cottage/assets/wall.png'],
    ['旧存档里的样板房墙纸', 'capacitor://localhost/room-templates/blue-minimal/assets/wall.png', '/room-templates/blue-minimal/assets/wall.png'],
];

it.each(IMAGES)('%s 在 iOS 包里换成站内路径，各处都认作图片', (_name, stored, path) => {
    expect(window.location.protocol).toBe('capacitor:');
    const url = resolveBuiltinSullyAssetUrl(stored) ?? resolveBuiltinRoomAssetUrl(stored)!;
    expect(url).toBe(path);
    expect(isRoomImageUrl(url)).toBe(true);
    expect(isImageValue(url)).toBe(true);
    expect(new URL(url, window.location.href).href).toBe('capacitor://localhost' + path);

    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(createElement('div', null,
        createElement(TokenImg, { value: stored }), createElement(MessageImage, { value: stored, eager: true }))));
    expect([...host.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual([path, path]);
    // 能放进墙纸用的 CSS 简写；写法无效时浏览器会丢掉整条声明
    const wall = document.createElement('div');
    wall.style.backgroundImage = `url(${url})`;
    expect(wall.style.backgroundImage).toContain(path);
    act(() => root.unmount());
});

it('渐变墙仍按 CSS 处理', () => {
    expect(isRoomImageUrl('radial-gradient(circle, #fff, #eee)')).toBe(false);
    expect(isRoomImageUrl('#fff')).toBe(false);
});

it('表情原图从安装包取，默认墙纸的状态栏深浅查得到', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    await loadEmojiOriginal(CDN + 'night.png');
    expect((fetchMock.mock.calls as unknown[][])[0][0]).toBe('/sully/character/night.webp');
    vi.resetModules();
    const probe = await import('./statusBarToneProbe');
    await expect(probe.sampleImageTopTone('/sully/character/b.webp')).resolves.toBe('light');
});
