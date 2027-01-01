// 自定义 App 运行时三段之间的消息格式。设计见 docs/custom-apps.md「运行环境」。
//
//   主应用  ⇄  内层隔离框（渲染器）  ⇄  Worker（运行库 + App 代码）
//          MessagePort                postMessage
//
// Worker 发出的每一条都是不可信输入：App 和运行库在同一个全局里，它可以改写运行库，
// 也可以绕过运行库直接按这里的格式发消息。接收方按字段逐项检查，不假设消息是运行库生成的。

import type { RemoteMutationRecord } from '@remote-dom/core';

/** 两个根：App 的 document.body 和 document.head。 */
export const ROOT_BODY_ID = '~';
export const ROOT_HEAD_ID = '^';

// ---- Worker → 渲染器 ----
export type WorkerToRenderer =
  /** 节点树的变化，Remote DOM 的记录格式。 */
  | { t: 'm'; r: readonly RemoteMutationRecord[] }
  /** 直接设节点属性（value、checked 这类）。seq 是 Worker 见过的最后一个事件序号，用来丢掉过期的回声。 */
  | { t: 'p'; id: string; name: string; value: unknown; seq: number }
  /** 调宿主接口，渲染器原样转给主应用。n 用来对上返回值。 */
  | { t: 'call'; n: number; method: string; args: unknown[] }
  | { t: 'pong'; n: number }
  | { t: 'log'; level: 'log' | 'warn' | 'error'; text: string };

// ---- 渲染器 → Worker ----
export interface RemoteEventDetail {
  value?: string;
  checked?: boolean;
  key?: string;
  clientX?: number;
  clientY?: number;
  isComposing?: boolean;
}
export type RendererToWorker =
  /** 用户操作。seq 递增，Worker 写回属性时带上它。 */
  | { t: 'ev'; id: string; type: string; detail: RemoteEventDetail; seq: number }
  | HostCallResult
  | HostCallPart
  | { t: 'ping'; n: number };

/** 宿主接口的返回，主应用 → 渲染器 → Worker 一路原样传。 */
export type HostCallResult =
  | { t: 'ret'; n: number; ok: true; value: unknown }
  | { t: 'ret'; n: number; ok: false; error: string };

/**
 * 一次调用还没返回时的中间结果，目前只有流式调模型的正文片段（value 是新增的那一段文字）。
 * 只是这次调用的附属物：主应用只给还在等返回的调用发，Worker 收到对不上编号的就丢掉。
 */
export type HostCallPart = { t: 'part'; n: number; value: unknown };

// ---- 主应用 → 渲染器（经 MessagePort）----
export type HostToRenderer =
  /** 启动：workerSource 是运行库加 App 代码拼好的整段脚本。 */
  | { t: 'boot'; workerSource: string }
  | HostCallResult
  | HostCallPart;

// ---- 渲染器 → 主应用（经 MessagePort）----
export type CustomAppStopReason = 'node-limit' | 'message-rate' | 'worker-error' | 'unresponsive';
export type RendererToHost =
  /**
   * tap：渲染器刚看到过一次真实点按，这次调用算用户触发（只有 TAP_GATED_METHODS 里的接口带）。
   * taps：写入时带上，渲染器到这时为止看到的真实点按总数，宿主据此判断有没有还没用掉的写入名额。
   * 两项都只有渲染器能填，Worker 伪造不了。
   */
  | { t: 'call'; n: number; method: string; args: unknown[]; tap?: true; taps?: number }
  /** 渲染器已经自行终止 Worker。 */
  | { t: 'stopped'; reason: CustomAppStopReason }
  | { t: 'log'; level: 'log' | 'warn' | 'error'; text: string }
  /** 用户点了 App 画的菜单入口，宿主弹出运行页菜单。 */
  | { t: 'menu' }
  /** App 的页面上现在有没有菜单入口，变了才发。 */
  | { t: 'menu-anchor'; present: boolean };

/**
 * App 画的菜单入口：带这个属性的元素被点按时由渲染器直接告诉主应用，不经 App 的代码，App 卡住也点得开。
 * 过审的 App 页面上有它时，全屏的系统「⋯」按钮收起（docs/custom-apps.md「运行页」）。
 */
export const MENU_ANCHOR_ATTRIBUTE = 'data-sully-menu';

/** 主应用把 MessagePort 交给隔离框时用的消息，外层收到后原样转给内层。 */
export const PORT_HANDOFF = 'sully-custom-app-port';

/** 开放的宿主接口。名单之外的 method 一律拒绝。 */
export const HOST_METHODS = [
  'storage.get', 'storage.set', 'storage.remove', 'storage.keys', 'storage.clear', 'storage.usage',
  'characters.pick', 'characters.list', 'characters.impression', 'user.profile', 'chat.recent',
  'memory.recall', 'memory.daily', 'memory.monthly', 'worldbook.list', 'worldbook.mine', 'calendar.anniversaries',
  'model.generate', 'model.confirm', 'write', 'launch', 'navigate.chat',
  'images.pick', 'vision.describe', 'speech.speak', 'speech.stop', 'audio.play', 'audio.stop',
  'widget.set', 'widget.get', 'network.request', 'status.set',
] as const;
export type HostMethod = (typeof HOST_METHODS)[number];

/**
 * 区分「用户触发」的接口，渲染器只为它们消耗点按，一次点按只抵其中一次调用。
 * 调模型、识图、语音合成要分手动和自动；跳到私聊必须是用户点出来的，App 不能自己把用户带走。
 */
export const TAP_GATED_METHODS: readonly HostMethod[] = ['model.generate', 'model.confirm', 'vision.describe', 'speech.speak', 'navigate.chat'];

/** 写入：渲染器给它带上点按总数，名额由宿主按入口的 trigger 消耗。 */
export const WRITE_METHOD: HostMethod = 'write';

/**
 * 宿主接口失败时回给 App 的稳定短码，App 开发者按它判断。
 * 名单之外的任何异常统一成 internal_error，宿主内部的报错原文不外漏。
 */
export const HOST_ERROR_CODES = [
  'unknown_method',
  'too_many_calls',
  'internal_error',
  // 存储
  'invalid_key',
  'not_serializable',
  'value_too_large',
  'quota_exceeded',
  'rate_limited',
  // 读取与调模型
  'invalid_argument',
  /** manifest 的 permissions 里没申请这一项。 */
  'permission_not_declared',
  /** 用户拒绝了，或者确认超时。 */
  'denied',
  /** 这个角色不是用户在选择器里挑给这个 App 的。 */
  'character_not_granted',
  'unknown_purpose',
  /** 用途登记的是用户触发，调用时却没有对应的点按。 */
  'not_user_triggered',
  /** 已经有一个模型请求在跑，或者选择器正开着，或者同时在播的声音满了。 */
  'busy',
  'limit_reached',
  'input_too_long',
  /** 用户还没配置可用的对话或识图 API。 */
  'no_api',
  'model_failed',
  /** 模型达到输出上限、没写出正文（带思考的模型常见：上限全花在了思考上）。 */
  'output_limit',
  /** 这项能力在用户这边没开（比如记忆宫殿没启用）。 */
  'unavailable',
  /** 写进记忆宫殿的内容和已有记忆太像，被去重跳过，什么都没写。 */
  'duplicate',
  // 联网
  /** 没过审的 App 不能联网，也不能写状态。 */
  'not_reviewed',
  /** 连不上、超时、被跨域拦、对方要跳转，或者响应太大。 */
  'network_failed',
] as const;
export type HostErrorCode = (typeof HOST_ERROR_CODES)[number];

/** 宿主接口的实现用它报错，短码原样回给 App。 */
export class HostApiError extends Error {
  /** cause 是给宿主界面写明原因用的原始错误，不送进 App：App 只收到 code。 */
  constructor(public readonly code: HostErrorCode, options?: { cause?: unknown }) {
    super(code, options);
  }
}

/** 模型回了空正文、结束原因是达到输出上限（带思考的模型常见：上限全花在了思考上）。对 App 是 output_limit。 */
export class ModelOutputTruncatedError extends HostApiError {
  constructor(options?: { cause?: unknown }) {
    super('output_limit', options);
  }
}
