import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

// Exercise the real saved look, SVG rig and PNG encoder. Only IndexedDB's
// user-image lookup is replaced. All app assets are served from public/.
const {outputFiles}=await build({
  bundle:true,write:false,format:'esm',
  define:{'import.meta.env.BASE_URL':'"/"','import.meta.env.DEV':'false'},
  stdin:{resolveDir:process.cwd(),contents:`
    import {androidPetSizeDp,renderAndroidPetFrames} from './utils/desktopPet/androidFrames';
    import {stagePet} from './utils/desktopPet/state';
    import {loadPetRuntime} from './utils/desktopPet/runtime';
    Object.assign(window,{androidPetSizeDp,renderAndroidPetFrames,stagePet,runtime:await loadPetRuntime()});
  `},
  plugins:[{name:'blob-fixture',setup(build){
    build.onResolve({filter:/\/blobRef$/},()=>({path:'fixture',namespace:'stub'}));
    build.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`
      export const blobToDataUrl=b=>new Promise((resolve,reject)=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(b);
      });
      export const isBlobRef=s=>s.startsWith('blobref:');
      export const getBlobForRef=async s=>s==='blobref:test'?window.art:null;
    `}));
  }}],
});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const origin='https://pet.example.invalid',root=resolve('public');
try{
  const page=await browser.newPage({viewport:{width:1280,height:256}});
  const errors=[],outbound=[];
  let liveLook;
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
    if(url.origin!==origin){outbound.push(url.origin);return route.abort();}
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:
      '<body style="margin:0;background:#e9edf5"><script type="module" src="/test.js"></script>'});
    if(url.pathname==='/look.json')return route.fulfill({contentType:'application/json',body:liveLook});
    if(url.pathname==='/overlay')return route.fulfill({contentType:'text/html',body:
      '<body style="margin:0;overflow:hidden"><script type="module" src="/like520/vector-studio/androidOverlay.js"></script>'});
    if(url.pathname==='/test.js')return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
    if(!path.startsWith(root+sep))return route.abort();
    return route.fulfill({path}).catch(()=>route.abort());
  });
  await page.goto(origin);
  await page.waitForFunction(()=>window.runtime,undefined,{timeout:12000});
  assert.deepEqual(errors,[]);
  const results=await page.evaluate(async()=>{
    const project=runtime.createSullyProject(),original=JSON.stringify(project);
    const char={id:'a',avatar:'sully/head.png',chibiStudio:{vectorPet:{project}}};
    const before=document.body.childElementCount;
    const looks=[];
    const frames=await renderAndroidPetFrames(char,true,256,data=>looks.push(data));
    const unchanged=original===JSON.stringify(project) && document.body.childElementCount===before;
    const bounds=async (src,show=false)=>{
      const img=new Image();
      img.src='data:image/png;base64,'+src;
      await img.decode();
      if(show)document.body.append(img);
      const {width,height}=img;
      const c=document.createElement('canvas');c.width=width;c.height=height;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      const pixels=ctx.getImageData(0,0,width,height).data;
      let left=width,right=0,top=height,bottom=0;
      for(let i=3;i<pixels.length;i+=4)if(pixels[i]){
        const x=(i>>2)%width,y=Math.floor((i>>2)/width);
        left=Math.min(left,x);right=Math.max(right,x);
        top=Math.min(top,y);bottom=Math.max(bottom,y);
      }
      return {width,height,left,right,top,bottom,length:src.length};
    };
    const poses={};
    for(const [key,data] of Object.entries(frames))poses[key]=await bounds(data,true);
    const cyclesFor=frames=>['lift','pat','wave','walk'].map(name=>{
      const stride=name==='lift'||name==='pat'?3:2;
      const data=Array.from({length:8*stride},(_,i)=>frames[name+(i%stride?'_'+i:['',1,2,3,'Alt',5,6,7][i/stride])]);
      return {name,complete:data.every(Boolean),unique:new Set(data).size,
        moving:data.every((value,i)=>value!==data[(i+1)%data.length])};
    });
    // Compare both PNG sets at the same on-screen size (82 setting, 3x density).
    // Sharper contours have greater second differences after compositing on white.
    const side=androidPetSizeDp(char,82)*3;
    const started=performance.now();
    const hd=await renderAndroidPetFrames(char,true,side);
    const report={side,ms:Math.round(performance.now()-started),chars:0,retained:0};
    const high={};
    for(const [name,data] of Object.entries(hd)){
      const r=high[name]=await bounds(data);
      report.chars+=data.length;
      report.retained+=(r.right-r.left+3)*(r.bottom-r.top+3)*4;
    }
    report.renderSide=high.idle.width;
    const sharpness=async src=>{
      const img=new Image();img.src='data:image/png;base64,'+src;await img.decode();
      const c=document.createElement('canvas');c.width=c.height=side;
      const ctx=c.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,side,side);
      ctx.drawImage(img,0,0,side,side);
      const a=ctx.getImageData(0,0,side,side).data;
      let score=0;
      for(let y=1;y<side-1;y++)for(let x=1;x<side-1;x++){
        const i=(y*side+x)*4+1;
        score+=Math.abs(4*a[i]-a[i-4]-a[i+4]-a[i-side*4]-a[i+side*4]);
      }
      return score;
    };
    report.oldSharpness=await sharpness(frames.idle);
    report.newSharpness=await sharpness(hd.idle);
    const cycles=[...cyclesFor(frames),...cyclesFor(hd)];
    const still=stagePet(char,{stillIds:['a']});
    const avatar=await renderAndroidPetFrames(still);
    window.art=await (await fetch('data:image/png;base64,'+frames.idle)).blob();
    const chibi=await renderAndroidPetFrames({...still,sprites:{chibi:'blobref:test'}});
    const remoteRejected=await renderAndroidPetFrames({...still,avatar:'https://elsewhere.invalid/avatar.png'}).then(()=>false,()=>true);
    const other=runtime.createSullyProject();
    other.figure.body='02';other.hiddenFeatures={eyes:true};
    const hidden=await renderAndroidPetFrames({chibiStudio:{vectorPet:{project:other}}},false,256,data=>looks.push(data));
    const legacy=(await import('/like520/vector-studio/geometry.js')).newProject();
    const tall={...runtime.createSullyProject(),version:legacy.version};
    delete tall.figure.clothes.headwear;
    Object.assign(tall.selected,{back1:'back1_cap8',fronthair:'fronthair_17',earhair:null,back2:null,tuft:null});
    // Move the crown beyond the standard bleed to exercise the taller board.
    tall.edits.back1_cap8={whole:{y:-100}};
    const tallFrames=await renderAndroidPetFrames({chibiStudio:{vectorPet:{project:tall}}},true,256,data=>looks.push(data));
    const tallPoses={};
    for(const [key,data] of Object.entries(tallFrames))tallPoses[key]=await bounds(data);
    const originalBody=await renderAndroidPetFrames({chibiStudio:{vectorPet:{project:legacy}}});
    const thumbnail=new Image();thumbnail.src=await runtime.exportPetThumbnail(project);await thumbnail.decode();
    return {looks,poses,tallPoses,high,report,cycles,unchanged,remoteRejected,hiddenEyes:hidden.idle===hidden.blink,thumbnailSize:thumbnail.width,
      staticKeys:[Object.keys(avatar),Object.keys(chibi),Object.keys(originalBody)],
      avatar:await bounds(avatar.idle),chibi:await bounds(chibi.idle),localArt:avatar.idle!==chibi.idle};
  });
  console.table(results.poses);
  console.log('Android frame comparison',results.report);
  if(process.env.PET_FRAME_PREVIEW)await page.screenshot({path:process.env.PET_FRAME_PREVIEW});
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
  assert.equal(results.unchanged,true);assert.equal(results.remoteRejected,true);
  assert.equal(results.hiddenEyes,true);assert.equal(results.localArt,true);
  assert.equal(results.thumbnailSize,192);
  assert.deepEqual(results.staticKeys,[['idle'],['idle'],['idle']]);
  assert.equal(Object.keys(results.poses).length,98);
  const {side,renderSide,chars,retained,oldSharpness,newSharpness}=results.report;
  assert.equal(side,624);
  assert.equal(renderSide,576);
  assert.ok(chars<=12*1024*1024 && retained<=56*1024*1024);
  assert.ok(newSharpness>oldSharpness*1.2,'native pixel rendering should resolve finer contours');
  assert.deepEqual(Object.keys(results.high).sort(),Object.keys(results.poses).sort());
  for(const [name,r] of Object.entries(results.high)){
    assert.equal(r.width,renderSide,name);assert.equal(r.height,renderSide,name);
    assert.equal(r.left===0,['peek','peekOut'].includes(name),name);
    assert.equal(r.bottom===renderSide-1,['hideChat','hideOut','hideTap','doze'].includes(name),name);
    for(const edge of ['left','right','top','bottom']){
      assert.ok(Math.abs(r[edge]-results.poses[name][edge]*renderSide/256)<5,name+' '+edge);
    }
  }
  for(const cycle of results.cycles){
    assert.ok(cycle.complete && cycle.moving && cycle.unique>=14,JSON.stringify(cycle));
  }
  for(const [pose,r] of Object.entries({...results.poses,avatar:results.avatar,chibi:results.chibi})){
    assert.equal(r.width,256);assert.equal(r.height,256);
    if(pose==='avatar'){
      assert.ok(r.length<384*1024);
      assert.deepEqual([r.left,r.top,r.right,r.bottom],[0,0,255,255]);
      continue;
    }
    assert.ok(r.length<384*1024 && r.top>0 && r.right<255 && r.right>r.left && r.bottom>r.top,pose);
    // Tucked art has to meet the screen edge. All other poses keep their bleed.
    assert.equal(r.left===0,['peek','peekOut'].includes(pose),pose);
    assert.equal(r.bottom===255,['hideChat','hideOut','hideTap','doze'].includes(pose),pose);
  }
  const {idle,blink,wave}=results.poses;
  assert.ok(Math.abs(idle.bottom-idle.top-211)<=1); // 544-unit artboard with 36 units of bleed on each side
  assert.equal(idle.bottom,blink.bottom);
  assert.ok(Math.abs(wave.bottom-idle.bottom)<3);
  // Exercise the packaged overlay with the exact serialized projects sent
  // to Android. A title is the only return channel from the isolated player.
  assert.deepEqual(Object.keys(results.tallPoses).sort(),Object.keys(results.poses).sort());
  for(const [name,r] of Object.entries(results.tallPoses)){
    assert.ok(r.top>0 && r.bottom>r.top && r.right<255,'tall '+name+' '+JSON.stringify(r));
    assert.equal(r.left===0,['peek','peekOut'].includes(name),'tall '+name);
    assert.equal(r.bottom===255,['hideChat','hideOut','hideTap','doze'].includes(name),'tall '+name);
  }
  assert.equal(results.looks.length,3);
  // Exercise the actual onLook handoff with synthetic imports. The two
  // visible layers straddle a private item on each of the five hair shelves.
  const artwork=await page.evaluate(async()=>{
    const {newProject}=await import('/like520/vector-studio/geometry.js');
    const project=newProject(),{figure}=project;
    figure.body='01';
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=24;
    const ctx=canvas.getContext('2d');
    let hue=0;
    function tile(){
      ctx.fillStyle='hsl('+(hue+=23)+' 80% 50%)';ctx.fillRect(0,0,24,24);
      return canvas.toDataURL();
    }
    const unused=tile(),hairId=crypto.randomUUID(),otherId=crypto.randomUUID(),coatId=crypto.randomUUID();
    const art=(x,y,setId,setIndex)=>({name:'private-layer',setName:'private-set',setId,setIndex,
      bounds:[x,y,x+24,y+24],mount:[1,0,0,1,setIndex,0]});
    project.artwork={};
    const positions={fronthair:[185,130],back1:[142,59],back2:[36,215],earhair:[88,165],tuft:[228,35]};
    Object.entries(positions).forEach(([slot,[x,y]],i)=>{
      project.selected[slot]=null;
      project.artwork[slot]={selected:2,layered:true,items:[
        {...art(x,y,hairId,i*2),png:tile()},
        {...art(x,y,otherId,i),png:unused},
        {...art(x+20,y,hairId,i*2+1),png:tile()},
      ]};
    });
    const ids=[1,2,3].map(i=>'cloth-9'+String(i).padStart(39,'0'));
    figure.clothes.coat=ids.slice(0,2);
    ids.forEach((id,i)=>{
      const group=i===1?'outer':'coat';
      figure.edits[id+':whole']={garmentArt:{...art(208+18*i,226,coatId,i),body:'01',group},
        texture:i===2?unused:tile()};
    });
    const samples=[];
    for(const layered of [true,false]){
      for(const shelf of Object.values(project.artwork))shelf.layered=layered;
      project.groupOutlines={hair:layered,clothes:layered};
      const sent=[];
      await renderAndroidPetFrames({chibiStudio:{vectorPet:{project}}},false,256,json=>sent.push(json));
      if(sent.length!==1)throw Error('Expected one Android artwork handoff, got '+sent.length);
      const look=JSON.parse(sent[0]);
      const thumb=await runtime.exportPetThumbnail(project);
      const same=thumb===await runtime.exportPetThumbnail(look);
      if(layered){
        const plain=await runtime.exportPetThumbnail({...project,groupOutlines:{}});
        if(plain===thumb || plain!==await runtime.exportPetThumbnail({...look,groupOutlines:{}})){
          throw Error('Layered artwork should also match with the outlines switched off');
        }
      }
      samples.push({layered,same,json:sent[0]});
    }
    return {samples,slots:project.artwork,ids,edits:figure.edits,privateValues:[unused,hairId,otherId,coatId,ids[2],'private-layer','private-set']};
  });
  for(const {json,layered,same} of artwork.samples){
    assert.ok(same,'Android thumbnail should match the original, layered='+layered);
    assert.doesNotMatch(json,/"(?:name|setIndex)":/);
    for(const value of artwork.privateValues)assert.ok(!json.includes(value),'Android look leaked private metadata or artwork');
    const {artwork:shelves,figure}=JSON.parse(json);
    for(const [slot,{items}] of Object.entries(artwork.slots)){
      const shelf=shelves[slot],visible=layered?[items[0],items[2]]:[items[2]];
      assert.equal(shelf.selected,visible.length-1,slot);
      assert.equal(!!shelf.layered,layered,slot);
      const image=({png,bounds,mount})=>({png,bounds,mount});
      assert.deepEqual(shelf.items.map(image),visible.map(image),slot);
      if(!layered)assert.ok(!json.includes(items[0].png),slot);
    }
    assert.deepEqual(figure.clothes.coat,artwork.ids.slice(0,2));
    for(const id of figure.clothes.coat){
      const edit=figure.edits[id+':whole'],stored=artwork.edits[id+':whole'];
      const {body,group,bounds,mount}=stored.garmentArt;
      assert.deepEqual(edit.garmentArt,{body,group,bounds,mount});
      assert.equal(edit.texture,stored.texture);
    }
  }
  await page.setViewportSize({width:256,height:256});
  liveLook=artwork.samples[0].json;
  await page.goto(origin+'/overlay');
  await page.waitForFunction(()=>['ready','failed'].includes(document.title),undefined,{timeout:7000});
  assert.equal(await page.title(),'ready');
  const lifted=await page.evaluate(async()=>{
    window.playPet(1,'lift',0,1,236,90);
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    const svg=document.querySelector('.pet-at.dragging svg[data-puppet]');
    const layers=Object.fromEntries([...svg.querySelectorAll('[data-artwork]')].map(group=>
      [group.dataset.artwork,[...group.querySelectorAll(':scope > image')].map(image=>image.getAttribute('href'))]));
    const clothes=[...svg.querySelectorAll('[data-figure-part^="cloth-"]')].map(n=>n.dataset.figurePart);
    return {motion:svg.dataset.motion,layers,clothes};
  });
  assert.equal(lifted.motion,'lift');
  assert.deepEqual(lifted.clothes,artwork.ids.slice(0,2).map(id=>id+':whole'));
  for(const [slot,{items}] of Object.entries(artwork.slots)){
    assert.deepEqual(lifted.layers[slot],[items[0].png,items[2].png],'dragging '+slot);
  }
  for(const [index,body] of ['01','02','01'].entries()){
    liveLook=results.looks[index];
    const {overlayFrame}=JSON.parse(liveLook);
    assert.equal(Boolean(overlayFrame),index===2);
    assert.ok(!liveLook.includes('"name":') && liveLook.length<=2*1024*1024);
    await page.goto(origin+'/overlay');
    await page.waitForFunction(()=>['ready','failed'].includes(document.title),undefined,{timeout:7000});
    assert.equal(await page.title(),'ready');
    if(index===2){
      const top=await page.locator('[data-category="back1"] > path').first().evaluate(el=>el.getBoundingClientRect().top);
      assert.ok(top>48*256/overlayFrame.units,'clearance for jump');
      assert.ok(Math.abs(top-results.tallPoses.idle.top)<4,'live crown should match the PNG crop at '+top);
    }
    const motions=await page.evaluate(()=>{
      const svg=()=>document.querySelector('svg[data-puppet]');
      const poses=[svg().dataset.puppet,svg().dataset.motion];
      let cue=0;
      for(const [name,edge] of [['lift',0],['land',0],['idle',-1],['idle',1],['idle',2],
          ['doze',2],['hang',0],['study',0],['pat',0],['happy',0],['walk',0]]){
        window.playPet(++cue,name,edge,1,236,90);
        poses.push(svg().dataset.motion);
      }
      return poses;
    });
    assert.deepEqual(motions,[body,'idle','lift','land','peek','peek','hideChat','doze','hang','study','pat','touch','walkStride']);
    await page.waitForFunction(()=>document.title.startsWith('done:11:'),undefined,{timeout:5500});
    const stride=Number((await page.title()).split(':')[2]);
    assert.ok(stride>0 && stride<=48,'native stride must fit the window crop');
    console.log('Live Android overlay',body,'stride',stride);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
}finally{await browser.close();}
