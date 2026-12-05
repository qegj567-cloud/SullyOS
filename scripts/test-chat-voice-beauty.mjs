import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({ headless: true, ...(process.env.QA_BROWSER ? { channel: process.env.QA_BROWSER } : {}) });
try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.goto(`${process.env.SAR_QA_URL || 'http://127.0.0.1:5199'}/test/fixtures/chat-voice-beauty.html`);
    await page.locator('textarea').waitFor();
    // Reproduce the layout constraint without copying a community author's work.
    const legacyCss = `
        .sully-chat-input-wrap { display:block!important; position:static!important; }
        .sully-chat-textarea { display:block!important; width:100%!important; height:38px!important; }
        .sully-chat-input-wrap > button:last-child { position:absolute; bottom:0; right:50%; }
        .sully-chat-composer { padding-bottom:44px; }
    `;
    const content = await page.evaluate(css => window.voiceBeautyQA.resolveCss(css), legacyCss);
    await page.addStyleTag({ content });
    for (const width of [320, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        const input = page.locator('.sully-chat-textarea');
        const voice = page.locator('.sully-chat-voice-button');
        const emoji = page.locator('.sully-chat-emoji-button');
        await input.fill('测试');
        const a = await input.boundingBox(), b = await voice.boundingBox();
        assert(b.x >= a.x + a.width - 1, 'microphone does not cover input');
        assert(Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) < 2, 'microphone stays on the text row');
        await voice.click();
        await page.locator('dialog[open]').waitFor();
        await page.getByRole('button', { name: '关闭语音输入', exact: true }).click();
        await emoji.click();
        assert.equal(await page.evaluate(() => window.voiceBeautyQA.panel), 'emojis');
        await emoji.click();
        const count = await page.evaluate(() => window.voiceBeautyQA.sent);
        await page.locator('.sully-chat-send-button').click();
        assert.equal(await page.evaluate(() => window.voiceBeautyQA.sent), count + 1);
    }
    console.log('PASS: legacy block layout, voice/emoji controls, sending at 320/390/430px');
} finally {
    await browser.close();
}
