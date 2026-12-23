import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const { chromium } = process.env.PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
    : createRequire(import.meta.url)(process.env.SULLY_PLAYWRIGHT_PATH || 'playwright');
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL, executablePath: process.env.SULLY_BROWSER_PATH || undefined });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const story = title => page.getByRole('button').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    const button = name => page.getByRole('button', { name, exact: true });
    await page.goto('http://127.0.0.1:5193/test/fixtures/story-branches.html?auto=vector');
    await story('冬至渡口').waitFor();
    await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const { storyTheaterThreadId } = await import('/utils/storyTheater.ts');
        const { forkStoryBranch } = await import('/utils/storyTheaterBranches.ts');
        const [entry] = await DB.getStoryTheaters();
        const sourceThread = storyTheaterThreadId(entry.id);
        const setup = { ...entry, archiveAfter: 4, archiveKeepRecent: 2, archiveReviewEnabled: false };
        await DB.saveStoryTheater(setup);
        const floors = await DB.getMessagesByCharId(sourceThread, true);
        const branch = await forkStoryBranch({ entryId: entry.id, afterMessageId: floors.at(-1).id, name: '第二条线' });
        await DB.saveStoryTheater({ ...branch, archiveKeepRecent: 3 });
    });
    await page.reload();
    await story('冬至渡口').waitFor();
    await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const read = DB.getMessagesByCharId;
        DB.getMessagesByCharId = () => {
            DB.getMessagesByCharId = read;
            return Promise.reject(new Error('fixture read error'));
        };
    });
    await story('冬至渡口').click();
    await page.getByRole('alert').filter({ hasText: '暂时读不到本剧情的楼层' }).waitFor();
    assert.equal(await page.getByText('Opening note', { exact: true }).count(), 0);
    assert.equal(await button('继续当前剧情').isDisabled(), true);
    await button('重新读取楼层').click();
    await button('立即归档').waitFor();
    await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const read = DB.getStoryTheaters;
        DB.getStoryTheaters = () => {
            DB.getStoryTheaters = read;
            return Promise.reject(new Error('fixture archive unavailable'));
        };
    });
    await button('立即归档').click();
    await page.getByRole('alert').filter({ hasText: 'fixture archive unavailable' }).waitFor();
    await page.locator('header button').first().click();
    await story('冬至渡口 · 第二条线').click();
    await page.getByText(/为保留最近的完整对话/).waitFor();
    assert.equal(await button('重试归档').count(), 0);
    assert.equal(await button('立即归档').count(), 0);
    assert.equal(await page.getByText(/fixture archive unavailable/).count(), 0);
    await page.locator('header button').first().click();
    await story('冬至渡口').click();
    await page.getByRole('alert').filter({ hasText: 'fixture archive unavailable' }).waitFor();
    await button('重试归档').waitFor();
    assert.deepEqual(errors, []);
    console.log('PASS: story floor read retry, intact-turn wait, branch-specific archive failure and retry after reopening');
} finally {
    await browser.close();
}
