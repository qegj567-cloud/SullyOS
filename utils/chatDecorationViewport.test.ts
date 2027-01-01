// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { hasDecorationMotion, watchChatDecorations } from './chatDecorationViewport';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('静态内置和自制装扮无需注册动画监听', () => {
    expect(hasDecorationMotion('.a{ animation: none !important; }')).toBe(false);
    expect(hasDecorationMotion('.a{animation:none}', '.b{animation:blink 1s}')).toBe(true);
    expect(hasDecorationMotion(null, '.a{background:url("blobref:b");filter:blur(2px)}')).toBe(false);
    expect(hasDecorationMotion('', '.a::after{animation: spin 2s infinite}')).toBe(true);
    expect(hasDecorationMotion('.a{ -webkit-animation-name: shine; }')).toBe(true);
});

it('私聊和群聊只延后远处的动画，滚回时续播，保持布局、卡片和清理边界', async () => {
    vi.useFakeTimers();
    let enter!: (target: Element, isIntersecting: boolean) => void;
    const unobserve = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
            enter = (target, isIntersecting) => callback([{ target, isIntersecting }]);
        }
        observe() {}
        unobserve = unobserve;
        disconnect = disconnect;
        takeRecords() { return []; }
    });
    const list = document.createElement('div');
    list.innerHTML = '<div id="chat-msg-1"><div class="sully-chat-message" style="margin-bottom:10px">旧</div></div>' +
        '<div class="sully-chat-message sully-chat-message-module"></div>';
    const first = list.querySelector<HTMLElement>('.sully-chat-message')!;
    const watcher = watchChatDecorations(list)!;
    expect(first.dataset.chatDistant).toBe('waiting');
    expect(list.lastElementChild!.hasAttribute('data-chat-distant')).toBe(false);
    enter(first, true);
    expect(first.dataset.chatDistant).toBeUndefined();
    list.dispatchEvent(new Event('scroll'));
    expect(first.hasAttribute('data-chat-scrolling')).toBe(false);
    list.dispatchEvent(new Event('scroll'));
    expect(first.hasAttribute('data-chat-scrolling')).toBe(true);
    vi.advanceTimersByTime(120);
    list.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(120);
    expect(first.hasAttribute('data-chat-scrolling')).toBe(true);
    vi.advanceTimersByTime(30);
    expect(first.hasAttribute('data-chat-scrolling')).toBe(false);
    enter(first, false);
    expect(first.dataset.chatDistant).toBe('paused');
    expect(first.style.marginBottom).toBe('10px');
    const next = document.createElement('div');
    next.className = 'sully-chat-message';
    list.append(next);
    watcher.flush();
    expect(next.dataset.chatDistant).toBe('waiting');
    list.firstElementChild!.remove();
    await Promise.resolve();
    expect(first.dataset.chatDistant).toBeUndefined();
    expect(unobserve).toHaveBeenCalledWith(first);
    expect(next.dataset.chatDistant).toBe('waiting');
    list.dispatchEvent(new Event('scroll'));
    list.dispatchEvent(new Event('scroll'));
    enter(next, true);
    expect(next.hasAttribute('data-chat-scrolling')).toBe(true);
    watcher.disconnect();
    expect(next.hasAttribute('data-chat-scrolling')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(next.dataset.chatDistant).toBeUndefined();
});
