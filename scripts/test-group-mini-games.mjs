// Run with Node 24. PLAYWRIGHT_MODULE and PLAYWRIGHT_EXECUTABLE may point to a local Chromium setup.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const out = 'output/group-mini-games';
mkdirSync(out, { recursive: true });
const fixture = 'test/fixtures/group-chat-input.html';
const origin = 'http://127.0.0.1:5187';
const site = path.resolve(out, 'site');
if (!process.env.GROUP_GAME_REUSE_FIXTURE) await build({
    configFile: false, publicDir: false, logLevel: 'error', plugins: [react(), {
        name: 'group-games-fixture-db',
        transform(code, id) {
            if (id.endsWith('/test/fixtures/group-chat-input.tsx')) {
                return code + "\nimport { DB } from '../../utils/db'; window.gameTestDB = DB;";
            }
        },
    }],
    build: { outDir: site, emptyOutDir: false, minify: false, rollupOptions: { input: fixture, external: ['katex'] } },
});
console.log('Starting Chromium with intercepted local assets.');
const browser = await chromium.launch({ headless: true, executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined });
const page = await browser.newPage({ viewport: { width: 320, height: 740 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
const failures = [], apiCalls = [];
page.on('pageerror', e => { failures.push(e.message); console.error('Page error:', e.message); });
await page.addInitScript(() => Object.assign(window, {
    __BUILD_BADGE_VISIBLE__: false, __BUILD_BRANCH__: 'qa', __BUILD_COMMIT__: 'test',
    __BUILD_TIME__: 'QA', __APP_BUILD_ID__: 'group-games-qa',
}));
let failJudge = true, failVision = false;
const sealedAnswer = '白桃夹心铜锣烧';
const hiddenReason = '小时候在这里等过姐姐';

function answer(body, isVision) {
    const prompt = body.messages.at(-1).content;
    if (isVision) return '纸杯';
    const text = Array.isArray(prompt) ? prompt.map(p => p.text ?? '').join('') : prompt;
    if (text.includes('可选项：')) return { choice: JSON.parse(text.match(/可选项：(\[.*?\])/u)[1])[0], reason: hiddenReason };
    if (text.includes('匿名猜测')) return { winner: 2, reason: '还记得我最喜欢的味道。' };
    if (text.includes('锁定一个')) return { answer: sealedAnswer };
    if (text.includes('如何回答')) return { guess: '红豆奶酪面包' };
    if (text.includes('只添加')) return { strokes: [[[44, 79], [47, 84], [52, 86], [57, 83], [58, 78]]] };
    if (text.includes('秘密词是')) return { strokes: [
        [[13, 48], [18, 39], [29, 29], [40, 24], [50, 22], [63, 25], [75, 33], [85, 45], [87, 49]],
        [[13, 48], [20, 44], [29, 49], [38, 44], [49, 50], [59, 45], [69, 50], [79, 45], [87, 49]],
        [[49, 23], [48, 31], [48, 40], [49, 49], [49, 61], [48, 72], [47, 81]],
    ] };
    throw new Error('Unknown local model prompt: ' + text.slice(-100));
}

const chatMessages = () => page.evaluate(async () => {
    return window.gameTestDB.getGroupMessages('qa-games');
});
async function capture(name) {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'no page overflow: ' + name);
    const dialog = page.getByRole('dialog');
    if (await dialog.count()) {
        assert(await dialog.first().evaluate(el => {
            const bounds = el.getBoundingClientRect();
            const body = el.querySelector('.gg-body');
            return bounds.left >= -1 && bounds.right <= innerWidth + 1 && (!body || body.scrollWidth <= body.clientWidth + 1);
        }), 'no game dialog overflow: ' + name);
    }
    await page.screenshot({ path: out + '/' + name + '.png' });
}
const button = (name) => page.getByRole('button', { name, exact: true });
const play = async name => {
    const before = apiCalls.length;
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(name) }).click();
    const checks = page.getByRole('dialog').getByRole('checkbox');
    await checks.first().waitFor();
    assert.equal(await checks.count(), 2);
    if (name === '谁最懂 TA') {
        await page.getByRole('dialog').getByRole('combobox').selectOption('qa-guesser');
        await capture('know-setup-320');
    }
    assert.equal(apiCalls.length, before, 'setup alone does not call a model');
    await button('开始本局').click();
};
const returnToMenu = () => button('返回小游戏').click();
const openGames = async () => {
    await button('聊天功能').click();
    await button('小游戏').click();
    await page.getByRole('heading', { name: '群聊小游戏' }).waitFor();
};
async function publish(count) {
    assert.equal((await chatMessages()).length, count - 1, 'private round must not be in chat before publish');
    await button('发送战报至群聊').click();
    await button('战报已发送至群聊').waitFor();
    assert(await button('战报已发送至群聊').isDisabled());
    assert.equal((await chatMessages()).length, count);
}

try {
    await page.route('**/*', async route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/qa-games/')) {
            const vendor = url.pathname === '/output/fishing-qa/tailwind.cdn.js';
            const file = vendor ? path.resolve('public/vendor/tailwind-3.4.17.js') : path.resolve(site, '.' + decodeURIComponent(url.pathname));
            if ((!vendor && !file.startsWith(site + path.sep)) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
            const type = url.pathname.endsWith('.html') ? 'text/html; charset=utf-8' : url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript';
            return route.fulfill({ contentType: type, body: readFileSync(file) });
        }
        const body = request.postDataJSON(), vision = url.pathname.includes('vision');
        apiCalls.push({ path: url.pathname, body, headers: request.headers() });
        const raw = JSON.stringify(body.messages.at(-1));
        if ((failJudge && raw.includes('匿名猜测')) || (failVision && vision)) {
            if (!vision) failJudge = false;
            return route.fulfill({ status: 503, json: { error: { message: '测试接口暂时不可用' } } });
        }
        const value = answer(body, vision), content = typeof value === 'string' ? value : JSON.stringify(value);
        return route.fulfill({ json: vision ? { choices: [{ message: { role: 'assistant', content } }] } : {
            type: 'message', role: 'assistant', content: [{ type: 'text', text: content }], stop_reason: 'end_turn',
        } });
    });
    await page.goto(origin + '/' + fixture);
    await page.getByText('群聊列表', { exact: true }).waitFor();
    await page.evaluate(async origin => {
        const DB = window.gameTestDB;
        const avatar = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="#dce0d1"/><circle cx="24" cy="18" r="7" fill="#567663"/><path d="M8 43q2-16 16-16t16 16" fill="#567663"/></svg>');
        const members = ['qa-artist', 'qa-guesser'];
        for (const [i, id] of members.entries()) {
            await DB.saveCharacter({ id, name: ['阿晴', '小舟'][i], avatar, systemPrompt: '测试成员', memories: [] });
        }
        await DB.saveGroup({ id: 'qa-games', name: '周末游戏桌', avatar, members, createdAt: 1 });
        await DB.saveUserProfile({ name: '小禾', avatar, bio: '' });
        localStorage.setItem('os_api_config', JSON.stringify({
            apiType: 'anthropic', baseUrl: origin + '/qa-games/v1/messages', apiKey: 'local-game-test', model: 'qa-text',
            visionApi: { enabled: true, baseUrl: origin + '/qa-games/vision/v1', apiKey: 'local-vision-test', model: 'qa-vision' },
        }));
    }, origin);
    await page.reload();
    const openGroup = () => page.getByText('周末游戏桌', { exact: true }).click();
    await openGroup(); await openGames(); await capture('menu-320');
    await play('默契避雷');
    const radios = page.getByRole('radio');
    await radios.first().waitFor();
    assert(!(await page.getByRole('dialog').innerText()).includes(hiddenReason));
    await returnToMenu();
    await button('继续游戏').click();
    await radios.first().waitFor();
    await returnToMenu(); await button('退出本局').click();
    assert.equal((await chatMessages()).length, 0);
    await play('默契避雷'); await radios.first().waitFor();
    await radios.nth(1).locator('..').click();
    assert(await radios.nth(1).isChecked());
    await capture('avoid-320');
    await button('锁定选择').click(); await page.getByText(hiddenReason).first().waitFor();
    await publish(1); await returnToMenu();

    await play('谁最懂 TA');
    const field = page.getByRole('dialog').getByRole('textbox');
    await field.waitFor();
    assert(!(await page.getByRole('dialog').innerText()).includes(sealedAnswer));
    await field.fill('白桃点心');
    await button('提交猜测').click();
    await page.getByRole('alert').waitFor();
    assert.equal(await field.inputValue(), '白桃点心');
    assert.equal((await chatMessages()).length, 1);
    await button('重试').click();
    await page.getByRole('dialog').getByText(sealedAnswer, { exact: true }).waitFor();
    await capture('know-result-320');
    await publish(2); await returnToMenu();

    // Pick the umbrella from the real word pool to match the fixed artist's pencil strokes.
    await page.evaluate(() => { window.gameQaRandom = Math.random; Math.random = () => 0; });
    await play('你画我猜');
    await page.getByRole('img', { name: /的草图/ }).waitFor();
    await page.evaluate(() => { Math.random = window.gameQaRandom; delete window.gameQaRandom; });
    assert(!(await page.getByRole('dialog').innerText()).includes('雨伞'));
    await capture('draw-320');
    await field.fill('石头'); await button('提交猜测').click();
    await page.getByText('第 2 / 3 猜').waitFor();
    await field.fill('羽毛球'); await button('提交猜测').click();
    await button('请画手补一笔').click();
    await page.getByRole('status').waitFor({ state: 'hidden' });
    await capture('draw-hint-320');
    failVision = true;
    await field.fill('雨伞'); await button('提交猜测').click();
    await button('发送战报至群聊').waitFor();
    await capture('draw-result-320');
    await publish(3); await returnToMenu(); await button('关闭小游戏').click();
    const records = await chatMessages();
    assert.deepEqual(records.map(m => m.type), ['text', 'text', 'html_card']);
    assert(records.every(m => m.role === 'user' && m.metadata.groupGameRecap));
    assert.equal(records[2].metadata.htmlTextPreview, records[2].content);
    assert.equal((records[2].metadata.htmlSource.match(/<svg\b/g) || []).length, 2);
    await page.reload(); await openGroup();
    assert.deepEqual(await chatMessages(), records);
    const recapText = page.getByText(/谜底：雨伞/).last();
    await recapText.waitFor();
    await page.locator('.sully-chat-message iframe').last().scrollIntoViewIfNeeded();
    await capture('recap-gallery-320');
    await recapText.scrollIntoViewIfNeeded();
    await capture('recaps-after-reload-320');
    const bounds = await recapText.evaluate(p => {
        const rect = el => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, width: r.width };
        };
        return { card: rect(p.parentElement), text: rect(p), image: rect(p.closest('.sully-chat-message').querySelector('iframe')), viewport: innerWidth };
    });

    const visualCalls = apiCalls.filter(c => c.path.includes('vision'));
    assert.equal(visualCalls.length, 3);
    for (const { body } of visualCalls) {
        assert.equal(body.messages.length, 1);
        const parts = body.messages[0].content;
        assert.equal(parts.length, 2);
        assert(!/雨伞|秘密词|strokes|<svg/u.test(parts[0].text));
        assert.match(parts[1].image_url.url, /^data:image\/png;base64,iVBOR/);
        assert(!JSON.stringify(body).includes('<svg'));
    }
    const native = apiCalls.filter(c => !c.path.includes('vision'));
    assert(native.length >= 8);
    for (const c of native) {
        assert.equal(c.path, '/qa-games/v1/messages');
        assert.equal(c.headers['x-api-key'], 'local-game-test');
        assert.equal(c.headers.authorization, undefined);
        assert(c.body.system && c.body.messages.some(m => m.role === 'user'));
    }
    const blindKnow = native.find(c => JSON.stringify(c.body.messages).includes('如何回答'));
    assert(blindKnow && !JSON.stringify(blindKnow.body).includes(sealedAnswer));
    assert.deepEqual(failures, []);
    for (const box of [bounds.card, bounds.text, bounds.image]) assert(box.left >= 0 && box.right <= bounds.viewport, JSON.stringify(bounds));
    console.log('PASS: three private games at 320px, native Messages transport, retry, blind PNG guesses, vision failure, three explicit persistent recaps.');
} catch (error) {
    await page.screenshot({ path: out + '/failure.png', timeout: 2000 }).catch(() => {});
    console.error((await page.locator('body').innerText({ timeout: 2000 }).catch(() => '')).slice(-1700));
    console.error('Page errors:', failures);
    console.error('Local endpoints reached:', apiCalls.map(call => call.path));
    throw error;
} finally { await browser.close(); }
