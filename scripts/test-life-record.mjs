import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TIME_CONTRACT_URL || 'http://127.0.0.1:5198';
const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge'});
try {
    const page = await browser.newPage({viewport:{width:320,height:800}, serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
    await page.goto(base + '/test/fixtures/contract-studio.html');
    await page.locator('#studio-view').waitFor({timeout:120000});
    await page.getByLabel('搜索角色').waitFor({timeout:120000});
    const {today, yesterday, tomorrow} = await page.evaluate(async () => {
        const {DB,openDB} = await import('/utils/db.ts');
        const {getLocalDateKey,addLocalDays} = await import('/utils/localDate.ts');
        await DB.deleteLifeRecord('demo-period-1');
        const database = await openDB();
        await new Promise((resolve,reject) => {
            const tx = database.transaction('tasks','readwrite');
            const store = tx.objectStore('tasks');
            for (let i=0;i<120;i++) store.put({id:'page-'+i, title:'历史待办'+i, supervisorId:'',pactKind:'personal',createdAt:i,isCompleted:true});
            tx.oncomplete = resolve;
            tx.onabort = () => reject(tx.error);
        });
        const today = getLocalDateKey();
        const yesterday = addLocalDays(today,-1);
        await DB.saveLifeRecords(Array.from({length:2000}, (_,i) => ({
            id:'water-'+i,module:'water',kind:'drink',date:addLocalDays(today,-1-i%365),
            timestamp:i,payload:{amountMl:200},recordedBy:'user',reviewStatus:'confirmed',
        })));
        return {today, yesterday, tomorrow:addLocalDays(today,1)};
    });
    const button = name => page.getByRole('button',{name,exact:true});
    const tab = name => page.getByRole('tablist',{name:'生活记录分册'}).getByRole('button',{name,exact:true});
    await page.locator('#studio-view').selectOption('life');
    await tab('饮食').click();
    const topInsets = await page.locator('.sully-life-folio > header').evaluate(header => {
        const parent = header.parentElement;
        try {
            return ['47px','0px'].map(inset => {
                parent.style.setProperty('--chrome-top', inset);
                return getComputedStyle(header).paddingTop;
            });
        } finally { parent.style.removeProperty('--chrome-top'); }
    });
    assert.deepEqual(topInsets, ['47px','0px']);
    const tools = page.locator('.lf-meal-tools');
    const sizes = await tools.locator('button').evaluateAll(nodes=>nodes.map(el=>({y:el.offsetTop,height:el.offsetHeight,width:el.offsetWidth})));
    assert.equal(sizes.length,3);
    assert(sizes.every(size=>size.y===sizes[0].y && size.height<=44 && size.height>=36));
    await page.evaluate(() => {
        const original = IDBObjectStore.prototype.getAll;
        window.diaryHistoryReads = 0;
        IDBObjectStore.prototype.getAll = function (...args) {
            if (['life_records','med_plans','bank_transactions','tasks','workout_routines'].includes(this.name)) window.diaryHistoryReads++;
            return original.apply(this, args);
        };
    });
    await page.getByLabel('餐食内容').fill('手写早餐回归');
    await button('直接记下').click();
    await page.getByText('手写早餐回归',{exact:true}).last().waitFor();
    assert.equal(await page.evaluate(() => window.diaryHistoryReads),0);
    const compressedMeal = await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 1920;
        canvas.height = 1080;
        const ctx = canvas.getContext('2d');
        const pixels = ctx.createImageData(canvas.width, canvas.height);
        for (let i = 0; i < pixels.data.length; i += 4) {
            pixels.data[i] = (i >> 3) % 255;
            pixels.data[i + 1] = (i >> 9) % 255;
            pixels.data[i + 2] = i % 255;
            pixels.data[i + 3] = 255;
        }
        ctx.putImageData(pixels, 0, 0);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        const transfer = new DataTransfer();
        transfer.items.add(new File([png], 'meal.png', {type:'image/png'}));
        const [, input] = document.querySelectorAll('.lf-meal-tools ~ input[type=file]');
        input.files = transfer.files;
        input.dispatchEvent(new Event('change',{bubbles:true}));
        return png.size;
    });
    await page.getByAltText('餐食配图', {exact:true}).waitFor();
    await page.getByLabel('餐食内容').fill('压缩餐食照片回归');
    await button('直接记下').click();
    await page.getByText('压缩餐食照片回归', {exact:true}).last().waitFor();
    const photo = await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const { getBlobForRef } = await import('/utils/blobRef.ts');
        const row = (await DB.getAllLifeRecords()).find(rec => rec.payload.text === '压缩餐食照片回归');
        const blob = await getBlobForRef(row.photoRef);
        const bitmap = await createImageBitmap(blob);
        const result = { width:bitmap.width, height:bitmap.height, bytes:blob.size, type:blob.type, ref:row.photoRef };
        bitmap.close();
        return result;
    });
    assert.match(photo.ref, /^blobref:/);
    assert.equal(photo.type, 'image/jpeg');
    assert.deepEqual([photo.width,photo.height], [960,540]);
    assert(photo.bytes < compressedMeal);
    await button('扫条码').click();
    await page.keyboard.press('Escape');
    await page.locator('#studio-view').selectOption('events');
    await page.locator('#studio-view').selectOption('life');
    const selectDate = async (key, dir) => {
        if (!await button(key).count()) await button(dir < 0 ? '上一周' : '下一周').click();
        await button(key).click();
    };
    await tab('饮食').waitFor();
    await selectDate(tomorrow,1);
    for (const title of ['饮水','生理期','饮食','记账','锻炼','睡眠','药盒']) {
        await tab(title).click();
        assert(await button('待记录 · 当天可填写').isDisabled());
    }
    assert(await button('手环识图').isDisabled());
    await tab('待办').click();
    const completed = page.locator('details').filter({hasText:'已完成 ·'});
    assert.equal(await completed.locator('li').count(),0);
    await completed.locator('summary').click();
    await completed.getByRole('checkbox').first().waitFor();
    assert.equal(await completed.locator('li').count(),40);
    await completed.getByRole('button',{name:'下一页'}).click();
    assert.match(await completed.innerText(),/2 \/ \d+/);
    await tab('生理期').click();
    await button('回今天').first().click();
    await selectDate(yesterday,-1);
    await page.getByRole('button',{name:/记录开始$/}).click();
    await button('确认保存').click();
    const boundaries = () => page.evaluate(async () => (await (await import('/utils/db.ts')).DB.getAllLifeRecords())
        .filter(r=>r.module==='period').map(r=>[r.date,r.kind]));
    await page.waitForFunction(async ()=>(await (await import('/utils/db.ts')).DB.getAllLifeRecords()).some(r=>r.module==='period'));
    assert.deepEqual(await boundaries(),[[yesterday,'start']]);
    await button('更正生理期记录').click();
    await button('清除当日记录').click();
    await button('确认清除').click();
    await page.waitForFunction(async () => !(await (await import('/utils/db.ts')).DB.getAllLifeRecords()).some(r=>r.module==='period'));
    await selectDate(today,1);
    await button('更正生理期记录').click();
    await button('记为生理期开始').click();
    await button('确认保存').click();
    await page.waitForFunction(async ()=>(await (await import('/utils/db.ts')).DB.getAllLifeRecords()).some(r=>r.module==='period'));
    assert.deepEqual(await boundaries(),[[today,'start']]);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({history:2000, viewport:320, mealPhotoBytes:photo.bytes, originalBytes:compressedMeal, mealButtons:sizes, futureReadOnly:true, periodCorrection:true}));
} finally { await browser.close(); }
