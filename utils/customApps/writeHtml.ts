// 自定义 App 写进私聊的 HTML 卡片，入库前由宿主消毒。设计见 docs/custom-apps.md「写入」的「内容的处理」。
//
// 聊天里的卡片框不跑脚本，但不限制联网：图片、样式里的地址、字体、音视频、嵌套页面都会真的发请求，卡片每显示一次就发一次。
// 所以标签和属性按渲染器（renderer.ts）同一套名单留，会联网的位置只留两种地址：data: 内嵌的位图，和 imageUrls 里逐字登记的。
// 这道闸漏掉的，渲染时还有一道内容策略兜底（utils/htmlCardDocument.ts）。
//
// 用 DOMParser 解析：出来的文档没有浏览上下文，不执行脚本、不加载任何资源。消毒在解析出来的树上做，最后整体序列化；
// 确认框里给用户看的、写入记录里存的、写进私聊的都是这份序列化结果。
import { GLOBAL_ATTRS, HTML_TAGS, INPUT_TYPES, SAFE_IMAGE_SRC, TAG_ATTRS } from './renderer';
import { stripInvisibleChars } from './writeTargets';

const words = (list: string): ReadonlySet<string> => new Set(list.split(' '));

/**
 * 名单外、连内容一起丢的元素：内容是原始文本或嵌入的文档（script、iframe 这类）、媒体的备用内容，或者是另一套命名空间。
 * 其余名单外的元素（form、picture、aside、font……）只拆掉外壳，里面消毒过的文字和子元素留着，免得一个不认识的包装标签吞掉整张卡片。
 * shortcut: SVG 和 MathML 第一版整棵不收；以后要开，得照 renderer.ts 的 SVG_TAGS / SVG_ATTRS 逐个标签、逐个属性过名单，并把属性值里的 url( 也过一遍。
 */
const DROP_WITH_CONTENT = words('script template svg math iframe frame frameset object embed noembed noframes xmp plaintext title audio video');

/** data-* 和 aria-*，和渲染器同一条规则。 */
const DATA_OR_ARIA_ATTR = /^(data|aria)-[a-z0-9-]+$/;

/**
 * 样式里允许出现的函数。名单外的一律当作可能加载资源（image-set()、image()、src()、cross-fade()、element()……），整段样式不收。
 * attr() 不在名单里：新版浏览器的 attr() 能带类型，不去赌它的地址限制。
 */
const CSS_FUNCTIONS = words(
  'rgb rgba hsl hsla hwb lab lch oklab oklch color color-mix light-dark '
  + 'linear-gradient radial-gradient conic-gradient repeating-linear-gradient repeating-radial-gradient repeating-conic-gradient '
  + 'calc min max clamp var env minmax repeat fit-content counter counters rect '
  + 'translate translatex translatey translatez translate3d rotate rotatex rotatey rotatez rotate3d '
  + 'scale scalex scaley scalez scale3d skew skewx skewy matrix matrix3d perspective '
  + 'cubic-bezier steps linear blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia '
  + 'circle ellipse inset polygon '
  // 选择器里的伪类
  + 'not is where has nth-child nth-last-child nth-of-type nth-last-of-type lang dir',
);

/** 允许的 @ 规则。@import、@font-face、@namespace 等会带地址的都不在里面。 */
const CSS_AT_RULES = words('media supports keyframes -webkit-keyframes container layer');

const CSS_WHITESPACE = /[ \t\n\r\f]/;
/** CSS 的标识符：字母、下划线、非 ASCII 字符开头，或者一个减号接着这些，或者两个减号。 */
const CSS_IDENT = /(?:--|-?[A-Za-z_\u{80}-\u{10FFFF}])[\w\u{80}-\u{10FFFF}-]*/uy;

const readIdent = (css: string, at: number): string => {
  CSS_IDENT.lastIndex = at;
  return CSS_IDENT.exec(css)?.[0] ?? '';
};

const isCssNewline = (char: string | undefined) => char === '\n' || char === '\r' || char === '\f';

/**
 * 从引号开始读一个 CSS 字符串，返回闭合引号后面的位置。字符串内部的转义（\"、\\、\201C 加可选的一个空白）跳过、原样留着：
 * 字符串对解析器是不透明的一整块，里面的转义拼不出函数名、url( 或 @ 规则。
 * 没转义的换行（坏字符串）、反斜杠接换行（续行）、到段尾没闭合，返回 null：这几处浏览器按解析恢复规则处理，
 * 最容易和这里的扫描对不上，整段不收。
 */
function skipString(css: string, start: number): number | null {
  const quote = css[start];
  for (let at = start + 1; at < css.length; at++) {
    const char = css[at];
    if (char === quote) return at + 1;
    if (isCssNewline(char)) return null;
    if (char === '\\') {
      // 转义吃掉下一个字符；十六进制转义剩下的位数和其后的空白本来就是普通字符，照常往后走
      if (at + 1 >= css.length || isCssNewline(css[at + 1])) return null;
      at++;
    }
  }
  return null;
}

/** url( 后面的参数：只认「一个字符串」或「一段不带引号的地址」，前后可以有空白，然后必须是 )。别的写法（注释、修饰符、坏地址）一律不认。 */
function readUrl(css: string, start: number): { url: string; end: number } | null {
  let at = start;
  while (CSS_WHITESPACE.test(css[at] ?? '')) at++;
  let url: string;
  if (css[at] === '"' || css[at] === "'") {
    const end = skipString(css, at);
    if (end === null) return null;
    url = css.slice(at + 1, end - 1);
    at = end;
  } else {
    const begin = at;
    while (at < css.length && !/[\s"'()]/.test(css[at])) at++;
    url = css.slice(begin, at);
  }
  // 地址要和登记的逐字相等，转义写法（带不带引号都一样）不认
  if (url.includes('\\')) return null;
  while (CSS_WHITESPACE.test(css[at] ?? '')) at++;
  return css[at] === ')' ? { url, end: at + 1 } : null;
}

/** 去掉 CSS 注释，字符串里的不动。有坏字符串时返回 null。 */
function stripCssComments(css: string): string | null {
  let out = '';
  let at = 0;
  while (at < css.length) {
    if (css.startsWith('/*', at)) {
      const end = css.indexOf('*/', at + 2);
      at = end < 0 ? css.length : end + 2;
    } else if (css[at] === '"' || css[at] === "'") {
      const end = skipString(css, at);
      if (end === null) return null;
      out += css.slice(at, end);
      at = end;
    } else {
      out += css[at++];
    }
  }
  return out;
}

/**
 * 检查一段样式（style 属性或 <style> 的内容）。有不允许的东西返回 null，整段不收；
 * 否则返回去掉注释后的样式（写进结果的就是它）和里面用到的登记地址。
 *
 * 按浏览器切词的方式扫：跳过字符串，认出每个函数名和 @ 规则，检查的就是将来写进去、浏览器会解析的那一份。
 * 不解码、不改写转义：字符串原样放行，字符串之外出现转义就整段不收。
 * 没有用 CSSOM：浏览器对 var() 和自定义属性保留原文，转义写法（u\72l(）在序列化结果里照样在，反而要再解一遍。
 */
function checkCss(raw: string, allowUrl: (url: string) => boolean): { css: string; urls: string[] } | null {
  // 注释反复去到没有为止：去掉一个注释可能把两边拼成新的注释开头。结果里没有注释，就没法用注释把 url( 拆开或藏起来。
  let css = raw;
  for (let previous = ''; previous !== css;) {
    previous = css;
    const stripped = stripCssComments(css);
    if (stripped === null) return null;
    css = stripped;
  }
  // 剥掉看不见的字符或注释后可能拼出 </style>，原样序列化出去会提前结束这段样式，后面的文字被当成标签
  if (/<\/style/i.test(css)) return null;
  const urls: string[] = [];
  let at = 0;
  while (at < css.length) {
    const char = css[at];
    // 字符串之外的反斜杠是转义（u\72l( 就是 url(、@\69mport 就是 @import）。整段不收，下面才能按字面认名字。
    if (char === '\\') return null;
    if (char === '"' || char === "'") {
      // 上面去注释时已经确认过每个字符串都是好的
      at = skipString(css, at)!;
      continue;
    }
    if (char === '@') {
      const name = readIdent(css, at + 1);
      if (name && !CSS_AT_RULES.has(name.toLowerCase())) return null;
      at += 1 + name.length;
      continue;
    }
    const name = readIdent(css, at);
    if (!name) {
      at++;
      continue;
    }
    at += name.length;
    if (css[at] !== '(') continue;
    const fn = name.toLowerCase();
    if (fn !== 'url') {
      if (!CSS_FUNCTIONS.has(fn)) return null;
      at++;
      continue;
    }
    const arg = readUrl(css, at + 1);
    if (!arg || !allowUrl(arg.url)) return null;
    if (!arg.url.startsWith('data:')) urls.push(arg.url);
    at = arg.end;
  }
  return { css, urls };
}

/** 取文字时前后各换一行的块级元素。 */
const BLOCK_TAGS = words(
  'address article aside blockquote caption details dd dialog div dl dt fieldset figcaption figure footer form '
  + 'h1 h2 h3 h4 h5 h6 header hgroup hr legend li main nav ol p pre section summary table tbody tfoot thead tr ul',
);

/**
 * 消毒后的卡片发给模型的文字：块级元素之间换行，连续空白折叠成一个，首尾去空。
 * 隐藏的元素（hidden、display:none）里的字照样取：这份文字摆在确认框里，就是要让界面上看不见的字现形。
 * 不用 htmlPrompt.ts 的 htmlToText：那个按正则认几种结束标签，所有卡片都在用，行内元素后面接块级元素时两段会粘在一起。
 */
function cardText(root: Element): string {
  let out = '';
  const walk = (parent: Node) => {
    for (const node of Array.from(parent.childNodes)) {
      if (node.nodeType === 3) {
        out += (node as Text).data.replace(/\s+/g, ' ');
        continue;
      }
      if (node.nodeType !== 1) continue;
      const tag = (node as Element).localName;
      if (tag === 'style') continue;
      if (tag === 'br') {
        out += '\n';
        continue;
      }
      const block = BLOCK_TAGS.has(tag);
      // 表格的单元格之间隔一个空格，免得两格的字连成一个词
      out += block ? '\n' : tag === 'td' || tag === 'th' ? ' ' : '';
      walk(node);
      if (block) out += '\n';
    }
  };
  walk(root);
  return out.replace(/ *\n[\n ]*/g, '\n').replace(/ {2,}/g, ' ').trim();
}

export interface SanitizedAppHtml {
  html: string;
  /** 发给模型的文字摘要，从消毒后的同一棵树取。确认框显示的、存进消息的都是它。 */
  text: string;
  /** 去掉了几处：元素、属性、整段样式各算一处。确认框据此提示。 */
  removed: number;
  /** 卡片里实际用到的登记地址，按首次出现的先后排。 */
  imageUrls: string[];
}

/**
 * 消毒 App 给的 HTML。imageUrls 是包里登记的外部图片地址，和卡片里的地址逐字比对：
 * 多一个查询参数、大小写不同、前后多空格都不算。
 */
export function sanitizeAppHtml(html: string, imageUrls: readonly string[]): SanitizedAppHtml {
  const registered = new Set(imageUrls);
  // data: 只收位图，和渲染器 img 的规则同一条；blob: 指向本机页面里的对象，卡片里用不上
  const allowUrl = (url: string) => (url.startsWith('data:') && SAFE_IMAGE_SRC.test(url)) || registered.has(url);
  const used = new Set<string>();
  let removed = 0;

  // 前面补一个 <body>：和聊天里卡片的解析位置一致（卡片原文是拼在 <body> 里的），开头的 <style> 也不会被挪进 <head>
  const doc = new DOMParser().parseFromString(`<!DOCTYPE html><body>${html}`, 'text/html');
  // App 写的 <html>、<body> 标签上的属性会并到这两个元素上，不进结果，记一笔
  removed += doc.documentElement.attributes.length + doc.body.attributes.length;

  const clean = (parent: Node) => {
    for (const node of Array.from(parent.childNodes)) {
      // 用数字判断节点种类：测试里 DOMParser 可能来自 jsdom，全局没有 Node
      if (node.nodeType === 3) {
        const text = stripInvisibleChars((node as Text).data);
        if (text) (node as Text).data = text;
        else node.remove();
        continue;
      }
      // 注释等其它节点不显示，直接丢，不算一处
      if (node.nodeType !== 1) {
        node.remove();
        continue;
      }
      const element = node as Element;
      const tag = element.localName;
      if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml' || DROP_WITH_CONTENT.has(tag)) {
        element.remove();
        removed++;
      } else if (!HTML_TAGS.has(tag)) {
        clean(element);
        element.replaceWith(...Array.from(element.childNodes));
        removed++;
      } else if (!keepElement(element, tag)) {
        element.remove();
        removed++;
      } else if (tag !== 'style') {
        clean(element);
      }
    }
  };

  /** 名单里的元素：过属性；整个元素不能留时返回 false。 */
  const keepElement = (element: Element, tag: string): boolean => {
    if (tag === 'input' && element.hasAttribute('type') && !INPUT_TYPES.has(element.getAttribute('type')!)) return false;
    if (tag === 'img') {
      const src = stripInvisibleChars(element.getAttribute('src') ?? '');
      if (!allowUrl(src)) return false;
      if (registered.has(src)) used.add(src);
    }
    if (tag === 'style') {
      const checked = checkCss(stripInvisibleChars(element.textContent ?? ''), allowUrl);
      if (!checked) return false;
      checked.urls.forEach((url) => used.add(url));
      element.textContent = checked.css;
    }
    const allowed = TAG_ATTRS.get(tag);
    for (const { name } of Array.from(element.attributes)) {
      if (!GLOBAL_ATTRS.has(name) && !allowed?.has(name) && !DATA_OR_ARIA_ATTR.test(name)) {
        element.removeAttribute(name);
        removed++;
        continue;
      }
      let value = stripInvisibleChars(element.getAttribute(name)!);
      if (name === 'style') {
        const checked = checkCss(value, allowUrl);
        if (!checked) {
          element.removeAttribute(name);
          removed++;
          continue;
        }
        checked.urls.forEach((url) => used.add(url));
        value = checked.css;
      }
      element.setAttribute(name, value);
    }
    return true;
  };

  clean(doc.body);
  return { html: doc.body.innerHTML, text: cardText(doc.body), removed, imageUrls: [...used] };
}
