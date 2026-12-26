/**
 * 用药和饮水提醒的端到端回归：真药盒数据、真前端打包、真上游、真 SQLite，一路跑到推送。
 *
 * 钉住的是几处只有连起来才看得出的约定：应用通知的任务带着占位凭据也能过上游校验并在调模型之前结束；
 * 每天重复的任务响完还在；打卡、改时间、关掉之后云端跟着变；反复核对不会建出重复的任务。
 */
import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import nodeCrypto from 'node:crypto';
import { ReiClient } from '@rei-standard/amsg-client';
import { createD1Adapter } from '@rei-standard/amsg-server/cloudflare';
import worker from './index';
import { installLlmRetryFetch } from './llmRetryFetch';
import { ActiveMsgClient } from '../../../utils/activeMsgClient';
import { ActiveMsgStore } from '../../../utils/activeMsgStore';
import { DB } from '../../../utils/db';
import { retireLifeReminders, syncLifeReminders, type LifeReminderDeps } from '../../../utils/lifeReminders';
import { LIFE_REMINDER_MARKS_KEY, expireLifeReminderMarks, isLifeReminderScheduled, readLifeReminderMarks, writeLifeReminderMarks } from '../../../utils/lifeReminderMarks';
import { getLocalDateKey } from '../../../utils/localDate';
import type { MedPlan } from '../../../types';

// 短重试的判断照用真的，只把等待缩短。
vi.mock('../../../utils/llmRetry', async (original) => {
  const actual = await original<typeof import('../../../utils/llmRetry')>();
  return { ...actual, llmRetryDelay: (failure: any) => (actual.llmRetryDelay(failure) === null ? null : 1) };
});

const require_ = createRequire(import.meta.url);
const { DatabaseSync } = require_('node:sqlite');
const baseUrl = 'https://amsg-reminder.test';
const MASTER_KEY = 'a'.repeat(64);
/** 设备时区的早上 7 点，不依赖跑测试的机器在哪个时区。 */
const START = new Date(2026, 11, 10, 7, 0, 0).getTime();
const at = (hour: number, minute = 0, day = 10) => new Date(2026, 11, day, hour, minute, 20).getTime();

afterEach(async () => {
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
  localStorage.removeItem(LIFE_REMINDER_MARKS_KEY);
  // 各用例落在同一天，留下的打卡会让后面的提醒以为已经完成。
  for (const row of await DB.getAllLifeRecords()) await DB.deleteLifeRecord(row.id);
});

const createSqliteD1 = () => {
  const db = new DatabaseSync(':memory:');
  const statement = (sql: string, params: unknown[] = []): any => ({
    sql,
    bind: (...values: unknown[]) => statement(sql, values.map((v) => (v === undefined ? null : v))),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params), success: true, meta: {} }),
    run: async () => {
      const info = db.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
  });
  const d1: any = {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: any[]) => {
      const results = [];
      for (const item of statements) results.push(/^\s*(SELECT|WITH)\b/i.test(item.sql) ? await item.all() : await item.run());
      return results;
    },
  };
  return { d1, db };
};

const boot = async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  const { d1, db } = createSqliteD1();
  await createD1Adapter(d1).initSchema();
  const vapid = require_('web-push').generateVAPIDKeys();
  const env: any = {
    AMSG_MASTER_KEY: MASTER_KEY, AMSG_SERVER_TOKEN: 'token', DB: d1,
    VAPID_EMAIL: 'mailto:reminder@example.com', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
  };
  const seen = { pushes: 0, model: 0, requests: 0, prompts: [] as string[] };
  const world = { modelDown: false, modelBusy: false, pushDown: false };
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.url.startsWith('https://push.test/')) {
      if (world.pushDown) return new Response(null, { status: 503 });
      seen.pushes += 1;
      return new Response(null, { status: 201 });
    }
    if (request.url.startsWith(baseUrl)) { seen.requests += 1; return (worker as any).fetch(request, env, { waitUntil: () => {} }); }
    if (/life-reminder\.invalid|llm\.test/.test(request.url)) {
      seen.model += 1;
      seen.prompts.push(await request.text());
      if (world.modelBusy) return Response.json({ error: { message: 'busy' } }, { status: 503 });
      if (world.modelDown) return Response.json({ error: { message: '余额不足' } }, { status: 402 });
      return Response.json({ choices: [{ message: { role: 'assistant', content: '到点啦，记得喝水' }, finish_reason: 'stop' }] });
    }
    throw new Error(`Unexpected external request: ${request.url}`);
  });
  installLlmRetryFetch();
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});

  ActiveMsgClient.resetSessionCache();
  const userId = crypto.randomUUID();
  await ActiveMsgStore.saveGlobalConfig({
    workerUrl: baseUrl, userId, serverToken: 'token', enabled: true, workerFeatures: undefined, workerBundleVersion: undefined,
  });
  expect((await fetch(`${baseUrl}/init-tenant`, { method: 'POST', headers: { 'X-Client-Token': 'token', 'X-User-Id': userId } })).ok).toBe(true);
  const raw = new ReiClient({ baseUrl, userId, serverToken: 'token', serverFeatures: [] });
  await raw.init();
  const receiver = nodeCrypto.createECDH('prime256v1');
  receiver.generateKeys();
  await raw.putPushSubscription({
    endpoint: 'https://push.test/x',
    keys: { p256dh: receiver.getPublicKey().toString('base64url'), auth: nodeCrypto.randomBytes(16).toString('base64url') },
  });
  // 浏览器订阅推送那一步在 node 里做不了，云端已经登记好了一份。
  vi.spyOn(ActiveMsgClient, 'registerPushTarget').mockResolvedValue();

  const tick = async (time: number) => {
    vi.setSystemTime(time);
    const before = seen.pushes;
    await (worker as any).scheduled({ scheduledTime: time, cron: '* * * * *' }, env);
    return seen.pushes - before;
  };
  const tasks = () => db.prepare('SELECT uuid, status, next_send_at FROM scheduled_messages ORDER BY next_send_at').all() as
    Array<{ uuid: string; status: string; next_send_at: string }>;
  return { seen, tick, tasks, world };
};

const deps: LifeReminderDeps = {
  characters: [], apiConfig: {} as any, userProfile: { name: '小明' } as any, groups: [], realtimeConfig: {} as any,
};
const plan = (extra: Partial<MedPlan> = {}): MedPlan => ({
  id: `plan-${crypto.randomUUID()}`, name: '维生素D', time: '08:00', enabled: true, createdAt: START, startDate: getLocalDateKey(new Date(START)),
  reminder: { sender: 'app' }, ...extra,
});
const record = (module: 'med' | 'water', payload: Record<string, unknown>) => DB.saveLifeRecord({
  id: crypto.randomUUID(), module, kind: module === 'med' ? 'taken' : 'drink', date: getLocalDateKey(new Date()), timestamp: Date.now(),
  payload, recordedBy: 'user', reviewStatus: 'confirmed',
});

it('用药提醒：每天准点响，打过卡当天不响，改时间和关掉后云端跟着变', async () => {
  const world = await boot();
  const med = plan();
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  expect(world.tasks()).toHaveLength(1);

  expect(await world.tick(at(7, 59))).toBe(0);
  expect(await world.tick(at(8))).toBe(1);
  expect(await world.tick(at(8, 1))).toBe(0);
  expect(world.tasks()).toMatchObject([{ status: 'pending', next_send_at: new Date(2026, 11, 11, 8).toISOString() }]);

  // 第二天提前打了卡，到点安静跳过；第三天照常。
  vi.setSystemTime(at(7, 30, 11));
  await record('med', { name: med.name, planId: med.id });
  await syncLifeReminders(deps);
  expect(await world.tick(at(8, 0, 11))).toBe(0);
  expect(await world.tick(at(8, 0, 12))).toBe(1);

  const [old] = world.tasks();
  await DB.saveMedPlan({ ...med, time: '09:30' });
  await syncLifeReminders(deps);
  expect(world.tasks()).toHaveLength(1);
  expect(world.tasks()[0].uuid).not.toBe(old.uuid);
  expect(await world.tick(at(8, 0, 13))).toBe(0);
  expect(await world.tick(at(9, 30, 13))).toBe(1);

  await DB.saveMedPlan({ ...med, time: '09:30', reminder: undefined });
  await syncLifeReminders(deps);
  expect(world.tasks()).toHaveLength(0);
  expect(readLifeReminderMarks().reminders).toEqual({});
  expect(world.seen.model).toBe(0);
  await DB.deleteMedPlan(med.id);
});

it('饮水提醒：喝够目标后当天剩下的几次不响，第二天重新开始', async () => {
  const world = await boot();
  await DB.patchLifeRecordSettings({
    waterDailyGoalMl: 1000, waterReminder: { enabled: true, sender: 'app', start: '09:00', end: '13:00', intervalMinutes: 120 },
  });
  await syncLifeReminders(deps);
  expect(world.tasks()).toHaveLength(3);
  expect(await world.tick(at(9))).toBe(1);
  await record('water', { amountMl: 1000 });
  await syncLifeReminders(deps);
  expect(await world.tick(at(11))).toBe(0);
  expect(await world.tick(at(13))).toBe(0);
  expect(await world.tick(at(9, 0, 11))).toBe(1);
  await DB.patchLifeRecordSettings({ waterReminder: undefined });
});

it('没有变化时不发请求；整套重新核对不会建出重复的任务；云端被清空后能补回来', async () => {
  const world = await boot();
  const med = plan({ time: '20:00' });
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  const [first] = world.tasks();

  const quiet = world.seen.requests;
  await syncLifeReminders(deps);
  expect(world.seen.requests).toBe(quiet);

  writeLifeReminderMarks({ ...readLifeReminderMarks(), checkedAt: 0 });
  await syncLifeReminders(deps);
  expect(world.tasks()).toEqual([first]);

  await ActiveMsgClient.cancelTask(first.uuid);
  expect(world.tasks()).toHaveLength(0);
  vi.setSystemTime(at(7, 0, 12));
  await syncLifeReminders(deps);
  expect(world.tasks().map(task => task.uuid)).toEqual([first.uuid]);
  await DB.deleteMedPlan(med.id);
});

it('Worker 不支持提醒时抛错并标明提醒没排上，不留下排过的记录', async () => {
  const world = await boot();
  const med = plan();
  await DB.saveMedPlan(med);
  vi.spyOn(ActiveMsgClient, 'probeLifeReminderSupport').mockResolvedValue('unsupported');
  await expect(syncLifeReminders(deps)).rejects.toMatchObject({ missing: true });
  expect(world.tasks()).toHaveLength(0);
  expect(readLifeReminderMarks().reminders).toEqual({});
  await DB.deleteMedPlan(med.id);
});

it('角色来说：同一套钟点只传一次角色上下文，到点现算指令；模型用不了时由应用通知兜底', async () => {
  const world = await boot();
  const char = {
    id: `char-${crypto.randomUUID()}`, name: '小满', systemPrompt: '温柔', memories: [], memoryPalaceEnabled: false,
    contextRangePolicyVersion: 1, contextRangeMode: 'manual', contextLimit: 30, activeMsg2Config: { enabled: true, tasks: [] },
  } as any;
  await DB.saveCharacter(char);
  const withChar: LifeReminderDeps = {
    ...deps, characters: [char],
    apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'sk', model: 'm' } as any,
    realtimeConfig: { weatherEnabled: false, newsEnabled: false, notionEnabled: false } as any,
  };
  await DB.patchLifeRecordSettings({
    waterDailyGoalMl: 1000, waterReminder: { enabled: true, sender: char.id, start: '09:00', end: '13:00', intervalMinutes: 120 },
  });
  await syncLifeReminders(withChar);
  expect(world.tasks()).toHaveLength(3);
  // 不进这个角色的主动消息清单，也就不占名额、不会被角色取消。
  const listed = await ActiveMsgClient.listRemoteTasksForChar(char.id);
  expect(listed.map(task => task.messageSubtype)).toEqual(['life-reminder', 'life-reminder', 'life-reminder']);

  await record('water', { amountMl: 300 });
  await syncLifeReminders(withChar);
  expect(await world.tick(at(9))).toBe(1);
  expect(world.seen.model).toBe(1);
  expect(world.seen.prompts[0]).toContain('今天记录了 300ml，目标 1000ml');

  // 服务一直繁忙：第一轮短重试共 3 次，之后隔 2、4、6 分钟各 1 次，用完才由应用通知兜底。
  world.world.modelBusy = true;
  const callsPerTick: number[] = [];
  let busyPushes = 0;
  for (let minute = 0; minute <= 15; minute += 1) {
    const before = world.seen.model;
    busyPushes += await world.tick(at(9, minute, 11));
    if (world.seen.model > before) callsPerTick.push(world.seen.model - before);
  }
  expect(callsPerTick).toEqual([3, 1, 1, 1]);
  expect(busyPushes).toBe(1);
  expect(world.seen.prompts.join('')).not.toMatch(/singleTry|retryCount|toJSON/);
  world.world.modelBusy = false;
  world.seen.model = 1;

  world.world.modelDown = true;
  expect(await world.tick(at(11, 0, 11))).toBe(1);
  expect(world.seen.model).toBe(2);
  expect(world.tasks().every(task => task.status === 'pending')).toBe(true);

  // 角色关掉 2.0 之后，下次核对就换成应用通知。
  await syncLifeReminders({ ...withChar, characters: [{ ...char, activeMsg2Config: { enabled: false, tasks: [] } }] });
  expect(await world.tick(at(13, 0, 11))).toBe(1);
  expect(world.seen.model).toBe(2);
  await DB.patchLifeRecordSettings({ waterReminder: undefined });
});

it('改时间改到一半断网：旧时间照常响；用户改回去后也会重新对齐', async () => {
  const world = await boot();
  const med = plan();
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  const id = Object.keys(readLifeReminderMarks().reminders)[0];

  await DB.saveMedPlan({ ...med, time: '09:30' });
  const down = vi.spyOn(ActiveMsgClient, 'scheduleAppReminderTask').mockRejectedValue(new Error('断网'));
  await expect(syncLifeReminders(deps)).rejects.toMatchObject({ missing: true });
  expect(isLifeReminderScheduled(id)).toBe(false);
  expect(await world.tick(at(8))).toBe(1);

  // 记录已经写上去、还没来得及写本机就被关掉，再改回原来的时间。
  down.mockRestore();
  const cancel = vi.spyOn(ActiveMsgClient, 'putLifeReminderRecords');
  cancel.mockImplementationOnce(async (records) => {
    cancel.mockRestore();
    await ActiveMsgClient.putLifeReminderRecords(records);
    throw new Error('页面被关掉');
  });
  await expect(syncLifeReminders(deps)).rejects.toBeTruthy();
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  expect(isLifeReminderScheduled(id)).toBe(true);
  expect(world.tasks()).toHaveLength(1);
  expect(await world.tick(at(8, 0, 11))).toBe(1);
  expect(await world.tick(at(9, 30, 11))).toBe(0);
  await DB.deleteMedPlan(med.id);
});

it('选的角色排不了时由应用通知顶上，不挡住其他提醒，也不会每次都重写云端', async () => {
  const world = await boot();
  const char = { id: 'char-no-api', name: '小满', activeMsg2Config: { enabled: true, tasks: [] } } as any;
  const withChar = { ...deps, characters: [char] };
  vi.spyOn(ActiveMsgClient, 'scheduleCharacterTask').mockRejectedValue(new Error('缺少可用的 API'));
  const first = plan({ reminder: { sender: char.id } });
  const second = plan({ time: '09:00' });
  await DB.saveMedPlan(first);
  await DB.saveMedPlan(second);
  await expect(syncLifeReminders(withChar)).rejects.toMatchObject({ missing: false, fallback: true });
  const writes = vi.spyOn(ActiveMsgClient, 'putLifeReminderRecords');
  await expect(syncLifeReminders(withChar)).rejects.toMatchObject({ fallback: true });
  expect(writes).not.toHaveBeenCalled();
  expect(await world.tick(at(8))).toBe(1);
  expect(await world.tick(at(9))).toBe(1);
  await DB.deleteMedPlan(first.id);
  await DB.deleteMedPlan(second.id);
});

it('应用通知改由角色发送时一直失败：反复核对后应用通知仍每天响，角色恢复后换成角色', async () => {
  const world = await boot();
  const char = {
    id: `char-${crypto.randomUUID()}`, name: '小满', systemPrompt: '温柔', memories: [], memoryPalaceEnabled: false,
    contextRangePolicyVersion: 1, contextRangeMode: 'manual', contextLimit: 30, activeMsg2Config: { enabled: true, tasks: [] },
  } as any;
  await DB.saveCharacter(char);
  const withChar: LifeReminderDeps = {
    ...deps, characters: [char],
    apiConfig: { baseUrl: 'https://llm.test/v1', apiKey: 'sk', model: 'm' } as any,
    realtimeConfig: { weatherEnabled: false, newsEnabled: false, notionEnabled: false } as any,
  };
  const med = plan();
  await DB.saveMedPlan(med);
  await syncLifeReminders(withChar);
  const [byApp] = world.tasks();

  await DB.saveMedPlan({ ...med, reminder: { sender: char.id } });
  const down = vi.spyOn(ActiveMsgClient, 'scheduleCharacterTask').mockRejectedValue(new Error('断网'));
  for (let round = 1; round <= 4; round += 1) {
    await expect(syncLifeReminders(withChar)).rejects.toMatchObject({ fallback: true, missing: false });
    expect(world.tasks().map(task => task.uuid)).toEqual([byApp.uuid]);
  }
  expect(await world.tick(at(8))).toBe(1);
  expect(world.seen.model).toBe(0);

  down.mockRestore();
  vi.setSystemTime(at(7, 0, 11));
  await syncLifeReminders(withChar);
  expect(world.tasks()).toHaveLength(1);
  expect(world.tasks()[0].uuid).not.toBe(byApp.uuid);
  expect(await world.tick(at(8, 0, 11))).toBe(1);
  expect(world.seen.model).toBe(1);
  await DB.deleteMedPlan(med.id);
});

it('应用通知顶着时连不上 Worker：说明由应用通知顶着，不误报不会提醒；钟点改了没排上才算没排上', async () => {
  const world = await boot();
  const char = { id: 'char-no-api', name: '小满', activeMsg2Config: { enabled: true, tasks: [] } } as any;
  const withChar = { ...deps, characters: [char] };
  const med = plan({ reminder: { sender: char.id } });
  await DB.saveMedPlan(med);
  vi.spyOn(ActiveMsgClient, 'scheduleCharacterTask').mockRejectedValue(new Error('缺少可用的 API'));
  await expect(syncLifeReminders(withChar)).rejects.toMatchObject({ missing: false, fallback: true });

  vi.spyOn(ActiveMsgClient, 'probeLifeReminderSupport').mockResolvedValue('unknown' as any);
  await expect(syncLifeReminders(withChar)).rejects.toMatchObject({ missing: false, fallback: true });
  await DB.saveMedPlan({ ...med, time: '09:30' });
  await expect(syncLifeReminders(withChar)).rejects.toMatchObject({ missing: true, fallback: false });
  expect(await world.tick(at(8))).toBe(1);
  await DB.deleteMedPlan(med.id);
});

it('关掉角色的 2.0 不会取消提醒任务；云端被清空后标记过期，下次核对就补回来', async () => {
  const world = await boot();
  const med = plan({ time: '20:00' });
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  const [task] = world.tasks();
  vi.spyOn(ActiveMsgClient, 'listRemoteTasksForChar').mockResolvedValue([{ uuid: task.uuid, messageSubtype: 'life-reminder', messageType: 'auto' } as any]);
  expect((await ActiveMsgClient.cancelAllTasksForChar('any', [])).targets).toEqual([]);
  expect(world.tasks()).toHaveLength(1);

  await ActiveMsgClient.cancelTask(task.uuid);
  expireLifeReminderMarks();
  await syncLifeReminders(deps);
  expect(world.tasks()).toHaveLength(1);
  await DB.deleteMedPlan(med.id);
});

it('推送服务临时故障时重试，恢复后补上，只弹一次', async () => {
  const world = await boot();
  const med = plan();
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  world.world.pushDown = true;
  expect(await world.tick(at(8))).toBe(0);
  world.world.pushDown = false;
  let pushes = 0;
  for (let minute = 1; minute <= 10; minute += 1) pushes += await world.tick(at(8, minute));
  expect(pushes).toBe(1);
  expect(world.tasks()[0].next_send_at).toBe(new Date(2026, 11, 11, 8).toISOString());
  await DB.deleteMedPlan(med.id);
});

it('总开关关着也能停掉要删除的用户空间的提醒', async () => {
  const world = await boot();
  const med = plan();
  await DB.saveMedPlan(med);
  await syncLifeReminders(deps);
  await ActiveMsgStore.saveGlobalConfig({ enabled: false });
  await retireLifeReminders(readLifeReminderMarks());
  expect(world.tasks()).toHaveLength(0);
  await DB.deleteMedPlan(med.id);
});
