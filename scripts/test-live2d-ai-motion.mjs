import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:5237';
const browser = await chromium.launch({ channel: process.env.FISHING_BROWSER_CHANNEL || 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 375, height: 667 }, hasTouch: true });
try {
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const sent = [];
  const plan = (name, strength) => ({ name, duration: 1.2, loop: false, tracks: [
    { id: 'ParamAngleY', keys: [[0, 0], [.12, .04], [.38, -strength], [.65, -strength], [1, 0]] },
  ] });
  await page.route('**/fixture-api/chat/completions', async route => {
    const payload = JSON.parse(route.request().postDataJSON().messages.at(-1).content);
    sent.push(payload);
    let answer;
    if (payload.request === '轻轻点头') {
      answer = plan('轻轻点头', .32);
    } else if (payload.request === '改一下方向') {
      answer = { question: '你想先抬头，还是先低头？' };
    } else if (payload.request === '先抬头，再轻一半') {
      assert.ok(payload.clarification);
      assert.ok(payload.previous);
      answer = plan('轻轻点头', .16);
    } else if (payload.request === '失败后保留') {
      await route.fulfill({ status: 503, json: { error: { message: '测试线路暂不可用' } } });
      return;
    } else if (payload.request === '待取消') {
      await new Promise(resolve => setTimeout(resolve, 350));
      answer = plan('迟到动作', .5);
    } else throw Error('unexpected motion request: ' + payload.request);
    await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(answer) } }] } }).catch(() => {});
  });

  const button = name => page.getByRole('button', { name, exact: true });
  const editor = page.getByLabel('AI 动作编辑器');
  const saved = async () => JSON.parse(await page.getByTestId('saved-config').textContent());
  const generate = async (field, text, action) => {
    await editor.getByLabel(field, { exact: true }).fill(text);
    await button(action).click();
  };
  await page.goto(new URL('/test/fixtures/live2d-calibration.html?persist', base).href);
  const canvas = page.locator('[data-live2d-ready="true"] canvas').first();
  await canvas.waitFor({ timeout: 90_000 });
  // Sample the real Cubism Core parameter that determines this mesh pose.
  await page.evaluate(() => {
    const proto = window.Live2DCubismCore.Model.prototype;
    const original = proto.update;
    window.nodMin = 0;
    proto.update = function (...args) {
      const index = this.parameters.ids.indexOf('ParamAngleY');
      window.nodMin = Math.min(window.nodMin, this.parameters.values[index]);
      return original.apply(this, args);
    };
  });
  const originalCanvas = await canvas.elementHandle();
  await button('AI 做动作').click();
  await generate('动作描述', '轻轻点头', '生成并试播');
  await button('重新试播').waitFor();
  await page.waitForFunction(() => window.nodMin < -7, undefined, { timeout: 7000 });
  assert.equal(sent.length, 1);
  assert.ok(sent[0].parameters.some(p => p.id === 'ParamAngleY' && p.min === -30 && p.max === 30));
  assert.ok(!sent[0].parameters.some(p => p.id === 'Param5'), 'Sully hair physics outputs are excluded');
  assert.ok(!(await saved()).actions.some(a => a.authoredMotion));
  await generate('修改要求', '改一下方向', '修改并试播');
  await editor.getByText('你想先抬头，还是先低头？').waitFor();
  await generate('补充说明', '先抬头，再轻一半', '补充并试播');
  await button('还原上一版').waitFor();
  await generate('修改要求', '失败后保留', '修改并试播');
  await editor.getByRole('alert').waitFor();
  await button('重新试播').click();
  await generate('修改要求', '待取消', '修改并试播');
  await button('取消生成').click();
  await editor.getByLabel('修改要求', { exact: true }).fill('');
  await page.waitForTimeout(450);
  assert.equal(await editor.getByText('迟到动作', { exact: true }).count(), 0);
  assert.ok(await canvas.evaluate((el, first) => el === first, originalCanvas));
  if (process.env.LIVE2D_AI_SCREENSHOT) await page.screenshot({ path: process.env.LIVE2D_AI_SCREENSHOT });

  // An IndexedDB failure leaves the same version available to retry.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (row, ...args) {
      const request = put.call(this, row, ...args);
      if (this.name === 'characters' && row.videoAvatar?.actions?.some(action => action.authoredMotion)) {
        IDBObjectStore.prototype.put = put;
        this.transaction.abort();
      }
      return request;
    };
  });
  await button('保存到动作库').click();
  await editor.getByRole('alert').waitFor();
  await button('保存到动作库').click();
  await button('编辑 轻轻点头').waitFor();
  const first = (await saved()).actions.filter(a => a.authoredMotion);
  assert.equal(first.length, 1);
  assert.equal(first[0].permission, 'manual');
  assert.ok(first[0].authoredMotion.Curves[0].Segments.includes(-4.8));
  await page.reload();
  await button('编辑 轻轻点头').click();
  await canvas.waitFor({ timeout: 90_000 });
  await button('重新试播').click();
  await button('返回动作库').click();
  await button('删除 轻轻点头').click();
  await page.getByRole('dialog').getByRole('button', { name: '取消', exact: true }).click();
  await button('删除 轻轻点头').click();
  await page.getByRole('dialog').getByRole('button', { name: '删除动作', exact: true }).click();
  await button('保存并完成').click();
  await button('重新打开编辑器').waitFor();
  await page.reload();
  await button('AI 做动作').waitFor();
  assert.equal((await saved()).actions.filter(a => a.authoredMotion).length, 0);
  assert.deepEqual(errors, []);
  console.log('PASS: real Cubism preview, clarification and revision, cancel and retry, IndexedDB save/reload, confirmed deletion');
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(0, 2000));
  throw error;
} finally {
  await browser.close();
}
