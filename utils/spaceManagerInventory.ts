import { AppID, type CharacterProfile } from '../types';
import { dataUrlToBlob, hashBlob } from '@rei-standard/blob-store';
import { sharedBlobId } from './sharedBlobPool';
import { openDB, openSpaceDB } from './db';
import { readStorePage } from './backupPageReader';
import { backupAssetField } from './backupMissingAssets';
import { CONTENT_FAVORITES_INDEX_ASSET_ID, imageFingerprint } from './contentFavorites';
import { REF_SOURCE_STORES } from './blobGc';
import { categoryOfAssetKey, categoryOfStore, STORAGE_CATEGORY_LABELS, type StorageCategoryKey } from './storageStats';
import { readAppLocks, type AppLock } from './appLock';
import { listMusicCovers } from './spaceManagerMusic';
import { protectedChatImageIds } from './spaceManagerContext';
import { startStepTrace } from './taskTrace';

export type PictureAction = 'chat' | 'gallery' | 'cover' | 'music' | 'card' | 'photo' | 'inspect';
type Source = {
    store: string; key: string | number; path: string[]; action: PictureAction;
    timestamp?: number; charId?: string; sourceMessageId?: number; group?: string;
    reviewKey?: string; hasNotes?: boolean; scheduleDate?: string;
};
export interface Picture {
    id: string; source: Source; pair?: Source;
    category: StorageCategoryKey; title: string;
    // A short handle only. Never retain all the original data URLs or message rows in React.
    handle: string; identity: string; bytes: number; missing: boolean; protected: boolean;
    context?: 'active' | 'outside' | 'unknown'; uses: number;
    /** 仅列表汇总项有值。展开同图位置后才可选具体日期。 */
    scheduleDays?: number;
    /** 旧格式直接把图片写在日程行内。合并展示后仍需逐份计算。 */
    inlineScheduleDays?: number;
    lockApps?: Set<string>; lockChats?: Set<string>;
}
export const titleOf = (item: Picture) => STORAGE_CATEGORY_LABELS[item.category];

/** 角色日程每天沿用看板图。只合并展示，保留原始位置供同图查询、保护检查和逐日清理。 */
export function groupScheduleCovers(pictures: Picture[]): Picture[] {
    const rows: Picture[] = [];
    const groups = new Map<string, number>();
    for (const pic of pictures) {
        const { store, action, charId } = pic.source;
        if (store === 'daily_schedule' && action === 'cover' && charId) {
            const key = JSON.stringify([charId, pic.identity, pic.missing]);
            const index = groups.get(key);
            if (index !== undefined) {
                const previous = rows[index];
                const latest = (pic.source.timestamp ?? 0) >= (previous.source.timestamp ?? 0) ? pic : previous;
                rows[index] = {
                    ...latest,
                    scheduleDays: (previous.scheduleDays ?? 1) + 1,
                    inlineScheduleDays: (previous.inlineScheduleDays ?? 0) + (pic.inlineScheduleDays ?? 0),
                };
                continue;
            }
            groups.set(key, rows.length);
        }
        rows.push(pic);
    }
    return rows;
}

/** 图片内容字节数估算。内嵌头图按日计，共用的文件跨日期、跨角色只计一次。 */
export function pictureBytes(items: Picture[]): number {
    const seen = new Set<string>();
    let bytes = 0;
    for (const pic of items) {
        const inline = pic.inlineScheduleDays ?? 0;
        bytes += inline * pic.bytes;
        if (inline < (pic.scheduleDays ?? 1) && !seen.has(pic.identity)) {
            seen.add(pic.identity);
            bytes += pic.bytes;
        }
    }
    return bytes;
}

export const canSelectPicture = (pic: Picture) => !pic.protected && !pic.scheduleDays && pic.source.action !== 'inspect';
const appMap: Partial<Record<StorageCategoryKey,AppID>> = {
    gallery: AppID.Gallery, music: AppID.Music, songwriting: AppID.Songwriting, journal: AppID.Journal,
    lifeRecord: AppID.LifeRecord, schedule: AppID.Schedule, appearance: AppID.Appearance, user: AppID.User,
    social: AppID.Social, friendFeed: AppID.FriendFeed, handbook: AppID.Handbook, chat: AppID.Chat,
    characters: AppID.Character, bank: AppID.Bank, date: AppID.Date, room: AppID.Room, vrWorld: AppID.VRWorld,
    guidebook: AppID.Guidebook, lifeSim: AppID.LifeSim, worldHome: AppID.WorldHome, xhs: AppID.XhsStock,
    customApps: AppID.AppManager, help: AppID.FAQ, novel: AppID.Novel, game: AppID.Game, study: AppID.Study,
    worldbook: AppID.Worldbook, hotNews: AppID.HotNews,
};
export function pictureLocked(item: Picture, locks: AppLock[]) {
    if (!locks.length) return false;
    const now=Date.now();
    return locks.some(l => l.until > now && (l.kind === 'chat'
        ? item.lockChats?.has(l.targetId) || item.lockChats?.has('*')
        : item.lockApps?.has(l.targetId)));
}
// A linked message, its photo and a separately uploaded alias must obey the same visibility rules.
function applyLocks(items:Picture[], independentOwners:Map<string, {charId?:string; group?:string}>) {
    const scopes=new Map<string,{apps:Set<string>;chats:Set<string>}>();
    for(const pic of items){
        const {source,category}=pic;
        // 独立收藏图的主键排在收藏索引之前。等整张表扫完再补归属，不依赖分页或记录顺序。
        const independent=category==='favorites' && source.store==='assets'
            && (independentOwners.has(String(source.key)) || String(source.key).startsWith('content_favorite_image_'));
        if(independent){
            const owner=independentOwners.get(String(source.key));
            source.charId=owner?.charId;
            source.group=owner?.group;
            pic.id=JSON.stringify([source,pic.handle]);
        }
        let scope=scopes.get(pic.identity);
        if(!scope){scope={apps:new Set(),chats:new Set()};scopes.set(pic.identity,scope);}
        const app=appMap[category];
        if(app)scope.apps.add(app);
        // 原消息删除后，独立收藏可能只剩素材编号，已无法确认是否来自群聊。
        if(source.group || source.store==='groups' || independent)scope.apps.add(AppID.GroupChat);
        if(category==='favorites')scope.apps.add(AppID.Gallery);
        if(source.action==='card')scope.apps.add(AppID.Music);
        if(category==='chat' || category==='gallery' || category==='favorites')scope.chats.add(source.charId||'*');
        pic.lockApps=scope.apps;pic.lockChats=scope.chats;
    }
}

const isToken = (v:string) => /^blobref:[\w]+$/.test(v);
const isInline = (v:string) => /^data:image\//i.test(v);
const isLocal = (v:unknown):boolean => typeof v === 'string' && (isToken(v) || isInline(v) || v.startsWith('blob:'));
export const handleFor = (value:string) => isToken(value) ? value : 'local:' + value.length + ':' + imageFingerprint(value);
export const galleryReviewKey = (row:any) => row.review
    ? imageFingerprint(JSON.stringify([row.review, row.reviewTimestamp])) : undefined;
export const valueAt = (row:any, path:string[]) => path.reduce((obj, k) => obj?.[k], row);
export const sourceTime = (row:any) => {
    const t = row.timestamp ?? row.lastActiveAt ?? row.createdAt ?? row.generatedAt;
    return Number.isFinite(t) && t > 0 && t < 8.64e15 ? t as number : undefined;
};
export function ownerOf(store:string, row:any):string|undefined {
    const id = store === 'songs' ? row.collaboratorId : store === 'characters' ? row.id
        : store === 'life_records' ? row.recordedBy : row.charId;
    return typeof id === 'string' && id && id !== 'user' ? id : undefined;
}

type FavoriteKeys = { refs: Set<string>; prints: Set<string> };
export function favoriteKeys(index:any): FavoriteKeys {
    const refs = new Set<string>(), prints = new Set<string>();
    for (const item of (Array.isArray(index) ? index : index?.items || [])) {
        if (item.kind === 'image') {
            prints.add(item.fingerprint);
            for (const ref of item.references || []) {
                if (ref.source === 'gallery') refs.add('gallery:' + ref.galleryImageId);
                if (ref.source === 'chat') refs.add('messages:' + ref.messageId);
                if (ref.source === 'favorite_asset') refs.add('assets:' + ref.assetId);
            }
        }
        for (const part of [item.snapshot, ...item.conversation || []]) {
            if (part && isLocal(part.content)) prints.add(imageFingerprint(part.content));
            if (part?.type==='image' && Number.isSafeInteger(part.messageId)) refs.add('messages:'+part.messageId);
        }
    }
    return {refs, prints};
}
export function sameFavoriteKeys(before:FavoriteKeys, after:FavoriteKeys) {
    const equal=(a:Set<string>,b:Set<string>)=>a.size===b.size && [...a].every(key=>b.has(key));
    return equal(before.refs,after.refs) && equal(before.prints,after.prints);
}
export function matchesFavorite(fav:FavoriteKeys, source:Source, value:string) {
    return fav.refs.has(source.store + ':' + source.key)
        || (fav.prints.size > 0 && fav.prints.has(imageFingerprint(value)));
}

interface FileInfo { bytes:number; identity:string; missing:boolean; other?:boolean }
// Only resolve handles found in this space. Two uploads can be aliases of the same physical file.
async function inspectHandles(handles:Set<string>, signal?:AbortSignal) {
    const db = await openSpaceDB('default');
    const infos = new Map<string, FileInfo>(), tokens = [...handles].filter(isToken);
    for (let i=0;i<tokens.length;i+=256) {
        signal?.throwIfAborted();
        await new Promise<void>((resolve,reject)=>{
            const tx=db.transaction('blob_assets'), store=tx.objectStore('blob_assets');
            tx.oncomplete=()=>resolve();
            tx.onabort=()=>reject(tx.error || new Error('图片池读取中断'));
            for (const handle of tokens.slice(i,i+256)) {
                const get=store.get(handle.slice(8));
                get.onsuccess=()=>{
                    const alias=get.result, canonical=alias?.sharedBlobId;
                    const record=(blob?:Blob)=>{
                        const mime=alias?.type || blob?.type;
                        infos.set(handle,{identity:canonical || handle, bytes:blob?.size || 0, missing:!blob?.size,
                            other:!!mime && !mime.startsWith('image/') && mime !== 'application/octet-stream'});
                    };
                    if (!canonical) return record(alias?.blob);
                    const original=store.get(canonical);
                    original.onsuccess=()=>record(original.result?.blob);
                };
            }
        });
    }
    return infos;
}

function categoryFor(store:string,row:any):StorageCategoryKey {
    if (store === 'daily_schedule') return 'schedule';
    if (store === 'assets') return categoryOfAssetKey(row.id);
    if (store === 'music') return 'music';
    if (store === 'local') return 'appearance';
    return categoryOfStore(store);
}
const imageField = /image|avatar|photo|icon|cover|albumPic|background|wallpaper|snapshot|picture|thumb|sprite|sticker|img/i;
const coverTables = new Set(['songs','daily_schedule','anniversaries']);
const stores = [...new Set([...REF_SOURCE_STORES,'diaries','handbook','journal_stickers','vr_music','xhs_stock','workout_routines','custom_apps'])];
const yieldUi = () => new Promise<void>(resolve=>setTimeout(resolve,0));

export async function scanPictures(characters:CharacterProfile[], signal?:AbortSignal, progress?:(done:number,total:number)=>void):Promise<Picture[]> {
    return (await scanPictureInventory(characters,signal,progress)).pictures;
}

export async function scanPictureInventory(characters:CharacterProfile[], signal?:AbortSignal, progress?:(done:number,total:number)=>void) {
    const trace=startStepTrace('pictureScan');
    try {
        const db=await openDB();
        const handles=new Set<string>(), pictures:Picture[]=[];
        const legacyCovers = new Map<string, string>();
        const tables=stores.filter(name=>db.objectStoreNames.contains(name));
        const favoriteHandles=new Set<string>();
        const independentOwners=new Map<string, {charId?:string; group?:string}>();
        let fav=favoriteKeys(null);
        // Read favorites first, before walking individual usages.
        tables.sort((a,b)=>Number(b==='assets')-Number(a==='assets'));
        function visit(store:string,row:any) {
            if (!row || typeof row !== 'object') return;
            const key=row.id ?? row.key ?? row.name ?? row.date;
            if (typeof key !== 'number' && typeof key !== 'string') return;
            const category=categoryFor(store,row);
            if (store==='assets' && row.id===CONTENT_FAVORITES_INDEX_ASSET_ID) {
                fav=favoriteKeys(row.data);
                for(const item of (Array.isArray(row.data)?row.data:row.data?.items || [])){
                    if(item.kind!=='image')continue;
                    const refs=item.references || [];
                    const group=item.groupId || refs.find((ref:any)=>ref.source==='chat' && ref.groupId)?.groupId;
                    for(const ref of refs){
                        if(ref.source==='favorite_asset')independentOwners.set(ref.assetId,{charId:ownerOf(store,item),group});
                    }
                }
            }
            if (store==='assets' && (row.id==='ls_mirror_v1' || category==='ttsCache' || category==='fonts')) return;
            const charId=ownerOf(store,row);
            let inlineCoverHandle: string | undefined;
            function emit(value:string,path:string[],action:PictureAction,title:string,owner=charId) {
                let group=store==='messages'?row.groupId:undefined;
                if(category==='favorites' && row.id===CONTENT_FAVORITES_INDEX_ASSET_ID){
                    const index=Array.isArray(row.data)?path[1]:path[2];
                    const saved=(Array.isArray(row.data)?row.data:row.data?.items)?.[index];
                    if(saved){
                        owner=ownerOf(store,saved);
                        group=saved.groupId;
                    }
                }
                const handle=handleFor(value);
                const source:Source={store,key,path,action,charId:owner,timestamp:sourceTime(row),
                    group,
                    sourceMessageId:store==='gallery' && Number.isSafeInteger(row.sourceMessageId)?row.sourceMessageId:undefined};
                if(action==='gallery')source.reviewKey=galleryReviewKey(row);
                if(store==='daily_schedule' && action==='cover') {
                    if(typeof row.date==='string')source.scheduleDate=row.date;
                    if(isInline(value))inlineCoverHandle=handle;
                }
                if(action==='chat' && row.metadata?.secretNoteIds?.length)source.hasNotes=true;
                handles.add(handle);
                const saved=category==='favorites' || matchesFavorite(fav,source,value);
                if(saved) favoriteHandles.add(handle);
                pictures.push({source,id:JSON.stringify([source,handle]),category,title,handle,identity:handle,
                    ...(action==='cover' && inlineCoverHandle===handle ? {inlineScheduleDays:1} : {}),
                    missing:value.startsWith('blob:'),protected:saved,uses:1,
                    bytes:isInline(value)?Math.max(0,Math.floor((value.length-value.indexOf(',')-1)*.75)-(value.endsWith('==')?2:value.endsWith('=')?1:0)):0});
            }
            function walk(obj:any,path:string[],depth:number) {
                if (depth>24 || !obj) return;
                if (typeof obj==='string') {
                    const field=path.at(-1) || '';
                    if (!isLocal(obj)) {
                        // Only structured assets, never arbitrary text in a conversation.
                        if (store==='assets' && obj.includes('blobref:') && /^\s*[\[{]/.test(obj)) for (const ref of new Set(obj.match(/blobref:\w+/g))) {
                            emit(ref,path,'inspect','嵌入图片');
                        }
                        return;
                    }
                    if (store==='messages' && path.join('.')==='content' && row.type!=='image' && row.type!=='emoji')return;
                    if (store==='music' && field==='value') return emit(obj,path,'music',row.source+' · '+row.title);
                    if (store==='gallery' && field==='url' && path.length===1) return emit(obj,path,'gallery','相册照片');
                    if (store==='messages' && field==='content' && path.length===1 && row.type==='image') {
                        const user=row.role==='user' && !row.groupId;
                        return emit(obj,path,user?'chat':'inspect',row.groupId?'群聊图片':user?'私聊图片':'收到的图片');
                    }
                    if (store==='messages' && path.join('.')==='metadata.song.albumPic' && row.type==='music_card' && !row.groupId)
                        return emit(obj,path,'card','音乐卡片封面');
                    if (coverTables.has(store) && path.length===1 && field==='coverImage')
                        return emit(obj,path,'cover',store==='songs'?'写歌 · '+(row.title || '未命名作品'):store==='daily_schedule'?'日程封面':'纪念日封面');
                    if (store==='life_records' && path.join('.')==='photoRef') return emit(obj,path,'photo','生活记录配图');
                    if (store==='tracker_entries') return emit(obj,path,'inspect','打卡照片');
                    if (isInline(obj) || imageField.test(path.join('.')) || isToken(obj))
                        emit(obj,path,'inspect',category==='favorites'?'收藏图片':backupAssetField(field).slice(0,24));
                    return;
                }
                if (typeof obj!=='object' || obj instanceof Blob || obj instanceof ArrayBuffer || ArrayBuffer.isView(obj)) return;
                for(const k of Object.keys(obj)) walk(obj[k],[...path,k],depth+1);
            }
            walk(row,[],0);
            return inlineCoverHandle;
        }
        for(const [i,store] of tables.entries()){
            trace.step('读取图片位置',i,tables.length,'项');
            progress?.(i,tables.length+2);
            let after:IDBValidKey|undefined;
            while(true) {
                signal?.throwIfAborted();
                const page=await readStorePage(db,store,after);
                for(const row of page.rows) {
                    const handle = visit(store,row);
                    // 同一头图可能在旧日期内嵌，在新日期已转为共享文件。只在本页读原文，不写库。
                    if (handle && !legacyCovers.has(handle)) {
                        signal?.throwIfAborted();
                        try {
                            legacyCovers.set(handle, sharedBlobId(await hashBlob(dataUrlToBlob(row.coverImage))));
                        } catch { legacyCovers.set(handle, handle); }
                    }
                }
                if(page.done)break;
                after=page.lastKey;
                await yieldUi();
            }
        }
        for(const cover of await listMusicCovers()) visit('music',{id:cover.key,charId:cover.charId,source:cover.source,title:cover.title,value:cover.value});
        for(const key of ['os_theme','custom_icons','os_custom_icons','tama_style','companion_frame','companion_layout','mg_style']) {
            const data=localStorage.getItem(key);
            if(!data)continue;
            try{visit('local',{id:key,data:JSON.parse(data)});}catch{ /* malformed preferences are left alone */ }
        }
        progress?.(tables.length,tables.length+2);
        trace.step('核对文件与收藏');
        const files=await inspectHandles(handles,signal);
        const identityOf = (handle:string) => files.get(handle)?.identity ?? legacyCovers.get(handle) ?? handle;
        const favorites=new Set([...favoriteHandles].map(identityOf));
        const chat=new Map<number,Picture>(), pairs=new Set<Picture>();
        for(const pic of pictures){
            const info=files.get(pic.handle);
            if(info) Object.assign(pic,info);
            else pic.identity=identityOf(pic.handle);
            pic.protected=favorites.has(pic.identity);
            if(pic.source.action==='chat')chat.set(Number(pic.source.key),pic);
        }
        for(const pic of pictures){
            const msg=chat.get(pic.source.sourceMessageId!);
            if(pic.source.action==='gallery' && msg && !pairs.has(msg) && msg.source.charId===pic.source.charId && pic.handle===msg.handle){
                pic.pair=msg.source;
                pic.id=JSON.stringify([pic.source,pic.handle,pic.pair]);
                pairs.add(msg);
            }
        }
        applyLocks(pictures,independentOwners);
        const result=pictures.filter(pic=>!pairs.has(pic) && !files.get(pic.handle)?.other);
        const uses=new Map<string,number>();
        for(const pic of result)uses.set(pic.identity,(uses.get(pic.identity)||0)+1);
        progress?.(tables.length+1,tables.length+2);
        trace.step('核对聊天范围');
        const owners=new Map(characters.map(c=>[c.id,c]));
        const ranges=new Map<string,Set<number>|null>();
        for(const pic of result){
            pic.uses=uses.get(pic.identity)!;
            const msg=pic.pair || pic.source;
            if(msg.hasNotes)pic.source.action='inspect';
            if(msg.action!=='chat')continue;
            signal?.throwIfAborted();
            const owner=owners.get(msg.charId || '');
            if(owner && !ranges.has(owner.id))ranges.set(owner.id,await protectedChatImageIds(owner).catch(()=>null));
            const range=owner && ranges.get(owner.id);
            pic.context=range ? range.has(Number(msg.key))?'active':'outside':'unknown';
        }
        const locks=readAppLocks();
        return {pictures: result.filter(pic=>!pictureLocked(pic,locks)), favorites: fav};
    } finally { trace.clear(); }
}

export function suggested(pic:Picture,now=Date.now()) {
    if(pic.protected || pic.source.reviewKey || pic.source.action==='inspect' || pic.context==='active' || pic.context==='unknown')return false;
    return pic.missing || (pic.context==='outside' && pic.uses===1 && !!pic.source.timestamp && pic.source.timestamp<now-90*86400000);
}
