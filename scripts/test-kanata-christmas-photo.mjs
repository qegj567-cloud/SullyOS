// Local Vite fixture only. Uses a fresh Playwright profile with all external requests blocked.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const base = new URL(process.env.KANATA_QA_BASE || 'http://127.0.0.1:5177').origin;
const out = 'output/kanata-christmas-photo-qa';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge' });
const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Shanghai', reducedMotion: 'reduce', acceptDownloads: true,
});
await context.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.fulfill({ status: 200, body: '' }));
const page = await context.newPage(), errors = [];
page.setDefaultTimeout(30000);
page.on('pageerror', error => errors.push(error.message));
const button = name => page.getByRole('button', { name, exact: true });
const click = name => button(name).click();
const studio = page.getByRole('dialog', { name: '圣诞合照', exact: true });
const canvas = studio.locator('canvas[width="1296"][height="1120"]');
const print = page.getByRole('img', { name: '彼方圣诞特快合照', exact: true });
const entry = '圣诞特快 · 合照 · 已收录';
const guest = button('调整小雪的位置');
const shot = name => page.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });
const event = () => page.evaluate(async () => (await import('/utils/vrWorld/fishingMarket.ts')).readFishingMarketState().kanataChristmas);
const next = async count => {
    for (let i = 0; i < count; i++) await click('继续对话');
};

async function enter() {
    await page.reload({ timeout: 90000 });
    await button('SAR').click({ timeout: 90000 });
    await button('打开仓库').waitFor();
}

async function openAlbum() {
    await click('打开仓库');
    await click('打开收集图鉴');
    await page.getByRole('button', { name: /^圣诞节图鉴 · 已收录/ }).click();
    await page.getByRole('heading', { name: '圣诞节图鉴', exact: true }).waitFor();
}

async function setResidents(enabled) {
    await click('活动室设置');
    const toggle = page.getByRole('switch', { name: '显示常驻 NPC', exact: true });
    assert.equal(await toggle.getAttribute('aria-checked'), String(!enabled));
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'), String(enabled));
    await click('返回活动室');
}

// Sample the scenery above the actors. A tab selection alone does not prove that the canvas updated.
async function scenery() {
    await button('拍照').click({ trial: true });
    return canvas.evaluate(el => {
        const ctx = el.getContext('2d');
        return [200, 440, 690, 1020].flatMap(x => [...ctx.getImageData(x, 185, 1, 1).data]);
    });
}

async function capture(retake = false) {
    await click('拍照');
    const dialogue = page.getByRole('dialog', { name: '按快门之前', exact: true });
    for (const text of retake ? [] : ['等一下。', '怎么了？', '……它又只露了个帽子。']) {
        await dialogue.getByText(text, { exact: true }).waitFor();
        await click('继续对话');
    }
    await button('重拍').waitFor();
    await button('收进图鉴').waitFor();
    await print.waitFor();
    assert.equal((await event()).photo, undefined, 'Preview must not already commit the photo');
}

async function downloadPrint() {
    await print.waitFor();
    assert.deepEqual(await print.evaluate(async img => {
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
    }), [1296, 1120]);
    const [file] = await Promise.all([page.waitForEvent('download'), click('下载合照')]);
    assert.match(file.suggestedFilename(), /\.png$/i);
    const png = readFileSync(await file.path());
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1296, 1120]);
    return png;
}

try {
    await page.clock.setFixedTime(new Date('2026-12-25T10:00:00+08:00'));
    await page.goto(base + '/test/fixtures/kanata.html?npcs=show', { timeout: 90000 });
    await button('SAR').waitFor({ timeout: 90000 });
    await page.evaluate(async () => {
        const { DB } = await import('/utils/db.ts');
        const { SAR_FACILITY_IDS, sarFacilityGuideKey } = await import('/utils/vrWorld/sarFacilityGuides.ts');
        const { finishChristmasDialogue } = await import('/utils/vrWorld/kanataChristmas.ts');
        const { mutateFishingMarket } = await import('/utils/vrWorld/fishingMarket.ts');
        SAR_FACILITY_IDS.forEach(id => localStorage.setItem(sarFacilityGuideKey(id), 'done'));
        // No chibi and an unreadable portrait must still allow the snow guest to pose and shoot.
        await DB.saveUserProfile({ ...await DB.getUserProfile(), name: '小雨', avatar: 'data:image/png;base64,AA==' });
        await DB.saveCharacter({ id: 'xmas-guest', name: '小雪', avatar: '', systemPrompt: '测试角色',
            vrState: { enabled: true, activityMode: 'manual', intervalMinutes: 120, currentRoom: 'sar', sarActivity: 'fishing',
                chibi: { img: '/assets/sar/aiven-chibi.png', scale: 1, offsetY: 0, flip: true } } });
        await mutateFishingMarket(state => finishChristmasDialogue(state, 'aiven', '小雨'));
    });
    await enter();
    assert.deepEqual((await event()).completed, ['aiven']);
    assert.equal(await button('圣诞合照').count(), 0);
    await click('与凯恩交谈');
    await page.getByText('稍等！先别坐！', { exact: true }).waitFor();
    await next(4);
    await click('我来晚了吗？');
    await next(7);
    await page.getByText('收到圣诞特快车票！', { exact: true }).waitFor();
    await click('收好');
    assert.deepEqual((await event()).completed, ['aiven', 'caian']);
    await page.getByText('诶，等一下！', { exact: true }).waitFor();
    await next(1);
    const invitation = page.getByText('难得人这么齐，拍张合照呗？', { exact: true });
    await invitation.waitFor();
    assert.equal(await button('好啊！').count(), 0);
    await next(1);
    await invitation.waitFor();
    await button('等我换个衣服！').waitFor();
    await click('好啊！');
    await studio.waitFor();
    await canvas.waitFor();
    assert.equal(await guest.count(), 0);
    const train = await scenery();
    await shot('01-train');
    await click('入镜成员');
    await click('邀请小雪');
    await guest.waitFor();
    for (const actor of ['凯恩', '小雨', '艾文', '小雪']) assert.equal(await button('调整' + actor + '的位置').count(), 1);
    await guest.click({ trial: true });
    const box = await guest.boundingBox();
    assert(box && box.width > 0 && box.height > 0);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 8, y - 34, { steps: 5 });
    await page.mouse.up();
    assert((await guest.boundingBox()).y < box.y - 10, 'The invited friend should follow the drag');
    const roomOutfit = (await event()).costumes['xmas-guest'];
    await click('换装');
    await click('圣诞小披风');
    assert.equal(await button('圣诞小披风').getAttribute('aria-pressed'), 'true');
    assert.equal((await event()).costumes['xmas-guest'], roomOutfit);
    await click('取景地');
    for (const old of ['SAR 柜台', '活动室沙发', '钓鱼池']) {
        assert.equal(await studio.getByRole('button', { name: old, exact: true }).count(), 0);
    }
    const sarButton = studio.getByRole('button', { name: 'SAR 活动室', exact: true });
    await sarButton.click();
    const christmasTree = await scenery();
    await shot('02-sar');
    const zoom = studio.getByRole('slider', {name: '背景大小'});
    await zoom.press('Home');
    const fullWidth = await scenery();
    const area = await studio.locator('.k-photo-stage').boundingBox();
    const before = await guest.boundingBox();
    await page.mouse.move(area.x + area.width * .5, area.y + area.height * .24);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * .5, area.y - 30, {steps: 6});
    await page.mouse.up();
    const panned = await scenery();
    assert.notDeepEqual(panned, fullWidth, 'SAR pans at 1x without moving people');
    assert.deepEqual(await guest.boundingBox(), before);
    await sarButton.click();
    assert.deepEqual(await scenery(), panned, 'A repeated tap must preserve the framing');
    await click('还原取景');
    assert.deepEqual(await scenery(), christmasTree);
    await studio.getByRole('button', { name: '图书馆', exact: true }).click();
    const library = await scenery();
    assert.notDeepEqual(library, train);
    await shot('02-library');
    await click('壁炉旁');
    const hearth = await scenery();
    assert.notDeepEqual(hearth, train);
    assert.notDeepEqual(hearth, library);
    await shot('02-fireside');
    await capture();
    await shot('03-preview');
    await click('重拍');
    await guest.waitFor();
    // Rasterizing SVG artwork again can round a channel up or down by one.
    assert((await scenery()).every((channel, i) => Math.abs(channel - hearth[i]) <= 1),
        'Retaking keeps the chosen background and framing');
    await capture(true);
    await click('收进图鉴');
    await button('完成').waitFor();
    const saved = await event();
    assert.match(saved.photo, /^blobref:/);
    // Edge can keep a download-only blank tab alive, which blocks the next clock change.
    // Compare the actual original blob with the file downloaded after the next launch.
    const original = Buffer.from(await print.evaluate(async img => {
        await img.decode();
        const blob = await (await fetch(img.src)).blob();
        return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }), 'base64');
    await shot('04-collected');
    await click('完成');
    await studio.waitFor({ state: 'hidden' });
    assert.equal(await button('圣诞合照').count(), 0);

    // A fresh launch after midnight must load the archived image independently of today's scenery.
    await page.clock.setFixedTime(new Date('2026-12-26T00:00:00+08:00'));
    await enter();
    const room = page.locator('.sar-room-background');
    await room.waitFor();
    assert.doesNotMatch(await room.getAttribute('src'), /christmas/);
    assert.equal(await button('圣诞合照').count(), 0);
    await openAlbum();
    await click(entry);
    assert(original.equals(await downloadPrint()), 'The gallery must export the exact same PNG after reload');
    await shot('05-gallery');
    await click('返回分类图鉴');
    await click('返回图鉴总览');
    await click('返回随身仓库');
    await click('返回活动室');

    await setResidents(false);
    await openAlbum();
    assert.equal(await button(entry).count(), 0);
    assert.equal(await button('下载合照').count(), 0);
    assert.equal((await event()).photo, saved.photo);
    await click('返回图鉴总览');
    await click('返回随身仓库');
    await click('返回活动室');
    await setResidents(true);
    await openAlbum();
    await click(entry);
    await print.waitFor();
    assert.equal((await event()).photo, saved.photo);
    assert.deepEqual(errors, []);
    console.log('PASS Christmas photo invitation, friend drag, backdrop, retake, PNG download, next-day gallery and NPC privacy toggle.');
} catch (error) {
    console.error(error, errors);
    await shot('failure').catch(() => {});
    throw error;
} finally {
    await browser.close();
}
