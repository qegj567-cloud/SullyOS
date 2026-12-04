// 自定义 App 的运行库：打包成一段经典脚本，和 App 代码拼在一起跑在 Worker 里。
// 设计见 docs/custom-apps.md「运行库」。
//
// Remote DOM 提供页面接口的替身（节点树、选择器、innerHTML），变化按微任务攒批发给渲染器。
// 这里补上它不管的几样：原生标签的事件、value/checked 这类属性、el.style、全局对象 sully、日志。
// 运行库不防 App：App 能改写这里的任何东西，安全边界在渲染器那一侧。
import type { RemoteMutationRecord } from '@remote-dom/core';
import { hooks } from '@remote-dom/core/polyfill';
import {
  BatchingRemoteConnection,
  connectRemoteNode,
  remoteId,
  setRemoteId,
  updateRemoteElementEventListener,
} from '@remote-dom/core/elements';
import { ROOT_BODY_ID, ROOT_HEAD_ID, type HostCallResult, type RendererToWorker, type WorkerToRenderer } from './protocol';

const LOG_MAX_LENGTH = 2000;

// App 可能改写全局的 postMessage、onmessage，这里在 App 代码运行前把原件留住。
const scope = self as unknown as {
  postMessage(message: unknown): void;
  addEventListener(type: string, listener: (event: any) => void): void;
};
const post = (message: WorkerToRenderer) => scope.postMessage(message);
const listen = scope.addEventListener.bind(scope);

const connection = new BatchingRemoteConnection({
  mutate(records) {
    post({ t: 'm', r: records as RemoteMutationRecord[] });
  },
  call() {},
});

const { body, head } = document;
setRemoteId(body, ROOT_BODY_ID);
connectRemoteNode(body, connection);
setRemoteId(head, ROOT_HEAD_ID);
connectRemoteNode(head, connection);

// ---- 挂在根下的元素按 id 索引，宿主转告事件时靠它找到目标 ----
const nodes = new Map<string, Element>([[ROOT_BODY_ID, body], [ROOT_HEAD_ID, head]]);

const underRoot = (node: Node | null) => {
  while (node && node !== body && node !== head) node = node.parentNode;
  return node != null;
};
const walkElements = (node: Node, visit: (element: Element) => void) => {
  if (node.nodeType !== 1) return;
  visit(node as Element);
  for (const child of Array.from(node.childNodes)) walkElements(child, visit);
};

const coreInsert = hooks.insertChild!;
hooks.insertChild = (parent, node, index) => {
  coreInsert(parent, node, index);
  if (underRoot(parent)) walkElements(node, (element) => nodes.set(remoteId(element), element));
};
const coreRemove = hooks.removeChild!;
hooks.removeChild = (parent, node, index) => {
  coreRemove(parent, node, index);
  walkElements(node, (element) => nodes.delete(remoteId(element)));
};

// ---- 原生标签的事件：第一次监听某种事件时告诉宿主「这个元素要听这种事件」 ----
const listening = new WeakMap<Element, Set<string>>();
hooks.addEventListener = (target, type) => {
  if ((target as Node).nodeType !== 1) return;
  const element = target as Element;
  let types = listening.get(element);
  if (!types) listening.set(element, (types = new Set()));
  if (types.has(type)) return;
  types.add(type);
  // 函数过不了 postMessage，传 true 只表示「有人在听」。
  updateRemoteElementEventListener(element, type, true as never);
};

// ---- 表单控件的实时状态：读写走本地，写的时候经属性通道同步给宿主 ----
const liveState = new WeakMap<Element, Record<string, string | boolean>>();
const stateOf = (element: Element) => {
  let state = liveState.get(element);
  if (!state) liveState.set(element, (state = {}));
  return state;
};
/** 宿主转告的最后一个事件序号，写回属性时带上，渲染器据此丢掉过期的回声。 */
let lastSeq = 0;

function defineReflected(name: string, kind: 'string' | 'boolean', options: { attribute?: string; live?: boolean } = {}) {
  const attribute = options.attribute ?? name.toLowerCase();
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    get(this: Element) {
      const state = liveState.get(this);
      if (state && name in state) return state[name];
      return kind === 'boolean' ? this.hasAttribute(attribute) : (this.getAttribute(attribute) ?? '');
    },
    set(this: Element, input: unknown) {
      const value = kind === 'boolean' ? Boolean(input) : String(input);
      // 属性也写一份：节点第一次插入时，渲染器从属性里拿初始值。
      if (kind === 'boolean') this.toggleAttribute(attribute, value as boolean);
      else this.setAttribute(attribute, value as string);
      if (!options.live) return;
      stateOf(this)[name] = value;
      const id = remoteId(this);
      if (nodes.get(id) !== this) return;
      // 先把攒着的节点变化发出去，保证渲染器先见到节点再收到它的属性。
      connection.flush();
      post({ t: 'p', id, name, value, seq: lastSeq });
    },
  });
}
// 这三项在真实页面里和 HTML 属性是两回事，用户操作会改它们，所以单独走属性通道。
defineReflected('value', 'string', { live: true });
defineReflected('checked', 'boolean', { live: true });
defineReflected('selected', 'boolean', { live: true });
// 其余在真实页面里就是 HTML 属性的映射。
for (const name of ['placeholder', 'type', 'src', 'alt', 'title', 'name', 'href']) defineReflected(name, 'string');
for (const name of ['disabled', 'hidden', 'readOnly']) defineReflected(name, 'boolean');
defineReflected('htmlFor', 'string', { attribute: 'for' });

// ---- el.style：改动落到 style 属性上 ----

/** 把一段内联样式拆成 [属性名, 值]。括号和引号里的分号、冒号不算分隔符，`url(data:...;base64,...)` 才不会被拆坏。 */
export function parseStyleDeclarations(cssText: string): Array<[string, string]> {
  const declarations: Array<[string, string]> = [];
  let start = 0;
  let colon = -1;
  let depth = 0;
  let quote = '';
  const flush = (end: number) => {
    if (colon > start) {
      const name = cssText.slice(start, colon).trim();
      const value = cssText.slice(colon + 1, end).trim();
      if (name) declarations.push([name, value]);
    }
  };
  for (let i = 0; i < cssText.length; i++) {
    const char = cssText[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '\\') i++;
    else if (char === '(') depth++;
    else if (char === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && char === ':' && colon < start) colon = i;
    else if (depth === 0 && char === ';') {
      flush(i);
      start = i + 1;
    }
  }
  flush(cssText.length);
  return declarations;
}

const cssName = (key: string) => (key.startsWith('--') ? key : key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()));
const styleObjects = new WeakMap<Element, Record<string | symbol, unknown>>();

function styleOf(element: Element) {
  const existing = styleObjects.get(element);
  if (existing) return existing;
  const read = () => new Map(parseStyleDeclarations(element.getAttribute('style') ?? ''));
  const write = (declarations: Map<string, string>) =>
    element.setAttribute('style', Array.from(declarations, ([name, value]) => `${name}: ${value}`).join('; '));
  const assign = (name: string, value: unknown) => {
    const declarations = read();
    if (value == null || value === '') declarations.delete(name);
    else declarations.set(name, String(value));
    write(declarations);
  };
  const methods: Record<string, unknown> = {
    setProperty: (name: string, value: unknown, priority?: string) =>
      assign(name, value == null || value === '' || priority !== 'important' ? value : `${value} !important`),
    removeProperty: (name: string) => {
      const declarations = read();
      const old = declarations.get(name) ?? '';
      declarations.delete(name);
      write(declarations);
      return old;
    },
    getPropertyValue: (name: string) => read().get(name) ?? '',
  };
  const style = new Proxy({} as Record<string | symbol, unknown>, {
    get(_, key) {
      if (key === 'cssText') return element.getAttribute('style') ?? '';
      if (typeof key !== 'string') return undefined;
      if (key in methods) return methods[key];
      return read().get(cssName(key)) ?? '';
    },
    set(_, key, value) {
      if (key === 'cssText') element.setAttribute('style', String(value ?? ''));
      else if (typeof key === 'string') assign(cssName(key), value);
      return true;
    },
  });
  styleObjects.set(element, style);
  return style;
}
Object.defineProperty(Element.prototype, 'style', {
  configurable: true,
  get(this: Element) {
    return styleOf(this);
  },
  set(this: Element, value: unknown) {
    this.setAttribute('style', String(value ?? ''));
  },
});

// ---- el.onclick = fn 这种写法。Preact 还靠 'onclick' in el 判断事件名要不要转小写 ----
const handlerSlots = new WeakMap<Element, Record<string, EventListener | null>>();
const HANDLER_EVENTS = [
  'click', 'dblclick', 'contextmenu', 'input', 'change', 'keydown', 'keyup', 'focus', 'blur', 'focusin', 'focusout',
  'pointerdown', 'pointerup', 'pointermove', 'pointerenter', 'pointerleave', 'pointercancel',
  'mousedown', 'mouseup', 'mousemove', 'mouseenter', 'mouseleave', 'mouseover', 'mouseout',
  'touchstart', 'touchmove', 'touchend', 'touchcancel', 'wheel', 'scroll', 'load', 'error',
  'animationend', 'transitionend',
];
for (const type of HANDLER_EVENTS) {
  Object.defineProperty(Element.prototype, 'on' + type, {
    configurable: true,
    get(this: Element) {
      return handlerSlots.get(this)?.[type] ?? null;
    },
    set(this: Element, handler: unknown) {
      let slots = handlerSlots.get(this);
      if (!slots) handlerSlots.set(this, (slots = {}));
      const previous = slots[type];
      if (previous) this.removeEventListener(type, previous);
      slots[type] = typeof handler === 'function' ? (handler as EventListener) : null;
      if (slots[type]) this.addEventListener(type, slots[type]!);
    },
  });
}

const elementPrototype = Element.prototype as unknown as Record<string, unknown>;
elementPrototype.click = function click(this: Element) {
  this.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
};
// 焦点在宿主那边，Worker 里管不了。
elementPrototype.focus = elementPrototype.blur = function noop() {};

// ---- 日志 ----
const formatValue = (value: unknown) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
};
const log = (level: 'log' | 'warn' | 'error', values: unknown[]) =>
  post({ t: 'log', level, text: values.map(formatValue).join(' ').slice(0, LOG_MAX_LENGTH) });

for (const level of ['log', 'warn', 'error'] as const) {
  console[level] = (...values: unknown[]) => log(level, values);
}
// 已经记进日志，就不再往外抛给 Worker 对象：事件回调里的一次报错不该等同于 App 崩溃，和普通网页一样继续跑。
listen('error', (event: ErrorEvent) => {
  event.preventDefault();
  log('error', [event.error ?? event.message]);
});
listen('unhandledrejection', (event: PromiseRejectionEvent) => {
  event.preventDefault();
  log('error', ['Unhandled rejection:', event.reason]);
});

// ---- 全局对象 sully：调宿主接口 ----
let callCounter = 0;
const pendingCalls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();

const callHost = (method: string, args: unknown[]) =>
  new Promise<unknown>((resolve, reject) => {
    const n = ++callCounter;
    pendingCalls.set(n, { resolve, reject });
    post({ t: 'call', n, method, args });
  });

const settleCall = (result: HostCallResult) => {
  const pending = pendingCalls.get(result.n);
  if (!pending) return;
  pendingCalls.delete(result.n);
  if (result.ok) pending.resolve(result.value);
  else pending.reject(new Error(result.error));
};

const sully = Object.freeze({
  storage: Object.freeze({
    get: (key: string) => callHost('storage.get', [key]),
    set: (key: string, value: unknown) => callHost('storage.set', [key, value]),
    remove: (key: string) => callHost('storage.remove', [key]),
    keys: () => callHost('storage.keys', []),
    clear: () => callHost('storage.clear', []),
    usage: () => callHost('storage.usage', []),
  }),
  characters: Object.freeze({
    pick: () => callHost('characters.pick', []),
    list: () => callHost('characters.list', []),
  }),
  user: Object.freeze({
    profile: () => callHost('user.profile', []),
  }),
  chat: Object.freeze({
    recent: (characterId: string, options?: { limit?: number }) => callHost('chat.recent', [characterId, options]),
  }),
  memory: Object.freeze({
    recall: (characterId: string, query: string) => callHost('memory.recall', [characterId, query]),
  }),
  model: Object.freeze({
    generate: (request: unknown) => callHost('model.generate', [request]),
  }),
});
Object.defineProperty(globalThis, 'sully', { value: sully, enumerable: true });

// ---- 宿主发来的消息 ----
const dispatchHostEvent = (message: Extract<RendererToWorker, { t: 'ev' }>) => {
  const node = nodes.get(message.id);
  if (!node) return;
  lastSeq = message.seq;
  const detail = message.detail || {};
  // 用户操作带来的新值直接记在本地，不经过 setter，免得再回声给宿主。
  if (detail.value !== undefined) stateOf(node).value = detail.value;
  if (detail.checked !== undefined) stateOf(node).checked = detail.checked;
  const bubbles = message.type !== 'focus' && message.type !== 'blur';
  const event = new Event(message.type, { bubbles, cancelable: true }) as Event & Record<string, unknown>;
  for (const key of ['key', 'clientX', 'clientY', 'isComposing'] as const) {
    if (detail[key] !== undefined) event[key] = detail[key];
  }
  node.dispatchEvent(event);
};

listen('message', (event: MessageEvent) => {
  const message = event.data as RendererToWorker;
  if (!message || typeof message !== 'object') return;
  if (message.t === 'ev') dispatchHostEvent(message);
  else if (message.t === 'ret') settleCall(message);
  else if (message.t === 'ping') post({ t: 'pong', n: message.n });
});
