// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), track: vi.fn(), fetch: vi.fn(), compress: vi.fn(), store: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({
    apiConfig: { baseUrl: 'https://example.invalid/v1', model: 'm' }, userProfile: { name: '小明' }, addToast: mocks.toast,
}) }));
vi.mock('./apiSlots', () => ({ resolveGlobalMainApi: (api: unknown) => api, isRunnableLlmApi: () => true }));
vi.mock('./safeApi', () => ({ safeFetchJson: mocks.fetch }));
vi.mock('./analytics', () => ({ trackEvent: mocks.track }));
vi.mock('./file', () => ({ processImageToBlob: mocks.compress, isAnimatedImage: async () => false }));
vi.mock('./blobRef', async importOriginal => ({ ...(await importOriginal<typeof import('./blobRef')>()), putImageBlobDeduped: mocks.store }));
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
    expect(host.querySelector('[role=alert]')?.textContent).toContain('回复被截断');
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith('生成群友', { mode: 'random', result: 'empty' });
    await act(async () => root.unmount());
});

it('能停；失败写在原处，重试沿用填好的方向', async () => {
    const press = (label: string) => act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)!.click());
    mocks.fetch.mockReturnValueOnce(new Promise(() => {}));
    await clickGenerate();
    await press('停止');
    expect(mocks.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    expect(host.querySelector('[role=alert]')).toBeNull();

    mocks.fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await clickGenerate();
    expect(host.querySelector('[role=alert]')?.textContent).toContain('API 请求失败');
    mocks.fetch.mockResolvedValueOnce(reply('[{"name":"阿杰","persona":"夜猫子"}]'));
    await press('重试');
    expect(mocks.fetch.mock.calls[2][1].body).toBe(mocks.fetch.mock.calls[1][1].body);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(mocks.toast).not.toHaveBeenCalled();
    await act(async () => root.unmount());
});

describe('群友头像', () => {
    const npc = { id: 'npc_a', name: '阿杰', persona: '', createdAt: 1 };
    const applied = () => onChange.mock.calls.at(-1)![0]([npc])[0];

    const pick = async () => {
        vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:pick', revokeObjectURL: () => {} }));
        await render([npc]);
        await act(async () => (host.querySelector('[aria-label="更换阿杰的头像"]') as HTMLButtonElement).click());
        const input = host.querySelector('input[type="file"]') as HTMLInputElement;
        const file = new File(['x'], 'a.png', { type: 'image/png' });
        Object.defineProperty(input, 'files', { value: [file], configurable: true });
        await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
        const photo = document.querySelector('dialog img') as HTMLImageElement;
        Object.defineProperties(photo, { naturalWidth: { value: 400 }, naturalHeight: { value: 300 } });
        await act(async () => photo.dispatchEvent(new Event('load')));
        return file;
    };
    const keepOriginal = () => act(async () => Array.from(document.querySelectorAll<HTMLButtonElement>('dialog button')).find(b => b.textContent === '使用原图')!.click());

    it('选图后先进裁剪页，确认后才把成品存成令牌写进草稿', async () => {
        const product = new Blob(['small'], { type: 'image/jpeg' });
        mocks.compress.mockResolvedValueOnce(product);
        mocks.store.mockResolvedValueOnce({ token: 'blobref:b_npc', reused: false });
        const file = await pick();
        expect(mocks.store).not.toHaveBeenCalled();
        expect(onChange).not.toHaveBeenCalled();
        await keepOriginal();
        expect(mocks.compress).toHaveBeenCalledWith(file);
        expect(mocks.store).toHaveBeenCalledWith(product);
        expect(applied().avatar).toBe('blobref:b_npc');
        expect(document.querySelector('dialog')).toBeNull();
        await act(async () => root.unmount());
    });

    it('保存失败时裁剪页留着并显示原因，可以直接再试', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const failure = Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
        mocks.compress.mockResolvedValue(new Blob(['small']));
        mocks.store.mockRejectedValueOnce(failure).mockResolvedValueOnce({ token: 'blobref:b_npc', reused: false });
        await pick();
        await keepOriginal();
        expect(document.querySelector('dialog [role="alert"]')!.textContent).toBe('存储空间不足，图片未保存');
        expect(warn.mock.calls.at(-1)).toContain(failure);
        expect(onChange).not.toHaveBeenCalled();
        expect(mocks.toast).not.toHaveBeenCalled();
        await keepOriginal();
        expect(applied().avatar).toBe('blobref:b_npc');
        expect(document.querySelector('dialog')).toBeNull();
        warn.mockRestore();
        await act(async () => root.unmount());
    });

    it('有头像时可以恢复首字头像', async () => {
        await render([{ ...npc, avatar: 'blobref:b_npc' }]);
        await act(async () => (host.querySelector('[aria-label="恢复首字头像"]') as HTMLButtonElement).click());
        expect(applied().avatar).toBeUndefined();
        await act(async () => root.unmount());
    });
});
