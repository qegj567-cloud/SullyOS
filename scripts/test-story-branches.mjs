import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const { chromium } = process.env.PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
    : createRequire(import.meta.url)(process.env.SULLY_PLAYWRIGHT_PATH || 'playwright');

const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL, executablePath: process.env.SULLY_BROWSER_PATH || undefined });
const fixture = 'http://127.0.0.1:5193/test/fixtures/story-branches.html';
try {
    for (const width of [320, 390]) {
        const context = await browser.newContext({ viewport: { width, height: 844 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        const button = (name, exact = true) => page.getByRole('button', { name, exact });
        const heading = name => page.getByRole('heading', { name, exact: true });
        const checkWidth = async () => {
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '内容超出手机宽度');
        };
        const timeline = () => page.getByRole('navigation', { name: '剧情分支' }).getByRole('button').first().click();
        try {
            await page.goto(fixture + (width === 320 ? '?dark' : ''));
            await page.getByRole('button').filter({ has: heading('冬至渡口') }).click();
            await timeline();
            await heading('分支时间轴').waitFor();
            await checkWidth();
            const floor = page.getByRole('spinbutton');
            await floor.fill('2');
            await page.getByLabel('这一层的剧情日期').fill('冬至黄昏');
            await button('保存日期').click();
            await page.locator('ol').getByText('冬至黄昏').waitFor();
            await button('从此处分支').click();
            await page.getByLabel('新分支名称').fill('梦境');
            await page.getByLabel('分支起始日期（选填）').fill('梦境第一日');
            await button('创建并进入').click();
            await page.getByRole('navigation', { name: '剧情分支' }).getByText(/梦境/).waitFor();
            await timeline();
            await page.locator('ol').getByText('梦境第一日').waitFor();
            assert.equal(await floor.getAttribute('max'), '2');
            await button(/主线.*切换/, false).click();
            await page.waitForFunction(() => document.querySelector('input[type="number"]')?.max === '4');
            await button('返回剧情').click();
            await button('剧情设置').click();
            await button('手动总结').last().click();
            await heading('归档前确认').waitFor();
            await checkWidth();
            await button('添加一条记忆').click();
            await page.getByRole('status').filter({ hasText: '第 2 条记忆缺少正文' }).waitFor();
            assert(await button(/确认归档/, false).isDisabled());
            await button('移除第 2 条记忆').click();
            const first = page.getByLabel('记忆正文').first();
            await first.evaluate(area => area.setSelectionRange(area.value.indexOf('后来'), area.value.indexOf('后来')));
            await button('从光标拆开').click();
            assert.equal(await page.getByLabel('记忆正文').count(), 2);
            await page.getByLabel('剧情日期（选填）').last().fill('三年后');
            await button('保存草稿并返回').click();
            await button(/校对归档/, false).click();
            assert.equal(await page.getByLabel('剧情日期（选填）').last().inputValue(), '三年后');
            await button(/确认归档（2 条）/, false).click();
            await timeline();
            await page.locator('ol').getByText('三年后').waitFor();
            await page.locator('ol').getByText('后来他们到了渡口。').waitFor();
            await checkWidth();
            await page.getByText(/要删除分支，请返回剧情列表/).waitFor();
            await button('返回剧情').click();
            await page.locator('header.meeting-story-header button').first().click();
            const removeMain = button('删除「冬至渡口」的主线');
            const removeBranch = button('删除「冬至渡口」的分支「梦境」');
            const dialog = page.getByRole('dialog');
            await removeMain.click();
            await dialog.getByText(/所有分支都会保留/).waitFor();
            await dialog.getByRole('button', { name: '取消' }).click();
            await removeBranch.click();
            await dialog.getByText(/冬至渡口.*分支「梦境」/).waitFor();
            await dialog.getByText(/子分支都会保留/).waitFor();
            await checkWidth();
            if (width === 320) {
                await dialog.getByRole('button', { name: '删除分支' }).click();
                await button('删除剧情 冬至渡口').waitFor();
                assert.equal(await removeBranch.count(), 0);
            } else {
                await dialog.getByRole('button', { name: '取消' }).click();
                await removeMain.click();
                await dialog.getByRole('button', { name: '删除主线' }).click();
                await dialog.waitFor({ state: 'hidden' });
                await removeBranch.waitFor();
                assert.equal(await removeMain.count(), 0);
            }
            assert.equal(await heading('冬至渡口').count(), 1);
            await checkWidth();
            const preset = await page.evaluate(async () => {
                const { BUILTIN_NIGHT_SCREENING_PRESET, duplicateStoryPreset } = await import('/utils/storyTheater.ts');
                const { document } = duplicateStoryPreset(BUILTIN_NIGHT_SCREENING_PRESET);
                document.name = '旧版副本';
                document.prompts.push({ id: 'extra', name: '新增规则', role: 'system', enabled: true, content: '渡口的钟声' });
                document.prompts.push({ ...document.prompts.at(-1), id: 'same-text' });
                return document;
            });
            await page.locator('input[type=file]').setInputFiles({
                name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(preset)),
            });
            await button('合并去重').click();
            await dialog.getByText(/新增 1 条/).waitFor();
            await dialog.getByRole('button', { name: '取消' }).click();
            await button('合并去重').click();
            await dialog.getByLabel('新副本名称').fill('新版合并');
            assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
            await button('合并并另存副本').click();
            await page.getByText('新版合并', { exact: true }).waitFor();
            assert.equal(await button('合并去重').count(), 2);
            await page.getByRole('button').filter({ has: heading('冬至渡口') }).click();
            await button('剧情设置').click();
            const picker = page.locator('select').filter({ has: page.locator('option', { hasText: '新版合并' }) });
            assert.notEqual(await picker.locator('option:checked').textContent(), '新版合并');
            await picker.selectOption({ label: '新版合并' });
            await button('保存并进入').click();
            await button('剧情设置').click();
            assert.equal(await picker.locator('option:checked').textContent(), '新版合并');
            await checkWidth();
            assert.deepEqual(errors, []);
            console.log('PASS: ' + width + 'px timeline, fork, archive review, delete one line, cancel, merge and equip preset');
        } catch (error) {
            console.error(errors, await page.locator('body').innerText());
            throw error;
        } finally { await context.close(); }
    }
    for (const strategy of ['summary', 'vector']) {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const page = await context.newPage();
        try {
            await page.goto(fixture + '?auto=' + strategy);
            await page.getByRole('button').filter({ has: page.getByRole('heading', { name: '冬至渡口' }) }).click();
            await page.getByPlaceholder(/写下动作/).fill('我在冬至回到渡口。');
            await page.getByTitle('推进', { exact: true }).click();
            await page.getByRole('heading', { name: '归档前确认' }).waitFor();
            await page.getByRole('button', { name: /确认归档（1 条）/ }).click();
            await page.getByRole('navigation', { name: '剧情分支' }).getByRole('button').first().click();
            await page.locator('ol').getByText('冬至', { exact: true }).waitFor();
            console.log('PASS: automatic ' + strategy + ' post-reply review, commit and timeline');
        } catch (error) {
            console.error(await page.locator('body').innerText());
            throw error;
        } finally { await context.close(); }
    }
    const faultContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const faultPage = await faultContext.newPage();
    try {
        await faultPage.addInitScript(() => {
            window.fixtureExtractionCount = 0;
            window.addEventListener('fixture-story-extraction', () => window.fixtureExtractionCount++);
        });
        await faultPage.goto(fixture + '?auto=vector&archive-fault');
        await faultPage.getByRole('button').filter({ has: faultPage.getByRole('heading', { name: '冬至渡口' }) }).click();
        await faultPage.getByRole('button', { name: '立即归档' }).waitFor();
        await faultPage.getByPlaceholder(/写下动作/).fill('我在渡口回头。');
        await faultPage.getByTitle('推进', { exact: true }).click();
        const retry = faultPage.getByRole('button', { name: '重试归档' });
        await faultPage.getByText(/全零向量/).first().waitFor();
        await faultPage.getByText('阿禾望向渡口。', { exact: true }).waitFor();
        const archiveState = () => faultPage.evaluate(async () => {
            const { DB } = await import('/utils/db.ts');
            const { MemoryNodeDB, MemoryVectorDB } = await import('/utils/memoryPalace/db.ts');
            const id = 'branch-fixture-story';
            const thread = 'story-theater:' + id;
            const entry = (await DB.getStoryTheaters()).find(item => item.id === id);
            const rows = await DB.getMessagesByCharId(thread, true);
            return [entry.archives.length, rows.filter(row => row.metadata?.theaterArchived).length,
                (await MemoryNodeDB.getByCharId(thread)).length, (await MemoryVectorDB.getAllByCharId(thread)).length,
                rows.length, window.fixtureExtractionCount];
        });
        assert.deepEqual(await archiveState(), [0, 0, 0, 0, 8, 1]);
        await retry.click();
        await faultPage.getByText('已存入本剧情专属记忆', { exact: true }).first().waitFor();
        assert.deepEqual(await archiveState(), [1, 6, 1, 1, 8, 2]);
        await faultPage.evaluate(async () => {
            const { MemoryNodeDB } = await import('/utils/memoryPalace/db.ts');
            const read = MemoryNodeDB.getByCharId;
            MemoryNodeDB.getByCharId = async (...args) => {
                MemoryNodeDB.getByCharId = read;
                throw new Error('fixture: read interrupted');
            };
        });
        await faultPage.getByRole('button', { name: '本剧情向量记忆' }).click();
        await faultPage.getByRole('alert').getByText('读取剧情向量记忆失败').waitFor();
        assert.equal(await faultPage.getByText(/^(还没有|暂无)向量归档$/).count(), 0);
        await faultPage.getByRole('button', { name: '重新读取' }).click();
        await faultPage.getByText(/渡船在天亮前靠岸/).waitFor();
        console.log('PASS: failed automatic vector archive keeps all floors, shows the cause and retries without a new turn');
    } catch (error) {
        console.error(await faultPage.locator('body').innerText());
        throw error;
    } finally { await faultContext.close(); }

    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
        const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
        const navigation = page.getByRole('navigation', { name: '剧情分支' });
        const openTimeline = () => navigation.getByRole('button').first().click();
        const send = async text => {
            await page.getByPlaceholder(/写下动作/).fill(text);
            await page.getByTitle('推进', { exact: true }).click();
        };
        const switchTo = async name => {
            await openTimeline();
            await button(new RegExp(name + '.*切换')).click();
            await page.locator('button[aria-current=true]').filter({ hasText: name }).waitFor();
        };
        const fork = async name => {
            await button('最新层').click();
            await button('从此处分支').click();
            await page.getByLabel('新分支名称').fill(name);
            await button('创建并进入').click();
            await navigation.getByText(name, { exact: true }).waitFor();
        };
        const siblings = [
            { name: '上游线', date: '霜降前二日', fact: '玉佩被锁进青铜浮雕匣。', floor: '父亲只在柳树下留下九色纸鸢。' },
            { name: '下游线', date: '暮春第四日', fact: '玉佩被缝进织锦香囊。', floor: '姑姑只在梅林边留下青缎绳结。' },
        ];
        await page.addInitScript(() => {
            window.fixtureStoryRequests = [];
            window.addEventListener('fixture-story-completion', event => window.fixtureStoryRequests.push(event.detail));
        });
        await page.goto(fixture + '?auto=vector&observe');
        await page.getByRole('button').filter({ has: page.getByRole('heading', { name: '冬至渡口' }) }).click();
        await openTimeline();
        for (const [index, sibling] of siblings.entries()) {
            // Both forks start at the same four floors, before any branch-specific memory exists.
            if (index > 0) await switchTo('主线');
            await fork(sibling.name);
            await send(sibling.floor);
            await page.getByRole('heading', { name: '归档前确认' }).waitFor();
            await page.getByLabel('记忆正文').fill(sibling.fact);
            await page.getByLabel('剧情日期（选填）').fill(sibling.date);
            await button(/确认归档（1 条）/).click();
            await navigation.waitFor();
        }
        for (const [index, sibling] of siblings.entries()) {
            const other = siblings[1 - index];
            await switchTo(sibling.name);
            await button('返回剧情').click();
            const query = '我记得那枚玉佩。它被收到哪里去了？';
            await page.evaluate(() => { window.fixtureStoryRequests.length = 0; });
            await send(query);
            await page.waitForFunction(() => window.fixtureStoryRequests.length > 0);
            const messages = await page.evaluate(() => window.fixtureStoryRequests.at(-1));
            const text = messages.map(message => message.content).join('\n');
            const recall = text.match(/【本剧情共享档案开始】([\s\S]*?)【本剧情共享档案结束】/)?.[1] || '';
            assert(text.includes(query), '检查的是本轮续写请求');
            assert(recall.includes(sibling.fact) && recall.includes(sibling.date), '专属向量召回须带回校对后的事实和日期');
            assert(text.includes(sibling.floor), '本分支最近的未归档楼层应保留');
            for (const forbidden of [other.fact, other.date, other.floor]) {
                assert(!text.includes(forbidden), '另一个分支的原文或向量记忆进入了请求');
            }
        }
        console.log('PASS: both sibling continuations recall their corrected facts and dates, with no sibling history or recall');
    } catch (error) {
        console.error(await page.locator('body').innerText());
        throw error;
    } finally { await context.close(); }
} finally { await browser.close(); }
