import {AppID,type CharacterProfile} from '../../types';
import {createLocalId} from '../localId';
import type {Experience} from './localReactions';
import {travelStories} from './travelStories';
import {LANDMARKS} from './islands';
import {record,snacks,type Pet,type PetState} from './state';
import {beginEnergyCost,restoreEnergy} from './energy';
import {isPetReleased} from './petRecord';

export const courses=['料理与手作课','馆藏与见闻课','表达与待客课'] as const;
export const skillNames=['手艺','见闻','亲和'] as const;
export const jobs=[
    {name:'便利店打工',skill:2,level:1,pay:18,min:15,question:'客人还在挑点心。',options:['介绍今日推荐','安静包好礼盒']},
    {name:'街角巡逻',skill:1,level:1,pay:5,min:5,question:'街角的小猫绕着路牌转。',options:['替它指路','陪它走一段']},
    {name:'旧书店理架',skill:1,level:1,pay:14,min:10,question:'书页里掉出一张旧书签。',options:['夹回原页','做一张索引']},
    {name:'手作甜品铺',skill:0,level:2,pay:28,min:18,question:'最后一盘饼干刚出炉。',options:['撒上糖霜','装进纸袋']},
    {name:'猫咖值班',skill:2,level:2,pay:30,min:20,question:'窗边的小猫醒了。',options:['端来温奶','陪玩毛线']},
    {name:'深夜小电台',skill:1,level:3,pay:38,min:24,question:'收到最后一封点歌信。',options:['念出寄语','放首安可曲']},
] as const;
export const gearNames=['折纸地图','复古胶片机','迷你折叠帐篷','便携茶杯','手提纸灯笼','双人野餐布'] as const;
export const gearCosts=[8,24,18,12,16,22];
export const regions=['east','west','north','south'] as const;
export const regionNames=['东岸','西林','北境','南港'] as const;
export type Region=typeof regions[number];
export type Bag={food:number;gear?:number;charm?:Region};
export type Card={s:number;c:string[];t:number;v:number;note?:string;story?:string;read?:true;arrival?:true;pendingNote?:true|'character'};
export type Outing={kind:'work'|'study'|'travel';name:string;index:number;start:number;ends:number;energyCost?:number;roll:number;score:number;event?:boolean;choice?:number;fallback:number;lead?:string;mate?:string;rare?:boolean;writeNote?:true|'character'};
export function postcardNote(card:Card) {
    const note=typeof card.note==='string'?card.note.trim():'';
    // Old cards did not distinguish the stock edition text from a real letter.
    // Hide only exact matches. Leave the original data intact until a successful rewrite.
    const stock=travelStories[LANDMARKS[card.s]?.id]?.[card.v];
    return note===stock ? '' : note;
}
export const cardKey=(card:Card)=>JSON.stringify([card.t,card.c[0]]);
export const cardLimit=120;

// Persist edition stamps against the original landmark index, never the gallery sort rank.
export const printId=(station:number,special:number)=>station*2+(special?1:0);
function stamp(p:Pet,key:number){
    const prints=p.prints??=[];
    if(!prints.includes(key))prints.push(key);
}
export function collectedPrints(s:PetState,id:string){
    const result=new Set(s.pets[id]?.prints||[]);
    // Pre-gallery saves can reconstruct both editions from remaining mail.
    for(const c of s.cards||[])if(c.c.includes(id)&&LANDMARKS[c.s])result.add(printId(c.s,c.v));
    return result;
}
// Only newly settled journeys can announce a return. Reading a letter is independent.
export function dismissArrival(s:PetState,key:string){
    const card=s.cards?.find(c=>cardKey(c)===key);
    if(card){delete card.arrival;delete card.pendingNote;}
}
export function removePostcard(s:PetState,card:Card){
    const index=s.cards?.findIndex(c=>cardKey(c)===cardKey(card))??-1;
    if(!s.cards||index<0)return;
    const [removed]=s.cards.splice(index,1);
    for(const id of removed.c)if(s.pets[id])stamp(s.pets[id],printId(removed.s,removed.v));
}
export const skills=(p:Pet)=>[0,1,2].map(i=>Math.min(5,1+Math.floor((p.xp?.[i]||0)/3)));
export const bagOf=(p:Pet):Bag=>p.bag||{food:7};
export function titles(p:Pet){
    const list=['初来乍到'];
    skills(p).forEach((level,i)=>{if(level>=2)list.push(['点心学徒','群岛向导','人气店员'][i]);});
    if((p.visited?.length||0)>0)list.push('海风来客');
    if((p.visited?.length||0)>=12)list.push('群岛邮差');
    return list;
}
export function availableRegions(p:Pet){
    const [craft,lore,charm]=skills(p),bag=bagOf(p);
    return regions.filter(r=>r==='east'||(r==='west'&&(lore>=2||bag.gear===3))||
        (r==='north'&&(craft>=2||lore>=2||bag.gear===2))||
        (r==='south'&&(charm>=2||bag.gear===4||[3,5].includes(bag.food))));
}
export function pack(s:PetState,id:string,bag:Bag){
    const p=s.pets[id];
    if(!p||!snacks[bag.food]||(bag.gear!=null&&!s.gear?.includes(bag.gear))||(bag.charm&&!regions.includes(bag.charm)))throw Error('请先备好这件行李');
    p.bag={...bag};
}
export function buyGear(s:PetState,item:number){
    if(!gearNames[item])throw Error('找不到这件道具');
    if(s.gear?.includes(item))return;
    if(s.coins<gearCosts[item])throw Error('团子币还不够');
    s.coins-=gearCosts[item];(s.gear??=[]).push(item);
}
type Member=Pick<CharacterProfile,'id'|'name'>;
function available(s:PetState,id:string){
    const p=s.pets[id];
    if(!p||p.task||p.outing)throw Error('伙伴正在忙，等回来再出发吧');
    return p;
}
export function depart(s:PetState,char:Member,kind:Outing['kind'],index=0,companion?:Member|'picnic',now=Date.now(),rng=Math.random,writeNote=false){
    let partner=companion==='picnic'?undefined:companion;
    const p=available(s,char.id),levels=skills(p),bag=bagOf(p);
    let minutes=10,score=0,rare=false;
    if(kind==='study'&&!courses[index])throw Error('请选择课程');
    if(kind==='work'){
        const job=jobs[index];
        if(!job||levels[job.skill]<job.level)throw Error('先修习对应课程再来吧');
        minutes=job.min;score=(p.mood+p.satiety+p.energy)/3+levels[job.skill]*6;
    }
    if(kind==='travel'){
        if(!s.active.includes(char.id))throw Error('请先让这位伙伴出勤');
        const pending=Object.values(s.pets).filter(p=>p.outing?.kind==='travel'&&!p.outing.lead).length;
        if((s.cards?.length||0)+pending>=cardLimit)throw Error('相册已满，请先整理一张明信片');
        if(partner){if(partner.id===char.id||!s.active.includes(partner.id)||!s.active.includes(char.id))throw Error('请选择另一位出勤伙伴');available(s,partner.id);}
        const cost=snacks[bag.food].cost+(bag.charm?2:0);
        if(s.coins<cost)throw Error('团子币不够，可以改带免费饼干');
        const open=availableRegions(p);
        const weights=LANDMARKS.map((l,i)=>{
            if(!open.some(r=>r===l.region))return 0;
            let w=1;
            if(bag.charm===l.region)w*=8;
            if(([undefined,undefined,'north','west','south'] as const)[bag.gear??0]===l.region)w*=3;
            if(bag.gear===0&&!p.visited?.includes(i))w*=4;
            const hearty=[1,3,5].includes(bag.food);
            if(hearty?l.region!=='east':l.region==='east')w*=2;
            return w;
        });
        let ticket=rng()*weights.reduce((a,b)=>a+b,0);
        index=weights.findIndex(w=>(ticket-=w)<0);
        if(index<0)index=weights.findIndex(w=>w>0);
        minutes=LANDMARKS[index].region==='east'?15:30;
        rare=rng()<(bag.gear===1?.8:[1,3,5].includes(bag.food)?.45:.2);
        s.coins-=cost;
    }
    const outing:Outing={kind,index,name:char.name,start:now,ends:now+minutes*60000,roll:rng(),score,fallback:kind==='work' && rng()>=.5?1:0};
    if(kind==='work')outing.event=rng()<.65;
    if(kind==='travel'){
        outing.rare=rare;
        if(writeNote)outing.writeNote='character';
        // The blanket can invite a companion only when the player opts in for this trip.
        if(companion==='picnic' && bag.gear===5 && rng()<.8){
            const id=s.active.find(id=>id!==char.id&&s.pets[id]&&!s.pets[id].outing&&!s.pets[id].task);
            if(id)partner={id,name:''};
        }
        if(partner){
            const mate=s.pets[partner.id];
            outing.mate=partner.id;
            const energyCost=beginEnergyCost(mate,isPetReleased(s,partner.id),kind,now,outing.ends);
            mate.outing={...outing,lead:char.id,name:partner.name,energyCost};
        }
    }
    outing.energyCost=beginEnergyCost(p,isPetReleased(s,char.id),kind,now,outing.ends);
    p.outing=outing;
}
export const outingName=(o:Outing)=>o.kind==='work'?jobs[o.index].name:o.kind==='study'?courses[o.index]:LANDMARKS[o.index].name;
export const halfway=(o:Outing)=>(o.start+o.ends)/2;
export function chooseIncident(p:Pet,choice:number,now=Date.now()){
    const o=p.outing;
    if(!o?.event||o.choice!=null||now<halfway(o)||now>=o.ends||![0,1].includes(choice))throw Error('这段插曲已结束');
    o.choice=choice;
}
function gain(p:Pet,which:number,n:number){const xp=p.xp??=[0,0,0];xp[which]=Math.min(12,(xp[which]||0)+n);}
export function settleOuting(s:PetState,id:string,now:number){
    const p=s.pets[id],o=p.outing;
    if(!o||o.ends>now||o.lead)return;
    let text='',label=outingName(o);
    const experience:Experience={kind:o.kind==='travel'?'afterTrip':o.kind==='study'?'afterStudy':'afterWork',label};
    if(o.mate)experience.companion=o.mate;
    if(o.kind==='study'){gain(p,o.index,3);text=label+'结课，'+skillNames[o.index]+'达到 Lv.'+skills(p)[o.index]+'。';}
    if(o.kind==='work'){
        const job=jobs[o.index],score=o.score+o.roll*32;
        const result=score>=108?0:score>=70?1:2;
        const pay=Math.round(job.pay*[1.4,1,.7][result]);s.coins+=pay;gain(p,job.skill,result===0?1.5:1);
        text=label+' · '+['大成功','顺利','摸鱼'][result]+'，工钱 +'+pay+'。';
        if(o.event)text+=' '+job.options[o.choice??o.fallback]+'。';
        if(result===0||result===2){const token=result===0?'金色工牌':'摸鱼小票';(p.keepsakes??={})[token]=(p.keepsakes[token]||0)+1;}
    }
    if(o.kind==='travel'){
        const ids=o.mate?[id,o.mate]:[id];
        // The original boolean only authorized a small, context-free request.
        const edition=o.rare?1:0;
        const pending=o.writeNote==='character';
        (s.cards??=[]).push({s:o.index,c:ids,t:o.ends,v:edition,arrival:true,...(pending?{pendingNote:'character' as const}:{})});
        for(const cid of ids){const member=s.pets[cid];if(member){stamp(member,printId(o.index,edition));member.visited=[...new Set([...(member.visited||[]),o.index])];if(member.outing?.lead===id)delete member.outing;}}
        text='从'+label+'寄来'+(o.mate?'双人合影':'明信片')+'，带回了'+LANDMARKS[o.index].souvenir+'。';
    }
    // Trips started by an older version promised the leader a refund.
    if(o.energyCost===undefined)restoreEnergy(p,5);
    delete p.outing;
    record(s,{id:createLocalId(),timestamp:o.ends,appId:AppID.DesktopPet,appLabel:label,trigger:'task',experience,lines:[{charId:id,charName:o.name,text,motion:'happy'}]});
}
