// Run with a local Vite server and Playwright. The first argument overrides the Vite origin.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.argv[2] || 'http://127.0.0.1:5173';
const index = await readFile('index.html', 'utf8');
const shell = [':root', 'html.sully-statusbar-hidden', 'html.sully-statusbar-compact'].map(selector => {
    const start = index.indexOf(selector + ' {');
    assert(start >= 0);
    return index.slice(start, index.indexOf('}', start) + 1);
}).join('\n');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
try {
    const page = await browser.newPage({ isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/test/fixtures/bank-layout.html');
    await page.addStyleTag({ content: shell });
    const byline = page.locator('.cafe-journal-byline strong').first();
    await byline.evaluate(el => { el.textContent = 'Mirabelle'.repeat(8) });
    for (const width of [320, 360, 390, 430]) {
        await page.setViewportSize({ width, height: 800 });
        for (const [mode, inset, android, expected] of [
            ['hidden', 0, false, 4], ['hidden', 0, true, 36],
            ['compact', 44, true, 48], ['standard', 62, false, 90],
        ]) {
            const geometry = await page.evaluate(({ mode, inset, android }) => {
                const root = document.documentElement;
                root.className = 'sully-statusbar-' + mode;
                root.style.setProperty('--standalone-safe-area-top', inset + 'px');
                document.querySelector('.bank-cafe').toggleAttribute('data-android', android);
                const main = document.querySelector('.cafe-scroll');
                const tray = document.querySelector('.cafe-tray').getBoundingClientRect();
                const top = document.querySelector('.cafe-back').getBoundingClientRect().top;
                return [main.scrollWidth - main.clientWidth, tray.left, innerWidth - tray.right, top];
            }, { mode, inset, android });
            assert.deepEqual(geometry, [0, 14, 14, expected], width + 'px ' + mode);
        }
    }
    const click = name => page.getByText(name, { exact: true }).first().click();
    await click('店务');
    await click('茶席');
    await page.locator('.cafe-spot-cake button').click();
    await page.setViewportSize({ width: 320, height: 568 });
    await click('蓝莓花环');
    assert.equal(await page.locator('.atelier-tabs').evaluate(el => el.scrollWidth - el.clientWidth), 0);
    await click('糕胚夹心');
    assert(await page.locator('.atelier-parts').evaluate(el => {
        el.scrollLeft = 200;
        return el.scrollLeft > 0;
    }));
    await click('瓷盘');
    await click('做好了');
    const name = page.getByLabel('作品名称');
    assert(await name.evaluate(el => el !== document.activeElement && getComputedStyle(el).fontSize === '16px'));
    await name.fill('蓝莓测试蛋糕');
    await page.evaluate(() => {
        document.documentElement.className = 'sully-statusbar-hidden';
        document.documentElement.style.setProperty('--standalone-safe-area-top', '0px');
        document.querySelector('.bank-cafe').toggleAttribute('data-android', true);
    });
    await page.setViewportSize({ width: 360, height: 320 });
    assert.equal(await page.locator('.cafe-back').evaluate(el => el.getBoundingClientRect().top), 36);
    await click('上架到餐牌');
    assert.equal(await page.locator('.atelier-completed h2').innerText(), '蓝莓测试蛋糕');
    assert.deepEqual(errors, []);
    console.log('茶席宽度、顶栏、料理台横滑和小屏上架通过');
} finally {
    await browser.close();
}
