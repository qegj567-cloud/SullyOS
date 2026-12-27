/**
 * 美化作品的 CSS 检查（纯函数），导入和分享用同一份。什么时候查、白框为什么不查范围，见 docs/beauty-share.md「导入时的检查」。
 *
 * validateScopedCss 按文字切分选择器，嵌套规则、多余括号、字符串断行、转义的 @ 规则名都能让它看漏规则。
 * 这里先按浏览器的分词方式把字符串、url()、注释和转义换成不影响结构的占位（cssLiterals.ts），再交给 postcss 解析，两边看到的规则就是同一份。
 */
import { parse, type ChildNode, type Root } from 'postcss';
import { cssRuleSelectors, splitCssSelectors } from './cssRuleSelectors';
import { bracketsBalanced, maskLiterals, showEscapes, unescapeCss } from './cssLiterals';
import { DECORATION_WORKSHOPS, workshopScope, type DecorationWorkshop } from './decorationWorkshop';
import { validateLauncherWidgetCss } from './launcherWidgetCss';

export type ImportedCssCategory = Exclude<DecorationWorkshop, 'sound'> | 'widgets';
export const importedCssName = (category: ImportedCssCategory) => category === 'widgets' ? '组件' : DECORATION_WORKSHOPS.find(([id]) => id === category)![1];

/** 属性值不影响规则结构，换成统一的写法：漏分号、// 注释这类笔误浏览器会跳过，postcss 会报错，不能因此拒绝作品。 */
const simplifyDeclarations = (css: string) => css.replace(/(^|[{};])([^{};]+)(?=[;}])/g, (whole, before: string, body: string) =>
    !body.trim() || body.trimStart().startsWith('@') || !bracketsBalanced(body) ? whole : before + 'a:0' + body.replace(/[^\n]+/g, ''));

/** @import 要加载的地址的域名；认不出来的写「无法识别的地址」。 */
function importHost(params: string, literals: string[]): string {
    const placeholder = /"(\d+)"|url\((\d+)\)/i.exec(params);
    try {
        const host = new URL(unescapeCss(literals[Number(placeholder![1] ?? placeholder![2])]), 'https://relative.invalid').hostname;
        return host && host !== 'relative.invalid' ? host : '无法识别的地址';
    } catch { return '无法识别的地址'; } // 没有地址或地址写错，都按无法识别展示
}

export interface ImportedCssProblem { reason: string; selector?: string }
/** 给用户看的整句。选择器属于作品内容，不进日志。 */
export const importedCssProblemText = ({ reason, selector }: ImportedCssProblem) => selector ? `${reason}：${selector}` : reason;

const selectorKey = (selector: string) => selector.replace(/"\d+"/g, '""').replace(/\s+/g, ' ').trim();
/** 按文字切分就能看见的选择器和它出现的次数，也就是作者明写、审核时读得到的那些。 */
function openSelectors(source: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const { start, end } of cssRuleSelectors(source).rules) {
        for (const selector of splitCssSelectors(maskLiterals(source.slice(start, end)).css).map(selectorKey)) counts.set(selector, (counts.get(selector) ?? 0) + 1);
    }
    return counts;
}

/** tolerated：越界也放行的选择器，明写几条就放行几条，否则先明写一条空的 html{} 就能再藏一条。只有气泡用。 */
function findProblem(root: Root, name: string, scopes: ReadonlyArray<Pick<RegExp, 'test'>>, tolerated?: Map<string, number>): ImportedCssProblem | null {
    const tolerate = (selector: string) => {
        const left = tolerated?.get(selectorKey(selector)) ?? 0;
        if (left) tolerated!.set(selectorKey(selector), left - 1);
        return left > 0;
    };
    const visit = (nodes: readonly ChildNode[] | undefined, parent?: ChildNode, scoped = false): ImportedCssProblem | null => {
        for (const node of nodes ?? []) {
            const inRule = parent?.type === 'rule';
            if (node.type === 'decl') {
                // @scope 里直接写的属性作用于范围的根，外面再套 @media、@supports、@layer 也一样（WebKit 接受，Chrome 159 忽略）。值里能带大括号的只有写在规则里的自定义属性，
                // 其余（规则外的「--a:b{}」、名字不合法的「-->a:{}」）浏览器当成规则，postcss 会把后面的规则一起吞进值里
                const customProperty = inRule && /^--(?:[\w-]|[^\x00-\x7f])+$/.test(node.prop) && /^\s*:\s*$/.test(node.raws.between ?? '');
                if ((node.value.includes('{') && !customProperty) || (scoped && !inRule && !(parent?.type === 'atrule' && /^font-face$/i.test(parent.name)))) return { reason: `此${name}样式的属性写法有误，无法导入` };
            } else if (node.type !== 'comment') {
                // 写出外层规则的选择器：里面那条往往只是 &:hover 或 @media，不好定位
                if (parent?.type === 'rule') return { reason: `此${name}样式包含嵌套规则，无法导入`, selector: parent.selector };
                if (node.type === 'rule') {
                    for (const selector of splitCssSelectors(node.selector).map(item => item.trim()).filter(Boolean)) {
                        if (/&/.test(selector)) return { reason: `此${name}样式包含 & 选择器，无法导入`, selector };
                        // 名字里的非 ASCII 字符和转义出来的符号都算名字，换成下划线，免得范围名后面接一截也被当成到此为止
                        const plain = selector.replace(/[^\x00-\x7f]/g, '_');
                        if (scopes.some(scope => scope.test(plain)) || tolerate(selector)) continue;
                        // 多写一个右括号时「选择器」只剩括号本身，列出来没有意义
                        return bracketsBalanced(selector) ? { reason: `此${name}样式包含超出${name}范围的规则，无法导入`, selector } : { reason: `此${name}样式的括号有误，无法导入` };
                    }
                } else if (/^(?:-[a-z]+-)?keyframes$/i.test(node.name)) continue;
                const problem = visit(node.nodes, node, scoped || (node.type === 'atrule' && /^scope$/i.test(node.name)));
                if (problem) return problem;
            }
        }
        return null;
    };
    return visit(root.nodes);
}

/** 检查一段外来的 CSS：problem 不为 null 时不能导入；importHosts 是其中 @import 会加载的域名，已去重。also：范围还可以是另一类（头像框和聊天背景写在同一段里）。 */
export function inspectImportedCss(source: string, category: ImportedCssCategory, also?: ImportedCssCategory): { problem: ImportedCssProblem | null; importHosts: string[] } {
    const name = [category, also].filter(item => item !== undefined).map(importedCssName).join('和');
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
    catch (error) {
        // 括号没配对，或者夹着 Markdown 代码围栏、--> 这类不是 CSS 的内容。postcss 会把认不出的词拼进原因里，去掉再记
        const { reason, line } = error as { reason?: string; line?: number };
        console.warn(`[美化样式] ${name}样式解析失败：第 ${line ?? '?'} 行，${String(reason ?? (error as Error)?.name).replace(/^(Unknown word)[\s\S]*/, '$1')}`);
        return reject(`此${name}样式的格式有误，无法导入`);
    }
    if (escapedAtRule) return reject(`此${name}样式的 @ 规则名包含转义字符，无法导入`);
    // 气泡包从来不校验范围，已发布的气泡多数明写了整个聊天界面的规则，一律拒绝会让它们领不下来：明写的放行，藏起来的才拒绝
    const problem = findProblem(root, name, [category, also].filter(item => item !== undefined).map(workshopScope), category === 'bubbles' ? openSelectors(source) : undefined);
    return { problem: problem && { ...problem, ...(problem.selector ? { selector: restore(problem.selector).replace(/\s+/g, ' ').slice(0, 60) } : {}) }, importHosts };
}
