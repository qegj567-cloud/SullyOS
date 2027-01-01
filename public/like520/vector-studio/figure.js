import {drawGlassLeg,legwearItems,isLegwearPart,readGlass} from './glassLeg.js';
import {drawSpecialBody,readSpecialBody,visibleClothes,legPart} from './specialBody.js';
import {basewearItems,cutFields,cuttingPlane,cutPath} from './basewear.js';
import {readArtImage,readGarmentArt,uploadedGarments} from './customArtwork.js';
import {fitSurfaceEdge,mirrorBodySurface,nearestBodySurface,readBodySurface,surfaceDragDirection} from './bodySurface.js';
import {clippedImage} from './partImages.js';
import {drawnProfile,drawnVertices,tracedEdges,mapDrawnProfiles,readDrawnEdge,splitDrawnEdge} from './drawnEdge.js';
import {mapTrimMount,registerGarment,wardrobePose} from './garmentRegistration.js';
import {newProject,svg} from './geometry.js';
import {defaultStudioHair} from './hairPresets.js';
import {sampleRings} from './curves.js';
import {readTrims,trimName,trimColor,trimInsideDefault,trimBounds,trimPath,trimAnchors,trimInk,flowerCenter,hemFoldPaths} from './trims.js';

export const figureNames={head:'整个头部',neck:'脖子',torso:'躯干',armL:'左臂',armR:'右臂',legL:'左腿',legR:'右腿'};
export function wornStyles(value){
  return Array.isArray(value)?value:value?[value]:[];
}
export function garmentTemplate(data,id,state){
  const source=id?.split('-copy-')[0];
  if(state?.edits?.[id+':whole']?.previousStyle && Object.hasOwn(data.previousClothes || {},source))return data.previousClothes[source];
  return legwearItems.find(g=>g.id===source) || basewearItems.find(g=>g.id===source) || data.clothes.find(g=>g.id===source) || data.retiredClothes?.find(g=>g.id===source) || uploadedGarments(state || data.currentFigure?.()).find(g=>g.id===source);
}
export function garmentName(data,id){
  const template=garmentTemplate(data,id),number=id?.split('-copy-')[1];
  return template?template.name+(number?' · '+number:''):'';
}
export function fitsBody(garment,body){
  // Uploaded clothes use garmentArtPose's common attachment space on 01/02.
  if(garment?.art)return (garment.art.body==='original')===(body==='original');
  return Boolean(garment) && (!garment.bodyFamily || garment.bodyFamily===(body==='original'?'original':'studio'));
}
// Trim coordinates, custom control handles and symmetry pairs stay local.
// Map the mount between the two hosts' rest frames before applying any pose.
function resizedBodyTrim(data,trim,from,to){
  if(!trim.host.startsWith(from+':'))return trim;
  const key=trim.host.slice(from.length+1);
  const before=data.bodies[from].find(part=>part.key===key);
  const after=data.bodies[to].find(part=>part.key===key);
  if(!before || !after)return trim;
  const next={...trim,host:to+':'+key};
  const [l,t,r,b]=before.bounds,[L,T,R,B]=after.bounds;
  if(l===L && t===T && r===R && b===B)return next;
  const sx=(R-L)/(r-l),sy=(B-T)/(b-t);
  const identity=[1,0,0,1,0,0],[m00,m10,m01,m11,x,y]=trim.mount || identity;
  const mount=[m00*sx,m10*sy,m01*sx,m11*sy,L+(x-l)*sx,T+(y-t)*sy];
  if(mount.every((v,i)=>Math.abs(v-identity[i])<1e-9))delete next.mount;
  else next.mount=mount;
  return next;
}
// The head has identical geometry on both bases. Body contours stay local,
// and colour and attached images travel with the character.
export function switchStudioFigure(data,state,body){
  if(state.body===body)return state;
  const edits={...state.edits};
  for(const {key} of data.bodies[body]){
    const from=state.body+':'+key,to=body+':'+key;
    const source={...edits[from]},target={...edits[to]};
    if(key==='head'){
      if(edits[from])edits[to]=edits[from];else delete edits[to];
      delete edits[from];
      continue;
    }
    for(const field of ['color','texture','textureFlip']){
      if(Object.hasOwn(source,field))target[field]=source[field];else delete target[field];
      delete source[field];
    }
    if(Object.keys(source).length)edits[from]=source;else delete edits[from];
    if(Object.keys(target).length)edits[to]=target;else delete edits[to];
  }
  const next={...state,body,edits,headwearVersion:1};
  if(state.trims)next.trims=state.trims.map(trim=>resizedBodyTrim(data,trim,state.body,body));
  return next;
}
// Set the tone only when creating a base. Existing files with no color
// edits still inherit the original skin from their shape catalog.
export const defaultStudioSkin='#ffefe5';
export function newStudioFigure(data,body,symmetry=true){
  const state={body,symmetry,clothes:{},edits:{},headwearVersion:1};
  return body==='original'?state:setSkinTone(data,state,defaultStudioSkin);
}
// A new editor session starts on 01. Keep the legacy project reader and
// explicit original-body preview links independent of the picker.
export const studioBodies=['01','02'];
export function newStudioProject(data,body=studioBodies[0]){
  const project=newProject();
  if(body!=='original'){
    project.figure=newStudioFigure(data,body);
    Object.assign(project.selected,defaultStudioHair);
  }
  return project;
}
// Both segmented bases share a wardrobe. Only the one-piece original needs
// a separate clothing slot, without any copies of face, hair or uploaded art.
export function switchProjectBody(data,project,body){
  const state=project.figure || {body:'original',symmetry:true,clothes:{},edits:{}};
  if(state.body===body)return project;
  const next={...project};
  if(state.body!=='original' && body!=='original'){
    next.figure=switchStudioFigure(data,state,body);
  }else{
    const slots={...project.bodySlots};
    const opposite=id=>id==='01'?'02':'01';
    const previous=slots[state.body];
    // Keep any independent draft made in an older editor recoverable.
    const saveKey=state.body!=='original' && previous && !previous.wardrobeOnly && !slots[opposite(state.body)]
      ?opposite(state.body):state.body;
    const figure=switchStudioFigure(data,state,saveKey);
    slots[saveKey]=slots[saveKey] && !slots[saveKey].wardrobeOnly
      ?{...slots[saveKey],figure}
      :{format:project.format,version:project.version,selected:{...project.selected},edits:{},wardrobeOnly:true,figure};
    const other=opposite(body);
    const loadKey=body==='original' || (slots[body] && !slots[other]?.wardrobeOnly)?body:other;
    const target=slots[loadKey]?.figure;
    next.figure=target?switchStudioFigure(data,target,body):newStudioFigure(data,body,state.symmetry);
    if(slots[loadKey]?.wardrobeOnly)delete slots[loadKey];
    next.bodySlots=slots;
  }
  // An uploaded whole-body image hides the new base. Keep its library item.
  const skin=project.artwork?.skin;
  if(skin?.selected!=null)next.artwork={...project.artwork,skin:{...skin,selected:null}};
  return next;
}
export function setSkinTone(data,state,color){
  const parts=data.bodies[state.body] || [];
  const edits={...state.edits};
  let changed=false;
  for(const part of parts){
    const id=state.body+':'+part.key;
    if((edits[id]?.color || part.color).toLowerCase()===color)continue;
    edits[id]={...edits[id],color};
    changed=true;
  }
  return changed?{...state,edits}:state;
}
export function outfitFitsBody(data,clothes,body,state){
  return Object.values(clothes).flatMap(wornStyles).every(id=>fitsBody(garmentTemplate(data,id,state),body));
}
export function garmentShelf(garment){
  return garment?.shelf || (garment?.slot==='sleeve'?'coat':garment?.slot);
}
// Older ears had a single pair-wide transform, outline and trim host.
// Keep that coordinate space when a saved work refers to the original part.
function garmentParts(template,state,id){
  if(template.legacyPair){
    const host=id+':whole';
    if(Object.keys(state.edits[host] || {}).some(key=>key!=='previousStyle') || state.trims?.some(item=>item.host===host))return [template.legacyPair];
  }
  return template.parts;
}
export function exportGarmentStyle(data,state,slot,activeId,snapshot){
  const template=garmentTemplate(data,activeId);
  if(!template)return null;
  const round3=n=>Math.round(n*1000)/1000;
  const liveParts=figureParts(data,state);
  const parts=garmentParts(template,state,activeId).filter(p=>!state.edits[activeId+':'+p.key]?.removed).map(p=>{
    const key=activeId+':'+p.key;
    const live=liveParts.find(item=>item.id===key);
    if(state.specialBody && !live)return null;
    if(p.glassLeg){
      const edit=state.edits[key];
      return {...p,rings:live.rings,bounds:live.bounds,color:edit?.color || p.color,glass:{...p.glass,...edit?.glass}};
    }
    // The catalog template is always authored in 01 coordinates. Retain the
    // attachment when exporting a style worn on another body.
    const full=live?.registration?{...p,id:key,slot}:live || {...p,id:key,slot};
    const edit=state.edits?.[key] || {};
    const localPose=figurePose({...full,fit:undefined},edit);
    const flipped=localPose.a*localPose.d-localPose.b*localPose.c<0;
    const xform=([x,y])=>{
      const q=new DOMPoint(x,y).matrixTransform(localPose);
      return [round3(q.x),round3(q.y)];
    };
    // Keep the editable settings in the snapshot, but bake the actual cut
    // silhouette (including a sleeveless cut) for static catalog consumers.
    if(template.cut){
      const path=figurePath(full,edit);
      if(!path)return null;
      const ring=sampleRings(path)[0].slice(0,-1).map(xform);
      if(flipped)ring.reverse();
      const xs=ring.map(v=>v[0]),ys=ring.map(v=>v[1]);
      return {...p,rings:[ring],bounds:[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)],color:edit.color || p.color};
    }
    const rawOuter=figurePoints(full,edit).map(xform);
    const outer=flipped?[rawOuter[0],...rawOuter.slice(1).reverse()]:rawOuter;
    const holes=p.rings.slice(1).map(ring=>{
      const pts=ring.map(xform);
      return flipped?[pts[0],...pts.slice(1).reverse()]:pts;
    });
    const rings=[outer,...holes];
    const xs=rings.flat().map(pt=>pt[0]),ys=rings.flat().map(pt=>pt[1]);
    const bounds=[round3(Math.min(...xs)-.8),round3(Math.min(...ys)-.8),round3(Math.max(...xs)+.8),round3(Math.max(...ys)+.8)];
    const rawBends=figureBends(full,edit);
    const bends=(flipped?rawBends.map((_,i)=>rawBends[(rawBends.length-1-i)%rawBends.length]):rawBends).map(v=>v==null?null:round3(v));
    const waves=figureWaves(full,edit);
    const points=figurePoints(full,edit);
    let profiles=figureEdgeProfiles(full,edit).map((prof,i)=>{
      if(prof?.type!=='drawn')return prof?.type==='pleat'?{...prof}:null;
      const vertices=drawnVertices(points[i],points[(i+1)%points.length],prof).map(xform);
      return drawnProfile(flipped?vertices.reverse():vertices);
    });
    if(flipped)profiles.reverse();
    const regions=(full.regions || []).map(reg=>{
      if(reg.curveD){
        const {curveD,...rest}=reg;
        reg={...rest,rings:sampleRings(curveD).map(ring=>ring.slice(0,-1))};
      }
      const nextColor=regionColor(full,reg,edit);
      if(reg.edge){
        const out={...reg};
        if(nextColor)out.defaultColor=nextColor;else delete out.defaultColor;
        return out;
      }
      if(reg.rings){
        const rings=reg.rings.map(rPts=>{
          const mapped=rPts.map(xform);
          return flipped?[mapped[0],...mapped.slice(1).reverse()]:mapped;
        });
        const out={...reg,rings};
        if(reg.ringBends)out.ringBends=reg.ringBends.map(rb=>flipped?rb.map((_,i)=>rb[(rb.length-1-i)%rb.length]):[...rb]);
        if(nextColor)out.defaultColor=nextColor;else delete out.defaultColor;
        return out;
      }
      const regPts=reg.points.map(xform);
      const out={...reg,points:flipped?[regPts[0],...regPts.slice(1).reverse()]:regPts};
      if(reg.bends)out.bends=flipped?reg.bends.map((_,i)=>reg.bends[(reg.bends.length-1-i)%reg.bends.length]):[...reg.bends];
      if(nextColor)out.defaultColor=nextColor;else delete out.defaultColor;
      return out;
    });
    const baked={...structuredClone(p),rings,bounds,color:edit.color || full.color,bends,regions};
    delete baked.curveEdges;delete baked.tailShape;
    delete baked.legacy;delete baked.legacyV2;delete baked.legacySmooth;
    if(profiles.some(Boolean))baked.edgeProfiles=profiles;else delete baked.edgeProfiles;
    if(waves.some(Boolean))baked.waves=waves;else delete baked.waves;
    return baked;
  }).filter(Boolean);
  return {
    version:1,
    kind:'item',
    name:garmentName(data,activeId),
    sourceId:template.id,
    slot,
    figure:snapshot,
    catalogItem:{id:template.id,slot,name:template.name,parts},
  };
}
// Only live instances belong to a combination. A piece can belong to one group.
export function wornCombinations(groups,clothes){
  if(!Array.isArray(groups))return [];
  const available=new Set(Object.values(clothes).flatMap(wornStyles)),result=[];
  for(const group of groups){
    if(!/^(?:cloth-\d+|set-[\w-]+)$/.test(group?.source) || !Array.isArray(group.members))continue;
    const members=group.members.filter(id=>available.delete(id));
    if(members.length)result.push({source:group.source,members,...(group.outfit===true && {outfit:true})});
  }
  return result;
}
// Never reuse these four IDs. Copies and their part edits share the prefix.
const withdrawnGarment=id=>typeof id==='string' && /^cloth-29[6-9](?:-copy-[1-9]\d*)?(?:$|:)/.test(id);
export function withoutWithdrawnClothes(clothes){
  let result=clothes;
  for(const [slot,worn] of Object.entries(clothes)){
    const ids=wornStyles(worn);
    if(!ids.some(withdrawnGarment))continue;
    if(result===clothes)result={...clothes};
    const keep=ids.filter(id=>!withdrawnGarment(id));
    if(keep.length)result[slot]=keep.length===1?keep[0]:keep;
    else delete result[slot];
  }
  return result;
}
export function readFigure(value,{saved=false}={}){
  if(!value || !['original','01','02'].includes(value.body))return null;
  const result={body:value.body,symmetry:value.symmetry!==false,clothes:{},edits:{},headwearVersion:1};
  if(['round','point','wing','longWing','none'].includes(value.ears))result.ears=value.ears;
  readSpecialBody(value,result);
  const removedTrims=new Set();
  if(Array.isArray(value.trims)){
    result.trims=readTrims(value.trims).filter(trim=>{
      if(!withdrawnGarment(trim.host))return true;
      removedTrims.add(trim.id);
      return false;
    });
    for(const trim of result.trims)if(removedTrims.has(trim.peer))delete trim.peer;
  }
  for(const [key,worn] of Object.entries(withoutWithdrawnClothes(value.clothes || {}))){
    if(!/^[a-z]+$/.test(key))continue;
    const ids=[...new Set(wornStyles(worn).filter(id=>typeof id==='string' && /^cloth-\d+(?:-copy-[1-9]\d*)?$/.test(id)))];
    if(key==='legwear'){
      const pair=ids.findLast(id=>legwearItems.some(g=>g.id===id.split('-copy-')[0]));
      if(pair)result.clothes.legwear=pair;
    }else if(ids.length)result.clothes[key]=ids.length===1?ids[0]:ids;
  }
  if(Array.isArray(value.combinations))result.combinations=wornCombinations(value.combinations,result.clothes);
  for(const [key,edit] of Object.entries(value.edits || {})){
    if(withdrawnGarment(key) || (removedTrims.size && removedTrims.has(key.split(':')[0])))continue;
    if(!/^(original|01|02|cloth-\d+(?:-copy-[1-9]\d*)?|trim-[1-9]\d{0,5}):[\w-]+$/.test(key) || !edit || typeof edit!=='object')continue;
    const clean={};
    if(isLegwearPart(key)){
      if(edit.glass)clean.glass=readGlass(edit.glass);
      if(typeof edit.color==='string' && /^#[a-f\d]{6}$/i.test(edit.color))clean.color=edit.color;
      if(edit.removed===true)clean.removed=true;
      result.edits[key]=clean;
      continue;
    }
    if(key.startsWith('cloth-') && key.endsWith(':whole')){
      if(edit.previousStyle===true)clean.previousStyle=true;
      for(const name of Object.keys(cutFields))if(Number.isFinite(edit[name]))clean[name]=Math.max(0,Math.min(100,edit[name]));
    }
    if(edit.garmentArt && /^cloth-9\d{39}(?:-copy-\d+)?:whole$/.test(key))clean.garmentArt=readGarmentArt(edit.garmentArt);
    for(const [name,min,max] of [['trimDepth',.5,60],['trimCount',1,32],['trimBend',-100,100],['tailBend',-100,100],['layer',-layerLimit,layerLimit]])if(Number.isFinite(edit[name]))clean[name]=Math.max(min,Math.min(max,name==='trimCount'?Math.round(edit[name]):edit[name]));
    if(typeof edit.plane==='string' && (edit.plane==='back' || Object.hasOwn(planeOrder,edit.plane)))clean.plane=edit.plane;
    if(typeof edit.trimInside==='boolean')clean.trimInside=edit.trimInside;
    if(/^#[\da-f]{6}$/i.test(edit.trimInsideColor))clean.trimInsideColor=edit.trimInsideColor;
    if(Number.isFinite(edit.trimStroke))clean.trimStroke=Math.max(.2,Math.min(4,edit.trimStroke));
    if(Array.isArray(edit.trimControl) && edit.trimControl.length===2 && edit.trimControl.every(v=>Number.isFinite(v) && Math.abs(v)<=10000))clean.trimControl=[...edit.trimControl];
    if(Array.isArray(edit.trimPoints) && [1,2].includes(edit.trimPoints.length) && edit.trimPoints.every(p=>Array.isArray(p) && p.length===2 && p.every(v=>Number.isFinite(v) && Math.abs(v)<=10000)))clean.trimPoints=edit.trimPoints.map(p=>[...p]);
    for(const [name,min,max] of [['x',-300,300],['y',-300,300],['width',20,240],['height',20,240],['angle',-180,180],['flare',0,100],['wave',0,15],['foldWidth',0,200],['foldDepth',0,60]]){
      if(Number.isFinite(edit[name]))clean[name]=Math.max(min,Math.min(max,edit[name]));
    }
    if(edit.texture)clean.texture=readArtImage(edit.texture);
    if(key.startsWith('cloth-') && edit.removed===true)clean.removed=true;
    if(typeof edit.flipX==='boolean')clean.flipX=edit.flipX;
    if(typeof edit.textureFlip==='boolean')clean.textureFlip=edit.textureFlip;
    if(typeof edit.fitWaist==='boolean')clean.fitWaist=edit.fitWaist;
    if(edit.originalHeadwearFit===true && isHeadphoneKey(key))clean.originalHeadwearFit=true;
    if(edit.followHair===true)clean.followHair=true;
    if(typeof edit.unifiedRegions==='boolean')clean.unifiedRegions=edit.unifiedRegions;
    if(edit.regionColors && typeof edit.regionColors==='object' && !Array.isArray(edit.regionColors)){
      clean.regionColors={};
      for(const [key,color] of Object.entries(edit.regionColors).slice(0,16))if(/^[a-z][a-z0-9-]{0,30}$/i.test(key) && /^#[\da-f]{6}$/i.test(color))clean.regionColors[key]=color;
    }
    if(/^#[\da-f]{6}$/i.test(edit.color))clean.color=edit.color;
    if(Number.isInteger(edit.edge))clean.edge=Math.max(0,Math.min(199,edit.edge));
    if(Array.isArray(edit.bends) && edit.bends.length<=200 && edit.bends.every(v=>v===null || (Number.isFinite(v) && Math.abs(v)<=100)))clean.bends=[...edit.bends];
    if(Array.isArray(edit.waves) && edit.waves.length<=200 && edit.waves.every(v=>Number.isFinite(v) && v>=0 && v<=15))clean.waves=[...edit.waves];
    if(Array.isArray(edit.edgeProfiles) && edit.edgeProfiles.length<=200)clean.edgeProfiles=edit.edgeProfiles.map(p=>p?.type==='pleat' && Number.isFinite(p.count) && Number.isFinite(p.depth)?{type:'pleat',count:Math.max(1,Math.min(12,Math.round(p.count))),depth:Math.max(0,Math.min(15,p.depth))}:key.startsWith('cloth-')?readDrawnEdge(p) || readBodySurface(p):null);
    if(Array.isArray(edit.points) && edit.points.length>=3 && edit.points.length<=200 && edit.points.every(p=>Array.isArray(p) && p.length===2 && p.every(v=>Number.isFinite(v) && Math.abs(v)<=100000)))clean.points=edit.points.map(p=>[...p]);
    // Older contour edits refer to the original landmark order. Keep that
    // outline for edited works; unedited clothes use the current templates.
    if([1,2,3].includes(edit.outlineVersion))clean.outlineVersion=edit.outlineVersion;
    else if(clean.points || clean.bends || clean.wave)clean.outlineVersion=1;
    result.edits[key]=clean;
  }
  // An older project or closet record already positioned these instances
  // against the raw art. Keep that space, including copies and stored edits,
  // without locking newly tried-on accessories to a previous project version.
  if(saved && !value.headwearVersion){
    const keys=[...wornStyles(result.clothes.headwear).map(id=>id+':whole'),...Object.keys(result.edits)];
    for(const key of keys)if(isHeadphoneKey(key))(result.edits[key] ??= {}).originalHeadwearFit=true;
  }
  return result;
}
const smoothGarments=new Set(['cloth-30','cloth-58','cloth-140','cloth-160','cloth-161','cloth-162','cloth-163','cloth-164','cloth-181']);
export function figureParts(data,state){
  if(!state)return [];
  // Keep the original base available to the fitter and motion rig, but
  // exclude hidden hosts before resolving trims and editor hit targets.
  const body=(data.bodies[state.body] || []).filter(p=>!state.specialBody || !legPart(p)).map(p=>({...p,id:state.body+':'+p.key}));
  const pose=body.length?wardrobePose(data.bodies[state.body],state,figurePose):null;
  let targets;
  const surfaceTargets=()=>targets ??= state.body==='original'?(data.originalSurfaceTargets?.() || []):
    body.map(p=>({key:p.key,path:figurePath(p,state.edits[p.id]),pose:figurePose(p,state.edits[p.id])}));
  const clothes=Object.entries(visibleClothes(state)).flatMap(([slot,worn])=>wornStyles(worn).flatMap((id,index)=>{
    const template=garmentTemplate(data,id,state);
    if(template?.slot!==slot || !fitsBody(template,state.body))return [];
    return garmentParts(template,state,id).filter(source=>(!state.specialBody || !legPart(source)) && !state.edits[id+':'+source.key]?.removed).map(source=>{
      const key=id+':'+source.key,edit=state.edits[key] || {};
      if(source.glassLeg){
        const leg=body.find(p=>p.key===source.glassLeg),skin=state.edits[leg.id] || {};
        const m=figurePose(leg,skin);
        return {...source,id:key,slot,garment:id,rings:[displayedFigurePoints(leg,skin)],bounds:leg.bounds,
          fit:[m.a,m.b,m.c,m.d,m.e,m.f],legPath:figurePath(leg,skin)};
      }
      if(source.skinPart){
        const target=body.find(p=>p.key===source.skinPart),skin=state.edits[target.id] || {};
        const m=figurePose(target,skin),settings=state.edits[id+':whole'] || {};
        return {...source,id:key,slot,garment:id,cut:template.cut,surfaceTargets,
          name:source.name+(id===template.id?'':' · '+id.split('-copy-')[1]),
          rings:[figurePoints(target,skin)],smooth:target.smooth,bends:figureBends(target,skin),
          waves:figureWaves(target,skin),bounds:target.bounds,fit:[m.a,m.b,m.c,m.d,m.e,m.f],
          stackOffset:index/wornStyles(worn).length*3,fabric:state.edits[id+':fabric']?.texture,
          planeCut:cuttingPlane(state.body,target,template.cut,settings)};
      }
      if(template.art){
        const mount=garmentArtPose(data,state,template.art.group).multiply(new DOMMatrix(template.art.mount));
        const m=figureLayout(state).inverse().multiply(mount);
        return {...source,id:key,slot,garment:id,customArt:true,fit:[m.a,m.b,m.c,m.d,m.e,m.f],stackOffset:index/wornStyles(worn).length*3};
      }
      const anchor=source.anchor || defaultAttachment(slot,source.key);
      let p=source.tailShape && edit.tailBend?{...source,...template.bendTail(edit.tailBend)}:source;
      const skinPose=(slot==='coat' || slot==='bottom')?pose:null;
      // The low shoe follows the folded sock hem, which is wider than the
      // foot. Keep its arc intact instead of fitting it to individual toes.
      const arcShoe=template.id==='cloth-190',shortBoot=template.id==='cloth-22';
      // Keep the flared cuff in arm space too. Projecting the loose fabric
      // onto the thumb creates a step at the wrist on the shorter body.
      // Broad draped panels keep their cubic outline and all clipped details in one attachment frame.
      const followLimb=shortBoot || arcShoe || source.looseSleeve || source.fitAsUnit;
      if(!followLimb && !source.tailShape && (state.body==='02' || skinPose || slot==='sock' && state.body==='01') && anchor && !source.headAttach && (!source.waist || edit.fitWaist!==false)){
        const neutral={body:state.body,clothes:{},edits:{}};
        const baseFit=source.waist?waistFit(data,skinPose?{...state,clothes:{}}:neutral,source):wardrobeFit(data,skinPose?state:neutral,anchor);
        const sourceFit=source.waist?waistFit(data,{...neutral,body:'01'},source):undefined;
        const leg=slot==='sock' && body.find(p=>p.key===anchor);
        const sock=leg?{id:template.id,body:state.body,legPath:figurePath(leg,state.edits[leg.id])}:null;
        p=registerGarment(data,source,state.body,slot,anchor,sourceFit,baseFit,b=>figurePath(b,{}),ringPath,skinPose,sock);
      }
      const legacy=edit.outlineVersion===1?p.legacy:edit.outlineVersion===2 && (edit.points || edit.bends || edit.waves?.some(Boolean))?p.legacyV2:null;
      const part={...p,...(legacy?{...legacy,bends:legacy.bends,holeBends:legacy.holeBends,edgeProfiles:undefined,pleatFolds:false,legacyOutlineVersion:edit.outlineVersion}:{}),surfaceTargets,slot,id:key,garment:id,stackOffset:index/wornStyles(worn).length*3};
      if(!legacy && smoothGarments.has(template.id))part.softTrace=true;
      if(p.hairLinked || (p.optionalHair && edit.followHair) || ['cloth-33','cloth-120'].includes(template.id)){
        part.hairLinked=true;
        part.color=data.mainHairColor?.() || p.color;
        if(p.earFade && p.hairLinked){
          const tint=edit.color || part.color;
          part.regions=p.regions.map((region,i)=>({...region,defaultColor:lightenFur(tint,i?.73:.37)}));
        }
      }
      if(id!==template.id)part.name=(p.name || template.name)+' · '+id.split('-copy-')[1];
      if(template.bodyFamily==='original'){
        // Convert the 01 placement and group transform back to local coordinates.
        const m=figureLayout(state).inverse().translate(238,323).scale(1/.82,1).translate(-233.475,-194);
        part.fit=[m.a,m.b,m.c,m.d,m.e,m.f];
      }else if(source.ankleFit && state.body==='02'){
        // 02 has the same hip width but a slimmer calf and an inward ankle.
        // Keep the cuff, clipped folds and sole in one frame as the leg moves.
        const [from,to,sx,sy]=source.ankleFit,left=source.key==='left';
        const leg=body.find(p=>p.key===(left?'legL':'legR'));
        const ankle=figurePose(leg,state.edits[leg.id]).translate(left?to:466.95-to,leg.bounds[3]);
        const sole=data.bodies['01'].find(p=>p.key===leg.key).bounds[3];
        const m=ankle.scale(sx,sy).translate(left?-from:from-466.95,-sole);
        part.fit=[m.a,m.b,m.c,m.d,m.e,m.f];
      }else if((arcShoe || shortBoot) && state.body==='02'){
        // Keep one smooth sole. The foot narrows abruptly at the last few
        // rows, so mapping the boot row by row would pinch its corners.
        const left=source.key==='left',leg=body.find(p=>p.key===(left?'legL':'legR'));
        const foot=figurePose(leg,state.edits[leg.id]);
        const m=shortBoot
          ?foot.translate(left?230.6:236.35,375.75).scale(.835,.76).translate(left?-226.15:-240.8,-438.15)
          :foot.translate(left?213.5:253.45,373.4).scale(.91,.84).translate(left?-209:-257.95,-434.6);
        part.fit=[m.a,m.b,m.c,m.d,m.e,m.f];
      }else if(p.waist && state.edits[key]?.fitWaist!==false)part.fit=waistFit(data,state,source);
      else if(p.headAttach)part.fit=headAttachFit(data,state,body,template.id,source,edit,state.edits[id+':whole']?.previousStyle);
      else if(anchor && !source.waist && state.body!=='original')part.fit=wardrobeFit(data,state,anchor,source);
      return part;
    });
  }));
  const hosts=[...body,...clothes];
  const trims=(state.trims || []).flatMap(item=>{
    const host=hosts.find(p=>p.id===item.host);if(!host)return [];
    const mount=mapTrimMount(item,new DOMMatrix(item.mount),host.registration?.forward);
    const bounds=trimBounds(item),[l,t,r,b]=bounds,pose=figurePose(host,state.edits[host.id]).multiply(mount);
    return [{id:item.id+':whole',key:'whole',slot:'trim',hostSlot:host.slot,hostPlane:host.plane,name:trimName(item.kind)+' '+item.id.slice(5),trim:item,bounds,rings:[[[l,t],[r,t],[r,b],[l,b]]],color:trimColor(item.kind),fit:[pose.a,pose.b,pose.c,pose.d,pose.e,pose.f]}];
  });
  return [...hosts,...trims];
}
export function garmentArtPose(data,state,group){
  if(state.body==='original')return new DOMMatrix();
  if(['headwear','face'].includes(group))return headPose(data,state);
  const anchor=['bottom','sock','shoe'].includes(group)?'lower':['collar','bow'].includes(group)?'neck':'torso';
  return new DOMMatrix(wardrobeFit(data,state,anchor));
}
function defaultAttachment(slot,key){
  const side=key==='left'?'L':key==='right'?'R':'';
  if(slot==='sleeve' || slot==='sock' || slot==='shoe')return side && ({sleeve:'arm',sock:'leg',shoe:'foot'}[slot]+side);
  return {coat:'torso',bottom:'lower',collar:'neck',bow:'neck'}[slot];
}
// Artwork is placed on 01. Map its attachment into the selected body before
// applying the garment's own editable transform, including on copies and trims.
function wardrobeFit(data,state,anchor,attachment){
  const foot=anchor.startsWith('foot'),lower=anchor==='lower';
  const key=foot?'leg'+anchor.slice(-1):lower?'torso':anchor;
  const source=data.bodies['01'].find(p=>p.key===key);
  const target=data.bodies[state.body].find(p=>p.key===key);
  const edit=state.edits[state.body+':'+key];
  if(state.body==='01' && !edit && !lower)return undefined;
  const [l,t,r,b]=source.bounds,[L,T,R,B]=target.bounds;
  const sx=(R-L)/(r-l);
  let sy=(B-T)/(b-t),y=t,Y=T;
  if(foot){sy=sx;y=b;Y=B;}
  if(lower){
    y=t+(b-t)*.72;Y=T+(B-T)*.72;
    const ankle=(body)=>data.bodies[body].find(p=>p.key==='legL').bounds[3];
    sy=(ankle(state.body)-Y)/(ankle('01')-y);
  }
  let m=figurePose(target,edit).translate((L+R)/2,Y).scale(sx,sy).translate(-(l+r)/2,-y);
  // A pinned wreath follows the chest, but the hole and beads must stay round.
  if(attachment?.keepRound){
    const cx=(attachment.bounds[0]+attachment.bounds[2])/2;
    m=m.translate(cx,0).scale(sy/sx,1).translate(-cx,0);
  }
  // Follow the hip, keeping the authored tail silhouette on shorter torsos.
  if(attachment?.tailShape){
    const tail=attachment;
    const [x,y]=tail.rings[0][0],root=m.transformPoint(new DOMPoint(x,y));
    // The wide fish fin would dip below 02's feet at its 01 size.
    const size=tail.fitTailToTorso?sy:1;
    m=new DOMMatrix().translate(root.x,root.y).rotate(edit?.angle || 0).scale(edit?.flipX?-size:size,size).translate(-x,-y);
  }
  return [m.a,m.b,m.c,m.d,m.e,m.f];
}
// Positions from the review studio in each body's local head coordinates.
// The artist's width scales around the original bounds, before user edits.
export const headphoneFits={
  'cloth-101':{
    '01':{x:-0.27500417592559545,y:21.915346997244743,width:90},
    '02':{x:-0.2749952129950731,y:17.5322495080909,width:90},
  },
  'cloth-38':{
    '01':{x:3.944757644126043,y:15.34073085962632,width:92},
    '02':{x:-0.2750152770700046,y:10.519373781744491,width:93},
  },
};
const isHeadphoneKey=key=>key.endsWith(':whole') && Object.hasOwn(headphoneFits,key.split(':')[0].split('-copy-')[0]);
// Animal ears sit on the lowered crown. Other mounts remain independent.
const crownDrop=12;
const animalEarItems=new Set(['cloth-32','cloth-33','cloth-119','cloth-120','cloth-188','cloth-266','cloth-267','cloth-270','cloth-271','cloth-272']);
// The three paired blushes were drawn for a wider jaw. Scale about the
// cheek line before applying the head pose, leaving garment edits local.
const blushFits=new Map([
  ['cloth-133',{scale:.76,dy:-3}],
  ['cloth-134',{scale:.76,dy:0}],
  // Both jaws meet the outer tips at (176.12,172.11) and (290.34,171.95).
  // Keep the vertical fit while spanning the full distance between them.
  ['cloth-135',{scale:.65,dy:-4,width:.81875,dx:-.265}],
]);
function headAttachFit(data,state,body,templateId,source,edit,previousStyle){
  if(state.body==='original')return data.originalHeadFit?.();
  const headEdit=state.edits[state.body+':head'];
  const current=!previousStyle && (!!data.previousSlots || (!data.previousHair && !data.legacyLook));
  const drop=current && animalEarItems.has(templateId)?crownDrop:0;
  const blush=current && blushFits.get(templateId);
  const headphones=!edit.originalHeadwearFit && headphoneFits[templateId]?.[state.body];
  if(!drop && !blush && !headphones && (!headEdit || !['x','y','width','height','angle','flipX'].some(k=>headEdit[k]!==undefined)))return undefined;
  const head=body.find(p=>p.key==='head');
  if(!head)return undefined;
  let m=figurePose(head,headEdit).translate(0,drop);
  if(headphones)m=m.multiply(figurePose(source,headphones));
  if(blush){
    const {scale,dy,width=scale,dx=0}=blush;
    const cx=(head.bounds[0]+head.bounds[2])/2,cy=174;
    m=m.translate(cx+dx,cy+dy).scale(width,scale).translate(-cx,-cy);
  }
  return [m.a,m.b,m.c,m.d,m.e,m.f];
}
export function regionColor(part,region,edit={}){
  if(!region)return null;
  return edit.regionColors?.[region.key] || (!edit.unifiedRegions && region.defaultColor) || null;
}
// On very pale cloth the lightness of a tinted ribbon can be almost
// identical to a grey fold. Give its chroma some weight on the dye ramp.
const brightness=([r,g,b])=>.299*r+.587*g+.114*b;
const chroma=rgb=>Math.max(...rgb)-Math.min(...rgb);
const mixChannel=(from,to,fraction)=>from+(to-from)*fraction;
// Both the single piece and the whole look start from the authored palette.
export function paletteTint(original,color){
  const channels=hex=>hex.slice(1).match(/../g).map(pair=>parseInt(pair,16));
  const base=channels(original),chosen=channels(color);
  const pale=Math.min(...base)>218,light=brightness(chosen),peak=Math.max(...chosen);
  // A dark dye brightens towards a more luminous version of its own hue.
  // Fade towards paper white only once the strongest channel is near full.
  const highlight=chosen.map(n=>255-(peak-n)*Math.min(255/Math.max(1,peak),(255-peak)/60));
  const amount=Math.min(1,Math.max(...chosen.map((n,i)=>Math.abs(n-base[i])))/80);
  return (shade,region)=>{
    if(!amount || region?.preserveLight)return shade.toLowerCase();
    const source=channels(shade);
    if(shade.toLowerCase()===original.toLowerCase())return color.toLowerCase();
    const rgb=source.map((channel,i)=>{
      const from=base[i],to=chosen[i];
      if(channel===from)return to;
      return channel<from?to*channel/from:to+(255-to)*(channel-from)/(255-from);
    });
    // Channel scaling by itself pins white to white and crushes pale
    // pleats to a difference of only 1–2 levels on navy. Compress the
    // contrast smoothly on either side of the selected colour instead.
    if(Math.min(...source)>195 && (pale || Math.min(...source)>230)){
      const tint=chroma(source)-chroma(base);
      // On dark white-base sets lift the pastel accents (buttons, caps)
      // above the fabric. Neutral seam and fold shadows still go down.
      const lift=pale && chroma(base)<6 && tint>6?Math.min(1,tint/15)*Math.max(0,118-light):0;
      const delta=brightness(source)-brightness(base)-tint+lift;
      const range=pale?(delta>0?54:Math.max(72,light*.75)):230;
      const strength=1-Math.exp(-Math.abs(delta)/range);
      for(let i=0;i<3;i++){
        const shadow=Math.max(0,1-light/30)*92+(chosen[i]-light)*Math.min(1,light/120);
        const tone=mixChannel(chosen[i],delta>0?highlight[i]:shadow,strength);
        rgb[i]=mixChannel(rgb[i],Math.max(0,tone),amount);
      }
    }else if(pale && light<160){
      // Keep coloured fasteners and embroidery distinct from dark fabric.
      const retain=(1-light/160)*Math.min(1,chroma(source)/48);
      for(let i=0;i<3;i++)rgb[i]=mixChannel(rgb[i],source[i],retain);
    }
    return '#'+rgb.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
  };
}
// Rebuild each accent from the authored palette so repeated swatch changes never drift.
export function garmentPalette(part,color){
  const paint=paletteTint(part.color,color),regionColors={};
  for(const region of part.regions){
    if(!region.defaultColor)continue;
    const tint=paint(region.defaultColor,region);
    if(tint!==region.defaultColor.toLowerCase())regionColors[region.key]=tint;
  }
  return {color,regionColors,unifiedRegions:false};
}
function waistFit(data,state,part){
  const body=data.bodies[state.body==='original'?'01':state.body],torso=body.find(p=>p.key==='torso');
  const edit=state.edits[state.body+':torso'] || {},[l,t,r,b]=torso.bounds,y=t+(b-t)*.72;
  const ring=figurePoints(torso,edit),crossings=[];
  for(let i=0;i<ring.length;i++){
    const a=ring[i],c=ring[(i+1)%ring.length];
    if((a[1]<=y && c[1]>y)||(c[1]<=y && a[1]>y))crossings.push(a[0]+(y-a[1])*(c[0]-a[0])/(c[1]-a[1]));
  }
  let left=crossings.length?Math.min(...crossings):l,right=crossings.length?Math.max(...crossings):r;
  const coatId=wornStyles(state.clothes.coat).findLast(id=>{
    const garment=garmentTemplate(data,id);
    return fitsBody(garment,state.body) && garmentShelf(garment)==='coat' && !garment.parts.some(p=>p.waist);
  });
  const pose=figurePose(torso,edit);
  const coat=coatId && figureParts(data,{...state,clothes:{coat:coatId},trims:[]}).find(p=>p.garment===coatId && p.plane!=='back');
  if(coat){
    const coatEdit=state.edits[coatId+':'+coat.key] || {};
    const mapping=pose.inverse().multiply(figurePose(coat,coatEdit)),edge=sampleRings(figurePath(coat,coatEdit))[0].map(p=>new DOMPoint(...p).matrixTransform(mapping)),hits=[];
    for(let i=0;i<edge.length;i++){
      const a=edge[i],c=edge[(i+1)%edge.length];
      if((a.y<=y && c.y>y)||(c.y<=y && a.y>y))hits.push(a.x+(y-a.y)*(c.x-a.x)/(c.y-a.y));
    }
    // A covering top owns the shoulder-to-hem silhouette: tuck the waistband
    // just inside it rather than letting tiny corners poke out at the sides.
    if(hits.length>=2 && Math.max(...hits)-Math.min(...hits)>(right-left)*.7){
      left=Math.max(left,Math.min(...hits));right=Math.min(right,Math.max(...hits));
    }
  }
  const inset=Math.min(1.5,(right-left)*.04);
  const a=new DOMPoint(left+inset,y).matrixTransform(pose),c=new DOMPoint(right-inset,y).matrixTransform(pose);
  const feet=body.filter(p=>p.key==='legL' || p.key==='legR').map(p=>new DOMPoint((p.bounds[0]+p.bounds[2])/2,p.bounds[3]-10).matrixTransform(figurePose(p,state.edits[state.body+':'+p.key] || {})));
  const hem=feet.reduce((sum,p)=>sum+p.y,0)/feet.length;
  const [L,T,R]=part.waist,dx=c.x-a.x,dy=c.y-a.y,length=Math.hypot(dx,dy)||1;
  const sy=Math.max(20,hem-(a.y+c.y)/2)/(part.bounds[3]-T),sx=dx/(R-L),skew=dy/(R-L);
  const vx=-dy/length*sy,vy=dx/length*sy;
  return [sx,skew,vx,vy,a.x-sx*L-vx*T,a.y-skew*L-vy*T];
}
export function figurePeer(parts,part){
  if(part?.trim?.kind==='hem-fold-1')return null;
  if(part?.trim)return parts.find(p=>p.id!==part.id && p.id===part.trim.peer+':whole' && p.trim?.peer===part.trim.id) || null;
  const paired={sleeveL:'sleeveR',sleeveR:'sleeveL',pantL:'pantR',pantR:'pantL',armL:'armR',armR:'armL',legL:'legR',legR:'legL',left:'right',right:'left',antlerL:'antlerR',antlerR:'antlerL'};
  if(!part || !paired[part.key])return null;
  const owner=part.id.split(':')[0];
  return parts.find(p=>p.id===owner+':'+paired[part.key]) || null;
}

export function changeFigure(data,state,selected,values,preparedParts){
  if(values.color && selected.startsWith(state.body+':') && Object.keys(values).length===1){
    return setSkinTone(data,state,values.color);
  }
  const parts=preparedParts ?? figureParts(data,state),part=parts.find(p=>p.id===selected);
  if(!part)return state;
  const previous=state.edits[selected] || {};
  const source={...previous,outlineVersion:part.legacyOutlineVersion || 3,waves:figureWaves(part,previous),...values};
  if(values.edgeProfiles && part.registration){
    const local=values.points || figurePoints(part,previous);
    source.edgeProfiles=mapDrawnProfiles(values.edgeProfiles,local,part.registration.reverse);
    // Changing the fit of one edge shouldn't resample the remaining
    // curves on the other edges via the body fitting transform.
    if(!values.points && Number.isInteger(values.edge) && previous.edgeProfiles){
      source.edgeProfiles.forEach((profile,i)=>{
        const saved=previous.edgeProfiles[i];
        if(i!==values.edge && profile?.type==='drawn' && saved?.type==='drawn')source.edgeProfiles[i]=saved;
      });
    }
  }
  if(values.points && part.registration)source.points=values.points.map(part.registration.reverse);
  if(Object.hasOwn(values,'trimBend'))delete source.trimControl;
  if(Object.hasOwn(values,'wave'))source.waves=source.waves.map((v,i)=>i===(values.edge ?? source.edge ?? 0)?values.wave:v);
  delete source.wave;
  if(values.regionColors && Object.keys(values.regionColors).length && !Object.hasOwn(values,'unifiedRegions'))delete source.unifiedRegions;
  if(source.unifiedRegions===false)delete source.unifiedRegions;
  if(source.texture===null){delete source.texture;delete source.textureFlip;}
  const edits={...state.edits,[selected]:source};
  const peer=state.symmetry!==false && figurePeer(parts,part);
  if(peer){
    const target={...state.edits[peer.id]};
    for(const key of ['width','height','x','y','angle','flipX','color','foldWidth','foldDepth','trimDepth','trimCount','trimBend','trimStroke','trimInside','trimInsideColor','unifiedRegions','followHair']){
      if(Object.hasOwn(values,key))target[key]=key==='x' || key==='angle'?-values[key]:values[key];
    }
    if(target.unifiedRegions===false)delete target.unifiedRegions;
    if(values.regionColors && Object.keys(values.regionColors).length && !Object.hasOwn(values,'unifiedRegions'))delete target.unifiedRegions;
    const poseForSymmetry=(p,e)=>figurePose(part.headAttach && peer.headAttach?{...p,fit:undefined}:p,e);
    if(part.trim && Object.hasOwn(values,'trimPoints')){
      const head=data.bodies[state.body==='original'?'01':state.body].find(p=>p.key==='head'),axis=(head.bounds[0]+head.bounds[2])/2;
      const hostPart=parts.find(p=>p.id===part.trim.host),peerHost=parts.find(p=>p.id===peer.trim.host);
      const trimSymPose=(p,e,h)=>h?.headAttach && hostPart?.headAttach && peerHost?.headAttach
        ?figurePose({...h,fit:undefined},state.edits[h.id]).multiply(new DOMMatrix(p.trim.mount)).multiply(figurePose({...p,fit:undefined},e))
        :figurePose(p,e);
      const mapping=trimSymPose(peer,target,peerHost).inverse().multiply(new DOMMatrix().translate(2*axis,0).scale(-1,1)).multiply(trimSymPose(part,source,hostPart));
      target.trimPoints=trimAnchors(part,source).map(p=>{const q=new DOMPoint(...p).matrixTransform(mapping);return [q.x,q.y];});
      if(source.trimControl){const q=new DOMPoint(...source.trimControl).matrixTransform(mapping);target.trimControl=[q.x,q.y];}
    }
    if(Object.hasOwn(values,'trimBend'))delete target.trimControl;
    if(Object.hasOwn(values,'regionColors'))target.regionColors={...values.regionColors};
    if(Object.hasOwn(values,'texture')){
      if(values.texture){target.texture=values.texture;target.textureFlip=!source.textureFlip;}
      else{delete target.texture;delete target.textureFlip;}
    }
    if(['points','flare','wave','waves','edge','bends','edgeProfiles'].some(key=>Object.hasOwn(values,key))){
      const head=data.bodies[state.body==='original'?'01':state.body].find(p=>p.key==='head');
      const axis=(head.bounds[0]+head.bounds[2])/2;
      // Reflect the edited outline in character coordinates (or head-local coordinates
      // for head-attached pairs), then bring it into its partner's local coordinates.
      const reflection=new DOMMatrix().translate(2*axis,0).scale(-1,1);
      const mapping=poseForSymmetry(peer,target).inverse().multiply(reflection).multiply(poseForSymmetry(part,source));
      target.flare=source.flare || 0;
      target.points=figurePoints(part,source).map(([x,y])=>{
        const p=new DOMPoint(x,y).matrixTransform(mapping);
        if(peer.sleeve && target.flare){
          const [l,t,r,b]=peer.bounds,amount=target.flare/100;
          const y=(p.y+amount*52*t/(b-t))/(1+amount*52/(b-t));
          const factor=1+amount*(y-t)/(b-t)*.7;
          return [(l+r)/2+(p.x-(l+r)/2)/factor,y];
        }
        return [p.x,p.y];
      }).reverse();
      if(peer.registration)target.points=target.points.map(peer.registration.reverse);
      delete target.wave;
      target.waves=source.waves.map((_,i)=>source.waves[(source.waves.length-2-i+source.waves.length)%source.waves.length]);
      const profiles=figureEdgeProfiles(part,source);
      target.edgeProfiles=profiles.map((_,i)=>{
        const p=profiles[(profiles.length-2-i+profiles.length)%profiles.length];
        if(p?.type==='drawn')return {type:'drawn',samples:p.samples.slice().reverse().map(([u,v])=>[1-u,v])};
        return mirrorBodySurface(p,peer,target.edgeProfiles?.[i]);
      });
      if(peer.registration)target.edgeProfiles=mapDrawnProfiles(target.edgeProfiles,figurePoints(peer,target),peer.registration.reverse);
      target.edge=(target.points.length-2-(source.edge || 0)+target.points.length)%target.points.length;
      const bends=figureBends(part,source);
      target.bends=bends.map((_,i)=>bends[(bends.length-2-i+bends.length)%bends.length]);
      target.outlineVersion=source.outlineVersion;
    }
    edits[peer.id]=target;
  }
  return {...state,edits};
}
export function figurePose(part,edit={}){
  const [l,t,r,b]=part.bounds,cx=(l+r)/2,cy=part.key==='head'?b:t;
  return new DOMMatrix(part.fit).translate(cx+(edit.x || 0),cy+(edit.y || 0)).rotate(edit.angle || 0).scale((edit.flipX?-1:1)*(edit.width ?? 100)/100,(edit.height ?? 100)/100).translate(-cx,-cy);
}
export function figurePoints(part,edit={}){
  const points=edit.points && part.registration?edit.points.map(part.registration.forward):edit.points;
  return flarePoints(part,edit,points || part.rings[0]);
}
function flarePoints(part,edit,points){
  const amount=(edit.flare || 0)/100;
  if(!part.sleeve || !amount)return points;
  const [l,t,r,b]=part.bounds;
  return points.map(([x,y])=>{const f=(y-t)/(b-t);return [x+(x-(l+r)/2)*amount*f*.7,y+amount*f*52];});
}
export function figureFoldPath(part,edit,fold){
  // The authored fold narrows to a point; its two curved sides enclose a face.
  // Deform the face with the sleeve before the shared width/height transform.
  const [a,b,c]=fold.points,dx=c[0]-a[0],dy=c[1]-a[1],length=Math.hypot(dx,dy)||1;
  const amount=(edit.foldWidth ?? 100)/100;
  const base=fold.base || [-dy/length*fold.width,dx/length*fold.width];
  const offset=(p,k)=>[p[0]+base[0]*amount*k,p[1]+base[1]*amount*k];
  const [tip,control,end,outer,back]=flarePoints(part,edit,[a,b,c,offset(c,1),offset(b,.5)]);
  return `M${tip} Q${control} ${end} L${outer} Q${back} ${tip}Z`;
}
export function figureBends(part,edit={}){
  const points=figurePoints(part,edit);
  return points.map((_,i)=>edit.bends?.[i] ?? (!edit.points?part.bends?.[i]:null) ?? null);
}
export function figureWaves(part,edit={}){
  return figurePoints(part,edit).map((_,i)=>edit.waves?.[i] ?? part.waves?.[i] ?? (i===(edit.edge || 0)?edit.wave || 0:0));
}
export function figureEdgeProfiles(part,edit={}){
  if(edit.edgeProfiles && part.registration){
    return mapDrawnProfiles(edit.edgeProfiles,edit.points || part.registration.source,part.registration.forward);
  }
  return figurePoints(part,edit).map((_,i)=>edit.edgeProfiles?edit.edgeProfiles[i] || null:part.edgeProfiles?.[i] || null);
}
export function pleatEdge(points,index,bend,profile){
  const a=points[index],b=points[(index+1)%points.length],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)||1;
  const normal=[-dy/length,dx/length],at=t=>[a[0]+dx*t+normal[0]*length*(bend || 0)/100*2*t*(1-t),a[1]+dy*t+normal[1]*length*(bend || 0)/100*2*t*(1-t)];
  const vertices=[a],seams=[],half=Math.min(profile.depth*.4,length/(profile.count+1)*.13)/length;
  for(let i=1;i<=profile.count;i++){
    const t=i/(profile.count+1),outer=at(t-half),end=at(t+half).map((v,k)=>v+normal[k]*profile.depth);
    vertices.push(outer,end);seams.push({outer,end});
  }
  vertices.push(b);return {vertices,seams,normal};
}
export function figureFolds(part,edit={}){
  if(!part.pleatFolds)return part.folds || [];
  const points=figurePoints(part,edit),bends=figureBends(part,edit),profiles=figureEdgeProfiles(part,edit),rise=(part.bounds[3]-part.bounds[1])*.8;
  return profiles.flatMap((profile,i)=>{
    if(profile?.type!=='pleat' || figureWaves(part,edit)[i])return [];
    const {seams,normal}=pleatEdge(points,i,bends[i],profile);
    return seams.map(({outer,end})=>{
      const tip=end.map((v,k)=>v-normal[k]*rise),control=tip.map((v,k)=>(v+end[k])/2);
      return {points:[tip,control,end],base:outer.map((v,k)=>v-end[k])};
    });
  });
}
export function removeFigureNodes(part,edit,indices){
  const points=figurePoints(part,edit),bends=figureBends(part,edit),waves=figureWaves(part,edit);
  const kept=points.map((_,i)=>i).filter(i=>!indices.has(i));
  if(kept.length<3)return null;
  return {points:kept.map(i=>points[i]),bends:kept.map(i=>bends[i]),
    // Only an edge whose two endpoints survive retains its wave. A newly
    // joined edge never inherits a wave from either of the removed edges.
    waves:kept.map((i,k)=>kept[(k+1)%kept.length]===(i+1)%points.length?waves[i]:0),
    edgeProfiles:kept.map((i,k)=>kept[(k+1)%kept.length]===(i+1)%points.length?figureEdgeProfiles(part,edit)[i]:null),flare:0};
}
export function edgeMidpoint(points,index,bend){
  const a=points[index],b=points[(index+1)%points.length];
  return [(a[0]+b[0])/2-(b[1]-a[1])*bend/200,(a[1]+b[1])/2+(b[0]-a[0])*bend/200];
}
// Collect the editor's hit paths during the same pass as its visible outline.
// Tracing depends on both neighbours, so repeating it per handle is quadratic.
function ringPath(points,smooth,edit={},edge=null,edgePaths){
  let traced,outline='M'+points[edge ?? 0].join(',');
  for(let i=edge ?? 0;i<(edge===null?points.length:edge+1);i++){
    let path='';
    const a=points[i],b=points[(i+1)%points.length];
    const wave=edit.waves?.[i] ?? (i===(edit.edge || 0)?edit.wave || 0:0);
    const surface=edit.surfaceEdges?.[i];
    if(surface){
      if(a!==surface[0][0])path+='L'+surface[0][0].join(',');
      for(const span of surface)path+='C'+span.slice(1).map(p=>p.join(',')).join(' ');
      if(b!==surface.at(-1)[3])path+='L'+b.join(',');
    }else if(wave){
      const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)||1;
      for(let j=0;j<6;j++){
        const t=j/6,u=(j+1)/6,sign=j%2?-1:1;
        const p=k=>[a[0]+dx*k,a[1]+dy*k];
        const c=p(t+(u-t)/3),d=p(t+2*(u-t)/3);
        for(const v of [c,d]){v[0]-=dy/length*wave*sign;v[1]+=dx/length*wave*sign;}
        path+='C'+c.join(',')+' '+d.join(',')+' '+p(u).join(',');
      }
    }else if(edit.edgeProfiles?.[i]?.type==='pleat'){
      path+=pleatEdge(points,i,edit.bends?.[i],edit.edgeProfiles[i]).vertices.slice(1).map(p=>'L'+p.join(',')).join('');
    }else if(edit.bends?.[i]!=null){
      const bend=edit.bends[i] || 0;
      const cx=(a[0]+b[0])/2-(b[1]-a[1])*bend/100,cy=(a[1]+b[1])/2+(b[0]-a[0])*bend/100;
      path+='Q'+cx+','+cy+' '+b.join(',');
    }else if(edit.softTrace && (!edit.edgeProfiles?.[i] || edit.edgeProfiles[i].type==='drawn')){
      traced ??= tracedEdges(points,edit.edgeProfiles);
      path+=traced[i];
    }else if(edit.edgeProfiles?.[i]?.type==='drawn'){
      path+=drawnVertices(a,b,edit.edgeProfiles[i]).slice(1).map(p=>'L'+p.join(',')).join('');
    }else if(smooth){
      const prev=points[(i+points.length-1)%points.length],next=points[(i+2)%points.length];
      const c=a.map((v,k)=>v+(b[k]-prev[k])*.12),d=b.map((v,k)=>v-(next[k]-a[k])*.12);
      path+='C'+c.join(',')+' '+d.join(',')+' '+b.join(',');
    }else path+='L'+b.join(',');
    outline+=path;
    if(edgePaths)edgePaths.push('M'+a.join(',')+path);
  }
  return outline+(edge===null?'Z':'');
}
// Both the canvas handles and the exported outline use the same fitted vertices.
const fittedContours=new WeakMap();
function fittedContour(part,edit){
  if(!part.surfaceTargets || !edit.edgeProfiles?.some(p=>p?.type==='surface'))return null;
  const cached=fittedContours.get(part);
  if(cached?.edit===edit)return cached;
  const raw=figurePoints(part,edit),points=[...raw],targets=part.surfaceTargets(),pose=figurePose(part,edit),toBinding=[];
  const fits=raw.map((a,i)=>{
    let profile=edit.edgeProfiles[i];
    if(profile?.type!=='surface')return null;
    let body=targets.find(p=>p.key===profile.target);
    // Closet items can move between a segmented base and the original one-piece body.
    if(!body && targets.length){
      profile=nearestBodySurface(part,raw,i,pose);
      body=targets.find(p=>p.key===profile?.target);
    }
    if(!body)return null;
    // Waist-fitted garments already inherit the torso's current placement.
    const reference=part.waist && edit.fitWaist!==false?body.pose:new DOMMatrix(profile.frame);
    const j=(i+1)%raw.length,fit=fitSurfaceEdge(reference,body,pose,a,raw[j],edit.edgeProfiles[i].gap);
    if(fit){
      const spans=fit.spans;
      points[i]=spans[0][0];points[j]=spans.at(-1)[3];
      toBinding[i]=pose.inverse().multiply(reference).multiply(body.pose.inverse()).multiply(pose);
    }
    return fit;
  });
  const result={points,edges:fits.map(f=>f?.spans),fits,toBinding,edit};fittedContours.set(part,result);return result;
}
export function figureSurfaceDrag(part,edit,index,start){
  const fit=fittedContour(part,edit)?.fits[index];
  if(!fit)return null;
  const pose=figurePose(part,edit),p=start.matrixTransform(pose);
  const [nx,ny]=surfaceDragDirection(fit,[p.x,p.y]);
  // Project local pointer movement onto the figure-space outward normal.
  return [nx*pose.a+ny*pose.b,nx*pose.c+ny*pose.d];
}
export function displayedFigurePoints(part,edit={}){
  return fittedContour(part,edit)?.points || figurePoints(part,edit);
}
export function figureEdgeCenter(part,edit,index,forInsertion=false){
  const fitted=fittedContour(part,edit);
  const profile=figureEdgeProfiles(part,edit)[index];
  if(profile?.type==='drawn' && figureBends(part,edit)[index]==null && !figureWaves(part,edit)[index]){
    const points=figurePoints(part,edit);
    return splitDrawnEdge(points[index],points[(index+1)%points.length],profile).middle;
  }
  if(!fitted?.edges[index])return edgeMidpoint(figurePoints(part,edit),index,figureBends(part,edit)[index]);
  const spans=fitted.fits[index].base;
  const d=forInsertion?'M'+spans[0][0] + spans.map(s=>'C'+s.slice(1).join(' ')).join(''):figureEdgePath(part,edit,index);
  const path=svg('path',{d});
  const p=path.getPointAtLength(path.getTotalLength()/2);
  const point=forInsertion?new DOMPoint(p.x,p.y).matrixTransform(fitted.toBinding[index]):p;
  return [point.x,point.y];
}
function outerPath(part,edit,index=null,edgePaths){
  const fitted=fittedContour(part,edit);
  const curves=part.sockEdges || part.curveEdges;
  const originalEdges=curves && !edit.points && !edit.bends && !edit.edgeProfiles && !edit.wave && !edit.waves?.some(Boolean)
    && !part.legacyOutlineVersion?curves:null;
  const smooth=edit.points && !edit.bends && part.legacySmooth?true:part.smooth;
  return ringPath(fitted?.points || figurePoints(part,edit),smooth,{...edit,softTrace:part.softTrace,bends:figureBends(part,edit),
    edgeProfiles:figureEdgeProfiles(part,edit),surfaceEdges:fitted?.edges || originalEdges},index,edgePaths);
}
export function figureEdgePath(part,edit,index){
  return outerPath(part,edit,index);
}
export function figurePath(part,edit={},edgePaths){
  if(part.trim)return trimPath(part,edit);
  const outline=outerPath(part,edit,null,edgePaths);
  if(part.cut)return cutPath(outline,part.planeCut);
  return outline+part.rings.slice(1).map((p,i)=>ringPath(p,part.smooth,{bends:part.holeBends?.[i],softTrace:part.softTrace})).join('');
}
// Measure only visible silhouettes. Texture images, masks and editing handles
// often span the full drawing canvas, well beyond the actual garment.
export function paintedBounds(root){
  const inverse=root.getScreenCTM()?.inverse();
  if(!inverse || !Number.isFinite(inverse.a))return null;
  const shapes=root.querySelectorAll('[data-figure-part] > path:first-of-type,[data-category] > path:first-of-type,[data-artwork] > image');
  let top=Infinity,bottom=-Infinity,half=0;
  for(const shape of shapes){
    if(shape.closest('defs,clipPath,mask'))continue;
    const box=shape.getBoundingClientRect();
    if(!box.width || !box.height)continue;
    const l=new DOMPoint(box.left,box.top).matrixTransform(inverse);
    const r=new DOMPoint(box.right,box.bottom).matrixTransform(inverse);
    top=Math.min(top,l.y);
    bottom=Math.max(bottom,r.y);
    half=Math.max(half,236-l.x,r.x-236);
  }
  return Number.isFinite(top)?{top,bottom,half}:null;
}

// A still image needs a finite canvas. Keep this framing out of the live
// puppet so that a taller accessory never changes its on-screen size.
export function figureFrame(root){
  let host;
  try{
    if(!root.isConnected){
      host=document.createElement('div');
      host.style.cssText='position:fixed;inset:0 auto auto 0;width:472px;height:472px;visibility:hidden;pointer-events:none';
      host.attachShadow({mode:'closed'}).append(root);
      document.body.append(host);
    }
    const box=paintedBounds(root);
    if(!box)return [0,0,472,472];
    const floor=438;
    const size=Math.ceil(Math.max(472,(floor-box.top+6)*472/floor,box.bottom-box.top+12,box.half*2+12));
    return [236-size/2,Math.max(floor*(1-size/472),box.bottom+6-size),size,size];
  }finally{
    if(host){root.remove();host.remove();}
  }
}
export function figureLayout(state){
  return state?.body==='original'?new DOMMatrix().translate(238,315).scale(.85,.4).translate(-234,-190):new DOMMatrix();
}
const clothingOrder={back:20,sock:50,shoe:60,bottom:70,sleeve:75,coat:80,collar:120,bow:130,bag:145,face:160,headwear:170};
const slotPlanes={back:'back',face:'front',headwear:'front'};
// SVG paints from back to front. The fixed groups are landmarks, not
// fences: each garment or trim can occupy any gap, even when hair is changed.
export const figurePlanes=[
  ['underHair','clothesBack','back2','发尾'],
  ['afterTail','clothesTail','back1','头顶后发'],
  ['afterCrown','clothesCrown','tuft','呆毛'],
  ['behindHead','clothesBackAccessory','skin','头与身体'],
  ['clothes','clothes','eyes','眼睛与眉毛'],
  ['afterEyes','clothesEyes','nose','鼻子'],
  ['afterNose','clothesNose','earhair','耳发'],
  ['afterSide','clothesSide','fronthair','刘海'],
  ['afterFringe','clothesFringe','mouth','嘴巴'],
  ['front','clothesFront'],
];
const planeOrder=Object.fromEntries(figurePlanes.map(([key],i)=>[key,i]));

// Older looks used one back plane split at the first wing. Compute that
// split on the sorted legacy pieces only; never migrate a saved look on read.
export function figureStack(data,state,parts){
  const groups=new Map(figurePlanes.map(([key])=>[key,[]]));
  const back=state.clothes?.back;
  const previous=data.previousSlots?[back].flat().some(id=>state.edits[id+':whole']?.previousStyle):data.previousHair || data.legacyLook;
  let aboveHair=false;
  const clothes=parts.filter(p=>p.slot).sort((a,b)=>figureLayer(a,state,parts)-figureLayer(b,state,parts));
  for(const p of clothes){
    let key=figurePlane(p,state);
    if(key==='back'){
      if(back && !previous && (p.hostSlot || p.slot)==='back')aboveHair=true;
      key=aboveHair?'behindHead':'underHair';
    }
    groups.get(key).push(p);
  }
  return groups;
}
export const layerLimit=10000;
export function figureLayer(part,state,parts){
  const explicit=state.edits[part.id]?.layer;if(Number.isFinite(explicit))return explicit;
  if(part.trim?.kind==='hem-fold-1')return 140;
  if(part.trim){const host=parts.find(p=>p.id===part.trim.host);return host?Math.min(layerLimit,figureLayer(host,state,parts)+.5):81;}
  return (part.defaultLayer ?? clothingOrder[part.slot] ?? 40)+(part.stackOffset || 0);
}
export function figurePlane(part,state){
  return state.edits[part.id]?.plane
    || (part.trim?state.edits[part.trim.host]?.plane || part.hostPlane || slotPlanes[part.hostSlot]:part.plane || slotPlanes[part.slot])
    || 'clothes';
}
function lightenFur(hex,amount){
  return '#'+hex.slice(1).match(/../g).map((v,i)=>{
    const channel=parseInt(v,16),light=[255,249,245][i];
    return Math.round(channel+(light-channel)*amount).toString(16).padStart(2,'0');
  }).join('');
}
// Like Chibi's decor_012, let the root fade across a curved band about
// one fifth of the ear height. An off-ear center keeps the outside rim solid.
function fadeEar(node,part){
  node.setAttribute('data-ear-root','');
  const id='ear-root-'+part.id,left=part.key==='left' || part.key==='antlerL';
  // Root masks on the newer ears and horns have individual centres,
  // radii and transition widths in the left piece's bounding box.
  const [cx,cy,r,width]=Array.isArray(part.earFade)?part.earFade:[1.22,1.22,.84];
  const gradient=svg('radialGradient',{id:id+'-fade',cx:left?cx:1-cx,cy,r});
  for(const [offset,opacity] of [[.72,0],[.79,.1],[.86,.5],[.93,.9],[1,1]]){
    gradient.append(svg('stop',{offset:width?1-(1-offset)*width/(.28*r):offset,'stop-color':'white','stop-opacity':opacity}));
  }
  const defs=svg('defs'),mask=svg('mask',{id,maskContentUnits:'objectBoundingBox'});
  mask.append(svg('rect',{x:0,y:0,width:1,height:1,fill:'url(#'+id+'-fade)'}));
  defs.append(gradient,mask);node.append(defs);node.setAttribute('mask','url(#'+id+')');
}
// Ignore isolated sub-pixel colour islands. Never remove an
// editable garment or a structural hole based on its area.
function traceSpeck(points){
  if(points.length>5)return false;
  return Math.abs(points.reduce((area,[x,y],i)=>{
    const [u,v]=points[(i+1)%points.length];
    return area+x*v-y*u;
  },0))<=2;
}
// CLIP layer 191 is clipped to the shared 01/02 neck. Keep its original
// #ffe8dc → #ffcdb2 channel ratios when the wearer changes skin tone.
const neckShadowPath='M223 180H243V191.1L235 193.27Q233 193.64 231 193.32L223 191.1Z';
function neckShadowColor(color){
  const factors=[1,205/232,178/220];
  return '#'+color.slice(1).match(/../g).map((v,i)=>Math.round(parseInt(v,16)*factors[i]).toString(16).padStart(2,'0')).join('');
}
// Reuse the rendered face contour including any point edits. Only the
// inner hairline is independent of the head. Its ends taper into the temples.
export function hairBaseLayer(fill,headPath,id){
  const layer=svg('g',{'data-hair-base':'',fill,'pointer-events':'none'});
  const clip=svg('clipPath',{id});
  clip.append(svg('path',{d:'M146,139C160,111 174,82 200,70C210,65 224,61 233,61C242,61 256,65 266,70C292,82 306,111 320,139H400V-100H60V139Z'}));
  layer.append(clip,svg('path',{d:headPath,'fill-rule':'evenodd','clip-path':'url(#'+id+')'}));
  return layer;
}
// Only the added long wings use their own pigment.
export function earLayer(part,style='round',skin=defaultStudioSkin){
  const layer=svg('g',{'data-ears':style});
  if(style==='none')return layer;
  const index={round:0,point:1,wing:2,longWing:3}[style];
  const fill=style==='longWing'?'#fff6e9':skin;
  layer.append(svg('path',{d:part.ears[index] || part.ears[0],fill,'fill-rule':'evenodd'}));
  return layer;
}
export function drawFigure(data,state,only,kind,plane,preparedParts,dressed=true,ordered=false){

  const group=svg('g',{'data-figure':kind,transform:figureLayout(state).toString()});
  const parts=preparedParts?preparedParts.slice():figureParts(data,state);
  if(kind==='body' && !only && state.specialBody){
    const torso=parts.find(p=>!p.slot && p.key==='torso'),edit=state.edits[torso.id];
    group.append(drawSpecialBody(state,edit?.color || torso.color,figurePose(torso,edit)));
  }
  if(kind==='clothes' && !ordered)parts.sort((a,b)=>{
    const planes=plane?0:(planeOrder[figurePlane(a,state)] ?? 0)-(planeOrder[figurePlane(b,state)] ?? 0);
    return planes || figureLayer(a,state,parts)-figureLayer(b,state,parts);
  });
  for(const part of parts){
    if((kind==='clothes')!==Boolean(part.slot) || (only && only!==part.id) || (plane && figurePlane(part,state)!==plane))continue;
    // In the assembled character the clothing occupies its matching leg's
    // place in the rig. Clothing-only exports draw that same item directly.
    if(part.glassLeg && dressed && preparedParts && !only)continue;
    const glass=part.glassLeg?part:dressed && !part.slot && state.clothes.legwear && parts.find(p=>p.glassLeg===part.key);
    const edit=state.edits[part.id] || {},node=svg('g',{'data-figure-part':part.id,transform:figurePose(part,edit).toString()});
    if(glass){
      drawGlassLeg(node,glass.legPath,glass,state.edits[glass.id]);
      group.append(node);continue;
    }
    if(part.trim)node.setAttribute('data-trim-host',part.trim.host);
    if(part.hairLinked)node.setAttribute('data-hair-linked','');
    if(part.earFade)fadeEar(node,part);
    if(part.skinPart)node.setAttribute('data-basewear',part.skinPart);
    const d=figurePath(part,edit);
    const color=edit.color || part.color;
    // Keep ears on the head bone, behind the editable face and its texture.
    if(part.key==='head' && part.ears && state.ears!=='none'){
      node.append(earLayer(part,state.ears,color));
    }
    if(part.trim?.kind==='hem-fold-1' && edit.trimInside!==false){
      const inside=svg('g',{'data-trim-inside':''});inside.append(svg('path',{d:hemFoldPaths(part,edit).inside,fill:edit.trimInsideColor || trimInsideDefault}));node.append(inside);
    }
    node.append(svg('path',{d,...(part.trim?trimInk(part,edit,color):{fill:part.customArt?'transparent':color,'fill-rule':'evenodd'})}));
    if(part.trim?.kind.startsWith('flower-'))node.append(svg('path',flowerCenter(part,edit)));
    // Keep the fin light separate from the dye. Object bounds follow the
    // tail pose and contour edits, including at either bend limit.
    if(part.tailLight){
      const id='tail-light-'+part.id;
      const light=svg('linearGradient',{id,x1:0,y1:0,x2:.993,y2:-.084});
      for(const [offset,opacity] of [[0,.42],[.15,.51],[.25,.50],[.35,.43],[.45,.27],[.62,.18],[.76,.03],[.9,0]]){
        light.append(svg('stop',{offset,'stop-color':'white','stop-opacity':opacity}));
      }
      node.append(light,svg('path',{d,fill:'url(#'+id+')','fill-rule':'evenodd','pointer-events':'none'}));
    }
    const legacyHead=data.legacyLook && (!data.previousSlots || data.previousSlots.includes('skin'));
    const neckShadow=!legacyHead && !part.slot && part.key==='neck' && studioBodies.includes(state.body);
    if(neckShadow || part.regions?.some(region=>region.raised || regionColor(part,region,edit))){
      const id='figure-regions-'+part.id,clip=svg('clipPath',{id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));
      const regions=svg('g',{'clip-path':`url(#${id})`,'pointer-events':'none'});
      node.append(clip,regions);
      if(neckShadow)regions.append(svg('path',{'data-neck-shadow':'',d:neckShadowPath,fill:neckShadowColor(color)}));
      for(const region of part.regions || []){
        let fill=regionColor(part,region,edit) || (region.raised?color:null);if(!fill)continue;
        if(region.softLight){
          const id='region-light-'+part.id+'-'+region.key;
          const light=svg('radialGradient',{id,cx:part.key==='right'?.28:.72,cy:.33,r:.63});
          light.append(svg('stop',{offset:0,'stop-color':fill}),svg('stop',{offset:1,'stop-color':fill,'stop-opacity':0}));
          node.append(light);
          fill='url(#'+id+')';
        }
        // A smooth sleeve outline can still have straight woven bands and sharp star buttons.
        const softTrace=part.softTrace && (!part.sleeve || region.smooth);
        const curve=state.body==='02' && region.curveD02 || region.curveD;
        const regPath=region.edge?d:curve?curve:region.rings
          ?region.rings.map((pts,idx)=>softTrace && traceSpeck(pts)?'':
            ringPath(flarePoints(part,edit,pts),Boolean(region.smooth),{bends:region.ringBends?.[idx],softTrace})).join('')
          :ringPath(flarePoints(part,edit,region.points),Boolean(region.smooth),{bends:region.bends});
        (region.raised?node:regions).append(svg('path',{'data-color-region':region.key,...(region.edge?{d:regPath,fill:'none',stroke:fill,'stroke-width':region.edge,'stroke-linejoin':'round'}:{d:regPath,fill,'fill-rule':'evenodd'})}));
      }
    }
    const foldShapes=figureFolds(part,edit);
    if(foldShapes.length && (edit.foldDepth ?? 18)>0 && (edit.foldWidth ?? 100)>0){
      const id='figure-folds-'+part.id,clip=svg('clipPath',{id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));
      const tone=1-(edit.foldDepth ?? 18)/100;
      const fill='#'+color.slice(1).match(/../g).map(v=>Math.round(parseInt(v,16)*tone).toString(16).padStart(2,'0')).join('');
      const folds=svg('g',{'data-folds':'','clip-path':`url(#${id})`,'pointer-events':'none',fill});
      for(const fold of foldShapes){
        const zone=regionColor(part,part.regions?.find(r=>r.key===fold.region),edit);
        const shaded=zone?'#'+zone.slice(1).match(/../g).map(v=>Math.round(parseInt(v,16)*tone).toString(16).padStart(2,'0')).join(''):fill;
        folds.append(svg('path',{d:figureFoldPath(part,edit,fold),fill:shaded}));
      }
      node.append(clip,folds);
    }
    if(part.fabric)clippedImage(node,d,part.fabric,'fabric-'+part.id);
    clippedImage(node,d,edit.texture,'figure-image-'+part.id,part.bounds,edit.textureFlip);group.append(node);
  }
  return group;
}
// Native hair groups in the 01/02 head coordinate system. Keep the original
// paths and pivots for saved contour pins, mirrors and cross-style edits.
// Vertical offset on the 472 px studio canvas, converted to the shared 01/02 head grid.
const rearHairDrop=crownDrop*241/159.9;
export function hairFit(category){
  switch(category){
    case 'fronthair':return new DOMMatrix([.913,0,0,.94,20.9,19.24]);
    case 'earhair':return new DOMMatrix([.8178,0,0,.869,43.4,41.59]);
    case 'back1':{
      // Lower the crown while keeping the cap's lower arc behind the jaw.
      const crown=46,eyeLine=261,shrink=rearHairDrop/(eyeLine-crown);
      return new DOMMatrix([.982,0,0,.982-shrink,4.29,3.97+eyeLine*shrink]);
    }
    case 'back2':return new DOMMatrix([.982,0,0,.982,4.29,3.97+rearHairDrop]);
    case 'tuft':return new DOMMatrix().translate(0,rearHairDrop);
  }
}
export function headPose(data,state,category,uploaded=false){
  const head=data.bodies[state.body].find(p=>p.key==='head'),[l,t,r,b]=head.bounds;
  // Preserve the original registration box for hats and saved hair edits.
  const pose=figurePose(head,state.edits[state.body+':head']).translate(l,t).scale((r-l)/324,(b-t)/241).translate(-76,-88);
  const previous=!data.previousSlots || data.previousSlots.includes(category);
  if(previous && data.legacyLook)return pose;
  // User artwork has its own mount in the original coordinate space.
  const fit=!uploaded && !(previous && data.previousHair) && hairFit(category);
  if(fit)return pose.multiply(fit);
  if(category==='earhair')return pose.translate(238,0).scale(.94,1).translate(-238,0);
  if(['eyes','nose','mouth'].includes(category)){
    if(previous && data.previousFace)return pose.translate(238,category==='mouth'?203:201).scale(.933,.93).translate(-238,-201);
    // Raise the whole eye assembly two head units without changing its pivot or scale.
    if(category==='eyes')return pose.translate(238,199).scale(.933,.93).translate(-238,-201);
    const unit=241/(4*159.9);
    const y=category==='nose'?257-4*unit-1:257;
    return pose.translate(238,y).scale(.933,.98).translate(-238,-257);
  }
  return pose;
}
