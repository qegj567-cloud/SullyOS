/**
 * 系统样式（OSTheme.systemCustomCss）的校验和给 AI 的制作说明。规则和取舍见 docs/system-style.md。
 *
 * 系统样式常驻在所有应用之上，写坏了用户可能进不了应用，所以比组件样式多几道限制，也不直接用 validateScopedCss：
 * 用 postcss 解析，按白名单放行，挂到页面的是重新拼出来的文本（校验的是什么就挂什么），不是用户的原文；
 * 挂上之后再读一遍浏览器实际解析出来的规则（loadedRulesError），防两边解析不一致。
 *
 * 只由编辑器和有系统样式时才加载的 SystemStyleLayer 引用。postcss 本身在首屏的公共包里（whiteboxParts.ts 也用它）。
 */
import { parse, type ChildNode, type Declaration } from 'postcss';
import { bracketsBalanced, maskLiterals } from './cssLiterals';
import { splitCssSelectors } from './cssRuleSelectors';
import { findUnsafeCss } from './launcherWidgetTemplate';
import { SYSTEM_SCOPE_REGEX, SYSTEM_SELECTOR_GROUPS, describeSystemClass } from './systemBeautyNames';
import { IS_PACKAGED_APP } from './iosPackage';

/** 和组件样式一致。 */
const MAX_LENGTH = 1024 * 1024;
const GROUP_AT_RULES = ['media', 'supports', 'container'];
/** 应用自带的动画也是全局名字，要求前缀才不会被同名动画覆盖。 */
const KEYFRAMES_NAME = /^user-[\w-]+$/;
const KEYFRAMES_NAME_ERROR = '动画名称须以 user- 开头';

/** 去掉注释、完整的字符串和不带引号的完整 url()；剩下的引号、反斜杠、大括号都说明写法残缺，浏览器会从那里开始读出别的规则。 */
const withoutLiterals = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|"(?:[^"\\\n\r\f]|\\[^\n\r\f])*"|'(?:[^'\\\n\r\f]|\\[^\n\r\f])*'|\burl\(\s*[^"'()\\\s]*\s*\)/gi, ' ');
function wellFormed(text: string): boolean {
    const rest = withoutLiterals(text);
    return !/["'\\{};]/.test(rest) && bracketsBalanced(rest);
}
/** 顶层有没有兄弟组合符：:has()、:not() 括号里和属性方括号里的不改变选中的是谁。只扫一遍，嵌套再深也不变慢。 */
function hasSiblingCombinator(selector: string): boolean {
    let depth = 0;
    for (const char of withoutLiterals(selector)) {
        if (char === '(' || char === '[') depth++;
        else if (char === ')' || char === ']') depth--;
        else if (!depth && (char === '~' || char === '+')) return true;
    }
    return false;
}

/**
 * 单条选择器不合格的原因，合格返回 null。保存、挂到页面前和挂上之后都用这一个。
 * loaded：文本是浏览器重新写出来的。`[title='a"b']` 会被写成 `[title="a\"b"]`，这时字符串里的反斜杠不算转义名字。
 */
export function systemSelectorError(raw: string, loaded = false): string | null {
    const selector = raw.trim();
    if ((loaded ? withoutLiterals(selector) : selector).includes('\\')) return '选择器不支持反斜杠转义';
    if (withoutLiterals(selector).includes('&')) return '不支持嵌套规则和 & 选择器';
    if (!wellFormed(selector)) return '选择器的括号或引号有误';
    if (!SYSTEM_SCOPE_REGEX.test(selector)) return '选择器须以系统界面名称开头';
    // 壁纸、状态栏的后续兄弟就是装着所有应用的容器，一条规则能藏掉整个界面
    if (hasSiblingCombinator(selector)) return '不支持相邻或后续兄弟选择器';
    return null;
}
function declarationError({ prop, value }: Declaration): string | null {
    if (!/^(?:--[\w-]+|-?[a-z][a-z-]*)$/i.test(prop) || !wellFormed(value)) return '属性的名称、括号或引号有误';
    // 这两种函数用字符串写地址，url() 的检查看不到。浏览器目前大多不认，认了就成了外链通道
    return /(?:^|[^\w-])(?:src|image)\(/i.test(withoutLiterals(value)) ? '不支持 src() 和 image()，请使用 url(data:...)' : null;
}

const reasonOf = (node: ChildNode, reason: string) => `第 ${node.source?.start?.line ?? '?'} 行：${reason}`;
const firstError = (nodes: readonly ChildNode[] | undefined, check: (node: ChildNode) => string | null) => {
    for (const node of nodes ?? []) {
        if (node.type === 'comment') continue;
        const error = check(node);
        if (error) return error;
    }
    return null;
};
const checkDeclaration = (node: ChildNode): string | null => {
    if (node.type !== 'decl') return reasonOf(node, '不支持嵌套规则和 & 选择器');
    const error = declarationError(node);
    return error && reasonOf(node, error);
};
const checkRule = (node: ChildNode): string | null => {
    if (node.type === 'decl') return reasonOf(node, '属性须写在规则的大括号内');
    if (node.type !== 'rule') return reasonOf(node, '条件规则中仅可包含普通规则');
    for (const selector of splitCssSelectors(node.selector)) {
        const error = systemSelectorError(selector);
        if (error) return reasonOf(node, `${error}（${selector.trim().slice(0, 60)}）`);
    }
    return firstError(node.nodes, checkDeclaration);
};
const checkKeyframe = (node: ChildNode): string | null => {
    if (node.type !== 'rule' || splitCssSelectors(node.selector).some(step => !/^(?:from|to|\d+(?:\.\d+)?%)$/i.test(step.trim()))) return reasonOf(node, '动画步骤的写法有误');
    return firstError(node.nodes, checkDeclaration);
};
const checkTopLevel = (node: ChildNode): string | null => {
    if (node.type !== 'atrule') return checkRule(node);
    const name = node.name.toLowerCase();
    if (name.includes('\\') || node.params.includes('\\')) return reasonOf(node, '@ 规则不支持反斜杠转义');
    if (!GROUP_AT_RULES.includes(name) && name !== 'keyframes') return reasonOf(node, `不支持 @${name.slice(0, 30)}`);
    if (!node.nodes || !wellFormed(node.params)) return reasonOf(node, `@${name} 的写法有误`);
    if (name !== 'keyframes') return firstError(node.nodes, checkRule);
    return KEYFRAMES_NAME.test(node.params.trim()) ? firstError(node.nodes, checkKeyframe) : reasonOf(node, KEYFRAMES_NAME_ERROR);
};

const UNSAFE_REASON = { import: '不支持 @import', expression: '不支持 expression()', javascript: '不允许出现 javascript: 地址', 'image-set': '不支持 image-set()，请使用 url(data:...)', url: '不支持联网，url() 仅可使用 data: 内嵌内容或 #id' } as const;

/**
 * 校验并得到可以挂到页面上的文本。error 不为 null 时 css 是空串；空文本算合法。
 * 保存时和每次挂到页面前都要走这里：样式可能来自外观预设或备份，没经过编辑器。
 */
export function compileSystemCss(source: unknown): { css: string; error: string | null } {
    const fail = (error: string) => ({ css: '', error });
    if (typeof source !== 'string') return fail('系统样式应为 CSS 文本');
    if (source.length > MAX_LENGTH) return fail('系统样式过长，最多 1 MB');
    if (/<\/?(?:script|style|html|iframe)\b/i.test(source)) return fail('不允许出现 HTML 标签，请仅填写 CSS');
    let root;
    try { root = parse(source); }
    catch (error) {
        const line = (error as { line?: number }).line;
        return fail(`${line ? `第 ${line} 行附近` : ''}语法有误，请检查大括号、括号和引号`);
    }
    const error = firstError(root.nodes, checkTopLevel);
    if (error) return fail(error);
    // 丢掉注释和 postcss 记下的原文写法，只留检查过的选择器、属性名和值
    root.walkComments(comment => { comment.remove(); });
    root.walk(node => { node.raws = {}; });
    const css = root.nodes.length ? root.toString() : '';
    const unsafe = findUnsafeCss(css);
    if (unsafe) return fail(UNSAFE_REASON[unsafe.kind]);
    // postcss 只认小写的 url(，`URL(a')} html{…} .x{background:URL(b')` 在它眼里是一个长字符串。换成占位后再查一遍，看到的才和浏览器一样
    let hidden: string | null;
    try { hidden = firstError(parse(maskLiterals(css).css).nodes, checkTopLevel); }
    catch { hidden = '语法有误，请检查大括号、括号和引号'; } // 只会是括号或大括号没配对，原文已在上面解析过
    // 行号是重新拼出来的文本里的，和用户写的对不上，不显示
    return hidden ? fail(hidden.replace(/^第 \S+ 行：/, '')) : { css, error: null };
}

/** 浏览器解析出来的规则里要看的几样。类型按 CSSOM 的接口名认，拿不到时按旧的 type 数字。 */
interface LoadedRule { readonly selectorText?: string; readonly name?: string; readonly type?: number; readonly cssRules?: ArrayLike<LoadedRule> }
const RULE_TYPES: Record<number, string> = { 1: 'CSSStyleRule', 4: 'CSSMediaRule', 7: 'CSSKeyframesRule', 12: 'CSSSupportsRule' };
const ruleKind = (rule: LoadedRule) => {
    const tag = Object.prototype.toString.call(rule).slice(8, -1);
    return tag.startsWith('CSS') ? tag : RULE_TYPES[rule.type ?? 0] ?? '未知规则';
};
/** 挂到页面后的复核：不合格返回原因，由调用方撤掉整段样式。 */
export function loadedRulesError(rules: ArrayLike<LoadedRule>): string | null {
    for (const rule of Array.from(rules)) {
        const kind = ruleKind(rule);
        if (kind === 'CSSStyleRule') {
            const error = rule.cssRules?.length ? '包含嵌套规则' : splitCssSelectors(rule.selectorText ?? '').map(selector => systemSelectorError(selector, true)).find(Boolean);
            if (error) return error;
        } else if (kind === 'CSSMediaRule' || kind === 'CSSSupportsRule' || kind === 'CSSContainerRule') {
            const error = loadedRulesError(rule.cssRules ?? []);
            if (error) return error;
        } else if (kind !== 'CSSKeyframesRule') return `包含不支持的规则 ${kind}`;
        else if (!KEYFRAMES_NAME.test(rule.name ?? '')) return KEYFRAMES_NAME_ERROR;
    }
    return null;
}

export const SYSTEM_CSS_PROMPT = `请为 SullyOS·糯米机（${IS_PACKAGED_APP ? '虚拟手机应用' : '浏览器里的虚拟手机'}）编写「系统样式」CSS，作用于桌面、应用图标、底栏、状态栏、悬浮球、迷你播放器、锁屏和确认弹窗等系统界面。

要求：
1. 每条选择器必须以下方清单中的完整类名开头，后面可以接属性、伪类、伪元素和后代；不能以 html、body、*、标签名或清单外的类名开头，不能使用 + 和 ~ 选择兄弟元素，不能使用反斜杠转义。
2. 仅可使用普通规则、@media、@supports、@container 和 @keyframes，动画名称必须以 user- 开头。不支持嵌套规则、& 选择器、@import、@font-face、@layer 等其他写法。
3. 不支持联网，url() 只能使用 data: 内嵌内容或 #id。
4. 覆盖原有样式时使用 !important，不要依赖其他工具类名或 nth-child。
5. 不要隐藏桌面、应用图标、锁屏、确认弹窗的按钮和「查看报错」按钮，不要让装饰挡住点按；伪元素装饰设置 pointer-events:none。
6. 以手机竖屏为主，不要修改桌面格子和网格的尺寸与位置。持续动画仅使用 transform 或 opacity。

按应用区分图标（chat 为应用标识，桌面与底栏通用）：
.launcher-desktop [data-launcher-item="chat"] .sully-app-icon-tile { }
仅修改底栏中的图标：
.sully-dock-item[data-launcher-item="chat"] .sully-app-icon-tile { }

可用类名：
${SYSTEM_SELECTOR_GROUPS.map(group => `${group.label}：\n${group.selectors.map(selector => `${selector} ${describeSystemClass(selector)}`).join('、')}`).join('\n\n')}

请仅输出完整的 CSS，不要写解释。需要的风格：______`;
