import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// 白框编辑器和提示音编辑器挂在聊天装扮的弹层里，原生 alert / prompt / confirm 在 iOS 全屏 PWA 里会打断操作且不跟主题，
// 一律用应用内的 toast、行内输入框或确认弹窗。这里钉住源码，防止原生对话框回流。
const files = ['components/chat/ChromeCssEditor.tsx', 'components/chat/CssCodeEditor.tsx', 'components/chat/WhiteboxSoundEditor.tsx'];

describe('白框编辑器不用原生对话框', () => {
    it.each(files)('%s 不调用 alert / prompt / confirm', (file) => {
        const source = readFileSync(resolve(__dirname, '..', file), 'utf8');
        expect(source).not.toMatch(/(?:^|[^\w.])(?:window\.)?(?:alert|prompt|confirm)\s*\(/m);
    });
});
