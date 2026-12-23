import {arcIris,newProject,readSavedProject,isLegacyLook,usesPreviousFace,usesPreviousHair,svg,pose} from './geometry.js';
import {shareFigureImages} from './partImages.js';
import {defaultStudioHair} from './hairPresets.js';
import {loadPetAssets,loadStudioAssets} from './vectorAssets.js';
import {createPetScene} from './petScene.js';
import {browColor,throughLid} from './eyes.js';
import {wearGarments} from './personalCloset.js';
import {figureParts,figureLayout,headPose,outfitFitsBody,wornStyles,newStudioFigure,switchProjectBody} from './figure.js';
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

export async function seedQuickVectorProject(lookName, baseProject=null, options={},previewList){
  const shelf=previewShelves.get(previewList) || await wardrobe();
  const looks=compatibleLooks(shelf,quickBody(baseProject,options));
  const item=lookName?looks.find(v=>v.name===lookName):looks[Math.floor(Math.random()*looks.length)];
  if(!item)throw Error('当前素体没有这套穿搭');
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
  const [assets,previous,legacy,eyeRenderer]=await Promise.all([
    loadPetAssets(raw),
    usesPreviousHair(raw)?import('./previousParts.js'):null,
    usesPreviousFace(raw)?import('./legacyParts.js'):null,
    isLegacyLook(raw)?import('./legacyEyes.js'):null,
  ]);
  // Restore the v18 silhouettes before applying older parting and face changes.
  const resolved=previous?previous.previousParts(assets):assets;
  const {catalog,figures}=legacy?legacy.legacyParts(resolved,isLegacyLook(raw)):resolved;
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
  const sceneApi=createPetScene({project,catalog,figureData,drawEyeLayer:eyeRenderer?.drawLegacyEyes});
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
    setExpression(value){feedback?.setExpression(value);},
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
  root.setAttribute('width','192');root.setAttribute('height','192');
  const url=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'}));
  try{
    const image=new Image();image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
    canvas.getContext('2d').drawImage(image,0,0,192,192);
    const png=canvas.toDataURL('image/png');
    if(!png.startsWith('data:image/png;base64,'))throw Error('无法生成造型预览图');
    return png;
  }finally{URL.revokeObjectURL(url);}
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
  const stage = new DOMMatrix().translate(6.04,13.58).scale(.8035,.8227)
    .multiply(headPose(figureData,state).inverse());
  const defs = [...body.children].filter(node=>node.localName==='defs');
  const tone = body.querySelector('[data-figure-part$=":head"] > path')?.getAttribute('fill');
  function append(key,node) {
    if (!layers[key]) layers[key]=svg('g',{transform:stage.toString()});
    layers[key].append(node);
  }
  for(const node of [...body.children]){
    if(node.localName==='defs')continue;
    if(!node.dataset.figure){
      const category=node.querySelector('[data-category]')?.dataset.category;
      if(category)append(category==='nose'?'skin':category==='tuft'?'back1':category,node);
      else if(node.querySelector('#studio-eyes'))append('eyes',node);
      continue;
    }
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
        const onHead=part.headAttach || ['headwear','face'].includes(part.slot);
        const plane=node.dataset.figurePlane,back=plane==='clothesBack';
        // Headwear between the scalp and bangs follows the head, before any hair spring.
        // The first items in the torso image sit above rear hair and below
        // skin in every reaction, with no extra bitmap or animation pass.
        if(plane==='clothesBackAccessory')key='torso';
        else if(part.slot==='face')key='faceWear';
        else if(onHead)key=plane==='clothes'?'skin':back?'hatBack':'hat';
        else key=back?'coatBack':'torso';
      }
      append(key,piece);
    }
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
    for(const def of defs)root.append(def.cloneNode(true));
    root.append(group);
    sources[key]=new XMLSerializer().serializeToString(root);
    if(key==='eyes' && project.eyesOverHair && (layers.fronthair || (!figureData.previousHair && layers.earhair)) && sources[key].includes('var(--through-lid,')){
      root.setAttribute('style','--through-lid:'+throughLid);
      sources.throughEyes=new XMLSerializer().serializeToString(root);
    }
  }
  // Use displayed-piece colors, including defaults for eyes without saved edits.
  const pieceColors = (layer, piece) => ['left','right'].map(side => {
    const key=side+'-'+piece;
    return project.edits?.[project.selected.eyes]?.[key]?.color ||
      layer?.querySelector('[data-piece="'+key+'"] > path')?.getAttribute('fill') || (piece==='brow'?(isLegacyLook(project)?project.hairColor:browColor(project.hairColor)):'#554559');
  });
  const eyesOverHair=project.eyesOverHair===true;
  return {sources,tone,eyesOverHair,browsOverHair:eyesOverHair && !figureData.previousHair,
    eyeColors:pieceColors(layers.eyes,'iris'),browColors:pieceColors(layers.brows,'brow')};
}
