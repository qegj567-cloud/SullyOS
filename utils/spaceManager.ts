import type { CharacterProfile } from '../types';
import { openDB } from './db';
import { deleteMessageVoice } from './messageVoiceStorage';
import { CONTENT_FAVORITES_INDEX_ASSET_ID } from './contentFavorites';
import { readAppLocks } from './appLock';
import { withSharedAssetLock } from './sharedAssetLock';
import { runBlobGc } from './blobGc';
import { startStepTrace } from './taskTrace';
import { listMusicCovers, clearMusicCovers } from './spaceManagerMusic';
import {
    favoriteKeys, matchesFavorite, handleFor, valueAt, sourceTime, ownerOf,
    scanPictureInventory, sameFavoriteKeys, galleryReviewKey, pictureLocked, canSelectPicture, type Picture,
} from './spaceManagerInventory';

export { scanPictures, pictureLocked, suggested, titleOf, groupScheduleCovers, pictureBytes, canSelectPicture, type Picture } from './spaceManagerInventory';

export async function picturePreview(item:Picture):Promise<string|undefined> {
    if(item.missing || pictureLocked(item,readAppLocks()))return;
    if(item.handle.startsWith('blobref:'))return item.handle;
    const {store,key,path}=item.source;
    let value:unknown;
    if(store==='music')value=(await listMusicCovers()).find(c=>c.key===key)?.value;
    else if(store==='local')value=valueAt({data:JSON.parse(localStorage.getItem(String(key))||'null')},path);
    else {
        const db=await openDB();
        value=await new Promise((resolve,reject)=>{
            const req=db.transaction(store).objectStore(store).get(key);
            req.onsuccess=()=>resolve(valueAt(req.result,path));
            req.onerror=()=>reject(req.error);
        });
    }
    if(typeof value==='string' && value.startsWith('data:image/') && handleFor(value)===item.handle)return value;
}

type Source=Picture['source'];
function unchanged(source:Source,row:any,handle:string,fav:ReturnType<typeof favoriteKeys>){
    if(!row || row.id!==source.key || ownerOf(source.store,row)!==source.charId || sourceTime(row)!==source.timestamp)return false;
    const value=valueAt(row,source.path);
    if(typeof value!=='string' || handleFor(value)!==handle || matchesFavorite(fav,source,value))return false;
    switch(source.action){
        case 'chat': return row.type==='image' && row.role==='user' && !row.groupId && !row.metadata?.secretNoteIds?.length;
        case 'gallery': return row.sourceMessageId===source.sourceMessageId && galleryReviewKey(row)===source.reviewKey;
        case 'card': return row.type==='music_card' && !row.groupId;
        case 'cover': case 'photo': return true;
        default:return false;
    }
}

// All selected DB owners, including each matched message/gallery pair, commit together.
// Operations are serial within the transaction so old inline images never accumulate.
async function removeRows(items:Picture[], covers:Map<string,string>, expected:ReturnType<typeof favoriteKeys>):Promise<Picture[]> {
    if(!items.length)return [];
    const db=await openDB();
    return new Promise((resolve,reject)=>{
        const stores=new Set(['assets','messages',...items.map(p=>p.source.store)]);
        const tx=db.transaction([...stores],'readwrite');
        const assets=tx.objectStore('assets'), messages=tx.objectStore('messages');
        const removed:Picture[]=[];
        tx.onabort=()=>reject(tx.error || new Error('清理事务已中止'));
        tx.oncomplete=()=>resolve(removed);
        const favorites=assets.get(CONTENT_FAVORITES_INDEX_ASSET_ID);
        favorites.onsuccess=()=>{
            const fav=favoriteKeys(favorites.result?.data);
            // An alias may have been favorited while the scan was resolving shared files.
            if(!sameFavoriteKeys(expected,fav))return;
            let index=0;
            function dropMessage(row:any){
                deleteMessageVoice(assets,row.id);
                messages.delete(row.id);
            }
            function next(){
                if(index===items.length)return;
                const pic=items[index++], {source,pair}=pic;
                const store=tx.objectStore(source.store);
                const get=store.get(source.key);
                get.onsuccess=()=>{
                    const row=get.result;
                    if(pictureLocked(pic,readAppLocks()) || !unchanged(source,row,pic.handle,fav))return next();
                    if(pair){
                        const linked=messages.get(pair.key);
                        linked.onsuccess=()=>{
                            const msg=linked.result;
                            if(unchanged(pair,msg,pic.handle,fav) && msg.content===row.url
                                && msg.id===row.sourceMessageId && msg.charId===row.charId){
                                dropMessage(msg);store.delete(row.id);removed.push(pic);
                            }
                            next();
                        };
                        return;
                    }
                    switch(source.action){
                        case 'gallery':store.delete(row.id);break;
                        case 'chat':dropMessage(row);break;
                        case 'photo':delete row.photoRef;store.put(row);break;
                        case 'cover':
                            if(source.store==='songs')covers.set(row.id,row.coverImage);
                            if(source.store==='daily_schedule')row.coverImage='';
                            else delete row.coverImage;
                            store.put(row);break;
                        case 'card':row.metadata.song.albumPic='';store.put(row);break;
                        default:return next();
                    }
                    removed.push(pic);
                    next();
                };
            }
            next();
        };
    });
}

export async function cleanPictures(selected:Picture[],characters:CharacterProfile[],
    onChatChange?:(charId:string)=>void) {
    const trace=startStepTrace('pictureClean');
    const confirmed=new Map(selected.filter(canSelectPicture).map(p=>[p.id,p]));
    const removed:Picture[]=[];
    let deferred=false,musicFailed=false;
    try{
        trace.step('复核图片和收藏');
        await withSharedAssetLock('exclusive',async()=>{
            // Never execute paths supplied by a caller. Re-discover typed slots, protection and pairs.
            const {pictures,favorites}=await scanPictureInventory(characters);
            const current=pictures.filter(pic=>{
                const prior=confirmed.get(pic.id);
                return prior && !pic.protected && pic.source.action!=='inspect' && prior.missing===pic.missing
                    && prior.identity===pic.identity && prior.context===pic.context && pic.title===prior.title;
            });
            trace.step('移除选中的图片位置');
            const covers=new Map<string,string>();
            const records=await removeRows(current.filter(p=>p.source.store!=='music'),covers,favorites);
            removed.push(...records);
            const charIds=new Set<string>();
            for(const p of records){
                if(p.pair || p.source.store==='messages')if(p.source.charId)charIds.add(p.source.charId);
            }
            if(typeof window!=='undefined'){
                if(covers.size)window.dispatchEvent(new CustomEvent('space-manager-song-covers',{detail:covers}));
                if(charIds.size)window.dispatchEvent(new CustomEvent('active-msg-progress'));
            }
            for(const charId of charIds){
                onChatChange?.(charId);
            }
            // localStorage and IndexedDB cannot share a transaction. Report partial success explicitly.
            const music=current.filter(p=>p.source.store==='music');
            if(music.length)try{
                const latest=new Map((await listMusicCovers()).map(c=>[c.key,c]));
                const slots=music.flatMap(p=>{
                    const cover=latest.get(String(p.source.key));
                    return cover && handleFor(cover.value)===p.handle && !pictureLocked(p,readAppLocks())
                        && p.title===cover.source+' · '+cover.title
                        && p.source.charId===ownerOf('music',cover)?[cover]:[];
                });
                let favoritesChanged=false;
                const n=await clearMusicCovers(slots,index=>{
                    favoritesChanged=!sameFavoriteKeys(favorites,favoriteKeys(index));
                    return !favoritesChanged;
                });
                if(n===slots.length)removed.push(...music.filter(p=>slots.some(slot=>slot.key===p.source.key)));
                else if(!favoritesChanged)musicFailed=true;
            }catch{musicFailed=true;}
        });
        const ids=new Set(removed.filter(p=>!p.missing && p.handle.startsWith('blobref:')).map(p=>p.handle.slice(8)));
        if(ids.size){
            trace.step('核对共享文件');
            try{
                const gc=await runBlobGc(undefined,ids);
                deferred=gc.aborted || gc.deleted<ids.size;
            }catch{deferred=true;}
        }
        return {removed:removed.length, skipped:selected.length-removed.length, deferred, musicFailed};
    }finally{trace.clear();}
}
