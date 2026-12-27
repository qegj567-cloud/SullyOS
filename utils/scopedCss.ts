// 限定作用域的用户自定义 CSS 校验 —— 气泡工坊（.sully-bubble-*）与心象卡片（.sully-psyche*）共用。
// 注意：这是编辑期软校验（语法检查 + 选择器作用域白名单），不做 XSS 级安全过滤；
// 注入端仍是原样 <style>，作用域白名单只为防止用户样式外溢污染整个应用。

import {cssRuleSelectors,splitCssSelectors} from './cssRuleSelectors';
export type CssValidationResult = {
    isValid: boolean;
    errors: string[];
    errorLines: number[];
    importantCount: number;
};

export const findLineNumberByIndex = (input: string, index: number) => input.slice(0, index).split('\n').length;

const extractLineFromErrorMessage = (message: string) => {
    const lineMatch = message.match(/line\s*(\d+)/i);
    return lineMatch ? parseInt(lineMatch[1], 10) : null;
};

/** 由「类名（不带点）→ 中文说明」的清单得到查表函数，传入时带不带开头的点都可以；没有登记的类名返回 undefined。 */
export const classDescriber = (labels: Readonly<Record<string, string>>) => (className: string): string | undefined => {
    const name = className.replace(/^\./, '');
    return Object.prototype.hasOwnProperty.call(labels, name) ? labels[name] : undefined;
};

/**
 * @param scope 非 @ 规则的每个选择器都要通过的作用域检查
 * @param scopeHint     报错文案里展示给用户看的作用域说明（如「.sully-bubble-user / .sully-bubble-ai」）
 */
export const validateScopedCss = (css: string, scope: Pick<RegExp, 'test'>, scopeHint: string): CssValidationResult => {
    const source = css || '';
    const errors: string[] = [];
    const errorLines: number[] = [];
    const pushError = (message: string, line?: number | null) => {
        errors.push(message);
        if (line && !Number.isNaN(line)) {
            errorLines.push(line);
        }
    };

    const importantCount = (source.match(/!important/g) || []).length;
    if (!source.trim()) {
        return { isValid: true, errors: [], errorLines: [], importantCount };
    }

    // Minimal syntax check 1: browser parser
    try {
        if (typeof CSSStyleSheet !== 'undefined') {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(source);
        }
    } catch (error: any) {
        pushError(`CSS 语法错误：${error?.message || '请检查语法。'}`, extractLineFromErrorMessage(error?.message || ''));
    }

    // Minimal syntax check 2: brace balance
    const parsed=cssRuleSelectors(source);
    parsed.extra.forEach(index=>pushError('发现多余的 `}`，请检查大括号闭合。',findLineNumberByIndex(source,index)));
    parsed.unclosed.forEach(index=>pushError('存在未闭合的 `{`，请补全规则块。',findLineNumberByIndex(source,index)));

    // A CSS comment between adjacent simple selectors is not a descendant combinator.
    // Keep error locations tied to the original, unmodified source.
    for (const rule of parsed.rules) {
        const selectorGroup = source.slice(rule.start, rule.end).replace(/\/\*[\s\S]*?\*\//g, '').trim();
        {
            const selectorList = splitCssSelectors(selectorGroup).map(item => item.trim()).filter(Boolean);
            selectorList.forEach(selector => {
                // @keyframes 的内部步骤也会被上面的轻量 ruleRegex 读成普通“选择器”。
                // 它们不访问 DOM，不属于作用域外溢，应该放行；真正的语法仍由
                // CSSStyleSheet.replaceSync / 大括号检查负责。
                if (/^(?:from|to|\d+(?:\.\d+)?%)$/i.test(selector)) return;
                if (!scope.test(selector)) {
                    pushError(
                        `选择器 \`${selector}\` 超出限定范围，仅允许以 ${scopeHint} 开头。`,
                        findLineNumberByIndex(source, rule.start)
                    );
                }
            });
        }
    }

    return {
        isValid: errors.length === 0,
        errors,
        errorLines,
        importantCount
    };
};

/** Parse without applying the stylesheet to the live app, even briefly. */
const countCssRules = (css: string) => {
    if (typeof CSSStyleSheet !== 'undefined' && typeof CSSStyleSheet.prototype.replaceSync === 'function') {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        return sheet.cssRules.length;
    }
    const style = document.createElement('style');
    style.media = 'not all';
    style.textContent = css;
    try {
        document.head.appendChild(style);
        return style.sheet?.cssRules?.length ?? 0;
    } finally {
        style.remove();
    }
};

export const runCssRenderabilityCheck = (css: string, validation: CssValidationResult) => {
    if (!validation.isValid) {
        return {
            ok: false,
            message: `CSS 不可渲染：第 ${validation.errorLines[0] || '?'} 行附近存在错误，请先修复。`
        };
    }

    if (!css.trim()) {
        return { ok: true, message: '' };
    }

    try {
        if (countCssRules(css) === 0) {
            return { ok: false, message: 'CSS 未生成有效规则，请确认语法和选择器。' };
        }
    } catch (error: any) {
        return { ok: false, message: `CSS 渲染检查失败：${error?.message || '未知错误。'}` };
    }

    return { ok: true, message: '' };
};
