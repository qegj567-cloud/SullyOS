import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterProfile, GalleryImage, SongSheet } from '../types';
import { DB, openDB } from './db';
import { commitSpaceRows } from './userSpaceData';
import { saveGalleryImageContentFavorite,saveConversationContentFavorite } from './contentFavorites';
import { putImageBlob } from './blobRef';
import { cleanPictures, picturePreview, scanPictures, suggested } from './spaceManager';
import { APP_LOCKS_KEY } from './appLock';
import { recordPictureClean, recordPictureFilter, recordPictureScan } from './spaceManagerAnalytics';
import { trackEvent } from './analytics';

vi.mock('./analytics',async original=>({...await original<typeof import('./analytics')>(),trackEvent:vi.fn()}));

const char={id:'owner',name:'测试',contextLimit:10} as CharacterProfile;
async function photo(key:string, url:string, owner=char.id) {
    const sourceMessageId=await DB.saveMessage({charId:owner,type:'image',role:'user',content:url,timestamp:100});
    const image={id:key,url,charId:owner,timestamp:110,sourceMessageId};
    await DB.saveGalleryImage(image);
    return image;
}
const imageFile=()=>new Blob(['shared bytes'],{type:'image/png'});
const song=(coverImage:string)=>({id:'s',title:'春日',collaboratorId:char.id,coverImage,lastActiveAt:1} as SongSheet);
beforeEach(async()=>{
    localStorage.clear();
    await commitSpaceRows(await openDB(),{gallery:[],messages:[],assets:[],songs:[],life_records:[],anniversaries:[]},true);
});
describe('空间管家',()=>{
    it('相册新增或修改点评后旧选择失效，有点评的照片不推荐清理',async()=>{
        const row=await photo('reviewed','blobref:b_missing_reviewed');
        const selected=await scanPictures([]);
        await DB.updateGalleryImageReview(row.id,'第一条点评');
        expect((await cleanPictures(selected,[])).removed).toBe(0);
        const reviewed=await scanPictures([]);
        expect(reviewed).toHaveLength(1);
        expect(reviewed[0].source.reviewKey).toBeTruthy();
        expect(suggested({...reviewed[0],context:'outside'})).toBe(false);
        await DB.updateGalleryImageReview(row.id,'更新过的点评');
        expect((await cleanPictures(reviewed,[])).removed).toBe(0);
        expect(await DB.getGalleryImageById(row.id)).toMatchObject({review:'更新过的点评'});
        expect(await DB.getMessageById(row.sourceMessageId)).toBeTruthy();
    });
    it('私聊图片新增小秘密后，配对的照片和原消息都不能在管家里删除',async()=>{
        const row=await photo('linked','blobref:b_missing_linked');
        const selected=await scanPictures([char]);
        await DB.updateMessageMetadata(row.sourceMessageId,()=>({secretNoteIds:[123456]}));
        const current=await scanPictures([char]);
        expect(current).toHaveLength(1);
        expect(current[0].source.action).toBe('inspect');
        expect((await cleanPictures(selected,[char])).removed).toBe(0);
        expect(await DB.getMessageById(row.sourceMessageId)).toBeTruthy();
        expect(await DB.getGalleryImageById(row.id)).toBeTruthy();
    });
    it('合并收藏转换旧图格式后仍保护消息和相册，聊天锁同时隐藏收藏快照',async()=>{
        const row=await photo('legacy','data:image/png;base64,AQID');
        await saveConversationContentFavorite([(await DB.getMessageById(row.sourceMessageId))!],char.id,'甲','我');
        const items=await scanPictures([char]);
        expect(items.some(p=>p.source.store==='gallery' && p.protected)).toBe(true);
        expect(items.some(p=>p.category==='favorites' && p.protected)).toBe(true);
        localStorage.setItem(APP_LOCKS_KEY,JSON.stringify([{kind:'chat',targetId:char.id,byCharId:'x',at:Date.now(),until:Date.now()+10000}]));
        expect(await scanPictures([char])).toHaveLength(0);
    });
    it('只有本地图片可预览，正文里的令牌、远程网址和音频都不展示',async()=>{
        await DB.saveMessage({role:'user',type:'text',content:'blobref:b_missing_file',charId:char.id});
        await photo('external','https://example.invalid/test.png');
        const audio=await putImageBlob(new Blob(['audio'],{type:'audio/wav'}));
        await DB.saveAssetRaw('audio-only',{ref:audio});
        expect(await scanPictures([char])).toHaveLength(0);
    });
    it('匹配原发送，保留重复发送和同文件的其他角色，向实际受影响的角色发送刷新信号',async()=>{
        const url=await putImageBlob(imageFile());
        const a=await photo('a',url), b=await photo('b',url), c=await photo('c',url,'other');
        const items=await scanPictures([char]);
        const hit=items.find(p=>p.source.key==='a')!;
        expect(hit.context).toBe('active');
        expect(hit.uses).toBe(3);
        expect(suggested(hit)).toBe(false);
        const notify=vi.fn();
        const result=await cleanPictures([hit],[char],notify);
        expect(result.removed).toBe(1);
        expect(notify).toHaveBeenCalledWith(char.id);
        expect(await DB.getMessageById(a.sourceMessageId)).toBeNull();
        for(const img of [b,c]){
            expect(await DB.getMessageById(img.sourceMessageId)).toMatchObject({content:url});
            expect(await DB.getGalleryImageById(img.id)).toMatchObject({url});
        }
    });

    it('同一文件多个上传令牌与收藏保护联动，确认之前临时收藏也不会被删',async()=>{
        const first=await putImageBlob(imageFile()), second=await putImageBlob(imageFile());
        const current=await photo('saved',first);
        await DB.saveSong(song(second));
        const old=await scanPictures([char]);
        await saveGalleryImageContentFavorite(current,char.name);
        const now=await scanPictures([char]);
        expect(now.filter(p=>p.protected)).toHaveLength(2);
        expect((await cleanPictures(old,[char])).removed).toBe(0);
        expect((await DB.getAllSongs())[0].coverImage).toBe(second);
        expect(await DB.getMessageById(current.sourceMessageId)).toBeTruthy();
    });

    it('原图被换掉、原来缺失的文件得到修补、筛选后角色被锁，都重新核对',async()=>{
        const original='blobref:b_unknown_photo';
        const row=await photo('x',original);
        const old=await scanPictures([char]);
        await DB.putBlobAsset(original.slice(8),imageFile());
        expect((await cleanPictures(old,[char])).removed).toBe(0);
        const ready=await scanPictures([char]);
        localStorage.setItem(APP_LOCKS_KEY,JSON.stringify([{kind:'chat',targetId:char.id,byCharId:'x',at:Date.now(),until:Date.now()+10000}]));
        expect((await scanPictures([char])).length).toBe(0);
        expect(await picturePreview(ready[0])).toBeUndefined();
        expect((await cleanPictures(ready,[char])).removed).toBe(0);
        localStorage.removeItem(APP_LOCKS_KEY);
        await DB.updateMessage(row.sourceMessageId,'blobref:b_replaced');
        expect((await cleanPictures(ready,[char])).removed).toBe(0);
        expect(await DB.getGalleryImageById('x')).toBeTruthy();
    });

    it('旧相册不按图片内容碰运气，错角色、错消息、群聊和缺编号都不会连删',async()=>{
        const url='data:image/png;base64,AQID';
        const from=await photo('a',url);
        const group=await DB.saveMessage({charId:char.id,role:'user',groupId:'g',type:'image',content:url});
        const ai=await DB.saveMessage({charId:char.id,role:'assistant',type:'image',content:url});
        const variants:GalleryImage[]=[
            {...from,id:'bad-char',charId:'other'}, {...from,id:'bad-group',sourceMessageId:group},
            {...from,id:'legacy',sourceMessageId:undefined}, {...from,id:'bad-role',sourceMessageId:ai},
        ];
        for(const item of variants)await DB.saveGalleryImage(item);
        const items=(await scanPictures([char])).filter(p=>p.source.store==='gallery'&&p.source.key!=='a');
        expect(items).toHaveLength(4);
        expect(items.every(p=>!p.pair)).toBe(true);
        expect((await cleanPictures(items,[char])).removed).toBe(4);
        for(const id of [group,ai,from.sourceMessageId])expect(await DB.getMessageById(id)).toMatchObject({content:url});
    });

    it('仅建议看已退出窗口且超过九十天的单处私聊图、确实失效的封面，不碰音频和其他应用的记录',async()=>{
        const url='data:image/png;base64,AQID';
        await photo('old',url);
        for(let i=0;i<60;i++)await DB.saveMessage({charId:char.id,role:'user',type:'text',content:'新对话'});
        await DB.saveSong(song('blobref:b_lost_song'));
        const items=await scanPictures([char]);
        const old=items.find(p=>p.source.key==='old')!;
        expect(old.context).toBe('outside');
        expect(suggested(old)).toBe(true);
        expect(suggested(old,1000)).toBe(false);
        expect(await picturePreview(old)).toBe(url);
        expect(JSON.stringify(items)).not.toContain('base64');
        const cover=items.find(p=>p.source.store==='songs')!;
        expect(cover.missing).toBe(true);
        expect(suggested(cover)).toBe(true);
        expect((await cleanPictures([cover],[char])).removed).toBe(1);
        expect((await DB.getAllSongs())[0]).toMatchObject({title:'春日'});
        expect(await DB.getGalleryImageById('old')).toBeTruthy();
    });
    it('统计只接收固定枚举，未知筛选或文件名不能传给统计服务',()=>{
        vi.mocked(trackEvent).mockClear();
        recordPictureFilter('owner');
        recordPictureScan('failed');
        recordPictureClean('skipped',false);
        recordPictureFilter('角色名.png'); recordPictureFilter('__proto__');
        recordPictureScan('私人歌曲' as never); recordPictureClean('头像' as never,true);
        expect(vi.mocked(trackEvent).mock.calls).toEqual([
            ['空间管家筛选',{方式:'角色'}],['空间管家扫描',{结果:'失败',原因:'本机读取'}],
            ['空间管家清理',{范围:'手动选择',结果:'有跳过',原因:'保护或记录变化'}],
        ]);
    });
});
