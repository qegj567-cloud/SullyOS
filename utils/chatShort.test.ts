import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('components/chat/chatShort.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));

describe('聊天的横屏样式', () => {
    it('每条规则都只在横过来的手机生效，竖屏不受影响', () => {
        expect(rules.length).toBeGreaterThan(10);
        for (const { selector } of rules) {
            // 按最外层逗号拆开，每一支都要带限定
            let depth = 0;
            const parts = [...selector].reduce<string[]>((list, char) => {
                if (char === '(') depth += 1;
                if (char === ')') depth -= 1;
                if (char === ',' && depth === 0) list.push('');
                else list[list.length - 1] += char;
                return list;
            }, ['']);
            for (const part of parts) expect(part.trim()).toMatch(/^:where\(html\[data-sully-short\]/);
        }
    });

    it('收紧顶栏时跳过写过白框的聊天', () => {
        const header = rules.filter(rule => rule.selector.endsWith('.sully-chat-header'));
        expect(header).toHaveLength(1);
        expect(header[0].selector).toContain(':not([data-sully-own-chrome])');
    });

    it('弹出键盘时顶栏整条收起，隐藏写在作品 CSS 碰不到的外层', () => {
        const shell = readFileSync('components/chat/ChatHeaderShell.tsx', 'utf8');
        expect(shell).toMatch(/<div className="shrink-0 z-30 sticky top-0 short-kb:hidden">/);
    });
});
