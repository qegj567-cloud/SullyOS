// @vitest-environment jsdom
// 「适用聊天」：取消到一个不剩是谁都不能用，不会变回全部聊天。
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import McpConnectionConsole from '../components/settings/McpConnectionConsole';
import { createMcpServer, getEnabledMcpServers, saveMcpServers } from './mcpClient';

vi.mock('../context/OSContext', () => ({ useOS: () => ({ characters: [{ id: 'char_a', name: '角色甲' }], groups: [{ id: 'group_b', name: '群聊乙' }] }) }));
vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

it('逐个取消后显示「暂不分配」且不可用，点「全部聊天」恢复', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    saveMcpServers([{ ...createMcpServer('工具', 'https://mcp.example.com/mcp'), id: 's', enabled: true, tools: [{ name: 't' }], charIds: ['char_a', 'group_b'] }]);
    localStorage.setItem('sully-mcp-expanded-server', 's');
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const chip = (label: string) => [...host.querySelectorAll('button')].find(button => button.textContent === label)!;
    const click = (label: string) => act(async () => chip(label).click());
    const usable = () => ['char_a', 'group_b', undefined].map(id => getEnabledMcpServers(id).length);
    await act(async () => root.render(React.createElement(McpConnectionConsole, { addToast: vi.fn() })));
    const idle = chip('暂不分配').className;
    await click('角色甲');
    expect(usable()).toEqual([0, 1, 0]);
    await click('群聊乙');
    expect(usable()).toEqual([0, 0, 0]);
    expect(chip('暂不分配').className).not.toBe(idle);
    expect(chip('全部聊天').className).toBe(idle);
    await click('角色甲');
    expect(usable()).toEqual([1, 0, 0]);
    await click('暂不分配');
    expect(usable()).toEqual([0, 0, 0]);
    await click('全部聊天');
    expect(usable()).toEqual([1, 1, 1]);
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
});
