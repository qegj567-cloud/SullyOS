import {DB} from '../db';
import {AppID,type CharacterProfile} from '../../types';
import type {useOS} from '../../context/OSContext';
import {appShortcutLaunch} from '../appShortcutLaunch';
import {trackEvent} from '../analytics';
import {isSelfPet} from './self';
import type {Line} from './state';

const phoneActions=[
    '打开悬浮授权','悬浮窗未授权','放到手机桌面','收回手机桌宠',
    '悬浮状态失败','打开悬浮授权失败','放到手机桌面失败','收回手机桌宠失败',
    '桌面养成失败','开启截图提醒','关闭截图提醒','截图提醒失败','桌面截图确认','桌面截图拒绝',
] as const;
const closetActions=[
    '打开随行衣柜','悬浮打开衣柜','衣柜读取失败','衣柜存整套','衣柜整理失败','衣柜试穿成功','衣柜试穿失败','衣柜换装',
    '新建衣柜分类','删除衣柜分类','重命名衣柜分类','移动衣柜收藏',
] as const;
const petActions=[...phoneActions,...closetActions,'打开桌宠色盘','应用桌宠主题色','主题色写入失败','归来写信','旅行册补写','旅行册重写','来信写好','来信失败','跟唱开始','跟唱失败','指定主唱','这首休息','切回手办','切回动态造型','形象切换写入失败','导出透明立绘','立绘导出失败','打开旅行图鉴','查看图鉴藏品','语料工坊','语料扫描','语料改写','语料生成成功','语料生成失败','语料保存','语料保存失败','文字看页','截图看页','分享明信片','生成表情','导出表情','寄出表情','装入表情','表情失败','进修','旅行','抉择','收明信片','导出明信片','动作点播','同台演出','启用','收回桌宠','头像换宠','阵容写入失败','出勤','投喂','出发','带话私聊','手动发起','自动发起','生成成功','请求失败','隐私拦截','页面已变'] as const;
export type PetAction=typeof petActions[number];
export function petEvent(action:PetAction,format?:'gif'|'apng'){
    if(!petActions.includes(action))return;
    const 格式=format==='gif'?'GIF':format==='apng'?'APNG':undefined;
    if(格式 && (action==='导出表情'||action==='表情失败'))trackEvent('随行桌宠互动',{动作:action,格式});
    else trackEvent('随行桌宠互动',{动作:action});
}
// Count native completions even if the stage has unmounted. Never forward a
// bridge response, directory, session token or raw exception to analytics.
export function recordScreenshotRestore(outcome:'restored'|'missing'|'unavailable'|'bridge'|'stale'){
    switch(outcome){
        case 'restored':return trackEvent('桌宠截图提醒恢复',{结果:'成功'});
        case 'missing':return trackEvent('桌宠截图提醒恢复',{结果:'失败',原因:'授权失效'});
        case 'unavailable':return trackEvent('桌宠截图提醒恢复',{结果:'失败',原因:'目录不可用'});
        case 'bridge':return trackEvent('桌宠截图提醒恢复',{结果:'失败',原因:'桥接异常'});
        case 'stale':return trackEvent('桌宠截图提醒恢复',{结果:'已跳过',原因:'会话已变更'});
    }
}
export function recordLookSync(outcome:'applied'|'unsupported'|'prepare'|'apply'|'stale'|'superseded'){
    switch(outcome){
        case 'applied':return trackEvent('悬浮换装同步',{结果:'成功'});
        case 'unsupported':return trackEvent('悬浮换装同步',{结果:'失败',原因:'旧包不支持'});
        case 'prepare':return trackEvent('悬浮换装同步',{结果:'失败',原因:'造型准备'});
        case 'apply':return trackEvent('悬浮换装同步',{结果:'失败',原因:'原生更新'});
        case 'stale':return trackEvent('悬浮换装同步',{结果:'已跳过',原因:'会话已变更'});
        case 'superseded':return trackEvent('悬浮换装同步',{结果:'已跳过',原因:'已被新造型替代'});
    }
}
export function recordStudioAction(action:unknown,format?:unknown){
    if(action==='closet-add')return petEvent('新建衣柜分类');
    if(action==='closet-delete')return petEvent('删除衣柜分类');
    if(action==='closet-assign')return petEvent('移动衣柜收藏');
    if(action==='closet-rename')return petEvent('重命名衣柜分类');
    if(action==='closet-failed')return petEvent('衣柜整理失败');
    if(action==='pick-part-color')return trackEvent('随行桌宠互动',{动作:'从部件吸色'});
    if(action==='set-gradient-color')return trackEvent('随行桌宠互动',{动作:'自定发片渐变色'});
    if(action==='preset-hair')return trackEvent('随行桌宠互动',{动作:'套用整套发型'});
    if(action==='preset-front')return trackEvent('随行桌宠互动',{动作:'套用前发组合'});
    if(action==='preset-back')return trackEvent('随行桌宠互动',{动作:'套用后发组合'});
    if(action==='preset-face')return trackEvent('随行桌宠互动',{动作:'套用整脸组合'});
    if(action==='random'||action==='random-failed'){
        trackEvent('随行桌宠互动',{动作:action==='random'?'随机造型':'随机造型失败'});
        return;
    }
    if(action==='delete-art'){
        trackEvent('删除桌宠自制素材');
        return;
    }
    if(action==='hide'||action==='show'){
        trackEvent('切换桌宠隐藏五官',{动作:action==='hide'?'开':'关'});
        return;
    }
    if(action==='help-open'||action==='help-close'){
        trackEvent('桌宠隐藏五官说明',{动作:action==='help-open'?'展开':'收起'});
        return;
    }
    if(action==='pack-shared'||action==='pack-downloaded'||action==='pack-cancelled'||action==='pack-failed'){
        if(action==='pack-failed')trackEvent('分享桌宠素材包',{结果:'失败',原因:'文件导出'});
        else trackEvent('分享桌宠素材包',{结果:action==='pack-shared'?'已分享':action==='pack-downloaded'?'已下载':'已取消'});
        return;
    }
    const 来源=format==='svg'?'SVG':format==='bitmap'?'位图':format==='draw'?'手绘':format==='pack'?'素材包':null;
    if(!来源)return;
    if(action==='success')trackEvent('导入桌宠自制素材',{来源,结果:'成功'});
    else if(action==='cancelled')trackEvent('导入桌宠自制素材',{来源,结果:'已取消',原因:'操作已变更'});
    else if(action==='read'||action==='apply')trackEvent('导入桌宠自制素材',{来源,结果:'失败',原因:action==='read'?'素材读取':'穿戴'});
}
export function recordPetPerformance(count:number){
    if(count===1)petEvent('动作点播');
    else if(count===2 || count===3)petEvent('同台演出');
}
type ChatNavigation=Pick<ReturnType<typeof useOS>,'setActiveCharacterId'|'openApp'>;
export function openPetChat(os:ChatNavigation,charId:string){
    if(isSelfPet(charId))return;
    os.setActiveCharacterId(charId);os.openApp(AppID.Chat);
    petEvent('带话私聊');
}
export function petChat(os:ChatNavigation,line:Line){
    if(isSelfPet(line.charId))return;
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
    if(isSelfPet(charId))throw Error('请选择一位角色发送到私聊');
    await DB.saveMessage({charId,role,type:'score_card',metadata:{scoreCard:data},content:String(data.text||data.title||'桌宠卡片'),timestamp:Date.now()});
    window.dispatchEvent(new CustomEvent('active-msg-progress',{detail:{charId}}));
}
