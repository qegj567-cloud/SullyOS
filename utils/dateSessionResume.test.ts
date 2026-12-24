// @vitest-environment jsdom
// 见面从挂起恢复后的对话画面（见 docs/date-leave-reminder.md）：记录是挂载后才异步读回来的，
// 读回来的还是挂起时那条就别重播；离开期间到了新回复才接着播。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { DateState } from '../types';

vi.mock('../context/OSContext', () => ({ useOS: () => ({
    theme: {}, apiConfig: {}, registerBackHandler: () => () => {}, addToast: vi.fn(), updateCharacter: vi.fn(),
}) }));
vi.mock('../components/date/DateSettings', () => ({ default: () => null }));
import DateSession, { rebuildDateState } from '../components/date/DateSession';
import { announceLlmRetry, bindLlmRetryNotice } from './llmRetryNotice';

const OLD_REPLY = '[normal] 第一句。\n[normal] 第二句。\n[normal] 第三句。';
const row = (id: number, content: string) => ({
    id, charId: 'c', role: 'assistant', type: 'text', timestamp: id, content,
    metadata: { source: 'date', dateEncounterId: 'e' },
});

const host = document.createElement('div');
document.body.append(host);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root = createRoot(host);
afterEach(async () => { await act(async () => root.unmount()); root = createRoot(host); });

const mount = async (messages: any[], snapshotRef: React.MutableRefObject<DateState | null>, initialState: DateState, extra: object = {}) => {
    const props = {
        char: { id: 'c', name: '角色', avatar: '' }, userProfile: { name: '用户' }, encounterId: 'e', peekStatus: '',
        onSendMessage: async () => '', onReroll: async () => '', onExit: () => {}, onEditMessage: () => {},
        onDeleteMessage: () => {}, onDeleteMessages: async () => {}, onSettings: () => {},
        initialState, snapshotRef, ...extra,
    };
    await act(async () => root.render(React.createElement(DateSession, { ...props, messages } as any)));
    return (next: any[]) => act(async () => root.render(React.createElement(DateSession, { ...props, messages: next } as any)));
};

const restoredAtSecondLine = (): DateState => ({
    dialogueQueue: [{ text: '第三句。' } as any],
    dialogueBatch: [{ text: '第一句。' }, { text: '第二句。' }, { text: '第三句。' }] as any,
    currentText: '第二句。', isNovelMode: false, timestamp: 1, peekStatus: '',
    lastAssistantContent: OLD_REPLY,
});

it('恢复后读回的还是挂起时那条回复 → 停在原来那一句，不从头重播', async () => {
    const snapshotRef = { current: null as DateState | null };
    const setMessages = await mount([], snapshotRef, restoredAtSecondLine());
    await setMessages([row(1, OLD_REPLY)]);
    expect(snapshotRef.current?.currentText).toBe('第二句。');
    expect(snapshotRef.current?.dialogueQueue).toHaveLength(1);
});

it('离开期间到了新回复 → 读回来时接着播新的那批', async () => {
    const snapshotRef = { current: null as DateState | null };
    const setMessages = await mount([], snapshotRef, restoredAtSecondLine());
    await setMessages([row(1, OLD_REPLY), row(2, '[normal] 你回来啦。\n[normal] 刚才去哪了？')]);
    expect(snapshotRef.current?.currentText).toBe('你回来啦。');
    expect(snapshotRef.current?.lastAssistantContent).toContain('刚才去哪了');
});

// ── 页面重开后还原的场次：台词从上一条回复拼回来，等的那一轮落定后接着播 ──

const LOOK: DateState = { dialogueQueue: [], dialogueBatch: [], currentText: '', currentSpriteKey: 'happy', isNovelMode: false, timestamp: 1, peekStatus: '' };
const userRow = (id: number) => ({ ...row(id, '你好'), role: 'user' });
const mountRestored = async (pendingTurn: Promise<unknown>, restoredTurn: 'send' | 'reroll', messages: any[], handlers: Record<string, unknown> = {}) => {
    const snapshotRef = { current: null as DateState | null };
    const char = { id: 'c', name: '角色', avatar: '', dateObserve: { enabled: true } } as any;
    const base = {
        char, userProfile: { name: '用户' }, encounterId: 'e', peekStatus: '', snapshotRef, pendingTurn, restoredTurn,
        initialState: rebuildDateState(LOOK, row(1, OLD_REPLY) as any, char), onStopGeneration: () => true,
        onSendMessage: vi.fn(async () => ''), onReroll: vi.fn(async () => ''), onExit: () => {}, onEditMessage: () => {},
        onDeleteMessage: () => {}, onDeleteMessages: async () => {}, onSettings: () => {}, ...handlers,
    };
    const render = (next: any[], extra: object = {}) => act(async () => root.render(React.createElement(DateSession, { ...base, ...extra, messages: next } as any)));
    await render(messages);
    return { snapshotRef, render };
};
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(el => el.textContent === label);

it('没有上一条回复时画面显示等待文字；有就停在最后一句，立绘开关原样保留', () => {
    const char = { id: 'c', name: '角色', avatar: '' } as any;
    expect(rebuildDateState(LOOK, null, char)).toMatchObject({ currentText: '等待对方出现……', lastAssistantContent: '', currentSpriteKey: 'happy' });
    expect(rebuildDateState(LOOK, row(1, OLD_REPLY) as any, char)).toMatchObject({ currentText: '第三句。', dialogueQueue: [], lastAssistantContent: OLD_REPLY });
});

it('回复比「落定」先读到：等待时停在上一句，落定后当作刚到的从头播', async () => {
    let settle!: () => void;
    const reply = '[normal] 你回来啦。\n[normal] 刚才去哪了？';
    const { snapshotRef } = await mountRestored(new Promise<void>(resolve => { settle = resolve; }), 'send', [row(1, OLD_REPLY), userRow(2), row(3, reply)]);
    expect(snapshotRef.current?.currentText).toBe('第三句。');
    expect(host.querySelector('[aria-label="停止生成"]')).toBeTruthy();
    await act(async () => settle());
    expect(snapshotRef.current?.currentText).toBe('你回来啦。');
    expect(snapshotRef.current?.dialogueQueue).toHaveLength(1);
    expect(host.querySelector('[aria-label="停止生成"]')).toBeNull();
});

it('等的那一轮失败：原处写明原因，重试发原话；画面不重播', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onSendMessage = vi.fn(async () => '');
    const { snapshotRef } = await mountRestored(Promise.reject(new Error('LLM API error 429: too many')), 'send', [row(1, OLD_REPLY), userRow(2)], { onSendMessage });
    expect(host.textContent).toContain('API 请求失败');
    expect(snapshotRef.current?.currentText).toBe('第三句。');
    await act(async () => { button('重试')!.click(); });
    expect(onSendMessage).toHaveBeenCalledWith('你好', undefined);
});

it('等的是重掷：失败后重试仍是重掷', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onReroll = vi.fn(async () => '');
    await mountRestored(Promise.reject(new Error('云端超时')), 'reroll', [userRow(1), row(2, OLD_REPLY)], { onReroll });
    await act(async () => { button('重试')!.click(); });
    expect(onReroll).toHaveBeenCalledOnce();
});

it('失败原因写在画面上之后回复又到了：接上那一轮，撤掉原因、播新的回复；停在原来那句的不从头重播', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { snapshotRef, render } = await mountRestored(Promise.reject(new Error('云端任务已结束，但未收到结果')), 'send', [row(1, OLD_REPLY), userRow(2)]);
    expect(host.textContent).toContain('未收到结果');
    let settle!: () => void;
    const late = new Promise<void>(resolve => { settle = resolve; });
    await render([row(1, OLD_REPLY), userRow(2)], { pendingTurn: late });
    expect(host.textContent).not.toContain('未收到结果');
    expect(host.querySelector('[aria-label="停止生成"]')).toBeTruthy();
    expect(snapshotRef.current?.currentText).toBe('第三句。');
    await act(async () => settle());
    expect(host.querySelector('[aria-label="停止生成"]')).toBeNull();
    expect(snapshotRef.current?.currentText).toBe('第三句。');
    await render([row(1, OLD_REPLY), userRow(2), row(3, '[normal] 刚才走神了。')], { pendingTurn: late });
    expect(snapshotRef.current?.currentText).toBe('刚才走神了。');
    expect(button('重试')).toBeUndefined();
});

it('等回复期间自动重试：提示写在停止按钮那一条里，等完收起', async () => {
    const { signal } = new AbortController();
    bindLlmRetryNotice(signal, 'date:c');
    await mount([], { current: null }, restoredAtSecondLine(), { pendingTurn: new Promise(() => {}), onStopGeneration: () => true });
    const stop = () => host.querySelector('button[aria-label="停止生成"]')!;
    expect(stop().textContent).toBe('停止生成');
    let done!: () => void;
    await act(async () => { done = announceLlmRetry(signal, 1); });
    expect(stop().textContent).toBe('服务繁忙，正在重试（1/2）停止生成');
    expect(host.querySelector('[role="status"]')?.textContent).toBe('服务繁忙，正在重试（1/2）');
    await act(async () => done());
    expect(stop().textContent).toBe('停止生成');
});
