import type {VectorPetStudioSlot} from '../../types';
import {trackEvent} from '../analytics';
import {openDB} from '../db';
import {defaultUserProfile} from '../defaultProfiles';
import {loadPetRuntime,type Project} from './runtime';
import {isSelfPet} from './self';
import { IS_PACKAGED_APP } from '../iosPackage';

class LookSaveError extends Error {}
export function lookSaveMessage(error:unknown){
    return error instanceof LookSaveError ? error.message : '穿搭载入失败，请重试';
}

async function writeLook(id:string,slot:VectorPetStudioSlot){
    const db=await openDB();
    await new Promise<void>((resolve,reject)=>{
        const self=isSelfPet(id), table=self?'user_profile':'characters';
        const tx=db.transaction(table,'readwrite');
        const store=tx.objectStore(table), read=store.get(self?'me':id);
        let missing=false;
        read.onsuccess=()=>{
            const owner=read.result ?? (self?{...defaultUserProfile,id:'me'}:null);
            if(!owner){missing=true;tx.abort();return;}
            store.put({...owner,chibiStudio:{...owner.chibiStudio,vectorPet:slot}});
        };
        tx.oncomplete=()=>resolve();
        tx.onabort=()=>reject(missing ? new LookSaveError('未找到该角色，请返回阵容重新选择') : tx.error);
    });
}

// A wardrobe try-on already rendered and checked this exact immutable project.
// Other save paths still validate every piece of artwork during rendering.
export async function saveVectorPet(id:string,project:Project,preview?:{project?:Project;image?:string}){
    let img:string;
    try{
        if(preview?.project===project && preview.image?.startsWith('data:image/png;base64,')){
            img=preview.image;
        }else{
            const runtime=await loadPetRuntime();
            img=await runtime.exportPetThumbnail(project,{optional:true});
        }
    }catch(error){
        const missing=(error as {code?:string})?.code==='missing-artwork';
        trackEvent('保存桌宠造型',{结果:'失败',原因:missing?'缺少贴图':'造型渲染'});
        throw new LookSaveError(missing?'缺少自制贴图，请先恢复对应的媒体备份':'造型载入失败，请检查网络或部件后重试');
    }
    const slot:VectorPetStudioSlot={project,updatedAt:Date.now(),...(img?{img}:{})};
    try{
        await writeLook(id,slot);
    }catch(error){
        const full=(error as {name?:string})?.name==='QuotaExceededError';
        trackEvent('保存桌宠造型',{结果:'失败',原因:error instanceof LookSaveError?'角色不存在':full?'空间不足':'本地写入'});
        if(error instanceof LookSaveError)throw error;
        throw new LookSaveError(full?'本机存储空间不足，请释放空间后重新保存':`造型未能写入本机，请检查${IS_PACKAGED_APP ? '设备剩余空间' : '浏览器存储'}后重试`);
    }
    window.dispatchEvent(new CustomEvent('desktop-pet-costume',{detail:{id,slot}}));
    trackEvent('保存桌宠造型',img?{结果:'成功'}:{结果:'已保存无缩略图',原因:'缩略图生成'});
    return slot;
}
