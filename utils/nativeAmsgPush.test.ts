import { expect, it, describe, vi } from 'vitest';

const h = vi.hoisted(() => ({ listeners: {} as Record<string, (event: any) => void>, save: vi.fn(async () => {}), flush: vi.fn(async () => {}) }));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    createChannel: vi.fn(async () => {}),
    addListener: vi.fn(async (name: string, callback: (event: any) => void) => { h.listeners[name] = callback; }),
    checkPermissions: vi.fn(async () => ({ receive: 'denied' })),
  },
}));
vi.mock('./activeMsgClient', () => ({ ActiveMsgClient: {}, NATIVE_PUSH_TOKEN_STORAGE_KEY: 'token' }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { saveInboxMessage: h.save } }));
vi.mock('./activeMsgRuntime', () => ({ flushInboxToChat: h.flush }));

import { decodeNativeAmsgPayload, initNativeAmsgPush } from './nativeAmsgPush';

describe('native AMSG2 payload bridge', () => {
  it('用通知正文还原被 Worker 去重掉的 message 字段', () => {
    const payload = decodeNativeAmsgPayload({
      body: '你好呀',
      data: {
        amsgHasBody: '1',
        amsgPayload: JSON.stringify({ messageId: 'm1', metadata: { charId: 'c1' } }),
      },
    });
    expect(payload?.message).toBe('你好呀');
    expect(payload?.metadata.charId).toBe('c1');
  });

  it('非 AMSG2 FCM 通知不接管', () => {
    expect(decodeNativeAmsgPayload({ body: '普通通知', data: {} })).toBeNull();
  });

  it('点完成通知：把去处原样交给界面，不当成聊天消息存进收件箱', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('CustomEvent', class extends Event { detail: unknown; constructor(type: string, init?: { detail?: unknown }) { super(type); this.detail = init?.detail; } });
    const opened = vi.fn();
    window.addEventListener('active-msg-open', (event) => opened((event as CustomEvent).detail));
    await initNativeAmsgPush();
    for (const target of ['app:friend-feed:c1:p1', 'app:check-phone:c1:persona', 'app:date:c1', 'app:dream:c1', 'app:schedule:c1']) {
      h.listeners.pushNotificationActionPerformed({ notification: { body: 'x', data: { amsgPayload: JSON.stringify({ messageKind: 'result', charId: 'c1', metadata: { charId: target } }) } } });
      await vi.waitFor(() => expect(opened).toHaveBeenLastCalledWith({ charId: target }));
    }
    expect(h.save).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
