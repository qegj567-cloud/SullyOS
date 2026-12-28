/**
 * 按浏览器的分词方式把字符串、url()、注释和转义换成不影响结构的占位，再交给 postcss 时两边看到的规则才是同一份：
 * postcss 允许字符串跨行，也只认小写的 url(。导入检查（importedCssCheck.ts）、系统样式校验（systemCustomCss.ts）和外链检查（launcherWidgetTemplate.ts 的 findUnsafeCss）共用。
 */
const IDENT = /(?:[\w-]|[^\x00-\x7f]|\\(?:[\da-f]{1,6}[ \t\n]?|[^\n]))+/iy;
/** 解开转义。解出来的符号换成私用区字符：它是名字的一部分，不能当成语法，报错时再换回来（showEscapes）。字符串里反斜杠接换行是续行，两个都去掉。 */
export const unescapeCss = (text: string, symbol = (char: string) => char) => text.replace(/\\(?:([\da-f]{1,6})[ \t\n]?|\n|([^\n]))/gi, (_, hex?: string, literal?: string) => {
    if (!hex && !literal) return '';
    const code = hex ? parseInt(hex, 16) : 0;
    const char = hex ? String.fromCodePoint(!code || code > 0x10ffff || (code >= 0xd800 && code < 0xe000) ? 0xfffd : code) : literal!;
    return /[\w-]|[^\x00-\x7f]/.test(char) ? char : symbol(char);
});
const hideSymbol = (char: string) => String.fromCharCode(0xe000 + char.charCodeAt(0));
export const showEscapes = (text: string) => text.replace(/[\ue000-\ue07f]/g, char => '\\' + String.fromCharCode(char.charCodeAt(0) - 0xe000));

/** 换成占位后的文本；字符串和 url() 的内容按序号放在 literals 里，占位写成 "0" 和 url(0)。 */
export function maskLiterals(source: string): { css: string; literals: string[]; escapedAtRule: boolean } {
    // 浏览器先统一换行、把 NUL 换成 U+FFFD。后者算名字字符，「\0url(」因此是普通函数，不是 url()
    const text = source.replace(/\r\n?|\f/g, '\n').replace(/\0/g, '\ufffd');
    const literals: string[] = [];
    const out: string[] = [];
    let escapedAtRule = false;
    /** 从 from 起找到结束符，跳过转义；字符串遇到换行就断开，和浏览器一样。逐字扫，内嵌的图片可能有几 MB。 */
    const until = (from: number, end: string, stopAtNewline: boolean) => {
        let index = from;
        while (index < text.length && text[index] !== end && !(stopAtNewline && text[index] === '\n')) index += text[index] === '\\' ? 2 : 1;
        return Math.min(index, text.length);
    };
    let index = 0;
    while (index < text.length) {
        const char = text[index];
        if (char === '/' && text[index + 1] === '*') {
            const start = index, end = text.indexOf('*/', index + 2);
            index = end < 0 ? text.length : end + 2;
            // 留下换行，解析失败时行号才对得上
            out.push(' ' + text.slice(start, index).replace(/[^\n]+/g, ''));
        } else if (char === '"' || char === "'") {
            const end = until(index + 1, char, true);
            // 断开的字符串在浏览器里是一处错误，不能当空白抹掉，否则后面的「--a:」会被当成正常的自定义属性
            if (text[end] === '\n') { out.push('!'); index = end; continue; }
            out.push(`"${literals.push(text.slice(index + 1, end)) - 1}"`);
            index = end + 1;
        } else if (text.startsWith('<!--', index)) {
            out.push('<!--');
            index += 4;
        } else {
            // # 和 @ 开头的整个词不是函数名，#url( 后面的括号按普通括号处理
            const prefixed = char === '#' || char === '@';
            IDENT.lastIndex = prefixed ? index + 1 : index;
            const word = IDENT.exec(text)?.[0];
            if (!word) { out.push(char === '\\' ? hideSymbol(char) : char); index++; continue; }
            if (char === '@' && word.includes('\\')) escapedAtRule = true;
            const name = unescapeCss(word, hideSymbol);
            out.push(prefixed ? char + name : name);
            index = IDENT.lastIndex;
            if (prefixed || name.toLowerCase() !== 'url' || text[index] !== '(') continue;
            let start = index + 1;
            while (/[ \t\n]/.test(text[start] ?? '')) start++;
            if (text[start] === '"' || text[start] === "'") continue;
            const end = until(start, ')', false);
            out.push(`(${literals.push(text.slice(start, end).trim()) - 1})`);
            index = end + 1;
        }
    }
    return { css: out.join(''), literals, escapedAtRule };
}

/** 圆括号和方括号是否配对。只扫一遍，嵌套再深也不变慢。 */
export function bracketsBalanced(text: string): boolean {
    const open: string[] = [];
    for (const char of text) {
        if (char === '(' || char === '[') open.push(char);
        else if ((char === ')' && open.pop() !== '(') || (char === ']' && open.pop() !== '[')) return false;
    }
    return !open.length;
}
