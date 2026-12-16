// worker/amsg/src/index.test.ts
// onBeforeFire 的四道门 —— 这个功能最关键的决策路径，一个判断写错位就是「该拦的没拦」
// 或者「全都不发」。门的顺序本身也是行为的一部分（注释里专门写过），一起钉住。
//
// 顺序：charId 校验 → 活跃会话租约(skip) → fire_pack 存在(否则抛) → 防穿帮闸(skip)
//      → 任务指令存在(否则抛) → 挂 scratch + 填槽返回
import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFile } from 'node:fs/promises';

import worker, {
  amsgFireSettled, amsgHooks, amsgReasoningKey, amsgStaleSkip, attachScheduledTasks,
  buildWorkerConfig, configureInstantErrorPush, inspectWorkerEnv,
  offloadOversizedPush, resolveVapidEmail, runFireCancelTool, runFireRenewTool,
  inspectPushDelivery,
  runFireScheduleTool, runMcpFireTool, splitSchemaMissing, classifySchemaProbeError,
} from './index';
import * as workerEntry from './index';
import { DEFAULT_TOOL_ITERATIONS, MCP_MAX_TOOL_ITERATIONS } from './agentic';
import { configureSkipDiagnostics } from './skipDiagnostics';
import { MAX_PUSH_PAYLOAD_BYTES } from '@rei-standard/amsg-server/cloudflare';
import { amsgEmotionUpdateKey, EMOTION_EVAL_RIDE_ALONG_MS } from './emotionEval';
import { INSTANT_TOTAL_TIMEOUT_MS } from './instantChat';
import {
  AMSG_CHAT_FAIL_KEY,
  AMSG_FIRE_PACK_KEY,
  AMSG_LAST_SKIP_KEY,
  AMSG_SELF_LOG_KEY,
  AMSG_SILENT_MARK,
  BEFORE_SPEAK_LINES,
  AMSG_SLOT_CURRENT_TIME,
  AMSG_SLOT_LIVE_CHAT,
  AMSG_SLOT_SELF_LOG,
  AMSG_SLOT_TIME_SINCE_USER,
  AMSG_SLOT_TASK_INSTRUCTION,
  AMSG2_INSTANT_STUB_TEMPLATE,
  amsgStateNamespace,
  amsgXhsSessionKey,
  appendSelfLogEntry,
  createSelfLog,
  FIRE_PACK_VERSION,
  packStateValue,
  parseSelfLog,
  SELF_LOG_MAX_ENTRIES,
} from '../../../utils/amsgFirePack';
import { AMSG_CHAT_PRESENCE_KEY } from '../../../utils/amsgChatPresence';
import { AMSG_TOOL_CONFIG_KEY, AMSG_TOOL_PACK_KEY } from '../../../utils/amsgToolPack';
import { buildMcpNameMap, MCP_FIRE_NAME_BUDGET, type McpFireServer } from '../../../utils/mcpFireCore';
import { AMSG_FIRE_SCHEDULE_TOOL, MAX_FIRE_SCHEDULES } from '../../../utils/amsgFireSchedule';
import { shortTaskId } from '../../../utils/amsg2Tasks';
import {
  AMSG_DAILY_SENDS_KEY,
  AMSG_LIMITS_KEY,
  type AmsgLimits,
  DEFAULT_MAX_ACTIVE_TASKS,
  resolveAmsgLimits,
} from '../../../utils/amsgLimits';

/**
 * 单测夹具用的生效上限：默认全放开（连发不限、不卡间隔、重复 / 到点必发都允许），
 * 各项上限的行为由各自那组用例单独钉，别的用例不被它们误伤。
 */
const looseLimits = (over: Partial<AmsgLimits> = {}): AmsgLimits => ({
  ...resolveAmsgLimits(undefined),
  maxUnansweredSends: Infinity,
  minSendGapMs: 0,
  allowSelfRecurring: true,
  allowSelfForce: true,
  ...over,
});

/** 云端 limits 那一行（客户端同步上来的原始设置）。 */
const limitsRow = (settings: Record<string, unknown> = {}, selfScheduleEnabled = true) => ({
  key: AMSG_LIMITS_KEY,
  value: JSON.stringify({ v: 1, selfScheduleEnabled, ...settings }),
});
import { isAmsgServerVersionAtLeast } from '../../../utils/amsgWorkerVersion';
import { AMSG_TASK_KIND_KEY } from '../../../utils/amsgTaskKinds';
import { PLATE_CONSOLIDATE_KIND } from '../../../utils/amsgPlateJob';
import { TOOL_LOOP_FINAL_ROUND_PROMPT } from '../../../utils/toolLoopFinalRound';
import { CHAT_BLOB_NAMESPACE, CHAT_BLOB_PART_BYTES, externalizeChatBlobs } from '../../../utils/amsgChatBlobs';
import { INSTANT_INPUT_NAMESPACE } from './instantInput';

const CHAR_ID = 'preset-nyah';
const TASK_UUID = '3637dae1-1461-4444-a747-34e406f67acc';
const NOW = new Date('2026-07-25T12:00:00.000Z');

const PACK_BUILT_AT = Date.parse('2026-07-25T09:00:00.000Z');

const firePackValue = (
  lastUserMessageAt: number | null = null,
  extra: Record<string, unknown> = {},
) => JSON.stringify({
  // 版本跟着 amsgFirePack 走：升版是前端 + worker 一起动的事，测试跟着走就行。
  v: FIRE_PACK_VERSION,
  template: `现在是 ${AMSG_SLOT_CURRENT_TIME}。\n${AMSG_SLOT_TASK_INSTRUCTION}`,
  lastUserMessageAt,
  tzId: 'Asia/Shanghai',
  userTzId: 'Asia/Shanghai',
  targetName: '小明',
  builtAt: PACK_BUILT_AT,
  pendingTasks: [],
  scene: null,
  selfScheduleEnabled: true,
  ...extra,
});

const presenceValue = (
  activeAt: number,
  opts: { lastUserMessageAt?: number | null; charId?: string; scene?: 'date' } = {},
) => JSON.stringify({
  v: 1,
  charId: opts.charId ?? CHAR_ID,
  activeAt,
  lastUserMessageAt: opts.lastUserMessageAt === undefined ? activeAt : opts.lastUserMessageAt,
  ...(opts.scene ? { scene: opts.scene } : {}),
});

// tool_pack / tool_config 与 fire_pack 同批原子上传，所以默认造齐——缺任何一份都是
// 云端状态异常，走抛错路径（见下面「缺 tool_pack → 抛错」那条）。
const toolPackValue = JSON.stringify({
  v: 1, charName: 'Nyah', xhsEnabled: false, activeMemoryMonths: [], memories: [],
  timeAwarenessEnabled: true,
});
const toolConfigValue = JSON.stringify({
  v: 1, proxyWorkerUrl: '', weatherEnabled: false, newsEnabled: false,
  notionEnabled: false, feishuEnabled: false,
});

/** 带一台通用 MCP 服务器的 tool_config（extra 用来改开关 / 服务器可见范围）。 */
const mcpToolConfigValue = (extra: Record<string, unknown> = {}) => JSON.stringify({
  v: 1, proxyWorkerUrl: '', newsEnabled: false, notionEnabled: false, feishuEnabled: false,
  mcpServers: [{
    id: 'srv-memory',
    name: '记忆库',
    url: 'https://mcp.example.com/mcp',
    tools: [{
      name: 'search_memory',
      description: '按关键词查记忆',
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    }],
  }],
  ...extra,
});

/** 造一个 FireCtx；rows 是 readState 按 namespace 返回的内容。 */
const makeCtx = (opts: {
  metadata?: Record<string, unknown>;
  charRows?: Array<{ key: string; value: string }>;
  globalRows?: Array<{ key: string; value: string }>;
  recurrenceType?: string;
  nextSendAt?: string | null;
  /** 写不进 client_state 时的样子：跳过原因写失败不该连累这次 skip。 */
  writeStateFails?: boolean;
}) => {
  const charRows = opts.charRows ?? [
    { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },
    { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
  ];
  const globalRows = opts.globalRows ?? [{ key: AMSG_TOOL_CONFIG_KEY, value: toolConfigValue }];
  const readState = vi.fn(async (namespace: string) =>
    namespace.startsWith('amsg:char:') ? charRows : globalRows);
  const writeState = vi.fn(async (
    _namespace: string,
    _entries: Array<{ key: string; value: string | null }>,
  ) => {
    if (opts.writeStateFails) throw new Error('write failed');
    return { upserted: 1, skipped: 0, deleted: 0 };
  });
  const scratch: Record<string, unknown> = {};
  return {
    ctx: {
      task: {
        id: 42,
        uuid: TASK_UUID,
        contactName: 'Nyah',
        recurrenceType: opts.recurrenceType ?? 'none',
        nextSendAt: opts.nextSendAt ?? '2026-07-25T12:00:00.000Z',
        metadata: {
          charId: CHAR_ID,
          amsgExpirePolicy: 'expire',
          amsgTaskInstruction: '问问对方吃了没',
          ...opts.metadata,
        },
      },
      userId: 'u1',
      readState,
      writeState,
      now: NOW,
      scratch,
    } as any,
    scratch,
    readState,
    writeState,
  };
};

describe('即时对话到点填回聊天图片', () => {
  const IMAGE_A = `data:image/png;base64,${'Z'.repeat(20_000)}`;
  const IMAGE_B = `data:image/jpeg;base64,${'Y'.repeat(20_000)}`;
  const original = [
    { role: 'system', content: '设定' },
    { role: 'user', content: [{ type: 'text', text: '老图' }, { type: 'image_url', image_url: { url: IMAGE_A } }] },
    { role: 'assistant', content: '收到' },
    { role: 'user', content: [{ type: 'text', text: '新图' }, { type: 'image_url', image_url: { url: IMAGE_B } }] },
    { role: 'user', content: [{ type: 'text', text: '又是老图' }, { type: 'image_url', image_url: { url: IMAGE_A } }] },
  ];
  const INPUT_KEY = '9b2d3c4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';

  /** 新客户端那种：本轮输入在 instant-input 里，共享 fire_pack 是更早的一份。 */
  const setup = async (stored: 'all' | 'missing-one', messages: Array<{ role: string; content: unknown }> = original) => {
    const { messages: tokenized, blobs } = await externalizeChatBlobs(messages);
    const boundPack = firePackValue(null, { builtAt: PACK_BUILT_AT + 1, chat: { messages: tokenized, builtAt: PACK_BUILT_AT + 1 } });
    const { ctx, scratch, writeState } = makeCtx({ metadata: { amsgInstantChat: true } });
    ctx.task.taskInput = { firePackRef: { namespace: INSTANT_INPUT_NAMESPACE, key: INPUT_KEY }, firePackUpdatedAt: PACK_BUILT_AT + 1 };
    const blobRows = [...blobs].map(([key, value]) => ({ key, value }));
    if (stored === 'missing-one') blobRows.pop();
    const readState = vi.fn(async (namespace: string, options?: { key?: string; keys?: string[] }) => {
      if (namespace === CHAT_BLOB_NAMESPACE) return blobRows.filter((row) => options?.keys?.includes(row.key));
      if (namespace === INSTANT_INPUT_NAMESPACE) {
        return [{ key: INPUT_KEY, value: JSON.stringify({ v: 1, charId: CHAR_ID, packedFirePack: boundPack }) }];
      }
      return namespace.startsWith('amsg:char:')
        ? [{ key: AMSG_FIRE_PACK_KEY, value: firePackValue() }, { key: AMSG_TOOL_PACK_KEY, value: toolPackValue }]
        : [{ key: AMSG_TOOL_CONFIG_KEY, value: toolConfigValue }];
    });
    ctx.readState = readState;
    return { ctx, scratch, writeState, readState, blobs };
  };

  const blobReadsOf = (readState: { mock: { calls: Array<[string, { keys?: string[] }?]> } }) =>
    readState.mock.calls.filter(([namespace]) => namespace === CHAT_BLOB_NAMESPACE);

  it('几张小图一次 readState 读回，发给模型的消息与图片内联时逐字节一致', async () => {
    const { ctx, readState, blobs } = await setup('all');
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    const blobReads = blobReadsOf(readState as any);
    expect(blobReads).toHaveLength(1);
    expect(blobReads[0][1]).toEqual({ keys: [...blobs.keys()] });
    for (const message of original) {
      expect(result.messages.some((m) => JSON.stringify(m) === JSON.stringify(message))).toBe(true);
    }
  });

  it('切成几段的大图：分批读回、按顺序拼好，与原图逐字节一致', async () => {
    let seed = 0;
    const fill = (length: number) => {
      const out: string[] = [];
      while (out.length * 8 < length) out.push((seed++).toString(36).padStart(8, '0'));
      return out.join('').slice(0, length);
    };
    const huge = { role: 'user', content: [{ type: 'text', text: '原图' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${fill(CHAT_BLOB_PART_BYTES * 5 + 7)}` } }] };
    const messages = [...original, huge];
    const { ctx, readState, blobs } = await setup('all', messages);
    expect(blobs.size).toBe(2 + 6);
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    // 8 段 → 一批 4 段、读两次
    expect(blobReadsOf(readState as any).map(([, options]) => options?.keys?.length)).toEqual([4, 4]);
    expect(result.messages.some((m) => JSON.stringify(m) === JSON.stringify(huge))).toBe(true);
  });

  // 回归守卫：一次读全部的话，整轮十几 MiB 图片挤进一次 D1 查询会撞单次结果 50 MB 的上限；
  // 逐段 { key } 读的话每段两次 D1 查询，几十段就撞上免费套餐每次调用 50 次的上限。
  it.each([
    [3, [3]],
    [9, [4, 4, 1]],
    [40, [5, 5, 5, 5, 5, 5, 5, 5]],
    [200, [25, 25, 25, 25, 25, 25, 25, 25]],
  ])('%i 段分批读：一批 max(4, ceil(n/8)) 段，最多 8 次', async (count, batches) => {
    const images = Array.from({ length: count }, (_, i) => ({
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${String(i).padStart(9_000, 'Q')}` } }],
    }));
    const { ctx, readState, blobs } = await setup('all', [...images, { role: 'user', content: '看看' }]);
    expect(blobs.size).toBe(count);
    await amsgHooks.onBeforeFire(ctx);
    const blobReads = blobReadsOf(readState as any);
    expect(blobReads.map(([, options]) => options?.keys?.length)).toEqual(batches);
    expect(blobReads.flatMap(([, options]) => options?.keys ?? [])).toEqual([...blobs.keys()]);
  });

  it('大图少了一段 → 整张按缺图失败', async () => {
    const huge = { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${'P'.repeat(CHAT_BLOB_PART_BYTES)}${'R'.repeat(CHAT_BLOB_PART_BYTES)}` } }] };
    const { ctx } = await setup('missing-one', [huge]);
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/图片在云端已经不存在/);
  });

  it('填回的图不进任何会落库的地方：回写的共享 fire_pack、挂进 stash 的 pack 都还是令牌', async () => {
    const { ctx, scratch, writeState } = await setup('all');
    await amsgHooks.onBeforeFire(ctx);
    const written = JSON.stringify(writeState.mock.calls);
    expect(writeState.mock.calls.some(([namespace, entries]) => namespace.startsWith('amsg:char:')
      && entries.some((e) => e.key === AMSG_FIRE_PACK_KEY))).toBe(true);
    expect(written).not.toContain('ZZZZ');
    expect(written).not.toContain('YYYY');
    const stashed = JSON.stringify(scratch);
    expect(stashed).toContain('amsgblob:');
    expect(stashed).not.toContain('ZZZZ');
    expect(stashed).not.toContain('YYYY');
  });

  it('有一张读不到 → 走确定性失败（写 chat_fail），不把令牌发给模型', async () => {
    const { ctx, writeState } = await setup('missing-one');
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/图片在云端已经不存在/);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const call = writeState.mock.calls.find(([, entries]) => entries.some((e) => e.key === AMSG_CHAT_FAIL_KEY));
    expect(call, '应该写过 chat_fail').toBeTruthy();
  });

  it('不是即时对话不读图片', async () => {
    const { ctx, readState } = makeCtx({});
    await amsgHooks.onBeforeFire(ctx);
    expect(readState.mock.calls.some(([namespace]) => namespace === CHAT_BLOB_NAMESPACE)).toBe(false);
  });
});

describe('取消中的 instant hook', () => {
  it.each([false, true])('自主月度查阅关闭后不进入工具循环，仍发送正常正文（instant=%s）', async instant => {
    const { ctx, scratch, writeState } = makeCtx({
      metadata: instant ? { amsgInstantChat: true } : {},
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(null, instant ? { chat: { messages: [{ role: 'user', content: '还记得六月吗？' }], builtAt: PACK_BUILT_AT } } : {}) },
        { key: AMSG_TOOL_PACK_KEY, value: JSON.stringify({ ...JSON.parse(toolPackValue), monthlyRecallEnabled: false, memories: [{ date: '2026-06-15', summary: '六月的详细经历' }] }) },
      ],
    });
    const before = await amsgHooks.onBeforeFire(ctx) as any;
    expect(before.allowedToolNames).not.toContain('recall');
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42', taskId: 42, taskUuid: TASK_UUID,
      llmResponse: {}, llmOutputText: '六月一起吃过午饭。[[RECALL: 2026-06]]', contactName: 'Nyah',
      metadata: ctx.task.metadata, scratch, writeState, readState: ctx.readState,
    } as any) as any;
    expect(decision.decision).toBe('finish');
    expect(JSON.stringify(decision.pushPayloads)).toContain('六月一起吃过午饭。');
    expect(JSON.stringify(decision.pushPayloads)).not.toContain('RECALL');
  });
  it('已取消的请求不读上下文、不继续处理模型输出', async () => {
    const { ctx, readState, writeState } = makeCtx({ metadata: { amsgInstantChat: true } });
    const cancelled = new DOMException('Stopped', 'AbortError');
    ctx.throwIfCancelled = () => { throw cancelled; };
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toBe(cancelled);
    await expect(amsgHooks.onLLMOutput(ctx)).rejects.toBe(cancelled);
    expect(readState).not.toHaveBeenCalled();
    expect(writeState).not.toHaveBeenCalled();
  });
});

/** onBeforeFire 生成路径的返回值：{ messages, tools? }（skip 那一支各测各的）。 */
interface FiredResult {
  messages: Array<{ role: string; content: string }>;
  tools?: Array<{ function: { name: string; parameters: unknown } }>;
  maxToolIterations?: number;
}

/** 取生成路径的返回值；顺手确认没退回 skip / null，省得每条用例各自强转。 */
const fired = (result: unknown): FiredResult => {
  expect(result, '生成路径应该返回 { messages, tools? }').toHaveProperty('messages');
  return result as FiredResult;
};

const FIRE_TASK_ID = 42;
const FIRE_NEXT_SEND_AT = '2026-07-25T12:00:00.000Z';

/**
 * 会记账的 client_state 夹具：readState / writeState 打在同一个 Map 上，
 * 这一轮写进去的东西下一轮读得到（outbox 累积、self_log 回写这些都要它）。
 *
 * 给了 chatMessages 就是即时对话那种 fire_pack（带 chat 段），不给就是定时任务那种。
 */
const makeFireStore = (chatMessages?: Array<{ role: string; content: unknown }>) => {
  const rows = new Map<string, string>([
    [AMSG_FIRE_PACK_KEY, firePackValue(null, chatMessages
      ? { chat: { messages: chatMessages, builtAt: PACK_BUILT_AT } }
      : {})],
    [AMSG_TOOL_PACK_KEY, toolPackValue],
  ]);
  const readState = vi.fn(async (namespace: string) => (
    namespace.startsWith('amsg:char:')
      ? [...rows].map(([key, value]) => ({ key, value }))
      : [{ key: AMSG_TOOL_CONFIG_KEY, value: toolConfigValue }]
  ));
  const writeState = vi.fn(async (
    _namespace: string,
    entries: Array<{ key: string; value: string | null }>,
  ) => {
    for (const entry of entries) {
      if (entry.value === null) rows.delete(entry.key);
      else rows.set(entry.key, entry.value);
    }
    return { upserted: entries.length, skipped: 0, deleted: 0 };
  });
  return { rows, readState, writeState };
};

/**
 * 完整跑一次 fire：onBeforeFire → onLLMOutput。
 *
 * metadata 一并交还，而且**两个 hook 收到的是同一个对象引用**——上游就是这么传的
 * （见 chunk-RRWCPPOY 的 buildHookTask 浅拷贝），照搬才验得出「就地删凭据」那类行为。
 */
const runFire = async (
  store: ReturnType<typeof makeFireStore>,
  opts: {
    metadata: Record<string, unknown>;
    llmOutput: string;
    /** 整个响应体；把思考放在 reasoning_content 字段的模型（deepseek-r1 那类）用它塞。 */
    llmResponse?: Record<string, unknown>;
    /** 同一个 store 连跑几轮时换一下，messageId 才跟着变。 */
    taskId?: number;
    sessionId?: string;
  },
) => {
  const scratch: Record<string, unknown> = {};
  const metadata = { charId: CHAR_ID, ...opts.metadata };
  const taskId = opts.taskId ?? FIRE_TASK_ID;
  await amsgHooks.onBeforeFire({
    task: {
      id: taskId, uuid: TASK_UUID, contactName: 'Nyah', recurrenceType: 'none',
      nextSendAt: FIRE_NEXT_SEND_AT, metadata,
    },
    userId: 'u1',
    readState: store.readState,
    writeState: store.writeState,
    now: NOW,
    scratch,
  } as any);
  const decision = await amsgHooks.onLLMOutput({
    sessionId: opts.sessionId ?? `sess_task_${taskId}@1`, taskId, taskUuid: TASK_UUID,
    llmResponse: opts.llmResponse ?? {}, llmOutputText: opts.llmOutput, contactName: 'Nyah',
    metadata, scratch, writeState: store.writeState,
  } as any) as any;
  return { decision, metadata, scratch };
};

describe('Worker 入口的具名导出', () => {
  /**
   * 回归守卫：入口不能导出数字 / 字符串这类原始值。
   *
   * Worker 入口模块的具名导出会被 workerd 当成「命名入口点」——Durable Object 和
   * WorkerEntrypoint 的类就是靠这个认出来的——所以每一个都得是函数（类也是函数）或者
   * ExportedHandler 那样的对象。从入口顺手导出一个数字常量（给测试用的那种），
   * 整个 Worker 直接起不来：`Incorrect type for map entry '<导出名>':
   * the provided value is not of type 'function or ExportedHandler'`。
   * 而这事儿只有真跑 workerd 才看得见，单测和 tsc 全绿，`wrangler dev` 一开才炸。
   *
   * 常量一律住在别的模块里（先例：EMOTION_EVAL_RIDE_ALONG_MS 在 ./emotionEval）。
   */
  it('没有原始值——导出一个数字常量就够让整个 Worker 起不来', () => {
    const offenders = Object.entries(workerEntry)
      .filter(([name]) => name !== 'default')
      .filter(([, value]) => typeof value !== 'function' && (typeof value !== 'object' || value === null))
      .map(([name, value]) => `${name}: ${typeof value}`);
    expect(offenders).toEqual([]);
  });

  /**
   * 回归守卫：起跳器的类必须一直按 wrangler.toml 里的 class_name（InstantTickDO）导出。
   *
   * 自动更新第一次跑的是旧代码，它带着已有的 `INSTANT_TICK → InstantTickDO` 绑定上传新
   * bundle。这个导出名一改，上传就因为找不到类而失败，所有人的自动更新卡在原地。
   * 类本身是上游的起跳器：叫醒走 fetch（body 是任务 uuid），记下 uuid、挂一个立刻到期的 alarm。
   */
  it('起跳器按 wrangler.toml 的 class_name 导出，叫醒走上游的 fetch', async () => {
    const toml = await readFile(new URL('../wrangler.toml', import.meta.url), 'utf-8');
    const className = /class_name\s*=\s*"([^"]+)"/.exec(toml)?.[1];
    expect(className).toBe('InstantTickDO');
    const Tick = (workerEntry as Record<string, any>)[className!];
    expect(typeof Tick).toBe('function');

    const stored = new Map<string, unknown>();
    let alarmAt: number | null = null;
    const state = { storage: {
      get: async (key: string) => stored.get(key),
      put: async (key: string, value: unknown) => { stored.set(key, value); },
      delete: async (key: string) => stored.delete(key),
      deleteAll: async () => { stored.clear(); },
      getAlarm: async () => alarmAt,
      setAlarm: async (at: number) => { alarmAt = at; },
    } };
    const response = await new Tick(state, {}).fetch(
      new Request('https://amsg-instant-tick/kick', { method: 'POST', body: 'task-uuid-1' }),
    );
    expect(response.status).toBe(204);
    expect(stored.get('uuid')).toBe('task-uuid-1');
    expect(alarmAt).not.toBeNull();
  });
});

describe('onBeforeFire 四道门', () => {
  it('正常路径：填好槽返回 prompt，并把工具状态挂上 scratch', async () => {
    const { ctx, scratch } = makeCtx({});
    const result = await amsgHooks.onBeforeFire(ctx);

    const messages = fired(result).messages;
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
    // 槽位必须被填掉，不能把 {{AMSG_*}} 原样发给 LLM
    expect(messages[0].content).not.toContain(AMSG_SLOT_CURRENT_TIME);
    expect(messages[0].content).not.toContain(AMSG_SLOT_TASK_INSTRUCTION);
    expect(messages[0].content).toContain('问问对方吃了没');
    // scratch.fire 必须在返回 messages 之前挂好——onLLMOutput / executeToolCalls 全靠它
    expect(scratch.fire).toBeTruthy();
    expect((scratch.fire as any).occurrenceMs).toBe(Date.parse('2026-07-25T12:00:00.000Z'));
  });

  // 页面正在本地生成一轮回复时，这次触发推迟一会儿再来：不消费任务、不留跳过记录，
  // 等那一轮结束再生成。直接跳过的话，用户说「我等着你八点的消息」就等不到那条消息了。
  it('活跃会话租约新鲜 → 推迟，而且排在 fire_pack 检查之前（缺 fire_pack 也照样推迟）', async () => {
    const { ctx, writeState } = makeCtx({
      // 故意不给 fire_pack：如果 presence 门被挪到后面，这里会变成抛错而不是推迟
      charRows: [{ key: AMSG_CHAT_PRESENCE_KEY, value: presenceValue(NOW.getTime() - 5_000) }],
    });
    ctx.emitResult = vi.fn();
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 45_000 } });
    // 推迟不是「没发」：面板不该多一条解释，角色也不该收到回执。
    expect(writeState).not.toHaveBeenCalled();
    expect(ctx.emitResult).not.toHaveBeenCalled();
  });

  it('force 策略不吃活跃租约这道门（闹钟型照发）', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgExpirePolicy: 'force' },
      charRows: [
        { key: AMSG_CHAT_PRESENCE_KEY, value: presenceValue(NOW.getTime() - 5_000) },
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const result = await amsgHooks.onBeforeFire(ctx);
    expect(fired(result).messages).toHaveLength(1);
  });

  it('租约过期（超 TTL）不拦', async () => {
    const { ctx } = makeCtx({
      charRows: [
        // 用户最后一次开口挪到热聊窗外：这条测的是「租约过期这道门不拦」，
        // 让窗口那道闸抢答的话，过了也说明不了租约的事。
        { key: AMSG_CHAT_PRESENCE_KEY, value: presenceValue(NOW.getTime() - 120_000, { lastUserMessageAt: NOW.getTime() - 30 * 60_000 }) },
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const result = await amsgHooks.onBeforeFire(ctx);
    expect(fired(result).messages).toHaveLength(1);
  });

  // 到点时对方在不在聊天不拦发送：说不说由角色看着最新对话自己判，代码只把
  // 「对方多久前说过话」这个事实填进提示词。
  const LIVE_TEMPLATE = `距离：${AMSG_SLOT_TIME_SINCE_USER}\n开口之前：${AMSG_SLOT_LIVE_CHAT}\n${AMSG_SLOT_TASK_INSTRUCTION}`;

  it('到点前一分钟用户还在聊 → 照常生成，提示词里写明你们正聊着', async () => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(NOW.getTime() - 60_000, { template: LIVE_TEMPLATE }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const content = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(content).toContain('你们此刻正聊着');
    expect(content).toContain('1 分钟前');
    expect(content).not.toContain(AMSG_SLOT_LIVE_CHAT);
  });

  // presence 行是每轮聊天一开场就写的小值，几十字节就发完了；fire_pack 是整包几十 KB，
  // 同样是打脏即发，但传完总要慢一截。只看 fire_pack 的话，用户刚说完话、包还在路上的
  // 那几秒里，角色会以为对方半小时没说话了。
  it('presence 记的用户开口时刻比 fire_pack 新 → 提示词按新的那份写', async () => {
    const { ctx } = makeCtx({
      charRows: [
        // 租约本身已经过期（不吃第一道门），但它记着的「最后一条用户消息」仍然算数。
        { key: AMSG_CHAT_PRESENCE_KEY, value: presenceValue(NOW.getTime() - 120_000, { lastUserMessageAt: NOW.getTime() - 60_000 }) },
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(NOW.getTime() - 30 * 60_000, { template: LIVE_TEMPLATE }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const content = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(content).toContain('你们此刻正聊着');
    expect(content).toContain('大约 1 分钟');
  });

  it('presence 是别的角色的 → 不拿来当判定材料', async () => {
    const { ctx } = makeCtx({
      charRows: [
        {
          key: AMSG_CHAT_PRESENCE_KEY,
          value: presenceValue(NOW.getTime() - 120_000, { lastUserMessageAt: NOW.getTime() - 60_000, charId: 'other-char' }),
        },
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(NOW.getTime() - 30 * 60_000, { template: LIVE_TEMPLATE }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const content = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(content).not.toContain('你们此刻正聊着');
    expect(content).toContain('大约 30 分钟');
  });

  it('半小时前聊过 → 不算正聊着，那一行连带消失', async () => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(NOW.getTime() - 30 * 60_000, { template: LIVE_TEMPLATE }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const content = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(content).toContain('开口之前：\n');
    expect(content).not.toContain('你们此刻正聊着');
  });

  // ─── 不降级：状态不完整一律抛错，不再退回排程时冻结的 prompt ───

  it('云端没有 fire_pack → 抛错（不降级）', async () => {
    const { ctx } = makeCtx({ charRows: [] });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/AMSG2_FIRE_STATE_MISSING/);
  });

  // 这批失败是确定性的状态问题，重试三次只是让等回复的用户白等六分钟。
  // permanent: true 是上游 isNonRetryableError 认的鸭子契约 → 直接终审处置。
  it('状态类失败标 permanent，上游不再走重试阶梯', async () => {
    const { ctx } = makeCtx({ charRows: [] });
    const error = await amsgHooks.onBeforeFire(ctx).then(() => null, (e: unknown) => e);
    expect((error as { permanent?: boolean }).permanent).toBe(true);
  });

  it('fire_pack 解析失败 → 抛错（不降级）', async () => {
    const { ctx } = makeCtx({ charRows: [{ key: AMSG_FIRE_PACK_KEY, value: '{"v":1,"template":"老格式"}' }] });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/AMSG2_FIRE_STATE_MISSING/);
  });

  // ─── 闸跳过时留一句原因 ───
  //
  // 闸判定该让路就直接跳过，一条 push 都不发，而远端那行任务照样被消费掉——客户端事后
  // 看到的跟「发出去了但没收到」一模一样，用户只会觉得功能坏了。这几条钉住那句解释。

  it('正常触发不留跳过记录（别让上一次的解释赖着不走）', async () => {
    const { ctx, writeState } = makeCtx({});
    await amsgHooks.onBeforeFire(ctx);
    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY));
    expect(call).toBeUndefined();
  });

  // ─── 值压缩：前端压过的 fire_pack 要能读出来，没压过的老数据也要照常读 ───

  it('前端压过的 fire_pack 照常读出来', async () => {
    // 真实的 fire_pack 是几万字的角色设定加聊天记录，这里也得凑到那个量级：
    // 太短的内容压完反而更大，packStateValue 会按设计原样返回、测不到解压路径。
    const bulky = JSON.stringify({
      ...JSON.parse(firePackValue()),
      template: `${'【角色系统设定】你是一个会在深夜突然想起对方的人。\n'.repeat(400)}`
        + `现在是 ${AMSG_SLOT_CURRENT_TIME}。\n${AMSG_SLOT_TASK_INSTRUCTION}`,
    });
    const packed = await packStateValue(bulky);
    expect(packed.startsWith('gz1:'), '这个量级应该压得动').toBe(true);
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: packed },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const messages = fired(await amsgHooks.onBeforeFire(ctx)).messages;
    expect(messages[0].content).toContain('问问对方吃了没');
    expect(messages[0].content).not.toContain(AMSG_SLOT_CURRENT_TIME);
  });

  it('压过的值坏掉 → 抛错，不拿半截内容当 prompt 发出去', async () => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: 'gz1:bm90LWd6aXAtYXQtYWxs' },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/AMSG2_FIRE_STATE_MISSING/);
  });

  it('前端压过的 tool_pack 照常读出来（带几条月度总结就到压缩量级）', async () => {
    // 空记忆的 tool_pack 一百来字节、压完反而更大，packStateValue 会原样放行；
    // 攒了几条月度总结的角色轻松过千字节、必然被压——正是活跃用户的常态形状。
    const months = ['2026-05', '2026-06', '2026-07'];
    const bulky = JSON.stringify({
      ...JSON.parse(toolPackValue),
      activeMemoryMonths: months,
      memories: months.map((date) => ({
        date,
        summary: '这个月聊了很多工作上的压力，也一起看了两场电影，月底约好下次去海边散心。'.repeat(3),
      })),
    });
    const packed = await packStateValue(bulky);
    expect(packed.startsWith('gz1:'), '这个量级应该压得动').toBe(true);
    const { ctx, scratch } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },
        { key: AMSG_TOOL_PACK_KEY, value: packed },
      ],
    });
    fired(await amsgHooks.onBeforeFire(ctx));
    // 光不抛错不够：得确认解出来的是真数据（recall 按这些月份找总结全靠它）
    expect((scratch.fire as any).toolCtx.char.activeMemoryMonths).toEqual(months);
  });

  it('压过的 tool_pack 坏掉 → 抛错（和 fire_pack 同款语义，不降级成无工具数据）', async () => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },
        { key: AMSG_TOOL_PACK_KEY, value: 'gz1:bm90LWd6aXAtYXQtYWxs' },
      ],
    });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/AMSG2_FIRE_STATE_MISSING/);
  });

  it('压过的 tool_config 也照常读出来（今天前端没压它，但读侧不该赌客户端压哪份）', async () => {
    const bulky = mcpToolConfigValue({
      mcpServers: [{
        id: 'srv-memory',
        name: '记忆库',
        url: 'https://mcp.example.com/mcp',
        tools: [{
          name: 'search_memory',
          description: '按关键词在长期记忆库里检索过往对话的要点，返回最相关的几条。'.repeat(8),
          inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        }],
      }],
    });
    const packed = await packStateValue(bulky);
    expect(packed.startsWith('gz1:'), '这个量级应该压得动').toBe(true);
    const { ctx, scratch } = makeCtx({
      globalRows: [{ key: AMSG_TOOL_CONFIG_KEY, value: packed }],
    });
    fired(await amsgHooks.onBeforeFire(ctx));
    expect((scratch.fire as any).mcpResolve.get('search_memory').toolName).toBe('search_memory');
  });

  it('云端没有 tool_pack → 抛错（和 fire_pack 同批上传，缺了就是状态异常，不给空壳继续）', async () => {
    const { ctx } = makeCtx({ charRows: [{ key: AMSG_FIRE_PACK_KEY, value: firePackValue() }] });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/tool_pack/);
  });

  it('云端没有 tool_config → 抛错（同上）', async () => {
    const { ctx } = makeCtx({ globalRows: [] });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/tool_config/);
  });

  it('任务行 next_send_at 解析不出时间 → 抛错（occurrence 是闸和缓存键的必需字段）', async () => {
    const { ctx } = makeCtx({ nextSendAt: '不是时间' });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/next_send_at/);
  });

  it('任务缺 amsgTaskInstruction（旧格式）→ 抛错，不能用默认指令凑一个', async () => {
    const { ctx } = makeCtx({ metadata: { amsgTaskInstruction: undefined } });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/amsgTaskInstruction/);
  });

  it('任务 metadata 缺 charId → 抛错', async () => {
    const { ctx } = makeCtx({ metadata: { charId: undefined } });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow(/charId/);
  });
});

// ─── 连发上限：用户主权硬闸（2026-08 炸屏事故的到点兜底半边）───
//
// 语义：「用户未回复期间，角色自己排的任务最多响 N 次」。只拦 metadata 标了
// amsgSelfScheduled 的任务——用户面板排的是明确意愿，不受自己的防骚扰上限误伤；
// 即时对话是在答用户刚说的话，也不拦。计数随「用户开口」清零，不随 fire_pack
// 重传清零（后者正是当年提醒失效的回路）。
describe('连发上限（到点兜底闸）', () => {
  /**
   * 造一份自述日志：n 条主动 + 可选几条即时回复。
   *
   * 连发条数记在 unansweredSends 上，entries 只是给 prompt 看的上下文（最多留 8 条）；
   * 两者分开正是「上限设 9 / 10 时闸失效」那条的修法，夹具也照真格式造。
   */
  const selfLogValue = (sends: number, opts: { replies?: number; basePackAt?: number } = {}) => {
    const entries = [
      ...Array.from({ length: sends }, (_, i) => ({ id: `s@${i}`, at: NOW.getTime() - (sends - i) * 60_000, text: `主动第${i + 1}条` })),
      ...Array.from({ length: opts.replies ?? 0 }, (_, i) => ({ id: `r@${i}`, at: NOW.getTime() - 30_000, text: `回复${i + 1}`, reply: true })),
    ];
    return JSON.stringify({
      v: 4,
      basePackAt: opts.basePackAt ?? PACK_BUILT_AT,
      anchorUserMsgAt: null,
      entries: entries.slice(-SELF_LOG_MAX_ENTRIES),
      unansweredSends: sends,
      tasks: [],
    });
  };

  // 第二个参数是用户的上限设置（进 limits 那一行）。间隔默认关掉：夹具里的连发条目都在
  // 一两分钟前，不关的话这组测的是间隔闸而不是连发闸。
  const rowsWith = (selfLog: string, settings: Record<string, unknown> = {}, lastUserMessageAt: number | null = null) => [
    { key: AMSG_FIRE_PACK_KEY, value: firePackValue(lastUserMessageAt) },
    { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
    { key: AMSG_SELF_LOG_KEY, value: selfLog },
    limitsRow({ minSendGapMinutes: 0, ...settings }),
  ];

  const lastSkipReason = (writeState: ReturnType<typeof vi.fn>) => {
    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY));
    return call ? JSON.parse(String(call[1][0].value)).reason : undefined;
  };

  it('自排任务到点、连发已达默认上限(3) → skip 并留 unanswered-limit 痕', async () => {
    const { ctx, writeState } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(selfLogValue(3)),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(lastSkipReason(writeState)).toBe('unanswered-limit');
  });

  it('用户面板排的任务不受上限管：同样 3 条连发，照常生成', async () => {
    const { ctx } = makeCtx({ charRows: rowsWith(selfLogValue(3)) });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  it('用户开口后计数清零：自排任务照常发', async () => {
    // fire_pack 记录的 lastUserMessageAt 比日志锚新 → reconcile 清空 entries。
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(selfLogValue(3), {}, NOW.getTime() - 10 * 60_000),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  it('炸屏回归守卫：客户端认领重传（fire_pack 换代）不清计数，自排任务仍被拦', async () => {
    const { ctx, writeState } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(selfLogValue(3, { basePackAt: PACK_BUILT_AT - 1000 })),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(lastSkipReason(writeState)).toBe('unanswered-limit');
  });

  it('用户自设上限按用户的来：设 5 时第 4 条照常发、0（不限）永不拦', async () => {
    const looser = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(selfLogValue(3), { maxUnansweredSends: 5 }),
    });
    fired(await amsgHooks.onBeforeFire(looser.ctx));

    const unlimited = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(selfLogValue(9), { maxUnansweredSends: 0 }),
    });
    fired(await amsgHooks.onBeforeFire(unlimited.ctx));
  });

  it('即时对话的回复（reply 条目）不算连发', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(selfLogValue(2, { replies: 3 })),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  // 回归守卫：设置页的下拉给到 1–10，而连发计数以前是数 entries 数出来的、entries 只留
  // 最近 8 条 —— 9 和 10 两档因此等于「不限」，这道专门为自排链炸屏加的硬闸整个失效。
  // 日志按真实路径攒（appendSelfLogEntry 会削 entries），才验得出这件事。
  it('上限设 10、已连发 10 次 → 照样拦下（计数不被 entries 的 8 条上限压平）', async () => {
    let log = createSelfLog(PACK_BUILT_AT);
    for (let i = 0; i < 10; i += 1) {
      log = appendSelfLogEntry(log, {
        id: `s@${i}`, at: NOW.getTime() - (10 - i) * 60_000, text: `主动第${i + 1}条`,
      });
    }
    expect(log.entries).toHaveLength(SELF_LOG_MAX_ENTRIES);   // 前提：entries 确实被削过

    const { ctx, writeState } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(JSON.stringify(log), { maxUnansweredSends: 10 }),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(lastSkipReason(writeState)).toBe('unanswered-limit');
  });

  it('上限设 10、只连发 9 次 → 还差一次，照常生成', async () => {
    let log = createSelfLog(PACK_BUILT_AT);
    for (let i = 0; i < 9; i += 1) {
      log = appendSelfLogEntry(log, {
        id: `s@${i}`, at: NOW.getTime() - (9 - i) * 60_000, text: `主动第${i + 1}条`,
      });
    }
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rowsWith(JSON.stringify(log), { maxUnansweredSends: 10 }),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });
});

// ─── 离开后消息：对方最后一次开口 + 等待时长，到点必发、计入连发上限 ───
describe('离开后消息（到点）', () => {
  const awayMeta = { amsgAwayMessage: true, amsgAwayDelayMinutes: 90, amsgExpirePolicy: 'force' };
  const rows = (lastUserMessageAt: number | null, extra: Array<{ key: string; value: string }> = []) => [
    { key: AMSG_FIRE_PACK_KEY, value: firePackValue(lastUserMessageAt, { template: `${BEFORE_SPEAK_LINES.join('\n')}\n${AMSG_SLOT_TASK_INSTRUCTION}` }) },
    { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
    limitsRow({ minSendGapMinutes: 0 }),
    ...extra,
  ];

  it('对方在等待时长内说过话 → 推迟到「最后开口 + 90 分钟」，不消费、不留痕', async () => {
    const lastUser = NOW.getTime() - 30 * 60_000;
    const { ctx, writeState } = makeCtx({ metadata: awayMeta, charRows: rows(lastUser) });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 60 * 60_000, reschedule: true } });
    expect(writeState).not.toHaveBeenCalled();
  });

  it('等待时长已满 → 照发，而且模板里没有【开口之前】，角色不能选择不说', async () => {
    const { ctx } = makeCtx({ metadata: awayMeta, charRows: rows(NOW.getTime() - 91 * 60_000) });
    const content = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(content).not.toContain('【开口之前】');
    expect(content).not.toContain(AMSG_SILENT_MARK);
  });

  it('普通任务照旧带着【开口之前】', async () => {
    const { ctx } = makeCtx({ charRows: rows(NOW.getTime() - 91 * 60_000) });
    expect(fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content).toContain('【开口之前】');
  });

  it('计入连发上限：这段沉默里已经连着找了 3 次 → 跳过', async () => {
    const selfLog = JSON.stringify({
      v: 4, basePackAt: PACK_BUILT_AT, anchorUserMsgAt: null,
      entries: [], unansweredSends: 3, tasks: [],
    });
    const { ctx } = makeCtx({
      metadata: awayMeta,
      charRows: rows(null, [{ key: AMSG_SELF_LOG_KEY, value: selfLog }]),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
  });

  it('用户删掉推进词只剩角色见面/通话记录（lastAwayAnchorAt 在等待时长内）→ 照样推迟，不误发', async () => {
    const ancientUser = NOW.getTime() - 360 * 60_000;
    const recentDateAnchor = NOW.getTime() - 20 * 60_000;
    const { ctx } = makeCtx({
      metadata: awayMeta,
      charRows: [
        {
          key: AMSG_FIRE_PACK_KEY,
          value: firePackValue(ancientUser, {
            lastAwayAnchorAt: recentDateAnchor,
            template: `${BEFORE_SPEAK_LINES.join('\n')}\n${AMSG_SLOT_TASK_INSTRUCTION}`,
          }),
        },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
        limitsRow({ minSendGapMinutes: 0 }),
      ],
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 70 * 60_000, reschedule: true } });
  });

  it('人正停在见面界面里（presence.scene === date）撞上到点 → 推迟到离开后，不当面弹消息', async () => {
    const ancientUser = NOW.getTime() - 360 * 60_000;
    const activeAt = NOW.getTime() - 5_000;
    const { ctx } = makeCtx({
      metadata: awayMeta,
      charRows: rows(ancientUser, [
        { key: AMSG_CHAT_PRESENCE_KEY, value: presenceValue(activeAt, { lastUserMessageAt: null, scene: 'date' }) },
      ]),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 90 * 60_000 - 5_000, reschedule: true } });
  });

  it('到点落在勿扰时段里（用户时区 20:00，勿扰 19:00–07:00）→ 推迟到次日 07:00，不消费', async () => {
    const { ctx, writeState } = makeCtx({
      metadata: { ...awayMeta, amsgAwayQuietHours: { start: 19 * 60, end: 7 * 60 } },
      charRows: rows(NOW.getTime() - 91 * 60_000),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 11 * 60 * 60_000, reschedule: true } });
    expect(writeState).not.toHaveBeenCalled();
  });

  it('勿扰选了按角色时区 → 用 fire_pack.tzId 判（用户 20:00 不在里面，角色那边在里面）', async () => {
    // NOW = 12:00Z：上海 20:00，纽约（夏令时）08:00
    const { ctx } = makeCtx({
      metadata: { ...awayMeta, amsgAwayQuietHours: { start: 23 * 60, end: 9 * 60, zone: 'char' } },
      charRows: [
        {
          key: AMSG_FIRE_PACK_KEY,
          value: firePackValue(NOW.getTime() - 91 * 60_000, {
            tzId: 'America/New_York',
            template: `${BEFORE_SPEAK_LINES.join('\n')}\n${AMSG_SLOT_TASK_INSTRUCTION}`,
          }),
        },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
        limitsRow({ minSendGapMinutes: 0 }),
      ],
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 60 * 60_000, reschedule: true } });
  });

  it('勿扰时段没罩住到点时刻 → 照发', async () => {
    const { ctx } = makeCtx({
      metadata: { ...awayMeta, amsgAwayQuietHours: { start: 23 * 60, end: 7 * 60 } },
      charRows: rows(NOW.getTime() - 91 * 60_000),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });
});

// ─── 用户定的「频率与额度」：到点那几道闸 ───
//
// 每一项都是用户在面板上定的硬闸（见 utils/amsgLimits）。拦下来的一律 skip、在调模型之前，
// 一个 token 都不花；留痕原因各不相同，面板照实说明。云端没有 limits 那一行时按默认值走
// ——默认值本身是偏严的那一侧。
describe('频率与额度（到点兜底闸）', () => {
  const selfLogWith = (over: Record<string, unknown> = {}) => JSON.stringify({
    v: 4, basePackAt: PACK_BUILT_AT, anchorUserMsgAt: null, entries: [], unansweredSends: 0, tasks: [],
    ...over,
  });

  const rows = (opts: {
    settings?: Record<string, unknown>;
    selfScheduleEnabled?: boolean;
    selfLog?: string;
    daily?: Record<string, unknown>;
    pack?: Record<string, unknown>;
    lastUserMessageAt?: number | null;
    presence?: string;
  } = {}) => [
    { key: AMSG_FIRE_PACK_KEY, value: firePackValue(opts.lastUserMessageAt ?? null, opts.pack ?? {}) },
    { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
    ...(opts.settings || opts.selfScheduleEnabled === false
      ? [limitsRow(opts.settings ?? {}, opts.selfScheduleEnabled ?? true)] : []),
    ...(opts.selfLog ? [{ key: AMSG_SELF_LOG_KEY, value: opts.selfLog }] : []),
    ...(opts.daily ? [{ key: AMSG_DAILY_SENDS_KEY, value: JSON.stringify({ v: 1, ...opts.daily }) }] : []),
    ...(opts.presence ? [{ key: AMSG_CHAT_PRESENCE_KEY, value: opts.presence }] : []),
  ];

  const skipReason = (writeState: ReturnType<typeof vi.fn>) => {
    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY));
    return call ? JSON.parse(String(call[1][0].value)).reason : undefined;
  };

  // 被频率规矩拦下的那次也要告诉角色：它许过「明早叫你」，得知道这条没响。
  it('被每日上限拦下 → 回一条「这次没发」的结果，带上这条任务要说什么', async () => {
    const { ctx } = makeCtx({
      charRows: rows({
        settings: { dailySendCap: 2 },
        daily: { day: '2026-07-25', sends: 2 },
        pack: { pendingTasks: [{
          taskUuid: TASK_UUID, clientTaskId: 'ctid-1', status: 'scheduled', mode: 'prompted',
          promptHint: '问问对方吃了没', recurrenceType: 'none', expirePolicy: 'expire',
          firstSendTime: '2026-07-25T12:00:00.000Z', createdAt: 1,
        }] },
      }),
    });
    ctx.emitResult = vi.fn(async () => ({ messageId: 'm', pushed: false }));
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(ctx.emitResult).toHaveBeenCalledTimes(1);
    expect(ctx.emitResult.mock.calls[0][0]).toMatchObject({
      resultKind: 'fire-skipped',
      taskUuid: TASK_UUID,
      reason: 'daily-limit',
      task: { mode: 'prompted', promptHint: '问问对方吃了没', recurrenceType: 'none' },
      notification: { show: false },
    });
  });

  // 用户自己关掉的不用再告诉角色：取消那一刻面板已经留过「已被手动取消」的回执。
  it('用户关掉了这类消息（schedule-off）→ 不回结果', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rows({ selfScheduleEnabled: false }),
    });
    ctx.emitResult = vi.fn();
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(ctx.emitResult).not.toHaveBeenCalled();
  });

  it('关 2.0 时先写的那份 limits 说关了 → 自排任务跳过（schedule-off），不等 fire_pack 更新', async () => {
    const { ctx, writeState } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rows({ selfScheduleEnabled: false }),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(writeState)).toBe('schedule-off');
  });

  it('角色 2.0 已关（fire_pack 也说关）→ 残留的用户任务同样不发', async () => {
    const { ctx, writeState } = makeCtx({ charRows: rows({ pack: { selfScheduleEnabled: false } }) });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(writeState)).toBe('schedule-off');
  });

  it('角色自排的重复任务、用户没放开「可以排重复的」→ 跳过；用户自己排的重复任务照发', async () => {
    const self = makeCtx({
      metadata: { amsgSelfScheduled: true }, recurrenceType: 'daily', charRows: rows(),
    });
    await expect(amsgHooks.onBeforeFire(self.ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(self.writeState)).toBe('schedule-off');

    const mine = makeCtx({ recurrenceType: 'daily', charRows: rows() });
    fired(await amsgHooks.onBeforeFire(mine.ctx));
  });

  it('两条之间的间隔：离上一条自排消息 2 分钟 → 跳过（min-gap）；8 分钟（留了宽限）→ 照发', async () => {
    const recent = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rows({ selfLog: selfLogWith({
        unansweredSends: 1, entries: [{ id: 's@1', at: NOW.getTime() - 2 * 60_000, text: '一' }],
      }) }),
    });
    await expect(amsgHooks.onBeforeFire(recent.ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(recent.writeState)).toBe('min-gap');

    const later = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rows({ selfLog: selfLogWith({
        unansweredSends: 1, entries: [{ id: 's@1', at: NOW.getTime() - 8 * 60_000, text: '一' }],
      }) }),
    });
    fired(await amsgHooks.onBeforeFire(later.ctx));
  });

  it('间隔只管角色自排的：用户面板排的任务紧挨着也照发', async () => {
    const { ctx } = makeCtx({
      charRows: rows({ selfLog: selfLogWith({
        unansweredSends: 1, entries: [{ id: 's@1', at: NOW.getTime() - 60_000, text: '一' }],
      }) }),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  it('重复任务连续 3 次没人回 → 第 4 次跳过（recurring-unanswered）；用户开口后恢复', async () => {
    const log = selfLogWith({ recurringSends: { 'ctid-daily': 3 } });
    const stopped = makeCtx({
      recurrenceType: 'daily',
      metadata: { amsgClientTaskId: 'ctid-daily' },
      charRows: rows({ selfLog: log }),
    });
    await expect(amsgHooks.onBeforeFire(stopped.ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(stopped.writeState)).toBe('recurring-unanswered');

    // 用户开口了（fire_pack 上的最后一次开口比日志锚新）→ 计数清零，照常发。
    const resumed = makeCtx({
      recurrenceType: 'daily',
      metadata: { amsgClientTaskId: 'ctid-daily' },
      charRows: rows({ selfLog: log, lastUserMessageAt: NOW.getTime() - 3 * 3600_000 }),
    });
    fired(await amsgHooks.onBeforeFire(resumed.ctx));

    // 计数按任务各记各的：别的重复任务不受这一条连累。
    const other = makeCtx({
      recurrenceType: 'daily',
      metadata: { amsgClientTaskId: 'ctid-other' },
      charRows: rows({ selfLog: log }),
    });
    fired(await amsgHooks.onBeforeFire(other.ctx));
  });

  it('间隔的锚点是上一条开始生成的时刻：发完才 2 分钟、但开始已是 11 分钟前 → 照发', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rows({ selfLog: selfLogWith({
        unansweredSends: 1,
        entries: [{ id: 's@1', at: NOW.getTime() - 2 * 60_000, startedAt: NOW.getTime() - 11 * 60_000, text: '一' }],
      }) }),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  it('同一次触发重跑时，日志里那条就是它自己，不算「上一条」', async () => {
    const occurrenceMs = Date.parse('2026-07-25T12:00:00.000Z');
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true, amsgClientTaskId: 'ctid-self' },
      charRows: rows({ selfLog: selfLogWith({
        unansweredSends: 1,
        entries: [{ id: `ctid-self@${occurrenceMs}`, at: NOW.getTime() - 60_000, text: '说到一半' }],
      }) }),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  // 升级窗口：worker 先换了新版、前端还没刷新时，云端没有 limits 那份，老包上还带着
  // 用户设过的连发上限——得认它，不然设了 10 条报备的人会突然被卡在默认的 3 条。
  it('没有 limits 记录时，认老 fire_pack 上的连发上限', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(null, { maxUnansweredSends: 10 }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
        { key: AMSG_SELF_LOG_KEY, value: selfLogWith({
          unansweredSends: 5, entries: [{ id: 's@1', at: NOW.getTime() - 60 * 60_000, text: '一' }],
        }) },
      ],
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  // 回归守卫：正在触发的这条一次性自排任务还躺在打包时的待发清单里（90 秒宽限内），
  // 以前它既算进「排着还没响的」，又被「正在发的这一条」再算一次——额度少一条，名额设成
  // 1 时角色永远排不出下一条。
  it('正在触发的一次性任务不跟「正在发的这一条」重复计算', async () => {
    const current = {
      taskUuid: TASK_UUID, clientTaskId: 'ctid-now', mode: 'auto', recurrenceType: 'none',
      expirePolicy: 'expire', source: 'character', status: 'scheduled', createdAt: NOW.getTime() - 3600_000,
      firstSendTime: NOW.toISOString(),
    };
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true, amsgClientTaskId: 'ctid-now' },
      charRows: rows({ settings: { maxUnansweredSends: 3, maxActiveTasks: 1 }, pack: { pendingTasks: [current] } }),
    });
    ctx.scheduleTask = vi.fn();
    const prompt = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(prompt).toContain('已用 1/3 次');
    expect(prompt).toContain('挂着 0/1 个');
  });

  it('「不停」（0）时重复任务一直照发', async () => {
    const { ctx } = makeCtx({
      recurrenceType: 'daily',
      metadata: { amsgClientTaskId: 'ctid-daily' },
      charRows: rows({ settings: { recurringStopAfter: 0 }, selfLog: selfLogWith({ recurringSends: { 'ctid-daily': 30 } }) }),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  it('每日上限：今天已发满 → 用户面板排的任务也跳过（daily-limit）', async () => {
    // NOW = 2026-07-25T12:00Z，fire_pack 的 userTzId 是上海 → 用户那边是 7 月 25 日。
    const { ctx, writeState } = makeCtx({
      charRows: rows({ settings: { dailySendCap: 2 }, daily: { day: '2026-07-25', sends: 2 } }),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(writeState)).toBe('daily-limit');
  });

  it('每日上限：记录是别的日子的 → 从零数起，照发；没开上限时发多少都不拦', async () => {
    const yesterday = makeCtx({
      charRows: rows({ settings: { dailySendCap: 2 }, daily: { day: '2026-07-24', sends: 9 } }),
    });
    fired(await amsgHooks.onBeforeFire(yesterday.ctx));

    const uncapped = makeCtx({ charRows: rows({ daily: { day: '2026-07-25', sends: 99 } }) });
    fired(await amsgHooks.onBeforeFire(uncapped.ctx));
  });

  it('角色自排的「到点必发」在用户没放开时按普通的处理：有回复正在生成就等它结束', async () => {
    const presence = presenceValue(NOW.getTime() - 5_000);
    const locked = makeCtx({
      metadata: { amsgSelfScheduled: true, amsgExpirePolicy: 'force' },
      charRows: rows({ presence }),
    });
    await expect(amsgHooks.onBeforeFire(locked.ctx)).resolves.toEqual({ defer: { afterMs: 45_000 } });

    const allowed = makeCtx({
      metadata: { amsgSelfScheduled: true, amsgExpirePolicy: 'force' },
      charRows: rows({ settings: { allowSelfForce: true }, presence }),
    });
    fired(await amsgHooks.onBeforeFire(allowed.ctx));
  });

  // 见面期间人就在面前：到点直接作废（不推迟），回执带上原本要说的事，交给见面下一轮。
  it('正在见面（scene=date 租约新鲜）→ 作废，留 in-person 痕并回传任务概要', async () => {
    const { ctx, writeState } = makeCtx({
      charRows: rows({
        presence: presenceValue(NOW.getTime() - 5_000, { scene: 'date' }),
        pack: { pendingTasks: [{
          taskUuid: TASK_UUID, clientTaskId: 'ctid-1', status: 'scheduled', mode: 'prompted',
          promptHint: '问问药吃了没', recurrenceType: 'none', expirePolicy: 'expire',
          firstSendTime: '2026-07-25T12:00:00.000Z', createdAt: 1,
        }] },
      }),
    });
    ctx.emitResult = vi.fn(async () => ({ messageId: 'm', pushed: false }));
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(writeState)).toBe('in-person');
    expect(ctx.emitResult.mock.calls[0][0]).toMatchObject({
      reason: 'in-person',
      task: { mode: 'prompted', promptHint: '问问药吃了没' },
    });
  });

  it('见面租约过期（离开见面超过 TTL）→ 照常发；到点必发的见面中也照发', async () => {
    const left = makeCtx({ charRows: rows({ presence: presenceValue(NOW.getTime() - 120_000, { scene: 'date' }) }) });
    fired(await amsgHooks.onBeforeFire(left.ctx));

    const alarm = makeCtx({
      metadata: { amsgExpirePolicy: 'force' },
      charRows: rows({ presence: presenceValue(NOW.getTime() - 5_000, { scene: 'date' }) }),
    });
    fired(await amsgHooks.onBeforeFire(alarm.ctx));
  });

  // 见面离开提醒：用户为这次见面设的一次性提醒，必发、不受连发和每日上限拦；这一轮照样给排程工具
  // （排出来的子任务不带豁免，见 fireParity.test.ts）；
  // 人还在见面里就按租约往后推，走开后在私聊里开过口就作废（见 docs/date-leave-reminder.md）。
  const dateLeaveMeta = { amsgDateLeave: true, amsgDateLeaveDelayMinutes: 5, amsgExpirePolicy: 'force' };
  // 见面里续的租约不带开口时刻（DateApp 传 null）。
  const dateLease = (activeAt: number) => presenceValue(activeAt, { scene: 'date', lastUserMessageAt: null });

  it('见面离开提醒：连发和每日上限都已满 → 照发，而且没有【开口之前】', async () => {
    const { ctx } = makeCtx({
      metadata: dateLeaveMeta,
      charRows: rows({
        settings: { maxUnansweredSends: 3, dailySendCap: 2 },
        selfLog: selfLogWith({ unansweredSends: 3 }),
        daily: { day: '2026-07-25', sends: 2 },
        pack: { template: `${BEFORE_SPEAK_LINES.join('\n')}\n${AMSG_SLOT_TASK_INSTRUCTION}` },
      }),
    });
    ctx.scheduleTask = vi.fn();
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    expect(result.messages[0].content).not.toContain('【开口之前】');
  });

  it('见面离开提醒：对照组——同样的额度下普通自排任务被连发上限拦下', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgSelfScheduled: true },
      charRows: rows({ settings: { maxUnansweredSends: 3 }, selfLog: selfLogWith({ unansweredSends: 3 }) }),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
  });

  it('见面离开提醒：人还在见面里 → 推迟到「最后一次见到人 + 5 分钟」，不留痕', async () => {
    const { ctx, writeState } = makeCtx({ metadata: dateLeaveMeta, charRows: rows({ presence: dateLease(NOW.getTime() - 10_000) }) });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ defer: { afterMs: 5 * 60_000 - 10_000, reschedule: true } });
    expect(writeState).not.toHaveBeenCalled();
  });

  it('见面离开提醒：走开 2 分钟（租约已过期）→ 再推 3 分钟；走开满 5 分钟 → 照发', async () => {
    const early = makeCtx({ metadata: dateLeaveMeta, charRows: rows({ presence: dateLease(NOW.getTime() - 2 * 60_000) }) });
    await expect(amsgHooks.onBeforeFire(early.ctx)).resolves.toEqual({ defer: { afterMs: 3 * 60_000, reschedule: true } });

    const due = makeCtx({ metadata: dateLeaveMeta, charRows: rows({ presence: dateLease(NOW.getTime() - 5 * 60_000) }) });
    fired(await amsgHooks.onBeforeFire(due.ctx));
  });

  it('见面离开提醒：租约被私聊盖掉（走开后开过口）→ 作废，不留回执', async () => {
    const { ctx, writeState } = makeCtx({
      metadata: dateLeaveMeta,
      charRows: rows({ presence: presenceValue(NOW.getTime() - 3 * 60_000) }),
    });
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toEqual({ skip: true });
    expect(skipReason(writeState)).toBeUndefined();
  });

  it('用户自己排的「到点必发」不受这项影响', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgExpirePolicy: 'force' },
      charRows: rows({ presence: presenceValue(NOW.getTime() - 5_000) }),
    });
    fired(await amsgHooks.onBeforeFire(ctx));
  });

  it('排程工具的签名跟着设置走：默认不给 recurrence / expire_policy，放开了才给', async () => {
    const scheduleTask = vi.fn();
    const locked = makeCtx({ charRows: rows() });
    locked.ctx.scheduleTask = scheduleTask;
    const lockedTool = fired(await amsgHooks.onBeforeFire(locked.ctx)).tools
      ?.find((t) => t.function.name === AMSG_FIRE_SCHEDULE_TOOL);
    expect((lockedTool?.function.parameters as any).properties).not.toHaveProperty('recurrence');
    expect((lockedTool?.function.parameters as any).properties).not.toHaveProperty('expire_policy');

    const open = makeCtx({ charRows: rows({ settings: { allowSelfRecurring: true, allowSelfForce: true } }) });
    open.ctx.scheduleTask = scheduleTask;
    const openTool = fired(await amsgHooks.onBeforeFire(open.ctx)).tools
      ?.find((t) => t.function.name === AMSG_FIRE_SCHEDULE_TOOL);
    expect((openTool?.function.parameters as any).properties).toHaveProperty('recurrence');
    expect((openTool?.function.parameters as any).properties).toHaveProperty('expire_policy');
  });

  it('prompt 里写着「用户给你定的规矩」，额度按正在发的这一条算过', async () => {
    const { ctx } = makeCtx({
      charRows: rows({ settings: { maxUnansweredSends: 3, dailySendCap: 5 }, daily: { day: '2026-07-25', sends: 1 } }),
    });
    ctx.scheduleTask = vi.fn();
    const prompt = fired(await amsgHooks.onBeforeFire(ctx)).messages[0].content;
    expect(prompt).toContain('用户给你定的规矩');
    // 连发 3 次，正在发的这一次占 1 次；今天发过 1 次 + 这一次 → 已用 2 次。
    expect(prompt).toContain('已用 1/3 次');
    expect(prompt).toContain('今天的主动联系：已用 2/5 次');
  });

  // 工具循环里每一步都是新请求，「本轮」会被当成眼下这一步；定时触发要从这份说明算起，
  // 不能拿「用户最新发来的那条消息」划界——角色连着主动发的时候，用户可能根本没说话。
  it('带工具的定时触发写明这次回复从到点这份说明算起，不带工具就不写', async () => {
    const withTools = makeCtx({});
    withTools.ctx.scheduleTask = vi.fn();
    const fire = fired(await amsgHooks.onBeforeFire(withTools.ctx));
    expect(fire.tools?.length).toBeGreaterThan(0);
    const prompt = fire.messages[0].content;
    expect(prompt).toContain('这次回复的范围：从你收到这份说明开始（你之前安排的主动消息到点了）');
    expect(prompt).not.toContain('用户最新发来的那条消息');

    const bare = fired(await amsgHooks.onBeforeFire(makeCtx({}).ctx));
    expect(bare.tools ?? []).toHaveLength(0);
    expect(bare.messages[0].content).not.toContain('这次回复的范围');
  });
});

// ─── 通用 MCP：到点把工具说明块和 tools 声明一起带上 ───
//
// 提示词块和 tools 数组同源同拍（都来自那一行 tool_config），所以这几条一起钉：
// 教了角色用工具，请求里就得真有工具；没配 MCP 的用户则一个字都不该多出来。

describe('onBeforeFire 注入通用 MCP', () => {
  it('配了 MCP 服务器 → prompt 尾部带工具块，请求带 mcp__ 前缀的 tools', async () => {
    const { ctx, scratch } = makeCtx({
      globalRows: [{ key: AMSG_TOOL_CONFIG_KEY, value: mcpToolConfigValue() }],
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));

    const prompt = result.messages[0].content;
    expect(prompt).toContain('问问对方吃了没');           // 原来的任务指令还在
    expect(prompt).toContain('【外部工具');
    expect(prompt).toContain('search_memory');

    expect(result.tools?.map((t) => t.function.name)).toEqual(['mcp__search_memory']);
    expect(result.maxToolIterations).toBe(MCP_MAX_TOOL_ITERATIONS);
    // 参数表要原样带上，不然模型只能瞎猜字段名
    expect(result.tools?.[0].function.parameters).toMatchObject({
      properties: { query: { type: 'string' } },
    });
    // 名映射进 scratch，executeToolCalls 按暴露名回查是哪台服务器的哪个工具
    expect((scratch.fire as any).mcpResolve.get('search_memory').toolName).toBe('search_memory');
  });

  it('没配 MCP → 一切照旧：不带 tools、prompt 里没有工具块', async () => {
    const { ctx, scratch } = makeCtx({});
    const result = fired(await amsgHooks.onBeforeFire(ctx));

    expect(result).not.toHaveProperty('tools');
    expect(result.maxToolIterations).toBe(DEFAULT_TOOL_ITERATIONS);
    expect(result.messages[0].content).not.toContain('【外部工具');
    expect((scratch.fire as any).mcpResolve).toBeNull();
  });

  it('服务器只对别的角色可见 → 当作没配（凭据不该串到不相干的角色身上）', async () => {
    const { ctx, scratch } = makeCtx({
      globalRows: [{
        key: AMSG_TOOL_CONFIG_KEY,
        value: mcpToolConfigValue({
          mcpServers: [{
            id: 'srv-memory', name: '记忆库', url: 'https://mcp.example.com/mcp',
            charIds: ['别的角色'],
            tools: [{ name: 'search_memory', inputSchema: { type: 'object', properties: {} } }],
          }],
        }),
      }],
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));

    expect(result).not.toHaveProperty('tools');
    expect(result.messages[0].content).not.toContain('【外部工具');
    expect((scratch.fire as any).mcpResolve).toBeNull();
  });

  it('用户关了原生 tools（中转拒 tools）→ 不带 tools 参数，改用正文协议教一遍', async () => {
    const { ctx, scratch } = makeCtx({
      globalRows: [{
        key: AMSG_TOOL_CONFIG_KEY,
        value: mcpToolConfigValue({ mcpUseNativeTools: false }),
      }],
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));

    expect(result).not.toHaveProperty('tools');
    const prompt = result.messages[0].content;
    expect(prompt).toContain('tool_name({"参数":"值"})');
    expect(prompt).toContain('search_memory(query*:string)');
    // 工具还是要认识的，只是走正文那条路
    expect((scratch.fire as any).mcpResolve.size).toBe(1);
  });
});

// ─── VAPID 配置兜底 ───
// scheduled() 在 !vapid.email 时会 console.error 后直接 return——整个 tick 一条任务都不处理。
// 而「推送凭据」面板复制出来的 env 里 VAPID_EMAIL 是注释掉的可选项，照着部署必然缺它，
// 表现是「到点了什么都不发、前端没有任何报错」。email 只是 VAPID JWT 的 sub（联系方式），
// 不影响签名有效性，缺省给一个合法 mailto 即可。
describe('VAPID 配置', () => {
  const baseEnv = {
    AMSG_MASTER_KEY: 'k'.repeat(64),
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    DB: {},
  } as any;

  it('没配 VAPID_EMAIL 时回退到合法 mailto，不能让 scheduled() 整轮跳过', () => {
    const config = buildWorkerConfig({ ...baseEnv, VAPID_EMAIL: undefined });
    expect(config.vapid.email).toMatch(/^mailto:/);
  });

  it('VAPID_EMAIL 只有空白字符时同样回退（空串一样会让 scheduled 跳过）', () => {
    const config = buildWorkerConfig({ ...baseEnv, VAPID_EMAIL: '   ' });
    expect(config.vapid.email).toMatch(/^mailto:/);
  });

  it('配了就用配的那个，不覆盖用户的联系方式', () => {
    const config = buildWorkerConfig({ ...baseEnv, VAPID_EMAIL: 'mailto:me@example.com' });
    expect(config.vapid.email).toBe('mailto:me@example.com');
  });

  // 上游端点的 CORS 头由上游按 config.cors 出，包装层自己的路由用另一份常量。
  // 两处不一致的话，一半端点能用、另一半被浏览器拦死，而拦下的表现都是那句没有
  // 下文的 "Failed to fetch"——最难查的那种半瘫。
  it('上游 config 的 allowHeaders 跟包装层预检那份是同一串，且都放行 Content-Encoding', async () => {
    const config = buildWorkerConfig(baseEnv);
    const preflight = await (worker as any).fetch(
      new Request('https://w.example/instant-chat', { method: 'OPTIONS' }),
      baseEnv,
      { waitUntil: () => {} },
    );
    expect(config.cors.allowHeaders).toBe(preflight.headers.get('Access-Control-Allow-Headers'));
    expect(config.cors.allowHeaders).toContain('Content-Encoding');
  });

  it('解析函数本身：缺省/空白回退，配了就原样用', () => {
    expect(resolveVapidEmail(undefined)).toMatch(/^mailto:/);
    expect(resolveVapidEmail('')).toMatch(/^mailto:/);
    expect(resolveVapidEmail('  ')).toMatch(/^mailto:/);
    expect(resolveVapidEmail('mailto:a@b.c')).toBe('mailto:a@b.c');
  });
});

// 回归守卫：一条 Web Push 只装得下 3993 字节明文，而角色一次可能分享六七张笔记。
// 过去的做法是硬砍到 4 张，用户看到的是「说分享了 6 张、只出来 4 张卡」。现在按真实
// 字节算：装得下照装，装不下把整份挪进 client_state、push 只留引用键，一张不少。
describe('offloadOversizedPush — push 装不下时旁路存储', () => {
  const CLIENT_TASK_ID = 'task-uuid-1';
  const bigNote = (n: number) => ({
    idx: n,
    note: {
      noteId: `note-${n}`,
      title: `第 ${n} 篇笔记的标题`.repeat(4),
      desc: '描述'.repeat(60),
      likes: 100 + n,
      author: `作者${n}`,
      authorId: `author-${n}`,
      coverUrl: `https://example.com/cover-${n}-${'x'.repeat(40)}.jpg`,
    },
  });
  const pushWith = (noteCount: number) => ({
    messageKind: 'content',
    message: '看到几个好东西，分享给你～',
    title: '来自 小满',
    metadata: {
      charId: CHAR_ID,
      amsgClientTaskId: CLIENT_TASK_ID,
      directives: Array.from({ length: noteCount }, (_, i) => ({ type: 'xhs_share', idx: i + 1 })),
      xhsSession: {
        notes: Array.from({ length: noteCount }, (_, i) => bigNote(i + 1)),
        xsecTokens: [],
      },
    },
  });

  it('装得下就原样发，不碰云端状态（日常 1-3 张走的就是这条）', async () => {
    const writeState = vi.fn();
    const payload = pushWith(1);
    const out = await offloadOversizedPush(payload as any, writeState, CHAR_ID, CLIENT_TASK_ID);
    expect(out).toBe(payload);
    expect(writeState).not.toHaveBeenCalled();
  });

  it('装不下 → 整份 xhsSession 存进 client_state，push 换成引用键且回到限内', async () => {
    const writeState = vi.fn().mockResolvedValue({ upserted: 1, skipped: 0, deleted: 0 });
    const payload = pushWith(8);
    // 上限按 UTF-8 字节算，不是字符数——中文一个字三个字节，拿 .length 比会算漏一大截。
    const utf8Bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
    expect(utf8Bytes(payload)).toBeGreaterThan(MAX_PUSH_PAYLOAD_BYTES);

    const out = await offloadOversizedPush(payload as any, writeState, CHAR_ID, CLIENT_TASK_ID);

    const key = amsgXhsSessionKey(CLIENT_TASK_ID);
    expect(writeState).toHaveBeenCalledWith(amsgStateNamespace(CHAR_ID), [
      { key, value: JSON.stringify((payload.metadata as any).xhsSession) },
    ]);
    const meta = (out.metadata ?? {}) as Record<string, unknown>;
    expect(meta.xhsSessionRef).toBe(key);
    expect(meta.xhsSession).toBeUndefined();
    expect(meta.directives).toHaveLength(8);          // 引用一条不少，只是数据挪了地方
    expect(utf8Bytes(out)).toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);
  });

  it('老部署没有写入口 → 抛错走重试，绝不砍掉笔记凑合发出去', async () => {
    await expect(offloadOversizedPush(pushWith(8) as any, undefined, CHAR_ID, CLIENT_TASK_ID))
      .rejects.toThrow(/AMSG2_WRITE_STATE_UNSUPPORTED/);
  });

  // 存储键是按 clientTaskId 编的，缺了就没法旁路。这时候库会抛 PUSH_PAYLOAD_TOO_LARGE
  // 把整条消息卡住，光看那个错认不出根因——所以先吼一声，wrangler tail 上一眼看得见。
  it('超限但没有 clientTaskId → 吼一声说清「旁路用不上」，别只留一个超限错', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const writeState = vi.fn();
    const payload = pushWith(8) as any;

    const out = await offloadOversizedPush(payload, writeState, CHAR_ID, '');

    expect(out).toBe(payload);
    expect(writeState).not.toHaveBeenCalled();
    expect(warn.mock.calls.some(([msg]) => String(msg).includes('没有 clientTaskId'))).toBe(true);
    warn.mockRestore();
  });

  it('超限但没有可旁路的内容 → 原样交给库抛 PUSH_PAYLOAD_TOO_LARGE，不假装成功', async () => {
    const writeState = vi.fn();
    const fat = { messageKind: 'content', message: '正'.repeat(2000), metadata: { charId: CHAR_ID } };
    const out = await offloadOversizedPush(fat as any, writeState, CHAR_ID, CLIENT_TASK_ID);
    expect(out).toBe(fat);
    expect(writeState).not.toHaveBeenCalled();
  });

  // 回归守卫：判定要留余量。这里量的是 hook 交还给库的那份，库之后还会补
  // messageId / sessionId / timestamp / messageIndex / totalMessages（sendHookPushPayloads），
  // 实测多出一百多字节。卡着上限判的话，量出来「刚好装得下」的那一档补完字段就超了：
  // 既没旁路、也发不出去，整条消息丢掉，而且每次重试都死在同一处。
  it('贴着上限（余量不足）也走旁路，别等库补完字段才发现超了', async () => {
    const writeState = vi.fn().mockResolvedValue({ upserted: 1, skipped: 0, deleted: 0 });
    const utf8Bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

    // 拿真实形状撑到「限内、但余量不到 256 字节」这一档，逐字节逼近，不写死魔数。
    const payload = pushWith(1) as any;
    while (utf8Bytes(payload) < MAX_PUSH_PAYLOAD_BYTES - 200) {
      payload.message += '一';
    }
    expect(utf8Bytes(payload)).toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);   // 旧判定会说「装得下」

    const out = await offloadOversizedPush(payload, writeState, CHAR_ID, CLIENT_TASK_ID);

    expect(writeState).toHaveBeenCalledTimes(1);
    expect((out.metadata as any).xhsSessionRef).toBe(amsgXhsSessionKey(CLIENT_TASK_ID));
    // 挪走之后要给库补字段留出足够空间。
    expect(MAX_PUSH_PAYLOAD_BYTES - utf8Bytes(out)).toBeGreaterThanOrEqual(256);
  });

  // 云端情绪评估的结果是一整段模型输出，撑爆一条 push 很正常。它得跟 XHS 那份一样能
  // 旁路走，而且**排在前面**：客户端拿它只是落 buff，晚一步取回来不影响这条消息本身，
  // 而 XHS 数据关系到这条消息里的卡片能不能出来。
  it('情绪评估结果撑爆一条 push → 先挪它，push 换成 amsgEmotionRef', async () => {
    const writeState = vi.fn().mockResolvedValue({ upserted: 1, skipped: 0, deleted: 0 });
    const evalRaw = `{"changed":true,"innerState":"${'想'.repeat(1500)}"}`;
    const payload = {
      messageKind: 'content',
      message: '在的。',
      metadata: { charId: CHAR_ID, amsgClientTaskId: CLIENT_TASK_ID, amsgEmotionUpdate: evalRaw },
    };
    const utf8Bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
    expect(utf8Bytes(payload)).toBeGreaterThan(MAX_PUSH_PAYLOAD_BYTES);

    const out = await offloadOversizedPush(payload as any, writeState, CHAR_ID, CLIENT_TASK_ID);

    const key = amsgEmotionUpdateKey(CLIENT_TASK_ID);
    // 存原文（不再包一层 JSON）：客户端取回来直接喂 applyEmotionEvalRaw
    expect(writeState).toHaveBeenCalledWith(amsgStateNamespace(CHAR_ID), [{ key, value: evalRaw }]);
    const meta = (out.metadata ?? {}) as Record<string, unknown>;
    expect(meta.amsgEmotionRef).toBe(key);
    expect(meta.amsgEmotionUpdate).toBeUndefined();
    expect(utf8Bytes(out)).toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);
  });

  // 思考链也是一整段模型输出，而且常常比评估结果还长，所以排在最前面挪。
  it('思考链撑爆一条 push → 先挪它，push 换成 amsgReasoningRef', async () => {
    const writeState = vi.fn().mockResolvedValue({ upserted: 1, skipped: 0, deleted: 0 });
    const reasoning = '他这句话背后想说的是'.repeat(300);
    const payload = {
      messageKind: 'content',
      message: '在的。',
      metadata: { charId: CHAR_ID, amsgClientTaskId: CLIENT_TASK_ID, amsgReasoning: reasoning },
    };
    const utf8Bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
    expect(utf8Bytes(payload)).toBeGreaterThan(MAX_PUSH_PAYLOAD_BYTES);

    const out = await offloadOversizedPush(payload as any, writeState, CHAR_ID, CLIENT_TASK_ID);

    const key = amsgReasoningKey(CLIENT_TASK_ID);
    // 存原文：客户端取回来直接当思考链渲染
    expect(writeState).toHaveBeenCalledWith(amsgStateNamespace(CHAR_ID), [{ key, value: reasoning }]);
    const meta = (out.metadata ?? {}) as Record<string, unknown>;
    expect(meta.amsgReasoningRef).toBe(key);
    expect(meta.amsgReasoning).toBeUndefined();
    expect(utf8Bytes(out)).toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);
  });

  // 回归守卫：接力要一棒接一棒。第二棒若是从原始 metadata 重新起算，第一棒挪走的思考链
  // 会被原样塞回 push、引用键也丢——push 照样超限，而日志上看着「两份都挪了」。
  it('思考链和评估结果都得挪 → 两个引用键都在，原文一个不留', async () => {
    const writeState = vi.fn().mockResolvedValue({ upserted: 1, skipped: 0, deleted: 0 });
    const payload = {
      messageKind: 'content',
      message: '在的。',
      metadata: {
        charId: CHAR_ID,
        amsgClientTaskId: CLIENT_TASK_ID,
        // 两份各自都撑得爆一条 push：只挪走一份还是超限，才逼得出接力那一步。
        amsgReasoning: '他这句话背后想说的是'.repeat(300),
        amsgEmotionUpdate: `{"changed":true,"innerState":"${'想'.repeat(1500)}"}`,
      },
    };

    const out = await offloadOversizedPush(payload as any, writeState, CHAR_ID, CLIENT_TASK_ID);

    expect(writeState).toHaveBeenCalledTimes(2);
    const meta = (out.metadata ?? {}) as Record<string, unknown>;
    expect(meta.amsgReasoningRef).toBe(amsgReasoningKey(CLIENT_TASK_ID));
    expect(meta.amsgEmotionRef).toBe(amsgEmotionUpdateKey(CLIENT_TASK_ID));
    expect(meta.amsgReasoning).toBeUndefined();
    expect(meta.amsgEmotionUpdate).toBeUndefined();
    expect(new TextEncoder().encode(JSON.stringify(out)).length)
      .toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);
  });

  it('挪完评估还是装不下 → XHS 那份接着挪（两个引用键都留在 push 上）', async () => {
    const writeState = vi.fn().mockResolvedValue({ upserted: 1, skipped: 0, deleted: 0 });
    const payload = pushWith(8) as any;
    payload.metadata.amsgEmotionUpdate = `{"changed":true,"innerState":"${'想'.repeat(300)}"}`;

    const out = await offloadOversizedPush(payload, writeState, CHAR_ID, CLIENT_TASK_ID);

    expect(writeState).toHaveBeenCalledTimes(2);
    const meta = (out.metadata ?? {}) as Record<string, unknown>;
    expect(meta.amsgEmotionRef).toBe(amsgEmotionUpdateKey(CLIENT_TASK_ID));
    expect(meta.xhsSessionRef).toBe(amsgXhsSessionKey(CLIENT_TASK_ID));
    expect(meta.directives).toHaveLength(8);
  });
});

// 服务端工具循环的编排：跑完一个工具之后跟模型说什么，以及重复调用怎么办。
// 这段是「amsg2 和前台行为对齐」的落点——前台每次回喂都明说「别再输出这个标签了」，
// worker 以前只回裸 JSON，模型看不出这一步已经做完，提示词里有句常驻的「先去查 X」
// 就会每轮照做、跑满上限，然后 AGENTIC_LOOP_EXCEEDED、任务不出清、下一分钟整条重跑。
describe('executeToolCalls 的工具编排', () => {
  const toolCall = (id: string, name: string, args: Record<string, unknown>) => ({
    id,
    function: { name, arguments: JSON.stringify(args) },
  });

  /** 造一个跑到 executeToolCalls 那一步的 sessionCtx（scratch.fire 由 onBeforeFire 挂好）。 */
  const readySession = async () => {
    const { ctx, scratch } = makeCtx({});
    await amsgHooks.onBeforeFire(ctx);
    return { sessionId: 'sess_task_42', scratch } as any;
  };

  it('回喂的不是裸 JSON，而是带「别重复」引导的一段话', async () => {
    const session = await readySession();
    const [out] = await amsgHooks.executeToolCalls(
      [toolCall('c1', 'recall', { year: '2026', month: '06' })],
      session,
    );
    expect(out.content).not.toMatch(/^\{/);        // 不是裸 JSON
    expect(out.content).toContain('不要再来一遍');
    expect(out.content).toContain('调取某个月的记忆');
  });

  it('同名同参第二次直接打回，不再真跑一遍工具', async () => {
    const session = await readySession();
    const call = toolCall('c1', 'recall', { year: '2026', month: '06' });
    await amsgHooks.executeToolCalls([call], session);
    const [second] = await amsgHooks.executeToolCalls(
      [{ ...call, id: 'c2' }],
      session,
    );
    expect(second.content).toContain('没有再执行');
  });

  // 闸只拦「完全一样」的调用。换个月份是正当的多轮使用，拦了就是把能力砍了。
  it('换了参数照常放行——多轮能力不受影响', async () => {
    const session = await readySession();
    await amsgHooks.executeToolCalls(
      [toolCall('c1', 'recall', { year: '2026', month: '06' })],
      session,
    );
    const [other] = await amsgHooks.executeToolCalls(
      [toolCall('c2', 'recall', { year: '2026', month: '07' })],
      session,
    );
    expect(other.content).not.toContain('没有再执行');
  });

  it('状态查询中间执行过动作后允许再次查询——游戏流程不会被历史去重误杀', async () => {
    const session = await readySession();
    await amsgHooks.executeToolCalls(
      [toolCall('c1', 'recall', { year: '2026', month: '06' })],
      session,
    );
    await amsgHooks.executeToolCalls(
      [toolCall('c2', 'recall', { year: '2026', month: '07' })],
      session,
    );
    const [afterAction] = await amsgHooks.executeToolCalls(
      [toolCall('c3', 'recall', { year: '2026', month: '06' })],
      session,
    );
    expect(afterAction.content).not.toContain('没有再执行');

    const [immediateRepeat] = await amsgHooks.executeToolCalls(
      [toolCall('c4', 'recall', { year: '2026', month: '06' })],
      session,
    );
    expect(immediateRepeat.content).toContain('没有再执行');
  });

  it('参数字段顺序变了仍算同一次调用', async () => {
    const session = await readySession();
    await amsgHooks.executeToolCalls(
      [toolCall('c1', 'recall', { year: '2026', month: '06' })],
      session,
    );
    const [reordered] = await amsgHooks.executeToolCalls(
      [toolCall('c2', 'recall', { month: '06', year: '2026' })],
      session,
    );
    expect(reordered.content).toContain('没有再执行');
  });

  // 轮次快用完了还在请求工具，上游会抛 AGENTIC_LOOP_EXCEEDED：这次攒的旁白全丢、任务
  // 不出清、下一分钟整条从头重跑。先在回喂里说一声，模型自己收尾最省。
  // 收尾提示与本地工具循环共用同一句（utils/toolLoopFinalRound.ts）。
  it('倒数第二轮的回喂末尾加上共用的收尾提示', async () => {
    const session = await readySession();
    const [out] = await amsgHooks.executeToolCalls(
      [toolCall('c1', 'recall', { year: '2026', month: '06' })],
      { ...session, iteration: DEFAULT_TOOL_ITERATIONS - 2 },
    );
    expect(out.content.endsWith(`\n${TOOL_LOOP_FINAL_ROUND_PROMPT}`)).toBe(true);
  });

  it('还早的轮次不加那句话（别一上来就催着收尾）', async () => {
    const session = await readySession();
    const [out] = await amsgHooks.executeToolCalls(
      [toolCall('c1', 'recall', { year: '2026', month: '06' })],
      { ...session, iteration: 0 },
    );
    expect(out.content).not.toContain(TOOL_LOOP_FINAL_ROUND_PROMPT);
  });
});

// 轮次预算：worker 判「这是最后一轮了」用的数必须和上游真正跑的轮数是同一个，
// 否则不是提前一轮白收尾、就是照旧撞上 AGENTIC_LOOP_EXCEEDED。
describe('轮次上限与上游共用同一个数', () => {
  const sessionCtx = (scratch: Record<string, unknown>, llmOutputText: string, iteration: number) => ({
    sessionId: 'sess_task_42',
    taskId: 42,
    taskUuid: TASK_UUID,
    llmResponse: {},
    llmOutputText,
    contactName: 'Nyah',
    metadata: { charId: CHAR_ID, amsgMode: 'auto' },
    scratch,
    readState: async () => [],
    iteration,
  }) as any;

  it('onBeforeFire 把轮次上限显式回传给上游', async () => {
    const { ctx } = makeCtx({});
    const result = await amsgHooks.onBeforeFire(ctx) as { maxToolIterations?: number };
    expect(result.maxToolIterations).toBe(DEFAULT_TOOL_ITERATIONS);
  });

  it('最后一轮还想调工具 → 直接收尾，不把 tool-request 交回上游', async () => {
    const { ctx, scratch } = makeCtx({});
    await amsgHooks.onBeforeFire(ctx);

    const first = await amsgHooks.onLLMOutput(
      sessionCtx(scratch, '我先想想六月的事。\n[[RECALL: 2026-06]]', 0)) as any;
    expect(first.decision).toBe('tool-request');

    const last = await amsgHooks.onLLMOutput(
      sessionCtx(scratch, '再查一次。\n[[RECALL: 2026-07]]', DEFAULT_TOOL_ITERATIONS - 1)) as any;
    expect(last.decision).toBe('finish');
    expect(last.pushPayloads.map((p: any) => p.message).join('\n')).toContain('我先想想六月的事');
  });
});

// 云端生成的思考链要跟着回复一起回到客户端，否则聊天走即时对话这条路时思考链卡片整个缺席
// （用户开着「显示思考链」，本地路径有、云端路径没有，看上去就是角色这次没想）。
// 它挂在**第一条** push 的 metadata 上：卡片渲染在第一条气泡上，收侧也只在
// messageIndex<=1 时认领。
describe('云端思考链随首条 push 回客户端', () => {
  const CLIENT_TASK_ID = 'client-task-reasoning';
  const CHAT_MESSAGES = [
    { role: 'system', content: '你是 Nyah。' },
    { role: 'user', content: '在吗' },
  ];
  /** 两段正文 → 两条 push，才验得出「只挂第一条」。 */
  const TWO_SEGMENT_OUTPUT = '在的。\n怎么啦？';

  afterEach(() => vi.unstubAllGlobals());

  /** 一轮 LLM：正文 + 可选的思考（放在哪个响应字段里也能挑）。 */
  interface Round {
    output: string;
    message?: Record<string, unknown>;
    reasoning?: string;
    /** 思考放哪个字段，默认 reasoning_content。 */
    field?: 'reasoning_content' | 'reasoning' | 'thinking';
  }

  /**
   * 跑一次即时对话的 fire，可以连喂好几轮（工具循环）；返回最后一轮的 decision。
   * 走即时对话是因为思考链只在这条路回传——定时任务那条见下面单独一条用例。
   */
  /** 最近一次 instantFire 用的 store：要看旁路存储写了什么的用例从这里读。 */
  let lastInstantStore: ReturnType<typeof makeFireStore> | null = null;
  const instantFire = async (rounds: Round[], extraMeta: Record<string, unknown> = {}) => {
    const store = makeFireStore(CHAT_MESSAGES);
    lastInstantStore = store;
    const scratch: Record<string, unknown> = {};
    const metadata = {
      charId: CHAR_ID,
      amsgClientTaskId: CLIENT_TASK_ID,
      amsgMode: 'instant',
      amsgInstantChat: true,
      ...extraMeta,
    };
    await amsgHooks.onBeforeFire({
      task: {
        id: FIRE_TASK_ID, uuid: TASK_UUID, contactName: 'Nyah', recurrenceType: 'none',
        nextSendAt: FIRE_NEXT_SEND_AT, metadata,
      },
      userId: 'u1',
      readState: store.readState,
      writeState: store.writeState,
      now: NOW,
      scratch,
    } as any);

    let decision: any;
    for (const [iteration, round] of rounds.entries()) {
      decision = await amsgHooks.onLLMOutput({
        sessionId: `sess_task_${FIRE_TASK_ID}@1`, taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
        llmResponse: {
          choices: [{
            message: {
              content: round.output,
              ...(round.reasoning ? { [round.field ?? 'reasoning_content']: round.reasoning } : {}),
              ...round.message,
            },
          }],
        },
        llmOutputText: round.output, contactName: 'Nyah',
        metadata, scratch, writeState: store.writeState, iteration,
      } as any);
    }
    return decision;
  };

  // 字段名各家不一样：reasoning_content 是 deepseek-r1 / GLM 那批，OpenRouter 转出来叫
  // reasoning，还有渠道写 thinking。只认一个的话，换个渠道就静默没有卡片了。
  it.each(['reasoning_content', 'reasoning', 'thinking'] as const)(
    '响应字段 %s 里的思考 → 挂第一条 push，正文不带 <think>',
    async (field) => {
      const decision = await instantFire([{
        output: TWO_SEGMENT_OUTPUT,
        reasoning: '他这句问得很轻，先接住再问一句。',
        field,
      }]);

      expect(decision.decision).toBe('finish');
      const payloads = decision.pushPayloads as Array<Record<string, any>>;
      expect(payloads.length).toBeGreaterThanOrEqual(2);
      expect(payloads[0].metadata.amsgReasoning).toContain('先接住再问一句');
      for (const payload of payloads.slice(1)) {
        expect(payload.metadata.amsgReasoning).toBeUndefined();
      }
      expect(JSON.stringify(payloads)).not.toContain('<think>');
    },
  );

  it('只有正文内联 <think> 的模型也拿得到（正文照旧剥干净）', async () => {
    const decision = await instantFire([{ output: '<think>他好像有点累了。</think>在的。\n怎么啦？' }]);

    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads.length).toBeGreaterThanOrEqual(2);
    expect(payloads[0].metadata.amsgReasoning).toContain('他好像有点累了');
    for (const payload of payloads.slice(1)) {
      expect(payload.metadata.amsgReasoning).toBeUndefined();
    }
    expect(payloads.map((p) => p.message)).toEqual(['在的。', '怎么啦？']);
    expect(JSON.stringify(payloads)).not.toContain('<think>');
  });

  it.each([
    {content:[{text:'摘要',thought:true},{type:'text',text:'你好'}]},
    {content:'你好',reasoning_content:'',reasoning_details:[{type:'reasoning.summary',summary:'摘要'}]},
  ])('structured thoughts stay out of push messages', async message => {
    const decision=await instantFire([{output:'摘要你好',message}]);
    expect(decision.decision).toBe('finish');
    expect(decision.pushPayloads.map((p:any)=>p.message)).toEqual(['你好']);
    expect(decision.pushPayloads[0].metadata.amsgReasoning).toBe('摘要');
  });

  it('captures a trailing unfinished block without pushing it', async () => {
    const decision=await instantFire([{output:'<think>前半段</think>你好<thinking>后半段'}]);
    expect(decision.decision).toBe('finish');
    expect(decision.pushPayloads.map((p:any)=>p.message)).toEqual(['你好']);
    expect(decision.pushPayloads[0].metadata.amsgReasoning).toBe('前半段\n\n后半段');
  });

  it('does not use SDK fallback thinking as a missing answer', async () => {
    const decision=await instantFire([{output:'只有思考没有回答',message:{content:null,reasoning:'只有思考没有回答'}}]);
    expect(decision.decision).toBe('skip-push');
    expect(decision.pushPayloads).toBeUndefined();
  });

  // 工具循环一次 fire 跑好几轮，每轮都有自己的思考。留最后一轮的：用户看到的正文就是
  // 那一轮写的，配上「我先去查一下」的中间轮思考等于答非所问。
  it('多轮工具循环 → 留下产出正文那一轮的思考', async () => {
    const decision = await instantFire([
      { output: '等我想想。\n[[RECALL: 2026-06]]', reasoning: '第一轮：先去翻六月的记忆。' },
      { output: '想起来了，那天你说想去看海。', reasoning: '第二轮：翻到了那天的事，说给他听。' },
    ]);

    expect(decision.decision).toBe('finish');
    const meta = decision.pushPayloads[0].metadata;
    expect(meta.amsgReasoning).toContain('第二轮');
    expect(meta.amsgReasoning).not.toContain('第一轮');
  });

  // 「留最后一轮的」包括最后一轮没思考的情形：这时候一个字段都不挂。拿中间轮那句
  // 「我先去查一下」顶上的话，卡片里写的是查资料，正文说的是看海。
  it('最后一轮没思考 → 中间轮那句不许顶上来', async () => {
    const decision = await instantFire([
      { output: '等我想想。\n[[RECALL: 2026-06]]', reasoning: '第一轮：先去翻六月的记忆。' },
      { output: '想起来了，那天你说想去看海。' },
    ]);

    expect(decision.decision).toBe('finish');
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgReasoning).toBeUndefined();
    }
  });

  it('工具轮已说完话、续写收尾轮留空结束 → 保留真正写出正文那一轮的心象', async () => {
    const decision = await instantFire([
      { output: '好呀，早点睡，晚安～\n[[RECALL: 2026-06]]', reasoning: '他困了，先哄他睡。' },
      { output: '', reasoning: '前面已经说完了，留空结束。' },
    ]);

    expect(decision.decision).toBe('finish');
    expect(decision.pushPayloads.map((p: any) => p.message)).toEqual(['好呀，早点睡，晚安～']);
    expect(decision.pushPayloads[0].metadata.amsgReasoning).toBe('他困了，先哄他睡。');
  });

  // 定时任务这条路的 prompt 是 renderFirePack 现拼的，没有「心象」那段提示词，模型的
  // thinking 就是原始推理腔（「用户三小时没说话了，我应该……」）。那个当心象卡片放出去
  // 是穿帮，所以这道门先只对即时对话开。
  it('定时任务的那份思考不回传（没有心象提示词，推理腔不当心象）', async () => {
    const { decision } = await runFire(makeFireStore(), {
      metadata: {
        amsgClientTaskId: CLIENT_TASK_ID,
        amsgMode: 'auto',
        amsgTaskInstruction: '想到什么说什么',
      },
      llmOutput: TWO_SEGMENT_OUTPUT,
      llmResponse: {
        choices: [{
          message: {
            content: TWO_SEGMENT_OUTPUT,
            reasoning_content: '用户三小时没说话了，我应该主动关心一下。',
          },
        }],
      },
    });

    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads.length).toBeGreaterThanOrEqual(2);
    for (const payload of payloads) {
      expect(payload.metadata.amsgReasoning).toBeUndefined();
    }
    expect(JSON.stringify(payloads)).not.toContain('我应该主动关心');
  });

  // 只有一段正文时，思考链（挂第一条）和情绪评估（挂最后一条）落在同一条 push 上。
  // 两次挂载各自 spread 一遍 metadata，谁把谁盖掉都是静默的：要么没有心象卡片、
  // 要么情绪永远不更新，而日志上什么都看不出来。
  it('只有一条 push 时思考链和情绪评估同时挂上，谁也不盖谁', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '{"changed":true,"buffs":[]} EVAL-RAW-MARKER' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const decision = await instantFire(
      [{ output: '在的。', reasoning: '他终于开口了。' }],
      {
        amsgEmotionEval: {
          prompt: '你是一个角色情绪分析系统。',
          api: { baseUrl: 'https://eval.example.com/v1', apiKey: 'sk-eval', model: 'eval-mini' },
        },
      },
    );

    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads).toHaveLength(1);
    const meta = payloads[0].metadata;
    expect(meta.amsgReasoning).toContain('他终于开口了');
    expect(meta.amsgEmotionUpdate).toContain('EVAL-RAW-MARKER');
    expect(meta.amsgEmotionDone).toBe(true);
  });

  // SAR 临时模块生效时模型回的是一个信封。worker 要在分段之前拆开：只有真意进分段，
  // 外显逐段挂回、横幅跟着换，快照和用户外显只随最后一条回去（线协议见
  // plans/amsg2-instant-chat-contract.md 的「push metadata 扩展字段」）。
  describe('SAR 信封', () => {
    const SAR_SNAPSHOT = {
      v: 1,
      character: { runId: 'run-c', moduleId: 'mod-c', moduleTitle: '反话模块', target: 'character', phase: 'active' },
      user: { runId: 'run-u', moduleId: 'mod-u', moduleTitle: '夹子音', target: 'user', phase: 'active' },
      events: [{
        version: 1, runId: 'run-c', moduleId: 'mod-c', moduleTitle: '反话模块', target: 'character',
        source: 'user', phase: 'active', moment: 'active',
      }],
      userMessageId: 11,
      userSurfaceTargetIds: [11],
      reroll: false,
    };
    const sarOutput = (userSurface: string) => [
      '<SAR_MODULE_OUTPUT>',
      '<CHAR_TRUE>\n想你了。\n早点睡\n</CHAR_TRUE>',
      '<CHAR_SURFACE>\n一点都不想你。\n熬通宵吧\n</CHAR_SURFACE>',
      `<USER_SURFACE>\n${userSurface}\n</USER_SURFACE>`,
      '</SAR_MODULE_OUTPUT>',
    ].join('\n');

    it('任务带 amsgSar → 只有真意成 push，外显逐段挂上、横幅用外显，快照与用户外显只在末条', async () => {
      const decision = await instantFire(
        [{ output: sarOutput('人家好想你嘛～') }],
        { amsgSar: SAR_SNAPSHOT },
      );

      expect(decision.decision).toBe('finish');
      const payloads = decision.pushPayloads as Array<Record<string, any>>;
      expect(payloads.map((p) => p.message)).toEqual(['想你了。', '早点睡']);
      expect(JSON.stringify(payloads.map((p) => [p.message, p.notification])))
        .not.toMatch(/SAR_MODULE_OUTPUT|CHAR_TRUE|CHAR_SURFACE|USER_SURFACE/);
      expect(payloads.map((p) => p.metadata.amsgSarSurface?.surface)).toEqual(['一点都不想你。', '熬通宵吧']);
      expect(payloads[0].metadata.amsgSarSurface.runId).toBe('run-c');
      // 通知策略照常叠上去，但横幅正文还是外显，不被覆盖回真意。
      expect(payloads.map((p) => p.notification.body)).toEqual(['一点都不想你。', '熬通宵吧']);
      expect(payloads[0].notification.tag).toBe(`amsg-instant-${CHAR_ID}`);

      expect(payloads[0].metadata.amsgSar).toBeUndefined();
      expect(payloads[0].metadata.amsgSarUserSurface).toBeUndefined();
      expect(payloads[1].metadata.amsgSar).toEqual(SAR_SNAPSHOT);
      expect(payloads[1].metadata.amsgSarUserSurface).toBe('人家好想你嘛～');
    });

    it('用户外显撑爆一条 push → 旁路存到 sar_user_surface:<clientTaskId>，末条只留 amsgSarUserSurfaceRef', async () => {
      const longSurface = '人家真的好想好想你'.repeat(200);
      const decision = await instantFire(
        [{ output: sarOutput(longSurface) }],
        { amsgSar: SAR_SNAPSHOT },
      );

      expect(decision.decision).toBe('finish');
      const payloads = decision.pushPayloads as Array<Record<string, any>>;
      const last = payloads[payloads.length - 1].metadata;
      const key = `sar_user_surface:${CLIENT_TASK_ID}@1784980800000`;
      expect(last.amsgSarUserSurfaceRef).toBe(key);
      expect(last.amsgSarUserSurface).toBeUndefined();
      expect(lastInstantStore?.rows.get(key)).toBe(longSurface);
      // 挪的顺序里快照排在用户外显前面：用户外显都得挪了，快照已经先挪走了。
      expect(last.amsgSarRef).toBe(`sar_snapshot:${CLIENT_TASK_ID}@1784980800000`);
      expect(last.amsgSar).toBeUndefined();
      expect(JSON.parse(lastInstantStore!.rows.get(`sar_snapshot:${CLIENT_TASK_ID}@1784980800000`)!)).toEqual(SAR_SNAPSHOT);
      for (const payload of payloads) {
        expect(new TextEncoder().encode(JSON.stringify(payload)).length)
          .toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);
      }
    });

    // SAR 回合一条 push 要同时装真意、外显横幅、外显 meta、快照，长台词很容易超 4KB。
    // 每条 push 的外显 meta 各自可挪，键里带段序号——同一轮几条不能互相覆盖。
    it('外显 meta 撑爆 push → 按段号分别旁路到 sar_surface:<clientTaskId>:<i>，各条只留 amsgSarSurfaceRef', async () => {
      const truthA = '真'.repeat(700);
      const truthB = '意'.repeat(700);
      const surfaceA = '外'.repeat(700);
      const surfaceB = '显'.repeat(700);
      const output = [
        '<SAR_MODULE_OUTPUT>',
        `<CHAR_TRUE>\n${truthA}\n${truthB}\n</CHAR_TRUE>`,
        `<CHAR_SURFACE>\n${surfaceA}\n${surfaceB}\n</CHAR_SURFACE>`,
        '</SAR_MODULE_OUTPUT>',
      ].join('\n');
      const decision = await instantFire([{ output }], { amsgSar: SAR_SNAPSHOT });

      expect(decision.decision).toBe('finish');
      const payloads = decision.pushPayloads as Array<Record<string, any>>;
      expect(payloads.map((p) => p.message)).toEqual([truthA, truthB]);
      const keys = [0, 1].map((i) => `sar_surface:${CLIENT_TASK_ID}@1784980800000:${i}`);
      payloads.forEach((payload, i) => {
        expect(payload.metadata.amsgSarSurface).toBeUndefined();
        expect(payload.metadata.amsgSarSurfaceRef).toBe(keys[i]);
        expect(new TextEncoder().encode(JSON.stringify(payload)).length)
          .toBeLessThanOrEqual(MAX_PUSH_PAYLOAD_BYTES);
      });
      expect(JSON.parse(lastInstantStore!.rows.get(keys[0])!).surface).toBe(surfaceA);
      expect(JSON.parse(lastInstantStore!.rows.get(keys[1])!).surface).toBe(surfaceB);
      // 横幅截短了，但仍是外显。
      expect(payloads[0].notification.body.startsWith('外外外')).toBe(true);
    });

    it('amsgSar 形状不对 → 当没有：不拆信封也不回传', async () => {
      const decision = await instantFire(
        [{ output: '直接说话。\n不带信封' }],
        { amsgSar: { ...SAR_SNAPSHOT, v: 2 } },
      );
      const payloads = decision.pushPayloads as Array<Record<string, any>>;
      expect(payloads.map((p) => p.message)).toEqual(['直接说话。', '不带信封']);
      for (const payload of payloads) expect(payload.metadata.amsgSar).toBeUndefined();
    });
  });
});

// 即时对话这一轮在云端跑过哪些工具，要跟着回复一起回到客户端，气泡底下才画得出那行灰字
// （「调用了工具：搜索网页 ×2」）。本地那条路全程有搜索状态条，云端这条路全程静默——
// 不带这份的话，角色突然知道了今天的新闻，用户看不出这是查来的。
// 它挂在**最后一条** push 上：跟正文一起收尾，用户读完才看到痕迹。
// 线上传的是原始工具名 + 次数，翻译成人话是客户端的事（见 utils/amsgToolTrace.ts）。
describe('云端工具痕迹随末条 push 回客户端', () => {
  const CLIENT_TASK_ID = 'client-task-tooltrace';
  const CHAT_MESSAGES = [
    { role: 'system', content: '你是 Nyah。' },
    { role: 'user', content: '今天有什么新闻' },
  ];
  /** 两段正文 → 两条 push，才验得出「只挂最后一条」。 */
  const TWO_SEGMENT_OUTPUT = '我看了下。\n没什么大事。';

  const toolCall = (id: string, name: string, args: Record<string, unknown>) => ({
    id,
    function: { name, arguments: JSON.stringify(args) },
  });

  /**
   * 跑一次 fire：onBeforeFire → 依次执行工具 → onLLMOutput 收尾，返回 decision。
   *
   * 一次网络请求都不发也能验完整条：这套夹具里 recall 读 tool_pack 里那份记忆（真跑了，
   * 只是没查到）、web_search 缺 key 直接打回（压根没跑）、排程走注进去的 scheduleTask 桩。
   */
  const fireWithTools = async (opts: {
    instant: boolean;
    tools: Array<{ name: string; args: Record<string, unknown> }>;
    /** 给了才注入取消能力（不给的话取消工具会以 not_supported 打回，测不出别的）。 */
    cancelTask?: (uuid: string) => Promise<{ cancelled: boolean }>;
  }) => {
    const store = makeFireStore(opts.instant ? CHAT_MESSAGES : undefined);
    const scratch: Record<string, unknown> = {};
    const scheduleTask = async (o: any) => ({
      created: true as const, id: 7, uuid: o.uuid, nextSendAt: o.firstSendTime,
    });
    const cancelTask = opts.cancelTask;
    const metadata = {
      charId: CHAR_ID,
      amsgClientTaskId: CLIENT_TASK_ID,
      ...(opts.instant
        ? { amsgMode: 'instant', amsgInstantChat: true }
        : { amsgMode: 'auto', amsgTaskInstruction: '想到什么说什么' }),
    };
    await amsgHooks.onBeforeFire({
      task: {
        id: FIRE_TASK_ID, uuid: TASK_UUID, contactName: 'Nyah', recurrenceType: 'none',
        nextSendAt: FIRE_NEXT_SEND_AT, metadata,
      },
      userId: 'u1',
      readState: store.readState,
      writeState: store.writeState,
      now: NOW,
      scratch,
      scheduleTask,
    } as any);

    for (const [i, tool] of opts.tools.entries()) {
      await amsgHooks.executeToolCalls(
        [toolCall(`c${i}`, tool.name, tool.args)],
        {
          sessionId: `sess_task_${FIRE_TASK_ID}@1`, scratch, iteration: 0,
          scheduleTask, cancelTask,
        } as any,
      );
    }

    return await amsgHooks.onLLMOutput({
      sessionId: `sess_task_${FIRE_TASK_ID}@1`, taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      llmResponse: {}, llmOutputText: TWO_SEGMENT_OUTPUT, contactName: 'Nyah',
      metadata, scratch, writeState: store.writeState, iteration: 1, scheduleTask,
    } as any) as any;
  };

  // 排程工具校验 send_at 用的是真实时钟（executeToolCalls 传的是 Date.now()，不是
  // ctx.now），所以这里必须相对**现在**取未来时刻——照夹具里那个固定的 NOW 算的话，
  // 这次排程会被 send_at_too_soon 打回，测的就不是「排成功的调用记进痕迹」了。
  const SEND_AT = new Date(Date.now() + 90 * 60_000).toISOString();

  it('同一个工具跑了两次 → 按第一次出现的顺序压成名字 + 次数，只挂最后一条', async () => {
    const decision = await fireWithTools({
      instant: true,
      tools: [
        { name: 'recall', args: { year: '2026', month: '06' } },
        { name: 'schedule_active_message', args: { send_at: SEND_AT } },
        { name: 'recall', args: { year: '2026', month: '07' } },
      ],
    });

    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads.length).toBeGreaterThanOrEqual(2);
    const lastMeta = payloads[payloads.length - 1].metadata;
    expect(lastMeta.amsgToolTrace).toEqual([
      { name: 'recall', count: 2 },
      { name: 'schedule_active_message', count: 1 },
    ]);
    for (const payload of payloads.slice(0, -1)) {
      expect(payload.metadata.amsgToolTrace).toBeUndefined();
    }
  });

  // 这行灰字要防的就是「角色说了句我查过」而其实什么都没发生。没配 key / 连不上 /
  // 服务器没开机的调用一个请求都没发出去，记进痕迹等于自己造了个新的穿帮点。
  it('没配就没跑的调用不算数（web_search 缺 key，一个请求都没发）', async () => {
    const decision = await fireWithTools({
      instant: true,
      tools: [{ name: 'web_search', args: { query: '今天的新闻' } }],
    });

    expect(decision.decision).toBe('finish');
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgToolTrace).toBeUndefined();
    }
  });

  // 「跑了没查到」跟「压根没跑」是两回事：前者角色说「我翻了下没找到」是实话，
  // 痕迹也该记上——它是真去翻了。
  it('跑了但没查到东西的照样算', async () => {
    const decision = await fireWithTools({
      instant: true,
      // 夹具里 memories 是空的 → recall 返回 no_logs（跑到了，只是这个月没东西）
      tools: [{ name: 'recall', args: { year: '2026', month: '06' } }],
    });

    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads[payloads.length - 1].metadata.amsgToolTrace)
      .toEqual([{ name: 'recall', count: 1 }]);
  });

  // 被打回的调用同样不算。排程 / 取消 / 改期的打回码（no_tasks、task_not_found、
  // ambiguous_task、unanswered_limit…）都不在 neverRan 那个集合里，照它筛的话这些会被
  // 当成「跑起来了」记进痕迹——于是取消失败的那次也在气泡底下写一行「调用了工具：
  // 取消排好的消息」，用户据此以为排程没了，而那条任务原封不动到点照响。
  it('被打回的取消不算数（远端一次都没调，什么都没改）', async () => {
    const cancelTask = vi.fn(async () => ({ cancelled: true }));
    const decision = await fireWithTools({
      instant: true,
      cancelTask,
      // 这个角色现在一条排程都没挂着 → no_tasks 打回
      tools: [{ name: 'cancel_active_message', args: { task_id: 'nosuch12' } }],
    });

    expect(decision.decision).toBe('finish');
    expect(cancelTask, '连远端都没调，更没改动任何东西').not.toHaveBeenCalled();
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgToolTrace).toBeUndefined();
    }
  });

  it('被打回的排程不算数（send_at 太近，一条任务都没建）', async () => {
    const decision = await fireWithTools({
      instant: true,
      tools: [{
        name: 'schedule_active_message',
        args: { send_at: new Date(Date.now() + 10_000).toISOString() },
      }],
    });

    expect(decision.decision).toBe('finish');
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgToolTrace).toBeUndefined();
    }
  });

  it('这一轮一个工具都没跑 → 一个字段都不挂（气泡底下不该凭空多一行）', async () => {
    const decision = await fireWithTools({ instant: true, tools: [] });

    expect(decision.decision).toBe('finish');
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgToolTrace).toBeUndefined();
    }
  });

  // 定时任务那条路的气泡是凭空冒出来的（用户没在等这一轮），底下再挂一行「调用了工具」
  // 等于把后台实现摊开给用户看。这行灰字先只给即时对话。
  it('定时任务那条路不带痕迹', async () => {
    const decision = await fireWithTools({
      instant: false,
      tools: [{ name: 'recall', args: { year: '2026', month: '06' } }],
    });

    expect(decision.decision).toBe('finish');
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgToolTrace).toBeUndefined();
    }
  });
});

// 通用 MCP 的执行环节：worker 直连用户自己配的服务器（服务端 fetch 没有 CORS，
// 不经代理）。这里钉三件事——真的打到了配置里那个地址并带上凭据、同一次 fire 内
// 握手只做一次、以及任何失败都以 ok:false 回喂而不是把整条 fire 炸掉。
describe('runMcpFireTool', () => {
  const probe: McpFireServer = {
    id: 's1',
    name: '探针',
    url: 'https://probe.example.com/mcp',
    token: 'tok-1',
    tools: [{ name: 'get_secret', inputSchema: { type: 'object', properties: {} } }],
  };
  // maxNameLen 与 onBeforeFire 一致（给前缀留位）。
  const stashFragment = () => ({
    mcpResolve: buildMcpNameMap([probe], { maxNameLen: MCP_FIRE_NAME_BUDGET }),
    mcpSessions: new Map(),
    mcpSpentMs: 0,
  });

  const rpcOk = (id: number, result: unknown) => new Response(
    JSON.stringify({ jsonrpc: '2.0', id, result }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );

  afterEach(() => vi.unstubAllGlobals());

  it('握手 + tools/call 直连 server.url，带 Bearer，结果 ok', async () => {
    const seen: Array<{ url: string; body: any; auth: string | null }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any) => {
      const body = JSON.parse(init.body);
      seen.push({ url: String(input), body, auth: new Headers(init.headers).get('Authorization') });
      if (body.method === 'initialize') {
        return rpcOk(body.id, { protocolVersion: '2025-11-25', capabilities: {}, serverInfo: { name: 'p', version: '1' } });
      }
      if (String(body.method).startsWith('notifications/')) return new Response(null, { status: 202 });
      return rpcOk(body.id, { content: [{ type: 'text', text: '暗号 MARKER-123' }] });
    }));

    const result = await runMcpFireTool(stashFragment(), 'mcp__get_secret', {});

    expect(result).toMatchObject({ ok: true });
    expect(JSON.stringify(result)).toContain('MARKER-123');
    expect(seen.every((s) => s.url.startsWith('https://probe.example.com/mcp'))).toBe(true);
    expect(seen.every((s) => s.auth === 'Bearer tok-1')).toBe(true);
    expect(seen.map((s) => s.body.method)).toEqual(['initialize', 'notifications/initialized', 'tools/call']);
  });

  // 会话挂在单次 fire 的 stash 上；一次 fire 最多五轮，每轮都重握手就是白烧往返。
  it('同一 fire 内第二次调用复用 session（不重复握手）', async () => {
    let handshakes = 0;
    vi.stubGlobal('fetch', vi.fn(async (_: any, init: any) => {
      const body = JSON.parse(init.body);
      if (body.method === 'initialize') {
        handshakes++;
        return rpcOk(body.id, { protocolVersion: '2025-11-25', capabilities: {}, serverInfo: { name: 'p', version: '1' } });
      }
      if (String(body.method).startsWith('notifications/')) return new Response(null, { status: 202 });
      return rpcOk(body.id, { content: [{ type: 'text', text: 'x' }] });
    }));

    const stash = stashFragment();
    await runMcpFireTool(stash, 'mcp__get_secret', {});
    await runMcpFireTool(stash, 'mcp__get_secret', { a: 1 });

    expect(handshakes).toBe(1);
  });

  it('未配置的工具名 → ok:false 而不是抛错（回喂给模型圆场）', async () => {
    const result = await runMcpFireTool(stashFragment(), 'mcp__nope', {});
    expect(result).toMatchObject({ ok: false, reason: 'unknown_tool' });
  });

  it('服务器错误 → ok:false 带原因（不炸 fire 链）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 500 })));
    const result = await runMcpFireTool(stashFragment(), 'mcp__get_secret', {});
    expect(result).toMatchObject({ ok: false, reason: 'mcp_error', source: '探针' });
  });

  // 单次超时之外还有一条全 fire 共享的总预算：native FC 一轮能吐好几个调用，
  // executeToolCalls 串行 await，只卡单次的话 25s × N 照样能顶穿 240s 总预算，
  // 那就是 AGENTIC_LOOP_EXCEEDED、任务不出清、下一分钟整条从头重跑。
  it('预算用尽 → 直接 ok:false 早退，一个请求都不发', async () => {
    const fetchSpy = vi.fn(async () => new Response('never', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    const stash = { ...stashFragment(), mcpSpentMs: 120_000 };
    const result = await runMcpFireTool(stash, 'mcp__get_secret', {});

    expect(result).toMatchObject({ ok: false, reason: 'mcp_budget_exhausted', source: '探针' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('调用完把耗时记进 mcpSpentMs（后续调用才知道还剩多少）', async () => {
    // 假时钟：只在服务器回 tools/call 结果那一刻往前拨 700ms，模拟这次调用真的花了这么久。
    // 不用真等，也不受「这段代码一共读了几次 Date.now」影响。
    let clock = 1_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    vi.stubGlobal('fetch', vi.fn(async (_: any, init: any) => {
      const body = JSON.parse(init.body);
      if (body.method === 'initialize') {
        return rpcOk(body.id, { protocolVersion: '2025-11-25', capabilities: {}, serverInfo: { name: 'p', version: '1' } });
      }
      if (String(body.method).startsWith('notifications/')) return new Response(null, { status: 202 });
      clock += 700;
      return rpcOk(body.id, { content: [{ type: 'text', text: 'x' }] });
    }));

    const stash = stashFragment();
    await runMcpFireTool(stash, 'mcp__get_secret', {});
    nowSpy.mockRestore();

    expect(stash.mcpSpentMs).toBe(700);
  });
});

// 回归守卫：主动消息的多轮连续性。
//
// fire_pack 的【最近对话上下文】停在「用户最后一次聊天」那一刻，用户离线期间不会刷新。
// 没有这条回写链的话，连着触发两次，角色第二次读到的上下文与第一次逐字一样——它不知道
// 自己刚说过什么，只会把同一句话换个说法再发一遍，而且全程不报错，静默退化成单轮。
// 下面这组用例是端到端的：真的跑两次 fire，第二次的 prompt 里必须出现第一次发的正文。
describe('self_log — 角色自述回写', () => {
  const CLIENT_TASK_ID = 'client-task-1';

  /** 带自述槽位的 fire_pack（当前客户端打的包长这样）。 */
  const slottedFirePack = (builtAt: number = PACK_BUILT_AT) => JSON.stringify({
    v: FIRE_PACK_VERSION,
    template: `【最近对话上下文】\n用户：先睡了${AMSG_SLOT_SELF_LOG}\n\n【本次任务】\n${AMSG_SLOT_TASK_INSTRUCTION}`,
    lastUserMessageAt: null,
    tzId: 'Asia/Shanghai',
    userTzId: 'Asia/Shanghai',
    targetName: '小明',
    builtAt,
    pendingTasks: [],
    scene: null,
    selfScheduleEnabled: true,
  });

  /** 会真的记住写入的假 client_state：第二次 fire 靠它读回第一次写下的自述。 */
  const makeStore = (firePack: string) => {
    const rows = new Map<string, string>([
      [AMSG_FIRE_PACK_KEY, firePack],
      [AMSG_TOOL_PACK_KEY, toolPackValue],
    ]);
    let writeFails = false;
    const readState = vi.fn(async (namespace: string) => (
      namespace.startsWith('amsg:char:')
        ? [...rows].map(([key, value]) => ({ key, value }))
        : [{ key: AMSG_TOOL_CONFIG_KEY, value: toolConfigValue }]
    ));
    const writeState = vi.fn(async (
      _namespace: string,
      entries: Array<{ key: string; value: string | null }>,
    ) => {
      if (writeFails) throw new Error('write failed');
      for (const entry of entries) {
        if (entry.value === null) rows.delete(entry.key);
        else rows.set(entry.key, entry.value);
      }
      return { upserted: entries.length, skipped: 0, deleted: 0 };
    });
    return {
      rows,
      readState,
      writeState,
      failWrites: () => { writeFails = true; },
      selfLog: () => parseSelfLog(rows.get(AMSG_SELF_LOG_KEY) ?? ''),
    };
  };

  /**
   * 跑一次完整的 fire：组 prompt → 交一段 LLM 输出 → 走完 finish → 模拟库发完推送后
   * 调 onAfterSend（amsg-server 2.6.0-next.10 的发送后回执；task 传 D1 行原样的最小
   * 子集，对号只看 id）。sentCount 缺省 = 全部段都送出去了；传数字模拟部分失败。
   * 返回这次实际发给 LLM 的 prompt，第二次调用时用它断言「接上了没有」。
   */
  const runFire = async (
    store: ReturnType<typeof makeStore>,
    opts: { sendAt: string; llmOutput: string; sentCount?: number; skipAfterSend?: boolean },
  ) => {
    const scratch: Record<string, unknown> = {};
    const fireCtx = {
      task: {
        id: 42,
        uuid: TASK_UUID,
        contactName: 'Nyah',
        recurrenceType: 'daily',
        nextSendAt: opts.sendAt,
        metadata: {
          charId: CHAR_ID,
          amsgExpirePolicy: 'force',
          amsgTaskInstruction: '想到什么说什么',
          amsgClientTaskId: CLIENT_TASK_ID,
        },
      },
      userId: 'u1',
      readState: store.readState,
      writeState: store.writeState,
      now: new Date(opts.sendAt),
      scratch,
    } as any;

    const prompt = fired(await amsgHooks.onBeforeFire(fireCtx)).messages[0].content;

    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42@1',
      taskId: 42,
      taskUuid: TASK_UUID,
      llmResponse: {},
      llmOutputText: opts.llmOutput,
      contactName: 'Nyah',
      metadata: {
        charId: CHAR_ID,
        amsgClientTaskId: CLIENT_TASK_ID,
        amsgMode: 'auto',
      },
      scratch,
      writeState: store.writeState,
    } as any) as any;

    // 上游的 onFireSettled 无论这次 fire 是发出去了、跳过了还是抛错了都会调一次，
    // 这里照着来——只在 finish 分支调的话，验不到「没正文可发时角色自排的任务还落不落账」。
    if (!opts.skipAfterSend) {
      const sent = decision.decision === 'finish';
      const total = sent ? decision.pushPayloads.length : 0;
      await amsgFireSettled({
        status: sent ? 'sent' : 'skipped',
        sentCount: sent ? (opts.sentCount ?? total) : 0,
        scratch,
        writeState: store.writeState,
      });
    }

    return { prompt, decision, scratch };
  };

  it('第二次触发能看见第一次发了什么（核心回归守卫）', async () => {
    const store = makeStore(slottedFirePack());

    const first = await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z',
      llmOutput: '刚看到楼下那只猫又来了',
    });
    expect(first.decision.decision).toBe('finish');
    expect(first.prompt, '第一次当然还没有自述').not.toContain('刚看到楼下那只猫又来了');

    const second = await runFire(store, {
      sendAt: '2026-07-25T14:00:00.000Z',
      llmOutput: '它蹲在那儿一直没走',
    });
    expect(second.prompt).toContain('刚看到楼下那只猫又来了');
    expect(second.prompt).toContain('【这之后你又发过（对方还没回）】');
    // 位置：夹在对话上下文和本次任务之间，别跑到指令后面被当成新指令读。
    expect(second.prompt.indexOf('刚看到楼下那只猫又来了'))
      .toBeLessThan(second.prompt.indexOf('想到什么说什么'));

    // 两次都记下了，第三次能一路接上去。
    expect(store.selfLog()?.entries.map((e) => e.text))
      .toEqual(['刚看到楼下那只猫又来了', '它蹲在那儿一直没走']);
  });

  it('多段消息合成一条记（用户那边是几条气泡，对角色是一次「我说了这些」）', async () => {
    const store = makeStore(slottedFirePack());
    await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z',
      llmOutput: '喂\n在吗',
    });
    expect(store.selfLog()?.entries).toHaveLength(1);
    expect(store.selfLog()?.entries[0].text).toBe('喂\n在吗');
  });

  it('同一次触发重跑（投递失败重试）不会记成两条', async () => {
    const store = makeStore(slottedFirePack());
    const sendAt = '2026-07-25T12:00:00.000Z';
    await runFire(store, { sendAt, llmOutput: '第一次生成的话' });
    await runFire(store, { sendAt, llmOutput: '重跑时生成的话' });

    const entries = store.selfLog()?.entries ?? [];
    expect(entries).toHaveLength(1);
    expect(entries[0].text, '同 id 覆盖，留最后一次真正发出去的那份').toBe('重跑时生成的话');
  });

  it('客户端传了新 fire_pack → 旧正文不再重复渲染，但连发计数保留', async () => {
    const store = makeStore(slottedFirePack());
    await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z',
      llmOutput: '刚看到楼下那只猫又来了',
    });

    // 客户端认领那条推送后重新打包上传（打脏即传）：新转写的对话记录里本来就含那条
    // 主动消息，正文不能再抄一遍；但用户并没有开口，连发计数必须留着——
    // 挂在换代上清零正是 2026-08 炸屏时连发提醒失效的回路。
    store.rows.set(AMSG_FIRE_PACK_KEY, slottedFirePack(Date.now() + 60_000));

    const next = await runFire(store, {
      sendAt: '2026-07-25T14:00:00.000Z',
      llmOutput: '那只猫今天还来吗',
    });
    expect(next.prompt).not.toContain('- 刚刚　刚看到楼下那只猫又来了');
    expect(next.prompt).toContain('连着主动找了对方 1 次');
    // 锚点跟上新的那份包（tasks 段作废），连发记录两条都在。
    expect(store.selfLog()?.entries.map((e) => e.text))
      .toEqual(['刚看到楼下那只猫又来了', '那只猫今天还来吗']);
  });

  // 对齐锚点是必填的，没有它自述日志无从判断新旧。所以缺锚点的包按「云端状态坏了」
  // 硬失败，而不是悄悄退回单轮——静默降级的话，多轮连续性没了也没人会发现。
  it('包里缺对齐锚点 → 抛错，不静默退回单轮', async () => {
    const store = makeStore(JSON.stringify({
      v: FIRE_PACK_VERSION,
      template: `【最近对话上下文】\n用户：先睡了${AMSG_SLOT_SELF_LOG}\n\n【本次任务】\n${AMSG_SLOT_TASK_INSTRUCTION}`,
      lastUserMessageAt: null,
      tzId: 'Asia/Shanghai',
      userTzId: 'Asia/Shanghai',
      targetName: '小明',
      pendingTasks: [],
      scene: null,
    }));
    await expect(runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z',
      llmOutput: '在干嘛呢',
    })).rejects.toThrow('AMSG2_FIRE_STATE_MISSING');
    expect(store.rows.has(AMSG_SELF_LOG_KEY)).toBe(false);
  });

  it('自述写不进去不连累这次投递（消息照发，只是下次接不上）', async () => {
    const store = makeStore(slottedFirePack());
    store.failWrites();
    const { decision } = await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z',
      llmOutput: '在干嘛呢',
    });
    expect(decision.decision).toBe('finish');
    expect(decision.pushPayloads[0].message).toBe('在干嘛呢');
  });

  // ⑥ 的核心回归守卫：写库时机从「推送发出前」挪到「发出后」。旧实现在 onLLMOutput
  // 里就落盘——推送全挂时云端记了「说过」，下次 fire 角色接着一句用户根本没收到的话说。
  it('每日计数：每次发出去记一次（多段也只算一次），调了几次模型另记', async () => {
    const store = makeStore(slottedFirePack());
    const first = await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z', llmOutput: '第一段\n\n第二段', skipAfterSend: true,
    });
    await amsgFireSettled({
      status: 'sent', sentCount: 2, llmCalls: 2, scratch: first.scratch, writeState: store.writeState,
    });
    await runFire(store, { sendAt: '2026-07-25T13:00:00.000Z', llmOutput: '又一条' });
    const daily = JSON.parse(store.rows.get(AMSG_DAILY_SENDS_KEY) ?? '{}');
    // 上海时间 7 月 25 日 20:00 / 21:00，同一天。第二次没报 llmCalls（老上游）就不加。
    expect(daily).toMatchObject({ v: 1, day: '2026-07-25', sends: 2, llmCalls: 2 });
  });

  it('每日计数：失败的那一跳没发出去，但调过的模型照记', async () => {
    const store = makeStore(slottedFirePack());
    const { scratch } = await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z', llmOutput: '说到一半', skipAfterSend: true,
    });
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, llmCalls: 1, error: new Error('push 5xx'), scratch, writeState: store.writeState,
    });
    expect(JSON.parse(store.rows.get(AMSG_DAILY_SENDS_KEY) ?? '{}')).toMatchObject({ sends: 0, llmCalls: 1 });
  });

  it('收尾 hook 被调两次也只记一次', async () => {
    const store = makeStore(slottedFirePack());
    const { scratch } = await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z', llmOutput: '一句话', skipAfterSend: true,
    });
    const settle = () => amsgFireSettled({
      status: 'sent', sentCount: 1, llmCalls: 1, scratch, writeState: store.writeState,
    });
    await settle();
    await settle();
    expect(JSON.parse(store.rows.get(AMSG_DAILY_SENDS_KEY) ?? '{}')).toMatchObject({ sends: 1, llmCalls: 1 });
    expect(store.selfLog()?.recurringSends?.[CLIENT_TASK_ID]).toBe(1);
  });

  // 上游补推那一跳不会再调 hook：整批落进收件箱的失败要在这一回就按「发出去了」记全，
  // 不然没推成的那几段永远进不了日志，下一次角色会接着一句它以为没说过的话重说一遍。
  it('推送失败但整批已落进收件箱（outboxed）→ 全部正文照记，每日计数也算一次', async () => {
    const store = makeStore(slottedFirePack());
    const { scratch } = await runFire(store, {
      sendAt: '2026-07-25T12:00:00.000Z', llmOutput: '第一段\n\n第二段', skipAfterSend: true,
    });
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, outboxed: true, llmCalls: 1,
      error: new Error('push 503'), scratch, writeState: store.writeState,
    } as any);
    expect(store.selfLog()?.entries.map((e) => e.text)).toEqual(['第一段\n第二段']);
    expect(JSON.parse(store.rows.get(AMSG_DAILY_SENDS_KEY) ?? '{}')).toMatchObject({ sends: 1, llmCalls: 1 });
  });

  // 同一次触发重跑（前一跳部分失败、没落进收件箱）：日志条目同 id 覆盖，每日计数和
  // 「重复任务连续没回」都不能再加一次——不然设了 3 次的重复消息 2 次就停了。
  it('同一次触发重跑不重复计数', async () => {
    const store = makeStore(slottedFirePack());
    for (let i = 0; i < 2; i += 1) {
      const { scratch } = await runFire(store, {
        sendAt: '2026-07-25T12:00:00.000Z', llmOutput: '同一次触发', skipAfterSend: true,
      });
      await amsgFireSettled({
        status: 'sent', sentCount: 1, llmCalls: 1, scratch, writeState: store.writeState,
      });
    }
    expect(store.selfLog()?.recurringSends?.[CLIENT_TASK_ID]).toBe(1);
    // 发了一次、但模型确实调了两次。
    expect(JSON.parse(store.rows.get(AMSG_DAILY_SENDS_KEY) ?? '{}')).toMatchObject({ sends: 1, llmCalls: 2 });
  });

  // 端到端：重复任务（这组夹具就是每天的）连发 3 次没人回，第 4 次到点跳过。
  it('重复任务连续 3 次没人回 → 第 4 次到点跳过，不调模型', async () => {
    const store = makeStore(slottedFirePack());
    for (const at of ['2026-07-25T12:00:00.000Z', '2026-07-26T12:00:00.000Z', '2026-07-27T12:00:00.000Z']) {
      await runFire(store, { sendAt: at, llmOutput: `第 ${at.slice(8, 10)} 天的早安` });
    }
    expect(store.selfLog()?.recurringSends?.[CLIENT_TASK_ID]).toBe(3);
    const fourth = await amsgHooks.onBeforeFire({
      task: {
        id: 42, uuid: TASK_UUID, contactName: 'Nyah', recurrenceType: 'daily',
        nextSendAt: '2026-07-28T12:00:00.000Z',
        metadata: {
          charId: CHAR_ID, amsgExpirePolicy: 'force', amsgTaskInstruction: '想到什么说什么',
          amsgClientTaskId: CLIENT_TASK_ID,
        },
      },
      userId: 'u1',
      readState: store.readState,
      writeState: store.writeState,
      now: new Date('2026-07-28T12:00:00.000Z'),
      scratch: {},
    } as any);
    expect(fourth).toEqual({ skip: true });
  });

  describe('发送后才写（onAfterSend 回执）', () => {
    it('onLLMOutput 只挂到 scratch 上不落盘；onAfterSend 才写库', async () => {
      const store = makeStore(slottedFirePack());
      const { decision, scratch } = await runFire(store, {
        sendAt: '2026-07-25T12:00:00.000Z',
        llmOutput: '刚看到楼下那只猫又来了',
        skipAfterSend: true,
      });
      expect(decision.decision).toBe('finish');
      expect(store.selfLog(), '推送还没发出去，不能已经记了「说过」').toBeNull();
      expect((scratch.fire as any).selfLogTexts).toEqual(['刚看到楼下那只猫又来了']);

      await amsgFireSettled({ sentCount: 1, scratch, writeState: store.writeState });
      expect(store.selfLog()?.entries.map((e) => e.text)).toEqual(['刚看到楼下那只猫又来了']);
      expect((scratch.fire as any).selfLogTexts, '认领后清空，重复回执不会记两遍').toBeNull();
    });

    it('部分失败：只把真送出去的前 sentCount 段写进日志，没送出去的正文不进', async () => {
      const store = makeStore(slottedFirePack());
      await runFire(store, {
        sendAt: '2026-07-25T12:00:00.000Z',
        llmOutput: '第一段送出去了\n第二段没送出去',
        sentCount: 1,
      });
      const entries = store.selfLog()?.entries ?? [];
      expect(entries).toHaveLength(1);
      expect(entries[0].text).toBe('第一段送出去了');
      expect(entries[0].text).not.toContain('第二段没送出去');
    });

    it('sentCount=0（推送全挂）不写——用户什么都没收到，云端不能记「说过」', async () => {
      const store = makeStore(slottedFirePack());
      const { scratch } = await runFire(store, {
        sendAt: '2026-07-25T12:00:00.000Z',
        llmOutput: '一段都没送出去的话',
        sentCount: 0,
      });
      expect(store.selfLog()).toBeNull();
      expect((scratch.fire as any).selfLogTexts, '认领过就清空，重试的下一条 fire 会重新生成').toBeNull();
    });

    it('entry.at 是实际发送时刻，不再是名义 occurrenceMs（cron 迟到半小时时名义时刻是谎话）', async () => {
      const store = makeStore(slottedFirePack());
      const before = Date.now();
      await runFire(store, {
        sendAt: '2026-07-25T12:00:00.000Z',   // 名义时刻在 2026 年
        llmOutput: '在干嘛呢',
      });
      const entry = store.selfLog()?.entries[0];
      expect(entry?.at).toBeGreaterThanOrEqual(before);
      expect(entry?.at).not.toBe(Date.parse('2026-07-25T12:00:00.000Z'));
      // 去重语义不动：id 仍是 clientTaskId@occurrenceMs。
      expect(entry?.id).toBe(`${CLIENT_TASK_ID}@${Date.parse('2026-07-25T12:00:00.000Z')}`);
    });

    // scratch 上没挂本次 fire 的记录：onBeforeFire 抛错、或者这次走的是 skip 出口。
    it('scratch 上没有本次 fire 的记录 → 不猜不写，也不炸', async () => {
      const store = makeStore(slottedFirePack());
      await runFire(store, {
        sendAt: '2026-07-25T12:00:00.000Z',
        llmOutput: '在干嘛呢',
        skipAfterSend: true,
      });
      await expect(amsgFireSettled({ sentCount: 1, scratch: {}, writeState: store.writeState }))
        .resolves.toBeUndefined();
      expect(store.selfLog()).toBeNull();
    });

    it('并发的两次 fire 各写各的——scratch 是每次 fire 独有的一份', async () => {
      const storeA = makeStore(slottedFirePack());
      const storeB = makeStore(slottedFirePack());
      const a = await runFire(storeA, {
        sendAt: '2026-07-25T12:00:00.000Z',
        llmOutput: 'A 的话',
        skipAfterSend: true,
      });
      const b = await runFire(storeB, {
        sendAt: '2026-07-25T12:00:00.000Z',
        llmOutput: 'B 的话',
        skipAfterSend: true,
      });

      await amsgFireSettled({ sentCount: 1, scratch: b.scratch, writeState: storeB.writeState });
      expect(storeB.selfLog()?.entries.map((e) => e.text)).toEqual(['B 的话']);
      expect(storeA.selfLog(), 'B 的回执不能把 A 的正文带走').toBeNull();

      await amsgFireSettled({ sentCount: 1, scratch: a.scratch, writeState: storeA.writeState });
      expect(storeA.selfLog()?.entries.map((e) => e.text)).toEqual(['A 的话']);
    });
  });
});

// 回归守卫：角色到点给自己排下一条。这是「连续自行回复」的触发端——上面那组 self_log
// 保证第二次知道第一次说了什么，这组保证第二次会自己发生。
describe('自排后续任务', () => {
  const makeStash = (over: Record<string, unknown> = {}) => ({
    session: { narrations: [], toolCalls: [], duplicateToolCalls: 0, mcpCallSeq: 0 },
    occurrenceMs: Date.parse('2026-07-25T12:00:00.000Z'),
    selfLog: {
      v: 4 as const, basePackAt: 1, anchorUserMsgAt: null, entries: [], unansweredSends: 0, tasks: [],
    },
    pendingTaskCount: 0,
    pendingTasks: [],
    scheduledTasks: [],
    selfScheduleSeq: 0,
    cancelledTasks: [],
    charId: CHAR_ID,
    tz: { tzId: 'Asia/Shanghai' },
    taskUuid: TASK_UUID,
    taskRowId: '42',
    instant: false,
    // 上限相关：单测夹具默认全放开，上限行为由各自那组用例单独钉。
    limits: looseLimits(),
    lastSelfSendAt: null,
    recurring: false,
    dailyDay: '2026-07-25',
    dailySends: null,
    dailyCounted: false,
    plannedSelfSends: 0,
    plannedSelfSendUuids: [],
    ...over,
  }) as any;

  const okSchedule = vi.fn(async (opts: any) => ({
    created: true as const, id: 7, uuid: opts.uuid, nextSendAt: opts.firstSendTime,
  }));
  const NOW_MS = Date.parse('2026-07-25T12:00:00.000Z');
  const sendAt = new Date(NOW_MS + 90 * 60_000).toISOString();

  afterEach(() => { okSchedule.mockClear(); });

  it('连发到上限：排程工具直接打回，一条任务都不建', async () => {
    const stash = makeStash({
      limits: looseLimits({ maxUnansweredSends: 3 }),
      selfLog: {
        v: 4, basePackAt: 1, anchorUserMsgAt: null, tasks: [], unansweredSends: 3,
        entries: [
          { id: 's@1', at: NOW_MS - 3 * 60_000, text: '一' },
          { id: 's@2', at: NOW_MS - 2 * 60_000, text: '二' },
          { id: 's@3', at: NOW_MS - 60_000, text: '三' },
        ],
      },
    });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('unanswered_limit');
    expect(okSchedule).not.toHaveBeenCalled();
  });

  it('已发 2 条 + 先前自排的 1 条还没响，上限 3 → 第 4 条打回', async () => {
    const stash = makeStash({
      limits: looseLimits({ maxUnansweredSends: 3 }),
      plannedSelfSends: 1,
      selfLog: {
        v: 4, basePackAt: 1, anchorUserMsgAt: null, tasks: [], unansweredSends: 2,
        entries: [
          { id: 's@1', at: NOW_MS - 2 * 60_000, text: '一' },
          { id: 's@2', at: NOW_MS - 60_000, text: '二' },
        ],
      },
    });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('unanswered_limit');
  });

  it('即时对话的回复不占连发额度：2 回复 + 2 主动，上限 3 → 还能排', async () => {
    const stash = makeStash({
      // 即时对话这一轮本身是在答用户，也不占额度（定时触发的那一条才算）。
      instant: true,
      limits: looseLimits({ maxUnansweredSends: 3 }),
      selfLog: {
        v: 4, basePackAt: 1, anchorUserMsgAt: null, tasks: [], unansweredSends: 2,
        entries: [
          { id: 'r@1', at: NOW_MS - 4 * 60_000, text: '在的', reply: true },
          { id: 'r@2', at: NOW_MS - 3 * 60_000, text: '嗯嗯', reply: true },
          { id: 's@1', at: NOW_MS - 2 * 60_000, text: '一' },
          { id: 's@2', at: NOW_MS - 60_000, text: '二' },
        ],
      },
    });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(true);
  });

  // 回归守卫：正在发的这一条（定时触发）也占一条连发额度。以前不算它，额度正好卡满时
  // 会放行一条到点必被兜底闸跳过的后续——角色许了诺，到点却一个字都没有。
  it('已发 2 条 + 正在发的这一条，上限 3 → 再排打回', async () => {
    const stash = makeStash({
      limits: looseLimits({ maxUnansweredSends: 3 }),
      selfLog: {
        v: 4, basePackAt: 1, anchorUserMsgAt: null, tasks: [], unansweredSends: 2,
        entries: [{ id: 's@1', at: NOW_MS - 60 * 60_000, text: '一' }, { id: 's@2', at: NOW_MS - 30 * 60_000, text: '二' }],
      },
    });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.reason).toBe('unanswered_limit');
    expect(okSchedule).not.toHaveBeenCalled();
  });

  it('用户没放开「可以排重复的」→ 排每天的打回，一条都不建', async () => {
    const stash = makeStash({ limits: looseLimits({ allowSelfRecurring: false }) });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt, recurrence: 'daily' }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('recurring_not_allowed');
    expect(okSchedule).not.toHaveBeenCalled();
  });

  it('两条之间的间隔：离正在发的这一条太近 → 打回，并给出最早能排的时刻', async () => {
    const stash = makeStash({ limits: looseLimits({ minSendGapMs: 10 * 60_000 }) });
    const tooSoon = new Date(NOW_MS + 5 * 60_000).toISOString();
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: tooSoon }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('min_gap');
    // NOW = 12:00Z，角色在上海 → 20:00；最早 20:10。
    expect(String(out.message)).toContain('20:10');
    expect(okSchedule).not.toHaveBeenCalled();

    const okLater = await runFireScheduleTool(
      stash, okSchedule, { send_at: new Date(NOW_MS + 15 * 60_000).toISOString() }, NOW_MS);
    expect(okLater.ok).toBe(true);
  });

  it('间隔也跟已经排着的任务比：挨着一条排着的打回', async () => {
    const existing = {
      taskUuid: 'u-existing', clientTaskId: 'c-existing', mode: 'auto', recurrenceType: 'none',
      expirePolicy: 'expire', source: 'user', status: 'scheduled', createdAt: NOW_MS - 3600_000,
      firstSendTime: new Date(NOW_MS + 60 * 60_000).toISOString(),
    };
    const stash = makeStash({
      instant: true,   // 即时对话里排：用户刚开口，不拿「正在发的这一条」卡它
      limits: looseLimits({ minSendGapMs: 10 * 60_000 }),
      pendingTasks: [existing],
      pendingTaskCount: 1,
    });
    const nearby = new Date(NOW_MS + 65 * 60_000).toISOString();
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: nearby }, NOW_MS);
    expect(out.reason).toBe('min_gap');
    const soon = new Date(NOW_MS + 5 * 60_000).toISOString();
    expect((await runFireScheduleTool(stash, okSchedule, { send_at: soon }, NOW_MS)).ok).toBe(true);
  });

  it('用户没放开「到点必发」→ 角色要的 force 按普通的排（不打回）', async () => {
    const stash = makeStash({ limits: looseLimits({ allowSelfForce: false }) });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt, expire_policy: 'force' }, NOW_MS);
    expect(out.ok).toBe(true);
    expect(okSchedule.mock.calls[0][0].metadata.amsgExpirePolicy).toBe('expire');
  });

  it('本轮取消掉的任务把名额还回来', async () => {
    const existing = {
      taskUuid: 'u-old', clientTaskId: 'c-old', mode: 'auto', recurrenceType: 'none',
      expirePolicy: 'expire', source: 'character', status: 'scheduled', createdAt: NOW_MS - 3600_000,
      firstSendTime: new Date(NOW_MS + 3 * 3600_000).toISOString(),
    };
    const stash = makeStash({
      limits: looseLimits({ maxActiveTasks: 1 }),
      pendingTasks: [existing],
      pendingTaskCount: 1,
      cancelledTasks: ['u-old'],
    });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(true);
  });

  it('任务名额按用户设的来', async () => {
    const stash = makeStash({ limits: looseLimits({ maxActiveTasks: 2 }), pendingTaskCount: 2 });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.reason).toBe('task_limit');
    expect(String(out.message)).toContain('上限是 2');
  });

  it('自排任务的 metadata 带 amsgSelfScheduled 标记（到点兜底闸认它）', async () => {
    const stash = makeStash();
    await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(okSchedule.mock.calls[0][0].metadata.amsgSelfScheduled).toBe(true);
  });

  it('即时对话的回复记进 self_log 带 reply 标记，定时任务的不带', async () => {
    const written = async (stash: any) => {
      const writeState = vi.fn(async (
        _namespace: string,
        _entries: Array<{ key: string; value: string | null }>,
      ) => ({ upserted: 1, skipped: 0, deleted: 0 }));
      await amsgFireSettled({ status: 'sent', sentCount: 1, scratch: { fire: stash }, writeState } as any);
      const entries = writeState.mock.calls[0][1];
      return JSON.parse(String(entries.find((e) => e.key === AMSG_SELF_LOG_KEY)!.value));
    };
    const instantLog = await written(makeStash({ instant: true, selfLogTexts: ['嗯我在'] }));
    expect(instantLog.entries[0].reply).toBe(true);
    const timerLog = await written(makeStash({ selfLogTexts: ['突然想你了'] }));
    expect(timerLog.entries[0].reply).toBeUndefined();
  });

  it('排成功：任务落到远端，也记进自述日志供下次读回', async () => {
    const stash = makeStash();
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);

    expect(out.ok).toBe(true);
    expect(okSchedule).toHaveBeenCalledTimes(1);
    const opts = okSchedule.mock.calls[0][0];
    expect(opts.firstSendTime).toBe(sendAt);
    expect(opts.metadata.charId).toBe(CHAR_ID);
    // 到点那条要能走满血链路：任务指令、归属键、防穿帮字段一个都不能少
    expect(opts.metadata.amsgTaskInstruction).toBeTruthy();
    expect(opts.metadata.amsgClientTaskId).toBeTruthy();
    expect(opts.metadata.amsgExpirePolicy).toBe('expire');

    expect(stash.scheduledTasks).toHaveLength(1);
    expect(stash.selfLog.tasks).toHaveLength(1);
    expect(stash.selfLog.tasks[0].source).toBe('character');
  });

  // 回归守卫：排程清单里印给角色看的短 id 取的是 uuid 前 8 个字符。uuid 要是以固定字样
  // 开头（旧写法 `amsgself-…`），同一次 fire 排下的两条在清单里就印成一模一样的
  // `[amsgself]` —— 角色说「晚上那条不用了」，取消的却是早上那条，两边还都回 ok。
  it('同一次 fire 排的两条，清单里的短 id 不撞车', async () => {
    const stash = makeStash();
    await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    await runFireScheduleTool(
      stash, okSchedule, { send_at: new Date(NOW_MS + 8 * 3600_000).toISOString() }, NOW_MS);

    expect(stash.scheduledTasks).toHaveLength(2);
    const shortIds = stash.scheduledTasks.map((t: any) => shortTaskId(t.taskUuid));
    expect(new Set(shortIds).size, `两条印出来都是 ${shortIds[0]}`).toBe(2);
  });

  // 幽灵任务回归守卫：角色排了任务，但这轮最终一句话都没发出去（只做了副作用 / 空生成 /
  // 推送全挂）。任务在 scheduleTask 那一刻就真的建进 D1 了 —— 账要是没落下来，客户端认领
  // 不到、面板看不见、用户取消不掉，它却会一直按时发下去。
  it('这轮没发出任何正文时，角色自排的任务照样落进 self_log', async () => {
    const stash = makeStash();
    await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(stash.selfLogDirty, '排完任务就该标记有未落盘改动').toBe(true);

    const writeState = vi.fn(async (
      _namespace: string,
      _entries: Array<{ key: string; value: string | null }>,
    ) => ({ upserted: 1, skipped: 0, deleted: 0 }));
    await amsgFireSettled({
      status: 'skipped', sentCount: 0, scratch: { fire: stash }, writeState,
    } as any);

    const entries = writeState.mock.calls[0][1];
    const written = JSON.parse(String(entries.find((e) => e.key === AMSG_SELF_LOG_KEY)!.value));
    expect(written.tasks).toHaveLength(1);
    expect(written.tasks[0].source).toBe('character');
    // 一段都没送出去 = 用户什么都没收到，不能记「我说过什么」
    expect(written.entries ?? []).toHaveLength(0);
  });

  it('什么都没添进日志时不写库（别为一次空 fire 白打一个请求）', async () => {
    const writeState = vi.fn(async (
      _namespace: string,
      _entries: Array<{ key: string; value: string | null }>,
    ) => ({ upserted: 1, skipped: 0, deleted: 0 }));
    await amsgFireSettled({
      status: 'skipped', sentCount: 0, scratch: { fire: makeStash() }, writeState,
    } as any);
    expect(writeState).not.toHaveBeenCalled();
  });

  // 即时对话这一跳挂了 → chat_fail 留痕：客户端点名判到「行已出清」后靠它向用户交代
  // 原因，不再按角色扫全量任务列表逐条解密（几秒起步 + 竞态窗口）。
  it('即时对话 fire 失败 → 原因写进 chat_fail（带 uuid 和重试计数）', async () => {
    const writeState = vi.fn(async (
      _namespace: string,
      _entries: Array<{ key: string; value: string | null }>,
    ) => ({ upserted: 1, skipped: 0, deleted: 0 }));
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0,
      task: { retry_count: 3 },
      error: new Error('LLM HTTP 502'),
      scratch: { fire: makeStash({ instant: true }) }, writeState,
    } as any);

    const entries = writeState.mock.calls.flatMap((c) => c[1] as Array<{ key: string; value: string }>);
    const record = JSON.parse(String(entries.find((e) => e.key === 'chat_fail')!.value));
    expect(record.uuid).toBe(TASK_UUID);
    expect(record.reason).toBe('LLM HTTP 502');
    expect(record.retryCount).toBe(3);
  });

  // 上游给这一族错误挂了稳定的 code。带下去，客户端才说得出「该查 API Key」还是
  // 「重发就行」；不带的话它只能去正则匹配 reason 那句人话，上游改个措辞就静默失效。
  it('错误对象上的 code 一起写进 chat_fail', async () => {
    const writeState = vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 }));
    const error = Object.assign(new Error('AI API error: 401 …'), { code: 'LLM_CALL_FAILED' });
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, task: { retry_count: 3 }, error,
      scratch: { fire: makeStash({ instant: true }) }, writeState,
    } as any);

    const entries = writeState.mock.calls.flatMap((c) => (c as any)[1] as Array<{ key: string; value: string }>);
    const record = JSON.parse(String(entries.find((e) => e.key === 'chat_fail')!.value));
    expect(record.errorCode).toBe('LLM_CALL_FAILED');
  });

  // 只认 `code`，不认 `statusCode`。Node 生态的 HTTP 库习惯把上游状态码挂成
  // statusCode，而这个 catch 罩着整条投递链——宿主 hook 里转手抛出的一个 404 会被
  // 读成「推送订阅已失效」，客户端于是引导用户白重建一次订阅。上游踩过这个坑。
  it('错误上只有 statusCode（不是推送那一步的）→ 不认，chat_fail 里没有 errorCode', async () => {
    const writeState = vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 }));
    const error = Object.assign(new Error('hook 里转手抛的 404'), { statusCode: 404 });
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, task: { retry_count: 3 }, error,
      scratch: { fire: makeStash({ instant: true }) }, writeState,
    } as any);

    const entries = writeState.mock.calls.flatMap((c) => (c as any)[1] as Array<{ key: string; value: string }>);
    const record = JSON.parse(String(entries.find((e) => e.key === 'chat_fail')!.value));
    expect(record.errorCode).toBeUndefined();
    expect(record.pushStatus).toBeUndefined();
  });

  it('定时任务 fire 失败不写 chat_fail（那条路走面板对账，不占即时通道）', async () => {
    const writeState = vi.fn(async (
      _namespace: string,
      _entries: Array<{ key: string; value: string | null }>,
    ) => ({ upserted: 1, skipped: 0, deleted: 0 }));
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, error: new Error('x'),
      scratch: { fire: makeStash() }, writeState,
    } as any);
    expect(writeState).not.toHaveBeenCalled();
  });

  /** 撞车回执：带上已存在那行的脱敏投影（上游 2.6.0-next.11 起）。 */
  const dupSchedule = (over: Record<string, unknown> = {}) => vi.fn(async (opts: any) => ({
    created: false as const,
    reason: 'duplicate' as const,
    uuid: opts.uuid,
    task: {
      nextSendAt: sendAt,
      recurrenceType: 'none',
      messageType: 'auto',
      clientTaskId: 'client-dup',
      ...over,
    },
  }));

  it('uuid 由触发时刻推出来 —— fire 重跑撞车不多排一条，但这一轮照样记账', async () => {
    const first = makeStash();
    await runFireScheduleTool(first, okSchedule, { send_at: sendAt }, NOW_MS);
    const uuidA = okSchedule.mock.calls[0][0].uuid;

    // 同一次触发重跑：新 stash（fire 重跑会重新挂 scratch），uuid 应该一模一样。
    // 重跑的起因通常是投递失败——上一轮记的账随那次失败一起没了。这一轮再不记，任务
    // 就只活在 D1 里：随 push 带不回客户端、面板列不出来、用户也取消不掉。
    okSchedule.mockClear();
    const retry = makeStash();
    const remoteSendAt = new Date(NOW_MS + 95 * 60_000).toISOString();
    const dup = dupSchedule({ nextSendAt: remoteSendAt });
    const out = await runFireScheduleTool(retry, dup, { send_at: sendAt }, NOW_MS);

    expect(dup.mock.calls[0][0].uuid).toBe(uuidA);
    expect(out.ok, '撞车对模型来说结果一样：那条确实排上了').toBe(true);
    expect(out.already_scheduled).toBe(true);
    expect(retry.scheduledTasks, '这一轮也要记下来').toHaveLength(1);
    expect(retry.selfLog.tasks).toHaveLength(1);
    // 真正会响的是远端那行的时间，不是这一轮模型想改成的那个。
    expect(retry.scheduledTasks[0].firstSendTime).toBe(remoteSendAt);
    expect(out.send_at).toBe(remoteSendAt);
  });

  // uuid 的序号取自「这一轮已经排了几条」。撞车不记账的话序号不涨，同一轮里第二次排
  // 会算出同一个 uuid、再撞一次——模型以为排了两条，实际只有一条。
  it('撞车之后序号照涨：同一轮第二次排的是新任务，不是又撞回同一条', async () => {
    const stash = makeStash();
    const dup = dupSchedule();
    await runFireScheduleTool(stash, dup, { send_at: sendAt }, NOW_MS);
    await runFireScheduleTool(
      stash, dup, { send_at: new Date(NOW_MS + 150 * 60_000).toISOString() }, NOW_MS);

    const uuids = dup.mock.calls.map((c: any[]) => c[0].uuid);
    expect(new Set(uuids).size, '两次调用不能落到同一个 uuid 上').toBe(2);
  });

  it('单次 fire 排满就打回，不再调远端', async () => {
    const stash = makeStash();
    for (let i = 0; i < MAX_FIRE_SCHEDULES; i += 1) {
      await runFireScheduleTool(stash, okSchedule, { send_at: new Date(NOW_MS + (90 + i * 3) * 60_000).toISOString() }, NOW_MS);
    }
    okSchedule.mockClear();
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('fire_limit');
    expect(okSchedule).not.toHaveBeenCalled();
  });

  it('角色挂着的任务已经到上限 → 打回（离线连排也绕不过每角色上限）', async () => {
    const stash = makeStash({ pendingTaskCount: DEFAULT_MAX_ACTIVE_TASKS });
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('task_limit');
    expect(okSchedule).not.toHaveBeenCalled();
  });

  it('参数写歪 → 回喂一句能照做的话，不抛错（抛错等于整条任务重跑）', async () => {
    const stash = makeStash();
    const out = await runFireScheduleTool(stash, okSchedule, { send_at: '明天' }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(String(out.message)).toContain('墙钟');
    expect(okSchedule).not.toHaveBeenCalled();
  });

  // ③ 在 fire 工具入口的落地：角色写的裸墙钟按 stash.tz（fire_pack 的参照系）解析。
  it('裸 send_at 按角色时区解析（UTC 运行时不再差一个时差）', async () => {
    const stash = makeStash();   // Asia/Shanghai
    const out = await runFireScheduleTool(
      stash, okSchedule, { send_at: '2026-07-26T09:00:00' }, NOW_MS,
    );
    expect(out.ok).toBe(true);
    // 上海墙钟 07-26 09:00 = 01:00Z。旧行为（按 UTC 解析）会给 09:00Z，差 8 小时。
    expect(okSchedule.mock.calls[0][0].firstSendTime).toBe('2026-07-26T01:00:00.000Z');
  });

  it('上游护栏抛错 → 转成回喂，不连累这次投递', async () => {
    const stash = makeStash();
    const boom = vi.fn(async () => { throw new RangeError('firstSendTime 至少要比现在晚 60 秒'); });
    const out = await runFireScheduleTool(stash, boom as any, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('schedule_rejected');
    expect(String(out.message)).toContain('60 秒');
  });

  it('老部署没有这个口子 → 明确告诉角色排不了，别让它承诺了又没下文', async () => {
    const out = await runFireScheduleTool(makeStash(), undefined, { send_at: sendAt }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('not_supported');
  });
});

describe('attachScheduledTasks', () => {
  const task = { taskUuid: 'u1', clientTaskId: 'c1' } as any;

  it('挂在最后一条 push 上（与 directives 同位置，收侧只重放一次）', () => {
    const out = attachScheduledTasks(
      [{ message: 'a', metadata: { charId: CHAR_ID } }, { message: 'b', metadata: { charId: CHAR_ID } }],
      [task],
    );
    expect((out[0].metadata as any).amsgSelfScheduled).toBeUndefined();
    expect((out[1].metadata as any).amsgSelfScheduled).toEqual([task]);
    expect((out[1].metadata as any).charId, '原有 metadata 不能被顶掉').toBe(CHAR_ID);
  });

  it('没排任务 / 没有 push 时原样返回', () => {
    const payloads = [{ message: 'a' }];
    expect(attachScheduledTasks(payloads, [])).toBe(payloads);
    expect(attachScheduledTasks([], [task])).toEqual([]);
  });
});

// 取消 / 改期开到 fire 侧（amsg-server 2.6.0-next.15 的 ctx.cancelTask / renewTask）。
// 语义与前台同名工具对齐：短 id 指定、只有一条时可省略；账目两头消
// （selfLog.tasks + 随末条 push 的 amsgTaskMutations 回客户端）。
describe('fire 侧取消 / 改期任务', () => {
  const NOW_MS = Date.parse('2026-07-25T12:00:00.000Z');
  const taskRec = (uuid: string, over: Record<string, unknown> = {}) => ({
    taskUuid: uuid,
    clientTaskId: `${uuid}-c`,
    mode: 'auto',
    firstSendTime: new Date(NOW_MS + 3600_000).toISOString(),
    recurrenceType: 'none',
    expirePolicy: 'expire',
    source: 'user',
    status: 'scheduled',
    createdAt: NOW_MS - 3600_000,
    ...over,
  }) as any;

  const makeStash = (over: Record<string, unknown> = {}) => ({
    session: { narrations: [], toolCalls: [], duplicateToolCalls: 0, mcpCallSeq: 0 },
    toolCtx: { char: { name: 'Nyah' } },
    occurrenceMs: NOW_MS,
    selfLog: {
      v: 4 as const, basePackAt: 1, anchorUserMsgAt: null, entries: [], unansweredSends: 0, tasks: [],
    },
    pendingTaskCount: 0,
    pendingTasks: [],
    scheduledTasks: [],
    selfScheduleSeq: 0,
    cancelledTasks: [],
    renewedTasks: [],
    charId: CHAR_ID,
    tz: { tzId: 'Asia/Shanghai' },
    taskUuid: TASK_UUID,
    taskRowId: '42',
    instant: false,
    limits: looseLimits(),
    lastSelfSendAt: null,
    recurring: false,
    dailyDay: '2026-07-25',
    dailySends: null,
    dailyCounted: false,
    plannedSelfSends: 0,
    plannedSelfSendUuids: [],
    ...over,
  }) as any;

  const okCancel = () => vi.fn(async (_uuid: string) => ({ cancelled: true }));
  const okRenew = () => vi.fn(async (uuid: string, nextSendAt: string) => ({
    renewed: true as const, uuid, nextSendAt,
  }));
  const newSendAt = new Date(NOW_MS + 2 * 3600_000).toISOString();

  it('短 id 找目标、全 uuid 传给 ctx.cancelTask，账记进 cancelledTasks', async () => {
    const cancel = okCancel();
    const stash = makeStash({ pendingTasks: [taskRec('11112222-aaaa-4bbb-8ccc-000000000001')] });
    const out = await runFireCancelTool(stash, cancel, { task_id: '11112222' }, NOW_MS);
    expect(out.ok).toBe(true);
    expect(cancel).toHaveBeenCalledWith('11112222-aaaa-4bbb-8ccc-000000000001');
    expect(stash.cancelledTasks).toEqual(['11112222-aaaa-4bbb-8ccc-000000000001']);
  });

  it('只有一条时可省略 task_id；多条时打回 ambiguous、一条都不动', async () => {
    const cancel = okCancel();
    const one = makeStash({ pendingTasks: [taskRec('u-only')] });
    expect((await runFireCancelTool(one, cancel, {}, NOW_MS)).ok).toBe(true);

    const many = makeStash({ pendingTasks: [taskRec('u-a'), taskRec('u-b')] });
    const out = await runFireCancelTool(many, cancel, {}, NOW_MS);
    expect(out.reason).toBe('ambiguous_task');
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  // 与前台 resolveTargetTask 对齐的回归守卫：清单快照里混着一条已过点变陈旧的一次性
  // 任务（pack 只在打包那一刻筛过 pending）时，不带 task_id 也能锁定唯一还活着的那条。
  // 不复筛的话，同一句 cancel_active_message 本地能成、云端却被打回 ambiguous_task。
  it('快照里混着过点的陈旧任务 → 不带 task_id 仍锁定唯一 pending 那条', async () => {
    const cancel = okCancel();
    const stale = taskRec('u-stale', { firstSendTime: new Date(NOW_MS - 2 * 3600_000).toISOString() });
    const stash = makeStash({ pendingTasks: [stale, taskRec('u-live')] });
    const out = await runFireCancelTool(stash, cancel, {}, NOW_MS);
    expect(out.ok).toBe(true);
    expect(cancel).toHaveBeenCalledWith('u-live');
  });

  it('当前正在 fire 的这条不在可取消视图里（它的收尾归 run-tick 管）', async () => {
    const cancel = okCancel();
    const stash = makeStash({ pendingTasks: [taskRec(TASK_UUID)] });
    const out = await runFireCancelTool(stash, cancel, { task_id: TASK_UUID.slice(0, 8) }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(cancel).not.toHaveBeenCalled();
  });

  // 撞车守卫（配合自排 uuid 那条）：万一哪天两条任务的短 id 又长一样了，宁可打回让角色
  // 重说一次，也不能挑一条删了 —— 删错的那条无声无息地没了，说好要响的那条照样响。
  it('两条任务共用一个短 id → 打回 ambiguous_task，远端一次都不调', async () => {
    const cancel = okCancel();
    const stash = makeStash({
      pendingTasks: [taskRec('samehead-aaaa-1'), taskRec('samehead-bbbb-2')],
    });
    const out = await runFireCancelTool(stash, cancel, { task_id: 'samehead' }, NOW_MS);
    expect(out.ok).toBe(false);
    expect(out.reason).toBe('ambiguous_task');
    expect(cancel).not.toHaveBeenCalled();
    expect(stash.cancelledTasks).toEqual([]);
    // 打回的话要能照做：带上两条各自的完整 id，角色下一轮指得准
    expect(String(out.message)).toContain('samehead-aaaa-1');
    expect(String(out.message)).toContain('samehead-bbbb-2');
  });

  it('改期同样不猜：短 id 撞车时打回，不去改另一条的时间', async () => {
    const renew = okRenew();
    const stash = makeStash({
      pendingTasks: [taskRec('samehead-aaaa-1'), taskRec('samehead-bbbb-2')],
    });
    const out = await runFireRenewTool(
      stash, { renewTask: renew }, { task_id: 'samehead', send_at: newSendAt }, NOW_MS);
    expect(out.reason).toBe('ambiguous_task');
    expect(renew).not.toHaveBeenCalled();
  });

  it('取消掉 selfLog 里备着账的自排任务：日志同步摘除并打脏', async () => {
    const rec = taskRec('u-selflog', { source: 'character' });
    const stash = makeStash({
      pendingTasks: [rec],
      selfLog: {
        v: 4, basePackAt: 1, anchorUserMsgAt: null, entries: [], unansweredSends: 0, tasks: [rec],
      },
    });
    await runFireCancelTool(stash, okCancel(), { task_id: 'u-selflog' }, NOW_MS);
    expect(stash.selfLog.tasks).toEqual([]);
    expect(stash.selfLogDirty).toBe(true);
  });

  it('本轮刚排的那条允许当场反悔：scheduledTasks 一并摘掉', async () => {
    const rec = taskRec('u-fresh', { source: 'character' });
    const stash = makeStash({ scheduledTasks: [rec] });
    const out = await runFireCancelTool(stash, okCancel(), { task_id: 'u-fresh' }, NOW_MS);
    expect(out.ok).toBe(true);
    expect(stash.scheduledTasks).toEqual([]);
  });

  // uuid 序号只增不减的回归守卫：取消会让 scheduledTasks 回缩，序号要是取数组长度，
  // 「排A→排B→取消A→排C」时 C 会算出和还活着的 B 一样的 uuid——createTask 报 duplicate
  // 被当成 fire 重跑，回 ok:true already_scheduled，C 实际不存在却告诉模型排上了。
  it('排A→排B→取消A→排C：三个 uuid 互不相同，C 是真新建的', async () => {
    const schedule = vi.fn(async (o: any) => ({
      created: true as const, id: 7, uuid: o.uuid, nextSendAt: o.firstSendTime,
    }));
    const stash = makeStash();
    await runFireScheduleTool(
      stash, schedule, { send_at: new Date(NOW_MS + 90 * 60_000).toISOString() }, NOW_MS);
    await runFireScheduleTool(
      stash, schedule, { send_at: new Date(NOW_MS + 120 * 60_000).toISOString() }, NOW_MS);
    const uuidA = schedule.mock.calls[0][0].uuid;
    await runFireCancelTool(stash, okCancel(), { task_id: uuidA }, NOW_MS);
    const outC = await runFireScheduleTool(
      stash, schedule, { send_at: new Date(NOW_MS + 150 * 60_000).toISOString() }, NOW_MS);

    const uuids = schedule.mock.calls.map((c: any[]) => c[0].uuid);
    expect(new Set(uuids).size, 'C 不能撞上还活着的 B 的 uuid').toBe(3);
    expect(outC.ok).toBe(true);
    expect(outC.already_scheduled, 'C 是真新建的，不是被撞车话术糊过去').toBeUndefined();
  });

  // 另一变体：排A→取消A→排B。序号回退的话 B 会复用 A 的 uuid，而 A 已在
  // cancelledTasks 里——客户端消账时会把 B 当成已取消删掉，B 成了幽灵任务。
  it('排A→取消A→排B：B 不复用 A 的 uuid（不落进 cancelledTasks）', async () => {
    const schedule = vi.fn(async (o: any) => ({
      created: true as const, id: 7, uuid: o.uuid, nextSendAt: o.firstSendTime,
    }));
    const stash = makeStash();
    await runFireScheduleTool(
      stash, schedule, { send_at: new Date(NOW_MS + 90 * 60_000).toISOString() }, NOW_MS);
    const uuidA = schedule.mock.calls[0][0].uuid;
    await runFireCancelTool(stash, okCancel(), { task_id: uuidA }, NOW_MS);
    await runFireScheduleTool(
      stash, schedule, { send_at: new Date(NOW_MS + 120 * 60_000).toISOString() }, NOW_MS);

    const uuidB = schedule.mock.calls[1][0].uuid;
    expect(uuidB).not.toBe(uuidA);
    expect(stash.cancelledTasks).toEqual([uuidA]);
    expect(stash.cancelledTasks).not.toContain(uuidB);
  });

  // 连发闸退额度的回归守卫：2 条 pending + 正在发的这一条打满上限 3 时，提示词教的
  // 「cancel + 重排」要能落地——取消掉快照里的任务把额度还回来，重排 1 条放行；额度只是
  // 中性不是解锁，紧接着第 2 条仍要被闸。
  it('取消退还连发额度：cancel 1 条后重排 1 条放行，第 2 条仍被闸', async () => {
    const schedule = vi.fn(async (o: any) => ({
      created: true as const, id: 7, uuid: o.uuid, nextSendAt: o.firstSendTime,
    }));
    const planned = [
      taskRec('u-plan-1', { source: 'character' }),
      taskRec('u-plan-2', { source: 'character' }),
    ];
    const stash = makeStash({
      limits: looseLimits({ maxUnansweredSends: 3 }),
      pendingTasks: planned,
      pendingTaskCount: planned.length,
      plannedSelfSends: planned.length,
      plannedSelfSendUuids: planned.map((t: any) => t.taskUuid),
    });
    const sendAt = new Date(NOW_MS + 90 * 60_000).toISOString();

    // 先钉住闸还在收：打满时直接排要被打回（不然下面的放行可能是闸整个失效）
    const blockedFull = await runFireScheduleTool(stash, schedule, { send_at: sendAt }, NOW_MS);
    expect(blockedFull.reason).toBe('unanswered_limit');

    await runFireCancelTool(stash, okCancel(), { task_id: 'u-plan-1' }, NOW_MS);
    const rescheduled = await runFireScheduleTool(stash, schedule, { send_at: sendAt }, NOW_MS);
    expect(rescheduled.ok, '取消 1 条后额度该还回来').toBe(true);

    const blockedAgain = await runFireScheduleTool(
      stash, schedule, { send_at: new Date(NOW_MS + 120 * 60_000).toISOString() }, NOW_MS);
    expect(blockedAgain.ok).toBe(false);
    expect(blockedAgain.reason).toBe('unanswered_limit');
  });

  it('行已经不在了（cancelled:false）→ 照实说、不记账', async () => {
    const cancel = vi.fn(async () => ({ cancelled: false }));
    const stash = makeStash({ pendingTasks: [taskRec('u-gone')] });
    const out = await runFireCancelTool(stash, cancel, { task_id: 'u-gone' }, NOW_MS);
    expect(out.ok).toBe(true);
    expect(out.already_gone).toBe(true);
    expect(stash.cancelledTasks).toEqual([]);
  });

  it('老部署没有 ctx.cancelTask → not_supported，一句能照做的话', async () => {
    const out = await runFireCancelTool(makeStash({ pendingTasks: [taskRec('u-x')] }), undefined, {}, NOW_MS);
    expect(out.reason).toBe('not_supported');
  });

  it('一次性任务改期：ctx.renewTask 原地换时间，账记进 renewedTasks、selfLog 跟着改', async () => {
    const rec = taskRec('u-renew', { source: 'character' });
    const renew = okRenew();
    const stash = makeStash({
      pendingTasks: [rec],
      selfLog: {
        v: 4, basePackAt: 1, anchorUserMsgAt: null, entries: [], unansweredSends: 0, tasks: [rec],
      },
    });
    const out = await runFireRenewTool(stash, { renewTask: renew }, { send_at: newSendAt }, NOW_MS);
    expect(out.ok).toBe(true);
    expect(renew).toHaveBeenCalledWith('u-renew', newSendAt);
    expect(stash.renewedTasks).toEqual([{ taskUuid: 'u-renew', sendAt: newSendAt }]);
    expect(stash.selfLog.tasks[0].firstSendTime).toBe(newSendAt);
  });

  it('循环任务改期 = 补发一条一次性（走排程工具的完整入口），原序列不动', async () => {
    const renew = okRenew();
    const schedule = vi.fn(async (o: any) => ({
      created: true as const, id: 7, uuid: o.uuid, nextSendAt: o.firstSendTime,
    }));
    const rec = taskRec('u-daily', { recurrenceType: 'daily', promptHint: '说早安' });
    const stash = makeStash({ pendingTasks: [rec] });
    const out = await runFireRenewTool(
      stash, { renewTask: renew, scheduleTask: schedule }, { send_at: newSendAt }, NOW_MS);
    expect(out.ok).toBe(true);
    expect(renew).not.toHaveBeenCalled();
    expect(schedule).toHaveBeenCalledTimes(1);
    expect(schedule.mock.calls[0][0].recurrenceType).toBe('none');
    expect(schedule.mock.calls[0][0].metadata.amsgTaskInstruction).toContain('说早安');
    // 原序列没被记成取消或改期
    expect(stash.cancelledTasks).toEqual([]);
    expect(stash.renewedTasks).toEqual([]);
  });

  it('fixed 任务不让动；send_at 太近打回；行没了回 task_gone', async () => {
    const fixedOut = await runFireRenewTool(
      makeStash({ pendingTasks: [taskRec('u-fx', { mode: 'fixed' })] }),
      { renewTask: okRenew() }, { send_at: newSendAt }, NOW_MS);
    expect(fixedOut.reason).toBe('fixed_task');

    const soonOut = await runFireRenewTool(
      makeStash({ pendingTasks: [taskRec('u-soon')] }),
      { renewTask: okRenew() }, { send_at: new Date(NOW_MS + 10_000).toISOString() }, NOW_MS);
    expect(soonOut.reason).toBe('send_at_too_soon');

    const gone = vi.fn(async () => ({ renewed: false as const, reason: 'not_found' }));
    const goneOut = await runFireRenewTool(
      makeStash({ pendingTasks: [taskRec('u-gone2')] }),
      { renewTask: gone }, { send_at: newSendAt }, NOW_MS);
    expect(goneOut.reason).toBe('task_gone');
  });

  it('usage 随末条 push 的 amsgUsage 回客户端（只挑两个数，不透传供应商私有字段）', async () => {
    const stash = makeStash({ instant: true });
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      llmResponse: {}, llmOutputText: '在的。', contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'ct-u', amsgMode: 'instant', amsgInstantChat: true },
      scratch: { fire: stash },
      usage: { prompt_tokens: 1234, completion_tokens: 56, total_tokens: 1290, provider_secret_detail: 'x' },
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any) as any;
    const last = decision.pushPayloads[decision.pushPayloads.length - 1];
    expect(last.metadata.amsgUsage).toEqual({ promptTokens: 1234, completionTokens: 56 });
  });

  it('排程与查记忆后的续答是一笔独立请求，多个工具不虚增调用次数', async () => {
    const stash = makeStash({ instant: true, maxToolIterations: 5, selfScheduleAllowed: true,
      fireToolNames: new Set(['schedule_active_message']) });
    const common = { sessionId: 'sess_task_42', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      contactName: 'Nyah', metadata: { charId: CHAR_ID, amsgMode: 'instant', amsgInstantChat: true },
      scratch: { fire: stash }, scheduleTask: vi.fn(),
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })) };
    const first = await amsgHooks.onLLMOutput({ ...common, iteration: 0,
      llmResponse: {}, llmOutputText: `[[RECALL: 2026-07]]\nschedule_active_message({"send_at":"${newSendAt}"})`,
      usage: { prompt_tokens: 1000, completion_tokens: 40 },
    } as any) as any;
    expect(first.decision).toBe('tool-request');
    expect(first.toolCalls.map((call: any) => call.function.name)).toEqual(expect.arrayContaining(['recall', 'schedule_active_message']));
    const final = await amsgHooks.onLLMOutput({ ...common, iteration: 1,
      llmResponse: { model: 'actual-backend' }, llmOutputText: '好，到时提醒你。',
      usage: { prompt_tokens: 1100, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 900 }, provider_secret_detail: 'private' },
    } as any) as any;
    const calls = final.pushPayloads.at(-1).metadata.amsgModelCalls;
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ index: 1, causes: [], promptTokens: 1000, completionTokens: 40 });
    expect(calls[1]).toMatchObject({ index: 2, causes: expect.arrayContaining(['recall', 'schedule']),
      promptTokens: 1100, completionTokens: 50, cacheReadTokens: 900, backendModel: 'actual-backend' });
    expect(JSON.stringify(calls)).not.toContain('private');
  });

  it.each([
    ['模型失败', 'failed', 2],
    ['工具失败', 'failed', 1],
    ['空回复', 'skipped', 1],
  ])('%s 时只回传实际发生的模型请求，重复收尾不重发', async (_label, status, llmCalls) => {
    const stash = makeStash({ instant: true, maxToolIterations: 5 });
    const writeState = vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 }));
    await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID, iteration: 0,
      llmResponse: {}, llmOutputText: '[[RECALL: 2026-07]]', contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgMode: 'instant', amsgInstantChat: true },
      scratch: { fire: stash }, usage: { prompt_tokens: 1000, completion_tokens: 30 }, writeState,
    } as any);
    const emitResult = vi.fn(async () => ({}));
    const info = { status, llmCalls, sentCount: 0, outboxed: false, scratch: { fire: stash }, writeState, emitResult,
      error: Object.assign(new Error('model rejected'), { llmStatus: 429 }) };
    await amsgFireSettled(info as any);
    await amsgFireSettled(info as any);
    expect(emitResult).toHaveBeenCalledTimes(1);
    const receipt = (emitResult.mock.calls[0] as any)[0];
    expect(receipt).toMatchObject({ resultKind: 'instant-api-calls', taskUuid: TASK_UUID, notification: { show: false } });
    expect(receipt.calls).toHaveLength(llmCalls);
    expect(receipt.calls[0]).toMatchObject({ ok: true, promptTokens: 1000, completionTokens: 30 });
    if (llmCalls === 2) {
      expect(receipt.calls[1]).toMatchObject({ index: 2, ok: false, status: 429, causes: ['recall'] });
      expect(receipt.calls[1].promptTokens).toBeUndefined();
    }
  });

  it('取消租约已禁止写结果时不绕过门禁，也不让记账异常打断收尾', async () => {
    const emitResult = vi.fn(async () => { throw Object.assign(new Error('cancelled'), { code: 'TASK_CANCELLED' }); });
    const stash = makeStash({ instant: true, modelCalls: [
      { index: 1, completedAt: Date.now(), causes: [], ok: true, promptTokens: 1000, completionTokens: 30 },
    ] });
    await expect(amsgFireSettled({ status: 'cancelled', llmCalls: 1, outboxed: false,
      scratch: { fire: stash }, emitResult,
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any)).resolves.toBeUndefined();
    expect(emitResult).toHaveBeenCalledTimes(1);
    expect(stash.modelCallsReceiptSent).not.toBe(true);
  });

  it('已落入消息 outbox 的回复即使推送失败也不额外回传一份调用记录', async () => {
    const emitResult = vi.fn(async () => ({}));
    await amsgFireSettled({ status: 'failed', llmCalls: 1, outboxed: true,
      scratch: { fire: makeStash({ instant: true }) }, emitResult,
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any);
    expect(emitResult).not.toHaveBeenCalled();
  });

  it('多轮工具调用时按轮累加 usage 并标 amsgUsageComplete，定时主动消息同样在末条带回 amsgUsage', async () => {
    const stash = makeStash({ instant: true, maxToolIterations: 5 });
    const round1 = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      iteration: 0,
      llmResponse: {}, llmOutputText: '[[RECALL: 2026-07]]', contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'ct-u', amsgMode: 'instant', amsgInstantChat: true },
      scratch: { fire: stash },
      usage: { prompt_tokens: 1000, completion_tokens: 30 },
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any) as any;
    expect(round1.decision).toBe('tool-request');

    const round2 = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      iteration: 1,
      llmResponse: {}, llmOutputText: '想起来了，是七月那件事。', contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'ct-u', amsgMode: 'instant', amsgInstantChat: true },
      scratch: { fire: stash },
      usage: { prompt_tokens: 1400, completion_tokens: 70 },
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any) as any;
    const last = round2.pushPayloads[round2.pushPayloads.length - 1];
    expect(last.metadata.amsgUsage).toEqual({ promptTokens: 2400, completionTokens: 100 });
    expect(last.metadata.amsgUsageComplete).toBe(true);

    const scheduledStash = makeStash({ instant: false, selfScheduled: true });
    const scheduledDecision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_43', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      llmResponse: {}, llmOutputText: '忙完了吗？', contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'ct-s', amsgMode: 'auto' },
      scratch: { fire: scheduledStash },
      usage: { prompt_tokens: 900, completion_tokens: 25 },
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any) as any;
    const scheduledLast = scheduledDecision.pushPayloads[scheduledDecision.pushPayloads.length - 1];
    expect(scheduledLast.metadata.amsgUsage).toEqual({ promptTokens: 900, completionTokens: 25 });
    expect(scheduledLast.metadata.amsgProactiveKind).toBe('self');
  });

  it('取消 / 改期的账随末条 push 的 amsgTaskMutations 回客户端（首条不带）', async () => {
    const stash = makeStash({
      cancelledTasks: ['u-cancelled'],
      renewedTasks: [{ taskUuid: 'u-renewed', sendAt: newSendAt }],
    });
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42', taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      llmResponse: {}, llmOutputText: '好，改好了。\n到时候见。', contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'ct-1', amsgMode: 'auto' },
      scratch: { fire: stash },
      writeState: vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 })),
    } as any) as any;
    expect(decision.pushPayloads).toHaveLength(2);
    expect(decision.pushPayloads[0].metadata.amsgTaskMutations).toBeUndefined();
    expect(decision.pushPayloads[1].metadata.amsgTaskMutations).toEqual({
      cancelled: ['u-cancelled'],
      renewed: [{ taskUuid: 'u-renewed', sendAt: newSendAt }],
    });
  });
});

// ⑤ 没发出去也留痕：模型返回空 / 纯拒答、或者只做了副作用没说话时，上游都把任务当成功
// 消费，面板过去无从解释。现在 skip-push 分支写一条 last_skip，两种成因分开记。
describe('没发出去时写 last_skip', () => {
  const runEmptyFire = async (opts: {
    writeStateFails?: boolean;
    llmOutputText?: string;
    emitResult?: (payload: Record<string, unknown>) => Promise<{ messageId: string; pushed: boolean }>;
  } = {}) => {
    const { ctx, scratch, writeState } = makeCtx({ writeStateFails: opts.writeStateFails });
    await amsgHooks.onBeforeFire(ctx);
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42',
      llmResponse: {},
      llmOutputText: opts.llmOutputText ?? '',
      contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'client-task-1', amsgMode: 'auto' },
      scratch,
      writeState,
      ...(opts.emitResult ? { emitResult: opts.emitResult } : {}),
    } as any);
    return { decision: decision as any, writeState };
  };

  it('空输出 → skip-push 且写 last_skip（reason: empty-generation，带任务定位）', async () => {
    const { decision, writeState } = await runEmptyFire();
    expect(decision.decision).toBe('skip-push');

    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY));
    expect(call, '应该写过 last_skip').toBeTruthy();
    const skip = JSON.parse(String(call![1][0].value));
    expect(skip.reason).toBe('empty-generation');
    expect(skip.taskUuid).toBe(TASK_UUID);
    expect(skip.occurrenceMs).toBe(Date.parse('2026-07-25T12:00:00.000Z'));
  });

  // 只做事不说话的那一轮：空正文 push 的 banner body 也是空的，用户锁屏会收到一条
  // 只有标题的空横幅、未读 +1、点进去 0 气泡。动作走可靠结果，正文保持不推。
  it('只有副作用标签没有正文 → 动作进入结果箱，不留下误导的跳过回执', async () => {
    const emitResult = vi.fn(async (_payload: Record<string, unknown>) => ({ messageId: 'actions-only', pushed: false }));
    const { decision, writeState } = await runEmptyFire({ llmOutputText: '[[ACTION:POKE]]', emitResult });
    expect(decision.decision).toBe('skip-push');
    expect(emitResult.mock.calls[0]?.[0]).toMatchObject({ resultKind: 'assistant-actions', notification: { show: false } });
    expect(writeState.mock.calls.some(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY))).toBe(false);
  });

  it('留痕写失败不影响 skip 本身（best-effort）', async () => {
    const { decision } = await runEmptyFire({ writeStateFails: true });
    expect(decision.decision).toBe('skip-push');
  });

  // 角色看了对话决定不说：跟「没写出来」分开记，面板和角色下一轮聊天才说得出是哪种。
  it('只输出不发标记 → skip-push（reason: declined），标记旁边多写的解释也不发', async () => {
    for (const llmOutputText of [AMSG_SILENT_MARK, `${AMSG_SILENT_MARK}\n这件事刚才已经聊过了。`]) {
      const { decision, writeState } = await runEmptyFire({ llmOutputText });
      expect(decision.decision).toBe('skip-push');
      const call = writeState.mock.calls.find(([, entries]) =>
        entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY));
      expect(JSON.parse(String(call![1][0].value)).reason).toBe('declined');
    }
  });

  // 没发的那次由云端告诉客户端：不弹通知，带上是哪条任务、哪一次、为什么。
  it('没发 → 回一条「这次没发」的结果，不弹通知', async () => {
    const emitResult = vi.fn(async (_payload: Record<string, unknown>) => ({ messageId: 'm', pushed: false }));
    const { decision } = await runEmptyFire({ llmOutputText: AMSG_SILENT_MARK, emitResult });
    expect(decision.decision).toBe('skip-push');
    expect(emitResult).toHaveBeenCalledTimes(1);
    expect(emitResult.mock.calls[0][0]).toMatchObject({
      resultKind: 'fire-skipped',
      charId: CHAR_ID,
      taskUuid: TASK_UUID,
      occurrenceMs: Date.parse('2026-07-25T12:00:00.000Z'),
      reason: 'declined',
      notification: { show: false },
    });
  });

  it('「这次没发」送不出去不影响 skip 本身（best-effort）', async () => {
    const emitResult = vi.fn(async () => { throw new Error('outbox down'); });
    const { decision } = await runEmptyFire({ emitResult });
    expect(decision.decision).toBe('skip-push');
  });

  // 即时对话被 skip 时一次性行会被上游当成功消费删掉，客户端点名只能看到 gone + 空
  // outbox——不写 chat_fail 的话，给用户的解释是「回复没能取回」，把「没生成出来」说成
  // 了「取不回」。定时任务不用写：那条路没有人在等着销账，last_skip 就够面板解释了。
  it('即时对话空输出 → 除 last_skip 外还写 chat_fail（认 uuid，客户端 gone 分支照实解释）', async () => {
    const { ctx, scratch, writeState } = makeCtx({
      metadata: { amsgInstantChat: true, amsgMode: 'instant', amsgTaskInstruction: undefined },
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(null, { chat: { messages: [{ role: 'user', content: '在吗' }], builtAt: PACK_BUILT_AT } }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    await amsgHooks.onBeforeFire(ctx);
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42',
      llmResponse: {},
      llmOutputText: '',
      contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'client-task-1', amsgMode: 'instant', amsgInstantChat: true },
      scratch,
      writeState,
    } as any);
    expect((decision as any).decision).toBe('skip-push');

    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_CHAT_FAIL_KEY));
    expect(call, '应该写过 chat_fail').toBeTruthy();
    const fail = JSON.parse(String(call![1].find((e: { key: string }) => e.key === AMSG_CHAT_FAIL_KEY)!.value));
    expect(fail.uuid).toBe(TASK_UUID);
    expect(fail.reason).toBe('empty-generation');
  });

  it('定时任务空输出 → 只写 last_skip，不写 chat_fail', async () => {
    const { writeState } = await runEmptyFire();
    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_CHAT_FAIL_KEY));
    expect(call).toBeFalsy();
  });

  // 回归守卫：跳过那一刻要留一行形状诊断，不然「为什么没说话」又只能靠猜。正文默认不进日志，
  // 原文片段只在 Worker 配了 AMSG_DEBUG_LLM_RAW 时才带——这条接线断了，开关就是个摆设。
  describe('跳过时记一行诊断', () => {
    const THINK_ONLY = '<think>在想要不要回</think>';
    const thinkOnlyResponse = {
      model: 'm-1',
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: THINK_ONLY } }],
    };
    const runFireCapturingDiag = async (llmOutputText: string, llmResponse: unknown) => {
      const { ctx, scratch, readState, writeState } = makeCtx({});
      await amsgHooks.onBeforeFire(ctx);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        await amsgHooks.onLLMOutput({
          sessionId: 'sess_task_42',
          iteration: 0,
          llmResponse,
          llmOutputText,
          contactName: 'Nyah',
          metadata: { charId: CHAR_ID, amsgClientTaskId: 'client-task-1', amsgMode: 'auto' },
          scratch,
          readState,
          writeState,
        } as any);
        return warn.mock.calls.find(([tag]) => tag === '[amsg:skip-diag]')?.[1];
      } finally {
        warn.mockRestore();
      }
    };

    afterEach(() => {
      configureSkipDiagnostics({ rawExcerpt: false });
      configureInstantErrorPush(null);
    });

    it('正文全在思考块里 → 记下 reason 和形状，不带正文', async () => {
      const diag = await runFireCapturingDiag(THINK_ONLY, thinkOnlyResponse);
      expect(diag, '跳过时应该记一行 [amsg:skip-diag]').toMatchObject({
        sessionId: 'sess_task_42', reason: 'empty-generation', model: 'm-1', contentType: 'string', visibleChars: 0,
      });
      expect(JSON.stringify(diag)).not.toContain('在想要不要回');
    });

    it('Worker 配了 AMSG_DEBUG_LLM_RAW=1 → 诊断带上原文片段', async () => {
      buildWorkerConfig({
        AMSG_MASTER_KEY: 'k'.repeat(64),
        VAPID_EMAIL: 'mailto:a@b.c',
        VAPID_PUBLIC_KEY: 'pub',
        VAPID_PRIVATE_KEY: 'priv',
        DB: {},
        AMSG_DEBUG_LLM_RAW: '1',
      } as any);
      const diag = await runFireCapturingDiag(THINK_ONLY, thinkOnlyResponse);
      expect(diag?.raw?.content).toContain('在想要不要回');
    });

    it('正常出正文不记诊断', async () => {
      expect(await runFireCapturingDiag('在干嘛呢', {})).toBeUndefined();
    });
  });

  it('正常出正文的 fire 不写 empty-generation', async () => {
    const { ctx, scratch, readState, writeState } = makeCtx({});
    await amsgHooks.onBeforeFire(ctx);
    await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42',
      llmResponse: {},
      llmOutputText: '在干嘛呢',
      contactName: 'Nyah',
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'client-task-1', amsgMode: 'auto' },
      scratch,
      readState,
      writeState,
    } as any);
    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e: { key: string }) => e.key === AMSG_LAST_SKIP_KEY));
    expect(call).toBeUndefined();
  });
});

// 推送横幅上的名字：任务行里那份是排程当天冻进去的，用户改名之后不会跟着变（上游
// update-message 的可写字段里也没有它）。tool_pack 每轮聊天都重新上云，所以以它为准。
describe('云端生成撞上输出上限', () => {
  const lastSkipOf = (store: ReturnType<typeof makeFireStore>) => JSON.parse(store.rows.get(AMSG_LAST_SKIP_KEY)!);
  const respond = (finish_reason: string, message: Record<string, unknown>) => ({ choices: [{ finish_reason, message }] });

  it('定时消息空正文 + 达到上限 → last_skip 仍是 empty-generation，另带 outputLimit', async () => {
    const store = makeFireStore();
    const { decision } = await runFire(store, {
      metadata: { amsgClientTaskId: 'ct-limit', amsgMode: 'auto', amsgTaskInstruction: '问问对方吃了没' }, llmOutput: '',
      llmResponse: respond('length', { role: 'assistant', content: '', reasoning_content: '想了很久' }),
    });
    expect(decision).toMatchObject({ decision: 'skip-push' });
    expect(lastSkipOf(store)).toMatchObject({ reason: 'empty-generation', outputLimit: true });
  });

  it('定时消息空正文但正常结束 → last_skip 和改动前一样，没有 outputLimit', async () => {
    const store = makeFireStore();
    await runFire(store, {
      metadata: { amsgClientTaskId: 'ct-stop', amsgMode: 'auto', amsgTaskInstruction: '问问对方吃了没' }, llmOutput: '',
      llmResponse: respond('stop', { role: 'assistant', content: '' }),
    });
    expect(Object.keys(lastSkipOf(store)).sort()).toEqual(['occurrenceMs', 'reason', 'skippedAt', 'taskUuid', 'v']);
  });

  it('有正文但被截断 → 照常送达，只在最后一条 push 上标 amsgOutputLimitTruncated', async () => {
    const store = makeFireStore();
    const { decision } = await runFire(store, {
      metadata: { amsgClientTaskId: 'ct-trunc', amsgMode: 'auto', amsgTaskInstruction: '问问对方吃了没' }, llmOutput: '',
      llmResponse: respond('length', { role: 'assistant', content: '先说一句\n话说到一半' }),
    }) as any;
    expect(decision.decision).toBe('finish');
    expect(decision.pushPayloads).toHaveLength(2);
    expect(decision.pushPayloads[0].metadata).not.toHaveProperty('amsgOutputLimitTruncated');
    expect(decision.pushPayloads[1].metadata.amsgOutputLimitTruncated).toBe(true);
    expect(store.rows.has(AMSG_LAST_SKIP_KEY)).toBe(false);
  });

  it('正常结束的回复不标截断', async () => {
    const store = makeFireStore();
    const { decision } = await runFire(store, {
      metadata: { amsgClientTaskId: 'ct-ok', amsgMode: 'auto', amsgTaskInstruction: '问问对方吃了没' }, llmOutput: '',
      llmResponse: respond('stop', { role: 'assistant', content: '在干嘛呢' }),
    }) as any;
    expect(decision.pushPayloads.at(-1).metadata).not.toHaveProperty('amsgOutputLimitTruncated');
  });

  it('工具轮被截断不算：继续走工具，不留跳过记录', async () => {
    const store = makeFireStore();
    const { decision } = await runFire(store, {
      metadata: { amsgClientTaskId: 'ct-tool', amsgMode: 'auto', amsgTaskInstruction: '问问对方吃了没' }, llmOutput: '',
      llmResponse: respond('length', { role: 'assistant', content: '我翻翻看 [[RECALL: 2026-07]]' }),
    }) as any;
    expect(decision.decision).toBe('tool-request');
    expect(store.rows.has(AMSG_LAST_SKIP_KEY)).toBe(false);
  });
});

describe('推送标题跟着当前角色名', () => {
  it('tool_pack 的 charName 盖过任务行冻结的 contactName', async () => {
    const { ctx, scratch, readState, writeState } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },
        {
          key: AMSG_TOOL_PACK_KEY,
          value: JSON.stringify({
            v: 1, charName: '夜', xhsEnabled: false, activeMemoryMonths: [], memories: [],
            timeAwarenessEnabled: true,
          }),
        },
      ],
    });
    await amsgHooks.onBeforeFire(ctx);
    const decision = await amsgHooks.onLLMOutput({
      sessionId: 'sess_task_42',
      llmResponse: {},
      llmOutputText: '睡了吗',
      contactName: 'Nyah',   // 任务行还顶着改名前的旧名字
      metadata: { charId: CHAR_ID, amsgClientTaskId: 'client-task-1', amsgMode: 'auto' },
      scratch,
      readState,
      writeState,
    } as any) as any;

    expect(decision.decision).toBe('finish');
    expect(decision.pushPayloads[0].title).toBe('来自 夜');
    expect(decision.pushPayloads[0].contactName).toBe('夜');
  });
});

// ⑥ stale 守卫消费端：上游过期不补发时调 onStaleSkip(task, info)，这里写 last_skip
// 让面板能解释「说好的消息为什么凭空消失」。
describe('stale 跳过留痕（onStaleSkip）', () => {
  const TASK_ROW_UUID = '3637dae1-1461-4444-a747-34e406f67acc';
  type SkipEntry = { key: string; value: string | null };
  const makeWriteState = () => vi.fn(
    async (_namespace: string, _entries: SkipEntry[]) => ({ upserted: 1, skipped: 0, deleted: 0 }));
  const lastSkipOf = (writeState: ReturnType<typeof makeWriteState>) => {
    const call = writeState.mock.calls.find(([, entries]) =>
      entries.some((e) => e.key === AMSG_LAST_SKIP_KEY));
    return call
      ? { namespace: call[0], skip: JSON.parse(String(call[1][0].value)) }
      : null;
  };

  it('charId 取 info.metadata.charId，写 reason: stale + 那一次的名义触发时刻', async () => {
    const writeState = makeWriteState();
    const occurrence = '2026-07-25T09:00:00.000Z';
    await amsgStaleSkip(
      { id: 101, uuid: TASK_ROW_UUID },
      {
        reason: 'stale',
        action: 'expired',
        metadata: { charId: CHAR_ID },
        occurrenceMs: Date.parse(occurrence),
        skippedCount: 1,
        nextSendAt: null,
        writeState,
      },
    );
    const written = lastSkipOf(writeState);
    expect(written, '应该写过 last_skip').toBeTruthy();
    expect(written!.namespace).toBe(amsgStateNamespace(CHAR_ID));
    expect(written!.skip.reason).toBe('stale');
    expect(written!.skip.occurrenceMs).toBe(Date.parse(occurrence));
    expect(written!.skip.staleAction).toBe('expired');
  });

  it('诊断任务过期跳过时留一条 fire-settled，不写主动消息的 last_skip', async () => {
    const writeState = makeWriteState();
    const runId = '11111111-1111-4111-8111-111111111111';
    await amsgStaleSkip(
      { id: 103, uuid: runId },
      {
        reason: 'stale', action: 'expired',
        metadata: { charId: 'amsg-diagnostic', amsgKind: 'diagnostic', amsgDiagnosticRunId: runId },
        occurrenceMs: Date.now(), skippedCount: 1, nextSendAt: null, writeState,
      },
    );
    expect(lastSkipOf(writeState)).toBeNull();
    const call = writeState.mock.calls.find(([namespace]) => namespace === 'amsg:diagnostic');
    expect(call, '应该写过诊断记录').toBeTruthy();
    expect(JSON.parse(String(call![1][0].value))).toMatchObject({ runId, event: 'fire-settled', status: 'skipped', reason: 'stale' });
  });

  it('过期没补发的那次也回一条「这次没发」的结果', async () => {
    const emitResult = vi.fn(async (_payload: Record<string, unknown>) => ({ messageId: 'm', pushed: false }));
    const occurrenceMs = Date.parse('2026-07-25T09:00:00.000Z');
    await amsgStaleSkip(
      { id: 101, uuid: TASK_ROW_UUID },
      {
        reason: 'stale', action: 'expired', metadata: { charId: CHAR_ID },
        occurrenceMs, skippedCount: 1, nextSendAt: null,
        writeState: makeWriteState(), emitResult,
      },
    );
    expect(emitResult).toHaveBeenCalledTimes(1);
    expect(emitResult.mock.calls[0][0]).toMatchObject({
      resultKind: 'fire-skipped', charId: CHAR_ID, taskUuid: TASK_ROW_UUID,
      occurrenceMs, reason: 'stale', notification: { show: false },
    });
  });

  // 循环任务的快进跳过也会调这个 hook。跟一次性任务的过期混为一谈的话，每日提醒断更
  // 一天会被面板说成「已经彻底没了」——而它下一次照常响。
  it('循环任务快进：记 fast_forwarded + 跳过次数 + 快进到的下一次', async () => {
    const writeState = makeWriteState();
    await amsgStaleSkip(
      { id: 102, uuid: TASK_ROW_UUID },
      {
        reason: 'stale',
        action: 'fast_forwarded',
        metadata: { charId: CHAR_ID },
        occurrenceMs: Date.parse('2026-07-25T09:00:00.000Z'),
        skippedCount: 4,
        nextSendAt: '2026-07-29T09:00:00.000Z',
        writeState,
      },
    );
    const written = lastSkipOf(writeState);
    expect(written!.skip.staleAction).toBe('fast_forwarded');
    expect(written!.skip.skippedCount).toBe(4);
    expect(written!.skip.nextSendAtMs).toBe(Date.parse('2026-07-29T09:00:00.000Z'));
    // 记的是最早被跳过的那一次，不是快进之后的时间。
    expect(written!.skip.occurrenceMs).toBe(Date.parse('2026-07-25T09:00:00.000Z'));
  });

  // 回归守卫：这个 hook 原先只认 metadata.charId，不分种类。于是服务停摆几小时之后，
  // 一条挂着的门牌整理任务被过期跳过，就会给那个角色写一条「上次主动消息没响、已被
  // 丢弃」——而用户根本没给他排过主动消息。onBeforeFire 里那条 kind-skip 分支特意
  // 躲开了这个谎，但它排在这个 hook 后面，拦不到。
  it('后台任务过期跳过 → 不写 last_skip（面板会拿它当主动消息说谎）', async () => {
    const writeState = makeWriteState();
    await amsgStaleSkip(
      { id: 104, uuid: TASK_ROW_UUID },
      {
        reason: 'stale',
        action: 'expired',
        metadata: { charId: CHAR_ID, [AMSG_TASK_KIND_KEY]: PLATE_CONSOLIDATE_KIND, amsgJobId: 'job-1' },
        occurrenceMs: Date.parse('2026-07-25T09:00:00.000Z'),
        skippedCount: 1,
        nextSendAt: null,
        writeState,
      },
    );
    expect(lastSkipOf(writeState), '门牌整理过期跟主动消息毫无关系').toBeNull();
  });

  it('metadata 缺 charId（真异常）→ warn 放弃留痕，不写也不炸', async () => {
    const writeState = makeWriteState();
    await expect(amsgStaleSkip(
      { id: 100, uuid: TASK_ROW_UUID },
      {
        reason: 'stale',
        action: 'expired',
        metadata: null,
        occurrenceMs: Date.parse('2026-07-25T09:00:00.000Z'),
        skippedCount: 1,
        nextSendAt: null,
        writeState,
      },
    )).resolves.toBeUndefined();
    expect(lastSkipOf(writeState)).toBeNull();
  });

  // 写口由回执载荷直接给。攒一份 fire 级写口的老做法在 isolate 冷启动后的第一跳是
  // 空的，而服务停摆恢复后的第一波过期，正是这个 hook 最该留下痕迹的时候。
  it('这一跳一次 fire 都没跑过，照样留得下痕', async () => {
    const writeState = makeWriteState();
    await amsgStaleSkip(
      { id: 103, uuid: TASK_ROW_UUID },
      {
        reason: 'stale',
        action: 'expired',
        metadata: { charId: CHAR_ID },
        occurrenceMs: Date.parse('2026-07-25T09:00:00.000Z'),
        skippedCount: 1,
        nextSendAt: null,
        writeState,
      },
    );
    expect(lastSkipOf(writeState), 'isolate 冷启动的第一跳也要写得下').toBeTruthy();
  });
});

describe('worker 配置接线', () => {
  it('onAfterSend / onStaleSkip 挂在 config 上（漏接任何一个，发送后回执/过期留痕都静默失效）', () => {
    const cfg = buildWorkerConfig({
      AMSG_MASTER_KEY: 'k'.repeat(64),
      VAPID_EMAIL: 'mailto:a@b.c',
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      DB: {},
    } as any);
    expect(cfg.onFireSettled).toBe(amsgFireSettled);
    expect(cfg.onStaleSkip).toBe(amsgStaleSkip);

    // 同角色的多条任务不并发跑，靠这个分组键。取不到 charId 时返回 null（= 不分组），
    // 别让一批「认不出属于谁」的任务挤成同一组互相堵。
    expect(cfg.serializeBy({ metadata: { charId: 'char-a' } })).toBe('char-a');
    expect(cfg.serializeBy({ metadata: {} })).toBeNull();
    expect(cfg.serializeBy({})).toBeNull();
  });

  // 回归守卫：后台任务原先跟聊天挤在同一个 charId 组里。一次门牌整理最长占住这个角色
  // 120 秒，而它恰恰是在一轮对话刚结束时起跑的——用户下一句话的即时对话任务被排在它
  // 后面，人就干等着「正在输入…」。
  it('后台任务另开一组，不跟同角色的聊天任务串行', () => {
    const cfg = buildWorkerConfig({
      AMSG_MASTER_KEY: 'k'.repeat(64),
      VAPID_EMAIL: 'mailto:a@b.c',
      VAPID_PUBLIC_KEY: 'pub',
      VAPID_PRIVATE_KEY: 'priv',
      DB: {},
    } as any);
    const chatGroup = cfg.serializeBy({ metadata: { charId: 'char-a' } });
    const jobGroup = cfg.serializeBy({
      metadata: { charId: 'char-a', [AMSG_TASK_KIND_KEY]: PLATE_CONSOLIDATE_KIND },
    });

    expect(jobGroup, '同一组的话，聊天要干等门牌整理跑完').not.toBe(chatGroup);
    // 同角色同种后台任务仍要串行：两份整理并发落地就是拿两份旧快照互相盖。
    expect(cfg.serializeBy({
      metadata: { charId: 'char-a', [AMSG_TASK_KIND_KEY]: PLATE_CONSOLIDATE_KIND },
    })).toBe(jobGroup);
    // 不同角色的后台任务照样分得开。
    expect(cfg.serializeBy({
      metadata: { charId: 'char-b', [AMSG_TASK_KIND_KEY]: PLATE_CONSOLIDATE_KIND },
    })).not.toBe(jobGroup);
  });
});

// ─── 配置自检 ───
// 部署这个 worker 最常翻车的两处是「D1 没绑」和「密钥被下一次部署冲掉」。上游遇到
// 这两种都是抛异常 → 被它的全局 catch 吞成一句「服务器内部错误」，且那个响应不带
// CORS 头，浏览器于是连这句话都不给前端读，用户只看得到 "Failed to fetch"——既分不清
// 是哪一样没配，也分不清是不是自己网断了。下面这组把「说清楚缺什么」钉住。
describe('inspectWorkerEnv — 配置自检', () => {
  const fullEnv = {
    AMSG_MASTER_KEY: 'a'.repeat(64),
    VAPID_EMAIL: 'mailto:a@b.c',
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    AMSG_SERVER_TOKEN: 'shared-secret',
    DB: { prepare: () => {} },
  } as any;

  it('配齐了就没有 missing、也没有警告', () => {
    const report = inspectWorkerEnv(fullEnv);
    expect(report.ok).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.warnings).toEqual([]);
  });

  it('D1 没绑时点名 DB，并指向 Bindings（不是 Variables and Secrets，指错地方等于没说）', () => {
    const report = inspectWorkerEnv({ ...fullEnv, DB: undefined });
    expect(report.ok).toBe(false);
    expect(report.missing).toContain('DB');
    expect(report.message).toContain('Bindings');
  });

  it('D1 绑成了别的变量名等同于没绑（上游读的固定是 env.DB）', () => {
    // 绑定存在但不是 D1 实例（比如绑成 KV、或者名字打错导致 env.DB 是 undefined）
    expect(inspectWorkerEnv({ ...fullEnv, DB: {} }).missing).toContain('DB');
  });

  it('master key 缺失时点名它，并说明要存成 Secret（存成明文会被下一次部署冲掉）', () => {
    const report = inspectWorkerEnv({ ...fullEnv, AMSG_MASTER_KEY: '' });
    expect(report.ok).toBe(false);
    expect(report.missing).toContain('AMSG_MASTER_KEY');
    expect(report.message).toContain('Secret');
  });

  it('master key 只有空白字符也算缺（上游只判空，空白串会一路跑到解密才炸）', () => {
    expect(inspectWorkerEnv({ ...fullEnv, AMSG_MASTER_KEY: '   ' }).missing).toContain('AMSG_MASTER_KEY');
  });

  it('master key 格式不对只警告不拦——上游拿它做 SHA-256，长度不对照样能跑，拦了会打挂正常实例', () => {
    const report = inspectWorkerEnv({ ...fullEnv, AMSG_MASTER_KEY: 'short-but-working' });
    expect(report.ok).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.warnings.map((w: any) => w.code)).toContain('MASTER_KEY_FORMAT');
  });

  it('VAPID 缺失只警告不拦：读写任务照常，但到点消息发不出去且界面上毫无异常', () => {
    const report = inspectWorkerEnv({ ...fullEnv, VAPID_PRIVATE_KEY: '' });
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w: any) => w.code)).toContain('VAPID_MISSING');
  });

  it('没配共享密钥时提醒端点是公开的（这种坏法完全静默，不提醒没人会发现）', () => {
    const report = inspectWorkerEnv({ ...fullEnv, AMSG_SERVER_TOKEN: undefined });
    expect(report.ok).toBe(true);
    expect(report.warnings.map((w: any) => w.code)).toContain('SERVER_TOKEN_MISSING');
  });
});

describe('worker 入口 — 配置不全时的响应', () => {
  const brokenEnv = { AMSG_MASTER_KEY: '', DB: undefined } as any;
  const fullEnv = {
    AMSG_MASTER_KEY: 'a'.repeat(64),
    VAPID_EMAIL: 'mailto:a@b.c',
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    DB: { prepare: () => {} },
  } as any;

  const call = (url: string, init: RequestInit = {}, env: any = brokenEnv) =>
    (worker as any).fetch(new Request(url, init), env, { waitUntil: () => {} });

  it('回明确的 WORKER_CONFIG_MISSING，而不是笼统的「服务器内部错误」', async () => {
    const response = await call('https://w.example/messages');
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error.code).toBe('WORKER_CONFIG_MISSING');
    expect(body.error.missing).toEqual(['DB', 'AMSG_MASTER_KEY']);
  });

  it('这个响应必须带 CORS 头，否则浏览器不让前端读，又变回 "Failed to fetch"', async () => {
    const response = await call('https://w.example/messages');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('配置不全时预检照样放行——预检被挡住的话正式请求根本发不出去', async () => {
    const response = await call('https://w.example/messages', { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  // 大 body 走 gzip 上行时请求带 Content-Encoding，而它不在 CORS 安全列表里 ——
  // 预检不放行的话，浏览器连正式请求都不会发，用户侧只看得到一句没有下文的
  // "Failed to fetch"，从外面完全看不出是 CORS 的事。
  it('预检放行 Content-Encoding，否则压过的请求一条都发不出去', async () => {
    const response = await call('https://w.example/instant-chat', { method: 'OPTIONS' });
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Content-Encoding');
  });

  it('/config-check 在配置缺一半时也要能答，否则前端没法告诉用户缺的是哪一样', async () => {
    const response = await call('https://w.example/config-check');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.data.ok).toBe(false);
    expect(body.data.missing).toEqual(['DB', 'AMSG_MASTER_KEY']);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('配置齐全时放行到上游：/vapid-public-key 该由上游回公钥，不能被自检层截胡', async () => {
    const response = await call('https://w.example/vapid-public-key', {}, fullEnv);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, publicKey: 'pub' });
  });

  it('配置齐全时未知路由由上游回 404，不是自检层的 503（否则等于把整个路由表吃掉了）', async () => {
    const response = await call('https://w.example/', {}, fullEnv);
    expect(response.status).toBe(404);
  });
});

// 上游报的 missing 是一摞带类型前缀的串（table: / column: / index:），体检面板按
// 「缺表」「缺列」两类分开说话——两者要用户做的事不一样：缺表点一下连接就建好了，
// 缺列则是升级后没重连的典型症状。
describe('splitSchemaMissing', () => {
  it('按前缀分两摞，列保留表名前缀', () => {
    expect(splitSchemaMissing([
      'table:message_outbox',
      'column:scheduled_messages.last_error',
      'column:client_state.updated_at',
    ])).toEqual({
      missingTables: ['message_outbox'],
      missingColumns: ['scheduled_messages.last_error', 'client_state.updated_at'],
    });
  });

  // 索引缺失对用户来说也是「点一次重新连接」，没必要多造一个词让人分辨。
  it('索引并进「缺表」那一摞', () => {
    expect(splitSchemaMissing(['index:uidx_uuid'])).toEqual({
      missingTables: ['uidx_uuid'],
      missingColumns: [],
    });
  });

  it('什么都不缺时两摞都是空的（这是「一切正常」的判据）', () => {
    expect(splitSchemaMissing([])).toEqual({ missingTables: [], missingColumns: [] });
  });
});

// /debug 是隔着屏幕帮别人看部署时用的：对方只会截图或者把 JSON 贴过来，所以它既要
// 说得足够多（配置、schema、cron），又不能带出任何一样不该外传的东西——它不设防。
describe('classifySchemaProbeError — 自查挂了归到哪一档', () => {
  // 分档的意义全在「用户该做什么」上：unsupported 点一下更新就好，denied 点什么都没用
  // （后端自己的毛病），timeout 再体检一次多半就过。混成一句「查不了」等于什么都没说。
  it('D1 的授权器拒了 → denied', () => {
    expect(classifySchemaProbeError(new Error('D1_ERROR: not authorized: SQLITE_AUTH'))).toBe('denied');
  });

  it('后端太旧、压根没这个方法 → unsupported', () => {
    expect(classifySchemaProbeError(new TypeError('upstream.getSchemaVersion is not a function')))
      .toBe('unsupported');
    expect(classifySchemaProbeError(new Error('[amsg-server] 这个数据库适配器不支持 schema 自查（没实现 describeSchema）。')))
      .toBe('unsupported');
  });

  it('库没在时限内回话 → timeout', () => {
    const aborted = new Error('The operation was aborted');
    aborted.name = 'AbortError';
    expect(classifySchemaProbeError(aborted)).toBe('timeout');
    expect(classifySchemaProbeError(new Error('D1_ERROR: query timed out'))).toBe('timeout');
  });

  it('归不了类的一律 other，绝不误报成上面三档', () => {
    expect(classifySchemaProbeError(new Error('D1_ERROR: something else entirely'))).toBe('other');
    expect(classifySchemaProbeError('一段字符串')).toBe('other');
    expect(classifySchemaProbeError(null)).toBe('other');
  });
});

describe('/debug — 只读诊断', () => {
  /**
   * 假 D1：按 SQL 关键字给回答，只支持这个端点真正会发的那几条。
   *
   * schema 自查（上游的 describeSchema）会发三种：列表、`PRAGMA table_info(表名)`、
   * 索引列表。`columns` 给每张表配列名，不配的表当成没有列——上游会照着自己的建表语句
   * 比对，缺什么它说了算，这里不再自己抄一份期望清单。
   */
  const fakeDb = ({ tables, columns = {}, indexes = [], pending = [], pushRows = 0 }: {
    tables: string[];
    columns?: Record<string, string[]>;
    indexes?: string[];
    pending?: { next_send_at: string }[];
    pushRows?: number;
  }) => ({
    prepare(sql: string) {
      const answer = async () => {
        const pragma = /PRAGMA table_info\((\w+)\)/.exec(sql);
        if (pragma) return { results: (columns[pragma[1]] || []).map((name) => ({ name })) };
        if (sql.includes("type = 'index'")) return { results: indexes.map((name) => ({ name })) };
        if (sql.includes('sqlite_master')) return { results: tables.map((name) => ({ name })) };
        if (sql.includes('push_subscriptions')) return { n: pushRows };
        const nowIso = new Date().toISOString();
        const overdue = pending.filter((task) => task.next_send_at <= nowIso);
        return {
          pending: pending.length,
          overdue: overdue.length,
          oldest: overdue.map((t) => t.next_send_at).sort()[0] ?? null,
        };
      };
      return { bind: () => ({ first: answer }), first: answer, all: answer };
    },
  });

  const ALL_TABLES = ['scheduled_messages', 'client_state', 'push_subscriptions'];

  const envWith = (db: unknown) => ({
    AMSG_MASTER_KEY: 'a'.repeat(64),
    VAPID_EMAIL: 'mailto:a@b.c',
    VAPID_PUBLIC_KEY: 'pub-key',
    VAPID_PRIVATE_KEY: 'priv-key',
    AMSG_SERVER_TOKEN: 'shared-secret',
    DB: db,
  } as any);

  const debug = async (db: unknown) => {
    const response = await (worker as any).fetch(new Request('https://w.example/debug'), envWith(db));
    return (await response.json()).data;
  };

  const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

  it('一个字都不能带出密钥、用户标识或任务正文（这个端点不设防）', async () => {
    const data = await debug(fakeDb({ tables: ALL_TABLES }));
    const dumped = JSON.stringify(data);
    expect(dumped).not.toContain('a'.repeat(64));   // master key
    expect(dumped).not.toContain('priv-key');       // VAPID 私钥
    expect(dumped).not.toContain('shared-secret');  // 共享密钥
    // 公钥是例外：前端订阅时本来就要用它，另有一个公开端点专门返回它。
    // 放进来是为了能一眼比对两边配的是不是同一对。
    expect(data.vapidPublicKey).toBe('pub-key');
  });

  /**
   * 换了 bundle 却没跑 init-tenant 时，已有的表不会自己长出新列，cron 每分钟都会因为
   * 读不到它们而挂——前端一切正常、任务列表也在，就是一条都不发。这一项是那种故障
   * 唯一的可查证据，所以缺列必须点到名（缺哪张表哪一列，而不只是「有问题」）。
   *
   * 「缺哪些」由上游按它自己的建表语句判定，这里只钉住「它说缺，/debug 就得报出来」。
   */
  /**
   * 回归守卫：比对不出来时报 null，**不是 true**。
   *
   * 这一项的全部意义就是查出上面那种漂移。查询本身挂了（个别运行时不让读 sqlite_master /
   * PRAGMA，就是这种长相）却回一句「齐了」，等于在唯一能发现这件事的地方给假绿灯——
   * 库真缺列、cron 每分钟静默挂，而面板一路绿到底。宁可说「不知道」。
   */
  it('schema 比对不出来 → schemaReady 报 null（查不了 ≠ 齐了）', async () => {
    const db = fakeDb({ tables: ALL_TABLES });
    const blind = {
      prepare(sql: string) {
        if (/PRAGMA table_info/.test(sql)) {
          const boom = async () => { throw new Error('D1_ERROR: not authorized: SQLITE_AUTH'); };
          return { bind: () => ({ first: boom }), first: boom, all: boom };
        }
        return db.prepare(sql);
      },
    };
    const data = await debug(blind);
    expect(data.storage.reachable).toBe(true);
    expect(data.storage.schemaReady).toBeNull();
    expect(data.storage.schemaReady).not.toBe(true);
  });

  /**
   * 回归守卫：库里混着 Cloudflare 内部表 `_cf_KV` 时，自查必须绕开它跑完。
   *
   * 2026-08-09 在真机上撞到的：新建的 D1 库自带这张内部表，当时的上游遍历全库逐表
   * 问列，问到它被 D1 一口回绝（SQLITE_AUTH），整个自查断在第一张表上。修复随
   * amsg-server 2.6.0-next.18+ 发布：内部表直接跳过。这个夹具里 `PRAGMA
   * table_info(_cf_KV)` 仍然会炸——上游哪天退回去问它一句，自查就会重新断掉、
   * schemaError 变回 denied，这条就红。
   */
  it('库里混着 _cf_KV 内部表 → 上游跳过它，自查照常跑完', async () => {
    const db = fakeDb({ tables: ['_cf_KV', ...ALL_TABLES] });
    const withInternalTable = {
      prepare(sql: string) {
        if (sql.includes('PRAGMA table_info(_cf_KV)')) {
          const boom = async () => { throw new Error('D1_ERROR: not authorized: SQLITE_AUTH'); };
          return { bind: () => ({ first: boom }), first: boom, all: boom };
        }
        return db.prepare(sql);
      },
    };
    const data = await debug(withInternalTable);
    // 自查没被内部表噎死：跑出了结论（缺不缺另说），且没把 _cf_KV 当成该建的表。
    expect(data.storage.schemaError).toBeNull();
    expect(data.storage.schemaReady).not.toBeNull();
    expect(data.storage.missingTables).not.toContain('_cf_KV');
    // 走完了全程才对得出完整清单：credRefs 那张 llm_credentials 也在比对范围里。
    expect(data.storage.missingTables).toContain('llm_credentials');
  });

  it('自查跑成了就不带 schemaError（有值等于「这次没查成」）', async () => {
    const data = await debug(fakeDb({ tables: ALL_TABLES }));
    expect(data.storage.schemaError).toBeNull();
  });

  /**
   * 回归守卫：一张业务表都没有的库（一键部署完还没点「连接并启用」的样子，只剩
   * `_cf_KV`）绝不许显示成全绿，而且要点得出名来。
   *
   * 旧版上游在这里会被 `_cf_KV` 噎死，「缺哪些表」只能是空数组，界面全靠
   * schemaError 撑着说「查不了」；amsg-server 2.6.0-next.18+ 跳过内部表后，
   * 自查能跑完并点名全部缺表，界面直接说得清「该点重新连接建表」。
   */
  it('库里一张业务表都没有 → 点名全部缺表，空库不算绿', async () => {
    const empty = {
      prepare(sql: string) {
        const answer = async () => {
          if (sql.includes('PRAGMA')) throw new Error('D1_ERROR: not authorized: SQLITE_AUTH');
          if (sql.includes('sqlite_master')) return { results: [{ name: '_cf_KV' }] };
          return { pending: 0, overdue: 0, oldest: null };
        };
        return { bind: () => ({ first: answer }), first: answer, all: answer };
      },
    };
    const data = await debug(empty);
    expect(data.storage.schemaReady).toBe(false);
    expect(data.storage.missingTables).toContain('scheduled_messages');
    expect(data.storage.missingTables).toContain('llm_credentials');
    expect(data.storage.schemaError).toBeNull();
  });

  it('换了 bundle 没跑 init-tenant → 点名缺的那几列（cron 会因此每分钟静默挂）', async () => {
    const data = await debug(fakeDb({
      tables: ALL_TABLES,
      columns: { scheduled_messages: ['id', 'next_send_at', 'status'] },
    }));
    expect(data.storage.schemaReady).toBe(false);
    // 带表名前缀：同名列（created_at 之类）在好几张表里都有，光报列名说不清是哪张。
    expect(data.storage.missingColumns).toContain('scheduled_messages.lease_until');
    expect(data.storage.missingColumns.every((item: string) => item.includes('.'))).toBe(true);
  });

  it('整张表都没有时报的是缺表，不是把它的列一条条列出来', async () => {
    const data = await debug(fakeDb({ tables: ['scheduled_messages'] }));
    expect(data.storage.missingTables).toContain('client_state');
    expect(data.storage.missingColumns.some((item: string) => item.startsWith('client_state.'))).toBe(false);
  });

  /**
   * 回归守卫：schema 查不动的时候不许报假警。
   *
   * 这一项红了意味着「你的库该迁移了」，而用户照着去点「重新连接」并不能解决
   * 「查不了」这件事——反复点、反复红，比不报更糟。
   */
  it('schema 查不了时不报假警（不是所有表都缺）', async () => {
    const brokenDb = {
      prepare(sql: string) {
        const answer = async () => {
          if (sql.includes('PRAGMA')) throw new Error('PRAGMA not supported');
          if (sql.includes('sqlite_master')) return { results: ALL_TABLES.map((name) => ({ name })) };
          return { pending: 0, overdue: 0, oldest: null };
        };
        return { bind: () => ({ first: answer }), first: answer, all: answer };
      },
    };
    const data = await debug(brokenDb);
    expect(data.storage.missingTables).toEqual([]);
    expect(data.storage.missingColumns).toEqual([]);
    expect(data.schema).toBeNull();
  });

  // 这个假库只答得上计数，逐条细账那条查询会失败——下面两条测的正是那时的退路：
  // 只看最老那条晚了多久。逐条判定（重试中不算卡住之类）在 tickReport.test.ts 里用真 SQLite 测。
  it('细账读不了时退回老判据：任务到点很久还挂着 pending → cron 那侧有问题', async () => {
    const data = await debug(fakeDb({
      tables: ALL_TABLES,
      pending: [{ next_send_at: minutesAgo(47) }],
    }));
    expect(data.tick).toBe('stalled');
    expect(data.storage.oldestOverdueMinutes).toBeGreaterThanOrEqual(47);
  });

  it('细账读不了时退回老判据：刚到点一两分钟不算挂——cron 一分钟一跳，得留重试余量', async () => {
    const data = await debug(fakeDb({
      tables: ALL_TABLES,
      pending: [{ next_send_at: minutesAgo(1) }],
    }));
    expect(data.tick).toBe('healthy');
  });

  it('手上没有待发任务时说 idle，不能拿「没活干」当「挂了」报', async () => {
    const data = await debug(fakeDb({ tables: ALL_TABLES }));
    expect(data.tick).toBe('idle');
  });

  it('云端没有推送订阅时看得出来（换 worker 后最常见的「全绿但收不到」）', async () => {
    const empty = await debug(fakeDb({ tables: ALL_TABLES, pushRows: 0 }));
    expect(empty.storage.pushSubscriptionRegistered).toBe(false);
    const registered = await debug(fakeDb({ tables: ALL_TABLES, pushRows: 1 }));
    expect(registered.storage.pushSubscriptionRegistered).toBe(true);
  });

  it('D1 没绑时照样能答（配置全缺的时候正是最需要它的时候）', async () => {
    const data = await debug(undefined);
    expect(data.storage.reachable).toBe(false);
    expect(data.config.ok).toBe(false);
    expect(data.config.missing).toContain('DB');
    expect(data.tick).toBe('unknown');
  });

  it('查库炸了只报错误类型，不把 SQL 片段漏出去', async () => {
    const data = await debug({
      prepare() { throw Object.assign(new Error('near "FROM scheduled_messages": syntax error'), { name: 'D1Error' }); },
    });
    expect(data.storage).toEqual({ reachable: false, error: 'D1Error' });
    expect(JSON.stringify(data)).not.toContain('syntax error');
  });
});

// ─── 即时对话（instant chat） ───
//
// 这条路和主动消息共用同一套 fire 管线，但语义完全相反：用户刚把话说完、正盯着
// 「正在输入…」等回复。三道「到点还该不该发」的门（活跃租约、防穿帮闸、本次任务指令）
// 对它全都不适用，一道没跳过就是「用户发了消息但角色永远不回」；而请求消息要是退回
// 主动消息模板，出来的东西驴唇不对马嘴，用户还看不出这是坏了。下面每条都对着一种。
describe('onBeforeFire — 即时对话分支', () => {
  const CHAT_MESSAGES = [
    { role: 'system', content: '你是 Nyah。' },
    { role: 'user', content: '在吗' },
  ];

  const instantPack = (extra: Record<string, unknown> = {}) => firePackValue(null, {
    chat: { messages: CHAT_MESSAGES, builtAt: PACK_BUILT_AT },
    ...extra,
  });

  /** 即时对话任务：metadata 标 amsgInstantChat，没有 amsgTaskInstruction。 */
  const instantCtx = (opts: {
    charRows?: Array<{ key: string; value: string }>;
    metadata?: Record<string, unknown>;
  } = {}) => makeCtx({
    charRows: opts.charRows ?? [
      { key: AMSG_FIRE_PACK_KEY, value: instantPack() },
      { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
    ],
    metadata: {
      amsgInstantChat: true,
      amsgMode: 'instant',
      amsgTaskInstruction: undefined,
      ...opts.metadata,
    },
  });

  it('请求消息 = 客户端打的那串对话原样 + 末尾追加一块时效信息', async () => {
    const { ctx } = instantCtx();
    const result = fired(await amsgHooks.onBeforeFire(ctx));

    expect(result.messages).toHaveLength(CHAT_MESSAGES.length + 1);
    expect(result.messages.slice(0, 2)).toEqual(CHAT_MESSAGES);
    const appended = result.messages[2];
    expect(appended.role).toBe('system');
    // 到点才知道的东西在这一块里：现在几点
    expect(appended.content).toContain('现在是');
    // 回归守卫：走模板渲染的话这里会出现主动消息那套措辞，用户刚说的话反而没人答
    expect(result.messages.map((m) => m.content).join('\n')).not.toContain('本次任务');
  });

  // 回归守卫：时效块（排程清单 + 额度 + 自主联系说明）曾一律贴在数组最末，压过本地放在
  // 易变尾段末尾的「回到你自己」钢印，角色每轮都被最后一眼的排程说明牵着去排消息。
  it('给了 timelyInsertAt 时，时效块插在本地实时状态段之前；越界退回末尾', async () => {
    const withTail = [...CHAT_MESSAGES, { role: 'system', content: '[System: 实时状态] 回到你自己' }];
    const runWith = async (timelyInsertAt: number) => {
      const { ctx } = instantCtx({
        charRows: [
          { key: AMSG_FIRE_PACK_KEY, value: firePackValue(null, { chat: { messages: withTail, builtAt: PACK_BUILT_AT, timelyInsertAt } }) },
          { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
        ],
      });
      return fired(await amsgHooks.onBeforeFire(ctx)).messages;
    };

    const placed = await runWith(2);
    expect(placed).toHaveLength(withTail.length + 1);
    expect(placed.slice(0, 2)).toEqual(CHAT_MESSAGES);
    expect(placed[2].content).toContain('现在是');
    expect(placed[3]).toEqual(withTail[2]);

    for (const bad of [0, 99]) {
      const appended = await runWith(bad);
      expect(appended.slice(0, 3)).toEqual(withTail);
      expect(appended[3].content).toContain('现在是');
    }
  });

  it('即时对话带工具时写明这次回复从用户最新发来的那条消息算起', async () => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: instantPack() },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
      globalRows: [{ key: AMSG_TOOL_CONFIG_KEY, value: mcpToolConfigValue({ mcpUseNativeTools: true }) }],
      metadata: { amsgInstantChat: true, amsgTaskInstruction: undefined },
    });
    (ctx as any).scheduleTask = vi.fn();
    const text = fired(await amsgHooks.onBeforeFire(ctx)).messages.map((m) => m.content).join('\n');
    expect(text).toContain('这次回复的范围：从用户最新发来的那条消息开始');
    expect(text.match(/这次回复的范围/g)).toHaveLength(1);
    expect(text).not.toContain('主动消息到点了');
  });

  // 本地有常驻自主联系说明，云端以前只教「主动消息发完再接着说」。
  // 空清单也得教：否则用户不明确要求时，角色连第一条都想不起来排。
  it.each([true, false])('空清单仍教自主联系与兑现承诺（原生工具=%s）', async (native) => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: instantPack() },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
      globalRows: [{ key: AMSG_TOOL_CONFIG_KEY, value: mcpToolConfigValue({ mcpUseNativeTools: native }) }],
      metadata: { amsgInstantChat: true, amsgTaskInstruction: undefined },
    });
    const scheduleTask = vi.fn();
    (ctx as any).scheduleTask = scheduleTask;
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    const text = result.messages.map((m) => m.content).join('\n');

    expect(text).toContain('你和小明的联系不只发生在正在聊天的时候');
    expect(text).toContain('惦记、想分享、兑现承诺');
    expect(text).toContain('睡觉、上课、上班、打游戏');
    expect(text).toContain('自己的日程');
    expect(text).toContain('就当场排成真任务，不要只在正文里答应');
    expect(text).toContain('明确说别打扰');
    expect(text).toContain('用户给你定的规矩');
    expect(text.match(/你和小明的联系/g)).toHaveLength(1);
    expect(text).not.toContain('这条消息发完，如果还有话');
    expect(scheduleTask).not.toHaveBeenCalled();

    const tool = result.tools?.find((t) => t.function.name === AMSG_FIRE_SCHEDULE_TOOL);
    if (native) {
      expect(tool?.function.description).toContain('惦记');
      expect(tool?.function.description).not.toContain('你现在正在发一条主动消息');
      expect(text).not.toContain('({"send_at"');
    } else {
      expect(tool).toBeUndefined();
      expect(text).toContain('schedule_active_message({"send_at"');
    }
  });

  it.each(['disabled', 'unsupported'] as const)('不可自主排程时不注入能力简介（%s）', async (reason) => {
    const { ctx } = instantCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: instantPack({ selfScheduleEnabled: reason !== 'disabled' }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    if (reason === 'disabled') (ctx as any).scheduleTask = vi.fn();
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    expect(result.messages.map((m) => m.content).join('\n')).not.toContain('你和小明的联系');
    expect(result.tools?.map((t) => t.function.name) ?? []).not.toContain(AMSG_FIRE_SCHEDULE_TOOL);
  });

  // 图片消息本地是结构化分段，上游把 onBeforeFire 返回的 messages 整个丢进
  // /chat/completions 的请求体（amsg-shared 的 buildLlmRequestBody 只写
  // `messages: llmMessages`，不看 content 的类型）。这里但凡 String() 一下，
  // 模型收到的就是「[object Object]」——而它照样会答，用户只觉得角色答非所问。
  it('结构化 content（图片）原样进请求消息，一个字都不动', async () => {
    const imagePart = { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } };
    const structured = [
      { role: 'system', content: '你是 Nyah。' },
      { role: 'user', content: [{ type: 'text', text: '08:00 [User sent an image]' }, imagePart] },
    ];
    const { ctx } = instantCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(null, {
          chat: { messages: structured, builtAt: PACK_BUILT_AT },
        }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));

    // 逐字相等：不是 [object Object]，也不是被拍平成文字段
    expect(result.messages.slice(0, 2)).toEqual(structured);
    const userMessage = result.messages[1] as unknown as { content: unknown[] };
    expect(Array.isArray(userMessage.content)).toBe(true);
    expect(userMessage.content[1]).toEqual(imagePart);
    // 追加的时效块仍然照挂在最后
    expect(result.messages[2].role).toBe('system');
    expect(result.messages[2].content).toContain('现在是');
  });

  it('给足生成时间（库默认 240s 对一轮带工具的对话不够，用户会以为发失败了）', async () => {
    const { ctx } = instantCtx();
    const result = await amsgHooks.onBeforeFire(ctx) as { totalTimeoutMs?: number };
    expect(result.totalTimeoutMs).toBeGreaterThanOrEqual(600_000);
  });

  it('用户正在热聊也照答（活跃租约那道门是给主动消息让路用的）', async () => {
    const { ctx } = instantCtx({
      charRows: [
        { key: AMSG_CHAT_PRESENCE_KEY, value: presenceValue(NOW.getTime() - 5_000) },
        { key: AMSG_FIRE_PACK_KEY, value: instantPack() },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
      metadata: { amsgExpirePolicy: 'expire' },
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    expect(result.messages[0]).toEqual(CHAT_MESSAGES[0]);
  });

  it('防穿帮闸不拦它（「对话往前走了」正是它要回的那句话）', async () => {
    const anchor = NOW.getTime() - 3600_000;
    const { ctx } = instantCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue(anchor + 60_000, {
          chat: { messages: CHAT_MESSAGES, builtAt: PACK_BUILT_AT },
        }) },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
      metadata: { amsgExpirePolicy: 'expire' },
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    expect(result.messages).toHaveLength(CHAT_MESSAGES.length + 1);
  });

  it('没有 amsgTaskInstruction 不算异常（即时对话没有「本次任务」这回事）', async () => {
    const { ctx } = instantCtx();
    await expect(amsgHooks.onBeforeFire(ctx)).resolves.toHaveProperty('messages');
  });

  it('fire_pack 缺 chat 段 → 抛错，绝不退回主动消息模板', async () => {
    const { ctx } = instantCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: firePackValue() },   // 只有模板、没有 chat
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
    });
    await expect(amsgHooks.onBeforeFire(ctx)).rejects.toThrow('AMSG2_FIRE_STATE_MISSING');
  });

  it('照常给工具（角色在对话里也能查东西、给自己排后续）', async () => {
    const { ctx } = makeCtx({
      charRows: [
        { key: AMSG_FIRE_PACK_KEY, value: instantPack() },
        { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
      ],
      globalRows: [{ key: AMSG_TOOL_CONFIG_KEY, value: mcpToolConfigValue() }],
      metadata: { amsgInstantChat: true, amsgTaskInstruction: undefined },
    });
    // ctx.scheduleTask 存在才教「给自己排下一条」
    (ctx as any).scheduleTask = async () => ({ created: true, id: 1, uuid: 'u', nextSendAt: 'x' });
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    // 有 MCP 工具时最后一条是本地同款的末尾提醒，时效块在它前面。
    expect(result.messages[result.messages.length - 1].content).toContain('[MCP 工具 ON');
    const appended = result.messages[result.messages.length - 2].content;
    expect(appended).toContain('【外部工具');         // MCP 说明块
    expect(appended).toContain('search_memory');
    expect(appended).toContain('给自己排下一条');      // 排程说明块
    expect(result.tools?.map((t) => t.function.name)).toContain('mcp__search_memory');
  });

  it('定时任务照旧走模板渲染（没被这个分支带跑）', async () => {
    const { ctx } = makeCtx({});
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].role).toBe('user');
    expect(result.messages[0].content).toContain('问问对方吃了没');
  });
});

// 角色 2.0 关着且无任务时，即时对话上传的轻量包把 template 填成占位串；欠着即时回复
// 期间用户新排的定时任务可能赶在真模板补传之前到点——照渲就是给用户发那句占位自白。
describe('定时轮撞上即时轻量包的占位模板', () => {
  const stubPackRows = (extra: Record<string, unknown> = {}) => [
    { key: AMSG_FIRE_PACK_KEY, value: firePackValue(null, { template: AMSG2_INSTANT_STUB_TEMPLATE, ...extra }) },
    { key: AMSG_TOOL_PACK_KEY, value: toolPackValue },
  ];

  afterEach(() => configureInstantErrorPush(null));

  it('定时任务 → 抛可重试错（不渲染占位文本、不发 error push）', async () => {
    // 挂上直发通道才验得出「没发」：不挂的话 sendInstantErrorPush 本来就静默跳过
    const sent: unknown[] = [];
    configureInstantErrorPush({
      webpush: { sendNotification: async (_s: unknown, body: string) => { sent.push(JSON.parse(body)); } },
      db: { prepare: () => ({ bind: () => ({ first: async () => null }), first: async () => null }) },
      masterKey: 'a'.repeat(64),
    } as any);

    const { ctx } = makeCtx({ charRows: stubPackRows() });
    const error = await amsgHooks.onBeforeFire(ctx).then(() => null, (e: unknown) => e);
    expect(error, '占位模板不许被当系统提示词渲染出去').toBeInstanceOf(Error);
    expect(String((error as Error).message)).toContain('AMSG2_FIRE_PACK_NOT_READY');
    // 可重试（不带 permanent）：走上游重试梯子，客户端销账后补传真模板自然放行
    expect((error as { permanent?: boolean }).permanent).toBeUndefined();
    // 定时轮不占即时失败通道
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toHaveLength(0);
  });

  it('即时对话不吃这道门：轻量包的 template 本来就是占位串，照常按 chat 段生成', async () => {
    const { ctx } = makeCtx({
      metadata: { amsgMode: 'instant', amsgInstantChat: true, amsgClientTaskId: 'ct-stub' },
      charRows: stubPackRows({ chat: { messages: [{ role: 'user', content: '在吗' }], builtAt: PACK_BUILT_AT } }),
    });
    const result = fired(await amsgHooks.onBeforeFire(ctx));
    expect(result.messages.length).toBeGreaterThan(0);
    // 占位文本一个字都不进请求消息（即时轮不渲染模板）
    expect(JSON.stringify(result.messages)).not.toContain('AMSG2_INSTANT_STUB_TEMPLATE');
  });
});

// 用户正盯着窗口等这条回复时，锁屏横幅是纯打扰（页面自己会上屏）；窗口不可见时又
// 必须弹。SW 的 shouldRenderNotification 按 notification.show 分这两种，worker 表态。
describe('即时对话的推送通知策略', () => {
  const CLIENT_TASK_ID = 'client-instant-1';
  const CHAT_MESSAGES = [{ role: 'user', content: '在吗' }];

  const makeStore = (instant: boolean) => makeFireStore(instant ? CHAT_MESSAGES : undefined);

  /** 这一组只按「即时对话 / 定时任务」分两种任务身份，别的都走模块级那份 runFire。 */
  const fireMeta = (instant: boolean) => ({
    amsgClientTaskId: CLIENT_TASK_ID,
    amsgMode: instant ? 'instant' : 'auto',
    ...(instant ? { amsgInstantChat: true } : { amsgTaskInstruction: '想到什么说什么' }),
  });

  // 推了就得弹（订阅按 userVisibleOnly 建的，不弹要被退订/吊销），打扰交给折叠 + 静音压。
  it('即时对话的推送标 always + 折叠 + 前台才静音，一轮只响一声', async () => {
    const store = makeStore(true);
    const { decision } = await runFire(store, { metadata: fireMeta(true), llmOutput: '在的。怎么啦？' });
    expect(decision.decision).toBe('finish');
    decision.pushPayloads.forEach((push: any, index: number) => {
      expect(push.notification.show).toBe('always');
      // 静不静音交给 SW 按窗口可见性算：写死 true 的话切后台收到回复也不响
      expect(push.notification.silent).toBe('when-visible');
      // 多段回复折叠成一条，靠的是同 tag 互相覆盖
      expect(push.notification.tag).toBe(`amsg-instant-${CHAR_ID}`);
      // 同 tag 默认静默替换，所以这一轮的第一段得 renotify 才叫得到人，后面几段安静更新
      if (index === 0) expect(push.notification.renotify).toBe(true);
      else expect(push.notification).not.toHaveProperty('renotify');
      // 横幅文案还在：策略只是加几个字段，不是把 notification 换掉
      expect(push.notification.body).toBeTruthy();
    });
  });

  it('定时任务的推送不标 show（主动消息前台可见时更该弹）', async () => {
    const store = makeStore(false);
    const { decision } = await runFire(store, { metadata: fireMeta(false), llmOutput: '在的。' });
    for (const push of decision.pushPayloads) {
      expect(push.notification).toBeTruthy();
      expect((push.notification as any).show).toBeUndefined();
      // 折叠 / 静音 / 重新提醒都是即时对话专属的，别顺手把主动消息也一起压安静了
      expect((push.notification as any).silent).toBeUndefined();
      expect((push.notification as any).tag).toBeUndefined();
      expect((push.notification as any).renotify).toBeUndefined();
    }
  });
});

// 情绪评估从浏览器搬进 worker：用户发完就能关页面，情绪底色照样更新。
//
// 两条底线各占一条用例：
//   ① 评估结果得随最后一条 push 回到客户端；而带着副 API apiKey 的那份**评估配置**
//      一个字节都不许出现在任何一条 push 的 metadata 里（push 出了这台 worker 就是
//      推送服务的事了，密钥跟着走等于把用户的副 API 送人）。
//   ② 评估挂了不能连累主回复——用户等的是那句话，情绪只是附赠。
describe('即时对话的云端情绪评估', () => {
  const CLIENT_TASK_ID = 'client-instant-eval';
  const CHAT_MESSAGES = [
    { role: 'system', content: '你是 Nyah。' },
    { role: 'user', content: '在吗' },
  ];
  const EVAL_PROMPT = [
    '你是一个角色情绪分析系统。',
    '__EMOTION_EVAL_SYSTEM_PROMPT__',
    '__EMOTION_EVAL_HISTORY__',
  ].join('\n');
  const EVAL_SPEC = {
    prompt: EVAL_PROMPT,
    api: { baseUrl: 'https://eval.example.com/v1', apiKey: 'sk-secondary-KEYLEAK', model: 'eval-mini' },
  };
  /** 两段正文 → 两条 push，才能验「只挂最后一条」。 */
  const TWO_SEGMENT_OUTPUT = '在的。\n怎么啦？';

  afterEach(() => vi.unstubAllGlobals());

  const makeStore = () => makeFireStore(CHAT_MESSAGES);

  /** 这一组的任务身份是固定的即时对话，只有评估配置那部分按用例变。 */
  const evalFire = (
    store: ReturnType<typeof makeStore>,
    extraMeta: Record<string, unknown>,
    llmOutput = TWO_SEGMENT_OUTPUT,
  ) => runFire(store, {
    metadata: {
      amsgClientTaskId: CLIENT_TASK_ID,
      amsgMode: 'instant',
      amsgInstantChat: true,
      ...extraMeta,
    },
    llmOutput,
  });

  it('评估结果随最后一条 push 回去，而副 API 凭据一条都不带出门', async () => {
    const seen: Array<{ url: string; auth: string | null; body: any }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: any, init: any) => {
      seen.push({
        url: String(input),
        auth: new Headers(init.headers).get('Authorization'),
        body: JSON.parse(init.body),
      });
      return new Response(JSON.stringify({
        choices: [{ message: { content: '{"changed":true,"buffs":[]} EVAL-RAW-MARKER' } }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const store = makeStore();
    const { decision, metadata } = await evalFire(store, { amsgEmotionEval: EVAL_SPEC });
    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads.length).toBeGreaterThanOrEqual(2);

    // 评估真的发出去了：打给副 API、带副 API 的 key、占位符已经被本次对话还原掉
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://eval.example.com/v1/chat/completions');
    expect(seen[0].auth).toBe('Bearer sk-secondary-KEYLEAK');
    const evalContent = String(seen[0].body.messages[0].content);
    expect(evalContent).not.toContain('__EMOTION_EVAL_SYSTEM_PROMPT__');
    expect(evalContent).not.toContain('__EMOTION_EVAL_HISTORY__');
    expect(evalContent).toContain('你是 Nyah。');
    expect(evalContent).toContain('[用户]: 在吗');
    // 主生成看得到的时效块，评估也得看到（不然它连现在几点都不知道）
    expect(evalContent).toContain('现在是');

    // 结果只挂最后一条
    const last = payloads[payloads.length - 1];
    expect(last.metadata.amsgEmotionUpdate).toContain('EVAL-RAW-MARKER');
    expect(last.metadata.amsgEmotionDone).toBe(true);
    for (const payload of payloads.slice(0, -1)) {
      expect(payload.metadata.amsgEmotionUpdate).toBeUndefined();
      expect(payload.metadata.amsgEmotionDone).toBeUndefined();
    }

    // 红线：任何一条 push 的 metadata 都不许带评估配置（里头是副 API 的 apiKey）
    for (const payload of payloads) {
      expect(payload.metadata).not.toHaveProperty('amsgEmotionEval');
    }
    expect(JSON.stringify(payloads)).not.toContain('sk-secondary-KEYLEAK');

    // 纵深防御第一道：onBeforeFire 在捕获点就把这个键从**任务 metadata 对象本身**删了。
    // 上游把同一个对象按引用喂给「hook 不接手时」那条模板路径，那条路径会 `push.metadata
    // = args.metadata` 直接挂上去——只要哪天 onBeforeFire 在某个分支返回了 undefined，
    // 整份凭据就随每条推送出门。删干净了，那条路径也就无从可漏。
    expect(metadata).not.toHaveProperty('amsgEmotionEval');
    expect(JSON.stringify(metadata)).not.toContain('sk-secondary-KEYLEAK');
  });

  it('评估挂了照发主回复（一条 amsgEmotionUpdate 都不挂）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('boom', { status: 500 })));

    const store = makeStore();
    const { decision, metadata } = await evalFire(store, { amsgEmotionEval: EVAL_SPEC });
    expect(decision.decision).toBe('finish');
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    expect(payloads.length).toBeGreaterThanOrEqual(2);
    expect(payloads.map((p) => p.message)).toEqual(['在的。', '怎么啦？']);
    for (const payload of payloads) {
      expect(payload.metadata.amsgEmotionUpdate).toBeUndefined();
      expect(payload.metadata).not.toHaveProperty('amsgEmotionEval');
    }
    // 但「这一轮的评估有结论了」照样要带回去 —— 否则客户端那盏「情绪更新中」
    // 要一直亮到十几分钟后才由安全网熄，用户只看到情绪永远不更新。
    const lastMeta = payloads[payloads.length - 1].metadata;
    expect(lastMeta.amsgEmotionDone).toBe(true);
    // 还捎一句短原因给客户端照实说明白（用户自己部署的 worker，「可查日志」等于没说）
    expect(lastMeta.amsgEmotionError).toContain('副 API HTTP 500');
    // 评估跑挂了也照删不误（凭据的去留跟评估成不成功无关）
    expect(metadata).not.toHaveProperty('amsgEmotionEval');
  });

  // 回归守卫：评估以前是无条件 await 的，而它自己的超时是 120 秒（EMOTION_EVAL_TIMEOUT_MS）。
  // 副 API 一限流 / 挂起，写好的回复就被扣在这儿两分钟：用户一直看着「正在输入…」，
  // 同一句话走本地路径十秒就上屏了（本地那条的情绪评估是 fire-and-forget，从不挡回复）。
  // 工具循环吃掉大半预算时，这两分钟还会把整轮 600 秒的预算顶穿 —— fire 失败重跑，
  // 用户拿到的是一句失败说明，而不是那条已经生成好的回复。
  it('副 API 挂起时不挡回复：等够搭车窗口就先把话发出去', async () => {
    vi.useFakeTimers();
    try {
      // 永不回来的副 API（限流 / 挂起时就是这个样子）
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));

      const store = makeStore();
      const pending = evalFire(store, { amsgEmotionEval: EVAL_SPEC });
      // 先把 hook 链推到「等评估搭车」那一步（中间还有几个 await），再拨表。
      for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(EMOTION_EVAL_RIDE_ALONG_MS);
      const { decision } = await pending;

      expect(decision.decision).toBe('finish');
      const payloads = decision.pushPayloads as Array<Record<string, any>>;
      // 正文一段不少地发出去了 —— 这才是用户在等的东西
      expect(payloads.map((p) => p.message)).toEqual(['在的。', '怎么啦？']);

      const lastMeta = payloads[payloads.length - 1].metadata;
      // 结果没赶上就不搭这班车，但也不作废：挂引用键 + pending 标记，客户端对着键
      // 轮询补落（灯继续亮着，等 amsgFireSettled 把迟到的结果写进旁路）。
      expect(lastMeta.amsgEmotionUpdate).toBeUndefined();
      expect(lastMeta.amsgEmotionRef).toBe(`emotion_update:${CLIENT_TASK_ID}`);
      expect(lastMeta.amsgEmotionPending).toBe(true);
      expect(lastMeta.amsgEmotionDone).toBeUndefined();
      expect(lastMeta.amsgEmotionError).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  // 晚投不丢：没赶上顺风车的评估，收尾（amsgFireSettled）等它出结果写进旁路存储，
  // 客户端按 push 上的引用键轮询补落。回归守卫——以前这一轮评估是直接作废的。
  it('没赶上的评估晚投不丢：收尾时写进旁路存储', async () => {
    vi.useFakeTimers();
    try {
      let resolveEval!: (r: Response) => void;
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { resolveEval = resolve; })));

      const store = makeStore();
      const pending = evalFire(store, { amsgEmotionEval: EVAL_SPEC });
      for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(EMOTION_EVAL_RIDE_ALONG_MS);
      const { decision, scratch } = await pending;
      const lastMeta = (decision.pushPayloads as Array<Record<string, any>>).slice(-1)[0].metadata;
      expect(lastMeta.amsgEmotionPending).toBe(true);

      // 收尾开始后评估才回来 → 结果落进旁路键，客户端轮询取得到
      const settling = amsgFireSettled({
        status: 'sent', sentCount: 2, task: { retry_count: 0 },
        scratch, writeState: store.writeState,
      } as any);
      resolveEval(new Response(JSON.stringify({
        choices: [{ message: { content: '{"changed":true,"buffs":[]} LATE-EVAL-MARKER' } }],
      }), { status: 200, headers: { 'content-type': 'application/json' } }));
      for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
      await settling;

      expect(store.rows.get(`emotion_update:${CLIENT_TASK_ID}`)).toContain('LATE-EVAL-MARKER');
    } finally {
      vi.useRealTimers();
    }
  });

  // 未落进收件箱也没送出去时，本轮终止，客户端没有晚投评估可接收。
  it('推送没送出去时收尾不写晚投评估', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));

      const store = makeStore();
      const pending = evalFire(store, { amsgEmotionEval: EVAL_SPEC });
      for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(EMOTION_EVAL_RIDE_ALONG_MS);
      const { scratch } = await pending;

      const settling = amsgFireSettled({
        status: 'failed', willRetry: false, sentCount: 0, task: { retry_count: 0 },
        error: new Error('push send failed'),
        scratch, writeState: store.writeState,
      } as any);
      for (let i = 0; i < 8; i += 1) await vi.advanceTimersByTimeAsync(0);
      await settling;

      expect(store.rows.has(`emotion_update:${CLIENT_TASK_ID}`)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('即时对话失败后不再为重试缓存情绪评估结果', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '{"changed":true,"buffs":[]} FAILED-EVAL-MARKER' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const store = makeStore();
    const { scratch } = await evalFire(store, { amsgEmotionEval: EVAL_SPEC });
    const error = new Error('生成失败');
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, task: { retry_count: 0 }, error,
      scratch, writeState: store.writeState,
    } as any);
    expect((error as Error & { permanent?: boolean }).permanent).toBeUndefined();
    expect(store.rows.has(`emotion_update:${CLIENT_TASK_ID}`)).toBe(false);
  });

  // 正常情况下评估早就跑完了，搭车窗口一秒都用不上——不能因为加了窗口就变成「每轮都等」。
  it('评估已经跑完时立刻搭上车，不白等那个窗口', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '{"changed":true,"buffs":[]} FAST-EVAL' } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const startedAt = Date.now();
    const { decision } = await evalFire(makeStore(), { amsgEmotionEval: EVAL_SPEC });
    const lastMeta = (decision.pushPayloads as Array<Record<string, any>>).slice(-1)[0].metadata;
    expect(lastMeta.amsgEmotionUpdate).toContain('FAST-EVAL');
    expect(Date.now() - startedAt).toBeLessThan(EMOTION_EVAL_RIDE_ALONG_MS);
  });

  // 报错正文里带回一小段够定位是限流还是鉴权就行，但**绝不能把 key 带出来**：
  // 个别中转会把整个请求（含 Authorization 头）回显在错误页里，而这句话要走 push 出门。
  it('失败原因里的凭据打码（中转把请求回显在错误页里也不漏）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      'Unauthorized for Bearer sk-secondary-KEYLEAK on model eval-mini', { status: 401 })));

    const store = makeStore();
    const { decision } = await evalFire(store, { amsgEmotionEval: EVAL_SPEC });
    const payloads = decision.pushPayloads as Array<Record<string, any>>;
    const reason = String(payloads[payloads.length - 1].metadata.amsgEmotionError);

    expect(reason).toContain('副 API HTTP 401');
    expect(reason).toContain('***');
    expect(reason).not.toContain('sk-secondary-KEYLEAK');
    expect(JSON.stringify(payloads)).not.toContain('sk-secondary-KEYLEAK');
  });

  it('评估模型没吐东西 → 原因说清是「没输出」，不是网络问题', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '' }, finish_reason: 'stop' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const store = makeStore();
    const { decision } = await evalFire(store, { amsgEmotionEval: EVAL_SPEC });
    const lastMeta = (decision.pushPayloads as Array<Record<string, any>>).slice(-1)[0].metadata;
    expect(lastMeta.amsgEmotionDone).toBe(true);
    expect(lastMeta.amsgEmotionUpdate).toBeUndefined();
    expect(lastMeta.amsgEmotionError).toContain('评估模型没有输出内容');
    expect(lastMeta.amsgEmotionError).toContain('stop');
  });

  it('评估撞上输出上限、只有思考 → 不拿思考当结果，原因说清是输出上限', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{ message: { content: '', reasoning_content: '{"changed": true, "buffs": [' }, finish_reason: 'length' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })));

    const store = makeStore();
    const { decision } = await evalFire(store, { amsgEmotionEval: EVAL_SPEC });
    const lastMeta = (decision.pushPayloads as Array<Record<string, any>>).slice(-1)[0].metadata;
    expect(lastMeta.amsgEmotionDone).toBe(true);
    expect(lastMeta.amsgEmotionUpdate).toBeUndefined();
    expect(lastMeta.amsgEmotionError).toContain('输出上限（max_tokens）太小');
  });

  // 上游判「这次 hook 不接手」的依据就是 onBeforeFire 返回 null/undefined，那之后走的
  // 模板路径会把整份解密 metadata 直接挂上每条推送。即时对话这条路绝不能落到那儿——
  // 一是凭据，二是那条路会拿主动消息的模板去答用户刚说的话。
  it('即时对话永远不返回 undefined（返回了就等于把整轮交给上游模板路径）', async () => {
    // 评估会真发一个请求，这里只关心返回值，随便挡掉（不挡就去解真域名，慢且看网络脸色）
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const store = makeStore();
    const scratch: Record<string, unknown> = {};
    const metadata = {
      charId: CHAR_ID, amsgClientTaskId: CLIENT_TASK_ID,
      amsgMode: 'instant', amsgInstantChat: true,
      amsgEmotionEval: EVAL_SPEC,
    };
    const result = await amsgHooks.onBeforeFire({
      task: {
        id: 42, uuid: TASK_UUID, contactName: 'Nyah', recurrenceType: 'none',
        nextSendAt: '2026-07-25T12:00:00.000Z', metadata,
      },
      userId: 'u1', readState: store.readState, writeState: store.writeState,
      now: NOW, scratch,
    } as any);

    expect(result).not.toBeUndefined();
    expect(result).not.toBeNull();
    expect(result).toHaveProperty('messages');
    // 就算哪天真漏出去了，凭据也已经不在那个对象上了（第一道防线的意义就在这儿）
    expect(metadata).not.toHaveProperty('amsgEmotionEval');
  });

  // 只删这一个键：别的字段（防穿帮闸的锚点、任务归属键、amsgMode…）后面还要用，
  // 顺手删多了会以静默走样的方式坏掉——比如 amsgMode 没了，推送就成了 'auto'。
  it('只摘走评估配置，别的任务字段一个不动', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500 })));
    const store = makeStore();
    const { metadata } = await evalFire(store, {
      amsgEmotionEval: EVAL_SPEC,
    });
    expect(metadata).not.toHaveProperty('amsgEmotionEval');
    expect(metadata).toMatchObject({
      charId: CHAR_ID,
      amsgClientTaskId: CLIENT_TASK_ID,
      amsgMode: 'instant',
      amsgInstantChat: true,
    });
  });

  it('没配评估就一个请求都不发（老配置 / 没开情绪评估的角色）', async () => {
    const fetchSpy = vi.fn(async () => new Response('never', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    const store = makeStore();
    const { decision } = await evalFire(store, {});
    expect(decision.decision).toBe('finish');
    expect(fetchSpy).not.toHaveBeenCalled();
    for (const payload of decision.pushPayloads as Array<Record<string, any>>) {
      expect(payload.metadata.amsgEmotionUpdate).toBeUndefined();
    }
  });
});

describe('即时对话的接线', () => {
  const fullEnv = {
    AMSG_MASTER_KEY: 'a'.repeat(64),
    VAPID_EMAIL: 'mailto:a@b.c',
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    DB: { prepare: () => {} },
  } as any;

  const call = (url: string, init: RequestInit = {}, env: any = fullEnv) =>
    (worker as any).fetch(new Request(url, init), env, { waitUntil: () => {} });

  it('/config-check 带包装层能力标志（设置页拿它当唯一的版本门槛）', async () => {
    const response = await call('https://w.example/config-check');
    const body = await response.json();
    expect(body.data.instantChat).toBe(true);
    expect(body.data.anthropicMessages).toBe(true);
  });

  /**
   * 回归守卫：「有这条路由」和「这条路真的能用」必须分开报。
   *
   * 自更新是由用户那台 Worker 上的**旧代码**执行的，而旧代码不认识 Durable Object——
   * 它传上去的新 bundle 不带 INSTANT_TICK 绑定。于是有个中间态：代码是新的、
   * workerVersion 也对上了，`/instant-chat` 却只能回 503。只报 instantChat / 版本号的话，
   * 前端会一边说「已经是最新版」一边发一条挂一条。前端的能力门槛认的就是这个字段。
   */
  it('/config-check 单独报起跳器接没接上：没绑定就是 false', async () => {
    const body = await (await call('https://w.example/config-check')).json();
    expect(body.data.instantTick).toBe(false);
    // 中间态的长相：路由在、版本号也是新的，唯独这条路跑不动。
    expect(body.data.instantChat).toBe(true);
    expect(typeof body.data.workerVersion).toBe('string');
  });

  it('/config-check 报自更新能力：配了 CF_API_TOKEN 才算有，检查过没有从诊断表读', async () => {
    const without = await (await call('https://w.example/config-check')).json();
    expect(without.data.selfUpdate).toEqual({ supported: false, state: null });
    const withToken = { ...fullEnv, CF_API_TOKEN: 'cf' };
    const body = await (await call('https://w.example/config-check', {}, withToken)).json();
    expect(body.data.selfUpdate.supported).toBe(true);
    // 桩出来的 DB 读不了诊断表 → 从没查过
    expect(body.data.selfUpdate.state).toBeNull();
  });

  describe('/self-update 的通道（canary 加入 / 退出走这条）', () => {
    /** 只认诊断表那两句 SQL 的小桩：够 readDiagnosticValue / writeDiagnosticValue 用。 */
    const diagnosticsDb = () => {
      const rows = new Map<string, string>();
      const statement = (sql: string, params: unknown[] = []) => ({
        bind: (...values: unknown[]) => statement(sql, values),
        first: async () => (sql.startsWith('SELECT value') && rows.has(String(params[0])) ? { value: rows.get(String(params[0])) } : null),
        run: async () => {
          if (sql.includes('INSERT INTO worker_diagnostics')) rows.set(String(params[0]), String(params[1]));
          return { success: true };
        },
      });
      return { prepare: (sql: string) => statement(sql), rows };
    };
    const BUNDLE = `// src_default as default\n${'x'.repeat(200 * 1024)}`;
    const env = (db: any, extra: Record<string, unknown> = {}) => ({
      ...fullEnv, DB: db, AMSG_SERVER_TOKEN: 'shared', CF_API_TOKEN: 'cf', CF_SCRIPT_NAME: 'w', CF_ACCOUNT_ID: 'acc', ...extra,
    });
    const realFetch = globalThis.fetch;
    let pulled: string[] = [];
    let uploadOk = true;
    afterEach(() => { globalThis.fetch = realFetch; });
    const stub = () => {
      pulled = [];
      globalThis.fetch = (async (input: any, init: any = {}) => {
        const url = String(input);
        if (url.includes('raw.githubusercontent.com')) { pulled.push(new URL(url).pathname); return new Response(BUNDLE); }
        if ((init.method ?? 'GET') === 'PUT' && !uploadOk) {
          return Response.json({ success: false, errors: [{ code: 10000, message: 'boom' }] }, { status: 400 });
        }
        if (url.endsWith('/settings')) return Response.json({ success: true, result: { bindings: [] } });
        return Response.json({ success: true, result: {} });
      }) as typeof fetch;
    };
    const post = (workerEnv: any, body?: string) =>
      (worker as any).fetch(
        new Request('https://w.example/self-update', { method: 'POST', headers: { 'X-Client-Token': 'shared' }, body }),
        workerEnv,
        { waitUntil: () => {} },
      );

    it('/config-check 报 bundleChannel：没记过、D1 读不了都是 stable', async () => {
      const body = await (await call('https://w.example/config-check')).json();
      expect(body.data.bundleChannel).toBe('stable');
    });

    it('带 canary 装成功 → 记下通道，/config-check 跟着报 canary；之后不带通道的调用继续拉 canary', async () => {
      stub();
      uploadOk = true;
      const db = diagnosticsDb();
      const response = await post(env(db), JSON.stringify({ channel: 'canary' }));
      expect(response.status).toBe(200);
      expect((await response.json()).data.channel).toBe('canary');
      expect(db.rows.get('bundle_channel')).toBe('canary');
      expect(pulled).toEqual(['/Tosd0/sullyos-workers/canary/amsg/worker.bundle.js']);

      const check = await (await call('https://w.example/config-check', {}, env(db))).json();
      expect(check.data.bundleChannel).toBe('canary');

      stub();
      await post(env(db));
      expect(pulled).toEqual(['/Tosd0/sullyos-workers/canary/amsg/worker.bundle.js']);
    });

    it('装失败不写通道', async () => {
      stub();
      uploadOk = false;
      const db = diagnosticsDb();
      const response = await post(env(db), JSON.stringify({ channel: 'canary' }));
      uploadOk = true;
      expect(response.status).toBe(400);
      expect((await response.json()).error.code).toBe('UPLOAD_FAILED');
      expect(db.rows.has('bundle_channel')).toBe(false);
    });

    it('通道值不认识 → 400 INVALID_CHANNEL；自定义成品包地址要换线 → 400 CUSTOM_BUNDLE_URL', async () => {
      stub();
      const db = diagnosticsDb();
      const invalid = await post(env(db), JSON.stringify({ channel: 'beta' }));
      expect(invalid.status).toBe(400);
      expect((await invalid.json()).error.code).toBe('INVALID_CHANNEL');

      const custom = await post(env(db, { AMSG_BUNDLE_URL: 'https://example.com/w.js' }), JSON.stringify({ channel: 'canary' }));
      expect(custom.status).toBe(400);
      expect((await custom.json()).error.code).toBe('CUSTOM_BUNDLE_URL');
      expect(pulled).toEqual([]);
      expect(db.rows.has('bundle_channel')).toBe(false);
    });
  });

  describe('/self-update/check（冷启动顺手问一句该更新了没）', () => {
    const checkEnv = { ...fullEnv, AMSG_SERVER_TOKEN: 'shared', CF_API_TOKEN: 'cf', CF_SCRIPT_NAME: 'w' };
    const post = (env: any, headers: Record<string, string> = { 'X-Client-Token': 'shared' }, ctx?: any) =>
      (worker as any).fetch(new Request('https://w.example/self-update/check', { method: 'POST', headers }), env, ctx ?? { waitUntil: () => {} });

    it('门跟 /self-update 一样高：共享密钥对不上 401、没配 CF_API_TOKEN 400', async () => {
      expect((await post(checkEnv, { 'X-Client-Token': 'wrong' })).status).toBe(401);
      expect((await post({ ...checkEnv, AMSG_SERVER_TOKEN: undefined })).status).toBe(401);
      const noToken = await post({ ...checkEnv, CF_API_TOKEN: undefined });
      expect(noToken.status).toBe(400);
      expect((await noToken.json()).error.code).toBe('CF_TOKEN_MISSING');
    });

    it('过了门就回 202 走人，检查本身塞进 waitUntil 跑', async () => {
      const waited: Promise<unknown>[] = [];
      const response = await post(checkEnv, undefined, { waitUntil: (p: Promise<unknown>) => waited.push(p) });
      expect(response.status).toBe(202);
      expect((await response.json()).data.accepted).toBe(true);
      expect(waited).toHaveLength(1);
      // 桩 DB 上跑不动，但必须吞掉而不是让 waitUntil 里的 promise 拒绝
      await expect(waited[0]).resolves.toBeUndefined();
    });

    it('预检要放行，否则带自定义头的正式请求根本发不出去', async () => {
      const response = await (worker as any).fetch(new Request('https://w.example/self-update/check', { method: 'OPTIONS' }), checkEnv);
      expect(response.status).toBe(204);
    });
  });

  it('/config-check 绑定在就是 true', async () => {
    const withTick = { ...fullEnv, INSTANT_TICK: { idFromName: () => ({}), get: () => ({ fetch: async () => new Response(null, { status: 204 }) }) } };
    const body = await (await call('https://w.example/config-check', {}, withTick)).json();
    expect(body.data.instantTick).toBe(true);
  });

  it('/instant-chat 的预检要放行，否则带自定义头的正式请求根本发不出去', async () => {
    const response = await call('https://w.example/instant-chat', { method: 'OPTIONS' });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('/instant-chat 只接受 POST', async () => {
    const response = await call('https://w.example/instant-chat', { method: 'GET' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('配置不全时 /instant-chat 也回 503（不进上游、不半路落状态）', async () => {
    const response = await call(
      'https://w.example/instant-chat',
      { method: 'POST', body: '{}' },
      { AMSG_MASTER_KEY: '', DB: undefined } as any,
    );
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('WORKER_CONFIG_MISSING');
  });

  it('不再显式配 claimLeaseMs：租约交给上游的心跳续租（30s 一跳滚动，isolate 死后 ~90s 接手）', () => {
    // 回归守卫：把 claimLeaseMs 加回来会关不掉心跳（上游按「配置了就用你的」处理的是
    // 无心跳分支的 TTL），isolate 死亡恢复窗又变回按最长 fire 定格的十几分钟。
    // 心跳自己会盖住即时对话 600s 的 fire——fire 跑多久租约就滚多久。
    const cfg = buildWorkerConfig(fullEnv) as Record<string, unknown>;
    expect(cfg.claimLeaseMs).toBeUndefined();
  });
});

// 即时对话终态失败的直发通知：判死那一刻推一条 messageKind:'error'，前台当场收尾、
// 后台弹横幅，不用干等 60s 点名。红线是「还会重试的失败绝不发」——报错完回复又到
// 是双通道老教训里最伤的误报。回归守卫：没有直发通道时这些场合一条 push 都不会有。
describe('即时对话终态失败的直发 error push', () => {
  const CLIENT_TASK_ID = 'client-task-errpush';
  const CHAT_MESSAGES = [
    { role: 'system', content: '你是 Nyah。' },
    { role: 'user', content: '在吗' },
  ];
  const INSTANT_META = {
    amsgClientTaskId: CLIENT_TASK_ID,
    amsgMode: 'instant',
    amsgInstantChat: true,
  };

  const makeErrorPushDeps = () => {
    const sent: Array<{ subscription: any; body: any }> = [];
    const row = {
      user_id: 'u1',
      // 明文兜底路径：解密失败 → 按明文 JSON 再试（老部署的订阅行）
      subscription: JSON.stringify({ endpoint: 'https://push.example/e1', keys: {} }),
    };
    const first = vi.fn(async () => row);
    const deps = {
      webpush: {
        sendNotification: vi.fn(async (subscription: unknown, body: string) => {
          sent.push({ subscription, body: JSON.parse(body) });
        }),
      },
      db: { prepare: vi.fn(() => ({ bind: vi.fn(() => ({ first })), first })) },
      masterKey: 'a'.repeat(64),
    };
    return { deps, sent };
  };

  afterEach(() => configureInstantErrorPush(null));

  it('上游确认不再重试的失败 → 直发 error push（always + 折叠 + 静音）', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    const store = makeFireStore(CHAT_MESSAGES);
    const { scratch } = await runFire(store, { metadata: INSTANT_META, llmOutput: '在的。' });
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0,
      task: { retry_count: 3, user_id: 'u1' },
      error: new Error('LLM 上游 502'),
      scratch, writeState: store.writeState,
    } as any);

    expect(sent).toHaveLength(1);
    const payload = sent[0].body;
    expect(payload.messageKind).toBe('error');
    expect(payload.metadata.taskUuid).toBe(TASK_UUID);
    expect(payload.metadata.charId).toBe(CHAR_ID);
    expect(payload.metadata.reason).toContain('LLM 上游 502');
    // 这条是绕过库自己直发的 push，收了不弹就是白记一笔账，只能标 always
    expect(payload.notification.show).toBe('always');
    expect(payload.notification.silent).toBe('when-visible');
    expect(payload.notification.tag).toBe(`amsg-instant-${CHAR_ID}`);
    // 这一轮到此为止，横幅是唯一会去叫人的东西：不带 renotify 它会悄悄顶掉刚才那条回复
    expect(payload.notification.renotify).toBe(true);
    expect(payload.messageId).toBe(`err_${TASK_UUID}`);
    // 订阅行按 user_id 查、明文兜底解出来
    expect((sent[0].subscription as any).endpoint).toBe('https://push.example/e1');
  });

  // 回归守卫：整批已经落进收件箱的失败（推送服务 5xx 之类），上游重试只补推原文、客户端
  // 也补收得到——这时候发失败通知 / 写 chat_fail，用户会在回复到了之后还看到报错。
  it('整批已落进收件箱的失败（outboxed）→ 不发 error push、不写 chat_fail', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    const store = makeFireStore(CHAT_MESSAGES);
    const { scratch } = await runFire(store, { metadata: INSTANT_META, llmOutput: '在的。' });
    const writesBefore = store.writeState.mock.calls.length;
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, outboxed: true,
      task: { retry_count: 3, user_id: 'u1' },
      error: new Error('push 503'),
      scratch, writeState: store.writeState,
    } as any);

    expect(sent).toHaveLength(0);
    const newKeys = store.writeState.mock.calls.slice(writesBefore)
      .flatMap(([, entries]: any) => entries.map((e: { key: string }) => e.key));
    expect(newKeys).not.toContain(AMSG_CHAT_FAIL_KEY);
  });

  // permanent 终态（fireStateError 那族）最典型的发生位置在挂 stash 之前：收尾那份因
  // 读不到 stash 提前走人，一条通知都发不出——只能由 fail() 当场补发。回归守卫：
  // 这族失败以前是零通知，用户锁屏干等到超时。
  it('onBeforeFire 挂 stash 之前的 permanent 失败 → 恰好 1 条 error push（收尾不双发）', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    // 即时任务 + 云端没有 fire_pack：fail() 在挂 stash 之前抛 permanent 终态
    const { ctx, scratch } = makeCtx({
      metadata: { amsgMode: 'instant', amsgInstantChat: true, amsgClientTaskId: 'ct-err' },
      charRows: [],
    });
    const error = await amsgHooks.onBeforeFire(ctx).then(() => null, (e: unknown) => e);
    expect((error as { permanent?: boolean }).permanent).toBe(true);

    // fail() 的直发是 fire-and-forget，等它落地
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body.messageKind).toBe('error');
    expect(sent[0].body.metadata.taskUuid).toBe(TASK_UUID);
    expect(sent[0].body.metadata.reason).toContain('fire_pack');
    expect(sent[0].body.messageId).toBe(`err_${TASK_UUID}`);

    // 上游随后照常调收尾（status failed、scratch 上没有 stash）→ 不双发
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, task: { retry_count: 0 }, error,
      scratch, writeState: vi.fn(async () => ({ upserted: 0, skipped: 0, deleted: 0 })),
    } as any);
    expect(sent).toHaveLength(1);
  });

  // 挂上 stash 之后才炸出的 permanent 也是终态（上游一跳就把行标 failed），
  // 不能拿「retry 还没打光」当没到终态——那样这族失败同样零通知。
  it('挂上 stash 之后的 permanent 失败 → 收尾直发，不用等重试打光', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    const store = makeFireStore(CHAT_MESSAGES);
    const { scratch } = await runFire(store, { metadata: INSTANT_META, llmOutput: '在的。' });
    const error = Object.assign(new Error('状态坏了，重试也没用'), { permanent: true });
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0, task: { retry_count: 0, user_id: 'u1' }, error,
      scratch, writeState: store.writeState,
    } as any);

    expect(sent).toHaveLength(1);
    expect(sent[0].body.messageKind).toBe('error');
    expect(sent[0].body.metadata.reason).toContain('状态坏了');
  });

  it('即时对话首次生成失败通知用户，不修改上游错误对象', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    const store = makeFireStore(CHAT_MESSAGES);
    const { scratch } = await runFire(store, { metadata: INSTANT_META, llmOutput: '在的。' });
    const error = new Error('中转返回了没有统一错误码的失败');
    await amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0,
      task: { retry_count: 0, user_id: 'u1' },
      error,
      scratch, writeState: store.writeState,
    } as any);

    expect((error as Error & { permanent?: boolean }).permanent).toBeUndefined();
    expect(sent).toHaveLength(1);
    expect(sent[0].body.metadata.reason).toBe(error.message);
  });

  it.each([true, null, undefined])('上游未确认终态（willRetry=%s）时不提前报错', async (willRetry) => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);
    const store = makeFireStore(CHAT_MESSAGES);
    const { scratch } = await runFire(store, { metadata: INSTANT_META, llmOutput: '在的。' });
    const writesBefore = store.writeState.mock.calls.length;
    await amsgFireSettled({
      status: 'failed', willRetry, sentCount: 0,
      task: { retry_count: 99, user_id: 'u1' },
      error: new Error('仍由上游决定是否重试'),
      scratch, writeState: store.writeState,
    } as any);
    expect(sent).toHaveLength(0);
    const newKeys = store.writeState.mock.calls.slice(writesBefore)
      .flatMap(([, entries]: any) => entries.map((entry: { key: string }) => entry.key));
    expect(newKeys).not.toContain(AMSG_CHAT_FAIL_KEY);
  });

  it('skip-push（空输出，一锤定音）→ 直发，横幅文案是人话', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    const store = makeFireStore(CHAT_MESSAGES);
    const { decision } = await runFire(store, { metadata: INSTANT_META, llmOutput: '' });
    expect((decision as any).decision).toBe('skip-push');

    expect(sent).toHaveLength(1);
    expect(sent[0].body.metadata.reason).toBe('empty-generation');
    expect(sent[0].body.notification.body).toContain('没有生成内容');
  });

  it('stale 跳过（一锤定音）→ 直发', async () => {
    const { deps, sent } = makeErrorPushDeps();
    configureInstantErrorPush(deps as any);

    const writeState = vi.fn(async () => ({ upserted: 1, skipped: 0, deleted: 0 }));
    await amsgStaleSkip(
      { id: 1, uuid: TASK_UUID },
      {
        reason: 'stale', action: 'expired',
        metadata: { charId: CHAR_ID, amsgInstantChat: true },
        occurrenceMs: Date.now(), skippedCount: 1, nextSendAt: null,
        writeState,
      } as any,
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].body.metadata.reason).toBe('stale');
  });

  // 回归守卫：带思考的模型把输出上限用在思考上、正文一个字没有时，即时对话要说清原因。
  // reason 仍是 empty-generation（旧客户端按白名单认 reason），原因放在可选字段 outputLimit 上。
  describe('空正文是因为达到输出上限', () => {
    const LIMIT_RESPONSE = {
      choices: [{ finish_reason: 'length', message: { role: 'assistant', content: '', reasoning_content: '想了很久' } }],
    };
    const STOP_RESPONSE = {
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '' } }],
    };
    const chatFailOf = (store: ReturnType<typeof makeFireStore>) => JSON.parse(store.rows.get(AMSG_CHAT_FAIL_KEY)!);

    it('chat_fail 与失败推送都带 outputLimit，横幅说明是输出上限', async () => {
      const { deps, sent } = makeErrorPushDeps();
      configureInstantErrorPush(deps as any);
      const store = makeFireStore(CHAT_MESSAGES);
      const { decision } = await runFire(store, { metadata: INSTANT_META, llmOutput: '', llmResponse: LIMIT_RESPONSE });
      expect(decision).toMatchObject({ decision: 'skip-push' });
      expect(chatFailOf(store)).toMatchObject({ reason: 'empty-generation', outputLimit: true });
      expect(sent).toHaveLength(1);
      expect(sent[0].body.metadata).toMatchObject({ reason: 'empty-generation', outputLimit: true });
      expect(sent[0].body.notification.body).toContain('输出上限（max_tokens）太小');
    });

    it('正常结束的空正文（模型选择不说 / 拒答）不带 outputLimit，文案照旧', async () => {
      const { deps, sent } = makeErrorPushDeps();
      configureInstantErrorPush(deps as any);
      const store = makeFireStore(CHAT_MESSAGES);
      await runFire(store, { metadata: INSTANT_META, llmOutput: '', llmResponse: STOP_RESPONSE });
      expect(chatFailOf(store)).not.toHaveProperty('outputLimit');
      expect(sent[0].body.metadata).not.toHaveProperty('outputLimit');
      expect(sent[0].body.notification.body).toBe('模型这一轮没有生成内容，可以重新发一次。');
    });
  });

  it('直发通道没配（deps 为 null）时静默跳过，收尾不炸', async () => {
    const store = makeFireStore(CHAT_MESSAGES);
    const { scratch } = await runFire(store, { metadata: INSTANT_META, llmOutput: '在的。' });
    await expect(amsgFireSettled({
      status: 'failed', willRetry: false, sentCount: 0,
      task: { retry_count: 3, user_id: 'u1' },
      error: new Error('LLM 上游 502'),
      scratch, writeState: store.writeState,
    } as any)).resolves.toBeUndefined();
  });
});

// 回归守卫：「登记状态全绿、到点一条都不来」的唯一出口。
//
// 浏览器有订阅、库里也登记着同一条 endpoint，两边都自洽，但那条 endpoint 在推送服务
// 那侧已经作废——推过去只换回一个 410。这件事只有推送服务知道，所以事实由上游
// amsg-server 结构化写进 last_error.pushStatus，这里只负责读出来。
//
// 关键约束：**只认 pushStatus 这个结构化字段，不去解析 reason 那句人话**。reason 是
// 给用户看的自由文本，拿它当接口用的话，上游改个措辞这里就静默失效，而且不会有任何
// 测试挂——那正是「全绿但一条不来」重新长出来的方式。
describe('inspectPushDelivery — 推送有没有真的送出去', () => {
  const REGISTERED_AT = Date.parse('2026-08-10T04:00:00.000Z');

  /** 一个只回 last_error 列的假 D1。 */
  const fakeDb = (rows: Array<{ last_error: string | null }>, explode = false) => ({
    prepare: () => ({
      all: async () => {
        if (explode) throw new Error('no such column: last_error');
        return { results: rows };
      },
      bind: () => ({ first: async () => null }),
      first: async () => null,
    }),
  }) as any;

  const failureRow = (at: string, extra: Record<string, unknown>) => ({
    last_error: JSON.stringify({ at, occurrence: at, reason: '随便什么人话摘要', ...extra }),
  });

  it('认结构化的 410，交出状态码和时刻', async () => {
    const result = await inspectPushDelivery(
      fakeDb([failureRow('2026-08-10T05:06:00.000Z', { pushStatus: 410 })]),
      REGISTERED_AT,
    );
    expect(result).toEqual({
      gone: { status: 410, atMs: Date.parse('2026-08-10T05:06:00.000Z') },
      registeredAtMs: REGISTERED_AT,
    });
  });

  it('404（端点根本不存在）同样算失效', async () => {
    const result = await inspectPushDelivery(
      fakeDb([failureRow('2026-08-10T05:06:00.000Z', { pushStatus: 404 })]),
      REGISTERED_AT,
    );
    expect(result?.gone?.status).toBe(404);
  });

  it('reason 里写着 410 但没有 pushStatus → 不认', async () => {
    // 这条就是「别把人话当接口」的守卫：上游给不出结构化字段时，宁可报「没查到」，
    // 也不去正则匹配一句随时会变的错误摘要。
    const result = await inspectPushDelivery(
      fakeDb([{
        last_error: JSON.stringify({
          at: '2026-08-10T05:06:00.000Z',
          reason: 'Web Push delivery failed: 410 Gone — push subscription has unsubscribed or expired.',
        }),
      }]),
      REGISTERED_AT,
    );
    expect(result).toEqual({ gone: null, registeredAtMs: REGISTERED_AT });
  });

  it('别的推送失败（403 / 500）不算订阅失效——重置订阅治不了那些', async () => {
    const result = await inspectPushDelivery(
      fakeDb([
        failureRow('2026-08-10T05:06:00.000Z', { pushStatus: 403 }),
        failureRow('2026-08-10T05:07:00.000Z', { pushStatus: 500 }),
      ]),
      REGISTERED_AT,
    );
    expect(result?.gone).toBeNull();
  });

  it('多条里挑最近的那次——用户要判断的是「现在还坏不坏」', async () => {
    const result = await inspectPushDelivery(
      fakeDb([
        failureRow('2026-08-10T05:06:00.000Z', { pushStatus: 410 }),
        failureRow('2026-08-10T06:30:00.000Z', { pushStatus: 410 }),
        failureRow('2026-08-10T02:00:00.000Z', { pushStatus: 410 }),
      ]),
      REGISTERED_AT,
    );
    expect(result?.gone?.atMs).toBe(Date.parse('2026-08-10T06:30:00.000Z'));
  });

  it('坏 JSON / 时刻解析不出来的行跳过，不带崩整次自查', async () => {
    const result = await inspectPushDelivery(
      fakeDb([
        { last_error: '不是 JSON' },
        { last_error: null },
        failureRow('不是时间', { pushStatus: 410 }),
      ]),
      REGISTERED_AT,
    );
    expect(result).toEqual({ gone: null, registeredAtMs: REGISTERED_AT });
  });

  it('查询本身挂了（老库没有 last_error 列）→ null = 这一项没查出来', async () => {
    // 界面拿 null 显示「没查成」，不是绿灯——假绿灯正是这一整条链要治的病。
    expect(await inspectPushDelivery(fakeDb([], true), REGISTERED_AT)).toBeNull();
  });
});

// 交付顺序守卫（这条挂着 = 这活还没干完，不是坏了）。
//
// 上面那段 inspectPushDelivery 读的是上游写进 last_error 的 pushStatus，而**上游从
// 2.6.0-next.20 才开始写它**。依赖还锁在更早的版本时打出来的 bundle 是最坏的组合：
// 「查了这一项」（probed: true）+「一次都没被退回」（gone 永远是 null）= 一个理直气壮
// 的绿灯，而整条改动的存在意义就是干掉这个绿灯。
//
// 所以这条测试就是发布门禁：上游发版、这边 pnpm up 到 next.20 之后它自己会变绿。
describe('打包进来的 amsg-server 得会写 pushStatus', () => {
  it('依赖版本 >= 2.6.0-next.20（低于它 inspectPushDelivery 会一路绿灯说谎）', async () => {
    const pkg = JSON.parse(
      await readFile(new URL('../../../package.json', import.meta.url), 'utf-8'),
    );
    const version = String(
      pkg.devDependencies?.['@rei-standard/amsg-server']
      ?? pkg.dependencies?.['@rei-standard/amsg-server'],
    );
    expect(
      isAmsgServerVersionAtLeast(version, '2.6.0-next.20'),
      `package.json 里还锁着 ${version}：那个版本的上游不写 last_error.pushStatus，`
      + '打出来的 worker 会把「推送投递」这一项一路报绿。等上游发版后升到 next.20 再打 bundle。',
    ).toBe(true);
  });
});

// 开场那道租约门只查一次，生成要几十秒：这期间用户在本地开口的话，主动消息没看到新对话，
// 跟本地那轮回复会同时落到聊天里各说各的。推送前要再查一次，聊上了就不发、留回执。
describe('推送前复查：生成期间用户开口了', () => {
  const EXPIRE_META = { amsgMode: 'auto', amsgTaskInstruction: '想到什么说什么', amsgExpirePolicy: 'expire' };

  /** 跑一次 fire，在 onBeforeFire 和 onLLMOutput 之间写进一份 presence（模拟生成期间用户开口）。 */
  const fireWithPresenceInBetween = async (metadata: Record<string, unknown>, presence?: string) => {
    const store = makeFireStore();
    const scratch: Record<string, unknown> = {};
    const meta = { charId: CHAR_ID, ...metadata };
    const emitResult = vi.fn(async () => ({}));
    await amsgHooks.onBeforeFire({
      task: {
        id: FIRE_TASK_ID, uuid: TASK_UUID, contactName: 'Nyah', recurrenceType: 'none',
        nextSendAt: FIRE_NEXT_SEND_AT, metadata: meta,
      },
      userId: 'u1', readState: store.readState, writeState: store.writeState,
      now: NOW, scratch, emitResult,
    } as any);
    if (presence) store.rows.set(AMSG_CHAT_PRESENCE_KEY, presence);
    const decision = await amsgHooks.onLLMOutput({
      sessionId: `sess_task_${FIRE_TASK_ID}@1`, taskId: FIRE_TASK_ID, taskUuid: TASK_UUID,
      llmResponse: {}, llmOutputText: '在干嘛呀', contactName: 'Nyah',
      metadata: meta, scratch, readState: store.readState, writeState: store.writeState, emitResult,
    } as any) as any;
    return { decision, store, emitResult };
  };

  it('生成期间来了一条新的用户消息（租约已过期也算）→ 不发，留 last_skip 和回执', async () => {
    // activeAt 故意很旧：只靠「最近一条用户消息变新了」判，不依赖设备时钟准不准。
    const { decision, store, emitResult } = await fireWithPresenceInBetween(
      EXPIRE_META,
      presenceValue(NOW.getTime() - 10 * 60_000, { lastUserMessageAt: NOW.getTime() + 5_000 }),
    );
    expect(decision.decision).toBe('skip-push');
    expect(JSON.parse(store.rows.get(AMSG_LAST_SKIP_KEY) ?? '{}').reason).toBe('chat-overlap');
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ resultKind: 'fire-skipped', reason: 'chat-overlap' }));
  });

  it('生成期间开了新鲜租约（本地正在回复）→ 不发', async () => {
    const { decision } = await fireWithPresenceInBetween(
      EXPIRE_META,
      presenceValue(Date.now(), { lastUserMessageAt: null }),
    );
    expect(decision.decision).toBe('skip-push');
  });

  it('生成期间用户进了见面 → 不发，原因记成 in-person', async () => {
    const { decision, store, emitResult } = await fireWithPresenceInBetween(
      EXPIRE_META,
      presenceValue(Date.now(), { lastUserMessageAt: null, scene: 'date' }),
    );
    expect(decision.decision).toBe('skip-push');
    expect(JSON.parse(store.rows.get(AMSG_LAST_SKIP_KEY) ?? '{}').reason).toBe('in-person');
    expect(emitResult).toHaveBeenCalledWith(expect.objectContaining({ reason: 'in-person' }));
  });

  it('生成期间没人开口 → 照常发', async () => {
    const { decision, store } = await fireWithPresenceInBetween(EXPIRE_META);
    expect(decision.decision).toBe('finish');
    expect(store.rows.has(AMSG_LAST_SKIP_KEY)).toBe(false);
  });

  it('到点必发（force）不复查', async () => {
    const { decision } = await fireWithPresenceInBetween(
      { ...EXPIRE_META, amsgExpirePolicy: 'force' },
      presenceValue(Date.now(), { lastUserMessageAt: Date.now() }),
    );
    expect(decision.decision).toBe('finish');
  });
});
