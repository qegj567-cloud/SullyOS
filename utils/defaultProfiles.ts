/**
 * 新用户、新角色的默认资料，以及跟默认值有关的两件小事：清掉旧版写进去的英文默认简介、改名时让自动头像跟着变。
 */
import { generateAvatar } from './defaultAvatar';

/** 新建角色的默认名字。 */
export const DEFAULT_CHARACTER_NAME = '新角色';

/** 新用户的默认名字。它会以「称呼：xxx」进提示词，所以用中文实际值而不是留空。 */
export const DEFAULT_USER_NAME = '用户';

// 未编辑过档案时，屏幕上的用户和第一次通过其他入口写入的资料共用默认值。简介会发给模型，初始留空。
export const defaultUserProfile = {
    name: DEFAULT_USER_NAME,
    avatar: generateAvatar(DEFAULT_USER_NAME),
    bio: ''
};

/** 旧版用户资料的默认名字。 */
export const LEGACY_DEFAULT_USER_NAME = 'User';

/** 旧版用户资料的默认简介。它是实际值不是占位提示，会被当成用户设定发给模型。 */
export const LEGACY_DEFAULT_USER_BIO = 'No description yet.';

/** 简介完全等于旧版默认串时清空；用户自己写过的（哪怕只多一个空格）不动。不用改时原样返回同一个对象。 */
export function clearLegacyDefaultBio<T extends { bio?: string }>(profile: T): T {
    return profile.bio === LEGACY_DEFAULT_USER_BIO ? { ...profile, bio: '' } : profile;
}

/**
 * 读到旧版用户资料时的一次性升级：英文默认简介清空；名字还是旧版默认「User」的改成「用户」，
 * 头像若仍是自动生成的字母头像就跟着换。只认完全相等的旧默认值，不用改时原样返回同一个对象。
 */
export function upgradeLegacyDefaultUser<T extends { name: string; avatar: string; bio?: string }>(profile: T): T {
    let next = clearLegacyDefaultBio(profile);
    if (next.name === LEGACY_DEFAULT_USER_NAME) {
        next = {
            ...next,
            name: DEFAULT_USER_NAME,
            avatar: isAutoAvatar(next.avatar) ? generateAvatar(DEFAULT_USER_NAME) : next.avatar,
        };
    }
    return next;
}

/** generateAvatar 产出的字母头像都以这一段开头（后面是颜色和字母），用户上传的头像不会是这个样子。 */
const AUTO_AVATAR_HEAD = (() => {
    const sample = generateAvatar('A');
    return sample.slice(0, sample.indexOf('%23'));
})();

/** 头像是不是 generateAvatar 自动生成的字母头像。 */
export const isAutoAvatar = (avatar: unknown): boolean => typeof avatar === 'string' && avatar.startsWith(AUTO_AVATAR_HEAD);

/**
 * 改名之后的头像。头像还是自动生成的字母头像、这次也没换头像时，按新名字重新生成；
 * 用户上传过头像、或这次连头像一起改了，都原样保留。新名字为空时先不动，等有了名字再生成。
 * 按头像本身的样子认，不另存「是不是自动头像」的标记，旧数据（包括改名后还停在「N」的）下次改名就能跟上。
 */
export function avatarAfterRename(
    before: { name: string; avatar: string },
    after: { name: string; avatar: string },
): string {
    if (after.name === before.name || after.avatar !== before.avatar || !after.name.trim()) return after.avatar;
    return isAutoAvatar(before.avatar) ? generateAvatar(after.name.trim()) : after.avatar;
}
