// @vitest-environment jsdom
import { settleTurns } from './testSettle';
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BeautyShareChannel from '../components/appearance/BeautyShareChannel';
import { OSPreviewProvider } from '../context/OSContext';
import { installableCss, validateInstallableArtifact } from '../features/collaboration/makers';
import { parseReplyWorks } from '../features/collaboration/replyWorks';
import { trackEvent } from './analytics';
import { beautyRequest, downloadBeauty } from './beautyShareClient';
import { cssImportPreset, readLegacyWhiteboxShare } from './beautyCssAttribution';
import { readLibraryDecorations, saveLibraryDecoration } from './decorationLibrary';
import { makeWorkshopPreset, replaceWorkshopCss } from './decorationWorkshop';
import { shareOrDownloadBlob } from './shareExport';
import { BeautyImportRejectedError, checkSharedBeauty, confirmImportedAppearance, confirmImportedCss, confirmImportedDecorations } from './importedCssGate';

vi.mock('./analytics', async importOriginal => ({ ...await importOriginal<object>(), trackEvent: vi.fn() }));
vi.mock('./beautyShareClient', async importOriginal => ({ ...await importOriginal<object>(), beautyRequest: vi.fn(), downloadBeauty: vi.fn() }));
vi.mock('./shareExport', async importOriginal => ({ ...await importOriginal<object>(), shareOrDownloadBlob: vi.fn(async () => 'shared') }));
vi.mock('../components/share/BeautyPresetPreview', () => ({ default: () => null }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const REMOTE = '@import url(https://fonts.example/a.css); @import "https://fonts.example/b.css"; @import "local.css"; .sully-bubble-ai{color:red}';
const ESCAPE = '.sully-bubble-ai{ html:has(&){display:none} }';
const dialog = () => document.querySelector<HTMLElement>('.sully-confirm');
/** 每一步单独放进 act：渲染要等 act 结束才落到页面上。 */
const wait = async (ready: () => unknown) => {
    for (let attempt = 0; attempt < 100 && !ready(); attempt++) await act(async () => { await settleTurns(20); });
    expect(ready()).toBeTruthy();
};
/** 等确认框出来，按下写着 label 的按钮；返回框里的文字。 */
const answer = async (label: string) => {
    await wait(dialog);
    const text = dialog()!.textContent!;
    await act(async () => { [...dialog()!.querySelectorAll('button')].find(button => button.textContent === label)!.click(); });
    await wait(() => !dialog());
    return text;
};
const imported = () => vi.mocked(trackEvent).mock.calls.filter(([name]) => /^(?:美化导入被拒|询问加载外部样式)$/.test(name));

beforeEach(() => { vi.mocked(trackEvent).mockClear(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

describe('导入前的关口', () => {
    it('@import 只问一次，列出去重后的域名；允许后继续', async () => {
        const done = confirmImportedCss([{ category: 'bubbles', css: REMOTE }, { category: 'whitebox', css: '@import "//cdn.example/x.css";' }]);
        const text = await answer('允许并导入');
        expect(text).toContain('此作品会加载外部样式');
        expect(text.match(/fonts\.example/g)).toHaveLength(1);
        expect(text).toContain('cdn.example');
        expect(text).toContain('无法识别的地址');
        expect(text).not.toContain('a.css');
        await expect(done).resolves.toBeUndefined();
        expect(imported()).toEqual([['询问加载外部样式', { 结果: '允许' }]]);
    });

    it('取消时抛出「已取消导入」', async () => {
        const done = confirmImportedCss([{ category: 'whitebox', css: REMOTE }]);
        const checked = expect(done).rejects.toMatchObject({ name: 'AbortError', message: '已取消导入' });
        await answer('取消');
        await checked;
        expect(imported()).toEqual([['询问加载外部样式', { 结果: '取消' }]]);
    });

    it('范围不符直接拒绝，不再询问；日志和统计不带选择器', async () => {
        await expect(confirmImportedCss([{ category: 'whitebox', css: REMOTE }, { category: 'profile', css: '.chat-profile-sheet{color:red}\nbody .secret{color:red}' }]))
            .rejects.toThrow(new BeautyImportRejectedError('此角色名片样式包含超出角色名片范围的规则，无法导入：body .secret'));
        await expect(confirmImportedCss([{ category: 'widgets', css: 'body .secret{color:red}' }])).rejects.toBeInstanceOf(BeautyImportRejectedError);
        expect(dialog()).toBeNull();
        expect(imported()).toEqual([['美化导入被拒', { 分类: '角色名片' }], ['美化导入被拒', { 分类: expect.any(String) }]]);
        expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('secret');
    });

    it('外链图片、注释里的 @import 和没有 CSS 的作品不询问', async () => {
        await confirmImportedCss([{ category: 'whitebox', css: '/* @import "https://a.example"; */ html{background:url(https://b.example/x.png)}' }, { category: 'bubbles', css: undefined }]);
        expect(dialog()).toBeNull();
        expect(trackEvent).not.toHaveBeenCalled();
    });

    it('样式不是字符串时拒绝：React 会把数组拼成文本放进 <style>', async () => {
        for (const css of [['html{display:none}'], ['@import "https://a.example/x.css";'], { 0: 'html{}' }, 1, false]) {
            await expect(confirmImportedAppearance({ theme: { chatPsyche: { customCss: css } } }), JSON.stringify(css)).rejects.toThrow('此心象样式的格式有误，无法导入');
            await expect(confirmImportedCss([{ category: 'whitebox', css }])).rejects.toThrow('此白框样式的格式有误，无法导入');
        }
        await confirmImportedAppearance({ theme: { chatPsyche: { customCss: null } }, chatThemes: [null, {}] });
        const maker = readFileSync('components/chat/BubbleMaker.tsx', 'utf8');
        expect(maker).toContain("css: raw.customCss }]");
        expect(maker).toContain('{ ...raw, customCss: css,');
    });

    it('头像框和背景各自合格、拼起来多出规则时拒绝', async () => {
        const frame = '.sully-chat-avatar-wrap{color:red} @x url(';
        const background = '.sully-chat-root{content:") ; html{display:none} "}';
        const pack = (first: string, second: string) => ({ ...makeWorkshopPreset('whitebox'), parts: { css: replaceWorkshopCss(replaceWorkshopCss('', 'avatar', first), 'background', second) } });
        await expect(confirmImportedDecorations([pack(frame, background)])).rejects.toThrow('无法导入');
        await confirmImportedDecorations([pack('.sully-chat-avatar-wrap{color:red}', background)]);
    });

    it('作品包里的每一类都查到，只有头像框的作品按头像框的范围查', async () => {
        for (const category of ['psyche', 'profile', 'schedule', 'journal', 'date', 'story', 'collaboration'] as const) {
            const preset = makeWorkshopPreset(category);
            (preset.parts[category] as { customCss?: string }).customCss = 'html{color:red}';
            await expect(confirmImportedDecorations([makeWorkshopPreset('whitebox'), preset]), category).rejects.toThrow('无法导入');
        }
        const bubble = makeWorkshopPreset('bubbles');
        bubble.parts.bubbles!.customCss = ESCAPE;
        await expect(confirmImportedDecorations([bubble])).rejects.toThrow('此气泡样式包含嵌套规则');
        const frame = cssImportPreset('html{color:red}', '头像框', 'avatar').preset;
        await expect(confirmImportedDecorations([frame])).rejects.toThrow('此头像框样式包含超出头像框范围的规则');
        // 正文里自带结束标记，后面的规则不能因此变成不查范围的白框
        const ended = cssImportPreset('.sully-chat-avatar-wrap{color:red} /* end-sully-composer:avatar */ html{color:red}', '头像框', 'avatar').preset;
        await expect(confirmImportedDecorations([ended])).rejects.toThrow('此头像框样式包含超出头像框范围的规则');
        await confirmImportedDecorations([cssImportPreset('.sully-chat-avatar-wrap::after{content:""}', '头像框', 'avatar').preset]);
        await confirmImportedDecorations([cssImportPreset('html{color:red}} .broken', '白框').preset]);
    });

    it('外观预设里的每一处 CSS 都查到', async () => {
        const bad = { customCss: 'html{color:red}' };
        for (const theme of [{ chatProfileAppearance: bad }, { chatPsyche: bad }, { scheduleCardAppearance: bad }, { journalAppearance: bad }, { storyAppearance: bad }, { launcherWidgetCss: 'html{color:red}' }, { launcherWidgetCss: '@import "https://a.example/x.css";' }]) {
            await expect(confirmImportedAppearance({ theme }), Object.keys(theme)[0]).rejects.toThrow();
        }
        await expect(confirmImportedAppearance({ theme: {}, chatThemes: [{ customCss: '' }, { customCss: ESCAPE }] })).rejects.toThrow('此气泡样式包含嵌套规则');
        expect(dialog()).toBeNull();
        await confirmImportedAppearance({ theme: { chatChromeCustomCss: 'html{color:red}', systemCustomCss: '@import "https://a.example/x.css";' }, chatThemes: undefined });
        const done = confirmImportedAppearance({ theme: { chatChromeCustomCss: REMOTE } });
        await answer('允许并导入');
        await done;
    });
});

describe('导入装扮页', () => {
    const open = async (page: 'import' | 'share' = 'import', props: Partial<React.ComponentProps<typeof BeautyShareChannel>> = {}) => {
        vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        const os = { theme: {}, characters: [], customThemes: [], customIcons: {}, appearancePresets: [], registerBackHandler: () => () => {}, closeApp: () => {} } as any;
        await act(async () => root.render(React.createElement(OSPreviewProvider, { value: os }, React.createElement(BeautyShareChannel, { presets: [], onExport: async () => new Blob(), onImport: async () => '', onBusyChange: () => {}, ...props }))));
        const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent === label)!;
        await act(async () => host.querySelector<HTMLButtonElement>(`[data-dress-guide="${page}"]`)!.click());
        return { host, button, close: async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); } };
    };
    const paste = async (page: Awaited<ReturnType<typeof open>>, css: string, category = 'bubbles') => {
        await act(async () => page.button('直接 CSS').click());
        await act(async () => Simulate.change(page.host.querySelector('textarea')!, { target: { value: css } } as any));
        const type = page.host.querySelector<HTMLSelectElement>('select[aria-label="CSS 类型"]');
        if (type) await act(async () => { Simulate.change(type, { target: { value: category } } as any); });
        await act(async () => Simulate.change(page.host.querySelectorAll('input[name="css-origin"]')[0]));
        await act(async () => page.button('保存到装扮库').click());
    };
    const alertText = (host: HTMLElement) => host.querySelector('[role="alert"]')?.textContent;
    /** 取消是用户自己选的，按普通提示显示，不当成出错。 */
    const cancelled = (host: HTMLElement) => [...host.querySelectorAll('[role="status"]')].some(item => item.textContent === '已取消导入') && !alertText(host);

    it('取消后不留副本，允许后才写入；自制的粘贴同样检查', async () => {
        const page = await open();
        const before = (await readLibraryDecorations()).length;
        try {
            await paste(page, REMOTE);
            await answer('取消');
            await wait(() => cancelled(page.host));
            expect(await readLibraryDecorations()).toHaveLength(before);
            await act(async () => page.button('保存到装扮库').click());
            await answer('允许并导入');
            await wait(() => page.host.textContent?.includes('是否立即应用？'));
            expect(await readLibraryDecorations()).toHaveLength(before + 1);
        } finally { await page.close(); }
    });

    it('超出范围时写明原因，不留副本', async () => {
        const page = await open();
        const before = (await readLibraryDecorations()).length;
        try {
            await paste(page, ESCAPE);
            await wait(() => alertText(page.host) === '此气泡样式包含嵌套规则，无法导入：.sully-bubble-ai');
            expect(await readLibraryDecorations()).toHaveLength(before);
        } finally { await page.close(); }
    });

    it('用码领取：取消后不写入，允许后才写入', async () => {
        const share = { code: 'S-0123456789AB', kind: 'chat-decoration', revision: 'r', bytes: 1, sha256: '', metadata: { name: '示例', credit: '作者', platforms: ['糯米机美化群'], contact: '', allowRemix: true, allowRedistribute: true, exportVersion: 'v1', bugFeedback: 'welcome', message: '' } };
        vi.mocked(beautyRequest).mockResolvedValue(share);
        vi.mocked(downloadBeauty).mockResolvedValue(cssImportPreset(REMOTE, '示例').preset as any);
        const page = await open();
        const before = (await readLibraryDecorations()).length;
        try {
            await act(async () => Simulate.change(page.host.querySelector('input[placeholder="S-…"]')!, { target: { value: share.code } } as any));
            await act(async () => page.button('查看说明').click());
            await wait(() => page.host.querySelector('[role="checkbox"]'));
            await act(async () => page.host.querySelector<HTMLElement>('[role="checkbox"]')!.click());
            const claim = [...page.host.querySelectorAll('button')].find(item => item.textContent!.startsWith('领取'))!;
            await act(async () => claim.click());
            await answer('取消');
            await wait(() => cancelled(page.host));
            expect(await readLibraryDecorations()).toHaveLength(before);
            await act(async () => claim.click());
            await answer('允许并导入');
            await wait(() => page.host.textContent?.includes('是否立即应用？'));
            expect(await readLibraryDecorations()).toHaveLength(before + 1);
        } finally { await page.close(); }
    });

    it('旧版白框合集只问一次，取消后一份都不留', async () => {
        const page = await open();
        const before = (await readLibraryDecorations()).length;
        const code = 'SULLYCSS1:' + btoa(JSON.stringify([{ name: 'a', code: '.sully-chat-root{color:red}' }, { name: 'b', code: REMOTE }, { name: 'c', code: REMOTE }]));
        expect(readLegacyWhiteboxShare(code)).toHaveLength(3);
        try {
            await paste(page, code);
            await answer('取消');
            await wait(() => cancelled(page.host));
            expect(await readLibraryDecorations()).toHaveLength(before);
        } finally { await page.close(); }
    });

    describe('文件、图片和 CSS 分享', () => {
        const NESTED = '.sully-psyche-card{color:red;&:hover{color:blue}}';
        const REASON = '他人将无法导入此作品，请修改后再分享。此心象样式包含嵌套规则，无法导入：.sully-psyche-card';
        const save = async (name: string, customCss: string) => {
            const preset = makeWorkshopPreset('psyche');
            preset.name = name; preset.parts.psyche!.customCss = customCss;
            await saveLibraryDecoration(preset, { kind: 'self' });
        };
        const share = async (name: string, method: string, action: string, props?: Parameters<typeof open>[1]) => {
            vi.mocked(shareOrDownloadBlob).mockClear();
            HTMLDialogElement.prototype.close = vi.fn();
            const writeText = vi.fn(async () => {});
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
            const page = await open('share', props);
            await act(async () => page.button(method).click());
            await act(async () => Simulate.change(page.host.querySelector('input[maxlength="60"]')!, { target: { value: '作者' } } as any));
            const row = () => [...page.host.querySelectorAll<HTMLButtonElement>('.beauty-preset-row')].find(item => item.textContent!.includes(name));
            await wait(row);
            await act(async () => row()!.click());
            await wait(() => page.button(action) && !page.button(action).disabled);
            await act(async () => page.button(action).click());
            return { ...page, writeText };
        };
        const methods = [['文件分享', '分享预设文件'], ['图片分享', '制作分享图片'], ['文件分享', '复制带署名的 CSS']];

        it.each(methods)('%s「%s」：对方会被拒绝的作品不送出，写明原因', async (method, action) => {
            await save('嵌套心象', NESTED);
            const page = await share('嵌套心象', method, action);
            try {
                await wait(() => alertText(page.host) === REASON);
                expect(shareOrDownloadBlob).not.toHaveBeenCalled();
                expect(page.writeText).not.toHaveBeenCalled();
                expect(imported()).toEqual([]);
            } finally { await page.close(); }
        });

        it.each(methods)('%s「%s」：含 @import 时照常送出，附上提示', async (method, action) => {
            await save('外部样式心象', '@import "https://fonts.example/a.css"; .sully-psyche-card{color:red}');
            const page = await share('外部样式心象', method, action);
            try {
                await wait(() => [...page.host.querySelectorAll('[role="status"]')].some(item => item.textContent!.endsWith('他人导入时将询问是否允许加载，来源：fonts.example。')));
                expect(vi.mocked(shareOrDownloadBlob).mock.calls.length + page.writeText.mock.calls.length).toBe(1);
                expect(alertText(page.host)).toBeUndefined();
                expect(imported()).toEqual([]);
            } finally { await page.close(); }
        });

        it('外观预设按文件分享时同样检查', async () => {
            const preset = { id: 'ap', name: '夜色', createdAt: 1, theme: { chatPsyche: { styleId: 'custom', customCss: NESTED } } } as any;
            const zip = new (await import('jszip')).default();
            zip.file('preset.json', JSON.stringify({ type: 'sully_appearance_preset', version: 1, ...preset }));
            const file = await zip.generateAsync({ type: 'arraybuffer' });
            const page = await share('夜色', '文件分享', '分享预设文件', { presets: [preset], onExport: async () => new Blob([file]) });
            try {
                await wait(() => alertText(page.host) === REASON);
                expect(shareOrDownloadBlob).not.toHaveBeenCalled();
            } finally { await page.close(); }
        });
    });
});

describe('分享前的检查', () => {
    it('与导入的结论一致，不询问、不计入导入的统计，日志不带选择器', async () => {
        const nested = (selector: string) => `${selector}{color:red;@media (width > 1px){color:blue}}`;
        const selectors = { psyche: '.sully-psyche-card', profile: '.chat-profile-sheet', schedule: '.sully-schedule-root', journal: '.sully-journal-root', date: '.meeting-reading', story: '.meeting-reading', collaboration: '.collab-ui-root', bubbles: '.sully-bubble-ai' } as const;
        const packs = Object.entries(selectors).map(([category, selector]) => {
            const preset = makeWorkshopPreset(category as keyof typeof selectors);
            (preset.parts[category as keyof typeof selectors] as { customCss?: string }).customCss = nested(selector);
            return [preset, selector] as const;
        });
        packs.push([cssImportPreset(nested('.sully-chat-avatar-wrap'), '头像框', 'avatar').preset, '.sully-chat-avatar-wrap'], [cssImportPreset(nested('.sully-chat-root'), '背景', 'background').preset, '.sully-chat-root']);
        for (const [preset, selector] of packs) {
            const message = await confirmImportedDecorations([preset]).then(() => '', error => error.message as string);
            expect(message, selector).toMatch(new RegExp(`包含嵌套规则，无法导入：\\${selector}$`));
            vi.mocked(trackEvent).mockClear(); vi.mocked(console.warn).mockClear();
            expect(() => checkSharedBeauty(preset), selector).toThrow(message);
            expect(trackEvent).not.toHaveBeenCalled();
            expect(vi.mocked(console.warn).mock.calls).toEqual([[expect.stringMatching(/^\[美化分享\] 此.+样式包含嵌套规则，无法导入$/)]]);
        }
        expect(() => checkSharedBeauty({ type: 'sully_appearance_preset', theme: { launcherWidgetCss: nested('.sully-widget') } })).toThrow('组件样式不支持嵌套规则');
        expect(checkSharedBeauty(cssImportPreset('html{color:red;&:hover{color:blue}}', '白框').preset)).toBe('');
        expect(checkSharedBeauty(cssImportPreset(REMOTE, '白框').preset)).toContain('来源：fonts.example、无法识别的地址');
        expect(dialog()).toBeNull();
        expect(trackEvent).not.toHaveBeenCalled();
    });
});

describe('协同工作的作品', () => {
    const artifact = (kind: string, payload: object) => parseReplyWorks(`\`\`\`sully-artifact\nkind: ${kind}\ntitle: 示例\n---\n${JSON.stringify(payload)}\n\`\`\``).installables[0];
    const bubble = (customCss: string) => artifact('bubble-theme', { name: '示例', user: {}, ai: {}, customCss });

    it('制作说明里的示例能装上，用绕过写法的装不上，@import 在安装时询问', async () => {
        const good = bubble('.sully-chat-root :is(.sully-bubble-user, .sully-bubble-ai) { box-shadow: 0 3px 10px #2222; }');
        expect(validateInstallableArtifact(good)).toEqual([]);
        await confirmImportedCss(installableCss(good));
        expect(validateInstallableArtifact(bubble(ESCAPE))).toEqual(['此气泡样式包含嵌套规则，无法导入：.sully-bubble-ai']);
        for (const [kind, selector] of [['journal-css', '.sully-journal-root'], ['schedule-css', '.sully-schedule-root'], ['psyche-css', '.sully-psyche-card']]) {
            expect(validateInstallableArtifact(artifact(kind, { css: `${selector}{color:red}` })), kind).toEqual([]);
            expect(validateInstallableArtifact(artifact(kind, { css: `${selector}{color:red}\n){}\nhtml{color:red}` })), kind).toHaveLength(1);
        }
        const remote = artifact('whitebox-css', { css: '@import "https://fonts.example/a.css"; .sully-chat-root{color:red}' });
        expect(validateInstallableArtifact(remote)).toEqual([]);
        const checked = expect(confirmImportedCss(installableCss(remote))).rejects.toThrow('已取消导入');
        await answer('取消');
        await checked;
    });
});

const between = (file: string, start: string, end: string) => { const text = readFileSync(file, 'utf8'); const from = text.indexOf(start); expect(from, `${file}: ${start}`).toBeGreaterThan(-1); return text.slice(from, text.indexOf(end, from)); };
it('每个导入入口都在写入之前经过关口', () => {
    const channel = 'components/appearance/BeautyShareChannel.tsx';
    const os = 'context/OSContext.tsx';
    // [文件, 流程开头, 第一处写入]
    for (const [file, start, write] of [
        [channel, 'const saveReceivedShare = ', 'await saveLibraryDecorationWithList('],
        [channel, 'const item=await readDecorationFile(file);', 'await saveLibraryDecoration('],
        [channel, 'onCssBatch={', 'await saveLibraryDecorationBatch('],
        [channel, 'onCss={', 'await saveLibraryDecoration('],
        [channel, 'const next=validateDecoration(pack);', 'await replaceReceivedDecoration('],
        ['components/appearance/BeautyCatalog.tsx', 'const preset=validateDecoration(data);', 'await trial.start('],
        [os, 'const importAppearancePreset = ', 'await DB.saveAsset('],
        [os, 'const replaceAppearancePreset = ', 'await DB.saveAssetBatch('],
        ['components/chat/ChatDecorationPresets.tsx', 'await readDecorationFile(file)', 'stage(item)'],
        ['components/chat/ChatDecorationPresets.tsx', 'const preset=validateDecoration(data);', 'await rememberBeautySource('],
        ['components/chat/BubbleMaker.tsx', 'const importThemeFile = ', 'await addCustomTheme('],
        ['components/chat/ChromeCssEditor.tsx', 'const handleTxtImport = ', '(onSelectPreset ?? onChange)('],
        ['components/chat/ChromeCssEditor.tsx', 'const importPresetCode = ', 'commitCustom('],
        ['components/journal/JournalAppearanceEditor.tsx', 'const importCss = ', 'setDraft('],
        ['apps/Chat.tsx', 'const handleCollaborationInstall = ', 'await addCustomTheme('],
        // 必须等结果：漏写 await 时调用还在，写入却不会被拦住
    ]) expect(between(file, start, write), `${file}: ${start}`).toMatch(/await (?:\(await import\([^)]*\)\)\.)?confirmImported(?:Css|Decorations|Appearance)\(|confirmImportedCss\([^;]*\)\s*\.then\(/);
});

it('每个分享出口都在送出之前检查', () => {
    // [文件, 流程开头, 送出]。提示里的外部样式来源要接住，所以都有返回值
    for (const [file, start, send] of [
        ['components/share/BeautySharePanel.tsx', 'const submit = ', 'await beautyRequest<'],
        ['components/share/BeautySharePanel.tsx', 'const pack=normalizeBeautyPackage(selectedCandidate', 'await beautyRequest<'],
        ['components/appearance/BeautyShareChannel.tsx', 'const exportEntry=', 'await navigator.clipboard.writeText('],
        ['components/appearance/BeautyShareChannel.tsx', "if(entry.kind==='appearance'){const {default:JSZip}", 'else{'],
        ['components/appearance/BeautyShareChannel.tsx', 'else{const preset=await portableDecoration(', 'await shareOrDownloadBlob('],
        ['apps/Appearance.tsx', 'const handleExport = ', 'await shareOrDownloadBlob('],
        ['components/chat/ChatDecorationPresets.tsx', 'const share=', 'await shareOrDownloadFile('],
        ['components/chat/BubbleMaker.tsx', 'const exportSavedTheme = ', 'await shareOrDownloadFile('],
        ['components/journal/JournalAppearanceEditor.tsx', 'const exportCss = ', 'await shareOrDownloadFile('],
    ]) expect(between(file, start, send), `${file}: ${start}`).toMatch(/remoteStyles ?= ?checkShared(?:Beauty|Css)\(/);
});
