type Fields = Record<string, unknown>;
type Part = 'casting'|'opening'|'shops'|'letter'|'window';
function object(value:unknown): value is Fields {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

// 只认明确的外层包装。不能从解释、截断的信或选材计划中搜索某个看似可用的内层对象。
export function nightFields(raw:string, part:Part): Fields | null {
    const start = raw.search(/[{｛]/);
    if (start < 0 || /[\[［]\s*$/.test(raw.slice(0, start))) return null;
    let fields = completeFields(raw.slice(start), true, part);
    if (!fields) return null;
    for (const key of ['result','output','response','data']) {
        if (object(fields[key]) && Object.keys(fields).length === 1) fields = fields[key];
    }
    if (part === 'casting' && object(fields.plan)) return fields.plan;
    if ((part === 'opening' || part === 'shops') && object(fields.shops)) {
        for (const key of ['shop','portrait','cinema','awards','theatre']) {
            if (object(fields.shops[key])) fields[key] ??= fields.shops[key];
        }
    }
    // 部分模型把段落分项交付，或把逐行台词写成一个带换行的字符串。
    if (part === 'letter' && Array.isArray(fields.letter) &&
        fields.letter.every(s => typeof s === 'string' && !/^m\d+$/i.test(s.trim()))) {
        fields.letter = fields.letter.join('\n\n');
    }
    if (part === 'window') {
        if (Array.isArray(fields.choices) && fields.choices.length && fields.choices.every(object)) {
            const texts = fields.choices.map(item => item.text ?? item.choice ?? item.label);
            const echoes = fields.choices.map(item => item.reply ?? item.echo ?? item.response);
            if (texts.every(v => typeof v === 'string')) {
                fields.choices = texts;
                if (fields.replies === undefined && echoes.every(v => typeof v === 'string')) fields.replies = echoes;
            }
        }
        for (const key of ['narration','banter','choices','replies','sketches']) {
            const value = fields[key];
            if (typeof value === 'string') fields[key] = value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
        }
    }
    return fields;
}

const punctuation: Record<string,string> = {'｛':'{','｝':'}','［':'[','］':']','，':',','：':':'};

// 对象可以只交付写完的字段。字符串、数组必须写到结束引号、右括号，
// 不能靠补齐 JSON 猜测正文。业务校验仍交给各批次原有的解析器。
export function completeFields(raw:string, tolerant=false, part?:Part): Fields | null {
    let text = raw.trim();
    if (text.startsWith('```')) {
        text = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    }
    let i = 0;
    const invalid = new SyntaxError('Invalid Christmas response');
    function peek() {
        while (i < text.length && (tolerant ? /\s/ : /[ \t\r\n]/).test(text[i])) i++;
        return tolerant ? punctuation[text[i]] ?? text[i] : text[i];
    }

    // 未闭合的引号不能改写成完整句子，尤其不能吞掉后续看起来像键名的文字。
    function readString(key = false): string | undefined {
        if (tolerant && key && /[a-z_]/i.test(text[i])) {
            const start = i++;
            while (i < text.length && /[\w-]/.test(text[i])) i++;
            return text.slice(start, i);
        }
        const open = text[i++];
        if (open !== '"' && !(tolerant && /['“＂]/.test(open))) throw invalid;
        const close = open === '“' ? '”' : open;
        let value = '"';
        let innerStart = -1;
        while (i < text.length) {
            const c = text[i++];
            if (tolerant && !key && open === '“' && c === open) innerStart = i;
            if (c === close) {
                if (!tolerant || key) return JSON.parse(value + '"');
                const end = i;
                const next = peek();
                const after = text[i+1];
                const quoted = next === close && (!after || /[,，}\]｝］]/.test(after));
                i = end;
                if (innerStart >= 0) {
                    // 不能把缺失结束引号后的 "present": 等下一个字段吞进正文。
                    if (next === ':') {
                        let before = innerStart - 2;
                        while (before >= 0 && /\s/.test(text[before])) before--;
                        if (/[,，]/.test(text[before]) || /^[a-z_][\w-]*$/i.test(text.slice(innerStart,end-1).trim())) throw invalid;
                    }
                    innerStart = -1;
                } else {
                    if (!next || (!quoted && /[,}\]"'“＂]/.test(next))) return JSON.parse(value + '"');
                    if (next === ':') throw invalid;
                    // 成对处理漏转义的引号。内引号之后可以接逗号、停顿或另一句对白，
                    // 仍然要等到真正的外层结束引号。单引号可能只是英文缩写中的撇号。
                    if (!quoted && open !== "'" && open !== '“') innerStart = end;
                }
            }
            if (c === '\\' && i < text.length) {
                const esc = text[i++];
                value += tolerant && esc === "'" ? "'" : '\\' + esc;
                if (esc === 'u') {
                    const digits = text.slice(i, i + 4);
                    if (/[^0-9a-f]/i.test(digits)) throw invalid;
                    value += digits;
                    i += digits.length;
                } else if (!'"\\/bfnrt'.includes(esc) && !(tolerant && esc === "'")) throw invalid;
            } else if (c < ' ') {
                if (!tolerant || !/[\r\n\t]/.test(c)) throw invalid;
                value += JSON.stringify(c).slice(1,-1);
            } else value += c === '"' ? '\\"' : c;
        }
    }

    function readValue(depth:number): unknown {
        const first = peek();
        if (!first) return;
        if (first === '{') return readObject(depth + 1);
        if (first === '[') return readList(depth + 1);
        if (tolerant && /[\w.+-]/.test(first)) {
            const start = i;
            while (i < text.length && /[\w.+-]/.test(text[i])) i++;
            if (!peek()) return;
            // 例如手滑写成 nul，保持为空，后续字段仍可用。
            try { return JSON.parse(text.slice(start, i).trim()); } catch { return null; }
        }
        return readString();
    }

    function readList(depth:number): unknown[] | undefined {
        if (depth > 5) throw invalid;
        i++;
        const list: unknown[] = [];
        if (peek() === ']') { i++; return list; }
        while (i < text.length) {
            const value = tolerant ? readValue(depth) : readString();
            if (value === undefined || !peek()) return;
            list.push(value);
            const sep = peek();
            i++;
            if (sep === ']') return list;
            if (sep !== ',') throw invalid;
            if (peek() === ']' && tolerant) { i++; return list; }
        }
    }

    function readObject(depth: number): Fields | undefined {
        // 兼容 data.plan.letter 下的 {id} 项，同时限制嵌套深度。
        if (depth > (tolerant?5:4)) throw invalid;
        i++;
        const fields: Fields = {};
        const seen = new Set<string>();
        if (peek() === '}') { i++; return fields; }
        while (i < text.length) {
            const original = readString(true);
            if (original === undefined) break;
            const key = tolerant ? original.trim().replace(/^[A-Z]/, c=>c.toLowerCase())
                .replace(/[_-]([a-z])/g, (_,c:string)=>c.toUpperCase()) : original;
            const duplicate = seen.has(key);
            // 选材时的 letter 只是编号列表。回信中同名的正文则不能重复交付。
            const letterBody = key === 'letter' && (part === 'letter' || !part);
            if (['__proto__', 'constructor', 'prototype'].includes(key) ||
                original.trim() === '__proto__' || (duplicate && (!tolerant || letterBody))) throw invalid;
            // 同一字段出现两次时，只保留两次都完整且相同的值。第三次不能覆盖已有冲突。
            const previous = fields[key];
            if (duplicate) delete fields[key];
            seen.add(key);
            const colon = peek();
            if (!colon) break;
            if (colon !== ':') throw invalid;
            i++;
            const first = peek();
            // 某项留空时只让该项校验失败，不牵连同批已经交付的店铺。
            const value = tolerant && (first === ',' || first === '}') ? null : readValue(depth);
            if (value === undefined) break;
            const normalized = tolerant && (key === 'price' || key === 'peerPrice') &&
                typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
            if (!duplicate || JSON.stringify(previous) === JSON.stringify(normalized)) fields[key] = normalized;
            const sep = peek();
            if (!sep) break;
            if (tolerant && /["'“＂]/.test(sep)) continue;
            i++;
            if (sep === '}') return fields;
            if (sep !== ',') throw invalid;
            if (peek() === '}' && tolerant) { i++; return fields; }
        }
        // 未闭合且没有任何完整子字段时，连外层的店名也不补。
        return Object.keys(fields).length ? fields : undefined;
    }

    try {
        if (peek() !== '{') return null;
        const result = readObject(1);
        if (tolerant && !/[{}｛｝]/.test(text.slice(i))) return result ?? null;
        return peek() ? null : result ?? null;
    } catch {
        return null;
    }
}
