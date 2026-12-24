// worker/amsg/src/cloudGenFire.test.ts
// 代跑任务（amsgKind: 'cloud-gen'）在 Worker 侧的回归守卫：消息原样交给模型、结果一律走附件、
// 通知开关由客户端给、失败一定送回客户端、按用途分组、不做生成重试、体检报得出这项能力。
import { describe, expect, it, vi } from 'vitest';

import worker, { amsgFireSettled, amsgHooks, amsgSerializeKey, buildWorkerConfig } from './index';
import { CHAT_BLOB_NAMESPACE, externalizeChatBlobs } from '../../../utils/amsgChatBlobs';
import { packStateValue } from '../../../utils/amsgFirePack';
import {
  CLOUD_GEN_KIND,
  CLOUD_GEN_NAMESPACE,
  CLOUD_GEN_PURPOSE_META_KEY,
  CLOUD_GEN_PURPOSES,
  CLOUD_GEN_RESULT_KIND,
  CLOUD_GEN_TOTAL_TIMEOUT_MS,
  buildCloudGenJobInput,
  cloudGenDateReplyKey,
  cloudGenJobKey,
} from '../../../utils/amsgCloudGenJob';
import { AMSG_JOB_ID_KEY, AMSG_TASK_KIND_KEY } from '../../../utils/amsgTaskKinds';
import { noticeTarget } from '../../../utils/noticeTarget';

const CHAR_ID = 'char-xm';
const JOB_ID = 'job-gen-1';
const MESSAGES = [
  { role: 'system' as const, content: '你是小明的角色。' },
  { role: 'user' as const, content: '生成今天的日程' },
];
const ATTACHMENT = { version: 1 as const, namespace: 'amsg:attachments', key: 'att-1', taskUuid: 'task-uuid-gen', occurrenceMs: 1, expiresAt: 2 };

const jobValue = (overrides: Record<string, unknown> = {}) => packStateValue(JSON.stringify(buildCloudGenJobInput({
  jobId: JOB_ID, purpose: 'schedule', charId: CHAR_ID, charName: '小明', messages: MESSAGES,
  notify: { title: '小明', body: '日程生成好了' },
  ...overrides,
} as any)));

const makeFireCtx = async (opts: { value?: string | null; purpose?: string } = {}) => {
  const value = opts.value === undefined ? await jobValue() : opts.value;
  const rows = value === null ? [] : [{ key: cloudGenJobKey(JOB_ID), value }];
  const writeState = vi.fn(async () => ({ upserted: 0, skipped: 0, deleted: 1 }));
  const scratch: Record<string, unknown> = {};
  const ctx = {
    task: {
      id: 9, uuid: 'task-uuid-gen', contactName: '小明', recurrenceType: 'none',
      metadata: {
        charId: CHAR_ID, [AMSG_TASK_KIND_KEY]: CLOUD_GEN_KIND, [AMSG_JOB_ID_KEY]: JOB_ID,
        [CLOUD_GEN_PURPOSE_META_KEY]: opts.purpose ?? 'schedule',
      },
    },
    userId: 'u1',
    readState: vi.fn(async (ns: string) => (ns === CLOUD_GEN_NAMESPACE ? rows : [])),
    writeState,
    now: new Date(),
    scratch,
  } as any;
  return { ctx, scratch, writeState };
};

const makeSessionCtx = (scratch: Record<string, unknown>, llmResponse: unknown, writeState?: unknown) => {
  const emitResult = vi.fn(async () => ({ messageId: 'm1', pushed: true }));
  const storeAttachment = vi.fn(async () => ATTACHMENT);
  return {
    ctx: {
      sessionId: 's1', llmResponse, llmOutputText: 'fallback', contactName: '小明', metadata: {},
      scratch, emitResult, storeAttachment, writeState, taskId: 9, taskUuid: 'task-uuid-gen', occurrenceMs: 1,
    } as any,
    emitResult,
    storeAttachment,
  };
};

const RESPONSE = {
  model: 'served-model',
  choices: [{ message: { content: '{"slots":[]}', reasoning_content: '想了想' }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 120, completion_tokens: 40 },
};

describe('代跑任务 beforeFire', () => {
  it('消息原样交给模型，总超时与即时对话同一档', async () => {
    const { ctx } = await makeFireCtx();
    const plan = await amsgHooks.onBeforeFire(ctx) as { messages: unknown; totalTimeoutMs: number };
    expect(plan.messages).toEqual(MESSAGES);
    expect(plan.totalTimeoutMs).toBe(CLOUD_GEN_TOTAL_TIMEOUT_MS);
  });

  it('输入坏了 → 抛错并当场删输入行', async () => {
    const { ctx, writeState } = await makeFireCtx({ value: await packStateValue('{"v":2}') });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/解析失败/);
    expect(writeState).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, [{ key: cloudGenJobKey(JOB_ID), value: null }]);
  });

  it('输入的用途跟任务对不上 → 硬失败', async () => {
    const { ctx } = await makeFireCtx({ purpose: 'dream' });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/对不上/);
  });
});

describe('代跑任务带图片', () => {
  const image = (fill: string) => `data:image/png;base64,${fill.repeat(20_000)}`;
  const original = [
    { role: 'system', content: '设定' },
    { role: 'user', content: [{ type: 'text', text: '两张' }, { type: 'image_url', image_url: { url: image('Z') } }, { type: 'image_url', image_url: { url: image('Y') } }] },
    { role: 'assistant', content: '收到' },
    { role: 'user', content: [{ type: 'text', text: '又是第一张' }, { type: 'image_url', image_url: { url: image('Z') } }] },
  ];

  const setup = async () => {
    const { messages, blobs } = await externalizeChatBlobs(original);
    const made = await makeFireCtx({ value: await jobValue({ messages }) });
    const readRow = made.ctx.readState;
    const readBlobs = vi.fn(async (keys: string[]) => keys.filter((k) => blobs.has(k)).map((key) => ({ key, value: blobs.get(key)! })));
    made.ctx.readState = (ns: string, options?: { keys?: string[] }) => (ns === CHAT_BLOB_NAMESPACE ? readBlobs(options!.keys!) : readRow(ns));
    return { ...made, blobs, readBlobs };
  };
  const settle = async ({ ctx, scratch, writeState }: Awaited<ReturnType<typeof setup>>, error: unknown) => {
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({ status: 'failed', willRetry: false, metadata: ctx.task.metadata, error, scratch, writeState, emitResult } as any);
    return emitResult;
  };

  it('引用填回原图，与本机请求的 messages 逐字节一致；scratch 里仍是引用', async () => {
    const { ctx, scratch } = await setup();
    const plan = await amsgHooks.onBeforeFire(ctx) as { messages: unknown };
    expect(JSON.stringify(plan.messages)).toBe(JSON.stringify(original));
    expect(JSON.stringify(scratch)).not.toContain('ZZZZ');
  });

  it('云端缺一张 → 按失败收尾并回 input-missing，不去掉图片继续生成', async () => {
    const made = await setup();
    made.blobs.delete([...made.blobs.keys()][0]);
    const error = await (amsgHooks.onBeforeFire(made.ctx) as Promise<unknown>).catch((e: unknown) => e);
    expect(String(error)).toMatch(/图片在云端缺 1 段/);
    const emitResult = await settle(made, error);
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({
      ok: false, error: { code: 'input-missing', message: '本轮所带图片已超过云端保留期并被清理，请重试' },
    }));
    expect(made.writeState).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, [{ key: cloudGenJobKey(JOB_ID), value: null }]);
  });

  it('读图报错 → 同样回 input-missing，原错误留在抛出的错误里', async () => {
    const made = await setup();
    made.readBlobs.mockRejectedValue(new Error('D1_ERROR: result too large'));
    const error = await (amsgHooks.onBeforeFire(made.ctx) as Promise<unknown>).catch((e: unknown) => e);
    expect(String(error)).toMatch(/图片读取失败.*D1_ERROR: result too large/);
    const emitResult = await settle(made, error);
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({
      ok: false, error: { code: 'input-missing', message: '云端无法读取本轮所带图片，请重试' },
    }));
  });

  it('纯文本任务不读图片池', async () => {
    const { ctx } = await makeFireCtx();
    await amsgHooks.onBeforeFire(ctx);
    expect(ctx.readState.mock.calls.map(([ns]: [string]) => ns)).toEqual([CLOUD_GEN_NAMESPACE]);
  });
});

describe('代跑任务 llmOutput', () => {
  it('正文、思考、结束原因存成附件，结果只带引用和用量', async () => {
    const { ctx, scratch } = await makeFireCtx();
    await amsgHooks.onBeforeFire(ctx);
    const session = makeSessionCtx(scratch, RESPONSE);
    const decision = await amsgHooks.onLLMOutput(session.ctx);

    expect(decision).toMatchObject({ decision: 'skip-push' });
    const [stored, options] = session.storeAttachment.mock.calls[0] as unknown as [string, any];
    expect(JSON.parse(stored)).toEqual({ v: 1, content: '{"slots":[]}', reasoning: '想了想', finishReason: 'stop' });
    expect(options.owner).toEqual({ type: 'character', id: CHAR_ID });
    expect(session.emitResult).toHaveBeenCalledWith({
      resultKind: CLOUD_GEN_RESULT_KIND, v: 1, jobId: JOB_ID, purpose: 'schedule', charId: CHAR_ID,
      ok: true, attachment: ATTACHMENT,
      usage: { promptTokens: 120, completionTokens: 40, backendModel: 'served-model' },
      notification: { show: 'always', title: '小明', body: '日程生成好了' },
    });
  });

  it('客户端关了完成通知 → 只进收件箱不推送', async () => {
    const { ctx, scratch } = await makeFireCtx({ value: await jobValue({ notify: null }) });
    await amsgHooks.onBeforeFire(ctx);
    const session = makeSessionCtx(scratch, RESPONSE);
    await amsgHooks.onLLMOutput(session.ctx);
    expect(session.emitResult).toHaveBeenCalledWith(expect.objectContaining({ notification: { show: false } }));
  });

  it.each(['date', 'friend-feed', 'friend-reply', 'check-phone'])('用户在原处等的功能（%s）：完成通知折叠（没给去处的按角色）、前台静音，照样一定弹', async (purpose) => {
    const { ctx, scratch } = await makeFireCtx({ purpose, value: await jobValue({ purpose, notify: { title: '小明', body: '回复好了' } }) });
    await amsgHooks.onBeforeFire(ctx);
    const session = makeSessionCtx(scratch, RESPONSE);
    await amsgHooks.onLLMOutput(session.ctx);
    expect(session.emitResult).toHaveBeenCalledWith(expect.objectContaining({
      notification: {
        show: 'always', title: '小明', body: '回复好了',
        tag: `amsg-cloud-gen-${purpose}-${CHAR_ID}`, silent: 'when-visible', renotify: true,
      },
    }));
  });

  it('同一角色的两件事同时完成：两条通知都留着，同一件再来一次才折叠', async () => {
    const tagOf = async (purpose: string, target: string) => {
      const { ctx, scratch } = await makeFireCtx({ purpose, value: await jobValue({ purpose, notify: { title: 't', body: 'b', target } }) });
      await amsgHooks.onBeforeFire(ctx);
      const session = makeSessionCtx(scratch, RESPONSE);
      await amsgHooks.onLLMOutput(session.ctx);
      return (session.emitResult.mock.calls[0] as unknown as [{ notification: { tag: string } }])[0].notification.tag;
    };
    const app = (type: string) => noticeTarget({ kind: 'check-phone', charId: CHAR_ID, type });
    const post = (postId: string) => noticeTarget({ kind: 'friend-feed', charId: CHAR_ID, postId });
    expect(await tagOf('check-phone', app('order'))).not.toBe(await tagOf('check-phone', app('social')));
    expect(await tagOf('friend-reply', post('p1'))).not.toBe(await tagOf('friend-reply', post('p2')));
    expect(await tagOf('check-phone', app('order'))).toBe(await tagOf('check-phone', app('order')));
  });

  it('点开后的去处照客户端给的写在 metadata.charId，顶层 charId 仍是角色编号；没给或不通知的不带', async () => {
    const emitted = async (purpose: string, notify: unknown) => {
      const { ctx, scratch } = await makeFireCtx({ purpose, value: await jobValue({ purpose, notify }) });
      await amsgHooks.onBeforeFire(ctx);
      const session = makeSessionCtx(scratch, RESPONSE);
      await amsgHooks.onLLMOutput(session.ctx);
      return (session.emitResult.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    };
    const target = noticeTarget({ kind: 'friend-feed', charId: CHAR_ID, postId: 'p1' });
    for (const purpose of CLOUD_GEN_PURPOSES) {
      const payload = await emitted(purpose, { title: 't', body: 'b', target });
      expect(payload, purpose).toMatchObject({ charId: CHAR_ID, metadata: { charId: target }, notification: { title: 't', body: 'b' } });
      expect(payload.notification).not.toHaveProperty('target');
      for (const notify of [{ title: 't', body: 'b' }, null]) expect(await emitted(purpose, notify), purpose).not.toHaveProperty('metadata');
    }
  });

  it('跑完删输入行，且不再补失败结果', async () => {
    const { ctx, scratch, writeState } = await makeFireCtx();
    await amsgHooks.onBeforeFire(ctx);
    const session = makeSessionCtx(scratch, RESPONSE);
    await amsgHooks.onLLMOutput(session.ctx);
    const settleEmit = vi.fn(async () => ({}));
    await amsgFireSettled({
      status: 'skipped', skipReason: 'skip-push', willRetry: null, metadata: ctx.task.metadata,
      scratch, writeState, emitResult: settleEmit,
    } as any);
    expect(writeState).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, [{ key: cloudGenJobKey(JOB_ID), value: null }]);
    expect(settleEmit).not.toHaveBeenCalled();
  });
});

describe('记下见面云端回复（见面离开提醒到点时用）', () => {
  const run = async (
    purpose: string, content: string,
    writeState = vi.fn(async (..._args: any[]) => ({ upserted: 1, skipped: 0, deleted: 0 })), extra: Record<string, unknown> = {},
  ) => {
    const { ctx, scratch } = await makeFireCtx({ purpose, value: await jobValue({ purpose, ...extra }) });
    await amsgHooks.onBeforeFire(ctx);
    const session = makeSessionCtx(scratch, { choices: [{ message: { content }, finish_reason: 'stop' }] }, writeState);
    const decision = await amsgHooks.onLLMOutput(session.ctx);
    return { decision, session, writeState, metadata: ctx.task.metadata, scratch };
  };

  it('正文与页面写库的一致：思考、行动建议块、SAR 信封都拆掉；键里带角色，每个角色一条', async () => {
    const before = Date.now();
    const { writeState } = await run('date', [
      '<think>先想想</think><SAR_MODULE_OUTPUT><CHAR_TRUE>[happy] “你来啦。”</CHAR_TRUE><CHAR_SURFACE>哼。</CHAR_SURFACE></SAR_MODULE_OUTPUT>',
      '⟦ACTIONS⟧', 'daily｜坐下', '⟦/ACTIONS⟧',
    ].join('\n'));
    const [ns, [entry]] = writeState.mock.calls[0] as unknown as [string, Array<{ key: string; value: string }>];
    expect([ns, entry.key]).toEqual([CLOUD_GEN_NAMESPACE, cloudGenDateReplyKey(CHAR_ID)]);
    const saved = JSON.parse(entry.value);
    expect(saved).toEqual({ v: 1, jobId: JOB_ID, text: '[happy] “你来啦。”', completedAt: expect.any(Number) });
    expect(saved.completedAt).toBeGreaterThanOrEqual(before);
  });

  it('没有信封的回复原文保留', async () => {
    const { writeState } = await run('date', '[normal] “嗯。”');
    expect(JSON.parse((writeState.mock.calls[0] as any)[1][0].value).text).toBe('[normal] “嗯。”');
  });

  it('重掷时连同被换掉的那段正文一起记', async () => {
    const { writeState } = await run('date', '新回复', undefined, { dateRerollReplaces: '旧回复' });
    expect(JSON.parse((writeState.mock.calls[0] as any)[1][0].value)).toMatchObject({ text: '新回复', replaces: '旧回复' });
  });

  it('其他用途、只有行动建议没有正文的，都不记', async () => {
    for (const purpose of CLOUD_GEN_PURPOSES.filter((p) => p !== 'date')) {
      expect((await run(purpose, '正文')).writeState, purpose).not.toHaveBeenCalled();
    }
    expect((await run('date', '⟦ACTIONS⟧\ndaily｜坐下\n⟦/ACTIONS⟧')).writeState).not.toHaveBeenCalled();
  });

  it('结果没送出去、失败、取消的不记', async () => {
    const { ctx, scratch, writeState } = await makeFireCtx({ purpose: 'date', value: await jobValue({ purpose: 'date' }) });
    await amsgHooks.onBeforeFire(ctx);
    const session = makeSessionCtx(scratch, RESPONSE, writeState);
    session.emitResult.mockRejectedValueOnce(new Error('TASK_CANCELLED'));
    await expect(amsgHooks.onLLMOutput(session.ctx)).rejects.toThrow('TASK_CANCELLED');
    const settleEmit = vi.fn(async (..._args: any[]) => ({}));
    for (const status of ['failed', 'cancelled']) {
      await amsgFireSettled({
        status, willRetry: false, metadata: ctx.task.metadata, error: new Error('x'), scratch, writeState, emitResult: settleEmit,
      } as any);
    }
    // 失败结果不弹通知，不带点通知的去处。
    expect(settleEmit).toHaveBeenCalledTimes(1);
    expect(settleEmit.mock.calls[0][0]).not.toHaveProperty('metadata');
    expect(JSON.stringify(writeState.mock.calls)).not.toContain(cloudGenDateReplyKey(CHAR_ID));
  });

  it('没记下来不影响已经送出去的结果，原因进日志', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = new Error('D1 不可用');
    const { decision, session } = await run('date', '正文', vi.fn(async () => { throw error; }));
    expect(decision).toMatchObject({ decision: 'skip-push' });
    expect(session.emitResult).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[amsg:date-reply]'), { charId: CHAR_ID, jobId: JOB_ID }, error);
    warn.mockRestore();
  });

  it('读任务输入只按键取，不把别的角色记下的回复一起读出来解密', async () => {
    const { ctx } = await makeFireCtx();
    await amsgHooks.onBeforeFire(ctx);
    expect(ctx.readState).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, { key: cloudGenJobKey(JOB_ID) });
  });
});

describe('代跑失败一定送回客户端', () => {
  it.each(['schedule', 'memory-plate'] as const)('模型调用失败（%s）→ 收尾补一条 ok:false，不推送', async (purpose) => {
    const { ctx, scratch, writeState } = await makeFireCtx({ purpose, value: await jobValue({ purpose }) });
    await amsgHooks.onBeforeFire(ctx);
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({
      status: 'failed', willRetry: false, metadata: ctx.task.metadata,
      error: Object.assign(new Error('AI API error: 429'), { code: 'LLM_CALL_FAILED' }),
      usage: { prompt_tokens: 10 },
      scratch, writeState, emitResult,
    } as any);
    expect(emitResult).toHaveBeenCalledWith({
      resultKind: CLOUD_GEN_RESULT_KIND, v: 1, jobId: JOB_ID, purpose, charId: CHAR_ID,
      ok: false, error: { code: 'LLM_CALL_FAILED', message: 'AI API error: 429' },
      usage: { promptTokens: 10 },
      notification: { show: false },
    });
    expect(writeState).toHaveBeenCalledWith(CLOUD_GEN_NAMESPACE, [{ key: cloudGenJobKey(JOB_ID), value: null }]);
  });

  it('单次模型调用撞上 10 分钟上限（原样的 TimeoutError）→ 补一条 llm-timeout', async () => {
    const { ctx, scratch, writeState } = await makeFireCtx();
    await amsgHooks.onBeforeFire(ctx);
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({
      status: 'failed', willRetry: false, metadata: ctx.task.metadata,
      error: new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      scratch, writeState, emitResult,
    } as any);
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: 'llm-timeout' }) }));
  });

  it('beforeFire 就失败（还没挂上下文）也能靠任务 metadata 认出来', async () => {
    const { ctx, writeState } = await makeFireCtx({ value: await packStateValue('坏的') });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow();
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({
      status: 'failed', willRetry: false, metadata: ctx.task.metadata, error: new Error('坏输入'),
      scratch: {}, writeState, emitResult,
    } as any);
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ ok: false, jobId: JOB_ID }));
  });

  it('输入已不在（beforeFire 跳过）→ 补一条 input-missing', async () => {
    const { ctx, writeState, scratch } = await makeFireCtx({ value: null });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({
      status: 'skipped', skipReason: 'before-fire', willRetry: null, metadata: ctx.task.metadata,
      scratch, writeState, emitResult,
    } as any);
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: expect.objectContaining({ code: 'input-missing' }) }));
  });

  it('客户端取消的不补（转本机时自己撤的）', async () => {
    const { ctx, writeState, scratch } = await makeFireCtx();
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({
      status: 'cancelled', willRetry: false, metadata: ctx.task.metadata, scratch, writeState, emitResult,
    } as any);
    expect(emitResult).not.toHaveBeenCalled();
  });
});

describe('代跑的调度配置', () => {
  const env = { AMSG_MASTER_KEY: 'a'.repeat(64) } as any;
  const meta = (purpose: string) => ({ charId: CHAR_ID, [AMSG_TASK_KIND_KEY]: CLOUD_GEN_KIND, [CLOUD_GEN_PURPOSE_META_KEY]: purpose });

  it('分组键带上用途：人格模拟挡不住同一角色的日程', () => {
    expect(amsgSerializeKey({ metadata: meta('schedule') })).toBe(`${CHAR_ID}#cloud-gen#schedule`);
    expect(amsgSerializeKey({ metadata: meta('persona-sim') })).toBe(`${CHAR_ID}#cloud-gen#persona-sim`);
    // 同一功能里互不相干的两件事分开；后一份要看到前一份结果的功能不分
    const of = (purpose: string, subject: string) => amsgSerializeKey({ metadata: { ...meta(purpose), amsgCloudGenSubject: subject } });
    expect(of('check-phone', 'call')).not.toBe(of('check-phone', 'order'));
    for (const purpose of ['date', 'memory-extract', 'memory-compress', 'memory-digest', 'memory-plate']) expect(of(purpose, 'a')).toBe(of(purpose, 'b'));
  });

  it('不做生成重试', () => {
    for (const purpose of ['dream', 'memory-plate']) expect(buildWorkerConfig(env).maxGenerationRetries({ metadata: meta(purpose) })).toBe(0);
  });

  it('输入命名空间配了 TTL', () => {
    expect(buildWorkerConfig(env).clientStateTtl[CLOUD_GEN_NAMESPACE]).toBe(3);
  });

  it('/config-check 报 cloudGen 和认识的功能', async () => {
    const response = await (worker as any).fetch(
      new Request('https://w.example/config-check'),
      { ...env, VAPID_EMAIL: 'mailto:a@b.c', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', DB: { prepare: () => {} } },
      { waitUntil: () => {} },
    );
    expect((await response.json()).data).toMatchObject({ cloudGen: true, cloudGenPurposes: [...CLOUD_GEN_PURPOSES] });
  });
});
