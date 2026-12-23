import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { resolveDialogueApi } from '../characterApi';
import { ContextBuilder } from '../context';
import { readableContextMemories } from '../contextMemories';
import { filterWorldbooksForScene } from '../worldbookScenes';
import { fetchLlm } from '../anthropicApi';
import { isApiRequestCaptureArmed } from '../apiCallLog';
import { safeResponseJson } from '../safeApi';
import { readAssistantMessage } from '../assistantThinking';
import { parseWindowScript, safeWindowText, windowContract, type Brief, type Job, type Observation, type Script } from './windowScript';

export type { Brief, Job, Script } from './windowScript';
type Status='queued'|'running'|'done'|'failed'|'skipped';
type Options={
    char: CharacterProfile;
    user: UserProfile;
    globalApi: APIConfig;
    attempted: Job[];
    reserve:(job:Job)=>Promise<boolean>;
    isCurrent:(brief:Brief)=>boolean;
    onResult:(job:Job,result:Script)=>void;
    onStatus:(job:Job,status:Status)=>void;
};
const jobs:Job[]=[1,2,3,4,5,6,7];
const purposes:Record<Job,string>={1:'擦窗和样单',2:'第一站',3:'第二站和咖啡馆',4:'礼物和角色预测',5:'窗边归来和谈话',6:'尾声和字幕',7:'第四幕单次接话'};
const budgets:Record<Job,number>={1:4800,2:6500,3:7400,4:6800,5:9000,6:4800,7:1600};
const ready=(api:APIConfig)=>!!(api.model?.trim() && api.baseUrl?.trim() && api.apiKey?.trim());
export function windowReady(globalApi:APIConfig,char:CharacterProfile):boolean {
    try{return ready(resolveDialogueApi(globalApi,char));}catch{return false;}
}

// 只投影语气和设定词，绝不把角色原设定、身份号、实名、备注或整本世界书装进消息。
const traits = [
    '寡言','沉默','惜字如金','话少','简短','直接','冷淡','冷静','冷幽默','慢热','克制','嘴硬','嘴笨','内向',
    '细致','温柔','稳重','客气','正式','认真','严谨','一本正经','仪式感','讲究','郑重','古风','文言','敬语',
    '开朗','活泼','热情','健谈','话多','幽默','调皮','爱开玩笑','恶作剧','活力','夸张','爱笑','自信','腼腆',
    '擅长倾听','安静','体贴','慢条斯理','不爱评价','不喜欢评价','不爱说话','不擅长表达','不善言辞','不爱开玩笑',
    '非人','机器人','机械','精灵','幽灵','小猫','小狗','纸片人','没有手','没有实体','没有身体',
];
function style(value:unknown) {
    if(typeof value!=='string')return '';
    const text=value.slice(0,7000);
    return traits.filter(t=>text.includes(t) && !['不','别','不要','并非','不是','讨厌'].some(no=>text.includes(no+t))).slice(0,9).join('、');
}

const harmless=['野餐','雪人','围巾','手套','折纸','纸飞机','便利贴','糖纸','贴纸','雨伞','风筝','票根','贺卡','餐巾','拼图','涂鸦',
    '看电影','看雪','散步','做饼干','看星星','热可可','奶茶','布丁','蛋糕','曲奇','面包','橘子','甜甜圈','冰淇淋','烤红薯'];
// 仅从可用的月度摘要和已开启的小眼睛投影少量共同活动。没有可靠证据就留空。
// 本地对应关系只活到当前请求结束。拒绝/改写之后不再通过其他月份找回同一件事。
export function windowObservations(char:CharacterProfile,b:Brief):Observation[] {
    if(b.memory!==true || b.blocked.length || b.visited.some(r=>r.correction))return [];
    const {monthly,daily}=readableContextMemories(char);
    const found:Observation[]=[];
    const used=new Set<string>();
    function observe(source:string, summary:string) {
        if(found.length>=3 || typeof summary!=='string')return;
        for(const clause of summary.slice(0,4000).split(/[。！；！\n]/)){
            const clean=safeWindowText(clause,150);
            if(!/(双方|两人|一起|彼此|共同|我们|二人|你们)/.test(clean)
                || /[不没无否别拒怕讨厌哭伤病疼痛恨死钱药]|朋友|家人|梦见|设想|假如|虚构|计划|可能|打算|希望|原话|据说|秘密/.test(clean))continue;
            const item=harmless.find(v=>clean.includes(v));
            if(!item || used.has(item))continue;
            used.add(item);
            found.push({source,text:'一次共同片段中出现过「'+item+'」，只能借此取材，不推断喜好或具体经过'});
            return;
        }
    }
    for(const {date,summary} of monthly.slice(-12).reverse()) observe('month:'+date,summary);
    for(const {entries} of daily.slice(-6)) for(const entry of entries.slice(-12)) observe('entry:'+entry.id,entry.summary);
    return found;
}

// 地点记事可能包含界面为本地阅读插入的双方称呼。仅处理请求副本中的文本，
// 不触碰权限判断所用的分区标识、存档或回看里的原字样。
function anonymousBrief(char:CharacterProfile,user:UserProfile,b:Brief):Brief {
    const aliases=[[char.name,'同伴'],[user.name,'你'],[char.userPersona?.name??'','你']]
        .filter(([text])=>text?.trim()).sort(([a],[b])=>b.length-a.length);
    const clean=(s:string)=>typeof s==='string'?aliases.reduce((out,[name,alias])=>out.split(name).join(alias),s):'';
    return {...b, visited:b.visited.map(v=>({...v,prop:clean(v.prop),event:clean(v.event),
            correction:v.correction && clean(v.correction)})),
        answer:b.answer && clean(b.answer),gift:b.gift && clean(b.gift),ornament:b.ornament && clean(b.ornament),facts:b.facts.map(clean),
        plan:b.plan && Object.fromEntries(Object.entries(b.plan).map(([k,v])=>[k,clean(v)]))};
}

async function prepare(char:CharacterProfile,user:UserProfile,b:Brief,job:Job) {
    const contract=windowContract(job,anonymousBrief(char,user,b),job===7?[]:windowObservations(char,b));
    const voice=style(char.systemPrompt);
    const worldbooks=filterWorldbooksForScene(char.mountedWorldbooks??[],'apps.christmas')
        .filter(book=>!book.disable && !book.bookDisabled)
        .map(book=>({...book,title:'舞台设定',category:'语气',content:style(book.content)}))
        .filter(book=>book.content).slice(0,6)
        .map(book=>({...book,content:'【表达范围：'+book.content+'】'}));
    const actor:CharacterProfile={
        id:'stage',name:'同伴',description:'',avatar:'',memories:[],memoryPalaceInjection: '',roomPlatesInjection: '',
        systemPrompt:voice||'依照当下的事行动',mountedWorldbooks:worldbooks,
    };
    const messages=await ContextBuilder.buildCharacterRequest({
        char:actor,user:{name:'你',bio:'',avatar:''}, scene:'apps.christmas',
        includeDetailedMemories:false, layout:{deferVolatile:true,skipAntiFiller:true},
        timeOptions:{skipTimeAwareness:true,skipUserHoliday:true},
        // 让统一管线决定世界书是否触发。只传本地词表生成的表达范围，不含通用人设、日程和时间。
        instructions:core=>[contract.system,'同伴表达参考：'+(voice||'不预设性格，随现场动作展开'),
            ...(core.match(/【表达范围：[^】]+】/g)??[])].join('\n'),
    },[{role:'user',content:contract.user}]);
    return {contract,messages};
}

type Packet=Awaited<ReturnType<typeof prepare>>;
async function generate(job:Job, packet:Packet, api:APIConfig, char:CharacterProfile, signal:AbortSignal) {
    // 走现有 API 适配、SSE 与系统用量记录，不向完整请求调试日志写入礼物和活动原文。
    const options={
        method:'POST', signal, __sullyHandlesFailure:true,
        __sullyMeta:{appId:'special-moments',appName:'特别时光',charId:char.id,charName:char.name,
            purpose:'第六分钟·'+purposes[job]},
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+api.apiKey},
        body:JSON.stringify({
            model:api.model,messages:packet.messages,stream:true,temperature:.82,
            max_tokens:Math.min(budgets[job],api.maxTokens && api.maxTokens>0 ? api.maxTokens : budgets[job]),
        }),
    };
    const response=await fetchLlm(api.baseUrl.replace(/\/+$/,'')+'/chat/completions',options);
    if(!response.ok || signal.aborted)return {};
    const data=await safeResponseJson(response);
    const choice=data?.choices?.[0];
    if(signal.aborted || !choice?.message || choice.message.refusal || choice.finish_reason==='content_filter')return {};
    return parseWindowScript(readAssistantMessage(choice.message).content,packet.contract);
}

type Pending={job:Job;brief:Brief};
const TIMEOUT=120_000;
// 队列不持有历史响应。实际存档由外层按局、身份、版本原子确认，刷新时 attempted 里的槽位永不再次发起。
export class WindowQueue {
    private readonly attempted:Set<Job>;
    private readonly pending:Pending[]=[];
    private current?:Pending;
    private controller?:AbortController;
    private owner?:{scope:string;runId:string};
    private inactive=false;
    private disposed=false;
    get stopped(){return this.inactive;}

    constructor(private readonly options:Options){
        this.attempted=new Set(options.attempted);
        if(!Array.isArray(options.attempted)||options.attempted.some(n=>!jobs.includes(n)))this.inactive=true;
    }
    private valid(b:Brief) {
        if(this.inactive || !b || !b.runId || !b.scope || (this.owner &&
            (this.owner.scope!==b.scope || this.owner.runId!==b.runId)))return false;
        try{return this.options.isCurrent(b)===true;}catch{return false;}
    }
    private status(job:Job,status:Status) {
        if(!this.disposed)this.options.onStatus(job,status);
    }
    enqueue(job:Job,brief:Brief) {
        if(this.disposed || !jobs.includes(job))return;
        if(this.current?.job===job || this.pending.some(x=>x.job===job))return;
        if(this.attempted.has(job) || !this.valid(brief)){this.status(job,'skipped');return;}
        if(job===7 && (brief.answerApproved!==true || !safeWindowText(brief.answer,260))){
            this.status(job,'skipped');
            return;
        }
        this.owner??={scope:brief.scope,runId:brief.runId};
        // 路线和选择在入队时冻结，排队期间的编辑不能偷偷扩大本次授权。
        const b={...brief,answer:job===7?brief.answer:undefined,answerApproved:job===7,
            visited:brief.visited.map(v=>({...v})),facts:[...brief.facts],
            blocked:[...brief.blocked],plan:brief.plan ? {...brief.plan}:undefined};
        this.pending.push({job,brief:b});
        this.status(job,'queued');
        void this.pump();
    }
    stop() {
        this.inactive=true;
        this.controller?.abort();
        for(const {job} of this.pending.splice(0))this.status(job,'skipped');
    }
    dispose() {
        this.disposed=true;
        this.stop();
    }
    private async pump(){
        if(this.current || this.inactive)return;
        const entry=this.pending.shift();
        if(!entry)return;
        this.current=entry;
        const {brief,job}=entry;
        let status:Status='skipped';
        let timeout:ReturnType<typeof setTimeout>|undefined;
        try {
            const {char,globalApi,reserve}=this.options;
            if(!this.valid(brief) || this.attempted.has(job) || this.attempted.size>=jobs.length)return;
            if(!windowReady(globalApi,char) || isApiRequestCaptureArmed()){status='failed';return;}
            const packet=await prepare(char,this.options.user,brief,job);
            if(!this.valid(brief))return;
            const api=resolveDialogueApi(globalApi,char);
            if(!ready(api) || isApiRequestCaptureArmed()){status='failed';return;}
            // 账本由调用方持久化，写入失败或提交时已被撤权就不发。发出后超时或断流也不退额度。
            if(!await reserve(job))return;
            this.attempted.add(job);
            if(!this.valid(brief) || isApiRequestCaptureArmed())return;
            const ac=this.controller=new AbortController();
            this.status(job,'running');
            if(!this.valid(brief))return;
            let timedOut=false;
            const interrupted=new Promise<undefined>(resolve=>ac.signal.addEventListener('abort',()=>resolve(undefined),{once:true}));
            // 计时涵盖响应头和完整流式正文。即使适配层没有响应 abort，停止也立刻释放队列。
            timeout=setTimeout(()=>{timedOut=true;this.stop();},TIMEOUT);
            const script=await Promise.race([generate(job,packet,api,char,ac.signal),interrupted]);
            if(timedOut){status='failed';return;}
            if(!this.valid(brief)||ac.signal.aborted)return;
            if(!script || !Object.keys(script).length){status='failed';return;}
            this.options.onResult(job,script);
            status='done';
        }catch{
            status=this.inactive?'skipped':'failed';
        }finally{
            if(timeout!==undefined)clearTimeout(timeout);
            this.controller=undefined;
            this.current=undefined;
            this.status(job,status);
            void this.pump();
        }
    }
}
