import type {VectorPetStudioSlot} from '../../types';

/** Same saved revision only. A media archive may fill stripped images, never replace a subsequently edited project. */
export function restorePetMedia(current?:VectorPetStudioSlot,media?:VectorPetStudioSlot):VectorPetStudioSlot|undefined{
    if(!current || !media || current.updatedAt!==media.updatedAt)return current;
    function fill(value:unknown,incoming:unknown):unknown{
        if(value==='' && typeof incoming==='string' && /^(?:data:image\/|blobref:)/.test(incoming))return incoming;
        if(!value || !incoming || typeof value!=='object' || typeof incoming!=='object')return value;
        if(Array.isArray(value))return Array.isArray(incoming)?value.map((item,index)=>fill(item,incoming[index])):value;
        const source=incoming as Record<string,unknown>;
        return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,fill(v,source[key])]));
    }
    return {...current,img:current.img || media.img,project:fill(current.project,media.project) as VectorPetStudioSlot['project']};
}
