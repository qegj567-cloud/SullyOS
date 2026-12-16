import React, {useRef, useState} from 'react';
import {ArrowUp, CaretRight, MagnifyingGlassMinus, MagnifyingGlassPlus, StarFour} from '@phosphor-icons/react';
import {sheetNames,travelSheet} from '../../utils/desktopPet/branchStops';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {linelessGlyph} from './mapArt';
import TideIslands from './TideIslands';

const regions = [
    {id:'north',name:'北境',x:168,y:108},
    {id:'west',name:'西林',x:76,y:206},
    {id:'east',name:'东岸',x:313,y:192},
    {id:'south',name:'南港',x:221,y:312},
];
const stops=LANDMARKS.map((spot,station)=>({...spot,station,line:travelSheet(spot.id)}));

type Props={
    sheet:number;
    changeSheet:(next:number)=>void;
    visited:number[];
    active?:number;
    read:(station:number)=>void;
    zoom:boolean;
    onZoom:(next:boolean)=>void;
};

export default function TravelFootprints({sheet,changeSheet,visited,active,read,zoom,onZoom}:Props) {
    const groups=useRef(new Map<string,HTMLElement>());
    const atlas=useRef<HTMLDivElement>(null);
    const [current,setCurrent]=useState(active==null?'':LANDMARKS[active]?.region);
    const marks=new Set(visited);
    const line=stops.filter(s=>s.line===sheet);
    const areas=regions.map(region=>{
        const subset=line.filter(stop=>stop.region===region.id);
        return {...region,subset,count:subset.filter(s=>marks.has(s.station)).length};
    });

    function showArea(id:string){
        setCurrent(id);
        const target=groups.current.get(id);
        target?.focus({preventScroll:true});
        target?.scrollIntoView({block:'start'});
    }
    function top(){
        const scroll=atlas.current?.closest('.pet-scroll');
        if(scroll)scroll.scrollTop=0;
        atlas.current?.querySelector<HTMLButtonElement>('button[data-current="true"]')?.focus({preventScroll:true});
    }
    React.useLayoutEffect(()=>{
        const pane=atlas.current;
        if(!pane||!zoom)return;
        const region=regions.find(r=>r.id===current);
        pane.scrollLeft=(pane.scrollWidth*(region?.x??195)/390)-pane.clientWidth/2;
        pane.scrollTop=(pane.scrollHeight*((region?.y??183)-25)/366)-pane.clientHeight/2;
    },[zoom,current]);
    return <section className="ta-atlas" aria-label="本地群岛">
        <div className="ta-chart">
            <div className="ta-window" ref={atlas} data-zoom={zoom}>
                <div className="ta-scene">
                    <TideIslands/>
                    {areas.map(({id,name,x,y,subset,count})=>{
                        return <button key={id} data-region={id} data-current={id===current}
                            aria-label={name+'，已到访 '+count+' / '+subset.length+' 站'}
                            style={{left:x/390*100+'%',top:y/366*100+'%'}}
                            onClick={()=>showArea(id)}>
                            <span>{name}</span>
                            <i aria-hidden="true">{subset.map(s=><b className="ta-mark" key={s.id} data-seen={marks.has(s.station)}/>)}</i>
                        </button>;
                    })}
                </div>
            </div>
            {!zoom&&<div className="ta-stamps">
                <span>已到访 {marks.size} / {LANDMARKS.length}</span>
                <span className="ta-key" aria-label="岛名下每颗菱形对应当前线路的一站">
                    <i className="ta-mark" data-seen="true"/>去过
                    <i className="ta-mark" data-seen="false"/>未去
                </span>
            </div>}
            <button className="ta-loupe" aria-label={zoom?'缩小地图':'放大地图'} onClick={()=>onZoom(!zoom)}>
                {zoom?<MagnifyingGlassMinus weight="bold"/>:<MagnifyingGlassPlus weight="bold"/>}
            </button>
        </div>
        <div className="ta-lines" role="group" aria-label="旅行线路">
            {sheetNames.map((label,n)=><button key={label} aria-pressed={sheet===n} onClick={()=>changeSheet(n)}>
                <StarFour weight="fill" aria-hidden="true"/>{label}
            </button>)}
        </div>
        {areas.map(({id,name,subset,count})=><section className="ta-region" key={id}
            ref={node=>{if(node)groups.current.set(id,node);else groups.current.delete(id);}}
            aria-label={name} tabIndex={-1}>
            <h3><StarFour aria-hidden="true" weight="fill"/>{name}<small>到访 {count} / {subset.length}</small>
                <button aria-label="回到地图" onClick={top}><ArrowUp weight="bold"/></button>
            </h3>
            {subset.map(s=>
                <button key={s.id} className="ta-station" data-spot={s.id} onClick={()=>read(s.station)}>
                    <svg viewBox="-12 -12 24 24" aria-hidden="true" dangerouslySetInnerHTML={{__html:linelessGlyph(s.icon)}}/>
                    <span>{s.name}</span>
                    <i className="ta-mark" data-seen={marks.has(s.station)} role="img"
                        aria-label={marks.has(s.station)?'已到访':'未到访'}/>
                    <CaretRight aria-hidden="true"/>
                </button>)}
        </section>)}
    </section>;
}
