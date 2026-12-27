/**
 * 协议正文（legal/*.md）的极小 Markdown 解析，只认正文用到的写法：
 * `#`～`###` 标题、段落、`- ` 无序列表（每多缩进 2 个空格嵌套一层）、`**加粗**`。其余原样当文字显示。
 */

export interface LegalInline { text: string; bold: boolean }

/** 每项是一段行内文字；有子项时，子列表接在这一项的最后。 */
export interface LegalList { type: 'list'; items: (LegalInline | LegalList)[][] }

export type LegalBlock =
    | { type: 'heading'; level: 1 | 2 | 3; content: LegalInline[] }
    | { type: 'paragraph'; content: LegalInline[] }
    | LegalList;

/** `**…**` 之间的是加粗；没配对的星号留作文字。 */
export function parseLegalInline(text: string): LegalInline[] {
    return text.split(/\*\*(.+?)\*\*/).map((part, i) => ({ text: part, bold: i % 2 === 1 })).filter(part => part.text);
}

// 段内换行：两边都是英文字符时补一个空格，中文之间直接接上。
const joinLines = (lines: string[]) =>
    lines.reduce((joined, line) => joined && /[\x21-\x7e]$/.test(joined) && /^[\x21-\x7e]/.test(line) ? `${joined} ${line}` : joined + line, '');

interface ListLine { depth: number; text: string }

// 后面连续缩进更深的行都归前一项。只比深浅、不看差几层，所以一下多缩进几层也只嵌套一层。
function nestList(lines: ListLine[]): LegalList {
    const items: LegalList['items'] = [];
    for (let i = 0; i < lines.length;) {
        let end = i + 1;
        while (end < lines.length && lines[end].depth > lines[i].depth) end++;
        const children = lines.slice(i + 1, end);
        items.push([...parseLegalInline(lines[i].text), ...(children.length ? [nestList(children)] : [])]);
        i = end;
    }
    return { type: 'list', items };
}

export function parseLegalMarkdown(source: string): LegalBlock[] {
    const blocks: LegalBlock[] = [];
    let paragraph: string[] = [];
    let list: ListLine[] = [];
    const flush = () => {
        if (paragraph.length) blocks.push({ type: 'paragraph', content: parseLegalInline(joinLines(paragraph)) });
        if (list.length) blocks.push(nestList(list));
        paragraph = [];
        list = [];
    };
    for (const raw of source.split(/\r?\n/)) {
        const line = raw.trim();
        const heading = /^(#{1,3})\s+(.+)$/.exec(line);
        const item = /^-\s+(.+)$/.exec(line);
        if (!line) flush();
        else if (heading) {
            flush();
            blocks.push({ type: 'heading', level: heading[1].length as 1 | 2 | 3, content: parseLegalInline(heading[2]) });
        } else if (item) {
            if (paragraph.length) flush();
            list.push({ depth: Math.floor(raw.search(/[^ ]/) / 2), text: item[1] });
        } else {
            if (list.length) flush();
            paragraph.push(line);
        }
    }
    flush();
    return blocks;
}
