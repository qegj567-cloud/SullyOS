// Run against the local Kanata fixture. All dates, profiles and catches are isolated.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const out = 'output/kanata-christmas-qa';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce' });
const page = await context.newPage(), errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('response', response => {
    if (response.status() >= 400) console.warn(response.status(), response.url());
});
page.setDefaultTimeout(30000);
const base = process.env.KANATA_QA_BASE || 'http://127.0.0.1:5177';
await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.fulfill({ status: 200, body: '' }));
const button = name => page.getByRole('button', { name, exact: true });
const readMarket = () => page.evaluate(async () => (await import('/utils/vrWorld/fishingMarket.ts')).readFishingMarketState());
const next = async count => {
    for (let i = 0; i < count; i++) await button('继续对话').click();
};
async function reveal(count) {
    const list = page.locator('.sar-dialogue-choices__list button');
    const line = page.locator('.srf-line');
    const before = await line.textContent();
    assert.equal(await list.count(), 0);
    const saved = await readMarket();
    await next(1);
    assert.equal(await list.count(), count);
    assert.equal(await line.textContent(), before);
    assert.deepEqual(await readMarket(), saved);
    assert(await button('继续对话').isDisabled());
}
const shot = async name => {
    await page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
};
const enter = async () => {
    await page.reload({ timeout: 90000 });
    await button('SAR').click({ timeout: 90000 });
};
async function localTime(time, resume = true) {
    await page.clock.setFixedTime(new Date('2026-12-' + time + '+08:00'));
    if (resume) await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}
async function readEpisode(npc, first, choice, remaining) {
    await button('与' + npc + '交谈').click();
    await page.getByText(first, { exact: true }).waitFor();
    await next(npc === '凯恩' ? 3 : 2);
    await reveal(3);
    await button(choice).click();
    await next(remaining - 1);
    await page.getByText('收录回忆', { exact: true }).waitFor();
    await next(1);
    await page.locator('.srf-dialog').waitFor({state: 'detached'});
}
try {
    await page.clock.setFixedTime(new Date('2026-12-20T12:00:00+08:00'));
    await page.goto(base + '/test/fixtures/kanata.html?npcs=show', { timeout: 90000 });
    await button('SAR').waitFor({ timeout: 90000 });
    await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const { SAR_FACILITY_IDS, sarFacilityGuideKey } = await import('/utils/vrWorld/sarFacilityGuides.ts');
        SAR_FACILITY_IDS.forEach(id => localStorage.setItem(sarFacilityGuideKey(id), 'done'));
        await DB.saveUserProfile({ ...await DB.getUserProfile(), name: '小雨' });
        await DB.saveCharacter({ id: 'xmas-guest', name: '小雪', avatar: '', systemPrompt: '测试角色',
            vrState: { enabled: true, activityMode: 'manual', intervalMinutes: 120, currentRoom: 'sar', sarActivity: 'fishing',
                chibi: { img: '/assets/sar/aiven-chibi.png', scale: 1, offsetY: 0, flip: true } } });
        const { addCatchToState, createFishingMarketState, rollFishingCatch, saveFishingMarketState } = await import('/utils/vrWorld/fishingMarket.ts');
        const sample = date => rollFishingCatch({ id: 'user', name: '小雨' }, { kind: 'snow', label: '雪', detail: '', source: 'simulated' }, () => 0, date);
        let state = addCatchToState(createFishingMarketState(12), sample(new Date(2026, 9, 29, 12).getTime()));
        for (const speciesId of ['glass-minnow', 'pine-puffer', 'stardust-seahorse', 'winterberry', 'frost-jelly', 'aurora-sail']) {
            state = addCatchToState(state, { ...sample(Date.now()), speciesId });
        }
        await saveFishingMarketState(state);
    });
    await enter();
    const room = page.locator('.sar-room-background');
    await room.waitFor();
    assert.match(await room.getAttribute('src'), /sar-club-room-christmas/);
    await page.waitForFunction(() => document.querySelectorAll('.sar-room-person .kanata-christmas-costume').length === 3);
    await page.waitForFunction(() => [...document.querySelectorAll('.sar-room-person img, .sar-room-background')].every(i => i.complete && i.naturalWidth));
    await shot('00-room');
    await button('查看 小雪').first().click();
    const old = (await readMarket()).kanataChristmas.costumes['xmas-guest'];
    await button('更换圣诞装扮').click();
    await page.waitForFunction(async old => (await import('/utils/vrWorld/fishingMarket.ts')).readFishingMarketState().kanataChristmas.costumes['xmas-guest'] !== old, old);
    await shot('00-closet');
    await button('去除圣诞装扮').click();
    await button('关闭角色弹窗').click();
    assert.equal((await readMarket()).kanataChristmas.costumes['xmas-guest'], null);
    const badges = page.locator('.sar-room-person__quest svg');
    assert.equal(await badges.count(), 0);
    await localTime('21T00:00:00');
    await badges.nth(1).waitFor();
    await readEpisode('凯恩', '快，帮我按住这头！', '够，先试个车！', 8);
    await localTime('24T11:59:59');
    await readEpisode('艾文', '……钓到一顶帽子。', '（把帽子扶正）', 7);
    assert.deepEqual((await readMarket()).kanataChristmas.prelude, ['caian','aiven']);
    assert.equal(await badges.count(), 0);
    // The open room must cross noon and midnight even without a focus event.
    await localTime('24T12:00:00', false);
    await badges.nth(1).waitFor();
    await readEpisode('凯恩', '花生，瓜子，矿泉水——前面的乘客，腿收一下！', '来只小兔子。', 7);
    await localTime('24T23:59:59');
    await readEpisode('艾文', '……帮我找一下恐龙。', '（把围巾扒开一点）', 9);
    const early = await readMarket();
    assert.deepEqual(early.kanataChristmas.eve, ['caian','aiven']);
    assert.deepEqual(early.kanataChristmas.completed, []);
    assert.equal(early.inventory.some(c => c.speciesId === 'christmas-dinosaur'), false);
    await localTime('25T00:00:00', false);
    await badges.nth(1).waitFor();
    const oldNPC = (await readMarket()).kanataChristmas.costumes['sar-npc-caian'];
    await button('与凯恩交谈').click();
    await button('更换圣诞装扮').click();
    await page.waitForFunction(async old => (await import('/utils/vrWorld/fishingMarket.ts')).readFishingMarketState().kanataChristmas.costumes['sar-npc-caian'] !== old, oldNPC);
    await page.getByText('稍等！先别坐！').waitFor();
    await next(3);
    await reveal(4);
    await button('怎么最近彼方都没什么新活动了？').click();
    await next(5);
    await shot('00-finals-line');
    await reveal(3);
    await shot('00-finals');
    await button('我在准备高考。').click();
    await next(1);
    await page.getByText('………………………………', { exact: true }).waitFor();
    await button('离开对话').click();
    assert.deepEqual((await readMarket()).kanataChristmas.completed, []);
    await button('与凯恩交谈').click();
    await page.getByText('稍等！先别坐！').waitFor();
    await next(3);
    await reveal(4);
    await page.mouse.click(8, 28);
    await page.keyboard.press('ArrowRight');
    await shot('01-choices');
    await button('我来晚了吗？').click();
    await next(4);
    await page.getByText('发车时间那一栏，我写的是「等你坐好」。').waitFor();
    await shot('02-ticket-line');
    await next(3);
    await page.getByText('收到圣诞特快车票！').waitFor();
    await shot('03-ticket');
    await button('收好').click();
    await button('与艾文交谈').click();
    await next(2);
    await page.setViewportSize({ width: 320, height: 568 });
    await reveal(3);
    await shot('04-small');
    const choices = await page.locator('.sar-dialogue-choices__list button').evaluateAll(items => items.map(el => el.getBoundingClientRect().bottom));
    assert.equal(choices.length, 3);
    assert(choices.every(y => y > 0 && y <= 568));
    await button('（轻轻碰一下小铃铛）').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await next(1);
    await shot('05-inspector');
    // Reject only the first attempt to write Aiven's gift in this isolated context.
    await page.evaluate(() => {
        const save = Storage.prototype.setItem, put = IDBObjectStore.prototype.put;
        const rejectGift = raw => {
            if (typeof raw !== 'string' || !raw.includes('"kanataChristmas"') || !JSON.parse(raw).kanataChristmas?.completed.includes('aiven')) return;
            Storage.prototype.setItem = save;
            IDBObjectStore.prototype.put = put;
            throw new DOMException('Test storage limit', 'QuotaExceededError');
        };
        Storage.prototype.setItem = function(key, value) {
            if (key === 'vr_fishing_market_v1') rejectGift(value);
            return save.call(this, key, value);
        };
        IDBObjectStore.prototype.put = function(record, ...rest) {
            if (this.name === 'vr_settings') rejectGift(record?.raw);
            return put.call(this, record, ...rest);
        };
    });
    await next(7);
    await page.getByText('没能保存这段回忆，点对话框重试。').waitFor();
    assert.deepEqual((await readMarket()).kanataChristmas.completed, ['caian']);
    await next(1);
    await page.getByText('收到圣诞小恐龙！').waitFor();
    await shot('06-gift');
    await button('卖鱼').click();
    await page.getByText('艾文的收鱼摊', { exact: true }).waitFor();
    const first = await readMarket();
    assert.deepEqual(first.kanataChristmas.completed, ['caian', 'aiven']);
    assert.equal(first.inventory.filter(c => c.speciesId === 'christmas-dinosaur').length, 1);
    assert.equal(first.inventory.filter(c => c.christmasHat).length, 6);
    await page.getByRole('button', { name: /松球鲀/ }).click();
    await page.getByRole('button', { name: /卖给艾文/ }).click();
    await page.getByText(/这条鱼戴着圣诞帽/).waitFor();
    await shot('06-protected');
    await button('取消').click();
    assert.deepEqual((await readMarket()).inventory, first.inventory);
    await enter();
    assert.equal(await page.locator('[data-actor-id="xmas-guest"] .kanata-christmas-costume').count(), 0);
    await button('与凯恩交谈').click();
    await page.locator('.srf-bubble').waitFor();
    await page.waitForFunction(() => JSON.parse(window.render_game_to_text?.() || '{}').mode === 'sar-intro');
    await button('离开对话').click();
    await page.clock.setFixedTime(new Date('2026-12-26T00:00:00+08:00'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForFunction(() => document.querySelectorAll('.kanata-christmas-costume').length === 0);
    assert.doesNotMatch(await room.getAttribute('src'), /christmas/);
    await page.clock.setFixedTime(new Date('2027-03-01T12:00:00+08:00'));
    await enter();
    await button('打开仓库').click();
    await button('打开收集图鉴').click();
    await page.getByRole('button', { name: /圣诞节图鉴/ }).click();
    assert.equal(await page.locator('.kanata-xmas-swatch').count(), 5);
    for (const [memory, first] of [['凯恩 · 试车', '快，帮我按住这头！'], ['艾文 · 围巾里的霸王龙', '……帮我找一下恐龙。']]) {
        await button(memory + ' · 已收录').click();
        await button('重看圣诞节对话').click();
        await page.getByText(first, {exact: true}).waitFor();
        await button('离开对话').click();
        await button('返回分类图鉴').click();
    }
    await shot('06-keepsakes');
    await button('艾文 · 小小检票员 · 已收录').click();
    await button('重看圣诞节对话').click();
    await page.keyboard.press('Escape');
    await button('重看圣诞节对话').click();
    await next(2);
    await reveal(3);
    await button('没带票怎么办？').click();
    await next(7);
    await button('重看圣诞节对话').waitFor();
    const replay = await readMarket();
    assert.deepEqual(replay.kanataChristmas, first.kanataChristmas);
    assert.equal(replay.inventory.filter(c => c.speciesId === 'christmas-dinosaur').length, 1);
    await button('返回分类图鉴').click();
    await button('返回图鉴总览').click();
    await button('鱼类图鉴 · 已收录 6 / 24 种').click();
    await page.getByRole('searchbox', { name: '搜索图鉴' }).fill('圣诞帽');
    assert.equal(await page.locator('.sar-collection-item .fish-santa-hat').count(), 6);
    await page.getByRole('searchbox', { name: '搜索图鉴' }).fill('冬季');
    assert.equal(await page.locator('.sar-collection-item').count(), 9);
    await shot('07-winter');
    await button('极光帆鱼 · 已收录').click();
    await shot('08-detail');
    await enter();
    await button('进入水域').click();
    await button('图鉴').click();
    const atlas = page.locator('[data-species]');
    await atlas.first().waitFor();
    assert.equal(await atlas.getByText(/休渔中/).count(), 9);
    assert.equal(await page.locator('[data-species="glass-minnow"] .kanata-fish-hat').count(), 1);
    assert.equal(await page.locator('[data-species] .fish-santa-hat').count(), 6);
    assert.equal(await page.locator('[data-species="glass-minnow"] .fish-santa-hat').count(), 1);
    await shot('09-two-hats');
    await page.locator('[data-species="aurora-sail"]').scrollIntoViewIfNeeded();
    await shot('09-water');
    assert.deepEqual(errors, []);
    console.log('PASS all six Christmas scenes, local noon and midnight switches, exit, 320px choices, retry, sell, intro, replay, normal scenery, off-season atlas and legacy Halloween hat.');
} catch (error) {
    console.error(error, errors);
    await shot('failure').catch(() => {});
    throw error;
} finally { await browser.close(); }
