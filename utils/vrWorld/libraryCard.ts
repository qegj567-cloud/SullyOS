import type { VRCardMeta } from '../../types';

export function readingPreview(text: string, limit: number): string {
    const chars = Array.from(text.trim());
    return chars.length > limit ? chars.slice(0, limit).join('') + '…' : chars.join('');
}

/** Only the exact paragraph that the accepted annotation points at can attest a quote. */
export function annotationSource(paragraph: string, requested?: string): { sourceQuote?: string; segmentExcerpt?: string } {
    const quote = requested?.trim();
    if (quote && paragraph.includes(quote)) return { sourceQuote: Array.from(quote).slice(0, 100).join('') };
    const excerpt = readingPreview(paragraph, 80);
    return excerpt ? { segmentExcerpt: excerpt } : {};
}

export function libraryReadingProgress(meta: VRCardMeta): string {
    if (!Array.isArray(meta.segRange)) return '';
    const [from, to] = meta.segRange;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from) return '';
    const range = to === from + 1 ? String(to) : `${from + 1}–${to}`;
    const total = meta.readingTotalSegments;
    return `第 ${range} 段${typeof total === 'number' && Number.isInteger(total) && total >= to ? ' / 共 ' + total + ' 段' : ''}`;
}

export function libraryReadingText(meta: VRCardMeta): string {
    const lines = ['「彼方 · 图书馆」', `阅读《${readingPreview(meta.novelTitle || '无题', 120)}》 ${libraryReadingProgress(meta)}`.trim()];
    if (meta.readingSummary) lines.push('本段梗概：' + readingPreview(meta.readingSummary, 180));
    else if (meta.readingExcerpt) lines.push('已读片段节选：' + readingPreview(meta.readingExcerpt, 120));
    if (meta.activity) lines.push('阅读动态：' + readingPreview(meta.activity, 170));
    for (const ref of (meta.annotationRefs ?? []).slice(0, 8)) {
        const source = ref.sourceQuote ? '原文摘句：' + readingPreview(ref.sourceQuote, 100) : ref.segmentExcerpt ? '同段节选：' + readingPreview(ref.segmentExcerpt, 81) : '';
        lines.push(`第 ${ref.segIdx + 1} 段${source ? ' · ' + source : ''}\n我的页边批注：${readingPreview(ref.text, 200)}`);
    }
    if ((meta.annotationRefs?.length ?? 0) > 8) lines.push(`另有 ${meta.annotationRefs!.length - 8} 条批注在书中。`);
    return lines.join('\n');
}

/** Older messages can recover their own saved book/range without looking up today's bookmark or the whole book. */
export function libraryCardPrompt(content: string, meta?: VRCardMeta): string {
    if (meta?.room !== 'library' || !meta.novelId) return content;
    if (meta.readingTotalSegments !== undefined) return libraryReadingText(meta);
    const info = [meta.novelTitle && `《${readingPreview(meta.novelTitle, 120)}》`, libraryReadingProgress(meta)].filter(Boolean).join(' ');
    return info ? info + '\n' + content : content;
}
