/** The backup reader must not load the market, avatar or photo editor modules. */
export function isChristmasPhotoRef(value: unknown): value is string {
    return typeof value === 'string' && /^blobref:(?:b|img)_[A-Za-z0-9_]+$/.test(value);
}

/** Media-only archives carry the referenced file, never a replacement market record. */
export function christmasPhotoFromMarket(raw: unknown): string | undefined {
    if (typeof raw !== 'string' || !raw.includes('"kanataChristmas"')) return;
    try {
        const photo = JSON.parse(raw)?.kanataChristmas?.photo;
        if (isChristmasPhotoRef(photo)) return photo;
    } catch { /* An unreadable market remains recoverable through the full or text archive. */ }
}
