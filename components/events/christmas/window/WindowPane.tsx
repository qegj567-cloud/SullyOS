import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    appendReplay, clearSheet, companion, endOf, isSheet, joinStamp, LIMIT_PER_LINE, openStamp,
    openingGesture, partnerLead, seed, single, stamp, startSize, stroke, undo, undoGroup, vacant, visible, writeText,
    type Sheet, type ReplayChoice,
} from './ink';
import { glassView,currentGlass } from './glassView';
import { clamp, dist, inks, type Color, type Half, type Pt, type XY } from './stencils';
import { frostBase, paintPane, painting, postcard } from './studio';
import './pane.css';

export { WindowAlbum } from './WindowAlbum';
export type PaneSound = 'knock'|'brush'|'stamp'|'chime';
export type WindowPaneProps = {
    mode:'fog'|'draw'|'solo'|'together'|'postcard'|'view';
    value:Sheet;
    original?:Sheet;
    onChange?:(value:Sheet,action:string)=>void;
    onBusy?:(busy:boolean)=>void;
    onOpen?:(how:'erase'|'add'|'open'|'miss', sheet:Sheet)=>void;
    name:string;
    motif?:string;
    paused?:boolean;
    replayOnMount?:boolean;
    extras?:React.ReactNode;
    linger?:boolean;
    onSound?:(cue:PaneSound)=>void;
};

type Tool='mist'|'pen'|'erase'|'stamp'|'text';
type Drawer='kit'|'history'|Tool|undefined;
type Gesture={
    id:number;
    points:Pt[];
    tool:Tool;
    erase:boolean;
    mist:boolean;
    at:number;
    width:number;
    color:Color;
};

function OldPicture({sheet,open,toggle,onBusy,locked}:{sheet:Sheet;locked:boolean;open:boolean;toggle:(show:boolean)=>void;onBusy?:(busy:boolean)=>void}) {
    const surface=useRef<HTMLCanvasElement>(null);
    const start=useRef<{id:number;y:number}>();
    const ignoreClick=useRef(false);
    const [rise,setRise]=useState(0);
    useEffect(()=>{
        surface.current?.getContext('2d')?.drawImage(postcard(painting(sheet)),0,0,100,100);
    },[sheet]);
    useEffect(()=>{
        if(!locked || !start.current) return;
        start.current=undefined;
        setRise(0);
        onBusy?.(false);
    },[locked,onBusy]);
    function finish(e:React.PointerEvent<HTMLButtonElement>) {
        if(e.pointerId!==start.current?.id) return;
        const lifted=start.current.y-e.clientY;
        start.current=undefined;
        setRise(0);
        onBusy?.(false);
        if(Math.abs(lifted)>14) {
            toggle(lifted>0);
            ignoreClick.current=true;
        }
    }
    return <button type="button" data-ink="history" className="wp-old" disabled={locked}
        aria-label={open?'收起旧画':'抽出旧画，重放单笔'} title={open?'收起旧画':'抽出旧画，重放单笔'} aria-expanded={open}
        style={{transform:'translateY('+rise+'px)'}}
        onPointerDown={e=>{
            if(!e.isPrimary || e.button!==0 || locked || start.current) return;
            start.current={id:e.pointerId,y:e.clientY};
            ignoreClick.current=false;
            e.currentTarget.setPointerCapture?.(e.pointerId);
            onBusy?.(true);
        }}
        onPointerMove={e=>{if(start.current?.id===e.pointerId) setRise(clamp(e.clientY-start.current.y,-40,10));}}
        onPointerCancel={finish} onLostPointerCapture={finish} onPointerUp={finish}
        onClick={e=>{if(!locked && (!ignoreClick.current || !e.detail)) toggle(!open);ignoreClick.current=false;}}>
        <canvas ref={surface} width={100} height={100} aria-hidden="true"/>
        <svg viewBox="0 0 12 8" width="12" height="8" aria-hidden="true"><path d={open?'M1 2 6 7 11 2':'M1 6 6 1 11 6'} stroke="currentColor" strokeWidth="1.6" fill="none" /></svg>
    </button>;
}

function useReducedMotion() {
    const [reduce,set]=useState(()=>typeof window!=='undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    useEffect(()=>{
        const q=window.matchMedia?.('(prefers-reduced-motion: reduce)');
        if(!q) return;
        const sync=()=>set(q.matches);
        q.addEventListener?.('change',sync);
        return ()=>q.removeEventListener?.('change',sync);
    },[]);
    return reduce;
}

export function WindowPane({mode,value,original,onChange,onBusy,onOpen,name,motif,paused=false,replayOnMount=false,onSound,extras,linger=false}:WindowPaneProps) {
    const fog=mode==='fog', readonly=mode==='view';
    const partner=mode==='draw'||mode==='together';
    const previous=useMemo(()=>original && (original.length ? original : seed()),[original]);
    const [drawer,show]=useState<Drawer>();
    const kit=useRef<HTMLButtonElement>(null);
    const toolPanel=useRef<HTMLDivElement>(null);
    const focusTray=useRef(false);
    const history=drawer==='history';
    const tools=!!drawer && !history;
    const [tool,setTool]=useState<Tool>(fog?'erase':'mist');
    const [ink,setInk]=useState<Color>(inks[0]);
    const [width,setWidth]=useState(.009);
    const [shape,setShape]=useState<Half>('星');
    const [text,setText]=useState('');
    const [contact,touch]=useState(false);
    const [status,say]=useState('');
    const [notice,warn]=useState('');
    const [cursor,setCursor]=useState<XY>();
    const view=()=>{
        const box=surface.current?.getBoundingClientRect();
        return box?.width&&box.height?glassView(box.width,box.height):currentGlass();
    };
    const space=()=>vacant(sheet,undefined,.34,view().safe);
    const [confirmClear,setConfirmClear]=useState(false);
    const reduced=useReducedMotion();
    const [playing,play]=useState(false);
    const surface=useRef<HTMLCanvasElement>(null);
    const frost=useRef<HTMLCanvasElement>();
    const active=useRef<Gesture>();
    const frame=useRef<number>();
    const opened=useRef(false);
    const current=useRef(value);
    const [local,setLocal]=useState(value);
    const sheet=onChange || readonly ? value : local;
    const [initial]=useState(()=>replayOnMount && !reduced ? (value[0]?.at || 0) : fog && !reduced && value.length===1 && value[0]?.source==='seed'
        ? 225 : endOf(value));
    const clock=useRef({elapsed:initial,base:performance.now(),running:!paused});
    const now=()=>{
        const c=clock.current;
        return Math.max(0,Math.round(c.elapsed+(c.running ? performance.now()-c.base : 0)));
    };
    const jump=(t:number)=>{
        clock.current.elapsed=t;
        clock.current.base=performance.now();
    };
    const draw=()=>{
        if(!surface.current || !frost.current) return;
        paintPane(surface.current,frost.current,current.current,now(),active.current);
    };
    const animate=()=>{
        if(frame.current!==undefined) cancelAnimationFrame(frame.current);
        const until=endOf(current.current);
        if(reduced || (readonly&&!replayOnMount)) jump(Math.max(now(),until));
        const tick=()=>{
            draw();
            if(clock.current.running && now()<until) {
                frame.current=requestAnimationFrame(tick);
            } else {
                frame.current=undefined;
                play(false);
            }
        };
        play(now()<until);
        tick();
    };
    useLayoutEffect(()=>{
        frost.current=frostBase(fog || (readonly && replayOnMount));
        setTool(fog?'erase':'mist');
        show(undefined);
        opened.current=false;
    },[fog,readonly,replayOnMount]);
    useLayoutEffect(()=>{
        current.current=sheet;
        const setActive=()=>{
            const t=now();
            clock.current={elapsed:t,base:performance.now(),running:!paused && !document.hidden};
            if(!clock.current.running && active.current) finish();
            animate();
        };
        setActive();
        document.addEventListener('visibilitychange',setActive);
        return ()=>{
            document.removeEventListener('visibilitychange',setActive);
            if(frame.current!==undefined) cancelAnimationFrame(frame.current);
            frame.current=undefined;
        };
    },[sheet,paused,reduced,readonly,fog,replayOnMount]);
    const oldMine=useMemo(()=>previous && single(previous,'me'),[previous]);
    const oldOther=useMemo(()=>previous && single(previous,'partner'),[previous]);
    const match=useMemo(()=>partner && openStamp(sheet,'me'),[sheet,partner]);
    const rubbed=fog && sheet.some(e=>e.by==='me');
    const undoable=useMemo(()=>!!undoGroup(sheet),[sheet]);
    const hasInk=useMemo(()=>visible(sheet).some(e=>e.kind!=='erase'),[sheet]);
    // A keyboard choice replaces the lower row. Move with that row rather
    // than dropping focus at the start of the whole evening.
    useLayoutEffect(()=>{
        if (!focusTray.current) return;
        focusTray.current=false;
        const firstControl=toolPanel.current?.querySelector<HTMLElement>('.wp-tray input, .wp-tray button:enabled');
        (firstControl || kit.current || surface.current)?.focus({preventScroll:true});
    },[drawer,tool]);
    const locked=paused||readonly||contact;
    const first=mode==='draw' && !previous;
    const main=first&&!linger&&!single(sheet,'partner')?(hasInk?'join':'lead'):undefined;
    function switchDrawer(next:Drawer) {
        show(next);
        setConfirmClear(false);
        say('');
        warn('');
    }
    function dismiss() {
        switchDrawer(undefined);
        kit.current?.focus({preventScroll:true});
    }

    function apply(next:Sheet,action:string,feedback='',sound?:PaneSound){
        if(!isSheet(next)) {
            warn('这张画已经很满了，可以先收好。');
            return false;
        }
        current.current=next;
        if(next!==sheet) {
            if(onChange) onChange(next,action);
            else setLocal(next);
        }
        if(sound) onSound?.(sound);
        setConfirmClear(false);
        if(drawer && toolPanel.current?.contains(document.activeElement)) focusTray.current=true;
        show(undefined);
        warn('');
        say(feedback);
        return true;
    }
    function repeat(who:ReplayChoice) {
        if(!previous || locked) return;
        const next=appendReplay(sheet,previous,who,now());
        apply(next,who,who==='all'?'整张旧画已铺开，撤销可回到刚才。':
            '重放了'+(who==='me'?'你的':name+'的')+'一笔。','chime');
    }
    function place(p:XY,selected:Tool,at:number) {
        if(selected==='stamp') {
            if(apply(stamp(sheet,shape,p,'me',at,undefined,view().safe),'stamp','擦出了半颗'+shape+'。','stamp')) setTool('mist');
        } else if(selected==='text') {
            if(!text.trim()){ warn('先写几个字，再轻点要放的位置。'); show('text'); return; }
            if(apply(writeText(sheet,text,p,at,view().safe),'text','字写好了。','stamp')) {
                setText('');
                setTool('mist');
            }
        }
    }
    function handle() {
        if(!fog||opened.current||locked) return;
        opened.current=true;
        onSound?.('knock');
        onOpen?.(openingGesture(current.current),current.current);
    }
    function finish() {
        const g=active.current;
        if(!g) return;
        active.current=undefined;
        touch(false);
        if(g.tool==='stamp'||g.tool==='text') {
            place(g.points[g.points.length-1],g.tool,g.at);
            onBusy?.(false);
            return;
        }
        const next=stroke(current.current,g.points,g.erase?'erase':'pen',g.at,g.color,g.width,g.mist);
        if(!apply(next,g.tool)) {draw();onBusy?.(false);return;}
        onBusy?.(false);
    }
    function begin(id:number,point:XY) {
        if(locked || active.current || (fog && opened.current)) return;
        const erase=tool==='erase';
        const mist=tool==='mist'||(fog&&erase);
        const size=view().width(erase?(fog?24:25):mist?10:width*340);
        active.current={id,at:now(),tool,erase,mist,width:size,color:ink,points:[{...point,t:0}]};
        touch(true);
        onBusy?.(true);
        if(mist||tool==='pen'||erase) onSound?.('brush');
        draw();
    }
    function pointer(e:React.PointerEvent<HTMLCanvasElement>) {
        const rect=e.currentTarget.getBoundingClientRect();
        return glassView(rect.width,rect.height).point(e.clientX-rect.left,e.clientY-rect.top);
    }
    function move(e:React.PointerEvent<HTMLCanvasElement>) {
        const g=active.current;
        if(g?.id!==e.pointerId) return;
        const p=pointer(e), last=g.points[g.points.length-1];
        if (dist(p,last)<.0014) return;
        const pt={...p,t:Math.max(now()-g.at,last.t)};
        if (g.points.length>=LIMIT_PER_LINE) {
            // Preserve both ends for very long continuous gestures.
            g.points=g.points.filter((_,i)=>i%2===0||i===LIMIT_PER_LINE-1);
        }
        g.points.push(pt);
        if(g.mist) onSound?.('brush');
        if(g.mist||g.tool==='pen'||g.erase) draw();
    }
    function release(e:React.PointerEvent<HTMLCanvasElement>) {
        if(active.current?.id!==e.pointerId) return;
        if(e.type==='pointerup') move(e);
        finish();
    }
    function key(e:React.KeyboardEvent<HTMLCanvasElement>) {
        if(locked) return;
        const p=cursor || {x:.5,y:.45};
        if(e.key==='Enter'||e.key===' ') {
            e.preventDefault();
            const {width,height}=surface.current!.getBoundingClientRect();
            begin(-1,view().point(p.x*width,p.y*height)); finish(); return;
        }
        if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        setCursor({x:clamp(p.x+(e.key==='ArrowRight'?.035:e.key==='ArrowLeft'?-.035:0)),
            y:clamp(p.y+(e.key==='ArrowDown'?.035:e.key==='ArrowUp'?-.035:0))});
    }

    const button=(id:Tool,label:string,path:string)=>
        <button key={id} type="button" data-ink={id} disabled={locked} aria-pressed={tool===id}
            onClick={e=>{focusTray.current=!e.detail;setTool(id);switchDrawer(fog||id==='mist'?undefined:id);}}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
            {label}
        </button>;
    const fingerIcon='M8 12V4a1.8 1.8 0 0 1 3.6 0v6-1a1.7 1.7 0 0 1 3.4 0v1a1.7 1.7 0 0 1 3.4 0v1a1.7 1.7 0 0 1 3.4 0v4c0 4-2.5 7-7 7h-1c-3 0-4.6-1.2-6-3L3 13.6c-1.6-2 1-4.1 3-2.4l2 2.2V12';
    const penIcon='M5 15 16 4Q20 1 21 7L9 19 3 21Z M14 6 18 10M5 15 9 19';
    const wipeIcon='M3 15 12 4Q13 3 15 4L21 10 12 20H8ZM8 10 16 17M10 20H22';
    function invite(action:'join'|'lead'|'complete') {
        if(action==='complete') return <button type="button" data-ink="complete" disabled={locked}
            onClick={()=>apply(joinStamp(sheet,now()),'stamp','你把图章接完整了。','stamp')}>我来补齐</button>;
        if(action==='lead') return <button type="button" data-ink="lead" disabled={locked}
            onClick={()=>apply(partnerLead(sheet,now(),view().safe),'lead',name+' 留下半颗星。','chime')}>
            {mode==='together'?'请画半颗星':'请你先画'}
        </button>;
        return <button type="button" data-ink="join" disabled={locked}
            onClick={()=>apply(companion(sheet,motif,now(),view().safe),'join',name+' 添了一笔。','chime')}>接一下</button>;
    }
    const skip=<button type="button" disabled={paused||contact} data-ink="skip"
        onClick={()=>{jump(endOf(sheet)); animate();}}>跳过动画</button>;
    const toolName={mist:'指尖擦雾',pen:'彩笔',erase:'补雾',stamp:'图章',text:'写字'}[tool];
    const submenu=tools && drawer!=='kit';
    return <section className="wp-pane" data-pane={mode} data-tool={tool} data-drawing={contact}
        onKeyDown={e=>{
            if(e.key==='Escape' && drawer && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                dismiss();
            }
        }} aria-label={fog?'雾窗':'玻璃画'}>
        <div className="wp-glass">
            <canvas ref={surface} width={startSize} height={startSize} data-ink="glass"
                role={readonly?'img':'button'} tabIndex={readonly?-1:0}
                aria-label={readonly?'窗上的旧画':(fog?'雾窗，':'玻璃窗，')+(fog && tool==='erase'?'擦雾':toolName)+'，方向键选位置，回车落笔'}
                onPointerDown={e=>{
                    if(!e.isPrimary || e.button!==0 || locked || active.current) return;
                    e.preventDefault();
                    setCursor(undefined);
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    begin(e.pointerId,pointer(e));
                }} onPointerMove={move} onPointerUp={release} onPointerCancel={release}
                onLostPointerCapture={release} onKeyDown={key} onBlur={()=>setCursor(undefined)}
                onContextMenu={e=>{if(!readonly) e.preventDefault();}}/>
            {cursor&&<span className="wp-aim" aria-hidden="true" style={{left:cursor.x*100+'%',top:cursor.y*100+'%'}}/>}
            {first && !linger && !sheet.length && !contact && !drawer && tool==='mist' && <span className="wp-hint">用指尖在雾上画</span>}
            {fog&&!rubbed&&<>
                {!contact && <span className="wp-hint">{tool==='erase'?'用手指擦开雾':'在雾上添一笔'}</span>}
                <button type="button" className="wp-handle" data-ink="open" onClick={handle} disabled={locked} aria-label="转动把手开窗">
                    <svg viewBox="0 0 40 72" aria-hidden="true">
                        <path fill="#855529" d="M20 1 33 10V59L20 71 7 59V10Z"/>
                        <path fill="#d9a359" d="M20 3 31 11V58L20 68 9 58V11Z"/>
                        <path fill="#946431" d="M20 8 27 14V54L20 62 13 54V14Z"/>
                        <circle cx="20" cy="20" r="10" fill="#6f401c"/>
                        <circle cx="20" cy="18" r="9" fill="#ecc482"/>
                        <path fill="#825426" d="M14 18Q20 11 27 17L29 50Q31 60 21 60Q11 60 13 50Z"/>
                        <path fill="#f6d39d" d="M14 18Q19 13 24 17L26 49Q29 57 19 57Q10 57 13 49Z"/>
                        <path fill="#c48b46" d="M20 15Q25 15 25 20L26 49Q29 55 20 57Z"/>
                    </svg>
                    <span>开窗</span>
                </button>
            </>}
        </div>
        {readonly ? playing && <div className="wp-past">
            <span>重看旧笔迹</span>{skip}
        </div> : fog ?
            <div className="wp-first">
                {rubbed ? <button type="button" className="wp-visit" data-ink="open" disabled={locked} onClick={handle}>开窗，去登记处 <span aria-hidden="true">→</span></button> :
                    tool==='erase'?button('mist','添一笔',fingerIcon):button('erase','改擦雾',wipeIcon)}
            </div> :
        <div className="wp-tools" ref={toolPanel} data-drawer={drawer || 'closed'}>
            <div className="wp-rail">
                <button type="button" disabled={locked} data-ink="kit" ref={kit} aria-expanded={tools}
                    aria-label={submenu?'返回画具':(tools?'收起画具':'打开画具')+'，当前'+toolName}
                    onClick={e=>{focusTray.current=!e.detail;switchDrawer(drawer==='kit'?undefined:'kit');}}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
                        stroke={tools?'currentColor':tool==='pen'?ink:'currentColor'} strokeWidth="1.75"
                        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d={submenu?'M15 5 8 12 15 19':tools?'M6 6 18 18M18 6 6 18':tool==='erase'?wipeIcon:tool==='mist'?fingerIcon:penIcon}/>
                    </svg>
                    {tools || tool==='pen' || tool==='mist'?'画具':toolName}
                </button>
                {undoable&&<button type="button" data-ink="undo" disabled={locked}
                    onClick={()=>apply(undo(sheet,now()),'undo','撤回了上一步。')}>撤销</button>}
                <div className="wp-turn">
                    {playing ? skip : !drawer && <>
                        {main && invite(main)}
                        {previous && mode==='solo' && !sheet.length &&
                            <button type="button" data-ink="all" disabled={locked}
                                onClick={()=>repeat('all')}>重放整张</button>}
                    </>}
                </div>
                {previous && mode!=='postcard' && (drawer==='kit'||history) &&
                    <OldPicture locked={locked} sheet={previous} open={history}
                        toggle={open=>switchDrawer(open?'history':undefined)} onBusy={onBusy}/>}
            </div>
            {drawer==='kit'&&(partner||extras||previous)&&<div className="wp-tray wp-extras" onClick={e=>{
                if((e.target as HTMLElement).closest('button'))switchDrawer(undefined);
            }}>
                {mode==='draw' && invite(hasInk?'join':'lead')}
                {partner && match && invite('complete')}
                {previous && mode!=='postcard' && <button type="button" data-ink="all" disabled={locked} onClick={()=>repeat('all')}>重放整张</button>}
                {extras}
            </div>}
            {history && previous && <div className="wp-tray wp-history">
                <button type="button" disabled={locked||!oldMine} data-ink="me" onClick={()=>repeat('me')}>我的一笔</button>
                <button type="button" disabled={locked||!oldOther} data-ink="partner" onClick={()=>repeat('partner')}>对方一笔</button>
            </div>}
            {drawer==='kit' && <div className="wp-tray wp-palette">
                {button('mist','擦雾',fingerIcon)}
                {button('pen','彩笔',penIcon)}
                {button('erase','补雾',wipeIcon)}
                {button('stamp','图章','M9 13C10 10 5 5 9 3Q12 1 15 4C19 5 14 10 15 13M7 13H17Q21 13 21 18H3Q3 13 7 13M5 21H19')}
                {button('text','写字','M4 7V4H20V7M12 4V20M8 20H16')}
            </div>}
            {drawer==='pen' && <div className="wp-tray wp-swatches">
                {inks.map((color,i)=><button key={color} type="button" aria-label={['奶油白','冰蓝','莓粉','杉青','蜂蜜金'][i]}
                    disabled={locked} aria-pressed={ink===color} style={{color}} onClick={()=>setInk(color)}><i/></button>)}
                <button type="button" disabled={locked} className="wp-weight" aria-label="切换笔宽"
                    onClick={()=>setWidth(width===.009?.017:width===.017?.005:.009)}>
                    <i style={{height:Math.round(width*340)}}/>{width===.009?'中':width===.017?'粗':'细'}
                </button>
            </div>}
            {drawer==='erase' && <div className="wp-tray wp-assist">
                {confirmClear ? <button type="button" disabled={locked} onClick={()=>setConfirmClear(false)}>取消</button> :
                    <button type="button" disabled={locked} data-ink="mist"
                        onClick={()=>{setTool('mist');dismiss();}}>换回擦雾</button>}
                <button type="button" data-ink="clear" disabled={locked||!hasInk}
                    onClick={()=>{if(!confirmClear) setConfirmClear(true);
                        else if(apply(clearSheet(sheet,now()),'clear','玻璃又起雾了，可以撤销。')) setTool('mist');}}>
                    {confirmClear?'确定重新起雾':'整面重新起雾'}
                </button>
            </div>}
            {drawer==='stamp' && <div className="wp-tray wp-assist">
                {(['星','心'] as const).map(v=><button type="button" key={v} disabled={locked} aria-pressed={v===shape}
                    onClick={()=>setShape(v)}>半颗{v}</button>)}
                <button type="button" data-ink="place" disabled={locked} onClick={()=>place(space(),'stamp',now())}>帮我盖</button>
            </div>}
            {drawer==='text' && <div className="wp-tray wp-type">
                <input value={text} maxLength={20} aria-label="玻璃题字" placeholder="写好后轻点窗面" disabled={paused}
                    onChange={e=>setText(e.target.value)} onKeyDown={e=>{
                        if(e.key==='Enter' && !e.nativeEvent.isComposing && e.keyCode!==229 && !locked) {
                            e.preventDefault(); place(space(),'text',now());
                        }
                    }}/>
                <button type="button" data-ink="place" disabled={locked || !text.trim()} onClick={()=>place(space(),'text',now())}>写上去</button>
            </div>}
            <span className={notice?'wp-notice':'wp-audio'} role="status" aria-live="polite">{notice || status}</span>
        </div>}
    </section>;
}
