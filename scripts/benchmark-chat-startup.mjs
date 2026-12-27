// Run from the repository root after pnpm build. A new browser context, synthetic rows
// and a local-only route keep personal data, remote services and the normal profile out.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const root=resolve('dist'),origin='https://chat-benchmark.example.invalid';
const bundle=await build({
  bundle:true,write:false,format:'iife',globalName:'fixture',stdin:{resolveDir:process.cwd(),contents:
    "export {readGameChat} from './utils/launcherWidgetReads/gameChat';export {isChatPreviewMessage} from './utils/chatMessageVisibility';"},
});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.on('pageerror',e=>console.error(e.message.slice(0,160)));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),path=resolve(root,'.'+decodeURIComponent(url.pathname));
    if(url.origin!==origin||!path.startsWith(root+sep))return route.abort();
    if(url.pathname==='/fixture')return route.fulfill({contentType:'text/html',body:'<main>local</main>'});
    return route.fulfill({path}).catch(()=>route.abort());
  });
  const seen=[...readFileSync('utils/novemberNotices.ts','utf8').matchAll(/'(sullyos_update_\w+_seen)'/g)].map(m=>m[1]);
  await page.addInitScript(keys=>{
    for(const key of keys)localStorage.setItem(key,'1');
    localStorage.setItem('sullyos_notice_analytics_v1','done');
    // Returning users have already completed the guide. Otherwise its first step opens Settings.
    localStorage.setItem('os_first_use_memory_guide_v1','done');
    localStorage.setItem('os_last_active_char_id','sample');
    localStorage.setItem('sullyos_disclaimer_accepted','true');
    localStorage.setItem('sullyos_deployment_notice_v1_accepted','1');
    const events=window.readEvents=[];
    for(const prototype of [IDBObjectStore.prototype,IDBIndex.prototype]){
      for(const method of ['getAll','getAllKeys','count','openCursor','openKeyCursor']){
        const original=prototype[method];
        prototype[method]=function(...args){
          const store=this.objectStore?.name||this.name, request=original.apply(this,args);
          if(location.pathname==='/fixture'){
            if(method==='getAll'&&store==='messages')request.addEventListener('success',()=>{
              window.maxPage=Math.max(window.maxPage,request.result.length);
            });
            return request;
          }
          if(!['messages','characters','memory_nodes','memory_vectors'].includes(store))return request;
          const start=performance.now(), event={name:[store,this.objectStore?this.name:'',method,args[1]].filter(Boolean).join('/'),ms:0,hits:0};
          if(store==='characters'&&method==='getAll')event.source=new Error().stack;
          if(store==='messages'&&method==='openCursor'&&this.name==='charId')event.sample=args[0]==='sample'||args[0]?.lower==='sample';
          events.push(event);
          request.addEventListener('success',()=>{
            event.hits++;
            event.ms=Math.round(performance.now()-start);
          });
          return request;
        };
      }
    }
  },seen);
  console.log('Browser',browser.version());
  console.log('rows,waterline,pass,method,previewMs,completeMs,maxFrameMs,maxBulkRows');
  await page.goto(origin+'/index.html');
  await page.waitForFunction(async()=>(await indexedDB.databases()).some(db=>db.name==='AetherOS_Data'&&db.version>1));
  await page.waitForTimeout(2200);
  let previous=0;
  for(const size of [30_000,170_000]){
    await page.goto(origin+'/fixture');
    const withVectors=process.argv.includes('--with-vectors');
    await page.evaluate(async({size,previous,withVectors})=>{
      const db=await new Promise((ok,fail)=>{
        const r=indexedDB.open('AetherOS_Data');r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
      });
      for(let from=previous+1;from<=size;from+=1000){
        await new Promise((ok,fail)=>{
          const tx=db.transaction(['messages','characters'],'readwrite');
          tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error);
          if(from===1)tx.objectStore('characters').put({id:'sample',name:'测试',avatar:'',description:'',memories:[],systemPrompt:'',
            memoryPalaceEnabled:withVectors,autoArchiveEnabled:withVectors});
          const store=tx.objectStore('messages');
          for(let i=from;i<Math.min(from+1000,size+1);i++){
            store.put({id:i,charId:'sample',role:i%2?'user':'assistant',content:'这是一条用于测试桌面启动的模拟聊天记录。'.repeat(6)+i,timestamp:1700000000000+i,type:'text'});
          }
        });
      }
      if(withVectors&&!previous){
        for(let from=0;from<10000;from+=500){
          await new Promise((ok,fail)=>{
            const tx=db.transaction(['memory_nodes','memory_vectors'],'readwrite');
            tx.oncomplete=()=>ok();tx.onabort=()=>fail(tx.error);
            for(let i=from;i<from+500;i++){
              const id='test-'+i,charId='sample';
              tx.objectStore('memory_nodes').put({id,charId,content:'模拟记忆 '+i,room:'living_room',tags:[],origin:'extraction',
                importance:5,mood:'neutral',createdAt:1700000000000+i,embedded:true,accessCount:0,lastAccessedAt:1700000000000+i});
              const vector=new Float32Array(1024);vector[i%1024]=1;
              tx.objectStore('memory_vectors').put({memoryId:id,charId,vector:new Uint8Array(vector.buffer),dimensions:1024});
            }
          });
        }
      }
      if(withVectors&&size===170000)localStorage.removeItem('mp_vector_compact_scan_v1');
      db.close();
    },{size,previous,withVectors});
    previous=size;
    console.log('Rows',size);
    await page.goto(origin+'/index.html');
    const unlock=page.getByText('Tap to Unlock',{exact:true});
    await unlock.waitFor({state:'visible'});
    const locked=await page.evaluate(()=>window.readEvents.length);
    await unlock.click({force:true});
    await page.locator('[data-launcher-item]').first().waitFor({state:'attached',timeout:12000});
    await page.waitForTimeout(3000);
    if(withVectors&&size===170000)await page.waitForFunction(()=>window.readEvents.filter(e=>e.name==='memory_vectors/openCursor'&&e.hits===501).length===20);
    assert.ok(await page.locator('[data-launcher-item]').count()>0,'Unexpected navigation during startup');
    const reads=await page.evaluate(()=>window.readEvents);
    console.log('Through lock screen and default launcher',locked,reads.length,reads.map(e=>e.name+'='+e.hits).join(' '));
    assert.ok(!reads.some(e=>e.name==='messages/charId/getAll'||e.name==='messages/getAll'));
    if(withVectors){
      assert.ok(!reads.some(e=>e.name.startsWith('memory_vectors/')&&e.name.includes('getAll')));
      // Cursor fires one additional success event at the end of each batch.
      assert.ok(reads.filter(e=>e.name==='memory_vectors/openCursor').every(e=>e.hits<=501));
    }
    assert.ok(reads.some(e=>e.sample&&e.hits===1),'Default widget should read one row of the large sample');
    if(process.argv.includes('--trace')){
      for(const event of reads.filter(e=>e.source)) {
        console.log(event.source.split('\n').slice(0,9).join('\n'));
      }
      break;
    }
    assert.equal(reads.filter(e=>e.name==='characters/getAll').length,1,'Unexpected duplicate roster read on startup');
    if(process.argv.includes('--startup-only'))continue;
    await page.goto(origin+'/fixture');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    for(const waterline of [0,size-300]){
      for(let pass=1;pass<=(process.argv.includes('--quick')?1:3);pass++){
        for(const method of ['legacy','paged']){
          const run=await page.evaluate(async({method,waterline})=>{
            const db=await new Promise((ok,fail)=>{
              const r=indexedDB.open('AetherOS_Data');r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
            });
            let preview,firstPaint,stats,maxFrame=0,active=true;
            // The shell already runs the story timestamp repair once before mounting home.
            if(method==='paged')await fixture.readGameChat(db,'sample','mobilegame',Number.MAX_SAFE_INTEGER,new AbortController().signal,()=>{});
            const start=performance.now();
            let frame=start;
            const measure=()=>{
              const now=performance.now();
              maxFrame=Math.max(maxFrame,now-frame);frame=now;
              if(active)requestAnimationFrame(measure);
            };
            requestAnimationFrame(measure);
            window.maxPage=0;
            if(method==='legacy'){
              const rows=await new Promise((ok,fail)=>{
                const r=db.transaction('messages').objectStore('messages').index('charId').getAll('sample');
                r.onsuccess=()=>ok(r.result);r.onerror=()=>fail(r.error);
              });
              const msgs=rows.filter(m=>!m.groupId&&m.id>waterline);
              const visible=msgs.filter(fixture.isChatPreviewMessage);
              const interactions=msgs.filter(m=>m.role!=='system');
              stats={msgCount:interactions.length,firstTs:interactions[0].timestamp};
              preview=visible[visible.length-1].content.replace(/\[.*?\]/g,'').trim();
              firstPaint=performance.now()-start;
            }else{
              stats=await fixture.readGameChat(db,'sample','mobilegame',waterline,new AbortController().signal,data=>{
                preview=data.lastMessage;firstPaint=performance.now()-start;
              });
            }
            const finish=performance.now()-start;
            await new Promise(requestAnimationFrame);active=false;
            db.close();
            return {...stats,last:preview.slice(-6),previewMs:Math.round(firstPaint),completeMs:Math.round(finish),maxFrameMs:Math.round(maxFrame),maxPage:window.maxPage};
          },{method,waterline});
          assert.equal(run.msgCount,size-waterline);
          assert.equal(run.firstTs,1700000000001+waterline);
          assert.ok(run.last.endsWith(String(size)));
          if(method==='paged')assert.ok(run.maxPage<=128);
          console.log([size,waterline,pass,method,run.previewMs,run.completeMs,run.maxFrameMs,run.maxPage].join(','));
        }
      }
    }
  }
} finally {
  await browser.close();
}
