import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import type {CharacterProfile} from '../../types';
import {trackEvent} from '../analytics';
import * as db from '../db';
import {saveVectorPet} from './saveLook';
import {SELF_PET_ID} from './self';
import {defaultUserProfile} from '../defaultProfiles';

const thumbnail=vi.hoisted(()=>vi.fn());
vi.mock('./runtime',()=>({loadPetRuntime:async()=>({exportPetThumbnail:thumbnail})}));
vi.mock('../analytics',async original=>({...await original<typeof import('../analytics')>(),trackEvent:vi.fn()}));

const char={id:'private-char',name:'私人角色',avatar:'',description:'',systemPrompt:'',memories:[],
    chibiStudio:{vectorPet:{project:{old:true},img:'旧图',updatedAt:2}}} as CharacterProfile;
const project={figure:{body:'01'},hairColor:'#181818'};
const changed=vi.fn();
beforeEach(async()=>{
    await db.DB.saveCharacter(char);
    const window=new EventTarget();
    window.addEventListener('desktop-pet-costume',changed);
    vi.stubGlobal('window',window);
    vi.clearAllMocks();
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});

it('衣柜只复用已验证的同一份试穿图，其他造型仍检查缺失贴图',async()=>{
    const image='data:image/png;base64,eA==';
    expect((await saveVectorPet(char.id,project,{project,image})).img).toBe(image);
    expect(thumbnail).not.toHaveBeenCalled();
    thumbnail.mockRejectedValueOnce({code:'missing-artwork'});
    await expect(saveVectorPet(char.id,{...project},{project,image})).rejects.toThrow('缺少自制贴图');
    expect(thumbnail).toHaveBeenCalledTimes(1);
});

it('自己首次保存使用默认用户资料，换装读取最新档案，旧表单不会抹掉造型或改写角色',async()=>{
    const database=await db.openDB();
    await new Promise<void>((resolve,reject)=>{
        const tx=database.transaction('user_profile','readwrite');
        tx.objectStore('user_profile').delete('me');
        tx.oncomplete=()=>resolve();
        tx.onabort=()=>reject(tx.error);
    });
    thumbnail.mockResolvedValueOnce('初始缩略图');
    const first=await saveVectorPet(SELF_PET_ID, project);
    expect(await db.DB.getUserProfile()).toMatchObject({...defaultUserProfile,chibiStudio:{vectorPet:first}});
    const profile={...defaultUserProfile,name:'小羽',chibiStudio:{vectorPet:first,home3D:{hair:{layers:{},extras:[]},img:'家园形象'}}};
    thumbnail.mockImplementationOnce(async()=>{
        await db.DB.saveUserProfile(profile);
        return '换装后缩略图';
    });
    const next=await saveVectorPet(SELF_PET_ID, {...project,hairColor:'#aa33ff'});
    expect(await db.DB.getUserProfile()).toMatchObject({name:'小羽',chibiStudio:{...profile.chibiStudio,vectorPet:next}});
    await db.DB.saveUserProfile({...profile,bio:'新简介'});
    expect(await db.DB.getUserProfile()).toMatchObject({bio:'新简介',chibiStudio:{...profile.chibiStudio,vectorPet:next}});
    expect(await db.DB.getCharacter(SELF_PET_ID)).toBeFalsy();
    expect((await db.DB.getCharacter(char.id))?.chibiStudio).toEqual(char.chibiStudio);
    expect(changed.mock.calls[1][0].detail).toEqual({id:SELF_PET_ID,slot:next});
});

it.each(['新图',''])('已渲染的工程和可选缩略图一同提交，不沿用旧图或覆盖更新的角色资料（%s）',async img=>{
    thumbnail.mockImplementationOnce(async()=>{
        await db.DB.saveCharacter({...char,name:'改过的名字'});
        return img;
    });
    const slot=await saveVectorPet(char.id,project);
    expect(thumbnail).toHaveBeenCalledWith(project,{optional:true});
    expect(slot).toEqual({project,updatedAt:expect.any(Number),...(img?{img}:{})});
    expect(await db.DB.getCharacter(char.id)).toMatchObject({name:'改过的名字',chibiStudio:{vectorPet:slot}});
    expect(changed).toHaveBeenCalledOnce();
    expect(changed.mock.calls[0][0].detail).toEqual({id:char.id,slot});
    expect(vi.mocked(trackEvent).mock.calls).toEqual([['保存桌宠造型',img?{结果:'成功'}:{结果:'已保存无缩略图',原因:'缩略图生成'}]]);
});

it('缺贴图、无效工程、角色已移除和存储失败不误报成功，造型与异常原文不进统计',async()=>{
    thumbnail.mockRejectedValueOnce(Object.assign(Error('私有路径'),{code:'missing-artwork'}))
        .mockRejectedValueOnce(Error('私有素材')).mockResolvedValue('新图');
    await expect(saveVectorPet(char.id,project)).rejects.toThrow('媒体备份');
    await expect(saveVectorPet(char.id,project)).rejects.toThrow('造型载入');
    await expect(saveVectorPet('missing',project)).rejects.toThrow('找不到');
    vi.spyOn(db,'openDB').mockRejectedValueOnce(new DOMException('私有信息','QuotaExceededError'))
        .mockRejectedValueOnce(Error('私有信息'));
    await expect(saveVectorPet(char.id,project)).rejects.toThrow('空间不足');
    await expect(saveVectorPet(char.id,project)).rejects.toThrow('写入本机');
    expect((await db.DB.getCharacter(char.id))?.chibiStudio).toEqual(char.chibiStudio);
    expect(changed).not.toHaveBeenCalled();
    expect(vi.mocked(trackEvent).mock.calls).toEqual(['缺少贴图','造型渲染','角色不存在','空间不足','本地写入']
        .map(原因=>['保存桌宠造型',{结果:'失败',原因}]));
});
