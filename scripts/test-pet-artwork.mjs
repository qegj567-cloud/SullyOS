import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL || 'msedge'});
const origin='https://studio.example.invalid';
const root=resolve('public');
const errors=[];
try{
  for(const mobile of [false,true]){
    const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:880},hasTouch:mobile,isMobile:mobile});
    page.setDefaultTimeout(8000);
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
      if(url.origin!==origin || !path.startsWith(root+sep))return route.abort();
      await route.fulfill({path}).catch(()=>route.abort());
    });
    await page.goto(origin+'/like520/vector-studio/index.html');
    const at=selector=>page.locator(selector);
    const click=selector=>at(selector).evaluate(el=>el.click());
    await at('header:not([inert])').waitFor({timeout:30000,state:'attached'});
    if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    const session=mobile?await page.context().newCDPSession(page):null;
    async function drag(selector,dx,dy,holdMs=0){
      const box=await at(selector).boundingBox();
      const x=box.x+box.width/2,y=box.y+box.height/2;
      const hit=await page.evaluate(([selector,x,y])=>{
        const actual=document.elementFromPoint(x,y);
        if(actual?.closest(selector))return 'ok';
        return {selector,x,y,hit:actual?.outerHTML.slice(0,90),stage:document.querySelector('#stage').getBoundingClientRect().toJSON()};
      },[selector,x,y]);
      assert.equal(hit,'ok',JSON.stringify(hit));
      if(session){
        const send=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
        await send('touchStart',[{x,y}]);
        if(dx || dy)await send('touchMove',[{x:x+dx,y:y+dy}]);
        if(holdMs)await page.waitForTimeout(holdMs);
        await send('touchEnd',[]);
      }else{
        await page.mouse.move(x,y);await page.mouse.down();
        if(dx || dy)await page.mouse.move(x+dx,y+dy,{steps:4});
        if(holdMs)await page.waitForTimeout(holdMs);
        await page.mouse.up();
      }
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    }
    async function upload(key,name='花朵',bitmap=false){
      await click('#openArtwork');
      await at('#artworkType').selectOption(key);
      const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 472 472"><path fill="red" d="M170 145h120v95H170Z"/></svg>';
      const png=bitmap && await page.evaluate(()=>{
        const canvas=document.createElement('canvas');canvas.width=canvas.height=472;
        canvas.getContext('2d').fillRect(226,245,20,6);
        return canvas.toDataURL().split(',')[1];
      });
      await at('#artworkFile').setInputFiles(bitmap
        ?{name:name+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')}
        :{name:name+'.svg',mimeType:'image/svg+xml',buffer:Buffer.from(svg)});
      await at('#artworkDialog').waitFor({state:'hidden'});
      assert.equal(await at('#artworkStatus').textContent(),'');
      await page.evaluate(()=>document.fonts.ready);
      // A style preview keeps the handles hidden until the first tap.
      const hit=at('#stage [data-artwork-hit]');
      if(await hit.count())await (mobile?hit.tap():hit.click());
    }
    async function save(){
      const downloading=page.waitForEvent('download');await click('#save');
      const file=await downloading;
      return JSON.parse(await readFile(await file.path(),'utf8'));
    }
    const image='#stage [data-artwork=fronthair] > image';
    const mount=()=>at(image).getAttribute('transform');
    const box='[data-handles=artwork]';
    await upload('fronthair');
    await at(box+' polygon').waitFor();
    const original=await mount();
    await drag(box+' polygon',26,15);
    const moved=await mount();
    assert.notEqual(moved,original);
    await click('#undo');assert.equal(await mount(),original);
    await click('#redo');assert.equal(await mount(),moved);
    await drag(box+' [data-action=scale]',19,17);
    const scaled=await mount();
    assert.notEqual(scaled,moved);
    const exporting=page.waitForEvent('download');
    await click('#export');
    const svg=await readFile(await (await exporting).path(),'utf8');
    assert.ok(svg.includes(scaled));
    assert.ok(svg.includes('M170 145h120v95H170Z'));
    assert.ok(!svg.includes('data-handles'));
    const saved=await save();
    assert.match(saved.artwork.fronthair.items[0].png,/^data:image\/svg\+xml/);
    await at('#open').setInputFiles({name:'look.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.equal(await mount(),scaled);
    await at('#deleteFigureLayer').click();
    await at('#deleteArtworkDialog [value=cancel]').click();
    assert.equal(await mount(),scaled);
    await at('#deleteFigureLayer').click();
    await at('#deleteArtworkDialog [value=delete]').click();
    await at(image).waitFor({state:'detached'});
    await click('#undo');assert.equal(await mount(),scaled);
    await click('#openArtwork');
    await page.getByText('取下自制贴图',{exact:true}).click();
    assert.equal(await at(image).count(),0);
    await click('#openArtwork');
    await at('#artworkChoices .artwork-item button[aria-pressed]').click();
    assert.equal(await mount(),scaled);
    await upload('fronthair','星星');
    await click('#openArtwork');
    await page.getByLabel('删除「花朵」').click();
    await at('#deleteArtworkDialog [value=delete]').click();
    await at('#artworkDialog form button').click();
    const shelf=(await save()).artwork.fronthair;
    assert.equal(shelf.items.length,1);assert.equal(shelf.selected,0);assert.equal(shelf.items[0].name,'星星');
    for(const key of ['mouth','eyes','back1','hairshine','skin']){
      await upload(key);
      await at(box+' polygon').waitFor();
      const before=await at(box+' polygon').getAttribute('points');
      await drag(box+' [data-action=width]',16,0);
      assert.notEqual(await at(box+' polygon').getAttribute('points'),before,key);
    }
    await upload('mouth','小嘴',true);
    const mouth=()=>at('[data-artwork=mouth] > image').getAttribute('transform');
    const small=await mouth();
    await drag(box+' polygon',12,10);
    assert.notEqual(await mouth(),small);
    const shifted=await mouth();
    await drag(box+' [data-action=scale]',15,10);
    assert.notEqual(await mouth(),shifted);
    await upload('cloth:headwear');
    await at('[data-figure-action=width]').waitFor();
    await drag('[data-figure-part^=cloth-9] > path:first-child',16,16);
    await drag('[data-figure-action=width]',20,0);
    const dressed=(await save()).figure;
    assert.ok(dressed.edits[dressed.clothes.headwear+':whole'].x>0);
    assert.ok(dressed.edits[dressed.clothes.headwear+':whole'].width>100);

    // Exercise the same mobile entry as the pet editor, including cancelled
    // gestures and the two different deletion scopes.
    const card='#personalCloset .closet-entry:first-child .cp-picture';
    const cancel='#deleteArtworkDialog [value=cancel]',confirm='#deleteArtworkDialog [value=delete]';
    const tap=selector=>mobile?at(selector).tap():at(selector).click();
    const closeCloset=()=>tap('#personalCloset .closet-heading form button');
    await tap('.closet-launcher');
    await tap('#personalCloset .cp-tabs button:last-child');
    await drag(card,14,0,650);
    assert.ok(await at(card).isVisible());
    assert.ok(!await at(confirm).isVisible());
    await drag(card,0,0,650);
    await tap(cancel);
    await tap('#personalCloset .cp-action');
    await tap('#personalCloset [data-save]');
    await at(card).waitFor();
    await closeCloset();
    await tap('.closet-outfit');
    await tap('#personalCloset [data-save]');
    const second=at('#personalCloset .closet-entry:nth-child(2)');
    await second.waitFor();
    await drag(card,0,0,650);
    assert.match(await at('#deleteArtworkDialog p').innerText(),/套装.*无法撤销/);
    await tap(cancel);
    assert.ok(await second.isVisible());
    if(mobile)await drag(card,0,0,650);
    else await at(card).click({button:'right'});
    await tap(confirm);
    await second.waitFor({state:'detached'});
    await tap('#personalCloset .cp-tabs button:last-child');
    await drag(card,0,0,650);
    assert.match(await at('#deleteArtworkDialog p').innerText(),/可以撤销/);
    await tap(confirm);
    await at(card).waitFor({state:'detached'});
    await tap('#personalCloset .cp-tabs button:first-child');
    await at(card).waitFor();
    await closeCloset();
    assert.ok(!(await save()).figure.clothes.headwear);
    await click('#undo');
    await tap('.closet-launcher');
    await at(card).waitFor();
    await drag(card,0,0,650);
    assert.match(await at('#deleteArtworkDialog p').innerText(),/单件.*无法撤销/);
    await tap(confirm);
    await at(card).waitFor({state:'detached'});
    await closeCloset();
    assert.equal((await save()).figure.clothes.headwear,dressed.clothes.headwear);
    await click('#openArtwork');
    await at('#artworkType').selectOption('cloth:headwear');
    await page.getByLabel('删除「花朵」').click();
    await at('#deleteArtworkDialog [value=delete]').click();
    await at('#artworkDialog form button').click();
    const {figure}=await save();
    assert.ok(!Object.values(figure.edits).some(edit=>edit.garmentArt));
    assert.ok(!figure.clothes.headwear);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch passed':'mouse passed');
    await page.close();
  }
}finally{await browser.close();}
