import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin='https://studio.example.invalid',root=resolve('public');
try{
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:880},isMobile:mobile,hasTouch:mobile});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      await route.fulfill({path}).catch(()=>route.abort());
    });
    const at=selector=>page.locator(selector);
    const click=locator=>mobile?locator.tap():locator.click();
    const step=name=>click(at('#eyeSteps').getByText(name,{exact:true}));
    const card=name=>at('#styles > button[aria-label="'+name+'"]');
    const cards=at('#styles > button'),none=cards.first();
    const part=key=>at('#stage [data-piece="'+key+'"]');
    const handles=at('#stage [data-handles]');
    const restore=at('#restoreFeature');
    const overlay=at('#eyeOverlay');
    const reflected=at('#stage [data-eye-overlay] > use');
    const checkNone=async selected=>{
      assert.equal(await none.innerText(),'无');
      assert.equal(await none.getAttribute('aria-pressed'),String(selected));
    };
    const save=async()=>{
      const download=page.waitForEvent('download');
      await at('#save').evaluate(button=>button.click());
      return JSON.parse(await readFile(await (await download).path(),'utf8'));
    };
    const open=async work=>{
      await page.goto('about:blank');
      await page.goto(origin+'/like520/vector-studio/index.html#combo');
      await at('header:not([inert])').waitFor({state:'attached',timeout:30000});
      if(mobile){
        await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
        // Match PetStudio's editing state. The host hides selection controls
        // until the user actually touches the canvas.
        await page.evaluate(()=>document.addEventListener('pointerdown',event=>{
          const board=document.querySelector('.board');
          if(event.target.closest('.board'))board.classList.add('editing');
          else if(event.target.closest('aside'))board.classList.remove('editing');
        },true));
      }
      if(work){
        await at('#open').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(work))});
        await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
      }
    };

    await open();
    const fresh=await save();
    assert.equal(fresh.eyeOverlay,true);
    assert.equal(await overlay.isChecked(),true);
    assert.equal(Number(await reflected.getAttribute('opacity')),.4);
    assert.equal(await reflected.getAttribute('href'),'#studio-eyes');
    assert.equal(await at('#stage [data-eye-overlay] mask use').getAttribute('href'),'#studio-fronthair');
    // Standing poses rotate the face farther than the fringe during a turn.
    // Both references must stay inside this pet after ID isolation.
    assert.equal(await page.evaluate(async project=>{
      const {postcardPose}=await import('./petRuntime.js');
      const host=document.body.appendChild(document.createElement('div'));
      try{
        const root=await postcardPose(host,project,'peek',.45);
        const ink=root.querySelector('[data-eye-overlay]');
        return !ink.parentNode.hasAttribute('transform') &&
          [...ink.querySelectorAll('use')].every(link=>{
            const source=link.closest('mask')?'studio-fronthair':'studio-eyes';
            return root.querySelector(link.getAttribute('href'))===root.querySelector('[id$="'+source+'"]').parentNode;
          });
      }finally{host.remove();}
    },fresh),true);
    assert.equal(await at('#hideFace').count(),0);
    await checkNone(false);
    const combo=card('整合 浅笑');
    assert.equal(await combo.locator('[data-eye]').count(),2);
    assert.equal(await combo.locator('[data-mouth-style]').count(),1);
    await click(combo);
    assert.equal(await at('#stage [data-mouth-style]').getAttribute('data-mouth-style'),'mouth_04');
    assert.equal((await save()).edits.eyes_01['left-iris'].source,'eyes_02');
    await click(at('#undo'));
    assert.deepEqual(await save(),fresh,'a single undo restores the entire face');
    await click(overlay);
    assert.equal(await reflected.count(),0);
    const off=await save();
    assert.equal(off.eyeOverlay,false);
    await open(off);
    assert.equal(await overlay.isChecked(),false);
    assert.equal(await reflected.count(),0);
    await click(overlay);
    assert.equal(Number(await reflected.getAttribute('opacity')),.4);

    await step('眼睛');
    await checkNone(false);
    const pair=card('眼睛 02');
    assert.equal(await pair.locator('[data-eye]').count(),2);
    assert.equal(await pair.locator('[data-mouth-style]').count(),0);
    await click(pair);
    assert.equal(await handles.count(),0);
    const paired=await save();
    assert.equal(paired.mouthStyle,fresh.mouthStyle);
    assert.deepEqual(paired.nose,fresh.nose);
    assert.equal(paired.edits.eyes_01['left-upper'].source,'eyes_02');
    assert.equal(paired.edits.eyes_01['right-iris'].source,'eyes_02');
    await step('眼珠');
    await checkNone(false);
    const iris=card('眼珠 03');
    for(const piece of ['iris','white','upper']){
      assert.equal(await iris.locator('[data-piece="left-'+piece+'"]').count(),1,'whole eye in iris card');
    }
    await click(iris);
    assert.equal(await handles.count(),0);
    const fitted=await save();
    assert.equal(fitted.edits.eyes_01['left-iris'].source,'eyes_03');
    assert.equal(fitted.edits.eyes_01['right-upper'].source,'eyes_02');
    await click(part('left-iris').locator(':scope > path').first());
    await at('#stage [data-handles="left-iris"] polygon').waitFor({state:'visible'});
    await click(card('眼珠 01'));
    assert.equal(await handles.count(),0);

    // Hiding just the brows breaks an otherwise exact preset match.
    // Picking it again should therefore be allowed to restore the brows.
    await step('整合');
    await click(combo);
    await step('眉毛');
    await click(none);
    assert.equal(await part('right-brow').count(),0);
    await step('整合');
    assert.equal(await combo.getAttribute('aria-pressed'),'false');
    await click(combo);
    assert.equal(await part('right-brow').count(),1);
    await click(at('#undo'));
    assert.equal(await part('right-brow').count(),0);

    // Pre-versioned works can hide all features or an arbitrary subset.
    // A restore must only reveal their own selections, including manual edits.
    const legacy={...fresh,hideFace:true};
    delete legacy.artVersion;
    delete legacy.eyeOverlay;
    legacy.edits={eyes_01:{'left-iris':{x:4,color:'#395063',source:'eyes_03'},'right-brow':{y:-5}}};
    await open(legacy);
    await checkNone(true);
    assert.equal(await overlay.isChecked(),false);
    assert.equal(await at('#stage [data-eye]').count(),0);
    await step('眼睛');
    await checkNone(true);
    await click(restore);
    assert.equal(await part('left-iris').count(),1);
    assert.equal(await part('right-brow').count(),0);
    const eyeOnly=await save();
    assert.deepEqual(eyeOnly.hiddenFeatures,{brows:true,nose:true,mouth:true,effects:true});
    assert.deepEqual(eyeOnly.edits,legacy.edits);
    assert.equal(eyeOnly.artVersion,undefined);
    await click(none);
    assert.equal((await save()).hideFace,true);
    await step('整合');
    await checkNone(true);
    await click(restore);
    assert.deepEqual((await save()).edits,legacy.edits);
    assert.equal(await part('right-brow').count(),1);
    assert.equal(await reflected.count(),0);

    await open({...legacy,hideFace:false,hiddenFeatures:{brows:true,mouth:true,effects:true}});
    for(const [name,selector] of [['眉毛','[data-piece="right-brow"]'],['嘴巴','[data-mouth-style]'],['鼻子','[data-nose-style]']]){
      await step(name);
      const feature=at('#stage '+selector);
      await checkNone(name!=='鼻子');
      if(name!=='鼻子')await click(restore);
      assert.equal(await feature.count(),1);
      await click(none);
      await checkNone(true);
      assert.equal(await feature.count(),0);
      await click(restore);
      assert.equal(await feature.count(),1);
    }
    const restored=await save();
    assert.deepEqual(restored.hiddenFeatures,{effects:true});
    assert.deepEqual(restored.edits,legacy.edits);
    assert.equal(restored.mouthStyle,legacy.mouthStyle);
    assert.deepEqual(restored.nose,legacy.nose);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch':'mouse','face presets, iris selection, eye overlay and legacy visibility passed');
    await page.close();
  }
}finally{await browser.close();}
