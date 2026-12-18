// @vitest-environment jsdom
// 捏人器里删除自定义部件（用户亲手确认的）：库里删掉了才让捏人器拿走；删不掉就留在列表里，提示一句「删除失败」。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./creatorPartsBlob', () => ({ loadCreatorPartsForRender: async () => [], creatorPartToBlobRefs: vi.fn() }));

import { CreatorIframe } from '../components/Like520Event';
import { OSProvider } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { DB } from './db';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

let unmount: (() => void) | undefined;
afterEach(() => { unmount?.(); unmount = undefined; vi.restoreAllMocks(); document.body.innerHTML = ''; });

async function deletePart(deleteResult: () => Promise<void>) {
    const toasts: { current: string[] } = { current: [] };
    function Toasts() { toasts.current = useOSStatus(s => s.toasts).map(t => t.message); return null; }
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    await act(async () => root.render(createElement(OSProvider, {
        children: [createElement(Toasts, { key: 't' }), createElement(CreatorIframe, { key: 'c', mode: 'char' })],
    })));
    unmount = () => act(() => root.unmount());
    const iframe = await vi.waitFor(() => host.querySelector('iframe')!);
    const post = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {});
    const remove = vi.spyOn(DB, 'deleteCustomCreatorPart').mockImplementation(deleteResult);
    await act(async () => window.dispatchEvent(new MessageEvent('message', {
        source: iframe.contentWindow, data: { type: 'like520_delete_custom_part', payload: { id: 'p1', categoryKey: 'hair', name: '卷发' } },
    })));
    const confirm = await vi.waitFor(() => Array.from(document.querySelectorAll('button')).find(b => b.textContent === '确认删除')!);
    await act(async () => confirm.click());
    await vi.waitFor(() => expect(remove).toHaveBeenCalledWith('p1'));
    await act(async () => { await remove.mock.results[0].value.catch(() => {}); });
    const confirmedRemoval = () => post.mock.calls.some(([data]) => (data as any)?.type === 'like520_confirm_delete_custom_part');
    return { toasts, confirmedRemoval };
}

it('删不掉时部件留在捏人器里，提示一句「删除失败」，不进「查看报错」', async () => {
    const error = vi.spyOn(console, 'error');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { toasts, confirmedRemoval } = await deletePart(() => Promise.reject(new Error('磁盘已满')));
    await vi.waitFor(() => expect(toasts.current).toContain('删除失败，请重试'));
    expect(confirmedRemoval()).toBe(false);
    expect(error.mock.calls.filter(([label]) => String(label).includes('Like520'))).toHaveLength(0);
}, 20000);

it('删掉了才让捏人器拿走', async () => {
    const { toasts, confirmedRemoval } = await deletePart(() => Promise.resolve());
    await vi.waitFor(() => expect(confirmedRemoval()).toBe(true));
    expect(toasts.current).not.toContain('删除失败，请重试');
}, 20000);
