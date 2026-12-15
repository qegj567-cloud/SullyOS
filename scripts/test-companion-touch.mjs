import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.SAR_QA_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (/same key|unique.*key/i.test(message.text())) errors.push(message.text().slice(0, 100));
  });
  await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  // The shared fixture points to an optional local copy. Use the app's bundled Tailwind.
  await page.route('**/output/fishing-qa/tailwind.cdn.js', route => route.continue({ url: base + '/vendor/tailwind-3.4.17.js' }));
  const fixture = base + '/test/fixtures/sar-release.html';
  await page.goto(fixture + '?backup');
  await page.waitForFunction(() => window.releaseQA?.isDataLoaded, null, { timeout: 90000 });
  await page.evaluate(async () => {
    const { DB } = await import('/utils/db.ts');
    const enabledZones = ['head', 'face', 'hand', 'body', 'other'];
    const short = { text: '你好呀。' };
    const long = { text: '又见面了，今天也一起在这里多待一会儿吧，好不好？' };
    const lines = [short, long, short, long, short, long, long, { ...long, translation: 'Stay a little longer?' }];
    const avatar = '/assets/sar/caian-chibi.png';
    const char = {
      ...window.releaseQA.characters[0], id: 'qa-companion-touch', name: '测试角色', avatar, videoAvatar: undefined,
      companionAvatar: { version: 1, source: 'upload', imageRef: avatar },
      companionTouchSettings: { enabledZones, reactions: Object.fromEntries(enabledZones.map(zone => [zone, lines])) },
    };
    await DB.saveCharacter(char);
    window.releaseQA.setActiveCharacterId(char.id);
  });
  await page.goto(fixture + '?desktop=companion');
  const portrait = page.getByTestId('companion-static-portrait-stage').locator('img');
  await portrait.waitFor({ timeout: 30000 });
  await portrait.evaluate(img => img.decode());
  const box = await portrait.boundingBox();
  const tap = () => portrait.tap({ position: { x: box.width / 2, y: box.height * 0.14 }, timeout: 5000 });
  await tap();
  const next = page.getByTestId('companion-next-cached-reaction');
  await next.waitFor({ timeout: 5000 });
  await page.getByTestId('companion-dialogue').evaluate(shell => Promise.all(shell.getAnimations().map(a => a.finished)));
  await page.evaluate(() => {
    const find = name => document.querySelector('[data-testid="' + name + '"]');
    const shell = find('companion-dialogue');
    const img = find('companion-static-portrait-stage').querySelector('img');
    const dock = find('companion-ornate-dock');
    const top = shell.getBoundingClientRect().top;
    let translatedTop;
    const stats = window.touchStats = { lostShell: false, lostStage: false, maxShift: 0, maxRipples: 0 };
    function sample() {
      if (!shell.isConnected) stats.lostShell = true;
      if (!img.isConnected || !dock?.isConnected) stats.lostStage = true;
      const current = find('companion-dialogue');
      if (current) {
        const y = current.getBoundingClientRect().top;
        // A translated line needs extra space once, before its first character.
        if (find('companion-dialogue-translation')) translatedTop ??= y;
        stats.maxShift = Math.max(stats.maxShift, Math.abs(y - (translatedTop ?? top)));
      }
      const count = document.querySelectorAll('[style*="companion-ripple"]').length;
      stats.maxRipples = Math.max(stats.maxRipples, count);
      requestAnimationFrame(sample);
    }
    sample();
  });
  for (let i = 0; i < 4; i++) {
    await tap();
    await page.waitForTimeout(650);
  }
  await next.waitFor({ timeout: 5000 });
  // "换一句" must restart typing even for the exact same cached line.
  for (let i = 0; i < 3; i++) {
    await next.tap({ timeout: 4000 });
    await next.waitFor({ state: 'hidden', timeout: 3000 });
    await next.waitFor({ state: 'visible', timeout: 5000 });
    assert.match(await page.getByTestId('companion-dialogue').innerText(), /又见面了/);
  }
  assert.equal(await page.getByTestId('companion-dialogue-translation').innerText(), 'Stay a little longer?');
  await page.locator('[style*="companion-ripple"]').waitFor({ state: 'detached', timeout: 3000 });
  const stats = await page.evaluate(() => window.touchStats);
  console.log(stats, errors.slice(0, 2));
  assert.equal(stats.lostStage, false);
  assert.equal(stats.lostShell, false);
  assert.ok(stats.maxShift < 1);
  assert.equal(stats.maxRipples, 1);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
