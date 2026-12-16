import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin='https://studio.example.invalid',root=resolve('public');
try{
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:mobile?{width:320,height:740}:{width:1280,height:880},isMobile:mobile,hasTouch:mobile});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      await route.fulfill({path}).catch(()=>route.abort());
    });
    const at=selector=>page.locator(selector);
    const click=selector=>mobile?at(selector).tap():at(selector).click();
    const ears='[data-body-slot="ears"]',adjust='#workspaceModes [data-workspace-mode="adjust"]';
    const save=async()=>{
      const download=page.waitForEvent('download');
      await at('#save').evaluate(button=>button.click());
      return JSON.parse(await readFile(await (await download).path(),'utf8'));
    };
    const open=async project=>{
      await at('#open').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
      await page.waitForFunction(()=>document.getElementById('status').textContent==='已打开作品');
    };
    const check=async style=>{
      assert.equal(await at('[data-ear-style][aria-pressed=true]').getAttribute('data-ear-style'),style);
      const worn=at('#stage [data-ears]');
      if(style==='none')assert.equal(await worn.count(),0);
      else assert.equal(await worn.getAttribute('data-ears'),style);
    };
    await page.goto(origin+'/like520/vector-studio/index.html#body');
    await at('header:not([inert])').waitFor({timeout:30000,state:'attached'});
    if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    const fresh=await save();
    await click(ears);
    assert.equal(await at(adjust).isVisible(),false);
    assert.deepEqual(await at('[data-ear-style]').allTextContents(),['无','圆耳','尖耳','羽翼耳','长翼耳']);
    assert.equal(await at('[data-ear-style] > svg').count(),5);
    assert.ok(await at('#drawerContent').evaluate(node=>node.scrollWidth===node.clientWidth));
    await check('round');
    await click('[data-ear-style=none]');await check('none');
    await click('#undo');await check('round');
    await click('#redo');await check('none');
    await click('[data-ear-style=point]');await check('point');
    await click('#workspaceModes [data-workspace-mode=color]');
    const swatch=at(mobile?'#mobileColors .paint-swatches button':'#figurePanel .skin-swatches button').last();
    const tone=await swatch.getAttribute(mobile?'data-color':'data-tone');
    if(mobile)await swatch.tap();else await swatch.click();
    await click('#workspaceModes [data-workspace-mode=library]');
    for(const selector of ['#stage','[data-ear-style=point]']){
      assert.equal(await at(selector+' [data-ears=point] > path').first().getAttribute('fill'),tone);
    }
    await click(mobile?'#browsePair [data-offset="1"]':'[data-ear-style=wing]');await check('wing');
    await click('[data-ear-style=longWing]');await check('longWing');
    await click('[data-body-slot=base]');
    assert.ok(await at(adjust).isVisible());
    await click('.body-presets [aria-label="素体 02"]');
    await click(ears);await check('longWing');
    const saved=await save();
    assert.equal(saved.figure.body,'02');
    assert.equal(saved.earStyle,'longWing');
    await open(saved);await check('longWing');
    const old={...fresh,artVersion:2};
    delete old.earStyle;
    await open(old);
    await at(ears+':disabled').waitFor();
    assert.equal(await at('#stage [data-ears], #stage [data-neck-shadow], [data-ear-style]').count(),0);
    assert.deepEqual(await save(),old);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch':'mouse','ear styles, skin, history and legacy restore passed');
    await page.close();
  }
}finally{await browser.close();}
