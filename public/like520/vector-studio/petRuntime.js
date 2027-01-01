import {arcIris,newProject,readSavedProject,isLegacyLook,svg,pose} from './geometry.js';
import {loadRevisions,resolveStyle} from './legacyStyle.js';
import {shareFigureImages} from './partImages.js';
import {artworkLayers} from './customArtwork.js';
import {defaultStudioHair} from './hairPresets.js';
import {loadPetAssets,loadStudioAssets} from './vectorAssets.js';
import {createPetScene,excludeFromOutline} from './petScene.js';
import {browColor,closeStickerEye,throughEyeStyle} from './eyes.js';
import {wearGarments,wearClosetRecord,validateClosetRecord,wardrobeThumbnail,saveClosetOutfit,
  loadClosetIndex,readClosetEntry,filterClosetRows,updateClosetCategories} from './personalCloset.js';
import {newStudioProject,readFigure,figureParts,figureLayout,garmentTemplate,headPose,outfitFitsBody,wornStyles,newStudioFigure,switchProjectBody,paintedBounds} from './figure.js';
import {wearFeedback} from './wearFeedback.js';
import {awaitHairTextures} from './hairTexture.js';

let pendingWardrobe, sequence=0;
// Preview cards already retain this shelf. Reuse it for named and random
// outfits only while the caller holds the original, unfiltered list.
const previewShelves=new WeakMap();
const loadPlayer=()=>import('./motions/player.js?dock=1');

const HAIR_PRESETS = [
  {hair:'#755456', iris:'#526878', front:'fronthair_01', back:'back1_01'},
  {hair:'#4f3d4c', iris:'#8b6387', front:'fronthair_02', back:'back1_02'},
  {hair:'#c9956b', iris:'#5d8374', front:'fronthair_03', back:'back1_03'},
  {hair:'#5a6b82', iris:'#5b79a6', front:'fronthair_04', back:'back1_01'},
  {hair:'#d99aa5', iris:'#a35d77', front:'fronthair_02', back:'back1_04'},
];

function hashSeed(text=''){
  let h=0;
  for(let i=0;i<text.length;i++)h=((h<<5)-h+text.charCodeAt(i))|0;
  return Math.abs(h);
}

// Hold the whole wardrobe only while the picker is being prepared. Idle
// actors keep just their own parts, even after the drawer has been closed.
function wardrobe(){
  if(!pendingWardrobe) pendingWardrobe=Promise.all([loadStudioAssets(),import('./wardrobeLooks.js')])
  .then(([[catalog,,figures,sailor,hair,looks],{expandLook,lookTag,lookTags}])=>{
    for(const [id,item] of Object.entries(hair))catalog[id]=item.shapes;
    const styles=new Map(lookTags);
    const complete=[sailor,...looks.filter(item=>!item.shelf).map(look=>expandLook(figures,look)),...figures.outfits];
    const onePiece=new Set(figures.clothes.filter(g=>g.wholeLook).map(g=>g.id));
    onePiece.add('cloth-160');
    const outfits=complete.filter(item=>{
      const clothes=item.figure?.clothes || item.clothes;
      // Original-body outfits often have a single piece for both halves.
      const dress=wornStyles(clothes?.coat).some(id=>onePiece.has(id));
      return !item.shelf && !item.source && clothes?.coat && (clothes.bottom || dress);
    });
    const styleByName=new Map(outfits.map(item=>[item.name,styles.get(lookTag(item)) || '精选']));
    return {catalog,figures,outfits,styleByName};
  }).finally(()=>{pendingWardrobe=null});
  return pendingWardrobe;
}

function compatibleLooks({figures,outfits},body){
  return outfits.filter(item=>outfitFitsBody(figures,(item.figure || item).clothes,body));
}
function quickBody(base,options){
  const id=options?.body || base?.figure?.body;
  return id==='02' || id==='original'?id:'01';
}
export async function listQuickVectorLooks(withPreviews=false,body='01'){
  const shelf=await wardrobe();
  const {styleByName}=shelf;
  const seen=new Set();
  const list=[];
  for(const item of compatibleLooks(shelf,body)){
    if(!item?.name || seen.has(item.name))continue;
    seen.add(item.name);
    list.push({
      name:item.name,
      style:item.style || styleByName.get(item.name) || '精选',
      ...(item.collection && {collection:item.collection}),
      ...(withPreviews && {preview:(base,opts)=>exportPetThumbnail(dressProject(shelf,item,base,{body,...opts}))}),
      body,
    });
  }
  if(withPreviews)previewShelves.set(list,shelf);
  return list;
}

export {createSullyProject} from './sullyLook.js';

// The shortcut only opens the signed-in space. Keep saved work on its original
// artwork version and load garment slices (including textures) only on demand.
export function petCloset(space,raw){
  const base=raw && {...raw,figure:readFigure({body:'original',...raw.figure},{saved:true})};
  if(base && !base.figure)throw Error('无法读取当前素体');
  const body=base?.figure.body || '01';
  async function resolve(row){
    const record=await readClosetEntry(row,space);
    const raw={figure:record.figure};
    const [assets,tools]=await Promise.all([loadPetAssets(raw),loadRevisions(raw)]);
    const {figures}=resolveStyle(assets,raw,tools);
    return {figures,item:validateClosetRecord(record,figures)};
  }
  return {
    body,
    list:()=>loadClosetIndex(space),
    filter:filterClosetRows,
    organize:change=>updateClosetCategories(change,space),
    save:(name,category)=>{
      if(!base)throw Error('先换上一套穿搭再收藏吧');
      return saveClosetOutfit(base.figure,name,space,category);
    },
    async preview(row){
      const {figures,item}=await resolve(row);
      const fits=outfitFitsBody(figures,item.figure.clothes,body,item.figure);
      const target=fits?body:body==='original'?'01':'original';
      return {src:wardrobeThumbnail(figures,item.figure,target).src,fits};
    },
    async tryOn(row){
      const {figures,item}=await resolve(row);
      const project=base || newStudioProject(figures,body);
      const {figure}=wearClosetRecord(figures,project.figure,item);
      return {...project,figure};
    },
  };
}

export async function seedQuickVectorProject(lookName, baseProject=null, options={},previewList){
  const shelf=previewShelves.get(previewList) || await wardrobe();
  const looks=compatibleLooks(shelf,quickBody(baseProject,options));
  const item=lookName?looks.find(v=>v.name===lookName):looks[Math.floor(Math.random()*looks.length)];
  if(!item)throw Error('当前素体没有该穿搭');
  return dressProject(shelf,item,baseProject,options);
}

function dressProject({catalog,figures},item,baseProject,options={}){
  const outfit=item.figure || {clothes:item.clothes};
  const clothes=outfit.clothes || {};
  const source=baseProject && typeof baseProject==='object'?readSavedProject(baseProject,catalog):null;
  const targetBody=quickBody(source,options);
  if(!outfitFitsBody(figures,clothes,targetBody))throw Error('穿搭不适用于当前素体');
  const current=source && switchProjectBody(figures,source,targetBody);
  const preserveFace=current && options?.resetFace!==true;
  const project=preserveFace?current:newProject();
  // Resetting the face and hairstyle does not reset the wardrobe or body.
  const figure=current?.figure || newStudioFigure(figures,targetBody);
  project.figure=wearGarments(figure,{edits:{},trims:[],...outfit},'outfit').figure;
  if(preserveFace)return project;
  if(current?.bodySlots)project.bodySlots=current.bodySlots;
  if(current?.legacyStyle)project.legacyStyle=current.legacyStyle;
  // The original body stores its tone, position and uploaded skin outside figure.
  if(current){
    project.eyesOverHair=current.eyesOverHair!==false;
    project.rearHairLight=current.rearHairLight!==false;
    project.hairBase=current.hairBase!==false;
    if(current.hideFace===true)project.hideFace=true;
    if(current.hiddenFeatures)project.hiddenFeatures={...current.hiddenFeatures};
    project.selected.skin=current.selected.skin;
    for(const [key,edit] of Object.entries(current.edits))if(key.startsWith('skin_'))project.edits[key]=edit;
    if(current.artwork?.skin)project.artwork={skin:current.artwork.skin};
  }
  for(const group of ['skin','clothes']){
    if(current?.groupOutlines[group])project.groupOutlines[group]=true;
    if(current?.outlineStyles[group])project.outlineStyles[group]=current.outlineStyles[group];
  }
  const preset=options?.seed
    ? HAIR_PRESETS[hashSeed(String(options.seed))%HAIR_PRESETS.length]
    : HAIR_PRESETS[0];
  // The app supplies a character seed even for the first outfit. Keep its
  // palette while matching the editor's starting hairstyle on both bodies.
  if(targetBody!=='original' && (!current || !options?.seed)){
    Object.assign(project.selected,defaultStudioHair);
  }else{
    if(preset.front && catalog[preset.front])project.selected.fronthair=preset.front;
    const crown=targetBody==='original'?preset.back:preset.back.replace('back1_0','back1_cap');
    if(catalog[crown])project.selected.back1=crown;
  }
  const eyes=project.edits[project.selected.eyes]={};
  for(const side of ['left','right']){
    eyes[side+'-iris']={color:preset.iris,irisArt:arcIris};
  }
  project.hairColor=preset.hair;
  return project;
}

export function isolatePetIds(root){
  const prefix='deskpet-'+(++sequence)+'-',ids=new Map();
  for(const node of root.querySelectorAll('[id]')){ids.set(node.id,prefix+node.id);node.id=prefix+node.id;}
  for(const node of root.querySelectorAll('*'))for(const attr of [...node.attributes]){
    let value=attr.value;
    if(value.includes('url(#'))value=value.replace(/url\(#([^)]+)\)/g,(match,id)=>ids.has(id)?'url(#'+ids.get(id)+')':match);
    if(attr.localName==='href' && value.startsWith('#') && ids.has(value.slice(1)))value='#'+ids.get(value.slice(1));
    if(attr.value!==value)node.setAttributeNS(attr.namespaceURI,attr.name,value);
  }
}

async function render(raw){
  const [assets,tools]=await Promise.all([loadPetAssets(raw),loadRevisions(raw)]);
  const {catalog,figures,drawEyeLayer}=resolveStyle(assets,raw,tools);
  const project=readSavedProject(raw,catalog,false);
  const figureData={...figures,currentFigure:()=>project.figure,mainHairColor:()=>project.hairColor};
  const skin=project.selected.skin, skinShapes=catalog[skin] || [];
  const skinPose=shape=>pose('skin',shape,project.edits[skin]?.[shape.key] || {});
  figureData.originalSurfaceTargets=()=>skinShapes.map(shape=>({key:shape.key,path:shape.path,pose:figureLayout({body:'original'}).inverse().multiply(skinPose(shape))}));
  figureData.originalHeadFit=()=>{
    const shape=skinShapes.find(s=>s.key==='head');
    const m=figureLayout({body:'original'}).inverse().multiply(shape?skinPose(shape):new DOMMatrix()).translate(76,88).scale(324/209.95,241/159.9).translate(-128.5,-29.95);
    return [m.a,m.b,m.c,m.d,m.e,m.f];
  };
  const root=svg('svg',{viewBox:'0 0 472 472',width:'100%',height:'100%','aria-hidden':'true'}),body=svg('g',{'data-preview-character':''});
  const sceneApi=createPetScene({project,catalog,figureData,drawEyeLayer});
  body.append(sceneApi.scene());
  root.append(body);
  await awaitHairTextures(root);
  for(const image of root.querySelectorAll('image')){
    const href=image.getAttribute('href');
    if(href && !href.startsWith('data:') && !href.startsWith('#'))image.setAttribute('href',new URL(href,import.meta.url).href);
  }
  return {root,body,project,sceneApi,figures,figureData};
}

function motionModel(context){
  const {project,body,root,figureData}=context;
  if(!['01','02'].includes(project.figure?.body) || !body.querySelector('[data-figure-part$=":torso"]'))return null;
  shareFigureImages(root);
  return {...context,template:root.cloneNode(true),parts:new Map(figureParts(figureData,project.figure).map(part=>[part.id,part]))};
}
export async function listPetActions(){return (await loadPlayer()).catalogue;}
export async function mountPetEnsemble(host,projects,id,onEnd){
  const models=await Promise.all(projects.map(async raw=>motionModel(await render(raw))));
  if(models.some(m=>!m))throw Error('同台互动需要分片 01 或 02 素体');
  return (await loadPlayer()).groupPlayer(host,models,id,onEnd);
}

export async function mountVectorPet(container,raw){
  const context=await render(raw);
  const {root,body,project}=context;
  const model=motionModel(context);
  // 01/02 paint a clone of the untouched template. Only attach and measure
  // the original scene if a legacy effect or a failed player actually needs it.
  let feedback;
  function mountLegacy(){
    if(feedback)return feedback;
    // singlePlayer attaches the fallback before calling play. The original
    // body and a failed module import arrive here without that step.
    if(root.parentNode!==container)container.replaceChildren(root);
    const next=wearFeedback(body);
    try{
      next.mount(true,project.figure);
      for(const layer of root.querySelectorAll('[id^="studio-"]'))layer.dataset.petHair=layer.id;
      isolatePetIds(root);
    }catch(error){next.dispose();throw error;}
    feedback=next;
    return feedback;
  }
  const legacy={
    root,stop(){feedback?.stop();},
    play(name,dir,onFinish){
      const current=mountLegacy();
      if(name==='idle')current.rest();
      // Without an animation there is no finish event to restore the live rig.
      else if(model && onFinish && (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches))onFinish();
      else current.play(name==='touch'?'press':name,dir,onFinish);
    },
    setTalking(value){root.classList.toggle('pet-speaking',value);},
    dispose(){feedback?.dispose();root.remove();},
  };
  if(model){
    try{return (await loadPlayer()).singlePlayer(container,model,legacy);}
    catch{/* Keep the original artwork interactive when the player cannot load. */}
  }
  mountLegacy();
  return legacy;
}

export async function exportPetPortrait(project){
  const [{root},{portraitPng}]=await Promise.all([render(project),import('./portrait.js')]);
  return portraitPng(root);
}

export async function exportPetThumbnail(project,{optional=false}={}){
  // A bad project or missing artwork must still block replacement. Only
  // rasterization of a successfully rendered scene is optional when saving.
  const {root}=await render(project);
  try{return await thumbnailPng(root);}
  catch(error){if(!optional)throw error;return '';}
}

async function thumbnailPng(root){
  const {preparePortrait}=await import('./portrait.js');
  await preparePortrait(root);
  const canvas=await portraitCanvas(root,192);
  const png=canvas.toDataURL('image/png');
  if(!png.startsWith('data:image/png;base64,'))throw Error('无法生成造型预览图');
  return png;
}

async function portraitCanvas(root,size){
  root.setAttribute('width',size);root.setAttribute('height',size);
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'}));
  try{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
    canvas.getContext('2d').drawImage(image,0,0,size,size);
    return canvas;
  }finally{URL.revokeObjectURL(url);}
}

// Match the stage's 472-unit artboard, with bleed for hair and sleeves.
// Docked poses move the camera to the rail without changing magnification.
export async function renderPetPoses(raw,{size=256,units=544,bottomCut=244,dense=false,encodeFrame,onLook}={}){
  const [context,{preparePortrait}]=await Promise.all([render(raw),import('./portrait.js')]);
  await preparePortrait(context.root);
  const model=motionModel(context);
  if(!model){
    const origin=(472-units)/2;
    context.root.setAttribute('viewBox',[origin,origin,units,units].join(' '));
    return {idle:await portraitCanvas(context.root,size)};
  }
  // render() rebuilt this look through readSavedProject(..., false). Never
  // hand the service the input document, alternate bodies or a character.
  const sendLook=overlayFrame=>{
    // Export what the scene paints, including every visible layer in a slot.
    // The isolated player reads this through readArtwork, which requires a
    // valid group id and label. One anonymous group per shelf is sufficient.
    const {artwork,figure,...look}=context.project;
    const selected={};
    for(const [slot,shelf] of Object.entries(artwork || {})){
      const layers=artworkLayers(shelf);
      if(!layers.length)continue;
      const grouped=layers.length>1;
      const group=grouped?{setId:'00000000-0000-4000-8000-000000000000',setName:'_'}:{};
      selected[slot]={
        items:layers.map(({png,bounds,mount})=>({png,bounds,mount,...group})),
        selected:layers.indexOf(shelf.items[shelf.selected]),
        ...(grouped?{layered:true}:{}),
      };
    }
    const worn=new Set(Object.values(figure.clothes).flatMap(wornStyles));
    const edits=Object.fromEntries(Object.entries(figure.edits).filter(([key])=>
      !key.startsWith('cloth-') || worn.has(key.split(':')[0])));
    onLook(JSON.stringify({...look,overlayFrame,artwork:selected,figure:{...figure,edits}},
      (key,value)=>{
        if(key==='garmentArt' && value){
          const {group,body,bounds,mount}=value;
          return {group,body,bounds,mount};
        }
        return key==='name'?undefined:value;
      }));
  };
  const [{mountPuppet},{poses,touch,resolve,tuckAtRail}]=await Promise.all([
    import('./motions/rig.js'),import('./motions/poses.js')
  ]);
  const host=document.createElement('div');
  host.style.cssText='position:fixed;top:0;left:0;width:472px;height:472px;visibility:hidden;pointer-events:none';
  document.body.append(host);
  try{
    const shadow=host.attachShadow({mode:'closed'});
    const rig=mountPuppet(shadow,model,false);
    const still={plant:true,eyes:'open',mouth:model.project.mouthStyle,restMouth:true};
    // Only a silhouette above the usual bleed needs a taller board. Use
    // one camera for all poses and the live WebView, including its 48-unit jump.
    let top=(472-units)/2,overlayFrame;
    if(context.root.viewBox.baseVal.y<top){
      rig.apply({...still,shadow:false});
      const box=paintedBounds(rig.root);
      if(box && box.top<top){
        top=Math.floor(box.top-48-8);
        units=Math.max(units,Math.ceil(box.bottom+12-top));
        overlayFrame={top,units};
      }
    }
    if(onLook)sendLook(overlayFrame);
    const origin=(472-units)/2,view=[origin,top,units,units].join(' ');
    rig.root.setAttribute('viewBox',view);
    const sample=(id,t)=>poses.find(p=>p.id===id).at(t,rig.L);
    const lift=t=>{
      const frame=sample('lift',t);
      delete frame.root; // The Android view owns the drag swing.
      return frame;
    };
    const step=t=>{
      const frame=sample('walkStride',t);
      // Java advances the window. Keep each foot relative to the hip so
      // swapping the leading leg never jumps the whole figure sideways.
      for(const foot of Object.values(frame.footsteps))foot[0]-=frame.root.x;
      frame.root.x=0;
      return frame;
    };
    const jump=sample('jump',.46);
    delete jump.root; // The view animates the arc outside the PNG.
    const frames={};
    // portraitCanvas snapshots the SVG synchronously before image.decode().
    // Reuse the rig and overlap at most two decodes even with large textures.
    const capture=async(entries,draw)=>{
      for(let i=0;i<entries.length;i+=2){
        await Promise.all(entries.slice(i,i+2).map(async ([name,pose])=>{
          const canvas=await portraitCanvas(draw(name,pose),size);
          if(!encodeFrame){frames[name]=canvas;return;}
          // Encode in the same bounded pair, then release the backing pixels.
          try{frames[name]=await encodeFrame(canvas);}
          finally{canvas.width=canvas.height=0;}
        }));
      }
    };
    // Keep the original and Alt names at opposite points in each cycle
    // for older shells. Intermediate poses come from the same joints as
    // the live player, with no blending between whole-body bitmaps.
    const cycles={};
    function cycle(name,stride,at){
      if(!dense)stride=1;
      for(let i=0;i<8*stride;i++){
        const index=i/stride;
        const suffix=i%stride?'_'+i:index===0?'':index===4?'Alt':String(index);
        cycles[name+suffix]=at(index);
      }
    }
    cycle('lift',3,i=>lift(.12+1.4*i/8));
    cycle('pat',3,i=>sample('pat',.46+1.38*i/8));
    // The raised hand holds between .92s and .98s. Sample that hold only once.
    cycle('wave',2,i=>sample('wave',i<=4?1.24-.065*i:.92-.06*(i-4)));
    cycle('walk',2,i=>{
      // Use the two complete strides between the startup and the halt.
      // Phase zero starts at the top of the right foot's arc.
      const phase=((i+6)%8)/4;
      return step(2.9*(phase<1 ? .18+.17*phase : .35+.19*(phase-1)));
    });
    await capture(Object.entries({
      idle:still,blink:{...still,eyes:'soft'},
      touchIn:touch.at(.10,rig.L),happy:touch.at(.37,rig.L),touchOut:touch.at(.68,rig.L),
      ...cycles,
      land:sample('land',.30),landUp:sample('land',.52),
      think:sample('think',.65),stretch:sample('stretch',1.90),jump,
      point:sample('point',.20),dizzy:still,
    }),(name,pose)=>{
      const frame=resolve(pose,rig);
      if(frame.root)frame.root.sy=1;
      if(name==='touchIn' && frame.restMouth)frame.mouth=model.project.mouthStyle;
      rig.apply({...frame,shadow:false});
      if(name==='dizzy'){
        for(const eye of rig.root.querySelectorAll('[data-eye]'))closeStickerEye(eye,'dizzy');
      }
      return rig.root;
    });
    // As in singlePlayer, the ledge rig clips the body and draws the hands on
    // the near side. Keep the same clip plane for rest and reveal.
    rig.root.remove();
    const flat=mountPuppet(shadow,model,true);
    const peek=poses.find(p=>p.id==='peek'),hide=poses.find(p=>p.id==='hideChat'),doze=poses.find(p=>p.id==='doze');
    flat.root.setAttribute('viewBox',view);
    await capture([['peek',0],['peekOut',1.68]],(_,t)=>{
      flat.apply(peek.at(t,flat.L,1,origin));
      return flat.root;
    });
    await capture([['hideChat',0],['hideOut',1.68],['hideTap',1.86],['doze',2.1]],(name,t)=>{
      const frame=(name==='doze'?doze:hide).at(t,flat.L);
      if(name==='hideChat')tuckAtRail(frame,flat.L);
      flat.root.setAttribute('viewBox',[origin,frame.edge-units*bottomCut/size,units,units].join(' '));
      flat.apply(frame);
      return flat.root;
    });
    return frames;
  }finally{host.remove();}
}

// data-ledge is the height of the surface the pose rests on, as a fraction of the 472-unit stage.
export async function postcardPose(host,raw,id,time){
  const context=await render(raw),model=motionModel(context);
  if(!model)return null;
  const [{mountPuppet},{poses,resolve,sit},{embedPortraitImages}]=await Promise.all([
    import('./motions/rig.js'),import('./motions/poses.js'),import('./portrait.js')
  ]);
  const pose=[...poses,sit].find(p=>p.id===id)||poses[0];
  const puppet=mountPuppet(host,model,Boolean(pose.flat));
  const frame=resolve(pose.at(time,puppet.L),puppet);
  puppet.apply({...frame,shadow:false});
  puppet.root.dataset.ledge=String((frame.edge??puppet.L.seat[1])/472);
  puppet.root.setAttribute('viewBox','62 20 348 424');
  // The slot positions the body. Hair and headwear may extend beyond it;
  // the landscape owns the outer crop, including when serialized for PNG.
  puppet.root.setAttribute('overflow','visible');
  await embedPortraitImages(puppet.root);
  return puppet.root;
}

// Reuse the editor's final SVG, including user artwork, texture masks and edits.
// Reactions use a 400-unit stage with the chin at y = 284.
export async function stickerLayers(raw) {
  const {body, project, figureData} = await render(raw);
  const state = project.figure;
  if (!['01','02'].includes(state?.body)) throw Error('请选择分片 01 或 02');
  const {embedPortraitImages}=await import('./portrait.js');
  await embedPortraitImages(body);
  const parts = new Map(figureParts(figureData,state).map(part => [part.id,part]));
  const layers = {};
  let wearingSleepCap = false;
  const stage = new DOMMatrix().translate(6.04,13.58).scale(.8035,.8227)
    .multiply(headPose(figureData,state).inverse());
  // Each sticker bitmap is decoded as a standalone SVG. Carry only definitions
  // it actually uses, including the crown and head behind the fringe ink mask.
  const definitions = new Map();
  for(const node of body.querySelectorAll(':scope > defs > [id], [id^="studio-ink-source-"], #studio-ink-head')){
    definitions.set(node.id,node);
  }
  function attachDefinitions(root,group){
    if(!definitions.size)return;
    const defs=svg('defs'),used=new Set();
    function include(id){
      const source=definitions.get(id);
      if(!source || used.has(id) || group.contains(source))return;
      used.add(id);
      visit(source);
      defs.append(source.cloneNode(true));
    }
    function visit(tree){
      for(const el of [tree,...tree.querySelectorAll('[href^="#"],[mask],[filter]')]){
        const href=el.getAttribute('href');
        if(href?.startsWith('#'))include(href.slice(1));
        for(const key of ['mask','filter']){
          const value=el.getAttribute(key);
          if(value?.startsWith('url(#'))include(value.slice(5,-1));
        }
      }
    }
    visit(group);
    if(defs.childElementCount)root.prepend(defs);
  }
  const hairInk=new Map();
  const tone = body.querySelector('[data-figure-part$=":head"] > path')?.getAttribute('fill');
  function append(key,node) {
    if (!layers[key]) layers[key]=svg('g',{transform:stage.toString()});
    layers[key].append(node);
  }
  const separateTuft=body.querySelector('[data-figure-plane="clothesCrown"]');
  for(const node of [...body.children]){
    if(node.localName==='defs')continue;
    if(!node.dataset.figure){
      // The editor draws a separate ink pass across each plane. Keep each
      // motion's locks together and move the ink with its source, once.
      if(node.dataset.outlineGroup==='hair'){
        for(const ref of node.children)hairInk.set(ref.getAttribute('href'),ref);
        continue;
      }
      const category=node.querySelector('[data-category]')?.dataset.category;
      if(category){
        const key=category==='nose'?'skin':category==='tuft' && !separateTuft?'back1':category;
        const ref=hairInk.get('#'+node.id);
        if(ref){
          let ink=layers[key]?.firstElementChild;
          if(ink?.dataset.outlineGroup!=='hair'){
            ink=ref.parentElement.cloneNode(false);
            append(key,ink);
          }
          ink.append(ref.cloneNode(false));
        }
        append(key,node);
      }
      else if(node.querySelector('#studio-eyes'))append('eyes',node);
      continue;
    }
    const ink=node.getAttribute('filter') || node.querySelector(':scope > [data-partial-outline]')?.getAttribute('filter');
    const panels=new Map();
    for(const piece of [...node.children]){
      const part=parts.get(piece.dataset.trimHost || piece.dataset.figurePart);
      if(!part)continue;
      let key;
      if(!part.slot){
        if(!['head','torso','neck'].includes(part.key))continue;
        key=part.key==='head'?'skin':'torso';
      }else{
        if(part.skinPart && part.skinPart!=='torso')continue;
        if(['sleeve','bag','shoe','sock','bottom'].includes(part.slot) && !part.headAttach)continue;
        // Check painted instances, including copies. Removed parts can still be listed in clothes.
        if(part.slot==='headwear' && garmentTemplate(figureData,part.garment,state)?.sleepCap===true)wearingSleepCap=true;
        const onHead=part.headAttach || ['headwear','face'].includes(part.slot);
        const plane=node.dataset.figurePlane,back=plane==='clothesBack';
        // Headwear between the scalp and bangs follows the head, before any hair spring.
        // The first items in the torso image sit above rear hair and below
        // skin in every reaction, with no extra bitmap or animation pass.
        if(plane==='clothesBackAccessory')key='torso';
        else if(['clothesTail','clothesCrown','clothesEyes','clothesNose','clothesSide','clothesFringe'].includes(plane))key=plane;
        else if(part.slot==='face')key='faceWear';
        else if(onHead)key=plane==='clothes'?'skin':back?'hatBack':'hat';
        else key=back?'coatBack':'torso';
      }
      if(!ink){append(key,piece);continue;}
      // Combine same-plane garments before outlining. The source wrappers
      // also contain discarded limbs, so rebuild exclusions after splitting.
      if(!panels.has(key)){
        const panel=node.cloneNode(false);
        panel.setAttribute('filter',ink);
        panels.set(key,panel);
        append(key,panel);
      }
      panels.get(key).append(piece);
    }
    for(const panel of panels.values())excludeFromOutline(panel);
  }
  // Keep the user-edited assembly transforms while decoupling eyebrows from blinks.
  for (const brow of layers.eyes?.querySelectorAll('[data-piece$="-brow"]') || []) {
    let branch=brow;
    for(let parent=brow.parentElement;parent && parent!==layers.eyes;parent=parent.parentElement){
      const group=parent.cloneNode(false);
      group.append(branch);
      branch=group;
    }
    append('brows',branch);
  }
  if(project.hiddenFeatures?.eyes)delete layers.eyes;
  if(!layers.skin)throw Error('未找到角色头部');
  const sources={};
  for(const [key,group] of Object.entries(layers)){
    const root=svg('svg',{width:520,height:520,viewBox:'-60 -60 520 520'});
    attachDefinitions(root,group);
    root.append(group);
    sources[key]=new XMLSerializer().serializeToString(root);
    if(key==='eyes' && project.eyesOverHair && (layers.fronthair || (!figureData.previousHair && layers.earhair)) && sources[key].includes('var(--through-')){
      root.setAttribute('style',throughEyeStyle);
      sources.throughEyes=new XMLSerializer().serializeToString(root);
    }
  }
  // Use displayed-piece colors, including defaults for eyes without saved edits.
  const pieceColors = (layer, piece) => ['left','right'].map(side => {
    const key=side+'-'+piece;
    return project.edits?.[project.selected.eyes]?.[key]?.color ||
      layer?.querySelector('[data-piece="'+key+'"] > path')?.getAttribute('fill') || (piece==='brow'?(isLegacyLook(project,'eyes')?project.hairColor:browColor(project.hairColor)):'#554559');
  });
  const eyesOverHair=project.eyesOverHair===true;
  return {sources,tone,wearingSleepCap,eyesOverHair,browsOverHair:eyesOverHair && !figureData.previousHair,
    eyeColors:pieceColors(layers.eyes,'iris'),browColors:pieceColors(layers.brows,'brow')};
}
