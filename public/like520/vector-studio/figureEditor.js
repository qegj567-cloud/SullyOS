import {legwearItems} from './glassLeg.js';
import {specialBodies,drawSpecialBody,legSlots,visibleClothes} from './specialBody.js';
import {thumbnailQueue} from './thumbnailQueue.js';
import {createLegEditor} from './legEditor.js';
import {basewearItems,bodysuit,cutFields,cutControls} from './basewear.js';
import {clampSurfaceGap,maxSurfaceGap,mirrorBodySurface,nearestBodySurface} from './bodySurface.js';
import {splitDrawnEdge} from './drawnEdge.js';
import {svg} from './geometry.js';
import {uploadedGarments} from './customArtwork.js';
import {artworkOutfits,stageArtworkSet} from './artworkOutfits.js';
import {legacyPiece,legacyWardrobe,matchesLegacyPiece,previousStyle,resetPreviousStyles,wearCurrentCombination,wearLegacyPiece} from './legacyWardrobe.js';
import {removeTrim} from './trimOperations.js';
import {trimEditor} from './trimEditor.js';
import {addNudges,tonesFor} from './mobileWorkbench.js';
import {garmentSnapshot,openCloset,outfitClothes,outfitCombinations,readGarmentStyle,removeWorn,setShelf,wardrobeThumbnail,wearClosetRecord,wearGarments,withWornClothes} from './personalCloset.js';
import {fitSeparate,inspiredLook,lookPalette,lookTag,lookTags} from './wardrobeLooks.js';
import {trimCatalog,trimInsideDefault,trimAnchors,trimControl} from './trims.js';
import {headphoneFits,studioBodies,displayedFigurePoints,drawFigure,earLayer,exportGarmentStyle,figureEdgeCenter,figureEdgeProfiles,figureFolds,figureSurfaceDrag,figureWaves,removeFigureNodes,figureBends,changeFigure,figureLayout,figureNames,figureParts,figurePeer,figurePose,figurePoints,figurePath,fitsBody,garmentName,garmentPalette,garmentShelf,garmentTemplate,outfitFitsBody,regionColor,wornStyles} from './figure.js';

const slotIcons={
  looks:'M10.5 5a1.5 1.5 0 1 1 1.5 1.5v1.2L4.5 12.5h15L12 7.7M7.5 12.5 6 19.5h12l-1.5-7',
  headwear:'M5 15h14l-1.5-7-4.5 3-1-4-1 4-4.5-3L5 15Zm0 2.5h14',
  face:'M3.5 12.5a3.5 3.5 0 1 0 7 0 3.5 3.5 0 0 0-7 0Zm10 0a3.5 3.5 0 1 0 7 0 3.5 3.5 0 0 0-7 0Zm-3-.5h3',
  collar:'M6 8.5 12 13l6-4.5L15.5 6 12 9 8.5 6 6 8.5Z',
  bow:'M12 12 6.5 8.5v7L12 12Zm0 0 5.5-3.5v7L12 12Zm-1.5 1.5L9 18.5m4.5-5L15 18.5',
  sleeve:'M8 6.5 4.5 15l4.5 2 2.5-6.5V6.5H8Zm8 0h-3.5v4l2.5 6.5 4.5-2L16 6.5Z',
  coat:'M9 5.5 5 8.5l2 3.5 1.5-1.5V19h7v-8.5L17 12l2-3.5-4-3c-1 1.5-5 1.5-6 0Z',
  outer:'M8.5 5 5 7 3 16l3 1 2-6v8h8v-8l2 6 3-1-2-9-3.5-2L12 8.5 8.5 5ZM12 8.5V19',
  bottom:'M7.5 6.5h9L19 17.5H5L7.5 6.5Zm4.5 0v11',
  sock:'M9.5 5.5h5v7.5l2.5 2.5a2 2 0 0 1-2.5 3L9.5 15V5.5Z',
  shoe:'M5 15.5c0-2 2-3 4.5-3l2.5 1.5h4.5a2.5 2.5 0 0 1 2.5 2.5v1.5H5v-2.5Z',
  bag:'M8.5 9V7.5a3.5 3.5 0 0 1 7 0V9M6.5 9h11l1 9.5h-13L6.5 9Z',
  back:'M12 11C9.5 6.5 4.5 6.5 4.5 11c0 3 3 5.5 7.5 4.5 4.5 1 7.5-1.5 7.5-4.5 0-4.5-5-4.5-7.5 0Z',
};
const quickCandySwatches=['#fff6ee','#f7a8c4','#eb5b8d','#fce49c','#9fe3d2','#9fcaf6','#ceb8f0','#547e9b','#25334f','#794b3c','#29262d'];

// Filters change the visible choices, keeping both saved slots and their layer stacks.
const accessoryTypes={
  headwear:{bands:'发带',hats:'帽子',ears:'兽耳',horns:'角',ornaments:'发饰',audio:'耳机',custom:'自制'},
  back:{garments:'衣背装饰',wings:'翅膀',tails:'尾巴',custom:'自制'},
};
const accessoryGroups=new Map([
  ['bands',[30,114,269,376]],
  ['hats',[29,295,359]],
  ['ears',[32,33,84,119,120,188,266,267,270,271,272,305,306]],
  ['horns',[300,301,302,303,304,310]],
  ['audio',[38,101]],
  ['wings',[76,77,78]],
  ['tails',[79,90,91,189,273,274,307]],
].flatMap(([key,ids])=>ids.map(id=>['cloth-'+id,key])));
const accessoryType=item=>item.art?'custom':accessoryGroups.get(item.id) || (item.slot==='back'?'garments':'ornaments');

export function figureEditor({makePickButton,data,visibleLayer,closetHost,requestClosetDeletion,guides,placeFlip,placeEditRail,visibleRotation,panel,shelf,navigation,stage,worePart,get,getLegacyFigure,headChoices,set,render,active,canDrag,onTouchDrag,mode,upload,report,selectBody,previewBody,olderBody,bodyTab,bindOriginalSkin,openSection,openAdjust,openColor,openBodyTab,openArtwork}){
  let frame=0;
  const paint=(visible=true)=>{if(!frame)frame=requestAnimationFrame(()=>{
    frame=0;
    if(!moveClothes())render(visible);
  });};
  let selected='01:torso',editing=false,pointIndex=0,drag=null;
  let wardrobeSlot='coat',clothingClipboard=null;
  // Shared by single items and combinations for this editor session.
  let layering=false;
  let wardrobeView='items',preferredView='items',browseGroup='',lookFilter='all',appliedLook=null;
  const accessoryFilter={headwear:'items',back:'items'};
  let outfitColors=null,paintWhole=true;
  // Editing and undo retain the clothes object. Remember which items a look
  // supplied even if it left existing accessories on the character.
  const wornLooks=new WeakMap();
  const groupFor=id=>garmentShelf(garmentTemplate(data,id));
  const partGroup=p=>groupFor(p.garment || p.trim?.host.split(':')[0]);
  const previews=new Map();
  const openFoldPanels=new Set();
  const editingModes={body:false,clothes:false};
  const selections={body:'01:torso',clothes:'cloth-15:left'};
  const ownerSlot=p=>p.trim?p.hostSlot:p.slot;
  // The inspector asks for the same fitted garment dozens of times. A figure
  // edit replaces the figure object. Do not retain meshes across turns: the
  // original head, body surface and linked hair colours also live outside it.
  let prepared;
  function fitted(){
    const state=get(),section=mode();
    if(!prepared || prepared.state!==state || prepared.section!==section){
      if(!prepared)queueMicrotask(()=>{prepared=null;});
      const all=figureParts(data,state);
      prepared={state,section,all,items:all.filter(p=>section==='clothes'?ownerSlot(p):!ownerSlot(p))};
    }
    return prepared;
  }
  const parts=()=>fitted().items;
  let bodySection;
  const bodyPicker=()=>mode()==='body' && studioBodies.includes(get().body)?bodySection:null;
  const hiddenSlot=slot=>get().specialBody && legSlots.includes(slot);
  const wearsAnything=()=>Object.values(visibleClothes(get())).some(v=>wornStyles(v).length>0);
  const currentGroup=()=>hiddenSlot(browseGroup)?'looks':browseGroup || (wearsAnything()?'coat':'looks');
  const comboShelf=src=>setShelf(data,data.outfits.find(o=>o.source===src)) || groupFor(src);
  const part=()=>{
    const group=currentGroup(),inLooks=mode()==='clothes' && group==='looks';
    const fit=fitted();
    if(fit.last && fit.last.selected===selected && fit.last.group===group && fit.last.slot===wardrobeSlot)return fit.last.current;
    const candidates=fit.items.filter(p=>mode()!=='clothes' || inLooks || ownerSlot(p)===wardrobeSlot && partGroup(p)===group);
    const current=candidates.find(p=>p.id===selected) || candidates.find(p=>!p.trim && (inLooks?p.slot==='coat':p.key===selected.split(':')[1])) || candidates[0];
    fit.last={selected,group,slot:wardrobeSlot,current};
    return current;
  };
  const edit=()=>get()?.edits[part()?.id] || {};
  // Rotation can leave the active category just behind the viewport edge.
  new ResizeObserver(()=>{
    const rail=navigation.querySelector('.wardrobe-categories');
    if(!rail || rail.clientWidth>=rail.scrollWidth)return;
    const selected=rail.querySelector('[aria-pressed="true"]');
    if(!selected)return;
    const view=rail.getBoundingClientRect(),tab=selected.getBoundingClientRect();
    if(tab.left<view.left)rail.scrollLeft+=tab.left-view.left;
    else if(tab.right>view.right)rail.scrollLeft+=tab.right-view.right;
  }).observe(navigation);
  const symmetry=document.getElementById('figureSymmetry');
  symmetry.onclick=()=>{set({...get(),symmetry:get().symmetry===false});render();show();};
  const edgeAction=document.getElementById('changeEdge'),picker=document.getElementById('edgeShapes');
  let edgeOwner=null;
  function clearEdge(){
    edgeOwner=null;edgeAction.hidden=true;
    if(picker.open)picker.close();
  }
  function edgeType(){
    const p=part(),e=edit();
    if(figureWaves(p,e)[pointIndex])return 'wave';
    const profile=figureEdgeProfiles(p,e)[pointIndex];
    if(profile)return profile.type;
    const bend=figureBends(p,e)[pointIndex];
    const smooth=p.smooth || (e.points && !e.bends && p.legacySmooth);
    return (bend==null?smooth:bend!==0)?'curve':'line';
  }
  edgeAction.onclick=()=>{
    if(edgeOwner!==part()?.id || edgeAction.hidden)return;
    picker.querySelector('[data-type=surface]').hidden=!part().surfaceTargets?.().length;
    const current=edgeType();
    for(const choice of picker.querySelectorAll('[data-type]'))choice.setAttribute('aria-pressed',String(choice.dataset.type===current));
    picker.showModal();picker.querySelector('[aria-pressed=true]:not([hidden])')?.focus();
  };
  picker.onclick=e=>{
    const choice=e.target.closest('[data-type]');
    if(choice){
      if(edgeOwner===part()?.id && choice.dataset.type!==edgeType())setEdgeType(choice.dataset.type);
      picker.close();edgeAction.focus({preventScroll:true});
    }else if(e.target===picker){
      const box=picker.getBoundingClientRect();
      if(e.clientX<box.left || e.clientX>box.right || e.clientY<box.top || e.clientY>box.bottom)picker.close();
    }
  };
  function placeEdgeAction(path){
    const pos=path.getPointAtLength(path.getTotalLength()/2).matrixTransform(path.getScreenCTM());
    const area=stage.ownerSVGElement.getBoundingClientRect(),board=edgeAction.parentElement.getBoundingClientRect();
    const bounds=path.getBoundingClientRect();
    if(bounds.right<area.left || bounds.left>area.right || bounds.bottom<area.top || bounds.top>area.bottom)return;
    edgeAction.hidden=false;
    const right=Math.min(pos.x+48,Math.max(pos.x+18,bounds.right+10));
    const x=Math.min(area.right-edgeAction.offsetWidth-4,Math.max(area.left+4,right));
    const y=pos.y-18-edgeAction.offsetHeight;
    edgeAction.style.left=(x-board.left)+'px';
    edgeAction.style.top=(Math.min(area.bottom-edgeAction.offsetHeight-3,Math.max(area.top+3,y<area.top?pos.y+18:y))-board.top)+'px';
  }
  const peer=()=>figurePeer(parts(),part());
  function mirroredPoint(points,index){
    const axis=part().symmetryAxis;
    if(get().symmetry===false || !Number.isFinite(axis))return -1;
    const match=ring=>{
      const [x,y]=ring[index];
      return ring.findIndex(p=>Math.hypot(p[0]-(2*axis-x),p[1]-y)<.05);
    };
    const base=part().rings[0];
    const actual=match(drag?.points?.length===points.length?drag.points:points);
    if(actual>=0)return actual;
    return base.length===points.length?match(base):-1;
  }
  function mirroredEdge(points,index){
    const start=mirroredPoint(points,(index+1)%points.length);
    return start>=0 && mirroredPoint(points,index)===(start+1)%points.length?start:-1;
  }
  function change(values,record=true,movedNodes){
    const points=figurePoints(part(),edit()),index=values.edge;
    if(Number.isInteger(index) && index<points.length){
      if(values.points?.length===points.length){
        const moved=movedNodes || [index];
        values.points=values.points.map(p=>[...p]);
        for(const node of moved){
          const other=mirroredPoint(points,node);
          if(other<0)continue;
          const p=values.points[node],axis=part().symmetryAxis;
          if(other===node)p[0]=axis;
          else if(!moved.includes(other))values.points[other]=[2*axis-p[0],p[1]];
        }
      }
      for(const field of ['bends','waves','edgeProfiles'])if(values[field]?.length===points.length){
        const other=mirroredEdge(points,index);
        if(other>=0){values[field]=[...values[field]];values[field][other]=field==='edgeProfiles' && other!==index?mirrorBodySurface(values[field][index],part(),values[field][other]):values[field][index];}
      }
    }
    set(changeFigure(data,get(),part().id,values,fitted().all),record);
  }
  function button(label,fn,pressed){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;if(pressed!==undefined)b.setAttribute('aria-pressed',String(pressed));return b;}
  function bindColor(input,region='',field='color',target=part()){
    const owner=target.id;let recorded=false;
    input.dataset.colorOwner=owner;
    input.dataset.figureColor=region;
    input.dataset.figureColorField=field;
    const apply=()=>{
      if(!input.isConnected)return;
      const current=get().edits[owner] || {},value=input.value;
      const spec=region?target.regions?.find(r=>r.key===region):null;
      const previous=(region?regionColor(target,spec,current):current[field]) || (field==='trimInsideColor'?trimInsideDefault:current.color || target.color);
      let values;
      if(field==='outfit'){
        const state=get(),next=outfitColors.apply(state,value);
        if(next===state)return;
        set(next,!recorded);
      }else if(field==='skin'){
        const state=get(),next=changeFigure(data,state,owner,{color:value});
        if(next===state)return;
        set(next,!recorded);
      }else if(field==='palette' && target.cut){
        const state=get(),edits={...state.edits};
        const pieces=parts().filter(p=>p.garment===target.garment);
        if(pieces.every(p=>(edits[p.id]?.color || p.color).toLowerCase()===value))return;
        for(const p of pieces)edits[p.id]={...edits[p.id],color:value};
        set({...state,edits},!recorded);
      }else if(field==='palette'){
        values=garmentPalette(target,value);
        if(value===previous.toLowerCase() && target.regions.every(r=>regionColor(target,r,current)===regionColor(target,r,values)))return;
      }else{
        if(value===previous.toLowerCase())return;
        values=region?{regionColors:{...current.regionColors,[region]:value}}:{[field]:value};
      }
      if(values)set(changeFigure(data,get(),owner,values),!recorded);
      recorded=true;
      // Keep the native picker and inspector mounted throughout a color gesture.
      const updated=get().edits[owner] || {};
      for(const swatch of panel.querySelectorAll('[data-color-owner="'+owner+'"]')){
        const key=swatch.dataset.figureColor,inside=swatch.dataset.figureColorField==='trimInsideColor';
        const rSpec=key?target.regions?.find(r=>r.key===key):null;
        const next=inside?updated.trimInsideColor || trimInsideDefault:(rSpec?regionColor(target,rSpec,updated):null) || updated.color || target.color;
        if(swatch.value!==next.toLowerCase())swatch.value=next;
      }
      const hasDefaultRegions=target.regions?.some(r=>r.defaultColor);
      const unify=panel.querySelector('[data-unify-colors]');if(unify)unify.disabled=!Object.keys(edit().regionColors || {}).length && !(hasDefaultRegions && !edit().unifiedRegions);
      paint();
    };
    input.oninput=apply;
    input.onchange=()=>{apply();recorded=false;if(frame){cancelAnimationFrame(frame);frame=0;render();}};
    input.onclick=()=>{recorded=false;};
    input.onblur=()=>{recorded=false;};
  }
  function attachedColors(list,p){
    if(outfitColors && paintWhole)return;
    const fields=p.trim.kind==='hem-fold-1'?['color','trimInsideColor']:['color'];
    for(const field of fields){
      const input=document.createElement('input');input.type='color';input.hidden=true;
      const inside=field==='trimInsideColor';
      input.value=get().edits[p.id]?.[field] || (inside?trimInsideDefault:p.color);
      input.setAttribute('aria-label',p.name+' · '+(inside?'翻折内侧':p.trim.kind==='hem-fold-1'?'折线颜色':'颜色'));
      bindColor(input,'',field,p);list.append(input);
    }
  }
  const trimUI=trimEditor({data,get,visibleLayer,set,select,render,show,button,attachedColors,worePart});
  function downloadGarmentStyle(id,slot=wardrobeSlot){
    if(!id)return;
    const snap=garmentSnapshot(get(),{[slot]:id});
    const payload=exportGarmentStyle(data,get(),slot,id,snap);
    if(!payload)return;
    const safeName=payload.name.replace(/[\\/:*?"<>|\s]+/g,'-');
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    if(blob.size>16*1024*1024){report('款式超过 16 MB，请精简贴图后再导出');return;}
    const fileName=payload.sourceId+'-'+safeName.slice(0,60)+'.json';
    if(parent!==window && new URLSearchParams(location.search).get('embed')==='desktop-pet'){
      parent.postMessage({type:'vector_pet_style',blob,fileName},location.origin);
      return;
    }
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.download=fileName;a.href=url;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
    report('已导出款式「'+payload.name+'」');
  }
  const legEditor=createLegEditor({get,set,render,button,select,show,downloadGarmentStyle});
  function garmentFiles(id,slot){
    const files=document.createElement('div');files.className='garment-files';
    const picker=document.createElement('input');
    picker.type='file';picker.accept='.json,application/json';picker.hidden=true;
    const load=button('导入',()=>picker.click()),save=button('导出',()=>downloadGarmentStyle(id,slot));
    save.disabled=!id;save.className='export-garment';
    for(const [control,action] of [[load,'import'],[save,'export']]){
      const suffix=document.createElement('span');suffix.textContent='款式';control.append(suffix);
      control.setAttribute('aria-label',control.textContent);
      control.title=control.textContent;
      control.dataset.garmentAction=action;
    }
    picker.onchange=async()=>{
      const file=picker.files[0];picker.value='';if(!file)return;
      const state=get();
      load.disabled=true;
      try{
        const item=await readGarmentStyle(file,data);
        if(get()!==state || !picker.isConnected)return;
        const result=wearClosetRecord(data,state,item);
        wardrobeView='items';appliedLook=null;
        onWear(result.figure,result.id);
        report('已试穿「'+item.name+'」，可在我的衣柜收藏');
      }catch(error){if(picker.isConnected)report(error.message || '导入款式失败');}
      finally{load.disabled=false;}
    };
    files.append(load,save,picker);return files;
  }
  function select(id,visible=true,keepGroup=false){
    clearEdge();
    if(id!==selected)panel.parentElement.scrollTop=0;
    const picked=fitted().all.find(p=>p.id===id);
    if(picked){
      const slot=ownerSlot(picked);
      const wasLegwear=currentGroup()==='legwear';
      if(slot && !keepGroup){
        browseGroup=partGroup(picked);
        if(accessoryTypes[browseGroup] && accessoryFilter[browseGroup]!=='items' && wardrobeView==='items'){
          accessoryFilter[browseGroup]=accessoryType(garmentTemplate(data,picked.garment || picked.trim.host.split(':')[0]));
        }
      }
      if(slot)wardrobeSlot=slot;
      if(Boolean(slot)!==(mode()==='clothes') || (slot && wasLegwear!==(currentGroup()==='legwear')))
        openSection(!slot?'skin':currentGroup()==='legwear'?'legwear':'clothes');
    }
    selected=id;selections[mode()]=id;pointIndex=0;render(visible);show();
  }
  // Pendants, hat pompoms and other raised details can extend past the fabric.
  const fittedThumbnail=g=>g.cut || g.slot==='legwear' || Object.hasOwn(headphoneFits,g.id)
    || g.parts?.some(p=>p.regions?.some(r=>r.raised));
  function garmentPreview(garment){
    if(garment.legacyId)return wardrobeThumbnail(data,{...legacyPiece(garment),specialBody:get().specialBody},get().body);
    if(garment.art){
      const image=document.createElement('img');image.alt='';
      if(garment.png)image.src=garment.png;
      return image;
    }
    if(fittedThumbnail(garment)){
      const key=garment.id+'-'+get().body+'-'+Boolean(get().specialBody);
      if(!previews.has(key))previews.set(key,wardrobeThumbnail(data,{clothes:{[garment.slot]:garment.id},specialBody:get().specialBody},get().body));
      return previews.get(key).cloneNode(true);
    }
    if(garment.bodyFamily==='original'){
      if(!previews.has(garment.id))previews.set(garment.id,wardrobeThumbnail(data,{clothes:{[garment.slot]:garment.id}},'original'));
      return previews.get(garment.id).cloneNode(true);
    }
    if(!previews.has(garment.id)){
      const bounds=garment.parts.map(p=>p.bounds),l=Math.min(...bounds.map(b=>b[0])),t=Math.min(...bounds.map(b=>b[1]));
      const w=Math.max(...bounds.map(b=>b[2]))-l,h=Math.max(...bounds.map(b=>b[3]))-t,pad=Math.max(w,h)*.09;
      const drawing=svg('svg',{viewBox:`${l-pad} ${t-pad} ${w+2*pad} ${h+2*pad}`,'aria-hidden':'true'});
      const group=drawFigure(data,{body:'01',clothes:{[garment.slot]:garment.id},edits:{}},null,'clothes');
      // Gallery previews have their own clip IDs and are never canvas targets.
      for(const node of [group,...group.querySelectorAll('*')]){
        for(const attr of [...node.attributes])if(attr.name.startsWith('data-'))node.removeAttribute(attr.name);
        if(node.id)node.id='preview-'+node.id;
        for(const attr of ['clip-path','mask','fill']){
          const value=node.getAttribute(attr);
          if(value?.startsWith('url(#'))node.setAttribute(attr,value.replace('url(#','url(#preview-'));
        }
      }
      drawing.append(group);previews.set(garment.id,drawing);
    }
    return previews.get(garment.id).cloneNode(true);
  }
  const lookSignature=clothes=>Object.keys(visibleClothes(get(),clothes)).sort().map(slot=>slot+':'+wornStyles(clothes[slot]).join(',')).join('|');
  function pick(id,visible=true,keepGroup=false){
    const layer=id && fitted().all.find(p=>p.garment===id);
    select(layer?.id || '',visible,keepGroup);
  }
  function onWear(figure,id){set(figure);pick(id,false);revealWorn();worePart();}
  const closetActions=document.createElement('div');
  closetActions.className='closet-tools';
  closetActions.setAttribute('role','group');
  closetActions.setAttribute('aria-label','衣柜操作');
  function showClosetActions(){
    const activeId=part()?.garment || part()?.trim?.host?.split(':')[0];
    const entry=button('我的衣柜',()=>openCloset({data,get,activeId,onWear,requestClosetDeletion}));
    entry.className='closet-launcher';
    const save=button('存整套',()=>openCloset({data,get,onWear,requestClosetDeletion,saveOutfit:true}));
    save.className='closet-outfit';
    save.setAttribute('aria-label','存整套到衣柜');
    save.disabled=!wearsAnything();
    save.title=save.disabled?'穿上衣服后可保存搭配':'将当前整套搭配存入衣柜';
    for(const [action,d] of [
      [entry,'M4 20V5q0-2 2-2h12q2 0 2 2v15ZM12 3v17M9 10v3m6-3v3M6 20v2m12-2v2'],
      [save,'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-4ZM9 10h6m-3-3v6']
    ]){
      action.setAttribute('aria-haspopup','dialog');
      const icon=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
      icon.append(svg('path',{d}));action.prepend(icon);
    }
    closetActions.replaceChildren(entry,save);
    closetHost().append(closetActions);
  }
  const thumbnails=thumbnailQueue({root:shelf,rootMargin:'120px'});
  function deferPreview(card,draw,image=true){
    // Match the final element's CSS height so scrolling never jumps.
    const placeholder=image?document.createElement('img'):svg('svg',{'aria-hidden':'true'});
    if(image)placeholder.alt='';
    card.prepend(placeholder);
    thumbnails.prepare(card,()=>placeholder.replaceWith(draw()));
    thumbnails.watch(card,false);
  }
  function addCard(destination,label){
    const card=button('+ 添加',()=>openArtwork(destination));
    card.className='artwork-add-card';card.setAttribute('aria-label','添加'+label);
    card.setAttribute('aria-haspopup','dialog');
    return card;
  }
  function markImport(card){
    const badge=document.createElement('span');badge.className='import-badge';badge.textContent='导入';
    card.append(badge);
  }
  function presetCard(outfit,look,pressed,body,apply,defer=false){
    const card=button(outfit.name,apply,pressed);
    card.setAttribute('aria-label','套用'+outfit.name);card.className='outfit-preset';
    const specialBody=get().specialBody;
    if(outfit.setId){
      card.dataset.importSet=outfit.setId;markImport(card);
      // Uploads can be edited, removed or share a name. Never retain their
      // images in the built-in preview cache, or copy the full catalog.
      const preview=()=>{
        if(outfit.figure)return wardrobeThumbnail(data,{...outfit.figure,specialBody},body);
        const {edits,trims}=get(),members=new Set(Object.values(look.clothes).flat());
        const attached=trims?.filter(t=>members.has(t.host.split(':')[0]));
        return wardrobeThumbnail(data,{clothes:look.clothes,edits,trims:attached,specialBody},body);
      };
      if(!pressed)deferPreview(card,preview);else card.prepend(preview());
      return card;
    }
    const key='outfit-'+body+'-'+Boolean(specialBody)+'-'+outfit.name;
    if(look.clothes.coat===bodysuit.id)card.classList.add('basewear-card');
    const preview=()=>{
      if(!previews.has(key))previews.set(key,wardrobeThumbnail(data,{...look,specialBody},body));
      return previews.get(key).cloneNode(true);
    };
    if(defer && !pressed && !previews.has(key))deferPreview(card,preview);
    else card.prepend(preview());
    return card;
  }
  // One undo step per look, including any slots that the new look replaces.
  const leadGarment=clothes=>wornStyles(clothes.coat).findLast(id=>id!=='cloth-176') || wornStyles(clothes.coat)[0] || wornStyles(clothes.bottom).at(-1);
  function applyLook(outfit,state){
    const source=outfit.figure || outfit;
    const look=outfit.setId?garmentSnapshot(outfit.figure || state,source.clothes):outfit.figure || {clothes:outfit.clothes,edits:{},trims:[]};
    const result=wearGarments(state,look,'outfit');
    const lead=leadGarment(visibleClothes(state,look.clothes)) || result.id;
    wornLooks.set(result.figure.clothes,outfit);
    browseGroup='looks';paintWhole=true;set(result.figure);pick(lead,false,true);worePart();
    if(lead===bodysuit.id)openAdjust();
  }
  function wearLook(outfit,message){
    try{
      applyLook(outfit,get());
      report(message || '已换上「'+outfit.name+'」');
    }catch(error){report(error.message);}
  }
  // Leg materials still travel with the wardrobe, but are edited next to the base.
  function bodyRail(){
    const rail=document.createElement('nav');
    rail.className='wardrobe-categories body-categories';
    rail.setAttribute('aria-label','头与身体分类');
    const active=bodyPicker() || (mode()==='body'?'base':'legwear');
    const entries=[
      ['base','素体'],
      ['legwear','腿部',get().body==='original'?'限 01 / 02':''],
      ['ears','耳朵',get().body==='original'?'限 01 / 02':''],
      ['special','特殊身体',get().body==='original'?'限 01 / 02':'']
    ];
    for(const [key,name,note] of entries){
      if(hiddenSlot(key))continue;
      const tab=button(name,()=>openBodyTab(key),active===key);
      tab.dataset.bodySlot=key;
      tab.setAttribute('aria-label',name);
      if(note){
        tab.disabled=true;
        const hint=document.createElement('small');
        hint.id='body-hint-'+key;hint.textContent=note;
        tab.setAttribute('aria-describedby',hint.id);tab.append(hint);
      }
      rail.append(tab);
    }
    return rail;
  }
  function categoryRail(){
    const active=currentGroup();
    const categories=document.createElement('nav');categories.className='wardrobe-categories';categories.setAttribute('aria-label','衣服分类');
    const groupEntries=[['looks','整套']];
    for(const [key,label] of Object.entries(data.slots)){
      if(key==='sleeve' || hiddenSlot(key))continue;
      groupEntries.push([key,label]);
      if(key==='coat')groupEntries.push(['outer','外套']);
    }
    for(const [group,name] of groupEntries){
      const choice=button(name,()=>{
        const switched=group!==active;
        wardrobeView=accessoryTypes[group]?'items':preferredView;browseGroup=group;
        if(switched)shelf.scrollTop=0;
        const body=get().body;
        if(group==='looks'){
          paintWhole=true;
          const visible=visibleClothes(get());
          const lead=[leadGarment(visible),...Object.values(visible).flat()].find(id=>id && fitsBody(garmentTemplate(data,id),body));
          pick(lead || '',false,true);return;
        }
        const id=Object.values(get().clothes).flat().findLast(id=>groupFor(id)===group && fitsBody(garmentTemplate(data,id),body));
        wardrobeSlot=garmentTemplate(data,id)?.slot || (group==='outer'?'coat':group);
        pick(id);
        if(wardrobeView==='items')revealWorn();
      },group===active);
      const icon=slotIcons[group] || slotIcons.coat;
      const glyph=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',class:'slot-icon'});
      glyph.append(svg('path',{d:icon}));choice.prepend(glyph);
      choice.dataset.clothingSlot=group;categories.append(choice);
    }
    return categories;
  }
  function looksLibrary(body){
    const library=document.createElement('section');library.className='wardrobe-library looks-library';library.setAttribute('aria-label','整套穿搭');
    const randomLook=button('灵感搭配',()=>wearLook(inspiredLook(data,body),'已换上灵感搭配'));
    randomLook.className='random-look';randomLook.setAttribute('aria-label','随机灵感搭配');
    const clearAll=button('全部取下',()=>{
      if(!wearsAnything())return;
      browseGroup='looks';appliedLook=null;
      set(removeWorn(get(),new Set(Object.values(visibleClothes(get())).flatMap(wornStyles))));
      select('',false,true);report('已全部取下衣服与配饰');
    });
    clearAll.className='clear-all-clothes';clearAll.disabled=!wearsAnything();
    const actions=document.createElement('div');actions.className='look-actions';
    actions.setAttribute('role','group');actions.setAttribute('aria-label','穿搭操作');
    for(const [control,d] of [
      [randomLook,'M3 6h2c5 0 7 12 12 12h4m-3-3 3 3-3 3M3 18h2c2 0 3-1.5 4.3-3.5m5.4-5C16 7.5 17 6 19 6h2m-3-3 3 3-3 3'],
      [clearAll,'m8 4-6 3 2 5 3-1v9h10v-9l3 1 2-5-6-3a4 4 0 0 1-8 0ZM10 14h4'],
    ]){
      const icon=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
      icon.append(svg('path',{d}));
      control.prepend(icon);actions.append(control);
    }
    clearAll.setAttribute('aria-label','全部取下');
    const imported=artworkOutfits(get());
    const {outfit}=legacyWardrobe(data,get(),getLegacyFigure?.());
    if(outfit)imported.unshift(outfit);
    const looks=imported.concat(data.outfits.filter(o=>!o.source && outfitFitsBody(data,(o.figure || o).clothes,body)));
    const matches=(look,key)=>look.setId?key==='imports':look.collection===key || lookTag(look)===key;
    const tags=[['imports','导入'],['atelier','新款'],['menswear','男装'],...lookTags].filter(([key])=>looks.some(o=>matches(o,key)));
    if(lookFilter!=='all' && !tags.some(([key])=>key===lookFilter))lookFilter='all';
    const filters=document.createElement('nav');filters.className='look-filters';filters.setAttribute('aria-label','穿搭风格');
    for(const [key,label] of [['all','全部'],...tags]){
      const filter=button(label,()=>{if(lookFilter===key)return;lookFilter=key;show();shelf.scrollTop=0;},lookFilter===key);
      filter.dataset.lookFilter=key;filters.append(filter);
    }
    const clothes=get().clothes,worn=lookSignature(clothes);
    appliedLook=wornLooks.get(clothes) || appliedLook;
    if(appliedLook?.setId)appliedLook=imported.find(o=>o.setId===appliedLook.setId);
    const matchesWorn=(o,partial=false)=>{
      const look=o.figure || o,slots=visibleClothes(get(),look.clothes);
      return lookSignature(partial || o.setId?outfitClothes(clothes,slots,get().specialBody):slots)===worn
        && Object.values(slots).flat().every(id=>previousStyle(get(),id)===previousStyle(look,id));
    };
    const current=appliedLook && matchesWorn(appliedLook,true)?appliedLook:looks.find(o=>matchesWorn(o));
    const look=current?.figure || current;
    if(look && !current.setId)outfitColors=lookPalette(look,parts(),leadGarment(look.clothes));
    const gallery=document.createElement('div');gallery.className='wardrobe-gallery outfit-gallery look-gallery';gallery.setAttribute('aria-label','整套穿搭款式');
    for(const o of looks.filter(o=>lookFilter==='all' || matches(o,lookFilter))){
      gallery.append(presetCard(o,o.figure || {clothes:o.clothes,edits:{},trims:[]},o===current,body,()=>wearLook(o),gallery.childElementCount>=1));
    }
    const hint=document.createElement('p');hint.className='looks-hint';
    hint.textContent=get().specialBody?'特殊身体仅可试穿上装、外套和配饰。切回普通双腿可恢复原来的下装和鞋袜。':current?.setId && current.figure?'旧版穿搭保留原有的款式和配色，也可在对应部位单独试穿。':current?.setId?'导入的图片保留原色，可在对应部位单独试穿和微调。':'选择穿搭后，点击「配色」可统一换色；点选单件可单独配色和微调。';
    gallery.prepend(actions,addCard('clothes-set','整套穿搭'));
    library.append(filters,gallery,hint);
    return library;
  }
  function wearMode(){
    const modes=document.createElement('nav');modes.className='wear-mode';modes.setAttribute('aria-label','试穿方式');
    for(const [action,label,stack] of [['single','单件',false],['layer','叠加',true]]){
      const option=button(label,()=>{
        if(layering===stack)return;
        layering=stack;
        for(const item of modes.children)item.setAttribute('aria-pressed',String(item===option));
        report(stack?'叠加试穿，保留当前衣物':'单件试穿，替换当前衣物');
      },layering===stack);
      option.dataset.garmentAction=action;modes.append(option);
    }
    return modes;
  }
  function wardrobe(){
    const library=document.createElement('section');library.className='wardrobe-library';library.setAttribute('aria-label','衣服款式库');
    const heading=document.createElement('div');heading.className='wardrobe-heading';
    if(hiddenSlot(browseGroup) || browseGroup==='legwear' && get().body==='original')browseGroup='looks';
    const body=get().body;
    const groupKey=currentGroup();
    if(groupKey==='legwear')navigation.append(bodyRail());
    else{navigation.append(categoryRail());showClosetActions();}
    if(groupKey==='looks'){shelf.dataset.view='looks';shelf.append(looksLibrary(body));return;}
    const worn=Object.values(get().clothes).flat().filter(id=>groupFor(id)===groupKey && fitsBody(garmentTemplate(data,id),body));
    const current=part(),host=current?.trim?parts().find(p=>p.id===current.trim.host):current;
    const activeId=host?.garment || worn.at(-1);
    const activeSlot=garmentTemplate(data,activeId)?.slot || wardrobeSlot;
    const categorySets=data.outfits.filter(o=>o.source && setShelf(data,o)===groupKey && outfitFitsBody(data,o.figure.clothes,body));
    if(!categorySets.length)wardrobeView='items';
    shelf.dataset.view=wardrobeView;
    const groupsWorn=outfitCombinations(data,get()).filter(g=>comboShelf(g.source)===groupKey);
    const currentSet=groupsWorn.find(g=>g.members.includes(activeId)) || groupsWorn.at(-1);
    const categoryName=groupKey==='outer'?'外套':groupKey==='legwear'?'腿部':data.slots[groupKey];
    const title=document.createElement('h2');title.textContent=categoryName;heading.append(title);
    const files=garmentFiles(host && activeId,activeSlot);
    const clearGroup=button('全部脱下',()=>{
      if(!worn.length)return;
      const state=get();
      // The visible category can span several slots and share them with
      // outerwear. Remove only its instances, including copies and sleeves.
      browseGroup=groupKey;appliedLook=null;
      set(removeWorn({...state,combinations:outfitCombinations(data,state)},new Set(worn)));
      // Preserve the selected layer for undo; it is absent while the shelf is empty.
      select(selected,false,true);
      report('已脱下全部'+categoryName);
    });
    clearGroup.dataset.garmentAction='clear';
    clearGroup.title='取下所有'+categoryName;
    clearGroup.disabled=!worn.length;
    const outfitShelf=document.createElement('div');outfitShelf.className='wardrobe-gallery outfit-gallery';
    outfitShelf.setAttribute('aria-label',categoryName+'组合');
    if(wardrobeView==='sets')for(const outfit of categorySets){
      const current=currentSet?.source===outfit.source && !currentSet.members.some(id=>previousStyle(get(),id));
      outfitShelf.append(presetCard(outfit,outfit.figure,current,body,()=>{
        const pieces=Object.values(outfit.figure.clothes).flatMap(wornStyles);
        if(!layering && current && currentSet.members.length===pieces.length){
          pick(currentSet.members.find(id=>groupFor(id)===groupKey) || currentSet.members[0]);return;
        }
        try{
          const result=wearCurrentCombination(data,get(),outfit,currentSet,activeId,layering);
          onWear(result.figure,result.id);
        }catch(error){report(error.message);}
      },outfitShelf.childElementCount>=3));
    }
    const actions=document.createElement('div');actions.className='garment-actions';
    if(worn.length>1){
      const layers=document.createElement('select');layers.setAttribute('aria-label','当前穿着');
      for(const id of [...worn].reverse())layers.add(new Option(garmentName(data,id),id));
      layers.value=activeId;layers.onchange=()=>pick(layers.value);actions.append(layers);
    }else{
      const label=document.createElement('span');label.textContent=garmentName(data,activeId) || '未穿戴';actions.append(label);
    }
    const copy=button('复制',()=>{
      clothingClipboard=garmentSnapshot(get(),{[activeSlot]:activeId});
      paste.disabled=false;report('已复制'+garmentName(data,activeId));
    });
    copy.disabled=!host;copy.dataset.garmentAction='copy';copy.setAttribute('aria-label','复制当前衣服');
    const paste=button('粘贴',()=>{
      try{
        const {figure,id}=wearGarments(get(),clothingClipboard,'item');
        onWear(figure,id);report('已粘贴'+garmentName(data,id));
      }catch(error){report(error.message);}
    });
    paste.disabled=!clothingClipboard || Object.keys(clothingClipboard.clothes).some(hiddenSlot) || !outfitFitsBody(data,clothingClipboard.clothes,body);paste.dataset.garmentAction='paste';paste.setAttribute('aria-label','粘贴衣服');
    actions.append(copy,paste);
    const grid=document.createElement('div');grid.className='wardrobe-gallery';grid.setAttribute('aria-label',title.textContent+'款式');
    if(groupKey==='legwear')grid.classList.add('legwear-gallery');
    else (wardrobeView==='sets'?outfitShelf:grid).prepend(addCard('cloth:'+groupKey,categoryName));
    const choose=garment=>{
      const clothes={...get().clothes};
      const slot=garment?.slot || activeSlot;
      const all=wornStyles(clothes[slot]);
      const group=garment?garmentShelf(garment):groupKey;
      let target=all.includes(activeId) && groupFor(activeId)===group?activeId:all.findLast(id=>groupFor(id)===group);
      // A leg material occupies the body silhouette and always replaces its predecessor.
      const append=layering && Boolean(garment) && slot!=='legwear';
      if(garment?.legacyId){
        try{
          const result=wearLegacyPiece(get(),garment,target,append);
          onWear(result.figure,result.id);
        }catch(error){report(error.message);}
        return;
      }
      const matching=garment && all.filter(id=>garmentTemplate(data,id)===garment && !previousStyle(get(),id));
      if(matching?.length){
        const id=matching.includes(activeId)?activeId:matching.at(-1);
        if(append){
          try{
            const added=wearGarments(get(),garmentSnapshot(get(),{[slot]:id}),'item');
            onWear(added.figure,added.id);
          }catch(error){show();report(error.message);}
        }else pick(id);
        return;
      }
      if(garment && all.includes(garment.id) && previousStyle(get(),garment.id)){
        if(append){
          const added=wearGarments(get(),{clothes:{[slot]:garment.id},edits:{},trims:[]},'item');
          onWear(added.figure,added.id);
          return;
        }
        target=garment.id;
      }
      let next=all.filter(id=>id!==target);
      if(garment){
        next=append || !target?[...all,garment.id]:all.map(id=>id===target?garment.id:id);
      }
      if(garment?.cut && !append){
        // A base replaces the corresponding outfit pieces. Keep outerwear
        // and accessories, and respect the explicit stacking action.
        if(garment.cut!=='pants'){
          delete clothes.sleeve;
          next=[...all.filter(id=>groupFor(id)==='outer'),garment.id];
        }
        if(garment.cut==='suit' && !get().specialBody)delete clothes.bottom;
        if(garment.cut==='pants'){
          next=[garment.id];
          const tops=wornStyles(clothes.coat).filter(id=>garmentTemplate(data,id)?.cut!=='suit');
          if(tops.length)clothes.coat=tops.length===1?tops[0]:tops;else delete clothes.coat;
        }
      }
      if(garment || worn.length){
        if(next.length)clothes[slot]=next.length===1?next[0]:next;
        else delete clothes[slot];
        const current=garment?resetPreviousStyles(get(),[garment.id]):get();
        const nextState=append?{...current,clothes}:fitSeparate(data,current,clothes,slot);
        set(withWornClothes({...nextState,combinations:outfitCombinations(data,current)},nextState.clothes));
      }
      pick(garment?.id || Object.values(clothes).flat().findLast(id=>groupFor(id)===group && fitsBody(garmentTemplate(data,id),body)),false);
      if(garment)worePart();
    };
    const none=worn.length>1?button('取下这件',()=>choose(null)):clearGroup;
    none.dataset.garment='none';
    if(!worn.length)none.setAttribute('aria-pressed','true');
    const labels=accessoryTypes[groupKey];
    const choices=[['items',labels?'全部':'单品']];
    const {items}=legacyWardrobe(data,get(),getLegacyFigure?.());
    const groupItems=items.concat([...uploadedGarments(get())].reverse(),legwearItems,basewearItems,data.clothes)
      .filter(c=>garmentShelf(c)===groupKey && fitsBody(c,body));
    if(labels){
      const types=new Set(groupItems.map(accessoryType));
      if(!types.has(accessoryFilter[groupKey]))accessoryFilter[groupKey]='items';
      choices.push(...Object.entries(labels).filter(([type])=>types.has(type)));
    }
    if(categorySets.length)choices.push(['sets','组合']);
    const shelfItems=wardrobeView!=='items'?[]:labels && accessoryFilter[groupKey]!=='items'
      ?groupItems.filter(c=>accessoryType(c)===accessoryFilter[groupKey]):groupItems;
    if(groupKey==='coat')shelfItems.sort((a,b)=>Boolean(b.art || b.legacyId)-Boolean(a.art || a.legacyId) || (a.slot==='sleeve')-(b.slot==='sleeve'));
    for(const garment of shelfItems){
      const matches=id=>garment.legacyId?matchesLegacyPiece(get(),garment,id)
        :garmentTemplate(data,id)===garment && !previousStyle(get(),id);
      const current=matches(activeId),count=worn.filter(matches).length;
      const choice=button(garment.name,()=>{
        choose(garment);
        if(garment.cut || garment.slot==='legwear')openAdjust();
      },current);
      if(garment.art || garment.legacyId)markImport(choice);
      if(garment.legacyId)choice.dataset.legacyGarment=garment.legacyId;
      if(garment.cut)choice.classList.add('basewear-card');
      if(count){
        const mark=document.createElement('small');mark.className='worn-mark';mark.textContent=count>1?count+' 件':!current?'已叠穿':worn.length>1?'正在编辑':'当前穿着';choice.append(mark);
      }
      choice.dataset.garment=garment.legacyId?'legacy-'+garment.legacyId:garment.id;choice.setAttribute('aria-label','试穿'+garment.name);
      const fittedImage=garment.legacyId || fittedThumbnail(garment);
      const key=fittedImage?choice.dataset.garment+'-'+body+'-'+Boolean(get().specialBody):garment.id;
      const measured=Boolean(garment.art || fittedImage || garment.bodyFamily==='original');
      const preceding=grid.childElementCount-(groupKey==='legwear'?0:1);
      if(!current && preceding>=(measured?1:4) && !previews.has(key)){
        deferPreview(choice,()=>garmentPreview(garment),measured);
      }else choice.prepend(garmentPreview(garment));
      grid.append(choice);
    }
    const tabs=document.createElement('nav');tabs.className='wardrobe-views';tabs.setAttribute('aria-label','衣服选款');
    const selectedView=labels && wardrobeView==='items'?accessoryFilter[groupKey]:wardrobeView;
    for(const [view,label] of choices){
      const tab=button(label,()=>{
        if(view===selectedView)return;
        wardrobeView=view==='sets'?'sets':'items';
        if(!labels)preferredView=wardrobeView;
        else if(view!=='sets')accessoryFilter[groupKey]=view;
        shelf.scrollTop=0;show();
        if(wardrobeView==='items')revealWorn();
      },view===selectedView);
      tab.dataset.wardrobeView=view;tabs.append(tab);
    }
    if(choices.length>1){
      const bar=document.createElement('div');bar.className='garment-switcher';
      if(labels){
        bar.classList.add('accessory-switcher');
        tabs.setAttribute('aria-label',groupKey==='back'?'背饰分类':'头饰分类');
      }
      bar.append(tabs,files);library.append(bar);
    }
    if(wardrobeView==='sets'){
      const takeOff=button('取下组合',()=>{
        if(!currentSet)return;
        const state=get();
        set(removeWorn({...state,combinations:outfitCombinations(data,state)},new Set(currentSet.members)));
        pick('',false);
      });
      takeOff.disabled=!currentSet;
      heading.append(takeOff,clearGroup,wearMode());
      library.append(heading,outfitShelf);
    }else{
      if(none!==clearGroup)heading.append(none);
      heading.append(clearGroup);
      if(choices.length===1)heading.append(files);
      if(groupKey!=='legwear'){
        // Without the tabs, the file controls share the removal row.
        // Keep the mode switch beside the title when both actions appear.
        if(choices.length===1 && none!==clearGroup){
          const top=heading.cloneNode(false);
          top.append(title,wearMode());library.append(top);
        }else heading.append(wearMode());
      }
      library.append(heading,grid,actions);
    }
    shelf.append(library);
  }
  function revealWorn(){
    requestAnimationFrame(()=>shelf.querySelector('[data-garment][aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'}));
  }
  function bodyLibrary(){
    const selectedTrim=get().trims?.find(t=>t.id+':whole'===selected);
    if(selectedTrim)selections.body=selectedTrim.host;
    const presets=document.createElement('div');
    presets.className='body-presets';
    presets.setAttribute('aria-label','选择素体');
    for(const id of studioBodies){
      const label='素体 '+id;
      const choice=button(label,()=>{
        if(id!==get().body){clearEdge();pointIndex=0;selectBody(id);}
      },get().body===id);
      choice.setAttribute('aria-label',label);choice.prepend(previewBody(id));presets.append(choice);
    }
    const hint=document.createElement('p');hint.textContent=get().body==='original'?'当前为旧版素体，切换后可撤销。':'素体 01 和 02 共用穿搭，支持特殊腿部。';
    panel.append(presets,hint);
    for(const draft of olderBody())panel.append(button('载入'+draft.name+' 的旧稿',draft.load));
  }
  function specialLibrary(){
    const state=get(),torso=parts().find(p=>p.key==='torso');
    const skin=state.edits[torso.id]?.color || torso.color;
    const grid=document.createElement('div');
    grid.className='body-presets ear-choices';
    grid.setAttribute('role','group');grid.setAttribute('aria-label','选择特殊身体');
    for(const [key,{name}] of Object.entries({none:{name:'普通双腿'},...specialBodies})){
      const choice=button(name,()=>{
        if((get().specialBody || 'none')===key)return;
        const next={...get()};
        if(key==='none')delete next.specialBody;else next.specialBody=key;
        set(next);render(false);show();
      },(state.specialBody || 'none')===key);
      choice.dataset.specialBodyStyle=key;
      const preview=svg('svg',{viewBox:state.body==='02'?'128 191 260 198':'119 192 302 255','aria-hidden':'true'});
      const base=data.bodies[state.body];
      if(key==='none'){
        for(const leg of base.filter(p=>p.key==='legL' || p.key==='legR'))preview.append(svg('path',{d:figurePath(leg),fill:skin}));
      }else preview.append(drawSpecialBody({...state,specialBody:key},skin,new DOMMatrix(),'card'));
      preview.append(svg('path',{d:figurePath(torso),fill:skin}));
      choice.prepend(preview);grid.append(choice);
    }
    const hint=document.createElement('p');
    hint.textContent='特殊身体可穿上装、外套和配饰。下装（含裙子）、鞋袜和腿部材质会暂时隐藏，切回普通双腿即可恢复。';
    panel.append(grid,hint);
  }
  function specialColors(){
    const style=get().specialBody;
    for(const [key,[name,defaultColor]] of Object.entries(specialBodies[style].colors)){
      const label=document.createElement('label'),input=document.createElement('input');
      input.type='color';input.value=get().specialColors?.[style]?.[key] || defaultColor;
      input.dataset.figureColor=key;input.dataset.colorOwner=style;
      input.setAttribute('aria-label',name);
      let recorded=false;
      const apply=()=>{
        const state=get(),colors=state.specialColors?.[style];
        if(!input.isConnected || (colors?.[key] || defaultColor)===input.value)return;
        set({...state,specialColors:{...state.specialColors,[style]:{...colors,[key]:input.value}}},!recorded);
        recorded=true;render(false);
      };
      input.oninput=apply;input.onchange=()=>{apply();recorded=false;};input.onblur=()=>{recorded=false;};
      label.className='figure-color';label.append(name,input);panel.append(label,colorPicker(input));
    }
  }
  function earLibrary(){
    const active=parts().find(p=>p.key==='head');
    const edit=get().edits[active.id] || {},skin=edit.color || active.color;
    const options=headChoices?.(),head=options?.current || active;
    const face=figurePath(head,edit);
    const ears=document.createElement('div');
    ears.className='body-presets ear-choices';
    ears.setAttribute('role','group');ears.setAttribute('aria-label','选择耳朵');
    if(options){
      const choice=button('旧版脸型',options.restore,options.selected);
      choice.dataset.legacyStyle='skin';
      const preview=svg('svg',{viewBox:'64 14 340 192','aria-hidden':'true'});
      if(options.old.ears)preview.append(earLayer(options.old,getLegacyFigure()?.ears,skin));
      preview.append(svg('path',{d:figurePath(options.old,edit),fill:skin,'fill-rule':'evenodd'}));
      choice.prepend(preview);markImport(choice);ears.append(choice);
    }
    for(const [key,name] of Object.entries({none:'无耳',round:'圆耳',point:'尖耳',wing:'羽翼耳',longWing:'长翼耳'})){
      const choice=button(name,()=>{
        if(options?.selected)return options.choose(key);
        if((get().ears || 'round')===key)return;
        set({...get(),ears:key});render(false);
        for(const item of ears.children)item.setAttribute('aria-pressed',String(item===choice));
      },!options?.selected && (get().ears || 'round')===key);
      choice.dataset.earStyle=key;
      const preview=svg('svg',{viewBox:'64 14 340 192','aria-hidden':'true'});
      preview.append(earLayer(head,key,skin),svg('path',{d:face,fill:skin,'fill-rule':'evenodd'}));
      choice.prepend(preview);ears.append(choice);
    }
    const hint=document.createElement('p');
    hint.textContent=options?'选择耳型将改用新版脸型，点击「旧版脸型」可还原。':'圆耳、尖耳和羽翼耳跟随肤色，长翼耳保留原色。';
    panel.append(ears,hint);
  }
  function colorPicker(input){
    return makePickButton(input.getAttribute('aria-label'),hex=>{input.value=hex;input.dispatchEvent(new Event('change',{bubbles:true}));});
  }
  function paintField(label,input){
    const field=document.createElement('span');field.className='part-color-field';
    field.append(label,colorPicker(input));return field;
  }
  function bodyColors(){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='color';input.setAttribute('aria-label','全身肤色');
    if(get().body==='original')bindOriginalSkin(input);
    else{
      const skin=parts().find(p=>p.key==='head');
      input.value=get().edits[skin.id]?.color || skin.color;
      bindColor(input,'','skin',skin);
    }
    label.className='figure-color';label.append('全身肤色',input);
    const bar=document.createElement('div');bar.className='skin-swatches';
    for(const [name,value] of tonesFor(input)){
      const dot=button(name,()=>{
        input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));
      },input.value===value);
      dot.style.setProperty('--swatch',value);dot.dataset.tone=value;bar.append(dot);
    }
    input.addEventListener('change',()=>{
      for(const dot of bar.children)dot.setAttribute('aria-pressed',String(dot.dataset.tone===input.value));
    });
    panel.append(label,colorPicker(input),bar);
  }
  function show(){
    const linked=get().symmetry!==false;
    symmetry.setAttribute('aria-pressed',String(linked));
    symmetry.querySelector('span').textContent=linked?'开':'关';
    selected=selections[mode()];editing=editingModes[mode()];
    const scroller=panel.parentElement,scroll=scroller.scrollTop,shelfScroll=shelf.scrollTop,galleryScroll=shelf.querySelector('.wardrobe-gallery')?.scrollLeft || 0,navScroll=navigation.querySelector('nav,.figure-parts')?.scrollLeft || 0;
    const filterRail=()=>shelf.querySelector('.look-filters,.accessory-switcher .wardrobe-views');
    const filterScroll=filterRail()?.scrollLeft || 0;
    thumbnails.reset();
    closetActions.remove();
    panel.replaceChildren();shelf.replaceChildren();navigation.replaceChildren();
    outfitColors=null;
    shelf.hidden=mode()!=='clothes';
    requestAnimationFrame(()=>{
      const filters=filterRail();
      if(filters){
        filters.scrollLeft=filterScroll;
        const selected=filters.querySelector('[aria-pressed="true"]');
        if(selected){
          const box=selected.getBoundingClientRect(),rail=filters.getBoundingClientRect();
          filters.scrollLeft+=Math.min(0,box.left-rail.left)+Math.max(0,box.right-rail.right);
        }
      }
      scroller.scrollTop=scroll;shelf.scrollTop=shelfScroll;const gallery=shelf.querySelector('.wardrobe-gallery');if(gallery)gallery.scrollLeft=galleryScroll;const nav=navigation.querySelector('nav,.figure-parts');if(nav){nav.scrollLeft=navScroll;nav.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});}});
    if(mode()==='body'){
      navigation.append(bodyRail());
      const picker=bodyPicker();
      if(bodyTab()==='library'){
        if(picker==='special')return specialLibrary();
        return picker==='ears'?earLibrary():bodyLibrary();
      }
      if(bodyTab()==='color' && (picker || get().body==='original' || !part()?.trim)){
        if(picker==='special' && get().specialBody)specialColors();
        return bodyColors();
      }
      if(get().body==='original')return;
    }else wardrobe();
    const current=part();
    if(edgeOwner && (edgeOwner!==current?.id || pointIndex>=figurePoints(current,edit()).length))clearEdge();
    if(current){selected=current.id;selections[mode()]=selected;}
    const activeGroup=currentGroup(),inLooks=mode()==='clothes' && activeGroup==='looks';
    const tabs=document.createElement('div');tabs.className='figure-parts';
    if(outfitColors)tabs.append(button('整套配色',selectWhole,paintWhole));
    for(const p of parts().filter(p=>!p.trim && (mode()!=='clothes' || inLooks || partGroup(p)===activeGroup))){
      const name=p.name || figureNames[p.key],b=button(mode()==='body' && p.key==='head'?'头部':name,()=>selectPiece(p.id,true,inLooks),p.id===selected && !(outfitColors && paintWhole));b.setAttribute('aria-label',name);tabs.append(b);
    }
    if(!current?.glassLeg || inLooks)panel.append(tabs);
    if(current?.glassLeg){
      clearEdge();panel.append(legEditor(current,garmentTemplate(data,current.garment)));return;
    }
    if(!part()){
      if(mode()==='clothes'){const hint=document.createElement('p');hint.textContent=inLooks?'先选一套整身穿搭，再点画布上的衣服或上方分类逐件调整。':'这个部位还没有穿戴，先选择一个款式。';panel.append(hint);}
      return;
    }
    pointIndex=Math.min(pointIndex,figurePoints(part(),edit()).length-1);
    const title=document.createElement('h2');title.textContent=part().name || figureNames[part().key];
    const tools=document.createElement('div');tools.className='figure-tools';tools.append(title);panel.append(tools);
    const skin=mode()==='body' && !current.trim;
    const resetPart=button(skin?'还原部位':'还原形状',()=>{
      const state=get(),edits={...state.edits};
      const targets=[part(),get().symmetry!==false && peer()].filter(Boolean);
      const geometry=['width','height','x','y','angle','flipX','points','bends','waves','edge','edgeProfiles',
        'outlineVersion','flare','tailBend','trimControl','trimPoints','trimDepth','trimCount','trimBend','trimStroke'];
      let changed=false;
      for(const p of targets){
        const saved={...edits[p.id]};
        for(const key of geometry)if(Object.hasOwn(saved,key)){delete saved[key];changed=true;}
        if(Object.keys(saved).length)edits[p.id]=saved;else delete edits[p.id];
      }
      // Match the scope of the skin picker. Only the selected geometry is
      // reset, but the face, limbs and animated hands share one skin tone.
      if(skin)for(const p of data.bodies[state.body]){
        const id=state.body+':'+p.key;
        if(!Object.hasOwn(edits[id] || {},'color'))continue;
        const saved={...edits[id]};delete saved.color;
        if(Object.keys(saved).length)edits[id]=saved;else delete edits[id];
        changed=true;
      }
      if(!changed){report(skin?'部位和肤色已是默认值':'已是默认形状');return;}
      clearEdge();pointIndex=0;set({...state,edits});render();show();
      report('已还原'+targets.map(p=>p.name || figureNames[p.key]).join('、')+(skin?'和全身肤色':''));
    });
    resetPart.title=skin?'还原当前部位的形状、位置和全身肤色，保留贴图与穿搭':'还原当前部位的尺寸、位置、翻转和轮廓，保留配色和贴图';
    resetPart.dataset.resetPart='';
    if(skin){
      tools.classList.add('body-part-tools');tools.prepend(tabs);tools.append(resetPart);
      const active=tabs.querySelector('[aria-pressed=true]');
      if(active)requestAnimationFrame(()=>{
        if(!active.isConnected)return;
        const item=active.getBoundingClientRect(),rail=tabs.getBoundingClientRect();
        tabs.scrollLeft+=Math.min(0,item.left-rail.left)+Math.max(0,item.right-rail.right);
      });
    }
    const whole=outfitColors && paintWhole,target=whole?outfitColors.main:current;
    const color=document.createElement('input');color.type='color';color.value=get().edits[target.id]?.color || target.color;
    if(!skin){
      color.setAttribute('aria-label',whole?'整套配色':'部件颜色');
      bindColor(color,'',whole?'outfit':'color',target);
    }
    if(!whole && current.cut){
      const label=document.createElement('label'),palette=document.createElement('input');
      palette.type='color';palette.value=color.value;palette.setAttribute('aria-label','整件配色');
      bindColor(palette,'','palette');label.className='figure-color';label.append('整件',palette);tools.append(paintField(label,palette));
    }
    if(!skin && (whole || !current.regions?.length)){
      const label=document.createElement('label');label.className='figure-color';
      label.append(whole?'整套配色':current.cut?'分片':'颜色',color);tools.append(paintField(label,color));
    }
    const specialControls=document.createElement('div');specialControls.className='figure-secondary';
    if(part().trim?.kind==='hem-fold-1'){
      const row=document.createElement('div');row.className='garment-colors';
      const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=edit().trimInside!==false;
      check.onchange=()=>{change({trimInside:check.checked});render();show();};label.append(check,'显示翻折内侧');
      const tint=document.createElement('label'),input=document.createElement('input');input.type='color';input.value=edit().trimInsideColor || trimInsideDefault;input.setAttribute('aria-label','翻折内侧颜色');bindColor(input,'','trimInsideColor');tint.append('翻折内侧',input);
      row.append(label,paintField(tint,input));specialControls.append(row);
    }
    let quickTarget=tools.querySelector('[data-figure-color-field=palette]') || color;
    if(!whole && mode()==='clothes' && current.regions?.length){
      const colors=document.createElement('div');colors.className='garment-colors';colors.setAttribute('aria-label','分区配色');
      const all=document.createElement('label'),palette=document.createElement('input');
      palette.type='color';palette.value=color.value;palette.setAttribute('aria-label','整件配色');
      bindColor(palette,'','palette');all.append('整件配色',palette);colors.append(paintField(all,palette));quickTarget=palette;
      const main=document.createElement('label');main.append('主色',color);colors.append(paintField(main,color));
      for(const region of part().regions){
        const label=document.createElement('label'),input=document.createElement('input');input.type='color';input.value=regionColor(part(),region,edit()) || edit().color || part().color;input.setAttribute('aria-label',region.name+'颜色');
        bindColor(input,region.key);
        label.append(region.name,input);colors.append(paintField(label,input));
      }
      const hasDefaults=part().regions.some(r=>r.defaultColor);
      const unify=button('统一主色',()=>{change(hasDefaults?{regionColors:{},unifiedRegions:true}:{regionColors:{}});render();show();});unify.dataset.unifyColors='';unify.disabled=!Object.keys(edit().regionColors || {}).length && !(hasDefaults && !edit().unifiedRegions);colors.append(unify);panel.append(colors);
    }
    if(!skin){
      const quickBar=document.createElement('div');quickBar.className='quick-swatches';quickBar.setAttribute('aria-label','快捷糖果色盘');
      for(const hex of quickCandySwatches){
        const dot=document.createElement('button');dot.type='button';dot.dataset.quickColor=hex;dot.style.setProperty('--swatch',hex);
        dot.setAttribute('aria-label','快捷颜色 '+hex);
        dot.setAttribute('aria-pressed',String(quickTarget.value===hex));
        dot.onclick=()=>{quickTarget.value=hex;quickTarget.dispatchEvent(new Event('change',{bubbles:true}));show();};
        quickBar.append(dot);
      }
      panel.append(quickBar);
    }
    if(current.hairLinked || current.optionalHair)tools.append(button('跟随主发色',()=>{
      change({color:undefined,regionColors:{},unifiedRegions:false,...(current.optionalHair && {followHair:true})});render();show();
    },current.hairLinked && !edit().color));
    trimUI.attachments(panel,current);
    if(part().waist){
      const label=document.createElement('label'),check=document.createElement('input');label.className='waist-fit';check.type='checkbox';check.checked=edit().fitWaist!==false;
      check.onchange=()=>{change({fitWaist:check.checked});render();};label.append(check,'腰部贴合素体');panel.append(label);
    }
    const baseId=current.garment+':whole',settings=get().edits[baseId] || {};
    const imageRow=document.createElement('div');imageRow.className='overlay-row';
    if(current.cut){
      const label=document.createElement('label'),file=document.createElement('input');
      // A garment-wide print uses the closet's normal media path, stored once.
      const printId=current.garment+':fabric',hasPrint=get().edits[printId]?.texture;
      label.className='file-button';label.textContent=hasPrint?'替换整件贴图':'加载整件贴图';
      Object.assign(file,{type:'file',accept:'.svg,image/svg+xml,image/png,image/jpeg,image/webp'});
      file.setAttribute('aria-label','整件贴图');
      const applyFabric=fabric=>{
        const state=get(),edits={...state.edits};
        if(fabric)edits[printId]={texture:fabric};else delete edits[printId];
        set({...state,edits});render(false);show();
      };
      file.onchange=async()=>{
        if(!file.files[0])return;
        const state=get();
        try{
          const fabric=await upload(file.files[0]);
          if(get()===state)applyFabric(fabric);
        }catch(error){report(error.message);}
      };
      label.append(file);imageRow.append(label);
      if(hasPrint)imageRow.append(button('取下整件贴图',()=>applyFabric(null)));
    }
    const imageLabel=document.createElement('label'),file=document.createElement('input');
    imageLabel.className='file-button';imageLabel.textContent=edit().texture?'替换自定义图片':'加载自定义图片';
    Object.assign(file,{type:'file',accept:'.svg,image/svg+xml,image/png,image/jpeg,image/webp'});file.setAttribute('aria-label','部件自定义图片');
    file.onchange=async()=>{
      if(!file.files[0])return;
      const state=get(),id=part().id;
      try{
        const texture=await upload(file.files[0]);
        if(get()!==state)return;
        set(changeFigure(data,state,id,{texture,textureFlip:false}));render();show();worePart();
      }catch(error){report(error.message);}
    };
    imageLabel.append(file);imageRow.append(imageLabel);
    if(edit().texture && !part().customArt)imageRow.append(button('取下图片',()=>{change({texture:null});render();show();}));
    if(mode()==='clothes'){
      const hostPart=part().trim?parts().find(p=>p.id===part().trim.host):part();
      if(hostPart?.garment){
        const panelExport=button('导出款式',()=>downloadGarmentStyle(hostPart.garment,hostPart.slot));
        panelExport.className='export-garment panel-export-style';
        imageRow.append(panelExport);
      }
    }
    const tuning=document.createElement('div'),axes=[];
    panel.append(tuning);
    const fields=[['width','宽度',20,240,100],['height','长度',20,240,100],['x','左右',-300,300,0],['y','高低',-300,300,0],['angle','旋转',-180,180,0]];
    if(current.cut)for(const key of cutControls[current.cut]){
      if(get().specialBody && key==='legLength')continue;
      const [name,initial]=cutFields[key];
      fields.push([key,name,0,100,settings[key] ?? initial]);
    }
    if(current.tailShape && !edit().points)fields.push(['tailBend','尾巴弯度',-100,100,0]);
    if(part().sleeve)fields.push(['flare','姬袖展开',0,100,0]);
    if(part().trim){
      const preset=trimCatalog.find(t=>t.kind===part().trim.kind);
      fields.push(['trimDepth',preset.kind.startsWith('button')?'扣子大小':preset.kind.startsWith('flower-')?'花朵大小':preset.kind==='hem-fold-1'?'翻折高度':'辅料宽窄',.5,60,preset.depth]);
      if(preset.kind==='hem-fold-1')fields.push(['trimStroke','线条粗细',.2,4,.8]);
      if(preset.kind!=='button')fields.push(['trimCount','重复数量',1,32,preset.count],['trimBend','辅料弧度',-100,100,0]);
    }
    const edgeProfile=figureEdgeProfiles(part(),edit())[pointIndex];
    if(editing && edgeProfile?.type==='surface')fields.push(['surfaceGap','贴合间距',0,maxSurfaceGap,edgeProfile.gap || 0]);
    if(editing && !part().trim && edgeProfile?.type!=='surface')fields.push(['bend','选中边弧度',-100,100,0],['wave','选中边波浪',0,15,0]);
    if(editing && edgeProfile?.type==='pleat' && !figureWaves(part(),edit())[pointIndex])fields.push(['pleatCount','褶数',1,12,edgeProfile.count],['pleatDepth','折边深度',0,15,edgeProfile.depth]);
    let foldSettings;
    if(figureFolds(part(),edit()).length){
      foldSettings=document.createElement('details');
      const id=part().id;foldSettings.open=openFoldPanels.has(id);
      foldSettings.ontoggle=()=>{if(foldSettings.isConnected){if(foldSettings.open)openFoldPanels.add(id);else openFoldPanels.delete(id);}};
      const summary=document.createElement('summary'),hint=document.createElement('p');
      summary.textContent='褶皱阴影';hint.textContent='已应用默认褶皱。深浅调至 0 可隐藏，也可加载自定义图片。';
      foldSettings.append(summary,hint);
      fields.push(['foldWidth','褶皱宽窄',0,200,100],['foldDepth','阴影深浅',0,60,18]);
    }
    for(const [key,name,min,max,initial] of fields){
      // Cut, surface fitting and fold settings keep their dedicated controls.
      if(key!=='tailBend' && !Object.hasOwn(cutFields,key) && key!=='surfaceGap' && !key.startsWith('fold')){
        const original=key==='bend'?figureBends(part(),{})[pointIndex]:key==='wave'?figureWaves(part(),{})[pointIndex]:null;
        const unit=key==='angle'?'°':['width','height','flare'].includes(key)?'%':['x','y'].includes(key)?'px':'';
        const step=key==='trimStroke'?.1:key==='pleatDepth' || key==='trimDepth'?.25:1;
        axes.push({key,name,min,max,unit,step,initial:original ?? ({pleatCount:4,pleatDepth:4})[key] ?? initial});
        continue;
      }
      const row=document.createElement('label');row.className='adjustment';row.textContent=name;
      const range=document.createElement('input'),number=document.createElement('input'),step=1;
      Object.assign(range,{type:'range',min,max,step,value:edit()[key] ?? initial});Object.assign(number,{type:'number',min,max,step,value:range.value});
      range.style.setProperty('--progress',((+range.value-min)/(max-min)*100)+'%');
      range.setAttribute('aria-label',name);number.setAttribute('aria-label',name+'数值');
      let recorded=false;range.onpointerdown=()=>{recorded=false;};range.onchange=()=>{recorded=false;};range.onkeydown=()=>{recorded=false;};
      range.oninput=()=>{adjust(key,+range.value,!recorded);recorded=true;number.value=range.value;range.style.setProperty('--progress',((+range.value-min)/(max-min)*100)+'%');paint(!Object.hasOwn(cutFields,key));};
      number.onchange=()=>{if(!Number.isFinite(number.valueAsNumber))return;const value=Math.max(min,Math.min(max,number.valueAsNumber));adjust(key,value);number.value=range.value=value;range.style.setProperty('--progress',((value-min)/(max-min)*100)+'%');render(!Object.hasOwn(cutFields,key));};row.append(range,number);
      if(key==='tailBend' || Object.hasOwn(cutFields,key)){
        row.classList.add('cut-length');panel.insertBefore(row,tuning);
      }else if(key==='surfaceGap'){row.classList.add('surface-gap');panel.insertBefore(row,tuning);}
      else foldSettings.append(row);
    }
    addNudges(tuning,axes,key=>{
      if(key==='bend')return figureBends(part(),edit())[pointIndex] ?? 0;
      if(key==='wave')return figureWaves(part(),edit())[pointIndex];
      if(key==='pleatCount' || key==='pleatDepth')return figureEdgeProfiles(part(),edit())[pointIndex][key==='pleatCount'?'count':'depth'];
      return edit()[key];
    },(key,value)=>{adjust(key,value);render();});
    panel.append(specialControls);
    if(part().trim)trimUI.controls(panel,part());
    if(foldSettings)panel.append(foldSettings);
    const modes=document.createElement('div');modes.className='figure-modes';modes.setAttribute('aria-label','画布操作方式');
    for(const [on,name] of [[false,'宽高旋转'],[true,part().trim?'编辑辅料端点':'编辑轮廓点']]){
      const control=button(name,()=>{
        clearEdge();editing=on;editingModes[mode()]=on;
        panel.parentElement.scrollTop=0;
        render();show();
      },editing===on);
      control.dataset.figureMode=on?'contour':'transform';
      modes.append(control);
    }
    if(!skin)modes.append(resetPart);
    tools.after(modes);
    if(editing && !part().trim){
      const nodeTools=document.createElement('div');nodeTools.className='node-tools';
      const points=figurePoints(part(),edit()),other=mirroredPoint(points,pointIndex);
      const remove=button('删点',()=>{
        const indices=new Set([pointIndex,mirroredPoint(points,pointIndex)]);
        const next=removeFigureNodes(part(),edit(),indices);
        if(!next)return;
        clearEdge();
        pointIndex=Math.max(0,Math.min(next.points.length-1,pointIndex-1));
        change({...next,edge:pointIndex});render();show();
      });
      remove.disabled=points.length-(other>=0 && other!==pointIndex?2:1)<3;
      document.getElementById('canvasRemovePin').disabled=remove.disabled;
      nodeTools.append(button('加点',()=>insertPoint(pointIndex)),remove);
      modes.after(nodeTools);
    }
    panel.append(imageRow);
    if(mode()==='clothes' || part().trim)trimUI.layers(panel,part());
  }
  function setEdgeType(type){
    const bends=figureBends(part(),edit()),waves=figureWaves(part(),edit()),profiles=figureEdgeProfiles(part(),edit());
    waves[pointIndex]=0;
    if(type==='surface'){
      const p=part();
      profiles[pointIndex]=nearestBodySurface(p,figurePoints(p,edit()),pointIndex,figurePose(p,edit()));
      if(!profiles[pointIndex]){report('当前素体没有可贴合的矢量轮廓');return;}
    }else profiles[pointIndex]=type==='pleat'?{type:'pleat',count:4,depth:4}:null;
    if(type==='line')bends[pointIndex]=0;
    if(type==='curve')bends[pointIndex] ||= 20;
    if(type==='wave')waves[pointIndex]=5;
    change({bends,waves,edgeProfiles:profiles,edge:pointIndex});render();show();
  }
  function adjust(key,value,record=true){
    if(Object.hasOwn(cutFields,key)){
      const state=get(),id=part().garment+':whole';
      set({...state,edits:{...state.edits,[id]:{...state.edits[id],[key]:value}}},record);
      return;
    }
    if(key==='surfaceGap'){
      const profiles=figureEdgeProfiles(part(),edit());
      profiles[pointIndex]={...profiles[pointIndex],gap:clampSurfaceGap(value)};
      change({edgeProfiles:profiles,edge:pointIndex},record);return;
    }
    if(key==='trimCount')value=Math.round(value);
    if(key==='pleatCount' || key==='pleatDepth'){
      const profiles=figureEdgeProfiles(part(),edit());
      profiles[pointIndex]={...profiles[pointIndex],[key==='pleatCount'?'count':'depth']:value};
      change({edgeProfiles:profiles,edge:pointIndex},record);return;
    }
    if(key==='bend' || key==='wave'){
      const field=key==='bend'?'bends':'waves',values=key==='bend'?figureBends(part(),edit()):figureWaves(part(),edit());
      values[pointIndex]=value;change({[field]:values,edge:pointIndex},record);
    }else change({[key]:value},record);
  }
  function insertPoint(i){
    clearEdge();
    const points=figurePoints(part(),edit()).map(p=>[...p]),bends=figureBends(part(),edit());
    if(points.length>=200)return;
    const other=mirroredEdge(points,i),indices=new Set([i,other]);
    if(points.length+indices.size>200)return;
    const newPoints=[],newBends=[],waves=figureWaves(part(),edit()),newWaves=[],profiles=figureEdgeProfiles(part(),edit()),newProfiles=[];
    for(let j=0;j<points.length;j++){
      newPoints.push(points[j]);
      if(indices.has(j)){
        const split=bends[j]==null?null:bends[j]/2;
        newBends.push(split,split);newWaves.push(waves[j],waves[j]);newPoints.push(figureEdgeCenter(part(),edit(),j,true));
        const profile=profiles[j],count=profile?.count || 0;
        if(profile?.type==='drawn' && bends[j]==null && !waves[j])newProfiles.push(...splitDrawnEdge(points[j],points[(j+1)%points.length],profile).profiles);
        else if(profile?.type==='surface')newProfiles.push(profile,profile);
        else newProfiles.push(count>=2?{...profile,count:Math.floor(count/2)}:null,count?{...profile,count:Math.ceil(count/2)}:null);
        if(j===i)pointIndex=newPoints.length-1;
      }else{newBends.push(bends[j]);newWaves.push(waves[j]);newProfiles.push(profiles[j]);}
    }
    points.splice(0,points.length,...newPoints);bends.splice(0,bends.length,...newBends);

    change({points,bends,waves:newWaves,edgeProfiles:newProfiles,flare:0,edge:pointIndex});render();show();

  }
  // Translating a garment leaves the head, textures and path data intact.
  // Refit all visible layers (including the opposite sleeve, waistband and
  // attached trims). Complex paths and pointer release use a full redraw.
  function moveClothes(){
    if(!drag?.recorded || drag.action || drag.node!==null || drag.edge!==null ||
       drag.trimAnchor!==undefined || editing || !active() || !canDrag() || mode()!=='clothes')return false;
    const state=get(),items=parts();
    if(items.some(p=>state.edits[p.id]?.edgeProfiles?.some(edge=>edge?.type==='surface')))return false;
    const mounted=stage.querySelectorAll('[data-figure="clothes"] > [data-figure-part]');
    const nodes=new Map([...mounted].map(node=>[node.dataset.figurePart,node]));
    if(!nodes.has(selected))return false;
    for(const p of items){
      const node=nodes.get(p.id);
      if(!node)continue;
      const transform=figurePose(p,state.edits[p.id]).toString();
      if(node.getAttribute('transform')!==transform)node.setAttribute('transform',transform);
    }
    for(const node of stage.querySelectorAll(':scope > [data-edit-overlay]'))node.remove();
    decorate(true);
    return true;
  }
  function decorate(visible){
    if(!active() || !get() || !part() || part().glassLeg)return;
    if(!visible){
      // A single try-on starts with a clean preview, but can still enter contour editing.
      if(mode()==='clothes' && currentGroup()!=='looks')placeEditRail(false,!!part().trim);
      return;
    }
    const p=part(),e=edit(),g=svg('g',{'data-edit-overlay':'','data-figure-tools':'',transform:figureLayout(get()).multiply(figurePose(p,e)).toString()});
    if(p.customArt)stage.closest('.board')?.classList.add('editing-artwork');
    const partner=get().symmetry!==false && peer();
    if(partner){
      const head=data.bodies[get().body==='original'?'01':get().body].find(p=>p.key==='head'),axis=(head.bounds[0]+head.bounds[2])/2;
      const overlay=svg('g',{'data-edit-overlay':'','data-symmetry-preview':'','pointer-events':'none',transform:figureLayout(get()).toString()});
      overlay.append(svg('line',{x1:axis,x2:axis,y1:20,y2:450,stroke:'#df86a6','stroke-dasharray':'3 5','stroke-width':1,'vector-effect':'non-scaling-stroke'}));
      const other=get().edits[partner.id] || {};
      if(!partner.trim?.kind.startsWith('flower-'))overlay.append(svg('path',{d:figurePath(partner,other),transform:figurePose(partner,other).toString(),fill:'none',stroke:'#d64578','stroke-dasharray':'4 3','stroke-width':1.5,'vector-effect':'non-scaling-stroke'}));
      stage.append(overlay);
    }
    const edgePaths=editing && !p.trim?[]:null;
    if(p.trim?.kind!=='hem-fold-1' && !p.trim?.kind.startsWith('flower-'))g.append(svg('path',{d:figurePath(p,e,edgePaths),fill:'none',stroke:'#d64578','stroke-width':1.5,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));
    if(editing && p.trim){
      const matrix=new DOMMatrix().multiply(stage.getScreenCTM()).multiply(figureLayout(get())).multiply(figurePose(p,e)),scale=Math.max(.1,Math.hypot(matrix.a,matrix.b));
      const points=trimAnchors(p,e),c=trimControl(p,e);
      if(points.length===2){
        const d=`M${points[0]}Q${c} ${points[1]}`;
        g.append(svg('path',{d,fill:'none',stroke:'transparent','stroke-width':22,'vector-effect':'non-scaling-stroke','data-trim-line':'','pointer-events':'stroke'}));
        g.append(svg('path',{d,fill:'none',stroke:'#eb5b8d','stroke-width':2,'vector-effect':'non-scaling-stroke','pointer-events':'none'}));
      }
      points.forEach((point,i)=>g.append(svg('circle',{cx:point[0],cy:point[1],r:8/scale,fill:'#fff',stroke:'#d64578','stroke-width':1/scale,'data-trim-anchor':i})));
    }
    if(edgePaths){
      const points=displayedFigurePoints(p,e),matrix=new DOMMatrix().multiply(stage.getScreenCTM()).multiply(figureLayout(get())).multiply(figurePose(p,e)),scale=Math.max(.1,Math.hypot(matrix.a,matrix.b));
      const precise=matchMedia('(pointer:fine)').matches;
      for(let i=0;i<points.length;i++){
        const d=edgePaths[i];
        g.append(svg('path',{d,fill:'none',stroke:'transparent','stroke-width':precise?6:22,'vector-effect':'non-scaling-stroke','pointer-events':'stroke','data-edge':i,tabindex:i===pointIndex?0:-1,role:'button','aria-label':'第 '+(i+1)+' 条边'}));
        if(i===pointIndex && edgeOwner===p.id)g.append(svg('path',{d,fill:'none',stroke:'#eb5b8d','stroke-width':3,'vector-effect':'non-scaling-stroke','pointer-events':'none','data-selected-edge':i}));
      }
      for(let i=0;i<points.length;i++){
        const a=points[i],b=points[(i+1)%points.length];
        const node=svg('circle',{cx:a[0],cy:a[1],r:(precise?3.5:7)/scale,fill:i===pointIndex && !edgeOwner?'#d64578':'#fff',stroke:'#d64578','stroke-width':1/scale,'data-node':i});g.append(node);
        if(i!==pointIndex)continue;
        const mid=figureEdgeCenter(p,e,i),length=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
        const x=mid[0]+(b[1]-a[1])/length*18/scale,y=mid[1]-(b[0]-a[0])/length*18/scale,plus=svg('g',{'data-insert':i});
        plus.append(svg('circle',{cx:x,cy:y,r:7/scale,fill:'#fff',stroke:'#e4adc2','stroke-width':1/scale}),svg('path',{d:`M${x-3/scale},${y}H${x+3/scale}M${x},${y-3/scale}V${y+3/scale}`,stroke:'#d64578','stroke-width':1/scale,'pointer-events':'none'}));g.append(plus);
      }
    }
    if(!editing){
      const path=stage.querySelector('[data-figure-part="'+p.id+'"] > path');
      if(!path)return;
      const bounds=path.getBBox();
      if(!bounds.width || !bounds.height)return;
      const matrix=figureLayout(get()).multiply(figurePose(p,e));
      const toScreen=DOMMatrix.fromMatrix(stage.getScreenCTM()).multiply(matrix);
      // A small bow can fit entirely under a resize grip. Pad only the
      // controls in screen space, keeping the real part and its pivot intact.
      const sx=Math.max(.0001,Math.hypot(toScreen.a,toScreen.b)),sy=Math.max(.0001,Math.hypot(toScreen.c,toScreen.d));
      const minimum=matchMedia('(pointer:coarse)').matches?56:40;
      const cx=bounds.x+bounds.width/2,cy=bounds.y+bounds.height/2;
      const w=Math.max(bounds.width,minimum/sx),h=Math.max(bounds.height,minimum/sy);
      g.append(svg('rect',{x:cx-w/2,y:cy-h/2,width:w,height:h,fill:'none',stroke:'#d64578','stroke-dasharray':'4 3','vector-effect':'non-scaling-stroke','pointer-events':'none'}));
      // A bow may also have a gap at its centre. Custom garments already
      // have a rectangular, transparent hit path.
      if(!p.customArt && (w>bounds.width || h>bounds.height || !path.isPointInFill(new DOMPoint(cx,cy)))){
        const radius=(minimum-24)/2;
        g.append(svg('rect',{'data-figure-move':'',x:cx-radius/sx,y:cy-radius/sy,width:2*radius/sx,height:2*radius/sy,fill:'transparent',cursor:'move'}));
      }
      const rotation=visibleRotation(new DOMPoint(cx,cy-h/2-24/sy).matrixTransform(toScreen));
      const grip=rotation.matrixTransform(toScreen.inverse());
      placeFlip(rotation,Boolean(e.flipX),()=>{change({flipX:!e.flipX});show();render();},Boolean(p.garment || p.trim));
      for(const [action,x,y,label] of [['width',cx+w/2,cy,'↔'],['height',cx,cy+h/2,'↕'],['rotate',grip.x,grip.y,'↻']]){
        const handle=svg('g',{'data-figure-action':action,transform:`translate(${x} ${y}) scale(${1/sx} ${1/sy})`});
        handle.append(svg('circle',{r:11,fill:'#fff8fb',stroke:'#d64578'}));
        const text=svg('text',{y:4,'text-anchor':'middle','font-size':14,fill:'#d64578','pointer-events':'none'});text.textContent=label;handle.append(text);g.append(handle);
      }
    }
    stage.append(g);
    placeEditRail(editing,!!p.trim);
    const highlighted=g.querySelector('[data-selected-edge]');
    if(highlighted && !drag)placeEdgeAction(highlighted);
  }
  stage.addEventListener('keydown',e=>{
    if(!e.target.hasAttribute('data-edge'))return;
    const steps={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1};
    if(!Object.hasOwn(steps,e.key) && !['Enter',' '].includes(e.key))return;
    e.preventDefault();
    const count=figurePoints(part(),edit()).length;
    pointIndex=(+e.target.dataset.edge+(steps[e.key] || 0)+count)%count;
    edgeOwner=part().id;show();render();
    if(steps[e.key])stage.querySelector('[data-edge="'+pointIndex+'"]').focus({preventScroll:true});
    else edgeAction.click();
  });
  stage.addEventListener('pointerdown',e=>{
    if(!active() || !get() || !e.isPrimary || e.button!==0 || !canDrag())return;
    const insert=e.target.closest('[data-insert]');
    if(insert){insertPoint(+insert.dataset.insert);e.preventDefault();return;}
    const anchor=e.target.closest('[data-trim-anchor]'),trimLine=e.target.closest('[data-trim-line]');
    const node=e.target.closest('[data-node]'),edge=e.target.closest('[data-edge]'),handle=e.target.closest('[data-figure-action]'),hit=e.target.closest('[data-figure-part]');
    if(!node && !edge && !hit && !handle && !anchor && !trimLine && !e.target.closest('[data-figure-move]'))return;
    const hitId=mode()==='clothes' && hit?.dataset.legwear || hit?.dataset.figurePart;
    // Drag the chosen layer through an overlapping one. A tap without a
    // drag can still select the foreground item.
    const underPointer=hitId && hitId!==selected && currentGroup()!=='looks' &&
      stage.querySelector('[data-figure-tools]') && document.elementsFromPoint(e.clientX,e.clientY)
        .some(el=>stage.contains(el) && el.closest('[data-figure-part]')?.dataset.figurePart===selected);
    if(hitId && !underPointer && (hitId!==selected || currentGroup()==='looks'))select(hitId);
    if(part()?.glassLeg)return;
    if(edge){edgeOwner=part().id;pointIndex=+edge.dataset.edge;show();}
    else{clearEdge();if(node){pointIndex=+node.dataset.node;show();}}
    const action=handle?.dataset.figureAction;
    if(!part())return;
    const local=node || edge || anchor || action==='width' || action==='height';
    const inv=figureLayout(get()).multiply(local?figurePose(part(),edit()):new DOMMatrix(action?undefined:part().fit)).inverse().multiply(stage.getScreenCTM().inverse());
    const bounds=part().bounds;
    const pivot=new DOMPoint((bounds[0]+bounds[2])/2,part().key==='head'?bounds[3]:bounds[1]).matrixTransform(figurePose(part(),edit()));
    drag={id:e.pointerId,action,pivot,bounds,start:new DOMPoint(e.clientX,e.clientY).matrixTransform(inv),inv,edit:{...edit()},points:figurePoints(part(),edit()).map(p=>[...p]),bends:figureBends(part(),edit()),node:node?pointIndex:null,edge:edge?pointIndex:null,recorded:false};
    if(underPointer)drag.tapTarget=hitId;
    if(edge)drag.surfaceNormal=figureSurfaceDrag(part(),edit(),pointIndex,drag.start);
    if(!local && !action){
      const selectedPart=part(),linked=get().symmetry!==false && peer();
      const excluded=new Set([selectedPart.id,linked?.id]);
      const nodes=[...stage.querySelectorAll('[data-figure-part]')];
      const current=nodes.find(n=>n.dataset.figurePart===selectedPart.id);
      const others=nodes.filter(n=>!excluded.has(n.dataset.figurePart) && !excluded.has(n.dataset.trimHost));
      const outline=n=>n?.querySelector(':scope > path');
      const head=data.bodies[get().body==='original'?'01':get().body].find(p=>p.key==='head');
      const axis=new DOMPoint((head.bounds[0]+head.bounds[2])/2,0).matrixTransform(figureLayout(get())).matrixTransform(stage.getScreenCTM()).x;
      drag.alignment=guides.begin([outline(current)],others.map(outline),axis,inv);
    }
    if(anchor){drag.trimAnchor=+anchor.dataset.trimAnchor;drag.trimPoints=trimAnchors(part(),edit()).map(p=>[...p]);}
    stage.setPointerCapture(e.pointerId);e.preventDefault();render();
  });
  stage.addEventListener('pointermove',e=>{
    if(drag?.id!==e.pointerId)return;
    if(!canDrag()){drag=null;return;}
    const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(drag.inv),dx=p.x-drag.start.x,dy=p.y-drag.start.y;
    if(!drag.recorded && Math.hypot(dx,dy)<2)return;
    if(drag.trimAnchor!==undefined){
      const trimPoints=drag.trimPoints.map(p=>[...p]),point=trimPoints[drag.trimAnchor];point[0]=Math.max(-1000,Math.min(1000,point[0]+dx));point[1]=Math.max(-1000,Math.min(1000,point[1]+dy));
      const linked=part().trim?.kind==='hem-fold-1' && get().symmetry!==false;
      if(linked){
        const axis=(drag.trimPoints[0][0]+drag.trimPoints[1][0])/2;
        point[0]=drag.trimAnchor===0?Math.min(axis-1,point[0]):Math.max(axis+1,point[0]);
        trimPoints[1-drag.trimAnchor]=[2*axis-point[0],point[1]];
      }
      const control=drag.edit.trimControl;
      change({trimPoints,...(control?{trimControl:linked?[(trimPoints[0][0]+trimPoints[1][0])/2,control[1]+dy]:[control[0]+dx/2,control[1]+dy/2]}:{})},!drag.recorded);
    }else if(drag.surfaceNormal){
      const [nx,ny]=drag.surfaceNormal;
      const start=drag.edit.edgeProfiles[drag.edge].gap || 0;
      const gap=clampSurfaceGap(Math.round(start+nx*dx+ny*dy));
      if(gap===(edit().edgeProfiles[drag.edge].gap || 0))return;
      adjust('surfaceGap',gap,!drag.recorded);
    }else if(drag.edge!==null){
      const moved=[drag.edge,(drag.edge+1)%drag.points.length],points=drag.points.map(p=>[...p]);
      const boundedX=Math.max(...moved.map(i=>-1000-points[i][0]),Math.min(dx,...moved.map(i=>1000-points[i][0])));
      const boundedY=Math.max(...moved.map(i=>-1000-points[i][1]),Math.min(dy,...moved.map(i=>1000-points[i][1])));
      for(const i of moved){points[i][0]+=boundedX;points[i][1]+=boundedY;}
      change({points,bends:drag.bends,flare:0,edge:drag.edge},!drag.recorded,moved);
    }else if(drag.action==='width' || drag.action==='height'){
      const axis=drag.action==='width'?0:1,span=drag.bounds[axis+2]-drag.bounds[axis];
      const value=(drag.edit[drag.action] ?? 100)*(1+(axis===0?2*dx:dy)/span);
      change({[drag.action]:Math.max(20,Math.min(240,Math.round(value)))},!drag.recorded);
    }else if(drag.action==='rotate'){
      const angle=(Math.atan2(p.y-drag.pivot.y,p.x-drag.pivot.x)-Math.atan2(drag.start.y-drag.pivot.y,drag.start.x-drag.pivot.x))*180/Math.PI;
      change({angle:Math.max(-180,Math.min(180,Math.round((drag.edit.angle || 0)+angle)))},!drag.recorded);
    }else if(drag.node!==null){const points=drag.points.map(p=>[...p]);points[drag.node]=[points[drag.node][0]+dx,points[drag.node][1]+dy].map(v=>Math.max(-1000,Math.min(1000,v)));change({points,bends:drag.bends,flare:0,edge:drag.node},!drag.recorded);}
    else{
      const move=drag.alignment?.adjust(dx,dy,e.altKey) || {dx,dy};
      const startX=drag.edit.x || 0,startY=drag.edit.y || 0;
      const x=Math.max(-300,Math.min(300,startX+move.dx)),y=Math.max(-300,Math.min(300,startY+move.dy));
      drag.alignment?.draw(x-startX,y-startY);
      change({x,y},!drag.recorded);
    }
    drag.recorded=true;paint();
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,e=>{
    if(drag?.id!==e.pointerId)return;
    const {recorded:moved,tapTarget}=drag;
    guides.clear();drag=null;
    if(moved && e.pointerType==='touch')onTouchDrag();
    if(name==='pointerup' && !moved && tapTarget){select(tapTarget);return;}
    show();if(edgeOwner || moved)paint();
  });
  const cancel=()=>{guides.clear();cancelAnimationFrame(frame);frame=0;drag=null;};
  function deleteLayer(){
    const p=part(),state=get();
    if(p?.trim){set(removeTrim(state,p.trim.id));select(p.trim.host,false);return;}
    if(!p?.garment)return;
    const other=parts().find(layer=>layer.garment===p.garment && layer.id!==p.id);
    if(other){
      set({...state,edits:{...state.edits,[p.id]:{...state.edits[p.id],removed:true}}});
      select(other.id,false);return;
    }
    const clothes={...state.clothes},slot=garmentTemplate(data,p.garment).slot;
    const remaining=wornStyles(clothes[slot]).filter(id=>id!==p.garment);
    if(remaining.length)clothes[slot]=remaining.length===1?remaining[0]:remaining;
    else delete clothes[slot];
    set(withWornClothes({...state,combinations:outfitCombinations(data,state)},clothes));select('',false);
  }
  function addArtwork(meta,texture,id){
    const state=get(),slot=meta.group==='outer'?'coat':meta.group,group=meta.group==='sleeve'?'coat':meta.group;
    const existing=wornStyles(state.clothes[slot]),active=part()?.garment;
    const replace=existing.includes(active) && groupFor(active)===group?active:existing.findLast(key=>groupFor(key)===group);
    // The coat slot contains both shirts and outerwear. Replacing a shirt
    // must keep its place beneath any jacket already layered over it.
    const worn=[...existing];
    if(!layering && replace)worn[worn.indexOf(replace)]=id;
    else{
      const jacket=!layering && slot==='coat' && group==='coat'?worn.findIndex(key=>groupFor(key)==='outer'):-1;
      worn.splice(jacket<0?worn.length:jacket,0,id);
    }
    const clothes={...state.clothes,[slot]:worn.length===1?id:worn};
    const next=withWornClothes({...state,edits:{...state.edits,[id+':whole']:{garmentArt:meta,texture}}},clothes);
    set(next);browseGroup=group;wardrobeSlot=slot;wardrobeView='items';
    editing=editingModes.clothes=false;
    select(id+':whole');worePart();
  }
  function addArtworkSet(entries){
    const {figure,outfit}=stageArtworkSet(get(),entries);
    lookFilter='all';wardrobeView=preferredView='items';editing=editingModes.clothes=false;shelf.scrollTop=0;
    applyLook(outfit,figure);
  }
  function selectWhole(){
    paintWhole=true;
    select(outfitColors.main.id,false,true);
    if(bodyTab()==='adjust')openColor();
  }
  function selectPiece(id,visible,inLooks){
    if(inLooks)paintWhole=false;
    select(id,visible,inLooks);
  }
  function paintPieces(){
    if(mode()!=='clothes')return [];
    const activeGroup=currentGroup(),inLooks=activeGroup==='looks',linked=get().symmetry!==false,activePart=part();
    if(activePart?.glassLeg && !inLooks)return [];
    const scope=parts().filter(p=>!p.trim && (inLooks || partGroup(p)===activeGroup));
    const seen=new Set(),entries=[];
    if(outfitColors)entries.push({id:'outfit',label:'整套',current:paintWhole,pick:selectWhole});
    for(const p of scope){
      if(linked && p.key==='right' && scope.some(o=>o.garment===p.garment && o.key==='left'))continue;
      const key=linked && p.key==='left'?p.garment:p.id;
      if(seen.has(key))continue;
      seen.add(key);
      const label=linked && p.key==='left'?garmentName(data,p.garment):(p.name || garmentName(data,p.garment));
      const current=activePart?.id===p.id || (linked && p.key==='left' && activePart?.garment===p.garment);
      entries.push({id:p.id,label,current:current && !(outfitColors && paintWhole),pick:()=>selectPiece(p.id,false,inLooks)});
    }
    return entries.length>1?entries:[];
  }
  function openWardrobe(legs=false){
    wardrobeView=preferredView;
    if(legs && get().body!=='original' && !get().specialBody){
      browseGroup=wardrobeSlot='legwear';
    }else if(!wearsAnything() || browseGroup==='legwear' || hiddenSlot(browseGroup)){
      browseGroup='';wardrobeSlot='coat';
    }
  }
  // Only the active editor shares its current fit with the scene. The
  // original body's attachment points also depend on separate skin edits.
  const fittedParts=state=>active() && state===get() && state.body!=='original'?fitted().all:null;
  return {fittedParts,hasClothes:()=>parts().length>0,hasSelection:()=>Boolean(part()),stopPreviews:thumbnails.reset,addArtwork,addArtworkSet,artGroup:()=>currentGroup()==='legwear'?'sock':currentGroup()==='looks'?'coat':currentGroup(),deleteLayer,openWardrobe,bodyPicker,setBodyPicker:value=>{bodySection=value;},isLegwear:()=>currentGroup()==='legwear',paintPieces,show,decorate,cancel,clearEdge,dragging:()=>Boolean(drag),selected:()=>part()?.id || selections[mode()]};
}
