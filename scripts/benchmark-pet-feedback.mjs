// Local-only playback. --compare uses the two player modules from HEAD as a
// baseline with the same outfit and assets. --slow adds Chromium CPU throttling.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const root=resolve('public'),origin='https://pet.example.invalid';
const baseline=new Map();
if(process.argv.includes('--compare'))for(const file of ['wearFeedback.js','motions/player.js']){
  const path='/like520/vector-studio/'+file;
  baseline.set(path,execFileSync('git',['show','HEAD:public'+path]));
}
const rate=process.argv.includes('--slow')?4:1;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
async function sample(before){
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,hasTouch:true});
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      if(url.pathname==='/test')return route.fulfill({contentType:'text/html',body:
        '<main class="pet-stage"><div class="pet-at" style="position:relative;width:144px;height:144px"></div></main>'});
      if(before && baseline.has(url.pathname))return route.fulfill({contentType:'text/javascript',body:baseline.get(url.pathname)});
      return route.fulfill({path}).catch(()=>route.abort());
    });
    await page.goto(origin+'/test');
    if(rate>1){
      const cdp=await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate',{rate});
    }
    return await page.evaluate(async()=>{
      const {mountVectorPet,createSullyProject}=await import('/like520/vector-studio/petRuntime.js');
      const host=document.querySelector('.pet-at'),raw=createSullyProject();
      raw.figure.body='01';
      Object.assign(raw.figure.clothes,{headwear:['cloth-30','cloth-122'],bag:'cloth-73',back:'cloth-81'});
      for(const id of ['cloth-30','cloth-122','cloth-73','cloth-81']){
        raw.figure.edits[id+':whole']={x:22,y:-25,angle:13,width:75,height:128};
      }
      raw.figure.trims=[{id:'trim-1',kind:'button',host:'cloth-30:whole',points:[[232,78]]}];
      const player=await mountVectorPet(host,raw);
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const result={};
      player.play('idle');
      for(let i=0;i<12;i++)await frame();
      const start=performance.now();
      player.play('dizzy');
      result.cold=performance.now()-start;
      const scene=host.querySelector('[data-preview-character]');
      if(!scene?.querySelector('[data-figure-part="cloth-81:whole"]'))throw Error('Outfit not mounted');
      for(let i=0;i<12;i++)await frame();
      for(const name of ['burst','restart']){
        const frames=[],work=[];
        let last=await frame();
        for(let i=0;i<120;i++){
          if(i%6===0){
            const t=performance.now();
            player.play(i%12?'pout':'dizzy');
            work.push(performance.now()-t);
          }else if(name==='restart'&&i%6===3)player.play('idle');
          const now=await frame();
          frames.push(now-last);
          last=now;
        }
        result[name]={frames,work};
      }
      player.play('pout');
      await new Promise(resolve=>setTimeout(resolve,1050));
      await frame();
      result.remaining=scene.querySelectorAll('[data-wear-motion]').length;
      player.dispose();
      return result;
    });
  }finally{await page.close();}
}
function stats(times){
  times.sort((a,b)=>a-b);
  const round=n=>+n.toFixed(2);
  return {mean:round(times.reduce((a,b)=>a+b,0)/times.length),p95:round(times[Math.ceil(times.length*.95)-1]),
    max:round(times.at(-1)),over33:times.filter(t=>t>33).length,n:times.length};
}
try{
  console.log('Edge',browser.version(),'CPU throttle',rate);
  const runs={current:[],head:[]};
  for(let trial=0;trial<3;trial++){
    for(const before of baseline.size?[trial%2===0,trial%2!==0]:[false]){
      const result=await sample(before);
      assert.equal(result.remaining,0,'Reaction layers retained after completion');
      runs[before?'head':'current'].push(result);
    }
  }
  for(const [version,samples] of Object.entries(runs)){
    if(!samples.length)continue;
    console.log(version,'first play ms',samples.map(s=>+s.cold.toFixed(2)));
    for(const name of ['burst','restart']){
      const metric=k=>stats(samples.flatMap(r=>r[name][k]));
      console.log(version,name,JSON.stringify({framesMs:metric('frames'),playMs:metric('work')}));
    }
  }
}finally{await browser.close();}
