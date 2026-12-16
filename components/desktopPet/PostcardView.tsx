import {usePetLooks} from '../../utils/desktopPet/usePetLooks';
import React,{useEffect,useId,useMemo,useRef,useState} from 'react';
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
async function postcardPNG(svg:SVGSVGElement){
    // Only the on-screen leaf shows the illustration on its own.
    const print=svg.cloneNode(true) as SVGSVGElement;
    print.setAttribute('viewBox',fullCard);
    const source=new XMLSerializer().serializeToString(print),url=URL.createObjectURL(new Blob([source],{type:'image/svg+xml'}));
    try{
        const image=new Image();image.src=url;await image.decode();
        const canvas=document.createElement('canvas');canvas.width=1760;canvas.height=880;
        const ctx=canvas.getContext('2d');if(!ctx)throw Error('此设备无法导出图片');
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        return await new Promise<Blob>((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('PNG 编码失败')),'image/png'));
    }finally{URL.revokeObjectURL(url);}
}
// Chat and profile updates can replace the roster without changing either
// portrait. Keep only the values needed to compose the SVG as dependencies.
function usePortrait(c?:CharacterProfile){
    const name=c?.name;
    const project=c && segmentedProject(c);
    const image=c && (c.chibiStudio?.vectorPet?.img||petImage(c));
    return useMemo(()=>({name,project,image}),[name,project,image]);
}
export default function PostcardView({card,characters:roster,album,preview,notify}:{
    card:Card;
    characters:CharacterProfile[];
    album?:AlbumControls;
    preview?:boolean;
    notify:(s:string)=>void;
}){
    const [leadId,mateId]=card.c;
    const travelers=useMemo(()=>roster.filter(c=>c.id===leadId||c.id===mateId),[roster,leadId,mateId]);
    const {characters,loading}=usePetLooks(travelers);
    const lead=characters.find(c=>c.id===leadId);
    const first=usePortrait(lead);
    const second=usePortrait(characters.find(c=>c.id===mateId));
    const members=useMemo(()=>mateId?[first,second]:[first],[mateId,first,second]);
    const zone=resolveCharTimeZone(lead);
    const date=useMemo(()=>new Date(tsInTimeZone(card.t,zone)),[card.t,zone]);
    const host=useRef<HTMLDivElement>(null),uid='post'+useId().replace(/\W/g,'');
    const [ready,setReady]=useState(false),[flipped,flip]=useState(false),[saving,save]=useState(false),[failed,fail]=useState(false);
    const spot=LANDMARKS[card.s],art=POSTCARDS.find(item=>item.id===spot?.id);
    const layout=preview?'preview':album?'album':'card';
    const note=postcardNote(card),intro=travelIntro[spot?.id]||'';
    const key=cardKey(card);
    useEffect(()=>flip(false),[key]);
    useEffect(()=>{
        const container=host.current;
        setReady(false);fail(false);
        if(!container||!art||loading)return;
        let live=true;
        const {x,y,w,h}=picture;
        const viewBox=layout==='card'?fullCard:[x,y,w,h].join(' ');
        const paper=node('svg',{viewBox,role:'img','aria-label':art.title});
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
            if(live)setReady(true);
        };
        void draw().catch(()=>{if(live)fail(true);});
        return ()=>{live=false;paper.remove();};
    },[art,note,intro,members,date,card.v,uid,layout,loading]);
    async function exportCard(){
        const paper=host.current?.querySelector('svg');if(!paper||!ready||saving)return;
        save(true);
        try{
            const blob=await postcardPNG(paper);
            const result=await shareOrDownloadBlob({blob,fileName:art!.title+'.png',shareTitle:'旅行明信片'});
            if(result!=='cancelled'){petEvent('导出明信片');notify(result==='shared'?'明信片已分享':'明信片已下载');}
        }catch{notify('明信片导出失败，请再试一次');}finally{save(false);}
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
    return <article className="pet-postcard" data-card={key}>
        <div ref={host} hidden={flipped}/>{failed&&<p role="status">这张明信片暂时无法绘制</p>}
        {flipped&&<p className="pet-card-back">{intro}<br/>{note&&<>{note}<br/></>}随信附上 · {spot.souvenir}</p>}
        <div className="pet-paper-buttons"><button onClick={()=>flip(!flipped)}>{flipped?'看正面':'翻面'}</button>
        <button disabled={!ready||saving} onClick={exportCard}>导出 PNG</button>
</div>
    </article>;
}
