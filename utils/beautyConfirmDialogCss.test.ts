import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// jsdom 不排版，只能钉住样式规则：卡片的 max-h-full 在 iOS WebKit 的 <dialog> 里会算成 0 高，确认框只剩灰色背景
describe('BeautyConfirmDialog 样式', () => {
    it('卡片在 <dialog> 里取消百分比限高', () => {
        const css = readFileSync(new URL('../components/share/BeautyConfirmDialog.css', import.meta.url), 'utf8');
        expect(css).toMatch(/\.beauty-confirm-card\[open\]>\*\{max-height:none\}/);
    });
});
