// @vitest-environment jsdom
/** HTML 卡片离开页面时要停掉量高度的监听，否则回到桌面后浏览器每帧报一次 ResizeObserver loop。 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import HtmlCard from '../components/chat/HtmlCard';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

it('卡片卸载时断开高度监听', async () => {
    const disconnect = vi.fn();
    const observe = vi.fn();
    vi.stubGlobal('ResizeObserver', class { observe = observe; disconnect = disconnect; });
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    await act(async () => { root.render(React.createElement(HtmlCard, { html: '<p>卡片</p>' })); });
    const frame = host.querySelector('iframe')!;
    // jsdom 不一定替 srcdoc 派发 load，这里补一次，走的仍是组件自己的 onLoad
    await act(async () => { frame.dispatchEvent(new Event('load')); });
    expect(observe).toHaveBeenCalled();
    disconnect.mockClear();
    await act(async () => { root.unmount(); });
    expect(disconnect).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
});
