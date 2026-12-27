// Compare snow with the same water and cast sequence in clear weather, on an isolated profile.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = process.env.KANATA_QA_BASE || 'http://127.0.0.1:5177';
const rate = Number(process.env.SAR_CPU_RATE || 3);
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.fulfill({ status: 200, body: '' }));
await page.addInitScript(() => localStorage.setItem('sar-facility-guide-water-v1', 'done'));
const cdp = await page.context().newCDPSession(page);
const button = name => page.getByRole('button', { name, exact: true });
const samples = [];
async function measure(scene, casts = false) {
    await page.waitForTimeout(900);
    const sample = await page.evaluate(casts => new Promise(resolve => {
        const gaps = [], actions = [400, 1700, 2200, 3500];
        let previous, start, clicks = 0;
        function frame(now) {
            if (previous !== undefined) gaps.push(now - previous);
            start ??= now;
            previous = now;
            if (casts && now - start >= actions[clicks]) {
                const controls = document.querySelector('.fishing-game-controls');
                const button = controls.children[clicks % 2];
                if (button && !button.disabled) { button.click(); clicks++; }
            }
            if (now - start < 4200) return requestAnimationFrame(frame);
            gaps.sort((a, b) => a - b);
            resolve({
                fps: +(gaps.length * 1000 / (now - start)).toFixed(1),
                p95ms: +gaps[Math.floor(.95 * gaps.length)].toFixed(1),
                maxMs: +gaps.at(-1).toFixed(1), over50ms: gaps.filter(ms => ms > 50.5).length, clicks,
            });
        }
        requestAnimationFrame(frame);
    }), casts);
    assert.equal(sample.clicks, casts ? 4 : 0);
    samples.push({ scene, ...sample });
    console.log(scene, sample);
}
try {
    await page.goto(base + '/test/fixtures/kanata.html?npcs=show&climate=intro', { timeout: 90000 });
    await button('继续对话').waitFor({ timeout: 60000 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (let i = 0; i < 4; i++) await button('继续对话').click();
    await page.locator('.sar-climate-snow').waitFor();
    await measure('intro-snow');
    for (let i = 0; i < 5; i++) await button('继续对话').click();
    await button('去水域钓鱼').click();
    await button('抛竿').waitFor();
    for (const kind of ['clear', 'snow']) {
        await page.evaluate(async kind => {
            const { mutateFishingMarket } = await import('/utils/vrWorld/fishingMarket.ts');
            await mutateFishingMarket(s => ({ ...s, fishingClimate: { ...s.fishingClimate, kind } }));
        }, kind);
        await page.waitForFunction(k => JSON.parse(window.render_game_to_text?.() || '{}').weather === k, kind);
        await measure('water-' + kind, true);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await button('离开水域').click();
    await button('进入水域').click();
    const canvas = page.locator('.fishing-water canvas');
    await canvas.waitFor();
    const stationary = await canvas.evaluate(async el => {
        const before = el.toDataURL();
        await new Promise(resolve => setTimeout(resolve, 350));
        return before === el.toDataURL();
    });
    assert(stationary, 'Reduced motion keeps idle snow still');
    assert.deepEqual(errors, []);
    await mkdir('output/sar-climate', { recursive: true });
    await writeFile('output/sar-climate/frames-' + rate + '.json', JSON.stringify({ rate, samples }, null, 2));
} finally { await browser.close(); }
