// Run against the same isolated Vite fixture as test-date-companion.mjs.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ headless: true, channel: process.env.DATE_TEST_BROWSER || 'msedge' });
const page = await browser.newPage({ viewport: { width: 345, height: 768 }, hasTouch: true });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const base = process.env.DATE_TEST_BASE_URL || 'http://127.0.0.1:4181';
const button = name => page.getByRole('button', { name, exact: true });
const waitForRequest = n => page.waitForFunction(n => window.turns.length >= n, n);
const aborted = n => page.evaluate(n => window.turns[n].signal.aborted, n);
const finish = (n, text) => page.evaluate(([n, text]) => window.turns[n].resolve(text), [n, text]);
const rows = thread => page.evaluate(async thread => {
    const { DB } = await import('/utils/db.ts');
    return (await DB.getMessagesByCharId(thread, true)).map(row => row.content);
}, thread);
try {
    await page.addInitScript(() => {
        localStorage.setItem('sully-date-entry-guide-v1', 'seen');
        const original = window.fetch.bind(window);
        window.turns = [];
        // Deliberately ignore abort. A late response must never replace a newer one.
        window.fetch = (url, init) => {
            if (!String(url).startsWith('https://date-companion.example.invalid/')) return original(url, init);
            return new Promise(resolve => window.turns.push({
                signal: init.signal,
                resolve: content => resolve(Response.json({ choices: [{ message: { content } }] })),
            }));
        };
    });
    await page.goto(base + '/test/fixtures/date-companion.html', { timeout: 180000 });
    await page.getByText('林间', { exact: true }).click({ timeout: 180000 });
    await page.getByText('直接见面', { exact: true }).click();
    await button('确认进入见面').click();
    await button('展示输入框').click();
    await page.getByLabel('见面输入').fill('先坐下。');
    await button('发送').click();
    await waitForRequest(1);
    await button('测试挂起').click();
    assert.equal(await aborted(0), false);
    await button('测试恢复').click();
    await button('停止生成').tap();
    assert.equal(await aborted(0), true);
    await button('重试').click();
    await waitForRequest(2);
    await finish(1, '[normal] "新回复。"');
    await button('停止生成').waitFor({ state: 'hidden' });
    await finish(0, '迟到的旧回复');
    await button('打开见面菜单').click();
    await button('重新生成').click();
    await button('重新生成').click();
    await waitForRequest(3);
    await button('停止生成').tap();
    await finish(2, '重写不能替换原文');
    await button('打开见面菜单').click();
    await button('离开').click();
    assert.deepEqual(await rows('fixture-date-companion'), ['先坐下。', '[normal] "新回复。"']);

    await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const { createStoryTheaterDraft } = await import('/utils/storyTheater.ts');
        await DB.saveStoryTheater({ ...createStoryTheaterDraft(), id: 'stop-test', title: '停笔测试',
            characterIds: ['fixture-date-companion'], archiveMode: 'manual' });
    });
    await button('剧情').click();
    const openStory = () => page.getByText('停笔测试', { exact: true }).click();
    await openStory();
    const input = page.locator('.meeting-story-input');
    const send = page.locator('.story-send-button');
    await input.fill('开门。');
    await send.tap();
    await waitForRequest(4);
    await button('停止生成').tap();
    assert.equal(await aborted(3), true);
    assert.equal(await input.inputValue(), '');
    await input.fill('再打开灯。');
    await send.tap();
    await waitForRequest(5);
    await page.locator('.meeting-story-header button').first().click();
    assert.equal(await aborted(4), true);
    await openStory();
    await page.getByText('再打开灯。', { exact: true }).waitFor();
    await send.tap();
    await waitForRequest(6);
    const story = '<scene_header>地点｜家里</scene_header><story_text>灯亮了。</story_text>';
    await finish(5, story);
    await page.getByText('灯亮了。', { exact: true }).waitFor();
    await finish(3, '迟到一');
    await finish(4, '迟到二');
    await button('换一种写法').click();
    await button('重新生成').click();
    await waitForRequest(7);
    await button('停止生成').tap();
    await finish(6, '迟到三');
    assert.deepEqual(await rows('story-theater:stop-test'), ['开门。', '再打开灯。', story]);
    assert.equal(await page.evaluate(() => window.turns.length), 7);
    assert.deepEqual(errors, []);
    console.log('PASS: 见面挂起后停止与重试、剧场停止后补发与退出重进、两种重写停止、迟到回复未落库');
} catch (error) {
    console.error(errors, (await page.locator('body').innerText()).slice(-500));
    throw error;
} finally {
    await browser.close();
}
