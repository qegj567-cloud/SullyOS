import React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { ChatTheme, Message } from '../../types';
import MessageItem from '../../components/chat/MessageItem';
import { renderGroupMessageBody } from '../../components/chat/GroupMessageBody';
import { makePacketMeta } from './redpacket';

// 群消息改用私聊共用的 MessageItem 渲染，群聊特有的东西靠可选 props 和插槽接进去。
// 这组测试钉住换组件后不能丢的几样：群红包、发言人名、成员气泡作用域、正文 Markdown。

const theme = { id: 't', name: 'T', type: 'preset', user: { textColor: '#fff', backgroundColor: '#8b5cf6' }, ai: { textColor: '#111', backgroundColor: '#fff' } } as ChatTheme;

const renderGroup = (msg: Partial<Message>, extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(MessageItem, {
    msg: { id: 1, charId: 'c1', groupId: 'g1', role: 'assistant', type: 'text', content: '', timestamp: 1, ...msg } as Message,
    isFirstInGroup: true,
    isLastInGroup: true,
    activeTheme: theme,
    charAvatar: 'https://example.com/c.png',
    charName: '小红',
    senderName: '小红',
    userAvatar: 'https://example.com/u.png',
    onLongPress: vi.fn(),
    onReply: vi.fn(),
    selectionMode: false,
    isSelected: false,
    onToggleSelect: vi.fn(),
    themeScopeClass: 'sully-group-member-theme-0',
    renderCustomBody: (m: Message, ctx: { selectionMode: boolean }) => renderGroupMessageBody(m, { ...ctx, nameOf: () => '小明', onOpenPacket: vi.fn() }),
    ...extra,
}));

describe('群消息经 MessageItem 渲染', () => {
    it('群红包画成群红包卡，不落进私聊转账卡', () => {
        const meta = makePacketMeta({ packetType: 'lucky', totalAmount: 10, shares: 3, note: '恭喜发财', now: Date.now() });
        const markup = renderGroup({ type: 'transfer', content: '[红包]', metadata: meta });
        expect(markup).toContain('sully-chat-packet');
        expect(markup).toContain('拼手气红包 · 3 份');
        expect(markup).not.toContain('sully-chat-transfer-card');
    });

    it('没有 packet 字段的旧群转账也走群红包的旧版简卡', () => {
        const markup = renderGroup({ type: 'transfer', content: '[红包]', metadata: {} });
        expect(markup).toContain('红包 / 转账');
        expect(markup).not.toContain('sully-chat-transfer-card');
    });

    it('组首成员消息上方有发言人名，组中和用户消息没有', () => {
        expect(renderGroup({ content: '你好' })).toMatch(/class="sully-chat-message-sender[^"]*">小红</);
        expect(renderGroup({ content: '你好' }, { isFirstInGroup: false })).not.toContain('sully-chat-message-sender');
        expect(renderGroup({ role: 'user', charId: 'user', content: '你好' })).not.toContain('sully-chat-message-sender');
    });

    it('成员作用域类挂在消息行上', () => {
        const markup = renderGroup({ content: '你好' });
        const row = markup.match(/<div[^>]*class="([^"]*\bsully-chat-message\b[^"]*)"/);
        expect(row?.[1]).toContain('sully-group-member-theme-0');
    });

    it('正文经过 Markdown 渲染，**粗体** 不再原样输出', () => {
        const markup = renderGroup({ content: '这是**重点**哦' });
        expect(markup).toContain('<strong class="font-bold">重点</strong>');
        expect(markup).not.toContain('**');
    });

    it('小游戏复盘卡保留 HTML 卡片和文字说明，按模块排版', () => {
        const markup = renderGroup({ role: 'user', charId: 'user', type: 'html_card', content: '本局复盘', metadata: { groupGameRecap: true, htmlSource: '<p>结果</p>' } });
        expect(markup).toContain('本局复盘');
        expect(markup).toContain('sully-chat-message-module');
        expect(markup).toContain('sully-html-wrap');
    });

    it('私聊不传这些 props 时 DOM 不带群聊的东西', () => {
        const markup = renderGroup({ content: '你好' }, { senderName: undefined, themeScopeClass: undefined, renderCustomBody: undefined });
        expect(markup).not.toContain('sully-chat-message-sender');
        expect(markup).not.toContain('sully-group-');
    });

    it('GroupChat 不再有手写的气泡副本，消息列表用 MessageItem 并接上插槽', () => {
        const source = readFileSync(path.resolve(__dirname, '../../apps/GroupChat.tsx'), 'utf8');
        expect(source).not.toContain('GroupMessageItem');
        expect(source).toMatch(/<MessageItem[\s\S]{0,1200}renderCustomBody=\{renderGroupBody\}[\s\S]{0,400}themeScopeClass=/);
    });
});

describe('群聊入口接上私聊的组件', () => {
    const groupSource = () => readFileSync(path.resolve(__dirname, '../../apps/GroupChat.tsx'), 'utf8');

    it('转发卡有群名时按群标题、逐条发言人显示；私聊转发照旧', () => {
        const group = renderGroup({ type: 'chat_forward', content: JSON.stringify({
            fromUserName: '小明', fromCharName: '周末群', fromGroupName: '周末群', count: 2, preview: ['甲: 你好', '乙: 晚上好'], messages: [],
        }) }, { renderCustomBody: undefined });
        expect(group).toContain('群聊「周末群」的聊天记录');
        const single = renderGroup({ type: 'chat_forward', content: JSON.stringify({
            fromUserName: '小明', fromCharName: 'Sully', count: 1, preview: ['小明: 在吗'], messages: [],
        }) }, { renderCustomBody: undefined });
        expect(single).toContain('小明 和 Sully 的聊天记录');
    });

    it('求助卡片只在 iOS 包里匹配，挂在聊天装扮根节点之外', () => {
        const source = groupSource();
        expect(source).toMatch(/IS_IOS_PACKAGE && !isSelfHarmNoticeDismissed\(\) && matchesSelfHarmIntent\(input\)/);
        const rootClose = source.indexOf('{/* .sully-chat-root 仅包裹群聊舞台');
        expect(rootClose).toBeGreaterThan(0);
        expect(source.indexOf('<SelfHarmNoticeCard')).toBeGreaterThan(rootClose);
    });

    it('全局背景图排在底纹之前，有图时不叠底纹', () => {
        const source = groupSource();
        expect(source).toContain('useBlobRefUrl(osTheme.chatBackground)');
        expect(source).toMatch(/groupChatRootStyle: React\.CSSProperties = resolvedChatBackground\s*\?\s*\{\s*backgroundImage: `url\("\$\{resolvedChatBackground\}"\)`/);
    });

    it('新入口的统计只带写死的属性', () => {
        const source = groupSource();
        expect(source).toContain("trackEvent('打开群聊装扮')");
        expect(source).toContain("trackEvent('清空群聊记录', { mode: 'range' })");
    });
});
