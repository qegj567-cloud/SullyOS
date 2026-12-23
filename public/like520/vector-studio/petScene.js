import {artworkLayers} from './customArtwork.js';
import {noseStyles} from './drawnFinishes.js';
import {defaultInk,defaultNose,svg,drawPiece,repaintHairPiece,hairPieceColor,hairShape,isHair,isExtra,hairGroup,pose,imageLayer,hairLightStyles,hairLightPaint,styleHairLightImage} from './geometry.js';
import {drawEyes,eyePart,eyelidColor,throughEyeStyle} from './eyes.js';
import {drawFigure,figureParts,headPose,hairFit,hairBaseLayer} from './figure.js';
import {stickerMouths} from './stickerInk.js';
import {mouthShapes} from './mouthShapes.js';

// Reference the moving source pieces so the silhouette follows edits without
// flooding transparent legs or tracing a flower hanging over a hem.
export function excludeFromOutline(layer){
  if(!layer.hasAttribute('filter') || !layer.querySelector('[data-flower],[data-glass-leg]'))return;
  const ink=svg('g',{'data-partial-outline':'',filter:layer.getAttribute('filter'),'pointer-events':'none'});
  for(const part of layer.children){
    if(part.hasAttribute('data-glass-leg') || part.querySelector('[data-glass-leg],[data-flower]'))continue;
    // The hair mask also references the head after the static ink is removed.
    const key=part.dataset.figurePart;
    part.id ||= key.endsWith(':head')?'studio-ink-head':'studio-ink-part-'+key.replace(':','-');
    ink.append(svg('use',{href:'#'+part.id}));
  }
  layer.removeAttribute('filter');
  layer.prepend(ink);
}

// A bend uses clipped panels for both sides of the joint. Keep the same
// clipping and bone for each flower while the cloth receives one outline.
export function extractFlowerPanels(panels){
  function extract(node){
    const holder=node.cloneNode(false);
    for(const child of [...node.children]){
      if(!child.querySelector('[data-flower]'))continue;
      holder.append(child.hasAttribute('data-trim-host')?child:extract(child));
    }
    return holder;
  }
  return panels.filter(([,panel])=>panel.querySelector('[data-flower]')).map(([bone,panel])=>[bone,extract(panel)]);
}

// Draw ink behind the combined alpha of each uninterrupted depth plane.
// A sleeve or a lock of hair never receives an individual stroke.
const outlineBlur=width=>width*.85;
export function repaintOutline(root,group,{color,width}){
  const filter=root.querySelector('#studio-outline-'+group);
  if(!filter)return false;
  filter.querySelector('feGaussianBlur').setAttribute('stdDeviation',outlineBlur(width));
  filter.querySelector('feFlood').setAttribute('flood-color',color);
  return true;
}
function outlinePlanes(content,enabled,styles){
  if(!enabled || !Object.values(enabled).some(Boolean))return;
  const defs=svg('defs'),filters=new Map();
  function filterFor(group){
    if(filters.has(group))return filters.get(group);
    const id='studio-outline-'+group;
    const {color,width}=styles?.[group] || defaultInk;
    const filter=svg('filter',{id,x:'-20%',y:'-20%',width:'140%',height:'140%','color-interpolation-filters':'sRGB'});
    const merge=svg('feMerge');
    merge.append(svg('feMergeNode',{in:'edge'}),svg('feMergeNode',{in:'SourceGraphic'}));
    const transfer=svg('feComponentTransfer',{result:'grown'});
    transfer.append(svg('feFuncA',{type:'linear',slope:5,intercept:-.12}));
    filter.append(
      // Threshold a soft alpha field to keep round, antialiased corners at
      // fractional widths. Square dilation produced steps along diagonal hems.
      svg('feGaussianBlur',{in:'SourceAlpha',stdDeviation:outlineBlur(width)}),
      transfer,
      svg('feFlood',{'flood-color':color,result:'ink'}),
      svg('feComposite',{in:'ink',in2:'grown',operator:'in',result:'edge'}),
      group==='hair'?svg('feComposite',{in:'edge',in2:'SourceAlpha',operator:'out'}):merge
    );
    defs.append(filter);
    const url='url(#'+id+')';filters.set(group,url);return url;
  }
  // A single front silhouette spans the fringe and ear locks above the eyes.
  // Rear locks show only outside the head.
  const rear=[],front=[];
  let last;
  for(const layer of [...content.children]){
    const inner=layer.firstElementChild,cat=layer.dataset.category || inner?.dataset.category || inner?.id?.replace(/^studio-/,'');
    const group=layer.dataset.figure==='body'?'skin':layer.dataset.figure==='clothes'?'clothes':isHair(cat)?'hair':cat;
    if(group==='eyes' || !enabled[group]){last=null;continue;}
    if(group==='hair'){
      layer.id='studio-ink-source-'+cat;
      (cat==='back1'||cat==='back2'||cat==='tuft'?rear:front).push(layer);
      last=null;continue;
    }
    // Keep the original figure roots for animation and transform-only updates.
    if(layer.dataset.figure){
      layer.dataset.outlineGroup=group;
      layer.setAttribute('filter',filterFor(group));
      excludeFromOutline(layer);
      last=null;
    }else{
      if(last?.dataset.outlineGroup!==group){
        last=svg('g',{'data-outline-group':group,filter:filterFor(group)});
        layer.before(last);
      }
      last.append(layer);
    }
  }
  const instance=layer=>svg('use',{href:'#'+layer.id});
  for(const plane of [rear,front]){
    if(!plane.length)continue;
    const ink=svg('g',{'data-outline-group':'hair',filter:filterFor('hair'),'pointer-events':'none'});
    ink.append(...plane.map(instance));
    plane[0].before(ink);
    if(plane!==front || !rear.length)continue;
    const head=content.querySelector('[data-figure-part$=":head"],[data-category="skin"][data-piece="head"],[data-artwork="skin"]');
    if(!head)continue;
    // Subtract visible back hair from the front edge. A mask of the actual
    // edited head keeps the fringe visible on the face, without a crown seam.
    head.id ||= 'studio-ink-head';
    const bounds={x:-472,y:-472,width:1416,height:1416};
    const mask=svg('mask',{id:'studio-ink-visible',maskUnits:'userSpaceOnUse',...bounds,style:'mask-type:luminance'});
    mask.append(svg('rect',{...bounds,fill:'white'}));
    for(const [color,sources] of [['black',rear],['white',[head]]]){
      const filter=svg('filter',{id:'studio-ink-'+color});
      filter.append(svg('feFlood',{'flood-color':color}),svg('feComposite',{in2:'SourceAlpha',operator:'in'}));
      defs.append(filter);
      const shape=svg('g',{filter:'url(#'+filter.id+')'});
      shape.append(...sources.map(instance));mask.append(shape);
    }
    defs.append(mask);ink.setAttribute('mask','url(#'+mask.id+')');
  }
  if(filters.size)content.prepend(defs);
}

// Reuse the live head-space layers so a blink, a gaze change or a swinging
// fringe also updates the overlap. The uncovered eye keeps its original alpha.
function showEyesThroughHair(content,previousHair){
  const eyes=content.querySelector('#studio-eyes,[data-artwork="eyes"]')?.parentNode;
  const fringe=content.querySelector('#studio-fronthair,[data-artwork="fronthair"]')?.parentNode;
  const locks=content.querySelector('#studio-earhair,[data-artwork="earhair"]')?.parentNode;
  if(!eyes || (!fringe && (previousHair || !locks)))return;
  eyes.id ||= 'eyes-source';
  if(fringe)fringe.id ||= 'fringe-source';
  if(locks)locks.id ||= 'earhair-source';
  const overlay=svg('g',{'data-eyes-over-hair':'','pointer-events':'none','aria-hidden':'true'});
  // The default mask region follows the eyes' bounds, including blinks and turns.
  const mask=svg('mask',{id:'eye-fringe-mask',style:'mask-type:alpha'});
  // Union the complete moving hair groups before applying opacity, including
  // extra pieces and artwork. Overlaps must only receive one copy of the face.
  if(locks && !previousHair)mask.append(svg('use',{href:'#'+locks.id}));
  if(fringe)mask.append(svg('use',{href:'#'+fringe.id}));
  overlay.append(mask);
  // v18 kept the side locks opaque, even underneath the fringe.
  if(locks && previousHair){
    const bounds={x:-472,y:-472,width:1416,height:1416};
    const clear=svg('mask',{id:'eye-earhair-clear',maskUnits:'userSpaceOnUse',...bounds,style:'mask-type:luminance'});
    clear.append(svg('rect',{...bounds,fill:'white'}),svg('use',{href:'#'+locks.id,style:'filter:brightness(0)'}));
    mask.firstElementChild.setAttribute('mask','url(#'+clear.id+')');
    overlay.append(clear);
  }
  // v18 saved looks only showed eyes. Keep transient blush below the fringe.
  const style='--eye-extras:none;'+throughEyeStyle+(previousHair?';--through-brow:none':'');
  overlay.append(svg('use',{href:'#'+eyes.id,opacity:0.4,mask:'url(#'+mask.id+')',style}));
  (fringe || locks).after(overlay);
}

export const noseTransform=({x,y})=>'translate('+x+' '+y+')';
export function drawNose(id,color=defaultNose.color){
  const group=svg('g',{'data-category':'nose','data-nose-style':id,'pointer-events':'none',fill:color});
  for(const {type,...attrs} of noseStyles[id].layers)group.append(svg(type,attrs));
  return group;
}

export function createPetScene({project,catalog,figureData,category,eyeStep,piece,figureUI,activeSides,irisFinish,hairTargets,drawEyeLayer=drawEyes}){
  const customBody=()=>Boolean(project.figure && project.figure.body!=='original');
  const editsFor = (id, key) => project.edits[id]?.[key] || {};
  // Align all reflected highlights in head space across the different fits.
  const lights=new Map();
  function drawHair(cat,id,key,shape,mounted){
    // v18 did not store its default strength when the slider was untouched.
    const gradientStrength=project.hairGradientStrength ?? (project.version===18?35:undefined);
    const color=hairPieceColor(project,id,key);
    const {hairShineStyle,hairShineColor,hairShineOpacity}=project;
    const compatible=!figureData?.previousSlots || figureData.previousSlots.includes(cat);
    const edit={gradient:project.hairGradient,gradientColor:project.hairGradientColor,gradientStrength,legacyLook:compatible && figureData?.legacyLook,
      rearHairLight:project.rearHairLight,hairShine:project.hairHighlights,hairShineStyle,hairShineColor,hairShineOpacity,...editsFor(id,key),color};
    if(mounted && repaintHairPiece(mounted,shape,edit))return mounted;
    if(customBody() && !(compatible && figureData?.previousHair) && project.hairHighlights && !lights.has(cat)){
      const fit=hairFit(cat);
      lights.set(cat,fit && {fit:fit.toString(),inverse:fit.inverse().toString()});
    }
    const node=drawPiece(cat,shape,{...edit,lightFit:lights.get(cat)});
    node.dataset.hairColor=color;return node;
  }
  const hairKeys=id=>[...catalog[id].map(s=>s.key),...Object.keys(project.edits[id] || {}).filter(isExtra)];
  const shapeFor=(id,key)=>id.startsWith('eyes_') ? eyePart(catalog,id,project.edits[id] || {},key).shape
    : isHair(id.split('_')[0]) ? hairShape(catalog,id,project.edits[id] || {},key)
    : catalog[editsFor(id,key).source || id]?.find(s=>s.key===key);
  function groupPose(cat,id){
    return pose(cat,shapeFor(id,hairGroup),editsFor(id,hairGroup));
  }
  function headTransform(category){
    if(customBody())return headPose(figureData,project.figure,category,Boolean(activeArt(category)));
    return project.selected.skin?pose('skin',shapeFor(project.selected.skin,'head'),editsFor(project.selected.skin,'head')):new DOMMatrix();
  }
  function activeArt(key){
    const shelf=project.artwork?.[key];
    return shelf?.items[shelf.selected];
  }
  function artImage(art){
    const [x,y,r,b]=art.bounds;
    return svg('image',{x,y,width:r-x,height:b-y,href:art.png,transform:new DOMMatrix(art.mount).toString()});
  }
  function applyUploadedHairLight(layer,images,cat){
    if(!project.hairHighlights)return;
    const id='uploaded-hair-mask-'+cat,mask=svg('mask',{id,maskUnits:'userSpaceOnUse',x:-472,y:-472,width:1416,height:1416,style:'mask-type:alpha'});
    for(const image of images)mask.append(image.cloneNode(false));
    const style=project.hairShineStyle;
    const highlight=style==='custom'?svg('use',{href:'#studio-custom-hair-light'}):svg('path',{d:(hairLightStyles[style] || hairLightStyles.band).path,...hairLightPaint(project)});
    highlight.setAttribute('mask','url(#'+id+')');highlight.setAttribute('data-hair-shine','');layer.append(mask,highlight);
  }
  function drawMouth(id,color){
    const group=svg('g',{'data-category':'mouth','data-piece':'whole','data-mouth-style':id});
    // The first region is the outline or lip. Keep the tongue and teeth intact.
    for(const [index,region] of mouthShapes[id].entries()){
      group.append(svg('path',{...region,fill:index===0 && color?color:region.fill,'fill-rule':'evenodd'}));
    }
    return group;
  }
  function drawMotionMouth(id){
    const ink=stickerMouths[id];
    const color=activeArt('mouth')?null:project.mouth?.color;
    if(!ink){
      const group=drawMouth(id,color);
      group.dataset.motionMouth=id;
      return group;
    }
    const [cx,cy,w]=ink.box;
    const width={mouth_02:21,mouth_03:26,mouth_04:20,mouth_05:19,mouth_06:15,mouth_08:23,mouth_09:19,mouth_10:28}[id];
    const group=svg('g',{'data-category':'mouth','data-piece':'whole','data-motion-mouth':id,
      'data-mouth-style':id,'data-sticker-ink':ink.source,
      transform:'translate(237 308) scale('+width/w+') translate('+(-cx)+' '+(-cy)+')'});
    for(const [fill,d] of ink.paths){
      const original=fill==='#000000'?'#37282b':fill;
      const dye=ink.paths.length===1 || fill==='#000000'?color:null;
      group.append(svg('path',{d,fill:dye || original,'fill-rule':'evenodd'}));
    }
    return group;
  }
  function scene({scope = 'all',template=false} = {}) {
    const content = document.createDocumentFragment();
    const dressed=scope==='all' && !template && !activeArt('skin');
    let preparedParts,backAccessories;
    const fit=()=>figureUI?.fittedParts?.(project.figure) ?? figureParts(figureData,project.figure);
    const order = ['clothesBack', 'back2', 'back1', 'tuft', 'skin', 'clothes', 'eyes', 'nose', 'earhair', 'fronthair', 'mouth', 'clothesFront'];
    const focused=category==='eyes' && scope==='piece' && (eyeStep==='nose' || eyeStep==='mouth')?eyeStep:category;
    for (const cat of template?['skin']:order) {
      // Skip built-ins and uploaded features before creating animation targets.
      // Masks and glasses live in the separate clothing planes.
      if(project.hideFace===true && (cat==='eyes' || cat==='nose' || cat==='mouth'))continue;
      const hidden=project.hiddenFeatures;
      if((cat==='nose' || cat==='mouth') && hidden?.[cat])continue;
      if(cat==='eyes' && hidden?.eyes && (hidden.brows || activeArt('eyes')))continue;
      const bodyTrims=category==='skin' && customBody() && cat.startsWith('clothes') && scope!=='all';
      const section=cat.startsWith('clothes')?'clothes':scope==='part' && (cat==='nose' || cat==='mouth')?'eyes':cat;
      if (scope !== 'all' && section !== focused && !bodyTrims) continue;
      if(cat==='nose'){
        if(project.nose && project.nose.style!=='none'){
          const nose=drawNose(project.nose.style,project.nose.color);
          nose.setAttribute('transform',noseTransform(project.nose));
          content.append(nose);
        }
        continue;
      }
      if(cat==='skin' && backAccessories)content.append(backAccessories);
      const art=activeArt(cat);
      if(art){
        const layer=svg('g',{'data-artwork':cat,'data-category':cat});
        if(cat==='skin'){layer.dataset.figure='body';layer.dataset.piece='body';}
        const images=artworkLayers(project.artwork[cat]).map(item=>{
          const image=artImage(item);
          if(item===art)image.dataset.artTarget='';
          return image;
        });
        layer.append(...images);
        if(isHair(cat))applyUploadedHairLight(layer,images,cat);
        content.append(layer);continue;
      }
      if (cat === 'mouth') {
        if(project.mouthStyle!=='none'){
          const mouth=drawMouth(project.mouthStyle,project.mouth?.color);
          if(project.mouth?.x || project.mouth?.y)mouth.setAttribute('transform',noseTransform(project.mouth));
          content.append(mouth);
        }
        continue;
      }
      if(cat.startsWith('clothes')){
        if(project.figure){
          preparedParts ??= fit();
          const group=drawFigure(figureData,project.figure,scope==='piece' && (category==='clothes' || bodyTrims)?figureUI.selected():null,'clothes',cat==='clothesBack'?'back':cat==='clothesFront'?'front':'clothes',preparedParts,dressed);
          if(bodyTrims)for(const node of [...group.children])if(!node.dataset.trimHost?.startsWith(project.figure.body+':'))node.remove();
          const back=project.figure.clothes.back;
          const previousBack=figureData.previousSlots?[back].flat().some(id=>project.figure.edits[id+':whole']?.previousStyle):figureData.previousHair || figureData.legacyLook;
          if(cat==='clothesBack' && scope==='all' && back && group.children.length && !previousBack){
            // Split the already sorted back plane once. Drooping ears stay below
            // the hair, and moving an item across a wing keeps the user's order.
            const ids=new Set(preparedParts.filter(p=>(p.hostSlot || p.slot)==='back').map(p=>p.id));
            const nodes=[...group.children],start=nodes.findIndex(node=>ids.has(node.dataset.figurePart));
            if(start>=0){
              backAccessories=group.cloneNode(false);
              backAccessories.dataset.figurePlane='clothesBackAccessory';
              backAccessories.append(...nodes.slice(start));
            }
          }
          if(group.children.length){group.dataset.figurePlane=cat;content.append(group);}
        }
        continue;
      }
      const id = project.selected[cat];
      if (cat === 'skin' && customBody()){
        preparedParts ??= fit();
        const body=drawFigure(figureData,project.figure,scope==='piece' && category==='skin'?figureUI.selected():null,'body',undefined,preparedParts,dressed);
        if(project.hairBase && !template && scope==='all'){
          const face=body.querySelector('[data-figure-part$=":head"] > path');
          if(face)face.parentNode.append(hairBaseLayer(project.hairColor,face.getAttribute('d'),'studio-hairline'));
        }
        content.append(body);
        continue;
      }
      if (!id) continue;
      if (cat === 'skin') {
        for (const key of ['body','head']) {
          if (scope === 'piece' && key !== piece) continue;
          const edit = editsFor(id,key);
          const shape = shapeFor(id,key);
          if (key === 'body' && edit.bodyPng) {
            const g = svg('g', {'data-category':cat,'data-piece':key,transform:pose(cat,shape,edit).toString()});
            g.append(imageLayer(edit.bodyPng)); content.append(g);
          } else content.append(drawPiece(cat,shape,edit));

        }
        continue;
      }
      if(cat==='eyes'){
        const keys=scope==='piece'?activeSides().map(k=>piece.replace(/^(left|right)/,k)):null;
        const eyes=drawEyeLayer(id,catalog,project.edits[id] || {},keys,project.hairColor,hidden,'',eyelidColor(project,catalog,figureData));
        if(scope==='piece' && irisFinish()){
          for(const iris of eyes.querySelectorAll('[data-piece$="-iris"]')){
            iris.querySelector(':scope > path')?.setAttribute('visibility','hidden');
            if(eyeStep==='shine')iris.querySelector(':scope > g')?.setAttribute('visibility','hidden');
          }
          if(eyeStep==='art')eyes.querySelectorAll('[data-eye-shine]').forEach(node=>node.remove());
        }
        content.append(eyes);
        continue;
      }
      content.append(drawHairLayer(cat,id,scope));
    }
    for(const node of [...content.children]){
      if(node.hasAttribute('data-figure') || node.dataset.piece==='body' || node.dataset.category==='outfit')continue;
      if(!customBody() && node.dataset.piece==='head')continue;
      const cat=node.dataset.category || node.id.replace(/^studio-/,'');
      const wrapper=svg('g',{transform:headTransform(cat).toString()});
      node.replaceWith(wrapper);wrapper.append(node);
    }
    for(const group of content.querySelectorAll('[data-figure]')){
      if((category==='skin' && group.dataset.figure==='body') || (category==='clothes' && group.dataset.figure==='clothes'))continue;
      group.setAttribute('pointer-events','none');
      if(category==='skin' && group.dataset.figure==='clothes'){
        for(const node of group.querySelectorAll('[data-trim-host^="'+project.figure?.body+':"]'))node.setAttribute('pointer-events','visiblePainted');
      }
    }
    const light=activeArt('hairshine');
    if(!template && light && project.hairHighlights && project.hairShineStyle==='custom'){
      const defs=svg('defs'),image=artImage(light);image.id='studio-custom-hair-light';
      styleHairLightImage(defs,image,'studio-custom-hair-tint',project);
      defs.append(image);content.prepend(defs);
    }
    if(!template)outlinePlanes(content,project.groupOutlines,project.outlineStyles);
    const legacyEyes=figureData?.legacyLook && (!figureData.previousSlots || figureData.previousSlots.includes('eyes'));
    if(scope==='all' && !template && !legacyEyes && project.eyesOverHair!==false && !project.hideFace){
      if(!figureData?.previousHair || !project.hiddenFeatures?.eyes)showEyesThroughHair(content,figureData?.previousHair);
    }
    return content;
  }

  function drawHairLayer(cat,id,scope){
    const layer=svg('g',{id:'studio-'+cat,transform:groupPose(cat,id).toString()});
    for(const key of hairKeys(id)){
      if(id==='back1_sully' && key==='tuft' && (project.selected.tuft || activeArt('tuft')))continue;
      if(scope==='piece' && piece!==hairGroup && !hairTargets().includes(key))continue;
      const shape=shapeFor(id,key),edit=editsFor(id,key);
      if(edit.visible ?? !shape.optional)layer.append(drawHair(cat,id,key,shape));
    }
    syncHairOutline(layer,cat,id);
    return layer;
  }
  function syncHairOutline(group,cat,id){
    group.querySelector('[data-hair-outline]')?.remove();
    if(!project.hairOutlines[cat])return;
    const ink=svg('g',{'data-hair-outline':cat,fill:'none',stroke:'#3c3431','stroke-width':3,'stroke-linejoin':'round','pointer-events':'none'});
    for(const node of group.querySelectorAll(':scope > [data-piece]')){
      const key=node.dataset.piece;
      ink.append(svg('path',{'data-edge':key,d:shapeFor(id,key).path,transform:node.getAttribute('transform')}));
    }
    group.prepend(ink);
  }
  return {scene,drawHair,drawHairLayer,drawMouth,drawMotionMouth,syncHairOutline};
}
