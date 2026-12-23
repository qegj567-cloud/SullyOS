import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {BookOpenText,Check,EnvelopeSimple,LockSimple,MagnifyingGlass,MapTrifold,MapPin,StarFour,X} from '@phosphor-icons/react';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {LANDMARKS,REGIONS} from '../../utils/desktopPet/islands';
import {sheetNames,travelSheet} from '../../utils/desktopPet/branchStops';
import {collectedPrints,printId,type Card} from '../../utils/desktopPet/raising';
import {travelStories} from '../../utils/desktopPet/travelStories';
import type {PetState} from '../../utils/desktopPet/state';
import {petEvent} from '../../utils/desktopPet/actions';
import {linelessGlyph} from './mapArt';
import {buildPostcardArtworkSVG,POSTCARDS} from './postcardArt';
import {GuideHarbor,PrintLock} from './JourneyArt';
import {matchesSearch} from '../../utils/textSearch';
import SearchField from '../os/SearchField';
import './travelGuide.css';

const editions=['风景版','档案特印'] as const;
const stops=LANDMARKS.map((spot,s)=>({...spot,s,line:travelSheet(spot.id),regionInfo:REGIONS.find(r=>r.id===spot.region)!}));
const hints:Record<string,string>={
    east:'东岸随时能去。带东岸护符，往这边来的机会更大。',
    west:'带便携茶杯，或把见闻升到 2 级，就能进西林。',
    north:'带迷你折叠帐篷，或把手艺、见闻中任一项升到 2 级，就能去北境。',
    south:'带手提纸灯笼、蜂蜜松饼或栗子蛋糕，或把亲和升到 2 级，就能去南港。',
};

export type TravelView='mail'|'map'|'guide';
export function AlbumSwitch({view,open}:{view:TravelView;open:(view:TravelView)=>void}){
    const tabs = [
        ['mail','来信',EnvelopeSimple],
        ['map','足迹',MapTrifold],
        ['guide','图鉴',BookOpenText],
    ] as const;
    return <div className="tg-switch" role="group" aria-label="旅途视图">
        {tabs.map(([id,label,Icon])=><button key={id} onClick={()=>open(id)} aria-current={view===id?'page':undefined}>
            <Icon aria-hidden="true" weight={view===id?'fill':'duotone'}/>{label}
        </button>)}
    </div>;
}

// Only the page of scenery is rendered here. The signed original stays in the album.
function Picture({station,v}:{station:number;v:number}){
    const uri=useMemo(()=>{
        const art=POSTCARDS.find(p=>p.id===stops[station].id);
        if(!art)return '';
        return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(buildPostcardArtworkSVG(art,'guide',{dual:false,special:!!v,paperGrain:false,sceneryOnly:true}));
    },[station,v]);
    return <img loading="lazy" decoding="async" src={uri} alt={stops[station].name+' · '+editions[v]}/>;
}

function Cover({total,places,name}:{total:number;places:number;name:string}){
    return <div className="tg-cover">
        <GuideHarbor/>
        <small>{name}的旅行图鉴</small><h2>本地群岛</h2>
        <div><MapPin weight="fill"/>{places}/{stops.length} 站 <StarFour weight="fill"/>{total}/{stops.length*2} 版</div>
    </div>;
}

export type GuidePage={sheet:number;missing:boolean;query:string;station:number};
type GuideProps={page:React.MutableRefObject<GuidePage|null>;state:PetState;id:string;name:string;letters:Card[];read:(c:Card)=>void};
export default function TravelGuide({state,id,name,letters,read,page}:GuideProps){
    const marks=collectedPrints(state,id);
    const visited=new Set(state.pets[id]?.visited||[]);
    const [sheet,setSheet]=useState(page.current?.sheet??-1);
    const [missing,onlyMissing]=useState(page.current?.missing??false);
    const [query,search]=useState(page.current?.query??'');
    const root=useRef<HTMLElement>(null);
    useLayoutEffect(()=>{
        const target=page.current;
        if(target)root.current?.querySelector('[data-station="'+target.station+'"]')?.scrollIntoView({block:'start'});
        page.current=null;
    },[page]);
    function firstPage(){
        const section=root.current;
        const pane=section?.closest('.pet-scroll');
        if(section&&pane&&section.getBoundingClientRect().top<pane.getBoundingClientRect().top)
            section.scrollIntoView({block:'start'});
    }
    const [selected,pick]=useState<number|null>(null);
    const dialog=useRef<HTMLDialogElement>(null);
    const spot=selected===null?null:stops[Math.floor(selected/2)];
    const version=selected===null?0:selected%2;
    const owned=selected!==null&&marks.has(selected);
    const original=letters.find(c=>printId(c.s,c.v)===selected);
    const done=(s:number)=>marks.has(printId(s,0))&&marks.has(printId(s,1));
    const results=stops.filter(l=>(sheet===-1||l.line===sheet)&&(!missing||!done(l.s))&&
        matchesSearch([l.name,l.souvenir,l.regionInfo.name,l.sub].join(' '),query));
    const shown=selected!==null;
    useEffect(()=>{
        if(!shown)return;
        const el=dialog.current!;
        el.showModal();
        return ()=>el.close();
    },[shown]);
    useLocalBackHandler(()=>{pick(null);return true;},90,shown);
    function show(key:number){
        pick(key);
        if(marks.has(key))petEvent('查看图鉴藏品');
    }
    return <section ref={root} className="tg" aria-label="旅行图鉴">
        <Cover total={marks.size} places={visited.size} name={name}/>
        <div className="tg-tools">
            <div className="tg-lines" role="group" aria-label="图鉴线路">{['全部',...sheetNames].map((label,i)=>
                <button key={i} aria-current={sheet===i-1?'true':undefined} onClick={()=>{firstPage();setSheet(i-1);}}>{label}</button>)}</div>
            <div className="tg-search"><label><MagnifyingGlass weight="bold"/><SearchField icon={false} className="flex-1 -mr-2.5" inputClassName="" aria-label="搜索地标或纪念品" placeholder="搜索地标或纪念品" value={query} onChange={value=>{firstPage();search(value);}}/></label>
                <label><input type="checkbox" checked={missing} onChange={e=>{firstPage();onlyMissing(e.target.checked);}}/>仅看未集齐</label>
            </div>
        </div>
        {results.map(l=><article key={l.id} className="tg-stop" data-station={l.s} data-blank={!marks.has(printId(l.s,0))&&!marks.has(printId(l.s,1))}>
            <header>
                <svg viewBox="-12 -12 24 24" aria-hidden="true" dangerouslySetInnerHTML={{__html:linelessGlyph(l.icon)}}/>
                <h3>{l.name}</h3>
                {done(l.s)?<b><Check weight="bold"/>集齐</b>:<small>{visited.has(l.s)?'已到访':l.regionInfo.name.split(' ')[0]}</small>}
            </header>
            <div className="tg-pair">{editions.map((edition,v)=>{
                const key=printId(l.s,v),has=marks.has(key);
                return <button key={v} onClick={()=>show(key)} data-version={v} aria-label={l.name+' · '+edition+(has?' · 已收集':' · 未收集')}>
                    {has?<Picture station={l.s} v={v}/>:<span className="tg-empty">
                        {marks.has(printId(l.s,1-v))?<><PrintLock/><small>旅行提示</small></>:<LockSimple weight="duotone"/>}
                    </span>}
                    <span>{v===1&&<StarFour weight="fill"/>}{edition}</span>
                </button>;
            })}</div>
            {visited.has(l.s)&&<p>纪念品　{l.souvenir}</p>}
        </article>)}
        {!results.length&&<div className="tg-none"><p>{!query.trim()&&missing?'这条线路的两版都集齐了。':'未找到匹配的地标'}</p>
            <button onClick={()=>{search('');onlyMissing(false);setSheet(-1);}}>显示全部地标</button></div>}
        {spot&&<dialog ref={dialog} aria-label="图鉴详情" onCancel={e=>{e.preventDefault();pick(null);}}>
            <header><h3>{spot.name}</h3><button aria-label="关闭图鉴详情" onClick={()=>pick(null)}><X weight="bold"/></button></header>
            <small>{sheetNames[spot.line]} · {spot.regionInfo.name}</small>
            <div className="tg-lines">{editions.map((title,v)=><button key={v} aria-current={v===version?'true':undefined} disabled={v===version} onClick={()=>show(printId(spot.s,v))}>{!marks.has(printId(spot.s,v))&&<LockSimple/>}{title}</button>)}</div>
            {owned?<><Picture station={spot.s} v={version}/><p>{travelStories[spot.id][version]}</p>
                <small>纪念品　{spot.souvenir}</small>
                {original?<button className="pet-primary" onClick={()=>{page.current={sheet,missing,query,station:spot.s};pick(null);read(original);}}>查看这版来信</button>:<p>原信已整理，图鉴里还留着这幅画。</p>}</>:
                <><div className="tg-hint"><svg viewBox="-12 -12 24 24" aria-hidden="true" dangerouslySetInnerHTML={{__html:linelessGlyph(spot.icon)}}/>{spot.sub}</div>
                <p>{hints[spot.region]}</p><p>{version?'想遇见特印奇遇，带上复古胶片机，特印机会升到 80%。':'不带胶片机，便当选免费饼干，收到风景版的机会是 80%。'}</p>
                <small>在「照顾」里的「出门做点事」选择旅行。</small></>}
        </dialog>}
    </section>;
}
