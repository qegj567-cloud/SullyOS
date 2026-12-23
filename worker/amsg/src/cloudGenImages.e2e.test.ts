/**
 * 代跑带图片的端到端回归（docs/amsg2-chat-blobs.md）：真提交口、真加密、真上游、真 SQLite。
 *
 * 钉的是前端和上游之间的契约：直接问 `/client-state/presence` 上游认得，补传之后交上去的任务到点填回，
 * 模型收到的消息与本机请求逐字节相等；第二次交一段都不传；图在云端没了时失败结果带得回错误码。
 */
import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import nodeCrypto from 'node:crypto';
import { ReiClient } from '@rei-standard/amsg-client';
import { createD1Adapter } from '@rei-standard/amsg-server/cloudflare';

const h = vi.hoisted(() => ({
  config: {
    userId: '3f2b1c8a-9d4e-4a1b-8c2d-000000000043', workerUrl: 'https://amsg-cloud-gen.test',
    serverToken: 'gen-token', llmCredentialsSupported: true,
  } as Record<string, unknown>,
}));
vi.mock('../../../utils/keepAlive', () => ({ KeepAlive: { init: vi.fn(async () => {}), reregister: vi.fn(async () => {}) } }));
vi.mock('../../../utils/activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => h.config.userId, getGlobalConfig: async () => ({ ...h.config }), saveGlobalConfig: vi.fn(async () => {}),
  },
}));
vi.mock('../../../utils/amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('../../../utils/analytics', () => ({ trackEvent: vi.fn() }));

import worker, { InstantTickDO } from './index';
import { trySubmitCloudGeneration } from '../../../utils/cloudGen/submit';
import { getCloudGenJobById, removeCloudGenJob } from '../../../utils/cloudGen/registry';
import { CHAT_BLOB_NAMESPACE } from '../../../utils/amsgChatBlobs';

const require_ = createRequire(import.meta.url);
const { DatabaseSync } = require_('node:sqlite');

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const createSqliteD1 = () => {
  const db = new DatabaseSync(':memory:');
  const statement = (sql: string, params: unknown[] = []): any => ({
    sql,
    bind: (...values: unknown[]) => statement(sql, values.map(v => v === undefined ? null : v)),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params), success: true, meta: {} }),
    run: async () => {
      const info = db.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
  });
  const d1: any = {
    prepare: (sql: string) => statement(sql),
    // batch 里的 SELECT 要走 all() 才拿得到结果（上游把多条读放进一次 batch）。
    batch: async (items: any[]) => {
      const results = [];
      for (const item of items) results.push(/^\s*(SELECT|WITH)\b/i.test(item.sql) ? await item.all() : await item.run());
      return results;
    },
  };
  return { d1, db };
};

it('提交 → 查缺补传 → 到点填回；第二次一段不传；图没了回 input-missing', async () => {
  localStorage.clear();
  const { d1, db } = createSqliteD1();
  await createD1Adapter(d1).initSchema();
  const vapid = require_('web-push').generateVAPIDKeys();
  const env: any = {
    AMSG_MASTER_KEY: 'e'.repeat(64), AMSG_SERVER_TOKEN: 'gen-token',
    VAPID_EMAIL: 'mailto:gen@example.com', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
    DB: d1, INSTANT_TICK: { idFromName: (name: string) => name, get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) },
  };
  const llmBodies: string[] = [];
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (url.origin === h.config.workerUrl) {
      requests.push(`${request.method} ${url.pathname}`);
      return (worker as any).fetch(request, env, { waitUntil: () => {} });
    }
    if (url.hostname === 'llm.test') {
      llmBodies.push(await request.text());
      return Response.json({ choices: [{ message: { role: 'assistant', content: '看到了' }, finish_reason: 'stop' }] });
    }
    if (url.hostname === 'push.test') return new Response(null, { status: 201 });
    throw new Error(`Unexpected external request: ${request.url}`);
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const headers = { 'X-Client-Token': 'gen-token', 'X-User-Id': String(h.config.userId), 'Content-Type': 'application/json' };
  expect((await fetch(`${h.config.workerUrl}/init-tenant`, { method: 'POST', headers })).ok).toBe(true);
  // 上游建任务之前要求登记过推送订阅。
  const client = new ReiClient({ baseUrl: h.config.workerUrl as string, userId: h.config.userId as string, serverToken: 'gen-token' });
  await client.init();
  const receiver = nodeCrypto.createECDH('prime256v1');
  receiver.generateKeys();
  await client.putPushSubscription({ endpoint: 'https://push.test/gen', keys: {
    p256dh: receiver.getPublicKey().toString('base64url'), auth: nodeCrypto.randomBytes(16).toString('base64url'),
  } });

  // 一张切成几段的原图（base64 约 5.3 MiB）和一张单段的小图。
  const url = (bytes: number) => `data:image/jpeg;base64,${nodeCrypto.randomBytes(bytes).toString('base64')}`;
  const messages = [
    { role: 'system', content: '设定' },
    { role: 'user', content: [
      { type: 'text', text: '看看这两张' },
      { type: 'image_url', image_url: { url: url(4_000_000) } },
      { type: 'image_url', image_url: { url: url(15_000) } },
    ] },
  ];
  const submit = async () => {
    requests.length = 0;
    const outcome = await trySubmitCloudGeneration({
      purpose: 'date', char: { id: 'gen-char', name: '角色' }, messages, params: { max_tokens: 8000 },
      api: { baseUrl: 'https://llm.test/v1', apiKey: 'sk-gen', model: 'gen-model' },
      context: {}, apiMeta: { appName: '见面', purpose: '见面对话' },
    });
    expect(outcome.route).toBe('cloud');
    const { jobId } = outcome as { jobId: string };
    return { jobId, uuid: getCloudGenJobById(jobId)!.uuid };
  };
  /** 起跳器真跑一遍这条任务。 */
  const fire = async (uuid: string) => {
    const storage = new Map<string, unknown>([['uuid', uuid]]);
    await new InstantTickDO({ storage: {
      get: async (k: string) => storage.get(k), put: async (k: string, v: unknown) => { storage.set(k, v); },
      delete: async (k: string) => { storage.delete(k); }, deleteAll: async () => { storage.clear(); },
      getAlarm: async () => null, setAlarm: async () => {},
    } } as any, env).alarm();
  };
  const blobWrites = () => requests.filter((r) => r === 'PUT /client-state').length;

  // ① 云端一段都没有：大图 3 段 + 小图 1 段，外加任务输入那一次写入。
  const first = await submit();
  expect(requests).toContain('POST /client-state/presence');
  expect(blobWrites()).toBe(3 + 1 + 1);
  await fire(first.uuid);
  expect(llmBodies).toHaveLength(1);
  expect(JSON.stringify(JSON.parse(llmBodies[0]).messages)).toBe(JSON.stringify(messages));
  removeCloudGenJob(first.jobId);

  // ② 图都在云端：只剩任务输入那一次写入。
  const second = await submit();
  expect(blobWrites()).toBe(1);

  // ③ 受理之后、到点之前图被清掉：不调模型，失败结果进收件箱。
  db.prepare('DELETE FROM client_state WHERE namespace = ?').run(CHAT_BLOB_NAMESPACE);
  await fire(second.uuid);
  expect(llmBodies).toHaveLength(1);
  const { ActiveMsgClient } = await import('../../../utils/activeMsgClient');
  const entries = await ActiveMsgClient.listOutboxEntries();
  expect(entries.map((e) => e.push).find((push) => push.jobId === second.jobId)).toMatchObject({
    ok: false, error: { code: 'input-missing', message: '本轮所带图片已超过云端保留期并被清理，请重试' },
  });
  db.close();
}, 30_000);
