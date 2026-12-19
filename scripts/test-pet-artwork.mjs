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

    // Add a whole outfit from the gallery, including two images that share
    // the coat slot. Applying the batch must create exactly one undo step.
    const slot=key=>tap('[data-clothing-slot="'+key+'"]');
    const add='#figureLibrary .wardrobe-gallery .artwork-add-card';
    const look='#figureLibrary [data-import-set]';
    await slot('looks');
    await tap(add);
    assert.equal(await at('[data-artwork-kind=clothes]').getAttribute('aria-pressed'),'true');
    await at('#artworkSetName').fill('星光');
    await at('#artworkSetFiles').setInputFiles(['外套','上装','下装'].map((name,i)=>({
      name:name+'.svg',mimeType:'image/svg+xml',
      buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 472 472"><path fill="skyblue" d="M175 '+(280+i*25)+'h110v36h-110Z"/></svg>')
    })));
    await at('#artworkSetApply:enabled').waitFor();
    assert.deepEqual(await at('#artworkLayers select').evaluateAll(nodes=>nodes.map(n=>n.value)),['cloth:outer','cloth:coat','cloth:bottom']);
    await tap('#artworkSetApply');
    await at(look+'[aria-pressed=true] .import-badge').waitFor();
    await click('#undo');
    assert.equal(await at(look).count(),0);
    await click('#redo');
    await at(look+' img[src]').evaluate(image=>image.decode());
    for(const key of ['coat','outer','bottom']){
      await slot(key);
      const badge=at('#figureLibrary [data-garment][aria-pressed=true] .import-badge');
      await badge.waitFor();
      assert.ok(await badge.evaluate(node=>{
        const parent=node.parentElement,box=parent.getBoundingClientRect(),tag=node.getBoundingClientRect();
        return Math.abs(box.right-tag.right)<7 && Math.abs(box.bottom-tag.bottom)<7 &&
          parent.querySelector('.worn-mark').getBoundingClientRect().bottom<=tag.top;
      }));
      await tap(add);
      assert.equal(await at('#artworkType').inputValue(),'cloth:'+key);
      await tap('#artworkDialog form button');
    }
    await slot('looks');
    await tap('#figureLibrary .clear-all-clothes');
    await tap('[data-look-filter=imports]');
    await tap(look);
    const imported=await save();
    assert.equal(imported.figure.clothes.coat.length,2);
    assert.ok(imported.figure.clothes.bottom.startsWith('cloth-9'));
    const jacket=imported.figure.clothes.coat[1];
    const texture=await page.evaluate(async()=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=472;
      canvas.getContext('2d').fillRect(175,280,110,36);
      const {partImage}=await import('./partImages.js');
      return partImage(await new Promise(resolve=>canvas.toBlob(resolve)));
    });
    Object.assign(imported.figure.edits[jacket+':whole'],{x:12,y:-6,angle:17,width:118,height:94,flipX:true,texture});
    await at('#open').setInputFiles({name:'outfit.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(imported))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.deepEqual((await save()).figure.clothes,imported.figure.clothes);

    // Sharing exports only the chosen layers. A fresh project should receive
    // new IDs but keep each image's adjusted position, scale and rotation.
    const matrix=id=>at('#stage [data-figure-part="'+id+':whole"]').evaluate(g=>{
      const {a,b,c,d,e,f}=g.transform.baseVal.consolidate().matrix;
      return [a,b,c,d,e,f];
    });
    const placement=await matrix(jacket);
    await click('#openArtwork');
    await tap('#artworkPacks summary');
    async function share(label){
      const result=page.waitForEvent('download');
      await tap('#artworkPackList button[aria-label="'+label+'"]');
      return readFile(await (await result).path());
    }
    const pack=await share('分享整套衣服「星光」'),singlePack=await share('分享外套「外套」');
    const savedLayers=JSON.parse(pack).layers;
    assert.deepEqual(savedLayers.map(l=>l.key),['cloth:outer','cloth:coat','cloth:bottom']);
    assert.deepEqual(savedLayers[0],JSON.parse(singlePack).layers[0]);
    assert.ok(!pack.includes(jacket));
    await page.goto(origin+'/like520/vector-studio/index.html?body=01#clothes');
    await at('header:not([inert])').waitFor({timeout:30000,state:'attached'});
    if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    await slot('looks');assert.equal(await at(look).count(),0);
    await tap(add);
    await at('#artworkPackFile').setInputFiles({name:'pack.json',mimeType:'application/json',buffer:pack});
    await at(look+'[aria-pressed=true]').waitFor();
    const restored=(await save()).figure;
    assert.equal(restored.clothes.coat.length,2);
    const restoredJacket=restored.clothes.coat[1];
    assert.notEqual(restoredJacket,jacket);
    assert.equal(restored.edits[restoredJacket+':whole'].texture,texture);
    const actual=await matrix(restoredJacket);
    assert.ok(placement.every((value,i)=>Math.abs(value-actual[i])<.001));
    // A recipient only needs the downloaded file. Test two different front
    // pieces with one crown, including restore, swapping, and failed imports.
    async function blank(){
      await page.goto(origin+'/like520/vector-studio/index.html?body=01&fixture=artwork#hairstyles');
      await at('header:not([inert])').waitFor({timeout:30000,state:'attached'});
      if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    }
    await blank();
    const hairCard='#styles [data-import-set]',front='#stage [data-artwork="fronthair"] > image';
    await tap('#styles .artwork-add-card');
    assert.equal(await at('[data-artwork-kind=hair]').getAttribute('aria-pressed'),'true');
    await at('#artworkSetName').fill('小星星');
    await at('#artworkSetFiles').setInputFiles(['前发左','头顶','前发右'].map((name,i)=>({
      name:name+'.svg',mimeType:'image/svg+xml',
      buffer:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 472 472"><circle cx="'+(148+80*i)+'" cy="'+(i===1?115:190)+'" r="26" fill="#8ac"/></svg>')
    })));
    await at('#artworkSetApply:enabled').waitFor();
    assert.deepEqual(await at('#artworkLayers select').evaluateAll(nodes=>nodes.map(n=>n.value)),['fronthair','back1','fronthair']);
    await tap('#artworkSetApply');
    await at(hairCard+'[aria-pressed=true] .import-badge').waitFor();
    assert.equal(await at(front).count(),2);
    assert.equal(await at('#stage [data-artwork="back1"] > image').count(),1);
    await click('#undo');assert.equal(await at(front).count(),0);
    await click('#redo');assert.equal(await at(front).count(),2);
    const full=await save();
    await click('#openArtwork');
    await tap('#artworkPacks summary');
    const hairPack=await share('分享整套发型「小星星」');
    assert.deepEqual(JSON.parse(hairPack).layers.map(x=>x.key),['fronthair','back1','fronthair']);
    assert.ok(!hairPack.includes(full.artwork.fronthair.items[0].setId));
    await at('#artworkDialog form button').evaluate(el=>el.click());
    await page.reload();await at('header:not([inert])').waitFor({state:'attached'});
    if(mobile)await page.addStyleTag({path:'components/desktopPet/studioTide.css'});
    await click('#openArtwork');
    const install=buffer=>at('#artworkPackFile').setInputFiles({name:'abc.json',mimeType:'application/json',buffer});
    const bad=JSON.parse(hairPack);bad.layers[2].png='https://invalid.example/image.png';
    await install(Buffer.from(JSON.stringify(bad)));
    await at('#artworkPackStatus').filter({hasText:'无法读取'}).waitFor();
    assert.equal(await at(front).count(),0);
    await install(hairPack);await at('#artworkDialog').waitFor({state:'hidden'});
    assert.equal(await at(front).count(),2);
    const reopened=await save();
    assert.notEqual(reopened.artwork.fronthair.items[0].setId,full.artwork.fronthair.items[0].setId);
    assert.deepEqual(reopened.artwork.fronthair.items.map(x=>x.mount),full.artwork.fronthair.items.map(x=>x.mount));
    await at('#open').setInputFiles({name:'work.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(reopened))});
    await page.waitForFunction(()=>document.querySelector('#status').textContent==='已打开作品');
    assert.equal(await at(front).count(),2);
    const tab=name=>at('#categories button').getByText(name,{exact:true}).evaluate(node=>node.click());
    await tab('前发');
    assert.equal(await at('#styles .artwork-choice .import-badge').count(),2);
    await tap('#styles [data-import-index="0"]');assert.equal(await at(front).count(),1);
    await tab('组合');await tap(hairCard);assert.equal(await at(front).count(),2);
    await tab('头顶');assert.equal(await at('#styles .artwork-choice .import-badge').count(),1);
    assert.deepEqual(errors,[]);
    console.log(mobile?'touch passed':'mouse passed');
    await page.close();
  }
}finally{await browser.close();}
