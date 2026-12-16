import {useEffect, useMemo, useState} from 'react';
import type {CharacterProfile, VectorPetStudioSlot} from '../../types';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';
import {loadPetRuntime} from './runtime';

function needsSullyLook(char:CharacterProfile){
    return char.id===BUILTIN_SULLY_ID && !char.chibiStudio?.vectorPet?.project;
}

// Only the immutable built-in artwork is shared. Never store a character or
// any user edits in the shared promise or write the default to a user space.
let pending:Promise<VectorPetStudioSlot> | undefined;
let builtin:VectorPetStudioSlot | undefined;
async function prepare(){
    const runtime=await loadPetRuntime();
    const project=runtime.createSullyProject();
    const img=await runtime.exportPetThumbnail(project);
    return {project,img,updatedAt:0};
}

export function withPetLook(char:CharacterProfile,look:VectorPetStudioSlot){
    if(!needsSullyLook(char))return char;
    return {...char,chibiStudio:{...char.chibiStudio,vectorPet:look}};
}

export function usePetLooks(people:CharacterProfile[]){
    const needsDefault=people.some(needsSullyLook);
    const [look,setLook]=useState<VectorPetStudioSlot|null|undefined>(builtin);
    useEffect(()=>{
        if(!needsDefault)return;
        let live=true;
        pending??=prepare().then(value=>(builtin=value)).catch(error=>{
            pending=undefined;
            throw error;
        });
        void pending.then(value=>{if(live)setLook(value);},()=>{if(live)setLook(null);});
        return ()=>{live=false;};
    },[needsDefault]);
    const characters=useMemo(()=>needsDefault && look?people.map(c=>withPetLook(c,look)):people,[people,look,needsDefault]);
    return {characters,loading:needsDefault && look===undefined};
}
