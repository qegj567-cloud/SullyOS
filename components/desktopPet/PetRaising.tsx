import React,{useState} from 'react';
import {BookOpenText, Books, Cake, CaretDown, Cat, Chats, CookingPot, Medal, PaperPlaneTilt, PawPrint, Question, Radio, Storefront, Suitcase, User, Users} from '@phosphor-icons/react';
import {TideChoice} from './TideChoice';
import {useOS} from '../../context/OSContext';
import type {CharacterProfile} from '../../types';
import {feed,errands,snacks,type PetState} from '../../utils/desktopPet/state';
import {ENERGY_INTERVAL_MS,OUTING_ENERGY,SNACK_ENERGY} from '../../utils/desktopPet/energy';
import {changePets} from '../../utils/desktopPet/store';
import {availableRegions,bagOf,buyGear,chooseIncident,courses,depart,gearCosts,gearNames,halfway,jobs,outingName,pack,regionNames,regions,skillNames,skills,titles,type Bag} from '../../utils/desktopPet/raising';
import {petEvent,type PetAction} from '../../utils/desktopPet/actions';
import {isSelfPet,selfPetCharacter,withSelfPet} from '../../utils/desktopPet/self';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {Crossing} from './PetSailing';
import {GearSvg} from './GearSvg';
import {ErrandBadgeSvg} from './PetIllustrationSvg';

import {TideSnackSvg} from './TideSnackSvg';
export {TideSnackSvg};

function ActivityMark({study=false,index}:{study?:boolean;index:number}) {
    const Icon = study ? [CookingPot, BookOpenText, Chats][index] : [Storefront, PawPrint, Books, Cake, Cat, Radio][index];
    return Icon ? <Icon size={25} weight="fill" aria-hidden="true"/> : null;
}

type Section='snacks'|'outing'|'growth';
// The label is a view over the saved deadline, never an elapsed-tick counter.
function TimeUntilReturn({ends,start}:{ends:number;start?:number}) {
    const [now,setNow]=useState(Date.now);
    React.useEffect(()=>{
        let timer:number;
        function update(){
            window.clearTimeout(timer);
            if(document.hidden)return;
            const time=Date.now();
            setNow(time);
            const left=ends-time;
            if(left>0)timer=window.setTimeout(update, (left-1)%1000+1);
        }
        update();
        document.addEventListener('visibilitychange',update);
        window.addEventListener('pageshow',update);
        window.addEventListener('focus',update);
        return ()=>{
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange',update);
            window.removeEventListener('pageshow',update);
            window.removeEventListener('focus',update);
        };
    },[ends]);
    const seconds=Math.max(0,Math.ceil((ends-now)/1000));
    const pad=(n:number)=>String(n).padStart(2,'0');
    const hours=Math.floor(seconds/3600);
    const remaining=(hours?hours+':':'')+pad(Math.floor(seconds/60)%60)+':'+pad(seconds%60);
    return <small>
        {start!=null&&<span className="sail-track" aria-hidden="true">
            <i style={{width:Math.min(100,Math.max(0,(now-start)/Math.max(1,ends-start)*100))+'%'}}><PaperPlaneTilt weight="fill"/></i>
        </span>}
        <time role="timer" aria-live="off" style={{fontVariantNumeric:'tabular-nums'}}>
            {seconds?'剩余 '+remaining:'归来中…'}
        </time>
        {seconds>0&&<>　预计 {new Date(ends).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 回来</>}
    </small>;
}

const gearTips=['更容易遇到新地标','更容易收到特别版','可前往北境','可前往西林','可前往南港','可选择随机邀伴'];
const regionHints=['','见闻 Lv.2 或带茶杯','手艺或见闻 Lv.2，或带帐篷','亲和 Lv.2，或带纸灯笼、松饼、栗子蛋糕之一'];
function Charm({index=-1}:{index?:number}){
    return <svg viewBox="0 0 32 32" aria-hidden="true">
        <path fill="#e9a563" d="M11 12C5-3 28-3 21 12H18C24 1 8 1 14 12Z"/>
        <path fill={['#699fc9','#cd838f','#9287cf','#db9162'][index]||'#9397b8'} d="M5 14L11 8H21L27 14V27Q16 32 5 27Z"/>
        <path fill="#fff0b9" d="M16 11Q17 17 23 18Q17 19 16 26Q15 19 9 18Q15 17 16 11"/>
    </svg>;
}

function GrowthGuide(){
    return <details className="growth-guide">
        <summary><Question weight="duotone" aria-hidden="true"/>成长和元气有什么用？<CaretDown aria-hidden="true"/></summary>
        <p>上完一门课加 3 点经验，打工加 1 点，大成功加 1.5 点。每 3 点升一级，最高 Lv.5。</p>
        <dl>
            <dt>手艺</dt><dd>Lv.2 可去北境、在手作甜品铺打工。</dd>
            <dt>见闻</dt><dd>Lv.2 可去西林和北境，Lv.3 可去深夜小电台打工。</dd>
            <dt>亲和</dt><dd>Lv.2 可去南港、在猫咖值班。</dd>
            <dt>元气</dt><dd>放在桌面每 {ENERGY_INTERVAL_MS/60_000} 分钟恢复 1 点，投喂一次加 {SNACK_ENERGY} 点。收回或出门时暂停恢复。打工和旅行每人消耗 {OUTING_ENERGY} 点，学习不消耗。最高 100，最低 20，低了也能出门。</dd>
        </dl>
        <p>打工时，心情、饱食、元气和对应技能越高，越容易大成功，赚到更多团子币。</p>
    </details>;
}

export function PetRaising({state,char,section,onEat,startWithTravel=false,chapter=false,onSetSail}:{state:PetState;char:CharacterProfile;section:Section;onEat?:(index:number)=>void;startWithTravel?:boolean;chapter?:boolean;onSetSail?:(id:string)=>void}){
 const os=useOS(),p=state.pets[char.id],bag=bagOf(p),o=p.outing;
 const [mode,chooseMode]=useState<'work'|'study'|'travel'>(startWithTravel?'travel':'work'),[packMode,packing]=useState(false),[mate,chooseMate]=useState('');
 const [writeNote,setWriteNote]=useState(true);
 const noteHint=React.useId();
 async function change(fn:(s:PetState)=>void,action?:PetAction,done?:()=>void){
    try{await changePets(fn);if(action)petEvent(action);done?.();}catch(e){os.addToast(e instanceof Error?e.message:'保存失败','error');}
 }
 const setBag=(part:Partial<Bag>)=>change(s=>pack(s,char.id,{...bagOf(s.pets[char.id]),...part}));
 const levels=skills(p);
 const members=React.useMemo(()=>{
    if(section!=='outing'||mode!=='travel'||o||p.task)return [];
    const candidates=state.active.some(isSelfPet)?withSelfPet(os.characters,os.userProfile):os.characters;
    return candidates.filter(c=>c.id!==char.id&&state.active.includes(c.id)&&state.pets[c.id]&&!state.pets[c.id].outing&&!state.pets[c.id].task);
 },[section,mode,o,p.task,os.characters,os.userProfile,char.id,state.active,state.pets]);
 if(section==='snacks')return <div className="pet-raise"><div className="pet-paper-buttons"><button aria-pressed={!packMode} onClick={()=>packing(false)}>当场喂 · 元气 +{SNACK_ENERGY}</button><button aria-pressed={packMode} onClick={()=>packing(true)}>装进行囊</button></div>
 <div className="pet-snack-list">{snacks.map((sn,i)=><button key={sn.id} aria-pressed={packMode&&bag.food===i} onClick={()=>packMode?void setBag({food:i}):void change(s=>feed(s,char.id,i,char.name),'投喂',()=>onEat?.(i))}><TideSnackSvg index={i} size={32}/><span>{sn.name}<small>{sn.cost?sn.cost+' 币':'免费'}</small></span></button>)}</div></div>;
 if(section==='growth')return <div className="pet-raise" data-sail-theme={state.tide||'day'}>{skillNames.map((n,i)=><label className="pet-skill" key={n}>{n}<progress max="12" value={p.xp?.[i]||0}/>Lv.{levels[i]}</label>)}
 <GrowthGuide/>
 <TideChoice label="佩戴称号" value={p.title||'初来乍到'} hint="技能升到 Lv.2、首次旅行或到访 12 个地点，都能获得新称号。"
    options={titles(p).map(name=>({value:name,name,icon:<Medal weight="duotone"/>}))}
    pick={t=>void change(s=>{if(titles(s.pets[char.id]).includes(t))s.pets[char.id].title=t;})}/>
 <small>已盖章 {p.visited?.length||0}/{LANDMARKS.length} · 明信片 {state.cards?.filter(c=>c.c.includes(char.id)).length||0} 张</small></div>;
 if(o?.kind==='travel'){
    const otherId=o.lead||o.mate;
    const other=isSelfPet(otherId)?selfPetCharacter(os.userProfile):os.characters.find(c=>c.id===otherId);
    const passengers=other?(o.lead?[other,char]:[char,other]):[char];
    return <div className="pet-raise sail-current" role="status">
        <Crossing passengers={passengers}/>
        <div className="sail-course"><span>旅途中</span><b>{outingName(o)}</b></div>
        <TimeUntilReturn start={o.start} ends={o.ends}/>
    </div>;
 }
 if(o||p.task)return <div className="pet-raise" role="status"><b>{o?outingName(o):errands[p.task!.kind].name}进行中</b><TimeUntilReturn ends={(o||p.task!).ends}/>
 {o?.event&&o.kind==='work'&&Date.now()>=halfway(o)&&<div>{jobs[o.index].question}<div className="pet-paper-buttons">{jobs[o.index].options.map((v,i)=><button disabled={o.choice!=null} aria-pressed={o.choice===i} key={v} onClick={()=>void change(s=>chooseIncident(s.pets[char.id],i),'抉择')}>{v}</button>)}</div></div>}</div>;
 const partner=members.find(m=>m.id===mate);
 const picnic=bag.gear===5&&members.length>0&&mate==='@picnic'&&!partner;
 const changed=!!mate&&!partner&&!picnic;
 function sail(){
    if(changed)return;
    void change(s=>depart(s,char,'travel',0,picnic?'picnic':partner,undefined,undefined,writeNote),'旅行',()=>{
        chooseMate('');
        onSetSail?.(char.id);
    });
 }
 const reachable=availableRegions(p);
 const cost=snacks[bag.food].cost+(bag.charm?2:0);
 return <div className="pet-raise"><div className="pet-paper-buttons">{(['work','study','travel'] as const).map((k,i)=><button key={k} aria-pressed={k===mode} onClick={()=>chooseMode(k)}>{['打工','学习','旅行'][i]}</button>)}</div>
 {mode==='work'&&jobs.map((j,i)=><button className="pet-paper-row" key={j.name} disabled={levels[j.skill]<j.level} onClick={()=>void change(s=>depart(s,char,'work',i),'出发')}>
    {chapter?<ActivityMark index={i}/>:<ErrandBadgeSvg kind={i===1?'stroll':'work'} size={27}/>}
    <span>{j.name}<small>{levels[j.skill]<j.level?skillNames[j.skill]+' Lv.'+j.level+' 解锁':j.min+' 分钟 · 基础工钱 '+j.pay+' · 元气 −'+OUTING_ENERGY}</small></span>
 </button>)}
 {mode==='study'&&courses.map((c,i)=><button className="pet-paper-row" key={c} onClick={()=>void change(s=>depart(s,char,'study',i),'进修')}>
    {chapter?<ActivityMark study index={i}/>:<ErrandBadgeSvg kind="study" size={27}/>}
    <span>{c}<small>免费 · 10 分钟 · {skillNames[i]} Lv.{levels[i]}</small></span>
 </button>)}
 {mode==='travel'&&<>
 <div className="sail-pack" data-sail-theme={state.tide||'day'}>
    {chapter&&<Crossing passengers={partner?[char,partner]:[char]}/>}
    <div className="sail-slots">
        <TideChoice label="便当" value={String(bag.food)} pick={v=>void setBag({food:+v})}
            options={snacks.map((sn,i)=>({
                value:String(i),name:sn.name,icon:<TideSnackSvg index={i} size={32}/>,
                tag:sn.cost?sn.cost+' 币':'免费',
                detail:[3,5].includes(i)?'可前往南港':i===1?'更容易去远方':'更容易去东岸',
            }))}/>
        <TideChoice label="随身物" value={String(bag.gear??'')} hint={!state.gear?.length?'去下方的杂货角挑件行李吧。':undefined}
            pick={v=>{if(picnic)chooseMate('');void setBag({gear:v===''?undefined:+v});}}
            options={[
                {value:'',name:'空着',icon:<Suitcase weight="duotone" color="#b08b76"/>},
                ...(state.gear||[]).map(i=>({value:String(i),name:gearNames[i],icon:<GearSvg item={i}/>,detail:gearTips[i]})),
            ]}/>
        <TideChoice label="幸运护符" value={bag.charm||''} hint="护符会增加前往该地区的机会。"
            pick={v=>void setBag({charm:v as Bag['charm']||undefined})}
            options={[
                {value:'',name:'不带护符',icon:<Charm/>},
                ...regions.map((r,i)=>({value:r,name:regionNames[i],icon:<Charm index={i}/>,
                    disabled:!reachable.includes(r),tag:reachable.includes(r)?'2 币':'未开放',
                    detail:reachable.includes(r)?undefined:regionHints[i],
                })),
            ]}/>
        <TideChoice label="出行方式" value={mate} pick={chooseMate}
            hint={!members.length?'其他伙伴出勤且空闲时，就能一起去旅行。':undefined}
            options={[
                {value:'',name:'单独出行',icon:<User weight="duotone" color="#629ca2"/>},
                ...members.map(m=>({value:m.id,name:'和'+m.name+'同行',icon:<Users weight="duotone" color="#629ca2"/>})),
                ...(bag.gear===5&&members.length>0&&!members.some(m=>m.id==='@picnic')?
                    [{value:'@picnic',name:'野餐布邀伴',detail:'有 80% 的机会结伴',icon:<GearSvg item={5}/>}]:[]),
            ]}/>
    </div>
    {changed&&<small role="alert">这位旅伴暂时无法同行，请重新选择出行方式。</small>}
    <div className="sail-price"><span>可前往 {reachable.map(r=>regionNames[regions.indexOf(r)]).join('、')}</span><b>{cost?cost+' 团子币':'免费'} · 每人元气 −{OUTING_ENERGY}</b></div>
    {bag.charm&&!reachable.includes(bag.charm)&&<small role="alert">护符对应的地区暂未开放，请更换护符。</small>}
    <label className="sail-note">
        <input type="checkbox" checked={writeNote} aria-describedby={noteHint} onChange={e=>setWriteNote(e.currentTarget.checked)}/>
        <span>归来时写寄语和见闻<small id={noteHint}>{isSelfPet(char.id)?'自己的桌宠带队时，对话 API 仅读取行程，不读取私聊。':'对话 API 会读取领队的角色设定、可见私聊、记忆和行程。'}取消勾选后仅收到风景明信片，可稍后补写。</small></span>
    </label>
    <button type="button" className="sail-ticket" disabled={changed||!!bag.charm&&!reachable.includes(bag.charm)} onClick={sail}>
        <PaperPlaneTilt aria-hidden="true" weight="fill"/>带好行囊出发
    </button>
 </div>
 <details className="sail-store"><summary>杂货角 · 永久道具</summary>{gearNames.map((g,i)=><button className="pet-paper-row" disabled={state.gear?.includes(i)} key={g} onClick={()=>void change(s=>buyGear(s,i))}><GearSvg item={i}/>{g}<small>{state.gear?.includes(i)?'已拥有':gearCosts[i]+' 币'}</small></button>)}</details></>}
 </div>;
}
