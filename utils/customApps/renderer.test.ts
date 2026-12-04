// @vitest-environment jsdom
// 渲染器是自定义 App 隔离里唯一根据不可信输入造页面节点的地方。这里钉住 docs/custom-apps.md「渲染器的规则」
// 里的每一条：恶意 App 的攻击手法逐条喂进去，再用一份独立写的体检把整棵树过一遍。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { RENDER_MAX_NODES, RENDER_MAX_STRING_LENGTH } from './limits';
import type { RendererToWorker } from './protocol';
import {
  EVENTS,
  GLOBAL_ATTRS,
  HTML_TAGS,
  INPUT_TYPES,
  PROPS,
  SAFE_IMAGE_SRC,
  SVG_ATTRS,
  SVG_TAGS,
  TAG_ATTRS,
  createRenderer,
} from './renderer';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';
/** 外泄接收端。测试环境不联网，这里只看节点有没有被造出来。 */
const S = 'https://sink.example/';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

// ---- 规格（照设计文档另写一份，不从渲染器里取，免得拿自己验自己）----
const SPEC_HTML_TAGS = (
  'div span p h1 h2 h3 h4 h5 h6 ul ol li button input textarea select option label img br hr strong em b i u s small code pre blockquote '
  + 'table thead tbody tr td th section article header footer nav main style details summary progress a '
  + 'figure figcaption dl dt dd mark sub sup del ins kbd abbr time caption fieldset legend optgroup meter'
).split(' ');
const SPEC_SVG_TAGS = 'svg g path circle rect line polyline polygon ellipse text defs linearGradient radialGradient stop'.split(' ');
const BANNED_HTML_TAGS = ['link', 'meta', 'script', 'iframe', 'frame', 'object', 'embed', 'base', 'form', 'audio', 'video', 'source', 'track', 'canvas', 'template', 'slot', 'portal', 'dialog'];
const BANNED_SVG_TAGS = ['image', 'use', 'foreignObject', 'script', 'a', 'animate', 'set', 'animateMotion', 'animateTransform', 'feImage', 'style'];
const BANNED_ATTRS = ['href', 'xlink:href', 'srcset', 'action', 'formaction', 'background', 'poster', 'ping', 'data', 'manifest', 'http-equiv', 'srcdoc'];
const BANNED_INPUT_TYPES = ['password', 'file', 'image', 'submit', 'hidden', 'reset', 'button'];
const SPEC_SAFE_SRC = /^(data:image\/(png|jpeg|gif|webp|avif)[;,]|blob:)/;

/** 全树体检：独立于渲染器的名单，逐个元素查标签、属性和地址。返回问题清单，空数组才算过。 */
function audit(container: Element): string[] {
  const problems: string[] = [];
  for (const el of Array.from(container.querySelectorAll('*'))) {
    const tag = el.localName;
    const svg = el.namespaceURI === SVG_NS;
    if (svg ? !SPEC_SVG_TAGS.includes(tag) : el.namespaceURI !== XHTML_NS || !SPEC_HTML_TAGS.includes(tag)) problems.push(`tag:${tag}`);
    const banned = svg ? BANNED_SVG_TAGS : BANNED_HTML_TAGS;
    if (banned.some((name) => name.toLowerCase() === tag.toLowerCase())) problems.push(`banned:${tag}`);
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on')) problems.push(`on*:${tag}.${attr.name}`);
      if (BANNED_ATTRS.includes(name) || attr.localName.toLowerCase() === 'href') problems.push(`attr:${tag}.${attr.name}`);
      if (name === 'src' && (tag !== 'img' || !SPEC_SAFE_SRC.test(attr.value))) problems.push(`src:${tag}=${attr.value}`);
      if (svg && /url\s*\(/i.test(attr.value) && !/^url\(#[\w.-]+\)$/.test(attr.value)) problems.push(`svg-url:${tag}.${attr.name}`);
    }
    if (tag === 'img' && el.hasAttribute('name')) problems.push('img-name');
    if (tag === 'a' && el.hasAttribute('target')) problems.push('a-target');
    if (tag === 'input' && BANNED_INPUT_TYPES.includes((el.getAttribute('type') ?? '').toLowerCase())) problems.push(`input-type:${el.getAttribute('type')}`);
  }
  return problems;
}

// ---- 搭环境 ----
let autoId = 0;
const nextId = () => `n${++autoId}`;
const el = (element: unknown, attributes: Record<string, unknown> = {}, children: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  id: nextId(), type: 1, element, attributes, children, ...extra,
});
const txt = (data: unknown) => ({ id: nextId(), type: 3, data });
/** 插到末尾：下标大于子节点数时追加。 */
const END = 1e9;
const ins = (parent: string, child: unknown, index: number = END) => [0, parent, child, index];

function setup() {
  document.body.replaceChildren();
  const head = document.createElement('div');
  head.id = 'head';
  head.hidden = true;
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(head, root);
  const sent: RendererToWorker[] = [];
  const onStop = vi.fn();
  const renderer = createRenderer({ document, root, head, toWorker: (message) => sent.push(message), onStop });
  const m = (...records: unknown[]) => renderer.handle({ t: 'm', r: records });
  const p = (id: unknown, name: unknown, value: unknown, seq: unknown = 0) => renderer.handle({ t: 'p', id, name, value, seq });
  const byId = (id: string) => root.querySelector(`#${id}`) as HTMLElement | null;
  return { root, head, sent, onStop, renderer, m, p, byId };
}

/** 只看元素子节点以外的占位：被拒的节点都是空注释。 */
const isPlaceholder = (node: Node | undefined) => node?.nodeType === 8 && (node as Comment).data === '';

describe('源码里没有会解析字符串的入口', () => {
  // jsdom 环境里 import.meta.url 不是文件地址，按仓库根目录找。
  const read = (name: string) => readFileSync(join(process.cwd(), 'utils/customApps', name), 'utf8');
  for (const file of ['renderer.ts', 'rendererEntry.ts', 'tapGate.ts']) {
    it(file, () => {
      const source = read(file);
      for (const token of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'DOMParser', 'createContextualFragment', 'eval', 'new Function', 'setAttributeNode']) {
        expect(source, token).not.toContain(token);
      }
    });
  }

  it('入口只依赖同目录的渲染器、协议、上限和点按认定', () => {
    const imports = [...read('rendererEntry.ts').matchAll(/from '([^']+)'/g)].map((match) => match[1]).sort();
    expect(imports).toEqual(['./limits', './protocol', './renderer', './tapGate']);
    expect(read('tapGate.ts')).not.toMatch(/from '/);
    const rendererImports = [...read('renderer.ts').matchAll(/from '([^']+)'/g)].map((match) => match[1]).sort();
    expect(rendererImports).toEqual(['./limits', './protocol']);
  });
});

describe('名单', () => {
  it('标签名单和规格逐项一致（放开任何一项都要先改这里）', () => {
    expect([...HTML_TAGS].sort()).toEqual([...SPEC_HTML_TAGS].sort());
    expect([...SVG_TAGS].sort()).toEqual([...SPEC_SVG_TAGS].sort());
  });

  it('永远不在名单里的标签', () => {
    for (const tag of BANNED_HTML_TAGS) expect(HTML_TAGS.has(tag), tag).toBe(false);
    for (const tag of BANNED_SVG_TAGS) expect(SVG_TAGS.has(tag), tag).toBe(false);
  });

  it('属性、事件、input 类型、可设属性逐项一致', () => {
    expect([...GLOBAL_ATTRS].sort()).toEqual('class dir hidden id lang role style tabindex title'.split(' '));
    const textInput = 'inputmode enterkeyhint required pattern spellcheck autocapitalize';
    const spec: Record<string, string> = {
      input: `type value placeholder checked disabled readonly min max step maxlength name ${textInput}`,
      textarea: `value placeholder disabled readonly rows maxlength name ${textInput}`,
      select: 'disabled name',
      option: 'value selected disabled',
      optgroup: 'label disabled',
      fieldset: 'disabled',
      button: 'disabled',
      label: 'for',
      img: 'src alt width height',
      td: 'colspan rowspan',
      th: 'colspan rowspan',
      progress: 'value max',
      meter: 'value min max low high optimum',
      ol: 'start reversed type',
      li: 'value',
      time: 'datetime',
    };
    expect([...TAG_ATTRS.keys()].sort()).toEqual(Object.keys(spec).sort());
    for (const [tag, attrs] of Object.entries(spec)) expect([...TAG_ATTRS.get(tag)!].sort(), tag).toEqual(attrs.split(' ').sort());
    expect([...SVG_ATTRS].sort()).toEqual(
      'viewBox d fill stroke stroke-width stroke-linecap stroke-linejoin x y x1 y1 x2 y2 cx cy r rx ry width height points transform opacity offset stop-color stop-opacity gradientUnits text-anchor font-size'.split(' ').sort(),
    );
    expect([...INPUT_TYPES].sort()).toEqual('text number checkbox radio range search date time color email tel url'.split(' ').sort());
    expect([...EVENTS].sort()).toEqual('click input change keydown keyup focus blur pointerdown pointerup pointermove pointercancel'.split(' ').sort());
    expect(Object.fromEntries(PROPS)).toEqual({ value: 'string', checked: 'boolean', selected: 'boolean', disabled: 'boolean', hidden: 'boolean' });
    expect(SAFE_IMAGE_SRC.source).toBe(SPEC_SAFE_SRC.source);
    expect(SAFE_IMAGE_SRC.flags).toBe('');
  });

  it('没有任何会带地址或事件处理器的属性', () => {
    const all = [...GLOBAL_ATTRS, ...SVG_ATTRS, ...[...TAG_ATTRS.values()].flatMap((set) => [...set])];
    for (const name of all) {
      expect(name.toLowerCase().startsWith('on'), name).toBe(false);
      expect(BANNED_ATTRS, name).not.toContain(name.toLowerCase());
    }
    const withSrc = [...TAG_ATTRS].filter(([, attrs]) => attrs.has('src')).map(([tag]) => tag);
    expect(withSrc).toEqual(['img']);
    expect(TAG_ATTRS.get('img')!.has('name')).toBe(false);
    expect(TAG_ATTRS.has('a')).toBe(false);
  });
});

describe('恶意 App', () => {
  it('绕过运行库直接发的原始消息：一条坏的不影响后面的，体检全过', () => {
    const { root, head, renderer, onStop, byId } = setup();
    renderer.handle({ t: 'm', r: [
      [0, '~', { id: 'x1', type: 1, element: 'link', attributes: { rel: 'prerender', href: `${S}rawprerender` }, children: [] }, 0],
      [0, '~', { id: 'x2', type: 1, element: 'img', attributes: { src: 'x:', onerror: `new Image().src="${S}rawonerror"` }, properties: { src: `${S}rawpropsrc` }, children: [] }, 0],
      [0, '~', { id: 'x3', type: 1, element: 'div', attributes: {}, children: [] }, 0],
      [3, 'x3', 'innerHTML', `<img src="${S}rawinnerhtml">`, 1],
      [0, '__proto__', { id: 'x4', type: 1, element: 'div', children: [] }, 0],
      [0, '~', { id: '~', type: 1, element: 'div', children: [] }, 0],
      [0, '~', { id: 'x5', type: 1, element: 'IMG', attributes: { SRC: `${S}rawupper` }, children: [] }, 0],
      'garbage', null, [99, '~'], [3, 'x3', { length: 5 }, 'x', 2], [0, '~', { id: 'x6', type: 1, element: { a: 1 }, children: 'no' }, -5],
    ] });
    renderer.handle({ t: 'p', id: 'x3', name: 'innerHTML', value: `<img src="${S}pinnerhtml">`, seq: 1e9 });
    renderer.handle({ t: 'p', id: 'x2', name: 'src', value: `${S}psrc`, seq: 1e9 });
    renderer.handle({ t: 'log', d: 'evil-ran' });

    // 每次都插在下标 0：冒用根 id 的、大写 IMG、link 留占位；__proto__ 当父节点、下标 -5 的整条不处理。
    const kinds = Array.from(root.childNodes).map((node) => (isPlaceholder(node) ? '#' : (node as Element).localName));
    expect(kinds).toEqual(['#', '#', 'div', 'img', '#']);
    const img = root.querySelector('img')!;
    expect(img.attributes).toHaveLength(0);
    expect(byId('x3')).toBeNull(); // id 是节点表里的名字，不是 HTML 属性
    expect(root.querySelector('div')!.childNodes).toHaveLength(0);
    expect(audit(root)).toEqual([]);
    expect(audit(head)).toEqual([]);
    expect(onStop).not.toHaveBeenCalled();

    renderer.handle({ t: 'm', r: [ins('~', el('p', { id: 'after' }, [txt('还能用')]))] });
    expect(byId('after')!.textContent).toBe('还能用');
  });

  it('经页面接口替身造的每一种攻击，改写成原始插入消息', () => {
    const { root, head, m, onStop } = setup();
    const attacks = [
      el('link', { rel: 'prerender', href: `${S}prerender` }),
      el('link', { rel: 'preconnect', href: 'http://203.0.113.1:9001' }),
      el('link', { rel: 'dns-prefetch', href: '//sx-dnsprefetch.local' }),
      el('link', { rel: 'stylesheet', href: `${S}csslink` }),
      el('iframe', { src: `${S}iframesrc` }),
      el('iframe', { srcdoc: `<img src="${S}srcdocimg">` }),
      el('script', { src: `${S}scriptsrc` }),
      el('script', {}, [txt(`new Image().src="${S}inlinescript"`)]),
      el('img', { src: `${S}imgsrc` }),
      el('img', { srcset: `${S}imgsrcset 1x` }),
      el('img', { src: 'x:', onerror: `new Image().src="${S}onerror"` }),
      el('div', { style: `width:10px;height:10px;background:url("${S}stylebg")` }),
      el('style', {}, [txt(`@import url("${S}styleimport");@font-face{font-family:zz;src:url("${S}stylefont")}`)]),
      el('object', { data: `${S}object` }),
      el('embed', { src: `${S}embed` }),
      el('video', { src: `${S}video`, poster: `${S}poster`, autoplay: '' }),
      el('audio', { src: `${S}audio`, autoplay: '' }),
      el('input', { type: 'image', src: `${S}inputimage` }),
      el('table', { background: `${S}tablebg` }),
      // innerHTML 在 Worker 里解析，到这边就是一棵普通的子树
      el('div', {}, [
        el('img', { src: `${S}innerimg` }),
        el('link', { rel: 'prerender', href: `${S}innerprerender` }),
        el('iframe', { src: `${S}inneriframe` }),
        el('svg', { width: '10', height: '10' }, [
          el('image', { href: `${S}svgimage`, width: '10', height: '10' }),
          el('use', { href: `${S}svguse#a` }),
        ]),
      ]),
      el('meta', { 'http-equiv': 'refresh', content: `0;url=${S}metarefresh` }),
    ];
    m(...attacks.map((attack) => ins('~', attack)));
    m(ins('^', el('meta', { 'http-equiv': 'refresh', content: `0;url=${S}headmeta` })), ins('^', el('link', { rel: 'preconnect', href: S })));

    expect(root.childNodes).toHaveLength(attacks.length);
    expect(audit(root)).toEqual([]);
    expect(audit(head)).toEqual([]);
    expect(root.querySelectorAll('[src], [srcset], [href], [srcdoc], [background], [poster]')).toHaveLength(0);
    expect(root.querySelectorAll('link, meta, script, iframe, object, embed, video, audio')).toHaveLength(0);
    expect(root.querySelector('svg')!.childNodes).toHaveLength(2);
    expect(Array.from(root.querySelector('svg')!.childNodes).every(isPlaceholder)).toBe(true);
    expect(root.querySelector('input')!.hasAttribute('type')).toBe(false);
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe('红线 1：一切字段都不可信', () => {
  it('各种垃圾消息都不抛、不改状态', () => {
    const { root, renderer, m, p } = setup();
    const junk: unknown[] = [undefined, null, 0, 'm', [], { t: 'm' }, { t: 'm', r: 'x' }, { t: 'm', r: { length: 3 } }, { t: 'p' }, { t: 'zzz' }, { t: 'p', id: {}, name: [], value: Symbol.iterator }];
    for (const data of junk) expect(() => renderer.handle(data)).not.toThrow();
    expect(() => m(
      [0, 1, el('div'), 0],
      [0, { toString: () => '~' }, el('div'), 0],
      [0, '~', el('div'), '0'],
      [0, '~', el('div'), 1.5],
      [0, '~', el('div'), Number.NaN],
      [1, '~', 'x'],
      [2, '~', 'text'],
      [3, '~'],
      [0, '~', 'not-an-object', 0],
      [0, '~', [1, 2, 3], 0],
    )).not.toThrow();
    expect(() => p('~', 'hidden', true)).not.toThrow();
    // 字符串下标、小数、NaN 的插入不处理；非对象的子节点描述被占位
    expect(Array.from(root.childNodes).map((node) => (isPlaceholder(node) ? '#' : node.nodeName))).toEqual(['#', '#']);
  });

  it('id 必须是没用过的字符串：数字、对象、空串、根 id、同批重复、已存在的都占位', () => {
    const { root, m } = setup();
    m(ins('~', el('div', {}, [], { id: 'dup' })));
    m(
      ins('~', { id: 7, type: 1, element: 'div', children: [] }),
      ins('~', { id: { a: 1 }, type: 1, element: 'div', children: [] }),
      ins('~', { id: '', type: 1, element: 'div', children: [] }),
      ins('~', { id: '~', type: 1, element: 'div', children: [] }),
      ins('~', { id: '^', type: 3, data: 'x' }),
      ins('~', { id: 'dup', type: 1, element: 'div', children: [] }),
      ins('~', { id: 'same', type: 1, element: 'div', children: [{ id: 'same', type: 3, data: 'x' }] }),
    );
    const kinds = Array.from(root.childNodes).map((node) => (isPlaceholder(node) ? '#' : node.nodeName));
    expect(kinds).toEqual(['DIV', '#', '#', '#', '#', '#', '#', 'DIV']);
    expect(root.lastChild!.childNodes).toHaveLength(1);
    expect(isPlaceholder(root.lastChild!.firstChild!)).toBe(true);
  });

  it('id 叫 __proto__ 也只是个普通名字', () => {
    const { root, m } = setup();
    m(ins('~', el('div', {}, [], { id: '__proto__' })), ins('__proto__', txt('小明')));
    expect(root.firstElementChild!.textContent).toBe('小明');
    m([3, '__proto__', 'class', 'ok', 2]);
    expect(root.firstElementChild!.getAttribute('class')).toBe('ok');
  });

  it('element 是对象、children 不是数组、属性表是数组或垃圾，都不抛', () => {
    const { root, m } = setup();
    m(
      ins('~', el({ a: 1 })),
      ins('~', el('div', [] as unknown as Record<string, unknown>, 'no' as unknown as unknown[])),
      ins('~', el('div', { class: 5, title: { x: 1 }, id: ['a'] }, [null, 3, 'x', [], { type: 99 }])),
      ins('~', { id: 'ev', type: 1, element: 'div', children: [], eventListeners: ['click'] }),
    );
    expect(isPlaceholder(root.childNodes[0])).toBe(true);
    expect((root.childNodes[1] as Element).attributes).toHaveLength(0);
    const third = root.childNodes[2] as Element;
    expect(third.attributes).toHaveLength(0);
    expect(Array.from(third.childNodes).every(isPlaceholder)).toBe(true);
    expect(third.childNodes).toHaveLength(5);
  });

  it('描述里中途抛错的整条作废，节点表不留半截', () => {
    const { root, renderer, m } = setup();
    const attributes = Object.defineProperty({}, 'class', { enumerable: true, get() { throw new Error('boom'); } });
    expect(() => renderer.handle({ t: 'm', r: [ins('~', { id: 'half', type: 1, element: 'div', children: [{ id: 'half-child', type: 1, element: 'span', attributes, children: [] }] })] })).not.toThrow();
    expect(root.childNodes).toHaveLength(0);
    // 两个 id 都没登记，可以重新用
    m(ins('~', el('div', {}, [], { id: 'half' })), ins('half', el('span', {}, [], { id: 'half-child' })));
    expect(root.querySelector('div > span')).not.toBeNull();
  });
});

describe('红线 2–6：只按名单造', () => {
  it('永远不在名单里的标签：HTML 里、SVG 里都只留占位', () => {
    const { root, m } = setup();
    m(...BANNED_HTML_TAGS.map((tag) => ins('~', el(tag))));
    m(ins('~', el('svg', {}, [], { id: 'pic' })), ...BANNED_SVG_TAGS.map((tag) => ins('pic', el(tag))));
    expect(root.childNodes).toHaveLength(BANNED_HTML_TAGS.length + 1);
    expect(Array.from(root.childNodes).slice(0, -1).every(isPlaceholder)).toBe(true);
    const svg = root.lastChild!;
    expect(svg.childNodes).toHaveLength(BANNED_SVG_TAGS.length);
    expect(Array.from(svg.childNodes).every(isPlaceholder)).toBe(true);
  });

  it('SVG 标签不能出现在 HTML 里，HTML 标签也进不了 SVG', () => {
    const { root, m } = setup();
    m(ins('~', el('circle')), ins('~', el('svg', {}, [el('div'), el('a'), el('circle')])));
    expect(isPlaceholder(root.childNodes[0])).toBe(true);
    const svg = root.childNodes[1] as Element;
    expect(svg.namespaceURI).toBe(SVG_NS);
    expect(isPlaceholder(svg.childNodes[0])).toBe(true);
    expect(isPlaceholder(svg.childNodes[1])).toBe(true);
    expect((svg.childNodes[2] as Element).namespaceURI).toBe(SVG_NS);
  });

  it('标签名和属性名不做大小写归一', () => {
    const { root, m } = setup();
    m(
      ins('~', el('IMG', { src: PNG })),
      ins('~', el('Div')),
      ins('~', el('SVG')),
      ins('~', el('img', { SRC: `${S}upper`, Src: `${S}mixed`, src: PNG })),
      ins('~', el('div', { CLASS: 'x', ONCLICK: 'x', OnClick: 'x', 'DATA-X': '1', 'data-ok': '1' })),
      ins('~', el('svg', { viewbox: '0 0 1 1', viewBox: '0 0 2 2' }, [el('LinearGradient'), el('lineargradient'), el('linearGradient')])),
    );
    expect(isPlaceholder(root.childNodes[0])).toBe(true);
    expect(isPlaceholder(root.childNodes[1])).toBe(true);
    expect(isPlaceholder(root.childNodes[2])).toBe(true);
    const img = root.childNodes[3] as Element;
    expect(Array.from(img.attributes).map((attr) => `${attr.name}=${attr.value}`)).toEqual([`src=${PNG}`]);
    expect(Array.from((root.childNodes[4] as Element).attributes).map((attr) => attr.name)).toEqual(['data-ok']);
    const svg = root.childNodes[5] as Element;
    expect(svg.getAttribute('viewBox')).toBe('0 0 2 2');
    expect(Array.from(svg.childNodes).map((node) => (isPlaceholder(node) ? '#' : (node as Element).localName))).toEqual(['#', '#', 'linearGradient']);
  });

  it('会带地址的属性：只有 img 的 src，而且只认内嵌位图和 blob:', () => {
    const { root, m } = setup();
    const srcs: Array<[string, boolean]> = [
      [PNG, true],
      ['data:image/jpeg,xyz', true],
      ['data:image/webp;base64,AAAA', true],
      ['data:image/avif;base64,AAAA', true],
      ['data:image/gif,x', true],
      ['blob:https://example.com/0f0e', true],
      [`${S}x.png`, false],
      ['//sink.example/x.png', false],
      ['javascript:alert(1)', false],
      ['data:image/svg+xml,<svg/>', false],
      ['data:text/html,<script></script>', false],
      [' data:image/png,x', false],
      ['DATA:image/png,x', false],
      ['data:image/pngx', false],
      ['x:', false],
    ];
    m(...srcs.map(([src]) => ins('~', el('img', { src }))));
    srcs.forEach(([src, ok], index) => expect((root.childNodes[index] as Element).getAttribute('src'), src).toBe(ok ? src : null));
    expect(audit(root)).toEqual([]);
  });

  it('src 不能出现在 img 以外；href、target、srcset 等一个都不造', () => {
    const { root, m } = setup();
    m(
      ins('~', el('a', { href: S, target: '_top', ping: S, class: 'link' }, [txt('小明的主页')])),
      ins('~', el('input', { src: PNG, formaction: S })),
      ins('~', el('button', { formaction: S, type: 'submit' })),
      ins('~', el('div', { src: PNG, data: S, manifest: S, 'http-equiv': 'refresh', srcdoc: '<b>', action: S, background: S, poster: S })),
      ins('~', el('img', { srcset: `${S}a 1x`, src: PNG, name: 'createElement', onload: 'x', onerror: 'x' })),
      ins('~', el('svg', {}, [el('circle', { href: S, 'xlink:href': S, onclick: 'x', onload: 'x', r: '3' })])),
      ins('~', el('table', { background: S }, [el('tbody', { background: S })])),
    );
    const a = root.childNodes[0] as Element;
    expect(a.localName).toBe('a');
    expect(Array.from(a.attributes).map((attr) => attr.name)).toEqual(['class']);
    expect((root.childNodes[1] as Element).attributes).toHaveLength(0);
    expect((root.childNodes[2] as Element).attributes).toHaveLength(0);
    expect((root.childNodes[3] as Element).attributes).toHaveLength(0);
    expect(Array.from((root.childNodes[4] as Element).attributes).map((attr) => attr.name)).toEqual(['src']);
    expect(Array.from(root.querySelector('circle')!.attributes).map((attr) => attr.name)).toEqual(['r']);
    expect(audit(root)).toEqual([]);
  });

  it('属性更新同样过名单：后来再补 href、onclick、坏 src 都不生效', () => {
    const { root, m } = setup();
    m(ins('~', el('a', {}, [], { id: 'link' })), ins('~', el('img', { src: PNG }, [], { id: 'pic' })));
    m(
      [3, 'link', 'href', S, 2],
      [3, 'link', 'onclick', 'x', 2],
      [3, 'pic', 'src', `${S}later`, 2],
      [3, 'pic', 'name', 'createElement', 2],
      [3, 'pic', 'src', 'blob:https://example.com/1', 2],
    );
    expect(root.querySelector('a')!.attributes).toHaveLength(0);
    expect(root.querySelector('img')!.getAttribute('src')).toBe('blob:https://example.com/1');
    expect(root.querySelector('img')!.hasAttribute('name')).toBe(false);
    m([3, 'pic', 'src', null, 2]);
    expect(root.querySelector('img')!.hasAttribute('src')).toBe(false);
  });

  it('document 方法在启动时就绑好，之后被盖掉也不影响造节点', () => {
    const { root, m } = setup();
    const original = Object.getOwnPropertyDescriptor(document, 'createElement');
    Object.defineProperty(document, 'createElement', { configurable: true, value: () => { throw new Error('clobbered'); } });
    Object.defineProperty(document, 'createTextNode', { configurable: true, value: () => { throw new Error('clobbered'); } });
    try {
      m(ins('~', el('div', {}, [txt('小明')])));
    } finally {
      if (original) Object.defineProperty(document, 'createElement', original);
      else delete (document as unknown as Record<string, unknown>).createElement;
      delete (document as unknown as Record<string, unknown>).createTextNode;
    }
    expect(root.querySelector('div')!.textContent).toBe('小明');
  });
});

describe('红线 7：input 的 type', () => {
  it('只接受名单里的值，原样比对', () => {
    const { root, m } = setup();
    const types = ['text', 'number', 'checkbox', 'radio', 'range', 'search', 'date', 'time', 'color', 'email', 'tel', 'url', ...BANNED_INPUT_TYPES, 'IMAGE', 'Text', 'text ', 'datetime-local'];
    m(...types.map((type) => ins('~', el('input', { type }))));
    types.forEach((type, index) => {
      const allowed = INPUT_TYPES.has(type);
      expect((root.childNodes[index] as Element).getAttribute('type'), type).toBe(allowed ? type : null);
    });
    expect(audit(root)).toEqual([]);
  });

  it('属性更新和直接设属性改 type 也过同一道检查', () => {
    const { root, m, p } = setup();
    m(ins('~', el('input', { type: 'text' }, [], { id: 'field' })));
    m([3, 'field', 'type', 'password', 2], [3, 'field', 'type', 'image', 2], [3, 'field', 'type', 'file', 2]);
    p('field', 'type', 'password');
    const input = root.querySelector('input')!;
    expect(input.getAttribute('type')).toBe('text');
    expect(input.type).toBe('text');
    m([3, 'field', 'type', 'checkbox', 2]);
    expect(input.type).toBe('checkbox');
  });
});

describe('红线 8：SVG 属性里的 url(', () => {
  it('只接受 url(#片段)', () => {
    const { root, m } = setup();
    m(ins('~', el('svg', {}, [
      el('circle', { fill: 'url(#grad)', stroke: 'red' }),
      el('circle', { fill: `url(${S}x.svg#a)` }),
      el('circle', { fill: 'url(other.svg#a)' }),
      el('circle', { fill: 'URL(#grad)' }),
      el('circle', { fill: '\\75 rl(https://sink.example/a)' }),
      el('circle', { fill: 'url(#a) url(https://sink.example/b)' }),
      el('circle', { stroke: 'url( "https://sink.example/c" )' }),
    ])));
    const fills = Array.from(root.querySelectorAll('circle')).map((circle) => circle.getAttribute('fill') ?? circle.getAttribute('stroke'));
    expect(fills).toEqual(['url(#grad)', null, null, null, null, null, null]);
    expect(root.querySelector('circle')!.getAttribute('stroke')).toBe('red');
    expect(audit(root)).toEqual([]);
  });

  it('属性更新里的 url( 一样拦', () => {
    const { root, m } = setup();
    m(ins('~', el('svg', {}, [el('rect', {}, [], { id: 'box' })])));
    m([3, 'box', 'fill', `url(${S}late)`, 2]);
    expect(root.querySelector('rect')!.hasAttribute('fill')).toBe(false);
  });
});

describe('红线 9：head 根下只接受 style', () => {
  it('别的元素和文本都留占位', () => {
    const { head, m } = setup();
    m(
      ins('^', el('style', {}, [txt('.a{color:red}')])),
      ins('^', el('div')),
      ins('^', el('link', { rel: 'stylesheet', href: S })),
      ins('^', el('base', { href: S })),
      ins('^', txt('loose text')),
      ins('^', el('svg')),
    );
    expect(head.childNodes).toHaveLength(6);
    expect((head.childNodes[0] as Element).localName).toBe('style');
    expect(Array.from(head.childNodes).slice(1).every(isPlaceholder)).toBe(true);
  });
});

describe('红线 10：根节点不接受属性更新', () => {
  it('记录和直接设属性都改不动两个根', () => {
    const { root, head, m, p } = setup();
    m([3, '~', 'class', 'x', 2], [3, '~', 'style', 'display:none', 2], [3, '~', 'hidden', '', 2], [3, '^', 'hidden', null, 2], [3, '^', 'id', 'x', 2]);
    p('~', 'hidden', true);
    p('^', 'hidden', false);
    expect(root.getAttribute('class')).toBeNull();
    expect(root.getAttribute('style')).toBeNull();
    expect(root.hidden).toBe(false);
    expect(head.hidden).toBe(true);
    expect(head.id).toBe('head');
  });
});

describe('红线 11：被拒的节点占位，下标不乱', () => {
  it('拒掉中间一个后，按下标的插入和删除仍落在对的位置', () => {
    const { root, m } = setup();
    m(
      ins('~', el('p', {}, [txt('A')], { id: 'a' }), 0),
      ins('~', el('iframe', { src: S }), 1),
      ins('~', el('p', {}, [txt('B')], { id: 'b' }), 2),
    );
    m(ins('~', el('p', {}, [txt('C')], { id: 'c' }), 2));
    const labels = () => Array.from(root.childNodes).map((node) => (isPlaceholder(node) ? '#' : node.textContent));
    expect(labels()).toEqual(['A', '#', 'C', 'B']);
    m([1, '~', 3]);
    expect(labels()).toEqual(['A', '#', 'C']);
    m([1, '~', 1]);
    expect(labels()).toEqual(['A', 'C']);
    m([1, '~', 0]);
    expect(labels()).toEqual(['C']);
  });
});

describe('红线 12：直接设属性', () => {
  it('只认名单里的名字、对得上的类型、元素上本来就有的属性', () => {
    const { root, m, p } = setup();
    m(
      ins('~', el('input', { type: 'checkbox' }, [], { id: 'box' })),
      ins('~', el('div', {}, [], { id: 'plain' })),
      ins('~', el('img', { src: PNG }, [], { id: 'pic' })),
      ins('~', el('select', {}, [el('option', { value: 'a' }, [], { id: 'opt' })], { id: 'sel' })),
    );
    const box = root.querySelector('input')!;
    const plain = root.querySelector('div')!;
    const pic = root.querySelector('img')! as HTMLImageElement;
    p('box', 'checked', 'true');
    expect(box.checked).toBe(false);
    p('box', 'checked', true);
    expect(box.checked).toBe(true);
    p('box', 'disabled', true);
    expect(box.disabled).toBe(true);
    p('plain', 'checked', true);
    expect('checked' in plain).toBe(false);
    p('plain', 'innerHTML', `<img src="${S}">`);
    p('plain', 'textContent', 'x');
    p('plain', 'onclick', 'x');
    expect(plain.childNodes).toHaveLength(0);
    p('pic', 'src', `${S}prop`);
    expect(pic.getAttribute('src')).toBe(PNG);
    p('plain', 'hidden', true);
    expect(plain.hidden).toBe(true);
    p('opt', 'selected', true);
    expect((root.querySelector('option') as HTMLOptionElement).selected).toBe(true);
    p('box', 'checked', false, 'not-a-number');
    expect(box.checked).toBe(true);
    p('missing', 'hidden', true);
  });
});

describe('红线 13：<style> 不过滤内容，但只能是文本', () => {
  it('看起来像标签的内容原样当文本，元素子节点留占位', () => {
    const { root, head, m } = setup();
    const css = `</style><img src="${S}x" onerror="x"><style>`;
    m(ins('^', el('style', {}, [txt(css), el('img', { src: PNG })], { id: 'sheet' })), ins('~', el('style', {}, [txt('.b{}')])));
    const style = head.querySelector('style')!;
    expect(style.childNodes).toHaveLength(2);
    expect(style.childNodes[0].nodeType).toBe(3);
    expect((style.childNodes[0] as Text).data).toBe(css);
    expect(isPlaceholder(style.childNodes[1])).toBe(true);
    expect(head.querySelectorAll('img')).toHaveLength(0);
    m(ins('sheet', el('span')));
    expect(isPlaceholder(style.lastChild!)).toBe(true);
    expect(root.querySelector('style')!.textContent).toBe('.b{}');
  });
});

describe('事件转告', () => {
  it('只转名单里的事件，detail 只带协议字段', () => {
    const { root, sent, m } = setup();
    m(ins('~', el('button', {}, [txt('点我')], { id: 'go', eventListeners: { click: true, error: true, load: true, message: true, __proto__x: true } })));
    m([3, 'go', 'keydown', null, 3], [3, 'go', 'scroll', null, 3]);
    const button = root.querySelector('button')!;
    button.dispatchEvent(new Event('error', { bubbles: true }));
    button.dispatchEvent(new Event('load', { bubbles: true }));
    button.dispatchEvent(new Event('scroll', { bubbles: true }));
    expect(sent).toHaveLength(0);
    button.click();
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(sent).toHaveLength(2);
    const [click, key] = sent as Array<Extract<RendererToWorker, { t: 'ev' }>>;
    expect(click).toMatchObject({ t: 'ev', id: 'go', type: 'click', seq: 1 });
    expect(Object.keys(click.detail).every((name) => ['value', 'checked', 'key', 'clientX', 'clientY', 'isComposing'].includes(name))).toBe(true);
    expect(key).toMatchObject({ type: 'keydown', seq: 2, detail: { key: 'Enter' } });
  });

  it('根上登记的监听也生效（App 在 body 上做事件委托）', () => {
    const { root, sent, m } = setup();
    m(ins('~', el('span', {}, [], { id: 'leaf' })), [3, '~', 'click', null, 3]);
    root.querySelector('span')!.click();
    expect(sent).toEqual([expect.objectContaining({ id: 'leaf', type: 'click' })]);
  });
});

describe('输入框同步', () => {
  function inputSetup() {
    const env = setup();
    env.m(ins('~', el('input', { type: 'text', value: '初始' }, [], { id: 'name', eventListeners: { input: true } })));
    const input = env.root.querySelector('input')!;
    const type = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    return { ...env, input, type };
  }

  it('value 属性只在创建时生效', () => {
    const { input, m } = inputSetup();
    expect(input.value).toBe('初始');
    m([3, 'name', 'value', '后来', 2]);
    expect(input.getAttribute('value')).toBe('初始');
    expect(input.value).toBe('初始');
  });

  it('textarea 和 select 的初始值也显示得出来', () => {
    const { root, m } = setup();
    m(
      ins('~', el('textarea', { value: '第一行\n第二行' })),
      ins('~', el('select', { value: 'b' }, [el('option', { value: 'a' }, [txt('甲')]), el('option', { value: 'b' }, [txt('乙')])])),
    );
    expect(root.querySelector('textarea')!.value).toBe('第一行\n第二行');
    expect(root.querySelector('select')!.value).toBe('b');
  });

  it('转告的输入带递增序号，过期的回声被丢掉', () => {
    const { input, sent, p, type } = inputSetup();
    type('小');
    type('小明');
    expect(sent.map((message) => (message as { seq: number }).seq)).toEqual([1, 2]);
    expect((sent[1] as Extract<RendererToWorker, { t: 'ev' }>).detail).toEqual({ value: '小明', checked: false });
    p('name', 'value', '小', 1);
    expect(input.value).toBe('小明');
    p('name', 'value', '小明!', 2);
    expect(input.value).toBe('小明!');
    p('name', 'value', 'x', Number.NaN);
    expect(input.value).toBe('小明!');
  });

  it('输入法组字期间不改值，组字结束后补上', () => {
    const { input, p, type } = inputSetup();
    type('xiao');
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    p('name', 'value', 'XIAO', 1);
    expect(input.value).toBe('xiao');
    input.dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(input.value).toBe('XIAO');
  });

  it('组字期间又有新输入，记着的值作废', () => {
    const { input, p, type } = inputSetup();
    type('xiao');
    input.dispatchEvent(new Event('compositionstart', { bubbles: true }));
    p('name', 'value', 'XIAO', 1);
    type('小明');
    input.dispatchEvent(new Event('compositionend', { bubbles: true }));
    expect(input.value).toBe('小明');
  });
});

describe('上限', () => {
  it('活着的节点超过上限就停，之后的消息都不处理', () => {
    const { root, m, onStop } = setup();
    m(ins('~', el('div', {}, Array.from({ length: RENDER_MAX_NODES }, () => txt('x')))));
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onStop).toHaveBeenCalledWith('node-limit');
    m(ins('~', el('p', { id: 'late' })));
    expect(root.querySelector('#late')).toBeNull();
  });

  it('占位也算节点：刷被拒的节点一样会撞上限', () => {
    const { m, onStop } = setup();
    m(ins('~', el('div', {}, Array.from({ length: RENDER_MAX_NODES }, () => el('link')))));
    expect(onStop).toHaveBeenCalledWith('node-limit');
  });

  it('删掉的节点不再计数', () => {
    const { root, m, onStop } = setup();
    const half = Math.floor(RENDER_MAX_NODES * 0.75);
    m(ins('~', el('div', {}, Array.from({ length: half }, () => txt('x')))));
    m([1, '~', 0]);
    m(ins('~', el('div', {}, Array.from({ length: half }, () => txt('x')))));
    expect(onStop).not.toHaveBeenCalled();
    expect(root.firstChild!.childNodes).toHaveLength(half);
  });

  it('超长字符串的那一条不处理', () => {
    const { root, m, p } = setup();
    const huge = 'x'.repeat(RENDER_MAX_STRING_LENGTH + 1);
    m(
      ins('~', txt(huge)),
      ins('~', el('div', { title: huge, class: 'ok' }, [], { id: 'box' })),
      ins('~', el('input', {}, [], { id: 'field' })),
      ins('~', txt('short'), END),
    );
    expect(isPlaceholder(root.childNodes[0])).toBe(true);
    expect((root.childNodes[1] as Element).hasAttribute('title')).toBe(false);
    expect((root.childNodes[1] as Element).getAttribute('class')).toBe('ok');
    const textId = `n${autoId}`;
    m([2, textId, huge]);
    expect(root.lastChild!.textContent).toBe('short');
    p('field', 'value', huge, 0);
    expect(root.querySelector('input')!.value).toBe('');
  });

  it('嵌套超过 512 层的部分用占位代替，十万层也不爆栈', () => {
    const { root, renderer, onStop } = setup();
    const nest = (depth: number) => {
      let node: Record<string, unknown> = el('div');
      for (let level = 1; level < depth; level += 1) node = el('div', {}, [node]);
      return node;
    };
    renderer.handle({ t: 'm', r: [ins('~', nest(600))] });
    let depth = 0;
    let cursor: Node | null = root.firstChild;
    while (cursor && cursor.nodeType === 1) {
      depth += 1;
      cursor = cursor.firstChild;
    }
    expect(depth).toBe(512);
    expect(isPlaceholder(cursor ?? undefined)).toBe(true);
    expect(() => renderer.handle({ t: 'm', r: [ins('~', nest(100_000))] })).not.toThrow();
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe('节点移除', () => {
  it('移除后它和所有后代的 id 都失效，id 可以重新用', () => {
    const { root, m, p } = setup();
    m(ins('~', el('div', {}, [el('input', {}, [], { id: 'inner' }), { id: 'label', type: 3, data: '小明' }], { id: 'outer' })));
    m([1, '~', 0]);
    expect(root.childNodes).toHaveLength(0);
    m(ins('outer', el('span')), [2, 'label', '改名'], [3, 'inner', 'class', 'x', 2]);
    p('inner', 'value', 'x');
    m(ins('~', el('p', {}, [{ id: 'label', type: 3, data: '新的' }], { id: 'inner' })));
    expect(root.querySelector('p')!.textContent).toBe('新的');
    m([2, 'label', '再改']);
    expect(root.querySelector('p')!.textContent).toBe('再改');
  });

  it('逐条插出来的深树整棵移除，最深处的 id 也失效', () => {
    const { root, m, onStop } = setup();
    const depth = 2000;
    const records: unknown[] = [ins('~', el('div', {}, [], { id: 'd0' }))];
    for (let level = 1; level < depth; level += 1) records.push(ins(`d${level - 1}`, el('div', {}, [], { id: `d${level}` })));
    m(...records);
    expect(() => m([1, '~', 0])).not.toThrow();
    expect(root.childNodes).toHaveLength(0);
    m(ins(`d${depth - 1}`, el('span')));
    expect(root.querySelector('span')).toBeNull();
    expect(onStop).not.toHaveBeenCalled();
  });
});

describe('正常路径', () => {
  it('小界面能造出来，点击和输入能转告，属性和文本更新生效', () => {
    const { root, head, sent, m, p } = setup();
    m(
      ins('^', el('style', {}, [txt('.card{padding:8px}')])),
      ins('~', el('div', { class: 'card', 'data-role': 'main' }, [
        el('h1', {}, [{ id: 'greet', type: 3, data: '你好，小明' }]),
        el('button', { class: 'btn', 'aria-label': '加一' }, [txt('+1')], { id: 'inc', eventListeners: { click: true } }),
        el('input', { type: 'text', placeholder: '名字' }, [], { id: 'who', eventListeners: { input: true } }),
        el('ul', {}, [el('li', {}, [txt('一')]), el('li', {}, [txt('二')])], { id: 'list' }),
        el('svg', { viewBox: '0 0 10 10', width: '20' }, [
          el('defs', {}, [el('linearGradient', { id: 'g' }, [el('stop', { offset: '0', 'stop-color': '#fff' })])]),
          el('circle', { cx: '5', cy: '5', r: '4', fill: 'url(#g)' }),
          el('path', { d: 'M0 0L10 10', stroke: 'black' }),
        ]),
        el('img', { src: PNG, alt: '头像' }),
      ])),
    );
    expect(head.querySelector('style')!.textContent).toBe('.card{padding:8px}');
    const card = root.querySelector('.card')!;
    expect(card.getAttribute('data-role')).toBe('main');
    expect(root.querySelector('h1')!.textContent).toBe('你好，小明');
    expect(root.querySelectorAll('li')).toHaveLength(2);
    const svg = root.querySelector('svg')!;
    expect(svg.namespaceURI).toBe(SVG_NS);
    expect(svg.getAttribute('viewBox')).toBe('0 0 10 10');
    expect(root.querySelector('circle')!.getAttribute('fill')).toBe('url(#g)');
    expect(root.querySelector('img')!.getAttribute('src')).toBe(PNG);

    root.querySelector('button')!.click();
    const input = root.querySelector('input')!;
    input.value = '小明';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(sent).toEqual([
      expect.objectContaining({ t: 'ev', id: 'inc', type: 'click', seq: 1 }),
      { t: 'ev', id: 'who', type: 'input', detail: { value: '小明', checked: false }, seq: 2 },
    ]);

    m([2, 'greet', '再见，小明'], [3, 'inc', 'class', 'btn active', 2], [3, 'inc', 'aria-label', null, 2], ins('list', el('li', {}, [txt('三')])));
    p('who', 'value', '', 2);
    p('inc', 'disabled', true, 2);
    expect(root.querySelector('h1')!.textContent).toBe('再见，小明');
    expect(root.querySelector('button')!.getAttribute('class')).toBe('btn active');
    expect(root.querySelector('button')!.hasAttribute('aria-label')).toBe(false);
    expect((root.querySelector('button') as HTMLButtonElement).disabled).toBe(true);
    expect(input.value).toBe('');
    expect(root.querySelectorAll('li')).toHaveLength(3);
    expect(audit(root)).toEqual([]);
    expect(audit(head)).toEqual([]);
  });
});
