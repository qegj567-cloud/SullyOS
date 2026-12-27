import {AppID} from '../../types';
import type {useOS} from '../../context/OSContext';
import {createLocalId} from '../localId';
import {androidPetIsCurrent,finishAndroidPetScreenshot,readAndroidPetScreenshot} from './androidPet';
import {isSelfPet} from './self';
import {isPetReleased} from './petRecord';
import {comment} from './commentary';
import {savePetCard,petEvent} from './actions';
import {changePets} from './store';
import {record,type PetState} from './state';

type ShotContext = {
    os:Pick<ReturnType<typeof useOS>,'isLocked'|'characters'|'userProfile'|'apiConfig'|'apiPresets'|'realtimeConfig'>;
    state:PetState;
};
type Share = {ticket:string;photo?:boolean} | {image:string};

export function isPetScreenshot(value:unknown):value is string {
    return typeof value==='string' && value.length<=6*1024*1024 &&
        /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(value);
}

// 失败抛出原因，由界面显示；期间已收回、锁屏或取消的返回 undefined。
// Only an explicit confirmation on the phone overlay may run in the background.
// No page title, DOM, screen capture or automatic observation settings enter this path.
export async function sharePetScreenshot(id:string,source:Share,current:()=>ShotContext,signal:AbortSignal){
    const ticket='ticket' in source ? source.ticket : undefined;
    const {os}=current();
    const char=os.characters.find(c=>c.id===id);
    const valid=()=>{
        const latest=current();
        return !signal.aborted && !latest.os.isLocked && !isSelfPet(id) &&
            latest.os.userProfile===os.userProfile && latest.os.characters.some(c=>c.id===id) &&
            isPetReleased(latest.state,id) && androidPetIsCurrent(id,ticket) &&
            ('ticket' in source ? !!ticket : !document.hidden);
    };
    let reply:string|undefined;
    let motion:string|undefined;
    try{
        if(!char || !valid())return;
        const image='ticket' in source ? await readAndroidPetScreenshot(id,source.ticket) : source.image;
        if(!isPetScreenshot(image) || !valid())return;
        petEvent('手动发起');petEvent('截图看页');
        const lines=await comment(char,os.userProfile,os.apiConfig,os.apiPresets,
            {screenshot:true,photo:'photo' in source && source.photo,text:'本次只分享这一张图片。',image},valid,signal,os.realtimeConfig);
        if(!valid()){petEvent('页面已变');return;}
        const title='photo' in source && source.photo?'手机图片':'手机截图';
        await savePetCard(id,'assistant',{type:'pet_view_card',title,mode:'image',text:lines[0].text});
        if(!valid()){petEvent('页面已变');return;}
        lines[0].sentToChat=true;
        reply=lines[0].text;
        motion=lines[0].motion;
        petEvent('生成成功');
        await changePets(s=>{
            if(valid()&&isPetReleased(s,id))record(s,{id:createLocalId(),appId:AppID.DesktopPet,
                appLabel:title,timestamp:Date.now(),trigger:'manual',lines});
        });
        return valid()?reply:undefined;
    }catch(error){
        // 短评已发进私聊，只是手记没存上：照常算收到
        if(reply)console.warn('[桌宠] 短评手记保存失败',error);
        else petEvent(valid()?'请求失败':'页面已变');
        if(!valid())return;
        if(!reply)throw error;
        return reply;
    }finally{
        if(ticket){
            const currentReply=valid()?reply:undefined;
            await finishAndroidPetScreenshot(id,ticket,currentReply,currentReply?motion:undefined).catch(()=>{});
        }
    }
}
