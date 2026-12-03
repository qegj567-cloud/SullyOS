import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// twemoji 的图片文件名会去掉变体选择符 fe0f（带 200d 的组合表情除外），
// 写成 2601-fe0f.png 会 404，贴纸面板里就露出裂图。
describe('交换日记默认贴纸', () => {
    it('twemoji 文件名不带 fe0f', () => {
        const source = readFileSync(path.resolve(__dirname, '../../apps/JournalApp.tsx'), 'utf8');
        const codepoints = [...source.matchAll(/twemojiUrl\('([0-9a-f-]+)'\)/g)].map(m => m[1]);
        expect(codepoints.length).toBeGreaterThan(0);
        const broken = codepoints.filter(cp => cp.split('-').includes('fe0f') && !cp.includes('200d'));
        expect(broken).toEqual([]);
    });
});
