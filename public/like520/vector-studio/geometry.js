import {isLowerTail} from './hairChoices.js';
import {restorePairs,validFrame} from './hairMirror.js';
import {readArtwork,readArtImage} from './customArtwork.js';
import {isVector} from './vectorArtwork.js';
import {eyeLights,hairLights,mouthStyles,noseStyles} from './drawnFinishes.js';
import {mouthShapes} from './mouthShapes.js';
import {clippedImage} from './partImages.js';
import {readFigure} from './figure.js';
import {warpPath} from './curves.js';
import {deformContour,eyeContour,maxContourNodes} from './contour.js';
import {applyHairTexture} from './hairTexture.js';
export const units = 472;
export const categories = { fronthair: '前发', earhair: '耳发', back1: '头顶', back2: '发尾', tuft: '呆毛', eyes: '五官', skin:'头与身体', clothes:'衣服' };
export const labels = { tuft:'呆毛', left: '左片', right: '右片', center: '中片', whole: '整片', 'root-left':'左发窝', 'root-right':'右发窝', head:'头部', body:'身体',
  crown:'发顶', 'braid-mark':'编发纹路', 'braid-band':'发绳', 'fold-left':'左暗线', 'fold-right':'右暗线', 'side-left':'左鬓发', 'side-right':'右鬓发','under-right':'右侧底片', 'wisp-left':'左细发', 'wisp-right':'右细发', 'root-center':'中发窝',
  iris:'眼珠', upper:'上睫毛', white:'眼白', lower:'下睫毛', lid:'眼皮', brow:'眉毛' };
export const controls = {
  x: ['左右', -180, 180, 0, 'px'], y: ['高低', -180, 180, 0, 'px'],
  width: ['宽度', 25, 220, 100, '%'], height: ['长度', 25, 220, 100, '%'],
  angle: ['旋转', -180, 180, 0, '°'], curve: ['方圆', -100, 100, 0, ''],
  topHeight: ['顶部高度', -20, 20, 0, 'px'], margin: ['眼角余量', -12, 20, 0, 'px'], flank: ['侧边弧度', -75, 75, 0, '%'],
  shineAngle:['高光旋转',-180,180,0,'°'], shineCurve:['高光方圆',-100,100,0,''],
  shineSize:['高光大小',20,240,100,'%'],shineWidth:['高光宽度',20,240,100,'%'],shineHeight:['高光高度',20,240,100,'%'],
  shineX:['同向左右',-32,32,0,'px'],shineY:['高光高低',-32,32,0,'px'],shineIn:['外扩 / 内收',-32,32,0,'px'],
};
export const arcIris='arc';
export const hairLightStyles={band:{name:'柔光带',path:'M70 158 Q235 83 405 158 L405 164 Q235 100 70 164Z'},...hairLights};
export const shineNames={dot:'圆点',star:'五角星',cross:'十字',spark:'四角星'};
export const defaults = Object.fromEntries(Object.entries(controls).map(([key, spec]) => [key, spec[3]]));

export function svg(tag, attributes = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function bendPoint(x, y, bounds, amount) {
  if (!amount) return [x,y];
  const [l, t, r, b] = bounds;
  const cx = (l+r)/2, cy = (t+b)/2;
  const nx = (x-cx)/(r-l), ny = (y-cy)/(b-t);
  const major = Math.hypot(nx**4,ny**4)**.25;
  const factor = major ? (Math.hypot(nx,ny)/major) ** (-amount/100) : 1;
  return [(x-cx)*factor+cx, (y-cy)*factor+cy];
}
export function shapedPath(shape,amount) {
  if(!amount)return shape.path;
  if(!shape.key.endsWith('-iris'))return warpPath(shape.path,([x,y])=>bendPoint(x,y,shape.bounds,amount));
  return roundedPath(shape.path,shape.bounds,amount);
}
export function roundedPath(path,bounds,amount){
  const [l,t,r,b]=bounds,cx=(l+r)/2,cy=(t+b)/2;
  const power=amount>0?2:8,weight=Math.abs(amount)/100;
  return warpPath(path,([x,y])=>{
    const u=(x-cx)*2/(r-l),v=(y-cy)*2/(b-t);
    const norm=(Math.abs(u)**power+Math.abs(v)**power)**(1/power);
    const scale=norm?1+weight*(1/norm-1):1;
    return [cx+(x-cx)*scale,cy+(y-cy)*scale];
  });
}

export function imageLayer(href) {
  return svg('image', { href, width: units, height: units });
}

export function pose(category, shape, edit) {
  const {x, y, width, height, angle} = {...defaults, ...edit};
  const [left, top, right, bottom] = shape.bounds;
  const cx = category === 'skin' ? 238 : (left+right)/2;
  const cy = category === 'skin' ? 323 : category === 'eyes' ? (top+bottom)/2 : top+(bottom-top)*.23;
  const basis=edit.mirrorFrame && isHair(category)?new DOMMatrix(edit.mirrorFrame):null;
  const turn=basis && basis.a*basis.d-basis.b*basis.c<0?-angle:angle;
  const origin=basis?new DOMMatrix().translate(x,y).multiply(basis).translate(cx,cy):new DOMMatrix().translate(cx+x,cy+y);
  const matrix=origin.rotate(turn).scale(width/100,height/100).translate(-cx,-cy);
  return edit.flipX?matrix.translate(left+right,0).scale(-1,1):matrix;
}
export const matchesHair=key=>/^(left|right)-(brow|upper|lower)$/.test(key);
const isHairRoot=shape=>(shape.kind || shape.key).startsWith('root-');
export const baseColor = shape => shape.key.endsWith('-white') ? '#ffffff' : matchesHair(shape.key) ? '#000000' : shape.color || '#aaaaaa';
// Keep saved mode names. Both directions only add light to the original dye.
export const hairGradients={darkTop:'发梢提亮',flat:'无渐变',lightTop:'发顶提亮'};
export const defaultHairGradient='darkTop';
export const defaultGradientStrength=75;
const strengthPercent=value=>Math.max(0,Math.min(100,Math.round(value)));

function blendHair(color,target,amount){
  // The cached style cards follow a CSS swatch. Exported art uses literal colours.
  if(!color.startsWith('#'))return `color-mix(in srgb, ${color}, ${target?'white':'black'} ${amount*100}%)`;
  return '#'+color.slice(1).match(/../g).map(pair=>{
    const channel=parseInt(pair,16);
    return Math.round(channel+(target-channel)*amount).toString(16).padStart(2,'0');
  }).join('');
}

// Derive the lighter base before the strand gradient. Never bake it into
// the main dye or a saved override, including when swapping rear pieces.
export function defaultHairColor(body,id,color,edit={}){
  if((body==='01' || body==='02') && isLowerTail(edit.source || id) && !edit.texture && !edit.highlight){
    return blendHair(color,255,.08);
  }
  return color;
}
export function hairPieceColor(project,id,key){
  const edit=project.edits[id]?.[key];
  if(project.hairPieceColors && edit?.color)return edit.color;
  if(isLegacyLook(project,id.split('_')[0]))return project.hairColor;
  return defaultHairColor(project.figure?.body,id,project.hairColor,edit);
}

// Let the lock's gradient show through painted folds. Leave outlines,
// specular highlights and user-supplied textures at their own opacity.
export function hairPath(shape,fill){
  const attrs={d:shape.path,fill,'fill-rule':'evenodd'};
  if(shape.shadeOpacity!=null)attrs['fill-opacity']=shape.shadeOpacity;
  return svg('path',attrs);
}
// Use the same stop colours in the live picker, swatches and exported art.
const hairStops=[.13,.08,.04,.015,0];
const hairStrength=(shape,edit)=>(edit.gradientStrength ?? (edit.legacyLook?25:shape.gradientStrength ?? defaultGradientStrength))/25;
function hairTone(shape,color,edit){
  // Layered locks share the normal tip gradient, with a small offset on the dye.
  if(shape.dyeShade)color=blendHair(color,0,shape.dyeShade);
  // Older triangle pieces have no shade metadata. A highlight on a recessed
  // root fades towards the dye, never towards white like an exposed lock.
  if(edit.legacyLook && shape.shade)color=blendHair(color,0,shape.shade);
  const shade=edit.legacyLook?0:shape.shade ?? (isHairRoot(shape) ? .269 : 0);
  if(/^#[\da-f]{6}$/i.test(edit.gradientColor)){
    const start=shade?blendHair(color,0,shade):color;
    const end=shade?blendHair(edit.gradientColor,0,shade):edit.gradientColor;
    return amount=>{
      // The legacy curve peaks at .13 * 4 when strength is 100%.
      const t=Math.min(1,amount/.52);
      if(!t)return start;
      if(!start.startsWith('#'))return `color-mix(in srgb, ${start}, ${end} ${t*100}%)`;
      return '#'+[1,3,5].map(i=>{
        const a=parseInt(start.slice(i,i+2),16),b=parseInt(end.slice(i,i+2),16);
        return Math.round(a+(b-a)*t).toString(16).padStart(2,'0');
      }).join('');
    };
  }
  return amount=>shade ? blendHair(color,0,shade*(1-amount)) : amount ? blendHair(color,255,amount) : color;
}
export function hairFill(parent,id,shape,color,mode,edit={},category){
  // Keep the two inked layers of the original black haircut distinct.
  // A new dye or gradient still follows the regular studio controls.
  if(mode==='flat' && shape.sullyFill && color===shape.color){
    if(shape.sullyFill!=='url(#silk)')return shape.sullyFill;
    const ink=svg('linearGradient',{id,x2:0,y2:1});
    ink.append(svg('stop',{offset:0,'stop-color':'#302e32'}),
      svg('stop',{offset:.36,'stop-color':'#322f33'}),
      svg('stop',{offset:1,'stop-color':'#262528'}));
    parent.append(ink);
    return 'url(#'+id+')';
  }
  const tone=hairTone(shape,color,edit);
  const base=tone(0);
  if(mode==='flat')return base;
  if(edit.texture || edit.highlight){
    // Uploaded overlays were painted against the original three-stop base.
    const reverse=mode==='lightTop';
    const light=tone(edit.gradientColor && edit.gradientColor!=='auto' ? .13*hairStrength(shape,edit) : .12),dark=blendHair(base,0,.08);
    const gradient=svg('linearGradient',{id,gradientUnits:'userSpaceOnUse',x1:0,x2:0,y1:shape.bounds[1],y2:shape.bounds[3]});
    gradient.append(svg('stop',{offset:'0%','stop-color':reverse?light:dark}),
      svg('stop',{offset:'50%','stop-color':base}),svg('stop',{offset:'100%','stop-color':reverse?dark:light}));
    parent.append(gradient);
    return 'url(#'+id+')';
  }
  // Preserve the original 25% reference swatch for explicit slider values.
  const strength=hairStrength(shape,edit);
  if(!strength)return base;
  // Tufts grow up from the crown, including the lock built into Sully's cap.
  // A copied lock keeps its original key in kind.
  const tipAtTop=category==='tuft' || (shape.kind ?? shape.key)==='tuft';
  const lightAtTop=(mode==='lightTop')!==tipAtTop;
  const [,top,,bottom]=shape.visualBounds || shape.bounds;
  const gradient=svg('linearGradient',{id,gradientUnits:'userSpaceOnUse',x1:0,x2:0,y1:lightAtTop?top:bottom,y2:lightAtTop?bottom:top});
  for(const [i,amount] of hairStops.entries()){
    gradient.append(svg('stop',{offset:i*25+'%','stop-color':tone(amount*strength)}));
  }
  parent.append(gradient);
  return 'url(#'+id+')';
}
// Dye and strength do not move any points. Rebuild a lock only when its
// paint structure changes (e.g. crossing zero) or it uses special artwork.
export function repaintHairPiece(node,shape,edit){
  if(edit.texture || edit.highlight || shape.paint || shape.sullyFill)return false;
  const first=node.firstElementChild;
  const strength=edit.gradient==='flat'?0:hairStrength(shape,edit);
  const tone=hairTone(shape,edit.color,edit);
  if(strength){
    if(first?.localName!=='linearGradient' || first.childElementCount!==hairStops.length)return false;
    for(const [i,amount] of hairStops.entries()){
      const stop=first.children[i],color=tone(amount*strength);
      if(stop.getAttribute('stop-color')!==color)stop.setAttribute('stop-color',color);
    }
  }else{
    if(first?.localName!=='path')return false;
    first.setAttribute('fill',tone(0));
  }
  if(node.dataset.hairColor!==edit.color){
    if(shape.sullyTones?.length){
      const details=node.querySelector('[data-hair-tones]');
      if(details?.childElementCount!==shape.sullyTones.length)return false;
      for(const [i,region] of shape.sullyTones.entries()){
        details.children[i].setAttribute('fill',shiftTone(shape.color,region.fill,edit.color));
      }
    }
    node.dataset.hairColor=edit.color;
    const shine=node.querySelector('path[data-hair-shine]');
    if(shine)shine.setAttribute('fill',hairLightPaint(edit,edit.color).fill);
  }
  return true;
}
function shiftTone(base,tone,color){
  return '#'+[1,3,5].map(i=>{
    const channel=hex=>parseInt(hex.slice(i,i+2),16);
    const value=channel(color)+channel(tone)-channel(base);
    return Math.max(0,Math.min(255,value)).toString(16).padStart(2,'0');
  }).join('');
}
export const defaultHairLightOpacity=style=>style==='band'?28:100;
export function hairLightPaint({hairShineStyle:style,hairShineColor,hairShineOpacity},base){
  // The old band was a solid swatch mixed from each lock's dye. Preserve
  // that exact appearance over gradients until the user adjusts the light.
  if(base && style==='band' && !hairShineColor && hairShineOpacity==null){
    const fill='#'+base.slice(1).match(/../g).map(v=>Math.round(parseInt(v,16)*.72+255*.28).toString(16).padStart(2,'0')).join('');
    return {fill,opacity:1};
  }
  return {fill:hairShineColor || '#ffffff',opacity:(hairShineOpacity ?? defaultHairLightOpacity(style))/100};
}
export function styleHairLightImage(parent,image,id,{hairShineColor,hairShineOpacity}){
  if(hairShineOpacity!=null)image.setAttribute('opacity',hairShineOpacity/100);
  if(!hairShineColor)return;
  // Tint the alpha silhouette without changing the uploaded pixels.
  const filter=svg('filter',{id,'color-interpolation-filters':'sRGB'});
  filter.append(svg('feFlood',{'flood-color':hairShineColor}),svg('feComposite',{in2:'SourceAlpha',operator:'in'}));
  parent.append(filter);
  image.setAttribute('filter','url(#'+id+')');
}
// The rear light is drawn inside the dyed silhouette, below the shine.
// A hand-painted texture or highlight supplies its own light.
export function drawHairTone(parent,id,shape,edit,enabled){
  const tone=shape.hairTone;
  // Painted fringe accents stay visible when the user hides rear highlights.
  if(!tone || (!enabled && !tone.always) || edit.texture || edit.highlight)return;
  const clip=svg('clipPath',{id});
  clip.append(svg('path',{d:shape.path,'clip-rule':'evenodd'}));
  parent.append(clip,svg('path',{d:tone.path,'clip-path':'url(#'+id+')',
    'fill-rule':'evenodd',fill:'#ffffff',opacity:tone.mix,
    'pointer-events':'none','data-hair-tone':''}));
}
export function drawPiece(category, shape, edit, outline = false) {
  const bend = category === 'eyes' && !shape.assembly ? edit.curve || 0 : 0;
  const group = svg('g', {
    'data-category': category, 'data-piece': shape.key,
    transform: pose(category,shape,edit).toString(),
  });
  const d = shapedPath(shape,bend);
  const attributes = { d, 'fill-rule': 'evenodd' };
  const color = edit.color || baseColor(shape);
  const fill = isHair(category)?hairFill(group,'hair-fill-'+category+'-'+shape.key,shape,color,edit.gradient ?? defaultHairGradient,edit,category):color;
  if (shape.paint) {
    const [base,...details] = shape.paint;
    // A skin tint follows the existing colour differences in the painted
    // original. Uploaded image layers above the paint are left untouched.
    const tint=category==='skin' && edit.color;
    group.append(svg('path',{...attributes,fill:tint || base.fill}));
    if (details.length) {
      const id='color-'+category+'-'+shape.key;
      const clip=svg('clipPath',{id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));
      const shading=svg('g',{'clip-path':'url(#'+id+')'});
      for (const paint of details) shading.append(svg('path',{d:paint.path,fill:tint?shiftTone(base.fill,paint.fill,tint):paint.fill,'fill-rule':'evenodd'}));
      group.append(clip,shading);
    }
  } else if (edit.texture || edit.highlight) {
    const id = 'clip-' + category + '-' + shape.key;
    const clip = svg('clipPath', {id});
    clip.append(svg('path', {d, 'clip-rule':'evenodd'}));
    const details = svg('g', {'clip-path': 'url(#' + id + ')'});
    details.append(svg('rect', {width:units, height:units, fill}));
    for (const key of ['texture', 'highlight']) if (edit[key]) {
      const image=imageLayer(edit[key]);
      if(key==='highlight' && isHair(category))styleHairLightImage(details,image,'light-tint-'+category+'-'+shape.key,edit);
      if(key==='texture' && isHair(category) && !isVector(edit.texture) && (edit.textureFlow || edit.textureTint))applyHairTexture(image,edit[key],category,shape,edit);
      details.append(image);
    }
    group.append(clip, details);
  } else group.append(isHair(category)?hairPath(shape,fill):svg('path', {...attributes, fill}));
  if(shape.paint)clippedImage(group,d,edit.texture,'paint-image-'+shape.key);
  if(shape.sullyTones?.length && !edit.texture){
    // Keep relative shade offsets when an individual lock is recoloured.
    const id='hair-tones-'+category+'-'+shape.key;
    const clip=svg('clipPath',{id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));
    const details=svg('g',{'data-hair-tones':'','clip-path':'url(#'+id+')','pointer-events':'none'});
    const tint=tone=>shiftTone(shape.color,tone,color);
    for(const region of shape.sullyTones)details.append(svg('path',{d:region.path,fill:tint(region.fill)}));
    group.append(clip,details);
  }
  if(shape.hairTone)drawHairTone(group,'rear-light-'+category+'-'+shape.key,shape,edit,edit.rearHairLight);
  if(isHair(category) && edit.hairShine && (!edit.texture || edit.hairShineStyle==='custom') && !edit.highlight && !isHairRoot(shape)){
    const id='hair-shine-'+category+'-'+shape.key,clip=svg('clipPath',{id});clip.append(svg('path',{d,'clip-rule':'evenodd'}));
    const common={'data-hair-shine':'','clip-path':`url(#${id})`,'pointer-events':'none'};
    if(edit.lightFit){
      clip.setAttribute('transform',edit.lightFit.fit);
      common.transform=edit.lightFit.inverse;
    }
    group.append(clip,edit.hairShineStyle==='custom'?svg('use',{...common,href:'#studio-custom-hair-light'}):svg('path',{...common,d:(hairLightStyles[edit.hairShineStyle] || hairLightStyles.band).path,...hairLightPaint(edit,color),'fill-rule':'evenodd'}));
  }
  if (outline && category!=='eyes') group.append(svg('path', {...attributes, fill:'none', stroke:'#88473e', 'stroke-width':1.2, 'vector-effect':'non-scaling-stroke'}));
  return group;
}

export const isHair=category=>['fronthair','earhair','back1','back2','tuft'].includes(category);
export const hairGroup='group';
export const isExtra=key=>/^extra-[1-9]\d*$/.test(key);
export function hairSourcesMatch(id,source){
  const a=id.split('_')[0],b=source.split('_')[0];
  return isHair(a) && (a===b || (a.startsWith('back') && b.startsWith('back')));
}
export function hairShape(catalog,id,edits,key){
  if(key===hairGroup){
    const bounds=catalog[id].map(p=>p.bounds);
    return {key,assembly:true,bounds:[0,1,2,3].map(i=>(i<2?Math.min:Math.max)(...bounds.map(b=>b[i])))};
  }
  const edit=edits[key] || {};
  const shape=catalog[edit.source || id]?.find(s=>s.key===(edit.shapeKey || key));
  if(!shape)return;
  const deformed=deformContour(shape,edit.contour,edit.contourNodes);
  return {...deformed,key,kind:shape.key,contourBase:shape,nodeBase:deformed.nodeBase || deformed};
}
export const defaultInk={color:'#493943',width:1.6};
export const defaultNose={style:'nose_01',x:0,y:0,color:'#c5a79d'};
// A missing dye follows the original ink of each shape, including old saves.
export const defaultMouth={x:0,y:0,color:null};
export const mouthColor=project=>project.mouth?.color ?? mouthShapes[project.mouthStyle]?.[0]?.fill ?? mouthShapes.mouth_01[0].fill;
export const noseRange=48;
export const noseOffset=n=>Number.isFinite(n)?Math.max(-noseRange,Math.min(noseRange,Math.round(n))):0;
export const faceFeatures=['eyes','brows','nose','mouth','effects'];
export function setHiddenFeatures(project,hidden){
  const parts=faceFeatures.filter(key=>hidden?.[key]===true);
  project.hideFace=parts.length===faceFeatures.length;
  if(parts.length && !project.hideFace)project.hiddenFeatures=Object.fromEntries(parts.map(k=>[k,true]));
  else delete project.hiddenFeatures;
}

// v18 revised the face. v19 changes hair proportions, bangs and capes.
// Editing an old work pins the visible parts to their original revisions.
const projectVersion=19;
// Reserved IDs. Only these withdrawn slots may disappear on restore. Other
// missing sources must still stop the import rather than lose a user's work.
const withdrawnHair=new Set(['fronthair_18','back1_cap9']);
export const usesPreviousHair=data=>data?.version<19;
export const isLegacyLook=(data,slot)=>data?.version<18 || !!slot && data?.previousStyle?.version===17 && data.previousStyle.slots?.includes?.(slot);
// Both the enabled and disabled states mark a work saved with the new
// artwork. Absence is preserved across quick changes of clothes.
export const usesPreviousFace=data=>isLegacyLook(data) || (data?.version===18 && typeof data.rearHairLight!=='boolean');
// A wardrobe-only save must keep the active look and its other body drafts
// on their saved artwork. Pre-v17 dyes and transforms were already migrated.
function retainSavedLook(project,data){
  project.version=Math.max(17,data.version);
  if(usesPreviousHair(data))delete project.hairBase;
  if(usesPreviousFace(data))delete project.rearHairLight;
  if(isLegacyLook(data))delete project.eyesOverHair;
}
export function readSavedProject(data,catalog,includeBodies=true){
  const project=readProject(data,catalog,includeBodies,isLegacyLook(data));
  retainSavedLook(project,data);
  for(const [body,draft] of Object.entries(project.bodySlots || {})){
    retainSavedLook(draft,data.bodySlots?.[body] || data);
  }
  return project;
}

export function newProject() {
  return { format:'sully-vector-studio', version:projectVersion, hideFace:false, eyesOverHair:true, rearHairLight:true, hairBase:true, figure:{body:'original',symmetry:true,clothes:{},edits:{}}, hairColor:'#aaaaaa',hairPieceColors:false,hairOutlines:{},groupOutlines:{}, outlineStyles:{}, hairHighlights:false, hairShineStyle:'band', mouthStyle:'mouth_01', mouth:{...defaultMouth}, nose:{...defaultNose}, hairGradient:defaultHairGradient, selected:{
    fronthair:'fronthair_01', earhair:'earhair_01', back1:'back1_01', back2:null, eyes:'eyes_01', skin:'skin_01',
  }, edits:{} };
}

export function readProject(data, catalog, includeBodies=true, legacyLook=false, includeImports=includeBodies) {
  // A text-only restore can leave the image fields awaiting a matching
  // media backup. Do not silently save over that version with empty art.
  const missingImage = Object.values(data?.artwork || {}).some(s=>s?.items?.some?.(item=>item?.png==='')) ||
    Object.values(data?.figure?.edits || {}).some(e=>e?.texture==='' || e?.garmentArt && !e.texture) ||
    Object.values(data?.edits || {}).some(slots=>Object.values(slots || {}).some(e=>e?.texture==='' || e?.highlight==='' || e?.bodyPng===''));
  if(missingImage)throw Object.assign(Error('缺少自制贴图，请先恢复对应的媒体备份。'),{code:'missing-artwork'});
  if (data?.format !== 'sully-vector-studio' || !Number.isInteger(data.version) || data.version<1 || data.version>projectVersion || !data.selected) throw Error('请选择造型室保存的作品');
  const project = newProject();
  const previous=data.previousStyle;
  if([17,18].includes(previous?.version) && Array.isArray(previous.slots)){
    const slots=['fronthair','earhair','back1','back2','tuft','eyes','nose','mouth','skin'].filter(k=>previous.slots.includes(k));
    if(slots.length)project.previousStyle={version:previous.version,previousFace:previous.version===17 || previous.previousFace===true,slots};
  }
  // The editable document owns one independent import, never a chain of
  // snapshots. The lightweight pet/overlay reader only needs active parts.
  if(includeImports && usesPreviousHair(data.legacyStyle)){
    project.legacyStyle=readSavedProject(data.legacyStyle,catalog,false);
  }
  project.eyesOverHair=(data.eyesOverHair ?? data.eyeOverlay)!==false;
  project.rearHairLight=data.rearHairLight!==false;
  project.hairBase=data.hairBase!==false;
  if(data.hideFace===true)project.hideFace=true;
  else setHiddenFeatures(project,data.hiddenFeatures);
  for(const group of ['hair','skin','clothes']){
    if(data.groupOutlines?.[group]===true)project.groupOutlines[group]=true;
    const style=data.outlineStyles?.[group];
    if(style)project.outlineStyles[group]={
      color:typeof style.color==='string' && /^#[0-9a-f]{6}$/i.test(style.color)?style.color.toLowerCase():defaultInk.color,
      width:Number.isFinite(style.width)?Math.min(5,Math.max(.5,style.width)):defaultInk.width,
    };
  }
  if(data.artwork)project.artwork=readArtwork(data.artwork);
  if(/^#[0-9a-f]{6}$/i.test(data.hairColor))project.hairColor=data.hairColor;
  project.hairPieceColors=data.hairPieceColors===true;
  project.hairHighlights=data.hairHighlights===true;
  if(Object.hasOwn(hairLights,data.hairShineStyle) || (data.hairShineStyle==='custom' && project.artwork?.hairshine?.items[project.artwork.hairshine.selected]))project.hairShineStyle=data.hairShineStyle;
  if(typeof data.hairShineColor==='string' && /^#[0-9a-f]{6}$/i.test(data.hairShineColor))project.hairShineColor=data.hairShineColor.toLowerCase();
  if(Number.isFinite(data.hairShineOpacity))project.hairShineOpacity=Math.min(100,Math.max(0,Math.round(data.hairShineOpacity)));
  if(typeof data.mouthStyle==='string' && (data.mouthStyle==='none' || Object.hasOwn(mouthStyles,data.mouthStyle)))project.mouthStyle=data.mouthStyle;
  const mouth=data.mouth;
  project.mouth.x=noseOffset(mouth?.x);
  project.mouth.y=noseOffset(mouth?.y);
  if(typeof mouth?.color==='string' && /^#[0-9a-f]{6}$/i.test(mouth.color))project.mouth.color=mouth.color.toLowerCase();
  const nose=data.nose;
  // Preserve both earlier toggle formats. Looks predating the feature stay unchanged.
  const legacyNose=nose?.visible===true || (!nose && data.noseVisible===true);
  const style=nose?.style ?? (legacyNose?defaultNose.style:'none');
  project.nose.style=typeof style==='string' && Object.hasOwn(noseStyles,style)?style:'none';
  project.nose.x=noseOffset(nose?.x);
  project.nose.y=noseOffset(nose?.y);
  if(typeof nose?.color==='string' && /^#[0-9a-f]{6}$/i.test(nose.color))project.nose.color=nose.color.toLowerCase();
  project.figure=readFigure(data.earStyle && data.figure && !data.figure.ears?{...data.figure,ears:data.earStyle}:data.figure,{saved:true});
  if(typeof data.hairGradient==='string' && Object.hasOwn(hairGradients,data.hairGradient))project.hairGradient=data.hairGradient;
  if(Number.isFinite(data.hairGradientStrength))project.hairGradientStrength=strengthPercent(data.hairGradientStrength);
  if(typeof data.hairGradientColor==='string' && /^#[\da-f]{6}$/i.test(data.hairGradientColor))project.hairGradientColor=data.hairGradientColor.toLowerCase();
  for (const cat of Object.keys(categories)) {
    if(cat==='clothes')continue;
    if(!project.groupOutlines.hair && isHair(cat) && data.hairOutlines?.[cat]===true)project.hairOutlines[cat]=true;
    // Older saves have no tuft slot. Preserve the absence on a wardrobe-only save.
    if ((cat==='skin' || cat==='tuft') && data.selected[cat]===undefined) continue;
    const saved = data.selected[cat];
    const id = withdrawnHair.has(saved) && saved.startsWith(cat+'_') ? null : saved;
    if (id !== null && !(Object.hasOwn(catalog, id) && id.startsWith(cat+'_'))) throw Error('作品中的部件不存在');
    // Lash and pupil sources are individual layers, not whole eye frames.
    if(cat==='eyes' && /^eyes_(?:upper|lower|iris)/.test(id))throw Error('请选择完整的眼睛底稿');
    project.selected[cat] = id;
  }
  for (const [id, shapes] of Object.entries(catalog)) {
    // An originally closed preset can now contain an open frame on either side.
    const hair=isHair(id.split('_')[0]);
    const extras=hair?Object.keys(data.edits?.[id] || {}).filter(isExtra):[];
    const slots=hair ? [...shapes,...[hairGroup,...extras].map(key=>({key}))] : id.startsWith('eyes_') ? catalog.eyes_01 : shapes;
    for (const {key} of slots) {
      const saved = data.edits?.[id]?.[key];
      if (!saved) continue;
      if(hair && withdrawnHair.has(saved.source)){
        // An overlay has no base of its own. A replaced lock would otherwise
        // silently turn back into the base lock with someone else's edits.
        if(!isExtra(key))(project.edits[id] ??= {})[key]={visible:false};
        continue;
      }
      const edit = {};
      if(hair && key!==hairGroup && typeof saved.contourSymmetry==='boolean')edit.contourSymmetry=saved.contourSymmetry;
      const nodes=saved.contourNodes;
      if((hair && key!==hairGroup || id.startsWith('eyes_') && eyeContour(key)) && Array.isArray(nodes) && nodes.length>=2 && nodes.length<=maxContourNodes &&
        nodes.every(n=>n && typeof n.id==='string' && /^(p[0-3]|n[1-9]\d{0,7})$/.test(n.id) && (hair || n.id!=='p3') && Number.isInteger(n.ring) && n.ring>=0 && n.ring<1024 && Number.isFinite(n.at) && n.at>=0 && n.at<1 &&
          [n.dx,n.dy].every(d=>Number.isFinite(d) && Math.abs(d)<=180)) && new Set(nodes.map(n=>n.id)).size===nodes.length){
        edit.contourNodes=nodes.map(({id,ring,at,dx,dy,mirror})=>{
          const node={id,ring,at,dx,dy};
          if(hair && id.startsWith('n') && typeof mirror==='string' && nodes.some(n=>n.id===mirror && n.mirror===id))node.mirror=mirror;
          return node;
        });
      }
      if((hair && key!==hairGroup || id.startsWith('eyes_') && eyeContour(key)) && Array.isArray(saved.contour) &&
        saved.contour.length===(hair?4:3) && saved.contour.every(p=>Array.isArray(p) && p.length===2 && p.every(n=>Number.isFinite(n) && Math.abs(n)<=180))){
        edit.contour=saved.contour.map(p=>[...p]);
      }
      if(id.startsWith('eyes_') && key.endsWith('-iris')){
        if(saved.irisArt==='none' || saved.irisArt===arcIris)edit.irisArt=saved.irisArt;
        else if(data.version<=5 && ['01','02','03','05','06','07'].includes(saved.irisArt))edit.irisArt=arcIris;
        if(['none',...Object.keys(shineNames),...Object.keys(eyeLights)].includes(saved.shine))edit.shine=saved.shine;
        if(typeof saved.shineColor==='string' && /^#[0-9a-f]{6}$/i.test(saved.shineColor))edit.shineColor=saved.shineColor;
        if(['above','below'].includes(saved.shineOrder))edit.shineOrder=saved.shineOrder;
      }
      if(hair && key!==hairGroup && typeof saved.gradient==='string' && Object.hasOwn(hairGradients,saved.gradient))edit.gradient=saved.gradient;
      if(hair && key!==hairGroup && Number.isFinite(saved.gradientStrength))edit.gradientStrength=strengthPercent(saved.gradientStrength);
      if(hair && key!==hairGroup && typeof saved.gradientColor==='string' && (saved.gradientColor==='auto' || /^#[\da-f]{6}$/i.test(saved.gradientColor)))edit.gradientColor=saved.gradientColor.toLowerCase();
      if(hair && key!==hairGroup)for(const field of ['textureFlow','textureTint'])if(typeof saved[field]==='boolean')edit[field]=saved[field];
      if(hair && Array.isArray(saved.textureBounds) && saved.textureBounds.length===4 && saved.textureBounds.every(v=>Number.isFinite(v) && Math.abs(v)<=10000) && saved.textureBounds[2]>saved.textureBounds[0] && saved.textureBounds[3]>saved.textureBounds[1])edit.textureBounds=[...saved.textureBounds];
      for (const [field, [, min, max]] of Object.entries(controls)) {
        if (Number.isFinite(saved[field])) edit[field] = Math.max(min, Math.min(max, saved[field]));
      }
      const source = saved.source;
      if(hair && typeof source==='string' && Object.hasOwn(catalog,source) && hairSourcesMatch(id,source) && catalog[source].some(s=>s.key===(saved.shapeKey || key))){
        edit.source=source;
        if(saved.shapeKey)edit.shapeKey=saved.shapeKey;
      }else if(isExtra(key))throw Error('作品中的发片来源不存在');
      else if (typeof source === 'string' && source.split('_')[0] === id.split('_')[0] && Object.hasOwn(catalog, source) && catalog[source].some(p => p.key === key)) edit.source = source;
      if(hair && key!==hairGroup && validFrame(saved.mirrorFrame))edit.mirrorFrame=saved.mirrorFrame.slice();
      if(id.startsWith('eyes_') && /-(upper|lower)$/.test(key) && saved.followHair===true)edit.followHair=true;
      if(id==='eyes_sully' && key.endsWith('-white') && saved.softThroughHair===true)edit.softThroughHair=true;
      if(typeof saved.flipX==='boolean')edit.flipX=saved.flipX;
      if (typeof saved.visible === 'boolean') edit.visible = saved.visible;
      if (id.startsWith('eyes_') && ['left','right'].includes(key) && /^eyes_(?:0[1-7]|sully)$/.test(saved.frame) && catalog[saved.frame]) edit.frame=saved.frame;
      if (typeof saved.outfit === 'boolean') edit.outfit = saved.outfit;
      if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) edit.color = saved.color;
      for (const field of ['texture', 'highlight','bodyPng']) {
        if (!saved[field]) continue;
        edit[field] = readArtImage(saved[field]);
      }
      (project.edits[id] ??= {})[key] = edit;
    }
    if(hair)restorePairs(project.edits[id],data.edits?.[id]);
  }
  if(data.version===1){
    // Earlier renderers hid three layers implicitly for a closed-eye preset.
    // Store the effective visibility so later lash choices edit only the lash.
    for(const id of Object.keys(catalog).filter(key=>key.startsWith('eyes_'))){
      if(id!==project.selected.eyes && !project.edits[id])continue;
      for(const side of ['left','right']){
        const edits=project.edits[id] || {}, frame=edits[side]?.frame || id;
        const upper=edits[side+'-upper'] || {};
        if(frame!=='eyes_04' && (upper.visible===false || (upper.source || frame)!=='eyes_04'))continue;
        const slots=project.edits[id] ??= {};
        for(const kind of ['white','iris','lower'])(slots[side+'-'+kind] ??= {}).visible=false;
      }
    }
  }
  // Earlier works positioned the white with the pupil. Keep its starting pose
  // once on import; the two layers have independent transforms from then on.
  if(data.version<5){
    for(const [id,slots] of Object.entries(project.edits)){
      if(!id.startsWith('eyes_'))continue;
      for(const side of ['left','right']){
        const irisKey=side+'-iris',whiteKey=side+'-white',edit=slots[irisKey];
        if(!edit)continue;
        const frame=slots[side]?.frame || id,source=edit.source || frame;
        const iris=catalog[source].find(s=>s.key===irisKey),white=catalog[source].find(s=>s.key===whiteKey);
        if(!iris || !white)continue;
        if(source===frame && !['x','y','width','height','angle','curve'].some(k=>edit[k]!==undefined))continue;
        const target=slots[whiteKey] ??= {};
        if(source!==frame)target.source=source;
        for(const field of ['width','height','angle','curve'])if(edit[field]!==undefined)target[field]=edit[field];
        const [l,t,r,b]=white.bounds,cx=(l+r)/2,cy=(t+b)/2;
        const p=pose('eyes',iris,edit).transformPoint({x:cx,y:cy});
        target.x=p.x-cx;target.y=p.y-cy;
      }
    }
  }
  if(data.version<17){
    const pieces=[];
    for(const [cat,id] of Object.entries(project.selected)){
      if(!isHair(cat) || !id)continue;
      const slots=project.edits[id] || {};
      for(const key of [...catalog[id].map(s=>s.key),...Object.keys(slots).filter(isExtra)]){
        const edit=slots[key] || {},shape=catalog[edit.source || id]?.find(s=>s.key===(edit.shapeKey || key));
        if(shape){
          const fallback=legacyLook && isHairRoot(shape) && !shape.color?'#797979':baseColor(shape);
          pieces.push({id,key,color:edit.color || fallback,visible:edit.visible ?? !shape.optional});
        }
      }
    }
    const visible=pieces.filter(p=>p.visible);
    project.hairColor=visible[0]?.color || project.hairColor;
    project.hairPieceColors=pieces.some(p=>p.color!==project.hairColor) || Object.entries(project.edits).some(([id,slots])=>isHair(id.split('_')[0]) && Object.values(slots).some(e=>e.color && e.color!==project.hairColor));
    for(const {id,key,color} of pieces)if(color!==project.hairColor){
      ((project.edits[id] ??= {})[key] ??= {}).color=color;
    }
  }
  if(includeBodies){
    const active=project.figure?.body || 'original',slots={};
    for(const body of ['original','01','02']){
      // An older independent 01/02 draft can share the active body's number
      // after a resize. Keep it available explicitly, never apply it on resize.
      if(body===active && !data.bodySlots?.[body])continue;
      if(data.bodySlots?.[body]){
        const draft=readProject(data.bodySlots[body],catalog,false,isLegacyLook(data.bodySlots[body]),true);
        draft.figure={...(draft.figure || {symmetry:true,clothes:{},edits:{}}),body};
        slots[body]=data.bodySlots[body].wardrobeOnly===true
          ?{format:draft.format,version:draft.version,selected:draft.selected,edits:{},wardrobeOnly:true,figure:draft.figure}
          :draft;
      }else if(data.version<=11 && Object.keys(project.figure?.edits || {}).some(key=>key.startsWith(body+':'))){
        slots[body]=structuredClone(project);
        slots[body].figure.body=body;
      }
    }
    if(Object.keys(slots).length)project.bodySlots=slots;
  }
  return project;
}
