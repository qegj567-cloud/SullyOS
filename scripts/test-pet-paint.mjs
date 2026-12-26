import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const root=resolve('public'),origin='https://studio.example.invalid';
try{
  for(const touch of [true,false]){
    const page=await browser.newPage({hasTouch:touch,isMobile:touch,viewport:touch?{width:390,height:844}:{width:1250,height:850}});
    page.setDefaultTimeout(7500);
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e);});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      await route.fulfill({path}).catch(()=>route.abort());
    });
    const q=selector=>page.locator(selector);
    const click=locator=>touch?locator.tap():locator.click();
    const save=async(selector='#save')=>{
      const download=page.waitForEvent('download');
      await q(selector).evaluate(el=>el.click());
      return readFile(await (await download).path(),'utf8');
    };
    const project=async()=>JSON.parse(await save());
    const change=async(selector,value)=>{
      await q(selector).evaluate((el,v)=>{
        el.value=v;
        for(const type of ['input','change'])el.dispatchEvent(new Event(type,{bubbles:true}));
      },value);
    };
    const tools=async()=>{
      if(!touch)return;
      await click(q('#workspaceModes [data-workspace-mode=color]'));
      if(await q('#paintGradients').isHidden())await click(q('#mobileGradientToggle'));
    };
    await page.goto(origin+'/like520/vector-studio/index.html?body=01#clothes');
    await q('header:not([inert])').waitFor({state:'attached',timeout:30000});
    await click(q('[data-clothing-slot=looks]'));
    await click(q('.look-gallery .outfit-preset[aria-label="套用晴港水手服"]'));
    await click(q('#sections').getByText('头发',{exact:true}));
    await click(q('#categories').getByText('前发',{exact:true}));
    await click(q('#styles [data-style=fronthair_15]'));
    await tools();
    await change('#colorTools input[data-hair-color]','#121526');
    await q('#gradientScope').selectOption('all');
    await change('#gradientStrength','100');
    if(touch){
      await click(q('#gradientHex'));
      await page.setViewportSize({width:390,height:380});
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      assert.ok(await q('#gradientHex').evaluate(el=>el===document.activeElement && el.getBoundingClientRect().bottom<=innerHeight));
    }
    await q('#gradientHex').fill('#285AE0');
    await q('#gradientHex').press('Enter');
    if(touch)await page.setViewportSize({width:390,height:844});
    const dyed=await project();
    assert.equal(dyed.hairColor,'#121526');assert.equal(dyed.hairGradientColor,'#285ae0');
    const tip=q('#stage #studio-fronthair linearGradient[id^=hair-fill] stop:first-child[stop-color="#285ae0"]');
    await tip.first().waitFor({state:'attached'});
    assert.match(await save('#export'),/stop-color="#285ae0"/);

    const sample=async(button,selector,tip)=>{
      await click(button);
      assert.equal(await button.getAttribute('aria-pressed'),'true');
      const point=await page.evaluate(({selector,tip})=>{
        const stage=document.getElementById('stage'),box=stage.getBoundingClientRect();
        for(let y=Math.max(0,box.top)+2;y<Math.min(innerHeight,box.bottom);y+=3){
          for(let x=Math.max(0,box.left)+2;x<Math.min(innerWidth,box.right);x+=3){
            const el=document.elementFromPoint(x,y);
            const part=el?.closest(selector);
            if(!part || !el.matches('path,ellipse,circle,rect'))continue;
            if(tip!==undefined){
              const gradient=part.querySelector(':scope > linearGradient');
              if(!gradient)continue;
              const y1=Number(gradient.getAttribute('y1')),y2=Number(gradient.getAttribute('y2'));
              const at=(new DOMPoint(x,y).matrixTransform(part.getScreenCTM().inverse()).y-y1)/(y2-y1);
              if(tip?at>.38:at<.62)continue;
            }
            return {x,y};
          }
        }
      },{selector,tip});
      assert.ok(point,'visible sampling target '+selector);
      if(touch)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);
      assert.equal(await button.getAttribute('aria-pressed'),'false');
    };
    await click(q('#pickGradient'));
    await click(q('#pickPartHint'));
    assert.equal(await q('#pickGradient').getAttribute('aria-pressed'),'false');
    await q('#gradientScope').selectOption('picked');
    await sample(q('#pickGradient'),'#stage [data-category=fronthair][data-hair-color]',false);
    const sampled=await project();
    assert.equal(sampled.hairGradientColor,'#285ae0');
    assert.ok(Object.values(sampled.edits.fronthair_15).some(e=>e.gradientColor==='#121526'));
    await sample(q('#pickGradient'),'#stage [data-category=fronthair][data-hair-color]:not([data-piece="center"])',true);
    assert.ok(!Object.values((await project()).edits.fronthair_15 || {}).some(e=>e.gradientColor==='#121526'));
    await click(q('#undo'));
    await click(q('#autoGradient'));
    assert.ok(Object.values((await project()).edits.fronthair_15).some(e=>e.gradientColor==='auto'));
    await click(q('#undo'));
    assert.deepEqual(await project(),sampled);
    const skin='#stage [data-figure-part$=":head"]';
    const skinColor=await q(skin+' > path').first().getAttribute('fill');
    await sample(q(touch?'#pickPaintColor':'#colorTools .part-eyedropper'),skin);
    assert.equal((await project()).hairColor,skinColor);
    await q('#open').setInputFiles({name:'black-blue.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(sampled))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    const reopened=await project();
    assert.equal(reopened.hairGradientColor,'#285ae0');
    assert.deepEqual(reopened.edits.fronthair_15,sampled.edits.fronthair_15);
    const bundle=await save('#bundle');
    assert.equal(JSON.parse(bundle).project.hairGradientColor,'#285ae0');
    await q('#open').setInputFiles({name:'blue-closet.json',mimeType:'application/json',buffer:Buffer.from(bundle)});
    await click(q('#replace [value="open"]'));
    await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('已打开造型'));
    assert.deepEqual((await project()).edits.fronthair_15,reopened.edits.fronthair_15);
    // The embedded pet studio adds its own day/night sheet on top of the standalone editor.
    await page.goto(origin+'/like520/vector-studio/index.html?embed=desktop-pet&body=01#clothes');
    await q('header:not([inert])').waitFor({state:'attached',timeout:30000});
    await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    await click(q('[data-clothing-slot=coat]'));
    await click(q('[data-garment=cloth-276]'));
    const labels=q('#figurePanel .garment-colors label');
    await labels.filter({hasText:'白衬领'}).first().waitFor({state:'attached'});
    for(const tide of ['day','night']){
      const readable=await labels.evaluateAll((nodes,tide)=>{
        document.documentElement.dataset.tide=tide;
        const sample=document.createElement('span');
        sample.style.cssText='color:var(--ink);background:var(--wash)';
        document.body.append(sample);
        const expected=getComputedStyle(sample);
        const matches=nodes.every(el=>getComputedStyle(el).color===expected.color &&
          getComputedStyle(el).backgroundColor===expected.backgroundColor);
        sample.remove();
        return matches;
      },tide);
      assert.ok(readable,'garment region labels use matching '+tide+' ink and surface');
    }
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(touch?'Touch paint, pick, export and restore passed':'Mouse paint, pick, export and restore passed');
  }
}finally{await browser.close();}
