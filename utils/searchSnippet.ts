export interface SnippetSegment {
    text: string;
    bold: boolean;
}

/** 把搜索接口返回的摘要 HTML 拆成「文字 + 是否加粗」片段：只认 strong / b，其余标签只留文字。 */
export function parseSnippetHtml(html: string | null | undefined): SnippetSegment[] {
    if (!html) return [];
    // DOMParser 产出的是惰性文档：不加载图片、不执行脚本、不触发内联事件
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const segments: SnippetSegment[] = [];

    const walk = (parent: Node, bold: boolean) => {
        parent.childNodes.forEach(node => {
            if (node.nodeType === Node.TEXT_NODE) {
                const text = node.nodeValue || '';
                if (!text) return;
                const last = segments[segments.length - 1];
                if (last && last.bold === bold) last.text += text;
                else segments.push({ text, bold });
            } else if (node.nodeType === Node.ELEMENT_NODE) {
                const tag = (node as Element).localName;
                // 脚本和样式的源码不是摘要文字，整块丢掉
                if (tag === 'script' || tag === 'style') return;
                walk(node, bold || tag === 'strong' || tag === 'b');
            }
        });
    };

    walk(doc.body, false);
    return segments;
}
