// 重新生成日程期间角色那边等于没有日程：云端快照要在开始时拿掉旧日程、结束时放回来，
// 不然定时主动消息到点还照旧日程说话、改时段（docs/character-timezone.md）。
import { expect, it, vi } from 'vitest';

vi.mock('./activeMsgClient', () => ({
  ActiveMsgClient: { syncCharFirePacks: vi.fn().mockResolvedValue(undefined) },
  isLlmCredentialsReady: vi.fn().mockResolvedValue(false),
  owesInstantChatReply: () => false,
}));
vi.mock('./activeMsgRuntime', () => ({ loadRealtimeConfigFromLocalStorage: () => undefined }));
vi.mock('./activeMsgStore', () => ({ ActiveMsgStore: { getGlobalConfig: async () => ({ enabled: true, workerUrl: 'https://amsg.example.dev' }) } }));

import { ActiveMsgClient } from './activeMsgClient';
import { AMSG2_PENDING_SYNC_LS_KEY } from './amsgStateSync';
import { closeCloudGenJob, putCloudGenJob } from './cloudGen/registry';
import { DB } from './db';
import { scheduleSubject } from './scheduleGenerating';
import { getScheduleDateKey } from './scheduleTime';

const uploads = vi.mocked(ActiveMsgClient.syncCharFirePacks);
const makeChar = (id: string) => ({
  id, name: id, scheduleFeatureEnabled: true,
  activeMsg2Config: { enabled: true, tasks: [{ taskUuid: `${id}-uuid`, mode: 'auto', firstSendTime: new Date(Date.now() + 3_600_000).toISOString(),
    recurrenceType: 'none', source: 'character', status: 'scheduled', createdAt: Date.now() }] },
}) as any;
const start = (char: any) => putCloudGenJob({ jobId: `job-${char.id}`, purpose: 'schedule', charId: char.id, charName: char.id, uuid: `u-${char.id}`,
  submittedAt: Date.now(), snapshotAt: Date.now(), status: 'running', notify: false, context: {}, subject: scheduleSubject(getScheduleDateKey(char), char) } as any);
const settle = () => new Promise(resolve => setTimeout(resolve, 1_700)); // 打脏合并窗口 1.5 秒

it('已有日程的角色开始和结束各重传一次，途中保留欠账；当天没有日程的不重传', async () => {
  const old = makeChar('has-schedule'), fresh = makeChar('no-schedule');
  await DB.saveCharacter(old);
  await DB.saveCharacter(fresh);
  const date = getScheduleDateKey(old);
  await DB.saveDailySchedule({ id: `${old.id}_${date}`, charId: old.id, date, generatedAt: Date.now(), slots: [{ startTime: '00:00', activity: '看书' }] });

  start(old);
  start(fresh);
  await settle();
  const uploaded = () => uploads.mock.calls.map(([batch]: any) => batch.map((item: any) => item.char.id));
  expect(uploaded()).toEqual([['has-schedule']]);
  // 这份缺着日程：应用这时被关掉，下次启动要照底账补传
  expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).toContain('has-schedule');

  closeCloudGenJob(`job-${old.id}`);
  closeCloudGenJob(`job-${fresh.id}`);
  await settle();
  expect(uploaded()).toEqual([['has-schedule'], ['has-schedule']]);
  expect(localStorage.getItem(AMSG2_PENDING_SYNC_LS_KEY)).toBeNull();
});
