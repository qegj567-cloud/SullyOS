import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 12; Mobile) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const session = await page.context().newCDPSession(page);
  const settle = () => page.evaluate(async () => {
    // Resizing the settings first changes the dock and then the preview via two ResizeObservers.
    let previous = '', stableFrames = 0;
    while (stableFrames < 3) {
      await new Promise(requestAnimationFrame);
      const layout = ['.photo-dock', '.photo-frame', '.photo-settings'].map(selector => {
        const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
        return [x, y, width, height];
      }).join(',');
      stableFrames = layout === previous ? stableFrames + 1 : 0;
      previous = layout;
    }
  });
  async function setScreen(width, height, screenHeight) {
    const landscape = width > screenHeight;
    await session.send('Emulation.setDeviceMetricsOverride', {
      width, height, screenWidth: width, screenHeight, deviceScaleFactor: 1, mobile: true,
      screenOrientation: { type: landscape ? 'landscapePrimary' : 'portraitPrimary', angle: landscape ? 90 : 0 },
    });
    await settle();
  }
  async function visualKeyboard(height) {
    // Some mobile browsers resize just visualViewport when the keyboard appears.
    await page.evaluate(visibleHeight => {
      if (visibleHeight) Object.defineProperty(visualViewport, 'height', { configurable: true, value: visibleHeight });
      else delete visualViewport.height;
      visualViewport.dispatchEvent(new Event('resize'));
    }, height);
    await settle();
  }
  async function measure(label) {
    const layout = await page.evaluate(() => {
      const rect = selector => {
        const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
        return { x, y, width, height };
      };
      const mode = document.querySelector('.home-photo-mode');
      const active = document.activeElement;
      const field = active.getBoundingClientRect();
      const fieldCenterY = field.y + field.height / 2;
      return {
        dock: rect('.photo-dock'), frame: rect('.photo-frame'), wide: mode.dataset.wide,
        sideways: mode.dataset.sideways, focused: active.getAttribute('aria-label'),
        fieldVisible: fieldCenterY < visualViewport.height &&
          document.elementFromPoint(field.x + field.width / 2, fieldCenterY) === active,
      };
    });
    console.log(label, layout);
    return layout;
  }

  const base = process.env.HOME_PHOTO_QA_URL || 'http://127.0.0.1:5206';
  await page.goto(base + '/test/fixtures/room3d-photo.html?photo');
  await page.locator('.photo-view').waitFor({ timeout: 120000 });
  await page.evaluate(async () => (await import('/utils/iosStandalone.ts')).installIOSStandaloneWorkaround());
  await page.getByRole('button', { name: '奶油拍立得', exact: true }).click();
  await page.getByText('相纸文字与字体', { exact: true }).click();
  const title = page.getByRole('textbox', { name: '相纸主文案' });
  const footer = page.getByRole('textbox', { name: '相纸底部小字' });
  await title.click();
  const portrait = await measure('portrait');
  await setScreen(390, 432, 844);
  const keyboard = await measure('portrait with keyboard');
  await title.fill('合影留念');
  await footer.click();
  await setScreen(390, 360, 844);
  const tallKeyboard = await measure('portrait with tall keyboard');
  await footer.fill('十二月');
  await setScreen(390, 844, 844);
  const restored = await measure('restored portrait');
  await title.click();
  await visualKeyboard(432);
  const visualOnly = await measure('visual viewport only');
  await visualKeyboard(null);
  await title.blur();
  assert.equal(await title.inputValue(), '合影留念');
  assert.equal(await footer.inputValue(), '十二月');
  await setScreen(844, 390, 390);
  const landscape = await measure('landscape');
  assert.equal(landscape.wide, 'true');
  assert.ok(landscape.dock.x > 422);
  await title.click();
  await setScreen(844, 210, 390);
  const landscapeKeyboard = await measure('landscape with keyboard');
  await setScreen(844, 390, 390);
  await title.blur();
  assert.equal(restored.dock.width, portrait.dock.width);
  await setScreen(390, 844, 844);
  await page.getByRole('button', { name: '横屏取景' }).click();
  assert.equal((await measure('manual landscape')).sideways, 'true');
  await page.getByRole('button', { name: '回到竖屏' }).click();
  await page.getByRole('button', { name: '拍下合影' }).click();
  const result = page.getByRole('img', { name: '拍好的合影' });
  await result.waitFor();
  const print = await result.evaluate(async image => {
    await image.decode();
    const width = image.naturalWidth, height = image.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    // Both lettering lines are centered on blank cream paper below the photo.
    const hasInk = y => {
      const { data } = ctx.getImageData(width * .2, height * y, width * .6, height * .035);
      return data.some((red, index) => index % 4 === 0 && red < 190);
    };
    return { width, height, title: hasInk(.85), footer: hasInk(.91) };
  });
  console.log('exported Polaroid', print);
  assert.deepEqual(print, { width: 2048, height: 2560, title: true, footer: true });
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: '保存照片' }).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), '家园合影.png');
  assert.equal(await download.failure(), null);
  assert.equal(landscapeKeyboard.wide, 'true');
  assert.equal(landscapeKeyboard.dock.width, landscape.dock.width);
  assert.equal(landscapeKeyboard.focused, '相纸主文案');
  assert.equal(landscapeKeyboard.fieldVisible, true);
  for (const view of [keyboard, tallKeyboard, visualOnly, landscapeKeyboard, restored, landscape]) {
    assert.ok(view.frame.width >= 40);
    assert.ok(Math.abs(view.frame.width / view.frame.height - 4 / 5) < .001);
  }
  for (const [editing, name] of [[keyboard, '相纸主文案'], [tallKeyboard, '相纸底部小字'], [visualOnly, '相纸主文案']]) {
    assert.equal(editing.wide, 'false');
    assert.equal(editing.dock.width, portrait.dock.width);
    assert.equal(editing.dock.x, portrait.dock.x);
    assert.equal(editing.focused, name);
    assert.equal(editing.fieldVisible, true, name);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
