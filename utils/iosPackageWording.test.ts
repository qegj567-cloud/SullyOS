// @vitest-environment jsdom
// 回归守卫：iOS 包和 App Store 构建的界面、预览样例、给模型看的说明不提没带的功能，也不提安卓和浏览器（docs/ios-package.md）。
// 按构建变量重新载入模块，和打包时走的是同一个判断。
import { readFileSync } from 'node:fs';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ closeApp: () => {}, addToast: () => {} }) }));
vi.mock('../components/SullyHelpDesk', () => ({ SullyHelpDesk: () => null }));

const TESTFLIGHT = { VITE_NATIVE_TARGET: 'ios' };
const STORE = { VITE_NATIVE_TARGET: 'ios', VITE_IOS_STORE: '1' };
const build = (env: Record<string, string>) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.resetModules();
};
const noop = () => {};
const textOf = (component: ComponentType<any>, props = {}) => renderToStaticMarkup(createElement(component, props)).replace(/<[^>]+>/g, '');

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('App Store 构建不露出自定义 App', () => {
    it('白框说明里的状态胶囊用中性叫法，取值不变', async () => {
        const { PILLS, WHITEBOX_AI_PROMPT } = await import('./chatWhitebox');
        const { getCollaborationMakerPrompt } = await import('../features/collaboration/makers');
        expect(PILLS.app).toBe('应用生成');
        for (const text of [WHITEBOX_AI_PROMPT, getCollaborationMakerPrompt('whitebox-css')]) {
            expect(text).toContain('app 应用生成');
            expect(text).not.toContain('自定义应用');
        }
    });

    it('装扮预览没有「应用快捷方式」样例，备份带来的旧卡片在选择元素里仍有名字', async () => {
        const load = async () => ({ ...await import('./chatPreviewFixtures'), ...await import('./decorationPreviewScenes'), ...await import('./elementPicker') });
        const css = { parts: { css: '[data-card-kind="app_shortcut_card"]{color:red}' } } as any;
        build(TESTFLIGHT);
        const testflight = await load();
        expect(testflight.CHAT_PREVIEW_SCENES.map(scene => scene.label)).toContain('应用快捷方式');
        expect(testflight.describeCardKind('app_shortcut_card')).toBe('应用快捷方式卡片');
        build(STORE);
        const store = await load();
        expect(store.CHAT_PREVIEW_SCENES.map(scene => scene.id)).not.toContain('app_shortcut_card');
        expect(JSON.stringify(store.CHAT_PREVIEW_SCENES)).not.toMatch(/app_shortcut_card|心情日记/);
        // 作品专门给这种卡片写了样式时，预览落回普通聊天，不留空
        expect(store.decorationPreviewScenes(css).map(scene => scene.id)).toEqual(['conversation']);
        expect(store.describeCardKind('app_shortcut_card')).toBe('应用快捷方式卡片');
    });
});

describe('iOS 包不露出网易云', () => {
    it('组件库不列「TA 在听」，种类仍认得，已摆好的照常画', async () => {
        const web = await import('./launcherWidgetKinds');
        expect(web.BUILTIN_WIDGET_KINDS.charListening.inGallery).not.toBe(false);
        build(TESTFLIGHT);
        const ios = await import('./launcherWidgetKinds');
        expect(ios.launcherWidgetKinds({}).charListening).toMatchObject({ name: 'TA 在听', inGallery: false });
        expect(ios.BUILTIN_WIDGET_KINDS.music.inGallery).not.toBe(false);
    });

    it('自定义网络代理的说明里，音乐和它的地址输入框两句都按构建判断', () => {
        const source = readFileSync('apps/Settings.tsx', 'utf8');
        expect(source).toContain("{packageHas('neteaseMusic') ? ' / 音乐' : ''}");
        expect(source).toContain("{packageHas('neteaseMusic') && '（音乐播放器中另有独立的地址输入框");
    });
});

describe('iOS 包的界面不提安卓和浏览器', () => {
    const OTHER_PLATFORM = /安卓|Android|APK|浏览器|HTTPS|梯子|魔法/;

    it('常见问题', async () => {
        expect(textOf((await import('../apps/FAQApp')).default)).toContain('无法打开网页');
        build(TESTFLIGHT);
        const text = textOf((await import('../apps/FAQApp')).default);
        expect(text).toContain('1. 白屏 / 点击无响应');
        expect(text).not.toMatch(OTHER_PLATFORM);
        expect(text).not.toContain('无法打开网页');
    });

    it('存储用量', async () => {
        expect(textOf((await import('../components/settings/StorageUsagePanel')).default)).toContain('正在读取浏览器提供的用量');
        build(TESTFLIGHT);
        const text = textOf((await import('../components/settings/StorageUsagePanel')).default);
        expect(text).toContain('正在读取系统提供的用量');
        expect(text).not.toMatch(OTHER_PLATFORM);
    });

    it('相机、麦克风的权限提示指向 iPhone 的设置', async () => {
        const denied = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
        const messages = async () => {
            const error = vi.fn();
            const { createCameraPreview } = await import('./cameraPreview');
            createCameraPreview({ video: () => null, getUserMedia: () => Promise.reject(denied), ready: noop, error, status: noop }).start('user');
            await vi.waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringContaining('权限')));
            const { companionCameraError } = await import('./companion/cameraSource');
            return [error.mock.calls.at(-1)![0], companionCameraError(denied), companionCameraError(new Error(''))].join('\n');
        };
        expect(await messages()).toContain('浏览器');
        build(TESTFLIGHT);
        const text = await messages();
        expect(text).toContain('iPhone 的「设置」');
        expect(text).not.toMatch(OTHER_PLATFORM);
    });

    it('只有特定状态才出现的提示和版本公告，提到安卓或浏览器的句子都按构建分写', () => {
        const files = ['apps/Chat.tsx', 'apps/CallApp.tsx', 'components/date/DateSession.tsx', 'components/chat/ChatCamera.tsx', 'components/chat/VoiceFavoritesPortal.tsx',
            'components/chat/ActiveMsg2SettingsModal.tsx', 'components/os/GameNightUpdatePopup.tsx', 'components/os/ChristmasUpdatePopup.tsx', 'features/collaboration/CollaborationWindow.tsx'];
        const isComment = (line: string) => /^\s*(?:\/\/|\/?\*|\{\/\*)/.test(line);
        const leaks = files.flatMap(file => readFileSync(file, 'utf8').split('\n')
            .filter(line => /安卓|浏览器/.test(line.replace(/\/\/.*$/, '')) && !isComment(line) && !line.includes('IS_IOS_PACKAGE')).map(line => `${file}: ${line.trim()}`));
        expect(leaks).toEqual([]);
    });
});
