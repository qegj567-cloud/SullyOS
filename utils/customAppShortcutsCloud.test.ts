// 自定义 App 的快捷方式走云端：Worker 收尾 → 推送 / 动作结果 → 手机核对、落卡片；以及清单和状态变了之后云端快照重传。
// 设计见 docs/custom-apps.md「供角色使用」的「云端」。
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// 打脏的监听在模块加载时挂到 window 上，node 环境没有，先垫一个。
vi.hoisted(() => { (globalThis as any).window ??= new EventTarget(); });

import { createFireSessionState, processLLMRound, type PushBuildInput } from '../worker/amsg/src/agentic';
import { planResponse } from '../worker/fake-llm/src/scenarios';
import { ActiveMsgClient, buildFirePack } from './activeMsgClient';
import { flushInboxToChat } from './activeMsgRuntime';
import { ActiveMsgStore } from './activeMsgStore';
import { AMSG2_PENDING_SYNC_LS_KEY, CUSTOM_APP_PROMPT_COOLDOWN_MS, discardAmsgPendingState } from './amsgStateSync';
import { DB } from './db';
import {
  CUSTOM_APP_PROMPT_CHANGED_EVENT, clearCustomAppData, loadInstalledCustomApps, setCustomAppDisabled, setCustomAppGrants, setCustomAppQuota, uninstallCustomApp,
} from './customApps/installed';
import { createCustomAppStorage } from './customApps/storage';
import type { InstalledCustomApp } from './customApps/types';

const APP_ID = 'com.example.cloud-mood';
const CHAR_ID = 'shortcut-cloud-char';
/** 这几行没有经过安装，存着的指纹是空的。 */
const versionOf = (id: string) => ({ id });
const TAG = `[[APP:${APP_ID}:log-mood|mood=开心|note=散步]]`;
const app = (id: string, characters: string[]): InstalledCustomApp => ({
  id, code: '', icon: '', source: 'reviewed', installedAt: 1, updatedAt: 1, disabled: false,
  manifest: {
    id, name: '心情日记', version: '1', author: '小明', description: '', api: 4, permissions: ['characters', 'status'], modelPurposes: [],
    shortcuts: [{ id: 'log-mood', label: '记录心情', description: '提到心情时记一条', scenes: ['chat.private'], params: [{ name: 'mood', label: '心情' }, { name: 'note', label: '备注' }] }],
  } as InstalledCustomApp['manifest'],
  grants: { characters, shortcutCharacters: characters },
});

beforeAll(async () => {
  await DB.saveCustomApp(app(APP_ID, [CHAR_ID]));
  await DB.saveCustomApp(app('com.example.sync', ['sync-on']));
  await loadInstalledCustomApps();
  await DB.saveUserProfile({ name: '小明', bio: '', avatar: '' } as any);
});
beforeEach(() => { vi.spyOn(ActiveMsgClient, 'ackOutboxMessages').mockResolvedValue(undefined); });
afterEach(() => { vi.restoreAllMocks(); });

const build = (charId: string): PushBuildInput => ({
  contactName: '阿一', avatarUrl: null, taskId: '1', messageType: 'auto', occurrenceMs: Date.now(), metadata: { charId, amsgMode: 'auto' },
});
/** 把收尾出来的几条推送写进收件箱，走一遍手机收消息的正常处理。 */
const deliver = async (decision: ReturnType<typeof processLLMRound>, charId: string, messageId: string) => {
  if (decision.decision !== 'finish') throw new Error(decision.decision);
  for (const [index, push] of decision.pushPayloads.entries()) {
    await ActiveMsgStore.saveInboxMessage({
      messageId: `${messageId}-${index}`, charId, charName: '阿一', body: push.message, messageType: 'auto', source: 'scheduled',
      receivedAt: Date.now(), sentAt: Date.now(),
      metadata: { ...push.metadata as object, messageIndex: index + 1, totalMessages: decision.pushPayloads.length },
    } as any);
  }
  await flushInboxToChat('SW通知');
};
const rows = async (charId: string) => (await DB.getMessagesByCharId(charId, true)).map(({ type, content, metadata }) => (type === 'app_shortcut_card' ? metadata?.appShortcut.args : content));

describe('云端回复里的快捷方式落成卡片', () => {
  it('定时类的模板教了写法，假模型照着发起，云端收尾后手机落得出卡片', async () => {
    const charId = 'shortcut-cloud-e2e', char = { id: charId, name: '阿一', memories: [] } as any;
    await DB.saveCharacter(char);
    await setCustomAppGrants(versionOf(APP_ID), { characters: [CHAR_ID, charId], shortcutCharacters: [CHAR_ID, charId] });
    const { template } = await buildFirePack(char, { name: '小明' } as any, [], undefined, { all: [], categories: [] });
    const { plan } = planResponse({ model: 'fake/tag-app-shortcut', messages: [{ role: 'user', content: template }] });
    await deliver(processLLMRound(createFireSessionState(), (plan as { content: string }).content, build(charId)), charId, 'cloud-shortcut-e2e');
    expect(await rows(charId)).toEqual([{ mood: '值', note: '值' }, '我帮你点开这个。']);
  }, 20_000);

  it('随最后一条推送下发；同一条再送到一次不重复落', async () => {
    await DB.saveCharacter({ id: CHAR_ID, name: '阿一' } as any);
    const decision = processLLMRound(createFireSessionState(), `记下了。\n${TAG}\n${TAG}\n晚安。`, build(CHAR_ID));
    await deliver(decision, CHAR_ID, 'cloud-shortcut');
    const expected = ['记下了。', { mood: '开心', note: '散步' }, '晚安。'];
    expect(await rows(CHAR_ID)).toEqual(expected);
    await deliver(decision, CHAR_ID, 'cloud-shortcut');
    expect(await rows(CHAR_ID)).toEqual(expected);
  }, 20_000);

  it('只写了标签：走动作结果，落一张卡片、没有空气泡；重复送达不多落', async () => {
    const charId = 'shortcut-cloud-only-tag';
    await DB.saveCharacter({ id: charId, name: '阿一' } as any);
    await setCustomAppGrants(versionOf(APP_ID), { characters: [CHAR_ID, charId], shortcutCharacters: [CHAR_ID, charId] });
    const decision = processLLMRound(createFireSessionState(), TAG, build(charId));
    if (decision.decision !== 'skip-push') throw new Error(decision.decision);
    const { dispatchAmsgResult } = await import('./amsgResults');
    const payload = {
      messageKind: 'result', resultKind: 'assistant-actions', v: 1, messageId: 'cloud-shortcut-result', charId,
      push: { message: '', messageType: 'auto', taskUuid: 'cloud-shortcut-task', sessionId: 's', messageIndex: 1, totalMessages: 1,
        timestamp: new Date().toISOString(), metadata: { charId, amsgMode: 'auto', ...decision.sideEffects } },
    };
    expect(await dispatchAmsgResult(payload)).toBe(true);
    expect(await dispatchAmsgResult(payload)).toBe(true);
    expect(await rows(charId)).toEqual([{ mood: '开心', note: '散步' }]);
  }, 20_000);
});

describe('清单或状态变了，云端快照重传', () => {
  const SYNC_ID = 'com.example.sync';
  const changes: string[][] = [];
  const onChange = (event: Event) => { changes.push((event as CustomEvent<string[]>).detail); };
  const status = (...args: unknown[]) => createCustomAppStorage(SYNC_ID, 1_000_000).call('status.set', args);
  beforeEach(() => { changes.length = 0; window.addEventListener(CUSTOM_APP_PROMPT_CHANGED_EVENT, onChange); });
  afterEach(() => { window.removeEventListener(CUSTOM_APP_PROMPT_CHANGED_EVENT, onChange); });

  it('状态真变了才通知；停用、关开关、清空、卸载都通知到改动前开着开关的角色', async () => {
    await status('今日已打卡');
    await status('今日已打卡');
    expect(changes).toEqual([['sync-on']]);
    await clearCustomAppData(SYNC_ID);
    await setCustomAppDisabled(SYNC_ID, true);
    await setCustomAppDisabled(SYNC_ID, false);
    await setCustomAppGrants(versionOf(SYNC_ID), { characters: ['sync-on', 'sync-two'], shortcutCharacters: ['sync-two'] });
    expect(changes.slice(1)).toEqual([['sync-on'], ['sync-on'], ['sync-on'], ['sync-on', 'sync-two']]);
    changes.length = 0;
    await setCustomAppGrants(versionOf(SYNC_ID), { characters: ['sync-on'], shortcutCharacters: [] });
    await setCustomAppQuota(SYNC_ID, 2_000_000);
    await status('没人看得到');
    expect(changes).toEqual([['sync-two']]);
    await setCustomAppGrants(versionOf(SYNC_ID), { characters: ['sync-on'], shortcutCharacters: ['sync-on'] });
    await uninstallCustomApp(SYNC_ID);
    expect(changes.slice(1)).toEqual([['sync-on'], ['sync-on']]);
  });

  it('只给这几个角色打脏；短时间内反复变只在开头和冷却结束时各打一次', async () => {
    const withAiTask = (id: string) => ({ id, name: id, activeMsg2Config: { enabled: true, tasks: [{
      taskUuid: `${id}-uuid`, mode: 'auto', firstSendTime: new Date(Date.now() + 3_600_000).toISOString(), recurrenceType: 'none', source: 'character', status: 'scheduled', createdAt: Date.now(),
    }] } });
    vi.useFakeTimers();
    const read = vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([withAiTask('dirty-a'), withAiTask('dirty-b')] as any);
    vi.spyOn(DB, 'getUserProfile').mockResolvedValue({ name: '小明' } as any);
    vi.spyOn(DB, 'getGroups').mockResolvedValue([]);
    vi.spyOn(ActiveMsgClient, 'syncCharFirePacks').mockResolvedValue(undefined);
    const change = () => window.dispatchEvent(new CustomEvent(CUSTOM_APP_PROMPT_CHANGED_EVENT, { detail: ['dirty-a'] }));
    try {
      change(); change(); change();
      await vi.advanceTimersByTimeAsync(0);
      expect(read).toHaveBeenCalledTimes(1);
      const ledger = () => localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY) ?? '';
      expect(ledger()).toContain('dirty-a');
      // 冷却里又变过，第一次传完底账也留着：这期间整个应用被关掉，下次启动照它补传
      await vi.advanceTimersByTimeAsync(5_000);
      expect(ledger()).toContain('dirty-a');
      expect(read).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(CUSTOM_APP_PROMPT_COOLDOWN_MS);
      expect(read).toHaveBeenCalledTimes(2);
      expect(ledger()).not.toContain('dirty-a');
      // 清掉之后再变，马上记回底账
      change();
      expect(ledger()).toContain('dirty-a');
      expect(read).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(CUSTOM_APP_PROMPT_COOLDOWN_MS * 3);
      expect(read).toHaveBeenCalledTimes(3);
    } finally {
      discardAmsgPendingState('dirty-a');
      vi.useRealTimers();
    }
  });

  it('切到后台时冷却里的改动马上传出去；上传途中又变的，底账留到下一次', async () => {
    vi.useFakeTimers();
    // 监听只挂一次，换掉的 document 要一直用到这个文件跑完
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    vi.stubGlobal('document', page);
    const task = { taskUuid: 'hide-uuid', mode: 'auto', firstSendTime: new Date(Date.now() + 3_600_000).toISOString(), recurrenceType: 'none', source: 'character', status: 'scheduled', createdAt: Date.now() };
    vi.spyOn(DB, 'getAllCharacters').mockResolvedValue([{ id: 'hide-a', name: 'a', activeMsg2Config: { enabled: true, tasks: [task] } }] as any);
    vi.spyOn(DB, 'getUserProfile').mockResolvedValue({ name: '小明' } as any);
    vi.spyOn(DB, 'getGroups').mockResolvedValue([]);
    vi.spyOn(ActiveMsgStore, 'getGlobalConfig').mockResolvedValue({ workerUrl: 'https://worker.example.com', enabled: true } as any);
    const change = () => window.dispatchEvent(new CustomEvent(CUSTOM_APP_PROMPT_CHANGED_EVENT, { detail: ['hide-a'] }));
    const hide = async () => { page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); page.visibilityState = 'visible'; };
    const ledger = () => localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY) ?? '';
    let duringUpload = () => {};
    const sync = vi.spyOn(ActiveMsgClient, 'syncCharFirePacks').mockImplementation(async () => { duringUpload(); });
    try {
      duringUpload = change;
      change();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(sync).toHaveBeenCalledTimes(1);
      expect(ledger()).toContain('hide-a');
      duringUpload = () => {};
      await hide();
      expect(sync).toHaveBeenCalledTimes(2);
      expect(ledger()).not.toContain('hide-a');
      // 已经结算过，再切一次后台、冷却到点都不重复传
      await hide();
      await vi.advanceTimersByTimeAsync(CUSTOM_APP_PROMPT_COOLDOWN_MS);
      expect(sync).toHaveBeenCalledTimes(2);
    } finally {
      discardAmsgPendingState('hide-a');
      vi.useRealTimers();
    }
  });
});
