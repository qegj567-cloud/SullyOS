import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fixture = new URL('/test/fixtures/live2d-calibration.html?persist', process.env.BASE_URL || 'http://127.0.0.1:5237');
const portrait = { width: 375, height: 667 }, landscape = { width: 667, height: 375 };
const browser = await chromium.launch({ channel: process.env.FISHING_BROWSER_CHANNEL || 'msedge', headless: true });
const page = await browser.newPage({ viewport: portrait, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
const app = page.locator('.live2d-action-settings');
const panel = page.getByLabel('动作微调编辑器');
const button = name => page.getByRole('button', { name, exact: true });
const field = name => panel.getByLabel(name, { exact: true });
const model = page.locator('[data-live2d-ready="true"] canvas').first();
const saved = async () => JSON.parse(await page.getByTestId('saved-config').textContent()).actions.filter(action => action.authoredMotion);

async function verifyLayout(rotated) {
  const matrix = await app.evaluate(el => {
    const m = new DOMMatrix(getComputedStyle(el).transform === 'none' ? undefined : getComputedStyle(el).transform);
    return [m.a, m.b, m.c, m.d].map(n => Math.round(n));
  });
  assert.deepEqual(matrix.map(n => n || 0), rotated ? [0, 1, -1, 0] : [1, 0, 0, 1]);
  const [stage, controls] = await Promise.all([model.boundingBox(), panel.boundingBox()]);
  assert.ok(stage && controls && Math.min(stage.width, stage.height) >= 145);
  assert.ok(rotated ? stage.y + stage.height <= controls.y + 2 : stage.x + stage.width <= controls.x + 2,
    'the model remains visible outside the inspector');
  const viewport = page.viewportSize();
  for (const target of [button('应用微调'), button('退出微调')]) {
    const b = await target.boundingBox();
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width + 1 && b.y + b.height <= viewport.height + 1);
    assert.ok(Math.min(b.width, b.height) >= 42, 'primary actions have finger-sized hit targets');
  }
  assert.ok(await model.evaluate(el => el === window.testTuningCanvas));
}

async function editNumber(name, value) {
  const input = field(name);
  await input.fill(String(value));
  await input.press('Enter');
  await input.blur();
}

async function expectPose(y, x) {
  await page.waitForFunction(([y, x]) => Math.abs(window.testTuningPose.y - y) < .08
    && (x == null || Math.abs(window.testTuningPose.x - x) < .08), [y, x], { timeout: 12_000 });
}

async function dragValueWithFinger(rotated) {
  const slider = field('关键帧幅度');
  await slider.scrollIntoViewIfNeeded();
  const box = await slider.boundingBox();
  const before = Number(await field('关键帧幅度数值').inputValue());
  const point = t => ({
    x: box.x + box.width * (rotated ? .5 : t),
    y: box.y + box.height * (rotated ? t : .5),
  });
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const [i, t] of [.32, .39, .46, .53, .61].entries()) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart', touchPoints: [{ ...point(t), id: 1, radiusX: 2, radiusY: 2 }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
  const after = Number(await field('关键帧幅度数值').inputValue());
  assert.ok(after > before + 3, 'dragging in the visible slider direction updates the keyframe');
  await expectPose(after);
}

try {
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let requests = 0;
  await page.route('**/fixture-api/chat/completions', async route => {
    requests++;
    const plan = { name: '倾听', duration: 1.2, loop: false, tracks: [
      { id: 'ParamAngleY', keys: [[0, 0], [.25, .1], [.5, -.4], [.75, -.2], [1, 0]] },
      { id: 'ParamAngleX', keys: [[0, 0], [.25, .1], [.75, .3], [1, 0]] },
    ] };
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(plan) } }] } });
  });
  await page.goto(fixture.href, { waitUntil: 'domcontentloaded' });
  await model.waitFor({ timeout: 90_000 });
  await model.evaluate(canvas => {
    window.testTuningCanvas = canvas;
    window.testTuningPose = {};
    const proto = window.Live2DCubismCore.Model.prototype, update = proto.update;
    proto.update = function (...args) {
      const { ids, values } = this.parameters;
      const y = values[ids.indexOf('ParamAngleY')];
      window.testTuningPose = { y, x: values[ids.indexOf('ParamAngleX')] };
      if (window.testTuningSamples) window.testTuningSamples.push(y);
      return update.apply(this, args);
    };
  });
  await button('AI 做动作').tap();
  assert.equal(await button('高级微调').count(), 0);
  await page.getByLabel('动作描述', { exact: true }).fill('安静地侧头听我说话');
  await button('生成并试播').tap();
  await button('高级微调').tap();
  await verifyLayout(true);
  await field('动作部位').selectOption('ParamAngleY');
  // t=.6s: the other track has no key here. The pinned preview must interpolate it.
  await expectPose(-12, 6);
  const curve = field('选择关键帧');
  const secondKey = await curve.locator('circle').nth(1).evaluate(point => {
    const p = new DOMPoint(point.cx.baseVal.value, point.cy.baseVal.value).matrixTransform(point.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  await page.touchscreen.tap(secondKey.x, secondKey.y);
  await expectPose(3, 3);
  await curve.press('ArrowRight');
  await expectPose(-12, 6);
  await dragValueWithFinger(true);
  await editNumber('关键帧幅度数值', -8);
  await expectPose(-8, 6);
  await page.setViewportSize(landscape);
  await verifyLayout(false);
  await expectPose(-8, 6);
  await field('动作部位').selectOption('ParamAngleX');
  await curve.press('End');
  await curve.press('ArrowLeft');
  await expectPose(-6, 9);
  await button('放大模型预览').tap();
  assert.equal(await panel.isVisible(), false);
  const zoom = await model.boundingBox();
  assert.ok(zoom && zoom.width > landscape.width * .85);
  assert.ok(await model.evaluate(el => el === window.testTuningCanvas));
  await button('返回微调面板').tap();
  assert.equal(await field('动作部位').inputValue(), 'ParamAngleX');
  assert.equal(await curve.getAttribute('aria-valuenow'), '3');
  await expectPose(-6, 9);
  await field('动作部位').selectOption('ParamAngleY');
  await curve.press('ArrowLeft');
  await expectPose(-8, 6);
  await dragValueWithFinger(false);
  await editNumber('关键帧幅度数值', -8);
  await editNumber('关键帧时间数值', .45);
  await expectPose(-8, 4.5);
  await editNumber('动作总时长', 3.6);
  assert.ok(Math.abs(Number(await field('关键帧时间数值').inputValue()) - 1.35) < .005);
  await expectPose(-8, 4.5);
  await button('添加关键帧').tap();
  await button('删除关键帧').tap();
  await page.evaluate(() => { window.testTuningSamples = []; });
  await button('试播整段').tap();
  await page.waitForFunction(() => window.testTuningSamples.some(y => y < -6)
    && window.testTuningSamples.some(y => y > 1), undefined, { timeout: 8000 });
  await button('返回选中姿势').tap();
  await expectPose(-8, 4.5);
  await button('试播整段').tap();
  await button('返回选中姿势').waitFor();
  await button('试播整段').waitFor({ timeout: 12_000 });
  await expectPose(-8, 4.5);
  await button('应用微调').tap();
  assert.equal(await saved().then(rows => rows.length), 0);
  await button('还原上一版').tap();
  await button('高级微调').tap();
  await expectPose(-12, 6);
  assert.equal(Number(await field('动作总时长').inputValue()), 1.2);

  // Abandon a change without losing the generated version.
  await editNumber('关键帧幅度数值', -3);
  await page.setViewportSize(portrait);
  await verifyLayout(true);
  await button('退出微调').tap();
  const dialog = page.getByRole('dialog');
  const keep = await dialog.getByRole('button', { name: /继续/ }).boundingBox();
  const discard = await dialog.getByRole('button', { name: /放弃/ }).boundingBox();
  assert.ok(keep && discard && Math.abs(keep.x - discard.x) < 3 && Math.abs(keep.y - discard.y) > 36,
    'the discard dialog follows the rotated editor');
  await dialog.getByRole('button', { name: /继续/ }).tap();
  await expectPose(-3);
  await button('退出微调').tap();
  await dialog.getByRole('button', { name: /放弃/ }).tap();
  assert.equal(await panel.count(), 0);
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === '高级微调');
  await button('高级微调').tap();
  await expectPose(-12, 6);
  await editNumber('关键帧幅度数值', -7);
  await page.setViewportSize({ width: 568, height: 320 });
  await verifyLayout(false);
  await page.setViewportSize({ width: 1024, height: 768 });
  await verifyLayout(false);
  await page.setViewportSize(landscape);
  await verifyLayout(false);
  await expectPose(-7, 6);
  if (process.env.LIVE2D_TUNING_SCREENSHOT) await page.screenshot({ path: process.env.LIVE2D_TUNING_SCREENSHOT });
  await button('应用微调').tap();
  await button('保存到动作库').tap();
  await button('编辑 倾听').waitFor();
  const [action] = await saved();
  assert.equal(action.permission, 'manual');
  assert.ok(action.authoredMotion.Curves.find(curve => curve.Id === 'ParamAngleY').Segments.includes(-7));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await button('编辑 倾听').tap();
  await model.waitFor({ timeout: 90_000 });
  await button('高级微调').tap();
  assert.equal(Number(await field('关键帧幅度数值').inputValue()), -7);
  assert.equal(requests, 1, 'all manual edits and replays are local');
  assert.deepEqual(errors, []);
  console.log('PASS: portrait rotation and landscape, touch/number edits, interpolated Cubism pose, playback, discard, undo, IndexedDB reload');
} catch (error) {
  console.error((await app.innerText().catch(() => '')).slice(0, 1200));
  console.error('Pose at failure:', await page.evaluate(() => window.testTuningPose));
  if (process.env.LIVE2D_TUNING_FAILURE_SCREENSHOT) await page.screenshot({ path: process.env.LIVE2D_TUNING_FAILURE_SCREENSHOT });
  throw error;
} finally {
  await browser.close();
}
