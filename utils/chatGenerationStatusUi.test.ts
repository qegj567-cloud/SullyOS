// @vitest-environment jsdom
// 私聊附带的几个生成入口：停止后不写入、失败写在原处、重试不多写一遍。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThinkingChainBlock } from '../components/chat/MessageItem';
import MemoryRepairPortal from '../components/chat/MemoryRepairPortal';
import { DB } from './db';
import { dismissGeneration, getGenerationState } from './generationRuns';
import { diagnoseRecallIssue } from './memoryPalace/memoryRepair';
import { safeFetchJson } from './safeApi';
import { translateThinkingMessage } from './thinkingTranslation';

vi.mock('./safeApi', async importOriginal => ({ ...await importOriginal<typeof import('./safeApi')>(), safeFetchJson: vi.fn() }));
vi.mock('./memoryPalace/memoryRepair', async importOriginal => ({
    ...await importOriginal<typeof import('./memoryPalace/memoryRepair')>(),
    loadRecallRepairSnapshot: vi.fn(async () => ({
        receipt: { ts: 1, ids: ['n1'] }, boxes: [],
        standalone: [{ kind: 'memory', recalled: true, node: { id: 'n1', content: '一次旅行', room: 'living_room', createdAt: 1 } }],
    }) as any), diagnoseRecallIssue: vi.fn(),
}));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    HTMLDialogElement.prototype.showModal ??= () => {};
    HTMLDialogElement.prototype.close ??= () => {};
    vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { act(() => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.mocked(safeFetchJson).mockReset(); });

const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent!.includes(text));
const click = (text: string) => act(async () => { button(text)!.click(); });
/** 刚发起 500ms 内点停止不算，测试里把时间拨过去。 */
const passGrace = () => { const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now + 1000); };

describe('心象翻译', () => {
    const api = { baseUrl: 'https://translate.invalid/v1', apiKey: 'k', model: 'm' };
    const setup = async () => {
        const id = await DB.saveMessage({ charId: 'psyche-ui', role: 'assistant', type: 'text', content: '好', metadata: { thinkingChain: 'I am glad.' } });
        const message = (await DB.getMessageById(id))!;
        await act(async () => { root.render(createElement(ThinkingChainBlock, {
            chain: 'I am glad.', messageId: id, onTranslate: signal => translateThinkingMessage(message, api, '角色', undefined, signal),
        })); });
        await act(async () => { container.querySelector<HTMLButtonElement>('.sully-psyche-actions-button')!.click(); });
        return id;
    };

    it('停止后请求中断、不写入译文，可以再翻', async () => {
        const id = await setup();
        let signal!: AbortSignal;
        let finish!: (value: unknown) => void;
        vi.mocked(safeFetchJson).mockImplementationOnce((_url, init) => { signal = init!.signal!; return new Promise(resolve => { finish = resolve; }); });
        await click('翻译成中文');
        await vi.waitFor(() => expect(signal).toBeDefined());
        passGrace();
        await click('停止');
        expect(signal.aborted).toBe(true);
        await act(async () => { finish({ choices: [{ message: { content: '我很高兴。' } }] }); });
        expect((await DB.getMessageById(id))!.metadata.thinkingChainTranslation).toBeUndefined();
        expect(container.querySelector('[role=alert]')).toBeNull();
    });

    it('失败写在卡片里，重试成功后换成译文', async () => {
        const id = await setup();
        vi.mocked(safeFetchJson).mockRejectedValueOnce(new Error('API Error 429: rate limited')).mockResolvedValue({ choices: [{ message: { content: '我很高兴。' } }] });
        await click('翻译成中文');
        await vi.waitFor(() => expect(container.querySelector('.sully-psyche-translation-error')).not.toBeNull());
        expect(container.textContent).not.toContain('rate limited');
        await click('重试');
        await vi.waitFor(() => expect(container.textContent).toContain('我很高兴。'));
        expect(container.querySelector('.sully-psyche-translation-error')).toBeNull();
        dismissGeneration('chat:psyche-translation:' + id);
    });

    it('美化预览的静态渲染不受影响', () => {
        expect(renderToStaticMarkup(createElement(ThinkingChainBlock, { chain: '一段心象' }))).toContain('一段心象');
    });
});

describe('记忆排查', () => {
    const open = async () => {
        await act(async () => { root.render(createElement(MemoryRepairPortal, {
            initialTab: 'memory', char: { id: 'repair-ui', name: '角色' }, user: { name: '小明' }, apiConfig: {}, embeddingConfig: {},
            onClose: vi.fn(), canRevise: false, onPreview: vi.fn(), onAccept: vi.fn(),
        } as any)); });
        await click('和？？？说');
        const input = document.querySelector<HTMLTextAreaElement>('.memory-dialogue textarea')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, '地点有误');
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        return input;
    };
    const send = (input: HTMLTextAreaElement) => act(async () => { input.parentElement!.querySelector('button')!.click(); });
    const spoken = () => [...document.querySelectorAll('.memory-dialogue-bubble.user')].filter(item => item.textContent === '地点有误');

    it('失败时原话还在输入框，重试成功后只留一句', async () => {
        vi.mocked(diagnoseRecallIssue).mockRejectedValueOnce(new Error('API Error 500: boom')).mockResolvedValue({ reply: '请核对第一条。', suspectIds: [], reasons: {} });
        const input = await open();
        await send(input);
        expect(input.value).toBe('地点有误');
        expect(document.querySelector('[role=alert]')!.textContent).not.toContain('boom');
        await click('重试');
        expect(document.body.textContent).toContain('请核对第一条。');
        expect(spoken()).toHaveLength(1);
        expect(input.value).toBe('');
    });

    it('关掉窗口就中断请求，不留下失败提示', async () => {
        let signal!: AbortSignal;
        vi.mocked(diagnoseRecallIssue).mockImplementation(params => { signal = params.signal!; return new Promise(() => {}); });
        await send(await open());
        passGrace();
        await act(async () => { root.render(null); });
        expect(signal.aborted).toBe(true);
        expect(getGenerationState('chat:memory-repair:repair-ui').status).toBe('idle');
    });
});
