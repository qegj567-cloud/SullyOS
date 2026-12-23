import React,{useEffect,useRef,useState} from 'react';
import type {SpecialMomentRecord} from '../../../../types';
import {trackEvent} from '../../../../utils/analytics';
import {makeWindowCard} from '../../../../utils/christmasChatCard';
import {NightWriter,readyForNight,type WriterInput} from '../../../../utils/christmas2026/fifthWriter';
import {isApiRequestCaptureArmed} from '../../../../utils/apiCallLog';
import {issueText,type FifthIssue} from '../../../../utils/christmas2026/fifthIssue';
import {canVisit,finishNight,openMarketNight,nextStop,readAlbum,readSavedNight,resumeNightRoute,type Album,type Night} from '../../../../utils/christmas2026/fifthBook';
import {useChristmasSoundscape} from '../ChristmasSoundscape';
import {fifthStageToBGMGroup,useFifthBGM} from './fifthBGM';
import {printLetter} from './keepsakes';
import {places,placeNames,type Place} from './catalog';
import {Shops} from './Shops';
import {scheduleFor} from '../../../../utils/christmas2026/fifthScript';
import {Company,Banter,AsideLine,Portrait} from './CompanyScene';
import {FifthPresence} from './FifthPresence';
import {useLocalBackHandler} from '../../../../hooks/useLocalBackHandler';
import {dateCast} from '../../../../utils/christmas2026/fifthFaces';
import {Market,Pause,Garland,LightNotice,type SouvenirLight} from './MarketCompany';
import {Finale,WindowPrint,type Phase} from './Finale';
import {Plane,Village,House,Trim} from './Town';
import {Postcard} from './Postcard';
import './fifth.css';

type Props=WriterInput & {
    lane:string; record?:SpecialMomentRecord; preview?:()=>Night; replayId?:string;
    onSave:(book:Album)=>void|Promise<void>;
    onReturn?:(data:{card:ReturnType<typeof makeWindowCard>;message:string})=>Promise<void>;
    onClose:()=>void; onPrior?:()=>void;
};
const hours:Record<string,string>={ticket:'23:55',album:'00:00'};
function savedTime(value?:number){
    if(!value || !Number.isFinite(value))return '';
    const date=new Date(value);
    return Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):'';
}
const phases:Phase[]=['draw','count','black','return','fireworks'];
type Panel='menu'|'new'|'replace'|'revoke'|'delete'|'saved'|'retry'|'capture'|null;

export function FifthSession(props:Props) {
    const {preview,char,user,lane,record,onSave,onPrior,onClose,onReturn,globalApi}=props;
    const {foreground,report:reportTrip,leave,retryRef}=React.useContext(FifthPresence);
    const wasAway=useRef(false);
    const demo=!!preview;
    const name=char.name||'TA',me=user.name||'我';
    const inChat=props.replayId!==undefined;
    const fromChat=React.useMemo(()=>inChat?readSavedNight(record,lane,props.replayId!):undefined,[record,lane,props.replayId,inChat]);
    const [album,view]=useState<Album>(()=>inChat?{version:1,past:[]}:readAlbum(record,lane));
    const book=useRef(album);
    const written=useRef<Promise<boolean>>();
    const [playing,play]=useState(false);
    const [opened,open]=useState<Night>();
    const page=inChat?fromChat:opened;
    const [fromHistory,rememberHistory]=useState(false);
    const [replay,screen]=useState<Phase>();
    const [reread,unfold]=useState(false);
    const [panel,popup]=useState<Panel>(null);
    const [retrySlot,selectRetry]=useState(0);
    const [selected,pick]=useState<Place>();
    const [glow,illuminate]=useState<SouvenirLight>();
    const [last,passed]=useState<Place>();
    const [resting,rest]=useState(false);
    const [ticket,showTicket]=useState(false);
    const [interrupted,interrupt]=useState<'storage'|'memory'|'missing'>();
    const [gift,wrap]=useState('');
    const [pending,report]=useState('');
    const [notice,notify]=useState('');
    const [sending,wait]=useState(false);
    const [enteredMarket,setEnteredMarket]=useState(false);
    const mailing=useRef(false);
    const writer=useRef<NightWriter>();
    const scroller=useRef<HTMLDivElement>(null);
    const t=page || (playing?album.active:undefined);
    const pair=React.useMemo(()=>({...dateCast(char,demo),faces:t?.faces}),[char,demo,t?.faces]);
    useEffect(()=>{
        if(!glow)return;
        const done=window.setTimeout(()=>illuminate(undefined),glow.all?3100:2180);
        return ()=>window.clearTimeout(done);
    },[glow]);
    const ready=!inChat && !demo && readyForNight(char,globalApi);
    const online=!page && t?.online && !t.stopped;
    const phase=t && (replay || (phases.includes(t.stage as Phase)?t.stage as Phase:undefined));
    const shop=selected && t?.shops[selected];
    const letter=t?.parcel;
    const inMarketPlay=!page && !!t && (enteredMarket || t.visited.length>0 || (!!selected && !!shop));
    useEffect(()=>{
        if(!page && t?.stage==='street' && (t.visited.length>0 || (!!selected && !!shop))){
            setEnteredMarket(true);
        }
    },[page,t?.stage,t?.visited.length,selected,shop]);
    // 禁用旧版合成冬夜声景与《平安夜》，仅沿用静音状态与轻触音效；配乐改由 fifthBGM 播放。
    const music=useChristmasSoundscape(false);
    const bgmGroup=fifthStageToBGMGroup({
        active:foreground&&!!t,
        stage:t?.stage,
        phase,
        inMarketPlay,
        inReplayMarket:!!page && (!!shop || resting),
    });
    const bgm=useFifthBGM(bgmGroup,!!music.muted,{
        gaming:foreground&&!!t&&(t.stage==='street'||t.stage==='ticket'||t.stage==='album'),
        fireworks:foreground&&!!t&&(phase!==undefined||t.stage==='cafe'||t.stage==='unwrap'||t.stage==='letter'),
    });
    const scene=phase || (resting?'idle':ticket?'ticket':reread?'letter':selected || t?.stage || 'home');
    // Switching apps preserves this component and the exact writer that owns the reservation.
    // A real unmount (dismiss, role removal, space change or lock) still tears it down.
    React.useLayoutEffect(()=>()=>{writer.current?.stop(); reportTrip?.('idle');},[reportTrip]);
    const loading=!!t&&!!online&&!!pending&&!page;
    const missing=(slot:number)=>!!online&&!!writer.current?.missing(slot);
    const needsPlan=t?.memory&&!t.plan&&missing(1);
    const failures=needsPlan?[1]:t?.attempted.filter(missing)??[];
    const canRetry=!!t&&!page&&(failures.length>0||!!interrupted);
    // 不把角色或失败内容传出当前会话。顶栏只打开最新的确认界面。
    React.useLayoutEffect(()=>{
        if(!retryRef||!canRetry)return;
        const show=()=>interrupted?popup('saved'):askRetry(failures.length===1?failures[0]:0);
        retryRef.current=show;
        return ()=>{if(retryRef.current===show)retryRef.current=undefined;};
    });
    React.useLayoutEffect(()=>{
        if(!reportTrip)return;
        const away=!foreground&&!!t&&!page;
        if(away!==wasAway.current){
            if(away)trackEvent('暂离圣诞约会');
            else if(foreground)trackEvent('返回圣诞约会');
            wasAway.current=away;
        }
        reportTrip(canRetry?'failed':loading?'loading':away?(t?.stopped?'interrupted':'ready'):'idle');
    },[foreground,reportTrip,loading,canRetry,t?.stopped,!!t,!!page]);
    useLocalBackHandler(()=>{
        if(panel){popup(null);return true;}
        if(page||inChat){leavePage();return true;}
        if((!loading&&!canRetry)||!leave)return false;
        leave();return true;
    },inChat?80:30,foreground&&(inChat||!!page||!!panel||loading||canRetry));
    useEffect(()=>{
        if(!notice)return;
        const handle=window.setTimeout(()=>notify(''),3800);
        return ()=>window.clearTimeout(handle);
    },[notice]);
    useEffect(()=>{if(scroller.current)scroller.current.scrollTop=0;notify('');},[scene,!!shop]);
    function persist(b:Album){
        if(inChat)return;
        book.current=b;
        view(b);
        written.current=Promise.resolve(onSave(b)).then(()=>true,()=>false);
    }
    function patch(changes:Partial<Night>){
        const current=book.current.active;
        if(current)persist({...book.current,active:{...current,...changes}});
    }
    function cut(){writer.current?.stop();writer.current=undefined;report('');}
    function home(){
        if(inChat){onClose();return;}
        cut();illuminate(undefined);play(false);rest(false);showTicket(false);passed(undefined);open(undefined);pick(undefined);unfold(false);screen(undefined);popup(null);interrupt(undefined);
        setEnteredMarket(false);
        rememberHistory(false);
    }
    function leavePage(){
        if(replay)screen(undefined);
        else if(selected)pick(undefined);
        else if(reread)unfold(false);
        else if(ticket)showTicket(false);
        else if(resting)rest(false);
        else if(inChat)onClose();
        else {home();if(fromHistory)popup('menu');}
    }
    function stop(){
        cut();patch({stopped:true});popup(null);
        trackEvent('停止圣诞约会生成');
        notify('生成已停止，已写好的内容会保留。可回首页继续。');
    }
    function start(saved?:Night){
        if(!preview && (!ready || saved && (!saved.modelOnly||!saved.online)))return;
        if(!preview&&isApiRequestCaptureArmed()&&(!saved||!saved.midnight)){popup('capture');return;}
        cut();
        interrupt(undefined);
        const next=saved?{...resumeNightRoute(saved),stopped:false}:preview?.()||openMarketNight(lane);
        setEnteredMarket(next.visited.length>0);
        music.unlock();music.triggerKeepsakeGlow(0);
        wrap(next.gift);popup(null);
        persist({...book.current,active:next});play(true);
        if(preview)return;
        trackEvent('进入圣诞约会',{模式:'角色生成',进度:saved?'继续':'新局'});
        if(['ticket','street','cafe','unwrap','letter','draw'].includes(next.stage)){
            writer.current=new NightWriter({...props,lookup:!saved&&next.memory&&char.memoryPalaceEnabled===true,
                // 每次预约同步更新 written。先等这一次写入完成，再回读核对，仍受调度器的总时限约束。
                confirm:async(...args)=>await written.current===true&&props.confirm(...args),
            },{
                current:()=>book.current.active,update:patch,report,
                retryStarted:()=>trackEvent('重试圣诞约会生成'),
                failed:(slot,reason)=>{
                    trackEvent('圣诞约会生成失败');
                    if(!slot)interrupt(slot===0?'missing':reason??'storage');
                    if(!reportTrip)notify(slot?scheduleFor(next).purposes[slot]+'没有写完。可以在双人票里查看原因。':reason?issueText({code:reason}):'这场的候选回忆已经不可用。');
                },
            });
            writer.current.enter();
        }
    }
    function enter(p:Place){
        const active=book.current.active;
        if(!page && (active?.stage!=='street'||!canVisit(active.visited,p)))return;
        bgm.prime('gaming');
        illuminate(undefined);
        music.triggerKeepsakeGlow(places.indexOf(p));
        if(!page&&!book.current.active?.shops[p])writer.current?.enter();
        if(!page&&book.current.active?.shops[p])setEnteredMarket(true);
        pick(p);
    }
    function collect(p:Place,souvenir:string){
        if(!page){
            const active=book.current.active;
            if(active?.stage!=='street'||selected!==p||!active.shops[p]||!canVisit(active.visited,p))return;
            const fresh=!active.visited.includes(p);
            const visited=fresh?[...active.visited,p]:active.visited;
            patch({visited,items:{...active.items,[p]:souvenir.slice(0,240)}});
            const all=fresh&&nextStop(visited)==='cafe';
            illuminate({place:p,fresh,all});
            if(all)music.triggerPrayerEcho();
            else music.triggerKeepsakeGlow(places.indexOf(p));
        }
        leaveShop(p);
    }
    function leaveShop(p:Place){
        if(!page)passed(p);
        pick(undefined);
    }
    function wander(){
        if(!t || page)return;
        bgm.prime('gaming');
        showTicket(false);rest(false);
        if(t.stage!=='street'){
            patch({stage:'street',exchanged:t.exchanged||['unwrap','letter','draw'].includes(t.stage)});
            writer.current?.enter();
        }
    }
    function cafe(){
        if(page||t?.stage!=='street'||!canVisit(t.visited,'cafe'))return;
        illuminate(undefined);
        patch({stage:t.exchanged?'unwrap':'cafe'});
        writer.current?.enter();
        music.triggerCandleHarmony();
    }
    function give(){
        if(page||t?.stage!=='cafe'||!canVisit(t.visited,'cafe'))return;
        patch({stage:'unwrap',exchanged:true,gift:gift.trim()});
        writer.current?.enter();music.triggerPrayerEcho();
    }
    function read(){
        if(page||t?.stage!=='unwrap'||!t.parcel||!canVisit(t.visited,'cafe'))return;
        patch({stage:'letter'});
        music.triggerKeepsakeGlow(1);
    }
    function advance(p:Phase){
        if(p==='count'||p==='black')bgm.prime('fireworks');
        if(page){screen(p);return;}
        if(!t)return;
        if(p==='count'){
            if(!t.midnight)return;
            cut();
            patch({stage:p});
        }else patch({stage:p});
    }
    function finish(){
        if(page){screen(undefined);return;}
        const curr=book.current;
        if(!curr.active)return;
        const next=finishNight(curr,curr.active);
        persist(next);open(next.past[0]);play(false);cut();
        trackEvent('完成圣诞约会');
    }
    async function mail(n:Night) {
        if(inChat || !onReturn || mailing.current || n.sent)return;
        mailing.current=true;
        wait(true);
        try{
            await onReturn({card:makeWindowCard(n.id,name,me,n.visited.map(p=>placeNames[p]),['一起看烟花','第五分钟']),message:n.midnight!.wish});
            persist({...book.current,past:book.current.past.map(x=>x.id===n.id?{...x,sent:true}:x)});
            open({...n,sent:true});
            trackEvent('圣诞约会带回私聊');
        }catch{notify('带回私聊失败，请重试。');}finally{mailing.current=false;wait(false);}
    }
    async function download(){
        if(!letter)return;
        try{
            const result=await printLetter(letter.letter);
            if(result==='cancelled')return;
            trackEvent('导出圣诞约会记录');
            notify(result==='shared'?'信已分享':'已保存圣诞信。');
        }catch{notify('信纸导出失败，请重试。');}
    }
    const btn=(id:string,title:string,action:()=>void,style='solid')=><button type="button" data-act={id} className={'fv-btn fv-'+style} onClick={action}>{title}</button>;
    const current=album.active;
    const schedule=scheduleFor(panel==='saved'?current:t);
    const {purposes}=schedule;
    function askRetry(slot:number){
        selectRetry(slot);
        popup('retry');
    }
    function retry(){
        if(isApiRequestCaptureArmed()){popup('capture');return;}
        popup(null);
        if(!writer.current?.retry(retrySlot))notify('这一步已经在处理了。');
    }
    function cause(slot:number):FifthIssue{
        return t?.issues?.[slot]??{code:'interrupted'};
    }
    function diagnostic(issue:FifthIssue,step:string){
        const summary='第五分钟 · '+step+' ['+issue.code+'] '+issueText(issue);
        async function copy(){
            try{await navigator.clipboard.writeText(summary);notify('已复制错误信息，不含角色或对话内容。');}
            catch{notify('无法自动复制，请长按选中错误信息。');}
        }
        return <div className="fv-diagnostic">
            <p style={{userSelect:'text',WebkitUserSelect:'text'}}>{issueText(issue)} <small>[{issue.code}]</small></p>
            {btn('copy-issue','复制错误信息',copy,'link')}
        </div>;
    }
    const interruption=interrupted&&interrupted!=='missing'?diagnostic({code:interrupted},'生成准备'):null;
    const retryList=failures.map(slot=><React.Fragment key={slot}>
        {btn('retry-'+slot,'重试 · '+purposes[slot],()=>askRetry(slot),'light')}
        <small>{issueText(cause(slot))}</small>
    </React.Fragment>);
    function waitFor(n:Night,slot:number){
        if(n.stopped)return interrupted?<>{btn('details','查看中断原因',()=>popup('saved'),'light')}</>:<>{btn('resume-home','回首页继续',home,'light')}</>;
        const blocked=needsPlan?1:slot;
        if(missing(blocked))return <><p role="status">{issueText(cause(blocked))}</p>{btn('retry-'+blocked,'重试 · '+purposes[blocked],()=>askRetry(blocked),'light')}</>;
        return <p role="status">{pending?'正在生成'+pending+'…':'等待模型生成…'}</p>;
    }
    const setup=<p>请先在设置中配置对话 API，或给这个角色指定对话 API。</p>;
    const cost=<small className="fv-cost">约 4 次模型调用 · 沿用角色资料、记忆和近期私聊{char.memoryPalaceEnabled&&<span>记忆宫殿检索可能另计费</span>}</small>;
    const cover=<div className="fv-cover">
        <Trim/>
        <div className="fv-emblem">SULLY　·　CHRISTMAS EVE</div>
        <h1>第五分钟</h1>
        <div className="fv-year">THE FIFTH MINUTE　·　2026</div>
        <Plane/>
        <div className="fv-cover-actions">
            <p>{current?'你的双人票还在。':'平安夜 · 怪奇圣诞夜市'}</p>
            <small>{me+'　×　'+name+(demo?'　/　设计预览':'')}</small>
            {!current&&!demo&&cost}
            {current?btn('resume','继续逛夜市',()=>demo?start(current):popup('saved')):
                btn('start','拆开邀请函',()=>demo||ready?start():popup('new'))}
            <div className="fv-links">
                {current&&btn('new','重新开始',()=>popup('replace'),'link')}
                {current?.memory&&btn('unshare',current.sharedContext?'清除本场进度':'撤回回忆授权',()=>popup('revoke'),'link')}
                {!!album.past.length&&btn('history','往日来信 · '+album.past.length,()=>popup('menu'),'link')}
                {onPrior&&btn('previous','旧版约会',onPrior,'link')}
                {!demo&&btn('back','回特别时光',onClose,'link')}
            </div>
        </div>
    </div>;

    function modal(){
        if(!panel)return null;
        let body:React.ReactNode;
        if(panel==='capture')body=<><h2>暂未发送请求</h2>{diagnostic({code:'capture'},'请求前检查')}</>;
        else if(panel==='retry'&&t?.stopped)body=<><h2>生成已停止</h2>{interruption}<p>回首页后可确认继续，再重试未完成的部分。</p>{btn('home','保存并回到首页',home)}</>;
        else if(panel==='retry'&&!retrySlot)body=<><h2>选择要重试的部分</h2>{retryList}</>;
        else if(panel==='retry')body=<><h2>{purposes[retrySlot]}</h2>
            {diagnostic(cause(retrySlot),purposes[retrySlot])}
            <p>只补没写完的部分，额外调用 1 次模型。{retrySlot===1&&needsPlan?'选材成功后会继续本局尚未开始的生成。':''}</p>
            {btn('confirm-retry','确认重试一次',retry)}</>;
        else if(panel==='saved'&&current)body=<><h2>回到怪奇圣诞夜市</h2>
            {interrupted==='missing'?<><p>这场的候选回忆已经不可用，请重新开始。</p>
                {btn('new-online','重新开始',()=>popup('replace'))}</>:!current.modelOnly?<><p>上次的进度来自旧版，可能混有预写内容。重新开始可让角色从头创作，已收藏的场次会保留。</p>
                {btn('new-online','重新开始',()=>popup('replace'))}</>:ready?<>{interruption}
                {!interrupted&&current.failed.map(slot=>current.issues?.[slot]&&<small key={slot}>{purposes[slot]} · {issueText(current.issues[slot]!)}</small>)}
                <p>本场共 {schedule.window} 步，已尝试 {current.attempted.length} 步。只继续未开始的部分，重试另计。</p>
                {btn('resume-online','继续这一场',()=>start(current))}</>:setup}
            {current.memory&&btn('revoke',current.sharedContext?'清除本场进度':'撤回本局回忆授权',()=>popup('revoke'),'link')}</>;
        else if(panel==='replace')body=<><h2>换一张双人票？</h2><p>重新开始会覆盖本场夜市进度，收藏过的场次不受影响。</p>
            {!demo&&cost}
            {btn('replace','确认重新开始',()=>demo||ready?start():popup('new'))}</>;
        else if(panel==='delete'||panel==='revoke'){
            const all=panel==='delete';
            body=<><h2>{all?'删除第五分钟记录？':current?.sharedContext?'清除本场进度？':'撤回回忆授权？'}</h2>
                <p>{all?'将移除这个身份与角色的《第五分钟》进度、所有信件与画作。私聊消息和旧版记录保留。':'停止后续请求，清除本场夜市进度。已收藏的往期场次保留。'}</p>
                {btn('confirm-delete','确认并移除',()=>{home();persist({version:1,past:all?[]:album.past});trackEvent('删除圣诞约会记录');})}</>;
        }else if(panel==='new')body=<><h2>今晚，和{name}同行</h2>{setup}</>;
        else body=<><h2>{t?'这张双人票':'收藏的圣诞夜'}</h2>
            {t?<>{online&&<><p>已预留 {t.attempted.length} / {schedule.window} 步，重试 {t.retryCount||0} 次。{pending?'正在生成'+pending+'。':''}</p>
                {retryList}
                {loading&&leave&&btn('leave','暂离，继续生成',()=>{popup(null);leave();})}
                {btn('stop','停止后续生成',stop,'light')}</>}
                {t.stopped&&(interruption||<p>生成已停止。回首页继续后，可重试未完成的部分。</p>)}
                {t.memory&&!page&&btn('revoke',t.sharedContext?'清除本场进度':'撤回本局回忆授权',()=>popup('revoke'),'link')}
                {btn('home','保存并回到首页',home)}</>:
                <><div className="fv-history">{album.past.map((a,i)=><button type="button" data-act={'past-'+i} key={a.id} onClick={()=>{open(a);rememberHistory(true);popup(null);}}>
                    <small>第 {album.past.length-i} 封　{savedTime(a.completedAt)}{a.modelOnly||demo?'':' · 旧版'}</small>
                    <b>{a.parcel?.present||'圣诞信'}</b>
                    <span>{a.parcel?.letter.slice(0,90)}</span>
                </button>)}</div>
                {album.past.some(n=>!n.modelOnly)&&!demo&&<p className="fv-note">旧版记录可能含预写内容。</p>}
                {btn('delete','删除第五分钟记录',()=>popup('delete'),'link')}</>}
        </>;
        return <div className="fv-veil"><div role="dialog" aria-modal="true" className="fv-modal">{body}{btn('dismiss','返回',()=>popup(null),'link')}</div></div>;
    }
    function contents(n:Night) {
        if(selected){
            const p=selected;
            if(!shop)return <section className="fv-center"><House place={p}/><h2>{placeNames[p]}</h2>{waitFor(n,schedule.first+schedule.batches.findIndex(b=>b.includes(p)))}
                {btn('street','先回街上',()=>pick(undefined),'link')}</section>;
            return <Shops key={p} place={p} text={shop} name={name} user={me} onDone={s=>collect(p,s)} onExit={()=>leaveShop(p)}
                album={!!page}
                company={n.chats?.[p]&&<Banter place={p} pair={pair} chat={n.chats[p]} chosen={n.jokes?.[p]} reply={r=>{
                    if(!page)patch({jokes:{...n.jokes,[p]:r}});
                }}/>}/>;
        }
        const back=btn('wander','回夜市逛逛',wander,'link');
        if(resting)return <Pause pair={pair} chat={n.lamp} onBack={page?leavePage:wander}/>;
        if(n.stage==='ticket'||ticket){
            const waiting=online&&!n.opening;
            return <section className="fv-center">
                <div className="fv-ticket">
                    <Portrait line="opening" mini/>
                    <div className="fv-kicker">CHRISTMAS EVE　·　12 / 24</div>
                    <h2>夜市双人票</h2><span className="fv-seal">✦<br/>双人</span>
                    {n.opening?<><p>{me}，</p><p aria-live="polite">{n.opening}</p>
                        <div className="fv-sign">—— {name}</div></>:waitFor(n,schedule.first)}
                    <div className="fv-stub"><b>23:55</b><span>平安夜<br/>雪街入口</span><i/></div>
                </div>{page?btn('album','回到收藏',leavePage):btn('street',ticket?'把票揣好':waiting?'先去街上等你':'走，去逛夜市',()=>{wander();music.triggerCandleHarmony();})}
            </section>;
        }
        if(n.stage==='street')return <Market pair={pair} t={n} last={last} glow={glow} visit={p=>p==='cafe'?cafe():enter(p)}
            rest={()=>{illuminate(undefined);rest(true);}} ticket={()=>{illuminate(undefined);showTicket(true);}}/>;
        if(n.stage==='cafe')return <section className="fv-center">
            <div className="fv-kicker">THE CORNER CAFÉ</div><h2>临窗的位子</h2><Postcard ornament={n.ornament}/>
            <label className="fv-gift">放在树下的礼物　·　选填
                <input value={gift} maxLength={80} onChange={e=>wrap(e.target.value)} placeholder="一件东西，或者一句话"/>
            </label>
            {online&&<small>继续会将{n.ornament}火漆挂饰和礼物文字交给模型。</small>}
            {btn('give',gift.trim()?'系上缎带，交换礼物':'看看树下的纸袋',give)}
            {back}
        </section>;
        if(n.stage==='unwrap')return <section className="fv-center">
            <div className="fv-kicker">A LITTLE SOMETHING</div>
            <h2>{letter?.present||(letter?'给我的信':'私人回信')}</h2>
            <div className="fv-envelope" aria-hidden><i>✦</i></div>
            {n.giftReply&&<AsideLine pair={pair} line="giftReply" mood="happy">{n.giftReply}</AsideLine>}
            {letter?.reaction&&<AsideLine pair={pair} line="reaction" mood="shy">{letter.reaction}</AsideLine>}
            {letter?btn('read','拆开给我的信',read):waitFor(n,schedule.letter)}
            {n.drawing.length>0&&btn('continue-draw','回窗边接着画',()=>advance('draw'),'light')}
            {back}
        </section>;
        if(n.stage==='letter'||reread)return <section className="fv-reading">
            <article><div className="fv-kicker">CHRISTMAS　 /　 2026</div>
                <p>{letter?.letter}</p><div className="fv-sign">✦　雪街邮局　·　平安夜</div></article>
            {btn('print','保存信纸长图',download,'light')}
            {n.cafe&&<Banter pair={pair} chat={n.cafe} reply={()=>{}}/>}
            {reread?btn('album','回到收藏',()=>unfold(false)):btn('draw','收好信，一起去画窗',()=>advance('draw'))}
            {!reread&&back}
        </section>;
        if(n.stage==='album')return <section className="fv-center">
            <div className="fv-kicker">DECEMBER 25　·　00:00</div><h2>第五分钟</h2>
            {n.drawing.length?<div className="fv-kept"><WindowPrint drawing={n.drawing}/></div>:<Postcard ornament={n.ornament}/>}
            <Garland visited={n.visited}/><p>{n.midnight?.wish}</p>
            {btn('reread','重读圣诞信',()=>unfold(true))}
            {btn('rewatch','再看一次烟花',()=>screen('fireworks'),'light')}
            <details className="fv-shelf"><summary>重逛那一晚　·　{places.filter(p=>n.shops[p]).length} 家店</summary>
                {n.opening&&<button onClick={()=>showTicket(true)}>夜市双人票</button>}
                {n.lamp&&<button onClick={()=>rest(true)}>路灯下的闲聊</button>}
                {places.filter(p=>n.shops[p]).map(p=><button key={p} onClick={()=>enter(p)}>{placeNames[p]}　/　{n.items[p]||n.shops[p]!.title} ↗</button>)}
                <button onClick={()=>{bgm.prime('fireworks');screen('black');}}>重看最后一分钟的旁白</button>
            </details>
            {!inChat&&onReturn&&!n.sent&&btn('mail',sending?'正在带回私聊…':'将路线卡与祝福带回私聊',()=>mail(n),'light')}
            {btn('home',inChat?'回到私聊':fromHistory?'回到往日来信':'回到首页',leavePage,'link')}
        </section>;
    }
    if(inChat&&!page)return <div className="fv-root" data-paper="true"><section className="fv-center">
        <p>当前身份下找不到这一晚的收藏。</p>{btn('home','回到私聊',onClose)}
    </section></div>;
    const clock=t&&(hours[scene]||'平安夜');
    const midnight=t?.midnight;
    const blocked=needsPlan?1:schedule.window;
    return <Company.Provider value={pair}><div className="fv-root" data-statusbar-tone={foreground?'light':undefined} data-scene={scene} data-paper={!phase&&!shop&&scene!=='idle'&&scene!=='street'}>
        <div className="fv-frame">
            {!!t&&phase&&(midnight||phase==='draw')?foreground&&<Finale name={name} user={me} banter={t.banter} {...(midnight||{narration:[],wake:'',wish:''})}
                waitingForMidnight={!midnight&&!missing(blocked)&&!t.stopped}
                onRetryMidnight={!midnight&&(t.stopped||missing(blocked))?()=>askRetry(blocked):undefined} phase={phase} drawing={t.drawing}
                onDraw={drawing=>patch({drawing})} onPhase={advance} muted={music.muted} onMute={music.toggleMute}
                onExit={page?()=>screen(undefined):phase==='draw'?()=>patch({stage:canVisit(t.visited,'cafe')?'unwrap':'street',exchanged:true}):home} onFinish={finish}/>:
            <>
                {!shop&&<Village/>}
                {t&&!shop&&<div className="fv-nav">
                    {page?<button data-act="menu" onClick={leavePage}>‹ {reread||ticket||resting?'收藏':inChat?'私聊':fromHistory?'来信':'首页'}</button>:resting?<button data-act="wander" onClick={wander}>‹ 回夜市</button>:<button className={pending&&online?'fm-job':''} data-act="menu" onClick={()=>popup('menu')}>☰　双人票</button>}
                    {glow&&scene==='street'?<LightNotice glow={glow}/>:<time>{clock}</time>}
                    <button aria-label={music.muted?'开启声音':'关闭声音'} onClick={music.toggleMute}>{music.muted?'♪ 关':'♪ 开'}</button>
                </div>}
                <div className={'fv-scroll'+(t&&!shop&&!resting?' fv-lit':'')} ref={scroller}>{t?contents(t):cover}</div>
            </>}
            {notice&&<div role="status" className="fv-notice">{notice}</div>}
            {modal()}
        </div>
    </div></Company.Provider>;
}
