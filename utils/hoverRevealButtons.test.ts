import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// iOS 会把可点卡片上的第一次点按当成悬停：只要有按钮因此浮现，这次点击就不派发，卡片要点两次才打开。
// 悬停浮现的按钮一律写在 [@media(hover:hover)] 里，见 docs/ui-conventions.md「三、控件」。
// 名单里的按钮所在的容器本身不可点，不会吃掉打开动作。
const CONTAINER_NOT_CLICKABLE: Record<string, number> = { 'apps/GameApp.tsx': 4, 'apps/pixelHome/AssetLibrary.tsx': 1 };

const BUTTON_CLASS = /<button\b(?:(?!<\/button|<button)[\s\S]){0,600}?className=(?:"([^"]*)"|\{`([^`]*)`\})/g;
const REVEAL = /(?:^|\s)(?:sm:)?group-hover:(?:opacity-100|flex|block|inline)\b/;

it('可点卡片里的按钮不靠裸悬停浮现', () => {
    const found: Record<string, number> = {};
    for (const root of ['apps', 'components', 'features']) {
        for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' })) {
            if (!name.endsWith('.tsx') || name.endsWith('.test.tsx')) continue;
            const file = join(root, name);
            for (const match of readFileSync(file, 'utf8').matchAll(BUTTON_CLASS)) {
                const classes = match[1] ?? match[2];
                if (REVEAL.test(classes) && !classes.includes('[@media(hover:hover)]')) found[file] = (found[file] ?? 0) + 1;
            }
        }
    }
    expect(found).toEqual(CONTAINER_NOT_CLICKABLE);
});
