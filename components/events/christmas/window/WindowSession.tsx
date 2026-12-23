import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import type {APIConfig,CharacterProfile,UserProfile} from '../../../../types';
import {trackEvent} from '../../../../utils/analytics';
import {makeWindowCard} from '../../../../utils/christmasChatCard';
import {WindowQueue,windowReady,type Job} from '../../../../utils/christmas2026/windowWriter';
import {useChristmasSoundscape} from '../ChristmasSoundscape';
import {eighthSeconds,phrases} from '../../../../experiments/silent-night/score';
import {WindowPane,WindowAlbum} from './WindowPane';
import {blank,seed,companion,inspect,visible,isSheet,openStamp,single,type Sheet} from './ink';
import {ActTicket,Guide,Route,chapterName,instruction} from './NightGuide';
import {PredictionScene,forecast,stops} from './PredictionScene';
import {goodbye} from './nightMoments';
import './nightMoments.css';
import {ClosingShot} from './ClosingShot';
import {finaleLines} from './finaleLines';
import {QuietWindow} from './QuietWindow';
import {Conversation} from './Conversation';
import {Works} from './Works';
import {Shops,Souvenir} from './Shops';
import {placeNames,type Place,type Draft,type Voice} from './stalls';
import {type Trip,type Book,type Ending,type Humor,type Stage,type Shell, voiceNames,besideMotif,exchangeMotif,initial,laneOf, readBook,clock,available,choose,receive,canLeave,backToWindow,chime,closeNight,finalize,revoke,brief,sceneText,destinations,ornaments,souvenirs} from './trip';
import {arrival,cafe,follow,preferred,openingText,suggest,teasers,replySlip,present,ending} from './WinterWords';
import {Tree,Charm,Night,Frame,Street} from './Town';
import { Passport, Parcel, Registration, FinalTicket } from './PaperTheatre';
import { ExchangeCards, Greeting } from './Foldout';
import {currentGlass} from './glassView';
import './evening.css';
import './immersion.css';

type Props={
    char:CharacterProfile; user:UserProfile; globalApi:APIConfig; demo?:boolean; privateCut?:boolean;
    account:string;onSave:(book:Book)=>void;onClose:()=>void;onPrior?:()=>void;
    confirm?:(id:string,slot:number)=>Promise<boolean>;
    onReturn?:(payload:{card:ReturnType<typeof makeWindowCard>;message:string})=>Promise<void>|void;
};
const jobs:Job[]=[1,2,3,4,5,7,6];
const work=['','开窗与双人票','第一家店的作品','第二站与咖啡馆','礼物与密封回信','窗边长谈与陪伴','尾声与字幕','给你的回答'];
const sizes=['','350–550','1200–1800','1450–2100','950–1650','1800–2600','500–840','100–220'];
const sizeOf=(j:Job,t:Trip)=>j===3&&t.visits.length===1&&!t.place?'250–450':sizes[j];
const toneNames:Record<Humor,string>={gentle:'温柔',playful:'互相打趣',stage:'放开演'};
const voiceList=Object.keys(voiceNames) as Voice[];
const times=phrases.flat().reduce((a,[,b])=>a+b*eighthSeconds,0)+1.6;
const actName=(t:Trip)=>({fog:'窗外',sample:'领双人票',street:'灯火街',door:'店门前',shop:t.place&&placeNames[t.place],loot:'选下一站',tree:'临窗咖啡馆',draw:'窗边',gifts:'树下',turn:'钟楼',return:'时间回拨',shortcut:'熟路',solo:'独自画窗',together:'并肩',prediction:'拆回信',talk:'窗边长谈',stay:'第六分钟',zero:'零点',exchange:'各画一张',reveal:'交换',call:'散场',end:'尾声',blessing:'窗前祝福',credits:'谢幕',letter:'散场后',album:'明信片',done:'留念'})[t.stage];
function Words({text}:{text?:string}){return text?<div className="wn-words">{text.split(/\n+/).map((s,i)=><p key={i}>{s}</p>)}</div>:null}
// A short line should let a finger pass straight through to the window.
// Only longer dialogue takes over scrolling, including at large text sizes.
function GlassCaption({children}:{children?:string}) {
    const box=useRef<HTMLDivElement>(null);
    useLayoutEffect(()=>{
        const area=box.current!;
        const resize=()=>{area.dataset.scroll=String(area.scrollHeight>area.clientHeight+1)};
        area.scrollTop=0;
        resize();
        const observer=new ResizeObserver(resize);
        observer.observe(area);
        if(area.firstElementChild) observer.observe(area.firstElementChild);
        return ()=>observer.disconnect();
    },[children]);
    return <div ref={box} className="wn-caption" aria-live="polite"><Words text={children}/></div>
}
function Titles({t,name,user,skip,muted,mute,replay}:{t:Trip;name:string;user:string;skip:()=>void;muted:boolean;mute:()=>void;replay:boolean}){
    const [show,showBar]=useState(false);
    useEffect(()=>{if(show){const h=setTimeout(()=>showBar(false),4000);return ()=>clearTimeout(h)}},[show]);
    const off=useRef(skip);off.current=skip;
    const rows=[['同行',user+'　×　'+name],['夜游登记','会自己盖章的双人票'],['首航','在窗上飞了三次的纸飞机'],
        ...souvenirs(t).map(v=>[v.rewrite==='early'?'提前上场':v.rewrite==='swap'?'临时换道具':v.rewrite==='same'?'一条过':'友情出演',v.prop]),
        ...[1,2,3].flatMap(i=>t.scripts[6]?.['credit'+i]?[['特约撰稿',t.scripts[6]['credit'+i]]]:[]),
        ['守门员','同一扇门，迎宾三次'],['场务',t.decor.length?t.decor.map(i=>ornaments[i]).join('、'):'一直在窗台上加班的蜡烛'],
        ['道具保管',t.returnGift||'柜台的纸袋'],['现场音效','被塞住的漏风窗缝'],['报时','迟迟不肯下班的 23:59'],
        ['片尾曲','Silent Night · 八音盒'],['让我舍不得喊停的人',user]];
    return <section className="wn-film" onClick={()=>showBar(s=>!s)}><div style={{animationDuration:times+'s'}} onAnimationEnd={e=>{if(e.currentTarget===e.target)off.current()}}>
        <h1>{destinations[t.ending!][1]}</h1><small>{t.ending==='minute'?'SULLY CINEMA':'第六分钟　·　SULLY CINEMA'}</small>
        {rows.map(([a,b],i)=><p key={i}><small>{a}</small>{b}</p>)}<h2>平安夜，散场。</h2></div>
        <footer className="pv-transport" data-show={show} onClick={e=>e.stopPropagation()}>
            <button type="button" onClick={mute}>{muted?'开启声音':'静音'}</button>
            <button type="button" className="wn-go" data-act="skip" onClick={skip}>{replay?'结束重映':'跳过字幕 →'}</button>
        </footer></section>;
}
function defaultVoice(c:CharacterProfile):Voice{
    const s=c.systemPrompt||'';
    return /寡言|克制|沉默|话少/.test(s)?'quiet':/郑重|礼仪|仪式|正式/.test(s)?'grand':'friend';
}
export function WindowSession({char,user,globalApi,account,confirm,onSave,onClose,onPrior,onReturn,demo=false,privateCut=false}:Props){
    const lane=laneOf(char,user),scope=account+'/'+lane;
    const source=char.specialMomentRecords?.christmas_2026;
    const [loaded]=useState(()=>readBook(source,lane));
    const book=useRef(loaded);
    const [run,setRun]=useState<Trip|undefined>(()=>demo&&!book.current.active&&!book.current.past.length?initial(lane,'sully','playful'):undefined);
    const current=useRef(run);
    const [panel,overlay]=useState<null|'pause'|'cost'|'delete'|'swap'|'archive'|'account'|'bag'>(null);
    const [show,read]=useState<Trip>();
    const [msg,hint]=useState(''),[error,lost]=useState(false),[busy,pen]=useState(false);
    const [memory,allow]=useState(false),[tone,tune]=useState<Humor>(book.current.humor??(demo?'playful':'gentle'));
    const [actor,cast]=useState<Voice>(demo?'sully':defaultVoice(char));
    const [status,report]=useState<Partial<Record<Job,'running'|'queued'|'done'|'failed'|'skipped'>>>({});

    const queue=useRef<WindowQueue|null>(null);
    const pop=useRef<HTMLDialogElement>(null),scroll=useRef<HTMLDivElement>(null);
    const sending=useRef(false);
    const ready=!demo&&windowReady(globalApi,char);
    const [crossed,cross]=useState(false);
    const [screening,screen]=useState<Trip>();
    const music=useChristmasSoundscape(Boolean(screening||run&&!panel&&run.stage!=='letter'));
    const who=(t:Trip)=>demo?voiceNames[t.voice]:char.name;
    const name=run?who(run):demo?voiceNames[actor]:char.name;
    const stage=screening?.stage||run?.stage;
    const running=jobs.find(i=>status[i]==='running')||jobs.find(i=>status[i]==='queued');
    const [hidden,setHidden]=useState(document.hidden);
    // Starting the carol is tied to the cut to black, including a resumed screening.
    const startedSong=useRef(false);
    useEffect(()=>{
        if(stage!=='credits'||music.muted){startedSong.current=false;return}
        if(!startedSong.current&&!hidden){
            startedSong.current=true;
            if(!music.musicPlaying)music.toggleMusic();
        }
    },[stage,hidden,music.muted,music.musicPlaying,music.toggleMusic]);
    useEffect(()=>{const listen=()=>setHidden(document.hidden);document.addEventListener('visibilitychange',listen);
        return()=>{document.removeEventListener('visibilitychange',listen);queue.current?.dispose()};},[]);
    useLayoutEffect(()=>{if(panel){const d=pop.current;d?.showModal?.();return()=>d?.close?.()}},[panel]);
    useLayoutEffect(()=>{if(scroll.current&&stage!=='together')scroll.current.scrollTop=0},[stage,run?.round,run?.id,run?.unwrapped,run?.talk?.step,run?.forecastCard?.guess,run?.predictions?.length]);
    useLayoutEffect(()=>{
        if(!scroll.current)return;
        const area=scroll.current;
        if((stage==='sample'&&(run?.answer||run?.folded))||(stage==='zero'&&run?.preview))
            area.scrollTop=area.scrollHeight;
    },[stage,run?.answer,run?.folded,run?.preview]);
    useEffect(()=>{if(!msg)return;const x=setTimeout(()=>hint(''),2400);return()=>clearTimeout(x)},[msg]);
    const write=(b:Book)=>{
        book.current=b;
        try{onSave(b);lost(false);return true}catch{lost(true);return false}
    };
    const push=(next:Trip)=>{
        current.current=next;setRun(next);
        const b=book.current;
        const out=next.stage==='done'?{...b,active:undefined,past:[next,...b.past.filter(r=>r.id!==next.id)].slice(0,4)}:{...b,active:next};
        return write({...out,humor:next.humor});
    };
    const patch=(value:Partial<Trip>)=>current.current&&push({...current.current,...value});
    const now=()=>current.current!;
    // Remember the reading position independently of the optional actions in each shop.
    const reading=stage==='shop'&&run?.round===1&&!(run.draft as Draft)?.finished;
    useLayoutEffect(()=>{
        const area=scroll.current;
        if(!area||!reading)return;
        const saved=current.current?.reading;
        if(!panel&&saved&&saved.place===current.current?.place)area.scrollTop=saved.fraction*(area.scrollHeight-area.clientHeight);
        let timer:number|undefined;
        const remember=()=>{
            const t=current.current;
            if(!t?.place||t.stage!=='shop'||(t.draft as Draft)?.finished)return;
            const extent=area.scrollHeight-area.clientHeight;
            const fraction=extent>0?Math.max(0,Math.min(1,area.scrollTop/extent)):0;
            if(Math.abs(fraction-(t.reading?.fraction||0))<.005)return;
            push({...t,reading:{place:t.place,fraction}});
        };
        const after=()=>{clearTimeout(timer);timer=window.setTimeout(remember,200)};
        area.addEventListener('scroll',after,{passive:true});
        window.addEventListener('pagehide',remember);
        if(panel)remember();
        return ()=>{window.clearTimeout(timer);area.removeEventListener('scroll',after);window.removeEventListener('pagehide',remember)};
    },[reading,run?.id,run?.place,stage,panel]);
    function leave(exit=false){
        cross(false);
        queue.current?.dispose();queue.current=null;
        if(music.musicPlaying)music.toggleMusic();
        current.current=undefined;setRun(undefined);report({});overlay(null);read(undefined);
        if(exit)onClose();
    }
    const stop=()=>{
        queue.current?.dispose();queue.current=null;report({});
        const t=now();
        if(t)push({...t,stopped:true,online:false});
        hint('已停止生成，后续使用本地剧情。');
        trackEvent('停止圣诞约会生成');
    };
    function request(job:Job,approvedAnswer?:string){
        const t=now();
        if(t?.online&&!t.stopped&&queue.current&&!t.attempted.includes(job)){
            const b=brief(t,scope);
            if(job===7){
                if(t.stage!=='talk'||!t.talk?.ask||!approvedAnswer?.trim())return;
                b.answer=approvedAnswer;
                b.answerApproved=true;
            }
            if(job===1)b.plan={...b.plan,'ui.sampleReply':replySlip(t)};
            queue.current.enqueue(job,b);
        }
    }
    function start(asModel:boolean,saved?:Trip,voice=actor){
        queue.current?.dispose();report({});overlay(null);music.unlock();
        const restored=saved?.stage==='zero'&&!saved.talk&&!saved.ending?
            {...saved,stage:'talk' as const,talk:{step:'window' as const}}:saved;
        const t=restored?{...restored,online:asModel,stopped:restored.stopped||(!asModel&&restored.online)}:initial(lane,voice,tone,asModel&&memory,asModel);
        push(t);
        trackEvent('进入圣诞约会',{模式:asModel?'角色生成':'离线约会',进度:saved?'继续':'新局'});
        if(!asModel||!ready||t.stopped)return;
        const q:WindowQueue=new WindowQueue({char,user,globalApi,attempted:t.attempted,
            reserve:async job=>{
                const a=now();if(!a||!a.online||a.id!==t.id||a.attempted.includes(job)||queue.current!==q)return false;
                if(job===2&&(a.stage!=='door'||a.visits.length))return false;
                if(job===3&&(a.round!==1||!['door','shop','tree','draw'].includes(a.stage)))return false;
                if(job===4&&a.round!==1&&!(a.round===2&&a.stage==='return'))return false;
                if(job===5&&!['solo','together','talk'].includes(a.stage))return false;
                if(job===7&&(a.stage!=='talk'||a.talk?.step!=='reply'||a.talk.ask!==true))return false;
                const ok=patch({attempted:[...a.attempted,job]});
                if(ok&&confirm&&await confirm(t.id,job))return true;
                if(queue.current===q){stop();hint('存档未确认，已停止调用。可以继续玩。')};return false;
            },
            isCurrent:b=>queue.current===q&&!!current.current?.online&&now().id===b.runId&&b.scope===scope&&b.memory===now().memory&&b.version===now().revision&&
                (!b.answerApproved||(now().stage==='talk'&&now().talk?.step==='reply'&&now().talk?.ask===true&&now().talk?.answer===b.answer)),
            onStatus:(j,state)=>{
                if(queue.current!==q||!current.current)return;
                report(old=>({...old,[j]:state}));
                if(state==='failed'){
                    patch({failed:[...now().failed,j]});trackEvent('圣诞约会生成回落');
                    if(q.stopped)stop();
                }
            },
            onResult:(j,res)=>{
                const a=now();
                if(!a||queue.current!==q||a.stage==='done')return;
                if(j===1&&a.stage!=='fog'){
                    const {sample,add,open,erase,miss,...unused}=res;res=unused;
                }
                if(j===6&&a.stage!=='call'||j===5&&!['solo','together','talk','stay'].includes(a.stage))return;
                if(j===7&&(a.stage!=='talk'||a.talk?.step!=='reply'||!a.talk.ask))return;
                if(j===4&&a.round>1&&!(a.round===2&&a.stage==='return'))return;
                if(j===5&&(a.stage==='talk'||a.stage==='stay')){
                    const frozen=[a.talk?.meaning,a.talk?.thought].filter(Boolean).map(id=>'talk.'+id);
                    res=Object.fromEntries(Object.entries(res).filter(([k])=>k.startsWith('idle')||
                        a.stage==='talk'&&k.startsWith('talk.')&&!frozen.includes(k)));
                }
                patch({scripts:{...a.scripts,[j]:res}});
            }
        });
        queue.current=q;
        if(!saved||t.stage==='fog')request(1);
        if(saved){
            if(t.stage==='door'&&t.round===1)request(t.visits.length?3:2);
            if(t.stage==='tree')request(3);
            if(t.offered&&!t.unwrapped)request(4);
            if(t.stage==='solo')request(5);
            if(t.stage==='call')request(6);
        }
    }
    function boundary(choice:'correct'|'drop'){
        const t=now();const proposed=revoke(t,choice==='drop'?t.place:undefined);
        if(t.place&&t.round===2&&!t.revisit){
            proposed.visits=proposed.visits.map(v=>v.place===t.place?{place:v.place,lead:'店门的铃响了一声。',event:'改了演出',prop:'纸袋',choice:'drop',result:'节目换了。'}:v);
        }
        push(proposed);
    }
    function hand(action:'pass'|'beside'){
        const t=now();
        if(t.stage!=='together'||busy)return;
        const next=companion(t.last,action==='pass'?t.scripts[5]?.motif:besideMotif,undefined,currentGlass().safe);
        if(!isSheet(next)){hint('画已经满了。可以先收下这张。');return}
        patch({last:next,together:action});
        chimeSound('stamp');
    }
    const chimeSound=(kind:string)=>{
        music.unlock();
        if(kind==='brush')music.triggerFrostBrush(.6);
        else if(kind==='chime')music.triggerPrayerEcho();
        else music.triggerKeepsakeGlow(kind==='stamp'?2:1);
    };
    const [wait,setWait]=useState(false);
    const arrive=(closed=false)=>{
        const t=now();if(!t||t.stage!=='solo'||busy)return;
        const state=closed?'closed':inspect(t.last,single(t.first,'me')||single(t.first,'partner')?t.first:seed());
        patch({stage:'together',alone:t.last,windowState:state,arrival:arrival(t,state),together:closed?'close':undefined});
        music.triggerCandleHarmony();
    };
    // This moment belongs to the player. Returning always takes an explicit action.
    const leaveScene=(next:Stage)=>{patch({stage:next});music.triggerKeepsakeGlow(0)};
    function coffee(){
        const t=now(),next=backToWindow(t);if(t===next)return;
        push({...next,intro:t.round===1?cafe(t):t.intro});
        if(next.stage==='tree'&&next.visits.length===1)request(3);
    }

    const backHere=()=>{if(!busy){music.triggerPrayerEcho();patch({stage:'solo',action:undefined});request(5)}};
    function pickEnd(k:Ending){
        let t=now();if(busy||t.stage!=='zero')return;
        t=closeNight(t,k);
        if(k==='minute'&&t.together!=='close'&&(!visible(t.last).length||openStamp(t.last,'partner'))){
            const next=companion(t.last,'纸飞机');
            if(isSheet(next))t={...t,last:next};
        }
        push(t);if(k!=='exchange')beginFinal();
    }
    function beginFinal(){
        if(now().online&&!now().stopped)request(6);
        else settle();
    }
    function settle(){
        const t=now();if(!t.ending||t.stage!=='call')return;
        queue.current?.dispose();queue.current=null;report({});
        patch({...ending(t,t.ending),stage:'end',finished:Date.now()});trackEvent('完成圣诞约会');
    }
    async function send(t:Trip){
        if(!onReturn||!t.ending||!t.note||sending.current||t.sent)return;
        sending.current=true;setWait(true);
        try{
            await onReturn({card:makeWindowCard(t.id,who(t),user.name,souvenirs(t).map(v=>placeNames[v.place]),destinations[t.ending]),message:t.note});
            const updated={...t,sent:true};
            if(current.current?.id===t.id)push(updated);
            else write({...book.current,past:book.current.past.map(v=>v.id===t.id?updated:v)});
            read(updated);trackEvent('圣诞约会带回私聊');
        }catch{hint('没能保存消息，可以再试一次。')}finally{sending.current=false;setWait(false)}
    }
    function keep(v:Shell){
        if(now()?.stage==='album'||now()?.stage==='letter')push(finalize(now(),v));
        else overlay(null);
    }
    function albums(t:Trip){
        const last=t.stage==='done'&&t.kept==='last';
        return <WindowAlbum first={last?t.last:t.first} last={t.last} user={user.name} name={who(t)}
            only={t.stage==='done'&&t.kept!=='both'} exchange={t.ending==='exchange'} onKeep={t.stage==='done'?undefined:keep}
            onExport={()=>trackEvent('导出圣诞约会记录')}/>;
    }
    const pull=()=>patch({folded:true});
    const activeJob=run?.round===1?(run.visits.length?3:2):run?.revisit?2:4;
    const controls=(items:React.ReactNode)=><footer className="wn-actions">{items}</footer>;
    const btn=(id:string,label:string,click:()=>void,variant='primary',disabled=false)=>
        <button key={id} className={'wn-btn '+variant} data-act={id} disabled={disabled} onClick={click}>{label}</button>;
    const note=(s?:string)=><div className="wn-note"><Words text={s}/></div>;
    const person=(t:Trip)=>demo?voiceNames[t.voice]:char.name;
    function sheet(t:Trip,key:'first'|'second'|'last'|'mine'|'theirs'|'frost',mode:'fog'|'draw'|'solo'|'together'|'postcard'|'view',replay=false){
        const quiet=t.together==='close'&&t.stage!=='stay';
        const value=t[key];
        const original=t.stage!=='stay'&&(key==='second'||key==='last')?(single(t.first,'me')||single(t.first,'partner')?t.first:seed()):undefined;
        return <Frame inside={mode!=='fog'&&!replay}><WindowPane key={key+t.round+String(replay)} name={person(t)} mode={mode} value={value}
            paused={hidden||!!panel} original={original} replayOnMount={replay}
            motif={(t.round===1?t.scripts[3]:t.round===2?t.scripts[4]:t.scripts[5])?.motif}
            linger={t.stage==='stay'}
            extras={t.stage==='solo'?(t.last.length?
                btn('dry','今天就画到这儿',()=>arrive(true),'link',busy):
                btn('await','等'+name+'回来',()=>arrive(),'link',busy)):
                t.stage==='draw'&&t.round===1&&!single(t.first,'partner')?
                    btn('save-art','直接去拆礼物',()=>giftOrBell(t),'link',busy):
                t.stage==='together'&&!t.together?<>{btn('beside','一起添一笔',()=>hand('beside'),'link',busy)}
                    {btn('pass','让'+name+'画',()=>hand('pass'),'link',busy)}</>:null}
            onBusy={pen} onSound={chimeSound}
            onOpen={how=>{if(now()?.stage==='fog'){const r=now();patch(openingText(r,how));}}}
            onChange={(next:Sheet,action:string)=>{
                const r=now();if(!r||r.id!==t.id||r.stage!==t.stage||quiet||mode==='view')return;
                patch({[key]:next,action,erased:r.stage==='together'?visible(next).some(e=>e.kind==='erase'&&e.source==='live'&&e.targets.length>0):r.erased});
            }}/></Frame>;
    }
    function ringBell(){
        const t=now();
        if(!t||t.round===3)return;
        music.triggerCandleHarmony();
        push(chime({...t,stage:'turn'}));
    }
    function visit(place:Place){
        const t=now();
        if(t.stage!=='street'&&t.stage!=='loot'&&!(t.stage==='return'&&t.round===2))return;
        const a=choose({...t,stage:'street'},place);
        if(a.stage!=='door')return;
        chimeSound('knock');
        if(a.online&&!a.stopped&&a.round===1){
            push(a);request(t.visits.length?3:2);
        }else push({...a,stage:'shop',shopScript:sceneText(a,place)});
    }
    function giftOrBell(t:Trip){
        if(busy||now()?.stage!=='draw')return;
        if(t.round===1||!t.unwrapped)leaveScene('gifts');else ringBell();
    }
    const startPredictions=(t:Trip)=>patch({stage:'prediction',forecastCard:forecast(t),action:undefined});
    const activity=(t:Trip)=>({
        shop:'去百货改标签',portrait:'去拍双人肖像',cinema:'去看雪夜电影',awards:'去拆颁奖信',theatre:'去演木偶戏',
    }[t.place!]);
    function screens(t:Trip):React.ReactNode{
        const p=t.place!;
        const seen=t.visits.find(v=>v.place===p);
        const focus=souvenirs(t).find(v=>v.place===t.revisit?.place)||souvenirs(t)[0];
        const drawn=t.round===1?'first':'second';
        const canReplay=!!(single(t.first,'me')||single(t.first,'partner'));
        switch(t.stage){
        case 'fog':return <>
            <div className="wn-brand"><h1>第六分钟</h1>
                <div>{name}在玻璃那头敲了两下。</div>
                <q className="ng-invite">给我五分钟，带你看看我眼里的你。</q></div>
            {sheet(t,'frost','fog')}
        </>;
        case 'sample':return <>
            {note(t.response)}
            {t.slip&&!t.turnBack?<Registration t={t} user={user.name} name={name} pull={pull}
                ring={()=>chimeSound('stamp')}
                object={()=>{patch({answer:replySlip(t)});chimeSound('chime')}}
                go={()=>{if(now()?.stage==='sample')leaveScene('street')}}/>:
                controls(btn('street','去逛圣诞街 →',()=>leaveScene('street')))}
            {t.answer&&note(t.answer)}
        </>;
        case 'street':return <>
            <h2>{t.round===1?(t.visits.length?'第二站，去哪里？':'第一站，去哪里？'):t.revisit?'顺路再逛一家':'想改写哪一幕？'}</h2>
            {!t.visits.length&&<p className="wn-soft">「每家店里都有一份我偷偷做的东西。挑一个吧。看看我眼里的你，跟你认识的自己像不像。」</p>}
            <Street run={t} onShop={visit}/>
            {canLeave(t)&&btn('cafe','直接回咖啡馆',coffee,'link')}
        </>;
        case 'door':return <>
            <div className="wn-houses"><Night/></div>
            <h2>{placeNames[p]}</h2>
            {note(t.scripts[1]?.['hook.'+p]||teasers[p])}
            {controls(btn('enter',status[activeJob]==='running'||status[activeJob]==='queued'?'不等生成，先玩本地剧情':activity(t),()=>{
                chimeSound('knock');patch({stage:'shop',shopScript:sceneText(now(),p)});
            }))}
        </>;
        case 'shop':{
            const Store=t.round===1?Works:Shops;
            return <Store {...(t.round===1?{privateCut,secondStop:t.visits.length>0}:{})} place={p} name={name} user={user.name} voice={t.voice} humor={t.humor}
            draft={t.draft as Draft} previous={seen} first={souvenirs(t).find(v=>v.place!==p)} script={t.shopScript}
            onBoundary={boundary} onDraft={draft=>patch({draft})} onComplete={v=>{
                const next=receive(now(),v);if(next===now())return;
                push(next);chimeSound('chime');
                if(!available(next).length)coffee();
            }}/>;
        }
        case 'loot':{
            const options=available(t),next=options.includes(preferred(t))?preferred(t):options[0];
            return <><div className="wn-houses"><Night/></div>
                {t.round===1&&next?<><h2>第二站想看什么？</h2>{note(suggest(t,next))}
                    {controls(<>{btn('recommend','第二站 · '+placeNames[next],()=>visit(next))}
                    {btn('cafe','直接回咖啡馆交换礼物',coffee,'sub')}
                    {btn('more','看看其他店',()=>leaveScene('street'),'link')}</>)}</>:
                    <><h2>回去看看那扇窗吧</h2>
                    {note(t.round===2?'「刚才我们连下一句都知道。那我画过的那一笔，你也能画得一模一样吗？」':'「树下的纸袋应该已经到了。我们回去看看？」')}
                    {controls(<>{btn('cafe',t.round===2?'回窗边，试试重放旧画':'回咖啡馆布置圣诞树',coffee)}
                        {next&&btn('more','顺路再逛家新店',()=>leaveScene('street'),'link')}</>)}</>}
            </>;
        }
        case 'tree':return <>
            <h2>回到临窗咖啡馆</h2>
            <Words text={t.intro}/>{t.visits.length===1&&t.scripts[3]?.interlude&&t.intro!==t.scripts[3]?.interlude&&note(t.scripts[3]?.interlude)}
            <Tree decor={t.decor}/>
            <p className="wn-soft">{t.scripts[3]?.tree||'挑件挂饰，再想想要不要送我点什么。'}</p>
            <div className="wn-decor" role="group" aria-label="选挂饰，再点一次取下">{ornaments.map((o,i)=><button key={i} title={o} aria-label={o} aria-pressed={t.decor.includes(i)}
                onClick={()=>{patch({decor:t.decor.includes(i)?t.decor.filter(n=>n!==i):[...t.decor,i]});chimeSound('stamp')}}>
                <svg viewBox="-15 -15 30 30"><Charm i={i}/></svg></button>)}</div>
            <label className="wn-field">给 {name} 放份礼物（可留空）
                <input data-box="gift" maxLength={80} value={t.gift} onChange={e=>patch({gift:e.target.value})} placeholder="写件东西、说句话，或从下面挑一件"/></label>
            <details className="wn-optional"><summary>帮我挑礼物</summary><div className="wn-line">{(demo&&t.voice==='sully'?['电饭煲','一张明天的电影票','一句「等等」']:['一张明天的电影票','一双手套','一句晚安']).map(s=>btn(s,s,()=>patch({gift:s}),'sub'))}</div></details>
            {t.online&&<p className="wn-soft">继续会将礼物和挂饰带入回礼请求，约 950–1650 字。</p>}
            {controls(btn('give',t.gift.trim()?'放到树下，一起画窗 →':'一起去画窗 →',()=>{
                if(now().offered)return;music.triggerCandleHarmony();patch({stage:'draw',gift:t.gift.trim(),offered:true});request(4);
            }))}
        </>;
        case 'draw':return <>
            <h2>{t.round===1?'一起画一张窗画':'试着重放那一笔'}</h2>
            <GlassCaption>{t.round===1?t.scripts[3]?.invitation||'「哈一口气……给飞机擦一条跑道吧？你先来，还是我先？」':
                canReplay?'「窗台上是咱们第一张画。点重放试试，连你停笔时等我的那几秒都在。」':'「那架纸飞机还在。点重放试试，看它怎么飞进来的。」'}</GlassCaption>
            {sheet(t,drawn,'draw')}
            {(t.round!==1||single(t.first,'partner'))&&controls(btn('save-art',t.round===1?'画好了，去拆礼物':!t.unwrapped?'去拆回礼':'听第二次钟声',()=>giftOrBell(t),'primary',busy))}
        </>;
        case 'gifts':return <>
            <h2>{t.unwrapped?t.returnGift:'树下还有一个纸袋'}</h2>
            {t.unwrapped&&<Tree decor={t.decor}/>}
            {t.gift&&!t.unwrapped&&<p className="wn-soft">你放下的礼物　「{t.gift}」</p>}
            {t.unwrapped?<><Words text={t.giftText}/>{note(t.round===1?'街对面的店员碰倒了糖罐。罐子还没落地，钟楼就响了。':'又是那个糖罐。它刚离开桌沿，钟声就追了上来。')}
                {controls(btn('outside',t.round===1?'听窗外的钟声':'听第二次钟声',ringBell))}</>:
                <>{note('纸袋上的蝴蝶结系错了方向，被偷偷解开，又系了一次。')}
                <Parcel name={name} local={running===4} onUnwrap={()=>{
                    if(now()?.stage==='gifts'&&!now().unwrapped){patch(present(now()));chimeSound('stamp')}
                }}/>
                </>}
        </>;
        case 'turn':return <>{sheet(t,drawn,'view')}{controls(btn('bell','听钟声',ringBell))}</>;
        case 'return':return <>
            <div className="ng-return" aria-label="时间又回到了二十三点五十五分"><span>23:59</span><i aria-hidden>↶</i><b>23:55</b></div>
            <ActTicket t={t} name={name}/>
            {controls(t.round===2?btn('revisit',souvenirs(t).length>1?'看第一条消息，猜猜回答':'看新消息，猜猜回答',()=>startPredictions(t)):btn('short','我先回到窗边',backHere))}
        </>;
        case 'prediction':return <PredictionScene key={t.predictions?.length||0} t={t} name={name}
            onEdit={forecastCard=>{if(now()?.stage==='prediction')patch({forecastCard})}}
            onFinish={result=>{
                const curr=now();if(curr.stage!=='prediction'||!curr.forecastCard?.guess)return;
                const predictions=[...(curr.predictions||[]),result];
                const updated={...curr,predictions,forecastCard:undefined};
                if(predictions.length<stops(curr).length){
                    push({...updated,forecastCard:forecast(updated)});chimeSound('stamp');
                }else if(!curr.unwrapped){
                    push({...updated,stage:'gifts'});
                }else{
                    push(chime({...updated,stage:'turn'}));music.triggerCandleHarmony();
                }
            }}/>;
        case 'shortcut':return <>
            {souvenirs(t).map(v=><div key={v.place}><Souvenir visit={v}/><Words text={v.event}/></div>)}
            {controls(btn('short','回到窗边',backHere))}
        </>;
        case 'solo':
        case 'together':
        case 'zero':{
            const solo=t.stage==='solo',zero=t.stage==='zero',closed=t.together==='close';

            const finalMoment=t.preview;
            const intents:Record<Ending,string>={
                again:focus?'再去'+placeNames[focus.place]:'再演一次开窗',
                minute:'再陪我坐一分钟',
                tomorrow:'送你到路口',
                exchange:'交换明信片',
            };
            return <>
                <h2 aria-live="polite">{solo?name+' 去柜台取纸袋了':zero?'临走前，还想和我做什么？':name+' 回来了'}</h2>
                {!zero&&<GlassCaption>{solo?(t.last.length?'「我还得一小会儿。画好了叫我。」':canReplay?'玻璃又起雾了。趁我不在，试试把刚才那幅画放回来。':'还记得我敲窗时那架纸飞机吗？试试把它放回来。'):
                    (t.together&&t.together!=='close'||t.erased)?follow(t):t.arrival}</GlassCaption>}
                {sheet(t,'last',solo?'solo':zero||closed?'view':'together')}
                {zero?<div className="wn-last">
                    <p aria-live="polite">{goodbye(t)}</p>
                    <div className="wn-forks" role="group" aria-label="最后一个选择">
                        {(Object.keys(destinations) as Ending[]).map(k=><button key={k} className="wn-btn sub" aria-pressed={finalMoment===k} data-act={k}
                            onClick={()=>{if(now().stage==='zero'){patch({preview:k});chimeSound('stamp')}}}><FinalTicket marked={finalMoment===k} kind={k}>{intents[k]}</FinalTicket></button>)}
                    </div>
                    {finalMoment&&btn('confirm-end',finalMoment==='exchange'?'确定，去画最后的明信片':'确定，进入尾声',()=>pickEnd(finalMoment),'primary',busy)}
                    {t.talk&&btn('stay-back','还不想走，回窗边',()=>patch({stage:'stay',preview:undefined}),'link')}
                </div>:solo?(t.last.length>0&&controls(btn('await','叫'+name+'回来',()=>arrive(),'primary',busy))):controls(
                    btn('midnight',t.last.length?'坐下来，聊聊刚才的画':'挪把椅子，坐下来聊聊',()=>{
                        if(now().stage!=='together'||busy)return;
                        music.triggerCandleHarmony();patch({stage:'talk',talk:{step:'window'},together:t.together||'keep'});
                    },'primary',busy))}
            </>;
        }
        case 'talk':return <Conversation t={t} name={name} user={user.name} privateCut={privateCut}
            canAsk={t.online&&!t.stopped&&!!queue.current&&!t.attempted.includes(7)}
            waiting={status[7]==='running'||status[7]==='queued'}
            onChange={talk=>patch({talk})}
            onAnswer={(talk,answer,ask)=>{
                if(now()?.stage!=='talk'||now()?.talk?.step==='reply')return;
                patch({talk});
                if(ask)request(7,answer);
            }}
            replay={()=> <Frame inside><WindowPane mode="view" name={name}
                value={t.alone?.length?t.alone:t.first.length?t.first:seed()} paused={hidden||!!panel} replayOnMount/></Frame>}
            onStay={()=>{cross(true);patch({stage:'stay'});music.triggerCandleHarmony()}}/>;
        case 'stay':return <QuietWindow t={t} strike={crossed} paused={hidden||!!panel||busy}
            more={()=>overlay('bag')} leave={()=>{if(!busy){cross(false);patch({stage:'zero',preview:undefined})}}}>
            {sheet(t,'last','draw')}
        </QuietWindow>;
        case 'exchange':return <><h2>各画一张，先别偷看</h2><GlassCaption>「画什么都行。我数到三，咱们一起翻。」</GlassCaption>
            {sheet(t,'mine','postcard')}{controls(btn('seal','我好了，一起翻面',()=>{
                patch({stage:'reveal',theirs:companion(blank(),exchangeMotif(t),undefined,currentGlass().safe)});
            },'primary',busy))}</>;
        case 'reveal':return <>
            <ExchangeCards mine={t.mine} theirs={t.theirs} name={name} user={user.name}/>
            {note('两张画同时翻了过来。桌子两边都伸出一个信封。「好，归你了。」')}
            {controls(btn('finish-exchange','交换明信片，读尾声',()=>{if(now().stage==='reveal'){patch({stage:'call'});beginFinal()}}))}</>;
        case 'call':return <><h2>{destinations[t.ending!][1]}</h2>
            {t.ending==='again'&&focus?<Souvenir visit={focus}/>:sheet(t,'last','view')}
            {controls(btn('final',running?'不等生成，读本地尾声':'读尾声',settle))}</>;
        case 'end':return <Greeting name={name} title={'尾声 · '+destinations[t.ending!][1]} text={t.final||''}>
            {controls(btn('roll','圣诞快乐，'+name,()=>{
                if(now()?.stage!=='end')return;
                music.unlock();
                patch({stage:'blessing',blessing:finaleLines(t,name,user.name,privateCut)});
            }))}</Greeting>;
        case 'letter':
        case 'album':return <>
            <h2>把今晚的画带回去</h2>
            {note(name+'「'+t.note+'」')}
            <details className="wn-optional" open={t.stage==='letter'||undefined}><summary>在背面留句话（选填）</summary>
                <label className="wn-field">只留在这次约会里，不发到私聊
                    <textarea value={t.line} maxLength={260} rows={3} data-box="last" placeholder="想留给今晚的话…" onChange={e=>patch({line:e.target.value})}/>
                </label>
            </details>
            {t.ending==='exchange'&&<details><summary>这次交换的两张</summary>{pairGallery(t)}</details>}
            {albums(t)}
        </>;
        case 'done':return <>
            <h2>《{destinations[t.ending!][1]}》 · 完</h2>
            <p className="wn-soft">{error?'这次记录只在当前页面可用':t.kept==='none'?'这次只留下了故事。':'已存入 '+name+' 的圣诞记录。'}</p>
            {t.line&&<Words text={t.line}/>}
            {controls(<>{btn('home',demo?'回到首页':'回到特别时光',()=>leave(!demo))}
                {btn('read','回看这次约会',()=>{read(t);overlay('archive')},'link')}{mail(t)}</>)}</>;
        default:return null;
        }
    }
    const pairGallery=(t:Trip)=><WindowAlbum first={t.mine} last={t.theirs} name={who(t)} user={user.name}/>;
    const mail=(t:Trip)=>!demo&&onReturn&&t.note?btn('mail',t.sent?'已带回私聊':'只把同伴附言和活动卡带回私聊',()=>void send(t),'sub',!!t.sent||wait):null;
    const progress=book.current.active;
    const history=book.current.past;
    const budget=(t:Trip)=><span>常规 {t.attempted.filter(j=>j!==7).length} / 6　单独回复 {t.attempted.includes(7)?1:0} / 1</span>;
    const recall=(t:Trip)=><>
        {t.predictions?.map((v,i)=><details key={'seal'+i} className="ng-recap"><summary>第 {i+1} 封回信</summary>
            <Words text={'你猜　'+v.guess}/><Words text={v.answer}/><Words text={v.retort}/></details>)}
        {t.slip&&!t.turnBack&&<details><summary>窗前的小票</summary><Words text={t.slip}/><Words text={t.answer}/></details>}
        {[...t.visits,t.revisit,t.extra].map((v,i)=>v&&v.choice!=='drop'&&!t.blocked.includes(v.place)?<details key={i}>
            <summary>{placeNames[v.place]}　·　{v.rewrite?({early:'抢先',swap:'换道具',same:'照旧'})[v.rewrite]:v.prop}</summary>
            <Souvenir visit={v}/><Words text={[v.lead,v.event,v.result].join('\n')}/></details>:null)}
        {t.unwrapped&&t.giftText&&<details><summary>{t.returnGift}</summary><Words text={t.giftText}/></details>}
    </>;
    const actors=()=>demo&&<div className="wn-actors">{voiceList.map(v=>btn('cast-'+v,
        voiceNames[v]+'　'+({sully:'多嘴的猫',grand:'郑重其事',quiet:'话少手快',friend:'拿道具开玩笑'})[v],
        ()=>cast(v),actor===v?'primary':'sub'))}</div>;
    const preferences=<><small>玩笑偏好</small><div className="wn-line">
        {(Object.keys(toneNames) as Humor[]).map(k=>btn(k,toneNames[k],()=>tune(k),tone===k?'primary':'link'))}</div></>;
    const consent=<p className="wn-soft">按进度使用对话模型，常规最多 6 次，费用以服务商为准。提交语气特征、已选路线和固定选项、礼物与改词。自写的猜测、回嘴和窗画不上传。第四幕自填的回答只在你另行同意后发送，并增加 1 次调用。停止后使用本地剧情。</p>;
    const fresh=(online:boolean)=>start(online);
    const entry=<>
        <div className="wn-houses"><Night/></div><small className="wn-kicker">SULLY CINEMA　/　圣诞特别时光</small>
        <h1>第六分钟</h1>
        {progress&&<section className="wn-invite">
            <p>{who(progress)}　·　{clock(progress)}　{chapterName(progress)}</p>
            <p className="ng-resume">上次停在{actName(progress)}{progress.reading&&progress.stage==='shop'?'，读到 '+Math.round(progress.reading.fraction*100)+'%':''}。{instruction(progress)}。</p>
            {progress.online&&!progress.stopped&&ready&&<>{consent}{budget(progress)}
                {btn('resume-billed','同意继续调用模型，回到窗边',()=>start(true,progress))}</>}
            {btn('resume','回到'+actName(progress)+' · 离线继续',()=>start(false,progress),'sub')}
        </section>}
        <details open={!progress} className="wn-invite">
            <summary>{progress?'重新开场 · 会替换未完进度':'与 '+name+' 同行'}</summary>
            <p className="wn-soft">还有五分钟到圣诞节。和 {name} 去逛一两家店，看看对方把你写成了什么样子。</p>
            {actors()}{preferences}
            {btn('local','推开窗 · 离线游玩',()=>fresh(false))}
            {ready&&<>{consent}
                <label><input type="checkbox" checked={memory} onChange={e=>allow(e.target.checked)}/> 允许使用可用的共同回忆，默认仅限本次约会</label>
                {btn('bill','同意常规调用并开始 · 最多 6 次',()=>fresh(true),'sub')}</>}
            <p className="wn-soft">{demo?'虚构同行者 · 本机存档 · 无 API 调用':ready?'离线游玩使用本地剧本，不读取回忆。':'暂未配置对话模型，使用本地剧本。'}</p>
        </details>
        {history.length>0&&<><h3>窗边旧照</h3>{history.map(t=>btn(t.id,who(t)+'　·　'+destinations[t.ending!][1],()=>{read(t);overlay('archive')},'sub'))}</>}
        {onPrior&&btn('prior','旧版约会与回看',onPrior,'sub')}
        {(history.length>0||progress)&&btn('remove','删除这位玩家的新版记录',()=>overlay('delete'),'link')}
        {!demo&&btn('exit','回到特别时光',()=>leave(true),'link')}
    </>;
    const dismiss=()=>{overlay(null);read(undefined)};
    function popup(){
        if(panel==='archive'&&show)return <>
            <h2>{destinations[show.ending!][1]}</h2><small>{who(show)}　·　{clock(show)}</small>
            {btn('replay-film','重映窗边祝福',()=>replayFilm(show),'sub')}
            {recall(show)}
            {show.kept!=='none'&&albums(show)}
            {show.kept==='both'&&show.second.length>0&&<details><summary>第二轮窗画</summary>{sheet(show,'second','view')}</details>}
            {show.ending==='exchange'&&show.kept!=='none'&&<details><summary>交换的两张画</summary>{pairGallery(show)}</details>}
            <Words text={show.final}/>{note(show.note)}<Words text={show.line}/>{mail(show)}</>;
        if(panel==='delete')return <>
            <h2>删除新版约会记录？</h2><p>会清除当前身份在这里的进度和回看，无法撤销。旧活动、已下载的图片与已发至私聊的内容保留。</p>
            {btn('confirm-delete','确认删除',()=>{leave();write({version:1,past:[]});cast(demo?'sully':defaultVoice(char));tune('gentle');allow(false);trackEvent('删除圣诞约会记录')},'sub')}</>;
        if(panel==='swap')return <><h2>今天谁来？</h2>{actors()}{preferences}
            {btn('change','和 '+voiceNames[actor]+' 重新开窗',()=>start(false))}</>;
        if(!run)return null;
        if(panel==='bag')return <><h2>今晚的纸袋</h2><Passport compact round={3}/>{recall(run)}</>;
        if(panel==='cost')return <><h2>本局生成进度</h2>{budget(run)}{consent}
            {jobs.map(j=><p key={j}>{work[j]}　·　{sizeOf(j,run)} 字<br/>
                {status[j]?({running:'正在写',queued:'等待上一段',done:'已返回',failed:'本地接续',skipped:'已略过'})[status[j]!]: (run.attempted.includes(j)?'已计次':'未请求')}</p>)}
            {run.online&&btn('stop-all','停止后续生成',()=>{stop();dismiss()})}</>;
        if(panel==='account')return <><h2>撤回本次回忆授权？</h2>
            <p>停止生成，并移除这次约会的进度和缓存。已单独收藏的其他场次保留。</p>
            {btn('withdraw','撤回并结束本局',()=>{leave();allow(false);write({...book.current,active:undefined})},'sub')}</>;
        return <><small>平安夜　/　{clock(run)}</small><h2>{name}　·　{actName(run)}</h2>
            <Route t={run}/>
            <p className="wn-soft">钟只跟着你的选择走。慢慢看，不会错过剧情。</p>
            <Passport compact round={run.stage==='sample'||run.stage==='fog'?0:run.round}/>
            {recall(run)}
            {demo&&run.stage==='fog'&&btn('voices','更换同行者',()=>overlay('swap'),'sub')}
            {run.memory&&run.stage!=='done'&&btn('unshare','撤回本局的共同回忆授权',()=>overlay('account'),'sub')}
            {!demo&&btn('exit','退出特别时光',()=>leave(true),'link')}</>;
    }
    function replayFilm(t:Trip){
        music.unlock();
        overlay(null);
        screen({...t,stage:'blessing',blessing:t.blessing||finaleLines(t,who(t),user.name,privateCut)});
    }
    const movie=screening||run;
    if(movie&&(movie.stage==='blessing'||movie.stage==='credits')){
        const end=()=>{
            if(music.musicPlaying)music.toggleMusic();
            if(screening){screen(undefined);if(show)overlay('archive')}
            else if(now()?.stage==='credits')patch({stage:'album'});
        };
        const roll=()=>{
            if(screening)screen({...screening,stage:'credits'});
            else if(now()?.stage==='blessing')patch({stage:'credits'});
        };
        return createPortal(<div className="wn-root" data-stage={movie.stage} data-paused={hidden} lang="zh-CN"
            onPointerDownCapture={music.unlock} onKeyDownCapture={music.unlock}>
            {movie.stage==='blessing'?<ClosingShot t={movie} name={who(movie)} lines={movie.blessing||finaleLines(movie,who(movie),user.name,privateCut)}
                paused={hidden} muted={music.muted} mute={music.toggleMute} next={roll}/>:
                <Titles t={movie} name={who(movie)} user={user.name} muted={music.muted} mute={music.toggleMute} replay={!!screening} skip={end}/>}
        </div>,document.body);
    }
    const immersive=stage==='fog'||stage==='draw'||stage==='solo'||stage==='together'||stage==='exchange'||stage==='stay';
    return createPortal(<div className="wn-root" data-empty-glass={run?.stage==='solo'&&!run.last.length||run?.stage==='draw'&&!single(run.first,'partner')} data-immersive={immersive} data-hands={busy} data-stage={stage||'entry'} data-round={run?.round} data-paused={!!panel||hidden} lang="zh-CN"
        onPointerDownCapture={music.unlock} onKeyDownCapture={music.unlock} onKeyDown={e=>{if(!e.nativeEvent.isComposing&&e.key==='Escape'&&!e.defaultPrevented&&!panel&&run)overlay('pause')}}>
        <div className="wn-room">
            {run&&<header className="wn-nav">
                <button type="button" data-act="pause" onClick={()=>overlay('pause')} aria-label="行程、回看和退出">☰　行程</button>
                <time className="mn-clock" key={run.stage} data-shift={crossed&&run.stage==='stay'}>
                    {crossed&&run.stage==='stay'&&<i aria-hidden>23:59</i>}<span>{clock(run)}</span>
                </time>
                <button type="button" aria-pressed={!music.muted} onClick={music.toggleMute}>{music.muted?'开启声音':'♪　静音'}</button>
            </header>}
            {run&&run.stage!=='done'&&<Guide t={run} open={()=>overlay('pause')}/>}
            {run?.online&&!run.stopped&&!run.finished&&<div className="wn-cost" aria-live="polite">
                <button onClick={()=>overlay('cost')}>{running?'正在生成 '+work[running]+' · 约 '+sizeOf(running,run)+' 字':'按进度调用模型 · 费用未知'}<br/>{budget(run)}</button>
                <button data-act="stop" onClick={()=>stop()}>停止生成</button></div>}
            {(error||msg)&&<div className="wn-flash" role="status">{error?'未能保存进度，请检查存储空间。':msg}</div>}
            <div className="wn-scroll" ref={scroll}><div className="wn-main">{run?screens(run):entry}</div></div>
        </div>
        {panel&&<dialog className="wn-popup" ref={pop} aria-label="约会菜单" onCancel={dismiss}>
            <div className="wn-main">{panel==='pause'&&run?<div className="ng-resume-row">
                {btn('back','继续 · '+actName(run),dismiss,'primary')}
                {btn('leave',run.stage==='done'?'回首页':'保存回首页',()=>leave(),'sub')}
            </div>:btn('back',panel==='bag'?'回窗边':'返回',dismiss,'primary')}{popup()}</div>
        </dialog>}
    </div>,document.body);
}
