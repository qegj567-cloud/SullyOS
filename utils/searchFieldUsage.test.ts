/**
 * 回归守卫：搜本机内容的输入框一律用 components/os/SearchField.tsx。
 * 手写的输入框会在输入法组字期间按半截拼音筛选，也容易漏掉清空键和全角匹配。
 */
import { expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..');
const EXEMPT = new Set([
  'components/os/SearchField.tsx',
  'apps/BrowserApp.tsx', // 网址栏
  'apps/music/MusicUI.tsx', // 搜网易云，按回车才请求
  'components/luckin/LuckinMiniApp.tsx', // 搜门店和商品，按回车才请求
  'components/chat/CssCodeEditor.tsx', // 代码里的空格有意义，自带逐处跳转
]);

it('搜索输入框都用公共的 SearchField', () => {
  const offenders: string[] = [];
  for (const dir of ['apps', 'components', 'features']) {
    for (const name of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      const file = join(dir, name);
      if (!file.endsWith('.tsx') || EXEMPT.has(file)) continue;
      const source = readFileSync(join(ROOT, file), 'utf8');
      // 标签里的箭头函数带 >，属性只看到下一个标签开头为止
      for (const [tag] of source.matchAll(/<input\b[^<]*/g)) {
        if (/type="search"|(?:placeholder|aria-label)=(?:"|'|\{[^}]*['"`])(?:模糊)?(?:搜索|查找|筛选)/.test(tag)) offenders.push(`${file}: ${tag.slice(0, 80)}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});
