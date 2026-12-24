// @vitest-environment jsdom
// 梦境从发起那一刻起就能停：问上一份、上传途中停止，回到可以发起的样子，不转本机生成；交上云端之后停的是云端那份。
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ submit: vi.fn(), fetchDream: vi.fn(), cancelTask: vi.fn(async () => ({})), toast: vi.fn(), getCharacter: vi.fn(async () => ({ id: 'c1' })) }));
vi.mock('../context/OSContext', () => {
    const os = { addToast: h.toast, updateCharacter: vi.fn(), userProfile: { name: '用户' }, apiConfig: { apiKey: 'k', baseUrl: 'https://example.invalid', model: 'm' } };
    return { useOS: () => os };
});
vi.mock('./cloudGen/submit', () => ({ trySubmitCloudGeneration: h.submit }));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: { cancelTask: h.cancelTask, clearClientStateValue: async () => {} } }));
vi.mock('./chatContextRange', () => ({ loadCharacterContextMessages: async () => [] }));
vi.mock('./memoryPalace/pipeline', () => ({ injectMemoryPalace: async () => {} }));
vi.mock('./context', () => ({ ContextBuilder: { buildCharacterRequest: async () => [{ role: 'user', content: '导演指令' }] } }));
vi.mock('./db', () => ({ DB: { getCharacter: h.getCharacter } }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));
vi.mock('./dreamScript', async original => ({ ...await original<typeof import('./dreamScript')>(), fetchDreamScript: h.fetchDream }));

import DreamTheater from '../apps/DreamTheater';
import type { CloudGenSubmitInput } from './cloudGen/types';
import { getCloudGenJobById, putCloudGenJob } from './cloudGen/registry';
import { dreamSimStore } from './dreamSimStore';
import { getGenerationState } from './generationRuns';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const char = { id: 'c1', name: '小明', avatar: '' } as any;
let root: Root, host: HTMLDivElement;
const button = (label: string) => [...host.querySelectorAll('button')].find(node => node.textContent?.trim() === label);
const click = async (label: string) => { expect(button(label), label).toBeDefined(); await act(async () => { button(label)!.click(); }); };
/** 刚发起的半秒内按停止不算（真实双击），把钟拨过去再点。 */
const stop = async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2000);
    try { await click('停止'); } finally { clock.mockRestore(); }
};

beforeEach(async () => {
    localStorage.clear();
    h.submit.mockReset();
    h.fetchDream.mockReset();
    dreamSimStore.clear('c1');
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => root.render(React.createElement(DreamTheater, {
        char, onExit: vi.fn(),
    })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it('问上一份、上传途中停止：信号传给提交口，回到可以发起的样子，不在本机生成', async () => {
    let sent!: CloudGenSubmitInput;
    h.submit.mockImplementation((input: CloudGenSubmitInput) => new Promise((_, reject) => {
        sent = input;
        input.signal!.addEventListener('abort', () => reject(input.signal!.reason));
    }));
    await click('走进 TA 的梦');
    expect(sent.onSaving).toBeTypeOf('function');
    await stop();
    expect(sent.signal!.aborted).toBe(true);
    expect(button('走进 TA 的梦')).toBeDefined();
    expect(getGenerationState('dream:c1').status).toBe('idle');
    expect(dreamSimStore.getFor('c1').status).toBe('idle');
    expect(h.fetchDream).not.toHaveBeenCalled();
});

it('上一份开始写库：停止键收起', async () => {
    let sent!: CloudGenSubmitInput;
    let finish!: () => void;
    h.submit.mockImplementation((input: CloudGenSubmitInput) => { sent = input; return new Promise(resolve => { finish = () => resolve({ route: 'landed', jobId: 'j0' }); }); });
    await click('走进 TA 的梦');
    expect(button('停止')).toBeDefined();
    await act(async () => { sent.onSaving!(); });
    expect(button('停止')).toBeUndefined();
    await act(async () => finish());
});

it('交上云端之后：进度跟着登记走，停止键停的是云端那份', async () => {
    h.submit.mockImplementation(async (input: CloudGenSubmitInput) => {
        putCloudGenJob({ jobId: 'j1', purpose: 'dream', charId: 'c1', charName: '小明', uuid: 'u1', submittedAt: Date.now(), snapshotAt: Date.now(), status: 'running', notify: true, context: input.context });
        return { route: 'cloud', jobId: 'j1' };
    });
    await click('走进 TA 的梦');
    await act(async () => { await vi.waitFor(() => expect(getGenerationState('dream:c1').status).toBe('idle')); });
    expect(h.submit.mock.calls[0][0].notifyCopy).toEqual({ title: '小明的梦已成形', body: '点开看看 TA 梦见了什么', target: 'app:dream:c1' });
    await click('停止');
    expect(getCloudGenJobById('j1')).toBeNull();
    expect(button('走进 TA 的梦')).toBeDefined();
    await vi.waitFor(() => expect(h.cancelTask).toHaveBeenCalledWith('u1', expect.anything()));
});
