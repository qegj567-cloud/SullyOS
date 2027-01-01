import { DB } from './db';
import { markSaveFailure } from './saveFailureNotice';

export const FAVORITES_READ_FAILURE = '无法读取收藏，请稍后重试';

/**
 * 收藏名单（内容收藏、语音收藏）存成一整份，增删都是整份写回。
 * 读取失败必须抛出：当成空名单的话，下一次收藏会把原有收藏全部覆盖。
 */
export async function readFavoritesIndex(assetId: string): Promise<unknown[]> {
    let raw: { items?: unknown } | null;
    try {
        raw = await DB.getAssetRaw(assetId);
    } catch (cause) {
        throw markSaveFailure(new Error(FAVORITES_READ_FAILURE, { cause }), FAVORITES_READ_FAILURE);
    }
    return Array.isArray(raw?.items) ? raw.items : [];
}

/** 收藏、取消收藏没做成时给用户看的原因。 */
export function favoriteFailureText(error: unknown, action: '收藏' | '取消收藏'): string {
    const { message, name } = (error ?? {}) as Partial<Error>;
    if (message === FAVORITES_READ_FAILURE) return message;
    return name === 'QuotaExceededError' ? `${action}失败，存储空间不足` : `${action}失败，请稍后重试`;
}
