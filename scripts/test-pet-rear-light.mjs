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
    const save=async()=>{
      const download=page.waitForEvent('download');
      await at('#save').evaluate(button=>button.click());
      return JSON.parse(await readFile(await (await download).path(),'utf8'));
    };
    const open=async project=>{
      await at('#open').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(project))});
      await page.waitForFunction(()=>document.getElementById('status').textContent==='已打开作品');
    };
    const toggle=at('#rearHairLight');
    const color=async()=>{if(mobile)await click('#workspaceModes [data-workspace-mode=color]');};
    const light='[data-hair-tone][fill="#ffffff"]';
    const swatch='[data-style=back2_02]',piece='#hairList [data-source=back2_02]';
    const moved={back2_05:'双丸子',back2_06:'侧丸子',back2_011:'双侧翘',back2_010:'侧翘',
      back2_012:'短发束',back2_013:'小发髻',back2_014:'三角耳'};
    const checkShelf=async tails=>{
      if(mobile)await click('#hairShelves [data-workspace-mode=library]');
      for(const [id,name] of Object.entries(moved)){
        const card=at('#styles [data-style="'+id+'"]');
        assert.equal(await card.count(),Number(tails),name);
        if(tails)assert.equal(await card.getAttribute('aria-label'),'发尾 '+name);
        assert.equal(await at('#hairList [data-source="'+id+'"]').count()>0,tails,name+' 单片');
      }
      if(mobile)await click('#hairShelves [data-workspace-mode=styles]');
    };
    const check=async enabled=>{
      assert.equal(await toggle.isChecked(),enabled);
      for(const parent of ['#stage',swatch,piece])assert.equal(await at(parent+' '+light).count(),Number(enabled),parent);
      assert.ok(await at('#stage linearGradient[id^="hair-fill-back2-"]').count(),'normal gradient remains');
      assert.ok(await at('#studio-back2 [data-hair-tone][fill="#000000"]').count(),'shaded roots remain');
      assert.equal(await at('#studio-back2-wisps > [data-piece]').count(),1,'separate side locks remain');
    };
    await page.goto(origin+'/like520/vector-studio/index.html');
    await at('header:not([inert])').waitFor({timeout:30000,state:'attached'});
    if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    await click('[data-hair-section=wisps]');
    await checkShelf(false);
    await click('[data-style=back2_wisp10]');
    await click('[data-hair-section=tails]');
    await checkShelf(true);
    await click(swatch);
    await click('[data-style=back2_05]');
    assert.equal(await at('#stage '+light).count(),0,'buns replace the previous tail');
    await click('[data-hair-section=wisps]');
    assert.equal(await at('[data-style=back2_wisp10]').getAttribute('aria-pressed'),'true');
    await click('[data-style=back2_wisp22]');
    await click('[data-hair-section=tails]');
    assert.equal(await at('[data-style=back2_05]').getAttribute('aria-pressed'),'true');
    // Stack an extra two-tone piece over the buns to check both pigments at once.
    if(mobile){
      await click('#hairShelves [data-workspace-mode=library]');
      await click('#libraryMode [data-mode=add]');
    }
    await click(piece+' button:not(.replace-hair)');
    await color();
    assert.ok(await toggle.isVisible());
    if(mobile)assert.equal(await at('#mobileGradientToggle').getAttribute('aria-expanded'),'false');
    const before=await save();
    await check(true);
    await click('#rearHairLightOption');await check(false);
    assert.deepEqual(await save(),{...before,rearHairLight:false});
    await click('#undo');await check(true);
    await click('#redo');await check(false);
    const off=await save();
    await open(off);await check(false);

    // A previous design retains its old tails until a new style is chosen.
    const legacy={...before,artVersion:2};
    delete legacy.earStyle;delete legacy.rearHairLight;
    await open(legacy);
    await toggle.waitFor({state:'hidden'});
    assert.deepEqual(await save(),legacy);
    if(mobile){
      await click('#workspaceModes [data-workspace-mode=library]');
      await click('#hairShelves [data-workspace-mode=styles]');
    }
    await click('[data-style=back2_tail26]');
    await color();
    assert.ok(await toggle.isVisible());
    assert.ok(await toggle.isChecked());
    await click('#rearHairLightOption');
    assert.equal(await at('#stage '+light).count(),0);
    const revised=await save();
    assert.equal(revised.artVersion,2);
    assert.equal(revised.rearHairLight,false);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch':'mouse','rear hair tint, regular gradients, history and legacy styles passed');
    await page.close();
  }
}finally{await browser.close();}
