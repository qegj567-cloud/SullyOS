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
  | { t: 'ping'; n: number };

/** 宿主接口的返回，主应用 → 渲染器 → Worker 一路原样传。 */
export type HostCallResult =
  | { t: 'ret'; n: number; ok: true; value: unknown }
  | { t: 'ret'; n: number; ok: false; error: string };

// ---- 主应用 → 渲染器（经 MessagePort）----
export type HostToRenderer =
  /** 启动：workerSource 是运行库加 App 代码拼好的整段脚本。 */
  | { t: 'boot'; workerSource: string }
  | HostCallResult;

// ---- 渲染器 → 主应用（经 MessagePort）----
export type CustomAppStopReason = 'node-limit' | 'message-rate' | 'worker-error';
export type RendererToHost =
  | { t: 'call'; n: number; method: string; args: unknown[] }
  /** 心跳结果变化时发一次。 */
  | { t: 'responsive'; ok: boolean }
  /** 渲染器已经自行终止 Worker。 */
  | { t: 'stopped'; reason: CustomAppStopReason }
  | { t: 'log'; level: 'log' | 'warn' | 'error'; text: string };

/** 主应用把 MessagePort 交给隔离框时用的消息，外层收到后原样转给内层。 */
export const PORT_HANDOFF = 'sully-custom-app-port';

/** 第一期开放的宿主接口。名单之外的 method 一律拒绝。 */
export const HOST_METHODS = ['storage.get', 'storage.set', 'storage.remove', 'storage.keys', 'storage.clear', 'storage.usage'] as const;
export type HostMethod = (typeof HOST_METHODS)[number];
