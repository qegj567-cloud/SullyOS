// Run against the isolated story-branches fixture on port 5193.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';

const { chromium } = process.env.PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
    : createRequire(import.meta.url)(process.env.SULLY_PLAYWRIGHT_PATH || 'playwright');
const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL, executablePath: process.env.SULLY_BROWSER_PATH || undefined });
const output = 'output/story-ux';
async function checkReadingPackages(page, draft, width) {
    const text = await draft.inputValue();
    for (const [preset, game] of [['novel'], ['night'], ['paper'], ['paper', true], ['paper'], ['none']]) {
        await page.evaluate(async ({ preset, game, width }) => {
            const { validateDecoration, portableDecoration, decorationPatches } = await import('/utils/chatDecoration.ts');
            const { STORY_READING_CSS_EXAMPLE, STORY_GAME_CSS_EXAMPLE } = await import('/utils/meetingAppearance.ts');
            const customCss = game ? STORY_GAME_CSS_EXAMPLE : preset === 'paper' ? STORY_READING_CSS_EXAMPLE + `
                .meeting-reading .meeting-story-composer > textarea:nth-child(2) { letter-spacing: 2px; }
                .meeting-reading .meeting-story-meta { font-size: 15px; }
                .meeting-reading .meeting-story-composer > button:first-child { border-radius: 7px; }
                .meeting-reading .meeting-story-composer > button:last-child { border-radius: 17px; }
            ` : undefined;
            let pack = validateDecoration({ format: 'sullyos-chat-decoration', version: 1, name: '装扮回归', parts: { story: { preset, customCss } } });
            if (game) {
                const { stampBeautyCss, cssImportPreset } = await import('/utils/beautyCssAttribution.ts');
                const css = stampBeautyCss(customCss, { name: pack.name, credit: '测试', category: 'story', readingPreset: preset });
                pack = cssImportPreset(css, '测试').preset;
            }
            const installed = await decorationPatches(await portableDecoration(pack), ['story'], 'character', { id: 'branch-fixture-actor' });
            if (installed.theme.storyAppearance.customCss !== customCss) throw Error('剧情装扮样式在导入导出中发生变化');
            if (preset === 'paper' && width === 375) {
                const { renderChatDecorationSample } = await import('/components/chat/ChatDecorationSample.tsx');
                for (const thumbnail of [true, false]) {
                    const { markup, css } = renderChatDecorationSample(pack, 'story-reading', thumbnail ? 'story' : undefined);
                    const host = document.createElement('div');
                    host.style.cssText = 'position:fixed;left:-400px;top:0;width:360px';
                    const shadow = host.attachShadow({ mode: 'open' });
                    const style = document.createElement('style');
                    style.textContent = css;
                    const body = document.createElement('div');
                    body.className = 'beauty-preview-body';
                    body.innerHTML = markup;
                    shadow.append(style, body);
                    document.body.append(host);
                    try {
                        const submit = body.querySelector('.story-send-button');
                        const frame = body.querySelector('main');
                        if (!submit || !!body.querySelector('.meeting-story-v2 .story-speaker') !== !!game
                            || getComputedStyle(submit).borderRadius !== (game ? '16px' : '17px')
                            || submit.getBoundingClientRect().bottom > frame.getBoundingClientRect().bottom + 1)
                            throw Error('装扮预览与实际输入栏不一致 ' + JSON.stringify({game,thumbnail, radius:submit && getComputedStyle(submit).borderRadius}));
                    } finally { host.remove(); }
                }
            }
            window.dispatchEvent(new CustomEvent('fixture-story-appearance', { detail: installed.theme.storyAppearance }));
        }, { preset, game, width });
        await page.locator('[data-reading-preset="' + preset + '"]').waitFor();
        await page.locator(game || preset === 'none' ? '.meeting-story-v2 .story-speaker' : '.meeting-reading .story-quick-preset').waitFor();
        assert.equal(await page.locator('.meeting-story-composer .story-send-button').count(), 1);
        assert.equal(await draft.inputValue(), text, '换装丢失草稿');
        if (preset === 'none') {
            await page.locator('.story-composer .story-speaker').waitFor();
            assert.equal(await page.locator('.meeting-reading').count(), 0);
            continue;
        }
        if (game) {
            const footer = page.locator('.meeting-reading .meeting-story-footer.meeting-story-v2');
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            assert.equal(await footer.locator('.story-speaker').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(57, 89, 79)');
            assert.equal(await footer.locator('.story-send-button[data-action=send]').evaluate(el => getComputedStyle(el).borderRadius), '16px');
            await footer.screenshot({path: output + '/' + width + '-author-v2.png'});
            continue;
        }
        assert.equal(await page.locator('.story-composer, .story-speaker').count(), 0);
        assert.equal(await page.locator('.meeting-reading .story-quick-preset > div > button').count(), 1);
        assert.equal(await page.locator('.meeting-story-note .meeting-story-label').count(), 1);
        const legacy = page.locator('.meeting-reading footer.meeting-story-footer > div > .meeting-story-note + .meeting-story-composer');
        assert.deepEqual(await legacy.evaluate(el => Array.from(el.children, c => c.tagName)), ['SPAN', 'TEXTAREA', 'BUTTON']);
        assert.equal(await legacy.locator(':scope > .story-send-button:last-child').count(), 1);
        if (preset === 'paper') {
            // Wait for the theme swap to paint, including any in-flight colour transitions.
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            const properties = await legacy.evaluate(el => [
                getComputedStyle(el).backgroundColor,
                getComputedStyle(el.children[1]).letterSpacing, getComputedStyle(el.children[1]).fontSize,
                getComputedStyle(el.children[2]).borderRadius,
                getComputedStyle(document.querySelector('.meeting-story-summary .meeting-story-meta')).fontSize,
                getComputedStyle(el.closest('footer')).backgroundColor,
            ]);
            assert.deepEqual(properties, ['rgba(0, 0, 0, 0)', '2px', '16px', '17px', '15px', 'rgb(255, 246, 237)']);
            await page.locator('.meeting-story-footer').screenshot({ path: output + '/' + width + '-reading.png' });
        }
    }
    console.log('PASS', width, 'reading packages, author selectors, draft across appearance changes');
}
try {
    await mkdir(output, { recursive: true });
    for (const [width, height, dark] of [[375, 812, false], [320, 720, true], [812, 375, false]]) {
        const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' });
        const page = await ctx.newPage();
        page.setDefaultTimeout(12000);
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        const button = name => page.getByRole('button', { name, exact: true });
        const capture = async name => {
            await page.screenshot({ path: output + '/' + width + '-' + name + '.png' });
            const overflows = await page.locator('.story-theme, .story-compose-actions, .story-theme :is(header, main, nav, fieldset, summary, footer)').evaluateAll(els =>
                els.filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
                    .map(el => [el.tagName, el.className, el.scrollWidth, el.clientWidth]));
            if (overflows.length) console.log(await page.locator('.story-theme *').evaluateAll(els =>
                els.filter(el => el.getBoundingClientRect().right > innerWidth + 1).slice(0, 5).map(el => [el.tagName, el.className])));
            assert.deepEqual(overflows, [], name + ' 出现横向溢出 ' + JSON.stringify(overflows));
            const send = page.locator('.story-send-button:visible');
            if (await send.count()) {
                const rect = await send.boundingBox();
                assert(rect.y >= 0 && rect.y + rect.height <= height + 1 && rect.width >= 44 && rect.height >= 44,
                    name + ' 发送键超出可视范围或触摸范围过小 ' + JSON.stringify(rect));
                if (['draft', 'composer', 'note'].includes(name)) {
                    await page.locator('.story-writing').screenshot({ path: output + '/' + width + '-' + name + '-bar.png' });
                }
            }
        };
        try {
            await page.goto('http://127.0.0.1:5193/test/fixtures/story-branches.html' + (dark ? '?dark' : ''));
            await page.getByRole('button').filter({ has: page.getByRole('heading', { name: '冬至渡口' }) }).click();
            await page.locator('.story-toolbar').waitFor();
            assert(await page.locator(dark ? '.story-theme-dark' : '.story-theme-light').count());
            await page.locator('button[aria-label="继续当前剧情"]:enabled').waitFor();
            await capture('composer');
            assert.equal(await page.locator('.story-composer .story-send-button').count(), 1);
            assert.equal(await page.locator('.story-composer .story-send-button').evaluate(el => getComputedStyle(el).backgroundImage), 'none');
            assert.equal(await page.locator('.story-speaker').textContent(), '小雨');
            assert.equal(await page.locator('.story-send-button').getAttribute('data-action'), 'continue');
            const draft = page.getByLabel('剧情输入');
            await draft.fill('渡口的风忽然停了。');
            assert.equal(await page.locator('.story-send-button').getAttribute('data-action'), 'send');
            if (width <= 375) await checkReadingPackages(page, draft, width);
            await button('关系备注').click();
            const reason = page.getByLabel('关系变化原因');
            await reason.fill('交还玉佩');
            await button('已察觉').click();
            assert.equal(await button('已察觉').getAttribute('aria-pressed'), 'true');
            await capture('note');
            const noteFooter = await page.locator('.story-writing').evaluate(el => [el.scrollHeight, el.clientHeight]);
            assert(noteFooter[0] <= noteFooter[1] + 1, '关系面板不应挤出编辑区 ' + noteFooter);
            await button('收起关系备注').click();
            await capture('draft');
            await button('关系备注，已填 1 位').click();
            assert.equal(await reason.inputValue(), '交还玉佩');
            await button('清空这位').click();
            assert.equal(await reason.inputValue(), '');
            await button('收起关系备注').click();
            assert.equal(await draft.inputValue(), '渡口的风忽然停了。');
            await button('本剧情快速预设').click();
            await button('应用到本剧情').waitFor();
            await button('关闭快速预设').click();
            assert.equal(await draft.inputValue(), '渡口的风忽然停了。');
            await draft.clear();
            await button('剧情设置').click();
            await button('记忆设置').click();
            await capture('memory');
            await button('记忆输入').click();
            await page.getByRole('spinbutton', { name: /最近原文/ }).fill('0');
            await page.getByText('按类别调整').click();
            await page.getByLabel('召回人物关系').uncheck();
            await page.getByText('只记录，续写时不主动带入').waitFor();
            assert(await page.getByLabel('记录人物关系').isChecked());
            await page.locator('.story-setup summary').evaluate(el => el.scrollIntoView({ block: 'start' }));
            await capture('categories');
            await button('保存并进入').click();
            await button('世界状态').click();
            await button('添加人物关系').click();
            const field = page.getByLabel('人物关系对象 1');
            assert(await field.evaluate(el => el === document.activeElement));
            await field.fill('阿禾 → 师兄');
            await page.getByLabel('人物关系现状 1').fill('渡口交还玉佩后，两人的误会有了转机。');
            await page.getByLabel('固定这条设定').check();
            await button('添加物品去向').click();
            await page.getByLabel('物品去向对象 1').fill('玉佩');
            await page.getByLabel('查找世界状态').fill('阿禾');
            await button('保存').click();
            await page.getByRole('alert').waitFor();
            const item = page.getByLabel('物品去向现状 1');
            assert(await item.evaluate(el => el === document.activeElement));
            await item.fill('师兄收在衣襟里');
            assert.equal(await field.inputValue(), '阿禾 → 师兄');
            await page.getByLabel('查找世界状态').fill('阿禾');
            await page.locator('.story-world main').evaluate(el => { el.scrollTop = 0; });
            await capture('world');
            await button('保存').click();
            await draft.fill('   ');
            assert.equal(await page.locator('.story-send-button').getAttribute('data-action'), 'continue');
            assert.equal(await page.locator('.story-compose-actions button').count(), 3);
            await draft.press('Control+Enter');
            await button('本轮前情').waitFor();
            await button('继续当前剧情').waitFor();
            await page.getByText('（继续）', {exact:true}).waitFor();
            await draft.clear();
            await capture('session');
            await button('本轮前情').click();
            const preview = page.getByRole('region', { name: '本轮带入的剧情内容' });
            assert.match(await preview.innerText(), /师兄收在衣襟里/);
            assert.doesNotMatch(await preview.innerText(), /两人的误会/);
            await capture('recall');
            await button('关系备注').click();
            await capture('recall-and-note');
            await button('收起关系备注').click();
            await button('本轮前情').click();
            await page.locator('.meeting-story-summary').click();
            await page.getByText(/单向读取日常记忆/).waitFor();
            await button('剧情设置').click();
            await button('记忆设置').click();
            assert.equal(await page.getByRole('spinbutton', { name: /最近原文/ }).inputValue(), '0');
            await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
            await page.getByText('按类别调整').click();
            await page.locator('.story-setup summary').evaluate(el => el.scrollIntoView({ block: 'start' }));
            await capture('large-text');
            await button('保存并进入').click();
            await page.locator('button[aria-label="继续当前剧情"]:enabled').waitFor();
            await capture('large-compose');
            assert.deepEqual(errors, []);
            console.log('PASS', width, height, dark ? 'dark' : 'light', 'input, record/recall, validation, world, continuation, large text');
        } catch (e) {
            console.error(errors, (await page.locator('body').innerText()).slice(0, 500));
            await page.screenshot({ path: output + '/' + width + '-failure.png' });
            throw e;
        } finally { await ctx.close(); }
    }
} finally { await browser.close(); }
