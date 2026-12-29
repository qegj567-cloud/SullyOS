/**
 * 桌面「模板组件」的校验与渲染：用户自带一段 HTML + 一段 CSS，用 `{{占位符}}` 取数据，不允许任何脚本。
 *
 * 模板来源不可信（AI 生成，或随外观预设 / 美化包原样带进来），安全分两层：
 *
 * 1. 隔离（真正的闸）：模板只渲染在 `components/launcher/TemplateWidgetFrame.tsx` 的 iframe 里。
 *    iframe 不给 allow-scripts，脚本、事件属性、javascript: 链接都不执行；文档第一项是 CSP，禁止一切联网；
 *    iframe 带 inert，不可交互；真实桌面上带数据的文档经 blob: 地址加载，不进主页面的属性。
 *    这一层不依赖下面的校验，校验漏掉什么都由它兜底。
 * 2. 校验（本文件的 validateCustomWidget）：安装时跑一次，让作者尽早拿到能照着改的报错，
 *    并把明显有害的内容挡在存储之外。它是尽力而为的文本检查，不是安全的依据。
 *
 * 渲染（renderWidgetTemplate）不重复校验，只负责拼出整份文档、替换占位符，任何输入都不抛错。
 */
import type { LauncherCustomWidget } from '../types';
import { maskLiterals, unescapeCss } from './cssLiterals';
import { formatWidgetSize, parseWidgetSize, type WidgetSize } from './launcherWidgetKinds';

/** 占位符词表，唯一出处：制作提示词、文档和预览示例值都从这里取。 */
export const WIDGET_TEMPLATE_FIELDS: ReadonlyArray<{ key: string; label: string; sample: string }> = [
    { key: 'time.hhmm', label: '现在的时间，时:分', sample: '21:30' },
    { key: 'date.month', label: '今天是几月（数字）', sample: '11' },
    { key: 'date.day', label: '今天是几号（数字）', sample: '30' },
    { key: 'date.weekday', label: '今天星期几', sample: '周日' },
    { key: 'user.name', label: '用户的名字', sample: '小明' },
    { key: 'char.name', label: '组件指定的角色的名字', sample: 'Noir' },
    { key: 'char.avatar', label: '角色头像的图片地址，只能写在 src 属性或 url() 里', sample: '' },
    { key: 'chat.lastMessage', label: '和这个角色的最近一条消息', sample: '今天也辛苦啦，早点休息。' },
    { key: 'chat.lastTime', label: '最近一条消息的时间', sample: '21:18' },
    { key: 'chat.unread', label: '这个角色的未读消息条数', sample: '2' },
    { key: 'schedule.time', label: '角色当前日程的开始时间', sample: '21:00' },
    { key: 'schedule.activity', label: '角色当前在做的事', sample: '整理今天拍的照片' },
    { key: 'schedule.emoji', label: '当前日程的表情符号', sample: '📷' },
    { key: 'schedule.location', label: '当前日程的地点', sample: '书房' },
    { key: 'schedule.nextTime', label: '下一项日程的开始时间', sample: '23:00' },
    { key: 'schedule.nextActivity', label: '下一项日程要做的事', sample: '睡前读几页书' },
    { key: 'mood.label', label: '角色此刻的心情', sample: '有点困' },
    { key: 'mood.emoji', label: '心情对应的表情符号', sample: '😪' },
    { key: 'bank.currency', label: '记账用的货币符号', sample: '¥' },
    { key: 'bank.expense', label: '本月支出', sample: '1,280.00' },
    { key: 'bank.income', label: '本月收入', sample: '5,000.00' },
    { key: 'bank.balance', label: '本月结余（收入减支出）', sample: '3,720.00' },
    { key: 'anniversary.title', label: '纪念日的名称', sample: '在一起' },
    { key: 'anniversary.days', label: '距离纪念日还有几天，或已经过了几天', sample: '128' },
    { key: 'anniversary.date', label: '纪念日的日期；每年重复时为下一次日期，累计天数时为开始日', sample: '2026-07-25' },
    { key: 'anniversary.state', label: '纪念日状态：future 还没到 / today 就是今天 / past 已过去 / elapsed 正在累计 / 空表示没有纪念日', sample: 'past' },
];

const FIELD_KEYS: ReadonlySet<string> = new Set(WIDGET_TEMPLATE_FIELDS.map(field => field.key));
/** 值是图片地址的占位符，只有它们能放在 src / href / url() 这类地址位置。 */
const URL_FIELD_KEYS: ReadonlySet<string> = new Set(['char.avatar']);

/** 宽松匹配任意 `{{...}}`，用来找出词表外的占位符。 */
const ANY_PLACEHOLDER = /\{\{([^{}]*)\}\}/g;
/** 渲染时认的占位符：`{{ key }}`，两侧允许空白。 */
const RENDER_PLACEHOLDER = /\{\{\s*([A-Za-z]+\.[A-Za-z]+)\s*\}\}/g;

const MAX_HTML_LENGTH = 20000;
const MAX_CSS_LENGTH = 50000;
const MAX_NAME_LENGTH = 30;
const MAX_SIZES = 6;
const MAX_OPEN_LENGTH = 64;
// 模板 id 会拼进条目 id `widget:custom:<id>#<后缀>`，`#` 和 `:` 在那里有结构含义
const ID_PATTERN = /^[a-z0-9_-]{1,32}$/;

/** 模板 html 里用到的占位符前缀（char、chat、bank…）。取数那边据此跳过用不到的数据。 */
export function widgetTemplateNeeds(widget: Pick<LauncherCustomWidget, 'html'>): Set<string> {
    const needs = new Set<string>();
    const html = typeof widget?.html === 'string' ? widget.html : '';
    for (const match of html.matchAll(RENDER_PLACEHOLDER)) {
        if (FIELD_KEYS.has(match[1])) needs.add(match[1].split('.')[0]);
    }
    return needs;
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

/**
 * html 里不允许的标签，写法照 HTML / SVG 里的大小写，比对时一律转小写。制作提示词也从这里生成。
 * 样式统一写在 css 字段，所以 style 也在内。
 */
export const WIDGET_TEMPLATE_BANNED_TAGS: readonly string[] = [
    'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal',
    'link', 'meta', 'base', 'form', 'style', 'foreignObject',
    // SVG 动画元素：能在运行时把 href 这类地址属性改写成校验时看不到的值（比如带着占位符换进去的消息跳到外站）
    'set', 'animate', 'animateMotion', 'animateTransform', 'discard', 'mpath',
];
const BANNED_TAGS = WIDGET_TEMPLATE_BANNED_TAGS.map(tag => tag.toLowerCase());
const SVG_ANIMATION_TAGS: ReadonlySet<string> = new Set(['set', 'animate', 'animatemotion', 'animatetransform', 'discard', 'mpath']);

/** 会让人以为能用来藏协议名的几个命名实体；数字实体另外统一解码。 */
const NAMED_ENTITIES = new Map<string, string>([
    ['colon', ':'], ['tab', '\t'], ['newline', '\n'], ['lpar', '('], ['rpar', ')'], ['sol', '/'], ['bsol', '\\'],
    ['amp', '&'], ['lt', '<'], ['gt', '>'], ['quot', '"'], ['apos', "'"], ['nbsp', ' '], ['period', '.'], ['comma', ','],
]);

/** 解码 HTML 实体（数字实体全部、命名实体只认上面几个），用于扫描 `&#106;avascript:` 这类写法。 */
function decodeEntities(text: string): string {
    return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));?/gi, (whole, hex: string | undefined, dec: string | undefined, name: string | undefined) => {
        if (hex || dec) {
            const code = hex ? parseInt(hex, 16) : Number(dec);
            return code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
        return NAMED_ENTITIES.get(name!.toLowerCase()) ?? whole;
    });
}

/** 解码 CSS 转义（`\72` `\u` 这类），用于扫描 `u\72l(` 这类写法。 */
function decodeCssEscapes(text: string): string {
    return text
        .replace(/\\([0-9a-f]{1,6})[ \t\r\n\f]?/gi, (_, hex: string) => {
            const code = parseInt(hex, 16);
            return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        })
        .replace(/\\([^\r\n\f0-9a-f])/gi, '$1');
}

/** 去掉空白和控制字符后转小写：浏览器解析地址时会忽略协议名里的换行和制表符。 */
const squash = (text: string): string => text.replace(/[\s\u0000-\u001f\u007f]+/g, '').toLowerCase();

/** 去掉 CSS 注释，没闭合的去到末尾。 */
const stripCssComments = (text: string): string => text.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '');

/** `#id` 这样的片段引用只指向文档自己里面的元素（SVG 渐变、use、滤镜），不联网。 */
const isFragmentUrl = (value: string): boolean => value.trim().startsWith('#');

/** 值是不是恰好一个地址类占位符，如 `{{char.avatar}}`。 */
function isUrlPlaceholder(value: string): boolean {
    const match = /^\{\{\s*([A-Za-z]+\.[A-Za-z]+)\s*\}\}$/.exec(value.trim());
    return !!match && URL_FIELD_KEYS.has(match[1]);
}

/** 地址位置允许的值：空、data: 地址、恰好一个地址类占位符，或者（allowFragment 时）`#id` 片段引用。 */
function isAllowedUrl(value: string, { allowPlaceholder = false, allowFragment = false } = {}): boolean {
    const trimmed = value.trim();
    if (!trimmed) return true;
    if (squash(trimmed).startsWith('data:')) return true;
    if (allowFragment && isFragmentUrl(trimmed)) return true;
    return allowPlaceholder && isUrlPlaceholder(trimmed);
}

/** 取出 html 里每个 `url(...)` 的内容（已去引号和两侧空白）。没闭合的取到末尾。html 只在带 CSP 的隔离框里显示，这里按文字找即可；css 用 findUnsafeCss。 */
function cssUrlValues(text: string): string[] {
    const values: string[] = [];
    const pattern = /url\(/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text))) {
        let index = match.index + match[0].length;
        while (index < text.length && /\s/.test(text[index])) index++;
        const quote = text[index] === '"' || text[index] === "'" ? text[index] : '';
        const start = quote ? index + 1 : index;
        let end = text.indexOf(quote || ')', start);
        if (end < 0) end = text.length;
        values.push(text.slice(start, end).trim());
        pattern.lastIndex = Math.max(end, pattern.lastIndex);
    }
    return values;
}

/** 去掉首尾的逗号。手写循环：`,+$` 这类正则在一长串逗号上是平方级耗时。 */
function trimCommas(token: string): string {
    let start = 0;
    let end = token.length;
    while (start < end && token[start] === ',') start++;
    while (end > start && token[end - 1] === ',') end--;
    return token.slice(start, end);
}

/** srcset 里的每个地址。地址本身不含空白（data: 地址可以含逗号），候选之间用「逗号 + 空白」或地址末尾的逗号分开。 */
function srcsetUrls(value: string): string[] {
    return value.split(/\s+/)
        .map(trimCommas)
        .filter(token => token && !/^\d+(?:\.\d+)?[wxh]$/i.test(token));
}

/**
 * style 属性里 `url({{占位符}})` 的写法，引号可有可无。三种写法分开列，没有「可空空白 + 可空引号 + 可空空白」
 * 这种相邻的可空量词：那样写在 `url(` 后面跟一长串空白时是平方级耗时，而桌面每次渲染都会重新校验。
 */
const STYLE_URL_PLACEHOLDER = /url\(\s*(?:"\s*\{\{[^{}]*\}\}\s*"|'\s*\{\{[^{}]*\}\}\s*'|\{\{[^{}]*\}\})\s*\)/gi;

/** 属性值：双引号 / 单引号 / 不带引号三种写法。 */
const ATTR_VALUE = String.raw`\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))`;
/** html 里会发请求或跳转的地址属性。 */
const URL_ATTR = new RegExp(String.raw`(?:^|[\s"'/])((?:xlink:)?href|src|srcset|poster|background|action|formaction|ping|data)${ATTR_VALUE}`, 'gi');
const STYLE_ATTR = new RegExp(String.raw`(?:^|[\s"'/])style${ATTR_VALUE}`, 'gi');

/** 列出文本里所有 `{{...}}` 的内容（去空白、去重）。 */
function placeholdersIn(text: string): string[] {
    return [...new Set([...text.matchAll(ANY_PLACEHOLDER)].map(match => match[1].trim()))];
}

const quoteList = (names: string[]): string => names.map(name => `{{${name}}}`).join('、');

function checkHtml(html: string): string | null {
    // 标签：`<SCRIPT`、`< script`、`</style` 都按标签名匹配；`<scr\nipt` 这种把名字拆开的，去掉空白后再比一次
    for (const match of html.matchAll(/<[\s/]*([a-z][a-z0-9:\s-]*)/gi)) {
        const run = match[1].toLowerCase();
        const name = run.split(/\s/)[0].split(':').pop() || '';
        const joined = run.replace(/\s+/g, '');
        const index = BANNED_TAGS.findIndex(tag => name === tag || (name.length < tag.length && tag.startsWith(name) && joined.startsWith(tag)));
        if (index >= 0) {
            const hit = BANNED_TAGS[index];
            const display = WIDGET_TEMPLATE_BANNED_TAGS[index];
            if (hit === 'style') return 'html 中不允许使用 <style> 标签。样式请写在 css 字段中。';
            if (SVG_ANIMATION_TAGS.has(hit)) {
                return `html 中不允许使用 <${display}> 标签。SVG 动画元素可在运行时改写链接地址，模板组件不支持，请删除；动画请在 css 中编写。`;
            }
            return `html 中不允许使用 <${display}> 标签。模板组件无法运行脚本、嵌入其他页面或加载外部资源，请删除该标签。`;
        }
    }
    if (/(?:^|[\s"'/])on[a-z]+\s*=/i.test(html)) {
        return 'html 中不允许使用 onclick、onerror 等以 on 开头的事件属性。模板组件不运行脚本，点击后打开的 App 请通过 open 字段设置。';
    }
    if (/(?:^|[\s"'/])srcdoc\s*=/i.test(html)) return 'html 中不允许使用 srcdoc 属性。';
    // 先解码实体再去掉空白，挡住 `&#106;avascript:`、`java\nscript:` 这类写法
    const scheme = squash(decodeEntities(html));
    if (scheme.includes('javascript:') || scheme.includes('vbscript:')) {
        return 'html 中不允许出现 javascript: 或 vbscript: 地址。模板组件不运行脚本，请删除该地址。';
    }
    for (const match of html.matchAll(URL_ATTR)) {
        const attr = match[1].toLowerCase();
        const value = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
        const urls = attr === 'srcset' ? srcsetUrls(value) : [value];
        // href 的 #片段是 SVG 里 <use>、渐变引用自己文档里的元素，不联网
        const allowFragment = attr === 'href' || attr === 'xlink:href';
        if (urls.some(url => !isAllowedUrl(url, { allowPlaceholder: true, allowFragment }))) {
            return `html 中 ${attr} 属性的地址「${value.trim().slice(0, 60)}」无法使用。模板组件不支持联网，地址仅支持 data: 开头的内嵌图片，或 {{char.avatar}} 等图片占位符。`;
        }
    }
    for (const url of cssUrlValues(decodeCssEscapes(decodeEntities(html)))) {
        if (!isAllowedUrl(url, { allowPlaceholder: true, allowFragment: true })) {
            return `html 中的 url(${url.slice(0, 60)}) 无法使用。模板组件不支持联网，url() 仅支持 data: 开头的内嵌图片、{{char.avatar}} 等图片占位符，或 #id 形式的片段引用。`;
        }
    }
    // 占位符的值会在引号里转义；不带引号的属性值能被值里的空格拆出新属性
    if (/=\s*\{\{/.test(html)) {
        return 'html 属性中的占位符需加双引号，例如 src="{{char.avatar}}"。';
    }
    // 值进了 style 属性就成了 CSS，转义管不住分号；只放行 url() 里的图片占位符
    for (const match of html.matchAll(STYLE_ATTR)) {
        const rest = decodeEntities(match[1] ?? match[2] ?? match[3] ?? '').replace(STYLE_URL_PLACEHOLDER, '');
        if (rest.includes('{{')) {
            return 'html 的 style 属性仅支持 url({{char.avatar}}) 这一种占位符写法。如需按数据切换样式，请将占位符写入 class 或 data- 属性，再在 css 中编写对应的选择器。';
        }
    }
    const unknown = placeholdersIn(html).filter(key => !FIELD_KEYS.has(key));
    if (unknown.length) {
        return `html 中有无法识别的占位符：${quoteList(unknown)}。可用的占位符：${WIDGET_TEMPLATE_FIELDS.map(field => field.key).join('、')}。`;
    }
    return null;
}

/** findUnsafeCss 找到的问题。url 是不允许的那个地址（已去引号和两侧空白）。 */
export type UnsafeCssIssue =
    | { kind: 'import' | 'expression' | 'javascript' | 'image-set' | 'src' }
    | { kind: 'url'; url: string };

/** 占位后的 url()：带引号的是 url("0")，不带的是 url(0)。前面还有名字字符的（my-url）是别的函数。 */
const CSS_URL_FUNCTION = /(?:^|[^\w\x80-\uffff-])url\(\s*"?(\d+)/gi;
/** 这两种函数用字符串或变量写地址，url() 的检查看不到。浏览器目前大多不认，认了就成了外链通道。 */
const CSS_SRC_FUNCTION = /(?:^|[^\w\x80-\uffff-])(?:src|image)\(/i;

/**
 * CSS 里会联网或执行脚本的写法：@import、expression()、image-set()、src()、image()、javascript:，以及 url() 里 data: 和 #片段以外的地址。
 * 模板的 css 字段和桌面组件样式（utils/launcherWidgetCss.ts）共用这一个检查；组件样式挂在主页面上，没有 CSP 兜底。
 * 先按浏览器的方式分词、再解转义（cssLiterals.ts）：反过来的话，`url(\'data:x), url(https://…)` 和断行的字符串都会让后面的地址看起来还在引号里。
 * 去掉注释后再查一遍，把注释插进名字中间的写法也拒绝，宁可误拒。
 * 没有问题返回 null。任何输入都不抛错。
 */
export function findUnsafeCss(css: string): UnsafeCssIssue | null {
    const text = typeof css === 'string' ? css : '';
    const sources = [text, stripCssComments(text)].map(source => {
        const masked = maskLiterals(source);
        return { css: masked.css.toLowerCase(), literals: masked.literals.map(literal => unescapeCss(literal)) };
    });
    for (const source of sources) {
        if (source.css.includes('@import')) return { kind: 'import' };
        if (source.css.includes('expression(')) return { kind: 'expression' };
        if ([source.css, ...source.literals].some(part => squash(part).includes('javascript:'))) return { kind: 'javascript' };
        if (source.css.includes('image-set(')) return { kind: 'image-set' };
        if (CSS_SRC_FUNCTION.test(source.css)) return { kind: 'src' };
    }
    for (const source of sources) {
        for (const match of source.css.matchAll(CSS_URL_FUNCTION)) {
            const url = source.literals[Number(match[1])]?.trim() ?? '';
            // 空的 url() 会指向页面自己的地址，也不放行
            if (!url || !isAllowedUrl(url, { allowFragment: true })) return { kind: 'url', url };
        }
    }
    return null;
}

function checkCss(css: string): string | null {
    if (/<\/style/i.test(css)) return 'css 中不允许出现 </style。';
    const placeholders = placeholdersIn(css);
    if (placeholders.length) {
        return `css 中不支持占位符（发现 ${quoteList(placeholders)}）。占位符仅在 html 中替换；如需按数据切换样式，请将占位符写入 html 的 class 或 data- 属性，再在 css 中编写对应的选择器。`;
    }
    const issue = findUnsafeCss(css);
    if (!issue) return null;
    switch (issue.kind) {
        case 'import': return 'css 中不支持 @import。模板组件无法加载外部样式，请直接写入所需样式。';
        case 'expression': return 'css 中不支持 expression()。';
        case 'javascript': return 'css 中不允许出现 javascript: 地址。';
        case 'image-set': return 'css 中不支持 image-set()，请直接使用 url(data:...)。';
        case 'src': return 'css 中不支持 src() 和 image()，请直接使用 url(data:...)。';
        default: return `css 中的 url(${issue.url.slice(0, 60)}) 无法使用。模板组件不支持联网，url() 仅支持 data: 开头的内嵌图片或字体，或 #id 形式的片段引用。`;
    }
}

export type CustomWidgetValidation = { ok: true; widget: LauncherCustomWidget } | { ok: false; error: string };

/**
 * 安装模板前的校验。通过时返回只含认识字段的干净对象（未知字段丢掉，名字去空白，尺寸规范化去重）。
 * 不通过时返回一句给用户和 AI 看的中文报错。任何输入都不抛错。
 * omittedApps 是别的构建有、这份没有的 App，open 填了照常通过，报错里不列出。
 */
export function validateCustomWidget(raw: unknown, options: { allowedApps?: readonly string[]; omittedApps?: readonly string[] } = {}): CustomWidgetValidation {
    const fail = (error: string): CustomWidgetValidation => ({ ok: false, error });
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail('模板组件应为一个对象，包含 id、name、sizes、html、css 字段。');
    const { id, name, sizes, html, css, open } = raw as Record<string, unknown>;

    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
        return fail('id 仅可由小写字母、数字、- 和 _ 组成，长度 1 到 32 个字符，例如 "my-schedule-card"。');
    }
    const trimmedName = typeof name === 'string' ? name.trim() : '';
    const nameLength = Array.from(trimmedName).length;
    if (nameLength < 1 || nameLength > MAX_NAME_LENGTH) return fail(`name 是组件库中显示的名称，应为 1 到 ${MAX_NAME_LENGTH} 个字。`);

    if (!Array.isArray(sizes) || sizes.length < 1 || sizes.length > MAX_SIZES) {
        return fail(`sizes 应为包含 1 到 ${MAX_SIZES} 个尺寸的列表，例如 ["2x2", "4x2"]，第一个是默认尺寸。`);
    }
    const normalizedSizes: string[] = [];
    for (const text of sizes) {
        const size = parseWidgetSize(text);
        if (!size) return fail(`sizes 中的「${String(text).slice(0, 20)}」不是有效尺寸。尺寸格式为「宽x高」，宽 1 到 4、高 1 到 6 格，例如 "2x2"。`);
        const formatted = formatWidgetSize(size);
        if (!normalizedSizes.includes(formatted)) normalizedSizes.push(formatted);
    }

    if (typeof html !== 'string' || !html.trim()) return fail('html 不能为空，应为 HTML 文本。');
    if (html.length > MAX_HTML_LENGTH) return fail(`html 过长（${html.length} 个字符），最多 ${MAX_HTML_LENGTH} 个字符，请精简。`);
    if (typeof css !== 'string') return fail('css 应为文本，不需要样式时填写空字符串 ""。');
    if (css.length > MAX_CSS_LENGTH) return fail(`css 过长（${css.length} 个字符），最多 ${MAX_CSS_LENGTH} 个字符，请精简。`);

    const htmlError = checkHtml(html);
    if (htmlError) return fail(htmlError);
    const cssError = checkCss(css);
    if (cssError) return fail(cssError);

    let openApp: string | undefined;
    if (open !== undefined && open !== null) {
        if (typeof open !== 'string' || !open.trim() || open.trim().length > MAX_OPEN_LENGTH) {
            return fail('open 是点击组件后打开的 App 的 id，应为简短文本；不需要点击打开时请删除该项。');
        }
        openApp = open.trim();
        if (options.allowedApps && !options.allowedApps.includes(openApp) && !options.omittedApps?.includes(openApp)) {
            return fail(`open 中的「${openApp.slice(0, 30)}」不是可打开的 App。可用的 App：${options.allowedApps.join('、')}。`);
        }
    }

    return {
        ok: true,
        widget: { id, name: trimmedName, sizes: normalizedSizes, html, css, ...(openApp ? { open: openApp } : {}) },
    };
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

/** 模板文档里的 CSP：禁止一切联网，只放行内联样式和 data: / blob: 图片。防的是 CSS 属性选择器配外链背景图把占位符里的私人数据逐字带出去。 */
export const WIDGET_TEMPLATE_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:";

/**
 * 基础样式。color-scheme 固定 light，和主页面根节点（index.html 里的 color-scheme: light）以及 iframe 元素自身一致：
 * 两边配色方案不一致时浏览器会给 iframe 画一层不透明底。
 */
const BASE_STYLE = [
    ':root{color-scheme:light}',
    '*,*::before,*::after{box-sizing:border-box}',
    'html,body{width:100%;height:100%;margin:0;padding:0;overflow:hidden;background:transparent}',
    "body{font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei','Segoe UI',sans-serif;-webkit-text-size-adjust:100%}",
    'img{max-width:100%}',
].join('');

/** 转义后的值放在标签内容和带引号的属性里都逃不出去。 */
const escapeHtml = (value: string): string => value.replace(/[&<>"'`]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;',
}[char] as string));

/** 模板 css 放进 <style>，`</style` 会提前结束样式块，转成 CSS 里等价的 `<\/style`。 */
const safeStyleText = (value: string): string => value.replace(/<\/style/gi, '<\\/style');

/** 生成模板的完整文档（srcdoc 或 blob 的内容）。sizeKey 不合法时退回模板的第一个尺寸，再不行用 2x2。任何输入都不抛错。 */
export function renderWidgetTemplate(widget: LauncherCustomWidget, data: Readonly<Record<string, string>>, sizeKey: string): string {
    const html = typeof widget?.html === 'string' ? widget.html : '';
    const css = typeof widget?.css === 'string' ? widget.css : '';
    const firstSize = Array.isArray(widget?.sizes) ? widget.sizes[0] : undefined;
    const size: WidgetSize = parseWidgetSize(sizeKey) ?? parseWidgetSize(firstSize) ?? { w: 2, h: 2 };
    const values: Readonly<Record<string, unknown>> = data && typeof data === 'object' ? data : {};

    // 单趟替换：替换进去的值不会再被扫描，值里的 `{{...}}` 原样显示
    const body = html.replace(RENDER_PLACEHOLDER, (whole, key: string) => {
        if (!FIELD_KEYS.has(key)) return whole;
        const value = Object.prototype.hasOwnProperty.call(values, key) ? values[key] : '';
        return escapeHtml(typeof value === 'string' ? value : value == null ? '' : String(value));
    });

    const sizeText = formatWidgetSize(size);
    return '<!doctype html><html><head>'
        + `<meta http-equiv="Content-Security-Policy" content="${WIDGET_TEMPLATE_CSP}">`
        + '<meta charset="utf-8">'
        + `<style>${BASE_STYLE}</style>`
        + `<style>${safeStyleText(css)}</style>`
        + `</head><body data-size="${sizeText}" style="--widget-w:${size.w};--widget-h:${size.h}">${body}</body></html>`;
}

/** 一份合法的示例模板：角色头像、名字和当前日程。2x2 竖排，4x2 横排。制作提示词和文档引用它。 */
export const SAMPLE_CUSTOM_WIDGET: LauncherCustomWidget = {
    id: 'sample-char-now',
    name: '角色此刻',
    sizes: ['2x2', '4x2'],
    html: [
        '<div class="card">',
        '  <img class="avatar" src="{{char.avatar}}" alt="">',
        '  <div class="info">',
        '    <div class="name">{{char.name}}</div>',
        '    <div class="now">{{schedule.emoji}} {{schedule.activity}}</div>',
        '    <div class="meta">{{schedule.time}} {{schedule.location}}</div>',
        '  </div>',
        '</div>',
    ].join('\n'),
    css: [
        '.card{height:100%;padding:14px;border-radius:22px;background:rgba(255,255,255,.82);color:#2a2f3a;display:flex;flex-direction:column;gap:8px}',
        '.avatar{width:44px;height:44px;border-radius:50%;object-fit:cover;background:#e6e1f5}',
        '.avatar[src=""]{visibility:hidden}',
        '.name{font-size:15px;font-weight:600}',
        '.now{font-size:13px;line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
        '.meta{font-size:11px;opacity:.6}',
        '[data-size="4x2"] .card{flex-direction:row;align-items:center;gap:14px}',
        '[data-size="4x2"] .avatar{width:64px;height:64px;flex-shrink:0}',
        '[data-size="4x2"] .info{min-width:0;display:flex;flex-direction:column;gap:6px}',
    ].join('\n'),
};
