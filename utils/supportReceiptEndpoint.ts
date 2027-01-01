import type { ReceiptMonth } from './supportReceiptQuery';

export function receiptUrl(month: ReceiptMonth, action: 'names' | 'lookup' | 'claim') {
    return 'https://receipts.friedsully.com/api/support/' + month + '/' + action;
}

// Payment clues must go directly to the receipt service, even with a custom proxy.
export function isReceiptRequest(url: string) {
    return /^https:\/\/receipts\.friedsully\.com\/api\/support\/2026(?:11|12)\/(?:names\?page=\d{1,5}|lookup|claim)$/.test(url);
}
