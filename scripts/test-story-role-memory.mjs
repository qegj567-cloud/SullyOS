// Run with the story archive fixture served on port 5191.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const { chromium } = process.env.PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
    : createRequire(import.meta.url)(process.env.SULLY_PLAYWRIGHT_PATH || 'playwright');
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL,
    executablePath: process.env.SULLY_BROWSER_PATH || undefined });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
    const field = name => page.getByLabel(name, { exact: true });
    page.setDefaultTimeout(90_000);
    await page.goto('http://127.0.0.1:5191/test/fixtures/story-archive.html', { waitUntil: 'domcontentloaded' });

    await field('选择事件盒 1').check();
    await button('写创作纪念').click();
    await field('接收纪念的角色').selectOption('qa-story-palace');
    await field('事件盒 1 摘记').fill('我们写了雨夜等车的场景。');
    await button(/核对并保存/).click();
    await button('确认保存纪念').click();
    await button('转为角色记忆').click();

    await field('接收记忆的角色').selectOption('qa-story-palace');
    assert.equal(await field('作为虚构剧情').isChecked(), false);
    await button('选择未转化').click();
    await field('事件盒 1 记忆日期').fill('2018-06-12');
    await field('事件盒 2 记忆日期').fill('2018-06-13');
    await button(/一键转为角色记忆/).click();
    // This recipient was away during the second event. The fixture returns an empty extraction.
    await button('重试未完成项').waitFor();
    assert.equal(await field('选择事件盒 1').isDisabled(), true);
    assert.equal(await field('事件盒 2 记忆日期').inputValue(), '2018-06-13');
    await button('重试未完成项').click();
    await button('重试未完成项').waitFor();

    await field('接收记忆的角色').selectOption('qa-story-neural');
    await field('作为虚构剧情').check();
    await field('选择事件盒 1').uncheck();
    await field('选择事件盒 2').check();
    await field('事件盒 2 记忆日期').fill('2018-06-13');
    await button(/一键转为角色记忆/).click();
    await page.getByText(/已转为剧情经历.*2018-06-13/).waitFor();

    await button('检查写入结果').click();
    const report = page.locator('.qa-report pre');
    await page.waitForFunction(() => document.querySelector('.qa-report pre')?.textContent.includes('"mockRequests"'));
    const saved = JSON.parse(await report.innerText());
    assert.equal(saved.mockRequests.extractions, 4, 'retry extracts only the second box');
    assert.equal(saved.palace.length, 2);
    assert.equal(saved.neural[0].memories.length, 1);
    assert.equal(saved.neural[0].memories[0].date, '2018-06-12');
    assert.match(saved.neural[0].memories[0].summary, /借给小雨外套/);
    assert.doesNotMatch(saved.neural[0].memories[0].summary, /剧情《/);
    assert.equal(saved.neural[1].memories.length, 1);
    assert.equal(saved.neural[1].memories[0].date, '2018-06-13');
    assert.match(saved.neural[1].memories[0].summary, /剧情《雨夜车站》的经历/);
    assert.equal(saved.receipts[0].memories['qa-story-palace'].asRealPast, true);
    assert.equal(saved.receipts[0].notes['qa-story-palace'].creationNote, true);
    assert.equal(saved.receipts[1].memories['qa-story-neural'].destination, 'neural');
    assert.equal(saved.receipts[1].memories['qa-story-palace'], undefined);
    assert.equal(saved.chatWatermark, '60');
    assert.equal(saved.hiddenThrough, 70);
    assert.deepEqual(errors, []);
    console.log('PASS: 同盒双回执、部分失败续跑、真实与虚构、宫殿和神经链接及私聊水位');
} finally {
    await browser.close();
}
