/**
 * 代跑任务的契约（环境无关叶子模块）
 *
 * 「本机拼、云端代跑」：浏览器照原样拼好这次要发给模型的完整请求，不自己发，而是把消息和
 * 参数交给用户自己的 CF Worker；Worker 只负责调模型、把原始结果存成附件送回来，不理解
 * 任何业务。结果回到浏览器后由各功能原来的解析和落库代码处理（见 utils/cloudGen/）。
 *
 * 这份文件是 Worker 和浏览器共用的那张契约：任务种类、一次性输入放在哪、输入和结果长什么样。
 *
 * 往这里加代码前先确认：不 import 任何带浏览器依赖的模块（db / safeApi / context 等）。
 * `pnpm build:workers` 会把这份打进 amsg worker bundle。
 */

// ─── 种类与存放位置 ───────────────────────────────────

/** 任务的业务种类（metadata.amsgKind），Worker 按它分派到代跑 handler。 */
export const CLOUD_GEN_KIND = 'cloud-gen';

/** 结果的名字（emitResult 的 resultKind），客户端按它分流。 */
export const CLOUD_GEN_RESULT_KIND = 'cloud-gen';

/**
 * 代跑的 client_state 命名空间，放两种东西：任务输入（cloudGenJobKey，跑完即删），和每个角色
 * 最近一条见面云端回复（cloudGenDateReplyKey，留到过期）。Worker 给它配 clientStateTtl；代跑按键
 * 只读自己那条。
 *
 * 不和门牌整理共用 `amsg:job`：门牌整理会把 `amsg:job` 整个读出来解密，而代跑输入装的是整份
 * 上下文（人格模拟一份就几十 KB），放在一起会拖慢每次门牌整理。
 */
export const CLOUD_GEN_NAMESPACE = 'amsg:cloud-gen';

/** 代跑输入在云端最多留几天（跑完就删，这只是删除失败时的兜底）。 */
export const CLOUD_GEN_TTL_DAYS = 3;

/** 代跑输入在命名空间里的 key。 */
export const cloudGenJobKey = (jobId: string): string => `gen:${jobId}`;

/**
 * Worker 记下的「这个角色最近一条见面云端回复」，与任务输入同住一个命名空间，借它的保留期清理。
 * 每个角色只有一条；见面离开提醒到点时用（worker/amsg/src/dateCloudReply.ts）。
 */
const DATE_REPLY_KEY_PREFIX = 'date-reply:';
export const cloudGenDateReplyKey = (charId: string): string => `${DATE_REPLY_KEY_PREFIX}${charId}`;
export const readCloudGenDateReplyCharId = (key: string | undefined): string | null =>
  key?.startsWith(DATE_REPLY_KEY_PREFIX) ? key.slice(DATE_REPLY_KEY_PREFIX.length) || null : null;

/** 任务 metadata 上标用途的键（Worker 的分组串行键要带上它）。 */
export const CLOUD_GEN_PURPOSE_META_KEY = 'amsgCloudGenPurpose';

/**
 * 单次代跑的总时长上限，与即时对话同一档。上游单轮模型调用的上限同为 10 分钟，
 * 且不超过这次 fire 剩下的时间，所以一次生成最长就是这个值。
 */
export const CLOUD_GEN_TOTAL_TIMEOUT_MS = 600_000;

/**
 * 接入代跑的功能。新增一项要同步 Worker bundle（结果和凭据行都按它认）；Worker 在 /config-check
 * 的 cloudGenPurposes 里报自己认识哪些，前端按用途问（probeCloudGenSupportDetailed）。
 */
export const CLOUD_GEN_PURPOSES = [
  'schedule', 'persona-sim', 'dream', 'date', 'memory-extract', 'memory-compress', 'memory-digest', 'memory-plate',
  'friend-feed', 'friend-reply', 'check-phone',
] as const;
export type CloudGenPurpose = typeof CLOUD_GEN_PURPOSES[number];

export const isCloudGenPurpose = (value: unknown): value is CloudGenPurpose =>
  typeof value === 'string' && (CLOUD_GEN_PURPOSES as readonly string[]).includes(value);

/** 用户停在对话里等下一句的功能，不弹顶部小条。客户端的 CLOUD_GEN_PURPOSE_META.interactive 从这里派生。 */
const INTERACTIVE_PURPOSES: readonly CloudGenPurpose[] = ['date'];
export const isInteractiveCloudGenPurpose = (purpose: CloudGenPurpose): boolean => INTERACTIVE_PURPOSES.includes(purpose);

/**
 * 用户多半在原处看着等结果的功能：上面那些，加上等的时候可以随便离开、照样弹小条的。Worker 据此给
 * 完成通知带折叠和前台静音（一轮一条，不处理会堆满通知栏）；客户端据此拉账本更勤。
 */
const WAITED_IN_PLACE_PURPOSES: readonly CloudGenPurpose[] = [...INTERACTIVE_PURPOSES, 'friend-feed', 'friend-reply', 'check-phone'];
export const isWaitedInPlaceCloudGenPurpose = (purpose: CloudGenPurpose): boolean => WAITED_IN_PLACE_PURPOSES.includes(purpose);

/**
 * 一次只能做一件的功能：见面的下一轮要接在上一轮后面；记忆整理和门牌的后一份要看到前一份的结果。
 * 其余功能里互不相干的两件事（刷新两个虚构应用、接两条动态的话）各跑各的。
 */
const ONE_AT_A_TIME_PURPOSES: readonly CloudGenPurpose[] = [...INTERACTIVE_PURPOSES, 'memory-extract', 'memory-compress', 'memory-digest', 'memory-plate'];
export const isOneAtATimeCloudGenPurpose = (purpose: CloudGenPurpose): boolean => ONE_AT_A_TIME_PURPOSES.includes(purpose);

/** 任务 metadata 上标「哪一件事」的键（登记表的 subject），Worker 只拿它分组。 */
export const CLOUD_GEN_SUBJECT_META_KEY = 'amsgCloudGenSubject';

/**
 * 分组串行键：同组同时只跑一份，后一份会被租约挡下、等 cron，所以客户端照同一个键把关（cloudGen/submit.ts）。
 * 不同用途分开排，一次 24000 token 的人格模拟挡不住日程；同一用途里互不相干的两件事也分开。
 */
export const cloudGenSerializeKey = (charId: string, purpose: string, subject?: unknown): string =>
  `${charId}#${CLOUD_GEN_KIND}#${purpose}${typeof subject === 'string' && isCloudGenPurpose(purpose) && !isOneAtATimeCloudGenPurpose(purpose) ? `#${subject}` : ''}`;

// ─── 输入（客户端写、Worker 读） ─────────────────────

/** 结构化正文的分段。图片的 url 可以是外链、data URL，或外置后的 `amsgblob:` 令牌（见 amsgChatBlobs.ts）。 */
export type CloudGenContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface CloudGenMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | CloudGenContentPart[];
}

export interface CloudGenJobInput {
  v: 1;
  jobId: string;
  purpose: CloudGenPurpose;
  charId: string;
  /** 只用于云端数据管理里显示归属，Worker 不读。 */
  charName?: string;
  /** 本机那次请求的 messages，原样；大图只留令牌，本体在 `amsg:chat-blob`。 */
  messages: CloudGenMessage[];
  /** 完成时的通知文案，和点开后的去处（noticeTarget.ts，不给就进角色私聊）；null = 不通知，只进收件箱。 */
  notify: { title: string; body: string; target?: string } | null;
  /** 见面重掷：被换掉的那条回复在见面记录里的正文。Worker 随新回复记下，离开提醒据此把旧的换掉。 */
  dateRerollReplaces?: string;
}

export function buildCloudGenJobInput(args: Omit<CloudGenJobInput, 'v'>): CloudGenJobInput {
  return { v: 1, ...args };
}

const isRole = (value: unknown): value is CloudGenMessage['role'] =>
  value === 'system' || value === 'user' || value === 'assistant';

const isContentPart = (value: unknown): value is CloudGenContentPart => {
  const part = value as { type?: unknown; text?: unknown; image_url?: { url?: unknown } | null } | null;
  if (part?.type === 'text') return typeof part.text === 'string';
  return part?.type === 'image_url' && typeof part.image_url?.url === 'string';
};

/** 代跑收不收这条消息：纯文本，或由文本段、图片段组成的正文。提交口和 Worker 用同一份判断。 */
export const isCloudGenMessage = (value: unknown): value is CloudGenMessage => {
  const m = value as { role?: unknown; content?: unknown } | null;
  if (!m || !isRole(m.role)) return false;
  return typeof m.content === 'string'
    || (Array.isArray(m.content) && m.content.length > 0 && m.content.every(isContentPart));
};

/** 读回输入。形状对不上返回 null：Worker 据此判这份输入坏了，不拿半份去生成。 */
export function parseCloudGenJobInput(raw: unknown): CloudGenJobInput | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  if (o.v !== 1 || typeof o.jobId !== 'string' || !o.jobId) return null;
  if (!isCloudGenPurpose(o.purpose) || typeof o.charId !== 'string' || !o.charId) return null;
  if (!Array.isArray(o.messages) || o.messages.length === 0) return null;
  const messages: CloudGenMessage[] = [];
  for (const m of o.messages) {
    if (!isCloudGenMessage(m)) return null;
    messages.push({ role: m.role, content: m.content });
  }
  let notify: CloudGenJobInput['notify'] = null;
  if (o.notify !== null) {
    const n = o.notify as Record<string, unknown> | undefined;
    if (!n || typeof n.title !== 'string' || typeof n.body !== 'string') return null;
    notify = { title: n.title, body: n.body, ...(typeof n.target === 'string' && n.target ? { target: n.target } : {}) };
  }
  return {
    v: 1, jobId: o.jobId, purpose: o.purpose, charId: o.charId, messages, notify,
    ...(typeof o.charName === 'string' ? { charName: o.charName } : {}),
    ...(o.purpose === 'date' && typeof o.dateRerollReplaces === 'string' && o.dateRerollReplaces
      ? { dateRerollReplaces: o.dateRerollReplaces } : {}),
  };
}

// ─── 附件里的原始结果 ─────────────────────────────────

/** 模型这一次回了什么。存成附件，不进推送正文（人格模拟一份就超过推送上限）。 */
export interface CloudGenOutput {
  v: 1;
  content: string;
  reasoning: string;
  finishReason: string | null;
}

export function parseCloudGenOutput(raw: unknown): CloudGenOutput | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  const o = obj as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || o.v !== 1) return null;
  if (typeof o.content !== 'string' || typeof o.reasoning !== 'string') return null;
  if (o.finishReason !== null && typeof o.finishReason !== 'string') return null;
  return { v: 1, content: o.content, reasoning: o.reasoning, finishReason: o.finishReason };
}

// ─── 结果（Worker 写、客户端读） ─────────────────────

export interface CloudGenAttachmentRef {
  version: 1;
  namespace: string;
  key: string;
  taskUuid: string;
  occurrenceMs: number;
  expiresAt: number;
}

/** 供应商回报的用量，只有数字和服务商自报的模型名。 */
export interface CloudGenUsage {
  promptTokens?: number;
  completionTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  backendModel?: string;
}

interface CloudGenResultBase {
  resultKind: typeof CLOUD_GEN_RESULT_KIND;
  v: 1;
  jobId: string;
  purpose: CloudGenPurpose;
  charId: string;
  usage?: CloudGenUsage;
}

export type CloudGenResult =
  | (CloudGenResultBase & { ok: true; attachment: CloudGenAttachmentRef })
  | (CloudGenResultBase & { ok: false; error: { code: string; message: string } });

const finiteCount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

export const normalizeCloudGenUsage = (value: unknown): CloudGenUsage | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const u = value as Record<string, unknown>;
  const out: CloudGenUsage = {};
  for (const key of ['promptTokens', 'completionTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const) {
    const n = finiteCount(u[key]);
    if (n !== undefined) out[key] = n;
  }
  if (typeof u.backendModel === 'string' && u.backendModel) out.backendModel = u.backendModel.slice(0, 200);
  return Object.keys(out).length > 0 ? out : undefined;
};

const parseAttachmentRef = (value: unknown): CloudGenAttachmentRef | null => {
  const r = value as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || r.version !== 1) return null;
  if (typeof r.namespace !== 'string' || typeof r.key !== 'string' || typeof r.taskUuid !== 'string') return null;
  if (typeof r.occurrenceMs !== 'number' || typeof r.expiresAt !== 'number') return null;
  return {
    version: 1, namespace: r.namespace, key: r.key, taskUuid: r.taskUuid,
    occurrenceMs: r.occurrenceMs, expiresAt: r.expiresAt,
  };
};

/** 错误文案截短：它要进收件箱和界面，不该把上游整段报文带过来。 */
const ERROR_MESSAGE_MAX_CHARS = 300;

export function buildCloudGenResult(
  args: { jobId: string; purpose: CloudGenPurpose; charId: string; usage?: CloudGenUsage }
    & ({ ok: true; attachment: CloudGenAttachmentRef } | { ok: false; error: { code: string; message: string } }),
): CloudGenResult {
  const usage = normalizeCloudGenUsage(args.usage);
  const base = {
    resultKind: CLOUD_GEN_RESULT_KIND as typeof CLOUD_GEN_RESULT_KIND, v: 1 as const,
    jobId: args.jobId, purpose: args.purpose, charId: args.charId,
    ...(usage ? { usage } : {}),
  };
  return args.ok
    ? { ...base, ok: true, attachment: args.attachment }
    : {
      ...base, ok: false,
      error: { code: args.error.code.slice(0, 64), message: args.error.message.slice(0, ERROR_MESSAGE_MAX_CHARS) },
    };
}

/** 读回一条结果；形状对不上返回 null（客户端据此销账丢弃）。 */
export function parseCloudGenResult(raw: unknown): CloudGenResult | null {
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  if (o.resultKind !== CLOUD_GEN_RESULT_KIND || o.v !== 1) return null;
  if (typeof o.jobId !== 'string' || !o.jobId || typeof o.charId !== 'string' || !o.charId) return null;
  if (!isCloudGenPurpose(o.purpose)) return null;
  const usage = normalizeCloudGenUsage(o.usage);
  const base = {
    resultKind: CLOUD_GEN_RESULT_KIND as typeof CLOUD_GEN_RESULT_KIND, v: 1 as const,
    jobId: o.jobId, purpose: o.purpose, charId: o.charId,
    ...(usage ? { usage } : {}),
  };
  if (o.ok === true) {
    const attachment = parseAttachmentRef(o.attachment);
    return attachment ? { ...base, ok: true, attachment } : null;
  }
  if (o.ok === false) {
    const e = o.error as Record<string, unknown> | null;
    const code = typeof e?.code === 'string' && e.code ? e.code : 'unknown';
    const message = typeof e?.message === 'string' ? e.message : '';
    return { ...base, ok: false, error: { code, message } };
  }
  return null;
}
