// @vitest-environment jsdom
// 挂起的见面刷新后就没了，网页更新和桌面邀请要等它；页面重开后还原的那种刷新还在，不为它暂缓。
import { readFileSync } from 'node:fs';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ suspendedDate: null as any, suspendedCall: null as any, setBlocked: vi.fn() }));
vi.mock('../context/OSContext', () => ({ useOS: () => ({ suspendedCall: h.suspendedCall, suspendedDate: h.suspendedDate, activeApp: 'launcher' }) }));
vi.mock('../context/osStatus', () => ({ useOSStatus: () => false }));
vi.mock('./webUpdateSession', () => ({
    UPDATE_READY_MESSAGE: '', webUpdateSession: { subscribe: () => () => {}, getSnapshot: () => h, setBlocked: h.setBlocked },
}));
import WebUpdateNotice from '../components/WebUpdateNotice';

const blockedWith = async (suspendedDate: unknown, suspendedCall: unknown = null) => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    Object.assign(h, { suspendedDate, suspendedCall });
    h.setBlocked.mockClear();
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(React.createElement(WebUpdateNotice)));
    const value = h.setBlocked.mock.calls[0][0];
    await act(async () => root.unmount());
    return value;
};

it('网页更新：普通挂起要等，还原的场次不等；挂起的通话照旧要等', async () => {
    expect(await blockedWith({ charId: 'c' })).toBe(true);
    expect(await blockedWith({ charId: 'c', restoredJobId: 'j' })).toBe(false);
    expect(await blockedWith({ charId: 'c', restoredJobId: 'j' }, { charId: 'c' })).toBe(true);
    expect(await blockedWith(null)).toBe(false);
});

it('桌面的两个邀请弹窗用同一条判断', () => {
    const shell = readFileSync('components/PhoneShell.tsx', 'utf8');
    const conditions = ['FeedbackInvitation', 'BeautyRepoInvitation'].map(name => shell.match(new RegExp(`<${name}\\s[^/]*?blocked=\\{([^}]*)\\}`))?.[1]);
    for (const condition of conditions) {
        expect(condition).toContain('isDateLostOnReload(suspendedDate)');
        expect(condition).not.toContain('!!suspendedDate');
    }
});
