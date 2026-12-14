import {DB} from '../db';
import {AppID,type CharacterProfile} from '../../types';
import type {useOS} from '../../context/OSContext';
import {appShortcutLaunch} from '../appShortcutLaunch';
import {trackEvent} from '../analytics';
import type {Line} from './state';

const petActions=['导出透明立绘','立绘导出失败','打开旅行图鉴','查看图鉴藏品','语料工坊','语料扫描','语料改写','语料生成成功','语料生成失败','语料保存','语料保存失败','文字看页','截图看页','分享明信片','生成表情','导出表情','寄出表情','装入表情','表情失败','进修','旅行','抉择','收明信片','导出明信片','动作点播','同台演出','启用','出勤','投喂','出发','带话私聊','手动发起','自动发起','生成成功','请求失败','隐私拦截','页面已变'] as const;
export type PetAction=typeof petActions[number];
export function petEvent(action:PetAction){if(petActions.includes(action))trackEvent('随行桌宠互动',{动作:action});}
export function recordPetPerformance(count:number){
    if(count===1)petEvent('动作点播');
    else if(count===2 || count===3)petEvent('同台演出');
}
type ChatNavigation=Pick<ReturnType<typeof useOS>,'setActiveCharacterId'|'openApp'>;
export function openPetChat(os:ChatNavigation,charId:string){
    os.setActiveCharacterId(charId);os.openApp(AppID.Chat);
    petEvent('带话私聊');
}
export function petChat(os:ChatNavigation,line:Line){
    if(!line.sentToChat && line.text){
        const key='chat_draft_'+line.charId;
        localStorage.setItem(key,[localStorage.getItem(key),(line.borrowed?'你刚才借桌宠看屏幕时说「':'我的桌宠刚才说「')+line.text+'」，'].filter(Boolean).join('\n'));
    }
    openPetChat(os,line.charId);
    if(!line.sentToChat)window.dispatchEvent(new CustomEvent('desktop-pet-chat-draft',{detail:line.charId}));
}
export function visitCare(os:Pick<ReturnType<typeof useOS>,'openApp'>,char:CharacterProfile){
    appShortcutLaunch.request({appId:AppID.DesktopPet,entryId:'care',characterId:char.id});
    os.openApp(AppID.DesktopPet);
}

export async function savePetCard(charId:string,role:'user'|'assistant',data:Record<string,unknown>){
    await DB.saveMessage({charId,role,type:'score_card',metadata:{scoreCard:data},content:String(data.text||data.title||'桌宠卡片'),timestamp:Date.now()});
    window.dispatchEvent(new CustomEvent('active-msg-progress',{detail:{charId}}));
}
