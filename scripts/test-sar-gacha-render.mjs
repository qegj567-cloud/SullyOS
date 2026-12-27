import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';

const label = process.env.SAR_RENDER_LABEL || 'after';
const out = `output/sar-gacha-render/${label}`;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
await context.addInitScript(() => localStorage.setItem('sar-facility-guide-gacha-v1', 'done'));
await context.route('**/*', route => ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname)
    ? route.continue() : route.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } }));
const page = await context.newPage(), errors = [], report = { label };
page.on('pageerror', error => errors.push(error.message));
const state = () => page.evaluate(() => JSON.parse(window.render_game_to_text()));
const shot = name => page.screenshot({ path: `${out}/${name}.png` });
const tab = name => page.getByRole('tab', { name });
const button = name => page.getByRole('button', { name, exact: true });
async function checkLayout(name, width, height, top, bottom) {
    await page.setViewportSize({ width, height });
    await page.evaluate(([top, bottom]) => {
        document.documentElement.style.setProperty('--chrome-top', top + 'px');
        document.documentElement.style.setProperty('--safe-bottom', bottom + 'px');
    }, [top, bottom]);
    await page.waitForTimeout(540);
    const bounds = await page.evaluate(() => {
        const main = document.querySelector('.sarg-main');
        const action = document.querySelector('.sarg-draw-button, .sarg-primary').getBoundingClientRect();
        return { bottom: action.bottom, right: action.right, scroll: main.scrollHeight - main.clientHeight };
    });
    report[name] = bounds;
    await shot(name);
    assert(bounds.bottom <= height - bottom && bounds.right <= width, name + ' action inside safe area');
}
try {
    await page.goto(`${process.env.SAR_QA_URL || 'http://127.0.0.1:5173'}/test/fixtures/sar-facilities.html?facility=gacha`);
    await page.waitForFunction(() => document.querySelector('.sarg-draw-button')?.disabled === false);
    if (label !== 'before') {
        await tab(/异界坐标/).click();
        await checkLayout('story', 390, 844, 24, 16);
        await checkLayout('small', 320, 568, 44, 34);
        await checkLayout('wide', 844, 390, 0, 20);
        await button('打开异世界模块陈列').click();
        await page.locator('.sarg-empty').waitFor();
        await button('返回扭蛋机').click();
        await tab(/异界异格/).click();
        const cover = await page.locator('.sarg-cover img').evaluate(async img => {
            await img.decode();
            return [img.naturalWidth, img.naturalHeight];
        });
        assert.deepEqual(cover, [800, 1248], 'hand-edited identity cover loads after switching pools');
        await checkLayout('normal', 390, 844, 24, 16);
    }
    await page.evaluate(async () => {
        const { getSARModules } = await import('/utils/vrWorld/sarGacha.ts');
        const { mutateFishingMarket } = await import('/utils/vrWorld/fishingMarket.ts');
        await mutateFishingMarket(market => ({ ...market, sarCommerce: { ...market.sarCommerce,
            gacha: { ...market.sarCommerce.gacha, collection: Object.fromEntries([...getSARModules('variant'), ...getSARModules('story')].map(module => [module.id, 1])) } } }));
    });
    await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).collectedUnique === 49);
    await shot('idle');
    await page.getByRole('button', { name: /玩法说明/ }).click();
    report.helpAnimations = await page.evaluate(() => document.querySelector('.sarg-root').getAnimations({ subtree: true }).filter(animation => animation.playState === 'running').length);
    await page.getByRole('button', { name: '关闭玩法引导' }).click();
    await page.locator('.sarg-draw-button').click();
    await page.waitForFunction(() => JSON.parse(window.render_game_to_text()).phase === 'drawing');
    report.drawing = await state();
    report.animatedFilters = await page.evaluate(() => document.querySelector('.sarg-root').getAnimations({ subtree: true })
        .filter(animation => animation.effect?.getKeyframes().some(frame => frame.filter && frame.filter !== 'none')).length);
    await shot('drawing');
    await page.getByRole('button', { name: '打开扭蛋', exact: true }).waitFor();
    await page.waitForTimeout(550);
    await shot('capsule');
    await page.getByRole('button', { name: '打开扭蛋', exact: true }).click();
    await page.getByRole('button', { name: '收入陈列', exact: true }).waitFor();
    assert.equal((await state()).phase, 'revealed');
    await page.waitForTimeout(600);
    await shot('revealed');
    await page.getByRole('button', { name: '收入陈列', exact: true }).click();
    await page.locator('.sarg-card--compact').first().waitFor();
    report.collectionDOM = await page.locator('.sarg-collection *').count();
    report.mountedCards = await page.locator('.sarg-card--compact').count();
    // Unrelated market events must not repaint the entire archive.
    report.refresh = await page.evaluate(async () => {
        window.gachaCommits = [];
        for (let i = 0; i < 20; i++) {
            window.dispatchEvent(new Event('vr-fishing-market-updated'));
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        }
        return { commits: window.gachaCommits.length, renderMs: window.gachaCommits.reduce((a, b) => a + b, 0) };
    });
    await shot('collection');
    const titles = new Set();
    do {
        for (const title of await page.locator('.sarg-card--compact h3').allTextContents()) titles.add(title);
        const next = page.getByRole('button', { name: '模块下一页', exact: true });
        if (!await next.count() || await next.isDisabled()) break;
        await next.click();
    } while (true);
    assert.equal(titles.size, 25, 'all variants remain reachable');
    await page.locator('.sarg-card--compact').last().click();
    await shot('detail');
    await page.getByRole('button', { name: '关闭模块详情' }).click();
    await page.getByRole('tab', { name: /异界坐标/ }).click();
    assert((await page.locator('.sarg-collection__count').innerText()).includes('24'));
    if (label !== 'before') {
        const stories = new Set();
        for (let i = 0; i < 3; i++) {
            for (const title of await page.locator('.sarg-card--compact h3').allTextContents()) stories.add(title);
            if (i < 2) await button('模块下一页').click();
        }
        assert.equal(stories.size, 24, 'all coordinates remain reachable');
        await button('返回扭蛋机').click();
        assert.equal((await state()).price, 0, 'other deck is still free');
        await tab(/异界异格/).click();
        assert.equal((await state()).price, 90);
        await page.locator('.sarg-draw-button').evaluate(el => { el.click(); el.click(); });
        await button('打开扭蛋').click();
        await button('再看看机器').waitFor();
        assert.equal((await state()).balance, report.drawing.balance - 90);
        await checkLayout('reveal-small', 320, 568, 44, 34);
        await checkLayout('reveal-wide', 844, 390, 0, 20);
        await button('再看看机器').click();
        assert(await button('鳞币不足').isDisabled());
        await tab(/异界坐标/).click();
        assert(await button('今日免费抽取').isEnabled());
        await checkLayout('story-free', 390, 844, 24, 16);
        await button('今日免费抽取').click();
        await button('打开扭蛋').waitFor();
        await page.waitForTimeout(550);
        await shot('capsule-story');
        await button('打开扭蛋').click();
        await button('再看看机器').waitFor();
        assert.equal((await state()).balance, report.drawing.balance - 90, 'free draw on the second deck');
        assert.equal(report.helpAnimations, 0, 'covered machine pauses during help');
        assert.equal(report.animatedFilters, 0, 'draw animation only animates compositor properties');
        assert(report.mountedCards <= 8, 'archive mounts a bounded page');
        assert.equal(report.refresh.commits, 0, 'unchanged snapshots do not commit a render');
    }
    assert.deepEqual(errors, []);
    writeFileSync(`${out}/report.json`, JSON.stringify({ ...report, errors }, null, 2));
    console.log(JSON.stringify(report));
} finally { await browser.close(); }
