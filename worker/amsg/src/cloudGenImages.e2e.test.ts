/**
 * 代跑带图片的端到端回归（docs/amsg2-chat-blobs.md）：真提交口、真加密、真上游、真 SQLite。
 *
 * 钉的是前端和上游之间的契约：直接问 `/client-state/presence` 上游认得，补传之后交上去的任务到点填回，
 * 模型收到的消息与本机请求逐字节相等；第二次交一段都不传；图在云端没了时失败结果带得回错误码。
 */
import { afterEach, expect, it, vi } from 'vitest';
import nodeCrypto from 'node:crypto';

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

import { startAmsgWorker } from '../../../test/helpers/amsgWorkerE2e';
import bundledWorker, { InstantTickDO as BundledTick } from '../worker.bundle.js';
import { buildCompressionRequest, buildRecompressionRequest } from '../../../utils/memoryPalace/eventBoxCompression';
import { submitMemoryRequest } from '../../../utils/memoryPalace/cloudWork';
import { resolveAuxiliaryApi } from '../../../utils/apiSlots';
import type { EventBox } from '../../../utils/memoryPalace/types';
import { trySubmitCloudGeneration } from '../../../utils/cloudGen/submit';
import { dialogueMaxTokens, resolveDialogueApi } from '../../../utils/characterApi';
import { getCloudGenJob, getCloudGenJobById, closeCloudGenJob } from '../../../utils/cloudGen/registry';
import { CHAT_BLOB_NAMESPACE } from '../../../utils/amsgChatBlobs';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('打包后的 Worker 将记忆 API 的额度发到模型，留空时两次压缩分别用 8000 与 4000', async () => {
  localStorage.clear();
  const received: number[] = [];
  const { db, fire } = await startAmsgWorker(h.config as never, body => {
    received.push(JSON.parse(body).max_tokens);
    return '模型返回的精简正文';
  }, { worker: bundledWorker, InstantTickDO: BundledTick });
  const main = { baseUrl: 'https://llm.test/v1', apiKey: 'test', model: 'main', maxTokens: 45001 };
  const char = { id: 'memory-budget-test', name: '测试角色' };
  const box: EventBox = {
    id: 'box', charId: char.id, name: '海边', tags: [], summaryNodeId: null, liveMemoryIds: [],
    archivedMemoryIds: [], compressionCount: 0, createdAt: 1, updatedAt: 1, lastCompressedAt: null,
  };
  try {
    for (const maxTokens of [16001, undefined, 1]) {
      const api = resolveAuxiliaryApi({ ...main, model: 'memory', maxTokens }, main);
      const requests = [buildCompressionRequest(box, null, [], char.name, '测试用户'), buildRecompressionRequest('第一份总结', char.name)];
      for (const request of requests) {
        const input = { ...request, api, char, purpose: 'memory-compress' as const, context: {}, apiMeta: { appName: '记忆宫殿' } };
        expect(await submitMemoryRequest(input)).toBe('cloud');
        const job = getCloudGenJob(char.id, input.purpose)!;
        await fire(job.uuid);
        closeCloudGenJob(job.jobId);
      }
    }
    expect(received).toEqual([16001, 16001, 8000, 4000, 1, 1]);
  } finally {
    db.close();
  }
});

it('见面代跑提交至 Worker 后，模型实际收到角色配置或默认的输出上限', async () => {
  localStorage.clear();
  const received: number[] = [];
  const { db, fire } = await startAmsgWorker(h.config as never, body => {
    received.push(JSON.parse(body).max_tokens);
    return '见面了';
  }, { worker: bundledWorker, InstantTickDO: BundledTick });
  const globalApi = { baseUrl: 'https://llm.test/v1', apiKey: 'test-only', model: 'global-model' };
  const char = { id: 'date-budget-test', name: '见面测试' };
  try {
    for (const maxTokens of [24001, undefined]) {
      const api = resolveDialogueApi(globalApi, { dialogueApi: { ...globalApi, model: 'role-model', maxTokens } });
      const outcome = await trySubmitCloudGeneration({
        purpose: 'date', char, api, messages: [{ role: 'user', content: '你好' }],
        params: { max_tokens: dialogueMaxTokens(api) }, context: {}, apiMeta: { appName: '见面', purpose: '见面对话' },
      });
      if (outcome.route !== 'cloud') throw new Error('测试任务未交给云端');
      await fire(getCloudGenJobById(outcome.jobId)!.uuid);
      closeCloudGenJob(outcome.jobId);
    }
    expect(received).toEqual([24001, 8000]);
  } finally {
    db.close();
  }
});

it('提交 → 查缺补传 → 到点填回；第二次一段不传；图没了回 input-missing', async () => {
  localStorage.clear();
  const llmBodies: string[] = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { db, requests, fire } = await startAmsgWorker(h.config as never, (body) => { llmBodies.push(body); return '看到了'; });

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
  const blobWrites = () => requests.filter((r) => r === 'PUT /client-state').length;

  // ① 云端一段都没有：大图 3 段 + 小图 1 段，外加任务输入那一次写入。
  const first = await submit();
  expect(requests).toContain('POST /client-state/presence');
  expect(blobWrites()).toBe(3 + 1 + 1);
  await fire(first.uuid);
  expect(llmBodies).toHaveLength(1);
  expect(JSON.stringify(JSON.parse(llmBodies[0]).messages)).toBe(JSON.stringify(messages));
  closeCloudGenJob(first.jobId);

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
    ok: false, error: { code: 'input-missing', message: '本轮所带图片在云端已不存在，请重试' },
  });
  db.close();
}, 30_000);
