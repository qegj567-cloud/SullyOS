import { describe, expect, it } from 'vitest';
import { parseLegalInline, parseLegalMarkdown } from './legalMarkdown';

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
