import type { CharacterProfile, UserProfile } from '../types';
export interface CharacterUserPersona { name?: string; appearance?: string; supplement?: string }
const resolved = Symbol('character-user');

/** 私聊与角色统计共用资料正文，给模型的行为说明单独追加。 */
export function getCharacterUserProfile(user: UserProfile, char: Pick<CharacterProfile, 'userPersona'>): UserProfile {
    const p = char.userPersona;
    if (!p) return user;
    const appearance = p.appearance?.trim();
    const supplement = p.supplement?.trim();
    return {
        ...user,
        name: p.name?.trim() || user.name,
        bio: [user.bio, appearance && `在 TA 面前的外貌：${appearance}`, supplement && `补充设定：${supplement}`].filter(Boolean).join('\n'),
    };
}

export function resolveCharacterUser(user: UserProfile, char: Pick<CharacterProfile, 'userPersona'>): UserProfile {
    const p = char.userPersona;
    if (!p || (user as any)[resolved] === p) return user;
    const result = getCharacterUserProfile(user, char);
    result.bio = [result.bio, '以上属于同一个用户的资料补充，沿用原有经历与关系；不要把未告知的设定当作你已知的事实。'].filter(Boolean).join('\n');
    Object.defineProperty(result, resolved, { value: p });
    return result;
}
