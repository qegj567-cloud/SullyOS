import { parse, type Rule } from 'postcss';
import halo from '../presets/chat/silver-halo-backdrop.generated.json';
import haloTextSpacing from '../presets/chat/silver-halo-spacing.css?raw';
import { cssSelectorSubject, splitCssSelectors } from './cssRuleSelectors';

// Old Silver Halo copies look for buttons under every div, then style an
// unqualified first/last child. In Chromium even unrelated SVG insertions
// can invalidate the entire page. Match only the known transfer row selector.
const oldTransferRow = /(\.sully-chat-transfer-detail-body\s*>\s*div):not\(\s*:has\(\s*button\s*\)\s*\)/g;
// Installed whiteboxes keep their own CSS. Insert beside the stock rules so
// later personal edits retain their order. Skip edited layouts and new copies.
const haloBody = '.sully-chat-root :is(.sully-bubble-ai,.sully-bubble-user) > .select-text { font-size: inherit; line-height: inherit; }';
function adaptHaloTextSpacing(css: string): string {
    if (css.includes('--halo-time-height:') || !css.includes(haloBody) ||
        !css.includes('--halo-message-gap: clamp(8px,calc(22 * var(--halo-v)),14px)') ||
        !css.includes('max(calc(90 * var(--halo-v)),calc(7.86cqw + 14px))') ||
        !css.includes('max(calc(74 * var(--halo-v)),calc(7.01cqw + 10px))') ||
        !css.includes('max(calc(78 * var(--halo-v)),calc(74 * var(--halo-u) + 14px))') ||
        !css.includes('margin-bottom: calc(40 * var(--halo-v))')) return css;
    return css.replace(haloBody, haloBody + '\n' + haloTextSpacing);
}
const inputScope = /\.sully-chat-(?:inputbar|input-wrap|composer)\b/;
const voiceSelector = /sully-chat-voice-button|aria-label\s*[*^$|~]?=\s*["']?语音输入/;
const excludeVoice = ':not(:where(.sully-chat-voice-button, .sully-chat-voice-button *))';
const placementOrVisibility = /^(?:display|visibility|opacity|position|inset(?:-.+)?|top|right|bottom|left|transform(?:-.+)?|translate|rotate|scale|grid(?:-.+)?|order|flex(?:-.+)?|(?:min-|max-)?(?:width|height)|margin(?:-.+)?|padding(?:-.+)?|overflow(?:-.+)?|clip(?:-path)?|pointer-events|content)$/;

/** Rendering only: never write compatibility rules back to saved/shared CSS.
 * Legacy input rules predate the microphone. Explicit voice styling wins;
 * broad old rules keep targeting the pre-existing controls and decorations.
 */
export function resolveChatInputCss(css: string, hasInlineVoice = true): string {
    const fixInput = hasInlineVoice && inputScope.test(css);
    const legacyHaloInput = fixInput && css.includes('var(--halo-input)') && !css.includes('--halo-mic-shift:');
    const fixTransfer = css.includes('.sully-chat-transfer-detail-body') && css.includes(':has(');
    const fixHaloHeight = css.includes('--halo-v:') && css.includes('100cqh');
    if (!fixInput && !fixTransfer && !fixHaloHeight) return css;
    try {
        const root = parse(fixHaloHeight ? adaptHaloTextSpacing(css) : css);
        if (fixHaloHeight) {
            // Only the original Silver Halo design scale uses this denominator.
            // Do not freeze authored layout heights or unrelated container units.
            root.walkDecls('--halo-v', decl => {
                decl.value = decl.value.replace(/\b100cqh(?=\s*\/\s*1670\b)/g, 'var(--sully-halo-height, 100cqh)');
            });
            // Only prepaint the original gradients. Keep the vector lines
            // between them sharp, including any custom --halo-orbits.
            root.walkDecls('background', decl => {
                if (decl.parent?.type !== 'rule' || decl.parent.selector.trim() !== '.sully-chat-root' ||
                    !decl.value.includes('var(--halo-orbits)') || decl.value.replace(/\s+/g, ' ') !== halo.stack) return;
                const size = ' top center / 100% max(100%, var(--sully-halo-height, 100%)) no-repeat';
                decl.value = 'url("' + halo.front + '")' + size + ', var(--halo-orbits)' + size +
                    ', url("' + halo.back + '")' + size + ' #eae9f2';
            });
        }
        const rules: Rule[] = [];
        root.walkRules(rule => { rules.push(rule); });
        for (const rule of rules) {
            if (fixTransfer && rule.selector.includes('.sully-chat-transfer-detail-body')) {
                rule.selector = rule.selector.replace(oldTransferRow, '$1:not(.sully-chat-transfer-detail-actions)');
            }
            if (!fixInput) continue;
            // Old Silver Halo installations retain the input artwork even if their text layout was edited.
            if (legacyHaloInput && rule.selector.trim() === '.sully-chat-root .sully-chat-input-wrap' &&
                rule.nodes.some(n => n.type === 'decl' && n.prop === 'background' && n.value.includes('var(--halo-input)'))) {
                rule.append({ prop: '--halo-mic-shift', value: '4px' });
            }
            const selectors = splitCssSelectors(rule.selector).map(s => s.trim());
            const blockWraps = selectors.filter(s => !voiceSelector.test(s) && /\.sully-chat-input-wrap$/.test(s));
            const block = rule.nodes.some(n => n.type === 'decl' && n.prop === 'display' && /^(?:inline-)?block$/i.test(n.value.trim()));
            const canDisplaceOrHide = rule.nodes.some(n => n.type === 'decl' && (placementOrVisibility.test(n.prop)
                || /^(?:color|fill|stroke)$/.test(n.prop) && n.value.trim() === 'transparent'));
            rule.selector = selectors.map(selector => {
                if (!inputScope.test(selector) || voiceSelector.test(selector)) return selector;
                // Before voice input, the textarea's next button was emoji.
                selector = selector.replace(/\btextarea(\.sully-chat-textarea)?\s*\+\s*button\b/g,
                    'textarea$1 ~ button:where(.sully-chat-emoji-button)');
                // Pure palette rules can safely color the new control too.
                if (!canDisplaceOrHide) return selector;
                const at = cssSelectorSubject(selector).pseudo;
                return selector.slice(0, at) + excludeVoice + selector.slice(at);
            }).join(',\n');
            if (block && blockWraps.length) {
                // Only block wrappers need horizontal flow. display:contents /
                // grid themes must retain their original placement and sizing.
                const layout = rule.clone({ selector: blockWraps.map(s => `${s}:has(.sully-chat-voice-button)`).join(',\n'), nodes: [] });
                layout.append({ prop: 'display', value: 'flex', important: true });
                rule.after(layout);
            }
        }
        return root.toString();
    } catch {
        // A broken author stylesheet must not prevent the chat from opening.
        return css;
    }
}
