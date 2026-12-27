// @vitest-environment jsdom
// 内置角色的出厂图片必须取自应用自带的文件，不依赖外部图床；取不到时不能露出裂图图标。
import { existsSync, readFileSync } from 'node:fs';
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    theme: {}, apiConfig: {}, registerBackHandler: () => () => {}, addToast: vi.fn(), updateCharacter: vi.fn(),
}) }));
vi.mock('../components/date/DateSettings', () => ({ default: () => null }));
import DateSession from '../components/date/DateSession';
import TokenImg from '../components/os/TokenImg';
import StaticCompanionPortrait from '../components/os/StaticCompanionPortrait';
import { resolveBuiltinSullyAssetUrl } from './builtinSullyAssets';
import { isRoomImageUrl, resolveBuiltinRoomAssetUrl } from './roomTemplateAssets';
import { loadEmojiOriginal } from './emojiOriginals';
import { sampleImageTopTone } from './statusBarToneProbe';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const CDN = 'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/';
// 出厂数据里写着内置角色图片地址的文件。新加的图要么放进包里，要么在这里会挂。
const FACTORY_SOURCES = [
    'context/OSContext.tsx', 'utils/sullyAvatar.ts', 'utils/db.ts',
    'apps/RoomApp.tsx', 'components/os/TamagotchiHome.tsx', 'components/ValentineEvent.tsx',
];

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('内置角色图片随应用发布', () => {
    it.each(FACTORY_SOURCES)('%s 里的地址都落到包内实际存在的文件', source => {
        const text = readFileSync(source, 'utf8');
        const urls = [...new Set(text.match(/https:\/\/[^'"\s]*\/bgm\/SULLY\/[^'"\s]+/g))];
        expect(urls.length).toBeGreaterThan(0);
        for (const url of urls) {
            const local = resolveBuiltinSullyAssetUrl(url);
            expect(local, url).toMatch(/^\/sully\//);
            expect(existsSync('public' + local), url).toBe(true);
        }
    });

    it('跟随部署子路径；用户自己的图和没内置的图原样放行', () => {
        vi.stubEnv('BASE_URL', '/SullyOS/');
        expect(resolveBuiltinSullyAssetUrl(CDN + '01.png')).toBe('/SullyOS/sully/character/01.webp');
        // canary 的 base 是 /canary/；GitHub Pages 是相对 base，按页面所在目录解析
        for (const [base, page] of [['/canary/', '/canary/?openApp=chat'], ['./', '/canary/?openApp=chat']]) {
            vi.stubEnv('BASE_URL', base);
            window.history.replaceState(null, '', page);
            const wall = resolveBuiltinSullyAssetUrl(CDN + 'b.png')!;
            expect(wall).toBe('/canary/sully/character/b.webp');
            expect(isRoomImageUrl(wall)).toBe(true);
            expect(resolveBuiltinRoomAssetUrl('builtin-room-asset://forest-cottage/assets/wall.png', { baseUrl: base }))
                .toBe('/canary/room-templates/forest-cottage/assets/wall.png');
        }
        window.history.replaceState(null, '', '/');
        for (const other of [undefined, '', 'blobref:b_1', 'https://images.example/bgm/SULLY/01.png', CDN + '001.png', CDN + '01.png?x=1']) {
            expect(resolveBuiltinSullyAssetUrl(other)).toBeUndefined();
        }
    });

    it('表情从包内取，不请求外部图床', async () => {
        const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
        vi.stubGlobal('fetch', fetchMock);
        await loadEmojiOriginal(CDN + 'night.png');
        expect((fetchMock.mock.calls as unknown[][]).map(call => call[0])).toEqual(['/sully/character/night.webp']);
    });

    it('默认墙纸换成包内文件后仍按登记的深浅定状态栏', async () => {
        await expect(sampleImageTopTone(resolveBuiltinSullyAssetUrl(CDN + 'b.png')!)).resolves.toBe('light');
    });
});

describe('立绘加载失败', () => {
    let host: HTMLDivElement;
    let view: Root;
    beforeEach(() => {
        host = document.body.appendChild(document.createElement('div'));
        view = createRoot(host);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => { act(() => view.unmount()); host.remove(); });
    const show = (props: ComponentProps<typeof TokenImg>) => act(() => view.render(createElement(TokenImg, props)));
    const fail = () => act(() => { host.querySelector('img')!.dispatchEvent(new Event('error')); });

    it('内置立绘首帧就是包内地址', () => {
        show({ value: CDN + '01.png' });
        expect(host.querySelector('img')!.getAttribute('src')).toBe('/sully/character/01.webp');
    });

    it('隐藏裂图并通知调用方，换图或重新进入时重新加载，日志不带完整地址', () => {
        const onError = vi.fn();
        const value = 'https://img.example/a.png?token=secret';
        show({ value, hideOnError: true, onError });
        fail();
        expect(host.querySelector('img')).toBeNull();
        expect(onError).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).toContain('img.example');
        expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('secret');

        show({ value: 'https://img.example/b.png', hideOnError: true });
        expect(host.querySelector('img')!.getAttribute('src')).toBe('https://img.example/b.png');
        fail();
        act(() => view.render(null));
        show({ value: 'https://img.example/b.png', hideOnError: true });
        expect(host.querySelector('img')).not.toBeNull();
    });

    it('见面里立绘取不到时回落到圆形头像，头像也取不到就都不显示', async () => {
        const char = { id: 'c', name: '小明', avatar: 'https://img.example/head.png', sprites: { normal: 'https://img.example/n.png' } };
        await act(async () => view.render(createElement(DateSession, {
            char, userProfile: { name: '用户' }, encounterId: 'e', peekStatus: '', messages: [],
            onSendMessage: async () => '', onReroll: async () => '', onExit: () => {}, onEditMessage: () => {},
            onDeleteMessage: () => {}, onDeleteMessages: async () => {}, onSettings: () => {},
        } as any)));
        const shown = () => [...host.querySelectorAll('img')].map(img => img.getAttribute('src'));
        expect(shown()).toEqual([char.sprites.normal]);
        fail();
        expect(shown()).toEqual([char.avatar]);
        fail();
        expect(shown()).toEqual([]);
    });

    it('陪伴形象换成文字占位', () => {
        act(() => view.render(createElement(StaticCompanionPortrait, { value: 'https://img.example/a.png', characterName: '小明' })));
        fail();
        expect(host.querySelector('img')).toBeNull();
        expect(host.textContent).toContain('图片无法加载');
    });
});
