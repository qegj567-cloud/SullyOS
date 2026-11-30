export const RECEIPTS_PER_PAGE = 12;

export interface ReceiptQuery {
    cents?: number;
    minute?: string;
    zone?: string;
    prefix?: string;
    signature?: string;
}

export function receiptCents(text: string): number | undefined {
    const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim().normalize('NFKC'));
    if (!match) return undefined;
    return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) || undefined;
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
export function receiptMemoPrefix(text: string): string {
    const value = text.trim().normalize('NFC');
    if (!segmenter) return Array.from(value).slice(0, 2).join('');
    let prefix = '';
    let count = 0;
    for (const part of segmenter.segment(value)) {
        prefix += part.segment;
        if (++count === 2) break;
    }
    return prefix;
}
