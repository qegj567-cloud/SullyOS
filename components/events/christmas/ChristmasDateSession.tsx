import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { APIConfig, CharacterProfile, UserProfile } from '../../../types';
import { trackEvent } from '../../../utils/analytics';
import { isDialogueApiReady } from '../../../utils/christmas2026/prompts';
import { type DateBook, type DateMemory, type Draft, newDraft, pathOf, readDateBook } from '../../../utils/christmas2026/dateBook';
import { TreeScene, Credits, AfterCredits, FiveMinutes, TwoGuides } from './SnowFilm';
import { DateDirector, currentCard, giftStep, requestNames, type DateSnapshot } from '../../../utils/christmas2026/dateDirector';
import { type DateCard, type GlassReply, type DateTurn, type Side, chapterNames, meterLabels, endingKeys, timeAt, routeHints, statsFor } from '../../../utils/christmas2026/dateGame';
import { shareOrDownloadBlob } from '../../../utils/shareExport';
import { createDateCard } from '../../../utils/christmasChatCard';
import TokenImg from '../../os/TokenImg';
import { ChristmasSoundToggle, useChristmasSoundscape } from './ChristmasSoundscape';
import { ChristmasVigilSession } from './ChristmasVigilEvent';
import { WinterPrint } from './WinterPrint';
import { ArchLight } from './NightCards';
import { paintWinterScene } from './winterScene';
import './ChristmasDate.css';

type Props = {
    char:CharacterProfile; user:UserProfile; apiConfig:APIConfig;
    sample?:{ memories:string[]; invite:string };
    onClose:()=>void;
    onSave:(book:DateBook)=>void;
    confirmAttempt?:(id:string,slot:number)=>Promise<boolean>;
    onReturn:(payload:{card:ReturnType<typeof createDateCard>;message:string})=>Promise<void>|void;
    onToast?:(message:string,type?:'info'|'success'|'error')=>void;
};
type Layer='history'|'start'|'resume'|'gallery'|'usage'|null;

const expectation=(i:number)=>i===4?'100–200':i===5?'350–650':'600–960';
function wordCount(cards?:DateCard[],final?:DateMemory) {
    const lines=cards?.flatMap(c=>[c.scene,...c.lines,...c.choices.flatMap(x=>x.reaction)]) ??
        (final?[...final.finale.lines,final.finale.message]:[]);
    return Array.from(lines.join('').replace(/[\s*]/g,'')).length;
}

function Tickets() {
    return <svg viewBox="0 0 240 120" aria-hidden="true" stroke="#111d3a" strokeWidth="2" strokeLinejoin="round">
        {[0,1].map(i=><g key={i} transform={i?'translate(40 41) rotate(-9 78 32)':'translate(50 23) rotate(12 78 32)'}>
            <path d="M5 0H151Q156 0 156 5V23A9 9 0 0 0 156 41V59Q156 64 151 64H5Q0 64 0 59V41A9 9 0 0 0 0 23V5Q0 0 5 0Z" fill={i?'#faf4df':'#2c4d99'} />
            <path d="M120 0V64" strokeDasharray="3 3" stroke={i?'#294285':'#f4e0a8'}/>
            <g fill="none" stroke={i?'#294285':'#f4e0a8'} strokeWidth="1.4">
                <path d="M9 18V7H111V57H9V46M127 7H149V18M127 57H149V46"/>
                <path d="M16 48H105M16 16H105M32 22V42M88 22V42M26 26V38M94 26V38M43 29H50M70 29H77M43 35H50M70 35H77"/>
                {[128,131,136,139,142].map(x=><path key={x} d={'M'+x+' 19v26'} strokeWidth={x%2===0?2.5:1.2}/>)}
            </g>
            <path d="M60 11L64 26 77 31 65 35 60 52 55 35 43 31 56 26Z" fill="#dab673" strokeWidth="1.4"/>
            <circle cx="60" cy="31" r="3" fill="#264590" stroke="none"/>
        </g>)}
        <path d="M24 29L27 39 36 42 27 45 24 55 21 45 12 42 21 39ZM211 54L214 66 224 69 214 72 211 84 208 72 198 69 208 66Z" fill="#c39e54" stroke="none"/>
    </svg>;
}

function SnowTown() {
    const canvas=useRef<HTMLCanvasElement>(null);
    useEffect(()=>{
        const el=canvas.current!;
        let raf=0;
        const paint=()=>{
            cancelAnimationFrame(raf);
            raf=requestAnimationFrame(()=>{
                const scale=Math.min(2,window.devicePixelRatio||1);
                const w=el.clientWidth,h=el.clientHeight;
                if(w<1 || h<1) return;
                el.width=Math.round(w*scale); el.height=Math.round(h*scale);
                const ctx=el.getContext('2d');
                if(ctx){ctx.scale(scale,scale);paintWinterScene(ctx,w,h);}
            });
        };
        paint(); window.addEventListener('resize',paint);
        return ()=>{window.removeEventListener('resize',paint);cancelAnimationFrame(raf);};
    },[]);
    return <div className="xd-town" aria-hidden="true"><canvas ref={canvas}/><div className="xd-flakes"/></div>;
}

const Lines = ({items,name}:{items:string[];name:string}) => <div className="xd-lines">
    {items.map((s,i)=>s.startsWith('*') ? <p key={i} className="xd-action">{s.slice(1)}</p> :
        <p key={i} className="xd-speech">{(!i||items[i-1].startsWith('*')) && <b>{name}</b>}{s}</p>)}
</div>;

function Reading({children, className=''}:React.PropsWithChildren<{className?:string}>) {
    const ref=useRef<HTMLDivElement>(null);
    const [more,setMore]=useState(false);
    useEffect(()=>{
        const el=ref.current!;
        const check=()=>setMore(el.scrollHeight-el.scrollTop-el.clientHeight>6);
        const resize = typeof ResizeObserver==='function' ? new ResizeObserver(check) : undefined;
        resize?.observe(el);
        check(); el.addEventListener('scroll',check);
        return ()=>{resize?.disconnect(); el.removeEventListener('scroll',check);};
    },[]);
    return <div className={'xd-reader '+className} data-more={more}>
        <div tabIndex={0} className="xd-scroll" ref={ref}>{children}</div>
        {more && <button type="button" aria-label="继续往下读" className="xd-more" onClick={()=>{
            const el=ref.current!;el.scrollBy({top:el.clientHeight*.8,behavior:'smooth'});
        }}>还有下文 ↓</button>}
    </div>;
}

function DatePaper({run,card,name,choose,paused}:{
    run:Draft;card:DateCard;name:string;choose:(side:Side)=>void;paused:boolean
}) {
    const history=run.history;
    const turn=history[history.length-1];
    const i=history.length;
    const input=useRef<{id:number;x:number;y:number}|undefined>(undefined);
    const [drag,shift]=useState(0);
    const [hover,preview]=useState<Side>();
    const [exit,slide]=useState<Side>();
    const pending=useRef<number|undefined>(undefined);
    const path=pathOf(run);
    const now=statsFor(path);
    const previewLine=(c:DateCard['choices'][number])=>c.reaction.find(s=>!s.startsWith('*')&&!/^[.…？！?!。]+$/.test(s));
    const active=exit ?? (Math.abs(drag)>10 ? (drag>0?1:0) : hover);
    const show=active!==undefined ? statsFor([...path,active]) : now;
    const previous=now;
    const commit=(side:Side)=>{
        if(paused || pending.current!==undefined) return;
        slide(side);
        pending.current=window.setTimeout(()=>choose(side),window.matchMedia('(prefers-reduced-motion:reduce)').matches?0:190);
    };
    useEffect(()=>()=>window.clearTimeout(pending.current),[]);
    useEffect(()=>{
        const key=(e:KeyboardEvent)=>{
            if (paused||e.repeat||e.altKey||e.metaKey||e.ctrlKey||e.defaultPrevented) return;
            if((e.key==='ArrowLeft'||e.key==='ArrowRight')) {
                e.preventDefault();
                commit(e.key==='ArrowRight'?1:0);
            }
        };
        window.addEventListener('keydown',key);
        return ()=>window.removeEventListener('keydown',key);
    });
    const offset=exit===undefined?drag:exit===0?-480:480;
    const reset=()=>{shift(0);input.current=undefined;};
    const handle=(e:React.PointerEvent)=>{
        if(!e.isPrimary||e.button!==0|| (e.target as HTMLElement).closest('button')) return;
        input.current={id:e.pointerId,x:e.clientX,y:e.clientY};
    };
    const label=i<12 ? chapterNames[Math.floor(i/3)] : '最后一秒';
    return <section className="xd-play">
        <div className="xd-index"><span>✧　{label}</span><b key={i} className={i===3||i===6?'sf-reset':''}>{i===3||i===6?'↶ ':''}{timeAt(i)}</b><span>{i+1} / {i>=12?'13':'12'}</span></div>
        <div className="xd-meters" aria-live="polite">
            {meterLabels.map((text,k)=>{
                const delta=show[k]-previous[k];
                return <div key={text}><span aria-hidden="true">{['♥','✧','ϟ'][k]}</span> {text} <b>{now[k]}</b>
                    {delta!==0 && <em>{delta>0?'+':''}{delta}</em>}
                    <i><span style={{width:show[k]+'%'}}/></i></div>;
            })}
        </div>
        <div className="xd-stack">
            <article className={'xd-paper sf-card'+(i===3||i===6?' sf-again':'')} data-date-step={i+1} data-face="question"
                onPointerDown={handle}
                onPointerMove={e=>{
                    const p=input.current;
                    if(!p||p.id!==e.pointerId) return;
                    const x=e.clientX-p.x,y=e.clientY-p.y;
                    if(!drag && Math.abs(y)>8 && Math.abs(y)>Math.abs(x)) return reset();
                    if(Math.abs(x)>7){
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                        shift(Math.min(172,Math.max(-172,x)));
                    }
                }}
                onPointerUp={e=>{
                    const p=input.current;if(!p||p.id!==e.pointerId)return;
                    const x=e.clientX-p.x;reset();
                    if(Math.abs(x)>Math.max(44,e.currentTarget.clientWidth*.17) && Math.abs(x)>Math.abs(e.clientY-p.y)) commit(x>0?1:0);
                }}
                onLostPointerCapture={reset} onPointerCancel={reset}
                style={{transform:'translateX('+offset+'px) rotate('+offset/17+'deg)',opacity:exit===undefined?1:0,transition:drag && exit===undefined?'none':undefined}}>
                <div className="xd-art" aria-hidden="true"><ArchLight/>{i===0||i===3||i===6?<FiveMinutes round={i/3+1}/>:i===1?<TwoGuides/>:i===7&&path[6]===1?<Tickets/>:<WinterPrint art={card.art}/>}</div>
                <Reading>
                    {turn && i!==7 && i!==9 && <div className="sf-carry"><Lines name={name} items={turn.card.choices[turn.pick].reaction}/></div>}
                    <h2>{card.title}</h2>
                    <p className="xd-situation">{card.scene}</p>
                    <Lines name={name} items={card.lines}/>
                    {i===10&&<div className="sf-predictions" data-date="prediction">
                        <strong>23:59　·　比声音早到的小票</strong>
                        {card.choices.map((c,k)=><div key={k}><small>{k?'右':'左'}　{c.label}</small><p>{previewLine(c)?name+'　「'+previewLine(c)+'」':c.reaction[0].replace(/^\*/,'')}</p></div>)}
                    </div>}
                </Reading>
                {active!==undefined && drag!==0 && <div className="xd-preview">{card.choices[active].label}</div>}
            </article>
        </div>
            <div className="xd-choices">{card.choices.map((v,index)=>
                <button key={index} type="button" data-choice={index} className={active===index?'is-picked':''}
                    onClick={()=>commit(index as Side)}
                    onPointerEnter={e=>{if(e.pointerType==='mouse')preview(index as Side);}} onPointerLeave={()=>preview(undefined)}
                    onFocus={()=>preview(index as Side)} onBlur={()=>preview(undefined)}>
                    <span>{index===0?'‹':'›'}</span>{v.label}
                </button>)}</div>
        <small>{i===0?'左右划卡或点选。拖动卡片可以预览三项变化。':
            i===3?'第一次回拨　·　刚才路上遇见的'+(path[1]?'猫':'小狗')+'还记得你们。':
            i===6?'第二次回拨　·　'+(path[5]?'一起录的声音':'两个人的合照')+'留了下来。':
            i===12?'这张纸剩下的部分，要不要留白？':
            i===10?'小票上提前印出了两种回答。':
            i===11?'这一次，纸上和耳边的话一模一样。':
            now[0]>=85?'心跳太响，远处传来一句「再来一条」。':
            Math.min(now[1],now[2])<18?'眼皮越来越沉了。试着留点体力，保持清醒。':
            i>=8?'想走出雪夜？三项都到 40，最高最低相差不超过 20。':
            '保持心动，也要留点体力和清醒。'}</small>
    </section>;
}

function Transcript({turns,name,final,run}:{turns:DateTurn[];name:string;final?:DateMemory;run?:Draft}) {
    const reel=final??run;
    return <div className="xd-log">
        {!turns.length&&<p>做完第一次选择后，可以在这里重读对话。</p>}
        {turns.map(({card,pick},i)=><section key={i}>
            <h3>{String(i+1).padStart(2,'0')}　{card.title}</h3>
            <p>{card.scene}</p><Lines items={card.lines} name={name}/>
            <p className="xd-myline">你　{card.choices[pick].label}</p>
            <Lines items={card.choices[pick].reaction} name={name}/>
            {i===6&&reel?.gift&&<p className="xd-myline">圣诞树上　{reel.ornament}<br/>你的礼物　{reel.gift}</p>}
            {i===8&&reel?.exchange&&<><p className="xd-myline">收到　{reel.exchange.present}</p><Lines name={name} items={reel.exchange.words}/></>}
        </section>)}
        {final && <section><h3>{final.finale.title}</h3><Lines items={final.finale.lines} name={name}/>
            <p className="xd-myline">散场后　{final.finale.message}</p>{final.lastLine&&<p className="xd-myline">纸上的最后一句　{final.lastLine}</p>}</section>}
    </div>;
}

function DateGallery({book,old,read}:{book:DateBook;old:DateBook;read:(v:DateMemory)=>void}) {
    const legacy=Object.values(old.routes);
    return <div className="xd-gallery">
        <p>末班车或天台电影、要不要再留一轮、最后那句话，都会改变零点之后的事。心动过高，或者清醒、体力太低，会有意外。</p>
        <details className="xd-hint"><summary>怎么走出雪夜？</summary>{routeHints.secret}</details>
        {endingKeys.map((id,index)=>{
            const r=book.routes[id];
            return <button key={id} type="button" disabled={!r} data-route={id} onClick={()=>r && read(r)}>
                <span>{String(index+1).padStart(2,'0')}</span><span>
                    {r?.finale.title ?? (id==='secret'?'隐藏结局':routeHints[id])}
                    {r && <small>{routeHints[id]}</small>}</span><span>{r?'↗':'◇'}</span>
            </button>;
        })}
        {legacy.length>0 && <p className="xd-hint">上次的圣诞约会</p>}
        {legacy.map(m=><button key={m.id} onClick={()=>read(m)}>{m.finale.title} ↗</button>)}
    </div>;
}

export function ChristmasDateSession({char,user,apiConfig,onClose,onSave,onReturn,onToast,sample,confirmAttempt}:Props) {
    const [book,setBook]=useState(()=>readDateBook(char.specialMomentRecords?.christmas_2026));
    const [old]=useState(()=>readDateBook(char.specialMomentRecords?.christmas_2026,true));
    const savedGlass=useRef(book.glass);
    const glassAnswer=useRef<GlassReply|undefined>(undefined);
    const [credits,roll]=useState<DateMemory>();
    const [epilogue,after]=useState<DateMemory>();
    const [view,update]=useState<DateSnapshot>();
    const [layer,open]=useState<Layer>(null);
    const [reading,read]=useState<DateMemory>();
    const [glass,setGlass]=useState(false);
    const [toChat,sending]=useState(false);
    const [noSave,setError]=useState(false);
    const director=useRef<DateDirector|undefined>(undefined);
    const lock=useRef(false);
    const modal=useRef<HTMLDialogElement>(null);
    const previousFocus=useRef<HTMLElement|null>(null);
    const ready=!!sample||isDialogueApiReady(apiConfig,char);
    const sound=useChristmasSoundscape((!!view || !!credits || !!reading) && !glass && !epilogue);
    const found=endingKeys.filter(id=>book.routes[id]);
    const d=view?.run;
    const complete=view?.result;
    const interlude=d&&giftStep(d);
    const card=d && !interlude && !complete && currentCard(d,char.name,!!sample);
    const held=layer==='resume' ? book.draft : undefined;
    const max=6-(held?.attempted.length||0);
    const history=reading ?? complete;
    const hide=()=>{if(reading) read(undefined);else open(null);};
    useEffect(()=>()=>director.current?.dispose(),[]);
    useEffect(()=>{
        if(!layer) return;
        const el=modal.current;
        previousFocus.current=document.activeElement as HTMLElement;
        if(el?.showModal) el.showModal();
        else el?.setAttribute('open','');
        return ()=>{
            el?.close?.();
            previousFocus.current?.focus?.({preventScroll:true});
        };
    },[layer]);
    const save=(value:DateBook)=>{
        setBook(value);
        try { onSave(value); setError(false); } catch { setError(true); }
    };
    const start=(online:boolean)=>{
        if(lock.current) return;
        lock.current=true;
        sound.unlock();
        const initial:Draft=held ? {...held,online,pending:undefined} : newDraft(online,
            globalThis.crypto?.randomUUID?.() || 'date-'+Date.now()+'-'+Math.random().toString(36).slice(2));
        const previous=book.routes;
        open(null);
        let recorded=false;
        let previousFailure=initial.failed;
        const next=new DateDirector(initial,{char,user,globalApi:apiConfig,sample:!!sample,confirmAttempt},state=>{
            update(state);
            if(state.run.failed!==previousFailure) {
                previousFailure=state.run.failed;
                trackEvent('圣诞约会生成回落');
            }
            if(state.result){
                if(!recorded) {
                    recorded=true;
                    save({glass:savedGlass.current,routes:{...previous,[state.result.ending]:state.result}});
                    trackEvent('完成圣诞约会');
                }
            } else save({glass:savedGlass.current,routes:previous,draft:state.run});
        });
        director.current=next;
        trackEvent('进入圣诞约会',{模式:online?'角色生成':'离线约会',进度:held?'继续':'新局'});
        next.start();
    };
    const close=()=>{director.current?.dispose();onClose();};
    const home=()=>{
        director.current?.dispose();
        director.current=undefined;
        if(sound.musicPlaying) sound.toggleMusic();
        update(undefined);lock.current=false;open(null);
    };
    const choose=(i:Side)=>{ sound.unlock();sound.triggerKeepsakeGlow(i);director.current?.pick(i); };
    const finish=async(record=complete)=>{
        if(!record || toChat) return;
        sending(true);
        try{
            await onReturn({card:createDateCard(record,char.name,user.name),message:record.finale.message});
            trackEvent('圣诞约会带回私聊');
        }catch{onToast?.('写入私聊失败，可以再试一次。','error');}
        finally{sending(false);}
    };
    const exportText=async(record:DateMemory)=>{
        const text=[char.name+' × '+user.name+' · 圣诞约会',
            ...record.history.flatMap(({card,pick},i)=>['','【'+(i+1)+'】'+card.title,card.scene,
                ...card.lines.map(format),'你　'+card.choices[pick].label,...card.choices[pick].reaction.map(format),
                ...(i===6&&record.gift?['树上挂了　'+record.ornament,'送出　'+record.gift]:[]),
                ...(i===8&&record.exchange?['收到　'+record.exchange.present,...record.exchange.words.map(format)]:[])]),
            '','【结局】'+record.finale.title,...record.finale.lines.map(format),'','【散场后】'+record.finale.message,...(record.lastLine?['','【你写下的那句】',record.lastLine]:[])].join('\r\n');
        function format(s:string){return s.startsWith('*') ? s.slice(1) : char.name+'　'+s;}
        try{
            const status=await shareOrDownloadBlob({blob:new Blob(['\ufeff',text],{type:'text/plain;charset=utf-8'}),
                fileName:'圣诞约会-'+record.ending+'.txt',shareTitle:'圣诞约会 · '+record.finale.title,preferDownloadOnWeb:true});
            if(status!=='cancelled'){
                onToast?.(status==='shared'?'约会记录已分享':'约会记录已下载','success');
                trackEvent('导出圣诞约会记录');
            }
        }catch{onToast?.('导出失败，可在结局簿里再试。','error');}
    };
    const pending=d?.giftPending?4:d?.pending;
    const waiting=!!(d && !complete && !card && !interlude);
    const job=pending??(complete?5:d?.exchange?4:Math.max(0,(d?.episodes.length||1)-1));
    const chars=(i:number)=>i===4?d?.exchange?.words.join('').replace(/[\s*]/g,'').length||0:wordCount(d?.episodes[i]?.cards,i===5?complete:undefined);
    const status=d && (pending!==undefined ? requestNames[job]+'生成中 · 约 '+expectation(job)+' 字'+(d.giftPending&&d.pending!==undefined?' + 第四章':'') :
        !d.online ? (d.attempted.length?'已停止 · 本地继续':'离线约会') :
        requestNames[job]+' · '+chars(job)+' 字');
    const canStop=d?.online && !complete && (pending!==undefined||d.attempted.length<6);
    const shutOff=()=>{director.current?.stop();trackEvent('停止圣诞约会生成');};
    const head=reading?reading.finale.title:layer==='gallery'?'结局簿　'+found.length+' / 12':
        layer==='history'?'约会记录':layer==='usage'?'本局调用记录':layer==='resume'?'继续上次约会？':'还有五分钟就到圣诞节';
    const startCredits=(m:DateMemory)=>{
        if(!sound.muted&&!sound.musicPlaying)sound.toggleMusic();
        read(undefined);open(null);roll(m);
    };
    const stopCredits=()=>{
        if(sound.musicPlaying)sound.toggleMusic();
        after(credits);roll(undefined);
    };
    if(epilogue)return createPortal(<div className="xd-root"><AfterCredits final={epilogue} user={user.name} name={char.name}
        saveLine={lastLine=>{
            const memory={...epilogue,lastLine};
            if(view?.result?.id===epilogue.id)update({...view,result:memory});
            save({...book,routes:{...book.routes,[memory.ending]:memory}});
            after(undefined);
        }} close={()=>after(undefined)}/></div>,document.body);
    if (glass) return <ChristmasVigilSession char={char} user={user} apiConfig={apiConfig}
        sessionMode="glass" glassDrawing={book.glass} glassReply={d?.glassReply}
        onGlassReply={r=>{glassAnswer.current=r;}}
        onClose={()=>setGlass(false)} onToast={onToast}
        onPersistRecord={({replaySnapshot:{userPrayerText,userStrokes}})=>{
            const drawing={userPrayerText,userStrokes,reply:glassAnswer.current};
            const saved={...book,glass:drawing};
            onSave(saved);savedGlass.current=drawing;
            setBook(saved);setError(false);
        }}/>;
    const paintTogether=<button type="button" className="xd-link" data-date="glass" onClick={()=>{
        if(sound.musicPlaying) sound.toggleMusic();
        glassAnswer.current=undefined;
        setGlass(true);
    }}>一起画玻璃</button>;
    if(credits)return createPortal(<div className="xd-root"><Credits sample={!!sample} memory={credits} user={user.name} name={char.name} sound={sound} back={stopCredits}/></div>,document.body);

    return createPortal(<div className={'xd-root'+(d?' is-playing':'')} data-date-screen={complete?'result':waiting?'loading':d?'game':'cover'}>
        <SnowTown/>
        <header className="xd-top">
            <div className="xd-partner">
                {char.avatar?<TokenImg value={char.avatar} alt={char.name} className="xd-avatar"/>:<i>{char.name.slice(0,1)}</i>}
                <b>{char.name}</b>
            </div>
            {d && <button type="button" data-date="history" onClick={()=>open('history')}>前情</button>}
            <ChristmasSoundToggle muted={sound.muted} onToggle={sound.toggleMute}/>
            <button type="button" data-date="exit" aria-label="离开圣诞约会" onClick={close}>离开 ×</button>
        </header>
        {d&& <div className="xd-cost">
            <button type="button" data-date="usage" onClick={()=>open('usage')} aria-live="polite">
                {d.attempted.length?(sample?'模拟 ':'API ')+d.attempted.length+'/6':'0 次调用'} · {status}
                {pending===undefined && d.failed!==undefined && <strong> · 有补写</strong>} ﹀
            </button>
            {canStop && <button type="button" data-date="stop" onClick={shutOff}>{sample?'停止模拟':'停止调用'}</button>}
        </div>}
        {noSave && <button type="button" className="xd-err" onClick={()=>save(book)}>未能保存 · 重试</button>}
        {!d && <section className="xd-cover">
            <p>SULLY CINEMA　✦　CHRISTMAS</p>
            <h1>第六分钟</h1>
            <div className="xd-invite">{sample?.invite||'「还有五分钟，圣诞快乐。」'}<br/>这句话，你已经听了三遍。</div>
            <div className="xd-cover-actions">
                {book.draft && <button type="button" className="xd-main" data-date="resume" onClick={()=>open('resume')}>继续约会　·　{book.draft.history.length>=12?'尾声':(book.draft.history.length+1)+' / 12'}</button>}
                <button type="button" className={book.draft?'xd-link':'xd-main'} data-date="start" onClick={()=>open('start')}>
                    {book.draft?'重新约一次':sample?'和萨利赴约':'一起出门吧'}　→</button>
                <div className="xd-result-links">{paintTogether}<span aria-hidden="true">✧</span>
                    <button type="button" data-date="gallery" onClick={()=>open('gallery')}>结局簿　{found.length} / 12</button>
                </div>
            </div>
        </section>}
        {waiting && <section className="xd-loader" role="status">
            <div>✧</div><h2>{pending===5?'零点之后……':pending===0?'平安夜，23:55':'稍等，下一幕快好了'}</h2>
            <p>{char.name} 正在准备{pending===5?'今晚的结局':'接下来的剧情'}。</p>
            <p>{sample?'预写剧情模拟 · 0 次 API 调用':'这一轮预计 '+expectation(job)+' 字，按实际用量计费。'}</p>
        </section>}
        {d&&interlude&&<TreeScene key={interlude} run={d} name={char.name} sample={!!sample}
            paint={pending===undefined?paintTogether:null} onGive={(gift,ornament)=>{sound.triggerCandleHarmony();director.current?.give(gift,ornament);}}
            onOpen={()=>director.current?.unwrap()}/>}
        {d&&card&&<DatePaper key={d.history.length} card={card} run={d} name={char.name}
            paused={!!layer} choose={choose}/>}
        {complete && <section className="xd-result">
            <div className="xd-result-paper">
                <div className="xd-ribbon">✦　{complete.ending==='secret'?'真结局':complete.ending==='stay'?'隐藏结局':'结局 '+String(endingKeys.indexOf(complete.ending)+1).padStart(2,'0')}　✦</div>
                <h2>{complete.finale.title}</h2>
                <Reading>
                    <div className="sf-carry"><Lines name={char.name} items={complete.history.slice(-1).flatMap(t=>t.card.choices[t.pick].reaction)}/></div>
                    <Lines name={char.name} items={complete.finale.lines}/>
                    <div className="xd-after">散场后 · {char.name}<p>{complete.finale.message}</p>{complete.lastLine&&<p>你写下了　{complete.lastLine}</p>}</div>
                    <p className="xd-tail">{complete.ending==='secret'?'00:01 · 雪夜结束':'已收入结局簿 · '+found.length+' / 12'}</p>
                </Reading>
            </div>
            <div className="xd-result-links">
                <button type="button" onClick={()=>open('gallery')}>结局簿 {found.length}/12</button>
                <button type="button" data-date="export" onClick={()=>void exportText(complete)}>保存全文</button>
                {paintTogether}
                {complete.ending!=='secret'&&<button type="button" onClick={sound.toggleMusic}>{sound.musicPlaying?'停音乐':'八音盒'}</button>}
            </div>
            {complete.ending==='secret'&&<button className="xd-main" data-date="roll" onClick={()=>startCredits(complete)}>播放片尾　·　Silent Night　▶</button>}
            <button type="button" className={complete.ending==='secret'?'xd-link':'xd-main'} data-date="chat" disabled={toChat} onClick={()=>void finish()}>{toChat?'写入中…':sample?'看看萨利发来的私聊':'把约会卡片和消息带回私聊'}</button>
            <button type="button" className="xd-link" data-date="again" onClick={home}>再约一次</button>
        </section>}
        {layer && <dialog ref={modal} className="xd-modal" aria-label={head} onCancel={e=>{e.preventDefault();hide();}}
            onClick={e=>{if(e.target===e.currentTarget)hide();}}>
            <div><header><h2>{head}</h2><button type="button" aria-label="关闭" onClick={hide}>{reading?'返回':'×'}</button></header>
                <div className="xd-body" key={reading?.id||layer}>
                    {reading ? <Transcript turns={reading.history} name={char.name} final={reading}/> :
                    layer==='history' && d ? <Transcript run={d} turns={d.history} name={char.name} final={history}/> :
                    layer==='gallery'? <DateGallery old={old} book={book} read={read}/> :
                    layer==='usage'&&d ? <>
                        <p>{sample?'预写试玩 · 0 次 API 调用。':'已发起 '+d.attempted.length+' 次生成。服务商按实际用量计费，停止不能撤销已发出的请求。'}章节字数含两边的反应，和计费 token 不同。</p>
                        {requestNames.map((s,i)=>{
                            const source=i<4?d.episodes[i]?.source:i===4?d.giftSource:complete?.sources[5];
                            return <p className="xd-job" key={i}><span>{s}<small>约 {expectation(i)} 字{source?' · 实际 '+chars(i)+' 字':''}</small></span><b>{d.pending===i||(i===4&&d.giftPending)?'生成中':source==='online'?(sample?'模拟完成':'模型已生成'):
                                source==='local' ? d.attempted.includes(i)?'本地补写':'本地剧情':d.online?'尚未开始':'已停用'}</b></p>;
                        })}
                        {d.failed!==undefined && <p>有请求中断、超时或返回内容不完整。相应部分采用本地剧情，没有重试。</p>}
                    </> : <>
                        <p>和 {char.name} 在打烊前出门约会。左右划卡或点选，决定下一步去哪儿。时间如果倒退，留意有什么没变。</p>
                        {!held && book.draft && <p className="xd-warning">确认开始后，会替换未完成的这一局。已收集的结局保留。</p>}
                        {(held?.pending!==undefined||held?.giftPending) && <p>上次离开时没收到的那一段会用本地剧情补上，不会重复请求。</p>}
                        {sample && (!held || held.attempted.length>0) && <><p className="xd-hint">萨利 × 小满　·　虚构记忆试玩<br/>这是预写的分章模拟，不读你的聊天，0 次 API 调用。</p>
                            <details className="xd-hint"><summary>偷看一下萨利的糗事</summary>{sample.memories.map(s=><p key={s}>{s}</p>)}</details></>}
                        <p>四幕，每幕约 600–960 字，含两边反应。回礼另写约 100–200 字，结局约 350–650 字。</p>
                        {sample? null : ready && max>0 && (!held || held.online) ? <p>角色版{held?'还会':'会'}向你的对话模型发送角色资料、启用的记忆、世界书、最近至多 8 条可见私聊文本、本局选择、礼物和挂饰，{held?'再':''}调用最多 <b>{max} 次</b>。第一章开场生成，前三章做完第一次选择后提前写下一幕。放下礼物后会另调一次准备回礼，最后单独写结局。玻璃画不额外调用。长文本按服务商用量计费，可随时停止，已发出的请求仍可能收费。</p>
                            :<p>{ready?'本局将沿用已写好的内容。':'当前没有完整的对话 API 配置。'}离线游玩不会发出模型请求。</p>}
                    </>}
                </div>
                {(layer==='start'||layer==='resume') && <footer>
                    {ready && max>0 && (!held || held.online) && <button type="button" data-date="online" className="xd-main" onClick={()=>start(true)}>{sample?(held?'继续萨利的约会':'和萨利出门 · 不扣费'):('同意并'+(held?'继续':'开始')+' · 最多 '+max+' 次 API')}</button>}
                    <button type="button" data-date="offline" className="xd-secondary" onClick={()=>start(false)}>{held?'离线继续':sample?'直接玩 · 不模拟等待':'离线出发'} · 0 次调用</button>
                </footer>}
                {reading && <footer>
                    {reading.ending==='secret'&&reading.exchange&&<button data-date="replay" className="xd-main" onClick={()=>startCredits(reading)}>重看片尾　·　Silent Night</button>}
                    {!d&&<button type="button" className="xd-main" disabled={toChat} onClick={()=>void finish(reading)}>{sample?'看看散场后的私聊':'带回私聊 · 同一局只写入一次'}</button>}
                    <button type="button" className="xd-secondary" onClick={()=>void exportText(reading)}>保存这次约会的全文</button>
                </footer>}
            </div>
        </dialog>}
    </div>,document.body);
}
