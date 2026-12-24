/**
 * 代跑（本机拼、云端代跑）在浏览器这一侧的公共类型。
 *
 * 一次代跑的生命周期：入口照原样拼好请求 → trySubmitCloudGeneration 交给 Worker（在飞登记表
 * 记一笔 running）→ Worker 调模型、结果存附件 → 结果回到 utils/amsgResults.ts → results.ts
 * 读附件、拼回 OpenAI 形状的响应 → 交给这个功能的落地函数（landers/）→ 登记表变成
 * landed / failed，等界面收走。
 */

import type { AppID } from '../../types';
import type { ApiCallMeta } from '../apiCallLog';
import type { LlmApiType } from '../llmEndpoint';
import { CLOUD_GEN_PURPOSES, isInteractiveCloudGenPurpose, type CloudGenPurpose } from '../amsgCloudGenJob';

export type { CloudGenPurpose } from '../amsgCloudGenJob';
export { CLOUD_GEN_PURPOSES, isCloudGenPurpose } from '../amsgCloudGenJob';

/** 在飞登记表与已落地底账的 localStorage 键（见 registry.ts）。 */
export const CLOUD_GEN_JOBS_KEY = 'amsg2_cloud_gen_jobs_v1';
export const CLOUD_GEN_DONE_KEY = 'amsg2_cloud_gen_done_v1';

/** 「本功能不再提醒」：按功能记住不再显示云端生成小条（见 hint.ts）。 */
export const CLOUD_GEN_HINT_OFF_KEY = 'amsg2_cloud_gen_hint_off_v1';
/** 已落地、还没被用户打开的结果（如还没看的梦），按功能 + 角色各一份（见 pending.ts）。 */
export const CLOUD_GEN_PENDING_PREFIX = 'amsg2_cloud_gen_pending_v1:';
/** 门牌整理的在飞记号和已落地底账，按角色各一份（见 memoryPalace/roomPlateCloud.ts）。 */
export const PLATE_JOB_INFLIGHT_PREFIX = 'mp_plateJobInFlight_';
export const PLATE_JOB_DONE_PREFIX = 'mp_plateJobDone_';

/**
 * 这是不是代跑（含门牌整理）的本机键。它们描述的是这台设备上在飞或刚落地的任务、这台设备上的提醒偏好，不进备份。
 */
export const isCloudGenStorageKey = (key: string): boolean =>
  key === CLOUD_GEN_JOBS_KEY || key === CLOUD_GEN_DONE_KEY || key === CLOUD_GEN_HINT_OFF_KEY
  || key.startsWith(CLOUD_GEN_PENDING_PREFIX) || key.startsWith(PLATE_JOB_INFLIGHT_PREFIX) || key.startsWith(PLATE_JOB_DONE_PREFIX);

export interface CloudGenPurposeMeta {
  label: '日程' | '人格模拟' | '梦境' | '见面' | '记忆提取' | '记忆压缩' | '记忆消化' | '哔哔' | '哔哔接话' | '查手机';
  /** 「完成时通知」的默认值。用户主动发起的默认通知，自动触发的（日程）默认不通知。 */
  defaultNotify: boolean;
  /** 用户停在对话里等下一句：不弹顶部小条。名单在 amsgCloudGenJob.ts，Worker 也用。 */
  interactive?: true;
  /** 后台整理，用户不在场：不通知、不弹小条，几种用途在设置里合用「记忆整理」一个开关。 */
  silent?: true;
}

const PURPOSE_META: Record<CloudGenPurpose, Omit<CloudGenPurposeMeta, 'interactive'>> = {
  schedule: { label: '日程', defaultNotify: false },
  'persona-sim': { label: '人格模拟', defaultNotify: true },
  dream: { label: '梦境', defaultNotify: true },
  date: { label: '见面', defaultNotify: true },
  'memory-extract': { label: '记忆提取', defaultNotify: false, silent: true },
  'memory-compress': { label: '记忆压缩', defaultNotify: false, silent: true },
  'memory-digest': { label: '记忆消化', defaultNotify: false, silent: true },
  'friend-feed': { label: '哔哔', defaultNotify: true },
  'friend-reply': { label: '哔哔接话', defaultNotify: true },
  'check-phone': { label: '查手机', defaultNotify: true },
};

/** 每个功能的名字、通知默认值和性质。「云端生成」开关一律默认开。 */
export const CLOUD_GEN_PURPOSE_META = Object.fromEntries(CLOUD_GEN_PURPOSES.map((purpose) => [
  purpose, { ...PURPOSE_META[purpose], ...(isInteractiveCloudGenPurpose(purpose) ? { interactive: true } : {}) },
])) as Record<CloudGenPurpose, CloudGenPurposeMeta>;

/** 「记忆整理」开关的键：管所有后台整理用途，以及不走代跑的门牌整理（memoryPalace/roomPlateCloud.ts）。 */
export const MEMORY_CLOUD_GEN_SWITCH = 'memory';
export type CloudGenSwitchKey = CloudGenPurpose | typeof MEMORY_CLOUD_GEN_SWITCH;

export interface CloudGenSwitchRow {
  key: CloudGenSwitchKey;
  label: string;
  /** 这个开关管的用途。问 Worker 支不支持时逐个问。 */
  purposes: readonly CloudGenPurpose[];
  /** 没有「完成时通知」，也没有顶部小条可恢复。 */
  silent?: true;
}

/** 设置里「云端生成」的各行，每个用途都归其中一行管。记忆的几种用途对用户是同一件事，合成一行。 */
export const CLOUD_GEN_SWITCHES: readonly CloudGenSwitchRow[] = [
  ...CLOUD_GEN_PURPOSES.filter((purpose) => !CLOUD_GEN_PURPOSE_META[purpose].silent)
    .map((purpose) => ({ key: purpose, label: CLOUD_GEN_PURPOSE_META[purpose].label, purposes: [purpose] })),
  { key: MEMORY_CLOUD_GEN_SWITCH, label: '记忆整理', purposes: CLOUD_GEN_PURPOSES.filter((purpose) => CLOUD_GEN_PURPOSE_META[purpose].silent), silent: true },
];

/** 在飞登记表里的一条。持久化在 localStorage，关掉页面重开还在。 */
export interface CloudGenJobRecord {
  jobId: string;
  purpose: CloudGenPurpose;
  charId: string;
  charName: string;
  /** 云端任务行 uuid（客户端提交前生成，答复丢了也查得到这条任务）。 */
  uuid: string;
  /** 交出去的时刻（epoch 毫秒）。 */
  submittedAt: number;
  /** 入口读数据快照的时刻（epoch 毫秒），落地时判「这期间数据被改过没有」用。 */
  snapshotAt: number;
  /**
   * Worker 确认收下、起跳器已开跑的时刻。「可以切出去了」的提示只认它：登记在发请求之前就写下，
   * 上传那几秒里切走照样会断；答复丢了、不知道交没交上的那种也不写，免得叫用户放心离开。
   */
  acceptedAt?: number;
  /** 交任务的请求断了、没等到答复的时刻。任务建没建成不知道，过一会儿去点名。 */
  unansweredAt?: number;
  /** 在飞期间页面进过后台（只用于埋点的「期间离开过」，见 registry.ts 的 cloudGenJobLeftPage）。 */
  leftPage?: boolean;
  status: 'running' | 'landed' | 'failed';
  /** 结论已经在原处看过：不再弹「已完成」，重开页面也不再提。记录留着，别的标签页可能还在等它。 */
  seen?: true;
  error?: { code: string; message: string };
  /** 完成时有没有发通知（这个功能的「完成时通知」开关）。 */
  notify: boolean;
  /** 落地函数需要的业务上下文，由入口给、原样存。只放小体积的 JSON。 */
  context: unknown;
  /** 变成 landed / failed 的时刻；超过保留期的记录会被清掉。 */
  settledAt?: number;
}

/** 交给落地函数的响应：与本机直连时 `safeResponseJson` 拿到的形状一致。 */
export interface CloudGenResponse {
  choices: Array<{
    message: { role: 'assistant'; content: string; reasoning_content?: string };
    finish_reason: string | null;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model?: string;
}

/** 结果的随身信息：登记表里没有这条时（别的设备交的、本机存储被清过）靠它认出是谁的。 */
export interface CloudGenResultInfo {
  jobId: string;
  purpose: CloudGenPurpose;
  charId: string;
  /** 结果记进服务端收件箱的时间；推送直达时没有。 */
  createdAt?: number;
}

/**
 * 每个功能的落地函数。一个功能一个文件，放在 landers/ 下。
 *
 * 结果会到达不止一次、也可能隔很久才到：
 *   - 重放由 results.ts 的已落地底账挡住，落地函数不用自己去重；
 *   - 全局分发队列 60 秒超时只放行不取消，落地函数要自己锁住自己那份数据；
 *   - 结果晚到时现场可能已经变了（用户手动重新生成过、角色被删了），由落地函数判断还要不要。
 */
export interface CloudGenLander {
  /**
   * 落地。`response` 交给原来的解析函数即可；`record` 为 null 表示登记表里没有这条
   * （只有 acceptsOrphanResults 为 true 时才会这样调用）。
   * 返回 'discarded' 表示这份结果不要了（现场已经变了，登记表里那条随之删掉）；返回 `{ failed }`
   * 表示结果到了但不合格（截断、格式不对），按失败收尾：登记表标 failed、调 onFailed、埋点记失败。
   * 抛错 = 这次没处理成，结果不销账，下次上线再来。
   */
  land(
    response: CloudGenResponse,
    record: CloudGenJobRecord | null,
    info: CloudGenResultInfo,
  ): Promise<'landed' | 'discarded' | { failed: { code: string; message: string } }>;
  /** 云端明确失败时调用（登记表已标成 failed）。可选。 */
  onFailed?(record: CloudGenJobRecord, error: { code: string; message: string }): Promise<void>;
  /** 停止一份在跑的之后调用（登记表里已没有它）：还回它在本机占着的东西。可选。 */
  onStopped?(record: CloudGenJobRecord): Promise<void>;
  /** 用户点「进入」时跳到对应界面。可选。 */
  open?(record: CloudGenJobRecord, openApp: (appId: AppID) => void): void;
  /** 登记表里查不到的结果要不要也交给 land。默认不要，直接销账。 */
  acceptsOrphanResults?: boolean;
}

/** 交一次代跑需要的全部材料。 */
export interface CloudGenSubmitInput {
  purpose: CloudGenPurpose;
  char: { id: string; name: string };
  /** 本机这次会 POST 给 /chat/completions 的 messages，原样。收纯文本和图片分段，图片可以还是 `blobref` 令牌。 */
  messages: Array<{ role: string; content: unknown }>;
  /** 本机请求体里除 model / messages 之外的字段，原样（temperature、max_tokens、思考参数等）。 */
  params: { temperature?: number; max_tokens?: number } & Record<string, unknown>;
  /** 本机这次请求实际使用的那套 API。 */
  api: { baseUrl: string; apiKey: string; model: string; apiType?: LlmApiType };
  /** 落地函数需要的业务上下文，原样存进登记表。 */
  context: unknown;
  /** 本机请求的调用记录标签（与 __sullyMeta 同一份）。 */
  apiMeta: ApiCallMeta;
  /** 完成通知的文案；不给就用「角色名 · 功能名好了」。 */
  notifyCopy?: { title: string; body: string };
  /** 只有见面重掷给：被换掉的那条回复在库里的正文。 */
  dateRerollReplaces?: string;
  /** 入口读数据快照的时刻；不给就取交任务这一刻。 */
  snapshotAt?: number;
  /**
   * 用户能停止的功能给上：带图时补传可能要几十秒，中断后剩下的不再传、不登记、不交任务，抛出中断原因。
   * 任务交出去之后的停止用 cancelCloudGenJob。
   */
  signal?: AbortSignal;
}

/**
 * 这次没交云端的原因（固定枚举，进埋点）：
 *   no-credentials      这套 API 没配齐
 *   amsg2-off           没开主动消息 2.0（或没填 Worker）
 *   feature-off         这个功能的「云端生成」关着
 *   worker-unsupported  Worker 太旧，不认识代跑或不认识这个功能
 *   worker-unreachable  这一刻问不到 Worker
 *   unsupported-content 消息里有文本和图片以外的内容
 *   content-too-large   带图的请求超过体积上限（与即时对话同值，见 amsgChatBlobs.ts）
 *   submit-failed       交任务时确定失败（服务端拒了、上传输入失败、图片查缺或补传失败）
 *   kick-failed         任务建了但没能立刻开跑，已撤回
 *   occupied            同一角色同一功能的另一件事正在云端跑（查手机同时刷两个 App），这件先在本机做（见 run.ts）
 */
export type CloudGenLocalReason =
  | 'no-credentials' | 'amsg2-off' | 'feature-off' | 'worker-unsupported' | 'worker-unreachable'
  | 'unsupported-content' | 'content-too-large' | 'submit-failed' | 'kick-failed' | 'occupied';

/** 结果没送回来，不是模型那头的错（amsg2-off 是用户自己关了 2.0）。后台整理遇到这几种只记日志，不点亮「查看报错」。 */
export const CLOUD_GEN_DELIVERY_FAILURES: ReadonlySet<string> = new Set(['lost', 'attachment-missing', 'input-missing', 'amsg2-off']);

export type CloudGenSubmitOutcome =
  | { route: 'cloud'; jobId: string }
  | { route: 'local'; reason: CloudGenLocalReason }
  /** 同一角色同一功能已有一份在云端跑，这次不交也不在本机重复生成。 */
  | { route: 'busy'; jobId: string };
