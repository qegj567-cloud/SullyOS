import { cssRuleSelectors, maskCssComments, splitCssSelectors } from './cssRuleSelectors';

export const BUBBLE_HOOKS = [
    '.sully-bubble-user', '.sully-bubble-ai', '.sully-bubble-group-first',
    '.sully-bubble-group-last', '.sully-bubble-tail-visible', '.sully-bubble-tail-hidden',
] as const;
export const VOICE_HOOKS = [
    '.sully-voice-bar', '.sully-voice-bar-shell', '.sully-voice-bar-button',
    '.sully-voice-bar-toggle', '.sully-voice-bar-loading', '.sully-voice-bar-placeholder',
    '.sully-voice-bar-transcript', '.sully-voice-bar-wave', '.sully-voice-bar-wave-segment',
] as const;

export const BUBBLE_CSS_HINT = '气泡、语音条或由 :has() 精确限定的气泡外层';
export const BUBBLE_CSS_GUIDE = '气泡和语音条可加 .sully-chat-root 前缀，可用 :is() 或 :where() 合并同类选择器，如 .sully-chat-root :is(.sully-bubble-user, .sully-bubble-ai)。需要装饰气泡外层时可用 .sully-chat-message-content div:has(> div > .sully-bubble-ai) 或其直接子 div。仅修改一侧的语音条时，在前面加上 .sully-chat-message-user（用户）或 .sully-chat-message-ai（角色），如 .sully-chat-message-ai .sully-voice-bar；这两个前缀后面必须直接跟气泡或语音条的选择器。变量写在气泡或语音条上，整页样式请用白框。';

const chatRoot = /^(?:\.sully-chat-root|:where\(\s*\.sully-chat-root\s*\))\s+/;
const messageContent = /^\.sully-chat-message-content\s+/;
// Every alternative must be a bubble hook. A match inside :not(), or one
// bubble mixed with a page-wide alternative in :is(), is not sufficient.
const oneOrMore = (hook: string) =>
    '(?:' + hook + '|:(?:is|where)\\(\\s*' + hook + '(?:\\s*,\\s*' + hook + ')*\\s*\\))';
const hooks = [...BUBBLE_HOOKS, ...VOICE_HOOKS].map(hook => '\\' + hook).join('|');
const bubble = new RegExp('^' + oneOrMore('(?:' + hooks + ')') + '(?=$|[.#:\\[\\s>])');
const wrapper = new RegExp(
    '^\\.sully-chat-message-content\\s+' +
    'div:has\\(\\s*>\\s*div\\s*>\\s*' + oneOrMore(String.raw`\.sully-bubble-(?:user|ai)`) +
    '\\s*\\)(?:\\s*>\\s*div)?(?:::?(?:before|after))?$',
);
// A voice-only message has no bubble class around the bar, so its side is only
// known from the message row. The row itself still belongs to the whitebox.
const side = /^\.sully-chat-message-(?:user|ai)(?=$|[:\[\s>+~])/;
const combinators = ' \t\r\n\f>+~';
/** What follows a user/AI message row, or undefined when the row is not used as an ancestor. */
function afterSide(selector: string): string | undefined {
    if (!side.test(selector)) return;
    const [row] = splitCssSelectors(selector, combinators);
    return selector.slice(row.length).match(/^\s+([^\s>+~][\s\S]*)$/)?.[1];
}
export const isBubbleWrapper = (selector: string) => wrapper.test(selector.replace(chatRoot, ''));

export const BUBBLE_CSS_SCOPE = {
    test(selector: string) {
        const rooted = selector.replace(chatRoot, '');
        const target = (afterSide(rooted) ?? rooted).replace(messageContent, '');
        if (!bubble.test(target)) return isBubbleWrapper(selector);
        // Descendants may address each other, but a sibling of the bubble
        // itself can be a timestamp, a status indicator, etc.
        const [first] = splitCssSelectors(target, combinators);
        return !/^\s*[+~]/.test(target.slice(first.length));
    },
};

/** Render a copy for a group member or an editor panel, never editing stored CSS.
 * In group chats the member class is on the message, below .sully-chat-root.
 * The editor uses its own panel instead of mounting another real chat root.
 * Both sit on the message row itself, so a rule naming the row's side gets the scope on that same element. */
export function scopeBubbleThemeCss(css: string | undefined, scopeSelector: string, mode: 'message' | 'preview' = 'message'): string {
    if (!css?.trim() || !scopeSelector.trim()) return '';
    const chunks: string[] = [];
    let offset = 0;
    for (const { start, end } of cssRuleSelectors(css).rules) {
        const header = css.slice(start, end);
        const scoped = splitCssSelectors(header).map(raw => {
            const selector = maskCssComments(raw).trimStart();
            const leading = raw.slice(0, raw.length - selector.length);
            // Some old themes define variables directly on the chat root.
            // The editor has no real chat root, each preview panel stands in for it.
            if (mode === 'preview' && selector.trimEnd() === '.sully-chat-root') {
                return leading + scopeSelector;
            }
            const root = selector.match(chatRoot)?.[0] || '';
            const scope = mode === 'message' || root.startsWith('.') ? scopeSelector : `:where(${scopeSelector})`;
            const prefix = mode === 'message' ? root : '';
            const rest = raw.slice(leading.length + root.length);
            const row = BUBBLE_CSS_SCOPE.test(selector.trimEnd()) && rest.match(side)?.[0];
            return leading + prefix + (row ? row + scope + rest.slice(row.length) : scope + ' ' + rest);
        });
        chunks.push(css.slice(offset, start), scoped.join(','));
        offset = end;
    }
    return chunks.join('') + css.slice(offset);
}
