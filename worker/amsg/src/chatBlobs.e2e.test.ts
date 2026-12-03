/**
 * 即时对话聊天图片外置的端到端回归（docs/amsg2-chat-blobs.md）：真上游、真加密、真 SQLite。
 *
 * 钉的是整条链路的契约：受理时查缺（缺图零写入）→ 补传 → 到点一次读回、填回的图与原图逐字节
 * 相等 → 每轮受理给够旧的图续期（根行和切片一起）→ 切片缺了按缺图处理。
 */
import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import nodeCrypto from 'node:crypto';
import { ReiClient } from '@rei-standard/amsg-client';
import { createD1Adapter } from '@rei-standard/amsg-server/cloudflare';
import worker, { InstantTickDO } from './index';
import { handleInstantChat } from './instantChat';
import { AMSG_FIRE_PACK_KEY, FIRE_PACK_VERSION, amsgStateNamespace } from '../../../utils/amsgFirePack';
import { AMSG_TOOL_PACK_KEY, AMSG_TOOL_CONFIG_KEY, AMSG_GLOBAL_NAMESPACE, buildToolPack, buildToolConfig } from '../../../utils/amsgToolPack';
import { CHAT_BLOB_NAMESPACE, externalizeChatBlobs } from '../../../utils/amsgChatBlobs';

const require_ = createRequire(import.meta.url);
const { DatabaseSync } = require_('node:sqlite');
const baseUrl = 'https://amsg-chat-blobs.test';
const charId = 'chat-blob-char';
const SEP = '\u001f';
const CHUNK_NAMESPACE = `${SEP}amsg-chunks${SEP}${CHAT_BLOB_NAMESPACE}`;
const DAY_MS = 24 * 60 * 60 * 1000;

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** D1 垫片：batch 里的 SELECT 要走 all() 才拿得到结果（上游把多条读放进一次 batch）。 */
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
    batch: async (statements: any[]) => {
      const results = [];
      for (const item of statements) {
        results.push(/^\s*(SELECT|WITH)\b/i.test(item.sql) ? await item.all() : await item.run());
      }
      return results;
    },
  };
  return { d1, db };
};

it('图片按哈希外置：查缺零写入 → 补传 → 到点逐字节填回 → 续期 → 切片缺失按缺图', async () => {
  const { d1, db } = createSqliteD1();
  await createD1Adapter(d1).initSchema();
  const vapid = require_('web-push').generateVAPIDKeys();
  const env: any = {
    AMSG_MASTER_KEY: 'd'.repeat(64), AMSG_SERVER_TOKEN: 'blob-token',
    VAPID_EMAIL: 'mailto:blob@example.com', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
    DB: d1, INSTANT_TICK: { idFromName: (name: string) => name, get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) },
  };
  const executionCtx = { waitUntil: (_promise: Promise<unknown>) => {} };
  const llmBodies: string[] = [];
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.url.startsWith(baseUrl)) return (worker as any).fetch(request, env, executionCtx);
    if (request.url.startsWith('https://llm.test/')) {
      llmBodies.push(await request.text());
      return Response.json({ choices: [{ message: { role: 'assistant', content: '看到啦，这两张都好看' } }] });
    }
    if (request.url.startsWith('https://push.test/')) return new Response(null, { status: 201 });
    throw new Error(`Unexpected external request: ${request.url}`);
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  const userId = crypto.randomUUID();
  const client = new ReiClient({ baseUrl, userId, serverToken: 'blob-token' });
  const headers = { 'X-Client-Token': 'blob-token', 'X-User-Id': userId, 'Content-Type': 'application/json' };
  expect((await fetch(`${baseUrl}/init-tenant`, { method: 'POST', headers })).ok).toBe(true);
  await client.init();
  const receiver = nodeCrypto.createECDH('prime256v1');
  receiver.generateKeys();
  await client.putPushSubscription({ endpoint: 'https://push.test/blob', keys: {
    p256dh: receiver.getPublicKey().toString('base64url'), auth: nodeCrypto.randomBytes(16).toString('base64url'),
  } });

  // 大图超过 200 KB，上游会分块存；小图过外置门槛但不分块。
  const BIG_URL = `data:image/png;base64,${nodeCrypto.randomBytes(225_000).toString('base64')}`;
  const SMALL_URL = `data:image/jpeg;base64,${nodeCrypto.randomBytes(15_000).toString('base64')}`;
  const userMessage = { role: 'user', content: [
    { type: 'text', text: '看看这两张' },
    { type: 'image_url', image_url: { url: BIG_URL } },
    { type: 'image_url', image_url: { url: SMALL_URL } },
  ] };
  const { messages: tokenized, blobs } = await externalizeChatBlobs([{ role: 'system', content: '设定' }, userMessage]);
  const [bigKey, smallKey] = [...blobs.keys()];
  expect(blobs.get(bigKey)).toBe(BIG_URL);
  expect(blobs.get(smallKey)).toBe(SMALL_URL);

  const credentials = [{ credId: `char:${charId}/instant`, value: {
    apiUrl: 'https://llm.test/v1/chat/completions', apiKey: 'sk-blob', primaryModel: 'blob-model',
  } }];
  let stamp = Date.now();
  const send = async () => {
    stamp += 1;
    const pack = {
      v: FIRE_PACK_VERSION, template: '角色的主动消息模板', builtAt: stamp,
      lastUserMessageAt: stamp, tzId: 'Asia/Tokyo', userTzId: 'Asia/Tokyo', targetName: '用户',
      pendingTasks: [], scene: null, selfScheduleEnabled: false,
      chat: { builtAt: stamp, messages: tokenized },
    };
    const task = {
      contactName: '角色', messageType: 'instant', messageSubtype: 'instant-chat',
      recurrenceType: 'none', tzId: 'Asia/Tokyo', messages: [{ role: 'user', content: 'placeholder' }],
      credRefs: { chat: credentials[0].credId },
      metadata: { charId, amsgMode: 'instant', amsgInstantChat: true, amsgClientTaskId: crypto.randomUUID() },
    };
    const entries = [
      { namespace: amsgStateNamespace(charId), key: AMSG_FIRE_PACK_KEY, value: JSON.stringify(pack), updatedAt: stamp },
      { namespace: amsgStateNamespace(charId), key: AMSG_TOOL_PACK_KEY,
        value: JSON.stringify(buildToolPack({ id: charId, name: '角色' } as any)), updatedAt: stamp },
      { namespace: AMSG_GLOBAL_NAMESPACE, key: AMSG_TOOL_CONFIG_KEY,
        value: JSON.stringify(buildToolConfig(undefined)), updatedAt: stamp },
    ];
    const body = {
      statePayload: await (client as any)._encrypt(JSON.stringify({ entries, chatBlobKeys: [bigKey, smallKey] })),
      taskPayload: await (client as any)._encrypt(JSON.stringify(task)),
      credPayload: await (client as any)._encrypt(JSON.stringify({ credentials })),
    };
    const response = await handleInstantChat({
      request: new Request(`${baseUrl}/instant-chat`, { method: 'POST', headers, body: JSON.stringify(body) }),
      env, stateBackoffMs: [0],
      upstream: { fetch: (request: Request) => (worker as any).fetch(request, env, executionCtx) } as any,
      json: (status: number, data: unknown) => Response.json(data, { status }),
    });
    return { status: response.status, body: await response.json() as any };
  };

  const stateRows = () => db.prepare('SELECT namespace, key, updated_at FROM client_state ORDER BY namespace, key').all() as
    Array<{ namespace: string; key: string; updated_at: number }>;
  const taskCount = () => Number((db.prepare('SELECT COUNT(*) AS n FROM scheduled_messages').get() as { n: number }).n);
  /** 一张图在库里的全部行：根行 + 切片行。 */
  const blobRows = (key: string) => stateRows().filter(row =>
    (row.namespace === CHAT_BLOB_NAMESPACE && row.key === key)
    || (row.namespace === CHUNK_NAMESPACE && row.key.startsWith(`${key}${SEP}`)));
  const setBlobUpdatedAt = (key: string, updatedAt: number) => {
    db.prepare('UPDATE client_state SET updated_at = ? WHERE namespace = ? AND key = ?').run(updatedAt, CHAT_BLOB_NAMESPACE, key);
    db.prepare('UPDATE client_state SET updated_at = ? WHERE namespace = ? AND substr(key, 1, ?) = ?')
      .run(updatedAt, CHUNK_NAMESPACE, key.length + 1, `${key}${SEP}`);
  };

  // ① 云端一张图都没有：409 点名两张，库里什么都没写。
  const rowsBefore = stateRows();
  const tasksBefore = taskCount();
  const first = await send();
  expect(first.status, JSON.stringify(first.body)).toBe(409);
  expect(first.body.error.code).toBe('CHAT_BLOBS_MISSING');
  expect(first.body.error.details.missing).toEqual([bigKey, smallKey]);
  expect(taskCount()).toBe(tasksBefore);
  expect(stateRows()).toEqual(rowsBefore);

  // ② 补传（一张一个请求），再发一次就受理。
  for (const key of [bigKey, smallKey]) {
    const put: any = await client.putClientState([{ namespace: CHAT_BLOB_NAMESPACE, key, value: blobs.get(key)!, updatedAt: Date.now() }]);
    expect(put?.success, JSON.stringify(put?.error)).toBe(true);
  }
  expect(blobRows(bigKey).length).toBeGreaterThan(1);
  expect(blobRows(smallKey)).toHaveLength(1);
  const accepted = await send();
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(202);

  // ③ 到点真跑一遍（起跳器的 alarm）：模型收到的图与原图逐字节相等，请求体里没有令牌。
  const storage = new Map<string, unknown>([['uuid', accepted.body.uuid]]);
  const doState = { storage: {
    get: async (k: string) => storage.get(k), put: async (k: string, v: unknown) => { storage.set(k, v); },
    delete: async (k: string) => { storage.delete(k); }, deleteAll: async () => { storage.clear(); },
    getAlarm: async () => null, setAlarm: async () => {},
  } };
  await new InstantTickDO(doState as any, env).alarm();
  expect(llmBodies).toHaveLength(1);
  expect(llmBodies[0]).not.toContain('amsgblob:');
  const sentUser = JSON.parse(llmBodies[0]).messages.find((m: any) => Array.isArray(m.content));
  expect(JSON.stringify(sentUser)).toBe(JSON.stringify(userMessage));
  // 填回的图没被写回云端状态：除图片本身外，库里任何一行都不该大到装得下那张大图。
  const bigRows = db.prepare('SELECT namespace, key, length(value) AS n FROM client_state WHERE length(value) > 100000').all() as
    Array<{ namespace: string }>;
  expect(bigRows.every(row => row.namespace === CHAT_BLOB_NAMESPACE || row.namespace === CHUNK_NAMESPACE)).toBe(true);

  // ④ 续期：两天没动的图，这一轮受理时根行和全部切片行一起刷成同一个新时刻。
  const twoDaysAgo = Date.now() - 2 * DAY_MS;
  setBlobUpdatedAt(bigKey, twoDaysAgo);
  setBlobUpdatedAt(smallKey, twoDaysAgo);
  const renewStartedAt = Date.now();
  expect((await send()).status).toBe(202);
  for (const key of [bigKey, smallKey]) {
    const stamps = new Set(blobRows(key).map(row => row.updated_at));
    expect(stamps.size).toBe(1);
    expect([...stamps][0]).toBeGreaterThanOrEqual(renewStartedAt);
  }
  // 一小时前动过的不碰。
  const anHourAgo = Date.now() - 60 * 60 * 1000;
  setBlobUpdatedAt(smallKey, anHourAgo);
  expect((await send()).status).toBe(202);
  expect(blobRows(smallKey).map(row => row.updated_at)).toEqual([anHourAgo]);

  // ⑤ 清理删到一半（大图少了一片）：按缺图处理，只点名这一张。
  const slice = blobRows(bigKey).find(row => row.namespace === CHUNK_NAMESPACE)!;
  db.prepare('DELETE FROM client_state WHERE namespace = ? AND key = ?').run(slice.namespace, slice.key);
  const tasksBeforeBroken = taskCount();
  const broken = await send();
  expect(broken.status).toBe(409);
  expect(broken.body.error.details.missing).toEqual([bigKey]);
  expect(taskCount()).toBe(tasksBeforeBroken);
  db.close();
}, 30_000);
