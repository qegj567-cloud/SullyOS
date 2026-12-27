// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import StickerNames from '../components/chat/StickerNames';
import { suggestStickerNames } from './emojiLibrary';

vi.mock('./emojiLibrary', async importOriginal => ({ ...await importOriginal<typeof import('./emojiLibrary')>(), suggestStickerNames: vi.fn() }));
vi.mock('../components/chat/EmojiImage', () => ({ default: () => null }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it('起名途中停止，已完成的批次留下，没轮到的不算失败', async () => {
    const items = Array.from({ length: 41 }, (_, index) => ({ name: '原名' + index, url: 'u' + index }));
    vi.mocked(suggestStickerNames)
        .mockImplementationOnce(async rows => ({ names: new Map(rows.map((row, index) => [row.name, '新名' + index])), errors: new Map() }))
        .mockImplementationOnce((_rows, _api, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('已停止', 'AbortError')))));
    const container = document.createElement('div');
    const root = createRoot(container);
    const click = (text: string) => act(async () => { [...container.querySelectorAll('button')].find(button => button.textContent!.includes(text))!.click(); });
    await act(async () => { root.render(createElement(StickerNames, { items: items as any, library: items as any, api: { baseUrl: 'b', apiKey: 'k', model: 'm' }, onChange: async () => {}, onClose: () => {} })); });
    await click('一键起名');
    expect(suggestStickerNames).toHaveBeenCalledTimes(2);
    await click('停止');
    const values = [...container.querySelectorAll('input')].map(input => input.value);
    expect(values.slice(0, 40).every(Boolean)).toBe(true);
    expect(values[40]).toBe('');
    expect(container.textContent).toContain('已保留 40 个名称');
    expect(container.textContent).toContain('重试剩余 1 张');
    expect(container.textContent).not.toContain('未取得名称');
    act(() => root.unmount());
});
