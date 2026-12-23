/**
 * 导入别人的美化作品时对 CSS 的检查（纯函数）。为什么只在导入时查、白框为什么不查范围，见 docs/beauty-share.md「导入时的检查」。
 *
 * validateScopedCss 按文字切分选择器，嵌套规则、多余括号、字符串断行、转义的 @ 规则名都能让它看漏规则。
 * 这里先按浏览器的分词方式把字符串、url()、注释和转义换成不影响结构的占位，再交给 postcss 解析，两边看到的规则就是同一份。
 */
import { parse, type ChildNode, type Root } from 'postcss';
import { cssRuleSelectors, splitCssSelectors } from './cssRuleSelectors';
import { DECORATION_WORKSHOPS, workshopScope, type DecorationWorkshop } from './decorationWorkshop';
import { validateLauncherWidgetCss } from './launcherWidgetCss';

export type ImportedCssCategory = Exclude<DecorationWorkshop, 'sound'> | 'widgets';
export const importedCssName = (category: ImportedCssCategory) => category === 'widgets' ? '组件' : DECORATION_WORKSHOPS.find(([id]) => id === category)![1];

const IDENT = /(?:[\w-]|[^\x00-\x7f]|\\(?:[\da-f]{1,6}[ \t\n]?|[^\n]))+/iy;
/** 解开转义。解出来的符号换成私用区字符：它是名字的一部分，不能当成语法，报错时再换回来（showEscapes）。 */
const unescapeCss = (text: string, symbol = (char: string) => char) => text.replace(/\\(?:([\da-f]{1,6})[ \t\n]?|([^\n]))/gi, (_, hex?: string, literal?: string) => {
    const code = hex ? parseInt(hex, 16) : 0;
    const char = hex ? String.fromCodePoint(!code || code > 0x10ffff || (code >= 0xd800 && code < 0xe000) ? 0xfffd : code) : literal!;
    return /[\w-]|[^\x00-\x7f]/.test(char) ? char : symbol(char);
});
const hideSymbol = (char: string) => String.fromCharCode(0xe000 + char.charCodeAt(0));
const showEscapes = (text: string) => text.replace(/[\ue000-\ue07f]/g, char => '\\' + String.fromCharCode(char.charCodeAt(0) - 0xe000));

/** 换成占位后的文本；字符串和 url() 的内容按序号放在 literals 里，占位写成 "0" 和 url(0)。 */
function maskLiterals(source: string): { css: string; literals: string[]; escapedAtRule: boolean } {
    const text = source.replace(/\r\n?|\f/g, '\n');
    const literals: string[] = [];
    const out: string[] = [];
    let escapedAtRule = false;
    /** 从 from 起找到结束符，跳过转义；字符串遇到换行就断开，和浏览器一样。逐字扫，内嵌的图片可能有几 MB。 */
    const until = (from: number, end: string, stopAtNewline: boolean) => {
        let index = from;
        while (index < text.length && text[index] !== end && !(stopAtNewline && text[index] === '\n')) index += text[index] === '\\' ? 2 : 1;
        return Math.min(index, text.length);
    };
    let index = 0;
    while (index < text.length) {
        const char = text[index];
        if (char === '/' && text[index + 1] === '*') {
            const end = text.indexOf('*/', index + 2);
            index = end < 0 ? text.length : end + 2;
            out.push(' ');
        } else if (char === '"' || char === "'") {
            const end = until(index + 1, char, true);
            // 断开的字符串在浏览器里是一处错误，不能当空白抹掉，否则后面的「--a:」会被当成正常的自定义属性
            if (text[end] === '\n') { out.push('!'); index = end; continue; }
            out.push(`"${literals.push(text.slice(index + 1, end)) - 1}"`);
            index = end + 1;
        } else if (text.startsWith('<!--', index)) {
            out.push('<!--');
            index += 4;
        } else {
            // # 和 @ 开头的整个词不是函数名，#url( 后面的括号按普通括号处理
            const prefixed = char === '#' || char === '@';
            IDENT.lastIndex = prefixed ? index + 1 : index;
            const word = IDENT.exec(text)?.[0];
            if (!word) { out.push(char === '\\' ? hideSymbol(char) : char); index++; continue; }
            if (char === '@' && word.includes('\\')) escapedAtRule = true;
            const name = unescapeCss(word, hideSymbol);
            out.push(prefixed ? char + name : name);
            index = IDENT.lastIndex;
            if (prefixed || name.toLowerCase() !== 'url' || text[index] !== '(') continue;
            let start = index + 1;
            while (/[ \t\n]/.test(text[start] ?? '')) start++;
            if (text[start] === '"' || text[start] === "'") continue;
            const end = until(start, ')', false);
            out.push(`(${literals.push(text.slice(start, end).trim()) - 1})`);
            index = end + 1;
        }
    }
    return { css: out.join(''), literals, escapedAtRule };
}

const balanced = (text: string) => {
    let rest = text, before: string;
    do { before = rest; rest = rest.replace(/\([^()[\]]*\)|\[[^()[\]]*\]/g, ''); } while (rest !== before);
    return !/[()[\]]/.test(rest);
};
/** 属性值不影响规则结构，换成统一的写法：漏分号、// 注释这类笔误浏览器会跳过，postcss 会报错，不能因此拒绝作品。 */
const simplifyDeclarations = (css: string) => css.replace(/(^|[{};])([^{};]+)(?=[;}])/g, (whole, before: string, body: string) =>
    !body.trim() || body.trimStart().startsWith('@') || !balanced(body) ? whole : before + 'a:0');

/** @import 要加载的地址的域名；认不出来的写「无法识别的地址」。 */
function importHost(params: string, literals: string[]): string {
    const placeholder = /"(\d+)"|url\((\d+)\)/i.exec(params);
    try {
        const host = new URL(unescapeCss(literals[Number(placeholder![1] ?? placeholder![2])]), 'https://relative.invalid').hostname;
        return host && host !== 'relative.invalid' ? host : '无法识别的地址';
    } catch { return '无法识别的地址'; } // 没有地址或地址写错，都按无法识别展示
}

export interface ImportedCssProblem { reason: string; selector?: string }

const selectorKey = (selector: string) => selector.replace(/"\d+"/g, '""').replace(/\s+/g, ' ').trim();
/** 按文字切分就能看见的选择器，也就是作者明写、审核时读得到的那些。 */
const openSelectors = (source: string) => new Set(cssRuleSelectors(source).rules
    .flatMap(({ start, end }) => splitCssSelectors(maskLiterals(source.slice(start, end)).css)).map(selectorKey));

/** tolerated：越界也放行的选择器，只有气泡用。 */
function findProblem(root: Root, category: ImportedCssCategory, tolerated?: Set<string>): ImportedCssProblem | null {
    const name = importedCssName(category);
    const scope = workshopScope(category);
    const visit = (nodes: readonly ChildNode[] | undefined, parent?: ChildNode): ImportedCssProblem | null => {
        for (const node of nodes ?? []) {
            const inRule = parent?.type === 'rule';
            if (node.type === 'decl') {
                // @scope 里直接写的属性作用于范围的根。值里能带大括号的只有写在规则里的自定义属性，
                // 其余（规则外的「--a:b{}」、名字不合法的「-->a:{}」）浏览器当成规则，postcss 会把后面的规则一起吞进值里
                const customProperty = inRule && /^--(?:[\w-]|[^\x00-\x7f])+$/.test(node.prop) && /^\s*:\s*$/.test(node.raws.between ?? '');
                if ((node.value.includes('{') && !customProperty) || (parent?.type === 'atrule' && /^scope$/i.test(parent.name))) return { reason: `此${name}样式的属性写法有误，无法导入` };
            } else if (node.type !== 'comment') {
                if (inRule) return { reason: `此${name}样式包含嵌套规则，无法导入` };
                if (node.type === 'rule') {
                    for (const selector of splitCssSelectors(node.selector).map(item => item.trim()).filter(Boolean)) {
                        if (/&/.test(selector)) return { reason: `此${name}样式包含 & 选择器，无法导入` };
                        // 名字里的非 ASCII 字符和转义出来的符号都算名字，换成下划线，免得范围名后面接一截也被当成到此为止
                        if (!scope.test(selector.replace(/[^\x00-\x7f]/g, '_')) && !tolerated?.has(selectorKey(selector))) return { reason: `此${name}样式包含超出${name}范围的规则，无法导入`, selector };
                    }
                } else if (/^(?:-[a-z]+-)?keyframes$/i.test(node.name)) continue;
                const problem = visit(node.nodes, node);
                if (problem) return problem;
            }
        }
        return null;
    };
    return visit(root.nodes);
}

/** 检查一段外来的 CSS：problem 不为 null 时不能导入；importHosts 是其中 @import 会加载的域名，已去重。 */
export function inspectImportedCss(source: string, category: ImportedCssCategory): { problem: ImportedCssProblem | null; importHosts: string[] } {
    const reject = (reason: string) => ({ problem: { reason }, importHosts: [] });
    if (!source.trim()) return { problem: null, importHosts: [] };
    if (category === 'widgets') {
        const [error] = validateLauncherWidgetCss(source).errors;
        if (error) return reject(error);
    }
    const { css, literals, escapedAtRule } = maskLiterals(source);
    const restore = (text: string) => showEscapes(text.replace(/"(\d+)"/g, (_, index: string) => `"${literals[Number(index)]}"`));
    // 占位后的文本里注释、字符串和地址都已隐去，转义也解开了，剩下的 @import 就是真的规则。不从 postcss 的结果里取：
    // 「<!--」「-->」后面的，和规则外「--a:b{}」后面的 @import，浏览器会加载，postcss 却当成别的内容
    const importHosts = [...new Set(Array.from(css.matchAll(/@import(?![\w-]|[^\x00-\x7f])([^;{}]*)/gi), match => importHost(match[1], literals)))];
    // 白框不限选择器，结构检查拦不住什么，只会误伤写法不规范的旧作品
    if (category === 'whitebox') return { problem: null, importHosts };
    let root: Root;
    try { root = parse(simplifyDeclarations(css)); }
    catch { return reject(`此${importedCssName(category)}样式的括号或大括号不完整，无法导入`); } // 属性已换成占位，解析失败只会是括号没配对
    if (escapedAtRule) return reject(`此${importedCssName(category)}样式的 @ 规则名包含转义字符，无法导入`);
    // 气泡包从来不校验范围，已发布的气泡多数明写了整个聊天界面的规则，一律拒绝会让它们领不下来：明写的放行，藏起来的才拒绝
    const problem = findProblem(root, category, category === 'bubbles' ? openSelectors(source) : undefined);
    return { problem: problem && { ...problem, ...(problem.selector ? { selector: restore(problem.selector).replace(/\s+/g, ' ').slice(0, 60) } : {}) }, importHosts };
}
