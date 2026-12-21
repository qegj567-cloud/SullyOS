// Run against the real Kanata fixture in a new, disposable browser profile.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.KANATA_QA_BASE || 'http://127.0.0.1:5177';
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const rate = Number(process.env.SAR_CPU_RATE || 3);
const paths = [
    ['board', '进入布告板', '.board-header', '离开布告板'],
    ['cabinet', '进入异界陈列柜', '.sarc-root', '离开异格陈列柜'],
    ['warehouse', '打开仓库', '.sar-hub-items', '返回活动室'],
    ['water', '进入水域', '.fishing-water-shell', '离开水域'],
];
const samples = [];
try {
    for (let run = 0; run < 3; run++) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai' });
        const page = await context.newPage(), errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.fulfill({ status: 200, body: '' }));
        await page.clock.setFixedTime(new Date('2026-12-22T12:00:00+08:00'));
        await page.goto(base + '/test/fixtures/kanata.html', { timeout: 90000 });
        const button = name => page.getByRole('button', { name, exact: true });
        await button('SAR').waitFor({ timeout: 90000 });
        const bytes = await page.evaluate(async () => {
            const store = await import('/utils/vrWorld/marketStore.ts');
            await store.initializeMarketStore();
            const { SAR_FACILITY_IDS, sarFacilityGuideKey } = await import('/utils/vrWorld/sarFacilityGuides.ts');
            SAR_FACILITY_IDS.forEach(id => localStorage.setItem(sarFacilityGuideKey(id), 'done'));
            const m = await import('/utils/vrWorld/fishingMarket.ts');
            const { ensureSARCommerce } = await import('/utils/vrWorld/sarCommerce.ts');
            const user = { id: 'user', name: '小雨', kind: 'user' };
            const now = Date.now(), random = m.marketRandom(42);
            const state = m.ensureActorAccounts(m.ensureMarketDay(m.createFishingMarketState(42)), [user]);
            const rows = (n, make) => Array.from({length: n}, (_,i) => make(i));
            state.inventory = rows(1500, i => ({
                ...m.rollFishingCatch(user, {kind:'clear',label:'晴',detail:'',source:'simulated'}, random, now-i*60000), id:'item_'+i,
            }));
            state.ledger = rows(3000, i => ({ id:'record_'+i, text:'已将当天的鱼获收好。', participants:['user'], deliveredTo:[], at:now-i*60000 }));
            state.listings = rows(800, i => ({ id:'post_'+i, sellerId:'user', sellerName:user.name, itemLabel:'旧便笺', price:5,
                createdAt:now-i*60000, expiresAt:now+3600000, status:i<5?'open':'removed', comments:[], note:'等你来逛逛。' }));
            await m.saveFishingMarketState(state);
            await ensureSARCommerce();
            return new Blob([JSON.stringify(m.readFishingMarketState())]).size;
        });
        await button('SAR').click();
        await button('进入布告板').waitFor();
        await page.waitForTimeout(350);
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate });
        for (let pass=0; pass<4; pass++) for (const [name, open, ready, close] of paths) {
            const result = await button(open).evaluate(async (button, selector) => {
                const parse = JSON.parse, stringify = JSON.stringify;
                let reads=0, writes=0, jsonMs=0, worstGap=0;
                JSON.parse = function(raw, ...args) {
                    const t=performance.now(), result=parse(raw,...args);
                    if (result?.inventory && result?.ledger) { reads++; jsonMs+=performance.now()-t; }
                    return result;
                };
                JSON.stringify = function(data, ...args) {
                    const t=performance.now(), result=stringify(data,...args);
                    if (data?.inventory && data?.ledger) { writes++; jsonMs+=performance.now()-t; }
                    return result;
                };
                const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
                const start=await frame();
                let prev=start, readyMs=null, now=start;
                button.click();
                do {
                    now=await frame();
                    worstGap=Math.max(worstGap,now-prev);
                    prev=now;
                    if(readyMs===null && document.querySelector(selector)?.getBoundingClientRect().width) readyMs=now-start;
                } while (now-start<4000 && (readyMs===null || now-start<readyMs+160));
                JSON.parse=parse;
                JSON.stringify=stringify;
                return {readyMs,worstGap,reads,writes,jsonMs};
            }, ready);
            assert.notEqual(result.readyMs, null, name+' failed to appear');
            if (name === 'cabinet' || pass > 0) {
                assert.deepEqual([result.reads, result.writes], [0, 0], name+' reparsed or serialized the full market on entry');
            }
            samples.push({run, pass, name, bytes, ...result});
            await button(close).click();
            await page.locator(ready).waitFor({state:'detached'});
            await page.waitForTimeout(60);
        }
        if (run === 0) {
            await button('进入异界陈列柜').click();
            await page.locator('.sarc-header__records').click();
            for (const slot of [0, 1]) {
                await page.locator('.sarc-socket').nth(slot).click();
                await button('关闭模块选择').click();
            }
            await button('返回异界史册').click();
            await button('离开异格陈列柜').click();
            for (const [open, close] of [['进入模块购买', '离开模块商店'], ['进入异世界扭蛋', '离开扭蛋机']]) {
                await button(open).click();
                await button(close).click();
            }
        }
        assert.deepEqual(errors, []);
        await context.close();
    }
    console.log(browser.version(), 'CPU x'+rate, samples[0].bytes, 'bytes');
    for (const [name] of paths) {
        const rows = samples.filter(row=>row.name===name);
        const mean = values => +(values.reduce((a,b)=>a+b,0)/values.length).toFixed(1);
        const avg = key => mean(rows.map(row=>row[key]));
        const p95 = key => +rows.map(row=>row[key]).sort((a,b)=>a-b)[Math.ceil(.95*rows.length)-1].toFixed(1);
        console.log(name, JSON.stringify({ first:mean(rows.filter(row=>row.pass===0).map(row=>row.readyMs)), avg:avg('readyMs'),
            p95:p95('readyMs'), gap95:p95('worstGap'), reads:avg('reads'), writes:avg('writes'), jsonMs:avg('jsonMs') }));
    }
    const output = process.env.SAR_RESULTS || 'output/sar-entry.json';
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output,JSON.stringify(samples,null,2));
} finally { await browser.close(); }
