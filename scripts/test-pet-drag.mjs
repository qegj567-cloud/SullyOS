import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

// Run the real stage, styles, player and Sully artwork in isolation. Navigation
// and the delayed save stand in for the shell and IndexedDB subscription.
const {outputFiles}=await build({
  bundle:true,write:false,outdir:'out',format:'esm',
  define:{'import.meta.env.BASE_URL':'"/"','import.meta.env.DEV':'false','process.env.NODE_ENV':'"production"'},
  stdin:{resolveDir:process.cwd(),loader:'tsx',contents:[
    "import React from 'react';import {createRoot} from 'react-dom/client';",
    "import Stage from './components/desktopPet/DesktopPetStage';",
    "import {emptyPets,togglePet} from './utils/desktopPet/state';",
    "import {loadPetRuntime} from './utils/desktopPet/runtime';",
    "const runtime=await loadPetRuntime(), root=createRoot(document.getElementById('pets'));",
    "window.os={characters:[{id:'a',name:'Sully',chibiStudio:{vectorPet:{project:runtime.createSullyProject()}}}],activeApp:'launcher',addToast:console.error};",
    "const state=emptyPets();togglePet(state,'a');state.scalePx=100;state.enabled=true;state.roamMode='stay';",
    "const edge=location.search.slice(1);state.pets.a.peek=edge==='left'||edge==='right';",
    "if(edge==='trio')for(const id of ['b','c']){os.characters.push({id,name:id,chibiStudio:{vectorPet:{project:runtime.createSullyProject()}}});togglePet(state,id);}",
    "Object.assign(state.pets.a,{x:edge==='right'?.88:.25,y:state.pets.a.peek?.45:1});",
    "const render=()=>root.render(<Stage state={structuredClone(state)}/>);",
    "window.save=async update=>{await new Promise(done=>setTimeout(done,edge==='trio'?280:90));update(state);render()};",
    "window.enterSettings=()=>{os.activeApp='settings';document.querySelector('nav').remove();document.querySelector('main').dataset.appEntered='settings';render()};",
    "render();",
  ].join('\n')},
  plugins:[{name:'stage-fixture',setup(build){
    build.onResolve({filter:/\/(OSContext|sullyIdentity|usePetLooks|usePetConcert|store|useLocalChatter|actions|commentary|useLocalBackHandler|PetSailing|PetCardMenu|PetEnsemble|view|blobRef)$/},()=>({path:'fixture',namespace:'stub'}));
    build.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:[
      'const noop=()=>null;export default noop;',
      'export const useOS=()=>window.os,changePets=f=>window.save(f),usePetLooks=characters=>({characters}),usePetConcert=()=>({}),BUILTIN_SULLY_ID="sully";',
      'export const usePetSettlement=noop,useLocalChatter=noop,useLocalBackHandler=noop,PaperSkiff=noop,PetEnsemble=noop,useBlobRefUrl=noop;',
      'export const petChat=noop,openPetChat=noop,petEvent=noop,visitCare=noop,savePetCard=noop,appLabel=noop,blocked=noop,comment=noop,capturePetView=noop,recordPetPerformance=noop;',
    ].join('\n')}));
  }}],
});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const origin='https://pet.example.invalid',root=resolve('public');
const html='<meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0}nav{position:absolute;bottom:22px;width:100%;height:82px;background:#aaa}</style>'+
  '<div class="sully-phone-shell"><main data-app-entered="launcher"><nav><div data-launcher-kind="dock"></div></nav></main><div id="pets"></div></div>'+
  '<link rel="stylesheet" href="/stage.css"><script type="module" src="/stage.js"></script>';
try{
  const page=await browser.newPage({viewport:{width:400,height:820},hasTouch:true});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
    if(url.origin!==origin||!path.startsWith(root+sep))return route.abort();
    if(url.pathname==='/lineup')return route.fulfill({body:'<main class="pet-scroll"></main>',contentType:'text/html'});
    if(process.env.PET_PLAYER_BASELINE && url.pathname.endsWith('/motions/player.js')){
      return route.fulfill({path:resolve(process.env.PET_PLAYER_BASELINE)});
    }
    if(url.pathname==='/app')return route.fulfill({body:html,contentType:'text/html'});
    const file=outputFiles.find(f=>url.pathname==='/stage'+f.path.slice(f.path.lastIndexOf('.')));
    if(file)return route.fulfill({body:file.text,contentType:file.path.endsWith('.js')?'text/javascript':'text/css'});
    return route.fulfill({path}).catch(()=>route.abort());
  });
  await page.goto(origin+'/lineup');
  const idleWrites=await page.evaluate(async()=>{
    const runtime=await import('/like520/vector-studio/petRuntime.js');
    const actors=Array.from({length:3},(_,i)=>{
      const actor=document.createElement('div'),host=document.createElement('div');
      actor.className='pet-tide-actor';actor.dataset.index=String(i);
      actor.style.cssText='width:200px;height:200px';actor.append(host);
      document.querySelector('main').append(actor);return host;
    });
    const players=await Promise.all(actors.map(host=>runtime.mountVectorPet(host,runtime.createSullyProject())));
    for(const player of players)player.play('idle');
    let writes=0;
    const observer=new MutationObserver(records=>{writes+=records.length;});
    for(const host of actors){
      const svg=host.querySelector('svg[data-puppet]');
      observer.observe(svg,{attributes:true,childList:true,subtree:true});
    }
    await new Promise(done=>setTimeout(done,1000));
    observer.disconnect();players.forEach(player=>player.dispose());
    return writes;
  });
  console.log('three idle actors, first second',{idleWrites});
  if(!process.env.PET_BASELINE)assert.equal(idleWrites,0);
  await page.goto(origin+'/app?trio');
  await page.waitForFunction(()=>document.querySelectorAll('.pet-at svg[data-puppet]').length===3);
  const trio=await page.evaluate(async()=>{
    const actor=document.querySelector('.pet-at'),button=actor.querySelector('.pet-actor');
    const tick=()=>new Promise(done=>requestAnimationFrame(done));
    button.setPointerCapture=()=>{};
    function send(type,x,y){
      button.dispatchEvent(new PointerEvent(type,{pointerId:5,bubbles:true,isPrimary:true,button:0,clientX:x,clientY:y}));
    }
    const grab=()=>{
      const box=button.getBoundingClientRect();
      send('pointerdown',box.left+box.width/2,box.top+box.height/2);
    };
    const pose=()=>[actor.dataset.ledge||'-',actor.querySelector('svg[data-puppet]')?.dataset.motion].join('/');
    grab();send('pointermove',140,540);
    await tick();await tick();
    const gaps=[],stalls=[];
    let last=await tick();
    for(let i=0;i<320;i++){
      const start=performance.now();
      send('pointermove',200+105*Math.sin(i/31),340+135*Math.cos(i/31));
      const eventMs=performance.now()-start;
      const now=await tick();
      if(now-last>20)stalls.push([i,Math.round(now-last),+eventMs.toFixed(2)]);
      gaps.push(now-last);last=now;
    }
    send('pointermove',2,380);await tick();
    send('pointerup',2,380);await tick();await tick();
    const side=pose();
    const hiddenBeforeSave=document.querySelectorAll('.pet-at.peek').length;
    await new Promise(done=>setTimeout(done,340));
    const sideSaved=pose();
    const hiddenAfterSave=document.querySelectorAll('.pet-at.peek').length;
    grab();send('pointermove',175,720);await tick();await tick();
    send('pointerup',175,720);await tick();await tick();
    const bottom=pose();
    await new Promise(done=>setTimeout(done,340));
    const bottomSaved=pose();
    gaps.sort((a,b)=>a-b);
    return {side,sideSaved,hiddenBeforeSave,hiddenAfterSave,bottom,bottomSaved,p95Ms:+gaps[Math.floor(gaps.length*.95)].toFixed(1),maxMs:+gaps.at(-1).toFixed(1),stalls:stalls.slice(0,5)};
  });
  console.log('drag one of three, delayed save',trio);
  if(!process.env.PET_BASELINE){
    assert.equal(trio.side,'-/peek');
    assert.equal(trio.sideSaved,trio.side);
    assert.equal(trio.hiddenBeforeSave,1);
    assert.equal(trio.hiddenAfterSave,1);
    assert.equal(trio.bottom,'bottom/hideChat');
    assert.equal(trio.bottomSaved,trio.bottom);
  }
  for(const edge of ['bottom','left','right']){
    await page.goto(origin+'/app?'+edge);
    const button=page.locator('.pet-actor');
    await button.locator('svg[data-puppet]').waitFor();
    await button.tap();
    await page.waitForSelector('.pet-at[data-peeking]');
    await page.waitForTimeout(470);
    const result=await page.evaluate(async edge=>{
      const actor=document.querySelector('.pet-at'),button=actor.querySelector('.pet-actor');
      const head=()=>new DOMPoint(236,155).matrixTransform(actor.querySelector('[data-figure-part="01:head"]').getScreenCTM());
      const box=button.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+box.height/2;
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      // In-page dispatch puts the position samples on known animation frames.
      button.setPointerCapture=()=>{};
      const dx=edge==='bottom'?0:edge==='left'?10:-10,dy=edge==='bottom'?-10:0;
      function send(type,k){
        button.dispatchEvent(new PointerEvent(type,{pointerId:3,bubbles:true,isPrimary:true,button:0,pointerType:'touch',clientX:x+dx*k,clientY:y+dy*k}));
      }
      send('pointerdown',0);await frame();
      const before=head();
      send('pointermove',1);await frame();
      const first=head();
      const jump=Math.hypot(first.x-before.x-dx,first.y-before.y-dy);
      const svg=actor.querySelector('svg[data-puppet]');
      let writes=0;
      const observer=new MutationObserver(records=>{writes+=records.length;});
      observer.observe(svg,{attributes:true,childList:true,subtree:true});
      for(let k=2;k<=18;k++){send('pointermove',k);await frame();}
      const start=await frame(),times=[];
      for(let k=0;k<60;k++){send('pointermove',18+3*Math.sin(k/6));times.push(await frame());}
      observer.disconnect();
      const end=actor.getBoundingClientRect(),lastHead=head();
      send('pointerup',18+3*Math.sin(59/6));await frame();
      const drop=actor.getBoundingClientRect();
      const landed=head();
      return {jump:Math.round(jump),writes,ms:Math.round(times.at(-1)-start),dropJump:Math.round(Math.hypot(end.x-drop.x,end.y-drop.y)),
        headDrop:Math.round(Math.hypot(landed.x-lastHead.x,landed.y-lastHead.y))};
    },edge);
    console.log(edge,result);
    await page.waitForTimeout(180);
    assert.equal(await page.locator('.pet-at.peek,[data-ledge=bottom]').count(),0);
    if(!process.env.PET_BASELINE){
      assert.ok(result.jump<16,edge+' preserves the head position');
      assert.ok(result.dropJump<2,edge+' waits for the saved position');
      assert.ok(result.headDrop<10,edge+' does not teleport upward when released');
      assert.equal(result.writes,0,'no SVG rewrites while moving');
    }
  }
  if(!process.env.PET_BASELINE){
    // A WebView can deliver a whole swipe between paints, without a move
    // event at all. Check that the first landing frame still follows the head.
    await page.goto(origin+'/app?bottom');
    await page.waitForSelector('[data-on-surface] svg[data-puppet]');
    const flick=await page.evaluate(async()=>{
      const button=document.querySelector('.pet-actor'),box=button.getBoundingClientRect();
      button.setPointerCapture=()=>{};
      const head=()=>new DOMPoint(236,155).matrixTransform(button.querySelector('[data-figure-part="01:head"]').getScreenCTM());
      const before=head();
      for(const type of ['pointerdown','pointerup']){
        button.dispatchEvent(new PointerEvent(type,{pointerId:6,bubbles:true,isPrimary:true,button:0,
          clientX:box.left+box.width/2,clientY:box.top+box.height/2-(type==='pointerup'?18:0)}));
      }
      await new Promise(done=>requestAnimationFrame(done));
      const after=head();
      return {jump:Math.round(Math.hypot(after.x-before.x,after.y-before.y+18)),motion:button.querySelector('[data-puppet]').dataset.motion};
    });
    console.log('single-frame flick',flick);
    assert.equal(flick.motion,'land');
    assert.ok(flick.jump<16);
    // A real pointer capture must also survive replacing the flat SVG.
    const session=await page.context().newCDPSession(page);
    const touch=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
    for(const edge of ['bottom','right']){
      await page.goto(origin+'/app?'+edge);
      const button=page.locator('.pet-actor');
      await button.locator('svg[data-puppet]').waitFor();
      await button.tap();
      await page.waitForSelector('.pet-at[data-peeking]');
      await page.waitForTimeout(150);
      const box=await button.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
      await touch('touchStart',[{x,y}]);
      await touch('touchMove',[{x:x-(edge==='right'?90:0),y:y-(edge==='bottom'?95:0)}]);
      await page.waitForSelector('.dragging svg[data-motion=lift]');
      await touch('touchEnd',[]);
      await page.waitForTimeout(240);
      assert.equal(await page.locator('.pet-at.peek,.dragging,[data-ledge=bottom]').count(),0);
      assert.equal(await page.locator('.pet-actor svg[data-puppet]').count(),1);
    }
    await page.goto(origin+'/app?bottom');
    await page.waitForSelector('[data-on-surface] svg[data-puppet]');
    await page.evaluate(()=>window.enterSettings());
    await page.waitForSelector('.pet-at:not([data-ledge]) [data-rig]',{state:'attached'});
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.pet-at[data-ledge=bottom]').count(),0);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
