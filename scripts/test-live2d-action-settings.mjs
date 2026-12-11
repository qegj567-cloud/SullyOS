import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.FISHING_BROWSER_CHANNEL || 'msedge', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 667 } });
  page.on('pageerror', error => console.error(error.message));
  await page.goto(new URL('/test/fixtures/live2d-calibration.html', process.env.BASE_URL || 'http://127.0.0.1:5237').href,
    { waitUntil: 'commit', timeout: 120_000 });
  const editor = page.locator('.live2d-action-settings');
  const preview = editor.locator('[aria-label="模型实时预览"]');
  const controls = editor.getByTestId('live2d-floating-settings-panel');
  const canvas = preview.locator('[data-live2d-ready="true"] canvas');
  try {
    await canvas.waitFor({ timeout: 180_000 });
  } catch (error) {
    console.error((await page.locator('body').innerText()).slice(0, 600));
    throw error;
  }
  await canvas.evaluate(el => { window.originalActionCanvas = el; });
  const checkLayout = async portrait => {
    const model = await canvas.boundingBox(), panel = await controls.boundingBox();
    assert.ok(model && panel && model.width > 100 && model.height > 100);
    assert.ok(portrait ? model.y + model.height <= panel.y + 2 : model.x + model.width <= panel.x + 2,
      'the inspected model stays outside the scrolling controls');
  };
  await checkLayout(true);
  await editor.getByRole('button', { name: '参数动作', exact: true }).click();
  const name = editor.getByLabel('动作名称');
  await name.fill('嘴形检查');
  const draft = editor.getByLabel('动作实验台');
  await draft.locator('select').first().selectOption('ParamMouthOpenY');
  const slider = draft.getByRole('slider').first();
  // Sample Cubism's actual final parameter as it evaluates the mesh.
  await page.evaluate(() => {
    const prototype = window.Live2DCubismCore.Model.prototype;
    const update = prototype.update;
    prototype.update = function (...args) {
      const index = this.parameters.ids.indexOf('ParamMouthOpenY');
      window.lastActionMouth = this.parameters.values[index];
      return update.apply(this, args);
    };
  });
  for (const [key, end] of [['Home', 'min'], ['End', 'max']]) {
    await slider.focus();
    await slider.press(key);
    const target = Number(await slider.getAttribute(end));
    await page.waitForFunction(value => Math.abs(window.lastActionMouth - value) < .015, target);
  }
  await editor.getByRole('button', { name: '收起动作与参数设置' }).click();
  assert.equal(await controls.count(), 0);
  await editor.getByRole('button', { name: '展开动作与参数设置' }).click();
  assert.equal(await name.inputValue(), '嘴形检查');
  await page.setViewportSize({ width: 667, height: 375 });
  await checkLayout(false);
  assert.ok(await canvas.evaluate(el => el === window.originalActionCanvas));
  await editor.getByRole('button', { name: '保存这个动作' }).click();
  await editor.getByRole('button', { name: '关闭模型调节' }).click();
  await page.getByRole('button', { name: '重新打开编辑器' }).click();
  await editor.getByRole('button', { name: '编辑 嘴形检查' }).click();
  assert.equal(await draft.locator('select').first().inputValue(), 'ParamMouthOpenY');
  assert.equal(await slider.inputValue(), await slider.getAttribute('max'));
  console.log('PASS: portrait/landscape model, live Cubism parameter, collapse, persistent custom action');
} finally {
  await browser.close();
}
