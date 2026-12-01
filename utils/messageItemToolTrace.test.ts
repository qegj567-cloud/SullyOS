import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { Message } from '../types';
import MessageItem from '../components/chat/MessageItem';

// 工具记录胶囊曾经画在 MessageItem 外面、靠负外边距往上拽，正好压在气泡下方的时间上。
// 现在它在气泡列的文档流里、排在时间槽之前，时间（absolute top-full）自然落到它下面。
const render = (toolTrace?: string) => renderToStaticMarkup(React.createElement(MessageItem, {
    msg: { id: 1, charId: 'c', role: 'assistant', type: 'text', content: '查到了', timestamp: 1 } as Message,
    isFirstInGroup: true,
    isLastInGroup: true,
    activeTheme: { id: 't', name: 'T', user: {}, ai: {} } as any,
    charAvatar: 'https://example.com/c.png',
    charName: '角色',
    userAvatar: 'https://example.com/u.png',
    onLongPress: vi.fn(),
    onReply: vi.fn(),
    selectionMode: false,
    isSelected: false,
    onToggleSelect: vi.fn(),
    showTimestamp: 'always',
    timestampPosition: 'below',
    toolTrace,
}));

describe('MessageItem 工具记录胶囊', () => {
    it('在气泡列文档流里、排在气泡下方时间之前，不靠绝对定位或负外边距', () => {
        const markup = render('搜索网页 ×2 · 读取记忆');
        const trace = markup.indexOf('sully-chat-tool-trace');
        const slot = markup.indexOf('sully-chat-timestamp-slot');
        expect(trace).toBeGreaterThan(-1);
        expect(slot).toBeGreaterThan(trace);
        const traceClass = markup.slice(markup.lastIndexOf('class="', trace), markup.indexOf('"', trace));
        expect(traceClass).not.toMatch(/\babsolute\b|\s-mt-/);
        expect(markup).toContain('调用了工具：搜索网页 ×2 · 读取记忆');
    });

    it('没有记录时不画', () => {
        expect(render()).not.toContain('sully-chat-tool-trace');
        expect(render('')).not.toContain('sully-chat-tool-trace');
    });
});
