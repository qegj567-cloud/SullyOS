import type {CharacterProfile, UserProfile} from '../../types';

// Pet state is scoped to a user space. A stable local key also survives importing
// the space under a different ID. Never insert this projection into contacts.
export const SELF_PET_ID = '__desktop_pet_self__';

export function isSelfPet(id?:string|null):boolean {
    return id === SELF_PET_ID;
}

export function selfPetCharacter(user:UserProfile):CharacterProfile {
    const vectorPet = user.chibiStudio?.vectorPet;
    return {
        id: SELF_PET_ID,
        name: user.name?.trim() || '自己',
        avatar: user.avatar || '',
        ...(vectorPet ? {chibiStudio:{vectorPet}} : {}),
        description: '',
        systemPrompt: '',
        memories: [],
    };
}

export function withSelfPet(characters:CharacterProfile[], user:UserProfile):CharacterProfile[] {
    // Preserve the original stage preview and first invitation when nobody is on duty.
    return [...characters.filter(c=>!isSelfPet(c.id)), selfPetCharacter(user)];
}
