import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import DecorationImage from '../components/appearance/DecorationImage';

it('贴纸的图还没恢复时显示占位块，不渲染空地址的图片', () => {
    const empty = renderToStaticMarkup(createElement(DecorationImage, { content: '', className: 'w-8 h-8' }));
    expect(empty).not.toContain('<img');
    expect(empty).toContain('图片未恢复');
    expect(renderToStaticMarkup(createElement(DecorationImage, { content: 'https://example.test/a.png', className: 'w-8 h-8' }))).toContain('src="https://example.test/a.png"');
    // 外观页的两处都用它
    const source = readFileSync(new URL('../apps/Appearance.tsx', import.meta.url), 'utf8');
    expect(source.match(/<DecorationImage content=\{deco\.content\}/g)).toHaveLength(2);
    expect(source).not.toContain('<img src={deco.content}');
});
