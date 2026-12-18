import type { CharacterGroup, CharacterProfile, UserProfile } from '../types';

/** 当前空间的手办柜，小票与年报共用。图片保留原始令牌，由 TokenImg 负责解析。 */
export interface FigureOwners { characters?: CharacterProfile[]; userProfile?: UserProfile; characterGroups?: CharacterGroup[] }
export interface Look { label: string; src: string; state?: unknown }
export interface Person { id: string; name: string; avatar?: string; looks: Look[]; isUser?: boolean }

export function shelf(owners: FigureOwners): Person[] {
    const { userProfile: user, characters = [] } = owners;
    const look = (label: string, src?: string, state?: unknown): Look[] => src ? [{ label, src, state }] : [];
    const home = (owner?: UserProfile | CharacterProfile) => look('家园形象', owner?.chibiStudio?.home3D?.img, owner?.chibiStudio?.home3D?.state);
    return [
        { id:'user', name:user?.name || '我', avatar:user?.avatar, isUser:true, looks:[
            ...look('我的手办', user?.vrState?.chibi?.img, user?.vrState?.chibi?.state), ...home(user)] },
        ...characters.map(char => {
            const studio = char.chibiStudio;
            const record = char.specialMomentRecords?.like520_2026?.customData?.charChibi;
            return { id:'char-'+char.id, name:char.name, avatar:char.avatar, looks:[
                ...look('小小窝', char.sprites?.chibi, studio?.room?.state),
                ...look('彼方', char.vrState?.chibi?.img, studio?.vr?.state ?? char.vrState?.chibi?.state),
                ...look('特别时光', record?.dataUrl || studio?.like520?.img, record?.state ?? studio?.like520?.state),
                ...home(char)] };
        }),
    ];
}
