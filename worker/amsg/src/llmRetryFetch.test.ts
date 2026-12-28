import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveUserEncryptionKey, encryptForStorage, runTask } from '@rei-standard/amsg-server/cloudflare';
import { installAnthropicFetch } from '../../../utils/anthropicApi';
import { runAmsgEmotionEval } from './emotionEval';
import { amsgFireSettled, buildWorkerConfig } from './index';
import { installLlmRetryFetch, sendOnce, trackFireLlm } from './llmRetryFetch';

const wait = vi.hoisted(() => ({ ms: 1 }));
// 判断照用真的，只把等待缩短。
vi.mock('../../../utils/llmRetry', async (original) => {
  const actual = await original<typeof import('../../../utils/llmRetry')>();
  return { ...actual, llmRetryDelay: (failure: any) => (actual.llmRetryDelay(failure) === null ? null : wait.ms) };
});

const MASTER_KEY = 'a'.repeat(64);
const USER_ID = 'c6a804ad-46ea-4e4d-a26a-13c29e23bc55';
const OPENAI_URL = 'https://mock.invalid/v1/chat/completions';
const ok = (content = '在呢') => Response.json({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] });
const busy = (status = 503, message = 'busy') => Response.json({ error: { message } }, { status });

let sent: Array<{ url: string; body: any }>;
/** 第 n 次请求（从 0 起）回什么。装法与 Worker 入口一致：先 Anthropic 转换，再短重试。 */
const provide = (answer: (n: number, body: any) => Response | Promise<Response>) => {
  sent = [];
  vi.stubGlobal('fetch', async (url: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push({ url: String(url), body });
    return answer(sent.length - 1, body);
  });
  installAnthropicFetch(false);
  installLlmRetryFetch();
};

const makeTask = async (options: { retryCount?: number; metadata?: object; apiUrl?: string; id?: number; model?: string } = {}) => {
  const task = {
    id: options.id ?? 1, user_id: USER_ID, uuid: `3637dae1-1461-4444-a747-34e406f67ac${options.id ?? 1}`,
    next_send_at: new Date().toISOString(), retry_after: null as string | null, retry_count: options.retryCount ?? 0,
    status: 'pending', message_type: 'auto', last_error: null as string | null,
    encrypted_payload: await encryptForStorage(JSON.stringify({
      messageType: 'auto', recurrenceType: 'none', contactName: '测试角色',
      apiUrl: options.apiUrl ?? OPENAI_URL, apiKey: 'sk-secret', primaryModel: options.model ?? 'mock',
      metadata: { charId: 'test-char', ...options.metadata },
    }), await deriveUserEncryptionKey(USER_ID, MASTER_KEY)),
  };
  const lease = { held: true };
  const outputs = vi.fn();
  const settled = vi.fn(amsgFireSettled);
  const hooks = {
    onBeforeFire: async (ctx: any): Promise<any> => trackFireLlm(ctx, { messages: [{ role: 'user', content: '你好，小明' }] }),
    onLLMOutput: async (ctx: any): Promise<any> => { outputs(ctx); return { decision: 'skip-push' }; },
    executeToolCalls: undefined as any,
  };
  const ctx: any = {
    masterKey: MASTER_KEY, leaseHeartbeatMs: 0, hooks, onFireSettled: settled,
    maxGenerationRetries: buildWorkerConfig({ AMSG_MASTER_KEY: MASTER_KEY } as any).maxGenerationRetries,
    db: {
      getTaskByUuidOnly: async () => (task.status === 'pending' ? { ...task } : null),
      claimTask: async () => true,
      renewTaskLease: async () => lease.held,
      getTaskStatus: async () => (lease.held ? task.status : null),
      updateTaskById: async (_id: number, fields: object) => Object.assign(task, fields),
      deleteTaskById: async () => { task.status = 'done'; return true; },
    },
    webpush: { sendNotification: vi.fn() },
  };
  const run = () => { task.retry_after = null; return runTask(ctx, task.uuid); };
  return { task, ctx, hooks, outputs, settled, lease, run };
};

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { wait.ms = 1; warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Worker 对话请求的短重试（真实上游 runTask）', () => {
  it('定时类只在第一轮短重试，之后每轮一次，总共最多 6 次，请求体不多带字段', async () => {
    provide((n) => busy(503, `第 ${n + 1} 次`));
    const fire = await makeTask();
    const perRound: number[] = [];
    while (fire.task.status === 'pending') {
      const before = sent.length;
      await fire.run();
      perRound.push(sent.length - before);
    }
    expect(perRound).toEqual([3, 1, 1, 1]);
    expect(fire.task.status).toBe('failed');
    expect(fire.task.last_error).toContain('第 6 次');
    for (const { body } of sent) expect(body).toEqual({ model: 'mock', messages: [{ role: 'user', content: '你好，小明' }] });
    expect(fire.settled.mock.calls.map(([info]) => info.llmCalls)).toEqual([1, 1, 1, 1]);
    const logs = warn.mock.calls.flat().join('\n');
    expect(logs).toContain('第 1 次请求返回 503，1 毫秒后重试（1/2）');
    expect(logs).not.toMatch(/sk-secret|小明|测试角色/);
  });

  it('同一个 isolate 里并发的两条任务各按自己的轮次算', async () => {
    provide(async () => { await Promise.resolve(); return busy(); });
    const first = await makeTask({ id: 1, model: 'first-round' });
    const later = await makeTask({ id: 2, model: 'later-round', retryCount: 1 });
    await Promise.all([later.run(), first.run()]);
    const count = (model: string) => sent.filter(({ body }) => body.model === model).length;
    expect([count('first-round'), count('later-round')]).toEqual([3, 1]);
  });

  it('第二轮起，工具循环里的每一次请求也只发一次', async () => {
    provide((n) => (n === 0
      ? Response.json({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: 'a', type: 'function', function: { name: 't', arguments: '{}' } }] } }] })
      : busy()));
    const fire = await makeTask({ retryCount: 1 });
    fire.hooks.onLLMOutput = async (ctx) => ({ decision: 'tool-request', toolCalls: ctx.llmResponse.choices[0].message.tool_calls });
    fire.hooks.executeToolCalls = async ({ toolCalls }: any) => toolCalls.map((call: any) => ({ role: 'tool', tool_call_id: call.id, content: '{}' }));
    await fire.run();
    expect(sent).toHaveLength(2);
  });

  it('即时对话：繁忙两次后成功，一轮之内完成', async () => {
    provide((n) => (n < 2 ? busy(429) : ok()));
    const fire = await makeTask({ metadata: { amsgInstantChat: true } });
    await fire.run();
    expect(sent).toHaveLength(3);
    expect(fire.outputs).toHaveBeenCalledTimes(1);
    expect(fire.settled).toHaveBeenCalledWith(expect.objectContaining({ status: 'skipped' }));
  });

  it.each([{ amsgInstantChat: true }, { amsgKind: 'cloud_gen' }, { amsgKind: 'diagnostic' }])('不进分钟级重试的 %o：最多 3 次，按最后一次的原因失败', async (metadata) => {
    provide((n) => busy(503, `第 ${n + 1} 次`));
    const kind = (metadata as any).amsgKind === 'cloud_gen' ? { amsgKind: (await import('../../../utils/amsgCloudGenJob')).CLOUD_GEN_KIND } : metadata;
    const fire = await makeTask({ metadata: kind });
    await fire.run();
    expect(sent).toHaveLength(3);
    expect(fire.task.status).toBe('failed');
    expect(fire.task.last_error).toContain('第 3 次');
  });

  it.each([
    ['余额用完的 429', () => busy(429, 'insufficient_quota'), 'insufficient_quota'],
    ['密钥无效', () => busy(401, 'bad key'), 'bad key'],
    ['504', () => busy(504, 'gateway'), 'gateway'],
    ['断网', () => { throw new TypeError('fetch failed'); }, 'fetch failed'],
  ])('%s：不短重试，上游照样读得到原文', async (_name, answer, reason) => {
    provide(answer);
    const fire = await makeTask({ metadata: { amsgInstantChat: true } });
    await fire.run();
    expect(sent).toHaveLength(1);
    expect(fire.task.last_error).toContain(reason);
  });

  it.each([
    ['429', () => busy(429, '用户额度不足, 剩余额度: 0'), 429],
    ['503', () => busy(503, '余额不足，请充值'), 503],
    ['200 里写明 429', () => Response.json({ error: { code: 429, message: '余额不足，请充值' } }), 429],
    ['200 里没写状态码', () => Response.json({ error: { message: '余额不足，请充值' } }), 200],
  ])('定时类余额用完（%s）：只发 1 次，任务直接判失败，留下服务商原文和真实状态码', async (_name, answer, status) => {
    provide(answer);
    const fire = await makeTask();
    await fire.run();
    expect(sent).toHaveLength(1);
    expect(fire.task).toMatchObject({ status: 'failed', retry_count: 0 });
    expect(fire.task.last_error).toMatch(/额度不足|余额不足/);
    expect(fire.settled).toHaveBeenCalledWith(expect.objectContaining({ willRetry: false }));
    expect((fire.settled.mock.calls[0][0].scratch as any).llmRetry.quotaStatus).toBe(status);
  });

  it('分钟级重试那几轮里才发现余额用完，也立即停下', async () => {
    provide((n) => (n < 3 ? busy() : busy(429, 'insufficient_quota')));
    const fire = await makeTask();
    await fire.run();
    expect(fire.task.status).toBe('pending');
    await fire.run();
    expect(sent).toHaveLength(4);
    expect(fire.task.status).toBe('failed');
    expect(fire.task.last_error).toMatch(/insufficient_quota/);
  });

  it('正常回复里提到余额不足不当成失败', async () => {
    provide(() => ok('我的钱包余额不足啦'));
    const fire = await makeTask();
    await fire.run();
    expect(fire.outputs.mock.calls[0][0].llmOutputText).toBe('我的钱包余额不足啦');
  });

  it.each([
    [{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'busy' } }, 3],
    [{ code: '503', msg: 'busy' }, 3],
    [{ error: { code: 401, message: 'bad key' } }, 1],
    [{ error: { code: 'server_error', message: '没写状态码' } }, 1],
    [{ choices: [{ message: { content: '有正文' } }], error: { code: 429 } }, 1],
  ])('200 里装着报错 %j：发 %i 次', async (body, times) => {
    provide(() => Response.json(body));
    await (await makeTask({ metadata: { amsgInstantChat: true } })).run();
    expect(sent).toHaveLength(times);
  });

  it('Anthropic 原生地址同样重试，每次都是换算后的请求', async () => {
    provide((n) => (n < 2 ? busy(529, 'overloaded') : Response.json({ type: 'message', content: [{ type: 'text', text: '在呢' }], usage: {} })));
    const fire = await makeTask({ apiUrl: 'https://mock.invalid/v1/messages', metadata: { amsgInstantChat: true } });
    await fire.run();
    expect(sent.map(({ url }) => url)).toEqual(Array(3).fill('https://mock.invalid/v1/messages'));
    expect(sent[2].body).toEqual(sent[0].body);
    expect(sent[0].body.max_tokens).toBe(8000);
    expect(fire.outputs.mock.calls[0][0].llmOutputText).toBe('在呢');
  });

  it.each([
    ['overloaded_error', 3],
    ['authentication_error', 1],
    ['new_api_error', 1],
  ])('Anthropic 原生地址在 200 里装 %s：发 %i 次', async (type, times) => {
    provide(() => Response.json({ type: 'error', error: { type, message: '原文' } }));
    const fire = await makeTask({ apiUrl: 'https://mock.invalid/v1/messages', metadata: { amsgInstantChat: true } });
    await fire.run();
    expect(sent).toHaveLength(times);
    expect(fire.task.last_error).toContain('原文');
  });

  it.each([
    ['overloaded_error', [3, 1, 1, 1]],
    ['authentication_error', [1]],
  ])('Anthropic 原生地址在流里报 %s：和整包报错按同一套规则处理', async (type, expected) => {
    provide(() => new Response(`event: error\ndata: ${JSON.stringify({ type: 'error', error: { type, message: '原文' } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } }));
    const fire = await makeTask({ apiUrl: 'https://mock.invalid/v1/messages' });
    const perRound: number[] = [];
    while (fire.task.status === 'pending') {
      const before = sent.length;
      await fire.run();
      perRound.push(sent.length - before);
    }
    expect(perRound).toEqual(expected);
    expect(fire.task.last_error).toContain('原文');
  });

  describe('中转不管请求怎么写都返回流式数据', () => {
    const sse = (...chunks: object[]) => new Response(
      [': PROCESSING', ...chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`), 'data: [DONE]', ''].join('\n\n'),
      { headers: { 'content-type': 'text/event-stream' } });
    const delta = (content: string, finish_reason: string | null = null) => ({ choices: [{ delta: { content }, finish_reason }] });

    it('上游读到完整正文和用量，只请求一次', async () => {
      provide(() => sse(delta('在'), delta('呢', 'stop'), { choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }));
      const fire = await makeTask();
      await fire.run();
      expect(sent).toHaveLength(1);
      expect(fire.outputs.mock.calls[0][0].llmOutputText).toBe('在呢');
      expect(fire.outputs.mock.calls[0][0].llmResponse.usage.total_tokens).toBe(5);
    });

    it('流里说余额用完：直接判失败，留下服务商实际的状态码', async () => {
      provide(() => sse({ error: { message: '余额不足，请充值' } }));
      const fire = await makeTask();
      await fire.run();
      expect(sent).toHaveLength(1);
      expect(fire.task.status).toBe('failed');
      expect((fire.settled.mock.calls[0][0].scratch as any).llmRetry.quotaStatus).toBe(200);
    });

    it('工具调用的分片拼回完整的一次', async () => {
      const call = (fields: object) => ({ choices: [{ delta: { tool_calls: [{ index: 0, ...fields }] } }] });
      provide(() => sse(call({ id: 'a', function: { name: 't', arguments: '{"q":' } }), call({ function: { arguments: '1}' } }), delta('', 'tool_calls')));
      const fire = await makeTask();
      await fire.run();
      expect(fire.outputs.mock.calls[0][0].llmResponse.choices[0].message.tool_calls).toMatchObject([{ id: 'a', function: { name: 't', arguments: '{"q":1}' } }]);
    });

    it.each([
      ['还没出内容就报繁忙', [{ error: { code: 503, message: '繁忙原文' } }], 3],
      ['出过内容再报错', [delta('在'), { error: { code: 503, message: '繁忙原文' } }], 1],
      ['没写状态码', [{ error: { message: '繁忙原文' } }], 1],
    ])('流里%s：按真实原因失败，发够次数为止', async (_name, chunks, times) => {
      provide(() => sse(...chunks));
      const fire = await makeTask({ metadata: { amsgInstantChat: true } });
      await fire.run();
      expect(sent).toHaveLength(times);
      expect(fire.task.last_error).toContain('繁忙原文');
    });
  });

  it('定时类遇到 Gemini 的每分钟限流：不当成余额用完，第一轮不短重试，之后几轮照旧', async () => {
    provide(() => Response.json({ error: { code: 429, status: 'RESOURCE_EXHAUSTED',
      message: 'You exceeded your current quota, please check your plan and billing details. Please retry in 37.2s.' } }, { status: 429 }));
    const fire = await makeTask();
    const perRound: number[] = [];
    while (fire.task.status === 'pending') {
      const before = sent.length;
      await fire.run();
      perRound.push(sent.length - before);
    }
    expect(perRound).toEqual([1, 1, 1, 1]);
    expect(fire.task.last_error).toContain('AI API error: 429');
    expect((fire.settled.mock.calls[0][0].scratch as any).llmRetry.quotaStatus).toBeUndefined();
  });

  it('等待期间任务被取消：不再发，也不算失败', async () => {
    wait.ms = 60_000;
    provide(() => busy());
    const fire = await makeTask({ metadata: { amsgInstantChat: true } });
    fire.ctx.leaseHeartbeatMs = 5;
    const running = fire.run();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    fire.lease.held = false;
    await running;
    expect(sent).toHaveLength(1);
    expect(fire.settled).toHaveBeenCalledWith(expect.objectContaining({ status: 'cancelled' }));
  });

  it('等待期间到了总超时：不再发，报的是服务商那次的原因', async () => {
    wait.ms = 60_000;
    provide(() => busy(503, '服务繁忙原文'));
    const fire = await makeTask({ metadata: { amsgInstantChat: true } });
    fire.hooks.onBeforeFire = async (ctx) => trackFireLlm(ctx, { messages: [{ role: 'user', content: '你好' }], totalTimeoutMs: 50 });
    await fire.run();
    expect(sent).toHaveLength(1);
    expect(fire.task.last_error).toContain('服务繁忙原文');
  });
});

describe('记账', () => {
  it('即时对话最终失败时，每一次请求各回传一条', async () => {
    const emitResult = vi.fn(async (_payload: any) => ({ pushed: false }));
    await amsgFireSettled({
      status: 'failed', willRetry: false, llmCalls: 1, error: Object.assign(new Error('AI API error: 429'), { llmStatus: 429 }),
      emitResult, writeState: vi.fn(async () => ({ upserted: 1 })),
      scratch: {
        llmRetry: { singleTry: false, failed: [{ at: 1000, status: 503 }, { at: 3000, status: 529 }], recorded: 0 },
        fire: { instant: true, taskUuid: 'u', charId: 'c', toolCtx: { char: { name: '测试角色' } }, selfLog: { entries: [] } },
      },
    } as any);
    const [{ calls }] = emitResult.mock.calls[0];
    expect(calls.map((call: any) => [call.index, call.ok, call.status])).toEqual([[1, false, 503], [2, false, 529], [3, false, 429]]);
  });

  it('定时类的每日计数里，模型调用次数算上短重试，主动次数不受影响', async () => {
    const writeState = vi.fn(async (_ns: string, _rows: Array<{ key: string; value: string }>) => ({ upserted: 1 }));
    await amsgFireSettled({
      status: 'failed', willRetry: true, llmCalls: 1, error: new Error('busy'), writeState,
      scratch: {
        llmRetry: { singleTry: false, failed: [{ at: 1, status: 503 }, { at: 2, status: 503 }], recorded: 0 },
        fire: { instant: false, taskUuid: 'u', charId: 'c', dailyDay: '2026-12-23', dailySends: null, occurrenceMs: 1, selfLog: { entries: [] } },
      },
    } as any);
    const daily = JSON.parse(writeState.mock.calls[0][1].find((row) => row.key === 'daily_sends')!.value);
    expect(daily).toMatchObject({ llmCalls: 3, sends: 0 });
  });
});

describe('不经上游发出的请求', () => {
  const evaluate = () => runAmsgEmotionEval({ prompt: '评估' } as any, { baseUrl: 'https://mock.invalid/v1', apiKey: 'sk', model: 'm' }, [], '测试角色');

  it('情绪评估按同一规则重试，第二轮起的定时触发里只发一次', async () => {
    provide(() => busy());
    await evaluate();
    expect(sent).toHaveLength(3);
    await sendOnce(evaluate);
    expect(sent).toHaveLength(4);
    // 标记只管那一次，不会留给后面的请求
    await evaluate();
    expect(sent).toHaveLength(7);
    // 评估不归上游判重试，状态码照原样报
    provide(() => busy(429, '余额不足'));
    expect((await evaluate()).error).toContain('HTTP 429');
    expect(sent).toHaveLength(1);
  });

  it('情绪评估也读得懂流式数据', async () => {
    provide(() => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: '评估结果' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n`));
    expect((await evaluate()).error).toBeFalsy();
  });

  it('自己负责重试的请求和别的服务的 POST 直接放行', async () => {
    provide(() => busy());
    await fetch(OPENAI_URL, { method: 'POST', body: '{}', __sullyRetryHandled: true } as RequestInit);
    await fetch('https://mcp.invalid/mcp', { method: 'POST', body: '{"method":"tools/call"}' });
    expect(sent).toHaveLength(2);
  });

  it('Worker 包里没有 safeFetchJson：所有对话请求都只经过这一层重试', () => {
    const bundle = readFileSync(new URL('../worker.bundle.js', import.meta.url), 'utf8');
    expect(bundle).not.toContain('safeFetchJson');
  });
});
