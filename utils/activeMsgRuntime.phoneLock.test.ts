// 手机锁的同步和收件怎么串起来（docs/app-lock.md「同步」）：走真库、真收件箱，Latch 是内存里的假服务器。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeLatch } from '../test/fixtures/fakeLatch';
import { ActiveMsgClient } from './activeMsgClient';
import { catchUpMissedPushes, flushInboxToChat, handlePageBecameVisible, resetOutboxCatchUpThrottleForTesting } from './activeMsgRuntime';
import { ActiveMsgStore } from './activeMsgStore';
import { readAppLocks } from './appLock';
import { syncPhoneLock } from './appLockActions';
import { markReplyStopped } from './chatReplyCancellation';
import { DB } from './db';
import { phoneLockReference } from './latch';
import { connectLatch } from './latchConnection';

const MIN = 60_000;
let latch: ReturnType<typeof installFakeLatch>;
let charId = '';
let sequence = 0;

beforeEach(async () => {
  (globalThis as any).window ??= { dispatchEvent: () => true };
  localStorage.clear();
  resetOutboxCatchUpThrottleForTesting();
  charId = `phone-lock-${++sequence}`;
  await DB.saveCharacter({ id: charId, name: '阿澈', appLockEnabled: true } as any);
  latch = installFakeLatch();
  await connectLatch('latch-key');
  latch.requests.length = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Worker 已经锁上真机，指令挂在最后一段上。 */
const lockedByCloud = (id: string, minutes: number) => {
  const until = Date.now() + minutes * MIN;
  latch.place({ id, until: new Date(until).toISOString(), presetId: 'p-study', reference: phoneLockReference('default', charId) });
  return { type: 'app_lock', kind: 'phone', target: '学习', minutes, phone: { ok: true, lockId: id, until, preset: '学习', push: 'sent' } };
};
const message = (messageId: string, directives: unknown[], over: Record<string, unknown> = {}) => ({
  messageId, charId, charName: '阿澈', body: '去写作业。', messageType: 'auto', source: 'scheduled',
  receivedAt: Date.now(), sentAt: Date.now(), metadata: { directives }, ...over,
}) as any;
const notices = async () => (await DB.getRecentMessagesByCharId(charId, 50)).filter(m => m.role === 'system').map(m => m.content);
const LOCKED = (minutes: number) => `阿澈 锁了『手机』${minutes} 分钟，白名单预设「学习」`;

describe('回到前台', () => {
  it('先收件再同步：角色在云端改了时长，不会先写一句已被取代', async () => {
    await ActiveMsgStore.saveInboxMessage(message(`first-${charId}`, [lockedByCloud('cloud-1', 45)]));
    await flushInboxToChat('SW通知');
    await syncPhoneLock();
    // 切到后台期间 Worker 换了一把，消息还在收件箱里
    await ActiveMsgStore.saveInboxMessage(message(`second-${charId}`, [lockedByCloud('cloud-2', 90)]));
    handlePageBecameVisible();
    await vi.waitFor(async () => expect(await notices()).toHaveLength(2));
    // 两趟收件各一次、上面手动一次、回到前台一次，都跑完再核对，也不留到下一个用例里
    await vi.waitFor(() => expect(latch.calls('GET', /status/)).toHaveLength(4), { timeout: 5_000 });
    await syncPhoneLock();
    expect(await notices()).toEqual([LOCKED(45), LOCKED(90)]);
    expect(readAppLocks()).toEqual([expect.objectContaining({ kind: 'phone', lockId: 'cloud-2' })]);
  });

  it('消息还躺在云端账本上：等补收落库之后才同步', async () => {
    vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ enabled: true, workerUrl: 'https://worker.example', initializedAt: 1 } as any);
    const order: string[] = [];
    vi.spyOn(ActiveMsgClient, 'listOutboxEntries').mockImplementation(async () => { await new Promise(r => setTimeout(r, 20)); order.push('补收'); return []; });
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: any, init: any) => { if (String(url).endsWith('/status')) order.push('同步'); return inner(url, init); });
    handlePageBecameVisible();
    await vi.waitFor(() => expect(order).toContain('同步'));
    expect(order).toEqual(['补收', '同步']);
  });

  it('没开主动消息时直接同步', async () => {
    expect(await catchUpMissedPushes('foreground')).toBe('worker-unset');
    lockedByCloud('elsewhere', 30);
    handlePageBecameVisible();
    await vi.waitFor(() => expect(readAppLocks()).toEqual([expect.objectContaining({ lockId: 'elsewhere', byCharId: charId })]));
  });
});

describe('云端锁好之后手机没接住', () => {
  it('开关已经关掉：指令不执行，真机跟着解开', async () => {
    await DB.saveCharacter({ id: charId, name: '阿澈', appLockEnabled: false } as any);
    await ActiveMsgStore.saveInboxMessage(message(`off-${charId}`, [lockedByCloud('cloud-off', 45)]));
    await flushInboxToChat('SW通知');
    await vi.waitFor(() => expect(latch.lock).toBeNull());
    expect(readAppLocks()).toEqual([]);
  });

  it('消息处理失败：锁照样记到本机，角色知道、用户能解除；之后重试成功也不写第二条', async () => {
    const save = vi.spyOn(DB, 'getAllCharacters').mockRejectedValue(new Error('IndexedDB 连接已关闭'));
    await ActiveMsgStore.saveInboxMessage(message(`broken-${charId}`, [lockedByCloud('cloud-broken', 45)]));
    await flushInboxToChat('SW通知');
    await vi.waitFor(() => expect(readAppLocks()).toEqual([expect.objectContaining({ lockId: 'cloud-broken', byCharId: charId })]));
    expect(latch.lock).not.toBeNull();
    save.mockRestore();
    await flushInboxToChat('SW通知');
    await syncPhoneLock();
    expect(await notices()).toEqual([LOCKED(45)]);
  });

  it.each([false, true])('收到指令时角色已经删除：真机解开（先同步过：%s）', async (synced) => {
    await DB.deleteCharacter(charId);
    vi.spyOn(ActiveMsgClient, 'cancelTask').mockResolvedValue(undefined as any);
    const directive = lockedByCloud('cloud-gone', 45);
    if (synced) await syncPhoneLock();
    expect(latch.lock).not.toBeNull();
    await ActiveMsgStore.saveInboxMessage(message(`gone-${charId}`, [directive]));
    await flushInboxToChat('SW通知');
    await vi.waitFor(() => expect(latch.lock).toBeNull());
  });

  it('用户已经停止这条回复：真机解开，不认领', async () => {
    markReplyStopped(`stopped-${charId}`);
    await ActiveMsgStore.saveInboxMessage(message(`stopped-msg-${charId}`, [lockedByCloud('cloud-stopped', 45)], { taskUuid: `stopped-${charId}`, source: 'instant' }));
    await flushInboxToChat('SW通知');
    await vi.waitFor(() => expect(latch.lock).toBeNull());
    await syncPhoneLock();
    expect(readAppLocks()).toEqual([]);
    expect(await notices()).toEqual([]);
  });
});

it('没有手机锁指令的消息不请求 Latch', async () => {
  await ActiveMsgStore.saveInboxMessage(message(`plain-${charId}`, [{ type: 'app_unlock', kind: 'app', target: '彼方' }]));
  await flushInboxToChat('SW通知');
  await syncPhoneLock();
  expect(latch.calls('GET', /status/)).toHaveLength(1); // 只有上面这一次
});
