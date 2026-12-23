// utils/cloudGen/submitImages.test.ts
// 代跑带图片的回归守卫：提交口走真的 activeMsgClient，只在网络出口和加密处造假。
// 大图外置、任务里只留引用；交之前先问云端缺哪些、只补缺的；备不齐或放不下就在本机生成。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  config: {
    userId: '3f2b1c8a-9d4e-4a1b-8c2d-000000000042', workerUrl: 'https://amsg.example.workers.dev',
    serverToken: '', llmCredentialsSupported: true,
  } as Record<string, unknown>,
  /** 加密换成明文搬运，测里才读得到信封里装了什么。 */
  rei: {
    init: vi.fn(), putClientState: vi.fn(), putLlmCredentials: vi.fn(), getCapabilities: vi.fn(), encryptPayload: vi.fn(),
    getKnownServerFeatures: (): string[] | null => null, setServerFeatures: () => {},
    syncClientState(entries: any): any { return this.putClientState(entries); },
  },
  recordCloudApiCall: vi.fn(),
  trackEvent: vi.fn(),
}));
vi.mock('@rei-standard/amsg-client', () => ({ ReiClient: vi.fn(() => h.rei) }));
vi.mock('../keepAlive', () => ({ KeepAlive: { init: vi.fn(async () => {}), reregister: vi.fn(async () => {}) } }));
vi.mock('../activeMsgStore', () => ({
  ActiveMsgStore: {
    ensureUserId: async () => h.config.userId, getGlobalConfig: async () => ({ ...h.config }), saveGlobalConfig: vi.fn(async () => {}),
  },
}));
vi.mock('../amsg2ToolBridge', () => ({ isAmsg2GlobalReady: async () => true }));
vi.mock('../apiCallLog', async (importOriginal) => ({
  ...await importOriginal<typeof import('../apiCallLog')>(),
  recordCloudApiCall: h.recordCloudApiCall, settleCloudApiCall: vi.fn(),
}));
vi.mock('../analytics', () => ({ trackEvent: h.trackEvent }));

import { gunzipSync } from 'node:zlib';
import { forgetBackgroundJobProbe } from '../activeMsgClient';
import { forgetAllCredIds } from '../amsgLlmCredentials';
import { CHAT_ASSEMBLED_BUDGET_BYTES, CHAT_BLOB_NAMESPACE, CHAT_BLOB_PART_BYTES, CHAT_BLOB_TOUCH_OLDER_THAN_MS } from '../amsgChatBlobs';
import { unpackStateValue } from '../amsgFirePack';
import { CLOUD_GEN_NAMESPACE, CLOUD_GEN_PURPOSES, parseCloudGenJobInput } from '../amsgCloudGenJob';
import { getCloudGenJob, putCloudGenJob } from './registry';
import { trySubmitCloudGeneration } from './submit';

const MB = 1024 * 1024;
const image = (fill: string, bytes = 20_000) => ({ type: 'image_url', image_url: { url: `data:image/png;base64,${fill.repeat(bytes)}` } });
const imageMessage = (...images: unknown[]) => ({ role: 'user', content: [{ type: 'text', text: '看图' }, ...images] });

type Reply = { status: number; body?: unknown; html?: string };
let presenceReply: (keys: string[]) => Reply;
let uploadReply: () => Reply;
let requests: string[];
let presenceQueries: any[];
let uploads: Array<{ namespace: string; key: string; value: string }>;
let warn: ReturnType<typeof vi.spyOn>;

const present = (missing: string[]): Reply => ({ status: 200, body: { success: true, data: { present: [], missing } } });

const submit = (messages: Array<{ role: string; content: unknown }>, signal?: AbortSignal) => trySubmitCloudGeneration({
  purpose: 'date', char: { id: 'c1', name: '小满' }, messages, params: { max_tokens: 8000 },
  api: { baseUrl: 'https://api.example/v1', apiKey: 'sk-test', model: 'm' },
  context: {}, apiMeta: { appName: '见面', charId: 'c1', purpose: '见面对话' },
  signal,
});
/** 交上去的任务输入。 */
const jobInput = async () => {
  const entry = h.rei.putClientState.mock.calls.flatMap(([entries]) => entries).find((e: any) => e.namespace === CLOUD_GEN_NAMESPACE);
  const json = await unpackStateValue(entry.value);
  return { json, job: parseCloudGenJobInput(json)! };
};

beforeEach(() => {
  localStorage.clear();
  forgetAllCredIds();
  forgetBackgroundJobProbe();
  requests = []; presenceQueries = []; uploads = [];
  presenceReply = () => present([]);
  uploadReply = () => ({ status: 200, body: { success: true, data: { upserted: 1, skipped: 0 } } });
  h.rei.init.mockReset().mockResolvedValue(undefined);
  h.rei.putClientState.mockReset().mockResolvedValue({ success: true });
  h.rei.putLlmCredentials.mockReset().mockResolvedValue({ success: true, data: { upserted: 1 } });
  h.rei.getCapabilities.mockReset().mockResolvedValue({ serverVersion: '4.1.0', features: [] });
  h.rei.encryptPayload.mockReset().mockImplementation(async (payload: unknown) => ({ iv: 'iv', authTag: 'tag', encryptedData: JSON.stringify(payload) }));
  h.recordCloudApiCall.mockClear();
  h.trackEvent.mockClear();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    requests.push(`${init.method} ${path}`);
    const payload = () => {
      const raw = typeof init.body === 'string' ? init.body : gunzipSync(Buffer.from(init.body as ArrayBuffer)).toString('utf8');
      return JSON.parse(JSON.parse(raw).encryptedData);
    };
    let reply: Reply = { status: 404, body: { success: false } };
    if (path === '/config-check') {
      reply = { status: 200, body: { success: true, data: { backgroundJobs: true, instantBackground: true, cloudGen: true, cloudGenPurposes: CLOUD_GEN_PURPOSES } } };
    } else if (path === '/client-state/presence') {
      const query = payload();
      presenceQueries.push(query);
      reply = presenceReply(query.keys);
    } else if (path === '/client-state' && init.method === 'PUT') {
      uploads.push(payload().entries[0]);
      reply = uploadReply();
    } else if (path === '/schedule-message') {
      reply = { status: 202, body: { success: true, data: { uuid: 'u1', dispatch: 'kicked' } } };
    }
    return new Response(reply.html ?? JSON.stringify(reply.body), {
      status: reply.status, headers: { 'content-type': reply.html ? 'text/html' : 'application/json' },
    });
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('带图片的代跑', () => {
  it('任务输入只带引用；云端都在就一段不传，顺手续期', async () => {
    expect((await submit([imageMessage(image('A'), image('B')), imageMessage(image('A'))])).route).toBe('cloud');
    const { json, job } = await jobInput();
    expect(json).not.toContain('AAAA');
    expect(json).not.toContain('BBBB');
    const urls = job.messages.flatMap((m) => (m.content as any[]).slice(1).map((p) => p.image_url.url));
    expect(urls).toHaveLength(3);
    expect(urls[2]).toBe(urls[0]);
    for (const url of urls) expect(url).toMatch(/^amsgblob:[0-9a-f]{64}$/);
    expect(presenceQueries).toEqual([{
      namespace: CHAT_BLOB_NAMESPACE, touchOlderThanMs: CHAT_BLOB_TOUCH_OLDER_THAN_MS,
      keys: [urls[0], urls[1]].map((url) => url.slice('amsgblob:'.length)),
    }]);
    expect(uploads).toEqual([]);
  });

  it('只补传云端缺的那张，补完才交任务', async () => {
    presenceReply = (keys) => present([keys[1]]);
    expect((await submit([imageMessage(image('A'), image('B'))])).route).toBe('cloud');
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ namespace: CHAT_BLOB_NAMESPACE, key: presenceQueries[0].keys[1], value: image('B').image_url.url });
    expect(requests.filter((r) => /client-state|schedule/.test(r))).toEqual([
      'POST /client-state/presence', 'PUT /client-state', 'POST /schedule-message',
    ]);
  });

  it('补传期间同一角色同一功能的另一件先登记了：传完返回 busy，不顶掉它', async () => {
    presenceReply = (keys) => present(keys);
    uploadReply = () => {
      putCloudGenJob({
        jobId: 'other', purpose: 'date', charId: 'c1', charName: '小满', uuid: 'u-other',
        submittedAt: Date.now(), snapshotAt: Date.now(), status: 'running', notify: false, context: null,
      });
      return { status: 200, body: { success: true, data: { upserted: 1 } } };
    };
    expect(await submit([imageMessage(image('A'))])).toEqual({ route: 'busy', jobId: 'other' });
    expect(getCloudGenJob('c1', 'date')?.jobId).toBe('other');
    expect(requests).not.toContain('POST /schedule-message');
  });

  it('调用记录不带图片本体', async () => {
    const messages = [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'blobref:gone' } }] }, imageMessage(image('A'))];
    await submit(messages);
    expect(h.recordCloudApiCall.mock.calls[0][0].messages).toBe(messages);
  });

  it('外链图片原样交，不问图片池', async () => {
    const messages = [imageMessage({ type: 'image_url', image_url: { url: 'https://img.example/a.png' } })];
    expect((await submit(messages)).route).toBe('cloud');
    expect((await jobInput()).job.messages).toEqual(messages);
    expect(presenceQueries).toEqual([]);
  });

  it('纯文本请求不查图片池，请求一个不多', async () => {
    const messages = [{ role: 'system', content: '设定' }, { role: 'user', content: '在吗' }];
    expect((await submit(messages)).route).toBe('cloud');
    expect((await jobInput()).job.messages).toEqual(messages);
    // 不算首次握手顺带的后台探测，这一轮只有能力探测和建任务两个请求。
    expect(requests.filter((r) => r !== 'GET /config-check')).toEqual(['POST /schedule-message']);
  });

  it.each([
    ['补传到一半', (keys: string[]) => present(keys), 1],
    ['图都在云端、刚问完', () => present([]), 0],
  ])('%s时停止：剩下的不传、不登记、不交任务，抛出中断', async (_name, reply, uploaded) => {
    const controller = new AbortController();
    presenceReply = (keys) => { if (uploaded === 0) controller.abort(); return reply(keys); };
    uploadReply = () => { controller.abort(); return { status: 200, body: { success: true, data: { upserted: 1 } } }; };
    await expect(submit([imageMessage(image('A'), image('B'))], controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(uploads).toHaveLength(uploaded);
    expect(getCloudGenJob('c1', 'date')).toBeNull();
    expect(requests).not.toContain('POST /schedule-message');
  });
});

describe('备不齐或放不下 → 本机生成', () => {
  const warned = () => warn.mock.calls.map((args: unknown[]) => args.map(String).join(' ')).join('\n');
  const expectLocal = async (messages: Array<{ role: string; content: unknown }>, reason: string) => {
    expect(await submit(messages)).toEqual({ route: 'local', reason });
    expect(requests).not.toContain('POST /schedule-message');
    expect(getCloudGenJob('c1', 'date')).toBeNull();
    expect(h.recordCloudApiCall).not.toHaveBeenCalled();
  };

  it('查缺失败：留下是哪一步、多少段、多大和原始错误', async () => {
    presenceReply = () => ({ status: 500, body: { success: false, error: { code: 'BOOM', message: 'D1 坏了' } } });
    await expectLocal([imageMessage(image('A'))], 'submit-failed');
    expect(warned()).toMatch(/共 1 段、约 0\.0 MB.*云端生成查询图片.*D1 坏了/);
    expect(uploads).toEqual([]);
  });

  it('补传遇到 503 不等待，直接转本机并留日志', async () => {
    presenceReply = (keys) => present(keys);
    uploadReply = () => ({ status: 503, html: '<!DOCTYPE html><title>1102</title>' });
    await expectLocal([imageMessage(image('A'), image('B'))], 'submit-failed');
    expect(uploads).toHaveLength(1);
    expect(warned()).toMatch(/共 2 段.*云端生成发送失败：云端暂时无法处理/);
  });

  it('补传被点名拒绝 → 转本机并留下原因', async () => {
    presenceReply = (keys) => present(keys);
    uploadReply = () => ({ status: 200, body: { success: true, data: { rejected: [{ key: 'k', message: '超过单条总上限' }] } } });
    await expectLocal([imageMessage(image('A'))], 'submit-failed');
    expect(warned()).toMatch(/云端生成补传图片被 Worker 拒绝.*超过单条总上限/);
  });

  it('带图总量超过上限 → 不降级图片、不发任何图片请求', async () => {
    const parts = Math.ceil(CHAT_ASSEMBLED_BUDGET_BYTES / (4 * MB));
    await expectLocal([imageMessage(...Array.from({ length: parts }, () => image('A', 4 * MB)))], 'content-too-large');
    expect(presenceQueries).toEqual([]);
  });

  it('外置之后文字仍超过上限 → 本机', async () => {
    await expectLocal([{ role: 'system', content: '字'.repeat(CHAT_BLOB_PART_BYTES / 3 + 1) }, imageMessage(image('A'))], 'content-too-large');
    expect(presenceQueries).toEqual([]);
  });
});
