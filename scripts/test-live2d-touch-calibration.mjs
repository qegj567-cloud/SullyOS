import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.FISHING_BROWSER_CHANNEL || 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 960, height: 640 }, reducedMotion: 'reduce' });
try {
  page.setDefaultTimeout(90_000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const sent = [];
  await page.route('**/fixture-api/chat/completions', async route => {
    const body = route.request().postDataJSON();
    const rows = JSON.parse(body.messages.at(-1).content);
    for (const row of rows) assert.ok(Object.keys(row).every(key => ['index', 'name', 'parentName'].includes(key)));
    sent.push(...rows);
    const matches = rows.flatMap(row => {
      const evidence = (row.name || '').match(/髪|髮|发|hair/i)?.[0] || (row.parentName || '').match(/髪|髮|发|hair/i)?.[0];
      return evidence ? [{ index: row.index, part: 'hair', evidence }] : [];
    });
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ matches }) } }] } });
  });
  await page.goto(new URL('/test/fixtures/live2d-calibration.html', process.env.BASE_URL || 'http://127.0.0.1:5237').href, { waitUntil: 'domcontentloaded' });
  const button = name => page.getByRole('button', { name, exact: true });
  const parts = page.getByRole('combobox', { name: /^模型部件/ });
  const assigned = page.getByLabel('这个部件算作');
  await button('触摸校准').click();
  await parts.locator('option').filter({ hasText: '五官' }).first().waitFor({ state: 'attached' });
  const manualId = 'drawable:ArtMesh55';
  await parts.selectOption(manualId);
  await assigned.selectOption('shoulder');
  await button('AI 识别部件名').click();
  await page.getByText('识别完成。', { exact: false }).waitFor();
  assert.ok(sent.length > 0);
  assert.equal(await assigned.inputValue(), 'shoulder');
  const colors = page.getByLabel('显示色块');
  await colors.uncheck();
  assert.equal(await colors.isChecked(), false);
  await colors.check();
  if (process.env.LIVE2D_SCREENSHOT) {
    await parts.selectOption('drawable:ArtMesh5');
    await page.screenshot({ path: process.env.LIVE2D_SCREENSHOT });
  }
  await button('手动画圈').click();
  await page.getByLabel('要圈的部位').selectOption('waist');
  const pad = await page.getByTestId('live2d-touch-region-editor').boundingBox();
  assert.ok(pad);
  await page.mouse.move(pad.x + pad.width * .44, pad.y + pad.height * .38);
  await page.mouse.down();
  await page.mouse.move(pad.x + pad.width * .56, pad.y + pad.height * .52, { steps: 6 });
  await page.mouse.up();
  await button('移除').waitFor();
  await button('保存并完成').click();
  const saved = JSON.parse(await page.getByTestId('saved-config').textContent());
  assert.equal(saved.touchBindings.find(b => b.elementId === manualId)?.part, 'shoulder');
  assert.ok(saved.touchBindings.some(b => b.part === 'hair' && b.source === 'ai'));
  assert.equal(saved.touchRegions.at(-1)?.part, 'waist');
  await button('重新打开编辑器').click();
  await button('触摸校准').click();
  await parts.selectOption(manualId);
  assert.equal(await assigned.inputValue(), 'shoulder');
  await assigned.selectOption('');
  await button('手动画圈').click();
  await button('移除').click();
  await button('确认移除').click();
  await button('保存并完成').click();
  const cleared = JSON.parse(await page.getByTestId('saved-config').textContent());
  assert.equal(cleared.touchBindings.some(b => b.elementId === manualId), false);
  assert.equal(cleared.touchRegions.length, 0);
  assert.deepEqual(errors, []);
  console.log('PASS: real model catalog, AI classification, manual overrides, overlays, drawn region, save/reopen/remove');
} catch (error) {
  console.error(await page.locator('.live2d-action-settings').textContent({ timeout: 2000 }).then(text => text.slice(0, 800)).catch(() => '编辑器尚未打开'));
  throw error;
} finally {
  await browser.close();
}
