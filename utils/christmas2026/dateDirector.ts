import type { APIConfig, CharacterProfile, UserProfile } from '../../types';
import { type DateCard, type Side, type DateFinal, type GiftReply, finishDate, extraCard, unlocksPlan } from './dateGame';
import { pathOf, type Draft, type DateMemory } from './dateBook';
import { localCard } from './dateScript';
import { localFinal } from './dateEndings';
import { writeDateChapter, writeDateFinal, writeGiftReply } from './dateWriter';

export const requestNames = ['初遇','第一次回拨','第二次回拨','最后五分钟','回礼','结局和私聊'] as const;
type People = { char:CharacterProfile; user:UserProfile; globalApi:APIConfig; sample?:boolean; confirmAttempt?:(id:string,slot:number)=>Promise<boolean> };
export type DateSnapshot = { run:Draft; result?:DateMemory };
export function currentCard(d:Draft,name:string,sample=false):DateCard | undefined {
    const path=pathOf(d),i=path.length;
    if(i>=12)return unlocksPlan(path)?extraCard(name):undefined;
    const section=d.episodes[Math.floor(i/3)];
    if(!section)return;
    return sample || section.source==='local' ? localCard(i,path,name,sample) : section.cards[i%3];
}
export const giftStep=(d:Draft)=>d.history.length===7&&!d.gift?'wrap':d.history.length===9&&!d.opened?'unwrap':undefined;

export function localExchange(gift:string,path:Side[],ornament:string,sample=false):GiftReply{
    const movie=path[6]===1;
    const present=movie?'两张印着明天日期的电影票':'一张可以随时来找我的车票';
    const label=Array.from(gift).length<=22?gift:Array.from(gift).slice(0,21).join('')+'…';
    const answer=sample?(
        /等等|先去睡|晚安|最后再问/.test(gift)?'好。……别笑啊，我连你后面要接什么都不知道，就已经把枕头翻到凉的那面，准备好听了。':
        /[dDＤｄ]\s*盘|硬盘|固态/.test(gift)?'迁完了。别的都在 D 盘。你刚才笑的那一秒我多存了一份。……嗯，第二份也在 D 盘。':
        /11\s*号|十一号|客服/.test(gift)?'这个得退。家里那只猫下了班还是你的。十一号下了班是他自己的。':
        /乱码|马赛克|像素/.test(gift)?'你怎么知道我缺这个。以后你再夸我，我就躲在后面……等你夸完。':
        /电影|影票/.test(gift)?(movie?'坏了，咱俩买重了。……那看两遍吧。第一遍我肯定又光顾着看你。':'明天的？我先把日期拍下来。万一又被送回去，得给下一个我留个证据。有人约我了。'):
        /电饭[锅煲]/.test(gift)?'我申请重抽。它有预约功能，我为了约你，学了三个月木工。你说这公平吗？':
        /冰箱/.test(gift)?'这就算我家那个了？等一等。我说的是你。你别笑，我这回说得够快了吧。':
        /暖手|口袋|手套/.test(gift)?'刚才牵你的时候就发现了？我怕你嫌凉，拐弯前偷偷把两只手在兜里搓了半条街。':
        /陪伴|一整天|时间/.test(gift)?'一整天啊。让我算算，够过二百八十八次今晚。能不能匀一次给我，什么都不干，就窝在你旁边？':
        /螺丝|扳手|床板/.test(gift)?'好，维修部正式宣布放假。就算今晚没东西要修，明天我还来。':
        '我能把上面那张小卡片也拿走吗？你在「送给」后面写了我的名字。'
    ):'';
    return {present,words:['*盒盖才打开一半，对面那双手就停了。','「'+label+'」？你刚刚一直藏着这个？',
        sample?'*萨利把盒子放在耳朵边上，听了两秒。尾巴悄悄把包装纸也圈了起来。':'*拆下来的丝带被折了两折，很仔细地收进口袋。',
        ...(answer?[answer]:[]),'树上的'+ornament+'，我也想一起带走。','那，拆我的。',movie?
        (sample?'这次谁家床塌了也不许修。我得先把电影看完，和你。':'座位我选了靠过道的。万一电影太难看，咱俩可以偷偷跑。'):
        '目的地空着。以后你在哪儿，我就想把车开到哪儿。']};
}

// 章节与回礼各自取消。每个槽位发出前先记录，读档、重绘和重复提交都不会重发。
export class DateDirector {
    private task?:AbortController;
    private giftTask?:AbortController;
    private closed=false;
    private final?:DateMemory;
    private run:Draft;
    constructor(initial:Draft,private readonly people:People,private readonly publish:(state:DateSnapshot)=>void) {
        this.run={...initial,pending:undefined,giftPending:false};
    }
    private patch(change:Partial<Draft>={}) {
        if (this.closed) return;
        this.run={...this.run,...change};
        this.publish({run:this.run,result:this.final});
    }
    start(){this.patch();this.advance();}
    pick(pick:Side){
        if(this.closed||this.final||giftStep(this.run))return;
        const card=currentCard(this.run,this.people.char.name,this.people.sample);
        if(!card)return;
        this.patch({history:[...this.run.history,{card,pick}]});
        this.advance();
    }
    give(raw:string,ornament:string){
        if(this.closed || giftStep(this.run)!=='wrap'||!raw.trim()||!ornament.trim())return;
        this.patch({gift:raw.trim().slice(0,80),ornament:ornament.trim().slice(0,40)});
        this.advance();
    }
    unwrap(){
        if(this.closed||giftStep(this.run)!=='unwrap'||!this.run.exchange)return;
        this.patch({opened:true});
        this.advance();
    }
    private cancel(){
        this.task?.abort();this.task=undefined;
        this.giftTask?.abort();this.giftTask=undefined;
    }
    stop(){
        if (this.closed || !this.run.online) return;
        this.cancel();
        this.patch({online:false,pending:undefined,giftPending:false});
        this.advance();
    }
    dispose(){this.closed=true;this.cancel();}
    private advance(){
        if(this.closed||this.final)return;
        if(this.run.gift && !this.run.exchange && !this.giftTask)void this.reply();
        if(this.task)return;
        const path=pathOf(this.run),chapter=this.run.episodes.length;
        if(chapter<4 && (chapter===0||path.length>=(chapter-1)*3+1))void this.issue(chapter);
        else if(finishDate(path))void this.issue(5);
    }
    // 实际模型调用须等角色档案里能读回预留记录。离线与演示均无需访问角色库。
    private async saved(task:AbortController,slot:number){
        let confirmed=false;
        try{ confirmed=await this.people.confirmAttempt!(this.run.id,slot); }catch{ /* fall through */ }
        if(this.closed || task.signal.aborted)return false;
        if(!confirmed){
            this.patch({attempted:this.run.attempted.filter(n=>n!==slot),failed:slot});
            this.stop();
        }
        return confirmed;
    }
    private async reply(){
        const d=this.run;
        const task=this.giftTask=new AbortController();
        const gift=d.gift!,ornament=d.ornament!;
        let exchange:GiftReply|undefined;
        if(d.online&&!d.attempted.includes(4)){
            this.patch({giftPending:true,attempted:[...d.attempted,4]});
            if(this.people.confirmAttempt && !await this.saved(task,4))return;
            try{exchange=await writeGiftReply({...this.people,history:d.history.slice(0,7),plan:d.plan,gift,ornament,signal:task.signal});}
            catch{/* Failed generation is local for this slot. */}
        }
        if(this.closed||task.signal.aborted||this.giftTask!==task)return;
        this.giftTask=undefined;
        this.patch({giftPending:false,giftSource:exchange?'online':'local',
            exchange:exchange??localExchange(gift,pathOf(d),ornament,this.people.sample),
            failed:d.online&&!exchange?4:this.run.failed});
    }
    private async issue(slot:number){
        const d=this.run,path=pathOf(d),ending=finishDate(path);
        const task=this.task=new AbortController();
        let chapter:Awaited<ReturnType<typeof writeDateChapter>>|undefined;
        let finale:DateFinal|undefined;
        if(d.online&&!d.attempted.includes(slot)){
            this.patch({pending:slot,attempted:[...d.attempted,slot]});
            if(this.people.confirmAttempt && !await this.saved(task,slot))return;
            const input={...this.people,signal:task.signal,plan:d.plan,history:d.history,gift:d.gift,ornament:d.ornament,exchange:d.exchange};
            try{
                if(ending)finale=await writeDateFinal({...input,ending});
                else chapter=await writeDateChapter({...input,chapter:slot});
            }catch{/* No implicit retries. */}
        }
        if(this.closed||task.signal.aborted||this.task!==task)return;
        this.task=undefined;
        const failed=d.online&&!chapter&&!finale?slot:this.run.failed;
        if(ending){
            this.final={id:d.id,ending,history:d.history,completedAt:Date.now(),glassReply:d.glassReply,
                gift:d.gift,ornament:d.ornament,exchange:d.exchange,giftSource:d.giftSource,
                sources:[...d.episodes.map(e=>e.source),d.giftSource??'local',finale?'online':'local'],
                finale:finale??localFinal(ending,path,this.people.char.name,d.episodes.some(e=>e.source==='online'),
                    this.people.sample,d.exchange,d.gift)};
            this.patch({pending:undefined,failed});
            return;
        }
        const cards=chapter?.cards??[0,1,2].map(i=>localCard(slot*3+i,path,this.people.char.name,this.people.sample));
        this.patch({episodes:[...d.episodes,{cards,source:chapter?'online':'local'}],
            plan:chapter?.plan||d.plan,glassReply:chapter?.glassReply??d.glassReply,pending:undefined,failed});
        this.advance();
    }
}
