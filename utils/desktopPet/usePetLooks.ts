import {useEffect, useMemo, useState} from 'react';
import type {CharacterProfile, VectorPetStudioSlot} from '../../types';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';
import {loadPetRuntime} from './runtime';

function needsSullyLook(char:CharacterProfile){
    return char.id===BUILTIN_SULLY_ID && !char.chibiStudio?.vectorPet?.project;
}

// Only the immutable built-in artwork is shared. Never store a character or
// any user edits in the shared promise or write the default to a user space.
let liveLook:VectorPetStudioSlot | undefined;
let preview:VectorPetStudioSlot | undefined;
let pendingPreview:Promise<VectorPetStudioSlot> | undefined;
async function prepare(liveOnly:boolean){
    const runtime=await loadPetRuntime();
    const look=liveLook??={project:runtime.createSullyProject(),updatedAt:0};
    // The overlay draws the live rig directly. A later roster preview must
    // not replace its slot and cause PetFigure to mount the rig again.
    if(liveOnly)return look;
    return pendingPreview??=runtime.exportPetThumbnail(look.project)
        .then(img=>(preview={...look,img}))
        .catch(error=>{pendingPreview=undefined;throw error;});
}

export function withPetLook(char:CharacterProfile,look:VectorPetStudioSlot){
    if(!needsSullyLook(char))return char;
    return {...char,chibiStudio:{...char.chibiStudio,vectorPet:look}};
}

export function usePetLooks(people:CharacterProfile[],{liveOnly=false,stillIds}:{liveOnly?:boolean;stillIds?:readonly string[]}={}){
    const needsDefault=!stillIds?.includes(BUILTIN_SULLY_ID) && people.some(needsSullyLook);
    const [look,setLook]=useState<VectorPetStudioSlot|null|undefined>(preview ?? (liveOnly?liveLook:undefined));
    const ready=Boolean(look && (liveOnly || look.img));
    useEffect(()=>{
        if(!needsDefault || ready)return;
        let live=true;
        void prepare(liveOnly).then(value=>{if(live)setLook(value);},()=>{if(live)setLook(null);});
        return ()=>{live=false;};
    },[needsDefault,liveOnly,ready]);
    const characters=useMemo(()=>needsDefault && look?people.map(c=>withPetLook(c,look)):people,[people,look,needsDefault]);
    return {characters,loading:needsDefault && look===undefined};
}
