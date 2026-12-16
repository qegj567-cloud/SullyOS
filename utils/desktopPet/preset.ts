import type {APIConfig,DialogueApiConfig} from '../../types';
import {pickDialogueApi} from '../characterApi';
import {DB,openSpaceDB} from '../db';
import {listUserSpaces,createSpaceStorage,rawSpaceStorage,SESSION_SPACE_ID} from '../userSpaces';
import {PET_API_KEY} from './state';

export type Slot={presetId?:string;config:DialogueApiConfig};
// Stable and canary share this database. Older stable builds cannot redact
// custom pet keys from assets, so only the endpoint and a reference travel.
// Keep a single device-only entry per user space, bound to its exact target.
const DEVICE_SECRET='sullyos_canary_desktop_pet_secret_v1';
type SavedSlot=Slot & {keyRef?:string};
const keyTarget=({presetId,config}:Slot)=>JSON.stringify([presetId,config.baseUrl,config.apiType,config.model]);

function prepareSlot(slot:Slot|null,spaceId:string){
    const storage=rawSpaceStorage && createSpaceStorage(rawSpaceStorage,spaceId);
    const config=slot && pickDialogueApi(slot.config);
    const clean=slot && config && {presetId:slot.presetId,config:{...config,apiKey:''}};
    const keyRef=config?.apiKey ? crypto.randomUUID() : undefined;
    const value=clean && keyRef ? JSON.stringify({ref:keyRef,target:keyTarget(clean),key:config!.apiKey}) : null;
    if(value && !storage)throw Error('无法保存本机密钥');
    const previous=storage?.getItem(DEVICE_SECRET);
    if(value)storage!.setItem(DEVICE_SECRET,value);
    else storage?.removeItem(DEVICE_SECRET);
    return {
        data:JSON.stringify(clean && {...clean,keyRef}),
        rollback(){
            if(!storage || storage.getItem(DEVICE_SECRET)!==value)return;
            if(previous)storage.setItem(DEVICE_SECRET,previous);
            else storage.removeItem(DEVICE_SECRET);
        }
    };
}

export async function saveSlot(slot:Slot|null){
    const prepared=prepareSlot(slot,SESSION_SPACE_ID);
    try{await DB.saveAsset(PET_API_KEY,prepared.data);}
    catch(error){prepared.rollback();throw error;}
}

export async function readSlot():Promise<Slot|null>{
    const raw=await DB.getAsset(PET_API_KEY);
    const saved:SavedSlot|null=raw && JSON.parse(raw);
    if(!saved)return null;
    const {keyRef,...slot}=saved;
    if(!keyRef || !rawSpaceStorage)return slot;
    const value=createSpaceStorage(rawSpaceStorage,SESSION_SPACE_ID).getItem(DEVICE_SECRET);
    if(!value)return slot;
    try{
        const local=JSON.parse(value);
        if(local.ref===keyRef && local.target===keyTarget(slot) && typeof local.key==='string')slot.config.apiKey=local.key;
    }catch{/* Damaged local credentials must not be used. */}
    return slot;
}


/** Presets are device-wide. Refresh the inline fallback in each personal DB before a preset disappears. */
export async function refreshPetPreset(id:string,config:APIConfig){
    for(const space of listUserSpaces()){
        const db=await openSpaceDB(space.id);
        await new Promise<void>((resolve,reject)=>{
            let prepared:ReturnType<typeof prepareSlot>|undefined;
            const tx=db.transaction('assets','readwrite'),assets=tx.objectStore('assets'),req=assets.get(PET_API_KEY);
            req.onsuccess=()=>{
                if(!req.result)return;
                try{const slot:Slot|null=JSON.parse(req.result.data);
                    if(slot?.presetId===id){
                        prepared=prepareSlot({presetId:id,config:pickDialogueApi(config)},space.id);
                        assets.put({id:PET_API_KEY,data:prepared.data});
                    }
                }catch{tx.abort();}
            };
            tx.oncomplete=()=>resolve();tx.onabort=()=>{prepared?.rollback();reject(tx.error || Error('桌宠 API 快照未能更新'));};
        });
    }
}
