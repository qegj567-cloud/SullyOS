// Run against a local Vite server in an isolated Edge profile, without model calls.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.KANATA_QA_BASE || 'http://127.0.0.1:5177';
const out = 'output/sar-climate';
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai', hasTouch: true });
await context.route('**/*', route => new URL(route.request().url()).origin === base
    ? route.continue() : route.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
await context.addInitScript(() => localStorage.setItem('sar-facility-guide-water-v1', 'done'));
const page = await context.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
page.setDefaultTimeout(12000);
const button = name => page.getByRole('button', { name, exact: true });
const click = name => button(name).click();
const shot = async name => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: out + '/' + name + '.png' });
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].some(d => d.scrollWidth > d.clientWidth + 1)), false);
};
const climate = () => page.evaluate(async () => (await import('/utils/vrWorld/fishingMarket.ts')).readFishingMarketState().fishingClimate);
const verifyWater = kind => page.waitForFunction(expected => {
    const state = JSON.parse(window.render_game_to_text?.() || '{}');
    return state.mode === 'tide-resonance-fishing' && state.weather === expected && state.weatherSource === 'artificial';
}, kind);
const talk = async () => {
    await click('与艾文交谈');
    await button('继续对话').waitFor();
    for (let i = 0; i < 16 && !await button('修改气候').count(); i++) await click('继续对话');
    await button('修改气候').waitFor();
};
try {
    await page.clock.setFixedTime(new Date('2026-12-27T12:00:00+08:00'));
    await page.goto(base + '/test/fixtures/kanata.html?npcs=hide&climate=intro', { timeout: 90000 });
    await click('SAR');
    await button('进入水域').waitFor();
    assert.equal(await page.locator('.srf-dialog').count(), 0);
    assert.equal(await climate(), undefined);
    await page.evaluate(async () => (await import('/utils/vrWorld/sarClub.ts')).patchSARClubState({ npcPreference: 'show' }));
    await page.getByText(/手里那罐/).waitFor({ timeout: 60000 });
    await click('离开对话');
    assert.equal(await climate(), undefined);
    await page.reload();
    await page.getByText(/手里那罐/).waitFor();
    await shot('01-caian');
    for (let i = 0; i < 3; i++) await click('继续对话');
    await shot('01-spray');
    await click('继续对话');
    await page.getByText(/怎么真下雪了/).waitFor();
    await page.locator('.sar-climate-snow').waitFor();
    await shot('02-snow');
    for (let i = 0; i < 4; i++) await click('继续对话');
    await page.getByText(/彼方真是个神秘的地方/).waitFor();
    await page.evaluate(() => {
        const original = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, ...rest) {
            if (value.id === 'sar_market_v1' && JSON.parse(value.raw).fishingClimate) {
                IDBObjectStore.prototype.put = original;
                throw new DOMException('QA unlock failure', 'QuotaExceededError');
            }
            return original.call(this, value, ...rest);
        };
    });
    await click('继续对话');
    await page.getByText(/没能保存解锁进度/).waitFor();
    assert.equal(await climate(), undefined);
    await click('继续对话');
    await page.getByRole('dialog', { name: '已解锁人造气候' }).waitFor();
    assert.deepEqual(await climate(), { day: '2026-12-27', used: 0, kind: 'snow' });
    await shot('03-unlock');
    await click('去水域钓鱼');
    await verifyWater('snow');
    await shot('03-snow-water');
    await click('离开水域');
    await page.evaluate(async () => {
        const { mutateFishingMarket } = await import('/utils/vrWorld/fishingMarket.ts');
        const { freshFamiliarity } = await import('/utils/vrWorld/sarFamiliarity/storageTypes.ts');
        const { familiarityDay } = await import('/utils/vrWorld/sarFamiliarity/state.ts');
        await mutateFishingMarket(s => {
            const f = freshFamiliarity();
            f.npcs.aiven.day = familiarityDay();
            return { ...s, sarFamiliarity: f };
        });
    });
    await page.reload();
    await click('SAR');
    await talk();
    await shot('04-services');
    await click('修改气候');
    await click('雷暴');
    await page.getByText(/低压鳐/).first().waitFor();
    await shot('05-picker');
    await click('返回对话');
    assert.equal((await climate()).used, 0);
    await click('修改气候');
    await click('雷暴');
    await page.evaluate(() => {
        const original = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (value, ...rest) {
            if (value.id === 'sar_market_v1' && JSON.parse(value.raw).fishingClimate.used === 1) {
                IDBObjectStore.prototype.put = original;
                throw new DOMException('QA write failure', 'QuotaExceededError');
            }
            return original.call(this, value, ...rest);
        };
    });
    await click('改为雷暴并去钓鱼 · 用 1 次');
    await page.getByText(/次数未扣除/).waitFor();
    assert.equal((await climate()).used, 0);
    await click('改为雷暴并去钓鱼 · 用 1 次');
    await verifyWater('storm');
    assert.equal((await climate()).used, 1);
    await shot('06-water');
    await click('图鉴');
    await page.locator('[data-species="thunder-ray"]').getByText(/雷暴 · 活跃/).waitFor();
    assert.equal(await page.locator('[data-species="snow-lantern"]').getByText(/活跃/).count(), 0);
    await click('钓鱼');
    await click('简单');
    await page.evaluate(() => {
        const original = Math.random;
        Math.random = () => .05;
        document.querySelector('.fishing-game-controls button').click();
        Math.random = original;
        window.advanceTime(6000);
    });
    await button('查看收藏 →').waitFor();
    assert.equal(await page.evaluate(async () => (await import('/utils/vrWorld/fishingMarket.ts')).readFishingMarketState().inventory.at(-1).weatherSource), 'artificial');
    await click('离开水域');
    await talk();
    await click('修改气候');
    await page.setViewportSize({ width: 320, height: 568 });
    await click('起雾');
    await shot('07-small');
    await click('改为起雾并去钓鱼 · 用 1 次');
    await verifyWater('fog');
    await click('离开水域');
    await talk();
    await click('修改气候');
    await click('晴朗');
    assert(await button('本周次数已用完').isDisabled());
    assert(await button('返回对话').evaluate(el => el.getBoundingClientRect().bottom <= el.closest('dialog').getBoundingClientRect().bottom));
    await shot('08-limit');
    await page.clock.setFixedTime(new Date('2026-12-28T00:00:01+08:00'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.getByText('本周剩余 2 / 2 次').waitFor();
    await page.keyboard.press('Escape');
    await button('修改气候').waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS climate introduction, unlock, return visit, preview, retry, water, atlas, catch, limit and Monday reset');
} catch (cause) {
    await page.screenshot({ path: out + '/failure.png' });
    console.error(errors, await page.evaluate(() => window.render_game_to_text?.()));
    throw cause;
} finally { await browser.close(); }
