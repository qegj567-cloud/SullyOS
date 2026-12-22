// 只在模型因长度停笔时使用。允许对象在任意字段处中断，但一组编号或台词
// 必须真的写到了 ] 才算交付。内容校验仍由 allocate、parseShop 等各自负责。
export function completeFields(raw: string): Record<string, unknown> | null {
    let text = raw.trim();
    if (text.startsWith('```')) {
        text = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    }
    if (!text.startsWith('{')) return null;
    let i = 0;
    const invalid = new SyntaxError('Invalid Christmas response');
    function peek() {
        while (i < text.length && /[ \t\r\n]/.test(text[i])) i++;
        return text[i];
    }

    // 未闭合的引号不能改写成完整句子，尤其不能吞掉后续看起来像键名的文字。
    function readString(): string | undefined {
        const start = i;
        if (text[i++] !== '"') throw invalid;
        while (i < text.length) {
            const c = text[i++];
            if (c === '"') return JSON.parse(text.slice(start, i));
            if (c < ' ') throw invalid;
            if (c === '\\' && i < text.length) {
                const esc = text[i++];
                if (esc === 'u') {
                    const digits = text.slice(i, i + 4);
                    if (/[^0-9a-f]/i.test(digits)) throw invalid;
                    i += digits.length;
                } else if (!'"\\/bfnrt'.includes(esc)) throw invalid;
            }
        }
    }

    function readList(): string[] | undefined {
        i++;
        const list: string[] = [];
        if (peek() === ']') { i++; return list; }
        while (i < text.length) {
            const value = readString();
            if (value === undefined || !peek()) return;
            list.push(value);
            const sep = text[i++];
            if (sep === ']') return list;
            if (sep !== ',') throw invalid;
            peek();
        }
    }

    function readObject(depth: number): Record<string, unknown> | undefined {
        if (depth > 4) throw invalid;
        i++;
        const fields: Record<string, unknown> = {};
        if (peek() === '}') { i++; return fields; }
        while (i < text.length) {
            const key = readString();
            if (key === undefined) break;
            if (['__proto__', 'constructor', 'prototype'].includes(key) ||
                Object.prototype.hasOwnProperty.call(fields, key)) throw invalid;
            if (!peek()) break;
            if (text[i++] !== ':') throw invalid;
            const first = peek();
            if (!first) break;
            const value = first === '{' ? readObject(depth + 1) : first === '[' ? readList() : readString();
            if (value === undefined) break;
            fields[key] = value;
            if (!peek()) break;
            const sep = text[i++];
            if (sep === '}') return fields;
            if (sep !== ',') throw invalid;
            peek();
        }
        // 未闭合且没有任何完整子字段时，连外层的店名也不补。
        return Object.keys(fields).length ? fields : undefined;
    }

    try {
        const result = readObject(1);
        return peek() ? null : result ?? null;
    } catch {
        return null;
    }
}
