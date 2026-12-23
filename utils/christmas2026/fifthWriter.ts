import type { CharacterProfile, UserProfile, APIConfig } from '../../types';
import { ContextBuilder } from '../context';
import { CHRISTMAS_MEMORY_QUERY, recentText } from './christmasContext';
import { BUILTIN_SULLY_ID } from '../sullyIdentity';
import { normalizeDialogueMaxTokens, resolveDialogueApi } from '../characterApi';
import { isApiRequestCaptureArmed } from '../apiCallLog';
import { safeResponseJson } from '../safeApi';
import { fetchLlm } from '../anthropicApi';
import { readAssistantMessage } from '../assistantThinking';
import { collectCandidates, letterQueries, letterSources, shortList, yearForLetter, type Candidate, type LetterMemory, type RecallPool } from './fifthMemory';
import { recallForLetter, type LetterExtras } from './fifthRecall';
import { allocate, batchTask, casting, exchangeOf, letterPage, letterTask, scheduleFor, midnightTask, readLetter, readMidnight, rules, sections, spoken, yearLetterLimit, type Section } from './fifthScript';
import {nightFields} from './fifthResponse';
import {apiIssue,type FifthIssue,type IssueCode} from './fifthIssue';
import { parseShop, places, type Place } from '../../components/events/christmas/fifth/catalog';
import { canVisit, type Night } from './fifthBook';
import {dateCast,faceKeys,facePrompt,quips,voiceTrack,type Faces,type FaceLine} from './fifthFaces';

export type WriterInput = {
    char:CharacterProfile; user:UserProfile; globalApi:APIConfig;
    lookup?:boolean;
    confirm:(id:string,slot:number,retryCount:number)=>Promise<boolean>;
};
export type WriterHost = {
    current:()=>Night|undefined;
    update:(changes:Partial<Night>)=>void;
    report:(message:string)=>void;
    failed:(slot?:number,reason?:'storage'|'memory')=>void;
    retryStarted?:()=>void;
};
export function readyForNight(char:CharacterProfile,globalApi:APIConfig) {
    try {
        const api=resolveDialogueApi(globalApi,char);
        return !!(api.apiKey?.trim() && api.baseUrl?.trim() && api.model?.trim());
    } catch {return false;}
}

// 使用局内内容标记，清单排序变化不会让另一段回忆顶替原素材。存档里没有候选原文。
function localKey(run:string,m:LetterMemory) {
    let a=7,b=13;
    for(const ch of run+m.month+m.text+(m.detail?'\0'+m.detail:'')){
        a=Math.imul(a^ch.codePointAt(0)!,16777619);
        b=Math.imul(b^ch.codePointAt(0)!,65599);
    }
    return (a>>>0).toString(36)+'z'+(b>>>0).toString(36);
}

function localPlan(run:string,candidates:Candidate[],choice:unknown,year:LetterMemory[]){
    const plan=allocate(candidates,choice);
    if(!plan)return;
    if(plan.year){
        const featured=candidates.filter(m=>plan.letter.includes(m.id)).map(({month,text,detail})=>({month,text,detail}));
        plan.year=yearForLetter(year,yearLetterLimit,featured).map(item=>localKey(run,item));
    }
    const keys=new Map(candidates.map(m=>[m.id,localKey(run,m)]));
    for(const k of sections)plan[k]=plan[k].map(id=>keys.get(id)!);
    return plan;
}

// 与往期一样，先准备角色本身的上下文。按月选材与写信查漏另走各自的通道。
async function marketContext({char,user}:WriterInput,live:()=>boolean) {
    const base:CharacterProfile={...char,memoryPalaceInjection: '',roomPlatesInjection: '',
        systemPrompt:char.systemPrompt?.trim()||'按你们实际的相处方式和关系说话。',
        memories:(char.memories||[]).filter(m=>m.mood!=='story'&&!(char.memoryPalaceEnabled&&m.palaceMemoryId))};
    const recall=async()=>{
        if(!char.memoryPalaceEnabled)return base;
        const copy={...base};
        const {injectMemoryPalace}=await import('../memoryPalace/pipeline');
        if(!live()||isApiRequestCaptureArmed())return base;
        await injectMemoryPalace(copy,[],CHRISTMAS_MEMORY_QUERY,user.name,{entryPoint:'direct',omitDates:true});
        return {...base,memoryPalaceInjection:(copy.memoryPalaceInjection||'').slice(0,32000),roomPlatesInjection:copy.roomPlatesInjection||''};
    };
    // 可选资料无法读取时仍保留角色本身和本地选材。晚到的召回只修改临时副本。
    const optional=async<T>(job:Promise<T>,fallback:T):Promise<T>=>{
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{return await Promise.race([job,new Promise<T>(resolve=>{timer=setTimeout(()=>resolve(fallback),12_000);})]);}
        catch{return fallback;}
        finally{clearTimeout(timer);}
    };
    const [actor,recent]=await Promise.all([optional(recall(),base),optional(recentText(char),[])]);
    return {actor,recent};
}

type Reply={fields?:Record<string,unknown>; issue?:FifthIssue};

export async function nightRequest({char,user,globalApi}:WriterInput,slot:number,task:string,data:unknown,signal:AbortSignal,schedule=scheduleFor(),context?:Awaited<ReturnType<typeof marketContext>>):Promise<Reply> {
    // 没有新标记的旧票继续沿用开票时的精简范围。
    const actor:CharacterProfile=context?.actor??{id:char.id===BUILTIN_SULLY_ID?char.id:'fifth-actor',name:char.name,avatar:'',description:char.description||'',
        systemPrompt:char.systemPrompt?.trim()||'按你们实际的相处方式和关系说话。',
        worldview:char.worldview,mountedWorldbooks:char.mountedWorldbooks,memories:[],
        memoryPalaceInjection: '',roomPlatesInjection: ''};
    const api=resolveDialogueApi(globalApi,char);
    const budget=task===casting?2400:schedule.budgets[slot];
    const configured=normalizeDialogueMaxTokens(api.maxTokens);
    // 回信独用一次请求，按用户实际设置留足输出空间。其他节目仍保留各自的开销上限。
    const limit=budget==='letter' ? configured??16384 : Math.min(configured??budget,budget);
    const part=task===casting?'casting':slot===schedule.letter?'letter':slot===schedule.window?'window':
        slot===schedule.first?'opening':'shops';
    const shopBatch=part==='opening'||part==='shops';
    const brief=shopBatch&&limit<(schedule.first===1?5200:3600)?
        '\n本轮输出较短，覆盖以上字数建议。请把所有店合计压到 '+Math.max(160,Math.floor(limit*.36))+' 字内。按指定顺序写齐外层字段，各店优先写齐主体及同行对话。先省略附加节目，再精简篇幅。接话即使只有几句，也要让人听出你在回应哪一句，各自说出一个新细节。':'';
    const recent=(part==='opening'||part==='letter')&&context?.recent.length
        ?(part==='letter'?'最近的私聊节选（过往对话）':'最近的私聊节选，仅供辨认平时的相处和语气，不是待回复的消息。')+'\n'+JSON.stringify(context.recent)+'\n\n':'';
    const body=typeof data==='string'?data:JSON.stringify(data);
    const messages=await ContextBuilder.buildCharacterRequest({
        char:actor,user:context?user:{name:user.name,bio:'',avatar:''},scene:'apps.christmas',includeDetailedMemories:!!context,
        groupOptions:part==='letter'?{headerOverride:'【写信人与收信人】'}:undefined,
        layout:{deferVolatile:!context,skipAntiFiller:true,omitEmptyMemoryBank:true},timeOptions:{skipTimeAwareness:true,skipUserHoliday:true},
        instructions:(part==='letter'?'':rules+'\n')+task+brief+facePrompt(faceKeys(dateCast(char)),part),
    },[{role:'user',content:recent+body}]);
    if(signal.aborted || isApiRequestCaptureArmed())return {issue:{code:'capture'}};
    const options={
        method:'POST',signal,__sullyHandlesFailure:true,
        __sullyMeta:{appId:'special-moments',appName:'特别时光',charId:char.id,charName:char.name,purpose:'第五分钟·'+schedule.purposes[slot]},
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+api.apiKey},
        body:JSON.stringify({model:api.model,messages,stream:true,temperature:part==='casting'?.35:.85,
            max_tokens:limit}),
    };
    let response:Response|undefined;
    try{
        response=await fetchLlm(api.baseUrl.replace(/\/+$/,'')+'/chat/completions',options);
        const body=await safeResponseJson(response);
        const payload=Array.isArray(body)&&body[0]?.error?body[0]:body;
        const choice=payload?.choices?.[0];
        if(!response.ok||(!choice?.message?.content && (payload?.error||choice?.error))){
            return {issue:apiIssue(choice?.error?choice:payload,response.status)};
        }
        const finish=String(choice?.finish_reason||choice?.native_finish_reason||'').trim();
        if(choice?.message?.refusal||/^(content_filter|safety|blocked|refusal|recitation|prohibited_content)$/i.test(finish)){
            return {issue:{code:'blocked'}};
        }
        const content=choice?.message?readAssistantMessage(choice.message).content:'';
        // 输出触顶仍可包含完整的店或回信。只在有缺件时才把它记作失败。
        const fields=content.trim()?nightFields(content,part)??undefined:undefined;
        if(/^(length|max_tokens|max_output_tokens)$/i.test(finish))return {fields,issue:{code:'limit'}};
        return fields?{fields}:{issue:{code:content.trim()?'format':'empty'}};
    }catch(error){
        return {issue:apiIssue(error,response?.status)};
    }
}

// 同一局一个调度器。开场后，店铺和信件分两路后台准备。
// 每一步先写入存档再确认，刷新不会重新消费已经预约的格子；并发回填始终合并最新进度。
export class NightWriter {
    private pool:Candidate[]=[];
    private year:LetterMemory[]=[];
    private recall:RecallPool=new Map();
    private queries:string[]=[];
    private extra:LetterExtras={};
    private context?:ReturnType<typeof marketContext>;
    private queued=new Set<number>();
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
        this.queued.clear();
        this.context=undefined;
        for(const ac of this.active.values())ac.abort();
        this.pool=[];
        this.year=[];
        this.recall.clear();
        this.queries=[];
        this.extra={};
    }
    private halt(reason:'storage'|'memory'|'missing'='storage'){
        if(!this.live)return;
        this.host.update({stopped:true});
        if(reason==='missing')this.host.failed(0);
        else this.host.failed(undefined,reason);
        this.stop();
        this.host.report('');
    }
    private report(){
        if(this.closed)return;
        const {purposes}=scheduleFor(this.live);
        const now=[...this.active.keys()].map(s=>purposes[s]);
        if(this.queued.size)now.push('等待重试');
        this.host.report(now.join('、')||(this.preparing?'挑选共同回忆':''));
    }
    // 中断的格子也算一次尝试。只有玩家再次确认后，才可单独重发。
    missing(slot:number){
        const t=this.live;
        if(!t || !t.attempted.includes(slot) || this.active.has(slot)||this.queued.has(slot))return false;
        const {first,batches,letter,window}=scheduleFor(t);
        if(slot===1&&t.memory&&!t.plan)return true;
        if(slot===first&&!t.opening)return true;
        if(slot===letter)return !t.parcel;
        if(slot===window)return !t.midnight && (t.stage!=='street'||canVisit(t.visited,'cafe'));
        return batches[slot-first]?.some(p=>!t.shops[p])??false;
    }
    retry(slot:number){
        const t=this.live;
        if(!t||!this.missing(slot))return false;
        if(!this.ready||this.preparing||this.active.size>=2){
            this.queued.add(slot);
            this.report();
            return true;
        }
        if(t.memory&&!t.plan&&t.attempted.includes(1)){
            if(slot!==1)return false;
            this.ready=false;
            this.begin(t,true);
        }else{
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
        }).catch(()=>this.halt('memory'));
    }
    private async loadPool(recall?:RecallPool){
        // 候选档案的读取发生在首个模型请求之前，也需要能从卡住的本机存储中退出。
        let timer:ReturnType<typeof setTimeout>|undefined;
        try{
            return await Promise.race([collectCandidates(this.input.char,recall),
                new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('memory-read-timeout')),20_000);})]);
        }finally{clearTimeout(timer);}
    }
    private async prepare(t:Night,retry:boolean){
        if(!t.memory)return;
        this.report();
        // 已选材料按本局标记恢复。候选顺序变化或新一轮预算都不应挤掉原来的选择。
        if(t.plan){
            if(!(t.plan.year?.length&&!t.parcel)&&!sections.some(k=>t.plan![k].length&&(k==='letter'?!t.parcel:!t.shops[k])))return;
            const candidates=await this.loadPool();
            if(this.live){
                if(t.plan.year)this.year=letterSources(this.input.char,candidates);
                else this.pool=candidates;
            }
            return;
        }
        if(!this.pool.length){
            const lookup=this.input.lookup&&t.schedule===4&&this.input.char.memoryPalaceEnabled;
            const recall:RecallPool=new Map();
            const pool=await this.loadPool(lookup?recall:undefined);
            if(!this.live)return;
            this.recall=recall;
            this.year=letterSources(this.input.char,pool);
            this.pool=shortList(pool);
        }
        const candidates=this.pool;
        if(!candidates.length){
            if(t.attempted.includes(1)&&!t.plan)this.halt('missing');
            // 空清单也记录已完成筛选。刷新时不能把它误判为需要重新付费的选材失败。
            else if(t.schedule===4)this.host.update({plan:{shop:[],portrait:[],cinema:[],awards:[],theatre:[],letter:[],year:[]}});
            return;
        }
        if(!retry&&t.attempted.includes(1))return;
        if(t.schedule===4)return this.batch(1,retry,candidates);
        const {fields:choice,issue}=await this.call(1,casting,{candidates},retry);
        if(!this.live)return;
        const plan=localPlan(t.id,candidates,choice,this.year);
        if(!plan){this.fail(1,issue??{code:'plan'});return;}
        this.host.update({plan});
    }
    private launch(t:Night,slot:number,retry=false){
        const {letter,window}=scheduleFor(t);
        const job=slot===letter?this.letter(t,retry):slot===window?this.window(t,retry):this.batch(slot,retry);
        void job.then(()=>this.pump()).catch(()=>this.halt());
    }
    private pump(){
        const t=this.live;
        if(!t)return;
        // 已经确认的补写优先占用空位。队列只在当前会话存活，切勿自动重发失败项。
        for(const slot of this.queued){
            if(this.active.size>=2||this.preparing)break;
            this.queued.delete(slot);
            this.retry(slot);
        }
        if(this.preparing)return;
        if(t.memory&&!t.plan&&t.attempted.includes(1)){this.report();return;}
        const {first,batches,letter,window}=scheduleFor(t);
        const free=(s:number)=>!this.active.has(s)&&!t.attempted.includes(s);
        const visiting=['ticket','street','cafe'].includes(t.stage);
        const atWindow=['unwrap','letter','draw'].includes(t.stage);
        // 预约调用时 active 即同步占位。多次进出街道不会并发预约同一格。
        if(this.active.has(first)){this.report();return;}
        if(visiting&&free(first)&&(!t.opening||batches[0].some(p=>!t.shops[p]))){
            if(this.active.size<2)this.launch(t,first);
            return;
        }
        const queue:number[]=[];
        if((atWindow||(t.exchanged&&canVisit(t.visited,'cafe')))&&!t.midnight&&free(window))queue.push(window);
        const background=batches.slice(1).map((_,i)=>first+1+i);
        if(visiting&&!background.some(s=>this.active.has(s))){
            const next=background.find(s=>free(s)&&batches[s-first].some(k=>!t.shops[k]));
            if(next)queue.push(next);
        }
        if(!t.parcel&&free(letter)&&(visiting||atWindow))queue.push(letter);
        for(const slot of queue)if(this.active.size<2)this.launch(t,slot);
        this.report();
    }
    private async call(slot:number,task:string,data:unknown,retry:boolean):Promise<Reply> {
        const t=this.live;
        if(!t || t.attempted.includes(slot)!==retry||this.active.has(slot))return {};
        const ac=new AbortController();
        this.active.set(slot,ac);
        if(retry)this.host.retryStarted?.();
        this.report();
        const retryCount=(t.retryCount||0)+(retry?1:0);
        const issues={...t.issues};
        delete issues[slot];
        this.host.update(retry?{retryCount,failed:t.failed.filter(s=>s!==slot),issues:Object.keys(issues).length?issues:undefined}:{attempted:[...t.attempted,slot]});
        // 给存档回读单独的限时，未确认写入时不能放行收费请求。
        let deadline:ReturnType<typeof setTimeout>|undefined;
        try{
            const stored=await Promise.race([this.input.confirm(t.id,slot,retryCount),
                new Promise<boolean>(resolve=>{deadline=setTimeout(()=>resolve(false),15_000);})]);
            if(!stored||!this.live)throw Error('unsaved');
        }catch{
            this.active.delete(slot);
            this.halt('storage');
            return {};
        }finally{clearTimeout(deadline);}
        // 两三家店合写的长回复与信同样预留五分钟。短请求维持原上限。
        const budget=scheduleFor(t).budgets[slot];
        const longRequest=budget==='letter'||(budget>=9000&&task!==casting);
        const timer=setTimeout(()=>ac.abort(),longRequest?300_000:120_000);
        try{
            const aborted=new Promise<never>((_,reject)=>ac.signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
            const send=async():Promise<Reply>=>{
                if(isApiRequestCaptureArmed())return {issue:{code:'capture'}};
                const context=t.sharedContext&&t.memory?await (this.context??=marketContext(this.input,()=>!!this.live)):undefined;
                if(ac.signal.aborted||!this.live||isApiRequestCaptureArmed())return {issue:{code:'capture'}};
                const body=typeof data==='function'?await data(ac.signal):data;
                if(ac.signal.aborted||!this.live||isApiRequestCaptureArmed())return {issue:{code:'capture'}};
                return nightRequest(this.input,slot,task,body,ac.signal,scheduleFor(t),context);
            };
            return await Promise.race([send(),aborted]);
        }catch{
            // 本格断线或超时，另一条后台请求仍可继续。手动停止时 live 已失效，回包不再写入。
            return {issue:{code:ac.signal.aborted?'timeout':'memory'}};
        }finally{
            clearTimeout(timer);
            this.active.delete(slot);
        }
    }
    private fail(slot:number,issue:FifthIssue) {
        const t=this.live;
        if(!t || t.failed.includes(slot))return;
        this.host.update({failed:[...t.failed,slot],issues:{...t.issues,[slot]:issue}});
        this.host.failed(slot);
    }
    private picks(t:Night,key:Section|'year'){
        if(!t.memory||!t.plan?.[key]?.length)return [];
        const byKey=new Map<string,LetterMemory>();
        for(const m of t.plan.year?this.year:this.pool){
            byKey.set(localKey(t.id,m),m);
            // 旧票和原先没有细节的候选只匹配主片段，不能捎带后来才找到的同盒内容。
            if(m.detail){
                const base={...m,detail:undefined};
                byKey.set(localKey(t.id,base),base);
            }
        }
        return t.plan[key].flatMap(id=>{
            const m=byKey.get(id);
            return m?[{month:m.month,text:m.text,...(m.detail?{detail:m.detail}:{})}]:[];
        });
    }
    private dialogue(raw:unknown,place:Place|'lamp'|'cafe',voice:ReturnType<typeof voiceTrack>){
        if(!raw||typeof raw!=='object')return;
        const row=raw as Record<string,unknown>;
        const fields=row.dialogue&&typeof row.dialogue==='object'?{...row.dialogue,...row}:row;
        return exchangeOf({...fields,...Object.fromEntries(quips.map(k=>[k,voice(fields[k],`${place}.${k}`)]))});
    }
    private async batch(slot:number,retry:boolean,candidates?:Candidate[]){
        const t=this.live!;
        const {first,batches}=scheduleFor(t);
        const batch=batches[slot-first].filter(p=>!t.shops[p]);
        const opening=slot===first&&!t.opening;
        const planOnly=!!candidates&&!batch.length&&!opening;
        const ideas=t.memory&&t.plan?.ideas;
        const source=candidates?'plan':ideas?'ideas':'material';
        const task=planOnly?casting:batch.length||candidates?batchTask(batch,opening,source):
            '只写给玩家的夜市双人票邀请函 opening（80–150 字）和入场时的第一句闲话 greeting。沿用现有百货的设定。仅返回这两个字符串组成的 JSON 对象。';
        // 新票只传本次要写的几个虚构场面，旧票沿用已选材料，不再把整张清单发给店铺。
        const data=candidates?{candidates}:!batch.length?{shop:t.shops.shop?.title}:
            ideas?{ideas:Object.fromEntries(batch.map(k=>[k,ideas[k]]))}:
            {material:Object.fromEntries(batch.map(k=>[k,this.picks(t,k)]))};
        const {fields:result,issue}=await this.call(slot,task,data,retry);
        const now=this.live;
        if(!now)return;
        const shops={...now.shops},chats={...now.chats},faces={...now.faces};
        const voice=voiceTrack(faceKeys(dateCast(this.input.char)),faces);
        const choice=planOnly?result:result?.plan;
        let plan=candidates?localPlan(t.id,candidates,choice,this.year):now.plan;
        if(candidates&&plan?.year&&this.recall.size){
            const {char,user}=this.input;
            this.queries=letterQueries((choice as Record<string,unknown>).queries,[char.name,user.name,char.userPersona?.name||''],candidates);
        }
        let failed:IssueCode|undefined=candidates&&!plan?'plan':undefined;
        for(const p of batch){
            if(shops[p])continue;
            const raw=result?.[p]??(batch.length===1?result:undefined);
            const parsed=parseShop(p,raw);
            if(parsed){
                shops[p]=parsed;
                const pair=this.dialogue(raw,p,voice);
                if(pair)chats[p]=pair;
            }else{
                failed??=p;
            }
        }
        const invite=opening?{
            opening:now.opening||spoken(voice(result?.opening,'opening'),380)||undefined,
            lamp:now.lamp||this.dialogue(result?.lamp,'lamp',voice),
            greeting:now.greeting||spoken(voice(result?.greeting,'greeting'),110)||undefined,
        }:{};
        if(plan?.ideas){
            // 只为缺稿的店保存待用的场面，刷新后仍可按原先的点子续写。
            const {ideas:remaining,...picks}=plan;
            const pending={...remaining};
            for(const k of places)if(shops[k])delete pending[k];
            plan=Object.keys(pending).length?{...picks,ideas:pending}:picks;
        }
        this.host.update({shops,chats,faces,plan,...invite});
        if(failed || opening&&!invite.opening)this.fail(slot,issue??{code:failed??'opening'});
    }
    // 先确认写信格子已落盘，再查一次。重试沿用内存命中，重开页面不会重新购买向量查询。
    private async letterData(t:Night,retry:boolean,signal:AbortSignal){
        const material=this.picks(t,'letter'),year=this.picks(t,'year');
        if(!retry&&t.memory&&t.plan?.year&&this.input.lookup&&this.recall.size){
            const ac=new AbortController();
            const cancel=()=>ac.abort();
            signal.addEventListener('abort',cancel,{once:true});
            const timer=setTimeout(cancel,10000);
            try{
                const timeout=new Promise<LetterExtras>(resolve=>ac.signal.addEventListener('abort',()=>resolve({}),{once:true}));
                const extra=await Promise.race([timeout,recallForLetter(this.input.char,this.recall,this.queries,[...material,...year],ac.signal)]);
                if(this.live&&!signal.aborted)this.extra=extra;
            }finally{
                signal.removeEventListener('abort',cancel);
                clearTimeout(timer);
                this.recall.clear();
                this.queries=[];
            }
        }
        return letterPage(this.input.user.name,{material,year,...this.extra});
    }
    private async letter(t:Night,retry:boolean){
        const slot=scheduleFor(t).letter;
        const {fields:raw,issue}=await this.call(slot,letterTask,(signal:AbortSignal)=>this.letterData(t,retry,signal),retry);
        if(!this.live)return;
        const faces={...this.live.faces};
        const voice=voiceTrack(faceKeys(dateCast(this.input.char)),faces);
        const parcel=readLetter({...raw,reaction:voice(raw?.reaction,'reaction')});
        if(parcel&&!this.live.parcel)this.host.update({parcel,faces,cafe:this.dialogue(raw?.cafe,'cafe',voice)});
        if(!parcel)this.fail(slot,issue??{code:'letter'});
        else {this.extra={};this.year=[];this.recall.clear();this.queries=[];}
    }
    private async window(t:Night,retry:boolean){
        const cue={shop:'origin',portrait:'find',cinema:'first',awards:'entry',theatre:'scene'};
        // 店内接话选择、画作和黑幕回答不在载荷里。
        const onStreet=t.visited.map(key=>({key,title:t.shops[key]?.title,
            scene:t.shops[key]?.[cue[key]],kept:t.items[key]}));
        const slot=scheduleFor(t).window;
        const {fields:raw,issue}=await this.call(slot,midnightTask,{onStreet,gift:t.gift,ornament:t.ornament},retry);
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
        if(!midnight)this.fail(slot,issue??{code:'window'});
    }
}
