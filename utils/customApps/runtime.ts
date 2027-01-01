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
import { ROOT_BODY_ID, ROOT_HEAD_ID, type HostCallPart, type HostCallResult, type RendererToWorker, type WorkerToRenderer } from './protocol';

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

/** 挂到根下过的、以及挂上去之后又被挪过的元素。 */
const attached = new WeakSet<Element>();
const moved = new WeakSet<Element>();

const coreInsert = hooks.insertChild!;
hooks.insertChild = (parent, node, index) => {
  coreInsert(parent, node, index);
  settleSelect(parent, node);
  if (!underRoot(parent)) return;
  walkElements(node, (element) => {
    nodes.set(remoteId(element), element);
    if (attached.has(element)) moved.add(element);
    attached.add(element);
  });
  // 挪位置在渲染器那边是删掉再按属性重建，用户操作改过的值不在属性上，要补发一遍。
  walkElements(node, resendLiveState);
};
const coreRemove = hooks.removeChild!;
hooks.removeChild = (parent, node, index) => {
  coreRemove(parent, node, index);
  settleSelect(parent, node);
  walkElements(node, (element) => nodes.delete(remoteId(element)));
};

// ---- 原生标签的事件：第一次监听某种事件时告诉宿主「这个元素要听这种事件」 ----
const listening = new WeakMap<Element, Set<string>>();
hooks.addEventListener = (target, type) => {
  // document 不在渲染器的节点表里；冒泡事件在 body 上听到也会一路冒到 document。
  const element = (target === document ? body : target) as Element;
  if (element.nodeType !== 1) return;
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

const sendLive = (element: Element, name: string, value: string | boolean) => {
  // 先把攒着的节点变化发出去，保证渲染器先见到节点再收到它的属性。
  connection.flush();
  post({ t: 'p', id: remoteId(element), name, value, seq: lastSeq });
};

const resendLiveState = (element: Element) => {
  const state = liveState.get(element);
  if (!state) return;
  for (const [name, value] of Object.entries(state)) {
    // 和属性一致的值，渲染器建节点时已经用上了。
    if (value !== (typeof value === 'boolean' ? element.hasAttribute(name) : element.getAttribute(name))) sendLive(element, name, value);
  }
};

const optionsOf = (select: Element) => Array.from(select.querySelectorAll('option')) as HTMLOptionElement[];
const selectable = (option: Element) =>
  !option.hasAttribute('disabled') && !(option.parentElement?.localName === 'optgroup' && option.parentElement.hasAttribute('disabled'));
/** 下拉框的 value 只从 option 的选中状态推出来，不另存一份。 */
const isSelectValue = (element: Element, name: string) => name === 'value' && element.localName === 'select';

/** 没有选中项时取最后一个选中的；一个都没选中、也没有 option 被动过时，和浏览器建节点时一样取第一个能选的。 */
const selectValue = (select: Element) => {
  const options = optionsOf(select);
  const chosen = options.filter((option) => option.selected).pop()
    ?? (options.some((option) => 'selected' in (liveState.get(option) ?? {})) ? undefined : options.find(selectable));
  return chosen ? chosen.value : '';
};

/**
 * option 进出下拉框时，浏览器会重排选中状态：留最后一个选中的，一个都没有就选第一个能选的。这一步同样不发事件。
 * 没有 option 被动过的下拉框不落状态，读的时候按默认规则推，App 逐个 append 出一个长列表时不用每次扫一遍。
 */
const touchedSelects = new WeakSet<Element>();
const hasLiveSelected = (option: Element) => 'selected' in (liveState.get(option) ?? {});
function settleSelect(parent: Node, node: Node) {
  if (parent.nodeType !== 1 || node.nodeType !== 1) return;
  const moving = node as Element;
  const select = (parent as Element).closest('select');
  if (!select || (moving.localName !== 'option' && moving.localName !== 'optgroup')) return;
  const carried = moving.localName === 'option' ? [moving] : Array.from(moving.querySelectorAll('option'));
  if (!touchedSelects.has(select) && !carried.some(hasLiveSelected)) return;
  touchedSelects.add(select);
  const options = optionsOf(select);
  const chosen = options.filter((option) => option.selected).pop() ?? options.find(selectable);
  for (const option of options) stateOf(option).selected = option === chosen;
}

/**
 * 浏览器选中一项会挤掉同组的其余项，但不给被挤掉的发事件，宿主转告不到，只能在这边推。
 * 同组指同一棵树里同名的单选框、同一个下拉框里的 option（渲染器不放行 multiple，屏幕上的下拉框都只能选一项）。
 */
const exclude = (element: Element, name: string, value: string | boolean) => {
  if (name === 'checked' && value === true) {
    const group = element.getAttribute('name');
    if (element.getAttribute('type') !== 'radio' || !group) return;
    let tree: Node = element;
    while (tree.parentNode) tree = tree.parentNode;
    for (const other of Array.from((tree as ParentNode).querySelectorAll('input'))) {
      if (other !== element && other.getAttribute('type') === 'radio' && other.getAttribute('name') === group) stateOf(other).checked = false;
    }
  } else if (isSelectValue(element, name)) {
    touchedSelects.add(element);
    const options = optionsOf(element);
    const chosen = options.find((option) => option.value === value);
    for (const option of options) stateOf(option).selected = option === chosen;
  } else if (name === 'selected' && element.localName === 'option') {
    const select = element.closest('select');
    if (!select) return;
    touchedSelects.add(select);
    const options = optionsOf(select);
    if (value) for (const option of options) if (option !== element) stateOf(option).selected = false;
    // 取消选中后一项都没剩时，浏览器会重新选上第一个能选的。
    if (!value && !options.some((option) => option.selected)) {
      const first = options.find(selectable);
      if (first) stateOf(first).selected = true;
    }
  }
};

/** 用户没动过的控件，value 按浏览器的规矩从内容里取。 */
const defaultValue = (element: Element): string => {
  const tag = element.localName;
  if (tag === 'textarea') return element.textContent ?? '';
  if (tag === 'option') return (element.textContent ?? '').replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, '');
  if (tag === 'input') return /^(checkbox|radio)$/.test(element.getAttribute('type') ?? '') ? 'on' : '';
  return '';
};

function defineReflected(name: string, kind: 'string' | 'boolean', options: { attribute?: string; live?: boolean } = {}) {
  const attribute = options.attribute ?? name.toLowerCase();
  Object.defineProperty(Element.prototype, name, {
    configurable: true,
    get(this: Element) {
      if (isSelectValue(this, name)) return selectValue(this);
      const state = liveState.get(this);
      if (state && name in state) return state[name];
      if (kind === 'boolean') return this.hasAttribute(attribute);
      return this.getAttribute(attribute) ?? (name === 'value' ? defaultValue(this) : '');
    },
    set(this: Element, input: unknown) {
      const value = kind === 'boolean' ? Boolean(input) : String(input);
      const derived = isSelectValue(this, name);
      // 属性也写一份：节点第一次插入时，渲染器从属性里拿初始值。下拉框的值落在 option 上，不写。
      if (kind === 'boolean') this.toggleAttribute(attribute, value as boolean);
      else if (!derived) this.setAttribute(attribute, value as string);
      if (!options.live) return;
      if (!derived) stateOf(this)[name] = value;
      exclude(this, name, value);
      if (nodes.get(remoteId(this)) === this) sendLive(this, name, value);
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

// ---- innerHTML：补上 Remote DOM 的解析器和网页不一样的两处 ----

// 一、解析器把尖括号一律当标签的边界，不成标签的直接丢掉，样式里的子选择器 `.a > .b` 会悄悄变成后代选择器。
// 网页里这些都是文字，<style> 和 <textarea> 的内容更是整段都是文字。交给它之前先写成字符引用，它读到后会还原。
/** 标签名之后到 > 之前。照网页的规矩只有等号后面的引号才算引号，值里的 > 不结束标签；写得不规整的也认，交给解析器按原样处理。 */
const ATTRS = String.raw`(?:[\s/](?:=\s*(?:"[^"]*"|'[^']*')|[^>=]|=(?!\s*["']))*)?`;
/** 依次是：注释、内容只算文字的元素、开始标签、结束标签、剩下的单个尖括号。 */
const MARKUP = new RegExp(
  String.raw`<!--([\s\S]*?)-->|(<(style|textarea)${ATTRS}>)([\s\S]*?)(?:</\3\s*>|$)|<[a-z][a-z0-9:-]*${ATTRS}>|</([a-z][a-z0-9:-]*)\s*>|[<>]`, 'gi');
const escapeBrackets = (text: string) => text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
const keepLiteralBrackets = (html: string) => html.replace(MARKUP, (piece, comment, open, name, text, closing) => {
  // 解析器不认跨行的注释，遇到空注释会抛错，也不认带空白的结束标签
  if (comment !== undefined) return `<!--${comment.replace(/[\n\r\u2028\u2029]/g, ' ') || ' '}-->`;
  if (open) return `${open}${escapeBrackets(text)}</${name}>`;
  if (closing) return `</${closing}>`;
  return piece.length === 1 ? escapeBrackets(piece) : piece;
});

// 二、解析器不补 HTML 的隐式结束标签，<option>A<option>B 会把 B 套进 A 里。
/** 键是标签，值是遇到它时会被自动结束的外层标签。只收常见、套错了屏幕上会出错的几种。 */
const IMPLIED_END = new Map([
  ['option', ['option']], ['optgroup', ['option', 'optgroup']], ['li', ['li']], ['p', ['p']], ['dt', ['dt', 'dd']], ['dd', ['dt', 'dd']],
]);
const SVG_NS = 'http://www.w3.org/2000/svg';
const coreInnerHTML = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML')!;
Object.defineProperty(Element.prototype, 'innerHTML', {
  ...coreInnerHTML,
  set(this: Element, html: unknown) {
    // 先在没挂上的容器里解析、修好层级，再整体插入一次。直接在页面上逐个挪，每挪一次渲染器都要把剩下的整条深链重建一遍。
    // 解析器只看容器的命名空间，HTML 用 div 当容器，免得创建出 App 自定义的元素。
    const scratch = this.namespaceURI === SVG_NS ? document.createElementNS(SVG_NS, this.localName) : document.createElement('div');
    coreInnerHTML.set!.call(scratch, keepLiteralBrackets(String(html)));
    for (const element of Array.from(scratch.querySelectorAll('*'))) {
      const closes = IMPLIED_END.get(element.localName);
      if (!closes) continue;
      let parent = element.parentElement;
      while (parent && parent !== scratch && closes.includes(parent.localName)) {
        // 后面的兄弟在网页里也排在它之后，一起挪出去。
        const following: Node[] = [];
        for (let next = element.nextSibling; next; next = next.nextSibling) following.push(next);
        parent.after(element, ...following);
        parent = element.parentElement;
      }
    }
    const fragment = document.createDocumentFragment();
    while (scratch.firstChild) fragment.appendChild(scratch.firstChild);
    this.replaceChildren(fragment);
  },
});

// ---- 逗号分隔的选择器列表：替身的选择器不认逗号，按最外层的逗号拆开逐个查 ----

/** 按最外层的逗号拆分选择器；引号、圆括号、方括号里的逗号不算。 */
export function splitSelectorList(selector: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = '';
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i];
    if (quote) {
      if (char === '\\') i++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && char === ',') {
      parts.push(selector.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(selector.slice(start));
  return parts;
}

// Element、Document、DocumentFragment 的 querySelector(All) 都继承自同一个原型；closest 内部调 matches，跟着生效。
const parentNodePrototype = Object.getPrototypeOf(Element.prototype) as ParentNode;
const coreQueryAll = parentNodePrototype.querySelectorAll;
const coreQuery = parentNodePrototype.querySelector;
const coreMatches = Element.prototype.matches;
Object.assign(parentNodePrototype, {
  querySelectorAll(this: ParentNode, selector: string) {
    const parts = splitSelectorList(String(selector));
    if (parts.length === 1) return coreQueryAll.call(this, selector);
    // 每段都先查一遍：哪段写错都照浏览器那样抛错；结果按文档顺序给、不重复。
    const hits = new Set(parts.flatMap((part) => Array.from(coreQueryAll.call(this, part))));
    // 替身的 NodeList 是 Array 的子类，filter 出来仍是 NodeList，item() 照常可用。
    return (coreQueryAll.call(this, '*') as unknown as Element[]).filter((element) => hits.has(element));
  },
  querySelector(this: ParentNode, selector: string) {
    if (splitSelectorList(String(selector)).length === 1) return coreQuery.call(this, selector);
    return this.querySelectorAll(selector)[0] ?? null;
  },
});
Element.prototype.matches = function matches(this: Element, selector: string) {
  const parts = splitSelectorList(String(selector));
  if (parts.length === 1) return coreMatches.call(this, selector);
  return parts.map((part) => coreMatches.call(this, part)).includes(true);
};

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
for (const type of HANDLER_EVENTS) for (const target of [Element.prototype, document]) {
  Object.defineProperty(target, 'on' + type, {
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
const pendingCalls = new Map<number, { resolve(value: unknown): void; reject(error: Error): void; onPart?: (value: unknown) => void }>();

/** onPart：这次调用还没返回时收到的中间结果交给它（流式调模型的正文片段）。 */
const callHost = (method: string, args: unknown[], onPart?: (value: unknown) => void) =>
  new Promise<unknown>((resolve, reject) => {
    const n = ++callCounter;
    pendingCalls.set(n, { resolve, reject, ...(onPart ? { onPart } : {}) });
    post({ t: 'call', n, method, args });
  });

const settleCall = (result: HostCallResult) => {
  const pending = pendingCalls.get(result.n);
  if (!pending) return;
  pendingCalls.delete(result.n);
  if (result.ok) pending.resolve(result.value);
  else pending.reject(new Error(result.error));
};

/** 中间结果只交给还在等返回的那次调用；对不上编号的、调用已经结束的丢掉。 */
const deliverPart = (part: HostCallPart) => {
  const onPart = pendingCalls.get(part.n)?.onPart;
  if (!onPart) return;
  // App 的回调抛错只记日志，不影响这次调用的结果
  try {
    onPart(part.value);
  } catch (error) {
    log('error', [error]);
  }
};

/** 流式调模型：带了 onText 才标成流式，正文片段按到达顺序交给它，最后照旧返回完整的 { text }。 */
const generate = (request: unknown, options?: { onText?: unknown }) => {
  const onText = options?.onText;
  if (typeof onText !== 'function') return callHost('model.generate', [request]);
  return callHost('model.generate', [request, { stream: true }], (value) => {
    if (typeof value === 'string') onText(value);
  });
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
    // 只认 multiple: true，别的参数照旧不带：直接拿 pick 当事件处理函数的写法会收到一个传不出去的事件对象
    pick: (options?: { multiple?: unknown }) => callHost('characters.pick', options?.multiple === true ? [{ multiple: true }] : []),
    list: () => callHost('characters.list', []),
    impression: (characterId: string) => callHost('characters.impression', [characterId]),
  }),
  user: Object.freeze({
    profile: () => callHost('user.profile', []),
  }),
  chat: Object.freeze({
    recent: (characterId: string, options?: { limit?: number }) => callHost('chat.recent', [characterId, options]),
  }),
  memory: Object.freeze({
    recall: (characterId: string, query: string) => callHost('memory.recall', [characterId, query]),
    daily: (characterId: string, range?: { from?: string; to?: string }) => callHost('memory.daily', [characterId, range]),
    monthly: (characterId: string) => callHost('memory.monthly', [characterId]),
  }),
  worldbook: Object.freeze({
    list: (characterId: string) => callHost('worldbook.list', [characterId]),
    mine: () => callHost('worldbook.mine', []),
  }),
  calendar: Object.freeze({
    anniversaries: (characterId: string) => callHost('calendar.anniversaries', [characterId]),
  }),
  model: Object.freeze({ generate, confirm: (request: unknown) => callHost('model.confirm', [request]) }),
  write: (purposeId: string, data: unknown) => callHost('write', [purposeId, data]),
  launch: () => callHost('launch', []),
  navigate: Object.freeze({
    chat: (characterId: string) => callHost('navigate.chat', [characterId]),
  }),
  images: Object.freeze({
    pick: () => callHost('images.pick', []),
  }),
  vision: Object.freeze({
    describe: (request: unknown) => callHost('vision.describe', [request]),
  }),
  speech: Object.freeze({
    speak: (request: unknown) => callHost('speech.speak', [request]),
    stop: () => callHost('speech.stop', []),
  }),
  audio: Object.freeze({
    play: (dataUrl: string, options?: unknown) => callHost('audio.play', [dataUrl, options]),
    stop: (id?: number) => callHost('audio.stop', id === undefined ? [] : [id]),
  }),
  widget: Object.freeze({
    set: (widgetId: string, values: unknown) => callHost('widget.set', [widgetId, values]),
    get: (widgetId: string) => callHost('widget.get', [widgetId]),
  }),
  network: Object.freeze({
    request: (requestId: string, values?: unknown) => callHost('network.request', values === undefined ? [requestId] : [requestId, values]),
  }),
  // 原样带上给了几个参数：写了第二个参数却是 undefined 的，宿主按参数有误拒掉，不会当成写给所有人的那段
  status: Object.freeze({
    set: (...args: unknown[]) => callHost('status.set', args),
  }),
});
Object.defineProperty(globalThis, 'sully', { value: sully, enumerable: true });

// ---- 宿主发来的消息 ----
const dispatchHostEvent = (message: Extract<RendererToWorker, { t: 'ev' }>) => {
  // 目标已被 App 删掉的事件也算见过：渲染器已经按它的序号判断回声是否过期。
  lastSeq = message.seq;
  const node = nodes.get(message.id);
  if (!node) return;
  const detail = message.detail || {};
  // 用户操作带来的新值直接记在本地，不经过 setter，免得再回声给宿主。
  for (const name of ['value', 'checked'] as const) {
    const value = detail[name];
    if (value === undefined) continue;
    if (!isSelectValue(node, name)) stateOf(node)[name] = value;
    exclude(node, name, value);
    // 被挪过的控件，这次输入可能发生在渲染器里挪之前的旧节点上，新节点没见过这个值，补发一遍。
    if (moved.has(node)) sendLive(node, name, value);
  }
  const bubbles = message.type !== 'focus' && message.type !== 'blur';
  const event = new Event(message.type, { bubbles, cancelable: true }) as Event & Record<string, unknown>;
  for (const key of ['key', 'clientX', 'clientY', 'isComposing'] as const) {
    if (detail[key] !== undefined) event[key] = detail[key];
  }
  node.dispatchEvent(event);
};

// ---- 页面生命周期：App 的代码紧跟运行库同步跑完，下一轮宏任务时就相当于页面解析完了 ----
let readyState: DocumentReadyState = 'loading';
Object.defineProperty(document, 'readyState', { configurable: true, get: () => readyState });
setTimeout(() => {
  readyState = 'interactive';
  document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
  // 替身里 window 不在 document 的冒泡路径上，单独发一次。
  window.dispatchEvent(new Event('DOMContentLoaded'));
  readyState = 'complete';
  const load = new Event('load');
  window.dispatchEvent(load);
  const onload = (window as unknown as { onload: unknown }).onload;
  if (typeof onload === 'function') onload.call(window, load);
}, 0);

listen('message', (event: MessageEvent) => {
  const message = event.data as RendererToWorker;
  if (!message || typeof message !== 'object') return;
  if (message.t === 'ev') dispatchHostEvent(message);
  else if (message.t === 'ret') settleCall(message);
  else if (message.t === 'part') deliverPart(message);
  else if (message.t === 'ping') post({ t: 'pong', n: message.n });
});
