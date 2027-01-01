// @vitest-environment jsdom
/** 协同窗口里看得到的结局：未写完、格式有误、未通过检查、导出失败的卡片，预览页的全部问题与恢复，草稿刷新后还在。 */
import { settleTurns } from './testSettle';
import { Blob as NodeBlob } from 'node:buffer';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const materialize = vi.hoisted(() => ({ fail: false }));
vi.mock('../features/collaboration/files', async importOriginal => {
    const actual = await importOriginal<typeof import('../features/collaboration/files')>();
    return {
        ...actual,
        materializeArtifact: async (request: any) => {
            if (materialize.fail) throw new Error('PDF 页面渲染失败');
            return actual.materializeArtifact({ ...request, format: 'md' });
        },
    };
});
vi.mock('../features/collaboration/CollaborationBeautyLibrary', () => ({ default: () => null }));
vi.mock('../components/chat/CssCodeEditor', () => ({ default: () => null }));
vi.mock('../components/share/BeautyPresetPreview', () => ({ default: () => null }));
vi.mock('../features/collaboration/chatBridge', () => ({
    loadCollaborationChatHistory: async (character: any) => ({ character, messages: [] }),
    selectCollaborationTransfer: vi.fn(),
}));
vi.mock('../features/collaboration/context', async importOriginal => ({
    ...await importOriginal<typeof import('../features/collaboration/context')>(),
    buildCollaborationContextSnapshot: async () => '角色背景',
    buildCollaborationTurnMemoryContext: async () => '',
    buildLiveCollaborationChatContext: async () => ({ contextSnapshot: '角色背景', chatContextSnapshot: [] }),
}));
vi.mock('./safeApi', () => ({
    safeFetchJson: vi.fn(),
    safeResponseJson: (response: Response) => response.json(),
    extractContent: (data: any) => data?.choices?.[0]?.message?.content || '',
}));

import CollaborationWindow from '../features/collaboration/CollaborationWindow';
import { CollaborationStore } from '../features/collaboration/store';
import { DEFAULT_COLLABORATION_SETTINGS, type CollaborationSession } from '../features/collaboration/types';
import { collaborationProfileFromApi } from '../features/collaboration/api';
import { DB } from './db';
import { safeFetchJson } from './safeApi';
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const api = { baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model', stream: false, temperature: 0.8 };
let root: Root;
let host: HTMLDivElement;
let props: any;
let charId: string;

const session = (name: string): CollaborationSession => ({
    id: `${charId}-${name}`, charId, title: `窗口${name}`, mode: 'focused', createdAt: 1, updatedAt: 1,
    contextSnapshot: '角色背景', focusedSnapshotWithoutThinking: true,
});

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob); // jsdom 的 Blob 存不进模拟的数据库
    vi.stubGlobal('CSSStyleSheet', undefined); // jsdom 的这个类缺方法，校验会误报语法错误；没有时校验跳过这一步
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    materialize.fail = false;
    vi.mocked(safeFetchJson).mockReset();
    HTMLElement.prototype.scrollTo = vi.fn();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    charId = crypto.randomUUID();
    const character = { id: charId, name: '测试角色', avatar: '', emojiIds: [] };
    props = {
        open: true, character, user: { name: '小明', avatar: '' }, theme: { user: {}, ai: {} },
        chatApi: api, apiPresets: [], availableModels: [], characters: [character], groups: [], emojis: [], emojiCategories: [],
        chatCollaborationEnabled: false, onClose: vi.fn(), onSendToChat: vi.fn(), onInstallArtifact: vi.fn(async () => '已启用'),
        onRestoreStyle: vi.fn(async () => {}), onArchiveToMemory: vi.fn(), onToggleChatCollaboration: vi.fn(), notify: vi.fn(),
    };
    const profile = collaborationProfileFromApi(api, '当前 ChatApp');
    await CollaborationStore.saveSettings({ ...DEFAULT_COLLABORATION_SETTINGS, immersive: profile, focused: profile });
    await DB.saveAssetRaw('collab_style_before', {});
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pause = () => settleTurns(30);
async function press(run: () => unknown) {
    await act(async () => { run(); await pause(); });
    await act(pause);
}
const button = (match: (item: HTMLButtonElement) => boolean, label: string, scope: ParentNode = document) => {
    const found = [...scope.querySelectorAll('button')].find(match);
    expect(found, label).toBeDefined();
    return press(() => found!.click());
};
const text = (label: string, scope?: ParentNode) => button(item => item.textContent?.trim() === label, label, scope);
const aria = (label: string) => button(item => item.getAttribute('aria-label') === label, label);
async function render() {
    await press(() => root.render(createElement(CollaborationWindow, props)));
    await vi.waitFor(() => expect(host.querySelector('[aria-label="协同窗口列表"]')).not.toBeNull());
}
async function openWindow(title: string) {
    await aria('协同窗口列表');
    const row = [...host.querySelectorAll<HTMLElement>('aside .group')].find(item => item.textContent?.includes(title))!;
    await press(() => row.querySelector('button')!.click());
}
const composer = () => host.querySelector<HTMLTextAreaElement>('.collab-ui-composer textarea')!;
const type = (value: string) => press(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(composer(), value);
    composer().dispatchEvent(new Event('input', { bubbles: true }));
});
const thread = () => host.querySelector('.collab-ui-thread')!.textContent!;
const answer = (content: string, finish_reason = 'stop') => ({ choices: [{ finish_reason, message: { content } }] });
async function ask(content: string, finish?: string) {
    const row = session('甲');
    await CollaborationStore.saveSession(row);
    await render();
    await openWindow('窗口甲');
    await type('做一份');
    vi.mocked(safeFetchJson).mockResolvedValue(answer(content, finish));
    await aria('发送');
    await vi.waitFor(async () => { await act(pause); expect((await CollaborationStore.listMessages(row.id)).length).toBe(2); });
    await act(pause);
    return row;
}
const journal = (css: string, close = '\n```') => `给你。\n\n\`\`\`sully-artifact\nkind: journal-css\ntitle: 夜航\n---\n${JSON.stringify({ css })}${close}`;

it('没写完的作品显示「未写完」，源码收在原文里', async () => {
    await ask(journal('.sully-journal-root{color:red}', ''));
    expect(thread()).toContain('未写完');
    expect(thread()).not.toContain('.sully-journal-root');
    expect(thread()).not.toContain('我做好了');
    await text('查看原文');
    expect(thread()).toContain('.sully-journal-root');
    // 原文能复制；在原文上长按是选字，不弹消息菜单
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await text('复制原文');
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('.sully-journal-root'));
    const longPress = () => new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    await press(() => host.querySelector('[data-collab-selectable]')!.dispatchEvent(longPress()));
    expect(host.querySelector('#collaboration-dialog-title')).toBeNull();
    await press(() => host.querySelector('[data-outcome] p')!.dispatchEvent(longPress()));
    expect(host.querySelector('#collaboration-dialog-title')).not.toBeNull();
});

it('回复达到输出上限时标出来，去处写的是协同设置', async () => {
    await ask('说到一半', 'length');
    expect(thread()).toContain('说到一半');
    expect(thread()).toContain('未写完');
    expect(thread()).toContain('协同设置');
});

it('卡片和预览页都列出全部问题，不能使用', async () => {
    await ask(journal('body{color:red}.launcher{color:red}'));
    const card = host.querySelector('[data-outcome="invalid"]')!;
    expect(card.textContent).toContain('未通过检查');
    expect(card.textContent).toContain('body');
    expect(card.textContent).toContain('.launcher');
    await button(item => !!item.textContent?.includes('点击预览'), '附件');
    const problems = host.querySelector('ul[role="alert"]')!.textContent!;
    expect(problems).toContain('body');
    expect(problems).toContain('.launcher');
    expect([...host.querySelectorAll('button')].find(item => item.textContent === '使用该作品')!.disabled).toBe(true);
});

it('通过检查的作品写「检查通过」；使用失败时留在预览页说明原因', async () => {
    await ask(journal('.sully-journal-root{color:red}'));
    expect(thread()).toContain('检查通过');
    await button(item => !!item.textContent?.includes('点击预览'), '附件');
    props.onInstallArtifact.mockRejectedValueOnce(new Error('存储空间不足'));
    await text('使用该作品');
    expect(host.querySelector('ul[role="alert"]')!.textContent).toContain('使用失败：存储空间不足');
    await text('使用该作品');
    expect(props.notify).toHaveBeenCalledWith('已启用', 'success');
});

it('有留底时预览页给「恢复使用前的样式」，确认后才恢复', async () => {
    await DB.saveAssetRaw('collab_style_before', { 'journal-css': { applied: 'x' } });
    await ask(journal('.sully-journal-root{color:red}'));
    await button(item => !!item.textContent?.includes('点击预览'), '附件');
    await vi.waitFor(async () => { await act(pause); expect(host.textContent).toContain('恢复使用前的样式'); });
    await text('恢复使用前的样式', host);
    expect(props.onRestoreStyle).not.toHaveBeenCalled();
    await text('恢复');
    expect(props.onRestoreStyle).toHaveBeenCalledWith('journal-css', undefined);
    expect(props.notify).toHaveBeenCalledWith('已恢复使用前的样式', 'success');
});

it('导出失败：正文还在，重试只重新导出、不再请求模型', async () => {
    materialize.fail = true;
    const row = await ask('报告写好了。\n\n```artifact\ntitle: 报告\nformat: pdf\n---\n# 全文\n```');
    expect(thread()).toContain('报告写好了。');
    expect(thread()).toContain('导出失败');
    await text('重试导出');
    expect(thread()).toContain('导出失败，请重试');

    materialize.fail = false;
    await text('重试导出');
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[data-outcome="export-failed"]')).toBeNull();
    const [, reply] = await CollaborationStore.listMessages(row.id);
    expect(reply.attachments).toHaveLength(1);
    expect(reply.outcomes).toEqual([expect.objectContaining({ status: 'done', attachmentId: reply.attachments![0].id })]);
    expect(await CollaborationStore.getAsset(reply.attachments![0].assetId)).not.toBeNull();
});

it('协同设置里的「单次最大输出」：只收正整数，清空回到默认，发送时生效', async () => {
    await render();
    await aria('协同设置');
    const field = () => [...host.querySelectorAll('label')].find(item => item.textContent?.includes('单次最大输出'))!.querySelector('input')!;
    const fill = (value: string) => press(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
        field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    const leave = () => press(() => field().dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    const save = vi.spyOn(CollaborationStore, 'saveSettings');
    for (const typed of ['3', '32', '320', '3200', '32000']) await fill(typed);
    expect(save).not.toHaveBeenCalled();
    await leave();
    expect(save).toHaveBeenCalledTimes(1);
    expect((await CollaborationStore.loadSettings()).maxOutputTokens).toBe(32000);
    await fill('-5');
    await leave();
    expect(field().value).toBe('32000');
    expect((await CollaborationStore.loadSettings()).maxOutputTokens).toBe(32000);
    await fill('');
    await leave();
    expect((await CollaborationStore.loadSettings()).maxOutputTokens).toBeUndefined();
    await fill('2000'); // 没离开输入框就关掉面板，照样存下
    await act(async () => root.unmount());
    root = createRoot(host);
    await ask('好的');
    expect(JSON.parse(vi.mocked(safeFetchJson).mock.calls[0][1]!.body as string).max_tokens).toBe(8000);
});

it('草稿按窗口保存，重新打开还在；发送和删除窗口后清掉', async () => {
    const [a, b] = [session('甲'), session('乙')];
    await CollaborationStore.saveSession(a);
    await CollaborationStore.saveSession(b);
    await CollaborationStore.addDraftAttachment(a.id, { id: 'att', assetId: `asset-${charId}`, kind: 'source', name: '资料.txt', mimeType: 'text/plain', size: 1, createdAt: 1 }, new Blob(['x']));
    await render();
    await openWindow('窗口甲');
    await type('写到一半的要求');
    await openWindow('窗口乙');
    expect(composer().value).toBe('');
    expect(host.querySelector('.collab-ui-composer')!.textContent).not.toContain('资料.txt');

    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    await openWindow('窗口甲');
    expect(composer().value).toBe('写到一半的要求');
    expect(host.querySelector('.collab-ui-composer')!.textContent).toContain('资料.txt');

    vi.mocked(safeFetchJson).mockResolvedValue(answer('好的'));
    await aria('发送');
    await vi.waitFor(async () => { await act(pause); expect((await CollaborationStore.listMessages(a.id)).length).toBe(2); });
    expect(localStorage.getItem(`collaboration_draft_${a.id}`)).toBeNull();
    expect((await CollaborationStore.listMessages(a.id))[0]).toMatchObject({ content: '写到一半的要求', attachments: [expect.objectContaining({ name: '资料.txt' })] });
    expect((await CollaborationStore.listSessions(charId)).find(row => row.id === a.id)!.draftAttachments).toEqual([]);

    await openWindow('窗口乙');
    await type('另一份');
    expect(localStorage.getItem(`collaboration_draft_${b.id}`)).toBe('另一份');
    await aria('协同窗口列表');
    const row = [...host.querySelectorAll<HTMLElement>('aside .group')].find(item => item.textContent?.includes('窗口乙'))!;
    await press(() => [...row.querySelectorAll('button')].find(item => item.textContent === '删除')!.click());
    await text('永久删除窗口');
    expect(localStorage.getItem(`collaboration_draft_${b.id}`)).toBeNull();
});
