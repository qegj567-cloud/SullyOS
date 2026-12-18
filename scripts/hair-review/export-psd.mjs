// Offline, layered working file for the artist. Render through the same SVG
// scene as the standalone studio, including 01's head registration and dye.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve, sep } from 'node:path';
import { inflateSync } from 'node:zlib';
import { strict as assert } from 'node:assert';
import { writePsdBuffer, readPsd } from 'ag-psd';
import { hairPresets } from '../../public/like520/vector-studio/hairPresets.js';
import { defaultEdits, forCurrentPresets, signature } from './baseline.mjs';

const root = fileURLToPath(new URL('../../',import.meta.url));
const source = resolve(root,'public/like520');
const record = forCurrentPresets(JSON.parse(readFileSync(process.argv[2] || resolve(root,'.tmp/hair-review/changes.json'),'utf8')));
assert.equal(record.base,signature,'预设版本有变化');
const output = resolve(process.argv[3] || resolve(root,'output/SullyOS-Hair-v'+record.revision+'.psd'));
assert(!existsSync(output),'请换一个新的输出文件名');
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin='https://studio.example.invalid';
const bitmaps = [];
const scale=4, topMargin=24;
let result;
try {
  const page = await browser.newPage();
  page.on('pageerror',e=>console.error(e.message));
  page.on('console',msg=>{if(msg.type()==='info')console.log(msg.text());});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()), path=resolve(source,'.'+decodeURIComponent(url.pathname));
    if(url.origin!==origin || !path.startsWith(source+sep))return route.abort();
    if(url.pathname==='/vector-studio/studio.js'){
      const expose='window.studioForExport={project,catalog,figureData,items,svg,createPetScene,hairName,labels,isHair,categories};';
      return route.fulfill({contentType:'text/javascript',body:readFileSync(path,'utf8')+'\n'+expose});
    }
    return route.fulfill({path}).catch(()=>route.abort());
  });
  await page.exposeFunction('storeBitmap',({left,top,width,height,encoded})=>{
    const raw=inflateSync(Buffer.from(encoded,'base64'));
    assert.equal(raw.length,width*height*4);
    return bitmaps.push({left,top,imageData:{width,height,data:new Uint8ClampedArray(raw.buffer,raw.byteOffset,raw.length)}})-1;
  });
  await page.goto(origin+'/vector-studio/index.html?body=01&outfit=harbor-sailor#hair');
  await page.waitForFunction(()=>window.studioForExport,{},{timeout:15000});
  result=await page.evaluate(exportLayers,{record,presets:hairPresets,defaultEdits,scale,topMargin});
} finally {
  await browser.close();
}
const {width,height,groups,composite,styleCount,pieceCount,optionalCount}=result;
function unpack(layer){
  const {bitmap,children,...info}=layer;
  if(children)return {...info,children:children.map(unpack)};
  assert(bitmaps[bitmap],layer.name);
  return {...info,...bitmaps[bitmap]};
}
const resolutionInfo={horizontalResolution:300,verticalResolution:300,horizontalResolutionUnit:'PPI',verticalResolutionUnit:'PPI',widthUnit:'Inches',heightUnit:'Inches'};
const psd={width,height,children:groups.map(unpack),imageData:bitmaps[composite].imageData,imageResources:{resolutionInfo}};
const file=writePsdBuffer(psd,{noBackground:true});
const test=readPsd(file,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});
const check=layer=>[layer.name,!!layer.hidden,layer.children?.map(check)];
assert.deepEqual(test.children.map(check),psd.children.map(check));
mkdirSync(dirname(output),{recursive:true});
writeFileSync(output,file,{flag:'wx'});
console.log({output,width,height,styleCount,pieceCount,optionalCount,looks:hairPresets.length,bytes:file.length});

async function exportLayers({record,presets,defaultEdits,scale,topMargin}){
  const {project,catalog,figureData,items,svg,createPetScene,hairName,labels,isHair,categories}=window.studioForExport;
  const slots=['back2','back1','tuft','earhair','fronthair'];
  const width=472*scale,height=(472+topMargin)*scale;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  // Save only the painted region of each layer, with exact document offsets.
  // This also detects an accidental crop from future changes to the wardrobe.
  async function pixels(children,full=false){
    const root=svg('svg',{width,height,viewBox:'0 '+(-topMargin)+' 472 '+(472+topMargin)});
    root.append(...children.map(n=>n.cloneNode(true)));
    const img=new Image();
    img.src=URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'}));
    try{
      await img.decode();
      ctx.clearRect(0,0,width,height);
      ctx.drawImage(img,0,0);
    } finally {URL.revokeObjectURL(img.src);}
    const all=ctx.getImageData(0,0,width,height);
    let left=width,top=height,lastX=-1,lastY=-1;
    const words=new Uint32Array(all.data.buffer);
    for(let y=0;y<height;y++){
      let x=0;
      const start=y*width;
      while(x<width && !words[start+x])x++;
      if(x===width)continue;
      left=Math.min(left,x);top=Math.min(top,y);
      x=width-1;
      while(!words[start+x])x--;
      lastX=Math.max(x,lastX);lastY=y;
    }
    if(lastY<0)return null;
    if(!top || !left || lastY===height-1 || lastX===width-1)throw Error('图层超出画布 '+children[0].outerHTML.slice(0,160));
    if(full)left=top=0;
    const crop=full?all:ctx.getImageData(left,top,lastX-left+1,lastY-top+1);
    const zipped=new Blob([crop.data]).stream().pipeThrough(new CompressionStream('deflate'));
    const blob=await new Response(zipped).blob();
    const reader=new FileReader();
    const encoded=await new Promise((resolve,reject)=>{
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=reject;
      reader.readAsDataURL(blob);
    });
    return window.storeBitmap({left,top,width:crop.width,height:crop.height,encoded});
  }
  const group=(name,children,hidden=false,opened=false)=>({name,children,hidden,opened});
  const layer=(name,bitmap,hidden=false)=>{
    if(bitmap==null)throw Error('未渲染出像素 '+name);
    return {name,bitmap,hidden};
  };
  const nameOf=id=>{
    const item=items.find(i=>i.id===id);
    const name=id.endsWith('_sully')?'Sully 专属':hairName(item || {id,categoryKey:id.split('_')[0],name:id});
    return (/^back1_0/.test(id)?'旧版':'')+name+'  '+id;
  };
  const model=(after,edits={},preview={})=>{
    const p=structuredClone(project);
    for(const key of slots)p.selected[key]=after[key] || null;
    Object.assign(p.edits,edits);
    return {...p,...preview};
  };
  function scene(p,category){
    const data={...figureData,currentFigure:()=>p.figure,mainHairColor:()=>p.hairColor};
    return createPetScene({project:p,catalog,figureData:data,category}).scene({scope:category?'part':'all'});
  }
  // One editable layer per source piece, with an independent shine/tone
  // where visible. Keep optional shapes even when no preset uses them.
  const focus=presets.findIndex(x=>x.back1==='back1_cap1' && x.name==='齐肩短尾');
  const selected=presets[focus] || presets.find(x=>x.back1==='back1_cap1') || presets[0];
  const shelves={};
  let styleCount=0,pieceCount=0,optionalCount=0;
  for(const slot of slots){
    const ids=Object.keys(catalog).filter(id=>isHair(id.split('_')[0])&&id.startsWith(slot+'_'));
    ids.sort((a,b)=>Number(a.endsWith('_sully'))-Number(b.endsWith('_sully')) ||
      Number(/^back1_0/.test(a))-Number(/^back1_0/.test(b)) || a.localeCompare(b,'en',{numeric:true}));
    const styles=[];
    for(const id of ids){
      const shapes=catalog[id];
      const edits=Object.fromEntries(shapes.map(s=>[s.key,{visible:true}]));
      const part=scene(model({[slot]:id},{[id]:edits}),slot);
      const source=part.querySelector('#studio-'+slot);
      const layers=[];
      for(const shape of shapes){
        const wrapper=source.parentElement?.cloneNode(false) || source.parentNode.cloneNode(false);
        const holder=source.cloneNode(false);
        const piece=[...source.children].find(n=>n.dataset.piece===shape.key).cloneNode(true);
        wrapper.append(holder);holder.append(piece);
        const accents=[...piece.querySelectorAll('[data-hair-shine],[data-hair-tone]')];
        for(const n of accents)n.setAttribute('display','none');
        const name=(labels[shape.key]||shape.key)+'  '+shape.key;
        const base=await pixels([wrapper]);
        const hidden=!!shape.optional;
        layers.push(layer(name,base,hidden));
        pieceCount++;
        if(hidden)optionalCount++;
        if(accents.length){
          for(const n of [...piece.children]){
            if(!['defs','clipPath','linearGradient','radialGradient','mask'].includes(n.localName))n.setAttribute('display','none');
          }
          for(const n of accents){
            n.removeAttribute('display');
            const light=await pixels([wrapper]);
            n.setAttribute('display','none');
            if(light!=null)layers.push(layer((n.hasAttribute('data-hair-tone')?'浅色 · ':'高光 · ')+name,light,hidden));
          }
        }
      }
      styles.push(group(nameOf(id),layers,id!==selected[slot],id==='back1_cap1'));
      styleCount++;
    }
    shelves[slot]=group(categories[slot]+'  ·  '+ids.length+' 款',styles.reverse(),false,slot==='back1');
    console.info(shelves[slot].name);
  }
  const baseline=scene(model(selected));
  const composite=await pixels([...baseline.children].filter(n=>!n.hasAttribute('data-eyes-over-hair')),true);
  const body=baseline.querySelector('[data-figure="body"]');
  const scalp=body.querySelector('[data-hair-base]');
  const isolated=body.cloneNode(true);
  for(const child of isolated.querySelectorAll('path,rect,polygon,circle,ellipse,image,use')){
    if(!child.hasAttribute('data-hair-base'))child.remove();
  }
  const base=layer('基础头皮  hairBase',await pixels([isolated]));
  scalp.remove();
  const bodyParts=[...baseline.children].filter(n=>n.dataset.figure);
  const figure=layer('01 素体与衣装 · 对位参考',await pixels(bodyParts));
  const features=[...baseline.children].filter(n=>!n.dataset.figure && !n.hasAttribute('data-eyes-over-hair') && !slots.some(slot=>n.querySelector('#studio-'+slot)));
  const face=layer('五官 · 对位参考',await pixels(features));
  const library=group('全部素材  ·  '+styleCount+' 款  ·  原始圆顶',[shelves.back2,shelves.back1,shelves.tuft,figure,base,face,shelves.earhair,shelves.fronthair],false,true);

  // Each saved combination has its own five slots. Do not fold a per-look
  // transform into a catalog part shared by several other looks.
  const looks=[],cache=new Map();
  for(const [index,preset] of presets.entries()){
    const row=record.changes.find(r=>r.index===index);
    const after=row?.after || preset;
    const p=model(after,row?.edits ?? defaultEdits[index],row?.preview);
    const parts={};
    for(const slot of slots){
      const id=after[slot];
      if(!id)continue;
      const key=JSON.stringify([id,p.edits[id],row?.preview || {},!!p.selected.tuft && id==='back1_sully']);
      if(!cache.has(key))cache.set(key,await pixels([...scene(p,slot).children]));
      parts[slot]=layer(categories[slot]+' · '+nameOf(id),cache.get(key));
    }
    const set=[parts.back2,parts.back1,parts.tuft,figure,p.hairBase && base,face,parts.earhair,parts.fronthair];
    if(p.eyesOverHair && (parts.earhair || parts.fronthair)){
      const content=scene(p),overlay=content.querySelector('[data-eyes-over-hair]');
      if(overlay){
        const refs=svg('defs');
        for(const node of content.querySelectorAll('#studio-eyes,#studio-earhair,#studio-fronthair'))refs.append(node.parentNode);
        const ink=await pixels([refs,overlay]);
        if(ink!=null)set.push(layer('刘海和耳发透眉眼 · 参考',ink));
      }
    }
    const title=String(index+1).padStart(2,'0')+'  '+after.name+(row?'  ·  已调':'');
    looks.push(group(title,set.filter(Boolean),index!==Math.max(0,focus),index===focus));
  }
  const saved=group('组合对照  ·  '+looks.length+' 套  ·  第 '+record.revision+' 版',looks.reverse(),true);
  return {width,height,groups:[saved,library],composite,styleCount,pieceCount,optionalCount};
}
