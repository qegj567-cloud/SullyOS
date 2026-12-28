// pnpm node scripts/test-dream.mjs (set PLAYWRIGHT_MODULE if needed).
import {createServer} from 'vite';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = 'http://127.0.0.1:5199';
const output = 'output/dream-station';
await mkdir(output, {recursive:true});
process.env.VITE_HIDE_BUILD_BADGE='1';
const server=await createServer({server:{host:'127.0.0.1',port:5199,strictPort:true,hmr:false,watch:null},logLevel:'error'});
let browser;
try {
    await server.listen();
    browser = await chromium.launch({channel:'msedge',headless:true, args:['--no-proxy-server','--disable-gpu']});
    const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'});
    page.setDefaultTimeout(25000);
    const errors=[];
    page.on('pageerror', e=>{errors.push(e.message);console.error(e)});
    const messages=[];
    page.on('console', m=>{if(m.type()==='error') messages.push(m.text().slice(0,400))});
    await page.route('**/*', r => new URL(r.request().url()).origin===base ? r.continue() :
        r.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'}));
    await page.goto(base+'/test/fixtures/dream.html',{waitUntil:'domcontentloaded',timeout:90000});
    const click = name => page.getByRole('button',{name}).first().click();
    const shot = async name => {
        await page.waitForTimeout(150);
        await page.screenshot({path:output+'/'+name+'.png'});
    };
    await page.locator('.dream-lobby').waitFor({timeout:60000});
    await shot('cats');
    await click('梦境规则');
    await shot('rules');
    await click('明白了');
    await click('梦的失物招领');
    await shot('lobby');
    await page.evaluate(()=>{document.body.dataset.hold='1'});
    await click('走进 TA 的梦');
    await page.locator('.dt-wait').waitFor();
    await shot('loading');
    await page.evaluate(()=>{
        delete document.body.dataset.hold;
        window.dispatchEvent(new Event('dream-fixture-resume'));
    });
    await page.locator('.dream-stage').waitFor({timeout:60000}).catch(async error=>{
        console.error(await page.evaluate(()=>[document.body.innerText.slice(0,350), document.body.dataset.request]), messages.slice(-4));
        throw error;
    });
    const type = await page.locator('body').getAttribute('data-request');
    assert.ok(['loop','nested','crosstalk','reflection','rewind','vanish','eclipse'].includes(type));
    // 比较演出本身，不比较每次挂载生成的 SVG 引用编号，也不依赖画面动画的采样时刻。
    async function readDream() {
        const stage = page.locator('.dream-stage');
        await stage.waitFor();
        assert.equal(await stage.locator('.dp-eclipse').count(),type==='eclipse'?1:0);
        const frames = [];
        for(let n=1;n<=16;n++) {
            if(n===2) await stage.locator('.dream-paper').click();
            else if(n>2) await click('下一片');
            assert.equal(await stage.locator('.dream-compose > *').count(),n);
            frames.push(await stage.evaluate(el=>{
                const piece = el.querySelector('.dream-compose > :last-child');
                const scene = el.querySelector('.ds-frame[data-current=true]');
                return {world:el.dataset.world, theme:el.dataset.theme, paper:el.dataset.paper,
                    sky:el.style.cssText, scene:scene.dataset.scene,
                    figure:piece.className, layout:piece.style.cssText, text:piece.textContent};
            }));
        }
        return frames;
    }
    const firstDream = await readDream();
    // 每个短词的主字要完整留在手机内。影子可以越过边缘。
    const effects = new Set();
    async function recordEffect() {
        const focus = page.locator('.dream-focus').last();
        const name = await focus.evaluate(el=>el.closest('.dream-panel').classList[1]);
        if(effects.has(name)) return;
        await page.waitForTimeout(80);
        const box = await focus.locator('.dt-snips').boundingBox();
        assert.ok(box && box.x >= 0 && box.x+box.width<=390, name+' 主字被裁掉');
        const y=Math.min(844-234,Math.max(0,Math.round(box.y+box.height/2)-117));
        await page.screenshot({path:output+'/'+name+'.png',clip:{x:0,y,width:390,height:234}});
        effects.add(name);
    }
    const worlds = new Set();
    const nightLeads = new Set();
    async function checkOpening(world) {
        if(world==='night') {
            const figure = await page.locator('.dream-panel').first().getAttribute('class');
            assert.ok(!nightLeads.has(figure),'同一种底色，开场应该轮换');
            nightLeads.add(figure);
            await shot('night-visit-'+nightLeads.size);
        }
    }
    async function readSample() {
        const world = await page.locator('.dream-stage').getAttribute('data-world');
        assert.ok(world && !worlds.has(world), '同一轮不重复 '+world);
        worlds.add(world);
        const paper = page.locator('.dream-paper');
        assert.equal(await page.locator('.dream-compose > *').count(),1);
        assert.equal(await paper.getByText('环线').count(),0);
        await paper.click();
        await click('下一片');
        await checkOpening(world);
        await shot(world);
        await recordEffect();
        for (let n=4;n<=16;n++) {
            await click('下一片');
            if (n===8 || n===14) await shot(world+'-'+n);
            if ([5,8,10,12,14].includes(n)) await recordEffect();
        }
        assert.equal(await page.locator('.dream-compose > *').count(),16);
        assert.ok(await paper.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    await page.evaluate(()=>{document.body.dataset.failWrite='1'});
    await click('醒来');
    await page.waitForFunction(()=>document.body.dataset.toast?.includes('没能保存'));
    assert.equal(await page.evaluate(()=>localStorage.getItem('os_dream_collection')),null);
    await page.evaluate(()=>{
        const write=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value) {
            if (key==='os_dream_collection') {
                Storage.prototype.setItem=write;
                throw Error('模拟收藏册写入失败');
            }
            write.call(this,key,value);
        };
    });
    await click('醒来');
    await click('收藏册没能保存');
    await page.locator('.bp-reward img').evaluate(img=>img.decode());
    await shot('end');
    const collection = ()=>page.evaluate(()=>JSON.parse(localStorage.getItem('os_dream_collection')));
    assert.equal((await collection())[type].count,1);
    assert.equal(await page.locator('output').getAttribute('data-logs'),'3');
    assert.equal(await page.locator('output').getAttribute('data-buffs'),'1');
    const saved = JSON.parse(await page.locator('output').getAttribute('data-printing'));
    assert.equal(saved.world,firstDream[0].world);
    assert.equal(saved.theme,type);
    assert.equal(saved.route[0],firstDream[0].scene);
    assert.equal(firstDream[1].figure,'dream-panel dream-'+saved.lead);
    await click('去看看');
    await page.locator('.bp-wall').waitFor();
    assert.equal(await page.locator('[data-plate]').count(),1);
    assert.equal(await page.locator('.bp-wall [data-plate]').getAttribute('data-plate'),type);
    const reward=await page.locator(`[data-plate="${type}"] img`).getAttribute('alt');
    await shot('album');
    await click(reward);
    await page.locator('.bp-large img').evaluate(img=>img.decode());
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getByRole('button',{name:'上一张'}).count(),0);
    assert.equal(await page.locator('.bp-large img').getAttribute('alt'),reward);
    await click('返回全览');
    assert.equal((await collection())[type].count,1);
    await click('喵梦盲盒');
    await page.getByText('小小梦境 · 喵梦盲盒',{exact:true}).first().waitFor();
    await click('返回');
    await click('再看一遍');
    assert.deepEqual(await readDream(),firstDream,'重看保留首次排版和分镜');
    await click('醒来');
    await click('换个系列');
    await click('梦的残页');
    await click('去夏天的末班车');
    assert.deepEqual(await readDream(),firstDream,'从残页打开也保留首次排版和分镜');
    await click('醒来');
    assert.equal(await page.locator('body').getAttribute('data-request-count'),'1');
    assert.equal(await page.locator('output').getAttribute('data-logs'),'3');
    assert.equal(await page.locator('output').getAttribute('data-buffs'),'1');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await click('再看一遍');
    await click('下一片');
    await click('下一片');
    await page.waitForTimeout(1350);
    await shot('motion');
    await page.emulateMedia({reducedMotion:'reduce'});
    await click('醒来');
    assert.equal((await collection())[type].count,1);
    await click('换个系列');
    await click('喵梦盲盒');
    await click('走进 TA 的梦');
    await click('少管我');
    await page.getByText(/^(轻触，)?醒来$/).first().waitFor();
    assert.equal(await page.locator('.dream-stage').count(),0);
    await page.getByText(/^(轻触，)?醒来$/).first().click();
    assert.equal(Object.keys(await collection()).length,2);
    await click('换个系列');
    await click('梦的残页');
    await shot('archive');
    // 直接重看隐藏款存档，日影只随阅读移动，不再发放物品。
    await click('星期三的影子');
    const shadow=()=>page.locator('.dp-eclipse').evaluate(el=>parseFloat(el.style.getPropertyValue('--shadow')));
    assert.ok(await shadow()<0);
    await shot('eclipse-start');
    for (let n=2;n<=16;n++) {
        await click('下一片');
        if(n===3) await shot('eclipse');
        if(n===8 || n===9) {
            if(await shadow()===0) await shot('eclipse-ring');
        }
    }
    assert.ok(await shadow()>0);
    await shot('eclipse-last');
    await click('醒来');
    assert.equal(Object.values(await collection()).reduce((sum,item)=>sum+item.count,0),2);
    await click('换个系列');
    await click('梦的残页');
    await click('旧日潮汐');
    await click('醒来');
    assert.equal(await page.locator('output').getAttribute('data-logs'),'4');
    assert.equal(await page.locator('output').getAttribute('data-buffs'),'2');
    for(const [width,height] of [[320,568],[760,370]]){
        await page.setViewportSize({width,height});
        await click('换个系列');
        await click('梦的失物招领');
        await shot('lobby-'+width);
        assert.ok(await page.locator('.dream-enter').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
        await click('梦的残页');
        await click('星期三的影子');
        await click('下一片');
        await click('下一片');
        await shot('panel-'+width);
        assert.ok(await page.locator('.dream-paper').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await click('醒来');
    }
    // 前两次分别领了失物、小猫。重放不占次数，第三次醒来后换系列仍然封顶。
    await page.setViewportSize({width:390,height:844});
    await click('再做一个梦');
    await click('少管我');
    await page.locator('.dream-stage').waitFor();
    await click('醒来');
    await click('换个系列');
    await click('喵梦盲盒');
    await click('走进 TA 的梦');
    await page.getByText('好吧，明天见').waitFor();
    assert.equal(await page.locator('output').getAttribute('data-logs'),'5');
    assert.equal(Object.values(await collection()).reduce((sum,item)=>sum+item.count,0),3);
    // 每种收集进度只呈现已有画作，包括空册和跳号收集。
    await click('好吧，明天见');
    const plates = ['loop','reflection','rewind','nested','crosstalk','vanish','eclipse'];
    for (let n=0;n<=plates.length;n++) {
        const keys = n===2 ? ['reflection','vanish'] : plates.slice(0,n);
        const entries = Object.fromEntries(keys.map((k,i)=>[k,{firstAt:1,count:i+1}]));
        await page.evaluate(data=>localStorage.setItem('os_dream_collection',JSON.stringify(data)),entries);
        await click('返回'); // 排演页重新挂载剧场，读取新收藏
        await click('梦的失物招领');
        await click('盲盒收藏册');
        await page.locator('.bp-album').waitFor();
        await page.locator('.bp-wall img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
        assert.deepEqual(await page.locator('[data-plate]').evaluateAll(btns=>btns.map(b=>b.dataset.plate)),keys);
        assert.equal(await page.locator('.bp-album img').count(),n);
        await shot(n===0 ? 'album-empty' : n===7 ? 'album-all' : 'album-count-'+n);
        if (n<7) {
            assert.equal(await page.getByText('食光怀表').count(),0);
            if (n===0) await page.locator('.bp-empty').waitFor();
            if (n===2) {
                await click('双生手镜');
                for(const title of ['透明橡皮','双生手镜']) {
                    await click('下一张');
                    assert.equal(await page.locator('.bp-large img').getAttribute('alt'),title);
                }
                await click('返回全览');
            }
            await click('返回');
        } else {
            for(const [width,height] of [[320,568],[760,370],[390,844]]) {
                await page.setViewportSize({width,height});
                await shot('album-'+width);
                assert.ok(await page.locator('.bp-wall button').evaluateAll(buttons=>buttons.every(btn=>{
                    const r=btn.getBoundingClientRect();
                    return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight &&
                        document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===btn;
                })));
            }
            await click('食光怀表');
            await shot('album-hidden');
            await page.setViewportSize({width:760,height:370});
            await shot('album-wide');
            await page.setViewportSize({width:390,height:844});
            const box = await page.locator('.bp-large').boundingBox();
            await page.mouse.move(box.x+box.width*.8,box.y+box.height/2);
            await page.mouse.down();
            await page.mouse.move(box.x+box.width*.2,box.y+box.height/2,{steps:6});
            await page.mouse.up();
            await page.locator('.bp-large img[alt="莫比乌斯环车票"]').waitFor();
            await click('上一张');
            await click('下一张');
            assert.equal(await page.locator('.bp-large img').getAttribute('alt'),'莫比乌斯环车票');
            await click('返回全览');
            await page.locator('.bp-wall').waitFor();
        }
        assert.deepEqual(await collection(),entries);
    }
    // 排演页用独立样张覆盖六种底色、十二种拼贴和三幅夜色开场。
    await page.goto(base+'/test/fixtures/dream.html?scenes#layout-0',{waitUntil:'domcontentloaded'});
    for(let n=0;n<8;n++) {
        await page.evaluate(hash=>location.hash=hash,'layout-'+n);
        const sample=page.locator('[data-sample="'+n+'"] .dream-stage');
        await sample.waitFor({timeout:60000});
        if(n<6) await readSample();
        else {
            await click('下一片');
            await click('下一片');
            await checkOpening(await sample.getAttribute('data-world'));
        }
    }
    assert.equal(worlds.size,6);
    assert.equal(nightLeads.size,3);
    // 让两种主景都走一遍。缩减动效下，上一幕要退出而不是在新景下面一直叠着。
    const seen = new Set();
    for (const n of [0,1]) for (const theme of ['loop','reflection','rewind','nested','crosstalk','vanish','eclipse']) {
        await page.evaluate(hash=>location.hash=hash,theme+'-'+n);
        const stage=page.locator('.dt-shell:not([data-sample]) .dream-stage[data-theme="'+theme+'"]');
        await stage.waitFor({timeout:60000});
        const frame=stage.locator('.ds-frame[data-current=true]');
        seen.add(await frame.getAttribute('data-scene'));
        await click('下一片');
        await click('下一片');
        await shot(theme+'-'+n);
        assert.equal(await stage.locator('.ds-frame').count(),1);
        await click('下一片');
        assert.equal(await stage.locator('.ds-frame[data-current=true]').count(),1);
        assert.equal(await stage.locator('.ds-frame[data-current=false]').isVisible(),false);
        assert.equal(await stage.locator('.ds-pane').count(),1);
        assert.equal(await stage.locator('.dream-compose > *').count(),4);
    }
    assert.equal(seen.size,14);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>location.hash='nested-0');
    const moving=page.locator('.dream-stage[data-theme=nested]');
    await moving.waitFor();
    // 一帧推进一次，刻意在第二幕还没完全亮起来时进入第三幕。
    const rapid = await moving.evaluate(async stage=>{
        const frame = () => stage.querySelector('.ds-frame[data-current=true]');
        const glass = stage.querySelector('.ds-pane');
        const sky = stage.querySelector('.st-sky');
        const paper = stage.querySelector('.dream-paper');
        const brightness = el => {
            if(!el.isConnected || getComputedStyle(el).visibility==='hidden') return 0;
            return Number(getComputedStyle(el).opacity) * Number(getComputedStyle(el.querySelector('.ds-shot') || el).opacity);
        };
        const issues=[];
        for(let n=2;n<=8;n++) {
            const before=frame();
            const light=brightness(before);
            paper.click();
            await new Promise(requestAnimationFrame);
            if(!frame() || sky!==stage.querySelector('.st-sky') || glass!==stage.querySelector('.ds-pane')) {
                issues.push('背景被清空或重新挂载 '+n);
                break;
            }
            if(n!==4 && n!==7 && frame()!==before) issues.push('同一幕重新挂载 '+n);
            if(frame()!==before && brightness(before)>light+.12) issues.push('上一幕突然变亮 '+n);
            if(stage.getAnimations({subtree:true}).some(a=>a.effect?.getTiming().iterations===Infinity)) {
                issues.push('播放中有无限动画 '+n);
            }
        }
        return issues;
    });
    assert.deepEqual(rapid,[]);
    await page.waitForTimeout(1600);
    await shot('through-glass');
    assert.equal(await page.locator('.ds-frame[data-current=false]').isVisible(),false);
    assert.equal(await page.locator('.ds-frame[data-current=true]').isVisible(),true);
    assert.equal(await page.locator('.dream-compose > *').count(),8);
    assert.deepEqual(errors,[]);
    assert.ok(messages.some(s=>s.includes('模拟残页写入失败')),messages.join('\n'));
    assert.ok(messages.some(s=>s.includes('模拟收藏册写入失败')),messages.join('\n'));
    assert.deepEqual(messages.filter(m=>!m.includes('模拟残页写入失败')&&!m.includes('模拟收藏册写入失败')),[]);
    // 同一段原稿、同一阅读位置，把六次实屏并排放在一起检查。
    const sheet = await browser.newPage({viewport:{width:1194,height:1706}});
    await sheet.setContent('<style>body{margin:6px;display:grid;grid-template-columns:repeat(3,390px);gap:6px;background:#090a10}</style>'+
        ['night','paper','tide','cinema','bloom','static'].map(w=>'<img width="390" height="844" src="'+base+'/'+output+'/'+w+'.png">').join(''));
    assert.ok(await sheet.locator('img').evaluateAll(images=>images.every(i=>i.naturalWidth===390)));
    await sheet.screenshot({path:output+'/six.png'});
    assert.equal(effects.size,12);
    await sheet.setViewportSize({width:1194,height:966});
    await sheet.setContent('<style>body{margin:6px;display:grid;grid-template-columns:repeat(3,390px);gap:6px;background:#090a10}</style>'+
        [...effects].sort().map(w=>'<img width="390" height="234" src="'+base+'/'+output+'/'+w+'.png">').join(''));
    assert.ok(await sheet.locator('img').evaluateAll(images=>images.every(i=>i.naturalWidth===390)));
    await sheet.screenshot({path:output+'/effects.png'});
    await sheet.setViewportSize({width:1194,height:856});
    for (const [name,shots] of [['same-world',['night-visit-1','night-visit-2','night-visit-3']],
        ['eclipse-sequence',['eclipse-start','eclipse-ring','eclipse-last']],
        ['lamps',['reflection-0','vanish-0','nested-1']],['glass',['loop-0','nested-0','rewind-0']]]) {
        await sheet.setContent('<style>body{margin:6px;display:flex;gap:6px;background:#090a10}</style>'+
            shots.map(w=>'<img width="390" height="844" src="'+base+'/'+output+'/'+w+'.png">').join(''));
        assert.ok(await sheet.locator('img').evaluateAll(images=>images.every(i=>i.naturalWidth===390)));
        await sheet.screenshot({path:output+'/'+name+'.png'});
    }
    console.log('Passed seven bookplates, fourteen scenes, eclipse, three different openings, dream series, six layouts, replay, rewards, archive and narrow layouts.');
} finally {
    await browser?.close();
    await server.close();
}
