// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), track: vi.fn(), fetch: vi.fn(), processImage: vi.fn(), toRef: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    apiConfig: { baseUrl: 'https://example.invalid/v1', model: 'm' }, userProfile: { name: '小明' }, addToast: mocks.toast,
}) }));
vi.mock('./apiSlots', () => ({ resolveGlobalMainApi: (api: unknown) => api, isRunnableLlmApi: () => true }));
vi.mock('./safeApi', () => ({ safeFetchJson: mocks.fetch }));
vi.mock('./analytics', () => ({ trackEvent: mocks.track }));
// 头像走群头像同一条路：processImage 压缩 → migrateDataUrlToRef 存成令牌
vi.mock('./file', () => ({ processImage: mocks.processImage }));
vi.mock('./blobRef', async importOriginal => ({ ...(await importOriginal<typeof import('./blobRef')>()), migrateDataUrlToRef: mocks.toRef }));
import GroupNpcEditor from '../components/chat/GroupNpcEditor';

const reply = (content: string) => ({ choices: [{ message: { content }, finish_reason: 'stop' }] });

let root: Root;
let host: HTMLDivElement;
const onChange = vi.fn();
const render = (npcs: any[] = []) => act(async () => root.render(React.createElement(GroupNpcEditor, { npcs, onChange, groupName: '水群', members: [] })));
const clickGenerate = () => act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '生成')!.click());

beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div'); document.body.append(host); root = createRoot(host);
    await render();
});
afterEach(() => { host.remove(); vi.unstubAllGlobals(); });

it('生成结果追加进草稿，并计一次成功', async () => {
    mocks.fetch.mockResolvedValueOnce(reply('[{"name":"阿杰","persona":"夜猫子"}]'));
    await clickGenerate();
    expect(onChange).toHaveBeenCalledTimes(1);
    const updater = onChange.mock.calls[0][0];
    expect(updater([]).map((npc: { name: string }) => npc.name)).toEqual(['阿杰']);
    expect(mocks.track).toHaveBeenCalledWith('生成群友', { mode: 'random', result: 'ok' });
    await act(async () => root.unmount());
});

it('编辑器关掉后迟到的生成结果作废：请求被撤掉，不改草稿、不提示、不计数', async () => {
    let resolve!: (value: unknown) => void;
    mocks.fetch.mockReturnValueOnce(new Promise(r => { resolve = r; }));
    await clickGenerate();
    const signal: AbortSignal = mocks.fetch.mock.calls[0][1].signal;
    expect(signal.aborted).toBe(false);
    await act(async () => root.unmount());
    expect(signal.aborted).toBe(true);
    await act(async () => resolve(reply('[{"name":"阿杰","persona":"夜猫子"}]')));
    expect(onChange).not.toHaveBeenCalled();
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.track).not.toHaveBeenCalled();
});

it('被输出上限截断、什么都没解析出来时直接说原因', async () => {
    mocks.fetch.mockResolvedValueOnce({ choices: [{ message: { content: '[{"name":"阿' }, finish_reason: 'length' }] });
    await clickGenerate();
    expect(onChange).not.toHaveBeenCalled();
    expect(String(mocks.toast.mock.calls[0][0])).toContain('回复被截断');
    expect(mocks.track).toHaveBeenCalledWith('生成群友', { mode: 'random', result: 'empty' });
    await act(async () => root.unmount());
});

describe('群友头像', () => {
    const npc = { id: 'npc_a', name: '阿杰', persona: '', createdAt: 1 };
    const applied = () => onChange.mock.calls.at(-1)![0]([npc])[0];

    it('点头像选图：和群头像同一条路压缩并存成令牌', async () => {
        mocks.processImage.mockResolvedValueOnce('data:image/jpeg;base64,AAA');
        mocks.toRef.mockResolvedValueOnce('blobref:b_npc');
        await render([npc]);
        await act(async () => (host.querySelector('[aria-label="更换阿杰的头像"]') as HTMLButtonElement).click());
        const input = host.querySelector('input[type="file"]') as HTMLInputElement;
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
        expect(mocks.processImage).toHaveBeenCalledWith(file);
        expect(mocks.toRef).toHaveBeenCalledWith('data:image/jpeg;base64,AAA');
        expect(applied().avatar).toBe('blobref:b_npc');
        await act(async () => root.unmount());
    });

    it('有头像时可以换回首字头像', async () => {
        await render([{ ...npc, avatar: 'blobref:b_npc' }]);
        await act(async () => (host.querySelector('[aria-label="换回首字头像"]') as HTMLButtonElement).click());
        expect(applied().avatar).toBeUndefined();
        await act(async () => root.unmount());
    });
});
