import {noseStyles} from './drawnFinishes.js';
import {defaultInk,defaultNose,svg,drawPiece,effectiveEdit,hairShape,isHair,isExtra,narrowHair,hairMount,hairGroup,pose,imageLayer,hairLightStyles,hairLightPaint,styleHairLightImage} from './geometry.js';
import {drawEyes,eyePart} from './eyes.js';
import {facePose} from './eyeProfiles.js';
import {drawFigure,figureParts,headPose} from './figure.js';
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
      svg('feGaussianBlur',{in:'SourceAlpha',stdDeviation:width*.85}),
      transfer,
      svg('feFlood',{'flood-color':color,result:'ink'}),
      svg('feComposite',{in:'ink',in2:'grown',operator:'in',result:'edge'}),
      group==='hair'?svg('feComposite',{in:'edge',in2:'SourceAlpha',operator:'out'}):merge
    );
    defs.append(filter);
    const url='url(#'+id+')';filters.set(group,url);return url;
  }
  // A single front silhouette spans the fringe and ear locks, even though
  // eyes are painted between them. Rear locks show only outside the head.
  const rear=[],front=[];
  let last;
  for(const layer of [...content.children]){
    const inner=layer.firstElementChild,cat=layer.dataset.category || inner?.dataset.hairOwner || inner?.dataset.category || inner?.id?.replace(/^studio-/,'');
    const group=layer.dataset.figure==='body'?'skin':layer.dataset.figure==='clothes'?'clothes':isHair(cat)?'hair':cat;
    if(group==='eyes' || !enabled[group]){last=null;continue;}
    if(group==='hair'){
      layer.id='studio-ink-source-'+(inner?.dataset.hairOwner?inner.id:cat);
      (cat==='back1'||cat==='back2'?rear:front).push(layer);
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

export const noseTransform=({x,y})=>'translate('+x+' '+y+')';
export function drawNose(id,color=defaultNose.color){
  const group=svg('g',{'data-category':'nose','data-nose-style':id,'pointer-events':'none',fill:color});
  for(const {type,...attrs} of noseStyles[id].layers)group.append(svg(type,attrs));
  return group;
}

export function createPetScene({project,catalog,figureData,category,eyeStep,piece,figureUI,activeSides,irisFinish,hairTargets,hairFilter}){
  const customBody=()=>Boolean(project.figure && project.figure.body!=='original');
  const editsFor = (id, key) => effectiveEdit(project,id,key);
  const hairColorFor=(id,key)=>project.hairPieceColors?(editsFor(id,key).color || project.hairColor):project.hairColor;
  function drawHair(cat,id,key,shape){
    const color=hairColorFor(id,key);
    const {hairShineStyle,hairShineColor,hairShineOpacity}=project;
    const node=drawPiece(cat,shape,{gradient:project.hairGradient,gradientStrength:project.hairGradientStrength,
      rearHairLight:project.rearHairLight,
      hairShine:project.hairHighlights,hairShineStyle,hairShineColor,hairShineOpacity,...editsFor(id,key),color,
      explicitTint:project.hairPieceColors && !!editsFor(id,key).color,sharedLight:narrowHair(project,cat)});
    syncHairLight(node,cat,id);
    node.dataset.hairColor=color;return node;
  }
  const hairKeys=id=>[...catalog[id].filter(s=>!s.sectionOnly).map(s=>s.key),...Object.keys(project.edits[id] || {}).filter(isExtra)];
  const shapeFor=(id,key)=>id.startsWith('eyes_') ? eyePart(catalog,id,project.edits[id] || {},key,project).shape
    : isHair(id.split('_')[0]) ? hairShape(catalog,id,project.edits[id] || {},key)
    : catalog[editsFor(id,key).source || id]?.find(s=>s.key===key);
  const userPose=(cat,id)=>pose(cat,shapeFor(id,hairGroup),editsFor(id,hairGroup));
  function groupPose(cat,id){
    const placed=userPose(cat,id);
    return narrowHair(project,cat)?hairMount(project,cat).multiply(placed):placed;
  }
  function syncHairLight(node,cat,id){
    if(!narrowHair(project,cat))return;
    const light=node.querySelector('[data-hair-shine] > *');
    if(!light)return;
    // Narrow only the clip. A continuous shine spans front, ear and back
    // hair in the same coordinates, including when an upload is used.
    const local=userPose(cat,id).multiply(new DOMMatrix(node.getAttribute('transform')));
    const correction=local.inverse().multiply(hairMount(project,cat).inverse()).multiply(local);
    light.setAttribute('transform',correction.toString());
  }
  function headTransform(){
    if(customBody())return headPose(figureData,project.figure);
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
  function applyUploadedHairLight(layer,art,cat){
    if(!project.hairHighlights)return;
    const id='uploaded-hair-mask-'+cat,mask=svg('mask',{id,maskUnits:'userSpaceOnUse',x:-472,y:-472,width:1416,height:1416,style:'mask-type:alpha'});
    mask.append(artImage(art));
    const style=project.hairShineStyle;
    const highlight=style==='custom'?svg('use',{href:'#studio-custom-hair-light'}):svg('path',{d:(hairLightStyles[style] || hairLightStyles.band).path,...hairLightPaint(project)});
    highlight.setAttribute('mask','url(#'+id+')');highlight.setAttribute('data-hair-shine','');layer.append(mask,highlight);
  }
  function drawMouth(id){
    const group=svg('g',{'data-category':'mouth','data-piece':'whole','data-mouth-style':id});
    for(const region of mouthShapes[id])group.append(svg('path',{...region,'fill-rule':'evenodd'}));
    return group;
  }
  function drawMotionMouth(id){
    const ink=stickerMouths[id];
    if(!ink)return drawMouth(id);
    const [cx,cy,w]=ink.box;
    const width={mouth_02:21,mouth_03:26,mouth_04:20,mouth_05:19,mouth_06:15,mouth_08:23,mouth_09:19,mouth_10:28}[id];
    const group=svg('g',{'data-category':'mouth','data-piece':'whole','data-motion-mouth':id,
      'data-mouth-style':id,'data-sticker-ink':ink.source,
      transform:'translate(237 308) scale('+width/w+') translate('+(-cx)+' '+(-cy)+')'});
    for(const [fill,d] of ink.paths)group.append(svg('path',{d,fill:fill==='#000000'?'#37282b':fill,'fill-rule':'evenodd'}));
    return group;
  }
  function scene({scope = 'all',template=false} = {}) {
    const content = document.createDocumentFragment();
    const dressed=scope==='all' && !template && !activeArt('skin');
    let preparedParts;
    const order = ['clothesBack', 'back2', 'back1', 'skin', 'clothes', 'earhair', 'eyes', 'nose', 'fronthair', 'mouth', 'clothesFront'];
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
      const art=activeArt(cat);
      if(art){
        const layer=svg('g',{'data-artwork':cat,'data-category':cat});
        if(cat==='skin'){layer.dataset.figure='body';layer.dataset.piece='body';}
        layer.append(artImage(art));
        if(isHair(cat))applyUploadedHairLight(layer,art,cat);
        content.append(layer);continue;
      }
      if (cat === 'mouth') {
        if(project.mouthStyle!=='none')content.append(drawMouth(project.mouthStyle));
        continue;
      }
      if(cat.startsWith('clothes')){
        if(project.figure){
          preparedParts ??= figureParts(figureData,project.figure);
          const group=drawFigure(figureData,project.figure,scope==='piece' && (category==='clothes' || bodyTrims)?figureUI.selected():null,'clothes',cat==='clothesBack'?'back':cat==='clothesFront'?'front':'clothes',preparedParts,dressed);
          if(bodyTrims)for(const node of [...group.children])if(!node.dataset.trimHost?.startsWith(project.figure.body+':'))node.remove();
          if(group.children.length){group.dataset.figurePlane=cat;content.append(group);}
        }
        continue;
      }
      const id = project.selected[cat];
      if (cat === 'skin' && customBody()){
        preparedParts ??= figureParts(figureData,project.figure);
        content.append(drawFigure(figureData,project.figure,scope==='piece' && category==='skin'?figureUI.selected():null,'body',undefined,preparedParts,dressed));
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
        const eyes=drawEyes(id,catalog,project.edits[id] || {},keys,project.hairColor,hidden,project);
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
    if(scope==='all' && !template)placeRearHair(content);
    // Reuse the live eyes, including blinks and gaze. Only the hair pixels
    // can receive ink. Multiply keeps pale lids from bleaching dark bangs.
    const eyes=project.eyeOverlay && content.querySelector('#studio-eyes');
    const fringe=eyes && content.querySelector('#studio-fronthair');
    if(fringe){
      const overlay=svg('g',{'data-eye-overlay':'','pointer-events':'none'});
      const mask=svg('mask',{id:'studio-eye-hair',maskUnits:'userSpaceOnUse',
        x:-472,y:-472,width:1416,height:1416,style:'mask-type:alpha'});
      mask.append(svg('use',{href:'#studio-fronthair'}));
      overlay.append(mask,svg('use',{href:'#studio-eyes',mask:'url(#studio-eye-hair)',
        opacity:.4,style:'mix-blend-mode:multiply'}));
      fringe.after(overlay);
    }
    const head=headTransform();
    for(const node of [...content.children]){
      if(node.hasAttribute('data-figure') || node.dataset.piece==='body' || node.dataset.category==='outfit')continue;
      if(!customBody() && node.dataset.piece==='head')continue;
      // Mouth animation replaces its ink in place. Keep the new resting
      // position on the mount, preserving user offsets and uploaded artwork.
      const part=node.dataset.category;
      const facial=!node.hasAttribute('data-artwork') && (part==='nose' || part==='mouth');
      const wrapper=svg('g',{transform:(facial?facePose(head,project,part):head).toString()});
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
    return content;
  }

  // Split the rendered planes only. Saved pieces retain their original
  // editing groups, including the pose, selection keys and outline settings.
  function placeRearHair(content){
    const tail=content.querySelector('#studio-back2');
    const crown=content.querySelector('#studio-back1');
    function parts(layer,cat,test){
      return [...layer.children].filter(n=>n.dataset.piece && test(shapeFor(project.selected[cat],n.dataset.piece)));
    }
    function plane(group,cat,nodes,section,after){
      const id=group.id+'-'+section,split=svg('g',{id,'data-hair-owner':cat,'data-pet-hair':id,
        transform:group.getAttribute('transform')});
      split.append(...nodes);
      if(after)after.after(split);
      else{
        split.setAttribute('data-rear-tuft','');
        content.prepend(split);
      }
      syncHairOutline(group,cat,project.selected[cat]);
      syncHairOutline(split,cat,project.selected[cat]);
      return split;
    }
    // In v4 the scalp hides the planted end of the curl. This also applies
    // with no side locks or tail and to borrowed/duplicated individual tufts.
    if(project.artVersion>=4){
      for(const [layer,cat] of [[crown,'back1'],[tail,'back2']]){
        if(!layer)continue;
        const tufts=parts(layer,cat,s=>s.kind==='tuft');
        if(tufts.length)plane(layer,cat,tufts,'tuft');
      }
    }
    if(!tail)return;
    const wisps=parts(tail,'back2',s=>s.overCrown);
    if(!wisps.length)return;
    if(!crown){tail.append(...wisps);return;}
    const locks=plane(tail,'back2',wisps,'wisps',crown);
    if(project.artVersion>=4)return;
    // Earlier projects kept curls above their side locks.
    const tufts=parts(crown,'back1',s=>s.kind==='tuft');
    if(tufts.length)plane(crown,'back1',tufts,'tuft',locks);
  }

  function drawHairLayer(cat,id,scope){
    const layer=svg('g',{id:'studio-'+cat,transform:groupPose(cat,id).toString()});
    for(const key of hairKeys(id)){
      if(scope==='part' && hairFilter && !hairFilter(key))continue;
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
  return {scene,drawHair,drawHairLayer,drawMouth,drawMotionMouth,syncHairOutline,syncHairLight};
}
