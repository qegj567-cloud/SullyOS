// @vitest-environment jsdom
// 回归守卫：iOS 包和 App Store 构建的界面、预览样例、给模型看的说明不提没带的功能，也不提安卓和浏览器（docs/ios-package.md）。
// 按构建变量重新载入模块，和打包时走的是同一个判断。
import { readFileSync } from 'node:fs';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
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
            expect(text).toContain('app_shortcut_card');
            expect(text).toContain('应用写进私聊的消息');
        }
        build(STORE);
        const store = await import('./chatWhitebox');
        const maker = await import('../features/collaboration/makers');
        for (const text of [store.WHITEBOX_AI_PROMPT, maker.getCollaborationMakerPrompt('whitebox-css')]) expect(text).not.toMatch(/app_shortcut_card|应用写进私聊的消息/);
        // 名称登记对所有构建相同，旧卡片上的样式照常通过校验
        expect(store.CHAT_CARD_KINDS).toContain('app_shortcut_card');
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
        const load = async () => {
            const { launcherWidgetKinds } = await import('./launcherWidgetKinds');
            const { isInWidgetGallery } = await import('./launcherWidgetGallery');
            return { kinds: launcherWidgetKinds({}), isInWidgetGallery };
        };
        const web = await load();
        expect(web.isInWidgetGallery(web.kinds.charListening)).toBe(true);
        build(TESTFLIGHT);
        const ios = await load();
        expect(ios.kinds.charListening).toMatchObject({ name: 'TA 在听' });
        expect(ios.isInWidgetGallery(ios.kinds.charListening)).toBe(false);
        expect(ios.isInWidgetGallery(ios.kinds.music)).toBe(true);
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
            const { startStt } = await import('./speechToText');
            const microphone = async (navigatorStub: object) => {
                const onError = vi.fn();
                vi.stubGlobal('navigator', navigatorStub);
                vi.stubGlobal('AudioContext', class { resume = async () => {}; close = async () => {}; });
                await startStt('zh-CN', { onError } as any, { sttProvider: 'fishaudio', fishAudioApiKey: 'k' } as any);
                expect(onError).toHaveBeenCalledWith(expect.stringContaining('麦克风'));
                return onError.mock.calls[0][0];
            };
            const refused = await microphone({ mediaDevices: { getUserMedia: () => Promise.reject(denied) } });
            const missing = await microphone({});
            vi.unstubAllGlobals();
            return [refused, missing, error.mock.calls.at(-1)![0], companionCameraError(denied), companionCameraError(new Error(''))].join('\n');
        };
        for (const text of (await messages()).split('\n')) expect(text).toContain('浏览器');
        build(TESTFLIGHT);
        const text = await messages();
        expect(text).toContain('未获得相机权限，请在 iPhone 的「设置」');
        expect(text).toContain('未获得摄像头权限，请在 iPhone 的「设置」');
        expect(text).toContain('麦克风权限被拒绝，请在 iPhone 的「设置」');
        expect(text).not.toMatch(OTHER_PLATFORM);
    });

    // 这些句子要特定状态才画得出来，直接读源码：按语法树收集界面文字，遇到 IS_IOS_PACKAGE 的分写只走 iOS 那一支
    it('只有特定状态才出现的提示和版本公告，iOS 那一支不提其他平台', () => {
        const files = ['apps/Chat.tsx', 'apps/CallApp.tsx', 'apps/CompanionApp.tsx', 'components/date/DateSession.tsx', 'components/chat/ChatCamera.tsx',
            'components/chat/VoiceFavoritesPortal.tsx', 'components/chat/ActiveMsg2SettingsModal.tsx', 'components/os/GameNightUpdatePopup.tsx', 'components/os/ChristmasUpdatePopup.tsx',
            'components/companion/CompanionApiTest.tsx', 'components/companion/CompanionCameraSource.tsx', 'components/companion/CompanionMicMeter.tsx', 'components/companion/CompanionSetupGuide.tsx',
            'components/companion/CompanionVideoSettings.tsx', 'components/settings/StorageUsagePanel.tsx', 'features/collaboration/CollaborationWindow.tsx', 'utils/amsgDiagnostics.ts',
            'utils/cameraPreview.ts', 'utils/speechToText.ts', 'utils/voicePlayback.ts', 'utils/companion/cameraSource.ts', 'utils/companion/doubaoListening.ts', 'utils/companion/listening.ts',
            'utils/companion/useCompanionWakeLock.ts', 'utils/companion/videoConnection.ts', 'utils/companion/voice.ts'];
        const elsewhere = /安卓|Android|APK|浏览器|\bEdge\b|冻结网页|地址栏/;
        const leaksOf = (source: string) => {
            const leaks: string[] = [];
            /** 条件在 iOS 包里的真假；和构建无关时为 undefined。 */
            const onIos = (node: ts.Node): boolean | undefined => {
                if (ts.isParenthesizedExpression(node)) return onIos(node.expression);
                if (ts.isIdentifier(node) && node.text === 'IS_IOS_PACKAGE') return true;
                if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) { const value = onIos(node.operand); return value === undefined ? undefined : !value; }
                if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return onIos(node.left) === false || onIos(node.right) === false ? false : undefined;
                return undefined;
            };
            const visit = (node: ts.Node): void => {
                if (ts.isImportDeclaration(node)) return;
                if (ts.isConditionalExpression(node) && onIos(node.condition) !== undefined) return visit(onIos(node.condition) ? node.whenTrue : node.whenFalse);
                if (ts.isBinaryExpression(node) && onIos(node) === false) return;
                if ((ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) && elsewhere.test(node.text)) leaks.push(node.text.trim().slice(0, 120));
                ts.forEachChild(node, visit);
            };
            visit(ts.createSourceFile('source.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
            return leaks;
        };
        // 先核对扫描本身：注释不算，字符串里的 /* 不会吞掉后文，正反两种分写都走对分支，同一行后面的文字照查
        expect(leaksOf("a('image/*'); say('请检查浏览器'); b('*/'); // 浏览器")).toEqual(['请检查浏览器']);
        expect(leaksOf("say(IS_IOS_PACKAGE ? '甲' : '浏览器'); say(!IS_IOS_PACKAGE ? '浏览器' : '甲')")).toEqual([]);
        expect(leaksOf("say(IS_IOS_PACKAGE ? '浏览器' : '甲'); say(!IS_IOS_PACKAGE ? '甲' : 'Edge')")).toEqual(['浏览器', 'Edge']);
        expect(leaksOf('const a = <p>{!IS_IOS_PACKAGE && <b>安卓</b>}地址栏{ready && !IS_IOS_PACKAGE && <i>APK</i>}</p>')).toEqual(['地址栏']);
        expect(files.flatMap(file => leaksOf(readFileSync(file, 'utf8')).map(text => `${file}: ${text}`))).toEqual([]);
    });

    it('同行的听写被系统拒绝时指向 iPhone 的设置，其他错误照旧', async () => {
        const errorOf = async (code: string) => {
            let recognition: any;
            vi.stubGlobal('webkitSpeechRecognition', class { constructor() { recognition = this; } start() {} abort() {} });
            const error = vi.fn();
            const { startCompanionListening } = await import('./companion/listening');
            const stop = startCompanionListening({ speech: noop, partial: noop, final: noop, error });
            recognition.onerror({ error: code });
            stop();
            return error.mock.calls[0][0];
        };
        expect(await errorOf('not-allowed')).toBe('麦克风权限未允许');
        expect(await errorOf('service-not-allowed')).toBe('连续识别中断（service-not-allowed），可重新开启或输入文字');
        build(TESTFLIGHT);
        expect(await errorOf('not-allowed')).toBe('麦克风权限被拒绝，请在 iPhone 的「设置」中允许糯米机使用麦克风');
        expect(await errorOf('service-not-allowed')).toBe('语音识别不可用，请在 iPhone 的「设置」中允许糯米机使用语音识别，并开启 Siri 或听写');
        expect(await errorOf('network')).toBe('连续识别中断（network），可重新开启或输入文字');
    });

    it('同行的听写平台叫法按构建分写', async () => {
        expect((await import('./companion/listening')).BROWSER_STT_LABEL).toBe('浏览器识别');
        build(TESTFLIGHT);
        expect((await import('./companion/listening')).BROWSER_STT_LABEL).toBe('系统识别');
    });

    it('小红书链接解析失败的提示不提包里没有的小红书配置', () => {
        expect(readFileSync('apps/Chat.tsx', 'utf8')).toContain("${packageHas('xiaohongshu') ? '，并检查网络代理与小红书 Lite 配置' : ''}");
    });
});
