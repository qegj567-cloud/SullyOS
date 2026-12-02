import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
try {
    const context = await browser.newContext({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    const base = process.env.TIME_CONTRACT_URL || 'http://127.0.0.1:5198';
    await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
    await page.goto(base + '/test/fixtures/time-contract.html');
    await page.getByRole('button', { name: '完整桌面', exact: true }).click({ timeout: 120000 });
    const pages = page.locator('.launcher-pages');
    const calendar = pages.getByRole('region', { name: '时光契约桌面日历' });
    const list = calendar.locator('[data-calendar-list]');
    const cdp = await context.newCDPSession(page);
    const currentPage = () => pages.evaluate(el => Math.round(el.scrollLeft / el.clientWidth));
    async function scrollToCalendar() {
        const last = await calendar.evaluate(el => {
            const page = el.closest('.launcher-page');
            const scroller = page.parentElement;
            const index = Array.from(scroller.children).indexOf(page);
            scroller.scrollTo({ left: index * scroller.clientWidth, behavior: 'instant' });
            return index;
        });
        assert(last > 0);
        await page.waitForFunction(index => {
            const el = document.querySelector('.launcher-pages');
            return Math.abs(el.scrollLeft - index * el.clientWidth) < 2;
        }, last);
        return last;
    }
    async function swipe(x, y, dx, dy) {
        const points = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(x, y) });
        for (let step = 1; step <= 8; step++) {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(x + dx * step / 8, y + dy * step / 8) });
            await page.waitForTimeout(20);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(500);
    }
    const last = await scrollToCalendar();
    const listBox = await list.boundingBox();
    await swipe(listBox.x + 40, listBox.y + listBox.height - 12, 0, -Math.min(listBox.height - 24, 155));
    assert((await list.evaluate(el => el.scrollTop)) > 0, 'the record list scrolls vertically');
    assert.equal(await currentPage(), last);
    const regions = [
        ['record list', list],
        ['date picker', calendar.locator('button.contract-day')],
        ['empty calendar cell', calendar.locator('span.contract-day')],
    ];
    for (const [name, region] of regions) {
        await scrollToCalendar();
        // Pick a visible point inside the tested element with room to swipe right.
        const [x, y] = await region.evaluateAll(nodes => {
            for (const el of nodes) {
                const box = el.getBoundingClientRect();
                const x = box.x + Math.min(35, box.width / 2);
                const y = box.y + box.height / 2;
                if (x > 0 && x + 200 < innerWidth && el.contains(document.elementFromPoint(x, y))) return [x, y];
            }
            throw Error('No touch target on the left of the calendar');
        });
        await swipe(x, y, 200, 1);
        assert.equal(await currentPage(), last - 1, name + ' must swipe back one page');
        assert.equal(await pages.count(), 1, 'swipe must not open an app');
    }
    await scrollToCalendar();
    const date = calendar.locator('button.contract-day').first();
    await date.tap();
    assert.equal(await date.getAttribute('aria-pressed'), 'true', 'tapping a date still filters the list');
    const dateBox = await date.boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: dateBox.x + 5, y: dateBox.y + 5 }] });
    await page.locator('.launcher-editing').waitFor({ timeout: 2000 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    console.log('Desktop calendar touch: list scroll, calendar grid, blank cell and record-list swipes passed.');
} finally {
    await browser.close();
}
