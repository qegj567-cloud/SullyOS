import {usePetLooks} from '../utils/desktopPet/usePetLooks';
import {hasActivePets,isPetReleased} from '../utils/desktopPet/petRecord';
import {SNACK_ENERGY} from '../utils/desktopPet/energy';
import {atComputer,createPokeCounter,EAT_MS,JUMP_MS,petTask,sleeping} from '../utils/desktopPet/interaction';
import {BUILTIN_SULLY_ID} from '../utils/sullyIdentity';
import {isSelfPet,withSelfPet} from '../utils/desktopPet/self';
import {rememberLetter} from '../utils/desktopPet/travelLetter';
import {PetRaising, TideSnackSvg} from '../components/desktopPet/PetRaising';
import {PetCompanionPicker} from '../components/desktopPet/PetCompanionPicker';
import {PetTripNotice} from '../components/desktopPet/PetTripNotice';
import {PaperSkiff} from '../components/desktopPet/PetSailing';
import {cardKey,type Card} from '../utils/desktopPet/raising';
import {LANDMARKS} from '../utils/desktopPet/islands';
import '../components/desktopPet/petRaising.css';
import {TideArt, TideIcon, TideName, TideRelease, TideSheet, TideSlot, TideWave} from '../components/desktopPet/PetTide';
import {localReaction} from '../utils/desktopPet/localReactions';
import {createPortal} from 'react-dom';
import React, {lazy,Suspense,useEffect, useRef, useState} from 'react';
import {
    ArrowLeft, CaretLeft, CaretRight, DotsThree, MoonStars, Sparkle, Sun, X,
} from '@phosphor-icons/react';
import {useOS} from '../context/OSContext';
import {AppID, type CharacterProfile} from '../types';
import {useConfirmDialog} from '../hooks/useConfirmDialog';
import {useLocalBackHandler} from '../hooks/useLocalBackHandler';
import {useAppShortcut} from '../utils/appShortcutLaunch';
import {changePets, savePetBackdrop, usePetBackdrop, usePets, usePetSettlement} from '../utils/desktopPet/store';
import {
    feed,
    MAX_PET_SCALE,
    MIN_PET_SCALE,
    petImage,replacePetSlot,primaryPet,entryFor,personalEntry,
    resolvePetScalePx,
    resolvePetTheme,
    PET_SIZE_PX,
    setPetScalePx,
    setPetReleased,
    setStillPet,stagePet,
    snacks,
    togglePet,
    touchRecentPet,
    type Motion,
    type PetState,
    type PetTheme,
} from '../utils/desktopPet/state';
import {petEvent} from '../utils/desktopPet/actions';
import PetFigure from '../components/desktopPet/PetFigure';
import {DangoCoinSvg} from '../components/desktopPet/PetIllustrationSvg';
import {PetOutfitDrawer} from '../components/desktopPet/PetOutfitDrawer';
import {PetRosterPickerModal} from '../components/desktopPet/PetRosterPickerModal';
import {AndroidPetControl} from '../components/desktopPet/AndroidPetControl';
import {hasAndroidPet} from '../utils/desktopPet/androidPet';
import '../components/desktopPet/desktopPet.css';
import '../components/desktopPet/voiceWorkshop.css';
import {TideBlank, TideChapter} from '../components/desktopPet/TideChapter';
import '../components/desktopPet/petTide.css';
import '../components/desktopPet/tideChapters.css';
import '../components/desktopPet/tideCare.css';

// Secondary screens can load on first use without holding up the stage.
const PetStudio=lazy(()=>import('../components/desktopPet/PetStudio').then(m=>({default:m.PetStudio})));
const PetJournal=lazy(()=>import('../components/desktopPet/PetJournal').then(m=>({default:m.PetJournal})));
const PetSettings=lazy(()=>import('../components/desktopPet/PetSettings').then(m=>({default:m.PetSettings})));
const PetCloset=lazy(()=>import('../components/desktopPet/PetCloset'));
const PetBackdropEditor=lazy(()=>import('../components/desktopPet/PetBackdropEditor'));
const VoiceWorkshop=lazy(()=>import('../components/desktopPet/VoiceWorkshop'));
const StickerWorkshop=lazy(()=>import('../components/character/StickerWorkshop'));
const TravelAlbum=lazy(()=>import('../components/desktopPet/TravelAlbum'));

const tabs = [
    ['stage', '阵容'],
    ['care', '照顾'],
    ['travel','旅途'],
    ['journal', '手记'],
    ['settings', '感知'],
] as const;

type Page = (typeof tabs)[number][0];

const NO_CHARACTERS: CharacterProfile[] = [];

// The default project is ready before its PNG. Keep the live slot stable
// when the static portraits arrive so PetFigure won't rebuild the rig.
function useAppPetLooks(people: CharacterProfile[], state: PetState | null, showRoster: boolean) {
    const preset = React.useMemo(() => people.filter(c => c.id === BUILTIN_SULLY_ID), [people]);
    const ids = state?.active;
    const active = ids?.includes(BUILTIN_SULLY_ID);
    // With no valid attendance, the stage shows the first character.
    const fallback = React.useMemo(() => !!ids && people[0]?.id === BUILTIN_SULLY_ID &&
        !ids.some(id => people.some(c => c.id === id)), [people, ids]);
    const live = usePetLooks(active || fallback || showRoster ? preset : NO_CHARACTERS, {liveOnly: true});
    const previews = usePetLooks((active || showRoster) && !live.loading ? preset : NO_CHARACTERS);
    const performer = live.characters[0], preview = previews.characters[0];
    const member = preview?.chibiStudio?.vectorPet?.img ? preview : performer;
    const characters = React.useMemo(() => member && member !== preset[0]
        ? people.map(c => c === preset[0] ? member : c) : people, [member, people, preset]);
    return {characters, performer, loadingLook: live.loading && (active || fallback)};
}

const STAGE_TRICKS: ReadonlyArray<{id: Motion; label: string}> = [
    {id: 'wave', label: '打招呼'},
    {id: 'cheer', label: '撒花'},
    {id: 'dance', label: '跳舞'},
    {id: 'sleepy', label: '打盹'},
    {id: 'observe', label: '偷看'},
    {id: 'pout', label: '炸毛'},
];

const SIZES = [['sm','迷你'], ['md','标准'], ['lg','大号']] as const;

function PetSizeControl({px, save}: {px:number; save:(value:number)=>void}) {
    // Drag feedback stays in this small control. Only the final value reaches storage.
    const [draft,setDraft]=useState<number>();
    const value=draft ?? px;
    const pending=useRef<number>();
    const drag=useRef(false);
    const timer=useRef<number>();
    const commit=()=>{
        window.clearTimeout(timer.current);
        drag.current=false;
        if(pending.current===undefined)return;
        const next=pending.current;
        pending.current=undefined;
        save(next);
    };
    useEffect(()=>()=>commit(),[]);
    useEffect(()=>{if(pending.current===undefined)setDraft(undefined);},[px]);
    function preview(next:number){
        setDraft(next);
        pending.current=next;
        window.clearTimeout(timer.current);
        if(!drag.current)timer.current=window.setTimeout(commit,240);
    }
    return <section className="pet-size-control" aria-label="桌宠大小">
        <div>桌宠大小<output>{value} <small>px</small></output></div>
        <input type="range" min={MIN_PET_SCALE} max={MAX_PET_SCALE} step={1} value={value}
            aria-label="桌宠无级大小" aria-valuetext={value+' 像素'}
            style={{'--amount':(value-MIN_PET_SCALE)*100/(MAX_PET_SCALE-MIN_PET_SCALE)+'%'} as React.CSSProperties}
            onPointerDown={e=>{drag.current=true;e.currentTarget.setPointerCapture(e.pointerId);}}
            onChange={e=>preview(e.target.valueAsNumber)}
            onLostPointerCapture={commit} onPointerUp={commit} onPointerCancel={commit}
            onKeyUp={commit} onBlur={commit}/>
        <div className="pet-size-options">
            {SIZES.map(([id,label],i)=>
                <button key={id} type="button" aria-pressed={value===PET_SIZE_PX[id]}
                    onClick={()=>{preview(PET_SIZE_PX[id]);commit();}}>
                    <Sparkle aria-hidden weight="fill" size={12+4*i}/>{label}
                </button>)}
        </div>
    </section>;
}


const THEMES: ReadonlyArray<{id: PetTheme; label: string}> = [
    {id: 'sakura', label: '樱花牛奶'},
    {id: 'mint', label: '薄荷苏打'},
    {id: 'peach', label: '奶油蜜桃'},
];

export default function DesktopPetApp() {
    const os = useOS();
    const {state, error} = usePets();
    const [page, setPage] = useState<Page>('stage');
    const [pickerOpen, setPickerOpen] = useState(false);
    const browsing=page==='travel'||page==='journal';
    const people=React.useMemo(()=>withSelfPet(os.characters,os.userProfile),[os.characters,os.userProfile]);
    const {characters,performer,loadingLook} = useAppPetLooks(people, state, pickerOpen || browsing);
    const [openPacking, setOpenPacking] = useState(false);
    const outing = useRef<HTMLElement>(null);
    React.useLayoutEffect(() => {
        if (!openPacking) return;
        outing.current?.focus({preventScroll:true});
        outing.current?.scrollIntoView({block:'start'});
        setOpenPacking(false);
    }, [openPacking]);
    const [departure,setDeparture]=useState('');
    const [welcome,setWelcome]=useState('');
    const [visiting,setVisiting]=useState('');
    const [allNotes,setAllNotes]=useState(false);
    // A second tap can precede both the transaction and the next reader snapshot.
    const selection=useRef<{id:string;saved:boolean}>();
    React.useLayoutEffect(()=>{
        if(selection.current?.saved)selection.current=undefined;
    },[state]);
    const serving=useRef(0);
    function choose(id:string){
        setWelcome('');
        setAllNotes(false);
        setVisiting('');
        if(id===(selection.current?.id ?? state?.primaryId))return;
        serving.current++;
        stagePokes.reset();
        clearStageMotion();
        const choice={id,saved:false};
        selection.current=choice;
        void changePets(s=>{
            if(selection.current===choice && s.active.includes(id))s.primaryId=id;
        }).then(()=>{choice.saved=true;}).catch(error=>{
            console.warn('[DesktopPet] Failed to save the selected companion',error);
            if(selection.current!==choice)return;
            selection.current=undefined;
            os.addToast('未能切换主宠，请重试','error');
        });
    }
    function navigate(next:Page){
        setStageMenu('');
        if(next!=='travel')setWelcome('');
        if(next!=='journal')setAllNotes(false);
        if(next!=='travel'&&next!=='journal')setVisiting('');
        setPage(next);
    }
    const [studio, setStudio] = useState('');
    const [voiceId,setVoiceId]=useState('');
    const voiceChar=characters.find(c=>c.id===voiceId);
    const openVoice=(id:string)=>{setVoiceId(id);petEvent('语料工坊');};
    const workshop=voiceChar && state && <Suspense fallback={<p>正在打开语料工坊…</p>}>
        <VoiceWorkshop key={voiceChar.id} state={state} char={voiceChar} close={()=>setVoiceId('')}/>
    </Suspense>;
    const [busy, setBusy] = useState(false);
    const [switchingLook,setSwitchingLook]=useState(false);
    const [pickerTarget, setPickerTarget] = useState<{slot:number;id?:string} | null>(null);
    const active = (state?.active || [])
        .map(id => characters.find(c => c.id === id))
        .filter((c): c is CharacterProfile => Boolean(c));
    const primary=primaryPet(active.map(c=>c.id),state?.primaryId);
    const latestRoster=useRef(active);
    latestRoster.current=active;
    const changedRoster='阵容已变化，请重新选择伙伴';
    function removeMissingMembers(s:PetState){
        s.active=s.active.filter(id=>characters.some(c=>c.id===id));
    }
    const staleTarget=!!pickerTarget && active[pickerTarget.slot]?.id!==pickerTarget.id;
    useEffect(()=>{
        if(pickerOpen && staleTarget){
            setPickerOpen(false);
            os.addToast(changedRoster,'info');
        }
    },[pickerOpen,staleTarget,os.addToast]);
    const [outfitOpen, setOutfitOpen] = useState(false);
    const [closetId,setClosetId]=useState('');
    useEffect(()=>{if(os.isLocked)setClosetId('');},[os.isLocked]);
    const [stageMenu, setStageMenu] = useState('');
    const [more,setMore]=useState<'menu'|'background'|'stickers'|null>(null);
    const photo=usePetBackdrop(state?.backdropId);
    const closeMore=()=>setMore(null);
    useLocalBackHandler(()=>{
        if(more==='background')setMore('menu');
        else if(more)closeMore();
        else setStageMenu('');
        return true;
    },70,!!more || !!stageMenu);
    const stagePress=useRef<{pointer:number;x:number;y:number;timer:number;held:boolean} | null>(null);
    const cancelStagePress=()=>{
        if(stagePress.current)window.clearTimeout(stagePress.current.timer);
        stagePress.current=null;
    };
    useEffect(()=>{
        window.addEventListener('blur',cancelStagePress);
        document.addEventListener('visibilitychange',cancelStagePress);
        return ()=>{
            window.removeEventListener('blur',cancelStagePress);
            document.removeEventListener('visibilitychange',cancelStagePress);
            cancelStagePress();
        };
    },[page,studio,state?.active.join('|')]);
    const [stageMotion, setStageMotion] = useState<{id: string; motion: Motion|'touch'; seq: number; snack: number | null}>({
        id: '',
        motion: 'idle',
        seq: 0,
        snack: null,
    });

    const [stagePokes]=useState(createPokeCounter);
    function clearStageMotion(){
        setStageMotion(prev=>prev.id?{...prev,id:'',motion:'idle',snack:null}:prev);
    }
    const careId=page==='care'?primary:undefined;
    React.useLayoutEffect(()=>{
        stagePokes.reset();
        clearStageMotion();
        return ()=>{serving.current++;};
    },[page,studio,stagePokes,careId]);
    useEffect(()=>{
        const motion=stageMotion.motion;
        if(motion==='idle')return;
        const duration=motion==='eat'?EAT_MS:motion==='jump'?JUMP_MS:motion==='touch'?900:motion==='sleepy'?4000:3000;
        const timer=window.setTimeout(()=>{
            if(motion==='eat')triggerStageMotion(stageMotion.id,'jump');
            else clearStageMotion();
        },duration);
        return ()=>window.clearTimeout(timer);
    },[stageMotion]);

    const {requestConfirm, confirmDialog} = useConfirmDialog({portal: true});

    usePetSettlement(state && hasActivePets(state) ? null : state);

    useAppShortcut(AppID.DesktopPet, intent => {
        closeMore();setStudio('');setWelcome('');setVisiting('');setAllNotes(false);
        navigate(tabs.find(t => t[0] === intent.entryId)?.[0] || 'stage');
        if (intent.characterId) choose(intent.characterId);
    });

    useLocalBackHandler(
        () => {
            if (studio) setStudio('');
            else navigate('stage');
            return true;
        },
        65,
        !!studio || page !== 'stage',
    );

    const change = (fn: (s: PetState) => void, done?: () => void) =>
        void changePets(fn)
            .then(done)
            .catch(e => os.addToast(e.message, 'error'));

    const openStudio = characters.find(c => c.id === studio);
    if (openStudio) return <>{workshop}
        <Suspense fallback={<div className="pet-studio" data-pet-private data-tide={state?.tide || 'day'}>
            <div className="pet-studio-wait">
                <button type="button" className="pet-studio-back" aria-label="返回" onClick={()=>setStudio('')}><CaretLeft size={23}/></button>
                正在打开造型室…
            </div>
        </div>}>
            <PetStudio tide={state?.tide || 'day'} char={openStudio} close={() => setStudio('')} report={os.addToast}
                voice={()=>openVoice(openStudio.id)} voiceBusy={!!voiceChar}/>
        </Suspense>
    </>;

    if (!state || loadingLook) {
        return (
            <main className="pet-home" data-pet-theme="sakura" data-tide="day">
                <header className="pet-header">
                    <button type="button" onClick={os.closeApp} aria-label="返回桌面">
                        <ArrowLeft size={20}/>
                    </button>
                    <h1>随行桌宠</h1>
                </header>
                <div className="pet-scroll">
                    <p className="pet-empty-box">{error || '正在打开随行桌宠…'}</p>
                </div>
            </main>
        );
    }

    const theme = resolvePetTheme(state);
    const scalePx = resolvePetScalePx(state);

    const cared=active.find(c=>c.id===primary);
    const pet=cared&&state.pets[cared.id];
    const resting=browsing?characters.filter(c=>state.pets[c.id]&&!state.active.includes(c.id)):[];
    const reader=browsing && visiting && characters.find(c=>c.id===visiting&&state.pets[c.id]);
    const char=reader||cared||(browsing?resting[0]:characters[0]);
    const released=!!char && isPetReleased(state,char.id);
    async function toggleRelease(){
        if(!char)return;
        const id=char.id;
        const stale=new Error(changedRoster);
        let changed=false;
        try{
            await changePets(s=>{
                removeMissingMembers(s);
                if(!active.length && !s.active.length){
                    togglePet(s,id);
                    changed=true;
                }
                if(!s.active.includes(id))throw stale;
                // Apply the action shown when pressed, even if another write just finished.
                changed=setPetReleased(s,id,!released) || changed;
            });
            if(changed)petEvent(released?'收回桌宠':'启用');
        }catch(error){
            if(error!==stale)petEvent('阵容写入失败');
            os.addToast(error===stale?changedRoster:'未能保存桌宠显示状态，请重试','error');
        }
    }
    const onStage=(c:CharacterProfile)=>stagePet(performer?.chibiStudio?.vectorPet && performer.id===c.id ? performer : c,state);
    const showcaseList=page==='stage'?(active.length?active:char?[char]:[]).map(onStage):[];
    const still=!!char && !!state.stillIds?.includes(char.id);
    async function switchLook(id:string,useStill:boolean){
        if(switchingLook || useStill===still)return;
        setSwitchingLook(true);
        try{
            await changePets(s=>setStillPet(s,id,useStill));
            petEvent(useStill?'切回手办':'切回动态造型');
            clearStageMotion();
        }catch{
            petEvent('形象切换写入失败');
            os.addToast('未能保存桌宠形象选择，请重试','error');
        }finally{setSwitchingLook(false);}
    }
    const readOnly=!!char&&!state.active.includes(char.id);
    function switchPartner(id:string){
        if(!id){setAllNotes(true);return;}
        if(state!.active.includes(id)){choose(id);return;}
        setVisiting(id);setWelcome('');setAllNotes(false);
    }

    const headingOut=state.pets[departure]?.outing;
    const returning=state.cards?.find(c=>c.arrival && LANDMARKS[c.s] && c.c.some(id=>characters.some(ch=>ch.id===id)));
    const journalFilter = allNotes?'':char?.id||'';
    const entries = page !== 'journal' ? [] : state.journal
        .filter(e => !journalFilter || entryFor(e,journalFilter))
        .sort((a,b)=>b.timestamp-a.timestamp);
    const triggerStageMotion = (id: string, motion: Motion|'touch', snack: number | null = null) => {
        setStageMotion(prev => ({id, motion, seq: prev.seq + 1, snack}));
    };

    async function tellTask(source: string|Card, c: CharacterProfile, job='') {
        if (busy || !state) return;
        setBusy(true);
        try {
            await changePets(s => {
                if(typeof source!=='string')return rememberLetter(s,source,c);
                const entry=s.journal.find(e=>e.id===source);
                if(!entry||entry.lines.length!==1)return;
                const destination=LANDMARKS.find(l=>l.name===(entry.experience?.label||entry.appLabel))?.id;
                if(destination||entry.experience?.kind==='afterTrip')return;
                const text=localReaction(s,c.id,entry.experience?.kind==='afterStudy'||job.includes('结课')?'study':'work');
                if(entry.lines[0].text!==text)entry.lines.push({charId:c.id,charName:c.name,text});
            });
        } catch {
            os.addToast('这段见闻没能保存，原手记已保留', 'info');
        } finally {
            setBusy(false);
        }
    }

    async function remove(id?:string) {
        if(!state||(!id&&journalFilter))return;
        const targets=new Set(entries.filter(e=>(!id||e.id===id)&&(!journalFilter||personalEntry(e,journalFilter))).map(e=>e.id));
        if(!targets.size)return;
        const shared=entries.some(e=>targets.has(e.id)&&!personalEntry(e,e.lines[0]?.charId));
        if(!await requestConfirm({
            title:id?'删除这条手记？':'清空所有伙伴的手记？',
            message:shared?'这会同时移除相关伙伴的共同记录，删除后无法恢复。':'删除后无法恢复。',
            confirmText:'删除',
        }))return;
        change(s=>{
            s.journal=s.journal.filter(e=>!targets.has(e.id)||(journalFilter&&!personalEntry(e,journalFilter)));
        });
    }

    const openPickerForSlot = (slotIdx: number | null) => {
        closeMore();setStageMenu('');
        setPickerTarget(slotIdx===null?null:{slot:slotIdx,id:active[slotIdx]?.id});
        setPickerOpen(true);
    };
    async function confirmReplacement(slot:number,member:CharacterProfile){
        if(!await requestConfirm({
            title:'替换这位桌宠？',
            message:`为第 ${slot+1} 位的「${member.name}」挑选替换伙伴。原来的造型和记录都会保留。`,
            confirmText:'挑选伙伴',variant:'info',
        }))return;
        if(latestRoster.current[slot]?.id!==member.id){
            os.addToast(changedRoster,'info');
            return;
        }
        openPickerForSlot(slot);
        petEvent('头像换宠');
    }
    async function pickForSlot(slot:number,c:CharacterProfile){
        const stale=new Error(changedRoster);
        try{
            await changePets(s=>{
                removeMissingMembers(s);
                // Another tab may have changed the occupant since confirmation.
                if(pickerTarget?.slot!==slot || s.active[slot]!==pickerTarget.id || s.active.includes(c.id))throw stale;
                replacePetSlot(s,slot,c.id);
                if(pickerTarget.id || isSelfPet(c.id))s.primaryId=c.id;
            });
            if(pickerTarget?.id)clearStageMotion();
            petEvent('出勤');
        }catch(error){
            if(error!==stale)petEvent('阵容写入失败');
            os.addToast(error===stale?changedRoster:'未能保存出勤阵容，请重试','error');
        }
    }

    return (
        <>{workshop}<main className="pet-home" data-pet-theme={theme} data-tide={state.tide || 'day'} data-section={page} data-statusbar-tone={state.tide==='night'?'light':undefined}>
            <header className="pet-header">
                <button type="button" onClick={os.closeApp} aria-label="返回桌面"><CaretLeft size={23} weight="bold"/></button>
                <h1>{(page==='care'||page==='travel'||page==='journal')&&(page==='care'?cared:char)?
                    <PetCompanionPicker section={page} state={state} primary={primary} active={active}
                        resting={resting} pet={page==='care'?cared:char} all={page==='journal'&&allNotes}
                        select={switchPartner}/>: '随行桌宠'}</h1>
                <span className="pet-tide-coins" aria-label={`团子币 ${state.coins}`}>
                    <DangoCoinSvg size={22}/>{state.coins}
                </span>
                <button type="button" aria-label="更多" aria-haspopup="dialog" aria-expanded={!!more}
                    onClick={()=>{setStageMenu('');setMore('menu')}}><DotsThree size={30} weight="bold"/></button>
            </header>

            <div className="pet-scroll" key={browsing||page==='care'?page+(char?.id||''):page}>
                {page !== 'stage' && <TideChapter section={page}/>}
                {page === 'stage' && (
                    <>
                        <section className="pet-tide-scene" aria-label="桌宠互动舞台">
                            <TideArt photo={photo} lights={state.glints!==false}/>
                            {showcaseList.length ? (
                                <div className="pet-tide-actors" data-count={showcaseList.length} style={{'--stage-size':scalePx} as React.CSSProperties}>
                                    {showcaseList.map((member,index) => {
                                        const focused = member.id === char?.id;
                                        const sailing=state.pets[member.id]?.outing?.kind==='travel';
                                        const m = stageMotion.id === member.id ? stageMotion.motion : atComputer(state.pets[member.id])?'study':'idle';
                                        return (
                                            <button
                                                type="button"
                                                key={member.id}
                                                data-index={index}
                                                className={'pet-tide-actor' + (focused ? ' is-focused' : '')}
                                                aria-label={member.name+'的舞台动作'}
                                                aria-expanded={focused && stageMenu===member.id}
                                                title="轻触互动，长按选择舞台动作"
                                                onContextMenu={e=>e.preventDefault()}
                                                onClick={e=>{
                                                    if(e.detail===0){choose(member.id);setStageMenu(stageMenu===member.id?'':member.id);}
                                                }}
                                                onPointerDown={e=>{
                                                    cancelStagePress();
                                                    if(!e.isPrimary || e.button!==0)return;
                                                    e.currentTarget.setPointerCapture(e.pointerId);
                                                    const timer=window.setTimeout(()=>{
                                                        if(!stagePress.current)return;
                                                        stagePress.current.held=true;
                                                        choose(member.id);setStageMenu(member.id);
                                                    },500);
                                                    stagePress.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,timer,held:false};
                                                }}
                                                onPointerMove={e=>{
                                                    const p=stagePress.current;
                                                    if(p?.pointer===e.pointerId && Math.hypot(e.clientX-p.x,e.clientY-p.y)>7)cancelStagePress();
                                                }}
                                                onPointerUp={e=>{
                                                    const p=stagePress.current;
                                                    if(p?.pointer!==e.pointerId)return;
                                                    cancelStagePress();
                                                    if(p.held){stagePokes.reset();return;}
                                                    choose(member.id);
                                                    setStageMenu('');
                                                    if(m==='pout')return;
                                                    if(sleeping(m)){
                                                        stagePokes.reset();
                                                        triggerStageMotion(member.id,'happy');
                                                        os.addToast(member.name+' · '+localReaction(state,member.id,'wake'),'info');
                                                    }else if(stagePokes.poke(member.id,window.performance.now())){
                                                        triggerStageMotion(member.id,'pout');
                                                        os.addToast(member.name+' · '+localReaction(state,member.id,'pout'),'info');
                                                    }else triggerStageMotion(member.id,'touch');
                                                }}
                                                onPointerCancel={cancelStagePress}
                                                onLostPointerCapture={cancelStagePress}
                                            >
                                                {sailing&&<PaperSkiff part="sail"/>}
                                                <span className={'pet-tide-figure'+(!member.chibiStudio?.vectorPet && petImage(member)===member.avatar?' is-portrait':'')}>
                                                    <PetFigure
                                                        char={member}
                                                        animate
                                                        showEffects
                                                        motion={m}
                                                        motionSeq={stageMotion.id === member.id ? stageMotion.seq : 0}
                                                        activeTask={petTask(state.pets[member.id])}
                                                    />
                                                </span>
                                                {sailing&&<PaperSkiff part="bow"/>}
                                            </button>
                                        );
                                    })}
                                </div>
                            ) : <p className="pet-tide-empty">点下方空位，邀请自己或伙伴出勤。</p>}
                            <TideWave/>
                        </section>
                        <section className="pet-tide-panel" aria-label="出勤阵容">
                            {char ? <>
                                <TideName name={isSelfPet(char.id)&&char.name!=='自己'?char.name+' · 自己':char.name} expanded={stageMenu===char.id}
                                    click={()=>setStageMenu(stageMenu===char.id?'':char.id)}/>
                                {stageMenu===char.id && <div className="pet-tide-tricks" role="group" aria-label="舞台动作试玩">
                                    <button type="button" onClick={()=>{setStageMenu('');setClosetId(char.id);}}>衣柜</button>
                                    {STAGE_TRICKS.map(trick=><button key={trick.id} type="button"
                                        onClick={()=>triggerStageMotion(char.id,trick.id)}>{isSelfPet(char.id)&&trick.id==='observe'?'张望':trick.label}</button>)}
                                </div>}
                                <div className="pet-tide-tools">
                                    <button type="button" onClick={()=>setOutfitOpen(true)}><TideIcon name="outfit"/>挑穿搭</button>
                                    <button type="button" aria-label="造型室" onClick={()=>setStudio(char.id)}><TideIcon name="studio"/>造型室</button>
                                    <button type="button" onClick={()=>setMore('stickers')} aria-haspopup="dialog"><TideIcon name="stickers"/>表情工坊</button>
                                    <button type="button" disabled={!!voiceChar} onClick={()=>openVoice(char.id)}><TideIcon name="voice"/>语料工坊</button>
                                </div>
                            </> : <button className="pet-tide-create" type="button" onClick={()=>os.openApp(AppID.Character)}>前往神经链接</button>}
                            <div className="pet-tide-line"/>
                            <div className="pet-tide-lineup">
                                <div className="pet-tide-slots">
                                    {[0,1,2].map(i=>{
                                        const member=active[i] && stagePet(active[i],state);
                                        return <TideSlot key={i} slot={i} member={member} focused={!!member && member.id===char?.id}
                                            recalled={!!member && state.recalledIds?.includes(member.id)}
                                            onReplace={member?()=>void confirmReplacement(i,member):undefined}
                                            onSelect={()=>{
                                                if(!member){openPickerForSlot(i);return;}
                                                setStageMenu('');
                                                choose(member.id);
                                            }}/>;
                                    })}
                                </div>
                                <TideRelease enabled={released} disabled={!char} toggle={toggleRelease}/>
                            </div>
                        </section>
                    </>
                )}


                {page === 'care' &&
                    (cared && pet ? (
                        <>
                            <section className="pet-care-booth" aria-label={cared.name+'的状态'}>
                                <div className="pet-care-figure">
                                    <svg className="tide-care-halo" viewBox="0 0 160 172" aria-hidden="true">
                                        <ellipse cx="80" cy="151" rx="66" ry="10" fill="currentColor" opacity=".25"/>
                                        <ellipse cx="80" cy="151" rx="52" ry="7" fill="currentColor" opacity=".45"/>
                                        <ellipse cx="80" cy="151" rx="34" ry="4" fill="var(--tide-tint)" opacity=".65"/>
                                        <path fill="currentColor" d="M23 48Q24 58 30 59Q24 60 23 70Q22 60 16 59Q22 58 23 48M137 94Q138 106 145 107Q138 108 137 120Q136 108 129 107Q136 106 137 94M34 103Q35 111 39 111Q35 112 34 119Q33 112 29 111Q33 111 34 103M121 32Q122 39 126 40Q122 40 121 47Q120 40 116 40Q120 39 121 32"/>
                                    </svg>
                                    {pet.outing?.kind==='travel'&&<PaperSkiff part="sail"/>}
                                    <PetFigure
                                        char={onStage(cared)}
                                        animate
                                        showEffects
                                        motion={stageMotion.id === cared.id ? stageMotion.motion : atComputer(pet)?'study':'idle'}
                                        motionSeq={stageMotion.id === cared.id ? stageMotion.seq : 0}
                                        snackIndex={stageMotion.id === cared.id ? stageMotion.snack : null}
                                        activeTask={petTask(pet)}
                                    />
                                    {pet.outing?.kind==='travel'&&<PaperSkiff part="bow"/>}
                                </div>
                                <div className="pet-stats-list">
                                    <strong title={cared.name}>{cared.name}</strong>
                                    {(['mood', 'satiety', 'energy'] as const).map((key, i) => {
                                        const val = pet[key];
                                        return (
                                            <div className="pet-stat-row" key={key}>
                                                <span>
                                                    <svg viewBox="0 0 16 16" aria-hidden="true">
                                                        <path d={['M8 14C4 11 1 9 1 5Q2-1 8 4Q14-1 15 5C15 9 12 11 8 14','M8 4Q7 0 13 1Q13 4 8 4M8 5Q1 2 1 8Q1 13 5 15L8 14L11 15Q15 13 15 8Q15 2 8 5','M9 0L2 9H7L6 16L14 6H9Z'][i]}/>
                                                    </svg>
                                                    {['心情', '饱食', '元气'][i]}
                                                </span>
                                                <div className={'pet-jelly-bar ' + key} role="progressbar" aria-label={['心情', '饱食', '元气'][i]} aria-valuemin={0} aria-valuemax={100} aria-valuenow={val}>
                                                    <i style={{width: `${val}%`}}/>
                                                </div>
                                                <b>{val}</b>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>

                            <section className="tide-care-food">
                                <fieldset>
                                    <legend className="tide-care-title">点心铺 <small>点按投喂 · 元气 +{SNACK_ENERGY}</small></legend>
                                    <div className="pet-snacks">
                                        {snacks.map((s, i) => (
                                            <button
                                                type="button"
                                                key={s.name}
                                                disabled={state.coins < s.cost}
                                                onClick={() => {
                                                    const order=++serving.current;
                                                    change(
                                                        p => {
                                                            feed(p, cared.id, i, cared.name);
                                                            touchRecentPet(p, cared.id);
                                                        },
                                                        () => {
                                                            petEvent('投喂');
                                                            // The meal still counts if this page or companion has changed.
                                                            if(order!==serving.current)return;
                                                            triggerStageMotion(cared.id, 'eat', i);
                                                            os.addToast(cared.name+' · '+localReaction(state,cared.id,'snack'), 'success');
                                                        },
                                                    );
                                                }}
                                            >
                                                <span className="pet-snack-art">
                                                    <TideSnackSvg index={i}/>
                                                </span>
                                                <b>{s.name}</b>
                                                <small>{s.cost ? `${s.cost} 团子币` : '免费'}</small>
                                            </button>
                                        ))}
                                    </div>
                                </fieldset>
                            </section>

                            <section className="tide-care-outing" ref={outing} tabIndex={-1} aria-label="出门做点事">
                                <h2 className="tide-care-title">出门做点事</h2>
                                <PetRaising key={cared.id} section="outing" state={state} char={cared} chapter startWithTravel={openPacking} onSetSail={setDeparture}/>
                            </section>
                            <section className="tide-care-growth"><h2 className="tide-care-title">成长</h2><PetRaising section="growth" state={state} char={cared}/></section>
                        </>
                    ) : (
                        <TideBlank section="care" canInvite={!!characters.length} onGo={()=>openPickerForSlot(0)}/>
                    ))}

                {page==='travel' && (char && state.pets[char.id] ? (
                    <Suspense fallback={<p>正在翻开旅行册…</p>}>
                        <TravelAlbum key={char.id+welcome} initialCard={welcome} readOnly={readOnly} state={state} char={char}
                            onPack={!readOnly && char.id===cared?.id && (!pet?.outing || pet.outing.kind==='travel') && !pet?.task
                                ? ()=>{setOpenPacking(true);navigate('care');}
                                : undefined}
                            onTell={card=>void tellTask(card,char)}/>
                    </Suspense>
                ) : <TideBlank section="travel" canInvite={!!characters.length} onGo={()=>openPickerForSlot(0)}/>)}
                {page === 'journal' && (
                    <Suspense fallback={<p>正在翻开手记…</p>}>
                        <PetJournal characters={characters} entries={entries} owner={char} filter={journalFilter} readOnly={readOnly&&!allNotes}
                            onFilter={setAllNotes} onRemove={remove} busy={busy} onTell={tellTask}
                            cards={state.cards||[]} onCare={()=>navigate('care')}/>
                    </Suspense>
                )}

                {page === 'settings' && <Suspense fallback={<p>正在打开感知设置…</p>}>
                    <PetSettings state={state} change={change}/>
                </Suspense>}
            </div>

            <nav aria-label="随行桌宠分区">
                {tabs.map(([id, label]) => (
                    <button
                        type="button"
                        key={id}
                        aria-current={id === page ? 'page' : undefined}
                        onClick={() => navigate(id)}
                    >
                        <TideIcon name={id}/>
                        <span>{label}</span>
                    </button>
                ))}
            </nav>

            {more==='stickers' && char && <TideSheet label="表情工坊" className="pet-sticker-sheet" close={closeMore}>
                <div className="pet-tide-sheet-head">
                    <h2>表情工坊</h2>
                    <button aria-label="关闭表情工坊" type="button" onClick={closeMore}><X size={19}/></button>
                </div>
                {char.chibiStudio?.vectorPet?.project
                    ? <Suspense fallback={<p role="status">正在准备表情…</p>}>
                        <StickerWorkshop key={char.id} char={char} paper standalone openStudio={()=>{closeMore();setStudio(char.id);}}/>
                    </Suspense>
                    : <div className="pet-sticker-start">
                        <p>先为{char.name}保存造型就能导出透明立绘。制作动态表情请选择分片素体 01 或 02。</p>
                        <button type="button" onClick={()=>{closeMore();setStudio(char.id);}}>去造型室</button>
                    </div>}
            </TideSheet>}
            {more && more!=='stickers' && <TideSheet close={closeMore}>
                {more==='background' ? <Suspense fallback={<p>正在打开背景…</p>}>
                    <PetBackdropEditor initial={photo} save={savePetBackdrop} close={()=>setMore('menu')}/>
                </Suspense> : <>
                    <div className="pet-tide-sheet-head">
                        <h2>桌宠与舞台</h2>
                        <button aria-label="关闭更多" type="button" onClick={closeMore}><X size={19}/></button>
                    </div>
                    {hasAndroidPet() && <AndroidPetControl char={released && char ? onStage(char) : undefined}
                        members={active} state={state} size={scalePx} loading={!!loadingLook}/>}
                    {char?.chibiStudio?.vectorPet?.project && <>
                        <div className="pet-tide-row">桌宠形象<span><b>{char.name}</b></span></div>
                        <div className="pet-tide-segments" role="group" aria-label="桌宠形象">
                            <button type="button" data-on={still} aria-pressed={still} disabled={switchingLook}
                                onClick={()=>void switchLook(char.id,true)}>{isSelfPet(char.id)?'我的头像':petImage(char)===char.avatar?'角色头像':'手办形象'}</button>
                            <button type="button" data-on={!still} aria-pressed={!still} disabled={switchingLook}
                                onClick={()=>void switchLook(char.id,false)}>动态造型</button>
                        </div>
                        <p className="pet-look-hint">只切换桌宠显示。造型室和表情工坊仍使用动态造型。</p>
                    </>}
                    <div className="pet-tide-segments" role="group" aria-label="星汐舞台">
                        {(['day','night'] as const).map(t=><button type="button" key={t} data-on={(state.tide||'day')===t}
                            aria-current={(state.tide||'day')===t?'true':undefined} onClick={()=>change(s=>{s.tide=t})}>
                            {t==='day'?<><Sun size={18} weight="fill"/>亮版</>:<><MoonStars size={18} weight="fill"/>暗版</>}
                        </button>)}
                    </div>
                    <label className="pet-tide-row">光点<input type="checkbox" checked={state.glints!==false}
                        className="pet-switch" onChange={()=>change(s=>{s.glints=s.glints===false})}/></label>
                    <button className="pet-tide-row" type="button" onClick={()=>setMore('background')}>
                        更换背景<span>{photo?'自定义':'默认'}<CaretRight/></span>
                    </button>
                    <div className="pet-tide-row">悬浮桌宠主题色
                        <div className="pet-theme-dots" role="group" aria-label="悬浮桌宠主题色">
                            {THEMES.map(t=><button key={t.id} type="button" className={'pet-theme-dot '+t.id} aria-label={t.label}
                                title={t.label} aria-pressed={theme===t.id} onClick={()=>change(s=>{s.theme=t.id})}/>)}
                        </div>
                    </div>
                    <button className="pet-roster-btn pet-tide-row" type="button" onClick={()=>openPickerForSlot(null)}>
                        选择伙伴<span>{active.length} / 3 <CaretRight/></span>
                    </button>
                    {char && active.includes(char) && (
                        <button className="pet-tide-row" type="button" onClick={()=>openPickerForSlot(active.indexOf(char))}>
                            换伙伴或休息<span><b>{char.name}</b><CaretRight/></span>
                        </button>
                    )}
                    <PetSizeControl px={scalePx} save={value=>change(s=>setPetScalePx(s,value))}/>
                </>}
            </TideSheet>}


            <PetRosterPickerModal
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                characters={characters}
                groups={os.characterGroups || []}
                state={active.length===state.active.length?state:{...state,active:active.map(c=>c.id)}}
                targetSlot={pickerTarget?.slot??null}
                onToggleChar={c =>
                    change(
                        s => {
                            removeMissingMembers(s);
                            if(pickerTarget && (c.id!==pickerTarget.id || s.active[pickerTarget.slot]!==c.id))throw Error(changedRoster);
                            togglePet(s, c.id);
                            if (isSelfPet(c.id) && s.active.includes(c.id)) s.primaryId=c.id;
                        },
                        () => {
                            if (!state.active.includes(c.id)) petEvent('出勤');
                        },
                    )
                }
                onPickForSlot={pickForSlot}
            />

            {closetId && !os.isLocked && char?.id===closetId && createPortal(<Suspense fallback={null}>
                <PetCloset key={closetId} char={char} still={still} onClose={()=>setClosetId('')}/>
            </Suspense>,document.body)}
            <PetOutfitDrawer
                open={outfitOpen}
                char={char}
                onClose={() => setOutfitOpen(false)}
                onApplied={(lookName,hasThumbnail) => {
                    if (char) triggerStageMotion(char.id, 'cheer');
                    os.addToast((still ? `已保存「${lookName}」，在「更多」切回动态造型即可显示` : `已换上「${lookName}」`) + (hasThumbnail ? '' : '，暂未生成缩略图'), 'success');
                }}
                onError={msg => os.addToast(msg, 'error')}
            />

            {!busy && !voiceChar && !more && !pickerOpen && !outfitOpen && !closetId && !stageMenu && (headingOut?.kind==='travel'||returning) &&
                <PetTripNotice key={headingOut?.kind==='travel'?departure+headingOut.start:cardKey(returning!)}
                    traveler={departure} primary={primary} voyage={headingOut?.kind==='travel'?headingOut:undefined}
                    letter={headingOut?.kind==='travel'?undefined:returning}
                    closeDeparture={()=>setDeparture('')}
                    read={(card,id)=>{setVisiting(id===primary?'':id);setWelcome(cardKey(card));navigate('travel');}}/>}
            {confirmDialog}
        </main></>
    );
}
