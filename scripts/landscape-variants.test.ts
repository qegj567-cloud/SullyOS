import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const variants = (path: string) => [...readFileSync(resolve(__dirname, '..', path), 'utf8')
    .matchAll(/addVariant\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)].map(match => [match[1], match[2]]);

// 聊天的样式预先编译，其余界面在浏览器里现编译；两份配置各写一遍，漏改一边时 short: 会只在一处生效。
it('页面和聊天预编译样式的横屏变体一致', () => {
    const page = variants('index.html');
    expect(page.map(([name]) => name)).toEqual(['short', 'short-kb']);
    expect(variants('scripts/chat-preview.tailwind.cjs')).toEqual(page);
    // 不抬高优先级，用户美化里的同名规则才能盖过它
    for (const [, selector] of page) expect(selector).toMatch(/^:where\(.*\) &$/);
});
