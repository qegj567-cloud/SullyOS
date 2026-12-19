// 内层隔离框的启动脚本。打包成一段自执行脚本内嵌进隔离框文档，所以只依赖同目录的几个文件。
// 设计见 docs/custom-apps.md「运行环境」「生命周期和资源上限」。
//
// 它做三件事：从父窗口接过和主应用通信的端口；起 Worker 并把它的消息按类型分发；管心跳和上限。
// 造节点的逻辑全在 renderer.ts。Worker 发来的每一条都当不可信输入，逐字段检查形状后才转出去。

import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_TIMEOUT_MS, RENDER_MAX_MESSAGES_PER_SECOND, USER_TAP_WINDOW_MS } from './limits';
import { PORT_HANDOFF, TAP_GATED_METHODS, WRITE_METHOD, type CustomAppStopReason, type HostToRenderer, type RendererToHost, type RendererToWorker } from './protocol';
import { createRenderer } from './renderer';
import { createTapGate } from './tapGate';

/** 转给主应用的日志截断到这么长，防止 App 用超长日志撑爆主应用那边。 */
const LOG_MAX_LENGTH = 2000;
const LOG_LEVELS = new Set(['log', 'warn', 'error']);

// 用到的全局在 App 有机会造节点之前就取好。带 id 的元素会成为 window 的具名属性，
// 能遮住 EventTarget 上的方法；渲染器之后造的节点再多也碰不到这里已经拿到手的引用。
const parentWindow = window.parent;
const now = () => Date.now();

// 记下真实的点按，调模型时用来认「用户触发」。监听在 App 造出任何节点之前就挂好，挂在捕获阶段，
// App 拦不住也摘不掉。
const tapGate = createTapGate(USER_TAP_WINDOW_MS, now);
document.addEventListener('click', (event) => tapGate.note(event), true);
document.addEventListener('keydown', (event) => tapGate.note(event), true);

let port: MessagePort | null = null;
let worker: Worker | null = null;
let stopped = false;
let heartbeat: ReturnType<typeof setInterval> | undefined;

function toHost(message: RendererToHost) {
  port?.postMessage(message);
}

function toWorker(message: RendererToWorker) {
  if (!stopped) worker?.postMessage(message);
}

/** 停：终止 Worker、告诉主应用、之后什么消息都不再处理。 */
function stop(reason: CustomAppStopReason) {
  if (stopped) return;
  stopped = true;
  clearInterval(heartbeat);
  worker?.terminate();
  toHost({ t: 'stopped', reason });
}

// 消息频率：按秒计数，超过上限就停。坏消息、被丢掉的消息也算数，否则刷垃圾就能绕开。
let rateWindowStart = 0;
let rateCount = 0;
function overRate(): boolean {
  const time = now();
  if (time - rateWindowStart >= 1000) {
    rateWindowStart = time;
    rateCount = 0;
  }
  rateCount += 1;
  return rateCount > RENDER_MAX_MESSAGES_PER_SECOND;
}

function boot(workerSource: string) {
  const root = document.getElementById('root');
  const head = document.getElementById('head');
  let app: Worker;
  try {
    if (!root || !head) throw new Error('missing containers');
    app = new Worker(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })));
  } catch {
    stop('worker-error');
    return;
  }
  worker = app;
  const renderer = createRenderer({
    document, root, head, toWorker, onStop: stop,
    onMenu: () => toHost({ t: 'menu' }),
    onMenuAnchor: (present) => toHost({ t: 'menu-anchor', present }),
  });

  let pingCount = 0;
  let lastPongAt = now();
  // 收到过这个 Worker 的任何消息，就说明脚本跑起来了。
  let started = false;

  app.onmessage = (event: MessageEvent) => {
    if (stopped) return;
    started = true;
    if (overRate()) {
      stop('message-rate');
      return;
    }
    const data: unknown = event.data;
    if (typeof data !== 'object' || data === null) return;
    const message = data as Record<string, unknown>;
    switch (message.t) {
      case 'm':
      case 'p':
        renderer.handle(message);
        break;
      case 'call': {
        const { n, method, args } = message;
        // 只转这三个字段，Worker 多塞的东西不带过去。method 在不在开放名单里由主应用判断。
        if (typeof n !== 'number' || typeof method !== 'string' || !Array.isArray(args)) break;
        // tap 和 taps 由这里填，Worker 自己带来的同名字段不转。一次点按只抵名单里的一次调用（调模型或跳到私聊），
        // 别的接口不消耗它；写入的名额和它互不占用，由宿主按点按总数认。
        if ((TAP_GATED_METHODS as readonly string[]).includes(method) && tapGate.take()) toHost({ t: 'call', n, method, args, tap: true });
        else if (method === WRITE_METHOD) toHost({ t: 'call', n, method, args, taps: tapGate.taps() });
        else toHost({ t: 'call', n, method, args });
        break;
      }
      case 'pong':
        if (typeof message.n === 'number') lastPongAt = now();
        break;
      case 'log': {
        const { level, text } = message;
        if (typeof level === 'string' && LOG_LEVELS.has(level) && typeof text === 'string') {
          toHost({ t: 'log', level: level as 'log' | 'warn' | 'error', text: text.slice(0, LOG_MAX_LENGTH) });
        }
        break;
      }
      default:
        break;
    }
  };
  // 脚本加载失败、顶层抛错和之后没接住的异常都走这里，记日志；也计入频率，免得 App 靠反复抛错刷屏。
  app.onerror = (event: ErrorEvent) => {
    if (stopped) return;
    if (overRate()) {
      stop('message-rate');
      return;
    }
    toHost({ t: 'log', level: 'error', text: String(event.message || 'worker error').slice(0, LOG_MAX_LENGTH) });
    // 还没收到过任何消息就报错，说明整段脚本没跑起来（多半是 app.js 有语法错误），运行库也不在，
    // 不会再有人回心跳；直接按启动失败停掉，不让用户干等到超时。运行库起来后 App 抛的错由运行库接住，不走这里。
    if (!started) stop('worker-error');
  };

  let lastTickAt = now();
  heartbeat = setInterval(() => {
    if (stopped) return;
    const time = now();
    // 页面挂到后台时定时器会停，回来后不能把这段空白算成 App 没响应。
    if (time - lastTickAt > HEARTBEAT_INTERVAL_MS * 2) lastPongAt = time;
    lastTickAt = time;
    pingCount += 1;
    // 超时没回心跳就直接停，不等用户决定：卡死的 App 要么在空转耗电，要么在疯涨内存，
    // 等用户点按钮的这段时间可能就把页面撑崩了；能卡住这么久的 App 本身也算坏了。
    if (time - lastPongAt > HEARTBEAT_TIMEOUT_MS) {
      stop('unresponsive');
      return;
    }
    toWorker({ t: 'ping', n: pingCount });
  }, HEARTBEAT_INTERVAL_MS);
}

function onHostMessage(event: MessageEvent) {
  if (stopped) return;
  const data = event.data as HostToRenderer | null;
  if (typeof data !== 'object' || data === null) return;
  if (data.t === 'boot') {
    // 只启动一次。
    if (!worker && typeof data.workerSource === 'string') boot(data.workerSource);
  } else if (data.t === 'ret' || data.t === 'part') {
    toWorker(data);
  }
}

// 端口只认父窗口交过来的那一个，之后再来的一概不理。
window.addEventListener('message', (event: MessageEvent) => {
  if (port || event.source !== parentWindow || event.data !== PORT_HANDOFF) return;
  const handed = event.ports[0];
  if (!handed) return;
  port = handed;
  port.onmessage = onHostMessage;
});
