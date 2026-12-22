import type { CharacterProfile, UserProfile, APIConfig } from '../../types';
import { ContextBuilder } from '../context';
import { resolveDialogueApi } from '../characterApi';
import { isApiRequestCaptureArmed } from '../apiCallLog';
import { extractJson, safeResponseJson } from '../safeApi';
import { fetchLlm } from '../anthropicApi';
import { readAssistantMessage } from '../assistantThinking';
import { collectCandidates, shortList, type Candidate } from './fifthMemory';
import { allocate, purposes, batchTask, casting, exchangeOf, letterTask, marketBatches, midnightTask, readLetter, readMidnight, rules, spoken, type Section } from './fifthScript';
import { parseShop, type Place } from '../../components/events/christmas/fifth/catalog';
import type { Night } from './fifthBook';
import {dateCast,faceKeys,facePrompt,quips,voiceTrack,type Faces,type FaceLine} from './fifthFaces';

export type WriterInput = {
    char:CharacterProfile; user:UserProfile; globalApi:APIConfig;
    confirm:(id:string,slot:number,retryCount:number)=>Promise<boolean>;
};
export type WriterHost = {
    current:()=>Night|undefined;
    update:(changes:Partial<Night>)=>void;
    report:(message:string)=>void;
    failed:(slot?:number)=>void;
};
export function readyForNight(char:CharacterProfile,globalApi:APIConfig) {
    try {
        const api=resolveDialogueApi(globalApi,char);
        return !!(api.apiKey?.trim() && api.baseUrl?.trim() && api.model?.trim());
    } catch {return false;}
}

// 使用局内内容标记，清单排序变化不会让另一段回忆顶替原素材。存档里没有候选原文。
function localKey(run:string,m:Candidate) {
    let a=7,b=13;
    for(const ch of run+m.month+m.text){
        a=Math.imul(a^ch.codePointAt(0)!,16777619);
        b=Math.imul(b^ch.codePointAt(0)!,65599);
    }
    return (a>>>0).toString(36)+'z'+(b>>>0).toString(36);
}
const budgets=[0,2400,5800,7400,7400,5600,2400];

// 只保留已经闭合的字段。第二家店或信后闲聊中断，不丢掉完整的首店或信件。
function completeFields(raw:string) {
    if(!raw.startsWith('{'))return null;
    let quoted=false,readingValue=false,depth=0,end=0,close=0;
    for(let i=0;i<raw.length;i++){
        const c=raw[i];
        if(quoted&&c==='\\'){i++;continue;}
        if(c==='"'){
            quoted=!quoted;
            if(!quoted && readingValue){end=i+1;close=depth;readingValue=false;}
        }else if(!quoted){
            if(c===':')readingValue=true;
            if(c==='{'){depth++;readingValue=false;}
            if(c==='}'){depth--;end=i+1;close=depth;}
            if(depth<0||depth>2||c==='['||c===']')return null;
        }
    }
    if(!end)return null;
    try{return JSON.parse(raw.slice(0,end)+'}'.repeat(close));}catch{return null;}
}

export async function nightRequest({char,user,globalApi}:WriterInput,slot:number,task:string,data:unknown,signal:AbortSignal) {
    // 只让当局分配的片段进入请求。完整角色对象会导致月度精炼、印象、召回缓存等旁路重复注入。
    const actor:CharacterProfile={id:'fifth-actor',name:char.name,avatar:'',description:char.description||'',
        systemPrompt:char.systemPrompt,worldview:char.worldview,mountedWorldbooks:char.mountedWorldbooks,memories:[]};
    const api=resolveDialogueApi(globalApi,char);
    const limit=api.maxTokens&&api.maxTokens>0?Math.min(api.maxTokens,budgets[slot]):budgets[slot];
    const shopBatch=slot>=2&&slot<=4;
    const brief=shopBatch&&limit<3600?
        '\n本轮输出较短，覆盖以上字数建议。请把所有店合计压到 '+Math.max(160,Math.floor(limit*.36))+' 字内。每个字段用短句，优先写齐各店主体、百货两款及同行对话。空间不足省略附加节目。':'';
    const messages=await ContextBuilder.buildCharacterRequest({
        char:actor,user:{name:user.name,bio:'',avatar:''},scene:'apps.christmas',includeDetailedMemories:false,
        layout:{deferVolatile:true,skipAntiFiller:true},timeOptions:{skipTimeAwareness:true,skipUserHoliday:true},
        instructions:rules+'\n'+task+brief+facePrompt(faceKeys(dateCast(char)),slot),
    },[{role:'user',content:JSON.stringify(data)}]);
    if(signal.aborted || isApiRequestCaptureArmed())throw Error('capture');
    const options={
        method:'POST',signal,__sullyHandlesFailure:true,
        __sullyMeta:{appId:'special-moments',appName:'特别时光',charId:char.id,charName:char.name,purpose:'第五分钟·'+purposes[slot]},
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+api.apiKey},
        body:JSON.stringify({model:api.model,messages,stream:true,temperature:slot===1?.35:.85,
            max_tokens:limit}),
    };
    const response=await fetchLlm(api.baseUrl.replace(/\/+$/,'')+'/chat/completions',options);
    if(!response.ok||signal.aborted)throw Error('response');
    const choice=(await safeResponseJson(response))?.choices?.[0];
    if(!choice?.message || choice.message.refusal || choice.finish_reason==='content_filter' ||
        choice.finish_reason==='length'&&!shopBatch&&slot!==5)throw Error('incomplete');
    const raw=readAssistantMessage(choice.message).content.trim().replace(/^\s*\x60{3}(?:json)?\s*|\s*\x60{3}\s*$/gi,'');
    const decoded=choice.finish_reason==='length'?completeFields(raw):extractJson(raw,{allowTruncated:false,silent:true});
    if(!decoded || Array.isArray(decoded)||typeof decoded!=='object')throw Error('format');
    return decoded as Record<string,unknown>;
}

// 同一局一个调度器。开场后，店铺和信件分两路后台准备。所有请求公用六格账本。
// 每一步先写入存档再确认，刷新不会重新消费已经预约的格子；并发回填始终合并最新进度。
export class NightWriter {
    private pool:Candidate[]=[];
    private runId='';
    private active=new Map<number,AbortController>();
    private closed=false;
    private preparing=false;
    private ready=false;
    constructor(private input:WriterInput,private host:WriterHost){}
    private get live(){
        const t=this.host.current();
        return !this.closed && t?.online && !t.stopped && t.id===this.runId ? t:undefined;
    }
    stop(){
        this.closed=true;
        for(const ac of this.active.values())ac.abort();
        this.pool=[];
    }
    private halt(noCandidates=false){
        if(!this.live)return;
        this.host.update({stopped:true});
        this.host.failed(noCandidates?0:undefined);
        this.stop();
        this.host.report('');
    }
    private report(){
        if(this.closed)return;
        const now=[...this.active.keys()].map(s=>purposes[s]);
        this.host.report(now.join('、')||(this.preparing?'挑选共同回忆':''));
    }
    // 中断的格子也算一次尝试。只有玩家再次确认后，才可单独重发。
    missing(slot:number){
        const t=this.live;
        if(!t || !t.attempted.includes(slot) || this.active.has(slot))return false;
        if(slot===1)return t.memory&&!t.plan;
        if(slot===2)return !t.opening||!t.shops.shop;
        if(slot===5)return !t.parcel;
        if(slot===6)return !t.midnight;
        return marketBatches[slot-2]?.some(p=>!t.shops[p])??false;
    }
    retry(slot:number){
        const t=this.live;
        if(!t||!this.ready||this.preparing||this.active.size>=2||!this.missing(slot))return false;
        if(slot===1){
            this.ready=false;
            this.begin(t,true);
        }else{
            if(this.missing(1))return false;
            this.launch(t,slot,true);
        }
        return true;
    }
    enter(){
        if(this.closed||this.preparing)return;
        this.runId ||= this.host.current()?.id || '';
        const t=this.live;
        if(!t)return;
        if(this.ready){this.pump();return;}
        this.begin(t,false);
    }
    private begin(t:Night,retry:boolean){
        this.preparing=true;
        void this.prepare(t,retry).then(()=>{
            this.preparing=false;
            this.ready=true;
            this.pump();
        }).catch(()=>this.halt());
    }
    private async prepare(t:Night,retry:boolean){
        if(!t.memory)return;
        this.report();
        // 已选材料按本局标记恢复。候选顺序变化或新一轮预算都不应挤掉原来的选择。
        if(t.plan){
            const candidates=await collectCandidates(this.input.char);
            if(this.live)this.pool=candidates;
            return;
        }
        const candidates=this.pool.length?this.pool:shortList(await collectCandidates(this.input.char));
        if(!this.live)return;
        if(!candidates.length){
            if(t.attempted.includes(1)&&!t.plan)this.halt(true);
            return;
        }
        this.pool=candidates;
        if(!retry&&t.attempted.includes(1))return;
        const choice=await this.call(1,casting,{candidates},retry);
        if(!this.live)return;
        const plan=allocate(candidates,choice);
        if(!plan){this.fail(1);return;}
        const keys=new Map(candidates.map(m=>[m.id,localKey(t.id,m)]));
        for(const k of Object.keys(plan) as Section[])plan[k]=plan[k].map(id=>keys.get(id)!);
        this.host.update({plan});
    }
    private launch(t:Night,slot:number,retry=false){
        const job=slot<=4?this.batch(slot,retry):slot===5?this.letter(t,retry):this.window(t,retry);
        void job.then(()=>this.pump()).catch(()=>this.halt());
    }
    private pump(){
        const t=this.live;
        if(!t)return;
        if(this.missing(1)){this.report();return;}
        const free=(s:number)=>!this.active.has(s)&&!t.attempted.includes(s);
        const visiting=['ticket','street','cafe'].includes(t.stage);
        const atWindow=['unwrap','letter','draw'].includes(t.stage);
        // 预约调用时 active 即同步占位。多次进出街道不会并发预约同一格。
        if(this.active.has(2)){this.report();return;}
        if(visiting&&free(2)&&!t.shops.shop){if(this.active.size<2)this.launch(t,2);return;}
        const queue:number[]=[];
        if((atWindow||t.exchanged)&&!t.midnight&&free(6))queue.push(6);
        if(visiting&&!this.active.has(3)&&!this.active.has(4)){
            const next=[3,4].find(s=>free(s)&&marketBatches[s-2].some(k=>!t.shops[k]));
            if(next)queue.push(next);
        }
        if(!t.parcel&&free(5)&&(visiting||atWindow))queue.push(5);
        for(const slot of queue)if(this.active.size<2)this.launch(t,slot);
        this.report();
    }
    private async call(slot:number,task:string,data:unknown,retry:boolean) {
        const t=this.live;
        if(!t || t.attempted.includes(slot)!==retry||this.active.has(slot))return;
        const ac=new AbortController();
        this.active.set(slot,ac);
        this.report();
        const retryCount=(t.retryCount||0)+(retry?1:0);
        this.host.update(retry?{retryCount,failed:t.failed.filter(s=>s!==slot)}:{attempted:[...t.attempted,slot]});
        if(!await this.input.confirm(t.id,slot,retryCount)||isApiRequestCaptureArmed()||!this.live){
            throw Error('unsaved');
        }
        const timer=setTimeout(()=>ac.abort(),120000);
        try{
            const aborted=new Promise<never>((_,reject)=>ac.signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
            return await Promise.race([nightRequest(this.input,slot,task,data,ac.signal),aborted]);
        }catch{
            // 本格断线或超时，另一条后台请求仍可继续。手动停止时 live 已失效，回包不再写入。
            return undefined;
        }finally{
            clearTimeout(timer);
            this.active.delete(slot);
        }
    }
    private fail(slot:number) {
        const t=this.live;
        if(!t || t.failed.includes(slot))return;
        this.host.update({failed:[...t.failed,slot]});
        this.host.failed(slot);
    }
    private picks(t:Night,key:Section){
        if(!t.plan)return [];
        const byKey=new Map(this.pool.map(m=>[localKey(t.id,m),m]));
        return t.plan[key].flatMap(id=>{
            const m=byKey.get(id);
            return m?[{month:m.month,text:m.text}]:[];
        });
    }
    private dialogue(raw:unknown,place:Place|'lamp'|'cafe',voice:ReturnType<typeof voiceTrack>){
        if(!raw||typeof raw!=='object')return;
        const fields=raw as Record<string,unknown>;
        return exchangeOf({...fields,...Object.fromEntries(quips.map(k=>[k,voice(fields[k],`${place}.${k}`)]))});
    }
    private async batch(slot:number,retry:boolean){
        const t=this.live!;
        const batch=marketBatches[slot-2].filter(p=>!t.shops[p]);
        const material=Object.fromEntries(batch.map(k=>[k,this.picks(t,k)]));
        // 如果只有邀请函缺失，保留成品，避免重复请求整个百货。
        const task=batch.length?batchTask(batch):'只写给玩家的夜市双人票邀请函 opening（80–150 字）和入场时的第一句闲话 greeting。沿用现有百货的设定。仅返回这两个字符串组成的 JSON 对象。';
        const result=await this.call(slot,task,batch.length?{material}:{shop:t.shops.shop?.title},retry);
        const now=this.live;
        if(!now)return;
        const shops={...now.shops},chats={...now.chats},faces={...now.faces};
        const voice=voiceTrack(faceKeys(dateCast(this.input.char)),faces);
        let failed=false;
        for(const p of batch){
            if(shops[p])continue;
            const raw=result?.[p]??(batch.length===1?result:undefined);
            const parsed=parseShop(p,raw);
            if(parsed){
                shops[p]=parsed;
                const pair=this.dialogue(raw,p,voice);
                if(pair)chats[p]=pair;
            }else{
                failed=true;
            }
        }
        const invite=slot===2?{
            opening:now.opening||spoken(voice(result?.opening,'opening'),380)||undefined,
            lamp:now.lamp||this.dialogue(result?.lamp,'lamp',voice),
            greeting:now.greeting||spoken(voice(result?.greeting,'greeting'),110)||undefined,
        }:{};
        this.host.update({shops,chats,faces,...invite});
        if(failed || slot===2&&!invite.opening)this.fail(slot);
    }
    private async letter(t:Night,retry:boolean){
        const raw=await this.call(5,letterTask,{material:this.picks(t,'letter')},retry);
        if(!this.live)return;
        const faces={...this.live.faces};
        const voice=voiceTrack(faceKeys(dateCast(this.input.char)),faces);
        const parcel=readLetter({...raw,reaction:voice(raw?.reaction,'reaction')});
        if(parcel&&!this.live.parcel)this.host.update({parcel,faces,cafe:this.dialogue(raw?.cafe,'cafe',voice)});
        if(!parcel)this.fail(5);
    }
    private async window(t:Night,retry:boolean){
        const cue={shop:'origin',portrait:'find',cinema:'first',awards:'entry',theatre:'scene'};
        // 店内的手写台词、捏造的商品、画作和黑幕回答不在载荷里。
        const onStreet=t.visited.map(key=>({key,title:t.shops[key]?.title,
            scene:t.shops[key]?.[cue[key]],kept:t.items[key]}));
        const raw=await this.call(6,midnightTask,{onStreet,gift:t.gift,ornament:t.ornament},retry);
        if(!this.live)return;
        const faces:Faces={...this.live.faces};
        const voice=voiceTrack(faceKeys(dateCast(this.input.char)),faces);
        const midnight=readMidnight({...raw,wake:voice(raw?.wake,'wake'),wish:voice(raw?.wish,'wish')},true);
        const banter:string[]=[];
        if(!this.live.banter?.length&&Array.isArray(raw?.banter))for(const x of raw.banter.slice(0,5)){
            const key=('banter'+banter.length) as FaceLine;
            const line=spoken(voice(x,key),90);
            if(line)banter.push(line);
            else delete faces[key];
        }
        const current=this.live;
        const giftReply=current.giftReply||spoken(voice(raw?.giftReply,'giftReply'),260)||undefined;
        this.host.update({giftReply,banter:current.banter?.length?current.banter:banter,faces,midnight});
        if(!midnight)this.fail(6);
    }
}
