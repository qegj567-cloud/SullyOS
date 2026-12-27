// Use the browser's real SVG geometry and Web Animations, with local assets only.
import assert from 'node:assert/strict';
import {resolve, sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const root=resolve('public'),origin='https://pet.example.invalid';
async function fixture(blockPlayer=false){
  const page=await browser.newPage();
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
    if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
    if(url.pathname==='/test')return route.fulfill({contentType:'text/html',body:
      '<main class="pet-scroll"><div class="pet-tide-actor" style="width:200px;height:200px"></div></main>'});
    if(blockPlayer && url.pathname.endsWith('/motions/player.js'))return route.abort();
    return route.fulfill({path}).catch(()=>route.abort());
  });
  await page.goto(origin+'/test');
  return page;
}
try{
  const page=await fixture();
  const results=await page.evaluate(async()=>{
    const runtime=await import('/like520/vector-studio/petRuntime.js');
    const {newProject}=await import('/like520/vector-studio/geometry.js');
    const host=document.querySelector('.pet-tide-actor');
    let reads;
    for(const method of ['getBBox','getScreenCTM','getBoundingClientRect']){
      const original=SVGGraphicsElement.prototype[method];
      SVGGraphicsElement.prototype[method]=function(...args){
        if(host.contains(this) && !this.closest('[data-puppet]'))reads[method]++;
        return original.apply(this,args);
      };
    }
    const results=[];
    for(const body of ['01','02','original']){
      const raw=body==='01'?runtime.createSullyProject():newProject();
      if(body==='02'){
        raw.version=17;
        raw.figure.body='02';
        raw.figure.edits['02:head']={color:'#be8870'};
        const png='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0h8v8z"/></svg>');
        raw.artwork={fronthair:{selected:0,items:[{name:'saved',png,bounds:[0,0,8,8],mount:[1,0,0,1,0,0]}]}};
      }
      reads={getBBox:0,getScreenCTM:0,getBoundingClientRect:0};
      const player=await runtime.mountVectorPet(host,raw);
      player.setTalking(true);
      player.setExpression(body==='original'?'normal':'happy');
      const beforePlay={...reads};
      player.play('idle');
      const rig=host.firstElementChild;
      const initial={body,reads:beforePlay,afterIdle:{...reads},puppet:rig.dataset.puppet,spoken:rig.classList.contains('pet-speaking')};
      const tone=()=>host.querySelector('[data-figure-part="'+body+':head"] path')?.getAttribute('fill');
      const art=()=>!!host.querySelector('[data-artwork="fronthair"]');
      const savedArt=art();
      const standing=tone();
      player.play('cheer');
      player.setExpression('happy');
      const legacy=host.firstElementChild;
      const fallback={ears:legacy.querySelectorAll('[data-pet-ear]').length,
        speaking:legacy.classList.contains('pet-speaking'),blush:!!legacy.querySelector('[data-wear-blush]'),
        isolated:[...legacy.querySelectorAll('[id]')].every(el=>el.id.startsWith('deskpet-'))};
      const sameSkin=standing===tone(),sameArtwork=savedArt===art();
      player.setTalking(false);
      player.play('idle');
      const restored=host.firstElementChild===rig && !rig.classList.contains('pet-speaking');
      player.dispose();
      results.push({...initial,fallback,standing,sameSkin,savedArt,sameArtwork,restored,empty:!host.childElementCount});
    }
    return results;
  });
  console.log('mount before first play',results);
  for(const result of results){
    const split=result.body!=='original';
    if(split){
      assert.deepEqual(result.reads,{getBBox:0,getScreenCTM:0,getBoundingClientRect:0});
      assert.deepEqual(result.afterIdle,result.reads);
    }else assert.ok(result.reads.getBBox>0);
    assert.equal(result.puppet,split?result.body:undefined);
    assert.ok(result.spoken && result.restored && result.empty && result.sameSkin);
    if(result.body==='01')assert.equal(result.standing,'#ffe8dc');
    if(result.body==='02'){
      assert.equal(result.standing,'#be8870');
      assert.ok(result.savedArt && result.sameArtwork);
    }
    assert.deepEqual(result.fallback,{ears:2,speaking:true,blush:true,isolated:true});
  }
  // The SVG presentation attribute can be painted even when CSS reports no
  // transform. Measure the screen geometry, not the same CSS value as the player.
  const motionParts=await page.evaluate(async()=>{
    const {mountVectorPet}=await import('/like520/vector-studio/petRuntime.js');
    const {newProject}=await import('/like520/vector-studio/geometry.js');
    const host=document.querySelector('.pet-tide-actor'),results=[];
    const native=Element.prototype.animate,computed=window.getComputedStyle;
    const moving=node=>node.parentNode.hasAttribute('data-wear-motion')?node.parentNode:node;
    const read=node=>moving(node).parentNode.getScreenCTM().inverse().multiply(node.getScreenCTM());
    const area=m=>m.a*m.d-m.b*m.c;
    const distance=(a,b)=>Math.max(...['a','b','c','d','e','f'].map(key=>Math.abs(a[key]-b[key])));
    try{
      for(const mode of ['native','replace','missing-css']){
        const replace=mode!=='native';
        window.getComputedStyle=(node,...args)=>mode==='missing-css' && node.hasAttribute('data-figure-part')
          ? {transform:'none'} : computed(node,...args);
        host.parentNode.classList.toggle('pet-stage',mode==='missing-css');
        host.classList.toggle('pet-at',mode==='missing-css');
        Element.prototype.animate=function(keys,options){
          const animation=native.call(this,keys,replace?{...options,composite:'replace'}:options);
          animation.pause();animation.currentTime=0;
          return animation;
        };
        for(const body of ['01','02','original']){
          const raw=newProject();
          raw.figure.body=body;
          raw.figure.clothes={headwear:['cloth-30','cloth-122'],bag:'cloth-73',back:'cloth-81'};
          const hat='cloth-30:whole';
          raw.figure.edits[hat]={x:37,y:-18,angle:19,width:122,height:82,flipX:true};
          const extras=['cloth-73:whole','cloth-81:whole','cloth-122:whole'];
          extras.forEach((id,i)=>{raw.figure.edits[id]={x:22+i*8,y:-25+i*5,angle:13+i,width:75+i*7,height:128-i*3};});
          raw.figure.trims=[{id:'trim-1',kind:'button',host:hat,points:[[232,78]]}];
          const before=JSON.stringify(raw);
          const player=await mountVectorPet(host,raw);
          try{
            player.play('idle');
            const remounts=new MutationObserver(()=>{});
            remounts.observe(host,{childList:true});
            let prior;
            for(const action of ['dizzy','pout','pout','sigh']){
              player.play(action);
              if(remounts.takeRecords().length && prior)throw Error('Interrupted reaction remounted the pet');
              const part=id=>host.querySelector('[data-figure-part="'+id+'"]');
              const nodes=[part(hat),host.querySelector('[data-trim-host="'+hat+'"]'),...extras.map(part)];
              const starts=nodes.map(read);
              const trimOffset=()=>nodes[0].getScreenCTM().inverse().multiply(nodes[1].getScreenCTM());
              const mounted=trimOffset();
              for(const [i,node] of nodes.entries()){
                if(node.getAnimations().length)throw Error('Motion overrides the authored transform of '+node.dataset.figurePart);
                const base=node.transform.baseVal.getItem(0).matrix;
                const anim=moving(node).getAnimations()[0],duration=anim.effect.getTiming().duration;
                const at=t=>{anim.currentTime=t*duration;return read(node);};
                const first=distance(starts[i],prior?.[i]??base);
                const mid=at(.22),drift=Math.abs(area(mid)/area(base)-1);
                const end=distance(at(.99999),base);
                results.push({body,action,mode,part:node.dataset.figurePart,first,drift,end,motion:distance(mid,base)});
                at(.52);
              }
              if(distance(mounted,trimOffset())>.01)throw Error(body+' '+action+': trim slipped off hat');
              prior=nodes.map(read);
            }
            remounts.disconnect();
            const scene=host.querySelector('[data-preview-character]');
            const node=scene.querySelector('[data-figure-part="'+hat+'"]'),layer=moving(node);
            player.play('idle');
            if(scene.querySelector('[data-wear-motion]'))throw Error('Motion layer left behind on '+body);
            player.play('pout');
            if(moving(node)!==layer || distance(read(node),node.transform.baseVal.getItem(0).matrix)>.01){
              throw Error('Failed to reuse the original outfit on '+body);
            }
            if(before!==JSON.stringify(raw))throw Error('Motion mutated the saved outfit');
          }finally{player.dispose();}
        }
      }
      return results;
    }finally{
      Element.prototype.animate=native;window.getComputedStyle=computed;
      host.parentNode.classList.remove('pet-stage');host.classList.remove('pet-at');
    }
  });
  for(const row of motionParts){
    assert.ok(row.first<.01 && row.drift<.001 && row.end<.01 && row.motion>.01,JSON.stringify(row));
  }
  console.log('Outfit motion checks passed:',motionParts.length);
  // Mouth swaps in both rigs must retain the same face-space offset and ink.
  const mouths=await page.evaluate(async()=>{
    const {mountVectorPet}=await import('/like520/vector-studio/petRuntime.js');
    const {newProject}=await import('/like520/vector-studio/geometry.js');
    const host=document.querySelector('.pet-tide-actor'),frames=[];
    for(const body of ['01','02']){
      const raw=newProject();
      raw.figure.body=body;
      raw.mouthStyle='mouth_15';
      const mouth=()=>host.querySelector('[data-mouth-style]');
      const fit=()=>mouth().parentNode.transform.baseVal.consolidate().matrix;
      const base=await mountVectorPet(host,raw);
      base.play('idle');
      const expected=new DOMPoint(237-7,308+13).matrixTransform(fit());
      base.dispose();
      const player=await mountVectorPet(host,{...raw,mouth:{x:-7,y:13,color:'#964478'}});
      for(const action of ['idle','think','hideChat','idle']){
        player.play(action);
        const at=new DOMPoint(237,308).matrixTransform(fit());
        frames.push({body,action,error:Math.hypot(at.x-expected.x,at.y-expected.y),
          motion:!!mouth().dataset.motionMouth,colors:[...mouth().querySelectorAll('path')].map(p=>p.getAttribute('fill'))});
      }
      player.dispose();
    }
    return frames;
  });
  for(const frame of mouths){
    assert.ok(frame.error<.001,JSON.stringify(frame));
    assert.equal(frame.motion,frame.action!=='idle');
    assert.deepEqual(frame.colors,frame.motion?['#964478']:['#964478','#ffffff']);
  }
  // A :has() selector in chat can invalidate the page for each moved branch.
  // Exercise a full lift, then go straight to the planted final pose.
  const landingLayers=await page.evaluate(async()=>{
    const {mountVectorPet,createSullyProject}=await import('/like520/vector-studio/petRuntime.js');
    const results=[];
    for(const body of ['01','02']){
      const raw=createSullyProject();
      raw.figure.body=body;
      const host=document.createElement('div');
      host.className='pet-at dragging';
      document.body.append(host);
      const player=await mountVectorPet(host,raw);
      const observer=new MutationObserver(()=>{});
      try{
        player.play('lift');
        const world=host.querySelector('[data-world]');
        const arm=world.querySelector('[data-rig="armL1"]');
        const lifted=world.querySelector('[data-sticker-grip]');
        const mouth=world.querySelector('[data-mouth-style]');
        const holding=!!lifted && arm.style.display==='none';
        observer.observe(world,{childList:true});
        host.classList.remove('dragging');
        player.play('release');
        player.play('idle');
        const restored=arm.parentNode===world && arm.style.display==='' && lifted?.style.display==='none';
        const changes=observer.takeRecords().length;
        player.play('lift');
        const active=world.querySelectorAll('[data-mouth-style]');
        results.push({holding,restored,changes,sameMouth:active.length===1 && active[0]===mouth});
      }finally{observer.disconnect();player.dispose();host.remove();}
    }
    return results;
  });
  for(const state of landingLayers){
    assert.deepEqual(state,{holding:true,restored:true,changes:0,sameMouth:true});
  }
  // Uploaded sleeves can share a single template. Both sides must reuse
  // that image, follow their own arm, and return intact after a grip.
  const sleeves=await page.evaluate(async()=>{
    const {mountVectorPet}=await import('/like520/vector-studio/petRuntime.js');
    const {newProject}=await import('/like520/vector-studio/geometry.js');
    const host=document.querySelector('.pet-tide-actor'),results=[];
    const canvas=document.createElement('canvas');
    canvas.width=160;canvas.height=100;
    const ctx=canvas.getContext('2d');
    ctx.fillRect(0,0,45,100);ctx.fillRect(115,0,45,100);
    const texture=canvas.toDataURL();
    const id='cloth-9'+'1'.repeat(39);
    for(const body of ['01','02']){
      for(const [x,width] of [[153,160],[153,45],[268,45]]){
        const raw=newProject();
        raw.figure.body=body;
        raw.figure.clothes={sleeve:id};
        raw.figure.edits[id+':whole']={texture,garmentArt:{
          group:'sleeve',body,bounds:[0,0,width,100],mount:[1,0,0,1,x,195]
        }};
        const player=await mountVectorPet(host,raw);
        try{
          player.play('idle');
          const world=host.querySelector('[data-world]');
          const arms=['L','R'].filter(side=>world.querySelector('[data-rig="arm'+side+'s"]'));
          const panels=arms.map(side=>world.querySelector('[data-rig="arm'+side+'s"]'));
          const refs=[...world.querySelectorAll('use[href^="#"]')];
          const resolved=refs.every(el=>host.querySelector(el.getAttribute('href')));
          const copies=[...host.querySelectorAll('image')].filter(el=>el.getAttribute('href')===texture).length;
          player.play('lift');
          const holding=panels.every(el=>el.style.display==='none');
          player.play('idle');
          const restored=panels.every(el=>el.parentNode===world && el.style.display==='');
          results.push({body,x,width,arms,holding,restored,resolved,copies});
        }finally{player.dispose();}
      }
    }
    return results;
  });
  for(const {body,x,width,...state} of sleeves){
    const arms=width===160?['L','R']:[x===153?'L':'R'];
    assert.deepEqual(state,{arms,holding:true,restored:true,resolved:true,copies:1},JSON.stringify({body,x,width,state}));
  }
  // A missing player and a failed first rig must both leave an interactive fallback.
  for(const blocked of [false,true]){
    const testPage=blocked?await fixture(true):page;
    const recovered=await testPage.evaluate(async blocked=>{
      const runtime=await import('/like520/vector-studio/petRuntime.js');
      const host=document.querySelector('.pet-tide-actor');
      const player=await runtime.mountVectorPet(host,runtime.createSullyProject());
      if(!blocked){
        host.append=()=>{delete host.append;throw Error('rig could not mount');};
      }
      player.play('idle');
      player.setTalking(true);
      player.setExpression('happy');
      const works=!!host.querySelector('.pet-speaking [data-pet-ear]') && !!host.querySelector('[data-wear-blush]');
      player.dispose();
      return works && !host.childElementCount;
    },blocked);
    assert.ok(recovered,blocked?'player import failed':'rig creation failed');
  }
}finally{await browser.close();}
