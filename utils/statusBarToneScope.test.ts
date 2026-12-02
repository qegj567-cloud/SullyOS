// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');

// 从 index.html 按字色值取出对应规则的选择器（按出现顺序），在真实 DOM 上判断它认不认
const selectorsFor = (color: string) =>
    [...indexHtml.matchAll(/(html:has\([^{]*\))\s*\{\s*--sully-statusbar-fg:\s*([^;]+);/g)]
        .filter(m => m[2].trim() === color)
        .map(m => m[1]);

// 模拟浏览器层叠：几条规则优先级相同，后写的赢；都不命中时返回 null（回退到桌面字色）
const resolvedColor = () => {
    let color: string | null = null;
    for (const m of indexHtml.matchAll(/(html:has\([^{]*\))\s*\{\s*--sully-statusbar-fg:\s*([^;]+);/g)) {
        if (document.documentElement.matches(m[1])) color = m[2].trim();
    }
    return color;
};

const mount = (appId: string, inner = '') => {
    document.body.innerHTML = `<div data-sully-foreground-app="${appId}">${inner}</div>`;
};

describe('状态栏字色声明只认前台 App', () => {
    it('前台容器外的 data-statusbar-tone 不改状态栏，容器里的才生效', () => {
        const [lightSelector] = selectorsFor('#fff');
        document.body.innerHTML = '<div data-sully-foreground-app="launcher"></div><div class="widget"><div data-statusbar-tone="light"></div></div>';
        expect(document.documentElement.matches(lightSelector)).toBe(false);
        document.querySelector('[data-sully-foreground-app]')!.innerHTML = '<header data-statusbar-tone="light"></header>';
        expect(document.documentElement.matches(lightSelector)).toBe(true);
    });
});

describe('App 里状态栏默认深字，桌面跟桌面字色', () => {
    it('桌面不命中任何规则，回退到桌面字色', () => {
        mount('launcher');
        expect(resolvedColor()).toBeNull();
    });

    it('进了 App 没声明时是深字', () => {
        mount('settings', '<header></header>');
        expect(resolvedColor()).toBe('#1f2937');
    });

    it('深色顶栏声明 light 时盖过默认深字', () => {
        mount('game', '<header data-statusbar-tone="light"></header>');
        expect(resolvedColor()).toBe('#fff');
    });
});
