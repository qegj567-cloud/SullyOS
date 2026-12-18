import {chooseIdleAct,nextIdleTurn,type IdleSlot} from '../../utils/desktopPet/idleMotion';
import {BUILTIN_SULLY_ID} from '../../utils/sullyIdentity';
import {usePetLooks} from '../../utils/desktopPet/usePetLooks';
import {usePetConcert} from './usePetConcert';
import {mayObserve,observationDelay,observerIds} from '../../utils/desktopPet/observation';
import {isSelfPet,selfPetCharacter} from '../../utils/desktopPet/self';
import {outingName} from '../../utils/desktopPet/raising';
import PetCardMenu from './PetCardMenu';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {useOS} from '../../context/OSContext';
import {AppID, type CharacterProfile} from '../../types';
import {changePets, usePetSettlement} from '../../utils/desktopPet/store';
import {
    feed,
    MAX_PET_SCALE,
    MIN_PET_SCALE,
    pat,
    record,
    resolvePetScalePx,
    resolvePetTheme,
    resolveRoamMode,
    setPetScalePx,
    stagePet,
    touchRecentPet,
    type Line,
    type Motion,
    type PetState,
} from '../../utils/desktopPet/state';
import {createLocalId} from '../../utils/localId';
import {localReaction} from '../../utils/desktopPet/localReactions';
import {useLocalChatter} from '../../utils/desktopPet/useLocalChatter';
import {petChat, openPetChat, petEvent, visitCare, savePetCard} from '../../utils/desktopPet/actions';
import {appLabel, blocked, comment} from '../../utils/desktopPet/commentary';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {PaperSkiff} from './PetSailing';
import PetFigure from './PetFigure';
import {PetEnsemble,type PetPerformance} from './PetEnsemble';
import {loadPetRuntime,segmentedProject,type PetAct} from '../../utils/desktopPet/runtime';
import {capturePetView,type PetViewMode} from '../../utils/desktopPet/view';
import './desktopPet.css';

const TRICK_ACTIONS: ReadonlyArray<{id: Motion; label: string; reaction?: 'hello' | 'dance' | 'sleepy' | 'observe' | 'pout'}> = [
    {id: 'wave', label: '打招呼', reaction: 'hello'},
    {id: 'cheer', label: '撒花'},
    {id: 'dance', label: '跳舞', reaction: 'dance'},
    {id: 'sleepy', label: '打盹', reaction: 'sleepy'},
    {id: 'observe', label: '偷看', reaction: 'observe'},
    {id: 'pout', label: '炸毛', reaction: 'pout'},
];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
// The three-person scene spans 788 drawing units across 3.5 size settings.
const liveSize = (size: number) => size * 1.05;
const drawingUnit = (size: number) => liveSize(size) * 3.5 / 788;

// Limit hit testing to actual bars in the foreground phone. A launcher can
// stay mounted behind an app, and transient pet controls must not be ledges.
function bottomBar(travel: HTMLElement,field=travel.getBoundingClientRect()) {
    const shell=travel.closest('.sully-phone-shell') || document;
    // The chat toolbar wraps the whole expanding panel. Its top edge
    // remains the ledge even when the panel occupies most of a short screen.
    const composer=shell.querySelector('[data-app-entered="chat"] .sully-chat-inputbar,[data-app-entered="group_chat"] .sully-chat-inputbar');
    if(composer){
        const box=composer.getBoundingClientRect();
        if(box.width && box.height && box.bottom>field.top && box.top<field.bottom)return {element:composer,box};
    }
    const foreground=shell.querySelector('[data-app-entered]') || shell;
    const bars=new Set<Element>();
    const dock=foreground.querySelector('[data-launcher-kind="dock"]')?.parentElement;
    if(dock)bars.add(dock);
    foreground.querySelectorAll('.sully-chat-inputbar, nav, footer, [role="navigation"], [role="tablist"], [role="toolbar"], [data-pet-ledge], .bottom-0').forEach(el=>bars.add(el));
    for(const el of bars){
        if(el.closest('.pet-stage,[hidden],[inert],[aria-hidden="true"]'))continue;
        const box=el.getBoundingClientRect();
        const input=el.matches('.sully-chat-inputbar,[data-pet-ledge]');
        // A real four-icon Dock can be much narrower than a landscape viewport.
        const marked=el===dock || el.hasAttribute('data-pet-ledge');
        if(box.width<=0 || (!marked && box.width<field.width*.42) || box.height<25 || box.height>field.height*.32 ||
           box.top<field.top+field.height*(input ? .27 : .62) || box.top>=field.bottom ||
           (!input && field.bottom-box.bottom>80) || box.right<field.left || box.left>field.right)continue;
        const y=Math.min(field.bottom-1,box.top+box.height/2);
        const visible=[.5,.22,.78].some(r=>{
            const target=document.elementsFromPoint(box.left+box.width*r,y).find(node=>!node.closest('.pet-stage'));
            return target && el.contains(target);
        });
        if(visible)return {element:el,box};
    }
}

const DOCK_DRAG_SLOP = 5;
const STANDING_Y = .92;
const fromRight = (x:number) => x > .5;
const belowActor = (y:number) => y < .26;
type PetDrag = {id: string; x: number; y: number; edgeDock: boolean};
type DragPreview = {actor: HTMLElement; point: PetDrag};

function revealActor(actor:HTMLElement,offset:string){
    return actor.animate?.([{translate:offset},{translate:'0 0'}],{duration:135,easing:'ease-out'});
}

// Move only the lifted actor between React commits. The separate CSS
// translate used when pulling a pet out of a dock still composes with this.
function moveLiftedPet({actor,point}:DragPreview, anchor:PetDrag, spanX:number, spanY:number, previous?:PetDrag) {
    actor.style.transform = `translate3d(${(point.x-anchor.x)*spanX}px, ${(point.y-anchor.y)*spanY}px, 0)`;
    if(previous?.edgeDock!==point.edgeDock)actor.closest('.pet-stage')?.classList.toggle('pet-edge-hint',point.edgeDock);
    if(!previous || fromRight(previous.x)!==fromRight(point.x) || belowActor(previous.y)!==belowActor(point.y)){
        const balloon=actor.querySelector('.pet-balloon');
        balloon?.classList.toggle('from-right',fromRight(point.x));
        balloon?.classList.toggle('below',belowActor(point.y));
    }
}

export default function Stage({state: saved}: {state: PetState}) {
    const os = useOS();
    const locked = os.isLocked;
    // Drops can be acknowledged separately. Keep each position and side dock
    // visible until that companion's record catches up.
    const [drops,setDrops]=useState<PetDrag[]>([]);
    useLayoutEffect(()=>{
        setDrops(prev=>{
            if(!prev.length)return prev;
            if(locked)return [];
            const next=prev.filter(({id,x,y,edgeDock})=>{
                if(!saved.active.includes(id))return false;
                const home=saved.pets[id];
                return home?.x!==x || home.y!==y || !!home.peek!==edgeDock;
            });
            return next.length===prev.length ? prev : next;
        });
    },[saved,locked]);
    useEffect(()=>{
        if(!drops.length)return;
        // Another tab can supersede a position before it is read back.
        const timer=window.setTimeout(()=>setDrops([]),3000);
        return ()=>window.clearTimeout(timer);
    },[drops]);
    // Present the free-standing pose immediately, even with a slow save.
    // Only override the exact docked records until the store catches up.
    const [leaving,setLeaving]=useState<{app:AppID;ids:string[]}>();
    const state=React.useMemo(()=>{
        if(locked || (!drops.length && !leaving))return saved;
        const pets={...saved.pets};
        for(const drop of drops){
            if(!saved.active.includes(drop.id) || !pets[drop.id])continue;
            pets[drop.id]={...pets[drop.id],x:drop.x,y:drop.y,peek:drop.edgeDock};
        }
        if(leaving?.app===os.activeApp){
            for(const id of leaving.ids)if(pets[id]?.y===1 && !pets[id].peek)pets[id]={...pets[id],y:STANDING_Y};
        }
        return {...saved,pets};
    },[drops,leaving,locked,os.activeApp,saved]);
    useEffect(()=>{
        if(leaving && (locked || leaving.app!==os.activeApp ||
            !leaving.ids.some(id=>saved.active.includes(id) && saved.pets[id]?.y===1 && !saved.pets[id].peek)))setLeaving(undefined);
    },[leaving,locked,os.activeApp,saved]);
    const cast=React.useMemo(()=>state.active.map(id=>isSelfPet(id)?selfPetCharacter(os.userProfile):os.characters.find(c=>c.id===id))
        .filter((c):c is CharacterProfile=>!!c),[state.active,os.characters,os.userProfile]);
    const {characters,loading:loadingLook}=usePetLooks(cast,{liveOnly:true,stillIds:state.stillIds});
    const chars=React.useMemo(()=>characters.map(c=>stagePet(c,state)),[characters,state]);
    const [menu, setMenu] = useState('');
    const [showTricks, setShowTricks] = useState(false);
    const [catalogue,setCatalogue]=useState<PetAct[]>([]);
    const [performance,setPerformance]=useState<PetPerformance|null>(null);
    const segmentedCount=chars.filter(segmentedProject).length;
    const canMeet=segmentedCount>=2;
    useEffect(()=>{
        if(locked || catalogue.length || (!segmentedCount && !(showTricks && menu)))return;
        let live=true;
        void loadPetRuntime().then(runtime=>runtime.listPetActions()).then(list=>{if(live)setCatalogue(list);})
            .catch(()=>{if(live && showTricks)os.addToast('动作暂时无法载入','error');});
        return ()=>{live=false;};
    },[locked,showTricks,menu,segmentedCount,catalogue.length]);
    const [line, setLine] = useState<Line | null>(null);
    const [reply, setReply] = useState(false);
    const [busy, setBusy] = useState(false);
    const [keyboard, setKeyboard] = useState(false);
    const [drag, setDrag] = useState<PetDrag | null>(null);
    const [action, setAction] = useState<{id: string; motion: Motion | string; seq: number; snack: number | null; timedByPlayer?:boolean}>({
        id: '',
        motion: 'idle',
        seq: 0,
        snack: null,
    });
    const [roamPos, setRoamPos] = useState<Record<string, {x: number; y: number; walking?: boolean}>>({});
    const roaming=useRef(roamPos);roaming.current=roamPos;
    const [facing, setFacing] = useState<Record<string, number>>({});

    const area = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const reveal = useRef<Animation>();
    const touch = useRef<{
        id: string;
        pointer: number;
        x: number;
        y: number;
        dock: 'left' | 'right' | 'bottom' | null;
        spanX: number;
        spanY: number;
        scale: number;
        bottomLimit: number;
        revealOffset?: string;
        lifted?: boolean;
        preview?: DragPreview;
        originX: number;
        originY: number;
        width: number;
        crown: boolean;
        mode: 'press' | 'pet' | 'lift' | 'menu' | 'cancelled';
        lastX: number;
        dir: number;
        reversals: number;
    } | null>(null);
    // The first commit installs the lift pose. Start both halves of the
    // pull-out together, even when several moves arrived before this commit.
    useLayoutEffect(()=>{
        const t=touch.current;
        if(!t?.preview || !drag || t.id!==drag.id)return;
        const {actor}=t.preview;
        t.lifted=true;
        moveLiftedPet(t.preview,drag,t.spanX,t.spanY);
        reveal.current?.cancel();
        reveal.current=t.revealOffset ? revealActor(actor,t.revealOffset) : undefined;
        const stage=actor.closest('.pet-stage');
        return ()=>{
            actor.style.removeProperty('transform');
            stage?.classList.remove('pet-edge-hint');
        };
    },[drag]);

    const holdTimer = useRef<number | undefined>(undefined);
    function cancelHold() {
        window.clearTimeout(holdTimer.current);
        holdTimer.current = undefined;
    }
    const timers = useRef(new Set<number>());
    const request = useRef<AbortController | null>(null);
    const latest = useRef({state, locked, app: os.activeApp, partner:os.activeCharacterId, user:os.userProfile});
    latest.current = {state, locked, app: os.activeApp, partner:os.activeCharacterId, user:os.userProfile};

    usePetSettlement(locked ? null : saved);

    const menuAnchor=useRef<HTMLButtonElement|null>(null);
    function openMenu(id:string,button:HTMLButtonElement){
        menuAnchor.current=button;

        setMenu(id);
    }
    const scalePx = resolvePetScalePx(state);
    const roamMode = resolveRoamMode(state);
    const theme = resolvePetTheme(state);
    const inChat=os.activeApp===AppID.Chat || os.activeApp===AppID.GroupChat;
    const compactStage = keyboard || chars.every(c=>state.pets[c.id]?.peek);
    const measureLedge=useRef<(() => void) | null>(null);
    const alignPose=React.useCallback(()=>measureLedge.current?.(),[]);
    const lastBar=useRef<Element>();

    useLayoutEffect(()=>{
        const travel=area.current;
        if(!travel || (!locked && os.activeApp===AppID.DesktopPet))return;
        if(!travel.querySelector('[data-ledge="bottom"]')){
            lastBar.current=undefined;
            travel.removeAttribute('data-awaiting-bar');
        }
        if(!travel.querySelector('.pet-at[data-ledge]')){
            travel.removeAttribute('data-changing-app');
            travel.querySelectorAll('[data-on-surface]').forEach(el=>el.removeAttribute('data-on-surface'));
            return;
        }
        let raf=0;
        let confirmMissing=0;
        let currentBar:Element|undefined;
        let followsMessage=false;
        // Message scrolling does not move the composer. Keep observing the
        // composer's size, keyboard and viewport independently.
        const inMessageList=(target:EventTarget|null)=>!followsMessage && currentBar?.isConnected &&
            currentBar.matches('.sully-chat-inputbar') && target instanceof Element && !!target.closest('.sully-chat-messages');
        const onScroll=(event:Event)=>{if(!inMessageList(event.target))schedule();};
        const schedule=()=>{if(!raf)raf=requestAnimationFrame(attach);};
        const shell=travel.closest('.sully-phone-shell');
        const resize=new ResizeObserver(()=>measureNow());
        const attach=()=>{
            raf=0;
            // Wait through both lazy app entry and the optional character
            // reveal. Never use the bottom of the viewport as an interim rail.
            const page=shell?.querySelector<HTMLElement>('[data-app-entered="'+os.activeApp+'"]');
            const entering=!locked && shell && (!page ||
                (os.activeApp===AppID.Chat && shell.querySelector('[data-character-entry]')));
            travel.toggleAttribute('data-changing-app',!!entering);
            if(entering)return;
            const field=travel.getBoundingClientRect();
            if(!field.height || !travel.clientHeight)return;
            const scale=field.height/travel.clientHeight;
            let surface=locked ? undefined : bottomBar(travel,field);
            // A dialog can obscure a bar without removing it. Keep the last
            // rail, but still clear obsolete anchors on actors being lifted.
            if(!surface && !locked && lastBar.current && page?.contains(lastBar.current)){
                const box=lastBar.current.getBoundingClientRect();
                if(box.height && box.width && box.top<field.bottom && box.bottom>field.top)surface={element:lastBar.current,box};
            }
            const bar=surface?.element;
            lastBar.current=bar;
            const missing=!bar && page && !locked && !document.hidden && os.activeApp!==AppID.Launcher &&
                travel.querySelector('[data-ledge="bottom"]');
            travel.toggleAttribute('data-awaiting-bar',!!missing);
            if(!missing){
                cancelAnimationFrame(confirmMissing);
                confirmMissing=0;
            }else if(page && !confirmMissing && !leaving){
                // Allow an entering app's children to finish layout before
                // changing any saved position.
                confirmMissing=requestAnimationFrame(()=>{
                    confirmMissing=0;
                    if(document.hidden || !page.isConnected)return;
                    if(bottomBar(travel)){schedule();return;}
                    const ids=state.active.filter(id=>state.pets[id]?.y===1 && !state.pets[id].peek && id!==drag?.id);
                    if(!ids.length)return;
                    setLeaving({app:os.activeApp,ids});
                    // A fast app switch can beat the original Dock write.
                    // Retain its horizontal position through both transactions.
                    setDrops(prev=>prev.length ? prev.map(drop=>ids.includes(drop.id)?{...drop,y:STANDING_Y}:drop) : prev);
                    setRoamPos(prev=>{
                        const next={...prev};
                        for(const id of ids)next[id]={x:state.pets[id].x,y:STANDING_Y};
                        return next;
                    });
                    void changePets(s=>{
                        if(latest.current.locked || latest.current.app!==os.activeApp)return;
                        for(const id of ids)if(s.active.includes(id) && s.pets[id]?.y===1 && !s.pets[id].peek)s.pets[id].y=STANDING_Y;
                    }).catch(err=>os.addToast(err.message,'error'));
                });
            }
            if(currentBar!==bar){
                if(currentBar)resize.unobserve(currentBar);
                if(bar)resize.observe(bar,{box:'border-box'});
                currentBar=bar;
            }
            const rail=surface?.box;
            let bubble:DOMRect|undefined;
            followsMessage=false;
            for(const actor of travel.querySelectorAll<HTMLElement>('.pet-at')){
                const pose=actor.dataset.ledge;
                if(!pose){delete actor.dataset.onSurface;continue;}
                const canvas=Number(actor.dataset.canvas);
                const svg=actor.querySelector<SVGSVGElement>('svg[data-puppet]');
                const resting=Number(svg?.dataset.ledge);
                const dock=pose==='bottom';
                const ground=Number(svg?.dataset.ground || (svg ? .93 : 1));
                const hanging=pose==='hang';
                if(pose==='prop' && !resting){delete actor.dataset.onSurface;continue;}
                let box=rail;
                if(pose==='lieBubble'){
                    if(!followsMessage){
                        followsMessage=true;
                        const messages=shell?.querySelector('.sully-chat-messages');
                        if(messages){
                            const viewport=messages.getBoundingClientRect();
                            const nodes=messages.querySelectorAll('.sully-chat-message-content');
                            for(let i=nodes.length-1;i>=0;i--){
                                const rect=nodes[i].getBoundingClientRect();
                                if(rect.top>=viewport.top && rect.top<viewport.bottom){bubble=rect;break;}
                            }
                        }
                    }
                    box=bubble || rail;
                }
                const imageDock=dock && !svg;
                const fraction=hanging?1:imageDock ? (actor.hasAttribute('data-peeking') ? .68 : .32) : resting || (dock ? .48 : ground);
                const top=hanging?0:((box?.top??field.bottom)-field.top)/scale-canvas*fraction;
                let left=actor.style.left;
                if(box && (pose==='hideChat'||pose==='lieBubble')){
                    const center=box.left+box.width*(pose==='hideChat'? .24+Number(actor.dataset.index)*.23:.55);
                    left=Math.max(0,Math.min(travel.clientWidth-actor.offsetWidth,(center-field.left)/scale-actor.offsetWidth/2))+'px';
                }
                actor.style.setProperty('--ledge-left',left);
                actor.style.setProperty('--ledge-top',top+'px');
                // Restrict a tucked actor to the exposed head. The input bar and Dock
                // remain clickable even where the detached paws overlap them.
                const hit=dock ? Math.max(44,Math.min(canvas*fraction,canvas*(actor.hasAttribute('data-peeking') ? .48 : .255))) : 0;
                actor.style.setProperty('--dock-pad',dock?canvas*fraction-hit+'px':'0px');
                actor.style.setProperty('--ledge-hit-height',(dock?hit:Math.min(1,fraction+(resting ? .05 : 0))*canvas)+'px');
                if(!actor.hasAttribute('data-on-surface'))actor.dataset.onSurface='';
            }
        };
        const measureNow=()=>{cancelAnimationFrame(raf);attach();};
        // A child's async rig can finish without rerendering this stage. Use
        // its actual ledge before paint rather than a frame at the estimate.
        measureLedge.current=measureNow;
        attach();schedule();
        resize.observe(travel);
        // The SVG and the active app's bottom bar can mount after the stage.
        // Do not watch the animated paths or the inline positions we write above.
        const observer=new MutationObserver(records=>{
            if(records.some(r=>r.type==='attributes' ? r.attributeName==='data-app-entered' || r.target instanceof SVGSVGElement :
                !(r.target instanceof SVGElement) && !inMessageList(r.target) && (!(r.target instanceof Element) || !r.target.closest('.pet-stage') || r.target.closest('.pet-vector'))))schedule();
        });
        observer.observe(travel.closest('.sully-phone-shell')||travel,{childList:true,subtree:true,attributeFilter:['data-ledge','data-ground','data-app-entered']});
        document.addEventListener('scroll',onScroll,true);
        document.addEventListener('visibilitychange',schedule);
        document.addEventListener('transitionend',schedule,true);
        window.visualViewport?.addEventListener('resize',schedule);
        window.visualViewport?.addEventListener('scroll',schedule);
        return ()=>{
            measureLedge.current=null;
            cancelAnimationFrame(raf);cancelAnimationFrame(confirmMissing);resize.disconnect();observer.disconnect();
            document.removeEventListener('scroll',onScroll,true);
            document.removeEventListener('visibilitychange',schedule);
            document.removeEventListener('transitionend',schedule,true);
            window.visualViewport?.removeEventListener('resize',schedule);
            window.visualViewport?.removeEventListener('scroll',schedule);
        };
    },[locked,keyboard,os.activeApp,os.activeCharacterId,action,drag?.id,state.active.join('|'),scalePx,state.pets,roamPos,loadingLook,leaving]);
    const clear = () => {
        timers.current.forEach(window.clearTimeout);
        timers.current.clear();
    };
    const after = (fn: () => void, ms: number) => {
        const id=window.setTimeout(()=>{timers.current.delete(id);fn();},ms);
        timers.current.add(id);
    };

    // A broken animation must not hold the entire roster off the clock.
    useEffect(()=>{
        if(!action.timedByPlayer || action.motion==='idle')return;
        const watchdog=window.setTimeout(()=>{
            setAction(prev=>prev===action?{...prev,id:'',motion:'idle',snack:null}:prev);
        },15_000);
        return ()=>window.clearTimeout(watchdog);
    },[action]);
    const actionSequence = useRef(0);
    const finishMotion=React.useCallback(()=>{
        setAction(prev=>({...prev,id:'',motion:'idle',snack:null}));
    },[]);
    const playMotion = (id: string, motion: Motion | string, snack: number | null = null, holdMs:number|null = 1500) => {
        const seq = ++actionSequence.current;
        setAction({id, motion, seq, snack, timedByPlayer:holdMs===null});
        if (holdMs!==null && motion !== 'idle' && motion !== 'lift') {
            after(() => {
                setAction(prev => (prev.id === id && prev.motion === motion && prev.seq === seq ? {...prev, motion: 'idle', snack: null} : prev));
            }, holdMs);
        }
    };

    function peekOnce(id: string) {
        clear();
        setLine(null);
        setMenu('');
        setReply(false);
        playMotion(id, 'peek', null, 2600);
    }

    function posOf(id: string) {
        const saved = state.pets[id];
        const live = roaming.current[id];
        if (!saved) return {x: 0.5, y: 0.7};
        if (roamMode === 'stay' || !live) return {x: saved.x, y: saved.y};
        return {x: live.x, y: live.y};
    }

    function bubble(lines: Line[], toChat: boolean, snack: number | null = null) {
        clear();
        // Bubble text may still time out after the player starts a new trick.
        // Its queued lines and cleanup must not interrupt the new motion.
        const motionAtStart = actionSequence.current;
        setReply(toChat);
        const partners = state.active.filter(id => lines.some(l => l.charId === id));
        if (partners.length > 1) {
            setFacing(
                Object.fromEntries(
                    partners.map(id => {
                        const other = partners.find(key => key !== id);
                        return [id, other && posOf(other).x < posOf(id).x ? -1 : 1];
                    }),
                ),
            );
        }
        lines.forEach((item, i) => {
            const show = () => {
                if (actionSequence.current !== motionAtStart) return;
                setLine(item);
                setAction(prev => ({
                    id: item.charId,
                    motion: item.motion || 'tilt',
                    seq: prev.seq + 1,
                    snack: i === 0 ? snack : null,
                }));
            };
            if (i === 0) show();
            else after(show, 3600 * i);
        });
        after(() => {
            setLine(null);
            if (partners.length > 1) setFacing({});
            if (actionSequence.current !== motionAtStart) return;
            setAction(prev => ({...prev, id: '', motion: 'idle', snack: null}));
        }, 3600 * lines.length);
    }

    function react(char: CharacterProfile, text: string, motion: Motion = 'happy', snack: number | null = null) {
        bubble([{charId: char.id, charName: char.name, text, motion}], false, snack);
    }

    // Sync roam coordinates when active roster or saved home anchors initialize
    useEffect(() => {
        setRoamPos(prev => {
            const next: Record<string, {x: number; y: number; walking?: boolean}> = {};
            for (const c of chars) {
                const saved = state.pets[c.id];
                if (!saved) continue;
                if (roamMode === 'edge') {
                    const current = prev[c.id] || {x: saved.x, y: STANDING_Y};
                    next[c.id] = {x: current.x, y: current.y > 0.84 ? current.y : STANDING_Y};
                } else {
                    next[c.id] = prev[c.id] || {x: saved.x, y: saved.y};
                }
            }
            return next;
        });
    }, [chars.map(c => c.id).join('|'), roamMode]);

    // One timeout wakes the earliest eligible actor, using the current cast.
    const lastTrick=useRef(new Map<string,string>());
    const idleTurn=useRef<(slot:IdleSlot)=>boolean>(()=>false);
    // 旅行中的伙伴可坐船跟唱，但仍不参加散步、闲聊和多人闲置动作。
    const available=chars.filter(c=>{
        const p=state.pets[c.id];
        return p && !p.peek && !p.task && (!p.outing || p.outing.kind==='travel');
    });
    const idleCast=available.filter(c=>{
        const p=state.pets[c.id];
        return !p.outing && (p.y!==1 || segmentedProject(c));
    });
    const singers=available.filter(c=>segmentedProject(c)).map(c=>c.id);
    const concert=usePetConcert(singers);
    const free=!locked && !menu && !drag && !busy && !performance && !line &&
        action.motion==='idle' && os.activeApp!==AppID.DesktopPet;
    const singer=free && !keyboard ? concert.lead : undefined;
    const readyForIdle=free && !singer && idleCast.length>0;
    idleTurn.current=slot=>{
        if(!readyForIdle || document.hidden || request.current || touch.current)return false;
        if(area.current?.hasAttribute('data-changing-app'))return false;
        const floor=idleCast.filter(c=>state.pets[c.id].y!==1);
        const actor=slot===null ? (!keyboard && floor[Math.floor(Math.random()*floor.length)]) : idleCast.find(c=>c.id===slot && state.pets[c.id].y===1);
        if(!actor)return false;
        const petData=state.pets[actor.id];
        const segmented=segmentedProject(actor);
        const origin=posOf(actor.id);
        const last=lastTrick.current.get(actor.id);
        if(petData.y===1){
            const act=chooseIdleAct(catalogue,'dock',last);
            if(act){
                lastTrick.current.set(actor.id,act.id);
                playMotion(actor.id,'dock:'+act.id,null,null);
            }
            return !!act;
        }
        if(segmented && canMeet && Math.random()<.22){
            const neighbors=floor.filter(c=>{
                const other=posOf(c.id);
                return c!==actor && segmentedProject(c) && Math.hypot(other.x-origin.x,other.y-origin.y)<.34;
            });
            const cast=[actor,...neighbors];
            const options=catalogue.filter(item=>item.count>1 && item.count<=cast.length);
            if(options.length){
                const act=options[Math.floor(Math.random()*options.length)];
                const members=cast.slice(0,act.count);
                setPerformance({act,ids:members.map(c=>c.id),projects:members.map(c=>segmentedProject(c)!)});
                return true;
            }
        }
        if(roamMode!=='stay' && last!=='walkStride' && Math.random()<.27){
            lastTrick.current.set(actor.id,'walkStride');
            const dir=origin.x<.23?1:origin.x>.77?-1:Math.random()<.5?-1:1;
            if(segmented){
                playMotion(actor.id,dir<0?'stepLeft':'stepRight',null,null);
            }else{
                const x=Math.max(.05,Math.min(.95,origin.x+dir*(.11+Math.random()*.16)));
                const y=roamMode==='edge' ? .92 : Math.max(.18,Math.min(.92,petData.y+(Math.random()-.5)*.1));
                setFacing(f=>({...f,[actor.id]:dir}));
                setRoamPos(prev=>({...prev,[actor.id]:{x,y,walking:true}}));
                playMotion(actor.id,'step',null,1800);
                const neighbor=floor.find(c=>c!==actor && Math.abs(posOf(c.id).x-x)<.18);
                if(neighbor && Math.random()<.45)after(()=>{
                    if(!latest.current.locked && !request.current && !touch.current && !document.hidden)
                        react(actor,localReaction(latest.current.state,actor.id,'duoGreet'),'wave');
                },1400);
                after(()=>setRoamPos(prev=>prev[actor.id]?{...prev,[actor.id]:{...prev[actor.id],walking:false}}:prev),2200);
            }
            return true;
        }
        if(segmented){
            const act=chooseIdleAct(catalogue,'floor',last);
            if(act){
                lastTrick.current.set(actor.id,act.id);
                playMotion(actor.id,act.id,null,null);
            }
            return !!act;
        }
        const pool: Motion[]=['observe','dance','wave','cheer','sleepy','jump','tilt'];
        if(petData.energy<=36)pool.push('sleepy','sleepy');
        if(petData.satiety<=34 || petData.mood<=34)pool.push('sigh');
        playMotion(actor.id,pool[Math.floor(Math.random()*pool.length)],null,2300);
        return true;
    };
    const deadlines=useRef(new Map<IdleSlot,number>());
    const dockKey=JSON.stringify(idleCast.filter(c=>state.pets[c.id].y===1).map(c=>c.id));
    const hasFloor=!keyboard && idleCast.some(c=>state.pets[c.id].y!==1);
    useEffect(()=>{
        const due=deadlines.current;
        if(locked || !idleCast.length){
            due.clear();
            return;
        }
        const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
        const docked:string[]=JSON.parse(dockKey);
        let timer:number;
        const schedule=()=>{
            window.clearTimeout(timer);
            if(document.hidden || reduced.matches){
                due.clear();
                return;
            }
            if(!readyForIdle)return;
            const now=window.performance.now();
            const next=nextIdleTurn(due,docked,hasFloor,now);
            if(!next)return;
            timer=window.setTimeout(function petIdleTurn(){
                if(document.hidden || reduced.matches)return;
                if(idleTurn.current(next.slot)){
                    due.set(next.slot,0);
                }else{
                    // A finger is still down or the new scene is mounting.
                    // Retry this turn rather than rolling another minute.
                    due.set(next.slot,window.performance.now()+1000);
                    schedule();
                }
            },Math.max(400,Math.ceil(next.at-now)));
        };
        document.addEventListener('visibilitychange',schedule);
        reduced.addEventListener('change',schedule);
        schedule();
        return ()=>{
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange',schedule);
            reduced.removeEventListener('change',schedule);
        };
    },[readyForIdle,locked,idleCast.length,dockKey,hasFloor]);


    // Dismiss floating menu when clicking outside on screen
    useEffect(() => {
        if (!menu) {
            setShowTricks(false);
            return;
        }
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as HTMLElement | null;
            if (!target) return;
            if (menuRef.current?.contains(target)) return;
            if (target.closest('.pet-actor')) return;
            setMenu('');
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        return () => document.removeEventListener('pointerdown', onPointerDown, true);
    }, [menu]);

    useLayoutEffect(() => {
        setPerformance(null); setDrag(null);
        setAction(prev=>({...prev,id:'',motion:'idle',snack:null}));
        setMenu('');
        clear();
        setLine(null);
        return () => {
            request.current?.abort();
            clear();
        };
    }, [locked, os.activeApp, state.active.join('|')]);

    useEffect(() => {
        if (locked) { setKeyboard(false); return; }
        const resize = () =>
            setKeyboard(
                !!document.activeElement?.matches('input:not([type=button]):not([type=checkbox]):not([type=range]),textarea,[contenteditable=true]') ||
                    (window.visualViewport?.height ?? innerHeight) < innerHeight * 0.77,
            );
        const blur = () => queueMicrotask(resize);
        resize();
        document.addEventListener('focusin', resize);
        document.addEventListener('focusout', blur);
        window.visualViewport?.addEventListener('resize', resize);
        return () => {
            document.removeEventListener('focusin', resize);
            document.removeEventListener('focusout', blur);
            window.visualViewport?.removeEventListener('resize', resize);
        };
    }, [locked]);

    useLocalBackHandler(() => {
        setMenu('');
        return true;
    }, 85, !!menu);

    const greeted = useRef<string[]>([]);
    useEffect(() => {
        if (locked) return;
        const newcomer = chars.find(c => !greeted.current.includes(c.id));
        greeted.current = chars.map(c => c.id);
        if (newcomer && !state.pets[newcomer.id]?.peek && state.pets[newcomer.id]?.y!==1) react(newcomer, localReaction(latest.current.state,newcomer.id, 'hello'), 'wave');
    }, [locked, chars.map(c => c.id).join('|')]);

    useEffect(() => {
        if (!locked && keyboard && chars[0] && !state.pets[chars[0].id]?.peek && state.pets[chars[0].id]?.y!==1 && !reply && !(inChat && segmentedProject(chars[0]))) react(chars[0], localReaction(latest.current.state,chars[0].id, 'keyboard'), 'tilt');
    }, [keyboard]);

    const canGlance=()=>document.hasFocus() && !document.querySelector('input:focus,textarea:focus,[contenteditable=true]:focus');
    const autoController=useRef<AbortController|null>(null);
    const run = async (char:CharacterProfile,mode:PetViewMode,automatic=false) => {
        if(request.current||isSelfPet(char.id))return;
        const app=os.activeApp,initial=latest.current;
        if(locked)return;
        if(blocked(app,state)){os.addToast('此处已暂停桌宠观察','info');petEvent('隐私拦截');return;}
        const controller=new AbortController();
        request.current=controller;
        if(automatic)autoController.current=controller;
        setBusy(true);setMenu('');
        const valid=()=>!latest.current.locked && !controller.signal.aborted && latest.current.app===app && latest.current.user===initial.user &&
            latest.current.partner===initial.partner && (!automatic || (canGlance() &&
                mayObserve(latest.current.state,char.id,app) && JSON.stringify(latest.current.state.observation)===observationKey)) &&
            latest.current.state.enabled && latest.current.state.active.includes(char.id) && !blocked(app,latest.current.state);
        try{
            await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
            const view=await capturePetView(char.id,mode,app,state,valid);
            if(!view.text.trim())throw Error('这一屏没有可分享的文字');
            petEvent(automatic?'自动发起':'手动发起');petEvent(mode==='image'?'截图看页':'文字看页');
            const lines=await comment(char,os.userProfile,os.apiConfig,os.apiPresets,{...view,text:appLabel(app)+'\n'+view.text},valid,controller.signal,os.realtimeConfig,automatic);
            if(!valid()){petEvent('页面已变');return;}
            if(!automatic){
                await savePetCard(char.id,'assistant',{type:'pet_view_card',title:appLabel(app),mode,text:lines[0].text});
                lines[0].sentToChat=true;
            }else lines[0].borrowed=true;
            petEvent('生成成功');
            if(valid())bubble(lines,!automatic);
            await changePets(s=>{if(valid())record(s,{id:createLocalId(),appId:app,appLabel:appLabel(app),timestamp:Date.now(),trigger:automatic?'auto':'manual',lines});});
        }catch(error){
            if(!valid()){petEvent('页面已变');return;}
            petEvent('请求失败');
            if(!automatic)os.addToast(error instanceof Error?error.message:'没收到角色短评','error');
        }finally{if(automatic)autoController.current=null;request.current=null;setBusy(false);}
    };

    // Share one window across the roster. Rotate only among explicitly
    // authorised, currently active partners, with one API request per turn.
    const lastObserver=useRef('');
    useEffect(()=>{
        if(state.pets[lastObserver.current]?.peek)autoController.current?.abort();
    },[state.pets]);
    const autoRun=useRef<()=>void>(()=>{});
    autoRun.current=()=>{
        const spec=state.observation;
        if(locked||!spec||menu||line||performance||action.motion!=='idle'||keyboard||touch.current||request.current||
            !canGlance()||blocked(os.activeApp,state))return;
        const eligible=observerIds(spec).filter(id=>mayObserve(state,id,os.activeApp) && chars.some(c=>c.id===id));
        if(!eligible.length)return;
        const id=eligible[(eligible.indexOf(lastObserver.current)+1)%eligible.length];
        const actor=chars.find(c=>c.id===id);
        if(!actor)return;
        lastObserver.current=id;
        void run(actor,'text',true);
    };

    const observationKey=JSON.stringify(state.observation);
    const canScheduleObservation=!locked && !!state.observation &&
        chars.some(char=>mayObserve(state,char.id,os.activeApp));
    useEffect(()=>{
        const spec=state.observation;
        if(!canScheduleObservation||!spec)return;
        let timer:number;
        const schedule=()=>{
            window.clearTimeout(timer);
            if(document.hidden||!document.hasFocus())return;
            timer=window.setTimeout(()=>{autoRun.current();schedule();},observationDelay(spec));
        };
        const stop=()=>{
            window.clearTimeout(timer);
            autoController.current?.abort();
        };
        const visibility=()=>document.hidden?stop():schedule();
        window.addEventListener('focus',schedule);
        window.addEventListener('blur',stop);
        document.addEventListener('visibilitychange',visibility);
        schedule();
        return ()=>{
            stop();
            window.removeEventListener('focus',schedule);
            window.removeEventListener('blur',stop);
            document.removeEventListener('visibilitychange',visibility);
        };
    },[canScheduleObservation,observationKey,state.active.join('|')]);

    const lastChatter=useRef<string | undefined>(undefined);
    useLocalChatter(state, os.activeApp, !locked && idleCast.some(c=>state.pets[c.id].y!==1), () => {
        if (document.hidden || menu || line || performance || action.motion!=='idle' || keyboard || touch.current || request.current || blocked(os.activeApp,state)) return;
        const free=idleCast.filter(c=>state.pets[c.id].y!==1);
        if(!free.length)return;
        const char = free[Math.floor(Math.random()*free.length)];
        const text=localReaction(state,char.id,'observe',Math.random,lastChatter.current);
        lastChatter.current=text;
        react(char,text,segmentedProject(char)?'tilt':'observe');
    });

    const act = (fn: (s: PetState) => void, done?: () => void) =>
        void changePets(fn)
            .then(done)
            .catch(e => os.addToast(e.message, 'error'));

    const finishStride=(id:string,fraction:number,canvas:number,actorWidth:number)=>{
        const width=(area.current?.clientWidth || 0)-actorWidth;
        finishMotion();
        if(width<=0)return;
        setRoamPos(prev=>{
            const current=prev[id]||latest.current.state.pets[id];
            if(!current)return prev;
            return {...prev,[id]:{x:clamp01(current.x+fraction*canvas/width),y:current.y,walking:false}};
        });
    };
    const selected = chars.find(c => c.id === menu);
    function cancelPointer(e?: React.PointerEvent<HTMLButtonElement>) {
        const t = touch.current;
        if (!t || (e && t.pointer !== e.pointerId)) return;
        cancelHold();
        reveal.current?.cancel();
        touch.current = null;
        setDrag(null);
        if (t.mode === 'lift' || t.mode === 'pet') {
            setLine(null);
            setAction(prev => ({...prev, id: '', motion: 'idle', snack: null}));
        }
    }
    useEffect(() => {
        const cancel = () => cancelPointer();
        const visibility = () => { if (document.hidden) cancel(); };
        window.addEventListener('blur', cancel);
        document.addEventListener('visibilitychange', visibility);
        return () => {
            cancelHold(); touch.current = null;
            window.removeEventListener('blur', cancel);
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [os.activeApp, state.active.join('|')]);
    const partners=selected && segmentedProject(selected)?[selected,...idleCast.filter(c=>c!==selected && state.pets[c.id].y!==1 && segmentedProject(c))]:[];
    const perform=(item:PetAct)=>{
        if(!selected || partners.length<item.count)return;
        setMenu('');
        if(item.count===1){playMotion(selected.id,'show:'+item.id,null,item.duration*1000);return;}
        clear();setLine(null);finishMotion();
        const cast=partners.slice(0,item.count);
        setPerformance({act:item,ids:cast.map(c=>c.id),projects:cast.map(c=>segmentedProject(c)!)});
    };
    if (!chars.length) return null;

    return (
        <div
            className={'pet-stage pet-size-' + state.size + (compactStage ? ' pet-compact' : '')}
            data-pet-theme={theme}
            style={{'--pet': scalePx + 'px'} as React.CSSProperties}
            aria-label="随行桌宠舞台"
        >
            <div ref={area} className="pet-travel">
                {chars.map((char, i) => {
                    const p = state.pets[char.id];
                    if (!p || (loadingLook && char.id===BUILTIN_SULLY_ID)) return null;
                    const livePos = posOf(char.id);
                    const x = drag?.id === char.id ? drag.x : livePos.x;
                    const y = drag?.id === char.id ? drag.y : livePos.y;
                    const speaks = !locked && line?.charId === char.id;
                    const compact = p.peek || keyboard;
                    const isWalking = !compact && drag?.id !== char.id && Boolean(roamPos[char.id]?.walking);
                    const explicit = action.id === char.id && action.motion !== 'idle';
                    const split = Boolean(segmentedProject(char));
                    // y=1 is reserved for an intentional bottom drop. It survives a
                    // reload and follows the frontmost toolbar, even without a keyboard.
                    const bottomDock = !p.peek && p.y===1 && drag?.id!==char.id;
                    const docked = p.peek || bottomDock;
                    const dockShow=bottomDock && explicit && action.motion.startsWith('dock:');
                    const singing = singer===char.id;
                    const currentMotion = singing ? 'sing' : bottomDock ? (dockShow?action.motion:'hideChat') : p.peek && drag?.id!==char.id ? 'peek' : explicit ? action.motion : keyboard && inChat?'hideChat':(p.task?.kind==='study'||p.outing?.kind==='study')?'study':'idle';
                    const currentSnack = action.id === char.id ? action.snack : null;
                    // Keyboard avoidance is temporary. A deliberate edge dock
                    // keeps the user's size, even during the pull-out gesture.
                    const tucked = compact && !bottomDock && drag?.id !== char.id;
                    const size = scalePx;
                    const unit = drawingUnit(size);
                    const canvas = split ? 472 * unit : liveSize(size);
                    const actorWidth = split ? 260 * unit : liveSize(size);
                    const posX = bottomDock ? p.x : tucked ? (p.x < .5 ? 0 : 1) : x;
                    const sideMates = p.peek ? chars.filter(c => state.pets[c.id]?.peek && (state.pets[c.id]?.x < .5) === (p.x < .5)) : [];
                    const dockY = sideMates.length < 2 ? p.y : (.5 + sideMates.indexOf(char)) / sideMates.length;
                    const posY = tucked ? (p.peek ? dockY : .14 + i * .22) : y;
                    const pose = currentMotion.replace(/^show:/,'');
                    const ledge = drag?.id===char.id || p.peek ? undefined
                        : bottomDock ? 'bottom'
                        : split && ['hideChat','lieBubble','doze','hang','study'].includes(pose) ? pose
                        : split && pose==='sleepy' ? 'doze'
                        : !tucked && posY===1 ? 'stand'
                        : split && currentMotion.startsWith('show:') ? 'prop' : undefined;
                    // Leave at least 44 CSS pixels reachable on the smallest setting.
                    const sideShift = Math.min(38, Math.max(0, 100 * (1 - 44 / actorWidth)));

                    // Work in the travel area's local pixels, including in a scaled phone.
                    // Track the exposed part of the pet so a long pull stays under the finger.
                    function dragPosition(t: NonNullable<typeof touch.current>, e: React.PointerEvent<HTMLButtonElement>, lift = false): PetDrag {
                        const {spanX, spanY, scale} = t;
                        const dx = (e.clientX - t.x) / scale;
                        const dy = (e.clientY - t.y) / scale;
                        const left = t.originX + dx;
                        const top = t.originY + dy;
                        // Even while the grab point is still beyond the edge, move with
                        // each small pull. A hard clamp here would leave a dead zone.
                        const visibleX = t.dock === 'left' ? Math.max(left, dx * .6)
                            : t.dock === 'right' ? Math.min(left, spanX + dx * .6) : left;
                        const visibleY = t.dock === 'bottom' ? Math.min(top, t.bottomLimit + dy * .6) : top;
                        const x = clamp01(visibleX / spanX);
                        const y = clamp01(visibleY / spanY);
                        // Ease only the hidden portion into view. Pointer movement itself has no transition.
                        if (lift && t.dock && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                            t.revealOffset = (left - x * spanX) + 'px ' + (top - y * spanY) + 'px';
                        }
                        // A short pull may still leave the old grab point outside the viewport.
                        // Only reattach to the starting edge if the finger actually returns there.
                        const leftEdge = t.dock === 'left' ? dx <= 2 : x < .035;
                        const rightEdge = t.dock === 'right' ? dx >= -2 : x > .965;
                        const edgeDock = t.dock === 'bottom' && Math.abs(dx) <= 2 ? false : leftEdge || rightEdge;
                        return {id: char.id, x, y, edgeDock};
                    }

                    return (
                        <div
                            key={char.id}
                            data-index={i}
                            data-canvas={canvas}
                            data-docked={tucked && currentMotion==='peek' && split || undefined}
                            data-peeking={docked && explicit && action.motion==='peek' || undefined}
                            data-voyage={p.outing?.kind==='travel' && !compact && currentMotion!=='hideChat' || undefined}
                            data-static-dock={bottomDock && !split || undefined}
                            data-ledge={ledge}
                            hidden={performance?.ids.includes(char.id)}
                            className={
                                'pet-at' +
                                (tucked ? ' peek' : '') +
                                (speaks || singing ? ' speaking' : '') +
                                (isWalking ? ' roaming' : '') +
                                (drag?.id === char.id ? ' dragging' : '')
                            }
                            style={
                                {
                                    left: `calc(${posX*100}% - ${posX*actorWidth}px)`,
                                    top: `calc(${posY*100}% - ${posY*canvas}px)`,
                                    width: actorWidth,
                                    height: canvas,
                                    '--canvas': canvas+'px',
                                    '--side': (p.x < 0.5 ? -sideShift : sideShift)+'%',
                                } as React.CSSProperties
                            }
                        >
                            {p.outing?.kind==='travel'&&!compact&&currentMotion!=='hideChat'&&<><PaperSkiff part="sail"/><PaperSkiff part="bow"/></>}
                            {!locked && p.outing && !speaks && !compact && !bottomDock && <small className="pet-away-note">{outingName(p.outing)}</small>}
                            {singing && (
                                <div className="pet-lyric" aria-label="跟唱歌词">
                                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16V5l12-3v13a4 4 0 1 1-2-3.46V7L11 9v10a4 4 0 1 1-2-3.46Z"/></svg>
                                    <span><span ref={concert.lyric} dir="auto"/></span>
                                </div>
                            )}
                            {speaks && !menu && (
                                <button
                                    key={drag?.id===char.id ? 'lift' : 'line'}
                                    className={'pet-balloon ' + (fromRight(x) ? 'from-right' : '') + (belowActor(y) ? ' below' : '')}
                                    disabled={!reply}
                                    onClick={() => {
                                        if (line) petChat(os, line);
                                    }}
                                >
                                    <span className="pet-balloon-tag">{char.name}</span>
                                    <span className="pet-balloon-body">{line.text}</span>
                                    {reply && <small>去聊这句 ↗</small>}
                                </button>
                            )}
                            <button
                                aria-label={locked ? undefined : char.name + '的桌宠菜单'}
                                tabIndex={locked ? -1 : undefined}
                                className="pet-actor"
                                aria-expanded={menu === char.id}
                                title={locked ? undefined : docked ? '轻点探头，直接向内拖出' : '轻触互动，长按打开菜单'}
                                onContextMenu={e => e.preventDefault()}
                                onClick={e => { if (!locked && e.detail === 0) { if(docked)peekOnce(char.id); else openMenu(char.id,e.currentTarget); } }}
                                onPointerDown={e => {
                                    if (locked) return;
                                    if (!e.isPrimary || touch.current) { cancelPointer(); return; }
                                    if (e.button !== 0) return;
                                    if(keyboard)e.preventDefault();
                                    const button=e.currentTarget;
                                    const b = e.currentTarget.getBoundingClientRect();
                                    const startPos = docked ? {x:posX, y:posY} : posOf(char.id);
                                    const travel = area.current!;
                                    const field = travel.getBoundingClientRect();
                                    const scale = field.height / travel.clientHeight || 1;
                                    const spanX = Math.max(1, travel.clientWidth - actorWidth);
                                    const spanY = Math.max(1, travel.clientHeight - canvas);
                                    // The short hit target starts below the actual canvas when
                                    // tucked. Also grab a walking pet where it is, mid-transition.
                                    const actor=button.parentElement!;
                                    const drawn=actor.getBoundingClientRect();
                                    touch.current = {
                                        id: char.id,
                                        pointer: e.pointerId,
                                        x: e.clientX,
                                        y: e.clientY,
                                        dock: bottomDock ? 'bottom' : p.peek ? (posX === 0 ? 'left' : 'right') : null,
                                        spanX, spanY, scale,
                                        originX: drawn.width ? (drawn.left - field.left) / scale : startPos.x * spanX,
                                        originY: drawn.height ? (drawn.top - field.top) / scale : startPos.y * spanY,
                                        bottomLimit: bottomDock ? (b.bottom - field.top) / scale - canvas : Infinity,
                                        width: Math.max(48, b.width),
                                        crown: e.clientY - b.top < b.height * 0.36,
                                        mode: 'press',
                                        lastX: e.clientX,
                                        dir: 0,
                                        reversals: 0,
                                    };
                                    const press = touch.current;
                                    if (!docked) {
                                        holdTimer.current = window.setTimeout(() => {
                                            if (touch.current !== press || press.mode !== 'press') return;
                                            press.mode = 'menu'; openMenu(char.id,button);
                                        }, 500);
                                    }
                                    e.currentTarget.setPointerCapture(e.pointerId);
                                }}
                                onPointerMove={e => {
                                    const t = touch.current;
                                    if (!area.current || t?.pointer !== e.pointerId || t.mode === 'menu' || t.mode === 'cancelled') return;
                                    const dx = e.clientX - t.x;
                                    const dy = e.clientY - t.y;
                                    const absX = Math.abs(dx);
                                    const absY = Math.abs(dy);

                                    const distance=Math.hypot(dx,dy);
                                    const starting = t.mode === 'press' && distance > (t.dock ? DOCK_DRAG_SLOP : 7);
                                    if (starting) {
                                        cancelHold();
                                        if (keyboard && !t.dock) { t.mode = 'cancelled'; return; }
                                        const gentleCrownStroke = !t.dock && t.crown && absX > absY * 1.6 && absX <= t.width * 0.48 && absY <= 14;
                                        t.mode = gentleCrownStroke ? 'pet' : 'lift';
                                        setMenu('');
                                        if (t.mode === 'lift') {
                                            clear();
                                            setReply(false);
                                            setLine({charId: char.id, charName: char.name, text: localReaction(latest.current.state,char.id, 'lift')});
                                        }
                                        setAction(prev => ({id: char.id, motion: t.mode, seq: prev.seq + 1, snack: null}));
                                    } else if (t.mode === 'pet' && (absX > t.width * 0.52 || absY > 15)) {
                                        // Upgrade seamlessly from head-pat to drag when user pulls further away!
                                        t.mode = 'lift';
                                        clear();
                                        setReply(false);
                                        setLine({charId: char.id, charName: char.name, text: localReaction(latest.current.state,char.id, 'lift')});
                                        setAction(prev => ({id: char.id, motion: 'lift', seq: prev.seq + 1, snack: null}));
                                    }

                                    if (t.mode === 'lift') {
                                        const stepDelta = e.clientX - t.lastX;
                                        if (Math.abs(stepDelta) > 12) {
                                            const dir = Math.sign(stepDelta);
                                            if (t.dir !== 0 && dir !== t.dir) t.reversals += 1;
                                            t.dir = dir;
                                            t.lastX = e.clientX;
                                        }
                                        const next=dragPosition(t,e,starting);
                                        const prev=t.preview?.point;
                                        const actor=e.currentTarget.parentElement!;
                                        t.preview={actor,point:next};
                                        if(drag?.id===t.id)moveLiftedPet(t.preview,drag,t.spanX,t.spanY,prev);
                                        if(!prev)setDrag(next);
                                    }
                                }}
                                onPointerUp={e => {
                                    const t = touch.current;
                                    if (t?.pointer !== e.pointerId) return;
                                    cancelHold(); touch.current = null;
                                    // A fast swipe can deliver its only significant movement on pointerup.
                                    if (t.mode === 'press' && t.dock && Math.hypot(e.clientX - t.x, e.clientY - t.y) > DOCK_DRAG_SLOP) {
                                        t.mode = 'lift';
                                    }
                                    if (t.mode === 'press' && t.dock) {
                                        peekOnce(char.id);
                                    } else if (t.mode === 'press') {
                                        const key=currentMotion==='sleepy'?'wake':'pat';
                                        if(state.corpora?.[char.id]?.[key]?.length) react(char,localReaction(state,char.id,key),'happy');
                                        else playMotion(char.id, 'touch', null, 900);
                                    }
                                    if (t.mode === 'pet') {
                                        act(
                                            s => {
                                                pat(s.pets[char.id]);
                                                touchRecentPet(s, char.id);
                                            },
                                            () => react(char, localReaction(latest.current.state,char.id, 'pat'), 'happy'),
                                        );
                                    }
                                    if (t.mode === 'lift' && area.current) {
                                        const shaken = t.reversals >= 3;
                                        const {x:finalX,y:dropY,edgeDock:shouldPeek} = dragPosition(t,e,!t.lifted);
                                        const travel=area.current;
                                        const field=travel.getBoundingClientRect();
                                        const rail=!shouldPeek ? bottomBar(travel,field)?.box : undefined;
                                        const ground=Number(e.currentTarget.querySelector<SVGSVGElement>('svg[data-ground]')?.dataset.ground || 1);
                                        const foot=field && travel ? field.top+(dropY*(travel.clientHeight-canvas)+canvas*ground)*field.height/travel.clientHeight : 0;
                                        const pullingUp=t.dock==='bottom' && e.clientY<t.y-2;
                                        const snap=rail && !pullingUp && (foot>=rail.top-9 || e.clientY>=rail.top);
                                        // Use the existing normalized bottom position so the same saved
                                        // spot follows a different bar when switching apps or resizing.
                                        const finalY=snap ? 1 : Math.min(dropY,.999);
                                        setRoamPos(prev => ({...prev, [char.id]: {x: finalX, y: finalY, walking: false}}));
                                        const drop={id:char.id,x:finalX,y:finalY,edgeDock:shouldPeek};
                                        setDrops(prev=>[...prev.filter(item=>item.id!==drop.id),drop]);
                                        setDrag(null);
                                        if(shouldPeek || snap)reveal.current?.cancel();
                                        else if(!t.lifted && t.revealOffset){
                                            // A short flick can arrive entirely within one React commit.
                                            reveal.current?.cancel();
                                            reveal.current=revealActor(e.currentTarget.parentElement!,t.revealOffset);
                                        }
                                        void changePets(s => {
                                            Object.assign(s.pets[char.id], {x: finalX, y: finalY, peek: shouldPeek});
                                        }).catch(err => {
                                            setDrops(prev=>prev.filter(item=>item!==drop));
                                            os.addToast(err.message, 'error');
                                        });
                                        if (shouldPeek || snap) {
                                            setLine(null);
                                            setAction(prev => ({...prev, motion:'idle', snack:null}));
                                        } else if (shaken) {
                                            react(char, localReaction(latest.current.state,char.id, 'dizzy'), 'dizzy');
                                        } else if(finalY<.10 && !t.dock && segmentedProject(char)){
                                            setLine(null);playMotion(char.id,'hang',null,5400);
                                        } else {
                                            react(char, localReaction(latest.current.state,char.id, 'release'), 'release' as Motion);
                                            playMotion(char.id, 'release', null, 1800);
                                        }
                                    } else {
                                        setDrag(null);
                                    }
                                }}
                                onLostPointerCapture={cancelPointer}
                                onPointerCancel={cancelPointer}
                            >
                                <span
                                    className="pet-facing"
                                    style={{
                                        transform:
                                            segmentedProject(char)?'none':'perspective(180px) rotateY(' +
                                            (facing[char.id] || 0) * 16 +
                                            'deg) rotate(' +
                                            (facing[char.id] || 0) * 2.5 +
                                            'deg)',
                                    }}
                                >
                                    <PetFigure
                                        char={char}
                                        animate={os.activeApp!==AppID.DesktopPet}
                                        liveOnly
                                        showEffects={!locked && !docked}
                                        onPoseReady={ledge ? alignPose : undefined}
                                        onMotionEnd={explicit && action.timedByPlayer ? finishMotion : undefined}
                                        onStride={currentMotion==='stepLeft'||currentMotion==='stepRight'?dx=>finishStride(char.id,dx,canvas,actorWidth):undefined}
                                        talking={speaks && reply}
                                        peekSide={currentMotion==='peek' && posX>.5?-1:1}
                                        motion={currentMotion}
                                        song={singing ? concert.sample : undefined}
                                        onSongStart={singing ? concert.started : undefined}
                                        motionSeq={explicit ? action.seq : 0}
                                        snackIndex={currentSnack}
                                        activeTask={p.task?.kind || null}
                                    />
                                </span>
                            </button>
                        </div>
                    );
                })}
            </div>

            {performance && <PetEnsemble performance={performance} unit={drawingUnit(scalePx)} onEnd={()=>setPerformance(null)}
                onFailure={()=>{setPerformance(null);os.addToast('同台造型暂时无法载入','error');}}/>}
            {!locked && selected && <div ref={menuRef}><PetCardMenu key={selected.id} state={state} char={selected} anchor={menuAnchor.current}
                onClose={()=>setMenu('')} onRun={mode=>void run(selected,mode)} busy={busy}
                onHide={()=>{
                    act(s=>{const pet=s.pets[selected.id];pet.peek=!pet.peek;});
                    if(line?.charId===selected.id)setLine(null);
                    if(action.id===selected.id)finishMotion();
                    setMenu('');
                }}
                onChat={()=>{openPetChat(os,selected.id);setMenu('');}}
                onEat={i=>{react(selected,localReaction(latest.current.state,selected.id,'snack'),'eat',i);setMenu('');}}>
                        <div className="pet-menu-scale" role="group" aria-label="桌宠大小快捷调节">
                            <button
                                type="button"
                                aria-label="缩小桌宠"
                                disabled={scalePx <= MIN_PET_SCALE}
                                onClick={() => act(s => setPetScalePx(s, resolvePetScalePx(s) - 8))}
                            >
                                −
                            </button>
                            <small>{scalePx}</small>
                            <button
                                type="button"
                                aria-label="放大桌宠"
                                disabled={scalePx >= MAX_PET_SCALE}
                                onClick={() => act(s => setPetScalePx(s, resolvePetScalePx(s) + 8))}
                            >
                                +
                            </button>
                        </div>
                {concert.available && singers.includes(selected.id) &&
                    <button onClick={()=>{concert.choose(concert.lead===selected.id?'':selected.id);setMenu('');}}>
                        {concert.lead===selected.id?'这首休息':'让 TA 主唱'}
                    </button>}
                <button aria-expanded={showTricks} onClick={()=>setShowTricks(!showTricks)}>逗 TA 玩</button>
                    {showTricks && (
                        <div className="pet-menu-tricks" role="group" aria-label="动作点播">
                            {TRICK_ACTIONS.filter(trick=>!partners.length || !['wave','sleepy','observe'].includes(trick.id)).map(trick => (
                                <button
                                    type="button"
                                    key={trick.id}
                                    onClick={() => {
                                        setMenu('');
                                        if (trick.reaction) {
                                            react(selected, localReaction(latest.current.state,selected.id, trick.reaction), trick.id);
                                        } else {
                                            playMotion(selected.id, trick.id, null, 1500);
                                        }
                                    }}
                                >
                                    {trick.id==='observe' && isSelfPet(selected.id)?'张望':trick.label}
                                </button>
                            ))}
                            {catalogue.filter(item=>item.count<=partners.length).map(item=>
                                <button type="button" key={item.id} onClick={()=>perform(item)}>
                                    {item.count===1?'':item.count+'人 · '}{item.label}
                                </button>
                            )}
                        </div>
                    )}
            </PetCardMenu></div>}
        </div>
    );
}
