// @vitest-environment jsdom
import { settleTurns } from './testSettle';
import { Blob as NodeBlob } from 'node:buffer';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CollaborationWindow from '../features/collaboration/CollaborationWindow';
import { CollaborationStore } from '../features/collaboration/store';
import { DEFAULT_COLLABORATION_SETTINGS, type CollaborationMessage, type CollaborationSession } from '../features/collaboration/types';
import { collaborationProfileFromApi } from '../features/collaboration/api';
import { safeFetchJson } from './safeApi';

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
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const api = { baseUrl: 'https://api.example/v1', apiKey: 'key', model: 'model', stream: false, temperature: 0.8 };
let root: Root;
let host: HTMLDivElement;
let props: any;
let charId: string;
let resolveReply: (content: string) => void;
let rejectReply: (error: Error) => void;

const session = (name: string): CollaborationSession => ({
    id: `${charId}-${name}`, charId, title: `窗口${name}`, mode: 'focused', createdAt: 1, updatedAt: 1,
    contextSnapshot: '角色背景', focusedSnapshotWithoutThinking: true,
});
const message = (sessionId: string, role: CollaborationMessage['role'], content: string, createdAt: number, extra: Partial<CollaborationMessage> = {}): CollaborationMessage =>
    ({ id: `${sessionId}-${createdAt}`, sessionId, role, content, createdAt, ...extra });
const contents = async (sessionId: string) => (await CollaborationStore.listMessages(sessionId)).map(row => row.content);

beforeEach(async () => {
    vi.mocked(safeFetchJson).mockReset();
    vi.mocked(safeFetchJson).mockImplementation((_url, init: any) => new Promise((resolve, reject) => {
        resolveReply = content => resolve({ choices: [{ message: { content } }] });
        rejectReply = reject;
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    HTMLElement.prototype.scrollTo = vi.fn();
    charId = crypto.randomUUID();
    const character = { id: charId, name: '测试角色', avatar: '', emojiIds: [] };
    props = {
        open: true, character, user: { name: '小明', avatar: '' }, theme: { user: {}, ai: {} },
        chatApi: api, apiPresets: [], availableModels: [], characters: [character], groups: [], emojis: [], emojiCategories: [],
        recentChatMessages: [], chatCollaborationEnabled: false, onClose: vi.fn(), onSendToChat: vi.fn(), onInstallArtifact: vi.fn(),
        onArchiveToMemory: vi.fn(async () => '已存入'), onToggleChatCollaboration: vi.fn(), notify: vi.fn(),
    };
    const profile = collaborationProfileFromApi(api, 'chat', '当前 ChatApp');
    await CollaborationStore.saveSettings({ ...DEFAULT_COLLABORATION_SETTINGS, immersive: profile, focused: profile });
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
const pause = () => settleTurns(30);
// 状态更新到 act 结束才生效，生效后触发的读库要再等一拍。
async function press(run: () => unknown) {
    await act(async () => { run(); await pause(); });
    await act(pause);
}
const button = (match: (item: HTMLButtonElement) => boolean, label: string) => {
    const found = [...host.querySelectorAll('button')].find(match);
    expect(found, label).toBeDefined();
    return press(() => found!.click());
};
const text = (label: string) => button(item => item.textContent?.trim() === label, label);
const aria = (label: string) => button(item => item.getAttribute('aria-label') === label, label);
const drawerRow = (title: string) => [...host.querySelectorAll<HTMLElement>('aside .group')].find(row => row.textContent?.includes(title))!;
async function openWindow(title: string) {
    await aria('协同窗口列表');
    await press(() => drawerRow(title).querySelector('button')!.click());
}
async function drawerAction(title: string, label: string) {
    await aria('协同窗口列表');
    await press(() => [...drawerRow(title).querySelectorAll('button')].find(item => item.textContent === label)!.click());
}
async function render() {
    await press(() => root.render(createElement(CollaborationWindow, props)));
    await vi.waitFor(() => expect(host.querySelector('[aria-label="协同窗口列表"]')).not.toBeNull());
}
const input = (selector: string, value: string) => act(async () => {
    const element = host.querySelector<HTMLTextAreaElement>(selector)!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
});
const finish = press;
const alertText = () => host.querySelector('[role=alert]')?.textContent ?? undefined;
/** 一轮刚开始半秒内的点按不算停止。 */
const stop = async (press: () => Promise<void>) => { await act(() => new Promise(resolve => setTimeout(resolve, 520))); await press(); };
const thread = () => host.querySelector('.collab-ui-thread')!.textContent!;
const requested = () => vi.waitFor(() => expect(safeFetchJson).toHaveBeenCalled());

async function seedTwo() {
    const [a, b] = [session('甲'), session('乙')];
    for (const row of [a, b]) {
        await CollaborationStore.saveSession(row);
        await CollaborationStore.saveMessage(message(row.id, 'user', `${row.title}的需求`, 1));
        await CollaborationStore.saveMessage(message(row.id, 'assistant', `${row.title}的旧回复`, 2));
    }
    await render();
    return { a, b };
}

it('生成途中换窗口：结果只写回发起的窗口，新窗口照常显示、重新生成只换自己的回复', async () => {
    const { a, b } = await seedTwo();
    await openWindow('窗口甲');
    await input('.collab-ui-composer textarea', '再改一版');
    await aria('发送');
    await requested();
    const finishA = resolveReply;
    await openWindow('窗口乙');
    expect(thread()).toContain('窗口乙的旧回复');

    // 甲还在生成，乙不受影响，能发起自己的一轮
    await aria('重新生成上一条回复');
    await text('重新生成');
    await vi.waitFor(() => expect(safeFetchJson).toHaveBeenCalledTimes(2));
    const finishB = resolveReply;
    await finish(() => finishA('甲的新回复'));
    expect(thread()).not.toContain('甲的新回复');
    await finish(() => finishB('乙的新回复'));

    expect(await contents(a.id)).toEqual(['窗口甲的需求', '窗口甲的旧回复', '再改一版', '甲的新回复']);
    expect(await contents(b.id)).toEqual(['窗口乙的需求', '乙的新回复']);
    expect(thread()).toContain('乙的新回复');
    await openWindow('窗口甲');
    expect(thread()).toContain('甲的新回复');
});

it('生成途中归档或删除窗口：归档不被撤销，删掉的窗口和消息不写回来', async () => {
    const { a, b } = await seedTwo();
    await openWindow('窗口甲');
    await input('.collab-ui-composer textarea', '继续');
    await aria('发送');
    await requested();
    const finishA = resolveReply;
    await drawerAction('窗口甲', '归档');
    await text('仅归档，不写记忆');
    await finish(() => finishA('甲的新回复'));
    const archived = (await CollaborationStore.listSessions(charId)).find(row => row.id === a.id)!;
    expect(archived.archivedAt).toBeTruthy();
    expect(await contents(a.id)).toContain('甲的新回复');

    await openWindow('窗口乙');
    await input('.collab-ui-composer textarea', '继续');
    await aria('发送');
    await vi.waitFor(() => expect(safeFetchJson).toHaveBeenCalledTimes(2));
    await drawerAction('窗口乙', '删除');
    await text('永久删除窗口');
    await finish(() => resolveReply('乙的新回复'));
    expect((await CollaborationStore.listSessions(charId)).map(row => row.id)).toEqual([a.id]);
    expect(await contents(b.id)).toEqual([]);
});

const withFile = (sessionId: string, assetId: string) => message(sessionId, 'assistant', '旧文件在这', 2, {
    attachments: [{ id: `att-${assetId}`, assetId, kind: 'artifact', name: '旧版.md', mimeType: 'text/markdown', size: 1, createdAt: 2 }],
});

it('重新生成失败、点停止、没配 API，旧回复和其中的文件都在；成功后才替换', async () => {
    const a = session('甲');
    await CollaborationStore.saveSession(a);
    await CollaborationStore.saveMessage(message(a.id, 'user', '做份文件', 1));
    await CollaborationStore.saveMessage(withFile(a.id, `asset-${charId}`));
    await render();
    await openWindow('窗口甲');
    const reroll = async () => { await aria('重新生成上一条回复'); await text('重新生成'); };
    const kept = async () => {
        expect(await contents(a.id)).toContain('旧文件在这');
        expect((await CollaborationStore.listLibraryFiles(charId)).map(file => file.name)).toEqual(['旧版.md']);
        expect(thread()).toContain('旧文件在这');
    };

    await reroll();
    await requested();
    expect(JSON.stringify(vi.mocked(safeFetchJson).mock.calls[0][1])).not.toContain('旧文件在这');
    expect(thread()).not.toContain('旧文件在这');
    await finish(() => rejectReply(new TypeError('Failed to fetch')));
    await kept();
    expect(alertText()).toContain('API 请求失败');
    expect(alertText()).not.toContain('Failed to fetch');
    expect(props.notify).not.toHaveBeenCalled();

    await reroll();
    await stop(() => aria('停止生成'));
    await kept();
    // 停止不算失败，不留提示；失败提示也不写进对话记录
    expect(alertText()).toBeUndefined();
    expect(await contents(a.id)).toEqual(['做份文件', '旧文件在这']);

    const configured = props;
    props = { ...props, chatApi: { ...api, baseUrl: '', model: '' } };
    await render();
    vi.mocked(safeFetchJson).mockClear();
    await aria('重新生成上一条回复');
    expect(safeFetchJson).not.toHaveBeenCalled();
    await kept();
    props = configured;
    await render();

    await reroll();
    await finish(() => resolveReply('新文件在这'));
    expect(await contents(a.id)).toEqual(['做份文件', '新文件在这']);
    expect(await CollaborationStore.listLibraryFiles(charId)).toEqual([]);
});

it('编辑后重发失败：改过的文字已保存，后面的对话都在；成功后才移除', async () => {
    const a = session('甲');
    await CollaborationStore.saveSession(a);
    for (const row of [message(a.id, 'user', '第一问', 1), message(a.id, 'assistant', '第一答', 2), message(a.id, 'user', '第二问', 3), message(a.id, 'assistant', '第二答', 4)]) {
        await CollaborationStore.saveMessage(row);
    }
    await render();
    await openWindow('窗口甲');
    const edit = async (from: string, to: string) => {
        const bubble = [...host.querySelectorAll<HTMLElement>('.collab-message-bubble-user')].find(item => item.textContent?.includes(from))!;
        await press(() => bubble.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
        await text('编辑并重新生成');
        await input('[aria-labelledby="collaboration-message-editor-title"] textarea', to);
        await text('保存并重新生成');
        await text('确认重新生成');
    };
    await edit('第一问', '改过的第一问');
    await requested();
    await finish(() => rejectReply(new TypeError('Failed to fetch')));
    expect(await contents(a.id)).toEqual(['改过的第一问', '第一答', '第二问', '第二答']);
    // 重试从改过的那条重新生成，不再确认、不重复写入
    await text('重试');
    await vi.waitFor(() => expect(safeFetchJson).toHaveBeenCalledTimes(2));
    expect(JSON.stringify(vi.mocked(safeFetchJson).mock.calls[1][1])).not.toContain('第二问');
    await finish(() => rejectReply(new TypeError('Failed to fetch')));
    expect(await contents(a.id)).toEqual(['改过的第一问', '第一答', '第二问', '第二答']);

    await edit('改过的第一问', '再改一次');
    await finish(() => resolveReply('新的回答'));
    expect(await contents(a.id)).toEqual(['再改一次', '新的回答']);
});

it('总结归档期间换窗口、改分类、重复点归档：不踢出当前窗口，不丢改动，只写一次记忆', async () => {
    const { a } = await seedTwo();
    await drawerAction('窗口甲', '归档');
    await text('总结并归档');
    await requested();
    await openWindow('窗口乙');
    await drawerAction('窗口甲', '归档');
    await CollaborationStore.updateSession(a.id, { categoryId: '新分类' });
    await finish(() => resolveReply('我们一起整理了文件。'));
    expect(props.onArchiveToMemory).toHaveBeenCalledTimes(1);
    expect(safeFetchJson).toHaveBeenCalledTimes(1);
    expect((await CollaborationStore.listSessions(charId)).find(row => row.id === a.id)).toMatchObject({ categoryId: '新分类', archivedAt: expect.any(Number), memoryArchivedAt: expect.any(Number) });
    expect(thread()).toContain('窗口乙的旧回复');
});

it('窗口列表标出别的窗口正在生成、生成失败', async () => {
    await seedTwo();
    await openWindow('窗口甲');
    await aria('重新生成上一条回复');
    expect(host.textContent).toContain('中途停止或生成失败时保留原回复');
    await text('重新生成');
    await requested();
    await openWindow('窗口乙');
    expect(drawerRow('窗口甲').textContent).toContain('正在生成');
    await finish(() => rejectReply(new TypeError('Failed to fetch')));
    expect(drawerRow('窗口甲').textContent).toContain('生成失败');
    expect(drawerRow('窗口乙').textContent).not.toContain('生成失败');
});

it('归档总结能停；失败写在窗口列表那一行，重试不再确认', async () => {
    const { a } = await seedTwo();
    await drawerAction('窗口甲', '归档');
    await text('总结并归档');
    await requested();
    await stop(() => text('停止'));
    expect(alertText()).toBeUndefined();
    await drawerAction('窗口甲', '归档');
    await text('总结并归档');
    await finish(() => rejectReply(new TypeError('Failed to fetch')));
    expect(alertText()).toContain('API 请求失败');
    expect(props.onArchiveToMemory).not.toHaveBeenCalled();
    await text('重试');
    await finish(() => resolveReply('我们一起整理了文件。'));
    expect(props.onArchiveToMemory).toHaveBeenCalledTimes(1);
    expect((await CollaborationStore.listSessions(charId)).find(row => row.id === a.id)!.archivedAt).toBeTruthy();
});

it('关闭协同工作、离开聊天后照常跑完；中途回来仍显示生成中、能停', async () => {
    const { a, b } = await seedTwo();
    const send = async (title: string) => {
        await openWindow(title);
        await input('.collab-ui-composer textarea', '继续');
        await aria('发送');
        await requested();
    };
    const leaveAndReturn = async (title: string) => {
        await act(async () => root.unmount());
        root = createRoot(host);
        await render();
        await openWindow(title);
    };
    await send('窗口甲');
    await leaveAndReturn('窗口甲');
    expect(thread()).toContain('正在处理');
    await finish(() => resolveReply('甲的新回复'));
    expect(thread()).toContain('甲的新回复');
    expect(await contents(a.id)).toContain('甲的新回复');

    vi.mocked(safeFetchJson).mockClear();
    await send('窗口乙');
    await press(() => { props = { ...props, open: false }; root.render(createElement(CollaborationWindow, props)); });
    expect(vi.mocked(safeFetchJson).mock.calls[0][1]!.signal!.aborted).toBe(false);
    props = { ...props, open: true };
    await render();
    await openWindow('窗口乙');
    await stop(() => aria('停止生成'));
    expect(vi.mocked(safeFetchJson).mock.calls[0][1]!.signal!.aborted).toBe(true);
    await finish(() => resolveReply('不该写入'));
    expect(await contents(b.id)).toEqual(['窗口乙的需求', '窗口乙的旧回复', '继续']);
    expect(thread()).not.toContain('正在处理');
});

it('聊天记录里的附件大小是 0 时显示文件的实际大小，记录不变', async () => {
    const a = session('甲'), row = withFile(a.id, `asset-size-${charId}`);
    row.attachments![0].size = 0;
    await CollaborationStore.saveSession(a);
    await CollaborationStore.saveMessage(row);
    await CollaborationStore.saveAsset({ id: `asset-size-${charId}`, blob: new NodeBlob(['x'.repeat(2048)]) as Blob, createdAt: 1 }); // jsdom 的 Blob 存不进模拟的数据库
    await render();
    await openWindow('窗口甲');
    await vi.waitFor(async () => { await act(async () => { await pause(); }); expect(thread()).toContain('2.0 KB'); });
    expect((await CollaborationStore.listMessages(a.id))[0].attachments![0].size).toBe(0);
});
