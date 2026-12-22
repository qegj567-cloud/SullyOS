import React,{useEffect,useRef,useState} from 'react';
import type {SpecialMomentRecord} from '../../../../types';
import {trackEvent} from '../../../../utils/analytics';
import {makeWindowCard} from '../../../../utils/christmasChatCard';
import {NightWriter,readyForNight,type WriterInput} from '../../../../utils/christmas2026/fifthWriter';
import {finishNight,makeNight,readAlbum,type Album,type Night} from '../../../../utils/christmas2026/fifthBook';
import {useChristmasSoundscape} from '../ChristmasSoundscape';
import {localLetter,localMidnight,printLetter} from './keepsakes';
import {places,placeNames,sampleShop,type Place} from './catalog';
import {Shops} from './Shops';
import type {Draft} from './Bazaar';
import {marketBatches} from '../../../../utils/christmas2026/fifthScript';
import {Company,Banter,AsideLine,Portrait} from './CompanyScene';
import {dateCast} from '../../../../utils/christmas2026/fifthFaces';
import {Market,Pause,Garland,LightNotice,chatter,type SouvenirLight} from './MarketCompany';
import {Finale,WindowPrint,type Phase} from './Finale';
import {Plane,Tree,Village,House,Trim} from './Town';
import './fifth.css';

type Props=WriterInput & {
    lane:string; record?:SpecialMomentRecord; demo?:boolean;
    onSave:(book:Album)=>void;
    onReturn?:(data:{card:ReturnType<typeof makeWindowCard>;message:string})=>Promise<void>;
    onClose:()=>void; onPrior?:()=>void;
};
const hours:Record<string,string>={ticket:'23:55',album:'00:00'};
const phases:Phase[]=['draw','count','black','return','fireworks'];
const ornaments=['星星','雪花','爱心','月亮'];
type Panel='menu'|'new'|'replace'|'revoke'|'delete'|'saved'|'wait'|null;

export function FifthSession(props:Props) {
    const {demo=false,char,user,lane,record,onSave,onPrior,onClose,onReturn,globalApi}=props;
    const name=char.name||'TA',me=user.name||'我';
    const [album,view]=useState(()=>readAlbum(record,lane));
    const book=useRef(album);
    const [playing,play]=useState(false);
    const [page,open]=useState<Night>();
    const [replay,screen]=useState<Phase>();
    const [reread,unfold]=useState(false);
    const [panel,popup]=useState<Panel>(null);
    const [selected,pick]=useState<Place>();
    const [glow,illuminate]=useState<SouvenirLight>();
    const [last,passed]=useState<Place>();
    const [handmade,list]=useState<Draft>();
    const [resting,rest]=useState(false);
    const [ticket,showTicket]=useState(false);
    const [memory,permit]=useState(false);
    const [gift,wrap]=useState('');
    const [pending,report]=useState('');
    const [notice,notify]=useState('');
    const [sending,wait]=useState(false);
    const writer=useRef<NightWriter>();
    const scroller=useRef<HTMLDivElement>(null);
    const t=page || (playing?album.active:undefined);
    const pair=React.useMemo(()=>({...dateCast(char,demo),faces:t?.faces}),[char,demo,t?.faces]);
    useEffect(()=>{
        if(!glow)return;
        const done=window.setTimeout(()=>illuminate(undefined),glow.all?3100:2180);
        return ()=>window.clearTimeout(done);
    },[glow]);
    const ready=!demo && readyForNight(char,globalApi);
    const online=t?.online && !t.stopped;
    const phase=replay || (t && phases.includes(t.stage as Phase)?t.stage as Phase:undefined);
    const music=useChristmasSoundscape(!!t&&(!phase||phase==='fireworks'));
    const scoreStarted=useRef(false);
    useEffect(()=>{
        if(phase!=='fireworks'){scoreStarted.current=false;return;}
        if(music.muted||scoreStarted.current)return;
        scoreStarted.current=true;
        if(!music.musicPlaying)music.toggleMusic();
    },[phase,music.muted,music.musicPlaying,music.toggleMusic]);
    const shop=selected && t?.shops[selected];
    const letter=t?.parcel;
    const scene=phase || (resting?'idle':ticket?'ticket':reread?'letter':selected || t?.stage || 'home');
    useEffect(()=>()=>writer.current?.stop(),[]);
    useEffect(()=>{
        if(!notice)return;
        const handle=window.setTimeout(()=>notify(''),3800);
        return ()=>window.clearTimeout(handle);
    },[notice]);
    useEffect(()=>{if(scroller.current)scroller.current.scrollTop=0;notify('');},[scene,!!shop]);
    function persist(b:Album){book.current=b;view(b);onSave(b);}
    function patch(changes:Partial<Night>){
        const current=book.current.active;
        if(current)persist({...book.current,active:{...current,...changes}});
    }
    function cut(){writer.current?.stop();writer.current=undefined;report('');}
    function home(){
        cut();illuminate(undefined);play(false);rest(false);showTicket(false);passed(undefined);list(undefined);open(undefined);pick(undefined);unfold(false);screen(undefined);popup(null);permit(false);
    }
    function stop(){
        cut();patch({stopped:true});popup(null);
        trackEvent('停止圣诞约会生成');
        notify('后续使用本地剧情。');
    }
    function start(model:boolean,saved?:Night){
        cut();
        const next=saved?{...saved,stopped:saved.stopped||(!model&&saved.online)}:makeNight(lane,model,memory);
        music.unlock();music.triggerKeepsakeGlow(0);
        wrap(next.gift);popup(null);
        persist({...book.current,active:next});play(true);
        trackEvent('进入圣诞约会',{模式:model?'角色生成':'离线约会',进度:saved?'继续':'新局'});
        if(model&&ready&&!next.stopped && ['ticket','street','cafe','unwrap','letter','draw'].includes(next.stage)){
            writer.current=new NightWriter(props,{
                current:()=>book.current.active,update:patch,report,
                fallback:()=>{
                    trackEvent('圣诞约会生成回落');
                    notify('有一段没能生成，已用本地剧情接上。');
                },
            });
            writer.current.enter();
        }
    }
    function enter(p:Place,local=false){
        illuminate(undefined);
        const night=book.current.active;
        music.triggerKeepsakeGlow(places.indexOf(p));
        if(!page&&night&&!night.shops[p]){
            if(local||!writer.current||night.stopped||night.attempted.includes(2+marketBatches.findIndex(batch=>batch.includes(p)))&&!pending)
                patch({shops:{...night.shops,[p]:sampleShop(p,demo)}});
            else writer.current.enter();
        }
        pick(p);
    }
    function collect(p:Place,souvenir:string){
        if(!page&&t){
            patch({visited:t.visited.includes(p)?t.visited:[...t.visited,p],items:{...t.items,[p]:souvenir.slice(0,240)}});
            const fresh=!t.visited.includes(p);
            const all=fresh&&t.visited.length===4;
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
        showTicket(false);rest(false);
        if(t.stage!=='street'){
            patch({stage:'street',exchanged:t.exchanged||['unwrap','letter','draw'].includes(t.stage)});
            writer.current?.enter();
        }
    }
    function cafe(){
        if(t?.stage!=='street')return;
        illuminate(undefined);
        patch({stage:t.exchanged?'unwrap':'cafe'});
        writer.current?.enter();
        music.triggerCandleHarmony();
    }
    function give(){
        if(!t||t.stage!=='cafe')return;
        const sent={...t,gift:gift.trim()};
        const parcel=t.parcel||((!writer.current||t.stopped||t.failed.includes(5))?localLetter(sent,name,me,demo):undefined);
        patch({stage:'unwrap',exchanged:true,gift:sent.gift,parcel});
        writer.current?.enter();music.triggerPrayerEcho();
    }
    function read(){
        if(!t)return;
        patch({stage:'letter',parcel:t.parcel||localLetter(t,name,me,demo)});
        music.triggerKeepsakeGlow(1);
    }
    function advance(p:Phase){
        if(page){screen(p);return;}
        if(!t)return;
        if(p==='count'){
            cut();
            patch({stage:p,midnight:t.midnight||localMidnight(t,demo)});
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
        if(!onReturn || sending || n.sent)return;
        wait(true);
        try{
            await onReturn({card:makeWindowCard(n.id,name,me,n.visited.map(p=>placeNames[p]),['一起看烟花','第五分钟']),message:n.midnight!.wish});
            persist({...book.current,past:book.current.past.map(x=>x.id===n.id?{...x,sent:true}:x)});
            trackEvent('圣诞约会带回私聊');
        }catch{notify('带回私聊失败，请重试。');}finally{wait(false);}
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
    const note=<p className="fv-note">角色对话 API 每局最多 6 次，按服务商计费。开场后会在后台准备所有摊位和信，最多同时 2 次。会发送双方称呼、角色设定和圣诞场景世界书。有见面立绘时会附上可用的情绪名，图片和图片地址不发给模型。交换礼物时另发收藏过的店、火漆挂饰和礼物文字。点选吐槽不另调用。自制商品、剧场自填词、窗画与黑幕选择留在本机。</p>;
    const authorization=<p className="fv-note">同意后，本局会将当前角色的共同回忆片段交给对话模型选材。来源为已开启的记忆宫殿、月度总结与可读日记。可随时撤回并清除本局，已发出的请求无法收回。</p>;
    const cover=<div className="fv-cover">
        <Trim/>
        <div className="fv-emblem">SULLY　·　CHRISTMAS EVE</div>
        <h1>第五分钟</h1>
        <div className="fv-year">THE FIFTH MINUTE　·　2026</div>
        <Plane/>
        <div className="fv-cover-actions">
            <p>{current?'你的双人票还在。':'「'+me+'，出来一下。就五分钟。」'}</p>
            <small>{demo?'苏利 × 小满　 /　 虚构记忆试玩':name+'　寄来一封圣诞邀请'}</small>
            {current?btn('resume','继续上次的约会',()=>current.online&&!current.stopped&&ready?popup('saved'):start(false,current)):
                btn('start','拆开邀请函',()=>demo?start(false):popup('new'))}
            <div className="fv-links">
                {current&&btn('new','重新开始',()=>popup('replace'),'link')}
                {current?.memory&&btn('unshare','撤回回忆授权',()=>popup('revoke'),'link')}
                {!!album.past.length&&btn('history','往日来信 · '+album.past.length,()=>popup('menu'),'link')}
                {onPrior&&btn('previous','旧版约会',onPrior,'link')}
                {!demo&&btn('back','回特别时光',onClose,'link')}
            </div>
        </div>
    </div>;

    function modal(){
        if(!panel)return null;
        let body:React.ReactNode;
        if(panel==='saved'&&current)body=<><h2>回到怪奇圣诞夜市</h2>{note}{current.memory&&authorization}
            {btn('resume-online','同意继续调用模型',()=>start(true,current))}
            {btn('resume-local','仅离线继续',()=>start(false,current),'light')}
            {current.memory&&btn('revoke','撤回本局回忆授权',()=>popup('revoke'),'link')}</>;
        else if(panel==='replace')body=<><h2>换一张双人票？</h2><p>重新开始会覆盖这场未完成的约会，收藏过的场次不受影响。</p>
            {btn('replace','确认重新开始',()=>demo?start(false):popup('new'))}</>;
        else if(panel==='delete'||panel==='revoke'){
            const all=panel==='delete';
            body=<><h2>{all?'删除第五分钟记录？':'撤回回忆授权？'}</h2>
                <p>{all?'将移除这个身份与角色的《第五分钟》进度、所有信件与画作。私聊消息和旧版记录保留。':'停止后续请求，清除这次未完成的约会。已收藏的往期场次保留。'}</p>
                {btn('confirm-delete','确认并移除',()=>{home();persist({version:1,past:all?[]:album.past});trackEvent('删除圣诞约会记录');})}</>;
        }else if(panel==='new')body=<><h2>今晚，和{name}同行</h2>
            {ready?<>{note}
                <label className="fv-check"><input type="checkbox" checked={memory} onChange={e=>permit(e.target.checked)}/> 允许本局用共同回忆编排夜市</label>
                {authorization}
                {btn('online',memory?'同意并用回忆出发':'同意调用模型 · 不读取回忆',()=>start(true))}
            </>:<p>未配置对话模型，仍可离线游玩。</p>}
            {btn('offline','离线游玩 · 使用本地剧本',()=>start(false),'light')}</>;
        else body=<><h2>{t?'这张双人票':'收藏的圣诞夜'}</h2>
            {t?<>{online&&<><p>本局已预留 {t.attempted.length} / 6 次调用。{pending?'正在'+pending+'。':''}</p>
                {btn('stop','停止后续生成',stop,'light')}</>}
                {t.memory&&!page&&btn('revoke','撤回本局回忆授权',()=>popup('revoke'),'link')}
                {btn('home','保存并回到首页',home)}</>:
                <>{album.past.map((a,i)=><React.Fragment key={a.id}>{btn('past-'+i,'第 '+(album.past.length-i)+' 封 · '+a.parcel?.present,()=>{open(a);popup(null);},'light')}</React.Fragment>)}
                <p className="fv-note">保留最近四场。记录只属于当前身份和角色。</p>
                {btn('delete','删除第五分钟记录',()=>popup('delete'),'link')}</>}
        </>;
        return <div className="fv-veil"><div role="dialog" aria-modal="true" className="fv-modal">{body}{btn('dismiss','返回',()=>popup(null),'link')}</div></div>;
    }
    function contents(n:Night) {
        if(selected){
            const p=selected;
            if(!shop)return <section className="fv-center"><House place={p}/><h2>{placeNames[p]}</h2><p>{pending?'正在'+pending+'…':'这家店还没亮灯。'}</p>
                {btn('quick','不等了，使用本地剧本',()=>enter(p,true),'light')}{btn('street','先回街上',()=>pick(undefined),'link')}</section>;
            return <Shops key={p} place={p} text={shop} name={name} user={me} onDone={s=>collect(p,s)} onExit={()=>leaveShop(p)}
                album={!!page} handmade={handmade} onList={list}
                company={<Banter place={p} pair={pair} chat={chatter(n,p,demo)} chosen={n.jokes?.[p]} reply={r=>{
                    if(!page)patch({jokes:{...n.jokes,[p]:r}});
                }}/>}/>;
        }
        const back=btn('wander','回夜市逛逛',wander,'link');
        if(resting)return <Pause pair={pair}/>;
        if(n.stage==='ticket'||ticket){
            const waiting=online&&pending&&!n.shops.shop&&!n.opening;
            const opening=n.opening||(demo?
                '我在买烤栗子，找零的时候，老板给了我两张票。说是拐进去有个怪奇圣诞夜市，什么都卖。\n\n你猜我在第一家橱窗里看见谁了？\n\n算了。先答应我，今晚就算有什么东西喊你爱卿，也千万别跪。':
                waiting?'票背的墨水还是湿的。有人靠着街口的邮筒，正偷偷往下写……':
                '卖烤栗子的人把这两张票塞给我，说拐过去有个怪奇圣诞夜市。他们百货店的橱窗里，有两样东西眼熟得很。\n\n陪我去看看？我有点担心，咱俩被人明码标价了。');
            return <section className="fv-center">
                <div className="fv-ticket">
                    <Portrait line="opening" mini/>
                    <div className="fv-kicker">CHRISTMAS EVE　·　12 / 24</div>
                    <h2>夜市双人票</h2><span className="fv-seal">✦<br/>双人</span>
                    <p>{me}，</p><p aria-live="polite">{opening}</p>
                    <div className="fv-sign">—— {name}</div>
                    <div className="fv-stub"><b>23:55</b><span>平安夜<br/>雪街入口</span><i/></div>
                </div>{btn('street',ticket?'把票揣好':waiting?'先去街上等你':'走，去逛夜市',()=>{wander();music.triggerCandleHarmony();})}
            </section>;
        }
        if(n.stage==='street')return <Market pair={pair} t={n} last={last} glow={glow} visit={p=>p==='cafe'?cafe():enter(p)}
            rest={()=>{illuminate(undefined);rest(true);}} ticket={()=>{illuminate(undefined);showTicket(true);}}/>;
        if(n.stage==='cafe')return <section className="fv-center">
            <div className="fv-kicker">THE CORNER CAFÉ</div><h2>临窗的位子</h2><Tree ornament={n.ornament}/>
            <AsideLine pair={pair} mood="happy">树顶那颗星归我。最下面那封信，留给你盖个火漆印？</AsideLine>
            <div className="fv-charms">{ornaments.map(s=><button key={s} aria-pressed={n.ornament===s} onClick={()=>{patch({ornament:s});music.triggerKeepsakeGlow(2);}}>{s}</button>)}</div>
            <label className="fv-gift">放在树下的礼物　·　选填
                <input value={gift} maxLength={80} onChange={e=>wrap(e.target.value)} placeholder="一件东西，或者一句话"/>
            </label>
            {online&&<small>继续会将火漆挂饰和礼物文字交给模型。</small>}
            {btn('give',gift.trim()?'系上缎带，交换礼物':'看看树下的纸袋',give)}
            {back}
        </section>;
        if(n.stage==='unwrap')return <section className="fv-center">
            <div className="fv-kicker">A LITTLE SOMETHING</div>
            <h2>{letter?.present||'信封还没封口'}</h2>
            <div className="fv-envelope" aria-hidden><i>✦</i></div>
            {n.giftReply&&<AsideLine pair={pair} line="giftReply" mood="happy">{n.giftReply}</AsideLine>}
            <AsideLine pair={pair} line="reaction" mood="shy">{letter?.reaction||(pending?'「最后一句。我保证，真的是最后一句。」':'纸袋里藏着一封信。')}</AsideLine>
            {btn('read',letter?'拆开给我的信':pending?'不等了，读本地信':'读本地信',read,letter||!pending?'solid':'light')}
            {n.drawing.length>0&&btn('continue-draw','回窗边接着画',()=>advance('draw'),'light')}
            {back}
        </section>;
        if(n.stage==='letter'||reread)return <section className="fv-reading">
            <article><div className="fv-kicker">CHRISTMAS　 /　 2026</div>
                <p>{letter?.letter}</p><div className="fv-sign">✦　雪街邮局　·　平安夜</div></article>
            {btn('print','保存信纸长图',download,'light')}
            {!reread&&<Banter pair={pair} chat={{
                whisper:demo?'你往右推到底了吗？我刚才差点忍不住，想替它配音。':'我刚刚在心里跟着你读了一遍。读到一半，把自己的名字念错了。',
                tease:demo?'请注意，请注意。':'哪有人写完了还在旁边偷看的？',
                comeback:demo?'倒车。……小点声，后面那桌已经往前挪了两次椅子了。':'我看的是你。字我早就背下来了。',
                side:'把手借我一下。',playAlong:'给。剩下那只手也先放这儿，你随时拿。',outside:'',
            }} reply={()=>{}}/>}
            {reread?btn('album','回到收藏',()=>unfold(false)):btn('draw','收好信，一起去画窗',()=>advance('draw'))}
            {!reread&&back}
        </section>;
        if(n.stage==='album')return <section className="fv-center">
            <div className="fv-kicker">DECEMBER 25　·　00:00</div><h2>第五分钟</h2>
            {n.drawing.length?<div className="fv-kept"><WindowPrint drawing={n.drawing}/></div>:<Tree ornament={n.ornament}/>}
            <Garland visited={n.visited}/><p>{n.midnight?.wish}</p>
            {btn('reread','重读圣诞信',()=>unfold(true))}
            {btn('rewatch','再看一次烟花',()=>screen('fireworks'),'light')}
            {!!n.visited.length&&<details className="fv-shelf"><summary>沿途的纪念品　·　{n.visited.length}</summary>
                {n.visited.map(p=><button key={p} onClick={()=>enter(p)}>{placeNames[p]}　/　{n.items[p]} ↗</button>)}</details>}
            {onReturn&&!n.sent&&!sending&&btn('mail','将路线卡与祝福带回私聊',()=>mail(n),'light')}
            {btn('home','回到首页',home,'link')}
        </section>;
    }
    const clock=t&&(hours[scene]||'平安夜');
    const midnight=t?.midnight || (t?localMidnight(t,demo):undefined);
    return <Company.Provider value={pair}><div className="fv-root" data-scene={scene} data-paper={!phase&&!shop&&scene!=='idle'&&scene!=='street'}>
        <div className="fv-frame">
            {!!t&&phase&&midnight?<Finale name={name} banter={t.banter} {...midnight} phase={phase} drawing={t.drawing}
                onDraw={drawing=>patch({drawing})} onPhase={advance} muted={music.muted} onMute={music.toggleMute}
                onExit={page?()=>screen(undefined):phase==='draw'?()=>patch({stage:'unwrap',exchanged:true}):home} onFinish={finish}/>:
            <>
                {!shop&&<Village/>}
                {t&&!shop&&<div className="fv-nav">
                    {resting?<button data-act="wander" onClick={wander}>‹ 回夜市</button>:<button className={pending&&online?'fm-job':''} data-act="menu" onClick={()=>page?home():popup('menu')}>{page?'‹ 首页':'☰　双人票'}</button>}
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
