import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fixtureUrl = new URL('/test/fixtures/live2d-calibration.html', process.env.BASE_URL || 'http://127.0.0.1:5237').href;
const stage = page => page.getByLabel('Live2D 角色舞台');

async function checkStageOrientation(page, clockwise) {
  const geometry = stage(page).locator('svg').first();
  await geometry.waitFor();
  const matrix = await geometry.evaluate(svg => {
    const { a, b, c, d } = svg.getScreenCTM();
    return { a, b, c, d };
  });
  const { a, b, c, d } = matrix;
  assert.ok(clockwise ? Math.abs(a) < .01 && b > .9 && c < -.9 && Math.abs(d) < .01
    : a > .9 && Math.abs(b) < .01 && Math.abs(c) < .01 && d > .9, JSON.stringify(matrix));
}

// Pick a solid patch of the real rendered model, away from antialiasing and overlay labels.
async function findPaintedPoint(page, targetY, zone) {
  const handle = await page.waitForFunction(({ fraction, zone }) => {
    const canvas = document.querySelector('[data-live2d-ready="true"] > canvas[aria-hidden]');
    if (!canvas || canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) return false;
    const { width, height } = canvas;
    const px = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const colors = [...document.querySelectorAll('[aria-label="色块对应部位"] i')].map(swatch => ({
      label: swatch.parentElement.textContent.trim(), rgb: getComputedStyle(swatch).backgroundColor.match(/\d+/g).map(Number),
    })).filter(swatch => swatch.label === zone);
    const matches = (x, y, rgb) => {
      const i = (y * width + x) * 4;
      return px[i + 3] > 60 && rgb.every((channel, j) => Math.abs(px[i + j] - channel) <= 3);
    };
    let best;
    for (let y = 15; y < height - 15; y += 4) {
      for (let x = 15; x < width - 15; x += 4) {
        const distance = Math.hypot(x - width * .5, y - height * fraction);
        if (best && distance >= best.distance) continue;
        const swatch = colors.find(({ rgb }) => [[0, 0], [-5, 0], [5, 0], [0, -5], [0, 5]]
          .every(([dx, dy]) => matches(x + dx, y + dy, rgb)));
        if (swatch) best = { u: x / width, v: y / height, label: swatch.label, distance };
      }
    }
    return best || false;
  }, { fraction: targetY, zone }, { timeout: 20_000 });
  const result = await handle.jsonValue();
  await handle.dispose();
  return result;
}

async function screenPoint(page, { u, v }, clockwise) {
  const bounds = await stage(page).boundingBox();
  assert.ok(bounds);
  return {
    x: Math.round(bounds.x + (clockwise ? 1 - v : u) * bounds.width),
    y: Math.round(bounds.y + (clockwise ? u : v) * bounds.height),
  };
}

async function dragWithFinger(cdp, start, end) {
  const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ id: 1, x, y, radiusX: 2, radiusY: 2 }],
  });
  await send('touchStart', start.x, start.y);
  for (let i = 1; i <= 8; i++) {
    await send('touchMove', start.x + (end.x - start.x) * i / 8, start.y + (end.y - start.y) * i / 8);
  }
  await send('touchEnd');
}

async function checkInspectorScroll(page, cdp, clockwise) {
  const scroller = await page.getByLabel('触摸校准', { exact: true }).evaluateHandle(panel => {
    let el = panel;
    while (el && !(el.scrollHeight > el.clientHeight + 20 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('Expected a scrollable calibration inspector on a phone');
    el.scrollTop = 0;
    return el;
  });
  const box = await scroller.asElement().boundingBox();
  assert.ok(box);
  // Swipe upward in the inspector's own axes along its left padding, away from form controls.
  const start = clockwise ? { x: box.x + box.width * .2, y: box.y + 8 } : { x: box.x + 8, y: box.y + box.height * .8 };
  const end = clockwise ? { x: box.x + box.width * .75, y: start.y } : { x: start.x, y: box.y + box.height * .25 };
  // A tap during native momentum scrolling only stops the scroll on a phone.
  const swipe = await scroller.evaluateHandle(el => {
    const state = { settled: false };
    el.addEventListener('touchstart', () => {
      el.addEventListener('scrollend', () => { state.settled = true; }, { once: true });
    }, { once: true, passive: true });
    return state;
  });
  await dragWithFinger(cdp, start, end);
  await page.waitForFunction(({ el, state }) => el.scrollTop > 15 && state.settled, { el: scroller, state: swipe }, { timeout: 5000 });
  assert.equal(await page.evaluate(() => window.scrollY), 0, 'only the inspector scrolls');
  await swipe.dispose();
  await scroller.dispose();
}

async function checkDiscardDialog(page, clockwise) {
  await page.getByRole('button', { name: '关闭模型调节' }).tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('放弃未保存的调整？').waitFor();
  const cancel = dialog.getByRole('button', { name: '继续编辑' });
  const discard = dialog.getByRole('button', { name: '放弃并退出' });
  const left = await cancel.boundingBox(), right = await discard.boundingBox();
  const { width, height } = page.viewportSize();
  for (const box of [left, right]) assert.ok(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
  const dx = right.x + right.width / 2 - left.x - left.width / 2, dy = right.y + right.height / 2 - left.y - left.height / 2;
  assert.ok(clockwise ? dy > 20 && Math.abs(dx) < 2 : dx > 20 && Math.abs(dy) < 2, 'the confirmation follows the editor orientation');
  await cancel.tap();
  await dialog.waitFor({ state: 'detached' });
}

async function checkCircleCenter(page, label, point) {
  const ellipse = stage(page).locator('g[data-touch-region-zone]').filter({ hasText: label }).locator('ellipse');
  const center = await ellipse.evaluate(el => {
    const p = new DOMPoint(el.cx.baseVal.value, el.cy.baseVal.value).matrixTransform(el.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  assert.ok(Math.hypot(center.x - point.x, center.y - point.y) <= 4,
    'the visible circle must be centered on the physical finger gesture: ' + JSON.stringify({ center, point }));
}

async function checkTouchPhone(browser) {
  const portrait = { width: 375, height: 667 }, landscape = { width: 667, height: 375 };
  const page = await browser.newPage({ viewport: portrait, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const cdp = await page.context().newCDPSession(page);
  page.setDefaultTimeout(60_000);
  const button = name => page.getByRole('button', { name, exact: true });
  const canvas = stage(page).locator('canvas:not([aria-hidden])');
  const status = page.getByRole('status').filter({ hasText: '试点结果' });
  const regions = page.getByRole('button', { name: '移除', exact: true });
  const checkPortraitActions = async () => {
    const preview = await stage(page).boundingBox(), panel = await page.getByTestId('live2d-floating-settings-panel').boundingBox();
    assert.ok(preview && panel && preview.y + preview.height <= panel.y + 2, 'portrait actions keep the model above the settings');
  };
  const zoneText = { '头部': /头发|头顶/, '脸': /脸/, '手臂和手': /手臂|结果 · 手$/, '身体': /身体|肩膀|胸口|腰部/, '其他': /其他|身边/ };
  const cases = [
    { clockwise: true, size: portrait, targetY: .26, zone: '头部', part: 'waist', label: '腰部' },
    { clockwise: false, size: landscape, targetY: .75, zone: '身体', part: 'arm', label: '手臂' },
  ];
  const expectedRegion = item => '试点结果 · ' + item.label + '（手画区域优先）';
  try {
    await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
    await canvas.waitFor();
    const initialCanvas = await canvas.elementHandle();
    await checkPortraitActions();
    await button('触摸校准').tap();
    for (const [index, item] of cases.entries()) {
      await page.setViewportSize(item.size);
      await checkStageOrientation(page, item.clockwise);
      const saveButton = page.locator('header').getByRole('button', { name: '保存并完成', exact: true });
      assert.ok(await saveButton.evaluate(el => el.offsetHeight >= 44 && el.offsetWidth >= 44));
      assert.ok(await canvas.evaluate((el, original) => el === original, initialCanvas), 'rotation keeps the loaded model');
      item.point = await findPaintedPoint(page, item.targetY, item.zone);
      const center = await screenPoint(page, item.point, item.clockwise);
      await page.touchscreen.tap(center.x, center.y);
      await status.filter({ hasText: zoneText[item.zone] }).waitFor({ timeout: 6000 });
      assert.doesNotMatch(await status.textContent(), /手画区域优先/);
      assert.ok(await page.getByLabel('模型部件', { exact: true }).inputValue());
      await button('手动画圈').tap();
      assert.equal(await regions.count(), index, 'existing unsaved regions survive a physical screen rotation');
      await page.getByLabel('要圈的部位').selectOption(item.part);
      await page.getByTestId('live2d-touch-region-editor').waitFor();
      await dragWithFinger(cdp, { x: center.x - 14, y: center.y - 12 }, { x: center.x + 14, y: center.y + 12 });
      await regions.nth(index).waitFor({ state: 'attached' });
      await checkCircleCenter(page, item.label, center);
      await button('点选部件').tap();
      await page.touchscreen.tap(center.x, center.y);
      await status.filter({ hasText: expectedRegion(item) }).waitFor({ state: 'attached', timeout: 6000 });
      await checkDiscardDialog(page, item.clockwise);
      assert.equal(await status.textContent(), expectedRegion(item));
    }
    const unsaved = JSON.parse(await page.getByTestId('saved-config').textContent());
    assert.equal(unsaved.touchRegions?.length ?? 0, 0);
    // The compact inspector fits on many phones. Two saved-in-draft circles
    // on a shorter screen exercise actual overflow in each orientation.
    await button('手动画圈').tap();
    for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
      await page.setViewportSize(size);
      const clockwise = size.width < size.height;
      await checkStageOrientation(page, clockwise);
      await checkInspectorScroll(page, cdp, clockwise);
    }
    await button('保存并完成').tap();
    await button('重新打开编辑器').waitFor({ timeout: 5000 });
    const saved = JSON.parse(await page.getByTestId('saved-config').textContent());
    assert.deepEqual(saved.touchRegions.map(region => region.part), cases.map(item => item.part));
    await page.setViewportSize(portrait);
    await button('重新打开编辑器').tap();
    await checkPortraitActions();
    await button('触摸校准').tap();
    for (const item of cases) {
      await page.setViewportSize(item.size);
      await checkStageOrientation(page, item.clockwise);
      await findPaintedPoint(page, item.targetY, item.zone);
      const point = await screenPoint(page, item.point, item.clockwise);
      await checkCircleCenter(page, item.label, point);
      await page.touchscreen.tap(point.x, point.y);
      await status.filter({ hasText: expectedRegion(item) }).waitFor({ state: 'attached', timeout: 6000 });
    }
    assert.deepEqual(errors, []);
    console.log('PASS: virtual and native landscape touch, circle centers, inspector swipes, discard dialogs, model and drafts across rotation, save/reopen');
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({ channel: process.env.FISHING_BROWSER_CHANNEL || 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 960, height: 640 }, reducedMotion: 'reduce' });
try {
  page.setDefaultTimeout(90_000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  const requests = [];
  await page.route('**/fixture-api/chat/completions', async route => {
    const body = route.request().postDataJSON();
    const rows = JSON.parse(body.messages.at(-1).content);
    for (const row of rows) assert.ok(Object.keys(row).every(key => ['index', 'name', 'parentName'].includes(key)));
    requests.push(rows);
    const groups = [
      { label: '头发', part: 'hair', pattern: /髪|髮|发|hair/i },
      { label: '五官', part: 'face', pattern: /五官/ },
      { label: '衣服', pattern: /衣服/ },
    ].map(({ label, part, pattern }) => {
      const members = rows.flatMap(row => {
        const evidence = [row.name, row.parentName].map(name => name?.match(pattern)?.[0]).find(Boolean);
        return evidence ? [{ index: row.index, evidence }] : [];
      });
      return { label, part, members };
    });
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify({ groups }) } }] } });
  });
  await page.goto(fixtureUrl, { waitUntil: 'domcontentloaded' });
  const button = name => page.getByRole('button', { name, exact: true });
  const parts = page.getByRole('combobox', { name: /^模型部件/ });
  const assigned = page.getByLabel('这个部件算作');
  await button('触摸校准').click();
  await page.getByRole('checkbox', { name: '选择分组 待分组' }).waitFor();
  const catalogSize = await page.getByRole('group', { name: '部件分组' }).innerText();
  assert.match(catalogSize, /73 件/);
  await button('单件修正').click();
  await page.getByLabel('搜索模型部件').fill('发');
  const hairIds = await parts.locator('option[value^="drawable:"]').evaluateAll(options => options.map(o => o.value));
  assert.ok(hairIds.length >= 2);
  const [manualId, aiId] = hairIds;
  await parts.selectOption(manualId);
  await assigned.selectOption('shoulder');
  await button('AI 归纳分组').click();
  await page.getByText(/^已归纳 .*组/).waitFor();
  assert.equal(requests.length, 1);
  assert.equal(await assigned.inputValue(), 'shoulder');
  await button('单件修正').click();
  const colors = page.getByLabel('显示色块');
  await colors.uncheck();
  assert.equal(await colors.isChecked(), false);
  await colors.check();
  const hair = page.getByRole('checkbox', { name: '选择分组 头发', exact: true });
  const face = page.getByRole('checkbox', { name: '选择分组 五官', exact: true });
  await hair.check();
  await findPaintedPoint(page, .26, '头部');
  await page.waitForFunction(() => {
    const canvas = document.querySelector('[data-live2d-ready="true"] > canvas[aria-hidden]');
    const rgba = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const rgb = getComputedStyle(document.querySelectorAll('[aria-label="色块对应部位"] i')[1]).backgroundColor.match(/\d+/g).map(Number);
    for (let i = 0; i < rgba.length; i += 16) {
      if (rgba[i + 3] > 60 && rgb.every((channel, n) => Math.abs(rgba[i + n] - channel) < 3)) return false;
    }
    return true;
  }, undefined, { timeout: 12000 });
  if (process.env.LIVE2D_SCREENSHOT) {
    await page.setViewportSize({ width: 900, height: 560 });
    await page.getByLabel('批量分配部位').selectOption('hair');
    await findPaintedPoint(page, .26, '头部');
    await page.screenshot({ path: process.env.LIVE2D_SCREENSHOT });
    await page.setViewportSize({ width: 960, height: 640 });
  }
  await face.check();
  await button('展开头发成员').click();
  const searchMembers = page.getByLabel('搜索组内成员');
  for (const id of [manualId, aiId]) {
    await searchMembers.fill(id);
    await page.getByRole('checkbox', { name: '选择成员 ' + id, exact: true }).uncheck();
  }
  assert.equal(await hair.evaluate(el => el.indeterminate), true);
  await page.getByLabel('批量分配部位').selectOption('head');
  await button('应用到所选部件').click();
  await page.getByText(/^已将 .*头顶/).waitFor();
  assert.equal(requests.length, 1);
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
  assert.equal(saved.touchBindings.find(b => b.elementId === aiId)?.source, 'ai');
  const savedById = new Map(saved.touchBindings.map(b => [b.elementId, b]));
  const bulk = saved.touchGroups.filter(g => ['头发', '五官'].includes(g.label)).flatMap(g => g.elementIds)
    .filter(id => id !== manualId && id !== aiId);
  assert.ok(bulk.length > 2);
  assert.ok(bulk.every(id => savedById.get(id)?.part === 'head' && savedById.get(id)?.source === 'manual'));
  assert.equal(saved.touchRegions.at(-1)?.part, 'waist');
  await button('重新打开编辑器').click();
  await button('触摸校准').click();
  await hair.waitFor();
  assert.equal(requests.length, 1);
  await button('展开五官成员').click();
  await searchMembers.fill('五官');
  const allFaces = page.getByRole('checkbox', { name: '全选搜索结果' });
  await allFaces.check();
  const faceCount = saved.touchGroups.find(g => g.label === '五官').elementIds.length;
  await page.getByText('已选 ' + faceCount + ' 件', { exact: true }).waitFor();
  await allFaces.uncheck();
  await button('重新归纳分组').click();
  await button('取消重新归纳').click();
  assert.equal(requests.length, 1);
  await button('单件修正').click();
  await page.getByLabel('搜索模型部件').fill(manualId);
  await parts.selectOption(manualId);
  assert.equal(await assigned.inputValue(), 'shoulder');
  await assigned.selectOption('');
  await button('重新归纳分组').click();
  await button('确认重新归纳').click();
  await page.getByText(/^已归纳 .*组/).waitFor();
  assert.equal(requests.length, 2, 'only the explicitly confirmed rerun makes another request');
  assert.equal(await assigned.inputValue(), '', 'a manually cleared assignment is respected');
  await button('手动画圈').click();
  await button('移除').click();
  await button('确认移除').click();
  await button('保存并完成').click();
  const cleared = JSON.parse(await page.getByTestId('saved-config').textContent());
  assert.equal(cleared.touchBindings.some(b => b.elementId === manualId), false);
  const afterRegroup = new Map(cleared.touchBindings.map(b => [b.elementId, b]));
  assert.ok(bulk.every(id => afterRegroup.get(id)?.part === 'head' && afterRegroup.get(id)?.source === 'manual'));
  assert.equal(cleared.touchRegions.length, 0);
  await page.setViewportSize({ width: 375, height: 667 });
  await button('重新打开编辑器').click();
  await button('触摸校准').click();
  await checkStageOrientation(page, false);
  assert.deepEqual(errors, []);
  console.log('PASS: Sully 73 drawable layers, ' + requests[0].length + ' name rows in one request, ' + bulk.length + ' bulk edits, member exceptions, saved groups and circles');
  await page.close();
  await checkTouchPhone(browser);
} catch (error) {
  if (!page.isClosed()) console.error(await page.locator('.live2d-action-settings').textContent({ timeout: 2000 }).then(text => text.slice(0, 800)).catch(() => '编辑器尚未打开'));
  throw error;
} finally {
  await browser.close();
}
