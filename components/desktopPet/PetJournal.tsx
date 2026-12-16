import {usePetLooks} from '../../utils/desktopPet/usePetLooks';
import React from 'react';
import {BookOpenText, CaretLeft, CaretRight, Sparkle, StarFour, Trash} from '@phosphor-icons/react';
import {useOS} from '../../context/OSContext';
import type {CharacterProfile} from '../../types';
import {useBlobRefUrl} from '../../utils/blobRef';
import {travelLetter} from '../../utils/desktopPet/travelLetter';
import type {Card} from '../../utils/desktopPet/raising';
import {petImage,personalEntry,type Entry} from '../../utils/desktopPet/state';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {travelAnecdotes} from '../../utils/desktopPet/travelAnecdotes';
import {TideBlank} from './TideChapter';
import {JournalHeading, JournalCover, JournalQuill} from './JournalArt';
import './petJournal.css';

const legacyStories=new Set(Object.values(travelAnecdotes));
const entriesPerPage=5;

function Portrait({char,name}:{char?:CharacterProfile;name:string}) {
    const vector = char?.chibiStudio?.vectorPet?.img;
    const src = useBlobRefUrl(vector || (char ? petImage(char) : ''));
    return <span className="tide-portrait" aria-hidden="true">
        {src ? <img alt="" loading="lazy" className={vector?'is-figure':''} src={src}/> : name.slice(0,1)}
    </span>;
}

type Props = {
    entries:Entry[];
    owner?:CharacterProfile;
    readOnly:boolean;
    cards:Card[];
    filter:string;
    onFilter:(all:boolean)=>void;
    onRemove:(id?:string)=>void;
    busy:boolean;
    onTell:(id:string|Card, char:CharacterProfile, story?:string)=>void;
    onCare:()=>void;
};

function dayOf(date:Date) {
    return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
}

function dateLabel(date:Date, today:Date) {
    if (dayOf(date)===dayOf(today)) return '今天';
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate()-1);
    if (dayOf(date)===dayOf(yesterday)) return '昨天';
    return (date.getFullYear()===today.getFullYear()?'':date.getFullYear()+'年')+(date.getMonth()+1)+'月'+date.getDate()+'日';
}

export function PetJournal({entries,owner,cards,readOnly,filter,onFilter,onRemove,busy,onTell,onCare}:Props) {
    const os = useOS();
    const {characters}=usePetLooks(os.characters);
    const book=React.useRef<HTMLDivElement>(null);
    const swipe=React.useRef<{x:number;y:number}|null>(null);
    const [index,setIndex]=React.useState(0);
    const pages=Math.max(1,Math.ceil(entries.length/entriesPerPage));
    const page=Math.min(index,pages-1);
    React.useEffect(()=>setIndex(0),[filter]);
    React.useEffect(()=>setIndex(i=>Math.min(i,pages-1)),[pages]);
    function turn(next:number) {
        if(next<0||next>=pages||next===page)return;
        setIndex(next);
        book.current?.closest('.pet-scroll')?.scrollTo({top:0});
    }
    function beginSwipe(e:React.TouchEvent) {
        swipe.current=null;
        if(pages===1||e.touches.length!==1||(e.target as Element).closest('button,nav'))return;
        const {clientX:x,clientY:y}=e.touches[0];
        if(x>24&&x<window.innerWidth-24)swipe.current={x,y};
    }
    function endSwipe(e:React.TouchEvent) {
        const start=swipe.current;
        swipe.current=null;
        if(!start||e.touches.length||window.getSelection()?.isCollapsed===false)return;
        const {clientX,clientY}=e.changedTouches[0];
        const dx=clientX-start.x;
        if(Math.abs(dx)>=55&&Math.abs(dx)>Math.abs(clientY-start.y)*1.6)turn(page+(dx<0?1:-1));
    }
    if (!entries.length) return <>
        <JournalHeading/>
        <div className="diary-waiting">
            <JournalCover/>
            {readOnly?<p>还没有这位伙伴的手记</p>:<TideBlank section="journal" onGo={onCare}/>}
            {filter&&<button type="button" className="diary-see-all" onClick={()=>onFilter(true)}>查看全部伙伴</button>}
        </div>
    </>;
    const people = new Map(characters.map(c=>[c.id,c]));
    const today = new Date();
    const days = new Map<string,Entry[]>();
    // Page whole entries so a shared conversation stays together. Story lookup
    // below still uses the complete journal, even if the story is on another page.
    for (const entry of entries.slice(page*entriesPerPage,(page+1)*entriesPerPage)) {
        const key = dayOf(new Date(entry.timestamp));
        if (!days.has(key)) days.set(key,[]);
        days.get(key)!.push(entry);
    }
    return <>
        <JournalHeading/>
        <div ref={book} className="tide-journal diary" onTouchStart={beginSwipe} onTouchEnd={endSwipe}
            onTouchCancel={()=>{swipe.current=null;}}>
            <div className="tide-journal-tools">
                <div role="group" aria-label="按伙伴筛选手记">
                    {owner&&<button type="button" aria-pressed={!!filter} onClick={()=>onFilter(false)}>个人手记</button>}
                    <button type="button" aria-pressed={!filter} onClick={()=>onFilter(true)}>全部伙伴</button>
                </div>
                {!filter&&<button type="button" aria-label="清空手记" onClick={()=>onRemove()}>清空</button>}
            </div>
            {Array.from(days,([day,notes])=><section key={day+'-'+page}>
                <div className="diary-date">
                    <h3><StarFour size={13} weight="fill"/>{dateLabel(new Date(notes[0].timestamp),today)}</h3>
                    <JournalQuill/>
                </div>
                {notes.map(e=>{
                    const date = new Date(e.timestamp);
                    const companion=!!filter&&e.experience?.companion===filter;
                    const trip=e.trigger==='task'&&(e.experience?.kind==='afterTrip'||LANDMARKS.some(l=>l.name===e.appLabel));
                    const traveler=companion?filter:e.lines[0]?.charId;
                    const letter=trip&&cards.find(card=>card.t===e.timestamp&&card.c[0]===e.lines[0]?.charId&&card.c.includes(traveler));
                    const canTell=letter&&letter.story&&!travelLetter({journal:entries},letter,traveler).recorded;
                    const deletable=!readOnly&&(!filter||personalEntry(e,filter));
                    const author = e.lines.length===1 && people.get(e.lines[0].charId);
                    const origin = e.trigger==='manual'?'手动借看':e.trigger==='auto'?'自动借看':'';
                    return <article key={e.id}>
                        {(companion?e.lines.slice(0,1):e.lines).map((line,i)=>{
                            const char = people.get(line.charId);
                            const reader=companion?owner:char;
                            if(i>0&&e.trigger==='task'&&e.lines[0].charId===line.charId&&(legacyStories.has(line.text)||(letter&&letter.story===line.text))){
                                return <div key={i} className="tide-trip-note">
                                    <span><BookOpenText size={16} weight="duotone" aria-hidden="true"/>{legacyStories.has(line.text)?'旧版地标故事':'旅行见闻'}</span>
                                    <p>{line.text}</p>
                                </div>;
                            }
                            return <div key={i} className="tide-journal-line">
                                <div className="diary-byline">
                                    <Portrait char={companion?owner:char} name={line.charName}/>
                                    <div className="diary-attribution">
                                        <b>{companion?owner?.name+' · 与'+line.charName+'同游':line.charName}</b>
                                        {i===0 && <div className="diary-origin">
                                            <time>{[date.getHours(),date.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':')}</time>
                                            <span>{e.appLabel}{origin && ' · '+origin}</span>
                                        </div>}
                                    </div>
                                    {i===0 && deletable && <button type="button" aria-label="删除" title="删除这条手记" onClick={()=>onRemove(e.id)}>
                                        <Trash size={16} weight="duotone"/>
                                    </button>}
                                </div>
                                <p>{line.text}</p>
                                {!readOnly&&i===0&&letter&&canTell&&reader&&<footer>
                                    <button type="button" disabled={busy} onClick={()=>onTell(letter,reader)}>
                                        <BookOpenText size={15} weight="duotone"/>听 TA 讲见闻
                                    </button>
                                </footer>}
                                {!readOnly&&!trip&&!companion&&e.trigger==='task'&&e.appLabel!=='旅行见闻'&&author&&<footer>
                                    <button type="button" disabled={busy}
                                        onClick={()=>onTell(e.id,author,e.appLabel+' · '+line.text)}>
                                        <Sparkle size={15} weight="fill"/>听 TA 讲奇遇
                                    </button>
                                </footer>}
                            </div>;
                        })}
                    </article>;
                })}
            </section>)}
            {pages>1&&<nav className="diary-pager" aria-label="手记翻页">
                <button type="button" disabled={page===0} onClick={()=>turn(page-1)}>
                    <CaretLeft weight="bold" aria-hidden="true"/>上一页
                </button>
                <span aria-live="polite" aria-atomic="true">{page+1} / {pages}</span>
                <button type="button" disabled={page===pages-1} onClick={()=>turn(page+1)}>
                    下一页<CaretRight weight="bold" aria-hidden="true"/>
                </button>
            </nav>}
        </div>
    </>;
}
