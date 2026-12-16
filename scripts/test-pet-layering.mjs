import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin='https://studio.example.invalid',root=resolve('public');
try{
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:880},hasTouch:mobile,isMobile:mobile});
    const errors=[];
    page.setDefaultTimeout(8000);
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      await route.fulfill({path}).catch(()=>route.abort());
    });
    const open=async(suffix='?body=01#clothes')=>{
      await page.goto(origin+'/like520/vector-studio/index.html'+suffix);
      await page.locator('header:not([inert])').waitFor({timeout:30000,state:'attached'});
      if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    };
    const click=locator=>mobile?locator.tap():locator.click();
    const workspace=async name=>{
      if(mobile)await click(page.locator('#workspaceModes [data-workspace-mode="'+name+'"]'));
    };
    const cdp=mobile?await page.context().newCDPSession(page):null;
    const drag=async(locator,dx,dy)=>{
      // Wait for try-on motion before comparing screen coordinates.
      await page.locator('#stage').evaluate(stage=>Promise.allSettled(
        stage.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished)
      ));
      const box=await locator.boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      if(cdp){
        const touch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
        await touch('touchStart',[{x,y}]);
        await touch('touchMove',[{x:x+dx,y:y+dy}]);
        await touch('touchEnd',[]);
      }else{
        await page.mouse.move(x,y);await page.mouse.down();
        await page.mouse.move(x+dx,y+dy,{steps:4});await page.mouse.up();
      }
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const after=await locator.boundingBox();
      assert.ok(Math.abs(after.x-box.x-dx)<6 && Math.abs(after.y-box.y-dy)<6,'move '+locator);
      assert.ok(Math.abs(after.width-box.width)<1 && Math.abs(after.height-box.height)<1,'no resize '+locator);
    };
    const slot=name=>click(page.locator('[data-clothing-slot="'+name+'"]'));
    const item=id=>click(page.locator('[data-garment="cloth-'+id+'"]'));
    const layer=page.locator('[data-garment-action="layer"]');
    const check=async enabled=>assert.equal(await layer.getAttribute('aria-pressed'),String(enabled));
    const save=async()=>{
      const download=page.waitForEvent('download');
      await page.locator('#save').evaluate(button=>button.click());
      return JSON.parse(await readFile(await (await download).path(),'utf8'));
    };

    await page.goto('about:blank');
    await open('');
    for(const id of ['fronthair_03','fronthair_04']){
      const card=page.locator('#styles [data-style="'+id+'"]');
      await card.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));
      await click(card);
      await page.locator('#styles [data-style="'+id+'"][aria-pressed="true"]').waitFor({state:'attached'});
      const fringe=page.locator('#stage #studio-fronthair');
      assert.equal(await fringe.locator('[data-piece="center"] [data-hair-tone]').count(),1);
      assert.equal(await fringe.locator('[data-piece^="root-"]').count(),0);
      assert.equal(await page.locator('#styles [data-style="'+id+'"] [data-hair-tone]').count(),1);
    }
    // Each shuffle replaces the previous try-on animation, even on fast taps.
    const pulses=()=>page.evaluate(()=>{
      const result=[];
      for(let i=0;i<3;i++){
        document.querySelector('#randomLook').click();
        result.push(document.querySelector('#stage [data-preview-character]').getAnimations().length);
      }
      return result;
    });
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.deepEqual(await pulses(),[1,1,1]);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.deepEqual(await pulses(),[0,0,0]);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await open();
    await slot('collar');
    await check(false);
    await click(layer);
    await item(10);await item(11);await item(11);
    await check(true);
    const collars=['cloth-10','cloth-11','cloth-11-copy-2'];
    assert.deepEqual((await save()).figure.clothes.collar,collars);
    await slot('bow');
    await check(true);
    await item(12);await item(13);
    await click(layer);
    await item(14);
    await check(false);
    const {clothes}=(await save()).figure;
    assert.deepEqual(clothes.collar,collars);
    assert.deepEqual(clothes.bow,['cloth-12','cloth-14']);

    await click(layer);
    await slot('collar');
    await click(page.locator('[data-wardrobe-view="sets"]'));
    const set=page.getByRole('button',{name:'套用花瓣娃娃领'});
    await click(set);await click(set);
    await check(true);
    const figure=(await save()).figure;
    assert.deepEqual(figure.clothes.collar,[...collars,'cloth-183','cloth-183-copy-2']);
    assert.deepEqual(figure.clothes.bow,['cloth-12','cloth-14','cloth-184','cloth-184-copy-2']);
    assert.equal(figure.combinations.length,2);
    await click(page.locator('[data-wardrobe-view="items"]'));
    await check(true);
    await click(page.locator('#sections').getByText('头与身体'));
    await click(page.locator('[data-body-slot="legwear"]'));
    assert.equal(await layer.count(),0);
    await item(261);
    await workspace('library');
    await item(262);
    const saved=await save();
    assert.equal(saved.figure.clothes.legwear,'cloth-262');
    await click(page.locator('#sections').getByText('衣服'));
    await slot('collar');
    await check(true);
    await page.goto('about:blank');
    await open();
    await page.locator('#open').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    await slot('collar');
    await check(false);
    const restored=(await save()).figure;
    assert.deepEqual(restored.clothes,saved.figure.clothes);
    assert.deepEqual(restored.combinations,saved.figure.combinations);
    await slot('headwear');
    await item(29);await click(layer);await item(29);
    await page.getByLabel('当前穿着',{exact:true}).selectOption('cloth-29');
    const garment=id=>page.locator('#stage [data-figure-part="cloth-'+id+':whole"]');
    const copy=garment('29-copy-2');
    const before=await copy.getAttribute('transform');
    await drag(garment('29'),28,21);
    assert.equal(await copy.getAttribute('transform'),before);
    await slot('bow');
    await item(12);
    await page.getByLabel('当前穿着',{exact:true}).selectOption('cloth-12-copy-2');
    await workspace('adjust');
    await drag(garment('12-copy-2'),-28,-15);
    const moved=(await save()).figure.edits;
    assert.ok(moved['cloth-29:whole'].x>0);
    assert.ok(moved['cloth-12-copy-2:whole'].x<0);

    // Switching parameters should never edit the garment or open a second panel.
    const tuning=page.locator('#figurePanel .part-nudge');
    assert.equal(await page.getByText(/精确调整/).count(),0);
    assert.match(await tuning.locator('.nudge-hint').innerText(),/宽度.*长度.*旋转/);
    await tuning.locator('select').selectOption('width');
    assert.equal(await tuning.locator('output').innerText(),'100%');
    await click(tuning.getByLabel('增大一格'));
    assert.equal((await save()).figure.edits['cloth-12-copy-2:whole'].width,101);
    await click(tuning.getByLabel('还原宽度'));
    assert.equal(await tuning.locator('output').innerText(),'100%');
    await tuning.locator('select').selectOption('angle');
    await click(tuning.getByLabel('顺时针旋转 15 度',{exact:true}));
    assert.equal(await tuning.locator('output').innerText(),'15°');
    await click(page.locator('#undo'));
    assert.equal(await tuning.locator('output').innerText(),'0°');

    // A whole-garment swatch previews and applies the coordinated accent dyes.
    await open();
    await slot('coat');await item(57);
    await workspace('color');
    if(mobile)assert.equal(await page.locator('#mobileColors select').inputValue(),'整件配色');
    const tint=page.locator(mobile?'#mobileColors>.paint-swatches [data-color="#9fcaf6"]':'#figurePanel [data-quick-color="#9fcaf6"]');
    assert.match(await tint.getAttribute('style'),/linear-gradient/);
    await click(tint);
    const dyed=(await save()).figure.edits['cloth-57:whole'];
    assert.equal(dyed.color,'#9fcaf6');
    assert.ok(dyed.regionColors.accent1 && dyed.regionColors.accent2);

    await open('');
    const hairPreview=page.locator('#styles [data-style] .hair-preview-part');
    await hairPreview.first().waitFor({state:'attached'});
    assert.ok(await hairPreview.evaluateAll(parts=>parts.every(p=>getComputedStyle(p).stroke==='none')));
    assert.equal(await page.locator('#stage [data-handles]').count(),0);
    await click(page.locator('#styles [data-style="fronthair_centerpart2"]'));
    assert.equal(await page.locator('#stage [data-handles]').count(),0);
    await workspace('color');
    if(mobile){
      await click(page.locator('#studioPaletteSwitch'));
      const mixer=page.locator('#studioMixer');
      const resize=async(width,height)=>{
        await page.setViewportSize({width,height});
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      };
      // Android keyboards shrink the studio below the 511px portrait breakpoint.
      for(const [label,value] of [['色相','120'],['饱和度','100'],['明度','80'],['HEX 色值','#345ABC']]){
        const field=mixer.getByLabel(label,{exact:true});
        await click(field);
        await resize(390,380);
        assert.ok(await field.evaluate(el=>el===document.activeElement),label+' keeps focus');
        const box=await field.boundingBox();
        assert.ok(box && box.y>=0 && box.y+box.height<=380,label+' above keyboard');
        await page.keyboard.press('Control+a');
        await page.keyboard.type(value);
        await page.keyboard.press('Enter');
        await resize(390,844);
        assert.equal(await field.inputValue(),value);
      }
      const painted=await save();
      assert.equal(painted.hairColor,'#345abc');
      await click(mixer.getByLabel('色相',{exact:true}));
      await resize(390,410);
      await click(mixer.getByLabel('明度',{exact:true}));
      assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'明度');
      await page.keyboard.press('Enter');
      await resize(390,844);
      await click(page.locator('#studioPaletteSwitch'));
      await page.locator('#mobileGradientToggle').waitFor({state:'visible'});
      await page.locator('#open').setInputFiles({name:'color.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(painted))});
      await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
      assert.equal((await save()).hairColor,'#345abc');
      await workspace('color');
      await click(page.locator('#mobileGradientToggle'));
      assert.equal(await page.locator('#gradientScope').inputValue(),'all');
      await click(page.locator('#mobileHairSplit').getByText('分片'));
      assert.equal(await page.locator('#gradientScope').inputValue(),'picked');
    }
    const mode=label=>page.locator('#gradientModes').getByText(label);
    const gradients=page.locator('#stage #studio-fronthair linearGradient[id^="hair-fill-"]');
    assert.equal(await mode('发梢提亮').getAttribute('aria-pressed'),'true');
    assert.equal(await gradients.count(),11);
    const strength=page.locator('#gradientStrength');
    assert.equal(await strength.inputValue(),'70');
    const changeStrength=async value=>{
      await strength.evaluate((slider,value)=>{
        for(const n of [45,70,value]){
          slider.value=n;slider.dispatchEvent(new Event('input',{bubbles:true}));
        }
        slider.dispatchEvent(new Event('change',{bubbles:true}));
      },value);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(done)));
    };
    await changeStrength(0);
    assert.equal(await gradients.count(),10);
    assert.equal((await save()).edits.fronthair_centerpart2.center.gradientStrength,0);
    await click(page.locator('#undo'));assert.equal(await gradients.count(),11);
    assert.equal(await strength.inputValue(),'70');
    await click(mode('无渐变'));assert.equal(await gradients.count(),10);
    assert.equal(await strength.isDisabled(),true);
    await click(page.locator('#undo'));assert.equal(await gradients.count(),11);
    await click(page.locator('#redo'));assert.equal(await gradients.count(),10);
    await page.locator('#gradientScope').selectOption('all');
    await click(mode('无渐变'));
    assert.equal(await page.locator('#stage [id^="hair-fill-"]').count(),0);
    await click(mode('发梢提亮'));assert.equal(await gradients.count(),11);
    await changeStrength(80);
    assert.equal((await save()).hairGradientStrength,80);
    await page.locator('#gradientScope').selectOption('picked');
    assert.equal(await strength.inputValue(),'80');
    await click(page.locator('#gradientDefault'));
    assert.equal(await strength.inputValue(),'70');
    const resetStrength=await save();
    assert.equal(resetStrength.hairGradientStrength,80);
    assert.equal(resetStrength.edits.fronthair_centerpart2.center.gradientStrength,70);
    await workspace('adjust');
    const lock=page.locator('#adjustPart');
    await lock.locator('select').selectOption('height');
    await click(lock.getByLabel('减小一格'));
    assert.equal(await lock.locator('output').innerText(),'99%');
    await click(lock.getByLabel('还原长度'));
    const handles=key=>page.locator('#stage [data-handles="'+key+'"] polygon');
    await drag(handles('center'),20,15);
    assert.ok((await save()).edits.fronthair_centerpart2.center.x>0);
    await workspace('library');
    if(mobile)await click(page.locator('#hairShelves [data-workspace-mode="layers"]'));
    await click(page.locator('#multi'));
    await click(page.locator('#hairPieces').getByText('左片',{exact:true}));
    await workspace('color');
    assert.equal(await page.locator('#gradientPercent').textContent(),'不同');
    await changeStrength(60);
    const selected=(await save()).edits.fronthair_centerpart2;
    assert.equal(selected.center.gradientStrength,60);
    assert.equal(selected.left.gradientStrength,60);
    await click(mode('无渐变'));
    assert.equal(await gradients.count(),9);
    await click(page.locator('#sections').getByText('五官'));
    await click(page.locator('#eyeSteps').getByText('眼皮'));
    await click(page.locator('#styles button').nth(1));
    assert.equal(await handles('left-lid').count(),0);
    await click(page.locator('#stage [data-piece="left-lid"] > path').first());
    // The mobile test loads the host theme without its .board.editing listener.
    // Selection creates the handles; the adjustment workspace exposes them.
    await handles('left-lid').waitFor({state:'attached'});
    await workspace('adjust');
    await handles('left-lid').waitFor({state:'visible'});
    await drag(handles('left-lid'),-17,13);
    assert.ok((await save()).edits.eyes_01['left-lid'].x<0);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch':'mouse','layering, gradients and movement passed');
    await page.close();
  }
}finally{await browser.close();}
