/**
 * 上行去重与压缩的端到端回归：真前端打包、真上游、真加密、真 SQLite。
 *
 * 钉四件事：
 *   1. 省流量的写法（模板引用聊天内容、情绪评估提示词只留一份、很少变的状态只带哈希、信封压缩）
 *      不改变发给模型的任何一个字节，和旧写法跑出来的请求体逐字节相同；
 *   2. 云端说缺什么就补什么：哈希没命中补完整内容，图和状态两种 409 先后出现也各自补得上；
 *   3. 记着的特性位比 Worker 实际支持的新时，自己发的请求能退回不压缩，任务不会建两条；
 *   4. 一次请求查库的次数不超过免费套餐的上限，清空云端时在途的同步不会把内容补回去；分批失败时每批的原因都留得下来。
 */
import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import nodeCrypto from 'node:crypto';
import { ReiClient } from '@rei-standard/amsg-client';
import { gunzipSync } from 'node:zlib';
import { createD1Adapter, decryptFromStorage, deriveUserEncryptionKey } from '@rei-standard/amsg-server/cloudflare';
import worker, { InstantTickDO } from './index';
import { ActiveMsgClient, buildEmotionEvalPrompt, holdCloudWrites } from '../../../utils/activeMsgClient';
import { ActiveMsgStore } from '../../../utils/activeMsgStore';
import { AMSG_BUNDLE_VERSION } from '../../../utils/amsgBundleVersion';
import { amsgStateNamespace, unpackStateValue } from '../../../utils/amsgFirePack';
import { buildChatRequestPayload } from '../../../utils/chatRequestPayload';
import { loadCharacterContextMessages } from '../../../utils/chatContextRange';
import { DB } from '../../../utils/db';

const require_ = createRequire(import.meta.url);
const { DatabaseSync } = require_('node:sqlite');
const baseUrl = 'https://amsg-transfer.test';
const MASTER_KEY = 'e'.repeat(64);
const NOW = Date.parse('2026-12-20T09:00:00.000Z');

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const createSqliteD1 = () => {
  const db = new DatabaseSync(':memory:');
  /** 查了几次库。和 D1 同一个算法：一次 batch 算一次，不管里面几条语句。 */
  const queries = { count: 0 };
  const statement = (sql: string, params: unknown[] = []): any => ({
    sql,
    bind: (...values: unknown[]) => statement(sql, values.map((v) => (v === undefined ? null : v))),
    first: async () => { queries.count += 1; return db.prepare(sql).get(...params) ?? null; },
    all: async () => { queries.count += 1; return { results: db.prepare(sql).all(...params), success: true, meta: {} }; },
    run: async () => {
      queries.count += 1;
      const info = db.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
    },
  });
  const d1: any = {
    prepare: (sql: string) => statement(sql),
    batch: async (statements: any[]) => {
      const before = queries.count;
      const results = [];
      for (const item of statements) results.push(/^\s*(SELECT|WITH)\b/i.test(item.sql) ? await item.all() : await item.run());
      queries.count = before + 1;
      return results;
    },
  };
  return { d1, db, queries };
};

/** 一份固定的中文「随机」文本：不重复，压缩率接近真实内容，两次跑出来一样。 */
const textSource = () => {
  let seed = 7;
  return (length: number) => Array.from({ length }, () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return String.fromCharCode(0x4e00 + (seed % 3000));
  }).join('');
};

const makeScenario = async (charId: string) => {
  const text = textSource();
  const char = {
    id: charId, name: '小满', systemPrompt: `${text(400)}\n${text(300)}`, memoryPalaceEnabled: false,
    contextRangePolicyVersion: 1, contextRangeMode: 'manual', contextLimit: 30,
    scheduleStyle: 'lifestyle', emotionConfig: { enabled: true }, activeMsg2Config: { enabled: true, tasks: [] },
    memories: Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, date: '2026-11-02', summary: text(100), mood: '平静' })),
  } as any;
  await DB.saveCharacter(char);
  for (let i = 0; i < 30; i += 1) {
    await DB.saveMessage({
      charId, role: i % 3 === 0 ? 'user' : 'assistant', type: 'text', content: text(24), timestamp: NOW - (31 - i) * 90_000,
    } as any);
  }
  const user = { name: '小明', bio: text(60) } as any;
  // notionApiKey 只为把 tool_config 撑过「值得先发哈希」的体积；开关关着，不影响提示词。
  const realtime = { weatherEnabled: false, newsEnabled: false, notionEnabled: false, notionApiKey: text(2000) } as any;
  return { char, user, realtime };
};

interface SeenRequest { method: string; path: string; bytes: number; status: number; state?: any; task?: any; code?: string }

/** 起一套真上游，浏览器的 fetch 直接落到它上面；返回看得见的每个请求和发给模型的每个请求体。 */
const boot = async (options: { reportVersion?: string } = {}) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  const { d1, db, queries } = createSqliteD1();
  await createD1Adapter(d1).initSchema();
  const vapid = require_('web-push').generateVAPIDKeys();
  const env: any = {
    AMSG_MASTER_KEY: MASTER_KEY, AMSG_SERVER_TOKEN: 'transfer-token',
    VAPID_EMAIL: 'mailto:transfer@example.com', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey,
    DB: d1, INSTANT_TICK: { idFromName: (name: string) => name, get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) },
  };
  const userId = crypto.randomUUID();
  const userKey = await deriveUserEncryptionKey(userId, MASTER_KEY);
  const requests: SeenRequest[] = [];
  const modelBodies: Record<'main' | 'eval', string[]> = { main: [], eval: [] };
  /** 扮演旧 Worker：信封压过、或者包里用了旧版不认的去重写法，都按旧代码的错误码拒掉。 */
  const legacy = { on: false };
  const usesDedupe = async (state: any) => (state?.entries ?? []).some((entry: any) => entry.valueSha256)
    || !!(await packOf(state)).templateParts;
  /** 开着时 /capabilities 一直不回：第一条消息只能靠存下来的特性位。 */
  const capabilities = { held: false };

  const open = (envelope: any) => {
    const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', Buffer.from(userKey, 'hex'), Buffer.from(envelope.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(envelope.authTag, 'base64'));
    const plain = Buffer.concat([decipher.update(Buffer.from(envelope.encryptedData, 'base64')), decipher.final()]);
    const gzipped = plain[0] === 0x1f && plain[1] === 0x8b;
    return { gzipped, value: JSON.parse((gzipped ? gunzipSync(plain) : plain).toString('utf8')) };
  };

  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.url.startsWith('https://llm.test/')) {
      modelBodies.main.push(await request.text());
      return Response.json({ choices: [{ message: { role: 'assistant', content: '在呢，刚忙完' } }] });
    }
    if (request.url.startsWith('https://eval.test/')) {
      modelBodies.eval.push(await request.text());
      return Response.json({ choices: [{ message: { role: 'assistant', content: '{"changed":false}' } }] });
    }
    if (request.url.startsWith('https://push.test/')) return new Response(null, { status: 201 });
    if (!request.url.startsWith(baseUrl)) throw new Error(`Unexpected external request: ${request.url}`);

    const raw = Buffer.from(await request.clone().arrayBuffer());
    const seen: SeenRequest = { method: request.method, path: new URL(request.url).pathname, bytes: raw.length, status: 0 };
    requests.push(seen);
    if (raw.length > 0) {
      const body = JSON.parse((raw[0] === 0x1f ? gunzipSync(raw) : raw).toString('utf8'));
      const envelopes = body.statePayload ? [body.statePayload, body.taskPayload, body.credPayload].filter(Boolean) : body.iv ? [body] : [];
      const opened = envelopes.map(open);
      if (body.statePayload) { seen.state = opened[0].value; seen.task = opened[1].value; } else seen.state = opened[0]?.value;
      if (legacy.on && (opened.some((item) => item.gzipped) || (body.statePayload && await usesDedupe(seen.state)))) {
        seen.status = 400;
        return Response.json({ success: false, error: body.statePayload
          ? { code: 'INVALID_INSTANT_INPUT', message: 'Unexpected token' }
          : { code: 'INVALID_PAYLOAD_FORMAT', message: '解密后的数据不是有效 JSON' } }, { status: 400 });
      }
    }
    if (seen.path === '/capabilities' && capabilities.held) return new Promise<Response>(() => {});
    let response: Response = await (worker as any).fetch(request, env, { waitUntil: () => {} });
    const reportVersion = legacy.on ? '2026-12-16' : options.reportVersion;
    if (seen.path === '/config-check' && reportVersion) {
      const body = await response.json() as any;
      response = Response.json({ ...body, data: { ...body.data, workerVersion: reportVersion } });
    }
    seen.status = response.status;
    if (!response.ok) seen.code = (await response.clone().json() as any)?.error?.code;
    return response;
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});

  ActiveMsgClient.resetSessionCache();
  await ActiveMsgStore.saveGlobalConfig({
    workerUrl: baseUrl, userId, serverToken: 'transfer-token', enabled: true,
    workerFeatures: undefined, workerBundleVersion: undefined, anthropicMessagesWorkerUrl: undefined,
  });
  const headers = { 'X-Client-Token': 'transfer-token', 'X-User-Id': userId };
  expect((await fetch(`${baseUrl}/init-tenant`, { method: 'POST', headers })).ok).toBe(true);
  const raw = new ReiClient({ baseUrl, userId, serverToken: 'transfer-token', serverFeatures: [] });
  await raw.init();
  const receiver = nodeCrypto.createECDH('prime256v1');
  receiver.generateKeys();
  await raw.putPushSubscription({
    endpoint: 'https://push.test/transfer',
    keys: { p256dh: receiver.getPublicKey().toString('base64url'), auth: nodeCrypto.randomBytes(16).toString('base64url') },
  });
  // 握手，并等那两次顺带的探测落进全局配置：之后的每一轮才知道对面是什么版本。
  await ActiveMsgClient.listAllTasks();
  await vi.waitFor(async () => {
    const config = await ActiveMsgStore.getGlobalConfig();
    expect(config.workerFeatures?.features.length).toBeGreaterThan(0);
    expect(config.workerBundleVersion).toBeTruthy();
  });

  const fireInstant = async (uuid: string) => {
    const storage = new Map<string, unknown>([['uuid', uuid]]);
    await new InstantTickDO({ storage: {
      get: async (k: string) => storage.get(k), put: async (k: string, v: unknown) => { storage.set(k, v); },
      delete: async (k: string) => { storage.delete(k); }, deleteAll: async () => { storage.clear(); },
      getAlarm: async () => null, setAlarm: async () => {},
    } } as any, env).alarm();
  };
  /** 库里的一条状态（解密、合并切片由真上游的 GET 负责）。 */
  const readState = async (namespace: string, key: string) => ActiveMsgClient.readClientStateValue(namespace, key);
  const storedInput = async () => {
    const row = db.prepare("SELECT key FROM client_state WHERE namespace = 'amsg:instant-input' ORDER BY updated_at DESC").get() as { key: string };
    const envelope = JSON.parse((await readState('amsg:instant-input', row.key))!);
    return JSON.parse(await unpackStateValue(envelope.packedFirePack));
  };
  const taskCount = () => Number((db.prepare('SELECT COUNT(*) AS n FROM scheduled_messages').get() as { n: number }).n);
  return { db, queries, env, raw, requests, modelBodies, legacy, capabilities, fireInstant, readState, storedInput, taskCount };
};

type Scenario = Awaited<ReturnType<typeof makeScenario>>;
const sendTurn = async (
  scenario: Scenario,
  extra: { image?: string; emotionTask?: string } = {},
) => {
  const { char, user, realtime } = scenario;
  const chat = await buildChatRequestPayload({
    scene: 'chat.private', char, userProfile: user, groups: [], emojis: [], categories: [],
    historyMsgs: await loadCharacterContextMessages(char), contextLimit: 30, timelyByWorker: true,
    realtimeConfig: realtime, recallEntryPoint: 'chat_app',
  } as any);
  const chatMessages: Array<{ role: string; content: unknown }> = [...chat.fullMessages as any];
  if (extra.image) {
    chatMessages.push({ role: 'user', content: [{ type: 'text', text: '看这张' }, { type: 'image_url', image_url: { url: extra.image } }] });
  }
  return ActiveMsgClient.sendInstantChat({
    char, chatMessages, userProfile: user, groups: [], realtimeConfig: realtime,
    api: { baseUrl: 'https://llm.test/v1', apiKey: 'sk-main', model: 'main-model' },
    emotionEval: {
      prompt: buildEmotionEvalPrompt(char, user, '', [], false, extra.emotionTask),
      api: { baseUrl: 'https://eval.test/v1', apiKey: 'sk-eval', model: 'eval-model' },
    },
  });
};

const instantPosts = (requests: SeenRequest[]) => requests.filter((r) => r.path === '/instant-chat');
const entryOf = (state: any, key: string) => state.entries.find((entry: any) => entry.key === key);
const packOf = async (state: any) => JSON.parse(await unpackStateValue(entryOf(state, 'fire_pack').value));

/** 一轮即时对话加一条随后到点的定时消息，收集发给模型的全部请求体。 */
const runBothFires = async (reportVersion: string, scenario: Scenario) => {
  const world = await boot({ reportVersion });
  const charId = scenario.char.id;
  const { uuid } = await sendTurn(scenario);
  const posts = instantPosts(world.requests);
  const stored = await world.storedInput();
  await world.fireInstant(uuid);

  // 定时消息读的是即时 fire 发布到共享 fire_pack 的那份模板。
  const response: any = await world.raw.scheduleMessage({
    contactName: '小满', messageType: 'auto', messageSubtype: 'chat', recurrenceType: 'none', tzId: 'Asia/Shanghai',
    firstSendTime: new Date(NOW + 5 * 60_000).toISOString(), messages: [{ role: 'user', content: 'placeholder' }],
    credRefs: { chat: `char:${charId}/instant`, emotion: `char:${charId}/emotion` },
    metadata: {
      charId, charName: '小满', source: 'active_msg_2', amsgMode: 'auto', amsgClientTaskId: 'scheduled-1',
      amsgExpirePolicy: 'force', amsgTaskInstruction: '问问对方今天过得怎么样。',
    },
  });
  expect(response.success, JSON.stringify(response.error)).toBe(true);
  vi.setSystemTime(NOW + 6 * 60_000);
  await (worker as any).scheduled({ scheduledTime: Date.now(), cron: '* * * * *' }, world.env);
  world.db.close();
  return { posts, stored, modelBodies: world.modelBodies };
};

it('省流量的写法不改变发给模型的任何一个字节：即时回复、定时消息、两次情绪评估', async () => {
  const scenario = await makeScenario('char-transfer-a');
  // 门槛不够的那台：三种写法一样都不用。
  const before = await runBothFires('2026-12-16', scenario);
  expect(before.posts.map((p) => p.status)).toEqual([202]);
  const legacyPack = await packOf(before.posts[0].state);
  expect(legacyPack.template).toContain('【重要规则】');
  expect(legacyPack.templateParts).toBeUndefined();
  expect(before.posts[0].task.metadata.amsgEmotionEval.prompt).toContain('__EMOTION_EVAL_HISTORY__');
  expect(before.posts[0].state.entries.every((entry: any) => typeof entry.value === 'string')).toBe(true);

  const after = await runBothFires(AMSG_BUNDLE_VERSION, scenario);
  const last = after.posts.at(-1)!;
  expect(last.status).toBe(202);
  // 真的用上了省流量的写法，而不是悄悄走了老路。
  const compactPack = await packOf(last.state);
  expect(compactPack.template).toBeUndefined();
  expect(compactPack.templateParts.some(Array.isArray)).toBe(true);
  expect(after.stored.templateParts).toEqual(compactPack.templateParts);
  expect(last.task.metadata.amsgEmotionEval).toEqual({ prompt: '', promptInFirePack: true });
  expect(last.bytes).toBeLessThan(before.posts[0].bytes * 0.7);

  expect(before.modelBodies.main).toHaveLength(2);
  expect(before.modelBodies.eval).toHaveLength(2);
  expect(JSON.parse(before.modelBodies.main[1]).messages[0].content).toContain('问问对方今天过得怎么样。');
  // 同一个角色、时刻冻结，两次跑出来的请求体除了怎么传上去的以外没有任何区别。
  expect(after.modelBodies).toEqual(before.modelBodies);
}, 60_000);

it('附加了任务文本的情绪评估照旧自带提示词，评估用的就是它', async () => {
  const world = await boot();
  const scenario = await makeScenario('char-transfer-secret');
  const { uuid } = await sendTurn(scenario, { emotionTask: '【附加任务】顺便留意一件小事' });
  const spec = instantPosts(world.requests).at(-1)!.task.metadata.amsgEmotionEval;
  expect(spec.promptInFirePack).toBeUndefined();
  expect(spec.prompt).toContain('【附加任务】');
  await world.fireInstant(uuid);
  expect(world.modelBodies.eval[0]).toContain('【附加任务】');
  world.db.close();
}, 60_000);

it('很少变的状态只带哈希：首轮补发一次，之后命中，内容变了再补一次；图和状态两种 409 同一轮各补一次', async () => {
  const world = await boot();
  const scenario = await makeScenario('char-transfer-hash');
  const namespace = amsgStateNamespace(scenario.char.id);

  // 首轮：云端什么都没有。图先被点名，补完再轮到状态，两次都补上，只建一条任务。
  const image = `data:image/png;base64,${nodeCrypto.randomBytes(30_000).toString('base64')}`;
  const first = await sendTurn(scenario, { image });
  let posts = instantPosts(world.requests);
  expect(posts.map((p) => p.code ?? p.status)).toEqual(['CHAT_BLOBS_MISSING', 'STATE_VALUES_REQUIRED', 202]);
  expect(entryOf(posts[0].state, 'tool_pack')).toMatchObject({ valueSha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  expect(entryOf(posts[0].state, 'tool_pack').value).toBeUndefined();
  expect(entryOf(posts[2].state, 'tool_pack').value).toMatch(/^gz1:/);
  expect(entryOf(posts[2].state, 'tool_config').value).toContain('"notionApiKey"');
  // fire_pack 每轮都变、limits 很小，都不发哈希。
  expect(entryOf(posts[0].state, 'fire_pack').valueSha256).toBeUndefined();
  expect(entryOf(posts[0].state, 'limits').valueSha256).toBeUndefined();
  expect(world.taskCount()).toBe(1);
  await world.fireInstant(first.uuid);
  expect(JSON.parse(world.modelBodies.main[0]).messages.some((m: any) =>
    Array.isArray(m.content) && m.content[1].image_url.url === image)).toBe(true);

  // 次轮：内容没变，一趟就成，完整内容一个字节都不上行，时间戳照样推进。
  const stamp = () => Number((world.db.prepare('SELECT updated_at AS n FROM client_state WHERE namespace = ? AND key = ?')
    .get(namespace, 'tool_pack') as { n: number }).n);
  const before = { pack: await world.readState(namespace, 'tool_pack'), stamp: stamp() };
  world.requests.length = 0;
  vi.setSystemTime(NOW + 60_000);
  await sendTurn(scenario);
  posts = instantPosts(world.requests);
  expect(posts.map((p) => p.status)).toEqual([202]);
  expect(entryOf(posts[0].state, 'tool_pack').value).toBeUndefined();
  expect(await world.readState(namespace, 'tool_pack')).toBe(before.pack);
  expect(stamp()).toBeGreaterThan(before.stamp);

  // 内容变了：只点名变的那一份。
  scenario.char.memories[0].summary = '改过的总结';
  world.requests.length = 0;
  await sendTurn(scenario);
  posts = instantPosts(world.requests);
  expect(posts.map((p) => p.code ?? p.status)).toEqual(['STATE_VALUES_REQUIRED', 202]);
  expect(entryOf(posts[1].state, 'tool_pack').value).toMatch(/^gz1:/);
  expect(entryOf(posts[1].state, 'tool_config').value).toBeUndefined();
  expect(await unpackStateValue((await world.readState(namespace, 'tool_pack'))!)).toContain('改过的总结');

  // 聊天之外的普通同步走同一套：命中一趟，没命中补发一趟，上层看到的都是写成功。
  const sync = () => ActiveMsgClient.syncCharFirePacks([{
    char: scenario.char, config: scenario.char.activeMsg2Config, userProfile: scenario.user, groups: [], realtimeConfig: scenario.realtime,
  }]);
  const puts = () => world.requests.filter((r) => r.method === 'PUT' && r.path === '/client-state');
  world.requests.length = 0;
  await sync();
  expect(puts()).toHaveLength(1);
  expect(entryOf(puts()[0].state, 'tool_pack').value).toBeUndefined();
  expect(entryOf(puts()[0].state, 'fire_pack').value).toMatch(/^gz1:/);
  scenario.char.memories[0].summary = '又改了一次';
  world.requests.length = 0;
  await sync();
  // 第二趟整批再发一次，只有 tool_pack 换成完整内容；第一趟刚写进去的 fire_pack 只带哈希。
  expect(puts().map((p) => p.state.entries.map((entry: any) => [entry.key, entry.value !== undefined]))).toEqual([
    [['limits', true], ['fire_pack', true], ['tool_pack', false]],
    [['limits', true], ['fire_pack', false], ['tool_pack', true]],
  ]);
  expect(await unpackStateValue((await world.readState(namespace, 'tool_pack'))!)).toContain('又改了一次');
  world.db.close();
}, 60_000);

it('冷启动只问一次 /capabilities，存下来的特性位让下次会话的第一条就能压缩', async () => {
  const world = await boot();
  expect(world.requests.filter((r) => r.path === '/capabilities')).toHaveLength(1);
  const scenario = await makeScenario('char-transfer-cold');

  // 换一次会话：内存里的连接没了，只剩全局配置。探测还没回来，第一条已经是压过的信封。
  ActiveMsgClient.resetSessionCache();
  world.capabilities.held = true;
  world.legacy.on = true; // 借它认出压缩过的信封：压了才会被拒
  world.requests.length = 0;
  await sendTurn(scenario);
  expect(instantPosts(world.requests)[0].status).toBe(400);
  expect(world.requests.filter((r) => r.path === '/capabilities')).toHaveLength(1);

  // 换了 Worker 地址，记给旧地址的那份不算数。
  await vi.waitFor(async () => expect((await ActiveMsgStore.getGlobalConfig()).workerBundleVersion).toBe('2026-12-16'));
  await ActiveMsgStore.saveGlobalConfig({ workerFeatures: { url: 'https://old-worker.test', features: ['envelope-gzip', 'gzip-request-body'] } });
  ActiveMsgClient.resetSessionCache();
  world.requests.length = 0;
  await sendTurn(scenario);
  expect(instantPosts(world.requests).map((p) => p.status)).not.toContain(400);
  world.db.close();
}, 60_000);

it('Worker 退回不认压缩信封的旧版：自己发的请求不压缩重发一次就成，任务只有一条，过期的特性位作废', async () => {
  const world = await boot();
  const scenario = await makeScenario('char-transfer-rollback');
  world.legacy.on = true;

  await sendTurn(scenario);
  expect(instantPosts(world.requests).filter((p) => p.status === 400)).toHaveLength(1);
  expect(world.taskCount()).toBe(1);
  expect((await ActiveMsgStore.getGlobalConfig()).workerFeatures).toBeUndefined();
  // 重发的那一份整个换回了旧写法：模板和评估提示词都是完整的。
  const resent = instantPosts(world.requests).at(-1)!;
  expect((await packOf(resent.state)).template).toContain('【重要规则】');
  expect(resent.task.metadata.amsgEmotionEval.prompt).toContain('__EMOTION_EVAL_HISTORY__');

  // 之后这条连接不再压、也不再用去重的写法，一次就过。
  await vi.waitFor(async () => expect((await ActiveMsgStore.getGlobalConfig()).workerBundleVersion).toBe('2026-12-16'));
  world.requests.length = 0;
  await sendTurn(scenario);
  expect(instantPosts(world.requests).some((p) => p.status === 400)).toBe(false);
  world.db.close();
}, 60_000);

it('表里缺内容哈希列、又没有 cron 来补：第一次没命中时就地补列，之后照常命中', async () => {
  const world = await boot();
  // 连接那一步会建好全表，所以连上之后再退回旧表结构。
  world.db.exec('ALTER TABLE client_state DROP COLUMN value_hash');
  const scenario = await makeScenario('char-transfer-no-cron');
  const statuses = async () => {
    world.requests.length = 0;
    await sendTurn(scenario);
    return instantPosts(world.requests).map((p) => p.status);
  };
  expect(await statuses()).toEqual([409, 202]);
  expect(await statuses()).toEqual([202]);
  world.db.close();
}, 60_000);

const syncAll = (scenarios: Scenario[]) => ActiveMsgClient.syncCharFirePacks(scenarios.map(({ char, user, realtime }) => ({
  char, config: char.activeMsg2Config, userProfile: user, groups: [], realtimeConfig: realtime,
})));
const statePuts = (requests: SeenRequest[]) => requests.filter((r) => r.method === 'PUT' && r.path === '/client-state');

it('角色多、要补发、要删很多行、凭据多时，每个请求查库都不超过免费套餐的 50 次', async () => {
  const world = await boot();
  const scenarios: Scenario[] = [];
  for (let i = 0; i < 9; i += 1) scenarios.push(await makeScenario(`char-transfer-many-${i}`));
  await syncAll(scenarios);
  for (const { char } of scenarios) char.memories[0].summary = '改过的总结';

  // 批与批同时发，查询会混在一起数不清；排成一个接一个，逐个请求记数。
  const direct = globalThis.fetch;
  const perRequest: number[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  vi.stubGlobal('fetch', (input: any, init?: any) => {
    const run = tail.then(async () => {
      world.queries.count = 0;
      const response = await direct(input, init);
      perRequest.push(world.queries.count);
      return response;
    });
    tail = run.catch(() => {});
    return run;
  });
  world.requests.length = 0;
  await syncAll(scenarios);
  expect(statePuts(world.requests).length).toBeGreaterThan(1);
  for (const { char } of scenarios) {
    expect(await unpackStateValue((await world.readState(amsgStateNamespace(char.id), 'tool_pack'))!)).toContain('改过的总结');
  }

  const charId = scenarios[0].char.id;
  for (let i = 0; i < 30; i += 1) await ActiveMsgClient.writeClientStateValue(amsgStateNamespace(charId), `reasoning:${i}`, '想法');
  expect((await ActiveMsgClient.clearCharClientState(charId)).length).toBeGreaterThanOrEqual(30);
  expect(world.db.prepare('SELECT COUNT(*) AS n FROM client_state WHERE namespace = ?').get(amsgStateNamespace(charId))).toEqual({ n: 0 });

  // 9 个角色各 3 条凭据。
  const credRows = scenarios.flatMap(({ char }) => ['chat', 'emotion', 'memory'].map((slot) => ({
    credId: `char:${char.id}/${slot}`, value: { apiUrl: 'https://llm.test/v1', apiKey: 'sk-main', primaryModel: 'main-model' },
  })));
  expect(await ActiveMsgClient.putLlmCredentials(credRows, { force: true })).toBe(27);
  expect(world.db.prepare('SELECT COUNT(*) AS n FROM llm_credentials').get()).toEqual({ n: 27 });

  expect(Math.max(...perRequest)).toBeGreaterThan(20); // 真的数到了
  expect(Math.max(...perRequest)).toBeLessThanOrEqual(50);
  world.db.close();
}, 60_000);

it('首发和补发之间点了清空：等补发写完再清，清完云端没有角色上下文', async () => {
  const world = await boot();
  const scenario = await makeScenario('char-transfer-wipe');
  const direct = globalThis.fetch;
  let clearing: Promise<unknown> | undefined;
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const response = await direct(input, init);
    // 云端还没有 tool_pack，首发必然要补发：趁它的回执还没交回去时清空。
    if (!clearing && statePuts(world.requests).length === 1) {
      clearing = ActiveMsgClient.clearClientState(undefined, { restoreToolConfig: false });
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return response;
  });
  world.requests.length = 0;
  await syncAll([scenario]);
  await clearing;

  expect(world.requests.filter((r) => r.path === '/client-state' && r.method !== 'GET').map((r) => r.method)).toEqual(['PUT', 'PUT', 'DELETE']);
  expect(world.db.prepare('SELECT COUNT(*) AS n FROM client_state').get()).toEqual({ n: 0 });
  // 清完就恢复，下一次聊天照常同步。
  await syncAll([scenario]);
  expect(await world.readState(amsgStateNamespace(scenario.char.id), 'fire_pack')).toMatch(/^gz1:/);
  world.db.close();
}, 60_000);

it('凭据分批登记到一半点了清空：后面的批次不再发，清完云端没有凭据', async () => {
  const world = await boot();
  const rows = Array.from({ length: 27 }, (_, i) => ({
    credId: `char:char-wipe-${i}/chat`, value: { apiUrl: 'https://llm.test/v1', apiKey: 'sk-main', primaryModel: 'main-model' },
  }));
  const credRequests = () => world.requests.filter((r) => r.path === '/llm-credentials').map((r) => r.method);
  const storedCount = () => (world.db.prepare('SELECT COUNT(*) AS n FROM llm_credentials').get() as { n: number }).n;
  const direct = globalThis.fetch;
  let clearing: Promise<unknown> | undefined;
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const response = await direct(input, init);
    // 第一批的回执还没交回去时清空。
    if (!clearing && credRequests().length === 1) {
      clearing = ActiveMsgClient.deleteLlmCredentials({ all: true });
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return response;
  });
  world.requests.length = 0;
  await expect(ActiveMsgClient.putLlmCredentials(rows, { force: true })).rejects.toThrow('正在清空云端数据');
  await clearing;
  expect(credRequests()).toEqual(['PUT', 'DELETE']);
  expect(storedCount()).toBe(0);

  // 「重置全部数据」整段暂停：凭据同样写不上去，恢复后照常。
  const release = holdCloudWrites();
  await expect(ActiveMsgClient.putLlmCredentials(rows, { force: true })).rejects.toThrow('正在清空云端数据');
  expect(storedCount()).toBe(0);
  release();
  await ActiveMsgClient.putLlmCredentials(rows, { force: true });
  expect(storedCount()).toBe(27);
  world.db.close();
}, 60_000);

it('几批同时失败：等各批都有结果再报错，每批的原因都进日志', async () => {
  const world = await boot();
  const scenarios: Scenario[] = [];
  for (let i = 0; i < 9; i += 1) scenarios.push(await makeScenario(`char-transfer-fail-${i}`));
  const direct = globalThis.fetch;
  let failed = 0;
  vi.stubGlobal('fetch', async (input: any, init?: any) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method !== 'PUT' || !request.url.endsWith('/client-state')) return direct(request);
    failed += 1;
    throw new Error(`断网 ${failed}`);
  });
  vi.mocked(console.warn).mockClear();
  await expect(syncAll(scenarios)).rejects.toThrow(/断网/);
  expect(failed).toBe(3);
  const logged = vi.mocked(console.warn).mock.calls.filter(([head]) => String(head).includes('批上传失败'));
  expect(logged.map(([, , reason]) => (reason as Error).message).sort()).toEqual(['断网 1', '断网 2', '断网 3']);
  world.db.close();
}, 60_000);
