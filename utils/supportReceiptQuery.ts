export const RECEIPTS_PER_PAGE = 12;
export type ReceiptMonth = '202611' | '202612';
export type SignatureClaim = ({ index: number; version: string } | { unsigned: true }) & {
    stamp: string;
    zone: string;
    cents: number;
};

// A bill is wall time in the chosen zone. Never parse it in the device's time zone.
export function claimStamp(value: string): string | undefined {
    const stamp = value.normalize('NFKC').trim().replace(' ', 'T');
    const match = /^(2026|2027)-(\d{2})-(\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.exec(stamp);
    if (!match) return;
    const date = new Date(stamp + 'Z');
    if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(stamp)) return;
    // Allow a pasted full bill timestamp, but only submit the minute.
    return stamp.slice(0, 16);
}

export interface ReceiptQuery {
    cents?: number;
    minute?: string;
    zone?: string;
    prefix?: string;
    signature?: string;
}

export function receiptCents(text: string): number | undefined {
    const match = /^(\d{1,9})(?:[.,。](\d{1,2}))?$/.exec(text.trim().normalize('NFKC'));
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
