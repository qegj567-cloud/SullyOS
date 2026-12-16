import {svg} from './geometry.js';
import {figureParts,figurePath,figureNames,figureLayer,figurePlane} from './figure.js';
import {trimCatalog,trimInsideDefault,trimPath,trimInk,flowerCenter,hemFoldPaths} from './trims.js';
import {addTrim,canHostTrim,copyTrim,removeTrim,rebindTrim,splitTrim,centerHemTrim,centerHost} from './trimOperations.js';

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
    const list=document.createElement('div');list.className='trim-in-use';list.setAttribute('aria-label','这件上的辅料');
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
    const hint=document.createElement('p');hint.className='trim-hint';hint.textContent='拖整条移动；两个端点控制范围，弧度单独调。拆段后可分别更换安装位置。';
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
    // drawFigure paints back to front. The picker lists the frontmost item
    // first, but must never reverse the stack captured by the move buttons.
    const parts=all(),plane=figurePlane(part,get()),rank=p=>figureLayer(p,get(),parts);
    const ordered=parts.filter(p=>p.slot && !p.glassLeg && figurePlane(p,get())===plane).sort((a,b)=>rank(a)-rank(b));
    const index=ordered.findIndex(p=>p.id===part.id);
    if(index<0)return;
    const move=position=>{
      const order=ordered.slice(),[picked]=order.splice(index,1);
      const target=position==='top'?order.length:position==='bottom'?0:index+position;
      const below=target>0?rank(order[target-1]):-Infinity;
      const above=target<order.length?rank(order[target]):Infinity;
      const layer=target===0?above-1:target===order.length?below+1:(below+above)/2;
      const edits={...get().edits};
      if(layer>below && layer<above && Math.abs(layer)<=10000){
        // Keep the default depths of unrelated clothes intact when other
        // pieces are subsequently tried on or taken off.
        edits[part.id]={...edits[part.id],layer};
        for(const p of order){
          if(p.trim?.host===part.id && p.trim.kind!=='hem-fold-1' && edits[p.id]?.layer==null)
            edits[p.id]={...edits[p.id],layer:rank(p)};
        }
      }else{
        // Tied depths (e.g. sleeves) can leave no representable gap.
        order.splice(target,0,picked);
        const step=Math.min(10,10000/order.length);
        order.forEach((p,i)=>edits[p.id]={...edits[p.id],layer:i*step});
      }
      set({...get(),edits});render();show();
    };
    const actions=document.createElement('div');actions.className='layer-actions';
    for(const [name,direction] of [['上移一层',1],['下移一层',-1],['置顶','top'],['置底','bottom']]){
      const b=button(name,()=>move(direction));b.disabled=(direction===1 || direction==='top')?index===ordered.length-1:index===0;actions.append(b);
    }
    details.append(actions);
    const list=document.createElement('div');list.className='layer-list';list.setAttribute('aria-label','在用图层');
    for(const p of [...ordered].reverse()){const b=button(label(p),()=>select(p.id),p.id===part.id);b.dataset.layerPart=p.id;list.append(b);}
    details.append(list);container.append(details);
  }
  return {attachments,controls,layers};
}
