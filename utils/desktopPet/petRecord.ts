import type {PetState} from './state';

// Shared by launcher, analytics and the full store. No runtime dependency on gameplay or art.
export const PET_STATE_KEY = 'desktop_pet_v1';
export const PET_API_KEY = 'desktop_pet_api';
export const PET_BACKDROP_PREFIX = 'desktop_pet_bg_';
const backdropKey = /^desktop_pet_bg_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const isPetBackdropId = (id:unknown):id is string => typeof id==='string' && backdropKey.test(id);

export const emptyPets = ():PetState => ({
    version:1,enabled:false,size:'md',active:[],pets:{},coins:30,auto:false,muted:[],journal:[],
});

export function parsePetRecord(raw?:string|null):PetState {
    if (!raw) return emptyPets();
    const state = JSON.parse(raw) as PetState;
    if (state.version!==1 || !Array.isArray(state.active) || !state.pets || !Array.isArray(state.journal)) throw Error('桌宠存档无法读取，请从备份恢复');
    const next: PetState & {cooldown?:unknown;peek?:unknown} = {...emptyPets(), ...state};
    // Retire only the old offline timer. Screen observation has its own interval and consent.
    delete next.cooldown;
    if (next.tide !== 'day' && next.tide !== 'night') delete next.tide;
    if (typeof next.glints !== 'boolean') delete next.glints;
    if (!isPetBackdropId(next.backdropId)) delete next.backdropId;
    if (Array.isArray(next.stillIds)) next.stillIds = [...new Set(next.stillIds.filter(id=>typeof id==='string' && id.length>0))];
    else delete next.stillIds;
    next.active = [...new Set(state.active)].filter(id=>Object.hasOwn(state.pets,id)).slice(0,3);
    // 旧版整队贴边。只给当时的出勤伙伴还原位置，之后跟各自的 x/y 一起保存。
    if(next.peek===true)for(const id of next.active){
        const pet=next.pets[id];
        if(pet && pet.peek===undefined)pet.peek=true;
    }
    delete next.peek;
    syncRecalledPets(next);
    next.journal = state.journal.slice(-200);
    return next;
}

// A recalled companion keeps its roster slot, care and travel progress.
export function syncRecalledPets(state:PetState) {
    const saved=state.recalledIds;
    const ids=Array.isArray(saved)?state.active.filter(id=>saved.includes(id)):[];
    if(ids.length){
        state.recalledIds=ids;
        if(ids.length===state.active.length)state.enabled=false;
    }else delete state.recalledIds;
}

export function isPetReleased(state: Pick<PetState,'enabled'|'active'|'recalledIds'>, id:string) {
    return state.enabled && state.active.includes(id) && !state.recalledIds?.includes(id);
}

export function releasedPets(state:PetState) {
    if(!state.enabled)return [];
    const hidden=state.recalledIds;
    return hidden?.length ? state.active.filter(id=>!hidden.includes(id)) : state.active;
}

export function hasActivePets(state: PetState) {
    return releasedPets(state).length > 0;
}
