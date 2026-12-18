import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');

const browser = await chromium.launch({ headless: true, ...(process.env.QA_BROWSER ? { channel: process.env.QA_BROWSER } : {}) });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${process.env.SAR_QA_URL || 'http://127.0.0.1:5199'}/test/fixtures/chat-voice-beauty.html`);
    await page.locator('textarea').waitFor();
    // Reproduce the layout constraint without copying a community author's work.
    const legacyCss = `
        .sully-chat-input-wrap { display:block!important; position:static!important; }
        .sully-chat-textarea { display:block!important; width:100%!important; height:38px!important; }
        .sully-chat-input-wrap > textarea + button { position:absolute; bottom:0; right:50%; }
        .sully-chat-composer { padding-bottom:44px; }
    `;
    await page.evaluate(css => window.voiceBeautyQA.setCss(css), legacyCss);
    const input = page.locator('.sully-chat-textarea');
    const voice = page.locator('.sully-chat-voice-button');
    const emoji = page.locator('.sully-chat-emoji-button');
    const send = page.locator('.sully-chat-send-button');
    const actions = page.getByRole('button', { name: '聊天功能', exact: true });
    const layout = () => Promise.all([input, emoji, send].map(control => control.boundingBox()));

    async function checkVoiceDialog() {
        await page.locator('dialog[open]').waitFor();
        await page.getByRole('button', { name: '关闭语音输入', exact: true }).click();
        assert.equal(await input.inputValue(), '测试', 'opening and closing voice retains the draft');
    }
    async function openVoiceFromLastPage() {
        await actions.click();
        const dots = page.locator('.sully-chat-page-dot');
        const pages = page.locator('.sully-chat-action-page');
        const count = await pages.count();
        assert(count > 1);
        for (let i = 0; i < count; i++) {
            await dots.nth(i).click();
            const group = pages.nth(i);
            assert(await group.isVisible());
            const item = group.getByRole('button', { name: '发语音', exact: true });
            assert.equal(await item.count(), Number(i === count - 1), 'only the final page offers voice input');
            if (i === count - 1) {
                assert.equal(await group.getByRole('button').last().textContent(), '发语音');
                await item.click();
            }
        }
        await checkVoiceDialog();
    }
    async function checkOtherButtons() {
        await emoji.click();
        assert.equal(await page.evaluate(() => window.voiceBeautyQA.panel), 'emojis');
        await emoji.click();
        const count = await page.evaluate(() => window.voiceBeautyQA.sent);
        await send.click();
        assert.equal(await page.evaluate(() => window.voiceBeautyQA.sent), count + 1);
    }
    for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => {
            window.voiceBeautyQA.setVoice(true);
            window.voiceBeautyQA.setMenuOnly(false);
        });
        await voice.waitFor();
        await input.fill('测试');
        const a = await input.boundingBox(), b = await voice.boundingBox();
        assert(b.x >= a.x + a.width - 1, 'microphone does not cover input');
        assert(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) < 2, 'microphone stays on the text row');
        await voice.click();
        await checkVoiceDialog();
        await openVoiceFromLastPage();
        await checkOtherButtons();

        await page.evaluate(() => window.voiceBeautyQA.setMenuOnly(true));
        await voice.waitFor({ state: 'detached' });
        await page.waitForFunction(css => document.querySelector('.sully-chat-root > style')?.textContent === css, legacyCss);
        await input.click();
        assert(await input.evaluate(el => el === document.activeElement), 'textarea accepts taps without a microphone hot zone');
        await openVoiceFromLastPage();
        await checkOtherButtons();
        const menuOnlyLayout = await layout();

        await page.evaluate(() => window.voiceBeautyQA.setVoice(false));
        await actions.click();
        assert.equal(await page.locator('.sully-chat-action-page button').filter({ hasText: /^发语音$/ }).count(), 0);
        await actions.click();
        assert.deepEqual(menuOnlyLayout, await layout(), 'menu-only layout matches the original controls without microphone support');
    }
    console.log('PASS: default and menu-only voice, final menu page, legacy layout and hit targets at 320/390/430px');
} finally {
    await browser.close();
}
