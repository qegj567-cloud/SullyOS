import {usePetLooks} from '../../utils/desktopPet/usePetLooks';
import React,{useEffect,useId,useMemo,useRef,useState} from 'react';
import ChatPostcardReader from './ChatPostcardReader';
import AlbumLeaf, {type AlbumControls} from './AlbumLeaf';
import type {CharacterProfile} from '../../types';
import {resolveRefToDataUrl} from '../../utils/blobRef';
import {resolveCharTimeZone,tsInTimeZone} from '../../utils/timezone';
import {petImage} from '../../utils/desktopPet/state';
import {cardKey,postcardNote,type Card} from '../../utils/desktopPet/raising';
import {travelIntro} from '../../utils/desktopPet/travelIntro';
import {LANDMARKS} from '../../utils/desktopPet/islands';
import {loadPetRuntime,segmentedProject} from '../../utils/desktopPet/runtime';
import {shareOrDownloadBlob} from '../../utils/shareExport';
import {petEvent} from '../../utils/desktopPet/actions';
import {buildPostcardArtworkSVG,landscapeSlots,portraitFloor,POSTCARDS,renderArchiveStampSVG} from './postcardArt';

const ns='http://www.w3.org/2000/svg';
const fullCard='0 0 880 440';
const picture={x:10,y:10,w:540,h:420};
function node(tag:string,attrs:Record<string,string|number>={}){
    const el=document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,String(value));
    return el;
}
function label(parent:Element,x:number,y:number,value:string,size:number,color='#554b44'){
    const el=node('text',{x,y,fill:color,'font-size':size,'font-family':'system-ui, sans-serif'});
    el.textContent=value;parent.append(el);
}
// SVG text does not wrap. Leave room for the signature and keep closing
// punctuation on the same line as the word before it.
function printNote(paper:Element,note:string){
    const chars=Array.from(note.trim().replace(/\s+/g,' '));
    const closing=/[，。、？！；：～…」』）】”’!?.,]/u;
    for(let row=0;row<5&&chars.length;row++){
        let n=Math.min(chars.length,17);
        if(chars.length>n){
            const min=Math.max(10,chars.length-(4-row)*17);
            for(let i=n;i>=min;i--)if(closing.test(chars[i-1])){n=i;break;}
            while(n>1&&(closing.test(chars[n])||/[「『（【“‘]/u.test(chars[n-1])))n--;
            if(row===4){
                label(paper,584,251+row*22,chars.slice(0,16).join('')+'…',16);
                break;
            }
        }
        label(paper,584,251+row*22,chars.splice(0,n).join('').trim(),16);
    }
}
function nested(host:Element,markup:string,x:number,y:number,w:number,h:number){
    const doc=new DOMParser().parseFromString(markup.trim(),'image/svg+xml');
    if(doc.querySelector('parsererror'))throw Error('明信片插画未能载入');
    const svg=document.importNode(doc.documentElement,true);
    for(const [key,v] of Object.entries({x,y,width:w,height:h}))svg.setAttribute(key,String(v));
    host.append(svg);return svg;
}
// A long accessory can extend below a shoe in the SVG bounds. Use the
// lower leg in the puppet's own coordinate system to limit that overhang.
function portraitBottom(svg:SVGSVGElement){
    const bounds=svg.getBBox();
    if(!bounds.height)return null;
    let feet=0;
    for(const leg of svg.querySelectorAll<SVGGElement>('[data-rig="legL2"],[data-rig="legR2"]')){
        const box=leg.getBBox();
        const transforms=leg.transform.baseVal;
        const matrix=transforms.numberOfItems===1 ? transforms.getItem(0).matrix : null;
        if(!matrix||!box.height)continue;
        const point=new DOMPoint(box.x+box.width/2,box.y+box.height).matrixTransform(matrix);
        feet=Math.max(feet,point.y);
    }
    // Allow five rig units for the sole of the shoe.
    return Math.min(bounds.y+bounds.height,feet ? feet+5 : Infinity);
}
function printSource(svg:SVGElement){
    // Only the album leaf shows the illustration on its own.
    const print=svg.getAttribute('viewBox')===fullCard?svg:svg.cloneNode(true) as SVGSVGElement;
    if(print!==svg)print.setAttribute('viewBox',fullCard);
    return new XMLSerializer().serializeToString(print);
}
async function paintCard(source:string,width:number,active:()=>boolean){
    const url=URL.createObjectURL(new Blob([source],{type:'image/svg+xml'}));
    try{
        const image=new Image();
        if(typeof image.decode==='function'){
            image.src=url;
            await image.decode();
        }else{
            // Older WebViews keep the vector preview. Export can still wait
            // for the SVG resource to load before drawing the full-size PNG.
            await new Promise<void>((resolve,reject)=>{
                image.onload=()=>resolve();
                image.onerror=()=>reject(Error('明信片插画未能载入'));
                image.src=url;
            });
        }
        if(!active())return;
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=width/2;
        // Rasterize this static drawing once. Avoid forcing GPU readback for
        // the filters on the illustrated paper, stamp and articulated portrait.
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        if(!ctx)throw Error('此设备无法绘制图片');
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        return canvas;
    }finally{URL.revokeObjectURL(url);}
}
async function postcardPNG(source:string){
    const canvas=await paintCard(source,1760,()=>true);
    if(!canvas)throw Error('此设备无法导出图片');
    return new Promise<Blob>((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('PNG 编码失败')),'image/png'));
}
// Chat and profile updates can replace the roster without changing either
// portrait. Keep only the values needed to compose the SVG as dependencies.
function usePortrait(c?:CharacterProfile){
    const name=c?.name;
    const project=c && segmentedProject(c);
    const image=c && (c.chibiStudio?.vectorPet?.img||petImage(c));
    return useMemo(()=>({name,project,image}),[name,project,image]);
}
export default function PostcardView({card,characters:roster,album,preview,notify,chatFallback}:{
    card:Card;
    characters:CharacterProfile[];
    album?:AlbumControls;
    preview?:boolean;
    chatFallback?:React.ReactElement;
    notify:(s:string)=>void;
}){
    const [leadId,mateId]=card.c;
    const travelers=useMemo(()=>roster.filter(c=>c.id===leadId||c.id===mateId),[roster,leadId,mateId]);
    const {characters,loading}=usePetLooks(travelers,{liveOnly:!!chatFallback});
    const lead=characters.find(c=>c.id===leadId);
    const first=usePortrait(lead);
    const second=usePortrait(characters.find(c=>c.id===mateId));
    const members=useMemo(()=>mateId?[first,second]:[first],[mateId,first,second]);
    const zone=resolveCharTimeZone(lead);
    const date=useMemo(()=>new Date(tsInTimeZone(card.t,zone)),[card.t,zone]);
    const host=useRef<HTMLDivElement>(null),uid='post'+useId().replace(/\W/g,'');
    const original=useRef<string>();
    const [reading,read]=useState<string>();
    const press=useRef<{x:number;y:number;at:number}>();
    const [ready,setReady]=useState(false),[flipped,flip]=useState(false),[saving,save]=useState(false),[failed,fail]=useState(false);
    const spot=LANDMARKS[card.s],art=POSTCARDS.find(item=>item.id===spot?.id);
    // Match the 300 CSS pixel chat card at 2x, without allocating a full-size canvas per row.
    const thumbWidth=chatFallback?600:560;
    const layout=preview?'preview':album?'album':'card';
    const note=postcardNote(card),intro=travelIntro[spot?.id]||'';
    const key=cardKey(card);
    useEffect(()=>flip(false),[key]);
    useEffect(()=>{
        const container=host.current;
        setReady(false);fail(false);read(undefined);
        if(!container||!art||loading)return;
        let live=true;
        let cancel=()=>{};
        const {x,y,w,h}=picture;
        const viewBox=layout==='card'?fullCard:[x,y,w,h].join(' ');
        const paper=node('svg',{viewBox,class:'sully-chat-card-cover',role:'img','aria-label':art.title});
        container.replaceChildren(paper);
        const names=members.map(c=>c.name||'昔日旅伴');
        const draw=async()=>{
            paper.append(node('rect',{width:880,height:440,fill:'#fcfaf5',rx:12}));
            const dual=members.length>1;
            const landscape=nested(paper,buildPostcardArtworkSVG(art,uid,{dual,paperGrain:true,special:!!card.v}),x,y,w,h);
            const slot=landscape.querySelector('.pc-char-slot')!;
            const specs=landscapeSlots(art,dual,!!card.v);
            for(const [i,c] of members.entries()){
                const spec=specs[i];let portrait:Element|null=null;
                if(c.project){
                    const runtime=await loadPetRuntime();
                    if(!live)return;
                    const mount=node('g');slot.append(mount);
                    try{portrait=await runtime.postcardPose(mount,c.project,spec.pose,spec.t);}
                    catch{mount.remove();}
                }
                if(!live)return;
                if(!portrait){
                    portrait=node('svg',{viewBox:'0 0 100 100'});
                    const src=c.image && await resolveRefToDataUrl(c.image);
                    if(!live)return;
                    portrait.append(node('circle',{cx:50,cy:50,r:44,fill:'#ffe6d4'}));
                    if(src?.startsWith('data:image/'))portrait.append(node('image',{href:src,width:100,height:100}));
                    else label(portrait,31,65,(c.name||'旅伴').slice(0,1),40);
                    slot.append(portrait);
                }
                // Both bodies share a viewBox, but shoes and poses have different baselines.
                let y=spec.y;
                if(art.id!=='localhost_onsen' && portrait instanceof SVGSVGElement){
                    const bottom=portraitBottom(portrait),view=portrait.viewBox.baseVal;
                    const scale=Math.min(spec.w/view.width,spec.h/view.height);
                    if(bottom!=null)y=portraitFloor(spec,!!card.v)-spec.h/2-(bottom-view.y-view.height/2)*scale;
                }
                for(const [k,v] of Object.entries({x:spec.x,y,width:spec.w,height:spec.h}))portrait.setAttribute(k,String(v));
            }
            paper.append(node('path',{d:'M561 21V419',stroke:'#d6c9ba','stroke-dasharray':'4 7'}));
            label(paper,584,41,art.archiveNo,13,art.stampInk);
            label(paper,584,82,art.title,18);label(paper,584,109,art.coord,15);
            nested(paper,renderArchiveStampSVG(art,uid),780,24,74,74);
            intro.match(/.{1,20}/gu)?.forEach((line,i)=>label(paper,584,144+i*19,line,13,art.stampInk));
            printNote(paper,note);
            label(paper,584,361,names.join(' & ').slice(0,17),17);
            label(paper,584,384,date.toLocaleDateString('zh-CN'),14);
            label(paper,584,414,'特产 · '+art.souvenir,15,art.stampInk);
            label(paper,584,216,card.v?'档案特印':'风景版',13,art.stampInk);
            if(!live)return;
            setReady(true);
            // A chat row is static, yet painting it on first scroll otherwise
            // replays hundreds of SVG paths. Keep full vectors for export.
            if(layout==='card' && typeof Image.prototype.decode==='function'){
                const prepare=async()=>{
                    if(!live)return;
                    const source=printSource(paper);
                    const thumb=await paintCard(source,thumbWidth,()=>live);
                    if(!thumb||!live)return;
                    thumb.className='sully-chat-card-cover';
                    thumb.setAttribute('role','img');
                    thumb.setAttribute('aria-label',art.title);
                    thumb.style.cssText='width:100%;height:auto;display:block';
                    original.current=source;
                    paper.replaceWith(thumb);
                };
                const schedule=()=>{void prepare().catch(()=>{ /* Keep the original SVG on unsupported devices. */ });};
                if(window.requestIdleCallback){
                    const task=window.requestIdleCallback(schedule,{timeout:800});
                    cancel=()=>window.cancelIdleCallback(task);
                }else{
                    const timer=window.setTimeout(schedule,80);
                    cancel=()=>window.clearTimeout(timer);
                }
            }
        };
        void draw().catch(()=>{if(live)fail(true);});
        return ()=>{live=false;cancel();original.current=undefined;container.replaceChildren();};
    },[art,note,intro,members,date,card.v,uid,layout,loading,thumbWidth]);
    function printArtwork(){
        if(original.current)return original.current;
        const paper=host.current?.querySelector('svg');
        return paper ? printSource(paper) : undefined;
    }
    async function exportCard(){
        if(!ready||saving)return;
        const source=reading??printArtwork();
        if(!source)return;
        save(true);
        try{
            const blob=await postcardPNG(source);
            const result=await shareOrDownloadBlob({blob,fileName:art!.title+'.png',shareTitle:'旅行明信片'});
            if(result!=='cancelled'){petEvent('导出明信片');notify(result==='shared'?'明信片已分享':'明信片已下载');}
        }catch{notify('明信片导出失败，请重试');}finally{save(false);}
    }
    if(preview)return <div className="sail-picture" data-ready={ready}>
        <div ref={host}/>{(failed||!art)&&<p role="status">这张明信片暂时无法绘制</p>}
    </div>;
    if(album){
        const formatted=date.toLocaleDateString('zh-CN',{year:'numeric',month:'long',day:'numeric'});
        return <AlbumLeaf {...album} card={card} note={note} names={members.map(c=>c.name||'昔日旅伴').join('、')} date={formatted}
            flipped={flipped} flip={()=>flip(v=>!v)} ready={ready} exporting={saving} download={()=>void exportCard()}>
            <div ref={host}/>{failed&&<p role="status">这张明信片暂时无法绘制</p>}
        </AlbumLeaf>;
    }
    if(chatFallback){
        if(!art)return chatFallback;
        // Keep the drawing host mounted so an updated portrait can recover after a failed draw.
        return <>{failed&&chatFallback}
        <article className="pet-postcard sully-chat-card-body" data-card={key} hidden={failed}>
            <div ref={host} className="sully-chat-card-media"/>
            <button type="button" className="pet-postcard-open" aria-haspopup="dialog"
                aria-label={'查看明信片 · '+art.title} disabled={!ready}
                onPointerDown={e=>{press.current={x:e.clientX,y:e.clientY,at:e.timeStamp};}}
                onClick={e=>{
                    // Leave selection, hold and swipe-to-reply to the message row.
                    if(e.currentTarget.closest('[data-selecting]'))return;
                    e.stopPropagation();
                    const start=press.current;
                    if(e.detail && start && (e.timeStamp-start.at>=600 ||
                        Math.abs(e.clientX-start.x)>8 || Math.abs(e.clientY-start.y)>10))return;
                    read(printArtwork());
                }}/>
            {reading&&<ChatPostcardReader source={reading} title={art.title} archive={art.archiveNo}
                intro={intro} note={note} names={members.map(c=>c.name||'昔日旅伴').join('、')}
                date={date.toLocaleDateString('zh-CN')} souvenir={spot.souvenir} saving={saving}
                save={()=>void exportCard()} close={()=>read(undefined)}/>}
        </article></>;
    }
    return <article className="pet-postcard" data-card={key}>
        <div ref={host} hidden={flipped}/>{failed&&<p role="status">这张明信片暂时无法绘制</p>}
        {flipped&&<p className="pet-card-back">{intro}<br/>{note&&<>{note}<br/></>}随信附上 · {spot.souvenir}</p>}
        <div className="pet-paper-buttons"><button type="button" onClick={()=>flip(!flipped)}>{flipped?'看正面':'翻面'}</button>
        <button type="button" disabled={!ready||saving} onClick={exportCard}>导出 PNG</button>
</div>
    </article>;
}
