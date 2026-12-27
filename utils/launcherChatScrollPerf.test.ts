// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MessageItem from '../components/chat/MessageItem';
import type { ChatTheme, Message } from '../types';

const readSource = (rel: string) => readFileSync(path.resolve(__dirname, rel), 'utf8');

// 竖屏下每一页本身不能是纵向滚动容器：否则手指在桌面上竖着一划就被页面滚动吃掉，
// 横划翻页变得发涩（a4730773 修过一次）。竖屏 6 行平分可用高度，内容不会把页面撑高；
// 横屏行有最小高度，放不下时才让页面纵向滚动。横屏专用样式挂在根节点的
// data-launcher-orientation 上，跟 JS 选的网格方向是同一个来源。
describe('Launcher 桌面分页滚动样式（竖屏不产生纵向滚动手势抢占，横屏保留纵向滚动）', () => {
    const launcherSource = readSource('../apps/Launcher.tsx');
    const styleMatch = launcherSource.match(/<style>\{`([\s\S]*?)`\}<\/style>/);
    const styleContent = styleMatch?.[1] ?? '';
    const landscapeScope = '.launcher-desktop[data-launcher-orientation="landscape"]';
    const ruleBody = (selector: string) => {
        const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // 规则体里可能有模板插值 ${...}（行列数取自 LAUNCHER_GRID），它的花括号不算规则结束
        return styleContent.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{((?:[^{}]|\\$\\{[^}]*\\})*)\\}`))?.[1];
    };

    it('提取到了 Launcher 内联样式表', () => {
        expect(styleContent.length).toBeGreaterThan(0);
    });

    it('横屏样式按 data-launcher-orientation 写，不用 @media (orientation)', () => {
        expect(launcherSource).toContain('data-launcher-orientation={orientation}');
        expect(styleContent).not.toMatch(/@media[^{]*orientation/);
    });

    it('默认（竖屏）下 .launcher-page 不开启纵向滚动，子项也不强制 flex-shrink: 0', () => {
        const pageRule = ruleBody('.launcher-page');
        expect(pageRule).toBeDefined();
        expect(pageRule).not.toMatch(/overflow-y\s*:\s*auto/);
        expect(pageRule).not.toMatch(/overscroll-behavior-y\s*:\s*contain/);
        expect(styleContent).not.toMatch(/\.launcher-page\s*>\s*\*\s*\{[^}]*flex-shrink\s*:\s*0/);
    });

    it('竖屏六行平分网格，高屏收紧行距并在页边分配余量', () => {
        const gridRule = ruleBody('.launcher-grid');
        expect(gridRule).toBeDefined();
        expect(gridRule).toMatch(/height:\s*100%/);
        expect(gridRule).toMatch(/grid-template-rows:\s*repeat\([^,]+,\s*minmax\(0,\s*1fr\)\)/);
        const portraitGrid = ruleBody('.launcher-desktop[data-launcher-orientation="portrait"] .launcher-grid');
        expect(portraitGrid).toContain('max-height: max(90%, calc(150cqw + 4rem))');
        expect(portraitGrid).toContain('margin-block: auto');
    });

    it('窗口很矮（上下分屏）时竖屏网格的行有最小高度，页面改为纵向滚动', () => {
        const short = styleContent.slice(styleContent.indexOf('@media ${SHORT_WINDOW_QUERY}'), styleContent.indexOf(`${landscapeScope} .launcher-page`));
        expect(short).toMatch(/\[data-launcher-orientation="portrait"\] \.launcher-page \{\s*overflow-y:\s*auto/);
        expect(short).toMatch(/\[data-launcher-orientation="portrait"\] \.launcher-grid \{\s*grid-template-rows:\s*repeat\([^,]+,\s*minmax\(6rem,\s*1fr\)\)/);
        // 能纵向滚了，整理时竖划就不能再直接拿起条目
        expect(styleContent).toContain('@media ${SHORT_WINDOW_QUERY} { .launcher-edit-item { touch-action: pan-x pan-y; } }');
        expect(launcherSource).toContain("orientation === 'portrait' && !window.matchMedia?.(SHORT_WINDOW_QUERY).matches");
    });

    it('横屏下 .launcher-page 开启纵向滚动，网格行有最小高度', () => {
        const pageRule = ruleBody(`${landscapeScope} .launcher-page`);
        expect(pageRule).toMatch(/overflow-y:\s*auto/);
        expect(pageRule).toMatch(/overscroll-behavior-y:\s*contain/);
        const gridRule = ruleBody(`${landscapeScope} .launcher-grid`);
        expect(gridRule).toMatch(/grid-template-rows:\s*repeat\([^,]+,\s*minmax\(\d+(?:\.\d+)?rem,\s*1fr\)\)/);
    });
});

describe('MessageItem 聊天气泡静止态不创建冗余 transform 合成层', () => {
    let root: Root;
    let host: HTMLDivElement;

    const mockTheme: ChatTheme = {
        id: 'default',
        name: 'Default',
        type: 'preset',
        user: {
            textColor: '#ffffff',
            backgroundColor: '#3b82f6',
            borderRadius: 16,
            opacity: 1,
        },
        ai: {
            textColor: '#1e293b',
            backgroundColor: '#ffffff',
            borderRadius: 16,
            opacity: 1,
        },
    };

    const mockMessage: Message = {
        id: 101,
        charId: 'char-1',
        role: 'assistant',
        type: 'text',
        content: '测试聊天气泡滚动性能',
        timestamp: 1700000000000,
    };

    beforeEach(() => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
        host = document.createElement('div');
        document.body.append(host);
        root = createRoot(host);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        host.remove();
        vi.restoreAllMocks();
    });

    it('静止未左滑（replyOffset === 0）时不挂载内联 transform，左滑引用时才挂载并在松手后清除', async () => {
        await act(async () => {
            root.render(
                React.createElement(MessageItem, {
                    msg: mockMessage,
                    isFirstInGroup: true,
                    isLastInGroup: true,
                    activeTheme: mockTheme,
                    charAvatar: '',
                    charName: 'Sully',
                    userAvatar: '',
                    onLongPress: vi.fn(),
                    onReply: vi.fn(),
                    selectionMode: false,
                    isSelected: false,
                    onToggleSelect: vi.fn(),
                }),
            );
        });

        const contentWrap = host.querySelector('.sully-chat-message-content') as HTMLElement;
        expect(contentWrap).not.toBeNull();
        const replyIndicator = contentWrap.children[0] as HTMLElement;
        const gestureLayer = contentWrap.children[1] as HTMLElement;

        // 静止态：不应带有 transform: translateX(0px) 等内联 transform
        expect(gestureLayer.style.transform).toBe('');
        expect(replyIndicator.style.transform).toBe('');

        // 触发触摸左滑引用手势
        await act(async () => {
            gestureLayer.dispatchEvent(
                new PointerEvent('pointerdown', {
                    bubbles: true,
                    cancelable: true,
                    button: 0,
                    pointerId: 1,
                    pointerType: 'touch',
                    clientX: 200,
                    clientY: 100,
                }),
            );
            gestureLayer.dispatchEvent(
                new PointerEvent('pointermove', {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 1,
                    pointerType: 'touch',
                    clientX: 140,
                    clientY: 101,
                }),
            );
        });

        expect(gestureLayer.style.transform).toBe('translateX(-60px)');
        expect(replyIndicator.style.transform).toContain('translateY(-50%)');

        // 松手复位：内联 transform 清空，释放合成层
        await act(async () => {
            gestureLayer.dispatchEvent(
                new PointerEvent('pointerup', {
                    bubbles: true,
                    cancelable: true,
                    pointerId: 1,
                    pointerType: 'touch',
                    clientX: 140,
                    clientY: 101,
                }),
            );
        });

        expect(gestureLayer.style.transform).toBe('');
        expect(replyIndicator.style.transform).toBe('');
    });
});
