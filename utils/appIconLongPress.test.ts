import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// 图标里的图要是能接触摸，手机上长按会弹出系统的图片菜单，进不了桌面整理模式。
it('桌面图标里的每张图都不接触摸', () => {
  const source = readFileSync(new URL('../components/os/AppIcon.tsx', import.meta.url), 'utf8');
  const images = source.match(/<img\b[\s\S]*?\/>/g) ?? [];
  expect(images.length).toBeGreaterThan(0);
  for (const image of images) expect(image).toContain('pointer-events-none');
});
