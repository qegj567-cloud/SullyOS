// 自定义 App 的渲染器：内层隔离框里由宿主写的那一半。设计见 docs/custom-apps.md「渲染器的规则」。
//
// Worker 发来的节点描述在这里变成真正的页面节点。这是整套隔离里唯一根据 App 的输入造节点的地方，
// 所以每条消息、每个字段都当不可信输入：App 和运行库在同一个全局里，可以绕过运行库直接按协议格式发消息，
// 字段类型也可能是任意垃圾。类型不对、名字不在名单里、值不合规的，一律不造。
//
// 节点只经 createElement / createElementNS / setAttribute / createTextNode / createComment 落地，
// App 给的字符串从不交给任何会把字符串当标记解析的入口。

import { RENDER_MAX_NODES, RENDER_MAX_STRING_LENGTH } from './limits';
import { MENU_ANCHOR_ATTRIBUTE, ROOT_BODY_ID, ROOT_HEAD_ID, type CustomAppStopReason, type RemoteEventDetail, type RendererToWorker } from './protocol';

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '));

// ---- 名单 ----
// 名字一律按原样比对，不做大小写归一：浏览器会把 'IMG'、'SRC' 悄悄转成小写再生效，
// 先归一再比对等于替攻击者把大小写变体放进来。名单外的都不造。

/**
 * HTML 标签。只有结构、文字和不会自己加载东西的表单控件。
 * 刻意不在名单里的：link / meta / base（资源提示、跳转、改基准地址，内容策略管不住）、script、
 * iframe / frame / object / embed / portal（嵌别的文档）、form（提交即跳转）、
 * audio / video / source / track（媒体加载）、canvas（画布另走专门通道）、template / slot / dialog。
 */
export const HTML_TAGS = words(
  'div span p h1 h2 h3 h4 h5 h6 ul ol li button input textarea select option label img br hr strong em b i u s small code pre blockquote '
  + 'table thead tbody tr td th section article header footer nav main style details summary progress a '
  + 'figure figcaption dl dt dd mark sub sup del ins kbd abbr time caption fieldset legend optgroup meter',
);

/**
 * SVG 标签，只有基础图形和渐变。
 * 刻意不在名单里的：image / use / feImage（引用外部资源）、foreignObject（能嵌回 HTML）、script、a（跳转）、
 * style、animate / set / animateMotion / animateTransform（能在运行中把属性改成名单拦过的值）。
 */
export const SVG_TAGS = words('svg g path circle rect line polyline polygon ellipse text defs linearGradient radialGradient stop');

/** 所有标签都能带的属性。没有任何 on*：内联事件处理器即使不执行，也不该出现在页面上。 */
export const GLOBAL_ATTRS = words('class id style title role hidden tabindex dir lang');

/** data-* 和 aria-* 只存数据或无障碍信息，不会触发加载。只认小写写法。 */
const DATA_OR_ARIA_ATTR = /^(data|aria)-[a-z0-9-]+$/;

const TEXT_INPUT_ATTRS = 'inputmode enterkeyhint required pattern spellcheck autocapitalize';

/**
 * 每种 HTML 标签额外允许的属性。会带地址的只有 img 的 src 一个，值另有检查。
 * img 不能有 name：带 name 的 img 会成为 document 的具名属性，能把 document.createElement 这类方法盖掉。
 * a 只能有全局属性，不带 href / target。
 */
export const TAG_ATTRS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['input', words(`type value placeholder checked disabled readonly min max step maxlength name ${TEXT_INPUT_ATTRS}`)],
  ['textarea', words(`value placeholder disabled readonly rows maxlength name ${TEXT_INPUT_ATTRS}`)],
  ['select', words('disabled name')],
  ['option', words('value selected disabled')],
  ['optgroup', words('label disabled')],
  ['fieldset', words('disabled')],
  ['button', words('disabled')],
  ['label', words('for')],
  ['img', words('src alt width height')],
  ['td', words('colspan rowspan')],
  ['th', words('colspan rowspan')],
  ['progress', words('value max')],
  ['meter', words('value min max low high optimum')],
  ['ol', words('start reversed type')],
  ['li', words('value')],
  ['time', words('datetime')],
]);

/** SVG 元素允许的属性。没有 href / xlink:href；带 url( 的值另有检查。 */
export const SVG_ATTRS = words(
  'viewBox d fill stroke stroke-width stroke-linecap stroke-linejoin x y x1 y1 x2 y2 cx cy r rx ry width height points transform '
  + 'opacity offset stop-color stop-opacity gradientUnits text-anchor font-size',
);

/** input 的 type。没有 password（诱导输密码）、file（读本机文件）、image（带地址）、submit / hidden（表单相关）。 */
export const INPUT_TYPES = words('text number checkbox radio range search date time color email tel url');

/** 转告给 Worker 的事件类型。 */
export const EVENTS = words('click input change keydown keyup focus blur pointerdown pointerup pointermove pointercancel');

/** 直接设属性（t: 'p'）能设的名字和值的类型。 */
export const PROPS: ReadonlyMap<string, 'string' | 'boolean'> = new Map([
  ['value', 'string'],
  ['checked', 'boolean'],
  ['selected', 'boolean'],
  ['disabled', 'boolean'],
  ['hidden', 'boolean'],
]);

/** img 的 src 只接受内嵌位图和 blob:，都不会发网络请求。不带 svg+xml，也不忽略大小写和前导空白。 */
export const SAFE_IMAGE_SRC = /^(data:image\/(png|jpeg|gif|webp|avif)[;,]|blob:)/;

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 序列化节点嵌套超过这么多层的部分用占位代替，防止递归把栈打爆。 */
const MAX_DEPTH = 512;

// Remote DOM 的记录格式常量（@remote-dom/core 的 constants）。
const NODE_ELEMENT = 1;
const NODE_TEXT = 3;
const MUTATION_INSERT = 0;
const MUTATION_REMOVE = 1;
const MUTATION_TEXT = 2;
const MUTATION_PROPERTY = 3;
const UPDATE_ATTRIBUTE = 2;
const UPDATE_EVENT_LISTENER = 3;

/** SVG 的展示属性按 CSS 值解析，url() 能指向外部文档。只放行引用本文档内片段的 url(#id)；
 *  带反斜杠的一律拒绝，因为 CSS 转义能把 url 换一种拼法（如 \75 rl(）。 */
function safeSvgValue(value: string): boolean {
  if (value.includes('\\')) return false;
  return !/url\s*\(/i.test(value.replace(/url\(#[\w.-]*\)/g, ''));
}

const isString = (value: unknown): value is string => typeof value === 'string' && value.length <= RENDER_MAX_STRING_LENGTH;
const isIndex = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 节点超限时用来中断当前这批记录。 */
const NODE_LIMIT = Symbol('node-limit');

export interface RendererOptions {
  document: Document;
  /** App 的 document.body 对应的容器（id '~'）。 */
  root: Element;
  /** App 的 document.head 对应的容器（id '^'）。 */
  head: Element;
  /** 转告用户操作。 */
  toWorker(message: RendererToWorker): void;
  /** 超过上限时调用，之后不再处理任何消息。 */
  onStop(reason: CustomAppStopReason): void;
  /** 用户点了 App 画的菜单入口。 */
  onMenu?(): void;
  /** 页面上的菜单入口从无到有、从有到无时调用。 */
  onMenuAnchor?(present: boolean): void;
}

/** 一次插入里新造的节点。整棵子树造完、插进页面后才登记，中途出错就整批作废，节点表不会留下半截。 */
interface InsertBatch {
  pending: Array<[string, Node]>;
  claimed: Set<string>;
  count: number;
}

export function createRenderer(options: RendererOptions): { handle(data: unknown): void } {
  const { root, head, toWorker, onStop, onMenu, onMenuAnchor } = options;
  const doc = options.document;
  // 启动时就把要用的 document 方法取出来绑定好。之后页面上会有 App 造的节点，
  // 某些节点能成为 document 的具名属性、盖掉同名方法；名单已经拦了这种节点，这里是第二道保险。
  const createElement = doc.createElement.bind(doc);
  const createElementNS = doc.createElementNS.bind(doc);
  const createTextNode = doc.createTextNode.bind(doc);
  const createComment = doc.createComment.bind(doc);

  // 节点表用 Map：id 来自 Worker，'__proto__' 这类名字放进普通对象会碰到原型。
  const nodes = new Map<string, Node>([[ROOT_BODY_ID, root], [ROOT_HEAD_ID, head]]);
  const ids = new WeakMap<Node, string>([[root, ROOT_BODY_ID]]);
  const listened = new Set<string>();
  const composing = new WeakSet<EventTarget>();
  const pendingValue = new WeakMap<EventTarget, { value: string; seq: number }>();
  // 按控件各记各的：用户在 A 框打字时，App 对 B 框和进度条的写入不算过期。
  const lastInputSeq = new WeakMap<EventTarget, number>();
  const inputSeqOf = (target: EventTarget) => lastInputSeq.get(target) ?? 0;
  let liveNodes = 0;
  let seq = 0;
  let stopped = false;

  function stop(reason: CustomAppStopReason) {
    if (stopped) return;
    stopped = true;
    onStop(reason);
  }

  // 被拒的节点留一个空注释占位：Worker 按下标增删子节点，不占位的话后面的下标全错。
  const placeholder = () => createComment('');

  function attrAllowed(el: Element, name: string): boolean {
    if (GLOBAL_ATTRS.has(name) || DATA_OR_ARIA_ATTR.test(name)) return true;
    if (el.namespaceURI === SVG_NS) return SVG_ATTRS.has(name);
    return TAG_ATTRS.get(el.localName)?.has(name) ?? false;
  }

  function setAttr(el: Element, name: unknown, value: unknown, initial: boolean) {
    if (!isString(name) || !attrAllowed(el, name)) return;
    const tag = el.localName;
    // value 这个 HTML 属性只在创建时生效，之后的值只走带序号的直接设属性通道，免得冲掉用户正在打的字。
    if (!initial && name === 'value' && (tag === 'input' || tag === 'textarea')) return;
    if (value == null) {
      if (!initial) el.removeAttribute(name);
      return;
    }
    if (!isString(value)) return;
    if (name === 'src' && !SAFE_IMAGE_SRC.test(value)) return;
    if (tag === 'input' && name === 'type' && !INPUT_TYPES.has(value)) return;
    if (el.namespaceURI === SVG_NS && !safeSvgValue(value)) return;
    el.setAttribute(name, value);
  }

  // 每种事件只在根上挂一个捕获监听，把「哪个节点、什么事件、当前值」转告 Worker。
  function listen(type: unknown) {
    if (!isString(type) || !EVENTS.has(type) || listened.has(type)) return;
    listened.add(type);
    root.addEventListener(type, forward, true);
  }
  // 这两种不等 App 来要：App 可能只在点按钮时读 input.value，Worker 那边的值得一直跟着用户的输入走。
  listen('input');
  listen('change');

  function forward(event: Event) {
    if (stopped) return;
    const id = ids.get(event.target as Node);
    if (id === undefined) return;
    const target = event.target as Partial<HTMLInputElement>;
    const { key, clientX, clientY, isComposing } = event as Partial<KeyboardEvent> & Partial<MouseEvent>;
    // detail 只带协议里这几个字段，事件对象上别的东西（目标节点、视图）一概不往外传。
    const detail: RemoteEventDetail = {};
    if (typeof target.value === 'string') detail.value = target.value;
    if (typeof target.checked === 'boolean') detail.checked = target.checked;
    if (typeof key === 'string') detail.key = key;
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      detail.clientX = clientX;
      detail.clientY = clientY;
    }
    if (isComposing === true) detail.isComposing = true;
    seq += 1;
    if (event.type === 'input' && event.target) lastInputSeq.set(event.target, seq);
    toWorker({ t: 'ev', id, type: event.type, detail, seq });
  }

  function claim(batch: InsertBatch, id: unknown, node: Node): boolean {
    // 空串、已在用的 id（包括两个根）、同一批里重复的都不收，否则节点表会指向错的节点。
    if (!isString(id) || id === '' || nodes.has(id) || batch.claimed.has(id)) return false;
    batch.claimed.add(id);
    batch.pending.push([id, node]);
    return true;
  }

  function build(serialized: unknown, parent: Element, depth: number, batch: InsertBatch): Node {
    batch.count += 1;
    if (liveNodes + batch.count > RENDER_MAX_NODES) {
      stop('node-limit');
      throw NODE_LIMIT;
    }
    return buildNode(serialized, parent, depth, batch) ?? placeholder();
  }

  function buildNode(serialized: unknown, parent: Element, depth: number, batch: InsertBatch): Node | null {
    if (depth > MAX_DEPTH || !isRecord(serialized)) return null;
    const { id, type, element, data } = serialized;
    const inHead = parent === head;
    // <style> 的内容只能是文本节点，而且只经 createTextNode 进去。
    const inStyle = parent.localName === 'style' && parent.namespaceURI !== SVG_NS;

    if (type === NODE_TEXT) {
      if (inHead || (data !== undefined && !isString(data))) return null;
      const text = createTextNode(typeof data === 'string' ? data : '');
      return claim(batch, id, text) ? text : null;
    }
    if (type !== NODE_ELEMENT || typeof element !== 'string' || inStyle) return null;
    // head 根下只放 <style>：App 的 document.head 里别的东西（link、meta、base）恰恰是要拦的。
    if (inHead && element !== 'style') return null;
    const svg = parent.namespaceURI === SVG_NS || element === 'svg';
    if (!(svg ? SVG_TAGS : HTML_TAGS).has(element)) return null;

    const el = svg ? createElementNS(SVG_NS, element) : createElement(element);
    if (!claim(batch, id, el)) return null;
    const { attributes, eventListeners, children } = serialized;
    if (isRecord(attributes)) {
      for (const name of Object.keys(attributes)) setAttr(el, name, attributes[name], true);
    }
    if (isRecord(eventListeners)) {
      for (const type of Object.keys(eventListeners)) listen(type);
    }
    // properties 不看：直接设属性只走 t: 'p' 这条有名单、带序号的通道。
    if (Array.isArray(children)) {
      for (const child of children) el.appendChild(build(child, el, depth + 1, batch));
    }
    // textarea 和 select 不认 value 这个 HTML 属性，初始值只能按属性设；select 还得等 option 都造好。
    if (!svg && (element === 'textarea' || element === 'select') && isRecord(attributes) && isString(attributes.value)) {
      (el as HTMLTextAreaElement | HTMLSelectElement).value = attributes.value;
    }
    return el;
  }

  function insert(parent: Node, child: unknown, index: unknown) {
    if (parent.nodeType !== NODE_ELEMENT || !isIndex(index)) return;
    const batch: InsertBatch = { pending: [], claimed: new Set(), count: 0 };
    const node = build(child, parent as Element, 1, batch);
    parent.insertBefore(node, parent.childNodes[index] ?? null);
    for (const [id, built] of batch.pending) {
      nodes.set(id, built);
      ids.set(built, id);
    }
    liveNodes += batch.count;
  }

  /** 把一个节点和它的全部后代从节点表里清掉。用显式栈而不递归：活着的节点能有上万层。 */
  function forget(node: Node): number {
    const stack = [node];
    let count = 0;
    while (stack.length > 0) {
      const current = stack.pop()!;
      count += 1;
      const id = ids.get(current);
      if (id !== undefined && nodes.get(id) === current) nodes.delete(id);
      ids.delete(current);
      for (const child of current.childNodes) stack.push(child);
    }
    return count;
  }

  function remove(parent: Node, index: unknown) {
    if (!isIndex(index)) return;
    const child = parent.childNodes[index];
    if (!child) return;
    liveNodes -= forget(child);
    parent.removeChild(child);
  }

  function updateProperty(node: Node, name: unknown, value: unknown, kind: unknown) {
    if (node.nodeType !== NODE_ELEMENT) return;
    // 监听事件不改节点本身，根上也允许（App 常在 body 上做事件委托）。
    if (kind === UPDATE_EVENT_LISTENER) {
      listen(name);
      return;
    }
    // 根节点不接受属性更新：两个根是宿主的容器，不归 App 摆布。
    if (node === root || node === head) return;
    if (kind === UPDATE_ATTRIBUTE) setAttr(node as Element, name, value, false);
    // 其余（Remote DOM 的「属性」类更新）不处理，理由同 properties。
  }

  function mutate(record: unknown) {
    if (!Array.isArray(record)) return;
    const [type, id] = record;
    const node = isString(id) ? nodes.get(id) : undefined;
    if (!node) return;
    if (type === MUTATION_INSERT) insert(node, record[2], record[3]);
    else if (type === MUTATION_REMOVE) remove(node, record[2]);
    else if (type === MUTATION_TEXT) {
      if (node.nodeType === NODE_TEXT && isString(record[2])) (node as Text).data = record[2];
    } else if (type === MUTATION_PROPERTY) updateProperty(node, record[2], record[3], record[4]);
  }

  function setProperty(message: Record<string, unknown>) {
    const { id, name, value, seq: echoSeq } = message;
    if (!isString(id) || id === ROOT_BODY_ID || id === ROOT_HEAD_ID) return;
    const el = nodes.get(id);
    if (!el || el.nodeType !== NODE_ELEMENT) return;
    // 名字要在名单里、值的类型要对得上，而且这个属性本来就得存在于这个元素上，不往元素上添新东西。
    if (!isString(name) || PROPS.get(name) !== typeof value || !(name in el)) return;
    if (typeof echoSeq !== 'number' || Number.isNaN(echoSeq)) return;
    if (typeof value === 'string' && value.length > RENDER_MAX_STRING_LENGTH) return;
    if (name === 'value') {
      const field = el as HTMLInputElement;
      // 过期的回声：用户在 Worker 写回之前又打了新字，这次写回作废，否则会吞字。
      if (echoSeq < inputSeqOf(field)) return;
      if (field.value === value) return;
      // 输入法组字途中改值会打断组字，先记着，组字结束再补。
      if (composing.has(field)) {
        pendingValue.set(field, { value: value as string, seq: echoSeq });
        return;
      }
    }
    (el as unknown as Record<string, unknown>)[name] = value;
  }

  // 菜单入口的点按在这里接住，不等 Worker：App 卡住时也打得开菜单。渲染器从不替 App 派发事件，App 也碰不到页面，
  // 这里收到的点击都出自用户。点按照常转告 Worker，App 可以给自己的按钮做动画。
  const menuSelector = `[${MENU_ANCHOR_ATTRIBUTE}]`;
  root.addEventListener('click', (event) => {
    if (!stopped && (event.target as Element | null)?.closest?.(menuSelector)) onMenu?.();
  }, true);
  let anchorPresent = false;
  function checkMenuAnchor() {
    const present = root.querySelector(menuSelector) !== null;
    if (present === anchorPresent) return;
    anchorPresent = present;
    onMenuAnchor?.(present);
  }

  root.addEventListener('compositionstart', (event) => {
    if (event.target) composing.add(event.target);
  }, true);
  root.addEventListener('compositionend', (event) => {
    const target = event.target;
    if (!target) return;
    composing.delete(target);
    const pending = pendingValue.get(target);
    pendingValue.delete(target);
    // 组字期间又有了新的输入事件，记着的值就过期了，等 Worker 对新输入的写回。
    if (pending && pending.seq >= inputSeqOf(target) && !stopped) (target as HTMLInputElement).value = pending.value;
  }, true);

  return {
    handle(data: unknown) {
      if (stopped || !isRecord(data)) return;
      try {
        if (data.t === 'p') {
          setProperty(data);
          return;
        }
        if (data.t !== 'm' || !Array.isArray(data.r)) return;
        for (const record of data.r) {
          if (stopped) return;
          // 一条坏记录只跳过它自己，后面的照常处理。
          try {
            mutate(record);
          } catch (error) {
            if (error === NODE_LIMIT) return;
          }
        }
        checkMenuAnchor();
      } catch {
        // 坏消息整条跳过，不抛到外面。
      }
    },
  };
}
