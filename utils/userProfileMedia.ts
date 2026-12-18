import type { UserProfile, VectorPetStudioSlot } from '../types';
import { restorePetMedia } from './desktopPet/media';

export type UserProfileMedia = Partial<Pick<UserProfile, 'avatar' | 'perCharAvatars' | 'chibiStudio'>> & {
    vrState?: { chibi?: { img?: string } };
};

// 保留图片所在的路径与数组下标，补图时按造型版本和位置填空。配色、素材名、变换等留在文字包。
function imageTree(value: unknown): unknown {
    if (typeof value === 'string') return /^(?:data:image\/|blobref:)/.test(value) ? value : undefined;
    if (!value || typeof value !== 'object') return undefined;
    if (Array.isArray(value)) {
        const items = value.map(imageTree);
        return items.some(item => item !== undefined) ? items : undefined;
    }
    const images = Object.entries(value).flatMap(([key, item]) => {
        const image = imageTree(item);
        return image === undefined ? [] : [[key, image]];
    });
    return images.length ? Object.fromEntries(images) : undefined;
}

export function userProfileMedia(profile: UserProfileMedia): UserProfileMedia {
    const { avatar, perCharAvatars, chibiStudio } = profile;
    const { vectorPet, home3D } = chibiStudio ?? {};
    const project = imageTree(vectorPet?.project) as VectorPetStudioSlot['project'] | undefined;
    const img = imageTree(vectorPet?.img) as string | undefined;
    const pet = vectorPet && (img || project) ? { updatedAt: vectorPet.updatedAt, project: project ?? {}, img } : undefined;
    const chibi = profile.vrState?.chibi?.img;
    return {
        avatar, perCharAvatars,
        ...((pet || home3D) && { chibiStudio: { home3D, vectorPet: pet } }),
        ...(chibi && { vrState: { chibi: { img: chibi } } }),
    };
}

/** 老版个人媒体包可能包含整个档案。只取媒体，不用原档案覆盖本机用户。 */
export function restoreUserProfileMedia(local: UserProfile, media: UserProfileMedia): UserProfile {
    const vectorPet = restorePetMedia(local.chibiStudio?.vectorPet, media.chibiStudio?.vectorPet);
    const home3D = media.chibiStudio?.home3D;
    const chibi = local.vrState?.chibi;
    const img = media.vrState?.chibi?.img;
    return {
        ...local,
        avatar: media.avatar || local.avatar,
        ...(media.perCharAvatars && { perCharAvatars: { ...local.perCharAvatars, ...media.perCharAvatars } }),
        ...((vectorPet || home3D) && { chibiStudio: {
            ...local.chibiStudio,
            ...(home3D && { home3D }),
            ...(vectorPet && { vectorPet }),
        } }),
        ...(local.vrState && chibi && img && { vrState: { ...local.vrState, chibi: { ...chibi, img } } }),
    };
}
