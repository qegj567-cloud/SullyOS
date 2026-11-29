/**
 * 桌面组件的自定义样式（OSTheme.launcherWidgetCss）：作用域、可用选择器清单和校验。
 * 组件库面板里的「组件样式」编辑器、桌面上挂样式的地方和协同工作的「桌面组件样式」制作器共用这里。
 *
 * 已知边界：
 * - 这层校验和仓库里其他自定义 CSS 一样，只管语法和作用域（每条选择器以 .sully-widget 开头），不过滤 url() 里的外链地址。
 * - 样式插在主页面上，只作用于桌面格子和内置组件。模板组件的内容渲染在隔离 iframe 里，这里的样式改不到它，
 *   模板的样式写在模板自己的 css 字段里。
 */
import { validateScopedCss, type CssValidationResult } from './scopedCss';
import { BUILTIN_WIDGET_KINDS, formatWidgetSize } from './launcherWidgetKinds';

/** 每条选择器必须以 `.sully-widget` 或 `.sully-widget-<部件>` 开头；`.sully-widgetx` 这类只是前缀相同的类名不算。 */
export const LAUNCHER_WIDGET_CSS_SCOPE_REGEX = /^\.sully-widget(?:-[\w-]+)?(?![\w-])/;

export const LAUNCHER_WIDGET_CSS_SCOPE_HINT = '`.sully-widget` 或 `.sully-widget-*`';

/** 和日程卡自定义 CSS 的上限一致。 */
const MAX_LAUNCHER_WIDGET_CSS_LENGTH = 1024 * 1024;

/** 信息组件卡片 data-widget-look 的取值，和 components/launcher/WidgetCard.tsx 的 WidgetLook 一致（有测试对照）。 */
export const LAUNCHER_WIDGET_LOOKS = ['paper', 'acnh', 'glass', 'reduced'] as const;

/** 信息组件共用的部件类名，和 components/launcher/WidgetCard.tsx 文件头的清单一致（有测试扫描组件源码对照）。 */
export const LAUNCHER_WIDGET_PART_CLASSES = [
    'header', 'avatar', 'badge', 'title', 'text', 'time', 'emoji', 'meta', 'label', 'value', 'row', 'placeholder',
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
    { label: '模板组件的外框（模板内容在隔离框里，样式改不到）', selectors: ['.sully-widget-template'] },
];

const invalid = (message: string): CssValidationResult => ({ isValid: false, errors: [message], errorLines: [], importantCount: 0 });

/** 保存、挂到页面和协同安装前都走这一个校验。空文本算合法。 */
export function validateLauncherWidgetCss(css: unknown): CssValidationResult {
    if (typeof css !== 'string') return invalid('组件样式要是一段 CSS 文本。');
    if (css.length > MAX_LAUNCHER_WIDGET_CSS_LENGTH) return invalid('组件样式太长了，最多 1 MB。');
    if (/<\/?(?:script|style|html|iframe)\b/i.test(css)) return invalid('组件样式里不能出现 <script>、<style>、<html>、<iframe> 这类标签，只写 CSS。');
    return validateScopedCss(css, LAUNCHER_WIDGET_CSS_SCOPE_REGEX, LAUNCHER_WIDGET_CSS_SCOPE_HINT);
}
