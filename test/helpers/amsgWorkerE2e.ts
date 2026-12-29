/**
 * 端到端测试用的一台 Worker：真上游、真加密、真 SQLite，只有模型和推送服务是假的。
 * 用它的测试自己 vi.mock 掉 activeMsgStore（给出 workerUrl / userId / serverToken）和 keepAlive。
 */
import { vi } from 'vitest';
import { createRequire } from 'node:module';
import nodeCrypto from 'node:crypto';
import { ReiClient } from '@rei-standard/amsg-client';
import { createD1Adapter } from '@rei-standard/amsg-server/cloudflare';
import worker, { InstantTickDO } from '../../worker/amsg/src/index';

const require_ = createRequire(import.meta.url);
const { DatabaseSync } = require_('node:sqlite');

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

export interface AmsgWorkerE2e {
  db: any;
  /** 发往 Worker 的请求，`方法 路径`。 */
  requests: string[];
  /** 起跳器真跑一遍这条任务。 */
  fire: (uuid: string) => Promise<void>;
}

/** 起一台并登记推送订阅。`llm` 收请求体，返回模型回复的正文（可以拖着不返回）。 */
export const startAmsgWorker = async (
  config: { workerUrl: string; userId: string; serverToken: string }, llm: (body: string) => string | Promise<string>,
  runtime = { worker, InstantTickDO },
): Promise<AmsgWorkerE2e> => {
  const { d1, db } = createSqliteD1();
  await createD1Adapter(d1).initSchema();
  const vapid = require_('web-push').generateVAPIDKeys();
  const env: any = {
    AMSG_MASTER_KEY: 'e'.repeat(64), AMSG_SERVER_TOKEN: config.serverToken,
    VAPID_EMAIL: 'mailto:gen@example.com', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
    DB: d1, INSTANT_TICK: { idFromName: (name: string) => name, get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) },
  };
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const url = new URL(request.url);
    if (url.origin === config.workerUrl) {
      requests.push(`${request.method} ${url.pathname}`);
      return (runtime.worker as any).fetch(request, env, { waitUntil: () => {} });
    }
    if (url.hostname === 'llm.test') {
      const reply = llm(await request.text());
      const signal: AbortSignal | undefined = init?.signal ?? request.signal;
      const content = await Promise.race([reply, new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)))]);
      return Response.json({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] });
    }
    if (url.hostname === 'push.test') return new Response(null, { status: 201 });
    throw new Error(`Unexpected external request: ${request.url}`);
  });
  const headers = { 'X-Client-Token': config.serverToken, 'X-User-Id': config.userId, 'Content-Type': 'application/json' };
  const init = await fetch(`${config.workerUrl}/init-tenant`, { method: 'POST', headers });
  if (!init.ok) throw new Error(`init-tenant 失败：${init.status}`);
  // 上游建任务之前要求登记过推送订阅。
  const client = new ReiClient({ baseUrl: config.workerUrl, userId: config.userId, serverToken: config.serverToken });
  await client.init();
  const receiver = nodeCrypto.createECDH('prime256v1');
  receiver.generateKeys();
  await client.putPushSubscription({ endpoint: 'https://push.test/gen', keys: {
    p256dh: receiver.getPublicKey().toString('base64url'), auth: nodeCrypto.randomBytes(16).toString('base64url'),
  } });
  requests.length = 0;
  return {
    db, requests,
    fire: async (uuid) => {
      const storage = new Map<string, unknown>([['uuid', uuid]]);
      await new runtime.InstantTickDO({ storage: {
        get: async (k: string) => storage.get(k), put: async (k: string, v: unknown) => { storage.set(k, v); },
        delete: async (k: string) => { storage.delete(k); }, deleteAll: async () => { storage.clear(); },
        getAlarm: async () => null, setAlarm: async () => {},
      } } as any, env).alarm();
    },
  };
};
