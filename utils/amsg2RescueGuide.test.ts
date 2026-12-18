import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { parseLegalMarkdown } from './legalMarkdown';

// 指引和协议共用一个极简解析器：反引号、编号列表、链接会原样露在页面上（docs/amsg2-rescue.md）。
const source = readFileSync(new URL('../docs/amsg2-rescue-guide.md', import.meta.url), 'utf8');

it('救援模式指引只用应用内阅读页支持的写法', () => {
  for (const line of source.split('\n')) {
    expect(line).not.toMatch(/`|\[[^\]]*\]\(|^\s*\d+\.\s|^\s*[*+]\s|^#{4,}|^>/);
  }
  const headings = parseLegalMarkdown(source).filter(block => block.type === 'heading');
  expect(headings.map(h => h.content.map(part => part.text).join(''))).toContain('第二步：设一个救援口令');
});

it('指引里的变量名、页面路径和导回入口与代码一致', () => {
  expect(source).toContain('AMSG_RESCUE_TOKEN');
  expect(source).toContain('/rescue');
  expect(readFileSync(new URL('../worker/amsg/src/rescue.ts', import.meta.url), 'utf8')).toContain('开始导出');
  expect(source).toContain('开始导出');
  expect(readFileSync(new URL('../apps/Settings.tsx', import.meta.url), 'utf8')).toContain('从其他网址 / App 迁入独立用户');
  expect(source).toContain('从其他网址 / App 迁入独立用户');
  expect(readFileSync(new URL('./cfProvision.ts', import.meta.url), 'utf8')).toContain("AMSG_SCRIPT_NAME = 'sullyos-amsg'");
  expect(source).toContain('sullyos-amsg');
});
