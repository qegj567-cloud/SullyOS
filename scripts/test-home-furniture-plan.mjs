// Run with a local Vite server. PLAYWRIGHT_MODULE may point to an installed Playwright.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const base=process.env.HOME_TEST_URL||'http://127.0.0.1:5173';
const out='output/home-furniture-plan';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'msedge',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
const page=await context.newPage();
page.on('pageerror',e=>errors.push(e.message));

async function runPlan(roomPage,id,actions,replyTo){
 return roomPage.evaluate(async({id,actions,replyTo})=>{
  const e=window.__homeEditor,scene=e.getResidentScene(id);
  const {parseHomeReply}=await import('/utils/homeReplyParser.ts');
  const numbers=actions.map(action=>scene.actions.findIndex(a=>a.id===action)+1);
  const reply=parseHomeReply(JSON.stringify({text:'我过去。',actionIds:numbers}),scene);
  let outcome;
  const controller=new AbortController();
  const work=e.performResidentActions(id,reply.actionIds,replyTo,controller.signal).then(value=>{outcome=value;});
  for(let n=0;n<70&&!outcome;n++){
   e.advanceTime(600);
   await new Promise(resolve=>setTimeout(resolve,90));
  }
  if(!outcome){controller.abort();await work;throw Error('model plan did not settle');}
  return {outcome,posture:e.getResidentPosture(id),records:(e.getState().records||[]).filter(r=>r.replyTo===replyTo)};
 },{id,actions,replyTo});
}
try{
 await page.goto(base+'/test/fixtures/room3d-home-social.html?room=living&pair=1',{waitUntil:'domcontentloaded',timeout:120000});
 await page.waitForFunction(()=>window.__homeEditor?.getPresentResidents().length===2,undefined,{timeout:120000});
 await page.locator('.h3-loading').waitFor({state:'hidden',timeout:60000});
 const qualityTip=page.getByRole('button',{name:'知道了',exact:true});
 if(await qualityTip.isVisible())await qualityTip.tap();
 const sofa=await page.evaluate(()=>{
  const e=window.__homeEditor;e.setAutonomy(false);e.summonOwner();e.setViewMode('flat');
  const room=e.getState().rooms[0],item=room.items.find(i=>i.assetId.endsWith('sofa'));
  const points=[e.projectItem(item.id)];
  for(const x of [-1.2,1.2,0])for(const y of [.7,1.1,.45])for(const z of [.35,0,-.35])points.push(e.projectPoint([item.x+x,item.y+y,item.z+z]));
  return {id:item.id,points};
 });
 const choice=page.locator('.h3-interaction [data-action="chibi-sit"][data-id="'+sofa.id+'"]').first();
 for(const point of sofa.points){
  if(point.x<0||point.y<0||point.x>=390||point.y>=844)continue;
  await page.touchscreen.tap(point.x,point.y);
  if(await choice.isVisible())break;
 }
 assert.ok(await choice.isVisible(),'tapping a sofa seat opens the sofa menu');
 await choice.evaluate(button=>button.click());
 const available=await page.evaluate(()=>{
  const e=window.__homeEditor;e.advanceTime(5000);
  return {user:e.getResidentPosture('user'),seats:e.getResidentScene('test-main').actions.filter(a=>a.kind==='sit'&&a.target?.includes('沙发'))};
 });
 assert.equal(available.user,'seated');assert.equal(available.seats.length,1,'only the other sofa seat can be offered to the owner');
 const joined=await runPlan(page,'test-main',[available.seats[0].id],'sofa');
 assert.equal(joined.outcome,'completed');assert.equal(joined.posture,'seated');
 assert.equal(joined.records.length,1);assert.match(joined.records[0].text,/沙发/);
 assert.equal(await page.evaluate(()=>window.__homeEditor.getResidentPosture('user')),'seated');
 await page.screenshot({path:out+'/shared-sofa.png'});
 console.log('Owner joined the user on the other sofa seat.');
 const stand=await page.evaluate(()=>window.__homeEditor.getResidentScene('test-main').actions.find(a=>a.kind==='stand').id);
 assert.equal((await runPlan(page,'test-main',[stand],'stand')).posture,'standing');
 assert.equal(await page.evaluate(()=>{
  const e=window.__homeEditor;e.controlResident('test-main');
  return e.getResidentScene('test-main').actions.length;
 }),0,'manually controlled owner does not offer furniture actions');
 await page.close();

 const bedroom=await context.newPage();
 bedroom.on('pageerror',e=>errors.push(e.message));
 await bedroom.goto(base+'/test/fixtures/room3d-showrooms.html?room=bedroom',{waitUntil:'domcontentloaded'});
 await bedroom.waitForFunction(()=>window.__homeEditor?.getHomeScene().present,undefined,{timeout:120000});
 const actions=await bedroom.evaluate(()=>{
  const scene=window.__homeEditor.getResidentScene('resident');
  return ['sit','sleep'].map(kind=>scene.actions.find(a=>a.kind===kind).id);
 });
 const bed=await runPlan(bedroom,'resident',actions,'bed');
 assert.equal(bed.outcome,'completed',JSON.stringify(bed));assert.equal(bed.posture,'lying');
 assert.ok(bed.records.some(r=>r.text.includes('起身')));assert.ok(bed.records.some(r=>r.text.includes('上床休息')));
 await bedroom.screenshot({path:out+'/in-bed.png'});
 console.log('Seated owner reached the bedroom berth.');
 // The left side is against the wall. Selecting that berth must never teleport
 // across the mattress; the same bed's right side still has a legal approach.
 const wallLayout=await bedroom.evaluate(()=>{
  const home=window.__homeEditor.getState(),room=home.rooms[0],item=room.items.find(i=>i.assetId==='show_bed');
  room.items=[{...item,x:-2.7,z:0,rotation:0}];home.records=[];
  return home;
 });
 await bedroom.addInitScript(layout=>localStorage.setItem('showrooms-qa',JSON.stringify(layout)),wallLayout);
 await bedroom.emulateMedia({reducedMotion:'no-preference'});
 await bedroom.goto(base+'/test/fixtures/room3d-showrooms.html?room=bedroom&blank',{waitUntil:'domcontentloaded'});
 await bedroom.waitForFunction(()=>window.__homeEditor?.getHomeScene().present,undefined,{timeout:120000});
 assert.equal(await bedroom.evaluate(()=>window.__homeEditor.getState().rooms[0].items.find(i=>i.assetId==='show_bed').x),-2.7);
 const berths=await bedroom.evaluate(()=>window.__homeEditor.getResidentScene('resident').actions.filter(a=>a.kind==='sleep').map(a=>a.id));
 const blocked=await runPlan(bedroom,'resident',[berths[0]],'wall');
 assert.equal(blocked.outcome,'unavailable');assert.equal(blocked.posture,'standing');assert.equal(blocked.records.length,0);
 const reached=await runPlan(bedroom,'resident',[berths[1]],'clear');
 assert.equal(reached.outcome,'completed');assert.equal(reached.posture,'lying');
 assert.deepEqual(errors,[]);
 console.log('PASS: shared sofa, seated owner reaches bed, manual owner protected, blocked berth rejected and open berth reached; classic/reduced-motion and animated rig.');
}catch(error){if(!page.isClosed())await page.screenshot({path:out+'/failure.png'});throw error;}
finally{await browser.close();}
