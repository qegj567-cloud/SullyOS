import {hashBlob} from '@rei-standard/blob-store';
import type {EmojiCategory} from '../../types';
import {DB} from '../db';
import {importSticker,isPrivateStickerGroup} from '../emojiLibrary';
import {petEvent} from './actions';

// Category IDs are local to the current user space. Follow renames, and leave
// existing stickers alone if the user has shared a previous workshop folder.
function personalFolder(groups:EmojiCategory[]):EmojiCategory {
    const current=groups.find(g=>/^pet_stickers_personal(?:_\d+)?$/.test(g.id)&&isPrivateStickerGroup(g));
    if(current)return current;
    for(let i=1;;i++){
        const id='pet_stickers_personal'+(i===1?'':'_'+i);
        const name='我的桌宠'+(i===1?'':' '+i);
        if(!groups.some(g=>g.id===id||g.name===name))return {id,name,personalOnly:true};
    }
}

export async function installPersonalStickers(samples:readonly {label:string;pose:string;blob:Blob}[],
    project:Blob,signal:AbortSignal){
    signal.throwIfAborted();
    if(!project.size||!samples.length)throw Error('请先选好表情');
    const groups=await DB.getEmojiCategories();
    const group=personalFolder(groups);
    let newGroup=!groups.some(g=>g.id===group.id);
    const names=new Map<string,string>();
    if(!newGroup){
        for(const item of await DB.getEmojis()){
            if(item.categoryId===group.id&&item.contentHash)names.set(item.contentHash,item.name);
        }
    }
    let added=0;
    try{
        for(const {label,pose,blob} of samples){
            signal.throwIfAborted();
            const hash=await hashBlob(blob);
            const name=names.get(hash)||'我·'+label;
            signal.throwIfAborted();
            const saved=await importSticker({name,group:group.name,read:async()=>blob},group,newGroup,
                new Map(),undefined,{project,pose,sully:false});
            newGroup=false;
            names.set(hash,saved.name);
            if(!saved.duplicate)added++;
        }
        return {added,duplicate:samples.length-added,folder:group.name};
    }catch(error){
        if(added&&!signal.aborted)throw Error('已加入 '+added+' 张，剩余表情未完成。可以重试，重复的会跳过。');
        throw error;
    }finally{
        if(added)petEvent('装入表情');
    }
}
