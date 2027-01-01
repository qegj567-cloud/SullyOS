// 应用内锁和可锁名单存在 localStorage、不经 updateCharacter：变了要自己给云端快照打脏，
// 不然定时主动消息到点看到的还是旧锁、旧名单（docs/app-lock.md）。
import { describe, expect, it, vi } from 'vitest';

vi.mock('./activeMsgClient', () => ({
  ActiveMsgClient: { syncCharFirePacks: vi.fn().mockResolvedValue(undefined), syncToolConfig: vi.fn().mockResolvedValue(undefined) },
  isLlmCredentialsReady: vi.fn().mockResolvedValue(false),
  owesInstantChatReply: () => false,
}));
vi.mock('./activeMsgRuntime', () => ({ loadRealtimeConfigFromLocalStorage: () => undefined }));

const withAiTask = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: id, ...extra,
  activeMsg2Config: {
    enabled: true,
    tasks: [{
      taskUuid: `${id}-uuid`, mode: 'auto', firstSendTime: new Date(Date.now() + 3_600_000).toISOString(),
      recurrenceType: 'none', source: 'character', status: 'scheduled', createdAt: Date.now(),
    }],
  },
});

describe('应用内锁变化 → 云端快照打脏', () => {
  it('只给开了 appLockEnabled 的角色打脏', async () => {
    // 监听在模块加载时挂到 window 上；node 环境没有 window，先垫一个再加载。
    vi.stubGlobal('window', new EventTarget());
    const { DB } = await import('./db');
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([
      withAiTask('char-lock', { appLockEnabled: true }),
      withAiTask('char-plain'),
    ] as any);
    vi.spyOn(DB, 'getUserProfile').mockResolvedValue({ name: '小明' } as any);
    vi.spyOn(DB, 'getGroups').mockResolvedValue([]);
    const { AMSG2_PENDING_SYNC_LS_KEY } = await import('./amsgStateSync');
    const { APP_LOCKS_CHANGED_EVENT } = await import('./appLock');

    window.dispatchEvent(new Event(APP_LOCKS_CHANGED_EVENT));
    await vi.waitFor(() => expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).toContain('char-lock'));
    expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).not.toContain('char-plain');
    vi.unstubAllGlobals();
  });

  it('连接、断开 Latch 时重传工具配置并打脏；只有预设变了时不重传工具配置', async () => {
    vi.resetModules();
    vi.stubGlobal('window', new EventTarget());
    localStorage.clear();
    const { DB } = await import('./db');
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([withAiTask('char-latch', { appLockEnabled: true })] as any);
    vi.spyOn(DB, 'getUserProfile').mockResolvedValue({ name: '小明' } as any);
    vi.spyOn(DB, 'getGroups').mockResolvedValue([]);
    const { AMSG2_PENDING_SYNC_LS_KEY } = await import('./amsgStateSync');
    const { ActiveMsgStore } = await import('./activeMsgStore');
    vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ enabled: true, workerUrl: 'https://worker.example', initializedAt: 1 } as any);
    const { ActiveMsgClient } = await import('./activeMsgClient');
    const upload = vi.mocked(ActiveMsgClient.syncToolConfig);
    const { connectLatch, disconnectLatch, refreshLatchPresets } = await import('./latchConnection');
    const { installFakeLatch } = await import('../test/fixtures/fakeLatch');
    const latch = installFakeLatch();

    upload.mockClear();
    await connectLatch('latch-key');
    await vi.waitFor(() => expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).toContain('char-latch'));
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(1));

    localStorage.removeItem(AMSG2_PENDING_SYNC_LS_KEY);
    latch.presets.pop();
    await refreshLatchPresets();
    await vi.waitFor(() => expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).toContain('char-latch'));
    expect(upload).toHaveBeenCalledTimes(1);

    disconnectLatch();
    await vi.waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
    vi.unstubAllGlobals();
  });

  it('用户从没保存过资料（库里没有这一行）时照样打脏', async () => {
    // 监听挂在加载那一刻的 window 上，换了 window 要重新加载模块
    vi.resetModules();
    vi.stubGlobal('window', new EventTarget());
    const { DB } = await import('./db');
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([withAiTask('char-no-profile', { appLockEnabled: true })] as any);
    vi.spyOn(DB, 'getUserProfile').mockResolvedValue(null as any);
    vi.spyOn(DB, 'getGroups').mockResolvedValue([]);
    const { AMSG2_PENDING_SYNC_LS_KEY } = await import('./amsgStateSync');
    const { APP_LOCKS_CHANGED_EVENT } = await import('./appLock');

    window.dispatchEvent(new Event(APP_LOCKS_CHANGED_EVENT));
    await vi.waitFor(() => expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).toContain('char-no-profile'));
    vi.unstubAllGlobals();
  });
});
