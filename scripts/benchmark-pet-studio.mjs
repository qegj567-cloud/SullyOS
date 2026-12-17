// Run with pnpm exec node scripts/benchmark-pet-studio.mjs. Uses the same
// local-only Playwright setup as test-pet-layering.mjs.
import assert from 'node:assert/strict';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin='https://studio.example.invalid',root=resolve(process.argv[2] || '.', 'public');
try{
  console.log(browser.version());
  for(let run=0;run<3;run++){
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      return route.fulfill({path}).catch(()=>route.abort());
    });
    await page.goto(origin+'/like520/vector-studio/index.html?body=01&outfit=harbor-sailor#hair');
    await page.locator('header:not([inert])').waitFor({state:'attached'});
    await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    const metrics=await page.evaluate(async()=>{
      const $=s=>document.querySelector(s);
      const click=(s,label)=>[...document.querySelectorAll(s+' button')].find(b=>b.textContent===label).click();
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const results={};
      const measure=async(name,action,count=1)=>{
        await frame();await frame();
        let created=0;
        const make=document.createElementNS;
        document.createElementNS=function(...args){created++;return make.apply(this,args);};
        const times=[];
        const request=window.requestAnimationFrame;
        let work=0;
        // Measure handler + scheduled JS and forced layout, excluding the
        // wait for vsync. Does not include compositing or GPU paint time.
        window.requestAnimationFrame=fn=>request(t=>{
          const start=performance.now();fn(t);work+=performance.now()-start;
        });
        for(let i=0;i<count;i++){
          work=0;
          const start=performance.now();
          action(i);
          $('#stage path').getBoundingClientRect();
          work+=performance.now()-start;
          await new Promise(done=>requestAnimationFrame(()=>{ $('#stage path').getBoundingClientRect();done(); }));
          times.push(work);
        }
        window.requestAnimationFrame=request;
        document.createElementNS=make;
        times.sort((a,b)=>a-b);
        results[name]={avg:+(times.reduce((a,b)=>a+b)/count).toFixed(1),p95:+times[Math.ceil(count*.95)-1].toFixed(1),svg:created};
      };
      const input=(s,v)=>{
        const el=$(s);
        if(el.disabled)throw Error('Disabled '+s);
        el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
      };
      await measure('hair gallery',()=>click('#categories','组合'));
      await measure('hair presets',i=>$('#styles').children[i%8].click(),16);
      await measure('face gallery',()=>click('#sections','五官'));
      await measure('eyes gallery',()=>click('#eyeSteps','眼睛'));
      await measure('eye presets',i=>$('#styles').children[1+i%8].click(),16);
      click('#sections','头发');click('#categories','高光');
      $('#styles').children[1].click();
      await measure('shine',i=>input('#hairLightOpacity',i+20),45);
      click('#categories','前发');
      await measure('dye',i=>input('#colorTools input','#a8ab'+(i+16).toString(16)),45);
      await measure('gradient',i=>input('#gradientStrength',i+18),45);
      $('#inkSettings').click();
      input('#inkWidth',1.2);
      await measure('outline',i=>input('#inkWidth',1+i%20/10),45);
      $('#inkDone').click();
      await measure('clothing gallery',()=>click('#sections','衣服'));
      await measure('headwear gallery',()=>$('[data-clothing-slot="headwear"]').click());
      await measure('headwear',i=>document.querySelectorAll('#figureLibrary button[data-garment]:not([data-garment=none])')[i%5].click(),15);
      await measure('outfits',()=>$('[data-clothing-slot="looks"]').click());
      return results;
    });
    console.table(metrics);
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();}
