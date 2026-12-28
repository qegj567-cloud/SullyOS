/**
 * 桌面组件的自定义样式（OSTheme.launcherWidgetCss）：作用域、可用选择器清单和校验。
 * 组件库面板里的「组件样式」编辑器、桌面上挂样式的地方和协同工作的「桌面组件样式」制作器共用这里。
 *
 * 校验在共用的作用域检查（每条选择器以 .sully-widget 开头，utils/scopedCss.ts）之前另加两道闸，只管这里，不动共用的那份：
 * - 不联网：拒绝 @import、image-set()、src()、image()、expression()、javascript:，url() 里只放行 data: 和 #片段（与模板 css 共用 findUnsafeCss）。
 *   样式插在主页面上，属性选择器配外链背景图能把主页面元素的属性值逐字探测出去；桌面组件的可访问名称这类属性
 *   可能带用户内容，所以这里不放行任何外链。
 * - 不支持嵌套规则和 & 选择器：按 CSS Nesting 规范，`.sully-widget{ :has(&){…} }` 等于 `:has(.sully-widget)`，
 *   能选中 html、body，作用域检查只看最外层选择器管不住。@media、@supports、@container、@layer 里放普通规则仍然可以。
 *
 * 样式只作用于桌面格子和内置组件。模板组件的内容渲染在隔离 iframe 里，这里的样式改不到它，模板的样式写在模板自己的 css 字段里。
 */
import { validateScopedCss, type CssValidationResult } from './scopedCss';
import { BUILTIN_WIDGET_KINDS, formatWidgetSize } from './launcherWidgetKinds';
import { findUnsafeCss, type UnsafeCssIssue } from './launcherWidgetTemplate';

/** 每条选择器必须以 `.sully-widget` 或 `.sully-widget-<部件>` 开头；`.sully-widgetx` 这类只是前缀相同的类名不算。 */
export const LAUNCHER_WIDGET_CSS_SCOPE_REGEX = /^\.sully-widget(?:-[\w-]+)?(?![\w-])/;

export const LAUNCHER_WIDGET_CSS_SCOPE_HINT = '`.sully-widget` 或 `.sully-widget-*`';

/** 和日程卡自定义 CSS 的上限一致。 */
const MAX_LAUNCHER_WIDGET_CSS_LENGTH = 1024 * 1024;

/** 信息组件卡片 data-widget-look 的取值，和 components/launcher/WidgetCard.tsx 的 WidgetLook 一致（有测试对照）。 */
export const LAUNCHER_WIDGET_LOOKS = ['paper', 'acnh', 'glass', 'reduced'] as const;

/** 信息组件共用的部件类名，和 components/launcher/WidgetCard.tsx 文件头的清单一致（有测试扫描组件源码对照）。 */
export const LAUNCHER_WIDGET_PART_CLASSES = [
    'header', 'avatar', 'badge', 'title', 'text', 'time', 'emoji', 'meta', 'label', 'value', 'row', 'placeholder', 'glyph',
].map(part => `.sully-widget-${part}`);

const builtinKinds = Object.keys(BUILTIN_WIDGET_KINDS);
const builtinSizes = [...new Set(Object.values(BUILTIN_WIDGET_KINDS)
    .flatMap(def => [...def.sizes, ...(def.landscapeSizes || [])])
    .map(formatWidgetSize))]
    .sort();

/** 可用选择器分组，形状和 SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS 相同。种类和尺寸从内置种类表生成。 */
export const LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS: ReadonlyArray<{ label: string; selectors: readonly string[] }> = [
    { label: '组件格子（每个桌面组件的最外层，本身透明）', selectors: ['.sully-widget'] },
    {
        label: '按组件种类定位（自制模板组件的种类是 custom:<模板 id>）',
        selectors: [...builtinKinds.map(kind => `.sully-widget[data-widget-kind="${kind}"]`), '.sully-widget[data-widget-kind^="custom:"]'],
    },
    { label: '按尺寸定位（宽x高，单位是格）', selectors: builtinSizes.map(size => `.sully-widget[data-widget-size="${size}"]`) },
    {
        label: '信息组件的卡片（卡片同样带 data-widget-kind 和 data-widget-size；data-widget-look 是跟随桌面的外观：纸感、动森、毛玻璃、减弱模糊）',
        selectors: ['.sully-widget-card', ...LAUNCHER_WIDGET_LOOKS.map(look => `.sully-widget-card[data-widget-look="${look}"]`)],
    },
    { label: '信息组件的部件', selectors: LAUNCHER_WIDGET_PART_CLASSES },
    { label: '模板组件的外框（模板内容位于隔离框中，样式无法修改）', selectors: ['.sully-widget-template'] },
];

const invalid = (message: string): CssValidationResult => ({ isValid: false, errors: [message], errorLines: [], importantCount: 0 });

function unsafeCssMessage(issue: UnsafeCssIssue): string {
    switch (issue.kind) {
        case 'import': return '组件样式不支持 @import。组件样式无法加载外部资源，请直接写入所需样式。';
        case 'expression': return '组件样式不支持 expression()。';
        case 'javascript': return '组件样式中不允许出现 javascript: 地址。';
        case 'image-set': return '组件样式不支持 image-set()，请直接使用 url(data:...)。';
        case 'src': return '组件样式不支持 src() 和 image()，请直接使用 url(data:...)。';
        default: return `组件样式中的 url(${issue.url.slice(0, 60)}) 无法使用。组件样式不支持联网，url() 仅支持 data: 开头的内嵌图片或字体，或 #id 形式的片段引用。`;
    }
}

/**
 * 去掉注释、字符串、未加引号的 url() 内容和转义序列，只留下决定规则结构的字符：
 * 只有这之外的 `{` `}` `&` 才是规则块和嵌套选择器（`\26`、`"&"`、注释里的 `}` 都不算）。
 */
const structuralCss = (css: string): string => css.replace(
    /\/\*[\s\S]*?(?:\*\/|$)|"(?:[^"\\\n]|\\[\s\S])*"?|'(?:[^'\\\n]|\\[\s\S])*'?|\burl\((?:[^)"'\\]|\\[\s\S])*\)?|\\(?:[0-9a-f]{1,6}\s?|[\s\S])/gi,
    ' ',
);

/** 可以在里面放普通规则的条件规则。 */
const GROUP_AT_RULES: ReadonlySet<string> = new Set(['media', 'supports', 'container', 'layer']);

/**
 * 有没有嵌套规则或 & 选择器。规则块（`.sully-widget{…}`）里再出现 `{` 就算嵌套；
 * @keyframes 里的 `from{}` 这类关键帧块、条件规则里的普通规则不算。@font-face 这类只放声明的块里也不许再套块。
 */
function hasNestedRules(css: string): boolean {
    const text = structuralCss(css);
    if (text.includes('&')) return true;
    const stack: Array<'group' | 'keyframes' | 'block'> = [];
    let preludeStart = 0;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (char === '{') {
            const parent = stack[stack.length - 1];
            if (parent === 'block') return true;
            const atName = /^\s*@([\w-]+)/.exec(text.slice(preludeStart, index))?.[1].toLowerCase();
            if (parent === 'keyframes') stack.push('block');
            else if (atName && GROUP_AT_RULES.has(atName)) stack.push('group');
            else if (atName && /^(?:-[a-z]+-)?keyframes$/.test(atName)) stack.push('keyframes');
            else stack.push('block');
            preludeStart = index + 1;
        } else if (char === '}') {
            stack.pop();
            preludeStart = index + 1;
        } else if (char === ';') {
            preludeStart = index + 1;
        }
    }
    return false;
}

/** 保存、挂到页面和协同安装前都走这一个校验。空文本算合法。 */
export function validateLauncherWidgetCss(css: unknown): CssValidationResult {
    if (typeof css !== 'string') return invalid('组件样式应为 CSS 文本。');
    if (css.length > MAX_LAUNCHER_WIDGET_CSS_LENGTH) return invalid('组件样式过长，最多 1 MB。');
    if (/<\/?(?:script|style|html|iframe)\b/i.test(css)) return invalid('组件样式中不允许出现 <script>、<style>、<html>、<iframe> 等标签，请仅填写 CSS。');
    // 不联网：防属性选择器配外链背景图把主页面上的属性值带出去
    const unsafe = findUnsafeCss(css);
    if (unsafe) return invalid(unsafeCssMessage(unsafe));
    // 不支持嵌套：防 `:has(&)` 这类写法把作用域翻到 .sully-widget 外面
    if (hasNestedRules(css)) {
        return invalid('组件样式不支持嵌套规则和 & 选择器。每条规则需单独编写，并以 .sully-widget 或 .sully-widget-* 开头；@media、@supports、@container、@layer 中可包含普通规则。');
    }
    return validateScopedCss(css, LAUNCHER_WIDGET_CSS_SCOPE_REGEX, LAUNCHER_WIDGET_CSS_SCOPE_HINT);
}
