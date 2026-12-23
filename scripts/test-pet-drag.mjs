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
    "import {usePetChatView,notifyPetChatReply} from './utils/desktopPet/chatActivity';",
    "const runtime=await loadPetRuntime(), root=createRoot(document.getElementById('pets'));",
    "window.os={characters:[{id:'a',name:'Sully',chibiStudio:{vectorPet:{project:runtime.createSullyProject()}}}],activeApp:'launcher',addToast:console.error};",
    "const state=emptyPets();togglePet(state,'a');state.scalePx=100;state.enabled=true;state.roamMode='stay';",
    "const edge=location.search.slice(1);state.pets.a.peek=edge==='left'||edge==='right';",
    "if(edge==='trio')for(const id of ['b','c']){os.characters.push({id,name:id,chibiStudio:{vectorPet:{project:runtime.createSullyProject()}}});togglePet(state,id);}",
    "Object.assign(state.pets.a,{x:edge==='right'?.88:.25,y:state.pets.a.peek?.45:1});",
    "function Chat({waiting,id}){usePetChatView(os.activeApp==='chat'?os.activeCharacterId:undefined,waiting,id);return null}",
    "const render=(waiting=false,id)=>root.render(<><Chat waiting={waiting} id={id}/><Stage state={structuredClone(state)}/></>);",
    "window.think=dock=>{os.activeCharacterId='a';state.pets.a.y=dock?1:.42;render(true)};",
    "window.reply=id=>{document.querySelector('.sully-chat-message-ai').parentElement.id='chat-msg-'+id;notifyPetChatReply('a',id);render(false,id)};",
    "window.save=async update=>{await new Promise(done=>setTimeout(done,edge==='trio'?280:90));update(state);render()};",
    "window.enterSettings=()=>{os.activeApp='settings';document.querySelector('nav').remove();document.querySelector('main').dataset.appEntered='settings';render()};",
    "window.enterChat=app=>{os.activeApp=app;state.pets.a.y=.42;document.querySelector('main').dataset.appEntered=app;render()};",
    "render();",
  ].join('\n')},
  plugins:[{name:'stage-fixture',setup(build){
    build.onResolve({filter:/\/(OSContext|sullyIdentity|usePetLooks|usePetConcert|store|useLocalChatter|actions|commentary|useLocalBackHandler|PetSailing|PetCardMenu|PetEnsemble|view|blobRef)$/},()=>({path:'fixture',namespace:'stub'}));
    build.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:[
      'const noop=()=>null;export default function Menu({children}){return children||null;}',
      'export const useOS=()=>window.os,changePets=f=>window.save(f),usePetLooks=characters=>({characters}),usePetConcert=()=>({}),BUILTIN_SULLY_ID="sully";',
      'export const usePetSettlement=noop,useLocalChatter=noop,useLocalBackHandler=noop,PaperSkiff=noop,PetEnsemble=noop,useBlobRefUrl=noop;',
      'export const blobToDataUrl=noop,getBlobForRef=noop,isBlobRef=noop;',
      'export const recordLookSync=noop,recordScreenshotRestore=noop;',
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
  if(!process.env.PET_BASELINE){
    await page.goto(origin+'/app?bottom');
    await page.waitForSelector('[data-on-surface] svg[data-puppet]');
    await page.evaluate(()=>{
      const bar=document.querySelector('nav');
      bar.className='sully-chat-inputbar';
      bar.insertAdjacentHTML('beforebegin','<div class="sully-chat-messages" style="height:700px;padding-top:400px"><div id="chat-msg-42"><div class="sully-chat-message-ai"><div class="sully-chat-message-content" style="width:130px">最新回复</div></div></div></div>');
      window.enterChat('chat');
    });
    for(const dock of [false,true]){
      await page.evaluate(dock=>window.think(dock),dock);
      await page.waitForSelector('svg[data-puppet][data-motion=think]');
      assert.equal(await page.locator('.pet-at').getAttribute('data-ledge'),dock?'bottom':null);
      await page.evaluate(id=>window.reply(id),dock?43:42);
      await page.waitForSelector('svg[data-puppet][data-motion=point]');
      await page.waitForSelector('[data-on-surface] svg[data-puppet][data-motion=lieBubble]');
      await page.waitForSelector('svg[data-puppet][data-motion='+(dock?'hideChat':'idle')+']');
      await page.waitForSelector(dock?'.pet-at[data-ledge=bottom]':'.pet-at:not([data-ledge])');
    }
    console.log('chat reply poses and restored positions OK');
  }
  // A long conversation amplifies any document-wide style scans caused by
  // changing the puppet. Only the chat furniture is simulated here.
  for(const app of ['chat','group_chat']){
    if(app==='chat'&&!process.env.PET_BASELINE)await page.addInitScript(()=>{
      // WebView 134 rejects DOMPoint in this API. Newer Chromium accepts it,
      // which can mask the fallback to a non-articulated player on Android.
      const created=new WeakSet();
      const {createSVGPoint}=SVGSVGElement.prototype;
      const {isPointInFill}=SVGGeometryElement.prototype;
      SVGSVGElement.prototype.createSVGPoint=function(){
        const point=createSVGPoint.call(this);
        created.add(point);
        return point;
      };
      window.fillTests=0;
      SVGGeometryElement.prototype.isPointInFill=function(point){
        if(!created.has(point))throw new TypeError('expected an SVGPoint');
        window.fillTests++;
        return isPointInFill.call(this,point);
      };
    });
    await page.goto(origin+'/app?bottom');
    await page.waitForSelector('[data-on-surface] svg[data-puppet]');
    await page.evaluate(app=>{
      const input=document.querySelector('nav');
      input.className='sully-chat-inputbar';
      input.innerHTML='<textarea>草稿</textarea>';
      const list=document.createElement('div');
      list.className='sully-chat-messages';
      list.style.cssText='height:700px;overflow:auto';
      list.innerHTML=('<div class="flex items-center">'+
        '<span class="sully-chat-message-content px-2 text-sm">消息</span>'.repeat(9)+'</div>').repeat(150);
      input.before(list);
      window.enterChat(app);
    },app);
    await page.addScriptTag({url:origin+'/vendor/tailwind-3.4.17.js'});
    const button=page.locator('.pet-actor');
    await button.locator('svg[data-motion=idle]').waitFor();
    if(!process.env.PET_BASELINE)assert.ok(await page.evaluate(()=>window.fillTests>0));
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.flex')).display==='flex');
    await page.evaluate(()=>{
      const actor=document.querySelector('.pet-at');
      const query=document.querySelectorAll.bind(document);
      const counts=window.counts={scans:0,swaps:0,writes:0,boxes:0,headRemovals:0};
      document.querySelectorAll=selector=>{
        if(selector==='[class]')counts.scans++;
        return query(selector);
      };
      const bbox=SVGGraphicsElement.prototype.getBBox;
      SVGGraphicsElement.prototype.getBBox=function(){
        if(this.closest('[data-eye]'))counts.boxes++;
        return bbox.call(this);
      };
      new MutationObserver(records=>{
        counts.writes+=records.length;
        for(const r of records)for(const node of r.removedNodes){
          if(node.matches?.('svg[data-puppet]'))counts.swaps++;
          if(node.matches?.('[data-rig="headFront"]'))counts.headRemovals++;
        }
      }).observe(actor,{attributes:true,childList:true,subtree:true});
    });
    const read=()=>page.evaluate(()=>{
      const result={...window.counts};
      for(const key of Object.keys(window.counts))window.counts[key]=0;
      return result;
    });
    await button.tap();
    await page.waitForTimeout(1100);
    const tap=await read();
    await page.locator('textarea').focus();
    await page.waitForTimeout(120);
    assert.equal(await page.locator('.pet-at').getAttribute('data-ledge'),null);
    // The keyboard alone must never change the pose. Drop on the toolbar
    // while focused, then check the same rail after blur and focus.
    await button.evaluate(el=>{
      const b=el.getBoundingClientRect();
      const x=b.left+b.width/2;
      const capture=el.setPointerCapture;
      el.setPointerCapture=()=>{};
      const send=(type,y)=>el.dispatchEvent(new PointerEvent(type,{pointerId:21,button:0,isPrimary:true,
        bubbles:true,cancelable:true,pointerType:'touch',clientX:x,clientY:y}));
      send('pointerdown',b.top+b.height/2);
      send('pointermove',innerHeight-148);
      send('pointerup',innerHeight-56);
      el.setPointerCapture=capture;
    });
    await page.waitForSelector('.pet-at[data-ledge=bottom][data-on-surface] svg[data-puppet]');
    await page.locator('textarea').evaluate(el=>el.blur());
    await page.locator('textarea').focus();
    assert.equal(await page.locator('.pet-at').getAttribute('data-ledge'),'bottom');
    await page.waitForTimeout(3400);
    await read();
    await page.waitForTimeout(850);
    const typing=await read();
    // A changing draft, button and message animation shouldn't trigger layout
    // reads on the stage. A real composer resize still has to move the actor.
    const composer=await page.evaluate(async()=>{
      const input=document.querySelector('nav'),list=document.querySelector('.sully-chat-messages');
      const actor=document.querySelector('.pet-at'),travel=document.querySelector('.pet-travel');
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      const before=actor.getBoundingClientRect().top;
      let reads=0;
      const rect=travel.getBoundingClientRect;
      travel.getBoundingClientRect=function(){reads++;return rect.call(this);};
      for(let i=0;i<24;i++){
        const choice=document.createElement('span');
        choice.hidden=true;
        input.append(choice);
        list.lastElementChild.lastElementChild.textContent='新消息'+i;
        list.lastElementChild.dispatchEvent(new TransitionEvent('transitionend',{bubbles:true,propertyName:'opacity'}));
        await frame();
        choice.remove();
      }
      await frame();await frame();
      travel.getBoundingClientRect=rect;
      input.style.height='118px';
      await frame();await frame();
      const shifted=Math.round(before-actor.getBoundingClientRect().top);
      input.style.height='';
      await frame();await frame();
      return {reads,shifted};
    });
    await button.tap();
    await page.waitForTimeout(270);
    const focused=await page.evaluate(()=>document.activeElement===document.querySelector('textarea'));
    const ledge=await page.locator('.pet-at').getAttribute('data-ledge');
    await page.waitForTimeout(1100);
    const tapTyping=await read();
    const editing=await page.evaluate(async()=>{
      const actor=document.querySelector('.pet-at'),button=actor.querySelector('.pet-actor');
      const b=button.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      button.setPointerCapture=()=>{};
      let stamp=1;
      function send(type,d){
        const event=new PointerEvent(type,{pointerId:8,button:0,isPrimary:true,bubbles:true,cancelable:true,
          pointerType:'touch',clientX:x+d*.2,clientY:y-d});
        // A synchronous synthetic burst can otherwise share a single timestamp.
        Object.defineProperty(event,'timeStamp',{value:stamp++});
        button.dispatchEvent(event);
      }
      send('pointerdown',0);send('pointermove',6);
      const first=!!button.style.translate||actor.classList.contains('dragging');
      await frame();await frame();
      const lifted=actor.classList.contains('dragging');
      send('pointermove',120);
      await new Promise(done=>setTimeout(done,175));
      const before=actor.getBoundingClientRect();
      let reads=0,svgRebuilds=0;
      const getBox=Element.prototype.getBoundingClientRect;
      Element.prototype.getBoundingClientRect=function(){reads++;return getBox.call(this);};
      const observer=new MutationObserver(records=>{svgRebuilds+=records.length;});
      observer.observe(actor.querySelector('svg[data-puppet]'),{childList:true,subtree:true});
      const times=[];
      const raw='onpointerrawupdate' in window;
      let transforms=0;
      const styles=new MutationObserver(records=>{transforms+=records.length;});
      styles.observe(actor,{attributes:true,attributeFilter:['style']});
      for(let i=1;i<=32;i++){
        if(raw)for(let j=3;j>=0;j--)send('pointerrawupdate',120+2*i-j*.5);
        else send('pointermove',120+2*i);
        times.push(await frame());
      }
      styles.disconnect();
      observer.disconnect();
      Element.prototype.getBoundingClientRect=getBox;
      const travel=Math.round(before.top-actor.getBoundingClientRect().top);
      send('pointerup',184);
      await frame();await frame();
      return {first,lifted,travel,reads,svgRebuilds,raw,transforms,ms:Math.round(times.at(-1)-times[0]),
        keptFocus:document.activeElement===document.querySelector('textarea'),after:actor.dataset.ledge};
    });
    console.log(app,{tap,typing,composer,tapTyping,focused,ledge,editing});
    if(!process.env.PET_BASELINE){
      assert.deepEqual(composer,{reads:0,shifted:36});
      assert.ok(editing.transforms<=32);
      assert.equal(tap.scans,0);
      assert.equal(tap.headRemovals,0);
      assert.ok(tap.boxes<=2);
      assert.equal(typing.writes,0);
      assert.equal(tapTyping.swaps,0);
      assert.ok(tapTyping.writes>0,'the pet responds while typing');
      assert.equal(focused,true);
      assert.equal(ledge,'bottom');
      assert.ok(editing.first && editing.lifted && editing.keptFocus);
      assert.equal(editing.after,undefined);
      assert.equal(editing.travel,64);
      assert.equal(editing.reads,0);
      assert.equal(editing.svgRebuilds,0);
    }
    await page.locator('textarea').evaluate(el=>el.blur());
    await page.locator('textarea').focus();
    assert.equal(await page.locator('textarea').inputValue(),'草稿');
    assert.equal(await page.locator('.pet-at').getAttribute('data-ledge'),null);
    await page.locator('textarea').evaluate(el=>el.blur());
    await page.waitForSelector('.pet-at:not([data-ledge]) svg[data-puppet] [data-rig]',{state:'attached'});
    await button.evaluate(el=>el.click());
    await page.getByText('逗 TA 玩',{exact:true}).evaluate(el=>el.click());
    await page.getByText('趴在消息气泡上看你',{exact:true}).evaluate(el=>el.click());
    await page.waitForSelector('.pet-at[data-ledge=lieBubble][data-on-surface]');
    await page.waitForTimeout(220); // let the keyboard and pull-out transitions finish
    const bubble=await page.evaluate(async()=>{
      const list=document.querySelector('.sully-chat-messages');
      const actor=document.querySelector('.pet-at');
      const frame=()=>new Promise(done=>requestAnimationFrame(done));
      const scroll=async()=>{
        list.innerHTML='<div class="sully-chat-message-content" style="height:40px">旧消息</div>'.repeat(150);
        list.scrollTop=0;
        await frame();await frame();await frame();
        const before=actor.getBoundingClientRect().top;
        let reads=0;
        for(const node of list.children){
          const rect=node.getBoundingClientRect;
          node.getBoundingClientRect=function(){reads++;return rect.call(this);};
        }
        let error=0;
        for(let i=1;i<=24;i++){
          list.scrollTop=i*13;
          list.dispatchEvent(new Event('scroll'));
          await frame();
          const target=Math.ceil((list.scrollTop+list.clientHeight)/40)*40-40-list.scrollTop;
          error=Math.max(error,Math.abs(actor.getBoundingClientRect().top-before-(target-680)));
        }
        const scrollingReads=reads;
        list.scrollTop=4017;
        list.dispatchEvent(new Event('scroll'));
        await frame();
        const jump=Math.round(actor.getBoundingClientRect().top-before);
        list.innerHTML='<div class="sully-chat-message-content" style="height:53px">替换</div>'.repeat(48);
        list.scrollTop=0;
        await frame();await frame();
        return {reads:scrollingReads,error:Math.round(error),jump,replaced:Math.round(actor.getBoundingClientRect().top-before)};
      };
      const nearby=await scroll();
      const observer=window.IntersectionObserver;
      window.IntersectionObserver=undefined;
      try{return {nearby,full:await scroll()};}
      finally{window.IntersectionObserver=observer;}
    });
    console.log(app,'message ledge',bubble);
    if(!process.env.PET_BASELINE){
      for(const sample of [bubble.nearby,bubble.full]){
        assert.equal(sample.error,0);
        assert.equal(sample.jump,-17);
        assert.equal(sample.replaced,13*53-680);
      }
      assert.ok(bubble.nearby.reads<=24*12);
      assert.ok(bubble.full.reads>=24*120);
    }
  }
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
    const firstMove=!!button.style.translate || actor.classList.contains('dragging');
    await tick();await tick();
    const handedOff=!button.style.translate && actor.classList.contains('dragging');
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
    return {firstMove,handedOff,side,sideSaved,hiddenBeforeSave,hiddenAfterSave,bottom,bottomSaved,p95Ms:+gaps[Math.floor(gaps.length*.95)].toFixed(1),maxMs:+gaps.at(-1).toFixed(1),stalls:stalls.slice(0,5)};
  });
  console.log('drag one of three, delayed save',trio);
  if(!process.env.PET_BASELINE){
    assert.ok(trio.firstMove && trio.handedOff,'the first move follows the pointer through the lift commit');
    assert.equal(trio.side,'-/peek');
    assert.equal(trio.sideSaved,trio.side);
    assert.equal(trio.hiddenBeforeSave,1);
    assert.equal(trio.hiddenAfterSave,1);
    assert.equal(trio.bottom,'bottom/hideChat');
    assert.equal(trio.bottomSaved,trio.bottom);
  }
  // Repeated horizontal reversals play the legacy dizzy effect on release.
  // Test that separately from a landing on the articulated drawing.
  for(const gesture of ['bottom','left','right','shake']){
    const edge=gesture==='shake'?'left':gesture;
    await page.goto(origin+'/app?'+edge);
    const button=page.locator('.pet-actor');
    await button.locator('svg[data-puppet]').waitFor();
    await button.tap();
    await page.waitForSelector('.pet-at[data-peeking]');
    await page.waitForTimeout(470);
    const result=await page.evaluate(async ({edge,shake})=>{
      const actor=document.querySelector('.pet-at'),button=actor.querySelector('.pet-actor');
      const active=()=>actor.querySelector('svg[data-puppet]') || actor.querySelector('.pet-vector svg');
      const head=()=>new DOMPoint(236,155).matrixTransform(active().querySelector('[data-figure-part="01:head"]').getScreenCTM());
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
      const arm=svg.querySelector('[data-rig="armL1"]'),angles=new Set();
      let rebuilds=0;
      const observer=new MutationObserver(records=>{rebuilds+=records.length;});
      observer.observe(svg,{childList:true,subtree:true});
      for(let k=2;k<=18;k++){send('pointermove',k);await frame();}
      const start=await frame(),times=[];
      const path=k=>18+(shake||edge==='bottom'?3:.45)*Math.sin(k/6);
      for(let k=0;k<60;k++){
        send('pointermove',path(k));
        times.push(await frame());
        // The tucked hands replace the sleeve bones while the pet is held.
        angles.add((svg.querySelector('[data-sticker-grip] > g') || arm).getAttribute('transform'));
      }
      observer.disconnect();
      const boneAnimations=svg.getAnimations({subtree:true}).length;
      const end=actor.getBoundingClientRect(),lastHead=head();
      send('pointerup',path(59));await frame();
      const drop=actor.getBoundingClientRect();
      const landed=head();
      return {motion:active().dataset.motion || 'legacy',armFrames:angles.size,boneAnimations,jump:Math.round(jump),rebuilds,ms:Math.round(times.at(-1)-start),dropJump:Math.round(Math.hypot(end.x-drop.x,end.y-drop.y)),
        headDrop:Math.round(Math.hypot(landed.x-lastHead.x,landed.y-lastHead.y))};
    },{edge,shake:gesture==='shake'});
    console.log(gesture,result);
    await page.waitForTimeout(180);
    assert.equal(await page.locator('.pet-at.peek,[data-ledge=bottom]').count(),0);
    if(!process.env.PET_BASELINE){
      assert.equal(result.motion,gesture==='shake'?'legacy':'land');
      assert.ok(result.jump<16,edge+' preserves the head position');
      assert.ok(result.dropJump<2,edge+' waits for the saved position');
      assert.ok(result.headDrop<10,edge+' does not teleport upward when released');
      assert.equal(result.rebuilds,0,'dragging reuses the mounted SVG parts');
      assert.equal(result.boneAnimations,0,'only the HTML host should get a compositor animation');
      assert.ok(result.armFrames>10,'limbs stay animated during drag');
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
      const head=()=>new DOMPoint(236,155).matrixTransform(button.querySelector('svg[data-puppet] [data-figure-part="01:head"]').getScreenCTM());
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
    await page.waitForSelector('.pet-at:not([data-ledge]) svg[data-puppet] [data-rig]',{state:'attached'});
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.pet-at[data-ledge=bottom]').count(),0);
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
