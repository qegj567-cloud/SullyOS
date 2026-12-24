// Service Worker 点通知：云端生成的完成通知把推送里写好的去处原样交给页面，页面没开时写进启动网址；其他通知照旧带角色编号。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { noticeTarget, parseNoticeTarget, type NoticeTarget } from './noticeTarget';

const listeners: Record<string, (event: any) => void> = {};
const clients: any[] = [];
const openWindow = vi.fn(async (_url: string) => {});

beforeEach(async () => {
  clients.length = 0;
  openWindow.mockClear();
  vi.stubGlobal('self', {
    addEventListener: (type: string, cb: (event: any) => void) => { listeners[type] = cb; },
    registration: { scope: 'https://sully.example.com/', showNotification: vi.fn() },
    location: { origin: 'https://sully.example.com' },
    clients: { matchAll: async () => clients, openWindow },
  });
  vi.resetModules();
  await import('../worker/sw-keep-alive');
});
afterEach(() => vi.unstubAllGlobals());

const click = async (payload: unknown) => {
  let work: Promise<unknown> = Promise.resolve();
  listeners.notificationclick({ notification: { data: { payload }, close: () => {} }, waitUntil: (p: Promise<unknown>) => { work = p; } });
  await work;
};
const TARGETS: NoticeTarget[] = [
  { kind: 'date', charId: 'c1' },
  { kind: 'friend-feed', charId: 'c1' },
  { kind: 'friend-feed', charId: 'c1', postId: 'emotion-1:2/条' },
  { kind: 'check-phone', charId: 'c1', type: 'order' },
  { kind: 'check-phone', charId: 'c1', type: 'persona' },
  { kind: 'dream', charId: 'c1' },
  { kind: 'schedule', charId: 'c1' },
];
const completed = (target?: NoticeTarget) => ({
  messageKind: 'result', resultKind: 'cloud-gen', charId: 'c1', jobId: 'j', ...(target ? { metadata: { charId: noticeTarget(target) } } : {}),
});
const coldTarget = () => new URL(openWindow.mock.calls[0][0]).searchParams.get('activeMsgCharId')!;

it('页面开着：把去处交给页面；没有去处的结果和普通消息只带角色编号', async () => {
  const client = { focus: vi.fn(async () => {}), postMessage: vi.fn() };
  clients.push(client);
  for (const target of TARGETS) {
    await click(completed(target));
    const message = client.postMessage.mock.lastCall![0];
    expect(message.type).toBe('active-msg-open');
    expect(parseNoticeTarget(message.charId)).toEqual(target);
  }
  for (const payload of [completed(), { messageKind: 'content', metadata: { charId: 'c1' } }]) {
    await click(payload);
    expect(client.postMessage.mock.lastCall![0]).toEqual({ type: 'active-msg-open', charId: 'c1' });
  }
});

it.each(TARGETS)('页面没开：写进启动网址，编号里的特殊字符不丢 %j', async (target) => {
  await click(completed(target));
  expect(new URL(openWindow.mock.calls[0][0]).searchParams.get('openApp')).toBe('chat');
  expect(parseNoticeTarget(coldTarget())).toEqual(target);
});
