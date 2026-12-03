import {describe, expect, it} from 'vitest';
import {parsePersonaMarkdown} from './novelUtils';

// 深度分析存下的档案长这样：标题 + 模型正文 + 分隔线 + 斜体生成日期
const deepPersona = `### 角色甲 的创作人格档案（AI深度分析）

写作能力: 熟练 - 有自己的节奏

语言风格: 书面语 - 偏克制

---
*分析生成于: 2026/12/2*`;

describe('parsePersonaMarkdown', () => {
    it('不把分隔线和斜体星号当正文显示', () => {
        const sections = parsePersonaMarkdown(deepPersona);
        const lines = sections.flatMap(sec => [sec.title, ...sec.content]);
        expect(lines).not.toContain('--');
        expect(lines.some(line => line.includes('*'))).toBe(false);
        expect(sections.find(sec => sec.title === '分析生成于')?.content).toEqual(['2026/12/2']);
    });

    it('加粗小标题照常拆成分区', () => {
        const sections = parsePersonaMarkdown('**核心性格**: 冷静\n**笔触**: 简洁');
        expect(sections.map(sec => [sec.title, sec.content])).toEqual([['核心性格', ['冷静']], ['笔触', ['简洁']]]);
    });
});
