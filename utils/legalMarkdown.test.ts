import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseLegalInline, parseLegalMarkdown, type LegalList } from './legalMarkdown';

/** 把解析出的列表还原成「缩进 + 文字」，看层级用。 */
const outline = (list: LegalList, depth = 0): string[] => list.items.flatMap(item => [
    '>'.repeat(depth) + item.map(part => 'items' in part ? '' : part.text).join(''),
    ...item.flatMap(part => 'items' in part ? outline(part, depth + 1) : []),
]);
const outlineOf = (...lines: string[]) =>
    parseLegalMarkdown(lines.join('\n')).map(block => block.type === 'list' ? outline(block) : block.type);

describe('协议正文 Markdown 解析', () => {
    it('标题、段落、列表、加粗各成一块', () => {
        const blocks = parseLegalMarkdown([
            '# 隐私政策',
            '',
            '## 一、我们收集什么',
            '我们**不接收**你的聊天内容。',
            '联系邮箱 legal@yukine.cc',
            '',
            '### 1. 本机数据',
            '- 聊天记录',
            '- 角色设定',
            '列表后面的段落',
        ].join('\n'));
        expect(blocks).toEqual([
            { type: 'heading', level: 1, content: [{ text: '隐私政策', bold: false }] },
            { type: 'heading', level: 2, content: [{ text: '一、我们收集什么', bold: false }] },
            { type: 'paragraph', content: [
                { text: '我们', bold: false },
                { text: '不接收', bold: true },
                { text: '你的聊天内容。联系邮箱 legal@yukine.cc', bold: false },
            ] },
            { type: 'heading', level: 3, content: [{ text: '1. 本机数据', bold: false }] },
            { type: 'list', items: [[{ text: '聊天记录', bold: false }], [{ text: '角色设定', bold: false }]] },
            { type: 'paragraph', content: [{ text: '列表后面的段落', bold: false }] },
        ]);
    });

    it('多缩进 2 个空格是子项，回到父级缩进接着父级列表', () => {
        expect(parseLegalMarkdown('- 父\n  - **子**项\n- 父二')).toEqual([{ type: 'list', items: [
            [
                { text: '父', bold: false },
                { type: 'list', items: [[{ text: '子', bold: true }, { text: '项', bold: false }]] },
            ],
            [{ text: '父二', bold: false }],
        ] }]);
        expect(outlineOf('- a', '  - b', '    - c', '  - d', '- e')).toEqual([['a', '>b', '>>c', '>d', 'e']]);
    });

    it('不规整的缩进：奇数个空格往下取，跳层只深一层，开头就缩进算最外层', () => {
        expect(outlineOf('- a', ' - b', '   - c', '  - d')).toEqual([['a', 'b', '>c', '>d']]);
        expect(outlineOf('- a', '      - b', '      - c', '  - d')).toEqual([['a', '>b', '>c', '>d']]);
        expect(outlineOf('  - a', '    - b', '- c')).toEqual([['a', '>b', 'c']]);
        expect(outlineOf('- a', '', '  - b')).toEqual([['a'], ['b']]);
    });

    it.each(readdirSync('legal').filter(name => name.endsWith('.md')))('%s 里缩进写的子项都被认成子项', name => {
        const source = readFileSync(`legal/${name}`, 'utf8');
        const lists = parseLegalMarkdown(source).filter(block => block.type === 'list');
        expect(lists.length).toBeGreaterThan(0);
        // 父子之间空了一行、缩进用了 Tab，子项会掉回最外层或变成段落：数量对不上就是正文写坏了
        const nestedCount = (items: unknown[]): number => items.flat().reduce<number>((total, part) =>
            total + (typeof part === 'object' && part !== null && 'items' in part ? (part as { items: unknown[][] }).items.length + nestedCount((part as { items: unknown[][] }).items) : 0), 0);
        expect(lists.reduce((total, list) => total + nestedCount(list.items), 0)).toBe(source.split('\n').filter(line => /^\s+- /.test(line)).length);
    });

    it('英文跨行补空格，中文跨行直接接上', () => {
        const [en, zh] = parseLegalMarkdown('Contact us\nby email\n\n第一行\n第二行');
        expect(en).toEqual({ type: 'paragraph', content: [{ text: 'Contact us by email', bold: false }] });
        expect(zh).toEqual({ type: 'paragraph', content: [{ text: '第一行第二行', bold: false }] });
    });

    it('没配对的星号和 HTML 原样当文字', () => {
        expect(parseLegalInline('a ** b <b>x</b>')).toEqual([{ text: 'a ** b <b>x</b>', bold: false }]);
    });

    it('Windows 换行和空文本', () => {
        expect(parseLegalMarkdown('# 标题\r\n\r\n正文\r\n')).toHaveLength(2);
        expect(parseLegalMarkdown('')).toEqual([]);
    });
});
