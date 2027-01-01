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
    const touch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    const drag=async(locator,dx,dy)=>{
      // Wait for try-on motion before comparing screen coordinates.
      await page.locator('#stage').evaluate(stage=>Promise.allSettled(
        stage.getAnimations({subtree:true}).filter(a=>Number.isFinite(a.effect.getComputedTiming().endTime)).map(a=>a.finished)
      ));
      const box=await locator.boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      if(cdp){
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
    const wearMode=page.locator('#figureLibrary .wear-mode');
    const single=wearMode.getByRole('button',{name:'单件',exact:true});
    const layer=wearMode.getByRole('button',{name:'叠加',exact:true});
    const check=async enabled=>{
      assert.equal(await single.getAttribute('aria-pressed'),String(!enabled));
      assert.equal(await layer.getAttribute('aria-pressed'),String(enabled));
    };
    const save=async()=>{
      const download=page.waitForEvent('download');
      await page.locator('#save').evaluate(button=>button.click());
      return JSON.parse(await readFile(await (await download).path(),'utf8'));
    };

    await open();
    // Actions share one outfit cell, leaving the whole filter rail available.
    await slot('looks');
    const actions=page.locator('#figureLibrary .look-gallery > .look-actions:first-child');
    assert.ok(await actions.evaluate(el=>{
      const gallery=el.parentElement.getBoundingClientRect();
      const filters=el.closest('.looks-library').querySelector('.look-filters').getBoundingClientRect();
      const card=el.nextElementSibling.getBoundingClientRect(),bounds=el.getBoundingClientRect();
      return Math.abs(filters.width-gallery.width)<2 && filters.height<=48 &&
        Math.abs(card.width-bounds.width)<2 && Math.abs(card.height-bounds.height)<2 &&
        [...el.querySelectorAll('button')].every(b=>b.clientHeight>=44 && b.scrollWidth===b.clientWidth);
    }));
    await click(actions.locator('.random-look'));
    await click(actions.locator('.clear-all-clothes'));
    assert.deepEqual((await save()).figure.clothes,{});
    await slot('headwear');
    const filter=key=>click(page.locator('[data-wardrobe-view="'+key+'"]'));
    for(const [key,ids] of [['bands',[114,269]],['hats',[29,295]],['ears',[119,270,271,272]],['ornaments',[35,268]],['audio',[38,101]]]){
      await filter(key);
      const shown=await page.locator('.wardrobe-gallery [data-garment]').evaluateAll(list=>list.map(b=>b.dataset.garment));
      for(const id of ids)assert.ok(shown.includes('cloth-'+id),key+' includes '+id);
      assert.equal(shown.includes('cloth-29'),key==='hats');
    }
    await filter('sets');
    await click(page.getByRole('button',{name:'套用猫耳蕾丝女仆箍'}));
    assert.deepEqual((await save()).figure.clothes.headwear,['cloth-30','cloth-119']);
    await filter('items');
    await click(page.locator('[data-garment-action=clear]'));
    await slot('collar');
    assert.equal(await page.locator('[data-garment=cloth-233]').count(),0);
    await item(10);
    await slot('outer');await item(233);
    assert.deepEqual((await save()).figure.clothes.collar,['cloth-10','cloth-233']);
    await click(page.locator('[data-garment-action=clear]'));
    assert.equal((await save()).figure.clothes.collar,'cloth-10');
    await slot('looks');
    await click(actions.locator('.clear-all-clothes'));
    await slot('collar');
    await check(false);
    await click(single);
    await check(false);
    await click(layer);
    await click(layer);
    await item(10);await item(11);await item(11);
    await check(true);
    const collars=['cloth-10','cloth-11','cloth-11-copy-2'];
    assert.deepEqual((await save()).figure.clothes.collar,collars);
    await slot('bow');
    await check(true);
    await item(12);await item(13);
    await click(single);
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
    assert.equal(await wearMode.count(),0);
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

    // The list is front-to-back, opposite to SVG paint order.
    const layers=page.locator('#figurePanel .figure-layers');
    const listed=()=>layers.locator('[data-layer-part]').evaluateAll(nodes=>nodes.map(n=>n.dataset.layerPart));
    const paintedOrder=()=>page.locator('#stage [data-figure-plane] > [data-figure-part]').evaluateAll(nodes=>nodes.map(n=>n.dataset.figurePart));
    await click(layers.locator('summary'));
    await click(layers.locator('[data-layer-part="cloth-12:whole"]'));
    const original=await listed(),raised=[...original],i=original.indexOf('cloth-12:whole');
    assert.ok(i>0 && i<original.length-1);
    [raised[i-1],raised[i]]=[raised[i],raised[i-1]];
    await click(layers.getByText('上移一层',{exact:true}));
    assert.deepEqual(await listed(),raised);
    assert.deepEqual(await paintedOrder(),[...raised].reverse());
    await click(page.locator('#undo'));assert.deepEqual(await listed(),original);
    await click(page.locator('#redo'));assert.deepEqual(await listed(),raised);
    const reordered=await save();
    await click(layers.getByText('下移一层',{exact:true}));
    assert.deepEqual(await listed(),original);
    await page.goto('about:blank');
    await open();
    await page.locator('#open').setInputFiles({name:'raised.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(reordered))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.deepEqual(await paintedOrder(),[...raised].reverse());
    await slot('headwear');
    await page.getByLabel('当前穿着',{exact:true}).selectOption('cloth-29');
    await workspace('adjust');
    if(!(await layers.evaluate(el=>el.open)))await click(layers.locator('summary'));
    // Cross the body and hair, then reopen the actual saved project.
    await click(layers.locator('[data-layer-part="cloth-29:whole"]'));
    await click(layers.getByText('后发与头之间',{exact:true}));
    const headLayer=()=>garment('29').evaluate(el=>el.parentElement.dataset.figurePlane);
    assert.equal(await headLayer(),'clothesBackAccessory');
    await click(layers.getByText('置底',{exact:true}));
    assert.equal(await headLayer(),'clothesBack');
    await click(layers.getByText('置顶',{exact:true}));
    assert.equal(await headLayer(),'clothesFront');
    await click(layers.getByText('后发与头之间',{exact:true}));
    const behind=await save();
    assert.equal(behind.figure.edits['cloth-29:whole'].plane,'behindHead');
    await page.locator('#open').setInputFiles({name:'behind.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(behind))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.equal(await headLayer(),'clothesBackAccessory');

    await open('');
    await click(page.locator('#styles [data-style="fronthair_centerpart2"]'));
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
    assert.equal(await strength.inputValue(),'75');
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
    assert.equal(await strength.inputValue(),'75');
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
    assert.equal(await strength.inputValue(),'75');
    await workspace('adjust');
    // Desktop style previews hide handles until the user selects a piece.
    if(!mobile)await click(page.locator('#hairPieces button[aria-pressed="true"]'));
    const handles=key=>page.locator('#stage [data-handles="'+key+'"] polygon');
    await drag(handles('center'),20,15);
    const dragged=await save();
    assert.ok(dragged.edits.fronthair_centerpart2.center.x>0);
    if(mobile){
      // A pinch taking over a live drag preserves both the piece and its redo.
      await click(page.locator('#undo'));
      const prior=await save(),box=await handles('center').boundingBox();
      const finger=(dx,id=1)=>({id,x:box.x+box.width/2+dx,y:box.y+box.height/2});
      await touch('touchStart',[finger(0)]);
      await touch('touchMove',[finger(22)]);
      await page.waitForFunction(x=>document.querySelector('#stage [data-handles="center"] polygon').getBoundingClientRect().x>x+10,box.x);
      await touch('touchStart',[finger(22),finger(90,2)]);
      await touch('touchMove',[finger(-15),finger(100,2)]);
      await page.locator('#resetCamera').waitFor({state:'visible'});
      await touch('touchEnd',[finger(100,2)]);
      await touch('touchMove',[finger(-40)]);
      await touch('touchEnd',[]);
      assert.deepEqual(await save(),prior);
      await click(page.locator('#resetCamera'));
      await click(page.locator('#redo'));
      assert.deepEqual(await save(),dragged);
    }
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
    const step=name=>click(page.locator('#eyeSteps').getByText(name,{exact:true}));
    const noFeature=page.locator('#styles .no-feature');
    assert.equal(await page.locator('#styles button').count(),13);
    const beforeHide=await save();
    await click(noFeature);
    assert.equal((await save()).hideFace,true);
    await step('眉毛');
    await click(page.locator('#restoreFeature'));
    const partial=await save();
    assert.deepEqual(partial.hiddenFeatures,{eyes:true,nose:true,mouth:true,effects:true});
    await click(page.locator('#undo'));
    await step('整合');
    await click(page.locator('#restoreFeature'));
    assert.deepEqual(await save(),beforeHide);
    await click(page.locator('#styles [aria-label="整合 浅笑"]'));
    const smile=await save();
    assert.equal(smile.mouthStyle,'mouth_04');
    await click(page.locator('#undo'));assert.deepEqual(await save(),beforeHide);
    await step('眼睛');
    assert.equal(await page.locator('#styles button').count(),43);
    await step('眼皮');
    await click(page.locator('#styles button').nth(1));
    // Swatch selection keeps the handles out of the way until adjustment.
    assert.equal(await handles('left-lid').count(),0);
    await workspace('adjust');
    const nudges=page.locator('#adjustPart');
    await nudges.locator('select').selectOption('angle');
    await click(nudges.getByRole('button',{name:'顺时针旋转 15 度',exact:true}));
    assert.equal((await save()).edits.eyes_01['left-lid'].angle,15);
    await click(nudges.locator('.reset-axis'));
    assert.equal(await nudges.locator('output').textContent(),'0°');
    await drag(handles('left-lid'),-17,13);
    assert.ok((await save()).edits.eyes_01['left-lid'].x<0);

    // Offscreen cards remain navigable. Switching shelves must cancel old
    // work, and a cached shelf must resume when we scroll to the last card.
    await open('?body=01&outfit=harbor-sailor#hair');
    const initial=await page.evaluate(()=>{
      const select=label=>[...document.querySelectorAll('#categories button')].find(b=>b.textContent===label).click();
      select('组合');select('前发');select('组合');
      const styles='#styles button:not(.artwork-add-card)';
      return [document.querySelectorAll(styles).length,document.querySelectorAll(styles+' > svg').length];
    });
    assert.equal(initial[0],36);
    assert.ok(initial[1]>0 && initial[1]<initial[0]);
    const lastStyle=page.locator('#styles > button:not(.artwork-add-card)').last();
    const checkLast=async()=>{
      await lastStyle.scrollIntoViewIfNeeded();
      await lastStyle.locator('svg').waitFor({state:'visible'});
      assert.equal(await lastStyle.locator(':scope > svg').count(),1);
    };
    await checkLast();
    await click(page.locator('#sections').getByText('五官'));
    await step('眼睛');
    await checkLast();
    await click(lastStyle);
    assert.equal(await lastStyle.getAttribute('aria-pressed'),'true');
    await click(page.locator('#sections').getByText('衣服'));
    await slot('looks');
    const lastOutfit=page.locator('#figureLibrary .look-gallery .outfit-preset').last();
    await lastOutfit.scrollIntoViewIfNeeded();
    await lastOutfit.locator('img[src]').waitFor({state:'attached'});

    // A preset stays the colour target across the adjust tab until we pick a piece.
    await click(page.getByRole('button',{name:'套用晴港水手服',exact:true}));
    const sailor=(await save()).figure;
    await workspace('adjust');
    await workspace('color');
    const rail=page.locator(mobile?'#mobileColors .paint-pieces':'#figurePanel > .figure-parts');
    const whole=rail.getByText(mobile?'整套':'整套配色',{exact:true});
    const swatch=hex=>click(page.locator(mobile?'#mobileColors > .paint-swatches [data-color="'+hex+'"]':'#figurePanel [data-quick-color="'+hex+'"]'));
    assert.equal(await whole.getAttribute('aria-pressed'),'true');
    await swatch('#ceb8f0');
    const lavender=(await save()).figure;
    for(const key of ['cloth-25:whole','cloth-27:left','cloth-27:right'])assert.equal(lavender.edits[key].color,'#ceb8f0');
    for(const key of ['cloth-26:whole','cloth-28:whole','cloth-21:left','cloth-19:right'])assert.notEqual(lavender.edits[key].color,sailor.edits[key].color);
    assert.equal(lavender.edits['cloth-27:left'].regionColors.cuff,lavender.edits['cloth-26:whole'].color);
    await click(page.locator('#undo'));assert.deepEqual((await save()).figure,sailor);
    await click(page.locator('#redo'));assert.deepEqual((await save()).figure,lavender);
    await click(rail.getByText('晴港短褶裙',{exact:true}));
    await swatch('#f7a8c4');
    const skirt=(await save()).figure;
    assert.equal(skirt.edits['cloth-28:whole'].color,'#f7a8c4');
    assert.deepEqual(skirt.edits['cloth-25:whole'],lavender.edits['cloth-25:whole']);
    await click(whole);
    await swatch('#9fe3d2');
    const dyed=await save();
    assert.equal(dyed.figure.edits['cloth-25:whole'].color,'#9fe3d2');
    assert.notEqual(dyed.figure.edits['cloth-28:whole'].color,'#f7a8c4');
    await page.locator('#open').setInputFiles({name:'outfit.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(dyed))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.deepEqual((await save()).figure.edits,dyed.figure.edits);

    await page.goto('about:blank');
    await open('?body=01#hair');
    // Both entry points edit one project-wide overlay, even with flat dye.
    const tail=page.locator('#categories').getByText('发尾',{exact:true});
    const tailLight=page.locator('#gradientRearLight');
    const assertLight=async shown=>{
      assert.equal(await tailLight.isChecked(),shown);
      assert.equal(await page.locator('#rearHairLight').isChecked(),shown);
      assert.equal(await page.locator('#stage #studio-back2 [data-hair-tone]').count(),Number(shown));
    };
    await click(tail);
    await click(page.locator('#styles [data-style="back2_ribbon"]'));
    await workspace('color');
    if(mobile)await click(page.locator('#mobileGradientToggle'));
    await assertLight(true);
    await click(mode('无渐变'));
    assert.ok(await strength.isDisabled());
    const flat=await save();
    await click(page.locator('#gradientRearLightOption'));
    await assertLight(false);
    const noLight=await save();
    assert.deepEqual(noLight,{...flat,rearHairLight:false});
    await click(page.locator('#undo'));await assertLight(true);
    await click(page.locator('#redo'));await assertLight(false);
    await page.locator('#open').setInputFiles({name:'tail.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(noLight))});
    await click(page.locator('#replace [value=open]'));
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    await assertLight(false);
    await click(tail);
    await click(page.locator('#rearHairLightOption'));
    await assertLight(true);

    await page.goto('about:blank');
    await open('?body=01#hair');
    await click(page.locator('#categories').getByText('耳发',{exact:true}));
    await click(page.locator('#styleMode [data-mode=add]'));
    for(const id of ['earhair_03','earhair_05'])await click(page.locator('#styles [data-style="'+id+'"]'));
    await click(page.locator('#sections').getByText('五官'));
    await step('整合');
    await click(page.locator('#styles [aria-label="整合 浅笑"]'));
    const overlay=page.locator('#stage [data-eyes-over-hair]');
    assert.equal(await overlay.count(),1);
    assert.equal(await overlay.locator('mask > use').count(),2);
    assert.ok(await page.locator('#stage #studio-earhair [data-piece^="extra-"]').count()>=2);
    await click(page.locator('#eyeOverlay'));
    assert.equal(await overlay.count(),0);
    await click(page.locator('#eyeOverlay'));
    assert.equal(await overlay.locator(':scope > use').getAttribute('opacity'),'0.4');

    // Compare the live incremental paint with a fresh scene from the same
    // model. No repeated construction of body, paths, masks or filters.
    await page.goto('about:blank');
    await open('?body=01&outfit=harbor-sailor#hair');
    await page.locator('#categories').getByText('前发',{exact:true}).waitFor({state:'visible'});
    const paints=await page.evaluate(async()=>{
      const $=s=>document.querySelector(s);
      const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
      const input=(s,v)=>{
        const el=$(s);el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
      };
      const results=[];
      async function compare(name,edit){
        // Let the initial ResizeObserver and camera overlay settle first.
        await frame();await frame();
        const root=$('[data-preview-character]'),nodes=[...root.querySelectorAll('*')];
        edit();await frame();
        const kept=nodes.every(n=>root.contains(n)),before=root.cloneNode(true);
        $('#tints').dispatchEvent(new Event('change'));
        if(!before.isEqualNode(root)){
          const a=before.outerHTML,b=root.outerHTML;
          let i=0;while(i<a.length && a[i]===b[i])i++;
          throw Error(name+' differs at '+i+': '+a.slice(i-48,i+80)+' vs '+b.slice(i-48,i+80));
        }
        results.push([name,kept]);
      }
      await compare('dye',()=>input('#colorTools input','#237e98'));
      await compare('gradient',()=>input('#gradientStrength',57));
      $('#inkSettings').click();
      input('#inkWidth',1.4);
      await compare('outline',()=>{input('#inkWidth',2.8);input('#inkColor','#563705');});
      $('#inkDone').click();
      [...document.querySelectorAll('#categories button')].find(b=>b.textContent==='高光').click();
      await compare('shine',()=>{input('#hairLightColor','#aabbcc');input('#hairLightOpacity',64);});
      await compare('reset shine',()=>$('#hairLightReset').click());
      return results;
    });
    for(const [name,kept] of paints)assert.ok(kept,name+' kept live SVG nodes');
    const look=await save();
    assert.equal(look.hairColor,'#237e98');
    assert.deepEqual(look.outlineStyles.hair,{width:2.8,color:'#563705'});
    await page.locator('#open').setInputFiles({name:'painted.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(look))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    const reopened=await save();
    assert.equal(reopened.hairColor,look.hairColor);
    assert.deepEqual(reopened.outlineStyles,look.outlineStyles);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch':'mouse','layering, gradients and movement passed');
    await page.close();
  }
}finally{await browser.close();}
