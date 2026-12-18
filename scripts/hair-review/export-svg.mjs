// pnpm exec node scripts/hair-review/export-svg.mjs <new-directory> [selected IDs...]
// All styles use the PSD's 01 registration, including its 24 units of headroom.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import JSZip from 'jszip';

const source = fileURLToPath(new URL('../../public/like520',import.meta.url));
const output = resolve(process.argv[2] || 'output/SullyOS-Hair-SVG');
const selection = [...new Set(process.argv.slice(3))];
assert(!existsSync(output),'请指定新目录，防止覆盖之前的画稿');
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin = 'https://studio.example.invalid';
let styles, preview;
try {
  const page = await browser.newPage({viewport:{width:1500,height:900}});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()), path=resolve(source,'.'+decodeURIComponent(url.pathname));
    if(url.origin!==origin || !path.startsWith(source+sep))return route.abort();
    if(url.pathname==='/vector-studio/studio.js'){
      const expose='window.studioForExport={project,catalog,figureData,items,svg,createPetScene,hairName,labels,isHair,categories};';
      return route.fulfill({contentType:'text/javascript',body:readFileSync(path,'utf8')+'\n'+expose});
    }
    return route.fulfill({path}).catch(()=>route.abort());
  });
  await page.goto(origin+'/vector-studio/index.html?body=01&outfit=harbor-sailor#hair');
  await page.waitForFunction(()=>window.studioForExport,{},{timeout:15000});
  styles=await page.evaluate(exportStyles,selection);
  if(selection.length)preview=await page.locator('#hair-proof').screenshot();
} finally {
  await browser.close();
}

mkdirSync(output,{recursive:true});
const write=(name,bytes)=>writeFileSync(resolve(output,name),bytes,{flag:'wx'});
const all = new JSZip(), selected = new JSZip();
const sizes = ['部位,名称,编号,发片数,SVG 字节数'];
let total=0, partial=0, pieces=0;
for(const {id,name,category,count,xml} of styles){
  const file=id.split('_')[0]+'/'+id+'.svg', size=Buffer.byteLength(xml);
  mkdirSync(resolve(output,'svg',id.split('_')[0]),{recursive:true});
  write('svg/'+file,xml);
  all.file(file,xml);
  total+=size;
  pieces+=count;
  sizes.push([category,name,id,count,size].join(','));
  if(selection.includes(id)){
    partial+=size;
    selected.file(file,xml);
    console.log(id,name,size);
  }
}
write('sizes.csv','\ufeff'+sizes.join('\r\n')+'\r\n');
if(preview)write('Preview.png',preview);
async function pack(zip,name,count,raw){
  const bytes=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
  const checked=await JSZip.loadAsync(bytes,{checkCRC32:true});
  assert.equal(checked.file(/\.svg$/).length,count);
  write(name,bytes);
  console.log({name,count,raw,zip:bytes.length});
}
await pack(all,'SullyOS-Hair-All.zip',styles.length,total);
if(selection.length)await pack(selected,'SullyOS-Hair-Selection.zip',selection.length,partial);
console.log({output,pieces});

async function exportStyles(selection){
  const {project,catalog,items,figureData,svg,createPetScene,hairName,isHair,categories,labels}=window.studioForExport;
  const {cleanSvg}=await import('/vector-studio/vectorArtwork.js');
  const xlink='http://www.w3.org/1999/xlink';
  const slots=Object.keys(categories).filter(isHair);
  const styles=[];
  const ids=new Set();
  const canvas=document.createElement('canvas');
  canvas.width=944;canvas.height=992;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const serialize=root=>new XMLSerializer().serializeToString(root);
  function scene(selected,category,edits={}){
    const p=structuredClone(project);
    for(const slot of slots)p.selected[slot]=selected[slot] || null;
    Object.assign(p.edits,edits);
    const data={...figureData,currentFigure:()=>p.figure,mainHairColor:()=>p.hairColor};
    const root=svg('svg',{width:472,height:496,viewBox:'0 -24 472 496'});
    root.append(createPetScene({project:p,catalog,figureData:data,category}).scene({scope:category?'part':'all'}));
    return root;
  }
  async function decode(xml){
    const img=new Image();
    img.src=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml'}));
    try { await img.decode(); } finally { URL.revokeObjectURL(img.src); }
    return img;
  }
  async function pixels(xml){
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(await decode(xml),0,0,canvas.width,canvas.height);
    return ctx.getImageData(0,0,canvas.width,canvas.height).data;
  }
  function title(group,text){
    const node=svg('title');
    node.textContent=text;
    group.prepend(node);
  }
  for(const [id,shapes] of Object.entries(catalog)){
    const slot=id.split('_')[0];
    if(!isHair(slot))continue;
    const item=items.find(i=>i.id===id);
    const name=id.endsWith('_sully')?'Sully 专属':(/^back1_0/.test(id)?'旧版':'')+hairName(item);
    const worn={[slot]:id};
    const reference=await pixels(serialize(scene(worn,slot)));
    const edits=Object.fromEntries(shapes.map(s=>[s.key,{visible:true}]));
    const root=scene(worn,slot,{[id]:edits});
    root.setAttributeNS('http://www.w3.org/2000/xmlns/','xmlns:xlink',xlink);
    title(root,categories[slot]+' · '+name);
    // Namespace appearance IDs so several files can be inlined in one DOM.
    const names=new Map();
    for(const n of root.querySelectorAll('[id]')){
      names.set(n.id,id+'-'+names.size);
      n.id=names.get(n.id);
    }
    for(const shape of shapes){
      const layer=root.querySelector('[data-piece="'+shape.key+'"]');
      if(!layer)throw Error('缺少发片 '+id+' '+shape.key);
      layer.id=id+'-'+shape.key;
      title(layer,labels[shape.key] || shape.key);
      if(shape.optional)layer.setAttribute('display','none');
      // The dye, highlights and shadows share a single editable silhouette.
      const path=layer.querySelector(':scope > path');
      for(const mask of layer.querySelectorAll('clipPath > path')){
        if(mask.getAttribute('d')!==path.getAttribute('d'))continue;
        path.id=layer.id+'-shape';
        const use=svg('use',{'clip-rule':'evenodd'});
        use.setAttributeNS(xlink,'xlink:href','#'+path.id);
        mask.replaceWith(use);
      }
    }
    for(const node of root.querySelectorAll('*')){
      if(node.id){
        if(ids.has(node.id))throw Error('重复编号 '+node.id);
        ids.add(node.id);
      }
      for(const a of [...node.attributes]){
        if(a.name.startsWith('data-') || a.name==='pointer-events' || a.name==='transform' && a.value==='matrix(1, 0, 0, 1, 0, 0)'){
          node.removeAttribute(a.name);continue;
        }
        if(a.value.includes('url('))a.value=a.value.replace(/url\(#([^)]+)\)/g,(_,old)=>'url(#'+names.get(old)+')');
      }
    }
    const xml=serialize(root);
    if(/<image|<foreignObject|<script|base64,|url\((?!#)|undefined|NaN/i.test(xml))throw Error('不支持的内容 '+id);
    cleanSvg(xml); // Run the studio's static SVG validation, including link resolution.
    const painted=await pixels(xml);
    if(!painted.some(v=>v) || painted.some((v,i)=>v!==reference[i]))throw Error('导出和工作台不一致 '+id);
    styles.push({id,name,category:categories[slot],count:shapes.length,xml});
  }

  // Preview on the real studio body, keeping the back visible for tail checks.
  if(selection.length){
    const proof=document.createElement('div');
    proof.id='hair-proof';
    proof.style.cssText='position:absolute;z-index:99999;inset:0 auto auto 0;width:1500px;box-sizing:border-box;display:grid;grid-template-columns:repeat(5,1fr);padding:32px;gap:18px;background:#f3ebe9;color:#453441;font-family:"Microsoft YaHei",sans-serif;text-align:center';
    document.body.prepend(proof);
    for(const id of selection){
      const style=styles.find(s=>s.id===id);
      if(!style)throw Error('未知发型 '+id);
      const slot=id.split('_')[0];
      const selected={back1:'back1_cap1',fronthair:'fronthair_02',[slot]:id};
      const img=await decode(serialize(scene(selected)));
      const card=document.createElement('div');
      card.style.cssText='padding:12px 4px 22px;border-radius:16px;background:#fffcfa;font-size:18px;font-weight:bold';
      img.style.cssText='display:block;width:100%;height:auto;margin:0 auto 8px';
      const label=document.createElement('div');
      label.style.cssText='font:14px Consolas,monospace;color:#826e7a;margin-top:6px';
      label.textContent=id;
      card.append(img,style.category+' · '+style.name,label);
      proof.append(card);
    }
  }
  return styles;
}
