// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BeautyShareChannel from '../components/appearance/BeautyShareChannel';
import { OSPreviewProvider } from '../context/OSContext';
import { installableCss, parseInstallableArtifactBlocks, validateInstallableArtifact } from '../features/collaboration/makers';
import { trackEvent } from './analytics';
import { cssImportPreset, readLegacyWhiteboxShare } from './beautyCssAttribution';
import { readLibraryDecorations } from './decorationLibrary';
import { makeWorkshopPreset } from './decorationWorkshop';
import { confirmImportedAppearance, confirmImportedCss, confirmImportedDecorations } from './importedCssGate';

vi.mock('./analytics', async importOriginal => ({ ...await importOriginal<object>(), trackEvent: vi.fn() }));
vi.mock('../components/share/BeautyPresetPreview', () => ({ default: () => null }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const REMOTE = '@import url(https://fonts.example/a.css); @import "https://fonts.example/b.css"; @import "local.css"; .sully-bubble-ai{color:red}';
const ESCAPE = '.sully-bubble-ai{ html:has(&){display:none} }';
const dialog = () => document.querySelector<HTMLElement>('.sully-confirm');
/** 每一步单独放进 act：渲染要等 act 结束才落到页面上。 */
const wait = async (ready: () => unknown) => {
    for (let attempt = 0; attempt < 100 && !ready(); attempt++) await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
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
        await expect(confirmImportedCss([{ category: 'whitebox', css: REMOTE }, { category: 'profile', css: '.chat-profile-sheet{color:red}\n){}\nbody .secret{color:red}' }]))
            .rejects.toThrow('此角色名片样式包含超出角色名片范围的规则，无法导入：)');
        expect(dialog()).toBeNull();
        expect(imported()).toEqual([['美化导入被拒', { 分类: '角色名片' }]]);
        expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain('secret');
    });

    it('外链图片、注释里的 @import 和没有 CSS 的作品不询问', async () => {
        await confirmImportedCss([{ category: 'whitebox', css: '/* @import "https://a.example"; */ html{background:url(https://b.example/x.png)}' }, { category: 'bubbles', css: undefined }]);
        expect(dialog()).toBeNull();
        expect(trackEvent).not.toHaveBeenCalled();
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
    const open = async () => {
        vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
        const host = document.body.appendChild(document.createElement('div'));
        const root = createRoot(host);
        const os = { theme: {}, characters: [], customThemes: [], customIcons: {}, appearancePresets: [], registerBackHandler: () => () => {}, closeApp: () => {} } as any;
        await act(async () => root.render(React.createElement(OSPreviewProvider, { value: os }, React.createElement(BeautyShareChannel, { presets: [], onExport: async () => new Blob(), onImport: async () => '', onBusyChange: () => {} }))));
        const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent === label)!;
        await act(async () => host.querySelector<HTMLButtonElement>('[data-dress-guide="import"]')!.click());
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

    it('取消后不留副本，允许后才写入；自制的粘贴同样检查', async () => {
        const page = await open();
        const before = (await readLibraryDecorations()).length;
        try {
            await paste(page, REMOTE);
            await answer('取消');
            await wait(() => alertText(page.host) === '已取消导入');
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
            await wait(() => alertText(page.host) === '此气泡样式包含嵌套规则，无法导入');
            expect(await readLibraryDecorations()).toHaveLength(before);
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
            await wait(() => alertText(page.host) === '已取消导入');
            expect(await readLibraryDecorations()).toHaveLength(before);
        } finally { await page.close(); }
    });
});

describe('协同工作的作品', () => {
    const artifact = (kind: string, payload: object) => parseInstallableArtifactBlocks(`\`\`\`sully-artifact\nkind: ${kind}\ntitle: 示例\n---\n${JSON.stringify(payload)}\n\`\`\``).artifacts[0];
    const bubble = (customCss: string) => artifact('bubble-theme', { name: '示例', user: {}, ai: {}, customCss });

    it('制作说明里的示例能装上，用绕过写法的装不上，@import 在安装时询问', async () => {
        const good = bubble('.sully-chat-root :is(.sully-bubble-user, .sully-bubble-ai) { box-shadow: 0 3px 10px #2222; }');
        expect(validateInstallableArtifact(good)).toEqual([]);
        await confirmImportedCss(installableCss(good));
        expect(validateInstallableArtifact(bubble(ESCAPE))).toEqual(['此气泡样式包含嵌套规则，无法导入']);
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

it('每个导入入口都在写入之前经过关口', () => {
    const between = (file: string, start: string, end: string) => { const text = readFileSync(file, 'utf8'); const from = text.indexOf(start); expect(from, `${file}: ${start}`).toBeGreaterThan(-1); return text.slice(from, text.indexOf(end, from)); };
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
        ['apps/Character.tsx', 'const handleImportCard = ', 'await addWorldbook('],
    ]) expect(between(file, start, write), `${file}: ${start}`).toMatch(/confirmImported(?:Css|Decorations|Appearance)\(/);
});
