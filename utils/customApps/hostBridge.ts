// 主应用这一侧的桥：经 MessagePort 和隔离框里的渲染器通信。设计见 docs/custom-apps.md「运行环境」。
//
// 渲染器是宿主写的，但它转来的 call 内容出自 App，所以端口上的每条消息都按不可信输入逐字段检查。

import { HOST_ERROR_CODES, type CustomAppStopReason, type HostToRenderer } from './protocol';

/** 接口实现抛出的稳定短码原样回给 App；其他任何异常统一成 internal_error，宿主内部的报错原文不外漏。 */
const ERROR_CODES = new Set<string>(HOST_ERROR_CODES);
const STOP_REASONS = new Set<string>(['node-limit', 'message-rate', 'worker-error', 'unresponsive']);
const LOG_LEVELS = new Set<string>(['log', 'warn', 'error']);

/** 同时在处理的调用上限。App 不等返回就狂发调用时，超出的直接拒，不让它在宿主这边堆积。 */
export const MAX_PENDING_CALLS = 32;

export interface CustomAppLogEntry {
  level: 'log' | 'warn' | 'error';
  text: string;
}

export interface CustomAppCallContext {
  tap: boolean;
  taps?: number;
  part(value: unknown): void;
}

export function createHostBridge(options: {
  port: MessagePort;
  workerSource: string;
  /**
   * tap：这次调用是不是紧跟着一次真实点按；taps：写入时渲染器看到的点按总数。都由渲染器认定。
   * part：这次调用还没返回时往回送一段中间结果（流式调模型的正文片段）；调用结束后再调不会送出。
   */
  host: { call(method: string, args: unknown[], context: CustomAppCallContext): Promise<unknown> };
  onStopped(reason: CustomAppStopReason): void;
  onLog(entry: CustomAppLogEntry): void;
  /** App 画的菜单入口被点了。 */
  onMenu?(): void;
  /** App 页面上有没有菜单入口。 */
  onMenuAnchor?(present: boolean): void;
}): { dispose(): void } {
  const { port, host } = options;
  let disposed = false;
  let pending = 0;

  const send = (message: HostToRenderer) => {
    if (!disposed) port.postMessage(message);
  };

  port.onmessage = (event: MessageEvent) => {
    if (disposed) return;
    const data: unknown = event.data;
    if (typeof data !== 'object' || data === null) return;
    const message = data as Record<string, unknown>;
    switch (message.t) {
      case 'call': {
        const { n, method, args } = message;
        if (typeof n !== 'number' || !Number.isFinite(n) || typeof method !== 'string' || !Array.isArray(args)) return;
        if (pending >= MAX_PENDING_CALLS) {
          send({ t: 'ret', n, ok: false, error: 'too_many_calls' });
          return;
        }
        pending += 1;
        const tap = message.tap === true;
        const taps = typeof message.taps === 'number' && Number.isSafeInteger(message.taps) ? message.taps : undefined;
        // 中间结果只属于这一次调用：返回之后迟到的一律丢掉。按这次调用自己的标记判断，不按编号：编号是 App 给的，可以重复。
        let settled = false;
        const part = (value: unknown) => {
          if (!settled) send({ t: 'part', n, value });
        };
        // 先包一层，host.call 同步抛错也走同一条失败路径。
        Promise.resolve()
          .then(() => host.call(method, args, taps === undefined ? { tap, part } : { tap, taps, part }))
          .then(
            (value) => {
              settled = true;
              pending -= 1;
              send({ t: 'ret', n, ok: true, value });
            },
            (error: unknown) => {
              settled = true;
              pending -= 1;
              const code = error instanceof Error && ERROR_CODES.has(error.message) ? error.message : 'internal_error';
              send({ t: 'ret', n, ok: false, error: code });
            },
          );
        break;
      }
      case 'stopped':
        if (typeof message.reason === 'string' && STOP_REASONS.has(message.reason)) {
          options.onStopped(message.reason as CustomAppStopReason);
        }
        break;
      case 'log':
        if (typeof message.level === 'string' && LOG_LEVELS.has(message.level) && typeof message.text === 'string') {
          options.onLog({ level: message.level as CustomAppLogEntry['level'], text: message.text });
        }
        break;
      case 'menu':
        options.onMenu?.();
        break;
      case 'menu-anchor':
        if (typeof message.present === 'boolean') options.onMenuAnchor?.(message.present);
        break;
      default:
        break;
    }
  };

  send({ t: 'boot', workerSource: options.workerSource });

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      port.onmessage = null;
      port.close();
    },
  };
}

/**
 * 一次运行：先把包里标成必需的权限问齐，给全了才起桥、启动 App 的代码。
 * App 被宿主停掉和运行页卸载走同一套收尾，停掉之后留在屏幕上的确认点了也不再生效。
 */
export function startCustomAppSession(options: {
  port: MessagePort;
  workerSource: string;
  host: Parameters<typeof createHostBridge>[0]['host'] & { ensureRequired(): Promise<boolean>; dispose(): void };
  ui: { dispose(): void };
  /** 汇总这次运行的统计。 */
  flush(): void;
  onStopped(reason: CustomAppStopReason): void;
  onLog(entry: CustomAppLogEntry): void;
  onMenu?(): void;
  onMenuAnchor?(present: boolean): void;
  /** 必需的权限用户没给全，App 没有启动。 */
  onRequiredDenied(): void;
}): { dispose(): void } {
  const { host, ui } = options;
  let disposed = false;
  let bridge: { dispose(): void } | undefined;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    bridge?.dispose();
    host.dispose();
    // 没答的确认全部按拒绝结算，胶囊和弹窗跟着 App 一起消失。
    ui.dispose();
    // 晚一拍再汇总：上面中止的请求、按拒绝结算的确认要先各自记完。
    setTimeout(options.flush, 0);
  };
  const stop = (reason: CustomAppStopReason) => {
    dispose();
    options.onStopped(reason);
  };

  host.ensureRequired().then(
    (passed) => {
      if (disposed) return;
      if (!passed) {
        options.onRequiredDenied();
        return;
      }
      bridge = createHostBridge({
        port: options.port, workerSource: options.workerSource, host, onStopped: stop, onLog: options.onLog,
        onMenu: options.onMenu, onMenuAnchor: options.onMenuAnchor,
      });
    },
    (error) => {
      console.error('[custom-app] 启动前问必需的权限失败', error);
      if (!disposed) stop('worker-error');
    },
  );

  return { dispose };
}
