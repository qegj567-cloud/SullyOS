/**
 * 手账打卡照片（tracker_entries）和剧场人物头像（story_theater_masks）在仅媒体备份里的形态。
 * 包里只带编号和图片；恢复时只补本机同编号记录里空着的图，不新建记录，也不覆盖后来换过的图。
 */
const isPhoto = (value: unknown) => typeof value === 'string' && /^(blobref:|data:image\/)/i.test(value);

export const isPhotoMediaStore = (store: string) => store === 'tracker_entries' || store === 'story_theater_masks';

/** 没有图的记录返回 undefined，不进媒体包。 */
export function photoMediaRow(store: string, row: any): any {
    if (store === 'story_theater_masks') return isPhoto(row?.avatar) ? { id: row.id, avatar: row.avatar } : undefined;
    // 打卡项的字段由用户自定，照片按值认，不按字段名
    const photos = Object.entries(row?.values ?? {}).filter(([, value]) => isPhoto(value));
    return photos.length ? { id: row.id, values: Object.fromEntries(photos) } : undefined;
}

export function fillPhotoMedia(existing: any, media: any): any {
    if (!media) return existing;
    if (!media.values) return existing.avatar ? existing : { ...existing, avatar: media.avatar };
    const values = { ...existing.values };
    for (const [key, photo] of Object.entries(media.values)) values[key] ||= photo;
    return { ...existing, values };
}
