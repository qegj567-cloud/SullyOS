// @vitest-environment jsdom
import { settleTurns } from './testSettle';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ChatTrialControls } from '../components/chat/ChatDecorationTrial';

it('严格模式重跑副作用时试用控制条照常打开', async () => {
    // 和浏览器一样：不在文档里的弹窗调用 showModal 会抛错
    HTMLDialogElement.prototype.showModal = function () {
        if (!this.isConnected) throw new DOMException('The element is not in a Document.', 'InvalidStateError');
        this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let start = () => {};
    const App = () => {
        const [active, setActive] = useState(false);
        start = () => setActive(true);
        // 聊天页里有许多这样的副作用。有它在，严格模式的重跑才会晚于容器写进状态
        useEffect(() => {});
        return active ? React.createElement(ChatTrialControls, { onReturn: () => {}, onUse: async () => {}, onScroll: () => {} }) : null;
    };
    const host = document.body.appendChild(document.createElement('div')), root = createRoot(host);
    const settle = () => settleTurns(50);
    try {
        // 不用 act：它会改变副作用的先后，重现不了浏览器里的情况
        root.render(React.createElement(React.StrictMode, null, React.createElement(App)));
        await settle(); start(); await settle();
        const dialogs = [...document.documentElement.children].flatMap(item => [...item.shadowRoot?.querySelectorAll('dialog') ?? []]);
        expect(error).not.toHaveBeenCalled();
        expect(dialogs).toHaveLength(1);
        expect(dialogs[0].hasAttribute('open')).toBe(true);
    } finally { root.unmount(); await settle(); host.remove(); error.mockRestore(); }
});
