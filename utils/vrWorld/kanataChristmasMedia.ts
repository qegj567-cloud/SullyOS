/** The backup reader must not load the market, avatar or photo editor modules. */
export function isChristmasPhotoRef(value: unknown): value is string {
    return typeof value === 'string' && /^blobref:(?:b|img)_[A-Za-z0-9_]+$/.test(value);
}
