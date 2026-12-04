import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');

const browser = await chromium.launch({ channel: process.env.FISHING_BROWSER_CHANNEL || 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 412, height: 820 }, hasTouch: true, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(new URL('/test/fixtures/companion-camera.html?view=scene', process.env.BASE_URL || 'http://127.0.0.1:5220').href);
  const button = name => page.getByRole('button', { name, exact: true });
  await button('进入同行').click();
  const cameraSettings = async () => { await button('同行设置').click(); await button('镜头与形象').click(); };
  const video = page.locator('.companion-scene video');
  const portrait = page.locator('.companion-foreground img');
  await portrait.first().evaluate(el => el.decode());
  const portraitBox = await portrait.first().boundingBox();
  const mousePan = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
  };
  await mousePan(190, 350, 44, 32);
  const dragged = await portrait.first().boundingBox();
  assert.ok(Math.abs(dragged.x - portraitBox.x - 44) < 1 && Math.abs(dragged.y - portraitBox.y - 32) < 1, 'left drag pans the portrait');
  await mousePan(234, 382, -44, -32);
  await button('开启镜头').click();
  await page.waitForFunction(() => document.querySelector('.companion-scene video').videoWidth > 0);
  assert.deepEqual(await portrait.first().boundingBox(), portraitBox, 'the actual portrait keeps its screen position and size');
  await cameraSettings();
  await page.locator('summary[data-choice-label="角色镜头形象"]').click();
  await page.getByRole('radio', {name:'Live2D 模型'}).check();
  await page.getByLabel('沉浸式表演', { exact: true }).check();
  await button('回到通话').click();
  const canvas = page.locator('[data-live2d-ready="true"] canvas').first();
  await canvas.waitFor({ timeout: 120_000 });
  await canvas.evaluate(el => { window.walkTestCanvas = el; el.style.backgroundColor = '#ff00ff'; });
  const pixels = async () => {
    const png = (await canvas.screenshot({style: '.companion-lenses, .companion-scene-status, .companion-retry {visibility:hidden}'})).toString('base64');
    return page.evaluate(async bytes => {
      const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + bytes)).blob());
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0); image.close();
      const { data, width, height } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
      let n = 0, sx = 0, sy = 0;
      for (let y = 0; y < height; y += 2) for (let x = 0; x < width; x += 2) {
        const i = 4 * (y * width + x);
        if (data[i] > 230 && data[i + 1] < 30 && data[i + 2] > 230) continue;
        n++; sx += x; sy += y;
      }
      return { n, x: sx / n / width, y: sy / n / height };
    }, png);
  };
  const before = await pixels();
  assert.ok(before.n > 100, 'model rendered');
  await mousePan(190, 350, 40, 0);
  await page.waitForTimeout(180);
  assert.ok((await pixels()).x > before.x + .05, 'left drag moves the actual Live2D pixels');
  await mousePan(230, 350, -40, 0);
  const drag = async (x, y, scale = 1) => page.locator('.call-placement-host').evaluate((el, [offsetX, offsetY, scale]) => {
    const box = el.getBoundingClientRect();
    const event = (type, dx, dy) => {
      const spread = type === 'touchstart' ? 1 : scale;
      const points = [-.075, .075].map((x, i) => new Touch({ identifier: i + 1, target: el,
        clientX: box.x + (.675 + x * spread + dx) * box.width, clientY: box.y + (.65 + dy) * box.height }));
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : points, changedTouches: points }));
    };
    event('touchstart', 0, 0); event('touchmove', offsetX, offsetY); event('touchend', offsetX, offsetY);
  }, [x, y, scale]);
  await drag(.55, .35);
  await page.waitForTimeout(160);
  const clipped = await pixels();
  assert.ok(clipped.n < before.n * .85, 'character actually extends outside the frame');
  await drag(-.55, -.35);
  await page.waitForTimeout(200);
  const moved = await pixels();
  assert.ok(Math.abs(moved.x - before.x) < .04 && Math.abs(moved.y - before.y) < .04,
    'the model returns to its starting point: ' + JSON.stringify({ before, clipped, moved }));
  assert.ok(moved.n >= before.n * .9, 'previously clipped pixels return without resetting the model');
  await drag(.06, -.03, .75);
  await page.waitForTimeout(200);
  const composed = await pixels();
  assert.ok(composed.n < moved.n * .75, 'the pinch visibly scales down the rendered model');
  const reference = await canvas.boundingBox();
  await button('关闭镜头').click();
  const cameraOff = await pixels();
  assert.deepEqual(await canvas.boundingBox(), reference);
  assert.ok(Math.abs(cameraOff.x - composed.x) < .03 && Math.abs(cameraOff.y - composed.y) < .03
    && Math.abs(cameraOff.n / composed.n - 1) < .07, 'switching the camera preserves rendered model pixels');
  await button('开启镜头').click();
  for (const layout of ['rows', 'columns', 'pip', 'overlay']) {
    await cameraSettings(); await page.locator('input[name=companion-layout][value=' + layout + ']').check();
    if (layout === 'pip') await page.getByRole('group', {name:'主画面'}).getByRole('radio', {name:'我的镜头'}).check();
    await button('回到通话').click();
    assert.equal(await canvas.evaluate(el => el === window.walkTestCanvas), true);
    const role = await page.locator('.companion-role-pane').boundingBox(), street = await video.boundingBox();
    if (layout === 'rows') assert.ok(role.y + role.height <= street.y + 2);
    if (layout === 'columns') assert.ok(role.x + role.width <= street.x + 2);
    if (layout === 'pip') assert.ok(role.width < street.width * .4);
    const frame = await canvas.boundingBox();
    assert.equal(frame.width, reference.width); assert.equal(frame.height, reference.height);
    await button('关闭镜头').click();
    assert.deepEqual(await canvas.boundingBox(), frame, 'turning the camera off keeps the composition in ' + layout);
    await button('开启镜头').click();
  }
  const stage = page.locator('.companion-stage'), controls = page.locator('.companion-actions');
  const originalStage = await stage.boundingBox(), originalControls = await controls.boundingBox();
  await page.getByLabel('对同行伙伴说').focus();
  await page.locator('#root').evaluate(el => { el.style.height = '480px'; });
  await page.waitForFunction(() => document.querySelector('[data-call-composer]').getBoundingClientRect().bottom <= 480);
  assert.deepEqual(await stage.boundingBox(), originalStage); assert.deepEqual(await controls.boundingBox(), originalControls);
  await page.locator('#root').evaluate(el => { el.style.height = ''; document.activeElement.blur(); });
  await page.waitForFunction(() => !document.querySelector('[data-composing]'));
  assert.deepEqual(await stage.boundingBox(), originalStage);
  await page.getByLabel('对同行伙伴说').fill('看那边');
  await button('发送').click();
  await page.waitForFunction(() => document.querySelector('[data-live2d-last-action]')?.getAttribute('data-live2d-last-action')?.includes('expression-4'));
  assert.equal(await page.locator('.companion-caption p').first().textContent(), '这是固定示例回复。');
  assert.deepEqual(errors, []);
  console.log('Portrait and Live2D framing across camera toggles and four layouts; keyboard and model actions verified.', { portraitBox, reference, composed, cameraOff });
} finally {
  await browser.close();
}
