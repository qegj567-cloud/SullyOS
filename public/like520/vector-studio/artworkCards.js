import {artworkCollections,wearingArtHair,hairSlots} from './artworkSets.js';
import {artworkTypes} from './customArtwork.js';

const ns='http://www.w3.org/2000/svg';
function preview(entries){
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('aria-hidden','true');
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const {art} of entries){
    const [x,y,r,b]=art.bounds,matrix=new DOMMatrix(art.mount);
    for(const px of [x,r])for(const py of [y,b]){
      const p=matrix.transformPoint({x:px,y:py});
      left=Math.min(left,p.x);top=Math.min(top,p.y);right=Math.max(right,p.x);bottom=Math.max(bottom,p.y);
    }
    const image=document.createElementNS(ns,'image');
    for(const [key,value] of Object.entries({x,y,width:r-x,height:b-y,href:art.png,transform:matrix.toString()}))image.setAttribute(key,value);
    svg.append(image);
  }
  svg.setAttribute('viewBox',[left-6,top-6,right-left+12,bottom-top+12].join(' '));
  return svg;
}

export function artworkCards({button,thumbnails,openArtwork,onWear,onSingle}){
  let cached;
  function card(name,entries,choose){
    const node=button('',false,choose);
    node.className='artwork-choice';
    node.setAttribute('aria-label',name+' · 导入');
    node.title=name;
    const badge=document.createElement('span');badge.className='import-badge';badge.textContent='导入';
    node.append(badge);
    thumbnails.prepare(node,()=>node.prepend(preview(entries)));
    return node;
  }
  return function choices(project,key){
    if(cached?.artwork!==project.artwork || cached?.key!==key){
      const all=key==='hair-set';
      const add=button('+ 添加',false,()=>openArtwork(key));
      add.className='artwork-add-card';add.removeAttribute('aria-pressed');
      add.setAttribute('aria-label','添加'+(all?'整套发型':artworkTypes[key]));
      const items=[];
      if(all){
        for(const {name,id,entries} of artworkCollections(project,'hair')){
          const ordered=[...entries].sort((a,b)=>hairSlots.indexOf(a.key)-hairSlots.indexOf(b.key));
          const node=card(name,ordered,()=>onWear(id));
          node.dataset.importSet=id;
          items.push({node,id});
        }
      }else{
        const shelf=project.artwork?.[key];
        for(let index=(shelf?.items.length || 0)-1;index>=0;index--){
          const art=shelf.items[index];
          const node=card(art.name,[{art}],()=>onSingle(key,index));
          node.dataset.importIndex=String(index);
          items.push({node,index});
        }
      }
      cached={artwork:project.artwork,key,items,cards:[add,...items.map(c=>c.node)]};
    }
    const shelf=project.artwork?.[key];
    for(const {node,index,id} of cached.items){
      const pressed=id?wearingArtHair(project,id):shelf.selected===index && !shelf.layered &&
        (key!=='hairshine' || project.hairHighlights && project.hairShineStyle==='custom');
      node.setAttribute('aria-pressed',String(pressed));
    }
    return cached.cards;
  };
}
