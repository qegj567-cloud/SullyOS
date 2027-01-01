import {loadStudioAssets} from './vectorAssets.js';
import {isolatePetIds} from './petRuntime.js';
import {loadRevisions,readStudioProject,resolveStyle,restorePrevious,useCurrentStyle,wearingPrevious} from './legacyStyle.js';
import {thumbnailQueue} from './thumbnailQueue.js';
import {availableHair,hairName,rollHair,tailType} from './hairChoices.js';
import {applyHairPreset,hairPresetChoices,stackHairPreset,wearingHairPreset} from './hairPresets.js';
import {frontHairCard,hairCardBox,hairPresetCard} from './hairPresetCard.js';
import {createPetScene,noseTransform,drawNose,repaintOutline} from './petScene.js';
import {eyeLights,hairLights,mouthStyles,noseStyles} from './drawnFinishes.js';
import {mouthShapes} from './mouthShapes.js';
import {setupArtworkImport} from './artworkImport.js';
import {artworkCards} from './artworkCards.js';
import {setupArtworkSharing} from './artworkSharing.js';
import {wearArtHair,wearingArtHair,withoutArtItem} from './artworkSets.js';
import {artworkLayers,artworkTypes,readCanvasArt,uploadedGarments,transformArtwork} from './customArtwork.js';
import {alignmentGuides,dragPoint} from './alignment.js';
import {rollLook} from './lookChoices.js';
import {bodysuit} from './basewear.js';
import {visibleClothes} from './specialBody.js';
import {faceFeatures,setHiddenFeatures,defaultInk,defaultNose,defaultMouth,mouthColor,noseOffset,noseRange,arcIris,hairLightStyles,hairLightPaint,defaultHairLightOpacity,hairFill,hairPath,drawHairTone, hairPieceColor, defaultHairColor, hairGradients, defaultGradientStrength, hairGroup, hairShape, hairSourcesMatch, isExtra, isHair, matchesHair, baseColor,categories, controls, defaults, drawPiece, imageLayer, labels, newProject, pose, usesPreviousHair, shineNames, svg, units} from './geometry.js';
import {acrossHead,mirrorPlacement,twinOf,peerOf,detach,pairedDelta} from './hairMirror.js';
import {drawEyes, drawEyeShine, paintInheritedEyes, eyePart, eyelidColor, eyeInk} from './eyes.js';
import {standingBounds,wearFeedback} from './wearFeedback.js';
import {petInteraction} from './petInteraction.js';
import {addPins,contourMate,dragPins,removePins,symmetricOutline} from './contourMirror.js';
import {contourHandles,editableNodes,eyeContour,maxContourNodes,nearestContour} from './contour.js';
import {eyeCard,eyePresets,facePresets,extraEyeParts,presetParts} from './eyePresets.js';

import {drawFigure,figureLayout,figureFrame,figureParts,garmentArtPose,headPose,hairFit,outfitFitsBody,defaultStudioSkin,newStudioFigure,newStudioProject,studioBodies,switchProjectBody} from './figure.js';
import {partImage} from './partImages.js';
import {expandVectorImages,frameVector,isSvgFile,isVector,vectorFile} from './vectorArtwork.js';
import {preparePortrait,portraitPng} from './portrait.js';
import {partEyedropper} from './partEyedropper.js';
import {exportStudioFile,portraitFailed,studioSignal} from './studioExport.js';
import {figureEditor} from './figureEditor.js';
import {pinClosetSpace,wearGarments,deleteUploadedGarment} from './personalCloset.js';
import {expandLook} from './wardrobeLooks.js';
import {mobileWorkbench, addNudges, frostHairColor} from './mobileWorkbench.js';
import {panelResize} from './panelResize.js';
let figureData,figureUI;
let studioAssets,revisions,drawEyeLayer,lastStyle;
function syncStyle(){
  if(lastStyle===project.previousStyle)return;
  lastStyle=project.previousStyle;
  const resolved=resolveStyle(studioAssets,project,revisions);
  catalog=resolved.catalog;
  drawEyeLayer=resolved.drawEyeLayer;
  // figureEditor holds the data object. Replace the versioned fields in
  // place, including when undo returns to a document with no old parts.
  for(const key of ['bodies','previousSlots','previousHair','previousFace','legacyLook']){
    figureData[key]=resolved.figures[key];
  }
  delete $('hairList').dataset.category;
  hairStyleCards.clear();eyeCards.clear();presetGrid=null;
}
function legacyPreview(old=project.legacyStyle){
  const resolved=resolveStyle(studioAssets,old,revisions);
  return createPetScene({project:old,category:'eyes',catalog:resolved.catalog,drawEyeLayer:resolved.drawEyeLayer,
    figureData:{...resolved.figures,currentFigure:()=>old.figure,mainHairColor:()=>old.hairColor}});
}
const isWearingLegacyStyle=key=>wearingPrevious(project,key);
function wearLegacyStyle(key){
  remember();stopMulti();
  project=restorePrevious(project,key);
  scope='all';handlesVisible=false;interactive=false;
  refreshEditor();worePart();
  if(key==='hair' || key==='face')studioSignal('preset-'+key);
}
const figureMode=()=>category==='skin' || category==='clothes';
const editingLegs=()=>category==='clothes' && figureUI?.isLegwear();
const customBody=()=>Boolean(project.figure && project.figure.body!=='original');
const emptyFigure={body:'original',symmetry:true,clothes:{},edits:{}};
const $ = id => document.getElementById(id);
$('inspector').insertBefore($('wornBar'),$('placement'));
const stage = $('stage');
const {makePickButton,bindPickButton}=partEyedropper(stage,$('pickPartHint'),()=>project,studioSignal);
const character=svg('g',{'data-preview-character':''});
stage.append(character);
const guides=alignmentGuides(stage);
const feedback=wearFeedback(character);
const worePart=()=>{if(scope==='all')feedback.play();};
let interactive=false;
const cancelPet=petInteraction(stage,feedback,()=>interactive);
stage.addEventListener('pointerdown',()=>{if(!interactive)feedback.stop();},true);
const backgroundToggle=$('toggleBackground'),backgroundColor=$('backgroundColor');
const backgroundKey='vector-studio-preview-background';
function setBackground(solid){
  stage.classList.toggle('solid-background',solid);
  stage.style.setProperty('--studio-solid-color',backgroundColor.value);
  backgroundColor.hidden=!solid;
  backgroundToggle.textContent=solid?'小房间':'纯色背景';
  backgroundToggle.setAttribute('aria-label',solid?'切换到小房间背景':'切换到纯色背景');
}
function rememberBackground(){
  try{sessionStorage.setItem(backgroundKey,JSON.stringify({solid:!backgroundColor.hidden,color:backgroundColor.value}));}catch{}
}
try{
  const saved=JSON.parse(sessionStorage.getItem(backgroundKey));
  if(saved && /^#[0-9a-f]{6}$/i.test(saved.color)){
    backgroundColor.value=saved.color;setBackground(saved.solid===true);
  }
}catch{}
backgroundToggle.onclick=()=>{setBackground(backgroundColor.hidden);rememberBackground();};
backgroundColor.oninput=()=>stage.style.setProperty('--studio-solid-color',backgroundColor.value);
backgroundColor.onchange=()=>{backgroundColor.oninput();rememberBackground();};
const phoneRail=matchMedia('(max-width:760px), (pointer:coarse) and (max-width:1000px) and (max-height:510px)');
let catalog, items;
let project = newProject(), category = 'fronthair', piece = 'center', scope = 'all';
let drag = null, noticeTimer, dirty = false;
let eyeSide='both', eyeStep='combo', lastHairCategory='fronthair';
let contourMode=false,pointIndex=0,pointKey='',addingPointTo='';
const singleFeature=()=>category==='eyes' && (eyeStep==='nose' || eyeStep==='mouth');
const featureUnavailable=()=>eyeStep==='nose'?project.nose.style==='none':project.mouthStyle==='none' || !!activeArt('mouth');
const overview=(step=eyeStep)=>step==='combo' || step==='preset';
const faceChoice=(step=eyeStep)=>step==='nose' || step==='mouth' || overview(step);
const irisFinish=()=>eyeStep==='art' || eyeStep==='shine';
const noEyeStyles=()=>eyeStep==='place' || eyeStep==='white';
const eyeKind=()=>irisFinish()?'iris':eyeStep;
const eyeKey=side=>eyeStep==='place' || overview()?side:side+'-'+eyeKind();
let revision=0, savedRevision=0, sequence=0, gesture=null;
let initial=project;
let multiMode=false, multiOwner=null, selectedKeys=new Set();
const multipleHairTargets=()=>multiMode && selectedKeys.size!==1;
let drawer='styles';
let previousHairDrawer='styles';
const foldedShelves={eyes:false,clothes:false};
let workspaceMode='styles';
const bodyOverview=()=>category==='skin' && workspaceMode!=='adjust';
let hairShelf='styles';
const portrait=matchMedia('(max-width:760px) and (min-height:511px)');
function placeDrawerToggle(){
  const parent=portrait.matches?$('panelResize').parentElement:document.querySelector('.canvas-tools');
  parent.append($('foldDrawer'));
  if(figureUI && figureMode())figureUI.show();
}
placeDrawerToggle();
portrait.addEventListener('change',placeDrawerToggle);
const mobileUI=mobileWorkbench({
  makePickButton,
  portrait,
  caption:()=>{
    if(category==='hairshine')return '发丝高光';
    if(isHair(category) && workspaceMode==='styles' && hairScope!=='single')return hairScope==='all'?'整套发型':hairScopes[hairScope];
    if(editingLegs() && workspaceMode==='library')return '腿部';
    if(category==='clothes' && workspaceMode==='library' && $('figureLibrary').dataset.view==='looks')return '整套穿搭';
    if(category==='clothes' && workspaceMode==='color' && $('figurePanel').querySelector('[data-figure-color-field=outfit]'))return '整套配色';
    if(category==='clothes' && workspaceMode==='library' && $('figureLibrary').dataset.view==='sets')return ($('figureNavigation').querySelector('[aria-pressed=true]')?.textContent || '衣服')+'组合';
    if(category==='skin'){
      if(figureUI?.bodyPicker()==='special')return workspaceMode==='color'?'身体配色':'特殊身体';
      if(workspaceMode==='library')return figureUI?.bodyPicker()==='ears'?'选择耳朵':'选择素体';
      if(workspaceMode==='color')return $('figurePanel').querySelector('.figure-tools h2')?.textContent || bodyName(activeBody())+' · 全身肤色';
      return $('figurePanel').querySelector('.body-part-tools h2')?.textContent || bodyName(activeBody());
    }
    if(figureMode())return $('figurePanel').querySelector('.figure-tools h2')?.textContent || $('figureNavigation').querySelector('[aria-pressed=true]')?.textContent || '衣橱';
    if(category==='eyes' && stepHidden(eyeStep))return '五官';
    if(category==='eyes' && faceChoice())return eyeStep==='combo'?'五官预设':eyeStep==='preset'?'眼睛预设':steps[eyeStep];
    if(category==='eyes')return steps[eyeStep]+' · '+({both:'双眼',left:'左眼',right:'右眼'})[eyeSide];
    if(multipleHairTargets())return '已选 '+selectedKeys.size+' 片';
    return $('inspector').hidden?categories[category]:$('inspectorTitle').textContent;
  },
  colorInputs:()=>figureMode()
    ? [...$('figurePanel').querySelectorAll('input[data-figure-color]:not(:disabled)')]
    : multipleHairTargets() || $('inspector').hidden || $('colorTools').hidden?[]:[...$('colorTools').querySelectorAll('input[type=color]')],
  paintPieces:()=>category==='clothes'?figureUI?.paintPieces() || []:[],
  gradientOnly:multipleHairTargets,
  paintHair:()=>{
    if(!isHair(category) || !project.hairPieceColors)return [];
    const id=selection();
    if(!id||!catalog[id])return [];
    return hairKeys(id).filter(key=>editsFor(id,key).visible ?? !shapeFor(id,key)?.optional).map(key=>({
      id:key,label:hairLabel(id,key,shapeFor(id,key)?.kind),current:piece===key,
      color:()=>hairColorFor(id,key),pick:()=>{stopMulti();selectHair(key);},
    }));
  },
  choices:()=>{
    if(category==='clothes'){
      // Phones step through full looks or single pieces with the prev/next pair.
      const library=$('figureLibrary');
      if(library.dataset.view==='looks')return library.querySelectorAll('.look-gallery .outfit-preset');
      return library.dataset.view==='items'?library.querySelectorAll('.wardrobe-gallery [data-garment]:not([data-garment=none])'):[];
    }
    if(category==='skin' || noEyeStyles() && category==='eyes' || workspaceMode==='layers')return [];
    if(isHair(category)){
      if(stackingHair())return [];
      if(workspaceMode!=='styles')return multiMode?[]:$('hairList').querySelectorAll('.replace-hair');
    }
    return $('styles').querySelectorAll('button:not(:disabled):not(.artwork-add-card)');
  },
  onColorUnavailable:()=>{if(workspaceMode==='color')switchWorkspace('library');},
});
function updateWorkspace(){
  const hair=isHair(category),onlyAdjust=category==='eyes' && !stepHidden(eyeStep) && noEyeStyles();
  const bodyPicker=figureUI?.bodyPicker();
  $('libraryLabel').textContent=category==='skin'?({ears:'选耳朵',special:'选身体'}[bodyPicker] || '选素体'):'选款';
  if(bodyPicker && workspaceMode==='adjust')workspaceMode='library';
  const libraryOnly=category==='hairshine' || (category==='eyes' && (overview() || stepHidden(eyeStep))) || (singleFeature() && featureUnavailable());
  if(libraryOnly)workspaceMode='library';
  else if(onlyAdjust && workspaceMode!=='color')workspaceMode='adjust';
  else if(!hair && ['styles','layers'].includes(workspaceMode))workspaceMode='library';
  document.body.dataset.workspaceMode=workspaceMode;
  placeHairGradients();
  for(const b of document.querySelectorAll('#workspaceModes [data-workspace-mode],#hairShelves button')){
    const mode=b.dataset.workspaceMode;
    if(mode==='adjust')b.disabled=multipleHairTargets();
    b.hidden=(onlyAdjust && mode==='library') || (libraryOnly && mode!=='library') || (bodyPicker && mode==='adjust');
    const active=mode===workspaceMode || (b.parentNode===$('workspaceModes') && mode==='library' && ['styles','layers'].includes(workspaceMode));
    b.setAttribute('aria-pressed',String(active));
  }
  mobileUI.refresh();
}
const hairScroll=new Map();
function switchWorkspace(mode){
  if(interactive && (mode==='adjust' || mode==='color')){interactive=false;renderStage();}
  if(isHair(category) && ['library','styles','layers'].includes(workspaceMode))
    hairScroll.set(category+workspaceMode,$('drawerContent').scrollTop);
  workspaceMode=mode;
  if(mode==='adjust'){
    $('drawerContent').scrollTop=$('inspector').scrollTop=0;
    handlesVisible=true;
  }
  if(category==='skin'){
    figureUI.clearEdge();
    $('drawerContent').scrollTop=$('inspector').scrollTop=0;
    if(bodyOverview() && scope==='piece')scope='all';
    handlesVisible=true;renderPanel();renderStage();return;
  }
  if(isHair(category) && ['library','styles','layers'].includes(mode)){
    hairShelf=mode;
    handlesVisible=mode!=='styles';
    openDrawer(mode);
    $('drawerContent').scrollTop=hairScroll.get(category+mode) || 0;
  }
  else{
    foldedShelves[category]=false;if(drawer==='closed')drawer=previousHairDrawer;updateDrawer();
    if(mode==='adjust'){if(isHair(category))refreshHairStage();else renderStage();}
  }
}
$('workspaceModes').onclick=$('hairShelves').onclick=e=>{
  const mode=e.target.closest('button')?.dataset.workspaceMode;
  if(mode)switchWorkspace(mode==='library' && e.currentTarget===$('workspaceModes') && isHair(category)?hairShelf:mode);
};
$('figureNavigation').addEventListener('click',e=>{
  if(category==='clothes' && e.target.closest('[data-clothing-slot]')){workspaceMode='library';foldedShelves.clothes=false;updateDrawer();}
});
const palette=['#497c91','#bc7757','#9275a0','#65865a','#ae8b48','#557bb4','#b06687'];
const hairTargets=()=>multiMode?[...selectedKeys]:[piece];
function placementPeer(id,key){
  if(!id || !isHair(category) || id!==selection() || key===hairGroup)return null;
  if(multiMode)return peerOf(project.edits[id],key);
  const link=hairSymmetry(key,id);
  return link.active?link.other:null;
}
function pairedKeys(){
  return [...new Set(hairTargets().flatMap(key=>[key,placementPeer(selection(),key)]).filter(Boolean))];
}
function stopMulti(){
  multiMode=false;multiOwner=null;selectedKeys.clear();
}
function selectHair(key){
  if(key!==piece)$('inspector').scrollTop=0;
  handlesVisible=true;
  if(!multiMode || key===hairGroup){
    stopMulti();piece=key;
  }else if(selectedKeys.has(key)){
    selectedKeys.delete(key);
    piece=[...selectedKeys].at(-1) || key;
  }else{
    selectedKeys.add(key);piece=key;
  }
  updateHairControls();refreshHairStage();
  if(phoneRail.matches && drawer==='library'){
    const row=$('hairList').querySelector('.on-head');
    row?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
}
function updateDrawer(){
  const hair=isHair(category);
  if(!hair && ['library','layers'].includes(drawer))drawer='styles';
  if(drawer==='adjust' && multiMode && selectedKeys.size!==1)drawer='layers';
  document.body.dataset.drawer=drawer;
  document.body.classList.toggle('eye-workspace',category==='eyes');
  for(const button of $('drawerTabs').querySelectorAll('[data-drawer]')){
    const tab=button.dataset.drawer;
    button.hidden=!hair && ['layers','library'].includes(tab);
    button.disabled=tab==='adjust' && multiMode && selectedKeys.size!==1;
    button.setAttribute('aria-expanded',String(tab===drawer));
    button.setAttribute('aria-controls','drawerContent');
    if(tab==='styles')button.textContent=category==='eyes'?'五官搭配':'款式';
  }
  const folded=hair?drawer==='closed':Boolean(foldedShelves[category]);
  document.body.dataset.libraryClosed=String(folded);
  const toggle=$('foldDrawer');
  toggle.hidden=category==='skin' || (category==='eyes' && (stepHidden(eyeStep) || noEyeStyles()));
  toggle.textContent=folded?'展开款式':'收起款式';
  toggle.setAttribute('aria-label',folded?'展开款式库':'收起款式库');
  toggle.setAttribute('aria-expanded',String(!folded));
  toggle.setAttribute('aria-controls',hair?'drawerContent':category==='clothes'?'figureLibrary':'stylePanel');
  updateWorkspace();
}
function openDrawer(tab){
  if(isHair(category) && drawer!=='closed')previousHairDrawer=drawer;
  drawer=tab;updateDrawer();$('drawerContent').scrollTop=0;revealWornPiece();refreshHairStage();
  if(tab==='library')renderHairLibrary();
}
$('foldDrawer').onclick=()=>{
  if(isHair(category)){openDrawer(drawer==='closed'?previousHairDrawer:'closed');return;}
  foldedShelves[category]=!foldedShelves[category];updateDrawer();
};
function revealWornPiece(){
  const strip=$('wornPieces'),active=strip.querySelector('[aria-pressed=true]');
  if(!active || !strip.clientWidth)return;
  const dx=active.offsetLeft-strip.scrollLeft;
  if(dx<0)strip.scrollLeft+=dx;
  else if(dx+active.offsetWidth>strip.clientWidth)strip.scrollLeft+=dx+active.offsetWidth-strip.clientWidth;
}
$('drawerTabs').onclick=e=>{
  const tab=e.target.closest('button')?.dataset.drawer;
  openDrawer(tab && tab!==drawer?tab:'closed');
};
$('multi').onclick=()=>{
  if(multiMode)stopMulti();
  else{
    multiMode=true;multiOwner=selection();
    if(piece!==hairGroup && (currentEdit().visible ?? !shapeFor(selection(),piece).optional))selectedKeys.add(piece);
  }
  renderPanel();renderStage();
};
$('tints').onchange=()=>{renderPanel();renderStage();};
let past=[], future=[];
const activeBody=()=>project.figure?.body || 'original';
const bodyName=id=>id==='original'?'原始素体':'素体 '+id;
const selection = () => project.selected[category] ?? null;
const editsFor = (id, key) => project.edits[id]?.[key] || {};
const hairColorFor=(id,key)=>hairPieceColor(project,id,key);
const workingSide=()=>eyeSide==='right'?'right':'left';
const lidColor=()=>eyelidColor(project,catalog,figureData);
const currentEyePart=key=>eyePart(catalog,project.selected.eyes,project.edits[project.selected.eyes] || {},key);
const activeSides = () => eyeSide==='both'?['left','right']:[eyeSide];
const hairKeys=id=>[...catalog[id].map(s=>s.key),...Object.keys(project.edits[id] || {}).filter(isExtra)];
const shapes=()=>isHair(category) && selection()
  ? [...hairKeys(selection()),hairGroup].map(key=>shapeFor(selection(),key))
  : catalog[category==='eyes'?'eyes_01':selection()] || [];
const currentEdit = () => singleFeature()?project[eyeStep]:editsFor(selection(), piece);
const shapeFor=(id,key)=>id.startsWith('eyes_') ? eyePart(catalog,id,project.edits[id] || {},key).shape
  : isHair(id.split('_')[0]) ? hairShape(catalog,id,project.edits[id] || {},key)
  : catalog[editsFor(id,key).source || id]?.find(s=>s.key===key);
function groupPose(cat,id){
  return pose(cat,shapeFor(id,hairGroup),editsFor(id,hairGroup));
}
function headTransform(cat=category,uploaded=false){
  if(customBody())return headPose(figureData,project.figure,cat,uploaded);
  return project.selected.skin?pose('skin',shapeFor(project.selected.skin,'head'),editsFor(project.selected.skin,'head')):new DOMMatrix();
}
function parentPose(key){
  if(category==='skin')return new DOMMatrix();
  const head=headTransform();
  if(isHair(category) && key!==hairGroup)return head.multiply(groupPose(category,selection()));
  if(category==='eyes' && key.includes('-')){
    const side=key.split('-')[0];
    return head.multiply(pose(category,shapeFor(selection(),side),editsFor(selection(),side)));
  }
  return head;
}

const asset = id => '../parts/' + id + '.png';

function message(text) {
  clearTimeout(noticeTimer);
  const outfit=text.startsWith('已换上');
  $('status').classList.toggle('outfit-notice',outfit);
  $('status').textContent = text;
  noticeTimer = setTimeout(() => { $('status').textContent = ''; }, outfit ? 1250 : 4200);
}

function button(text, pressed, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.setAttribute('aria-pressed', String(pressed));
  element.onclick = action;
  return element;
}

function snapshot() {
  return {project:{...project,selected:{...project.selected},edits:Object.fromEntries(
    Object.entries(project.edits).map(([id,slots])=>[id,Object.fromEntries(Object.entries(slots).map(([key,edit])=>[key,{...edit}]))]))},revision};
}
initial=snapshot().project;
function syncHistory() {
  $('undo').disabled=!past.length; $('redo').disabled=!future.length;
}
function remember() {
  if (gesture?.recorded) return;
  if (gesture) gesture.recorded=true;
  // Paint immediately, but a second finger may still turn this drag into a
  // pinch. Keep its usual undo snapshot pending so even redo stays intact.
  if (touches.has(gesture?.pointer)) {
    gesture.before=snapshot();
    return;
  }
  commitEdit(snapshot());
}
function commitEdit(before) {
  past.push(before); if(past.length>50) past.shift();
  future.length=0; revision=++sequence;dirty=true;syncHistory();
}
function refreshEditor(){
  syncStyle();
  const containers=[$('drawerContent'),$('inspector'),$('styles')];
  const scroll=containers.map(node=>node.scrollTop);
  const pageY=window.scrollY;
  figureUI?.cancel();
  renderPanel();renderStage();
  requestAnimationFrame(()=>{containers.forEach((node,i)=>{node.scrollTop=scroll[i];});window.scrollTo(0,pageY);});
}
function goHistory(from,to) {
  if(!from.length) return;
  stopMulti();gesture=null; drag=null;to.push(snapshot());
  ({project,revision}=from.pop());
  dirty=true;
  refreshEditor();syncHistory();
}
function writeEdit(id,key,field,value) {
  const slots=project.edits[id];
  if(field==='visible' && !value && twinOf(slots,key)){
    remember();detach(slots,key);
  }
  const peer=value!=null && ['x','y','angle','width','height'].includes(field) && placementPeer(id,key);
  if(!peer ||
     (multiMode && selectedKeys.has(key) && selectedKeys.has(peer)))return writeSingle(id,key,field,value);
  const from=editsFor(id,key)[field]??defaults[field];
  if(from===value)return;
  const other=editsFor(id,peer);
  const {amount,offsets}=pairedDelta(field,value-from,other,acrossHead(groupPose(category,id)),controls);
  transaction(()=>{
    writeSingle(id,key,field,from+amount);
    for(const [axis,weight] of Object.entries(offsets)){
      if(Math.abs(amount*weight)<1e-9)continue;
      const [,lo,hi,base]=controls[axis];
      writeSingle(id,peer,axis,Math.max(lo,Math.min(hi,(other[axis]??base)+amount*weight)));
    }
  });
}
function writeSingle(id,key,field,value) {
  const slot=editsFor(id,key);
  if(value===null && slot[field]==null)return;
  if ((slot[field] ?? defaults[field])===value) return;
  remember();
  const edits=project.edits[id] ??= {};
  const target=edits[key] ??= {};
  if(value===null)delete target[field];else target[field]=value;
  if(field==='color' && value && /-(upper|lower)$/.test(key))delete target.followHair;
}
function transaction(fn) {
  const old=gesture;
  if(!gesture) gesture={};
  try { fn(); } finally {gesture=old;}
}
function setEdit(field, value) {
  if(singleFeature()){
    if(!['x','y','color'].includes(field))return;
    const next=field==='color'?value:noseOffset(value);
    if(project[eyeStep][field]===next)return;
    remember();project[eyeStep]={...project[eyeStep],[field]:next};
    return;
  }
  if(category!=='eyes' || eyeSide!=='both') return writeEdit(selection(),piece,field,value);
  const peer=piece.replace(/^(left|right)/,side=>side==='left'?'right':'left');
  const numeric=Object.hasOwn(controls,field);
  const delta=numeric ? value-(currentEdit()[field] ?? defaults[field]) : 0;
  const mirror=field==='angle' || field==='shineAngle' || (field==='x' && piece.includes('-'));
  const peerValue=numeric ? Math.min(controls[field][2],Math.max(controls[field][1],
    (editsFor(selection(),peer)[field] ?? defaults[field]) + (mirror?-delta:delta))) : value;
  transaction(()=>{writeEdit(selection(),piece,field,value);writeEdit(selection(),peer,field,peerValue);});
}

$('undo').onclick=()=>goHistory(past,future);$('redo').onclick=()=>goHistory(future,past);
function olderBody(){
  return Object.values(project.bodySlots || {}).filter(draft=>!draft.wardrobeOnly).map(draft=>({
    name:bodyName(draft.figure.body),load:()=>{
    figureUI.cancel();stopMulti();gesture=null;drag=null;
    remember();
    const {bodySlots}=switchProjectBody(figureData,project,draft.figure.body);
    project={...structuredClone(draft),bodySlots,hideFace:project.hideFace,hiddenFeatures:project.hiddenFeatures};
    resetCamera();scope='all';refreshEditor();
  }}));
}
// The original base stores the head and body as two painted pieces.
function bindOriginalSkin(input){
  const id=project.selected.skin || 'skin_01';
  const base=catalog[id].find(p=>p.key==='head').paint[0].fill;
  input.value=editsFor(id,'head').color || base;
  input.dataset.defaultTone=base;
  input.dataset.figureColor='';
  input.dataset.figureColorField='skin';
  input.dataset.colorOwner=id;
  let recorded=false;
  input.oninput=input.onchange=e=>{
    if(!input.isConnected)return;
    const color=input.value===base?null:input.value;
    if(!project.selected.skin || ['head','body'].some(k=>(editsFor(id,k).color ?? null)!==color)){
      if(!recorded)remember();
      recorded=true;
      project.selected.skin=id;
      const slots=project.edits[id] ??= {};
      for(const key of ['head','body']){
        if(color)(slots[key] ??= {}).color=color;
        else if(slots[key])delete slots[key].color;
      }
      renderStage();
    }
    if(e.type==='change')recorded=false;
  };
  input.onblur=()=>{recorded=false;};
}
function switchBody(body){
  if(body===activeBody())return;
  figureUI.cancel();stopMulti();gesture=null;drag=null;
  remember();
  project=switchProjectBody(figureData,project,body);
  if(body!=='original' && project.selected.back1==='back1_01' && !project.edits.back1_01){
    project.selected={...project.selected,back1:'back1_cap1'};
  }
  if(body==='original' && project.selected.back1==='back1_cap1' && !project.edits.back1_cap1){
    project.selected={...project.selected,back1:'back1_01'};
  }
  resetCamera();scope='all';refreshEditor();
}
$('reset').onclick=()=>{
  $('resetDialog').querySelector('h2').textContent='还原'+bodyName(activeBody())+'？';
  $('resetDialog').returnValue='cancel';$('resetDialog').showModal();
};
$('resetDialog').onclose=()=>{
  if($('resetDialog').returnValue!=='reset')return;
  const body=activeBody(),slots=project.bodySlots;
  stopMulti();remember();
  project=switchProjectBody(figureData,structuredClone(initial),body);
  if(slots)project.bodySlots=slots;
  refreshEditor();
};
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]') || e.target.matches('input:not([type=range]),textarea,select') || !(e.ctrlKey||e.metaKey))return;
  const key=e.key.toLowerCase();
  if(category==='clothes' && !e.shiftKey && !e.altKey && ['c','v'].includes(key) && !window.getSelection()?.toString()){
    const action=$('figureLibrary').querySelector('[data-garment-action="'+(key==='c'?'copy':'paste')+'"]');
    if(action && !action.disabled){e.preventDefault();action.click();}
  }
  if(key==='z'||key==='y'){e.preventDefault();if(key==='y'||e.shiftKey)goHistory(future,past);else goHistory(past,future);}
});
function endGesture(e){if(gesture?.pointer===e.pointerId)gesture=null;}
window.addEventListener('pointerup',endGesture);
window.addEventListener('pointercancel',endGesture);

function drawing(){
  return createPetScene({project,catalog,figureData,drawEyeLayer,category,eyeStep,piece,figureUI,activeSides,irisFinish,hairTargets:activeHairKeys});
}
const scene=options=>drawing().scene(options);
const drawMouth=id=>drawing().drawMouth(id);
const drawHair=(cat,id,key,shape)=>drawing().drawHair(cat,id,key,shape);
const drawHairLayer=(cat,id,scope)=>drawing().drawHairLayer(cat,id,scope);
const syncHairOutline=(group,cat,id)=>drawing().syncHairOutline(group,cat,id);
let hairLightFrame=0;
function unavailableClothingView(view){
  return category==='clothes' && project.figure?.specialBody &&
    (view==='piece' && !figureUI.hasSelection() || view==='part' && !figureUI.hasClothes());
}
function renderStage() {
  if(hairLightFrame){cancelAnimationFrame(hairLightFrame);hairLightFrame=0;}
  if(unavailableClothingView(scope) || editingLegs() && scope==='piece' && !project.figure?.clothes?.legwear)scope='all';
  cancelAnimationFrame(poseFrame);poseFrame=0;
  cancelPet();feedback.refresh();character.replaceChildren(scene({scope}));
  // Preserve paint order but let a pointer reach the active part through
  // every foreground layer, including an uploaded body or painted outfit.
  for(const node of stage.querySelectorAll('[data-category]')){
    if(!interactive && node.dataset.category!==category)node.setAttribute('pointer-events','none');
  }

  decorateStage();
  feedback.mount(interactive,project.figure);
}

// Selecting a layer or trying a library shape keeps the rest of the character mounted.
function refreshHairStage(changedKey){
  if(interactive){renderStage();return;}
  const group=stage.querySelector('#studio-'+category);
  if(!isHair(category) || !group || scope==='piece'){
    renderStage();return;
  }
  if(changedKey){
    // A symmetric control point can move two locks in a single frame.
    for(const key of Array.isArray(changedKey)?changedKey:[changedKey]){
      const node=drawHair(category,selection(),key,shapeFor(selection(),key));
      const before=hairNodes.get(key);
      if(before)before.replaceWith(node);
      else{
        const keys=hairKeys(selection()),next=keys.slice(keys.indexOf(key)+1).find(k=>hairNodes.has(k));
        group.insertBefore(node,hairNodes.get(next) || null);
      }
    }
    syncHairOutline(group,category,selection());
  }
  for(const node of character.querySelectorAll(':scope > [data-edit-overlay],:scope > [data-handles]'))node.remove();
  decorateStage();
}
let handlesVisible=true;
let hairNodes=new Map(), selectedContours=new Map(), poseFrame=0;
function enableShinePick(shine){
  // A custom or legacy bitmap covers the entire iris even in transparent
  // areas. Only grab those images when explicitly editing highlights.
  if(!shine || (eyeStep!=='shine' && shine.querySelector('image')))return;
  // Inherit "auto" on the real eye and "none" inside the fringe overlay's
  // SVG <use>. An explicit value would let the copy intercept the drag.
  shine.removeAttribute('pointer-events');
  shine.setAttribute('cursor','move');
  if(eyeStep==='shine' && handlesVisible && activeSides().includes(shine.dataset.eyeShine)){
    shine.setAttribute('data-current-layer','');
  }
}
function decorateStage(measure=true){
  updateScope();
  $('pieceTools').hidden=true;
  $('editRail').hidden=true;
  $('hairPairTools').hidden=true;
  $('changeEdge').hidden=true;
  $('deleteFigureLayer').hidden=true;
  $('flipSelection').hidden=true;
  stage.parentElement.classList.remove('editing-artwork');
  hairNodes.clear();selectedContours.clear();
  const eye=category==='eyes';
  if(measure && scope==='all' && !drag && !figureUI?.dragging())standing=standingBounds(character,project.figure);
  applyCamera();
  stage.classList.toggle('pet-interaction',interactive);
  if(interactive || eye && stepHidden(eyeStep)){stage.classList.remove('eye-picking');return;}
  stage.classList.toggle('eye-picking',eye && eyeStep!=='place' && !faceChoice());
  const artKey=editingArtwork();
  if(artKey){
    stage.parentElement.classList.add('editing-artwork');
    drawArtworkHandles(artKey);
    return;
  }
  if(eye && (overview() || eyeStep==='iris' || eyeStep==='shine')){
    for(const shine of character.querySelectorAll('[data-eye-shine]'))enableShinePick(shine);
  }
  if(eye && faceChoice())return;
  if(bodyOverview())return;
  if(category==='clothes' || (category==='skin' && customBody())){figureUI.decorate(handlesVisible);return;}
  if(!selection())return;
  if(eye && eyeStep!=='place'){
    for(const side of activeSides()){
      if(handlesVisible && eyeStep!=='shine')stage.querySelector('[data-piece="'+eyeKey(side)+'"]')?.setAttribute('data-current-layer','');
    }
    if(irisFinish())return;
  }
  if(isHair(category)){
    const group=stage.querySelector('#studio-'+category);
    const targets=new Set(activeHairKeys());
    syncMirrorTools();
    const nodes=[...(group?.querySelectorAll(':scope > [data-piece]') || [])];
    const colors=new Map(hairKeys(selection()).map((k,i)=>[k,palette[i%palette.length]]));
    const foreground=svg('g',{'data-edit-overlay':'','pointer-events':'none',transform:headTransform().multiply(groupPose(category,selection())).toString()});
    for(const node of nodes){
      const key=node.dataset.piece,selected=handlesVisible && targets.has(key);
      hairNodes.set(key,node);
      const shape=shapeFor(selection(),key);
      const color=colors.get(key);
      if($('tints').checked){
        let tint=node.lastElementChild;
        if(!tint?.hasAttribute('data-edit-overlay')){
          tint=svg('path',{'data-edit-overlay':'',d:shape.path,fill:color,'fill-rule':'evenodd','pointer-events':'none'});node.append(tint);
        }
        const opacity=selected?'.42':'.2';
        if(tint.getAttribute('opacity')!==opacity)tint.setAttribute('opacity',opacity);
      }
      if(selected){
        const contour=svg('g',{transform:node.getAttribute('transform')});
        const outline={d:shape.path,fill:'none','vector-effect':'non-scaling-stroke','stroke-linejoin':'round'};
        contour.append(svg('path',{...outline,stroke:'#fffaf8','stroke-width':3.5}),
          svg('path',{...outline,stroke:'#d64578','stroke-width':1.8}));
        foreground.append(contour);selectedContours.set(key,contour);
      }
    }
    character.append(foreground);
  }
  drawHandles();
}
function drawHandles(reuse=false){
  const eye=category==='eyes';
  if(!handlesVisible || !selection() || eye && stepHidden(eyeStep))return;
  const screenMatrix=stage.getScreenCTM();
  if(!screenMatrix)return;
  if(isHair(category) && multiMode){
    const parent=headTransform().multiply(groupPose(category,selection())),corners=[];
    for(const k of selectedKeys){
      if(!hairNodes.has(k))continue;
      const shape=shapeFor(selection(),k),[l,t,r,b]=shape.visualBounds || shape.bounds;
      const matrix=parent.multiply(pose(category,shape,editsFor(selection(),k)));
      for(const [x,y] of [[l,t],[r,t],[l,b],[r,b]])corners.push(new DOMPoint(x,y).matrixTransform(matrix));
    }
    if(!corners.length)return;
    const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
    const l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
    let box=reuse && stage.querySelector('[data-selection-box]');
    if(!box){box=svg('rect',{'data-selection-box':'','data-edit-overlay':'',fill:'none',stroke:'#d64578','stroke-dasharray':'4 4','vector-effect':'non-scaling-stroke','pointer-events':'none'});character.append(box);}
    for(const [key,value] of Object.entries({x:l,y:t,width:r-l,height:b-t}))box.setAttribute(key,value);
    const anchor=new DOMPoint(r,t).matrixTransform(screenMatrix);
    placePieceTools(anchor.x,anchor.y);return;
  }
  const symmetry=contourMode && isHair(category) && canEditContour(piece)?hairSymmetry():null;
  const mate=symmetry?.active?contourMate(...symmetry.parts,pointIndex,symmetry.reflected):-1;
  for(const key of eye?activeSides().map(eyeKey):symmetry?.keys || [piece]){

    const shape=shapeFor(selection(),key);
    if(!shape || !(editsFor(selection(),key).visible ?? !shape.optional))continue;
    const edit=editsFor(selection(),key);
    const detail=eye && eyeStep!=='place';
    if(detail && !currentEyePart(key).visible)continue;
    if(!reuse && canEditContour(key) && $('editRail').hidden)placeEditRail(contourMode);
    const parent=parentPose(key);
    const matrix=parent.multiply(pose(category,shape,edit));
    if(contourMode && canEditContour(key)){
      stage.querySelector('[data-handles="'+key+'"]')?.remove();
      const g=svg('g',{'data-handles':key,'data-bounds':shape.bounds.join(',')});
      const knots=contourHandles(shape,edit,key);
      const coords=knots.map(p=>new DOMPoint(p.x,p.y).matrixTransform(matrix));
      const selectedId=pointsFor(focusedContourKey())[pointIndex]?.id;
      const px=1/screenMatrix.a;
      coords.forEach((p,i)=>{
        const nearest=Math.min(...coords.filter((_,j)=>j!==i).map(q=>Math.hypot(p.x-q.x,p.y-q.y)));
        const radius=Math.max(2*px,Math.min(5*px,nearest*.38));
        const chosen=eye?knots[i].id===selectedId:(key===piece && i===pointIndex || key===symmetry?.parts[1]?.key && i===mate);
        g.append(svg('circle',{cx:p.x,cy:p.y,r:radius,fill:chosen?'#d64578':'white',stroke:'#d64578','stroke-width':px,'pointer-events':'none'}),
          svg('circle',{cx:p.x,cy:p.y,r:Math.max(radius,Math.min(16*px,nearest*.48)),fill:'transparent','data-action':'contour','data-contour-point':i}));
      });
      if(addingPointTo===contourContext()){
        g.append(svg('path',{d:shape.path,transform:matrix.toString(),fill:'none',stroke:'transparent','stroke-width':28,'vector-effect':'non-scaling-stroke','pointer-events':'stroke','data-action':'insert-contour',cursor:'crosshair'}));
      }
      character.append(g);
      if(isHair(category) && key===piece){
        const [,top,right]=shape.visualBounds || shape.bounds;
        const at=new DOMPoint(right,top).matrixTransform(matrix).matrixTransform(screenMatrix);
        placePieceTools(at.x,at.y);
      }
      continue;
    }
    const bounds=key===hairGroup?stage.querySelector('#studio-'+category)?.getBBox()
      :detail && key.endsWith('-white')?stage.querySelector('[data-piece="'+key+'"] > path')?.getBBox():null;
    const [l,t,r,b]=bounds?[bounds.x,bounds.y,bounds.x+bounds.width,bounds.y+bounds.height]:shape.visualBounds || shape.bounds;
    if(r<=l || b<=t)continue;
    const {rotation,corners}=drawTransformBox(key,matrix,[l,t,r,b],screenMatrix,reuse,detail);
    if(!eye || key===eyeKey(workingSide())){
      placeFlip(rotation,Boolean(edit.flipX),()=>{
        piece=key;setEdit('flipX',!edit.flipX);renderPanel();renderStage();
      });
    }
    if(isHair(category) && key!==hairGroup){
      const screen=new DOMPoint(Math.max(...corners.map(p=>p.x)),Math.min(...corners.map(p=>p.y))).matrixTransform(screenMatrix);
      placePieceTools(screen.x,screen.y);
    }
  }
}
// Keep a draggable centre between grips without changing the shape or the
// true bounds used for resizing. Width and height may have different scales.
function paddedBounds([l,t,r,b],matrix,screen,minimum){
  const m=DOMMatrix.fromMatrix(screen).multiply(matrix);
  const dx=Math.max(0,minimum/Math.max(.0001,Math.hypot(m.a,m.b))-(r-l))/2;
  const dy=Math.max(0,minimum/Math.max(.0001,Math.hypot(m.c,m.d))-(b-t))/2;
  return [l-dx,t-dy,r+dx,b+dy];
}
function drawTransformBox(key,matrix,bounds,screenMatrix,reuse,detail){
    const artwork=key==='artwork',eye=category==='eyes';
    const coarse=matchMedia('(pointer:coarse)').matches;
    const hair=isHair(category) && !artwork && key!==hairGroup;
    const [l,t,r,b]=hair || detail?paddedBounds(bounds,matrix,screenMatrix,coarse?48:34):bounds;
    const point=(x,y)=>new DOMPoint(x,y).matrixTransform(matrix);
    const corners=[[l,t],[r,t],[r,b],[l,b]].map(([x,y])=>point(x,y));
    const existing=reuse && stage.querySelector('[data-handles="'+key+'"]');
    const g=existing || svg('g',{'data-handles':key,'data-bounds':bounds.join(',')});
    const attrs={stroke:'#d64578','stroke-width':1.2,'vector-effect':'non-scaling-stroke'};
    const points=corners.map(p=>p.x+','+p.y).join(' ');
    if(existing){g.firstElementChild.setAttribute('points',points);g.dataset.bounds=bounds.join(',');}
    else g.append(svg('polygon',{...attrs,points,fill:artwork || eye || key===hairGroup?'transparent':'none','data-action':'move','stroke-dasharray':'4 4'}));
    const px=1/screenMatrix.a;
    const top=point((l+r)/2,t),nx=corners[1].y-corners[0].y,ny=corners[0].x-corners[1].x;
    const length=(Math.hypot(nx,ny) || 1)*(matrix.a*matrix.d-matrix.b*matrix.c<0?-1:1);
    const gap=(coarse?36:22)*px;
    const ideal=new DOMPoint(top.x+nx/length*gap,top.y+ny/length*gap).matrixTransform(screenMatrix);
    const rotation=visibleRotation(ideal),rotate=rotation.matrixTransform(screenMatrix.inverse());
    const endpoints={x1:top.x,y1:top.y,x2:rotate.x,y2:rotate.y};
    if(existing){for(const [name,value] of Object.entries(endpoints))g.children[1].setAttribute(name,value);}
    else g.append(svg('line',{...attrs,...endpoints,'pointer-events':'none'}));
    const handles=detail?[['rotate',rotate],['width',point(r,(t+b)/2)],['height',point((l+r)/2,b)]]:[['rotate',rotate],['scale',corners[2]]];
    if(artwork || isHair(category))handles.push(['width',point(r,(t+b)/2)],['height',point((l+r)/2,b)],['width-left',point(l,(t+b)/2)],['height-top',point((l+r)/2,t)]);
    // Leave the middle of small parts available for dragging and overlap selection.
    const edgeSize=Math.min(Math.hypot(corners[1].x-corners[0].x,corners[1].y-corners[0].y),Math.hypot(corners[3].x-corners[0].x,corners[3].y-corners[0].y))/px;
    const touchRadius=coarse?22:13;
    // A curved strand can leave the centre of the box empty, even when zoomed in.
    if(hair){
      const zone=g.querySelector('[data-hair-move]');
      const centre=point((l+r)/2,(t+b)/2);
      const target=zone || svg('circle',{'data-hair-move':'','data-action':'move',fill:'transparent',cursor:'move'});
      target.setAttribute('cx',centre.x);target.setAttribute('cy',centre.y);target.setAttribute('r',(coarse?13:9)*px);
      if(!zone)g.append(target);
    }
    for(const [action,p] of handles){
      const radius=(action==='rotate'?7:5)*px;
      const hitRadius=(action==='rotate'?touchRadius:Math.max(7,Math.min(detail?14:touchRadius,edgeSize*.22)))*px;
      if(existing){
        const hit=g.querySelector('[data-action="'+action+'"]');
        hit.setAttribute('r',hitRadius);hit.previousElementSibling.setAttribute('r',radius);
        for(const circle of [hit,hit.previousElementSibling]){circle.setAttribute('cx',p.x);circle.setAttribute('cy',p.y);}
      }else{
        g.append(svg('circle',{...attrs,cx:p.x,cy:p.y,r:radius,fill:action==='rotate'?'#eb5b8d':'#fff','pointer-events':'none'}));
        g.append(svg('circle',{'data-action':action,cx:p.x,cy:p.y,r:hitRadius,fill:'transparent'}));
      }
    }
    let glyph=g.querySelector('[data-rotation-icon]');
    if(!glyph){
      glyph=svg('path',{'data-rotation-icon':'',d:'M2.6,-1.2 A2.7,2.7 0 1 0 2.6,1.2 M2.6,-3.3 V-1 H0.3',fill:'none',stroke:'white','stroke-width':1,'stroke-linecap':'round','pointer-events':'none'});
      g.append(glyph);
    }
    glyph.setAttribute('transform','translate('+rotate.x+' '+rotate.y+') scale('+px+')');
    if(!existing)character.append(g);
    return {rotation,corners};
}

// Input writes the model immediately. Only the last pose per display frame is painted.
let reshapeEye=false;
function queuePose(field){
  if(category==='eyes' && ['curve','margin','flank','topHeight'].includes(field))reshapeEye=true;
  if(poseFrame)return;
  poseFrame=requestAnimationFrame(paintPose);
}
function paintPose(){
  poseFrame=0;
  if(drag?.art){
    const key=drag.key,art=activeArt(key);
    if(!art || project.groupOutlines?.[outlineGroup()]){renderStage();return;}
    // Keep decoded SVGs mounted during a drag, including the hair mask.
    const selector=key==='hairshine'?'#studio-custom-hair-light':'[data-artwork="'+key+'"] image[data-art-target]';
    for(const image of character.querySelectorAll(selector))image.setAttribute('transform',new DOMMatrix(art.mount).toString());
    drawArtworkHandles(key,true);
    return;
  }
  if(editingArtwork()){renderStage();syncNumbers();return;}
  if(interactive){renderStage();syncNumbers();return;}
  if(singleFeature()){
    character.querySelector('[data-category="'+eyeStep+'"]')?.setAttribute('transform',noseTransform(project[eyeStep]));
    syncNumbers();return;
  }
  if(drag?.action==='contour'){
    if(category==='eyes')refreshEyes();
    else if(drag.link)refreshHairStage(drag.link.keys);
    else renderStage();
    return;
  }
  if(!selection()){renderStage();syncNumbers();return;}
  if(category==='eyes'){
    const rebuild=reshapeEye || ['iris','upper','white'].includes(eyeStep);
    reshapeEye=false;
    for(const side of activeSides()){
      const eye=stage.querySelector('[data-eye="'+side+'"]');
      if(!eye)continue;
      if(eyeStep==='place'){
        eye.setAttribute('transform',pose(category,shapeFor(selection(),side),editsFor(selection(),side)).toString());
      }else if(!rebuild){
        const key=eyeKey(side),part=currentEyePart(key),node=eye.querySelector('[data-piece="'+key+'"]');
        if(!node)continue;
        const transform=pose('eyes',part.shape,part.edit).toString();
        node.setAttribute('transform',transform);
        const oldShine=eye.querySelector('[data-eye-shine]');
        if(oldShine && eyeStep==='shine'){
          const shine=drawEyeShine(part,side,currentEyePart(side+'-upper'));
          shine.setAttribute('clip-path',oldShine.getAttribute('clip-path'));
          enableShinePick(shine);
          oldShine.replaceWith(shine);
        }
      }else{
        const key=eyeKey(side);
        const updated=(drawEyeLayer || drawEyes)(selection(),catalog,project.edits[selection()] || {},[scope==='piece'?key:side],project.hairColor,project.hiddenFeatures,'',lidColor());
        updated.querySelector('[data-piece="'+key+'"]')?.setAttribute('data-current-layer','');
        if(eyeStep==='shine' || eyeStep==='iris')enableShinePick(updated.querySelector('[data-eye-shine]'));
        eye.replaceWith(updated.firstElementChild);
      }
    }
    if(!irisFinish())drawHandles(true);
    syncNumbers();return;
  }
  if(category==='skin'){
    renderStage();syncNumbers();return;
  }

  const group=stage.querySelector('#studio-'+category);
  if(!group)return;
  if(piece===hairGroup){
    const transform=groupPose(category,selection()).toString();
    group.setAttribute('transform',transform);
    character.querySelector(':scope > [data-edit-overlay]')?.setAttribute('transform',headTransform().multiply(groupPose(category,selection())).toString());
  }else for(const key of pairedKeys()){
    const transform=pose(category,shapeFor(selection(),key),editsFor(selection(),key)).toString();
    hairNodes.get(key)?.setAttribute('transform',transform);
    group.querySelector('[data-edge="'+key+'"]')?.setAttribute('transform',transform);
    selectedContours.get(key)?.setAttribute('transform',transform);
  }
  if(!drag)refitHair();
  drawHandles(true);syncNumbers();
}
function refitHair(){
  if(scope!=='all' || !isHair(category) || camera)return;
  standing=standingBounds(character,project.figure);
  applyCamera();
}

function visibleRotation(point){
  const area=stage.getBoundingClientRect(),pad=matchMedia('(pointer:coarse)').matches?22:13;
  return new DOMPoint(Math.max(area.left+pad,Math.min(area.right-pad,point.x)),Math.max(area.top+pad,Math.min(area.bottom-pad,point.y)));
}
function placeFlip(rotation,flipped,apply,deletable=false){
  const button=$('flipSelection'),area=stage.getBoundingClientRect(),board=button.parentElement.getBoundingClientRect();
  if(!deletable && portrait.matches && isHair(category) && piece!==hairGroup){
    const {top,right}=hairToolCorner(board);
    button.hidden=false;
    button.style.left=(right-21)+'px';
    button.style.top=(top+19)+'px';
    button.setAttribute('aria-pressed',String(flipped));
    button.onclick=apply;
    return;
  }
  const touch=matchMedia('(pointer:coarse)').matches;
  const gap=touch?41:31,radius=touch?20:16,spacing=radius*2+5;
  // Keep flip closest to the rotation grip, with delete on the outside.
  const room=gap+radius+(deletable?spacing:0);
  const side=rotation.x-area.left>=room || rotation.x-area.left>area.right-rotation.x?-1:1;
  const center=rotation.x+side*gap;
  const y=Math.max(area.top+radius,Math.min(area.bottom-radius,rotation.y))-board.top;
  button.hidden=rotation.y<area.top-4 || rotation.y>area.bottom+4 || center<area.left || center>area.right;
  button.style.left=(center-board.left)+'px';
  button.style.top=y+'px';
  if(deletable && !button.hidden){
    const remove=$('deleteFigureLayer'),x=center+side*spacing;
    const fits=x-radius>=area.left && x+radius<=area.right;
    remove.hidden=false;
    remove.style.left=((fits?x:center)-board.left)+'px';
    remove.style.top=(fits?y:y+(y>board.height/2?-spacing:spacing))+'px';
  }
  button.setAttribute('aria-pressed',String(flipped));
  button.onclick=apply;
}
// Keep the canvas shortcuts and the inspector on the same actions and undo stack.
function placeEditRail(editing,trim=false){
  const rail=$('editRail'),mode=$('canvasMode'),add=$('canvasAddPin'),remove=$('canvasRemovePin');
  const board=stage.parentElement.getBoundingClientRect(),area=stage.getBoundingClientRect();
  const tools=$('hairPairTools').parentElement.getBoundingClientRect();
  const name=editing?'宽高旋转':trim?'调端点':'调轮廓';
  mode.querySelector('span').textContent=name;
  mode.setAttribute('aria-label','切换到'+name);
  rail.classList.toggle('editing',editing);
  rail.hidden=false;
  add.hidden=remove.hidden=!editing || trim;
  if(figureMode()){
    add.removeAttribute('aria-pressed');
    add.disabled=false;
    remove.disabled=!!$('figurePanel').querySelector('.node-tools button:last-child:disabled');
  }else{
    add.setAttribute('aria-pressed',$('addContourPoint').getAttribute('aria-pressed') || 'false');
    add.disabled=$('addContourPoint').disabled;
    remove.disabled=$('deleteContourPoint').disabled;
  }
  const right=portrait.matches?tools.right:Math.min(area.right-8,tools.right);
  rail.classList.toggle('compact',area.bottom-Math.max(area.top+5,tools.bottom+6)<(isHair(category)?220:136));
  rail.style.left=(right-board.left-rail.offsetWidth)+'px';
  rail.style.top=(Math.max(area.top+5,tools.bottom+6)-board.top)+'px';
}
$('canvasMode').onclick=()=>{
  const next=$('editRail').classList.contains('editing')?'transform':'contour';
  if(portrait.matches && workspaceMode!=='adjust')switchWorkspace('adjust');
  $('drawerContent').scrollTop=$('inspector').scrollTop=0;
  const toggle=figureMode()?$('figurePanel').querySelector('[data-figure-mode="'+next+'"]'):$('toggleContour');
  toggle?.click();
};
$('canvasAddPin').onclick=()=> (figureMode()?$('figurePanel').querySelector('.node-tools button:first-child'):$('addContourPoint'))?.click();
$('canvasRemovePin').onclick=()=> (figureMode()?$('figurePanel').querySelector('.node-tools button:last-child'):$('deleteContourPoint'))?.click();
function hairToolCorner(board){
  const tools=$('hairPairTools').parentElement.getBoundingClientRect();
  const rail=$('editRail');
  const top=rail.hidden?tools.bottom+6:rail.getBoundingClientRect().bottom+4;
  return {right:tools.right-board.left,top:top-board.top};
}
function placePieceTools(x,y){
  const tools=$('pieceTools'),board=stage.parentElement.getBoundingClientRect(),area=stage.getBoundingClientRect();
  tools.hidden=false;
  if(portrait.matches && isHair(category)){
    const {top,right}=hairToolCorner(board);
    const y=top+($('flipSelection').hidden?0:42);
    // On short phones leave the bottom view controls free.
    const pair=$('hairPairTools').getBoundingClientRect();
    const onLeft=y+tools.offsetHeight>area.bottom-board.top && pair.height>0 && pair.bottom+tools.offsetHeight+4<=area.bottom;
    tools.style.left=(onLeft?pair.left-board.left:right-tools.offsetWidth)+'px';
    tools.style.top=(onLeft?pair.bottom+4-board.top:y)+'px';
    return;
  }
  const rail=phoneRail.matches && drawer==='library' && !matchMedia('(max-width:760px) and (min-height:511px)').matches;
  const limit=rail?$('drawerContent').getBoundingClientRect().left-board.left:board.width;
  const right=$('editRail').hidden?limit:Math.min(limit,$('editRail').getBoundingClientRect().left-board.left);
  tools.style.left=Math.max(3,Math.min(right-tools.offsetWidth-4,x-board.left+5))+'px';
  tools.style.top=Math.max(area.top-board.top,Math.min(area.bottom-board.top-tools.offsetHeight,y-board.top-tools.offsetHeight))+'px';
}
// Touch browsers can suppress the first button click after a captured canvas drag.
let afterTouchDrag=false,buttonTap=null;
document.addEventListener('touchstart',e=>{
  const button=e.target.closest('main button,header button,main .figure-layers > summary'),touch=e.touches[0];
  buttonTap=e.touches.length===1 && button && button.id!=='panelResize' && (afterTouchDrag || button.closest('#editRail,#pieceTools,#changeEdge,#flipSelection,#deleteFigureLayer'))?{button,touch}:null;
  afterTouchDrag=false;
},{passive:true});
document.addEventListener('touchcancel',()=>{buttonTap=null;});
document.addEventListener('touchend',e=>{
  const tap=buttonTap,end=e.changedTouches[0];buttonTap=null;
  if(!tap || tap.touch.identifier!==end.identifier || !e.cancelable)return;
  if(Math.hypot(tap.touch.clientX-end.clientX,tap.touch.clientY-end.clientY)>=9 ||
    !tap.button.contains(document.elementFromPoint(end.clientX,end.clientY)))return;
  e.preventDefault();tap.button.click();
},{passive:false});
let syncNumbers=()=>{};

let hairPaintFrame=0,gradientChanged=false;
function repaintHair(){
  hairPaintFrame=0;
  const refreshGradient=gradientChanged;gradientChanged=false;
  if(!isHair(category) || !selection())return;
  $('styles').style.setProperty('--hair-preview',project.hairColor);
  if(interactive || character.querySelector('[data-hair-linked]')){renderStage();return;}
  character.querySelector('[data-hair-base]')?.setAttribute('fill',project.hairColor);
  paintInheritedEyes(character,project.hairColor);
  const painter=drawing();
  let replaced=false;
  for(const [cat,id] of Object.entries(project.selected)){
    if(!id || !isHair(cat))continue;
    const group=character.querySelector('#studio-'+cat);
    for(const node of group?.querySelectorAll(':scope > [data-piece]') || []){
      const key=node.dataset.piece,color=hairColorFor(id,key);
      if(!refreshGradient && node.dataset.hairColor===color)continue;
      const replacement=painter.drawHair(cat,id,key,shapeFor(id,key),node);
      if(replacement===node)continue;
      replaced=true;
      if(cat!==category)replacement.setAttribute('pointer-events','none');
      node.replaceWith(replacement);
    }
  }
  if(!replaced)return;
  character.querySelectorAll(':scope > [data-edit-overlay],:scope > [data-handles]').forEach(n=>n.remove());
  decorateStage(false);
}
function toggleHairSplit(){
  remember();project.hairPieceColors=!project.hairPieceColors;
  if(workspaceMode==='color')$('gradientScope').value=project.hairPieceColors?'picked':'all';
  inspector();mobileUI.refresh();repaintHair();
}
$('mobileHairSplit').onclick=toggleHairSplit;
function renderColor(enabled,slot,shine){
  const row=$('colorTools');
  row.hidden=!enabled;
  row.replaceChildren();
  if(!enabled)return;
  const field=shine?'shineColor':'color',edit=currentEdit(),hair=isHair(category);
  const colorKey=hair && piece===hairGroup?hairKeys(selection()).find(k=>editsFor(selection(),k).visible ?? !shapeFor(selection(),k).optional) || piece:piece;
  // The global picker must always edit the unmodified dye, even on a tail.
  const hairInputColor=()=>project.hairPieceColors?hairColorFor(selection(),colorKey):project.hairColor;
  const value=hair?hairInputColor():singleFeature() && eyeStep==='mouth'?mouthColor(project):edit[field] || (category==='eyes' && eyeStep==='lid'?lidColor():category==='eyes' && matchesHair(piece)?eyeInk(piece,project.hairColor,edit):shine?'#ffffff':edit.irisArt===arcIris?'#9c9c9c':baseColor(slot));
  const name=shine?'高光':category==='eyes'?(eyeStep==='art'?'眼珠':steps[eyeStep]):project.hairPieceColors?'发片':'头发';
  const picker=document.createElement('label'),input=document.createElement('input');
  picker.textContent=name+'颜色';input.type='color';input.value=value;input.setAttribute('aria-label','自定义'+name+'颜色');
  picker.append(input);row.append(picker,makePickButton(name+'颜色',hex=>{input.value=hex;input.dispatchEvent(new Event('change',{bubbles:true}));}));
  if(hair){
    input.dataset.hairColor='';
    row.append(button('发片分色',project.hairPieceColors,toggleHairSplit));
    $('mobileHairSplit').setAttribute('aria-pressed',String(project.hairPieceColors));
  }
  let session={};
  const apply=hex=>{
    if(hair && !project.hairPieceColors){
      if(project.hairColor!==hex){remember();project.hairColor=hex;}
    }else if(hair && piece===hairGroup){
      transaction(()=>hairKeys(selection()).forEach(k=>writeEdit(selection(),k,field,hex)));
    }else setEdit(field,hex);
    input.value=hex;
    for(const swatch of row.querySelectorAll('[data-hex]'))swatch.setAttribute('aria-pressed',String(swatch.dataset.hex===hex));
    if(hair){if(!hairPaintFrame)hairPaintFrame=requestAnimationFrame(repaintHair);}
    else if(category==='eyes' && !faceChoice())refreshEyes();
    else renderStage();
  };
  input.oninput=()=>{const old=gesture;gesture=session;try{apply(input.value);}finally{gesture=old;}};
  input.onchange=()=>{if((hair?hairInputColor():currentEdit()[field])!==input.value)apply(input.value);session={};};
  input.onclick=()=>{session={};};
  for(const [label,hex] of [['墨黑','#000000'],['栗棕','#794b3c'],['湖蓝','#547e9b'],['苔绿','#708769'],['灰紫','#967da4'],...(hair?[frostHairColor]:[]),['纯白','#ffffff'],['樱粉','#f7a8c4'],['莓红','#ab536b'],['奶黄','#fce49c'],['薄荷','#9fe3d2']]){
    const swatch=button('',hex===value,()=>apply(hex));
    swatch.dataset.hex=hex;swatch.style.setProperty('--swatch',hex);
    swatch.title=label;
    swatch.setAttribute('aria-label',name+'颜色 · '+label);row.append(swatch);
  }
}
function canEditContour(key){
  return isHair(category)?key!==hairGroup && !multiMode:category==='eyes' && eyeContour(key);
}
const pointsFor=k=>contourHandles(shapeFor(selection(),k),editsFor(selection(),k),k);
const focusedContourKey=()=>category==='eyes' && eyeSide==='both' && pointKey===eyeKey('right') && currentEyePart(pointKey).visible?pointKey:piece;
const contourContext=()=>[category,selection(),piece,category==='eyes'?eyeSide:''].join('/');
function hairSymmetry(pieceKey=piece,id=selection()){
  const slots=project.edits[id];
  const capture=key=>({key,shape:shapeFor(id,key),edit:{...editsFor(id,key)}});
  const a=capture(pieceKey),other=availableTwin(id,pieceKey);
  const b=other?capture(other):a;
  const reversed=key=>Boolean(mirroredHair(id,key))!==Boolean(editsFor(id,key).flipX);
  const reflected=!!other && reversed(pieceKey)!==reversed(other);
  // The middle of an isolated ear lock is not the character's axis.
  const available=Boolean(other || !oppositeHair[a.shape.kind]);
  const sameSource=(a.edit.source || id)===(b.edit.source || id);
  const automatic=peerOf(slots,pieceKey) || (!twinOf(slots,pieceKey) && sameSource && !reflected && symmetricOutline(a.shape,b.shape));
  const active=available && (a.edit.contourSymmetry ?? Boolean(automatic));
  return {active,available,other,reflected,parts:active?[a,b]:[a],keys:active && other?[pieceKey,other]:[pieceKey]};
}
function activeHairKeys(){
  return contourMode && isHair(category) && canEditContour(piece)?hairSymmetry().keys:pairedKeys();
}
const contourTargets=()=>category==='eyes'?activeSides().map(eyeKey).filter(k=>currentEyePart(k).visible):activeHairKeys();
function writePins(changes){
  for(const [k,nodes] of changes)writeEdit(selection(),k,'contourNodes',nodes);
}
function moveContourPoints(key,index,states,dx,dy,link){
  if(isHair(category)){
    const {parts,reflected}=link || hairSymmetry();
    for(const [k,points] of dragPins(parts,index,dx,dy,reflected)){
      const field=editsFor(selection(),k).contourNodes?'contourNodes':'contour';
      writeEdit(selection(),k,field,field==='contour' && !points.some(([x,y])=>x || y)?null:points);
    }
    return;
  }
  const id=pointsFor(key)[index]?.id;
  for(const [k,edit] of states){
    const i=pointsFor(k).findIndex(n=>n.id===id);
    if(i<0)continue;
    const clamp=v=>Math.max(-180,Math.min(180,v));
    if(edit.contourNodes){
      const nodes=edit.contourNodes.map((n,j)=>j===i?{...n,dx:clamp(n.dx+(k===key?dx:-dx)),dy:clamp(n.dy+dy)}:n);
      writeEdit(selection(),k,'contourNodes',nodes);continue;
    }
    const points=edit.contour?.map(p=>[...p]) || Array.from({length:isHair(category)?4:3},()=>[0,0]);
    const [x,y]=points[i];
    points[i]=[Math.max(-180,Math.min(180,x+(k===key?dx:-dx))),Math.max(-180,Math.min(180,y+dy))];
    if(points[i][0]!==x || points[i][1]!==y || editsFor(selection(),k).contour)
      writeEdit(selection(),k,'contour',points.some(p=>p[0] || p[1])?points:null);
  }
}
function contourInspector(){
  const visible=canEditContour(piece) && (category==='eyes'?currentEyePart(piece).visible:currentEdit().visible ?? !shapeFor(selection(),piece).optional);
  $('contourTools').hidden=!visible;
  if(!visible){addingPointTo='';return;}
  const key=focusedContourKey(),baseNames=isHair(category)?['发根','左侧','右侧','发梢']:['左端','中点','右端'];
  const nodes=pointsFor(key);
  const names=nodes.map(({id})=>id[0]==='n'?'自定点 '+id.slice(1):baseNames[key.startsWith('right-')?2-Number(id.slice(1)):Number(id.slice(1))]);
  pointIndex=Math.min(pointIndex,names.length-1);
  $('toggleTransform').setAttribute('aria-pressed',String(!contourMode));
  $('toggleContour').setAttribute('aria-pressed',String(contourMode));
  const symmetry=isHair(category)?hairSymmetry():null;
  const toggle=$('contourSymmetry');
  toggle.hidden=!symmetry?.available;
  if(symmetry){
    toggle.setAttribute('aria-pressed',String(symmetry.active));
    toggle.querySelector('span').textContent=symmetry.active?'开':'关';
  }
  $('contourNudges').hidden=!contourMode;
  $('contourEditActions').hidden=!contourMode;
  if(addingPointTo!==contourContext() || !contourMode)addingPointTo='';
  $('addContourPoint').setAttribute('aria-pressed',String(Boolean(addingPointTo)));
  const targets=contourTargets().map(pointsFor);
  $('addContourPoint').disabled=targets.some(list=>list.length>=maxContourNodes);
  $('deleteContourPoint').disabled=symmetry?!removePins(symmetry.parts,pointIndex,symmetry.reflected):targets.some(list=>list.length<=2 && list.some(n=>n.id===nodes[pointIndex]?.id));
  // On a whole piece, a pair of inserted pins is one editable choice.
  // Retain the actual side touched so directional nudges follow that hand.
  const paired=symmetry?.active && !symmetry.other;
  const options=[],seen=new Set();
  let pairNumber=0;
  for(const [i,name] of names.entries()){
    if(seen.has(i))continue;
    const mate=paired && nodes[i].id.startsWith('n')?contourMate(...symmetry.parts,i,false):-1;
    const linked=mate!==i && mate>=0 && nodes[mate].id.startsWith('n') && contourMate(...symmetry.parts,mate,false)===i;
    if(linked)seen.add(mate);
    const value=linked && mate===pointIndex?mate:i;
    const label=paired && nodes[i].id.startsWith('n')?'自定点 '+(++pairNumber):name;
    options.push(new Option(linked?label+' · 对称':label,String(value)));
  }
  $('contourPoint').replaceChildren(...options);$('contourPoint').value=String(pointIndex);
}
$('contourSymmetry').onclick=toggleHairSymmetry;
$('toggleTransform').onclick=()=>{if(contourMode)$('toggleContour').click();};
$('toggleContour').onclick=()=>{contourMode=!contourMode;handlesVisible=true;contourInspector();renderStage();};
$('addContourPoint').onclick=()=>{
  addingPointTo=addingPointTo?'':contourContext();
  if(addingPointTo)message('点击轮廓边缘可添加控制点，按住可直接拖动');
  handlesVisible=true;contourInspector();renderStage();
};
$('deleteContourPoint').onclick=()=>{
  const id=pointsFor(focusedContourKey())[pointIndex]?.id;
  transaction(()=>{
    if(isHair(category)){
      const {parts,reflected}=hairSymmetry(),changes=removePins(parts,pointIndex,reflected);
      if(changes)writePins(changes);
      return;
    }
    for(const k of contourTargets()){
      const nodes=editableNodes(shapeFor(selection(),k),editsFor(selection(),k),k);
      if(nodes.length>2 && nodes.some(n=>n.id===id))writeEdit(selection(),k,'contourNodes',nodes.filter(n=>n.id!==id));
    }
  });
  addingPointTo='';pointIndex=Math.max(0,pointIndex-1);handlesVisible=true;contourInspector();renderStage();
};
function insertContourAt(key,point){
  if(isHair(category)){
    const {parts,reflected}=hairSymmetry(),changes=addPins(parts,point,reflected);
    if(!changes){message('此处已有控制点，或空位不足');return -1;}
    const index=pointsFor(key).length;
    writePins(changes);
    addingPointTo='';
    return index;
  }
  const shape=shapeFor(selection(),key),[l,t,r,b]=shape.bounds;
  const changes=[];
  // Reserve IDs on both eyes even when adding to just one, so unrelated
  // single-eye points never become partners when linking is switched back on.
  const all=category==='eyes'?['left','right'].map(eyeKey):[key];
  const used=new Set(all.flatMap(k=>(editsFor(selection(),k).contourNodes || []).map(n=>n.id)));
  let serial=1;while(used.has('n'+serial))serial++;
  for(const k of contourTargets()){
    const target=shapeFor(selection(),k),[L,T,R,B]=target.bounds;
    const coords=k===key?[point.x,point.y]:[R-(point.x-l)/(r-l)*(R-L),T+(point.y-t)/(b-t)*(B-T)];
    const nodes=editableNodes(target,editsFor(selection(),k),k);
    const node=nearestContour(target,nodes,coords);
    if(nodes.length>=maxContourNodes || nodes.some(p=>p.ring===node.ring && Math.min(Math.abs(p.at-node.at),1-Math.abs(p.at-node.at))<.0001)){
      message('此处已有控制点，请稍微移开');return -1;
    }
    changes.push([k,[...nodes,{...node,id:'n'+serial}]]);
  }
  for(const [k,nodes] of changes)writeEdit(selection(),k,'contourNodes',nodes);
  addingPointTo='';return pointsFor(key).length-1;
}
$('contourPoint').onchange=()=>{pointIndex=Number($('contourPoint').value);handlesVisible=true;contourInspector();renderStage();};
$('contourNudges').onclick=e=>{
  const button=e.target.closest('button[data-offset]');if(!button)return;
  const key=focusedContourKey(),keys=contourTargets();
  transaction(()=>moveContourPoints(key,pointIndex,keys.map(k=>[k,editsFor(selection(),k)]),...button.dataset.offset.split(',').map(Number)));
  handlesVisible=true;renderStage();
};
function mirroredHair(id,key){
  const frame=editsFor(id,key).mirrorFrame;
  return frame && frame[0]*frame[3]<frame[1]*frame[2];
}
function hairLabel(id,key,kind){
  const name=mirroredHair(id,key)?'镜像片':labels[kind] || '所选发片';
  return name+(isExtra(key)?' · '+key.slice(6):'');
}
function renderNudges(fields,slot){
  const options=fields.filter(key=>key!=='curve' || category==='eyes' && !slot.assembly).map(key=>{
    const [title,min,max,initial,unit]=controls[key];
    const name=category==='eyes' && key==='height'?'高度':title;
    return {key,name,min:singleFeature()?-noseRange:min,max:singleFeature()?noseRange:max,initial,unit};
  });
  syncNumbers=addNudges($('adjustPart'),options,
    key=>currentEdit()[key] ?? controls[key][3],
    (key,value)=>{setEdit(key,value);renderStage();}
  ) || (()=>{});
}

function featureInspector(){
  $('inspector').hidden=featureUnavailable();
  if($('inspector').hidden)return;
  const key=eyeStep,name=steps[key],base=key==='mouth'?defaultMouth:defaultNose;
  for(const id of ['pieces','shineOrder','paint','contourTools'])$(id).hidden=true;
  $('source').parentElement.hidden=true;
  $('bodyOptions').replaceChildren();$('pieceOptions').replaceChildren();
  $('placement').hidden=false;
  $('dragHint').textContent='拖动'+name+'调整位置';
  const reset=button('还原'+name,false,()=>{
    if(['x','y','color'].every(k=>project[key][k]===base[k]))return;
    remember();project[key]={...project[key],x:base.x,y:base.y,color:base.color};renderPanel();renderStage();
  });
  reset.removeAttribute('aria-pressed');
  $('eyeCommands').replaceChildren(reset);
  renderColor(true);
  renderNudges(['x','y']);
}

function inspector() {
  if(singleFeature()){featureInspector();return;}
  if (!selection()){$('inspector').hidden=true;return;}

  const slots=shapes();
  if (!slots.some(s => s.key === piece)) piece = slots.find(s => s.key === 'center' || s.key === 'left-iris')?.key || slots[0].key;
  const pick=key=>{if(isHair(category)){selectHair(key);return;}piece=key;renderPanel();renderStage();};
  let keys = slots.map(s => s.key);
  if(keys.includes('center'))keys=['left','center','right'].filter(k=>keys.includes(k)).concat(keys.filter(k=>!['left','center','right'].includes(k)));
  $('pieces').hidden=category==='eyes' || isHair(category);
  if(isHair(category)){
    const colors=new Map(slots.map((s,i)=>[s.key,palette[i%palette.length]])),targets=new Set(hairTargets());
    const tabs=keys.map(k=>{
      if(k===hairGroup)return button('整组摆放',!multiMode && k===piece,()=>pick(k));
      const s=shapeFor(selection(),k),name=hairLabel(selection(),k,s.kind);
      const b=button(name,targets.has(k),()=>pick(k)),[l,t,r,bottom]=s.bounds;
      b.disabled=multiMode && !(editsFor(selection(),k).visible ?? !s.optional);
      if($('tints').checked)b.style.setProperty('--piece-color',colors.get(k));
      const thumb=svg('svg',{viewBox:[l,t,r-l,bottom-t].join(' '),'aria-hidden':true});
      const icon=svg('path',{d:s.path,fill:'currentColor','fill-rule':'evenodd'});
      if(mirroredHair(selection(),k))icon.setAttribute('transform','translate('+(l+r)+' 0) scale(-1 1)');
      thumb.append(icon);b.prepend(thumb);return b;
    });
    $('hairPieces').replaceChildren(...tabs);
    const worn=$('wornPieces'),oldScroll=worn.scrollLeft;
    worn.replaceChildren(...slots.filter(s=>s.key!==hairGroup && (editsFor(selection(),s.key).visible ?? !s.optional)).map(s=>{
      const name=hairLabel(selection(),s.key,s.kind);
      const b=button(name,targets.has(s.key),()=>pick(s.key));
      b.setAttribute('aria-label','选择在用'+name);return b;
    }));
    worn.scrollLeft=oldScroll;
    revealWornPiece();
    $('multi').setAttribute('aria-pressed',String(multiMode));
    $('hairSelection').querySelector('h2').textContent=multiMode?'已选 '+selectedKeys.size+' 片':'当前发片';
    renderHairGradients();
    if(multipleHairTargets()){$('inspector').hidden=true;return;}
  }else if(category!=='eyes')$('pieces').replaceChildren(...keys.map(k=>button(labels[k],k===piece,()=>pick(k))));
  $('inspector').hidden=false;
  const slot=shapeFor(selection(),piece), white=piece.endsWith('-white');
  contourInspector();
  const eye=category==='eyes';
  $('shineOrder').hidden=!eye || eyeStep!=='shine';
  if(!$('shineOrder').hidden){
    $('shineOrder').replaceChildren(...Object.entries({below:'睫毛下方',above:'睫毛上方'}).map(([value,name])=>
      button(name,activeSides().every(side=>(editsFor(selection(),side+'-iris').shineOrder || 'below')===value),()=>{
        setEdit('shineOrder',value);inspector();renderStage();
      })));
  }
  const compatible = items.filter(i => i.categoryKey === category && catalog[i.id].some(s => s.key === piece && !s.optional));
  $('source').replaceChildren(...compatible.map(i => new Option(i.name, i.id)));
  $('source').value = currentEdit().source || slot.origin || selection();
  $('source').parentElement.hidden = category==='eyes' || isHair(category);
  $('source').onchange = e => { setEdit('source', e.target.value); if(slot.optional)setEdit('visible',true); inspector();renderStage();worePart(); };
  $('pieceOptions').replaceChildren();
  const vectorShine=eye && eyeStep==='shine' && (Object.hasOwn(shineNames,currentEdit().shine) || Object.hasOwn(eyeLights,currentEdit().shine));
  const canColor=isHair(category) || (!slot.assembly && category!=='skin' && (!eye || eyeStep!=='shine' || vectorShine));
  renderColor(canColor,slot,vectorShine);
  if ((isHair(category) && piece!==hairGroup) || slot.optional || white) {
    const label=document.createElement('label'), visible=document.createElement('input');
    visible.type='checkbox';visible.checked=white?currentEyePart(piece).visible:(currentEdit().visible ?? !slot.optional);
    if(white && eyeSide==='both'){
      visible.indeterminate=currentEyePart('left-white').visible!==currentEyePart('right-white').visible;
      if(visible.indeterminate)visible.checked=false;
    }
    visible.onchange=()=>{setEdit('visible',visible.checked);if(isHair(category))updateHairControls();renderStage();};
    label.append(visible,white?' 显示眼白（跟随眼珠）':' 显示此片');$('pieceOptions').append(label);
  }
  if(isHair(category) && isExtra(piece)){
    const remove=document.createElement('button');remove.textContent='移除此片';
    remove.onclick=()=>{remember();detach(project.edits[selection()],piece);delete project.edits[selection()][piece];piece=hairGroup;renderPanel();renderStage();};
    $('pieceOptions').append(remove);
  }
  $('bodyOptions').replaceChildren();
  if (piece==='body') bodyOptions();
  if (category==='skin') {
    const template=document.createElement('button');
    template.textContent='下载'+labels[piece]+'底稿 PNG';
    // Skin pieces use the same painted paths as the other vector templates.
    template.onclick=()=>run(exportPieceTemplate);
    $('bodyOptions').append(template);
  }
  $('paint').hidden=eye || slot.assembly;
  if(eye)$('paint').open=irisFinish();
  if(isHair(category))$('inspectorTitle').textContent=categories[category]+' · '+(piece===hairGroup?'整组摆放':hairLabel(selection(),piece,slot.kind));
  const placing=category==='eyes' && eyeStep==='place';
  $('placement').hidden=!placing && (category==='eyes' || piece==='head');
  $('dragHint').textContent=isHair(category)?'拖动移位 · 侧边调宽 · 上下边调长 · 角点等比缩放':'拖动移位 · 拖白点缩放 · 拖实心点旋转';
  $('eyeCommands').replaceChildren();
  if(placing && eyeSide==='both') {
    for(const [text,delta] of [['收窄眼距',-2],['拉开眼距',2]]){
      $('eyeCommands').append(button(text,false,()=>{
        transaction(()=>activeSides().forEach(k=>writeEdit(selection(),k,'x',limit('x',(editsFor(selection(),k).x||0)+(k==='left'?-delta:delta)))));
        syncNumbers();renderStage();
      }));
    }
    $('eyeCommands').append(button('移除双眼',false,()=>choose(null)));
  }
  const fields=eye?(eyeStep==='shine'?['shineWidth','shineHeight','shineAngle',...(Object.hasOwn(shineNames,currentEdit().shine)?['shineCurve']:[]),'shineSize','shineIn','shineX','shineY']:eyeStep==='art'?[]:
    white?['topHeight','margin','flank','width','height','x','y','angle']:['width','height','angle','x','y',...(eyeStep==='iris'?['curve']:[])]):['width','height','x','y','angle'];
  renderNudges(fields,slot);
  const uploads=eye?[[eyeStep==='shine'?'highlight':'texture','自定义图片']]:[['texture','纹路'],['highlight','高光']];
  $('overlays').replaceChildren(...uploads.map(([field, name]) => {
    const row = document.createElement('div');
    row.className = 'overlay-row';
    row.textContent = eye?'':name;
    const label = document.createElement('label'), file = document.createElement('input');
    label.className = 'file-button';
    label.textContent = currentEdit()[field] ? '替换图片' : '加载自定义图片';
    Object.assign(file, {type:'file', accept:'.svg,image/svg+xml,image/png,image/jpeg,image/webp'});
    file.setAttribute('aria-label', '载入'+name+' SVG 或图片');
    file.onchange = () => run(async () => {
      const image = file.files[0];
      if (!image) return;
      const target=project,id=selection();
      const key=piece;
      const bounds=uploadKeys.map(k=>shapeFor(id,k).bounds);
      const data=await partImage(image,shapeFor(id,key).bounds);
      const original=bounds[uploadKeys.indexOf(key)];
      const layers=await Promise.all(uploadKeys.map(async(k,i)=>{
        if(k===key)return data;
        const [l,t,r,b]=original,[L,T,R,B]=bounds[i];
        if(isVector(data))return frameVector(data,[0,0,units,units],new DOMMatrix().translate((l+r+L+R)/2,(T+B-t-b)/2).scale(-1,1));
        const img=new Image();img.src=data;await img.decode();
        const canvas=document.createElement('canvas');canvas.width=canvas.height=units;
        const ctx=canvas.getContext('2d');ctx.translate((l+r+L+R)/2,(T+B-t-b)/2);ctx.scale(-1,1);
        ctx.drawImage(img,0,0);return canvas.toDataURL('image/png');
      }));
      if(target!==project)return;
      transaction(()=>uploadKeys.forEach((k,i)=>{
        writeEdit(id,k,field,layers[i]);
        if(field==='texture' && isHair(id.split('_')[0])){writeEdit(id,k,'textureFlow',!isVector(data));writeEdit(id,k,'textureTint',!isVector(data));writeEdit(id,k,'textureBounds',[...bounds[i]]);}
        if(field==='highlight')writeEdit(id,k,'shine','none');
        if(field==='texture' && k.endsWith('-iris'))writeEdit(id,k,'irisArt','none');
      }));
      inspector(); renderStage();worePart();
    });
    const uploadKeys=category==='eyes' && eyeSide==='both'
      ? activeSides().map(side=>piece.replace(/^(left|right)/,side))
      : [piece];
    label.append(file); row.append(label);
    if (currentEdit()[field]) {
      const remove = document.createElement('button');
      remove.textContent = '取下'; remove.onclick = () => { setEdit(field,null); inspector(); renderStage(); };
      row.append(remove);
    }
    if(field==='texture' && isHair(category) && currentEdit().texture && !isVector(currentEdit().texture)){
      row.classList.add('hair-texture-row');
      for(const [key,label] of [['textureFlow','顺着发片弯曲'],['textureTint','跟随发色']]){
        const toggle=document.createElement('label'),check=document.createElement('input');toggle.className='hair-texture-option';check.type='checkbox';check.checked=currentEdit()[key]===true;
        check.onchange=()=>{transaction(()=>{setEdit(key,check.checked);if(!currentEdit().textureBounds)setEdit('textureBounds',[...slot.bounds]);});renderStage();};toggle.append(check,label);row.append(toggle);
      }
    }
    return row;
  }));
  $('eyeUploads')?.remove();
  if(eye){
    const holder=document.createElement('div');holder.id='eyeUploads';
    holder.append(...$('overlays').children);
    if(white)$('pieceOptions').after(holder);
    else $('styles').prepend(holder);
  }
}

function bodyOptions() {
  const row=document.createElement('div'), label=document.createElement('label'), input=document.createElement('input');
  row.className='overlay-row';row.textContent='472 × 472 透明身体图';
  label.className='file-button';label.textContent='载入 PNG / SVG';input.type='file';input.accept='.svg,image/svg+xml,image/png';
  input.onchange=()=>run(async()=>{
    const file=input.files[0];if(!file)return;
    const target=project,id=selection(),svg=isSvgFile(file);
    let result='read';
    try{
      const data=svg?await vectorFile(file):await overlayPng(file);
      if(target!==project){result='cancelled';return;}
      result='apply';
      transaction(()=>{writeEdit(id,'body','bodyPng',data);writeEdit(id,'body','outfit',false);});inspector();renderStage();worePart();
      result='success';
    }finally{studioSignal(result,svg?'svg':'bitmap');}
  });
  label.append(input);row.append(label);
  if(currentEdit().bodyPng){
    const back=document.createElement('button');back.textContent='使用内置身体';
    back.onclick=()=>{remember();delete currentEdit().bodyPng;delete currentEdit().outfit;inspector();renderStage();};row.append(back);
  }
  $('bodyOptions').append(row);
}

const steps={combo:'整合',preset:'眼睛',iris:'眼珠',white:'眼白',upper:'上睫毛',lower:'下睫毛',lid:'眼皮',brow:'眉毛',art:'眼部贴图',shine:'高光',place:'整眼摆放',nose:'鼻子',mouth:'嘴巴'};
function setEyeStep(step,fromCanvas=false) {
  const whole=scope==='all' && !poseFrame && !drag && !editingArtwork();
  handlesVisible=fromCanvas;
  eyeStep=step;
  if(faceChoice(step) || stepHidden(step))workspaceMode='library';
  else if(noEyeStyles())workspaceMode='adjust';
  else if(workspaceMode!=='color' && !(workspaceMode==='adjust' && contourMode && eyeContour('left-'+step)))workspaceMode='library';
  if(overview() || stepHidden(step))scope='all';
  foldedShelves.eyes=false;drawer='styles';
  renderPanel();
  if(whole && !editingArtwork())refreshEyes();else renderStage();
  $('inspector').scrollTop=$('stylePanel').scrollTop=$('styles').scrollTop=$('drawerContent').scrollTop=0;
}
for(const [id,key] of [['hairBase','hairBase'],['rearHairLight','rearHairLight'],['gradientRearLight','rearHairLight']]){
  $(id).onchange=()=>{
    remember();
    project[key]=$(id).checked;
    refreshEditor();
  };
}

const featureKey=step=>step==='brow'?'brows':['nose','mouth','effects'].includes(step)?step:'eyes';
const currentFeatures=()=>eyeStep==='combo'?faceFeatures:[featureKey(eyeStep)];
function stepHidden(step){
  return project.hideFace===true || step!=='combo' && project.hiddenFeatures?.[featureKey(step)]===true;
}
function hideParts(keys,hidden){
  // A saved "hide all" has no individual flags. Expand it before showing one part.
  const flags=Object.fromEntries(faceFeatures.map(k=>[k,project.hideFace || !!project.hiddenFeatures?.[k]]));
  if(!keys.some(k=>flags[k]!==hidden))return;
  remember();
  for(const key of keys)flags[key]=hidden;
  setHiddenFeatures(project,flags);
  studioSignal(hidden?'hide':'show');
}
function chooseFeature(change,eyesOnly=false){
  handlesVisible=false;
  // Showing a hidden eye can also put its copy back above the fringe.
  const refresh=eyesOnly && !stepHidden(eyeStep) && selection() && !activeArt('eyes');
  transaction(change);
  if(lastStyle!==project.previousStyle){refreshEditor();return;}
  renderPanel();
  if(refresh && !stepHidden(eyeStep))refreshEyes();else renderStage();
}
function hideCurrent(){hideParts(currentFeatures(),true);}
$('restoreFeature').onclick=()=>chooseFeature(()=>hideParts(currentFeatures(),false));
$('eyeOverlay').onchange=()=>chooseFeature(()=>{
  remember();project.eyesOverHair=$('eyeOverlay').checked;
});
$('faceEffects').onchange=()=>chooseFeature(()=>hideParts(['effects'],!$('faceEffects').checked));

// Keep every button available to keyboard / previous-next navigation. The
// fixed-size cards can wait for their SVG until they reach the scroller.
const thumbnails=thumbnailQueue();
function mountStyles(cards){
  const grid=$('styles');
  // The eye inspector can insert its upload controls before the first card.
  if(cards.length && cards[0]?.parentNode===grid && cards.every(card=>card.parentNode===grid) &&
    grid.querySelectorAll(':scope > button').length===cards.length)return;
  thumbnails.reset();
  for(const [index,card] of cards.entries()){
    thumbnails.watch(card,index<4 || card.getAttribute('aria-pressed')==='true');
  }
  grid.replaceChildren(...cards);
}

// Keep these thumbnails tied to the saved artwork. Recolouring a current
// style must not repaint the original or share its SVG masks with the stage.
const legacyCards=new WeakMap();
const legacyHairSlots=['back2','back1','tuft','earhair','fronthair'];
function legacyThumbnail(key,old){
  const painter=legacyPreview(old),thumb=svg('svg',{'aria-hidden':'true'});
  if(key==='hair' || isHair(key)){
    if(old.hairHighlights && old.hairShineStyle==='custom'){
      const defs=painter.scene({scope:'part'}).querySelector('#studio-custom-hair-light')?.closest('defs');
      if(defs)thumb.append(defs);
    }
    for(const slot of legacyHairSlots){
      if(key==='hair' && slot==='earhair')thumb.append(svg('ellipse',{cx:238,cy:207,rx:146,ry:120,fill:defaultStudioSkin}));
      if(key!=='hair' && slot!==key)continue;
      const id=old.selected[slot],layers=artworkLayers(old.artwork?.[slot]);
      if(id && !layers.length)thumb.append(painter.drawHairLayer(slot,id));
      for(const {bounds:[x,y,r,b],mount,png} of layers){
        thumb.append(svg('image',{x,y,width:r-x,height:b-y,href:png,transform:new DOMMatrix(mount).toString()}));
      }
    }
  }else if(key==='nose')thumb.append(drawNose(old.nose.style,old.nose.color));
  else if(key==='mouth')thumb.append(painter.drawMouth(old.mouthStyle,old.mouth.color));
  else{
    thumb.append(painter.scene({scope:'part'}));
    if(key==='eyes')thumb.querySelectorAll('[data-category="mouth"],[data-category="nose"],[data-piece$="-brow"]').forEach(node=>node.remove());
  }
  isolatePetIds(thumb);
  thumb.style.cssText='position:fixed;visibility:hidden;pointer-events:none';
  document.body.append(thumb);
  let box;
  try{box=thumb.getBBox();}finally{thumb.remove();thumb.removeAttribute('style');}
  const pad=Math.max(box.width,box.height)*.06+2;
  thumb.setAttribute('viewBox',[box.x-pad,box.y-pad,box.width+2*pad,box.height+2*pad].join(' '));
  return thumb;
}
function legacyChoices(key){
  const old=project.legacyStyle;
  if(!old)return [];
  const available=slot=>{
    if(old.artwork?.[slot==='brows'?'eyes':slot]?.selected!=null)return false;
    if(isHair(slot))return !!old.selected[slot];
    if(old.hideFace || old.hiddenFeatures?.[slot])return false;
    if(slot==='nose')return old.nose.style!=='none';
    if(slot==='mouth')return old.mouthStyle!=='none';
    return !!old.selected.eyes;
  };
  const slots=key==='hair'?legacyHairSlots:key==='face'?['eyes','brows','mouth','nose']:[key];
  if(!slots.some(available))return [];
  if(!legacyCards.has(old))legacyCards.set(old,new Map());
  const cards=legacyCards.get(old);
  if(!cards.has(key)){
    const label=({hair:'整套发型',face:'五官',eyes:'眼睛',nose:'鼻子',mouth:'嘴巴'})[key] || categories[key];
    const card=button('',false,()=>wearLegacyStyle(key));
    card.className='artwork-choice';card.dataset.legacyStyle=key;
    card.title='旧版'+label+' · 导入';card.setAttribute('aria-label',card.title);
    const badge=document.createElement('span');badge.className='import-badge';badge.textContent='旧版·导入';
    card.append(badge);
    thumbnails.prepare(card,()=>card.prepend(legacyThumbnail(key,old)));
    cards.set(key,card);
  }
  const card=cards.get(key);
  card.setAttribute('aria-pressed',String(isWearingLegacyStyle(key)));
  return [card];
}

// Swatch art depends on the catalog, side and (for creases) upper lash.
// Retain just one grid, and never retain a previous project's click handlers.
let eyeGridKey='',eyePaletteKey='';
const eyeCards=new Map();
function eyeOption(side,id,label,active,onChoose,caption=label,preview){
  const upper=eyeStep==='lid'?currentEyePart(side+'-upper').source:'eyes_01';
  const key=side+'-'+eyeStep+'-'+upper;
  if(key!==eyeGridKey){eyeCards.clear();eyeGridKey=key;}
  let card=eyeCards.get(id);
  if(!card){
    card=button('',false,null);
    card.setAttribute('aria-label',label);
    const name=document.createElement('small');name.textContent=caption;
    if(id==='none')card.className='no-feature';
    else{
      const step=eyeStep;
      thumbnails.prepare(card,()=>card.prepend(preview?preview():eyeCard(catalog,side,step,id,upper,drawNose,drawMouth)));
    }
    card.append(name);
    eyeCards.set(id,card);
  }
  card.onclick=onChoose;
  if(card.getAttribute('aria-pressed')!==String(active))card.setAttribute('aria-pressed',String(active));
  return card;
}

// Keep the live head transform, fringe mask and remaining outfit mounted.
function refreshEyes(){
  const current=character.querySelector('#studio-eyes');
  if(!current || !selection() || interactive || scope!=='all' || activeArt('eyes')){renderStage();return;}
  if(!drag)feedback.stop();
  current.replaceWith((drawEyeLayer || drawEyes)(selection(),catalog,project.edits[selection()] || {},null,project.hairColor,project.hiddenFeatures,'',lidColor()));
  character.querySelectorAll(':scope > [data-handles]').forEach(n=>n.remove());
  decorateStage(false);
}

function noneCard(side,active,apply=hideCurrent){
  return eyeOption(side,'none','无',active,()=>{if(!active)chooseFeature(apply);});
}
function featureCards(styles,selected,draw,choose){
  const hidden=stepHidden(eyeStep),legacy=isWearingLegacyStyle(eyeStep);
  const cards=[noneCard('both',hidden || selected==='none'),...legacyChoices(eyeStep)];
  for(const [id,{name,bounds:[l,t,r,b]}] of Object.entries(styles)){
    const active=!legacy && !hidden && selected===id;
    cards.push(eyeOption('both',id,name,active,()=>{
      if(active)return;
      chooseFeature(()=>{
        hideParts(currentFeatures(),false);
        if(legacy || selected!==id){remember();useCurrentStyle(project,[eyeStep]);choose(id);}
      });
    },name,()=>{
      const thumb=svg('svg',{viewBox:[l-5,t-5,r-l+10,b-t+10].join(' '),'aria-hidden':'true'});
      thumb.append(draw(id));
      return thumb;
    }));
  }
  mountStyles(cards);
}

const eyeLayers=['iris','white','upper','lower','lid'];
function ensureEyeSelection(){
  if(activeArt('eyes')){remember();unwearArt('eyes');}
  if(selection())return;
  remember();project.selected.eyes='eyes_01';
  project.edits.eyes_01=Object.fromEntries(catalog.eyes_01.filter(p=>!p.assembly).map(p=>[p.key,{visible:false}]));
}
function renderEyePresets(){
  const combined=eyeStep==='combo',side=combined?'both':eyeSide;
  const presets=combined?facePresets:eyePresets;
  const edits=project.edits[selection()] || {};
  const custom=activeArt('eyes') || combined && activeArt('mouth');
  const hidden=stepHidden(eyeStep);
  const off=hidden || (!combined && !custom && (!selection() ||
    activeSides().every(s=>eyeLayers.every(kind=>!currentEyePart(s+'-'+kind).visible))));
  const sides=combined?['left','right']:activeSides();
  const hair=project.hairColor,lid=lidColor();
  // Reuse the grid across selections, invalidating only for palette changes.
  const colors=[hair,lid];
  for(const s of sides){
    for(const kind of [...eyeLayers,'brow']){
      const edit=edits[s+'-'+kind];
      colors.push(edit?.color,edit?.shineColor,edit?.followHair);
    }
  }
  const paletteKey=colors.join('|');
  if(eyePaletteKey!==paletteKey){eyeCards.clear();eyePaletteKey=paletteKey;}
  const cards=[noneCard(side,off,()=>{
    if(side==='both'){hideCurrent();return;}
    ensureEyeSelection();
    for(const kind of eyeLayers)writeEdit(selection(),side+'-'+kind,'visible',false);
  })];
  const key=combined?'face':'eyes';
  if(side==='both')cards.push(...legacyChoices(key));
  const matchable=!off && !custom && !!selection() && !isWearingLegacyStyle(key) &&
    (!combined || !['iris','brow','nose','mouth'].some(stepHidden));
  for(const [i,preset] of presets.entries()){
    const name=combined?preset.name:preset[0];
    const parts=Object.assign({},...sides.map(k=>presetParts(preset,k,edits)));
    const selected=matchable && (!combined || project.mouthStyle===preset.mouth && project.nose.style===preset.nose) &&
      Object.entries(parts).every(([key,part])=>{
        const old=edits[key];
        return old && Object.keys(old).length===Object.keys(part).length &&
          Object.entries(part).every(([field,value])=>old[field]===value);
      });
    cards.push(eyeOption(side,i,(combined?'整合 ':'眼睛预设 ')+name,selected,()=>{
      if(selected)return;
      chooseFeature(()=>{
        remember();
        useCurrentStyle(project,combined?['eyes','nose','mouth']:['eyes']);
        ensureEyeSelection();
        // A separate decision to hide face effects survives a new preset.
        hideParts(combined && !project.hideFace?['eyes','brows','nose','mouth']:currentFeatures(),false);
        Object.assign(project.edits[selection()] ??= {},parts);
        if(combined){
          unwearArt('mouth');
          project.mouthStyle=preset.mouth;
          project.nose={...project.nose,style:preset.nose};
        }
      },!combined);
      if(combined)studioSignal('preset-face');
    },name,()=>eyeCard(catalog,side,combined?'combo':'preset',i,'eyes_01',drawNose,drawMouth,{parts,hair,lid})));
  }
  $('styleTitle').textContent=(combined?'五官预设':'眼睛预设')+' · '+(cards.length-1)+' 款';
  mountStyles(cards);
}

function eyePanel() {
  const side=workingSide(),hidden=stepHidden(eyeStep);
  piece=faceChoice()?'left-iris':eyeKey(side);
  $('eyeSides').replaceChildren(...Object.entries({both:'双眼联动',left:'画面左眼',right:'画面右眼'}).map(([k,name])=>
    button(name,k===eyeSide,()=>{eyeSide=k;setEyeStep(eyeStep);})));
  $('eyeSteps').replaceChildren(...Object.entries(steps).map(([k,name])=>button(name,k===eyeStep,()=>setEyeStep(k))));
  $('faceTools').hidden=eyeStep!=='combo';
  $('eyeOverlay').checked=project.eyesOverHair!==false;
  $('faceEffects').checked=!stepHidden('effects');
  $('restoreFeature').hidden=!hidden;
  $('restoreFeature').textContent=eyeStep==='combo'?'恢复原有五官':'恢复原来的'+({eyes:'眼睛',brows:'眉毛',mouth:'嘴巴',nose:'鼻子'})[featureKey(eyeStep)];
  if(hidden || overview())$('eyeUploads')?.remove();
  $('stylePanel').hidden=noEyeStyles() && !hidden;
  $('styleTitle').textContent=steps[eyeStep]+'款式';
  if(noEyeStyles()){mountStyles([]);return;}
  if(overview()){renderEyePresets();return;}
  if(eyeStep==='nose'){
    featureCards(noseStyles,project.nose.style,drawNose,id=>{project.nose={...project.nose,style:id};});
    return;
  }
  if(eyeStep==='mouth'){
    featureCards(mouthStyles,activeArt('mouth')?null:project.mouthStyle,drawMouth,id=>{
      unwearArt('mouth');project.mouthStyle=id;
    });
    return;
  }
  if(irisFinish()){renderEyeFinishes(side);return;}
  const off=hidden || (!activeArt('eyes') && (!selection() || activeSides().every(k=>!currentEyePart(k+'-'+eyeStep).visible)));
  const swatches=[noneCard(side,off,()=>{
    if(eyeStep==='brow' && eyeSide==='both'){hideCurrent();return;}
    ensureEyeSelection();
    for(const k of activeSides())writeEdit(selection(),k+'-'+eyeStep,'visible',false);
  })];
  for(const item of items.filter(i=>i.categoryKey==='eyes')){
    if(!catalog[item.id].some(s=>s.key===piece))continue;
    const selected=!hidden && !activeArt('eyes') && selection() && activeSides().every(k=>{
      const layer=currentEyePart(k+'-'+eyeStep);
      return layer.visible && layer.source===item.id;
    });
    const b=eyeOption(side,item.id,steps[eyeStep]+' '+item.name,Boolean(selected),()=>chooseFeature(()=>{
      hideParts(currentFeatures(),false);
      ensureEyeSelection();
      for(const k of activeSides()){
        const key=k+'-'+eyeStep;
        writeEdit(selection(),key,'source',item.id);
        writeEdit(selection(),key,'visible',true);
      }
    },true),item.name);
    swatches.push(b);
  }
  mountStyles(swatches);
}

function renderEyeFinishes(side){
  const art=eyeStep==='art',field=art?'irisArt':'shine';
  const choices=art?[arcIris]:[...Object.keys(eyeLights).filter(key=>key!=='sully'||items.some(item=>item.id==='eyes_sully')),...Object.keys(shineNames)];
  const buttons=['none',...choices].map(code=>{
    const name=code==='none'?'无':art?'三段弧纹':eyeLights[code]?.name || shineNames[code] || '高光 '+code;
    const active=stepHidden(eyeStep)?code==='none':!activeArt('eyes') && activeSides().every(k=>!editsFor(selection(),k+'-iris')[art?'texture':'highlight'] && (editsFor(selection(),k+'-iris')[field] || 'none')===code);
    const b=eyeOption(side,code,name,active,()=>{
      if(!selection() || active)return;
      chooseFeature(()=>{
        hideParts(['eyes'],false);
        ensureEyeSelection();
        activeSides().forEach(k=>{writeEdit(selection(),k+'-iris',field,code);writeEdit(selection(),k+'-iris',art?'texture':'highlight',null);});
      },true);
    },art?name:eyeLights[code]?.name || shineNames[code] || code);
    b.disabled=!selection();
    return b;
  });
  mountStyles(buttons);
}
function insertHair(source,kind,copy,offset){
  const id=selection() || shelfHair().find(i=>i.categoryKey===category).id;
  remember();
  const slots=project.edits[id] ??= {};
  if(!selection()){
    project.selected[category]=id;
    for(const key of hairKeys(id))(slots[key] ??= {}).visible=false;
  }
  let n=1;while(slots['extra-'+n])n++;
  const key='extra-'+n;
  slots[key]={...copy,source,shapeKey:kind,visible:true};
  if(copy){
    delete slots[key].pairedWith;
    delete slots[key].pairPaused;
    slots[key].x=(copy.x || 0)+offset.x;
    slots[key].y=(copy.y || 0)+offset.y;
  }
  return key;
}
function addHair(source,kind){
  handlesVisible=true;
  $('inspector').scrollTop=0;
  const hadBase=Boolean(selection());
  stopMulti();piece=insertHair(source,kind);
  if(!hadBase){renderPanel();renderStage();}
  else{updateHairControls();refreshHairStage(piece);}
  worePart();
}
const oppositeHair={left:'right',right:'left','root-left':'root-right','root-right':'root-left',
  'side-left':'side-right','side-right':'side-left','wisp-left':'wisp-right','wisp-right':'wisp-left'};
function availableTwin(id,key){
  const slots=project.edits[id],bound=twinOf(slots,key);
  const visible=k=>{
    const shape=shapeFor(id,k);
    return shape && (slots?.[k]?.visible ?? !shape.optional);
  };
  if(bound)return visible(bound)?bound:null;
  const kind=k=>slots?.[k]?.shapeKey || k;
  const opposite=oppositeHair[kind(key)];
  if(!opposite)return null;
  // Native pairs keep priority. Extra pieces use generated IDs, so match
  // their original source and side, never a random duplicate on that side.
  const native=oppositeHair[key];
  if(native && kind(native)===opposite && visible(native) && !twinOf(slots,native))return native;
  const source=slots?.[key]?.source || id;
  const matches=hairKeys(id).filter(k=>{
    if(twinOf(slots,k) || (slots?.[k]?.source || id)!==source || !visible(k))return false;
    if(!isExtra(k) && oppositeHair[k] && visible(oppositeHair[k]) && !twinOf(slots,oppositeHair[k]))return false;
    return kind(k)===kind(key) || kind(k)===opposite;
  });
  return matches.length===2 && matches.includes(key)?matches.find(k=>kind(k)===opposite) || null:null;
}
function syncMirrorTools(){
  const id=selection();
  if(!handlesVisible || multiMode || piece===hairGroup || !id ||
    !(currentEdit().visible ?? !shapeFor(id,piece)?.optional))return;
  const {active,available,other}=hairSymmetry(),bind=$('hairMirror');
  $('mirrorCopy').hidden=contourMode || Boolean(active && other);
  $('hairPairTools').hidden=!available && $('mirrorCopy').hidden;
  bind.hidden=!available;
  bind.querySelector('span').textContent=active?'左右对称 开':'左右对称 关';
  bind.title=other?'开关联动，保留左右两片的当前位置':'从中心向两侧调整宽度和轮廓';
  bind.setAttribute('aria-pressed',String(active));
}
function pairHair(id,a,b){
  const slots=project.edits[id] ??= {};
  detach(slots,a);detach(slots,b);
  (slots[a] ??= {}).pairedWith=b;
  (slots[b] ??= {}).pairedWith=a;
  delete slots[a].contourSymmetry;
  delete slots[b].contourSymmetry;
}
function toggleHairSymmetry(){
  const id=selection(),{active,available,other}=hairSymmetry();
  if(!available)return;
  if(other){
    remember();
    pairHair(id,piece,other);
    const slots=project.edits[id];
    if(active)slots[other].pairPaused=slots[piece].pairPaused=true;
  }else writeEdit(id,piece,'contourSymmetry',!active);
  handlesVisible=true;
  refreshEditor();stage.focus({preventScroll:true});
}
$('hairMirror').onclick=toggleHairSymmetry;
$('mirrorCopy').onclick=()=>{
  const id=selection(),source=piece;
  if(!id || !isHair(category) || multiMode || piece===hairGroup || peerOf(project.edits[id],piece))return;
  const edit=currentEdit(),placement=mirrorPlacement(edit,groupPose(category,id));
  transaction(()=>{
    const key=insertHair(edit.source || id,shapeFor(id,source).kind,{...edit,...placement},{x:0,y:0});
    pairHair(id,source,key);
    piece=key;
  });
  refreshEditor();stage.focus({preventScroll:true});
};
$('canvasCopy').onclick=()=>{
  const id=selection(),targets=hairTargets();
  if(!isHair(category) || !id || !targets.length || piece===hairGroup)return;
  const edits=targets.map(k=>editsFor(id,k));
  const offset={x:sharedDelta(edits,'x',8),y:sharedDelta(edits,'y',6)};
  const copies=[];
  transaction(()=>{
    for(const key of hairKeys(id).filter(k=>targets.includes(k))){
      const edit=editsFor(id,key);
      copies.push(insertHair(edit.source || id,shapeFor(id,key).kind,edit,offset));
    }
  });
  piece=copies.at(-1);
  if(multiMode)selectedKeys=new Set(copies);
  renderPanel();renderStage();worePart();
};
$('canvasDelete').onclick=()=>{
  const id=selection(),targets=hairTargets();
  if(!isHair(category) || !id || !targets.length || piece===hairGroup)return;
  remember();
  const slots=project.edits[id] ??= {};
  for(const key of targets){
    detach(slots,key);
    if(isExtra(key))delete slots[key];
    else slots[key]={visible:false};
  }
  stopMulti();
  piece=hairKeys(id).find(k=>(slots[k]?.visible ?? !shapeFor(id,k).optional)) || hairGroup;
  renderPanel();renderStage();
};
function galleryMode(mode){
  $('hairList').dataset.mode=mode;
  mobileUI.refresh();
  for(const b of document.querySelectorAll('#libraryMode button,#styleMode button'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
}
function updateHairControls(){
  updateDrawer();inspector();renderHairLibrary();
}
function gradientKeys(){
  return piece===hairGroup && !multiMode?hairKeys(selection()):hairTargets();
}
// Use the same controls in the phone palette and the layer inspector.
function placeHairGradients(){
  if(!portrait.matches && matchMedia('(max-width:760px)').matches && document.activeElement===$('gradientHex'))return;
  const paint=portrait.matches && workspaceMode==='color' && isHair(category) && !!selection() && !activeArt(category);
  const tools=$('hairGradientTools'),panel=$('paintGradients');
  if(paint===(tools.parentElement===panel))return;
  if(paint)panel.append(tools);
  else $('hairPieces').after(tools);
  $('gradientScope').value=paint && !project.hairPieceColors && !multiMode?'all':'picked';
  if(isHair(category) && selection())renderHairGradients();
}
portrait.addEventListener('change',placeHairGradients);
function renderGradientColor(all,keys,overrides){
  const picker=$('gradientColor'),hex=$('gradientHex'),reset=$('autoGradient');
  const active=()=>all
    ? [project.hairGradientColor ?? 'auto',...overrides.filter(edit=>edit.gradientColor).map(edit=>edit.gradientColor)]
    : keys.map(key=>editsFor(selection(),key).gradientColor ?? project.hairGradientColor ?? 'auto');
  function refresh(){
    const values=new Set(active());
    const value=values.size===1?[...values][0]:'';
    picker.value=value && value!=='auto'?value:'#ffffff';
    hex.value=value && value!=='auto'?value.toUpperCase():'';
    hex.placeholder=values.size>1?'不同':'自动提亮';
    const disabled=!all && !keys.length;
    picker.disabled=hex.disabled=$('pickGradient').disabled=disabled;
    reset.disabled=disabled || (values.size===1 && value==='auto');
  }
  let session={};
  function set(value){
    const flat=all?project.hairGradient==='flat' || overrides.some(edit=>edit.gradient==='flat')
      :keys.some(key=>(editsFor(selection(),key).gradient ?? project.hairGradient)==='flat');
    if(active().every(color=>color===value) && (value==='auto' || !flat))return;
    const old=gesture;gesture=session;
    try{
      if(all){
        remember();
        if(value==='auto')delete project.hairGradientColor;
        else project.hairGradientColor=value;
        if(value!=='auto' && project.hairGradient==='flat')project.hairGradient='darkTop';
        for(const edit of overrides){
          delete edit.gradientColor;
          if(value!=='auto' && edit.gradient==='flat')edit.gradient='darkTop';
        }
      }else for(const key of keys){
        writeEdit(selection(),key,'gradientColor',value===(project.hairGradientColor ?? 'auto')?null:value);
        if(value!=='auto' && (editsFor(selection(),key).gradient ?? project.hairGradient)==='flat')writeEdit(selection(),key,'gradient','darkTop');
      }
    }finally{gesture=old;}
    refresh();gradientChanged=true;
    if(!hairPaintFrame)hairPaintFrame=requestAnimationFrame(repaintHair);
  }
  function finish(value){
    set(value);
    const changed=session.recorded;
    session={};renderPanel();
    if(changed && value!=='auto')studioSignal('set-gradient-color');
  }
  refresh();
  picker.oninput=()=>set(picker.value);
  picker.onchange=()=>finish(picker.value);
  hex.onchange=()=>{
    const match=hex.value.trim().match(/^#?([a-f0-9]{6})$/i);
    if(match)finish('#'+match[1].toLowerCase());
    else{refresh();message('请输入六位 HEX 色值，例如 #2857D6');}
  };
  hex.onkeydown=e=>{if(e.key==='Enter')hex.blur();};
  bindPickButton($('pickGradient'),finish);
  reset.onclick=()=>finish('auto');
}
function renderHairGradients(){
  const all=$('gradientScope').value==='all';
  const keys=gradientKeys();
  $('gradientScope').options[0].textContent=piece===hairGroup && !multiMode?'当前发组':'所选发片';
  const modes=new Set(all?[project.hairGradient]:keys.map(k=>editsFor(selection(),k).gradient ?? project.hairGradient));
  const overrides=all?Object.entries(project.edits)
    .filter(([id])=>isHair(id.split('_')[0]))
    .flatMap(([,slots])=>Object.values(slots)):[];
  for(const edit of overrides)if(edit.gradient)modes.add(edit.gradient);
  const colorTargets=all?[project.hairGradientColor,...overrides.map(edit=>edit.gradientColor)]:keys.map(key=>editsFor(selection(),key).gradientColor ?? project.hairGradientColor);
  const custom=colorTargets.some(color=>color && color!=='auto');
  $('gradientModes').replaceChildren(...Object.entries(hairGradients).map(([mode,name])=>{
    const active=modes.size===1 && modes.has(mode);
    const b=button(custom?name.replace('提亮','染色'):name,active,()=>{
      if(active)return;
      if(all){
        remember();project.hairGradient=mode;
        for(const edit of overrides)delete edit.gradient;
      }else transaction(()=>keys.forEach(k=>writeEdit(selection(),k,'gradient',mode)));
      renderPanel();renderStage();
    });
    b.disabled=!all && !keys.length;
    return b;
  }));
  renderGradientColor(all,keys,overrides);
  const strength=$('gradientStrength'),reset=$('gradientDefault');
  const inherited=project.hairGradientStrength ?? defaultGradientStrength;
  const builtIn=edit=>!edit.texture && !edit.highlight;
  const targets=keys.filter(key=>builtIn(editsFor(selection(),key)));
  const presets=new Map(targets.map(key=>[key,shapeFor(selection(),key)?.gradientStrength ?? defaultGradientStrength]));
  const presetFor=key=>presets.get(key);
  const inheritedFor=key=>project.hairGradientStrength ?? presetFor(key);
  const values=new Set(all?[inherited]:targets.map(key=>editsFor(selection(),key).gradientStrength ?? inheritedFor(key)));
  for(const edit of overrides)if(edit.gradientStrength!=null && builtIn(edit))values.add(edit.gradientStrength);
  const disabled=(!all && !targets.length) || (modes.size===1 && modes.has('flat'));
  strength.disabled=disabled;
  const display=(value,mixed=false)=>{
    strength.value=value;
    const label=mixed?'不同':value+'%';
    strength.setAttribute('aria-valuetext',label);
    $('gradientPercent').value=label;
    $('mobileGradientToggle').textContent='渐变 '+(disabled?'关':label);
    reset.disabled=disabled || (all
      ? project.hairGradientStrength==null && !overrides.some(edit=>builtIn(edit) && edit.gradientStrength!=null)
      : targets.every(key=>(editsFor(selection(),key).gradientStrength ?? inheritedFor(key))===presetFor(key)));
  };
  display(values.values().next().value ?? inherited,values.size>1);
  let session={};
  const apply=value=>{
    const old=gesture;gesture=session;
    try{
      if(all){
        remember();
        if(value==null)delete project.hairGradientStrength;
        else project.hairGradientStrength=value;
        for(const edit of overrides)if(builtIn(edit))delete edit.gradientStrength;
      }else for(const key of targets){
        const next=value ?? presetFor(key);
        writeEdit(selection(),key,'gradientStrength',next===inheritedFor(key)?null:next);
      }
    }finally{gesture=old;}
    if(value!=null)display(value);
    gradientChanged=true;
    if(!hairPaintFrame)hairPaintFrame=requestAnimationFrame(repaintHair);
  };
  strength.onpointerdown=()=>{session={};};
  strength.oninput=()=>apply(strength.valueAsNumber);
  strength.onchange=()=>{session={};renderPanel();};
  reset.onclick=()=>{session={};apply(null);renderPanel();};
}
$('gradientScope').onchange=renderHairGradients;
$('styleMode').onclick=$('libraryMode').onclick=e=>{
  const mode=e.target.dataset.mode;
  if(!mode || mode===$('hairList').dataset.mode)return;
  galleryMode(mode);
};
function renderHairLibrary(){
  const panel=$('hairLibrary'),list=$('hairList');
  panel.hidden=!isHair(category);
  $('hairSelection').hidden=panel.hidden || !selection();
  $('wornBar').hidden=$('hairSelection').hidden;
  if(panel.hidden)return;
  if(phoneRail.matches && drawer!=='library')return;
  const gradient=[activeBody(),project.rearHairLight,project.hairGradient,project.hairGradientStrength,project.hairGradientColor].join('-');
  if(list.dataset.category!==category || list.dataset.gradient!==gradient){
    const scroll=list.dataset.category===category?list.scrollTop:0;
    list.dataset.category=category;list.dataset.gradient=gradient;list.replaceChildren();
    // Show matching pieces first. Keep the other rear shelf available for custom mixes.
    const sources=shelfHair().filter(i=>hairSourcesMatch(category+'_',i.id));
    sources.sort((a,b)=>Number(b.categoryKey===category)-Number(a.categoryKey===category));
    for(const item of sources){
      for(const shape of catalog[item.id].filter(s=>!s.optional)){
        const row=document.createElement('div');row.className='hair-option';
        row.dataset.source=item.id;row.dataset.kind=shape.key;
        const [l,t,r,b]=shape.bounds;
        const thumb=svg('svg',{viewBox:[l-3,t-3,r-l+6,b-t+6].join(' '),'aria-hidden':true});
        const fill=hairFill(thumb,'library-fill-'+item.id+'-'+shape.key,shape,defaultHairColor(activeBody(),item.id,baseColor(shape)),project.hairGradient,{gradientStrength:project.hairGradientStrength,gradientColor:project.hairGradientColor},item.categoryKey);
        thumb.append(hairPath(shape,fill));
        drawHairTone(thumb,'library-light-'+item.id+'-'+shape.key,shape,{},project.rearHairLight);
        const title=categories[item.categoryKey]+' '+hairName(item)+' · '+labels[shape.key];
        const name=document.createElement('span');name.textContent=title;
        const append=document.createElement('button');append.textContent='添加';
        append.setAttribute('aria-label','添加'+title);append.onclick=()=>addHair(item.id,shape.key);
        const replace=document.createElement('button');replace.textContent='替换';replace.className='replace-hair';
        replace.setAttribute('aria-label',(phoneRail.matches?'试戴':'替换为')+title);
        replace.onclick=()=>{
          $('inspector').scrollTop=0;
          if(!selection() || piece===hairGroup || (multiMode && selectedKeys.size!==1)){
            addHair(item.id,shape.key);
            return;
          }
          if(row.classList.contains('on-head')){
            return;
          }
          transaction(()=>{
            setEdit('source',item.id);setEdit('shapeKey',shape.key);setEdit('visible',true);
          });
          updateHairControls();refreshHairStage(piece);worePart();
        };
        row.append(thumb,name,replace,append);list.append(row);
      }
    }
    list.scrollTop=scroll;
  }
  const canReplace=selection() && piece!==hairGroup && (!multiMode || selectedKeys.size===1);
  const edit=currentEdit(),shape=canReplace && shapeFor(selection(),piece);
  const kind=shape && (edit.visible ?? !shape.optional) && shape.kind;
  for(const row of list.children){
    const active=Boolean(kind && row.dataset.source===(edit.source || selection()) && row.dataset.kind===kind);
    row.classList.toggle('on-head',active);
    const b=row.querySelector('.replace-hair');
    b.disabled=multiMode && selectedKeys.size!==1;
    b.setAttribute('aria-pressed',String(active));
  }
}
function changeCategory(key,fromTab=false){
  // The combination tab selects several slots. Keep the part editor on a
  // real slot so switching tabs never writes a new category into the look.
  const combo=key==='haircombo' && customBody();
  if(key==='haircombo')key='fronthair';
  // Only tab navigation can reuse the current hair. Artwork imports and
  // restores also call changeCategory after replacing the selected layer.
  const sameHair=fromTab && key===category && isHair(key) && scope==='all' && !interactive && !poseFrame && !drag;
  hairScope=combo?'all':'single';
  if(combo)scope='all';
  figureUI?.clearEdge();
  const picker=key==='ears' || key==='special';
  figureUI?.setBodyPicker(picker?key:null);
  if(picker)key='skin';
  const legs=key==='legwear';
  if(legs)key=customBody()?'clothes':'skin';
  if(key==='clothes')figureUI?.openWardrobe(legs);
  handlesVisible=key!=='eyes' && !isHair(key);
  $('inspector').scrollTop=0;$('drawerContent').scrollTop=0;
  resetCamera();
  if(key==='eyes' && overview())scope='all';
  if(key==='eyes' && scope==='all' && !interactive)camera=eyeFrame();
  if(category!==key)stopMulti();
  category=key;drawer='styles';
  workspaceMode=isHair(key)?'styles':'library';
  if(key==='skin' || legs){if(legs || scope==='piece')scope='all';interactive=false;}
  if(key==='hairshine'){lastHairCategory=key;scope='all';foldedShelves[key]=false;}
  if(isHair(key)){
    handlesVisible=false;lastHairCategory=combo?'haircombo':key;hairShelf='styles';previousHairDrawer='styles';
  }
  renderPanel();
  if(sameHair){feedback.stop();refreshHairStage();}else renderStage();
}
function renderPanel() {
  const hiddenFace=category==='eyes' && stepHidden(eyeStep);
  $('faceTools').hidden=$('restoreFeature').hidden=true;
  if(hiddenFace){scope='all';foldedShelves.eyes=false;}
  if(editingLegs() && !customBody()){category='skin';workspaceMode='library';scope='all';}
  const customChoice=$('hairShineStyle').querySelector('option[value=custom]');
  if(activeArt('hairshine') && !customChoice)$('hairShineStyle').add(new Option('自制高光','custom'));
  if(!activeArt('hairshine'))customChoice?.remove();
  // This is a single project setting, independent of gradient scope and mode.
  $('gradientRearLight').checked=$('rearHairLight').checked=project.rearHairLight;
  $('hairShine').checked=project.hairHighlights;
  $('hairShineStyle').value=project.hairShineStyle;
  const hair=isHair(category),lights=category==='hairshine';
  $('hairRoll').hidden=!hair;
  $('rollMode').hidden=!customBody();
  if(!customBody())hairScope='single';
  $('hairScope').hidden=!hair || hairScope==='single';
  if(!hair){$('styles').classList.remove('hair-portraits');$('hairBaseOption').hidden=$('tailFilters').hidden=true;}
  $('hairLightTools').hidden=!lights;
  $('mobileHairSplit').hidden=!hair;
  document.body.classList.toggle('figure-workspace',figureMode());
  document.body.classList.toggle('body-workspace',category==='skin');
  document.body.classList.toggle('body-picker',bodyOverview());
  document.body.classList.toggle('clothes-workspace',category==='clothes');
  document.body.classList.toggle('figure-active',category==='clothes' || (category==='skin' && customBody()));
  const originalAdjust=category==='skin' && !bodyOverview() && !customBody();
  $('figureSymmetry').hidden=!figureMode() || bodyOverview() || originalAdjust || editingLegs();
  $('figurePanel').hidden=!figureMode() || originalAdjust;
  $('figureNavigation').hidden=!figureMode();
  $('figureLibrary').hidden=category!=='clothes';
  if(figureMode()){
    if($('styles').childElementCount)mountStyles([]);
    figureUI.show();
  }else figureUI.stopPreviews();
  document.body.classList.toggle('hair-workspace',hair || lights);
  document.body.classList.toggle('hair-light-workspace',lights);
  const sectionIcons={
    hair:'M5 14c0-5 3-9 7-9s7 4 7 9c-2-2-4-3-7-3s-5 1-7 3Zm2 0c1 3 3 5 5 5s4-2 5-5',
    eyes:'M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Zm9.5 2.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
    skin:'M12 4.5a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM7 20v-4.5l-2-1 2.5-3.5h9l2.5 3.5-2 1V20',
    clothes:'M9 5 6 7.5 4 11l3 1.5 1.5-2V19h7v-8.5l1.5 2L20 11l-2-3.5L15 5c-1 1.5-5 1.5-6 0Z',
  };
  $('sections').replaceChildren(...[[lastHairCategory,'头发','hair'],['eyes',categories.eyes,'eyes'],['skin','头与身体','skin'],['clothes','衣服','clothes']].map(([key,name,icon])=>{
    const b=button(name,icon==='hair'?hair || lights:(editingLegs()?'skin':category)===key,()=>changeCategory(key));
    const glyph=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',class:'section-icon'});
    glyph.append(svg('path',{d:sectionIcons[icon]}));b.prepend(glyph);return b;
  }));
  $('categories').hidden=!hair && !lights;
  if(hair || lights){
    const tabs=Object.entries(categories).filter(([key])=>isHair(key));
    if(customBody())tabs.unshift(['haircombo','组合']);
    tabs.push(['hairshine','高光']);
    const active=hair && hairScope!=='single'?'haircombo':category;
    $('categories').replaceChildren(...tabs.map(([key,name])=>button(name,active===key,()=>changeCategory(key,true))));
  }
  if(multiMode){
    if(!isHair(category) || selection()!==multiOwner)stopMulti();
    else for(const key of selectedKeys)if(!hairKeys(selection()).includes(key))selectedKeys.delete(key);
  }
  updateDrawer();
  const eye=category==='eyes';
  if(eye && eyeStep==='preset')$('styles').before($('eyeSides'));
  else if($('eyeSides').parentNode!==$('inspector'))$('inspector').prepend($('eyeSides'));
  $('eyeSides').hidden=!eye || hiddenFace || (faceChoice() && eyeStep!=='preset');
  document.body.dataset.eyeStep=eye?eyeStep:'';
  $('eyeEditor').hidden=!eye;$('stylePanel').hidden=false;
  $('inspectorTitle').textContent=eye?(eyeStep==='place'?'摆放整眼':'调整'+steps[eyeStep]):'调整分片';
  if(lights){renderHairLibrary();$('inspector').hidden=true;showHairLights();return;}
  if(eye){renderHairLibrary();eyePanel();if(hiddenFace || overview())$('inspector').hidden=true;else inspector();return;}
  if(category==='clothes' || (category==='skin' && !originalAdjust)){
    $('stylePanel').hidden=true;$('inspector').hidden=true;renderHairLibrary();return;
  }
  $('styleTitle').textContent=hair?categories[category]+'款式':'底稿款式';
  if(hair){
    showHairStyles();
    inspector();renderHairLibrary();return;
  }
  const none = button('无', !selection(), () => choose(null));
  const swatches = items.filter(i => i.categoryKey === category).map(i => {
    const b = button('', selection() === i.id, () => choose(i.id));
    b.setAttribute('aria-label', categories[category]+' '+i.name);
    const name = document.createElement('small');
    const img=document.createElement('img');img.src=asset(i.id);img.alt='';b.append(img);
    name.textContent=i.name;b.append(name);
    return b;
  });
  mountStyles([none,...swatches]);
  if(category==='skin')$('stylePanel').hidden=true;
  inspector();
  renderHairLibrary();
}

function setHairLight(enabled,style=project.hairShineStyle){
  if(project.hairHighlights===enabled && project.hairShineStyle===style)return;
  remember();project.hairHighlights=enabled;project.hairShineStyle=style;
  renderPanel();renderStage();
}
function hasPaintedHighlight(){
  return Object.entries(project.selected).some(([cat,id])=>isHair(cat) && id &&
    Object.values(project.edits[id] || {}).some(edit=>edit.highlight && edit.visible!==false));
}
function syncHairLightTools(){
  const {hairHighlights,hairShineStyle:style,hairShineColor:color,hairShineOpacity:opacity}=project;
  const customPiece=hasPaintedHighlight();
  $('hairLightTools').disabled=!hairHighlights && !customPiece;
  $('hairLightColor').value=color || '#ffffff';
  $('hairLightHex').value=color?.toUpperCase() || (style==='custom' || customPiece?'':'#FFFFFF');
  const percent=opacity ?? (hairHighlights?defaultHairLightOpacity(style):100);
  $('hairLightOpacity').value=percent;
  $('hairLightPercent').value=percent+'%';
  $('hairLightReset').disabled=!color && opacity==null;
  for(const path of $('styles').querySelectorAll('[data-preview-light]')){
    const paint=hairLightPaint({hairShineColor:color,hairShineOpacity:opacity,hairShineStyle:path.dataset.previewLight},'#826976');
    path.setAttribute('fill',paint.fill);
    path.setAttribute('opacity',paint.opacity);
  }
}
function repaintHairLight(){
  hairLightFrame=0;
  // Uploaded highlights use image filters, not the built-in swatch.
  if(interactive || project.hairShineStyle==='custom' || hasPaintedHighlight()){renderStage();return;}
  for(const path of character.querySelectorAll('path[data-hair-shine]')){
    const paint=hairLightPaint(project,path.parentNode.dataset.hairColor);
    path.setAttribute('fill',paint.fill);
    path.setAttribute('opacity',paint.opacity);
  }
}
function changeHairLight(color,opacity){
  if(project.hairShineColor===color && project.hairShineOpacity===opacity)return;
  remember();
  project.hairShineColor=color;project.hairShineOpacity=opacity;
  syncHairLightTools();
  if(!hairLightFrame)hairLightFrame=requestAnimationFrame(repaintHairLight);
}
for(const input of [$('hairLightColor'),$('hairLightOpacity')]){
  let session={};
  input.onpointerdown=()=>{session={};};
  input.oninput=()=>{
    const old=gesture;gesture=session;
    try{
      if(input.type==='range')changeHairLight(project.hairShineColor,input.valueAsNumber);
      else changeHairLight(input.value,project.hairShineOpacity);
    }finally{gesture=old;}
  };
  input.onchange=()=>{input.oninput();session={};};
}
$('hairLightHex').onkeydown=e=>{if(e.key==='Enter')e.target.blur();};
$('hairLightHex').onchange=e=>{
  const hex=e.target.value.trim().replace(/^#/,'');
  if(hex && !/^[0-9a-f]{6}$/i.test(hex)){message('请输入六位十六进制色值');syncHairLightTools();return;}
  changeHairLight(hex?'#'+hex.toLowerCase():undefined,project.hairShineOpacity);
  syncHairLightTools();
};
$('hairLightReset').onclick=()=>changeHairLight(undefined,undefined);
function showHairLights(){
  $('styleTitle').textContent='发丝高光';
  const options=[['none',{name:'无高光'}],...Object.entries(hairLightStyles)];
  const silhouette=catalog.fronthair_01.filter(shape=>!shape.optional).map(shape=>shape.path).join(' ');
  const cards=options.map(([key,{name,path}])=>{
    const active=key===(project.hairHighlights?project.hairShineStyle:'none');
    const card=button('',active,()=>setHairLight(key!=='none',key==='none'?project.hairShineStyle:key));
    const thumb=svg('svg',{viewBox:'48 26 378 300','aria-hidden':'true'});
    thumb.append(svg('path',{d:silhouette,fill:'#826976'}));
    if(path){
      const id='preview-hair-light-'+key,clip=svg('clipPath',{id});
      clip.append(svg('path',{d:silhouette}));thumb.append(clip,svg('path',{d:path,'data-preview-light':key,'fill-rule':'evenodd','clip-path':'url(#'+id+')'}));
    }
    const label=document.createElement('small');label.textContent=name;
    card.append(thumb,label);return card;
  });
  mountStyles([...artworkChoices(project,'hairshine'),...cards]);
  syncHairLightTools();
  const upload=button('上传高光',false,()=>openArtwork('hairshine'));upload.removeAttribute('aria-pressed');
  $('styleTitle').append(' ',upload);
}
const hairStyleCards=new Map();
let tailFilter='all';
const shelfHair=()=>items.filter(i=>isHair(i.categoryKey) && availableHair(i,customBody(),project.selected[i.categoryKey]));
const rollPicker=$('rollPicker'),rollOptions=$('rollOptions'),rollButton=$('rollLook'),rollCurrent=$('rollCurrent');
function currentRoll(){
  if(isHair(category) || category==='hairshine')return 'hair';
  if(category==='clothes' && !editingLegs())return 'clothes';
  if(category==='eyes' && !project.hideFace && ['eyes','brows','mouth'].some(k=>!project.hiddenFeatures?.[k]))return 'face';
  return null;
}
function closeRoll(){
  rollOptions.hidden=true;
  rollButton.setAttribute('aria-expanded','false');
}
rollButton.onclick=()=>{
  if(!rollOptions.hidden){closeRoll();return;}
  const target=currentRoll();
  rollCurrent.hidden=!target;
  rollCurrent.textContent=({hair:'只换头发',clothes:'只换衣服',face:'只换五官'})[target] || '';
  rollOptions.hidden=false;
  rollButton.setAttribute('aria-expanded','true');
};
for(const event of ['pointerdown','focusin'])document.addEventListener(event,e=>{
  if(!rollOptions.hidden && !rollPicker.contains(e.target))closeRoll();
},true);
rollPicker.onkeydown=e=>{
  if(e.key==='Escape' && !rollOptions.hidden){
    e.preventDefault();e.stopPropagation();closeRoll();rollButton.focus({preventScroll:true});
  }
};
rollCurrent.onclick=()=>randomize(currentRoll());
$('rollAll').onclick=()=>randomize('all');
function randomize(target){
  closeRoll();rollButton.focus({preventScroll:true});
  if(target)run(()=>applyRoll(target));
}
function applyRoll(target){
  if(drag || gesture || pinching || figureUI?.dragging())return;
  try{
    const hair=target==='all' || target==='hair';
    const next=rollLook(project,figureData,hair?shelfHair():null,Math.random,target);
    remember();stopMulti();project=next;
    if(hair){
      useCurrentStyle(project,legacyHairSlots);
      for(const key of ['fronthair','earhair','back1','back2','tuft'])unwearArt(key);
      tailFilter='all';
    }
    if((target==='all' || target==='face') && !project.hideFace){
      useCurrentStyle(project,['eyes','mouth'].filter(key=>!project.hiddenFeatures?.[key]));
      for(const key of ['eyes','mouth'])if(!project.hiddenFeatures?.[key])unwearArt(key);
    }
    scope='all';interactive=false;handlesVisible=false;
    resetCamera();refreshEditor();worePart();
    studioSignal('random');
  }catch(error){
    studioSignal('random-failed');
    throw error;
  }
}
$('rollMode').onchange=()=>{
  if(!isHair(category) || !customBody())return;
  const mode=$('rollMode').value;
  $('rollMode').value='';
  if(mode==='part' && hairScope!=='single'){
    const choices=presetGrid.cards.filter(choice=>!wearingHair(choice));
    if(choices.length)chooseHairPreset(choices[Math.floor(Math.random()*choices.length)],true);
    return;
  }
  wearHair({parts:rollHair(project.selected,mode,category,shelfHair()),edits:{}},true);
};
function stackingHair(){return $('hairList').dataset.mode==='add';}
function wearHair(choice,reset=false){
  const stack=stackingHair();
  if(stack && Object.entries(choice.parts).some(([slot,id])=>id && activeArt(slot))){
    message('请先取下对应部位的自制贴图，再叠加发片');return false;
  }
  remember();stopMulti();
  if(stack){
    const added=stackHairPreset(project,catalog,choice);
    if(added[category])piece=added[category];
  }else{
    useCurrentStyle(project,Object.keys(choice.parts));
    applyHairPreset(project,choice,unwearArt);
  }
  if('back2' in choice.parts)tailFilter='all';
  scope='all';handlesVisible=false;interactive=false;
  if(reset)resetCamera();
  refreshEditor();worePart();
  return true;
}
const hairScopes={all:'整套',front:'前发组合',back:'后发组合'};
let hairScope='single',presetGrid;
function hairScopeBar(){
  const bar=$('hairScope');
  if(bar.hidden)return;
  if(!bar.childElementCount){
    for(const [key,label] of Object.entries(hairScopes)){
      const tab=button(label,false,()=>{
        if(hairScope===key)return;
        hairScope=key;
        showHairStyles();
        $('drawerContent').scrollTop=$('stylePanel').scrollTop=$('styles').scrollTop=0;
        mobileUI.refresh();
      });
      tab.dataset.scope=key;
      bar.append(tab);
    }
  }
  for(const tab of bar.children)tab.setAttribute('aria-pressed',String(tab.dataset.scope===hairScope));
}
const wearingHair=choice=>wearingHairPreset(project,choice,activeArt) && !Object.keys(choice.parts).some(key=>isWearingLegacyStyle(key));
function chooseHairPreset(choice,reset=false){
  if(!stackingHair() && wearingHair(choice))return;
  const action={all:'preset-hair',front:'preset-front',back:'preset-back'}[hairScope];
  if(wearHair(choice,reset))studioSignal(action);
}
function showHairPresets(grid){
  const key=[activeBody(),hairScope,project.hairBase,project.rearHairLight,project.hairGradient,project.hairGradientStrength,project.hairGradientColor].join('/');
  const label=hairScope==='all'?'整套发型':hairScopes[hairScope];
  if(presetGrid?.key!==key){
    // Built-in thumbnails always use today's head. Pre-v18 heads have no ear paths.
    const {catalog,figures}=studioAssets;
    const head=figures.bodies[activeBody()].find(p=>p.key==='head');
    const partName=id=>hairName(items.find(item=>item.id===id));
    const {hairBase,rearHairLight,hairGradient,hairGradientStrength,hairGradientColor}=project;
    const preview={figure:{body:activeBody()},hairBase,rearHairLight,hairGradient,hairGradientStrength,hairGradientColor};
    const cards=hairPresetChoices(hairScope).map((choice,i)=>{
      const {parts,edits}=choice;
      const card=button('',false,()=>chooseHairPreset(choice));
      const name=hairScope==='front'?[parts.fronthair,parts.earhair].filter(Boolean).map(partName).join('·'):choice.name;
      card.setAttribute('aria-label',label+' '+name);
      const caption=document.createElement('small');caption.textContent=name;
      thumbnails.prepare(card,()=>card.prepend(hairPresetCard(catalog,head,preview,parts,i,edits)));
      card.append(caption);
      return {card,...choice};
    });
    presetGrid={key,cards};
  }
  grid.style.setProperty('--hair-preview',project.hairColor);
  const {cards}=presetGrid;
  $('styleTitle').textContent=label+' · '+cards.length+' 款';
  for(const choice of cards){
    const {card}=choice;
    const pressed=String(wearingHair(choice));
    if(card.getAttribute('aria-pressed')!==pressed)card.setAttribute('aria-pressed',pressed);
  }
  const extra=hairScope==='all'?[...artworkChoices(project,'hair-set'),...legacyChoices('hair')]:[];
  if(extra.length>1)$('styleTitle').textContent=label+' · '+(cards.length+extra.length-1)+' 款';
  mountStyles([...extra,...cards.map(c=>c.card)]);
}
function showHairStyles(){
  const grid=$('styles');
  hairScopeBar();
  $('hairBaseOption').hidden=!customBody() || category!=='fronthair' || hairScope!=='single';
  $('hairBase').checked=project.hairBase;
  $('tailFilters').hidden=category!=='back2' || hairScope!=='single';
  grid.classList.toggle('hair-portraits',hairScope!=='single' || (customBody() && ['fronthair','back1','back2'].includes(category)));
  if(hairScope!=='single')return showHairPresets(grid);
  $('styleTitle').textContent=categories[category]+'款式';
  const gradientFor=(id,key)=>editsFor(id,key).gradient ?? project.hairGradient;
  if(category==='back2'){
    $('tailFilters').replaceChildren(...Object.entries({all:'全部',short:'短发',long:'中长',tied:'扎发'}).map(([key,name])=>
      button(name,key===tailFilter,()=>{tailFilter=key;showHairStyles();mobileUI.refresh();})), $('rearHairLightOption'));
  }
  const styles=shelfHair().filter(i=>i.categoryKey===category &&
    (category!=='back2' || tailFilter==='all' || tailType(i.id)===tailFilter));
  const {catalog,figures}=studioAssets;
  const head=category==='fronthair' && customBody()?figures.bodies[activeBody()].find(p=>p.key==='head'):null;
  const gradients=[activeBody(),project.rearHairLight,head && project.hairBase,head && project.hairPieceColors,
    ...styles.map(i=>i.id),...styles.flatMap(({id})=>catalog[id].map(s=>{
      const edit=editsFor(id,s.key);
      const dye=head && project.hairPieceColors?edit.color || '':'';
      return dye+gradientFor(id,s.key)+(edit.gradientColor ?? project.hairGradientColor ?? '')+(edit.texture || edit.highlight?'-art':edit.gradientStrength ?? project.hairGradientStrength ?? s.gradientStrength ?? defaultGradientStrength);
    }))].join(',');
  if(hairStyleCards.get(category)?.gradients!==gradients){
    const cards=[button('无',false,()=>choose(null))];
    for(const item of styles){
      const {id,categoryKey}=item;
      const name=customBody() && /^back1_0/.test(id)?'旧版'+hairName(item):hairName(item);
      const card=button('',false,()=>{
        if(stackingHair())wearHair({parts:{[category]:id}});
        else choose(id);
      }),label=document.createElement('small');
      card.dataset.style=id;card.setAttribute('aria-label',categories[categoryKey]+' '+name);
      label.textContent=name;cards.push(card);
      if(head){
        thumbnails.prepare(card,()=>card.prepend(frontHairCard(catalog,head,project,id)));
        card.append(label);
        continue;
      }
      const rear=category==='back1' || category==='back2';
      const fit=rear && customBody()?hairFit(category):null;
      const shapes=catalog[id].filter(s=>!s.optional),bounds=shapes.map(s=>{
        if(!fit)return s.bounds;
        const [l,t,r,b]=s.bounds;
        return [l*fit.a+fit.e,t*fit.d+fit.f,r*fit.a+fit.e,b*fit.d+fit.f];
      });
      const l=Math.min(...bounds.map(b=>b[0])),t=Math.min(...bounds.map(b=>b[1]));
      const w=Math.max(...bounds.map(b=>b[2]))-l,h=Math.max(...bounds.map(b=>b[3]))-t;
      const pad=Math.max(w,h)*.06;
      const x=Math.min(l-10,36),y=Math.min(t-10,30);
      const box=rear?[x,y,Math.max(440,l+w+10)-x,Math.max(330,t+h+10)-y]:[l-pad,t-pad,w+pad*2,h+pad*2];
      const thumb=svg('svg',{viewBox:fit?hairCardBox(t+h,t):box.join(' '),'aria-hidden':'true'});
      const layer=fit?svg('g',{transform:fit.toString()}):thumb;
      if(fit)thumb.append(layer);
      for(const s of shapes){
        const dye=defaultHairColor(activeBody(),id,'var(--hair-preview)',editsFor(id,s.key));
        const fill=hairFill(thumb,'style-fill-'+id+'-'+s.key,s,dye,gradientFor(id,s.key),
          {gradientStrength:project.hairGradientStrength,gradientColor:project.hairGradientColor,...editsFor(id,s.key)},categoryKey);
        layer.append(hairPath(s,fill));
        drawHairTone(layer,'style-light-'+id+'-'+s.key,s,editsFor(id,s.key),project.rearHairLight);
      }
      if(rear)thumb.append(svg('ellipse',{cx:238,cy:207,rx:129,ry:120,fill:customBody()?defaultStudioSkin:'#ffe8dc',stroke:'#d9b7b3','stroke-width':3}));
      card.append(thumb,label);
    }
    hairStyleCards.set(category,{cards,gradients});
  }
  const {cards}=hairStyleCards.get(category);
  grid.style.setProperty('--hair-preview',project.hairColor);
  const legacy=isWearingLegacyStyle(category);
  for(const card of cards){
    const pressed=String(!legacy && !activeArt(category) && (card.dataset.style || null)===selection());
    if(card.getAttribute('aria-pressed')!==pressed)card.setAttribute('aria-pressed',pressed);
  }
  const imported=category==='back2' && tailFilter!=='all'?[]:[...artworkChoices(project,category),...legacyChoices(category)];
  mountStyles([cards[0],...imported,...cards.slice(1)]);
}

function choose(id) {
  handlesVisible=!isHair(category);
  $('inspector').scrollTop=0;
  if (selection() === id && !activeArt(category) && !isWearingLegacyStyle(category)){renderStage();return;}
  remember();unwearArt(category);
  project.selected[category] = id;
  if(useCurrentStyle(project,[category])){refreshEditor();if(id && isHair(category))worePart();return;}
  renderPanel();
  const previous=id && isHair(category) && !interactive && scope!=='piece' && stage.querySelector('#studio-'+category);
  if(previous){
    cancelAnimationFrame(poseFrame);poseFrame=0;
    feedback.refresh();
    previous.replaceWith(drawHairLayer(category,id,scope));
    refreshHairStage();
    feedback.mount(false,project.figure);
  }else renderStage();
  if(id && isHair(category))worePart();
}

function sharedDelta(edits,axis,amount,precise=false){
  const [,min,max]=controls[axis],values=edits.map(edit=>edit[axis] || 0);
  const delta=precise?Math.round(amount*100)/100:Math.round(amount);
  return Math.max(min-Math.min(...values),Math.min(max-Math.max(...values),delta));
}
function limit(field,value) {
  return Math.max(controls[field][1],Math.min(controls[field][2],Math.round(value)));
}
let standing=null;
let camera=null, cameraFrame=0, pinch=null, pinching=false, blankTap=null;
const touches=new Map();
function eyeFrame(){
  const frame=phoneRail.matches?[104,174,268,156]:[72,128,328,246];
  if(!customBody())return frame;
  const m=headTransform('eyes'),p=new DOMPoint(frame[0],frame[1]).matrixTransform(m);
  return [p.x,p.y,frame[2]*Math.hypot(m.a,m.b),frame[3]*Math.hypot(m.c,m.d)];
}
function baseFrame(){
  if(scope==='all'){
    // Uploaded bodies can be cropped anywhere on the template. Their bottom
    // edge is not a reliable foot position for framing the other layers.
    if(!interactive && (activeArt('skin') || editingArtwork())){
      if(drag?.art)return drag.frame;
      const [x,y,w,h]=figureFrame(character),padding=w*.05;
      return [x-padding,y-padding,w+2*padding,h+2*padding];
    }
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!standing || !w || !h)return figureFrame(character);
    // The rug center is 6.5% above the bottom of the 4:3, cover-sized room.
    const floor=Math.max(h*.5,h-.065*Math.max(h,w*.75));
    const extent=standing.crown==null?0:standing.sole-standing.crown+24;
    const size=Math.max(interactive?520:472,Math.min(w,h)*extent/Math.max(1,floor-8),
      Math.min(w,h)*(standing.half*2+16)/w);
    const scale=Math.min(w,h)/size;
    const top=standing.sole-(floor-(h-size*scale)/2)/scale;
    return [(472-size)/2,top,size,size];
  }
  if(figureMode())return figureFrame(character);
  if(category==='eyes')return eyeFrame();
  return [58,36,360,425];
}
function applyCamera(frame=camera || baseFrame()){
  stage.setAttribute('viewBox',frame.join(' '));
  $('resetCamera').hidden=!camera;
}
function queueCamera(){
  if(cameraFrame)return;
  cameraFrame=requestAnimationFrame(()=>{
    cameraFrame=0;
    character.querySelectorAll(':scope > [data-edit-overlay],:scope > [data-handles]').forEach(node=>node.remove());
    decorateStage(false);
  });
}
stage.addEventListener('wheel',e=>{
  e.preventDefault();
  if(pinching || drag || figureUI?.dragging())return;
  const base=baseFrame();
  applyCamera(camera || base);
  const anchor=new DOMPoint(e.clientX,e.clientY).matrixTransform(stage.getScreenCTM().inverse());
  const [x,y,w,h]=camera || base;
  const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
  const width=Math.max(base[2]/12,Math.min(base[2]*1.8,w*Math.exp(Math.max(-1,Math.min(1,delta*.002)))));
  const scale=width/w;
  camera=[anchor.x+(x-anchor.x)*scale,anchor.y+(y-anchor.y)*scale,width,h*scale];
  queueCamera();
},{passive:false});
function resetCamera(){cancelAnimationFrame(cameraFrame);cameraFrame=0;camera=null;}
$('resetCamera').onclick=()=>{resetCamera();renderStage();};
function dismissHandles(){
  if(!handlesVisible)return;
  handlesVisible=false;
  figureUI?.clearEdge();
  renderStage();
}
function midpoint(a,b){return new DOMPoint((a.x+b.x)/2,(a.y+b.y)/2);}
function distance(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
function startPinch(){
  const base=baseFrame();
  applyCamera(camera || base);
  const [a,b]=touches.values(),inverse=stage.getScreenCTM().inverse();
  pinch={inverse,baseWidth:base[2],frame:[...(camera || base)],start:midpoint(a,b).matrixTransform(inverse),distance:Math.max(1,distance(a,b))};
}
stage.addEventListener('pointerdown',e=>{
  const blank=!e.target.closest('[data-handles],[data-piece],[data-eye-shine],[data-figure-part],[data-figure-tools]');
  if(e.isPrimary)blankTap=blank && !interactive?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
  if(e.pointerType!=='touch')return;
  touches.set(e.pointerId,new DOMPoint(e.clientX,e.clientY));
  stage.setPointerCapture(e.pointerId);
  // Figure drags start on the nested character group, before stage.onpointerdown.
  if(e.isPrimary && !pinching && !interactive && figureMode())gesture={pointer:e.pointerId};
  if(touches.size>=2){
    const before=gesture?.before;
    guides.clear();pinching=true;drag=null;gesture=null;blankTap=null;lastLayerTap=null;
    if(before){project=before.project;refreshEditor();}
    else figureUI.cancel();
    if(touches.size===2)startPinch();
  }
},true);
stage.addEventListener('pointermove',e=>{
  if(!touches.has(e.pointerId))return;
  touches.set(e.pointerId,new DOMPoint(e.clientX,e.clientY));
  if(!pinch || touches.size!==2)return;
  const [a,b]=touches.values(),[x,y,w,h]=pinch.frame;
  const maxWidth=pinch.baseWidth,width=Math.max(maxWidth/12,Math.min(maxWidth*1.8,w*pinch.distance/Math.max(1,distance(a,b))));
  const scale=width/w,now=midpoint(a,b).matrixTransform(pinch.inverse);
  camera=[pinch.start.x+(x-now.x)*scale,pinch.start.y+(y-now.y)*scale,width,h*scale];
  queueCamera();
},true);
function endContact(e){
  if(gesture?.pointer===e.pointerId && gesture.before){
    commitEdit(gesture.before);
    delete gesture.before;
  }
  if(e.type==='pointerup' && blankTap?.id===e.pointerId && Math.hypot(e.clientX-blankTap.x,e.clientY-blankTap.y)<7)dismissHandles();
  if(blankTap?.id===e.pointerId)blankTap=null;
  if(touches.delete(e.pointerId) && touches.size===2 && pinching)startPinch();
  if(touches.size<2)pinch=null;
  if(!touches.size)pinching=false;
}
for(const event of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(event,endContact,true);
document.addEventListener('click',e=>{
  if(e.target.closest('button,input,select,label,summary,a,dialog,#stage'))return;
  dismissHandles();
});
document.addEventListener('pointerdown',e=>{
  if(!handlesVisible && e.target.closest('#inspector,#hairList,#hairPieces,#wornPieces')){
    handlesVisible=true;renderStage();
  }
},true);
let lastLayerTap=null;
document.addEventListener('pointerdown',e=>{if(!stage.contains(e.target))lastLayerTap=null;});
stage.onpointerdown=e=>{
  if(interactive)return;
  if(pinching || !e.isPrimary || e.button!==0)return;
  if(category==='eyes' && stepHidden(eyeStep))return;
  const artKey=editingArtwork();
  if(artKey){
    if(!e.target.closest('[data-handles="artwork"],[data-artwork-hit]'))return;
    const screenToParent=artParent(artKey).inverse().multiply(stage.getScreenCTM().inverse());
    blankTap=null;gesture={pointer:e.pointerId};
    drag={pointer:e.pointerId,category,id:selection(),key:artKey,art:activeArt(artKey),frame:baseFrame(),
      action:e.target.dataset.action || 'move',screenToParent,clientStart:[e.clientX,e.clientY],
      start:new DOMPoint(e.clientX,e.clientY).matrixTransform(screenToParent)};
    stage.setPointerCapture(e.pointerId);e.preventDefault();
    if(!handlesVisible){handlesVisible=true;renderStage();}
    return;
  }
  if(bodyOverview())return;
  if(singleFeature()){
    // Keep the tiny mark easy to grab without enlarging the exported SVG.
    const dot=character.querySelector('[data-category="'+eyeStep+'"]');
    if(!dot)return;
    const box=dot.getBoundingClientRect();
    const hit=e.pointerType==='mouse'?14:24;
    if(Math.abs(e.clientX-box.left-box.width/2)>Math.max(hit,box.width/2+4) ||
       Math.abs(e.clientY-box.top-box.height/2)>Math.max(hit,box.height/2+4))return;
    const screenToParent=dot.getScreenCTM().inverse();
    blankTap=null;gesture={pointer:e.pointerId};
    drag={action:'feature',key:eyeStep,pointer:e.pointerId,id:selection(),category,screenToParent,
      clientStart:[e.clientX,e.clientY],start:new DOMPoint(e.clientX,e.clientY).matrixTransform(screenToParent),offset:project[eyeStep]};
    stage.setPointerCapture(e.pointerId);e.preventDefault();return;
  }
  const handle=e.target.closest('[data-handles]'), node=e.target.closest('[data-piece]');
  const shine=category==='eyes' && e.target.closest('[data-eye-shine]');
  const pickShine=shine && eyeStep!=='shine';
  if(pickShine){
    if(eyeSide!=='both')eyeSide=shine.dataset.eyeShine;
    setEyeStep('shine',true);
  }
  if(!handle && !shine && (!node || !Object.hasOwn(categories,node.dataset.category)))return;
  const reselect=!handlesVisible;
  handlesVisible=true;
  let key=shine?shine.dataset.eyeShine+'-iris':handle?.dataset.handles || node.dataset.piece;
  const cat=handle || shine?category:node.dataset.category;
  if(cat!==category)return;
  let stack=null;
  const moveZone=e.target.hasAttribute('data-hair-move');
  if((!handle || moveZone) && isHair(cat) && !multiMode){
    stack=[...new Set(document.elementsFromPoint(e.clientX,e.clientY)
      .map(el=>el.closest('[data-piece]')).filter(el=>el?.dataset.category===cat && stage.contains(el))
      .map(el=>el.dataset.piece))];
    if(moveZone && !stack.includes(piece))stack.push(piece);
    if(stack.includes(piece))key=piece;
  }
  if(multiMode && !selectedKeys.has(key)){selectHair(key);return;}
  const moveShine=cat==='eyes' && eyeStep==='shine' && key.endsWith('-iris');
  if(moveShine && !stage.querySelector('[data-eye-shine="'+key.split('-')[0]+'"]'))return;
  if(cat==='eyes' && eyeStep!=='place' && key.includes('-')){
    const [side,kind]=key.split('-');
    if(eyeSide!=='both')eyeSide=side;
    if(!moveShine && (irisFinish() || kind!==eyeStep)){setEyeStep(kind,true);return;}
  }else if(cat==='eyes'){
    key=key.split('-')[0];
    if(eyeSide!=='both')eyeSide=key;
    eyeStep='place';
  }
  const insert=e.target.dataset.action==='insert-contour';
  const action=insert?'contour':moveShine?'shine-move':e.target.dataset.action || 'move', handleBounds=handle?.dataset.bounds.split(',').map(Number);
  if(isHair(category)){
    if(piece!==key || reselect){piece=key;updateHairControls();refreshHairStage();}
  }else if(!pickShine){piece=key;renderPanel();renderStage();}

  const shape=shapeFor(selection(),key),edit=editsFor(selection(),key);
  const [l,t,r,b]=shape.bounds, center=category==='skin'?[238,323]:[(l+r)/2,category==='eyes'?(t+b)/2:t+(b-t)*.23];
  const local=pose(category,shape,edit);
  const parent=moveShine || action==='contour'?parentPose(key).multiply(local):parentPose(key);
  const inverseParent=parent.inverse();
  const pivot=new DOMPoint(...center).matrixTransform(local);
  const keys=category==='eyes'?activeSides().map(eyeKey).filter(k=>!k.includes('-') || currentEyePart(k).visible):isHair(category)?hairTargets():[key];
  const screenToParent=inverseParent.multiply(stage.getScreenCTM().inverse());
  const start=new DOMPoint(e.clientX,e.clientY).matrixTransform(screenToParent);
  gesture={pointer:e.pointerId};
  const index=insert?insertContourAt(key,start):Number(e.target.dataset.contourPoint);
  if(insert && index<0){gesture=null;e.preventDefault();return;}
  drag={pointer:e.pointerId,category,id:selection(),stack,start,pivot,key,action,clientStart:[e.clientX,e.clientY],moved:false,screenToParent,local,shape,bounds:handleBounds || shape.bounds,
    edits:keys.map(k=>[k,{...defaults,...editsFor(selection(),k)}])};
  if(action.startsWith('width') && isHair(category) && canEditContour(key)){
    const link=hairSymmetry(key);
    drag.centerWidth=link.active && !link.other;
  }
  if(action==='move'){
    const all=[...character.querySelectorAll('[data-piece]')].filter(n=>isHair(category)?isHair(n.dataset.category):n.dataset.category===category);
    const forKey=k=>k===hairGroup?all.filter(n=>n.dataset.category===category):all.filter(n=>(n.dataset.category===category && n.dataset.piece===k) || (category==='eyes' && !k.includes('-') && n.closest('[data-eye]')?.dataset.eye===k));
    const moving=(category==='eyes'?[key]:keys).flatMap(forKey),excluded=new Set((isHair(category)?pairedKeys():keys).flatMap(forKey));
    const outline=n=>n.querySelector(':scope > path') || n;
    const axis=new DOMPoint(238,208).matrixTransform(headTransform()).matrixTransform(stage.getScreenCTM()).x;
    drag.alignment=guides.begin(moving.map(outline),all.filter(n=>!excluded.has(n)).map(outline),axis,screenToParent);
  }
  if(action==='contour'){
    if(isHair(category))drag.link=hairSymmetry();
    drag.point=index;pointKey=key;pointIndex=index;contourInspector();
    renderStage();
  }
  stage.setPointerCapture(e.pointerId);e.preventDefault();
};
stage.onpointermove=e=>{
  if(drag?.pointer!==e.pointerId)return;
  const changedTarget=drag.art?editingArtwork()!==drag.key:
    drag.action==='feature'?drag.key!==eyeStep || featureUnavailable() || stepHidden(eyeStep):category==='eyes' && drag.key!==eyeKey(drag.key.split('-')[0]);
  if(drag.category!==category || drag.id!==selection() || changedTarget){
    stage.releasePointerCapture(e.pointerId);drag=null;gesture=null;return;
  }
  const point=dragPoint(drag,e,multiMode || drag.stack);
  if(!point)return;
  const {start,pivot,action,edits,key}=drag,p=point.matrixTransform(drag.screenToParent);
  if(drag.art){
    const mount=transformArtwork(drag.art,action,start,p);
    if(mount){setArtMount(key,mount);queuePose();}
    return;
  }
  if(action==='feature'){
    setEdit('x',drag.offset.x+p.x-start.x);
    setEdit('y',drag.offset.y+p.y-start.y);
    queuePose();return;
  }
  if(action==='contour'){
    moveContourPoints(key,drag.point,edits,p.x-start.x,p.y-start.y,drag.link);queuePose();return;
  }
  const dx=p.x-pivot.x,dy=p.y-pivot.y,sx=start.x-pivot.x,sy=start.y-pivot.y;
  const factor=Math.hypot(dx,dy)/Math.max(.01,Math.hypot(sx,sy));
  const angle=(Math.atan2(dy,dx)-Math.atan2(sy,sx))*180/Math.PI;
  const poses=edits.map(([,edit])=>edit);
  const movement=drag.alignment?.adjust(p.x-start.x,p.y-start.y,e.altKey) || {dx:p.x-start.x,dy:p.y-start.y};
  const shiftX=sharedDelta(poses,'x',movement.dx,movement.snapped),shiftY=sharedDelta(poses,'y',movement.dy,movement.snapped);
  drag.alignment?.draw(shiftX,shiftY);
  for(const [k,edit] of edits){
    const set=(field,value)=>writeEdit(selection(),k,field,limit(field,value));
    if(action==='shine-move'){
      const dx=p.x-start.x;
      if(eyeSide==='both')set('shineIn',edit.shineIn+(key.startsWith('left')?dx:-dx));
      else set('shineX',edit.shineX+dx);
      set('shineY',edit.shineY+p.y-start.y);
    }
    else if(action==='scale'){set('width',edit.width*factor);set('height',edit.height*factor);}
    else if(action.startsWith('width') || action.startsWith('height')){
      const horizontal=action.startsWith('width'),field=horizontal?'width':'height';
      const [l,t,r,b]=drag.bounds,fromStart=action.includes('-');
      const origin=horizontal?new DOMPoint(fromStart?r:l,(t+b)/2):new DOMPoint((l+r)/2,fromStart?b:t);
      const previous=origin.matrixTransform(drag.local);
      const inv=drag.local.inverse(),axis=horizontal?'x':'y';
      const span=(fromStart?-1:1)*(horizontal?r-l:b-t);
      const delta=p.matrixTransform(inv)[axis]-start.matrixTransform(inv)[axis];
      if(drag.centerWidth || (category==='eyes' && key.includes('-'))){set(field,edit[field]*(1+2*delta/span));continue;}
      set(field,edit[field]*(1+delta/span));
      const size=editsFor(selection(),k)[field]??defaults[field];
      const next=origin.matrixTransform(pose(category,drag.shape,{...edit,[field]:size}));
      set('x',edit.x+previous.x-next.x);set('y',edit.y+previous.y-next.y);
    }
    else if(action==='rotate'){set('angle',edit.angle+((angle+540)%360-180)*(k===key?1:-1));}
    else {
      const x=edit.x+(category==='eyes' && key.includes('-') && k!==key?-shiftX:shiftX);
      writeEdit(selection(),k,'x',Math.max(controls.x[1],Math.min(controls.x[2],x)));
      writeEdit(selection(),k,'y',edit.y+shiftY);
    }
  }
  queuePose();
};
stage.onpointerup=e=>{
  guides.clear();
  if(drag?.pointer!==e.pointerId || drag.category!==category || drag.id!==selection())return;
  afterTouchDrag=e.pointerType==='touch' && Boolean(gesture?.recorded);
  if(poseFrame){cancelAnimationFrame(poseFrame);paintPose();}
  if(drag.art)return;
  if(multiMode && !drag.moved){selectHair(drag.key);return;}
  const {stack}=drag,previous=lastLayerTap;
  lastLayerTap=null;
  if(!drag.moved && stack?.length>1){
    const signature=[selection(),...stack].join('/');
    if(previous?.signature===signature && e.timeStamp-previous.time<400 && Math.hypot(e.clientX-previous.x,e.clientY-previous.y)<9){
      selectHair(stack[(stack.indexOf(piece)+1)%stack.length]);
    }
    lastLayerTap={signature,time:e.timeStamp,x:e.clientX,y:e.clientY};
  }
};
stage.onlostpointercapture=e=>{if(drag?.pointer===e.pointerId){
  const art=drag.art;
  guides.clear();drag=null;gesture=null;
  if(art)renderStage();else refitHair();
}};

async function run(action) {
  try { await action(); }
  catch (error) { message(error.message || '操作失败，请重试'); }
}
function activeArt(key){
  const shelf=project.artwork?.[key];
  return shelf?.items[shelf.selected];
}
function selectArt(key,selected,items=project.artwork[key].items){
  project.artwork={...project.artwork,[key]:{items,selected}};
}
function unwearArt(key){if(activeArt(key))selectArt(key,null);}
function editingArtwork(){
  const key=category==='eyes' && faceChoice()?eyeStep:category;
  if(!activeArt(key))return null;
  if(key==='hairshine' && (!project.hairHighlights || project.hairShineStyle!=='custom'))return null;
  if(category==='eyes' && (stepHidden(key) || stepHidden(eyeStep)))return null;
  return key;
}
const artParent=key=>key==='skin'?new DOMMatrix():headTransform(key,true);
function setArtMount(key,mount){
  const {items,selected}=project.artwork[key];
  if(items[selected].mount.every((value,i)=>value===mount[i]))return;
  remember();
  const updated=items.slice();
  updated[selected]={...items[selected],mount};
  project.artwork={...project.artwork,[key]:{...project.artwork[key],items:updated}};
}
function drawArtworkHandles(key,reuse=false){
  const art=activeArt(key),screen=stage.getScreenCTM();
  if(!screen)return;
  const local=new DOMMatrix(art.mount),matrix=artParent(key).multiply(local);
  const bounds=paddedBounds(art.bounds,matrix,screen,matchMedia('(pointer:coarse)').matches?56:34);
  const [l,t,r,b]=bounds;
  if(!handlesVisible){
    character.append(svg('rect',{'data-edit-overlay':'','data-artwork-hit':'',fill:'transparent',
      x:l,y:t,width:r-l,height:b-t,transform:matrix.toString()}));
    return;
  }
  const {rotation}=drawTransformBox('artwork',matrix,bounds,screen,reuse,false);
  placeFlip(rotation,local.a*local.d-local.b*local.c<0,()=>{
    setArtMount(key,matrixValues(local.translate(l+r,0).scale(-1,1)));
    renderStage();
  },true);
}
function focusArtwork(key){
  interactive=false;scope='all';stopMulti();
  if(key==='clothes' && category==='clothes'){
    // Keep the active shelf when adding another custom garment.
    resetCamera();workspaceMode='library';return;
  }
  if(key==='mouth' || key==='eyes' || key.startsWith('eye:')){
    eyeStep=key==='mouth'?'mouth':key==='eyes'?'place':key.slice(4);
    changeCategory('eyes');
    resetCamera();renderStage();
  }else changeCategory(key);
}
function artworkDestination(){
  if(category==='clothes')return 'cloth:'+figureUI.artGroup();
  if(category!=='eyes')return category;
  const artKey=editingArtwork();
  if(artKey)return artKey;
  return eyeStep==='mouth'?'mouth':eyeStep==='place' || overview() || eyeStep==='nose'?'eyes':'eye:'+eyeStep;
}
function openArtwork(key=artworkDestination()){
  const select=$('artworkType');
  if(isHair(category) && hairScope==='all' && key===category)key='hair-set';
  const clothes=visibleClothes(project.figure || {},{...figureData.slots,outer:'外套'});
  select.replaceChildren();
  for(const [title,entries] of [
    ['人体与五官',Object.entries(artworkTypes)],
    ['眼睛细节',Object.entries(steps).filter(([k])=>k!=='place' && !faceChoice(k)).map(([k,n])=>['eye:'+k,n])],
    ['衣服与配饰',Object.entries(clothes).map(([k,n])=>['cloth:'+k,n])]
  ]){
    const group=document.createElement('optgroup');group.label=title;
    for(const [k,n] of entries)group.append(new Option(n,k));
    select.append(group);
  }
  select.value=key;$('bodyTemplate').textContent='下载'+bodyName(activeBody())+'人体模板 PNG';
  artworkImport.reset(key);
  updateArtworkDialog();$('artworkDialog').showModal();
}
function updateArtworkDialog(){
  const key=$('artworkType').value,shelf=project.artwork?.[key],list=$('artworkChoices');
  $('artworkStatus').textContent='';
  $('artworkUploadLabel').textContent=(key.startsWith('cloth:')?'上传自制衣服':key==='hairshine'?'上传自制高光':'上传贴图')+' · SVG / 图片';
  list.replaceChildren();
  if(key.startsWith('cloth:')){
    for(const garment of uploadedGarments(project.figure)){
      if(garment.art.group!==key.slice(6))continue;
      const label=document.createElement('span');label.textContent=garment.name;
      list.append(artworkCard(key,garment.id,label,garment));
    }
    return;
  }
  if(!shelf?.items.length)return;
  const apply=index=>{
    remember();selectArt(key,index);
    if(key==='hairshine'){project.hairHighlights=index!==null;project.hairShineStyle=index===null?'band':'custom';}
    $('artworkDialog').close();
    if(index!==null)focusArtwork(key);
    else{renderPanel();renderStage();}
  };
  list.append(button('取下自制贴图',!activeArt(key),()=>apply(null)));
  shelf.items.forEach((art,i)=>{
    const card=button(art.name,i===shelf.selected && (key!=='hairshine' || project.hairHighlights && project.hairShineStyle==='custom'),()=>apply(i));
    list.append(artworkCard(key,i,card,art));
  });
}
function artworkCard(key,index,label,art){
  const item=document.createElement('div');item.className='artwork-item';
  const img=document.createElement('img');img.src=art.png;img.alt='';label.prepend(img);
  if(isVector(art.png))label.append(' · SVG');
  const remove=button('删除',false,()=>requestArtworkDeletion(key,index));
  remove.removeAttribute('aria-pressed');remove.setAttribute('aria-label','删除「'+art.name+'」');
  item.append(label,remove);return item;
}
function confirmArtworkDeletion(title,message,done){
  const dialog=$('deleteArtworkDialog');
  $('deleteArtworkTitle').textContent=title;
  dialog.querySelector('p').textContent=message;
  dialog.returnValue='cancel';
  dialog.onclose=()=>{
    dialog.onclose=null;
    if(dialog.returnValue==='delete')done();
  };
  dialog.showModal();
}
function requestClosetDeletion(entry,done){
  if(!entry.row)return requestArtworkDeletion('cloth:'+entry.group,entry.uploadId,done);
  const kind=entry.record.kind==='outfit'?'套装':'单件';
  confirmArtworkDeletion('删除衣柜收藏？','删除'+kind+'「'+entry.record.name+'」及其收藏贴图？当前穿着、自制原件和同名收藏不受影响。此操作无法撤销。',done);
}
function requestArtworkDeletion(key,index,onDeleted){
  const clothing=key.startsWith('cloth:'),shelf=project.artwork?.[key];
  const art=clothing?uploadedGarments(project.figure).find(g=>g.id===index):shelf?.items[index];
  if(!art)return;
  const message='从当前作品删除「'+art.name+'」？'+
    (clothing?'穿着中的同款和副本也会取下，衣柜收藏不受影响。':'')+'可以撤销。';
  confirmArtworkDeletion('删除自制素材？',message,()=>{
    remember();
    if(clothing)project.figure=deleteUploadedGarment(project.figure,index);
    else{
      const {selected}=shelf;
      project.artwork={...project.artwork,[key]:withoutArtItem(shelf,index)};
      if(key==='hairshine' && selected===index && project.hairShineStyle==='custom'){
        project.hairHighlights=false;project.hairShineStyle='band';
      }
    }
    if($('artworkDialog').open){updateArtworkDialog();refreshSharing();}
    refreshEditor();studioSignal('delete-art');
    onDeleted?.();
  });
}
function matrixValues(m){return [m.a,m.b,m.c,m.d,m.e,m.f];}
function bodyTemplateFrame(){
  const doc=documentSvg();doc.append(scene({template:true}));
  doc.style.cssText='position:fixed;visibility:hidden;pointer-events:none';
  document.body.append(doc);
  let box;
  try{box=doc.getBBox();}finally{doc.remove();doc.removeAttribute('style');}
  const left=Math.min(0,Math.floor(box.x)),top=Math.min(0,Math.floor(box.y));
  const right=Math.max(units,Math.ceil(box.x+box.width)),bottom=Math.max(units,Math.ceil(box.y+box.height));
  const size=Math.max(right-left,bottom-top),x=(left+right-size)/2,y=(top+bottom-size)/2;
  doc.setAttribute('viewBox',[x,y,size,size].join(' '));
  return {doc,toWorld:new DOMMatrix().translate(x,y).scale(size/units)};
}
async function eyeArtwork(art,kind,valid,toWorld){
  const id=project.selected.eyes || 'eyes_01',edits=project.edits[id] || {};
  const image=isVector(art.png)?null:new Image();
  if(image){image.src=art.png;await image.decode();if(!valid())return;}
  const targetKind=['art','shine'].includes(kind)?'iris':kind;
  const sides=category==='eyes'?activeSides():['left','right'];
  const [x,y,r,b]=art.bounds;
  transaction(()=>{
    remember();project.selected.eyes=id;unwearArt('eyes');
    for(const side of sides){
      const key=side+'-'+targetKind,assembly=eyePart(catalog,id,edits,side),layer=eyePart(catalog,id,edits,key);
      const m=headTransform('eyes').multiply(pose('eyes',assembly.shape,assembly.edit)).multiply(pose('eyes',layer.shape,layer.edit)).inverse().multiply(toWorld);
      let data;
      if(image){
        const canvas=document.createElement('canvas');canvas.width=canvas.height=units;
        const ctx=canvas.getContext('2d');ctx.setTransform(m);ctx.drawImage(image,x,y,r-x,b-y);
        data=canvas.toDataURL('image/png');
      }else data=frameVector(art.png,art.bounds,m);
      writeEdit(id,key,kind==='shine'?'highlight':'texture',data);
      writeEdit(id,key,'visible',true);
      if(kind==='shine')writeEdit(id,key,'shine','none');
    }
  });
}
const artworkChoices=artworkCards({
  button,thumbnails,openArtwork,
  onWear(id){
    if(wearingArtHair(project,id))return;
    remember();stopMulti();project=wearArtHair(project,id);
    handlesVisible=interactive=false;scope='all';
    refreshEditor();worePart();studioSignal('preset-hair');
  },
  onSingle(key,index){
    const shelf=project.artwork[key];
    if(!shelf.layered && shelf.selected===index && (key!=='hairshine' || project.hairHighlights && project.hairShineStyle==='custom'))return;
    remember();stopMulti();selectArt(key,index);
    if(key==='hairshine'){project.hairHighlights=true;project.hairShineStyle='custom';}
    handlesVisible=interactive=false;scope='all';refreshEditor();worePart();
  },
});

function mountedGarment(key,art,toWorld){
  const group=key.slice(6),figure=project.figure || emptyFigure;
  const mount=art.mount ?? matrixValues(garmentArtPose(figureData,figure,group).inverse().multiply(toWorld));
  const {png,...info}=art;
  const meta={...info,group,body:activeBody(),mount};
  const id='cloth-9'+BigInt('0x'+crypto.randomUUID().replaceAll('-','')).toString().padStart(39,'0');
  return {meta,texture:png,id};
}
function installArtworkBatch({kind,name,entries}){
  const setId=crypto.randomUUID(),single=kind==='single';
  const toWorld=entries.some(e=>!e.art.mount)?bodyTemplateFrame().toWorld:null;
  const layers=entries.map(({key,art},setIndex)=>({key,art:single?art:{...art,setId,setName:name,setIndex}}));
  const first=layers[0].key;
  if(first.startsWith('cloth:')){
    const garments=layers.map(({key,art})=>mountedGarment(key,art,toWorld));
    if(garments.some(({meta})=>!Array.from($('artworkType').options).some(opt=>opt.value==='cloth:'+meta.group)))throw Error('当前素体不支持该衣物，请先换回普通素体');
    focusArtwork('clothes');
    if(single){
      const {meta,texture,id}=garments[0];
      figureUI.addArtwork(meta,texture,id);
    }else figureUI.addArtworkSet(garments);
    renderPanel();renderStage();
  }else if(single){
    const items=[...(project.artwork?.[first]?.items || []),layers[0].art];
    remember();selectArt(first,items.length-1,items);
    if(first==='hairshine'){project.hairHighlights=true;project.hairShineStyle='custom';}
    focusArtwork(first);
  }else{
    for(const {key,art} of layers)art.mount??=matrixValues(artParent(key).inverse().multiply(toWorld));
    const next=wearArtHair(project,setId,layers);
    remember();project=next;
    focusArtwork(customBody()?'haircombo':first);
  }
  $('artworkDialog').close();
  message(single?'已添加「'+name+'」':'已添加「'+name+'」和 '+layers.length+' 件单品，可撤销');
}
const artworkImport=setupArtworkImport({
  template:()=>svgBlob(bodyTemplateFrame().doc),
  onApply:installArtworkBatch,onResult:studioSignal,
});

$('openArtwork').onclick=()=>openArtwork();
$('artworkType').onchange=updateArtworkDialog;
$('bodyTemplate').onclick=()=>run(async()=>{
  const name=bodyName(activeBody()),{doc}=bodyTemplateFrame();
  const url=URL.createObjectURL(svgBlob(doc));
  try{await exportStudioFile('template',await pngFromImage(url),name+'-人体模板-472.png');}finally{URL.revokeObjectURL(url);}
});
let artworkJob=0;
const refreshSharing=setupArtworkSharing({
  get:()=>project,apply:installArtworkBatch,
  begin(){
    const job=++artworkJob,target=project;
    return ()=>job===artworkJob && project===target && $('artworkDialog').open;
  },
});
$('artworkDialog').addEventListener('close',()=>{artworkJob++;});
$('drawArtwork').onclick=()=>run(async()=>{
  const {drawArtwork}=await import('./drawingPad.js');
  if(!$('artworkDialog').open)return;
  const {doc}=bodyTemplateFrame();
  drawArtwork({template:svgBlob(doc),category:$('artworkType').selectedOptions[0].text,
    apply:file=>installArtwork(file,true)});
});
$('artworkFile').onchange=async event=>{
  const input=event.currentTarget,file=input.files[0];input.value='';if(!file)return;
  await installArtwork(file).catch(error=>{$('artworkStatus').textContent=error.message || '图片读取失败，请重试';});
};
async function installArtwork(file,drawn=false){
  const key=$('artworkType').value,target=project,job=++artworkJob;
  const valid=()=>job===artworkJob && project===target && $('artworkDialog').open && !$('artworkSingle').hidden && $('artworkType').value===key;
  const format=drawn?'draw':isSvgFile(file)?'svg':'bitmap';
  let result='cancelled',failure='read';
  try{
    const art=await readCanvasArt(file);if(!valid())return;
    failure='apply';
    const {toWorld}=bodyTemplateFrame();
    if(key.startsWith('cloth:')){
      const {meta,id}=mountedGarment(key,art,toWorld);
      focusArtwork('clothes');
      figureUI.addArtwork(meta,art.png,id);
    }else if(key.startsWith('eye:')){
      await eyeArtwork(art,key.slice(4),valid,toWorld);if(!valid())return;
    }else{
      art.mount=matrixValues(artParent(key).inverse().multiply(toWorld));
      const items=[...(project.artwork?.[key]?.items || []),art];
      remember();selectArt(key,items.length-1,items);
      if(key==='hairshine'){project.hairHighlights=true;project.hairShineStyle='custom';}
    }
    result='apply';
    $('artworkDialog').close();
    if(!key.startsWith('cloth:'))focusArtwork(key);
    else{renderPanel();renderStage();}
    const hidden=(key.startsWith('eye:') || key==='eyes' || key==='mouth') && stepHidden(key.replace(/^eye:/,''));
    message(hidden?'已导入，取消对应部位的隐藏后可见':key.startsWith('eye:')?'已穿上「'+art.name+'」':'拖动贴图移位，拖白点调整大小');
    result='success';
  }catch(error){if(result==='apply'||valid()){result=failure;throw error;}}
  finally{studioSignal(result,format);}
}
function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('无法读取文件'));
    reader.readAsDataURL(blob);
  });
}
async function pngFromImage(url) {
  const img = new Image(); img.src = url;
  await img.decode();
  if (img.naturalWidth !== img.naturalHeight) throw Error('请将素材放在 472 × 472 的透明方形画布上，再载入 PNG');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = units;
  canvas.getContext('2d').drawImage(img, 0, 0, units, units);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('无法生成 PNG')), 'image/png'));
}
async function overlayPng(file) {
  if (file.type !== 'image/png') throw Error('请选择透明 PNG');
  const url = URL.createObjectURL(file);
  try { return await dataUrl(await pngFromImage(url)); }
  finally { URL.revokeObjectURL(url); }
}
function documentSvg() {
  return svg('svg', {viewBox:'0 0 472 472', width:units, height:units});
}
const svgBlob = node => new Blob([new XMLSerializer().serializeToString(node)], {type:'image/svg+xml;charset=utf-8'});

async function exportPieceTemplate(){
  const id = currentEdit().source || selection(), key = piece;
  const doc = documentSvg();
  doc.append(drawPiece(category, shapeFor(selection(), key), {gradient:'flat'}));
  const url = URL.createObjectURL(svgBlob(doc));
  try { await exportStudioFile('template',await pngFromImage(url), id+'-'+key+'.png'); }
  finally { URL.revokeObjectURL(url); }
}
$('template').onclick=()=>run(exportPieceTemplate);
$('save').onclick = () => run(async()=>{
  const saved=project,version=revision;
  const result=await exportStudioFile('project',new Blob([JSON.stringify(project)], {type:'application/json'}), '分片造型.json');
  if(result!=='cancelled' && project===saved && revision===version){savedRevision=revision;dirty=false;}
});
$('bundle').onclick=()=>run(async()=>{
  $('bundle').disabled=true;
  try{
    const {makeBundle}=await import('./studioBundle.js');
    const blob=await makeBundle(project,figureData);
    await exportStudioFile('bundle',blob,'造型和衣柜.json');
  }finally{$('bundle').disabled=false;}
});
$('open').onchange = event => run(async () => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return;
  const {openWork}=await import('./studioBundle.js');
  const {project:restored,count,categoryCount,merge}=await openWork(file,studioAssets.catalog,studioAssets.figures,revisions);
  if (dirty || merge) {
    const dialog = $('replace');
    dialog.querySelector('p').textContent=(dirty?'当前未保存的修改将被替换。':'')+
      (merge?'打开造型，并导入 '+count+' 件衣柜收藏'+(categoryCount?'和 '+categoryCount+' 个分类':'')+'。已有收藏会保留，相同记录会跳过。':'');
    dialog.querySelector('[value="open"]').textContent=merge?'打开并导入':'放弃修改并打开';
    dialog.returnValue = 'cancel';
    const answer = new Promise(resolve => dialog.addEventListener('close', () => resolve(dialog.returnValue), {once:true}));
    dialog.showModal();
    if (await answer !== 'open') return;
  }
  let added;
  if(merge){
    document.querySelector('main').inert=document.querySelector('header').inert=true;
    try{added=await merge();}
    catch{throw Error('未能导入衣柜，请检查本机储存空间后重试');}
    finally{document.querySelector('main').inert=document.querySelector('header').inert=false;}
  }
  dirty = Boolean(merge);
  stopMulti();project=restored;syncStyle();initial=snapshot().project;past=[];future=[];figureUI.clearEdge();revision=savedRevision=++sequence;syncHistory(); renderPanel(); renderStage();
  message(merge?'已打开造型，新增 '+added+' 件收藏，跳过 '+(count-added)+' 件':'已打开作品');
});
function fullFigure(){
  const doc=documentSvg();
  doc.append(scene({scope:'all'}));
  return doc;
}
$('export').onclick = () => run(async () => {
  const doc=fullFigure();
  await preparePortrait(doc);
  expandVectorImages(doc);
  await exportStudioFile('svg',svgBlob(doc),'分片造型.svg');
});
$('exportPortrait').onclick=()=>run(async()=>{
  $('exportPortrait').disabled=true;
  try{
    let blob;
    try{blob=await portraitPng(fullFigure());}
    catch(error){portraitFailed();throw error;}
    await exportStudioFile('portrait',blob,'桌宠透明立绘.png');
  }finally{$('exportPortrait').disabled=false;}
});
window.addEventListener('hair-texture-error',()=>message('头发纹路未能处理，请重新载入图片'));
$('scope').onclick=e=>{
  const choice=e.target.closest('[data-scope]');
  if(!choice)return;
  interactive=choice.dataset.scope==='play' && !interactive;
  scope=choice.dataset.scope==='play'?'all':choice.dataset.scope;resetCamera();renderStage();
};
$('petJump').onclick=()=>feedback.play('jump');
// Missing per-side colour means live inheritance, including on old projects.
// Explicit colours remain independent until the user chooses to re-link.
$('followHair').onclick=()=>{
  if(category!=='eyes' || !selection() || (!matchesHair(piece) && eyeStep!=='lid'))return;
  const freeze=$('followHair').getAttribute('aria-pressed')==='true';
  if(eyeStep==='upper' || eyeStep==='lower'){
    transaction(()=>{setEdit('color',null);setEdit('followHair',freeze?null:true);});
  }else setEdit('color',freeze?(eyeStep==='lid'?lidColor():eyeInk(piece,project.hairColor,{})):null);
  refreshEditor();
};
const outlineLabels={hair:'头发描边',skin:'头与身体描边',clothes:'衣服描边'};
const outlineGroup=()=>isHair(category)||category==='hairshine'?'hair':category;
const inkPanel=$('inkPanel'),inkSettings=$('inkSettings');
const inkStyle=()=>project.outlineStyles?.[outlineGroup()] || defaultInk;
function closeInk(){
  inkPanel.hidden=true;
  inkSettings.setAttribute('aria-expanded','false');
}
function positionInk(){
  if(inkPanel.hidden)return;
  const box=inkSettings.getBoundingClientRect(),h=inkPanel.offsetHeight;
  const width=inkPanel.offsetWidth;
  const x=innerWidth<=440?(innerWidth-width)/2:box.right-width;
  inkPanel.style.left=Math.max(8,Math.min(innerWidth-width-8,x))+'px';
  inkPanel.style.top=Math.max(8,box.bottom+h+16<innerHeight?box.bottom+8:box.top-h-8)+'px';
}
function updateInk(){
  if($('hairOutline').hidden || inkPanel.dataset.group!==outlineGroup())closeInk();
  inkSettings.hidden=$('hairOutline').hidden;
  const {color,width}=inkStyle();
  inkSettings.style.setProperty('--ink-color',color);
  inkSettings.style.setProperty('--ink-width',width*1.7+'px');
  if(inkPanel.hidden)return;
  $('inkTitle').textContent=outlineLabels[outlineGroup()];
  $('inkWidth').value=width;
  $('inkNumber').value=width.toFixed(1);
  if($('inkColor').value!==color)$('inkColor').value=color;
  for(const swatch of $('inkSwatches').querySelectorAll('button'))swatch.setAttribute('aria-pressed',String(swatch.dataset.hex===color));
}
inkSettings.onclick=()=>{
  if(!inkPanel.hidden){closeInk();return;}
  inkPanel.dataset.group=outlineGroup();inkPanel.hidden=false;
  inkSettings.setAttribute('aria-expanded','true');
  updateInk();positionInk();
};
$('inkDone').onclick=()=>{closeInk();inkSettings.focus({preventScroll:true});};
document.addEventListener('pointerdown',e=>{
  if(!inkPanel.hidden && !inkPanel.contains(e.target) && !inkSettings.contains(e.target))closeInk();
},true);
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && !inkPanel.hidden){e.preventDefault();e.stopPropagation();$('inkDone').click();}
},true);
window.addEventListener('resize',positionInk);
function applyInk(patch){
  const group=outlineGroup(),style={...inkStyle(),...patch};
  if(!outlineLabels[group])return;
  if(project.groupOutlines[group] && style.color===inkStyle().color && style.width===inkStyle().width)return;
  remember();
  project.outlineStyles={...project.outlineStyles,[group]:style};
  project.groupOutlines={...project.groupOutlines,[group]:true};
  if(group==='hair')project.hairOutlines={};
  // First activation builds the planes and masks. Later slider ticks only
  // change the one filter shared by those planes.
  if(!interactive && repaintOutline(character,group,style)){updateInk();return;}
  renderStage();
}
for(const input of [$('inkWidth'),$('inkColor')]){
  let session={};
  input.onpointerdown=()=>{session={};};
  input.oninput=()=>{
    const old=gesture;gesture=session;
    try{applyInk(input.type==='range'?{width:input.valueAsNumber}:{color:input.value});}
    finally{gesture=old;}
  };
  input.onchange=()=>{input.oninput();session={};};
}
$('inkReset').onclick=()=>applyInk(defaultInk);
for(const [name,hex] of [['墨黑','#18161d'],['可可','#493943'],['栗棕','#865244'],['蓝灰','#424c70'],['梅紫','#705579'],['豆沙','#bb7686'],['奶油','#ffe1ae'],['白色','#ffffff']]){
  const swatch=button('',false,()=>applyInk({color:hex}));
  swatch.dataset.hex=hex;swatch.style.setProperty('--ink-color',hex);
  swatch.title=name;swatch.setAttribute('aria-label','描边色 · '+name);
  $('inkSwatches').insertBefore(swatch,$('inkColor').parentElement);
}
$('hairOutline').onclick=()=>{
  const group=outlineGroup();
  if(!outlineLabels[group])return;
  remember();
  const outlines={...project.groupOutlines};
  if(outlines[group])delete outlines[group];else outlines[group]=true;
  project.groupOutlines=outlines;
  // A legacy work keeps its per-layer ink until the first whole-hair edit.
  if(group==='hair')project.hairOutlines={};
  renderStage();
};
for(const [key,{name}] of Object.entries(hairLights))$('hairShineStyle').add(new Option(name,key));
$('hairShineStyle').onchange=()=>setHairLight(true,$('hairShineStyle').value);
$('deleteFigureLayer').onclick=()=>{
  const key=editingArtwork();
  if(key)requestArtworkDeletion(key,project.artwork[key].selected);
  else figureUI.deleteLayer();
};
$('hairShine').onchange=()=>setHairLight($('hairShine').checked);
function updateScope(){
  const shape=selection() && shapeFor(selection(),piece);
  const part=figureMode() && (customBody() || category==='clothes')?'单件':multiMode?'所选发片':placementPeer(selection(),piece)?'当前一对':category==='eyes'?(eyeStep==='place'?'整眼':steps[eyeStep]):piece===hairGroup?'整组':isHair(category) && selection() && mirroredHair(selection(),piece)?'镜像片':labels[shape?.kind || piece] || '选中片';
  for(const btn of $('scope').children){
    btn.hidden=unavailableClothingView(btn.dataset.scope) || ((category==='hairshine' || category==='eyes' && stepHidden(eyeStep)) && ['part','piece'].includes(btn.dataset.scope))
      || (editingLegs() && (btn.dataset.scope==='part' || (btn.dataset.scope==='piece' && !project.figure?.clothes?.legwear))) || ((bodyOverview() || category==='eyes' && overview()) && btn.dataset.scope==='piece');
    btn.setAttribute('aria-pressed',String(btn.dataset.scope===(interactive?'play':scope)));
    if(btn.dataset.scope==='play')continue;
    if(btn.dataset.scope!=='all')btn.querySelector('span').textContent='仅看'+(btn.dataset.scope==='part'?categories[category]:part);
  }
  $('petJump').hidden=!interactive;
  const outline=$('hairOutline'),group=outlineGroup();
  outline.hidden=interactive || editingLegs() || !outlineLabels[group];
  const follow=$('followHair');
  follow.hidden=interactive || category!=='eyes' || stepHidden(eyeStep) || !selection() || faceChoice() || !!activeArt('eyes') || (!matchesHair(piece) && eyeStep!=='lid');
  if(!follow.hidden){
    const lashes=eyeStep==='upper' || eyeStep==='lower';
    const linked=activeSides().filter(side=>{
      const edit=editsFor(selection(),eyeKey(side));
      return !edit.color && (!lashes || edit.followHair);
    }).length;
    const all=linked===activeSides().length;
    follow.setAttribute('aria-pressed',all?'true':linked?'mixed':'false');
    follow.textContent=eyeStep==='lid'?'跟随肤色':'跟随发色';
    follow.title=all?(lashes?'恢复深棕色':'保留当前颜色'):follow.textContent;
  }
  outline.textContent=outlineLabels[group] || '';
  const legacy=group==='hair' && Object.values(project.hairOutlines).some(Boolean);
  outline.setAttribute('aria-pressed',legacy?'mixed':String(!!project.groupOutlines?.[group]));
  updateInk();
}

try {
  const [assets,tools]=await Promise.all([loadStudioAssets(),loadRevisions(null,true)]);
  revisions=tools;
  const [data, manifest, figures, sailor, hair, looks] = assets;
  for(const [id,{name,shapes}] of Object.entries(hair)){
    data[id]=shapes;
    manifest.push({categoryKey:id.split('_')[0],id,name});
  }
  // Standalone vector eye parts have no corresponding legacy PNG in the manifest.
  for(const id of Object.keys(data)){
    if(/^eyes_\d+$/.test(id) && !manifest.some(item=>item.id===id))manifest.push({categoryKey:'eyes',id,name:id.slice(5)});
  }
  for(const shelf of Object.values(extraEyeParts)){
    for(const [number,id] of Object.entries(shelf)){
      manifest.push({categoryKey:'eyes',id,name:number.padStart(2,'0')});
    }
  }
  figures.outfits.unshift({name:bodysuit.name,clothes:{coat:bodysuit.id}});
  figures.outfits.push(sailor,...looks.map(look=>expandLook(figures,look)));
  const previewParams=new URLSearchParams(location.search),styleName=previewParams.get('outfit');
  const previewOutfit=styleName==='harbor-sailor'?sailor:figures.outfits.find(o=>o.name===styleName);
  const originalLook=figures.clothes.find(g=>g.wholeLook && g.name===styleName);
  const look=previewOutfit?.figure || (previewOutfit?{clothes:previewOutfit.clothes}:originalLook?{clothes:{[originalLook.slot]:originalLook.id}}:null);
  const requestedBody=previewParams.get('body');
  const explicitBody=requestedBody==='original' || studioBodies.includes(requestedBody);
  project=newStudioProject(figures,explicitBody?requestedBody:originalLook?'original':undefined);
  const body=project.figure.body;
  const canPreview=look && outfitFitsBody(figures,look.clothes,body);
  if(canPreview){
    project.figure=wearGarments(project.figure,{edits:{},trims:[],...look},'outfit').figure;
    project.hairColor='#755456';
    const eyes=project.edits[project.selected.eyes]={};
    for(const side of ['left','right']){
      eyes[side+'-iris']={color:'#526878',irisArt:arcIris};
    }
  }
  if(canPreview || explicitBody){
    if(['#hair','#hairstyles','#preset','#combo'].includes(location.hash) && body!=='original'){
      // Keep the same hairstyle as a fresh 01/02 project in hair previews.
      const eyes=project.edits[project.selected.eyes] ??= {};
      for(const side of ['left','right']){
        Object.assign(eyes,presetParts(eyePresets[0],side,eyes));
      }
      project.hairColor='#735265';
    }
    category='clothes';handlesVisible=false;
  }
  initial=snapshot().project;
  figures.originalSurfaceTargets=()=>{
    const id=project.selected.skin;
    if(!id || editsFor(id,'body').bodyPng)return [];
    const local=figureLayout({body:'original'}).inverse();
    return data[id].map(shape=>({key:shape.key,path:shape.path,pose:local.multiply(pose('skin',shape,editsFor(id,shape.key)))}));
  };
  figures.originalHeadFit=()=>{
    const id=project.selected.skin;
    const headMatrix=id?pose('skin',shapeFor(id,'head'),editsFor(id,'head')):new DOMMatrix();
    const toOriginalHead=new DOMMatrix().translate(76,88).scale(324/209.95,241/159.9).translate(-128.5,-29.95);
    const m=figureLayout({body:'original'}).inverse().multiply(headMatrix).multiply(toOriginalHead);
    return [m.a,m.b,m.c,m.d,m.e,m.f];
  };
  figureData=figures;figures.currentFigure=()=>project.figure;figures.mainHairColor=()=>project.hairColor;
  figures.previousClothes=revisions.previous.earlierClothes;
  studioAssets={catalog:data,figures:{...figures}};
  figureUI=figureEditor({
    visibleLayer:key=>{
      if(key==='skin')return true;
      if(['eyes','mouth','nose'].includes(key)){
        if(project.hideFace)return false;
        const hidden=project.hiddenFeatures || {};
        if(key==='eyes'?hidden.eyes && (hidden.brows || activeArt(key)):hidden[key])return false;
        if(key==='nose')return project.nose && project.nose.style!=='none';
        if(key==='mouth')return activeArt(key) || project.mouthStyle!=='none';
      }
      return project.selected[key] || activeArt(key);
    },
    getLegacyFigure:()=>project.legacyStyle?.figure,
    headChoices:()=>{
      const old=project.legacyStyle;
      if(!old || old.version===18 && typeof old.rearHairLight==='boolean')return;
      const head=source=>source.bodies[activeBody()].find(part=>part.key==='head');
      return {
        current:head(studioAssets.figures),old:head(resolveStyle(studioAssets,old,revisions).figures),
        selected:isWearingLegacyStyle('skin'),restore:()=>wearLegacyStyle('skin'),
        choose:ears=>{
          remember();useCurrentStyle(project,['skin']);
          project.figure={...project.figure,ears};refreshEditor();
        },
      };
    },
    requestClosetDeletion,openArtwork,makePickButton,
    onTouchDrag:()=>{afterTouchDrag=true;},
    closetHost:()=>portrait.matches?$('workspaceModes'):$('figurePanel'),
    data:figures,guides,placeFlip,placeEditRail,visibleRotation,panel:$('figurePanel'),shelf:$('figureLibrary'),navigation:$('figureNavigation'),stage:character,worePart,get:()=>project.figure || emptyFigure,
    set:(value,record=true)=>{if(record)remember();project.figure=value;},
    render:(visible=true)=>{handlesVisible=visible;document.body.classList.toggle('figure-active',category==='clothes' || (category==='skin' && customBody()));renderStage();},
    active:figureMode,canDrag:()=>!interactive && !pinching && !bodyOverview(),mode:()=>category==='clothes'?'clothes':'body',
    openBodyTab:slot=>changeCategory(slot==='base'?'skin':slot),
    openColor:()=>{if(portrait.matches)switchWorkspace('color');},
    openAdjust:()=>switchWorkspace('adjust'),upload:partImage,report:message,selectBody:switchBody,olderBody,bodyTab:()=>workspaceMode,bindOriginalSkin,openSection:key=>{changeCategory(key);switchWorkspace('adjust');},
    previewBody:id=>{
      const thumbnail=svg('svg',{viewBox:'0 0 472 472','aria-hidden':'true'});
      thumbnail.append(drawFigure(figures,newStudioFigure(figures,id),null,'body'));
      return thumbnail;
    }
  });
  catalog = data; items = manifest.filter(i => Object.hasOwn(catalog, i.id));
  if(['#hair','#hairstyles'].includes(location.hash))category='fronthair';
  if(location.hash==='#hairstyles' && customBody()){hairScope='all';lastHairCategory='haircombo';}
  if(location.hash==='#body'){category='skin';workspaceMode='library';}
  if(location.hash==='#clothes')category='clothes';
  if(location.hash==='#hair-highlights'){category=lastHairCategory='hairshine';workspaceMode='library';}
  if(['#eyes','#preset','#combo','#pair'].includes(location.hash)){
    category='eyes';camera=eyeFrame();handlesVisible=false;
    eyeStep=location.hash==='#eyes'?'iris':location.hash==='#combo'?'combo':'preset';
  }
  if(['#nose','#mouth'].includes(location.hash)){category='eyes';eyeStep=location.hash.slice(1);handlesVisible=false;camera=eyeFrame();}
  interactive=new URLSearchParams(location.search).get('mode')==='play';
  if(interactive)resetCamera();
  // An embedded editor receives the real project immediately after its
  // ready handshake. Avoid building and discarding a blank avatar first.
  const embedded=previewParams.get('embed')==='desktop-pet' && parent!==window;
  function activateStudio(){
    document.querySelector('header').inert=false;
    document.querySelector('main').inert=false;
    $('status').textContent='';
  }
  if(!embedded){renderPanel();renderStage();activateStudio();}
  new ResizeObserver(queueCamera).observe(stage);
  panelResize({onTouchDrag:()=>{afterTouchDrag=true;}});
  phoneRail.addEventListener('change',()=>{
    delete $('hairList').dataset.category;
    renderHairLibrary();revealWornPiece();
  });
  if(embedded){
    let draftKey='',temporary=false,timer;
    const post=message=>parent.postMessage(message,location.origin);
    const load=raw=>{
      project=raw?readStudioProject(raw,studioAssets,revisions):newStudioProject(figures);
      stopMulti();past=[];future=[];initial=snapshot().project;
      dirty=false;syncHistory();refreshEditor();
    };
    const saveDraft=()=>{
      if(!draftKey || !dirty)return;
      try{sessionStorage.setItem(draftKey,JSON.stringify(project));}catch{message('草稿空间不足，请及时保存为桌宠');}
    };
    window.addEventListener('pagehide',saveDraft);
    for(const event of ['pointerup','input','keyup'])document.addEventListener(event,()=>{
      clearTimeout(timer);timer=setTimeout(saveDraft,300);
    });
    window.addEventListener('message',event=>{
      if(event.origin!==location.origin || event.source!==parent || event.data?.type!=='vector_pet_init' || draftKey || temporary)return;
      const {charId,spaceId,charName,project:raw}=event.data;
      if(typeof charId!=='string' || typeof spaceId!=='string')return;
      pinClosetSpace(spaceId);
      // 年报临时捏人不读写随行桌宠的草稿。
      temporary=event.data.temporary===true;
      if(!temporary)draftKey='vector_pet_draft_'+JSON.stringify([spaceId,charId]);
      clearTimeout(waiting);
      if(event.data.builtinSully){
        for(const categoryKey of ['fronthair','earhair','back1','back2','eyes']){
          const id=categoryKey+'_sully';
          if(catalog[id])items.push({categoryKey,id,name:'Sully'});
        }
      }
      try{load(raw);}catch(error){
        draftKey='';temporary=false;
        studioLoadError(error?.code==='missing-artwork'?'缺少自制贴图，请先恢复对应的媒体备份。':'无法读取该造型。');
        return;
      }
      $('status').style.removeProperty('pointer-events');
      activateStudio();document.querySelector('h1').textContent=charName+(temporary?' · 年度形象':' · 造型室');
      if(!temporary && usesPreviousHair(raw))message('已保留旧版造型，可在对应分类的「导入」中重新穿戴。');
      try{$('petRestore').hidden=temporary || !sessionStorage.getItem(draftKey);}catch{}
    });
    $('petRestore').onclick=()=>run(async()=>{load(JSON.parse(sessionStorage.getItem(draftKey)));dirty=true;$('petRestore').hidden=true;});
    $('petSave').hidden=$('petBack').hidden=false;
    $('petSave').onclick=()=>{if(draftKey || temporary)post({type:'vector_pet_save',project});};
    window.addEventListener('message',event=>{
      if(event.origin===location.origin && event.source===parent && event.data?.type==='vector_pet_saved' && !temporary){
        dirty=false;try{sessionStorage.removeItem(draftKey);}catch{}post({type:'vector_pet_close'});
      }
    });
    const exitPetStudio=()=>{saveDraft();post({type:'vector_pet_close'});};
    $('petBack').onclick=exitPetStudio;
    window.addEventListener('message',event=>{
      if(event.origin===location.origin && event.source===parent && event.data?.type==='vector_pet_back')exitPetStudio();
    });
    // Keep an exit available even if the host never answers or a saved
    // project is unreadable. Never replace it with an editable blank project.
    function studioLoadError(text){
      const status=$('status');
      status.style.pointerEvents='auto';
      status.textContent=text;
      status.append(button('重试',false,()=>location.reload()),button('返回',false,exitPetStudio));
    }
    const waiting=setTimeout(()=>studioLoadError('尚未收到造型。'),5000);
    post({type:'vector_pet_ready'});
  }
} catch {
  $('status').textContent='部件载入失败。';
  $('status').append(button('重新加载',false,()=>location.reload()));
}
