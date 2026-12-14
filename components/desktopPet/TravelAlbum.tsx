import React,{useEffect,useState} from 'react';
import {CaretDown,CaretRight,EnvelopeSimple,StarFour,Gift,PaperPlaneTilt} from '@phosphor-icons/react';
import type {CharacterProfile} from '../../types';
import {travelSheet} from '../../utils/desktopPet/branchStops';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {travelLetter} from '../../utils/desktopPet/travelLetter';
import {postcardNote,cardKey,removePostcard,type Card} from '../../utils/desktopPet/raising';
import type {PetState} from '../../utils/desktopPet/state';
import {changePets} from '../../utils/desktopPet/store';
import {openPetChat,petEvent,savePetCard} from '../../utils/desktopPet/actions';
import {useOS} from '../../context/OSContext';
import {useConfirmDialog} from '../../hooks/useConfirmDialog';
import TravelFootprints from './TravelFootprints';
import TravelGuide,{AlbumSwitch,type GuidePage,type TravelView} from './TravelGuide';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import PostcardView from './PostcardView';
import {AlbumHeading} from './AlbumLeaf';
import {JourneyShore,JourneyVault,Plume} from './JourneyArt';
import './tideTravel.css';
import './journey.css';
export default function TravelAlbum({state,char,onTell,onPack,initialCard,readOnly}:{readOnly?:boolean;initialCard?:string;state:PetState;char:CharacterProfile;onTell:(c:Card)=>void;onPack?:()=>void}){
 const os=useOS(),{requestConfirm,confirmDialog}=useConfirmDialog({portal:true});
 const cards=(state.cards||[]).filter(c=>c.c.includes(char.id)).slice().reverse();
 const [filter,select]=useState<number|null>(null);
 const first=cards.find(c=>cardKey(c)===initialCard)||cards[0];
 const [selection,chooseCard]=useState(()=>first?cardKey(first):'');
 const action=state.pets[char.id]?.outing?.kind==='travel'?'查看行程':'准备旅行';
 const [direction,setDirection]=useState<'left'|'right'>();
 const sending=React.useRef(false);
 async function share(){
   const target=os.characters.find(c=>c.id===char.id);
   if(!target||!card||sending.current)return;
   sending.current=true;
   try{
     const spot=LANDMARKS[card.s],{POSTCARDS}=await import('./postcardArt');
     const art=POSTCARDS.find(a=>a.id===spot.id);
     const first=os.characters.find(c=>c.id===card.c[0]);
     const names=card.c.map(id=>os.characters.find(c=>c.id===id)?.name||'旅伴');
     const recipe={...card};
     delete recipe.arrival;
     delete recipe.pendingNote;
     await savePetCard(target.id,'user',{type:'pet_postcard',title:spot.name,text:names.join('、')+'的桌宠寄来：'+(art?postcardNote(card,art,first):'')+' · 特产：'+spot.souvenir,recipe});
     petEvent('分享明信片');
     openPetChat(os,target.id);
   }catch{os.addToast('明信片发送失败','error');}finally{sending.current=false;}
 }
 const [view,setView]=useState<TravelView>('mail');
 const [sheet,setSheet]=useState(()=>first?travelSheet(LANDMARKS[first.s].id):0);
 const [zoom,setZoom]=useState(false);
 const guide=view==='guide';
 const page=React.useRef<GuidePage|null>(null);
 const album=React.useRef<HTMLElement>(null);
 React.useLayoutEffect(()=>{
    if(view==='mail'&&page.current)album.current?.querySelector('article.pet-postcard')?.scrollIntoView({block:'start'});
 },[view]);
 function open(next:TravelView){
    if(next===view)return;
    if(next==='guide')petEvent('打开旅行图鉴');
    setZoom(false);
    setView(next);
    const pane=album.current?.closest('.pet-scroll');
    if(pane)pane.scrollTop=0;
 }
 useLocalBackHandler(()=>{if(zoom)setZoom(false);else open('mail');return true;},75,view!=='mail');
 // The selected companion owns the book. Open at the newest letter and page back in time.
 const matching=filter===null?cards:cards.filter(c=>c.s===filter);
 const i=Math.max(0,matching.findIndex(c=>cardKey(c)===selection)),card=matching[i];
 const key=card&&cardKey(card);
 React.useLayoutEffect(()=>{
    if(key&&selection!==key)chooseCard(key);
 },[key,selection]);
 const visited=state.pets[char.id]?.visited||[];
 const active=filter??card?.s;
 useEffect(()=>{
   if(readOnly||view!=='mail'||!card||card.arrival||card.read)return;
   let marked=false;void changePets(s=>{const c=s.cards?.find(x=>cardKey(x)===cardKey(card));if(c&&!c.read){c.read=true;marked=true;}}).then(()=>{if(marked)petEvent('收明信片');}).catch(()=>{});
 },[readOnly,view,card && cardKey(card),card?.arrival,card?.read]);
 async function remove(){if(!card||!await requestConfirm({title:'整理这张明信片？',message:card.c.length>1?'将从两位伙伴的旅行册中移除这张合影，图鉴和纪念品会保留。':'将从相册移除这张卡，图鉴、地标章和纪念品仍然保留。',confirmText:'移除明信片'}))return;
    await changePets(s=>removePostcard(s,card)).catch(()=>os.addToast('整理失败','error'));}
 function openLetter(letter:Card){
    select(letter.s);
    setSheet(travelSheet(LANDMARKS[letter.s].id));
    chooseCard(cardKey(letter));
    open('mail');
 }
 function turn(n:number,direction:'left'|'right'){
    const previousFocus=album.current?.querySelector<HTMLElement>('.ta-pagination button:focus,.ta-page:focus');
    const restore=previousFocus?.closest('.ta-pagination')?'[aria-label="'+previousFocus.getAttribute('aria-label')+'"]':'.ta-page';
    setDirection(direction);
    chooseCard(cardKey(matching[n]));
    setSheet(travelSheet(LANDMARKS[matching[n].s].id));
    if(previousFocus)requestAnimationFrame(()=>album.current?.querySelector<HTMLElement>(restore)?.focus({preventScroll:true}));
 }
 function filterBy(n:number|null){
    select(n);
    const station=n??cards[0]?.s;
    if(station!==undefined)setSheet(travelSheet(LANDMARKS[station].id));
    const first=n===null?cards[0]:cards.find(c=>c.s===n);
    chooseCard(first?cardKey(first):'');
    setDirection(undefined);
 }
 const keepsakes=Object.entries(state.pets[char.id]?.keepsakes||{});
 return <>
 <JourneyVault/>
 {view==='mail'&&<JourneyShore/>}
 <div className="journey-mast">
    <h2><Plume/>旅途<Plume/></h2>
    <AlbumSwitch view={view} open={open}/>
 </div>
 {guide?<TravelGuide page={page} state={state} id={char.id} name={char.name} letters={cards} read={openLetter}/>:
 <section ref={album} className="pet-travel-book" aria-label="本地群岛">
    {view==='map'?<TravelFootprints sheet={sheet} changeSheet={setSheet} visited={visited} active={active}
        zoom={zoom} onZoom={setZoom} read={n=>{filterBy(n);open('mail');}}/>:<>
    <section className="ta-letters" aria-label="明信片相册">
        {card?<PostcardView key={key} card={card} characters={os.characters} notify={s=>os.addToast(s,'info')}
            album={{readOnly,owner:char,letters:cards,page:i,total:matching.length,turn,direction,filter,select:filterBy,
                recorded:travelLetter(state,card,char.id).recorded,
                onTell:()=>onTell(card),onShare:()=>void share(),onRemove:()=>void remove()}}
        />:<>
        <AlbumHeading owner={char.name} letters={cards} filter={filter} select={filterBy}/>
        <div className="ta-empty" role="status">
            <div aria-hidden="true"><StarFour weight="fill"/><EnvelopeSimple weight="duotone"/><StarFour weight="fill"/></div>
            <p>{filter==null?'伙伴旅行归来，就能在这里收信。':'这处地标还没有寄回明信片。'}</p>
            {!cards.length&&onPack&&<button type="button" onClick={onPack}>{action} <CaretRight weight="bold" aria-hidden="true"/></button>}
        </div></>}
    </section>
    <div className="ta-extras">
    {cards.length>0&&onPack&&<button type="button" onClick={onPack}><PaperPlaneTilt weight="fill" aria-hidden="true"/>{action}</button>}
    {(visited.length>0||keepsakes.length>0)&&<details className="ta-gifts">
        <summary><Gift weight="duotone" aria-hidden="true"/>纪念品<CaretDown weight="bold" aria-hidden="true"/></summary>
        <div className="pet-souvenirs">
            {visited.map(i=><span key={i}>{LANDMARKS[i].souvenir}</span>)}
            {keepsakes.map(([k,n])=><span key={k}>{k} ×{n}</span>)}
        </div>
    </details>}
    </div>
    </>}
    {confirmDialog}
 </section>}</>;
}
