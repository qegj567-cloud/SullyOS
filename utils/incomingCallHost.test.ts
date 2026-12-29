// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ os: {} as any, settle: vi.fn(async () => {}), warm: vi.fn(async () => {}), outcome: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => h.os }));
vi.mock('./charInvites', () => ({ INCOMING_CALL_EVENT: 'sully-incoming-call', settleCharInvite: h.settle }));
vi.mock('./charInviteAnalytics', () => ({ trackIncomingCallOutcome: h.outcome }));
vi.mock('../components/os/appPreload', () => ({ warmApp: h.warm }));
vi.mock('./whiteboxSound', () => ({ playRingtoneOnce: vi.fn() }));
import IncomingCallHost, { RING_FRESH_MS, RING_MS } from '../components/call/IncomingCallHost';

let companionActive = false;
let root: Root, visibility: DocumentVisibilityState;
const render = () => act(async () => { root.render(React.createElement(IncomingCallHost, { companionActive })); });
const offer = (spokenAt = Date.now()) => act(async () => {
    window.dispatchEvent(new CustomEvent('sully-incoming-call', { detail: { charId: 'c1', messageId: 7, spokenAt } }));
});
const screen = () => document.querySelector('[data-testid="incoming-call"]');
const press = (label: string) => act(async () => {
    [...screen()!.querySelectorAll('button')].find(button => button.textContent === label)!.click();
});

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers(); vi.clearAllMocks(); localStorage.clear();
    visibility = 'visible'; companionActive = false;
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    h.os = { characters: [{ id: 'c1', name: '阿澈', avatar: '' }], activeApp: 'chat', suspendedCall: null, startCallWithChar: vi.fn() };
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await render();
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; vi.useRealTimers(); });

it('接听：在点按里同步交给电话页', async () => {
    await offer();
    expect(screen()?.textContent).toContain('阿澈');
    await press('接听');
    expect(h.os.startCallWithChar).toHaveBeenCalledWith({ charId: 'c1', messageId: 7, origin: 'incoming' });
    expect(screen()).toBeNull();
});

it('拒绝：记成已拒接', async () => {
    await offer();
    await press('拒绝');
    expect(h.settle).toHaveBeenCalledWith('c1', 7, 'declined');
    expect(h.os.startCallWithChar).not.toHaveBeenCalled();
});

it('一直没接：自己收起，不改卡片（存下时就是未接）', async () => {
    await offer();
    await act(async () => { vi.advanceTimersByTime(RING_MS); });
    expect(screen()).toBeNull();
    expect(h.settle).not.toHaveBeenCalled();
    expect(h.outcome).toHaveBeenCalledWith('timeout');
});

it.each([
    ['送达太晚', 'late', () => offer(Date.now() - RING_FRESH_MS - 1)],
    ['应用不在前台', 'hidden', () => { visibility = 'hidden'; return offer(); }],
    ['挂着一通电话', 'busy', async () => { h.os.suspendedCall = {}; await render(); return offer(); }],
    ['同行在后台继续', 'busy', async () => { companionActive = true; await render(); return offer(); }],
    ['正在见面', 'busy', async () => { h.os.activeApp = 'date'; await render(); return offer(); }],
    ['电话 App 被锁', 'locked', () => {
        localStorage.setItem('os_app_locks_v1', JSON.stringify([{ id: 'l', kind: 'app', targetId: 'call', byCharId: 'c1', at: Date.now(), until: Date.now() + 60_000 }]));
        return offer();
    }],
    ['电话页加载失败', 'unavailable', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        h.warm.mockRejectedValueOnce(new Error('断网'));
        return offer();
    }],
] as const)('不响铃：%s', async (_name, reason, run) => {
    await run();
    expect(screen()).toBeNull();
    expect(h.outcome).toHaveBeenCalledWith(reason);
});
