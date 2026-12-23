// Service Worker 点通知：见面回复的完成通知把「回到见面」交给页面，页面没开时写进启动网址；其他通知照旧带角色编号。
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseDateReplyTarget } from './dateReplyTarget';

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
const dateReply = { messageKind: 'result', resultKind: 'cloud-gen', purpose: 'date', charId: 'c1', jobId: 'j' };
const coldTarget = () => new URL(openWindow.mock.calls[0][0]).searchParams.get('activeMsgCharId')!;

it('页面开着：把去处交给页面', async () => {
  const client = { focus: vi.fn(async () => {}), postMessage: vi.fn() };
  clients.push(client);
  await click(dateReply);
  const message = client.postMessage.mock.calls[0][0];
  expect(message.type).toBe('active-msg-open');
  expect(parseDateReplyTarget(message.charId)).toBe('c1');
  await click({ messageKind: 'content', metadata: { charId: 'c1' } });
  expect(client.postMessage.mock.calls[1][0]).toEqual({ type: 'active-msg-open', charId: 'c1' });
});

it('页面没开：写进启动网址', async () => {
  await click(dateReply);
  expect(new URL(openWindow.mock.calls[0][0]).searchParams.get('openApp')).toBe('chat');
  expect(parseDateReplyTarget(coldTarget())).toBe('c1');
});
