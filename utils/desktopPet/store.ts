import {resolveLocalObservation,updateLocalObservation} from './localObservation';
import {halfway} from './raising';
import {useEffect,useState} from 'react';
import {DB,openDB} from '../db';
import {createLocalId} from '../localId';
import {isPetBackdropId,PET_BACKDROP_PREFIX,releasedPets} from './petRecord';
import {nextEnergyAt} from './energy';
import {notifyPetChange,usePetReader,readPets} from './petSubscription';
import {parsePets,settle,PET_STATE_KEY,type PetState} from './state';

export {readPets};
async function writePets(update:(state:PetState,assets:IDBObjectStore)=>void){
    const db=await openDB();
    await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('assets','readwrite'),assets=tx.objectStore('assets'),read=assets.get(PET_STATE_KEY);
        let failure:unknown;
        let rollback:(()=>void)|undefined;
        read.onsuccess=()=>{
            try {
                const state=resolveLocalObservation(parsePets(read.result?.data));
                const before=JSON.stringify(state.observation);
                settle(state);update(state,assets);
                if(before!==JSON.stringify(state.observation))rollback=updateLocalObservation(state);
                delete state.observation;
                const data=JSON.stringify(state);
                if(data!==read.result?.data) assets.put({id:PET_STATE_KEY,data});
            } catch(error){failure=error;tx.abort();}
        };
        tx.oncomplete=()=>resolve();
        tx.onabort=()=>{
            try{rollback?.();}finally{reject(failure || tx.error || Error('桌宠保存失败'));}
        };
    });
    notifyPetChange();
}

export function changePets(update:(state:PetState)=>void){
    return writePets(state=>update(state));
}

// Decode locally before replacing the previous picture, and again when loading
// restored media. A text-only restore can legitimately have no picture yet.
async function decodeBackdrop(data:unknown):Promise<string|null>{
    if(typeof data!=='string' || !/^data:image\/(?:webp|jpeg);base64,[a-zA-Z0-9+/]+={0,2}$/.test(data))return null;
    const img=new Image();
    img.src=data;
    try{await img.decode();}catch{return null;}
    return img.naturalWidth && img.naturalHeight ? data : null;
}

export async function savePetBackdrop(data:string|null):Promise<void>{
    if(data!==null && !await decodeBackdrop(data))throw Error('背景图片无法读取');
    await writePets((state,assets)=>{
        const previous=state.backdropId;
        if(data===null)delete state.backdropId;
        else {
            // A media-only import for an older selection must not replace this one.
            state.backdropId=PET_BACKDROP_PREFIX+createLocalId();
            assets.add({id:state.backdropId,data});
        }
        if(isPetBackdropId(previous))assets.delete(previous);
    });
}

export function usePetBackdrop(id?:string):string|null{
    const [image,setImage]=useState<{id:string;data:string}|null>(null);
    useEffect(()=>{
        setImage(null);
        if(!isPetBackdropId(id))return;
        let active=true;
        void DB.getAsset(id).then(decodeBackdrop).then(data=>{
            if(active && data)setImage({id,data});
        }).catch(()=>{ /* Missing or unreadable media keeps the built-in scene. */ });
        return ()=>{active=false;};
    },[id]);
    return image && image.id===id ? image.data : null;
}
export function usePets(){return usePetReader(readPets);}
export function usePetSettlement(state:PetState|null){
    useEffect(()=>{
        if(!state)return;
        const started=Date.now();
        const due=Object.values(state.pets).flatMap(p=>[p.tick+3600000,...(p.task?[p.task.ends]:[]),...(p.outing?[p.outing.ends]:[]),...(p.outing?.event && p.outing.choice==null && halfway(p.outing)>started?[halfway(p.outing)]:[])]);
        for(const id of releasedPets(state)){
            const next=nextEnergyAt(state.pets[id]);
            if(next!==undefined)due.push(next);
        }
        if(!due.length)return;
        // WebViews can freeze a timeout while the wall clock keeps advancing.
        // Retain the original next milestone, including a missed halfway choice.
        const deadline=Math.min(...due);
        let timer:number,settling=false,live=true;
        function check(){
            window.clearTimeout(timer);
            if(!live||settling||document.hidden)return;
            const left=deadline-Date.now();
            if(left>0){
                timer=window.setTimeout(check,Math.min(left,2_147_483_647));
                return;
            }
            settling=true;
            // The transaction rereads storage before awarding anything. A successful
            // write notifies usePetReader, which will schedule the next milestone.
            void changePets(()=>{}).catch(()=>{
                settling=false;
                if(live)timer=window.setTimeout(check,5000);
            });
        }
        check();
        document.addEventListener('visibilitychange',check);
        window.addEventListener('pageshow',check);
        window.addEventListener('focus',check);
        return ()=>{
            live=false;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange',check);
            window.removeEventListener('pageshow',check);
            window.removeEventListener('focus',check);
        };
    },[state]);
}
