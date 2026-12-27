import {svg} from './geometry.js';
import {figureParts,figurePath,figureNames,figureLayer,figurePlane,layerLimit} from './figure.js';
import {trimCatalog,trimInsideDefault,trimPath,trimInk,flowerCenter,hemFoldPaths} from './trims.js';
import {addTrim,canHostTrim,copyTrim,removeTrim,rebindTrim,splitTrim,centerHemTrim,centerHost} from './trimOperations.js';

// SVG paints back to front. Glass legs replace the body legs in the rig,
// so they are not independently movable clothing layers.
function layersIn(state,parts,plane){
  return parts.filter(p=>p.slot && !p.glassLeg && figurePlane(p,state)===plane)
    .sort((a,b)=>figureLayer(a,state,parts)-figureLayer(b,state,parts));
}
export function moveFigureLayer(state,parts,id,direction){
  const part=parts.find(p=>p.id===id);
  if(!part?.slot || part.glassLeg)return state;
  const order=layersIn(state,parts,figurePlane(part,state)),index=order.indexOf(part);
  const target=direction==='top'?order.length-1:direction==='bottom'?0:index+direction;
  if(target===index || !order[target])return state;
  order.splice(index,1);order.splice(target,0,part);

  // Keep implicit garment defaults and stacking offsets. Only open a local
  // gap when adjacent pieces share a rank or reach the saved layer limits.
  const rank=i=>i<0?-layerLimit:i>=order.length?layerLimit:figureLayer(order[i],state,parts);
  let first=target,last=target;
  while(rank(last+1)-rank(first-1)<1e-8){
    if(first>0 && (rank(last+1)>=layerLimit || (target>index && rank(first-1)>-layerLimit)))first--;
    else last++;
  }
  const lo=rank(first-1),hi=rank(last+1),step=Math.min(.25,(hi-lo)/(last-first+2));
  const fromBelow=last>target || (first===target && target>index);
  const edits={...state.edits},changed=new Set();
  for(let i=first;i<=last;i++){
    const key=order[i].id,layer=fromBelow?lo+(i-first+1)*step:hi-(last-i+1)*step;
    edits[key]={...edits[key],layer};changed.add(key);
  }
  // An unranked trim inherits host + 0.5. Keep its place in the list even
  // when its host crosses it, without detaching it or changing its plane.
  const next={...state,edits};
  for(const p of parts){
    if(!p.trim || !changed.has(p.trim.host) || changed.has(p.id))continue;
    const layer=figureLayer(p,state,parts);
    if(layer!==figureLayer(p,next,parts))edits[p.id]={...edits[p.id],layer};
  }
  return next;
}

export function trimEditor({data,get,set,select,render,show,button,attachedColors,worePart}){
  let hostOpen=false,layersOpen=false;
  const all=()=>figureParts(data,get());
  const label=p=>p.name || figureNames[p.key] || p.id;
  const commit=(result,added=false)=>{if(!result)return;set(result.state);select(result.id,!added);if(added)worePart();};
  function hosts(container,choose,current){
    const grid=document.createElement('div');grid.className='trim-hosts';grid.setAttribute('aria-label','辅料安装位置');
    for(const p of all().filter(canHostTrim)){
      const b=button(label(p),()=>choose(p.id),p.id===current);b.dataset.trimHostChoice=p.id;
      const [l,t,r,bottom]=p.bounds,pad=Math.max(r-l,bottom-t)*.1;
      const thumb=svg('svg',{viewBox:`${l-pad} ${t-pad} ${r-l+pad*2} ${bottom-t+pad*2}`,'aria-hidden':'true'});
      thumb.append(svg('path',{d:figurePath(p,get().edits[p.id]),fill:get().edits[p.id]?.color || p.color,'fill-rule':'evenodd'}));b.prepend(thumb);grid.append(b);
    }
    container.append(grid);
  }
  function attachments(container,current){
    const parts=all(),host=current.trim?parts.find(p=>p.id===current.trim.host):current;
    if(!host)return;
    const section=document.createElement('div');section.className='attached-trims';
    if(current.trim){
      const row=document.createElement('div');row.className='trim-location';
      row.append(button('返回'+label(host),()=>select(host.id)),button('跟随部件 · '+label(host),()=>{hostOpen=!hostOpen;show();},hostOpen));
      section.append(row);
      if(hostOpen)hosts(section,id=>{
        hostOpen=false;set(rebindTrim(data,get(),current,id));select(current.id);
      },host.id);
    }
    const list=document.createElement('div');list.className='trim-in-use';list.setAttribute('aria-label','当前部件上的辅料');
    for(const p of parts.filter(p=>p.trim?.host===host.id)){
      const choice=button(label(p),()=>select(p.id),current.id===p.id);
      choice.dataset.trimItem=p.id;list.append(choice);
      if(!current.trim)attachedColors(list,p);
    }
    if(list.childElementCount)section.append(list);
    if(!canHostTrim(host)){
      // Keep old attachments selectable so they can be removed or moved.
      if(section.childElementCount)container.append(section);
      return;
    }
    const picker=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent='追加辅料';picker.append(summary);section.append(picker);
    const grid=document.createElement('div');grid.className='wardrobe-gallery trim-gallery';grid.setAttribute('aria-label','辅料款式');
    for(const preset of trimCatalog){
      if(preset.kind==='hem-fold-1' && ['legL','legR'].includes(host.key) && !centerHost(parts))continue;
      const b=button(preset.name,()=>commit(addTrim(data,get(),preset.kind,host.id),true));b.dataset.trimKind=preset.kind;b.disabled=(get().trims?.length || 0)>=128;
      const item={kind:preset.kind,points:preset.kind==='button'?[[40,30]]:preset.kind==='buttons'?[[40,12],[40,48]]:[[10,20],[70,20]]};
      const thumb=svg('svg',{viewBox:'0 0 80 60','aria-hidden':'true'}),part={trim:item};
      if(preset.kind==='hem-fold-1')thumb.append(svg('path',{d:hemFoldPaths(part).inside,fill:trimInsideDefault}));
      thumb.append(svg('path',{d:trimPath(part),...trimInk(part)}));
      if(preset.kind.startsWith('flower-')){
        thumb.setAttribute('viewBox','23 7 34 26');thumb.append(svg('path',flowerCenter(part)));
      }
      b.prepend(thumb);grid.append(b);
    }
    picker.append(grid);container.append(section);
  }
  function controls(container,part){
    const row=document.createElement('div');row.className='trim-actions';
    row.append(button('复制辅料',()=>commit(copyTrim(get(),part),true)),button('取下辅料',()=>{set(removeTrim(get(),part.trim.id));select(part.trim.host);}));
    if(part.trim.kind==='hem-fold-1')row.append(button('居中为单条',()=>commit(centerHemTrim(data,get(),part))));
    if(part.trim.kind!=='button')row.append(button('拆成两段',()=>commit(splitTrim(get(),part))));
    const hint=document.createElement('p');hint.className='trim-hint';hint.textContent='拖动整条可移动；两个端点控制范围，弧度可单独调整。拆段后可分别更换安装位置。';
    container.append(row,hint);
  }
  function layers(container,part){
    const details=document.createElement('details');details.className='figure-layers';details.open=layersOpen;
    details.ontoggle=()=>{if(details.isConnected)layersOpen=details.open;};
    const summary=document.createElement('summary');summary.textContent='图层 · 调整前后遮挡';details.append(summary);
    const planes=document.createElement('div');planes.className='layer-actions';
    for(const [value,name] of [['back','身体后面'],['clothes','衣服之间'],['front','整个形象前面']])planes.append(button(name,()=>{
      set({...get(),edits:{...get().edits,[part.id]:{...get().edits[part.id],plane:value}}});render();show();
    },figurePlane(part,get())===value));
    details.append(planes);
    const ordered=layersIn(get(),all(),figurePlane(part,get())),index=ordered.findIndex(p=>p.id===part.id);
    const move=direction=>{
      const state=get(),next=moveFigureLayer(state,all(),part.id,direction);
      if(next===state)return;
      set(next);render();show();
    };
    const actions=document.createElement('div');actions.className='layer-actions';
    for(const [name,direction] of [['上移一层',1],['下移一层',-1],['置顶','top'],['置底','bottom']]){
      const b=button(name,()=>move(direction));b.disabled=(direction===1 || direction==='top')?index===ordered.length-1:index===0;actions.append(b);
    }
    details.append(actions);
    const list=document.createElement('div');list.className='layer-list';list.setAttribute('aria-label','在用图层');
    for(const p of ordered){const b=button(label(p),()=>select(p.id),p.id===part.id);b.dataset.layerPart=p.id;list.prepend(b);}
    details.append(list);container.append(details);
  }
  return {attachments,controls,layers};
}
