// 自定义 App 自带的桌面组件：manifest 里的登记、模板里的文字位、App 给的数据。设计见 docs/custom-apps.md「桌面组件」。
//
// 组件就是一份模板组件（utils/launcherWidgetTemplate.ts），校验和显示都走那一套：只经 TemplateWidgetFrame 显示，
// 不开脚本、不联网。多出来的只有文字位：模板里写 `{{app.名字}}`，App 用 sully.widget.set 给它填字。
// App 给的字是不可信输入，只能当纯文字进模板，所以文字位只许写在文字里（不在标签、属性、注释里），
// 填进去时再把会和前后文拼出标签或占位符的字符写成字符引用。
// 这个文件也会被审核 Worker 经 manifest.ts 引入，只能用两边都有的东西。
import { parseWidgetSize, type LauncherWidgetKind, type WidgetSize } from '../launcherWidgetKinds';
import { validateCustomWidget } from '../launcherWidgetTemplate';
import type { LauncherCustomWidget } from '../../types';
import { WIDGETS_MAX, WIDGET_SLOTS_MAX, WIDGET_TEMPLATE_MAX_BYTES, WIDGET_TEXT_MAX_LENGTH } from './limits';
import { HostApiError } from './protocol';
import type { CustomAppWidget, InstalledCustomApp } from './types';

/** 文字位的名字。 */
const SLOT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
/** 模板里任意一个 `{{…}}`。 */
const ANY_PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
/** 文字位：`{{app.名字}}`，两侧允许空白。`app.` 这个前缀留给 App 的组件，模板组件的词表里没有它。 */
const SLOT_PLACEHOLDER = /\{\{\s*app\.([a-z][a-z0-9_]*)\s*\}\}/g;
// 这些元素里的内容按另一套规则解析（或要看所在的是 HTML 还是 SVG），下面的扫描对不上，
// 文字位在里面会说不清是不是文字，所以 App 的组件里不收。script、style、iframe 本来就被模板校验拒掉。
export const CUSTOM_APP_WIDGET_EXTRA_BANNED_TAGS = ['title', 'textarea', 'xmp', 'noembed', 'noframes', 'noscript', 'plaintext'] as const;
const RAW_TEXT_TAGS: ReadonlySet<string> = new Set(CUSTOM_APP_WIDGET_EXTRA_BANNED_TAGS);

const charCount = (text: string) => [...text].length;
const utf8Bytes = (text: string) => new TextEncoder().encode(text).length;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isAlpha = (char: string | undefined) => !!char && /[A-Za-z]/.test(char);
const isSpace = (char: string | undefined) => char === ' ' || char === '\t' || char === '\n' || char === '\f' || char === '\r';

/**
 * 从 start 处的 `<` 起，标签、注释这类不是文字的一段在哪结束（不含）；这个 `<` 只是普通文字时返回 start。
 * 照 HTML 解析规则里标签和注释的部分写：属性值用引号括起来时里面的 `>` 不结束标签，`<` 后面不是字母、`/`、`!`、`?` 就是普通文字。
 * 没闭合的算到末尾。
 */
function markupEnd(html: string, start: number): number {
  const n = html.length;
  const untilGt = (from: number) => {
    const gt = html.indexOf('>', from);
    return gt < 0 ? n : gt + 1;
  };
  if (html.startsWith('<!--', start)) {
    const body = start + 4;
    if (html[body] === '>') return body + 1;
    if (html.startsWith('->', body)) return body + 2;
    const ends = [html.indexOf('-->', body), html.indexOf('--!>', body)].map((at, i) => (at < 0 ? Infinity : at + 3 + i));
    const end = Math.min(...ends);
    return end === Infinity ? n : end;
  }
  const next = html[start + 1];
  // 别的 <! 和 <? 都是到第一个 > 为止的伪注释
  if (next === '!' || next === '?') return untilGt(start + 2);
  let at = start + 1;
  if (next === '/') {
    at++;
    if (html[at] === '>') return at + 1;
    if (!isAlpha(html[at])) return untilGt(at);
  } else if (!isAlpha(next)) {
    return start;
  }
  while (at < n && !isSpace(html[at]) && html[at] !== '/' && html[at] !== '>') at++;
  while (at < n) {
    while (at < n && (isSpace(html[at]) || html[at] === '/')) at++;
    if (at >= n) return n;
    if (html[at] === '>') return at + 1;
    // 属性名：第一个字可以是 =
    at++;
    while (at < n && !isSpace(html[at]) && html[at] !== '/' && html[at] !== '>' && html[at] !== '=') at++;
    while (at < n && isSpace(html[at])) at++;
    if (html[at] !== '=') continue;
    at++;
    while (at < n && isSpace(html[at])) at++;
    const quote = html[at];
    if (quote === '"' || quote === "'") {
      const closing = html.indexOf(quote, at + 1);
      if (closing < 0) return n;
      at = closing + 1;
    } else {
      while (at < n && !isSpace(html[at]) && html[at] !== '>') at++;
    }
  }
  return n;
}

/** html 里每一段标签、注释的 [起, 止)。 */
function markupRanges(html: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  let at = html.indexOf('<');
  while (at >= 0) {
    const end = markupEnd(html, at);
    if (end > at) ranges.push([at, end]);
    at = html.indexOf('<', Math.max(end, at + 1));
  }
  return ranges;
}

/** 模板里不合 App 组件规矩的文字位或标签；没问题返回 null。slots 是登记过的文字位名字。 */
function checkSlots(html: string, slots: ReadonlySet<string>): string | null {
  const ranges = markupRanges(html);
  for (const [start] of ranges) {
    if (html.startsWith('<![CDATA[', start)) return 'html 中不能包含 <![CDATA[。';
    const name = /^<([A-Za-z][^\s/>]*)/.exec(html.slice(start, start + 32))?.[1]?.toLowerCase();
    if (name && RAW_TEXT_TAGS.has(name)) return `html 中不能包含 <${name}> 标签。`;
  }
  for (const match of html.matchAll(ANY_PLACEHOLDER)) {
    const slot = /^\s*app\.([a-z][a-z0-9_]*)\s*$/.exec(match[1])?.[1];
    if (!slot) return `html 中的 ${match[0].slice(0, 40)} 不可用。App 的组件仅支持 {{app.名字}} 形式的文字位，名字需在 slots 中登记。`;
    if (!slots.has(slot)) return `html 中的 {{app.${slot}}} 未在 slots 中登记。`;
    const from = match.index!;
    const to = from + match[0].length;
    if (ranges.some(([start, end]) => start < to && from < end)) {
      return `html 中的 {{app.${slot}}} 仅可写在文字中，不能放入标签、属性或注释。`;
    }
    // 文字位可以是空的：前面紧挨着的 < 或 &（中间隔着的文字位不算数）会和后面的模板文字连成标签或字符引用，扫描时看到的是文字，填完就不是了
    if (/(?:<[/!?]?|&[#A-Za-z0-9]*)$/.test(html.slice(0, from).replace(SLOT_PLACEHOLDER, ''))) {
      return `html 中的 {{app.${slot}}} 前面不能紧接 < 或 &，请在中间加入空格或更换写法。`;
    }
  }
  return null;
}

function readSlots(value: unknown): Record<string, string> | string {
  if (value === undefined) return {};
  if (!isRecord(value)) return 'slots 应为 { "名字": "默认文字" } 形式的对象。';
  const entries = Object.entries(value);
  if (entries.length > WIDGET_SLOTS_MAX) return `slots 最多 ${WIDGET_SLOTS_MAX} 个。`;
  for (const [name, text] of entries) {
    if (!SLOT_NAME_PATTERN.test(name)) return `slots 的名字「${name.slice(0, 20)}」须以小写字母开头，其后仅可使用小写字母、数字和 _，最多 32 个字符。`;
    if (typeof text !== 'string' || charCount(text) > WIDGET_TEXT_MAX_LENGTH) return `slots 中「${name}」的默认文字应为不超过 ${WIDGET_TEXT_MAX_LENGTH} 字的文字。`;
  }
  return Object.fromEntries(entries) as Record<string, string>;
}

function checkWidget(raw: unknown): CustomAppWidget | string {
  if (!isRecord(raw)) return '应写成 { id, name, sizes, html, css, slots } 的形式。';
  const { id, name, sizes, html, css } = raw;
  const slots = readSlots(raw.slots);
  if (typeof slots === 'string') return slots;
  if (typeof html === 'string' && typeof css === 'string' && utf8Bytes(html) + utf8Bytes(css) > WIDGET_TEMPLATE_MAX_BYTES) {
    return `html 和 css 合计最多 ${WIDGET_TEMPLATE_MAX_BYTES / 1024} KB。`;
  }
  let checkedHtml = html;
  if (typeof html === 'string') {
    const slotError = checkSlots(html, new Set(Object.keys(slots)));
    if (slotError) return slotError;
    // 文字位都在文字里，换成一个普通的字再交给模板组件的校验
    checkedHtml = html.replace(SLOT_PLACEHOLDER, '0');
    // 再按文字位全是空的查一遍：模板组件的校验看的是拼好的文字（禁用的标签名、地址属性、javascript:），空的文字位两边会挨在一起
    const emptied = html.replace(SLOT_PLACEHOLDER, '');
    if (emptied.trim()) {
      const result = validateCustomWidget({ id, name, sizes, html: emptied, css });
      if (!result.ok) return result.error;
    }
  }
  const result = validateCustomWidget({ id, name, sizes, html: checkedHtml, css });
  if (!result.ok) return result.error;
  return {
    id: result.widget.id,
    name: result.widget.name,
    sizes: result.widget.sizes,
    html: html as string,
    css: css as string,
    // 没有文字位时不带这个字段
    ...(Object.keys(slots).length ? { slots } : {}),
  };
}

export type CustomAppWidgetsCheck = { ok: true; widgets: CustomAppWidget[] } | { ok: false; error: string };

/** manifest 的 widgets 字段。没写是空列表；有一个不合格就整份不合格，报错写明是第几个、哪个 id。 */
export function checkCustomAppWidgets(value: unknown): CustomAppWidgetsCheck {
  if (value === undefined) return { ok: true, widgets: [] };
  if (!Array.isArray(value)) return { ok: false, error: '桌面组件（widgets）应为列表' };
  if (value.length > WIDGETS_MAX) return { ok: false, error: `桌面组件（widgets）最多登记 ${WIDGETS_MAX} 个` };
  const widgets: CustomAppWidget[] = [];
  for (const [index, raw] of value.entries()) {
    const id = isRecord(raw) && typeof raw.id === 'string' && /^[a-z0-9_-]{1,32}$/.test(raw.id) ? raw.id : '';
    const at = `第 ${index + 1} 个桌面组件${id ? `（${id}）` : ''}`;
    const result = checkWidget(raw);
    if (typeof result === 'string') return { ok: false, error: `${at}：${result}` };
    if (widgets.some((widget) => widget.id === result.id)) return { ok: false, error: `桌面组件 id「${result.id}」重复` };
    widgets.push(result);
  }
  return { ok: true, widgets };
}

// ---- 数据 ----

/**
 * 组件数据存在这个 App 自己的 custom_app_data 里，一个组件一行，键是这个前缀加组件 id。
 * 开头是 NUL 字符，App 的 sully.storage 不收这个前缀的键（storage.ts），keys() 也不列出来。
 * 和 App 的数据一起进配额、随备份走、清空和卸载时一起删。
 */
const WIDGET_DATA_PREFIX = '\u0000widget:';
export const customAppWidgetDataKey = (widgetId: string): string => `${WIDGET_DATA_PREFIX}${widgetId}`;
export const isCustomAppWidgetDataKey = (key: string): boolean => key.startsWith(WIDGET_DATA_PREFIX);

/** sully.widget.set 的值：只留登记过的文字位，其余丢掉。值不是字符串报 invalid_argument，超长报 value_too_large。 */
export function cleanCustomAppWidgetValues(widget: CustomAppWidget, input: unknown): Record<string, string> {
  if (!isRecord(input)) throw new HostApiError('invalid_argument');
  const slots = widget.slots ?? {};
  const values: Record<string, string> = {};
  for (const [name, text] of Object.entries(input)) {
    if (!Object.prototype.hasOwnProperty.call(slots, name)) continue;
    if (typeof text !== 'string') throw new HostApiError('invalid_argument');
    if (charCount(text) > WIDGET_TEXT_MAX_LENGTH) throw new HostApiError('value_too_large');
    values[name] = text;
  }
  return values;
}

/** 组件现在显示的文字：存着的值（只认现在还登记着的文字位），没给过的用默认文字。stored 来自存储，按不可信的形状读。 */
export function customAppWidgetText(widget: CustomAppWidget, stored: unknown): Record<string, string> {
  const saved = isRecord(stored) ? stored : {};
  return Object.fromEntries(Object.entries(widget.slots ?? {}).map(([name, fallback]) => {
    const value = saved[name];
    return [name, typeof value === 'string' && charCount(value) <= WIDGET_TEXT_MAX_LENGTH ? value : fallback];
  }));
}

/**
 * 一段文字放进文字位：最前面放一个空注释，再放文字；文字的开头那个字和 & < > " ' ` { } 一律写成数字字符引用。
 * 注释把文字位和前面的模板文字隔开：前面是 < 或 & 时，后面跟的是注释的 <，拼不出标签和字符引用，值是空串也一样
 * （不靠校验，校验另外拒掉这种写法）。注释不是文字，元素里只有它时 :empty 照样成立。
 * 文字里没有 < 和 &，也就不会和后面的模板文字连上；花括号写成引用，不会被当成占位符再替换一次。
 */
const SLOT_SEPARATOR = '<!---->';
const encodeSlotText = (text: string): string =>
  SLOT_SEPARATOR + Array.from(text).map((char, index) => (index === 0 || /[&<>"'`{}]/.test(char) ? `&#${char.codePointAt(0)};` : char)).join('');

/** 把文字填进模板，得到一份可以交给 TemplateWidgetFrame 的模板组件（不带 open，词表占位符一个都没有）。只在校验过的组件上用。 */
export function fillCustomAppWidget(widget: CustomAppWidget, text: Readonly<Record<string, string>>): LauncherCustomWidget {
  const html = widget.html.replace(SLOT_PLACEHOLDER, (_whole, name: string) =>
    encodeSlotText(Object.prototype.hasOwnProperty.call(text, name) ? text[name] : ''));
  return { id: widget.id, name: widget.name, sizes: widget.sizes, html, css: widget.css };
}

// ---- 桌面上的种类 ----

/** 组件种类是 `capp:<App 标识>:<组件 id>`，条目 id 是 `widget:` 加种类加 `#后缀`。App 标识里没有冒号，组件 id 里也没有。 */
const KIND_PREFIX = 'capp:';
export const customAppWidgetKind = (appId: string, widgetId: string): string => `${KIND_PREFIX}${appId}:${widgetId}`;
export const isCustomAppWidgetKind = (kind: string): boolean => kind.startsWith(KIND_PREFIX);

export function parseCustomAppWidgetKind(kind: string): { appId: string; widgetId: string } | null {
  if (!isCustomAppWidgetKind(kind)) return null;
  const rest = kind.slice(KIND_PREFIX.length);
  const colon = rest.lastIndexOf(':');
  return colon > 0 && colon < rest.length - 1 ? { appId: rest.slice(0, colon), widgetId: rest.slice(colon + 1) } : null;
}

/**
 * 已装的 App 登记的组件，并进桌面的种类表（launcherWidgetKinds 的第二个参数）。
 * 组件库按 App 分区，分区的键是 `capp:<App 标识>`，和桌面图标的条目 id 同一个写法。
 * openable 是调用方按 canOpenCustomApp 算的：打不开的（停用、这台设备上不能用）照样进表，已经在桌面上的实例认得出来、
 * 原位画占位（components/launcher/widgets/CustomAppWidget.tsx），只是不进组件库，不能再加。
 */
export function customAppWidgetKinds(apps: ReadonlyArray<Pick<InstalledCustomApp, 'id' | 'source'> & { widgets: readonly CustomAppWidget[]; openable?: boolean }>): Record<string, LauncherWidgetKind> {
  const kinds: Record<string, LauncherWidgetKind> = {};
  for (const app of apps) {
    for (const widget of app.widgets) {
      const sizes = widget.sizes.map(parseWidgetSize).filter((size): size is WidgetSize => !!size);
      if (!sizes.length) continue;
      const kind = customAppWidgetKind(app.id, widget.id);
      kinds[kind] = {
        kind, name: widget.name, app: `${KIND_PREFIX}${app.id}`, sizes,
        description: app.source === 'reviewed' ? '自定义 App' : '自定义 App · 未经审核',
        ...(app.openable === false ? { inGallery: false } : {}),
      };
    }
  }
  return kinds;
}

/**
 * 组件条目 id（`widget:capp:<App 标识>:<组件 id>#<后缀>`）有没有主人：这个 App 装在本机，并且还登记着这个组件。
 * 停用和这台设备上打不开的也算有主人（桌面上画占位）。套用预设、恢复备份后用它清掉没主人的。
 */
export function customAppWidgetKeeper(apps: ReadonlyArray<{ id: string; widgets?: readonly Pick<CustomAppWidget, 'id'>[] }>): (entryId: string) => boolean {
  const registered = new Set(apps.flatMap((app) => (app.widgets ?? []).map((widget) => customAppWidgetKind(app.id, widget.id))));
  return (entryId) => {
    const hash = entryId.indexOf('#');
    return entryId.startsWith('widget:') && registered.has(entryId.slice('widget:'.length, hash < 0 ? undefined : hash));
  };
}
