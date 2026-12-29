// 用真的旧版 Chromium 打开构建产物，走一遍主要功能（docs/browser-support.md「验收」）。
// 用法：先 pnpm build，再 node scripts/old-browser/run.mjs <Chromium 可执行文件> [--without-compat] [--shots 目录]
// 模型用应用内演示模型，不联网。--without-compat 拦掉兼容脚本，用来确认这套检查真能发现问题（应当失败）。
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const [executable, ...flags] = process.argv.slice(2);
if (!executable) throw new Error('请给出旧版 Chromium 可执行文件的路径');
const withoutCompat = flags.includes('--without-compat');
const shots = flags.includes('--shots') ? flags[flags.indexOf('--shots') + 1] : '';
const dist = resolve(import.meta.dirname, '../../dist');
const sleep = ms => new Promise(done => setTimeout(done, ms));

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  const file = join(dist, path === '/' ? 'index.html' : path);
  if (!file.startsWith(dist) || !statSync(file, { throwIfNoEntry: false })?.isFile()) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

const profile = mkdtempSync(join(tmpdir(), 'sully-old-browser-'));
const browser = spawn(executable, ['--headless', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=390,844', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const problems = [];
let socket;
try {
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    await sleep(100);
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(target => target.type === 'page');
    } catch { /* 浏览器还没起好，接着等 */ }
  }
  if (!page) throw new Error('浏览器没有启动');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  let nextId = 0;
  const waiting = new Map(), requested = [];
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id) { waiting.get(id)?.(error ? Promise.reject(new Error(error.message)) : result); waiting.delete(id); }
    if (method === 'Network.requestWillBeSent') requested.push(params.request.url);
    if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') problems.push(params.args.map(arg => arg.description ?? arg.value).join(' '));
  };
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++nextId;
    waiting.set(id, value => Promise.resolve(value).then(done, fail));
    socket.send(JSON.stringify({ id, method, params }));
  });
  const run = async (fn, ...args) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const shot = async name => { if (shots) writeFileSync(join(shots, `${name}.png`), Buffer.from((await send('Page.captureScreenshot')).data, 'base64')); };
  const until = async (what, check, ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(250)) { const value = await check(); if (value) return value; }
    await shot('卡住');
    throw new Error(`等不到：${what}`);
  };

  await Promise.all(['Page', 'Runtime', 'Network'].map(domain => send(`${domain}.enable`)));
  if (withoutCompat) await send('Network.setBlockedURLs', { urls: ['*browser-compat-*'] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    if (!localStorage.getItem('old-browser-check')) {
      localStorage.setItem('old-browser-check', '1');
      localStorage.setItem('sullyos_disclaimer_accepted', '1'); // 当成用过的设备，不走首次启动的确认页和引导
      localStorage.setItem('os_api_config', JSON.stringify({ baseUrl: 'https://demo.sullyos.invalid/v1', apiKey: 'demo', model: 'fake/basic', stream: true }));
    }` });
  await send('Page.navigate', { url: origin });

  // 挡在前面的开机画面、锁屏和提示，见到就关
  const clearTheWay = () => run(() => {
    document.querySelector('.sully-lockscreen')?.click();
    const front = [...document.querySelectorAll('button')].filter(button => { const box = button.getBoundingClientRect(); const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2); return hit && button.contains(hit); });
    front.find(button => /^(确定|跳过引导|知道了|我知道了|以后再说|×$|关闭)/.test((button.getAttribute('aria-label') || button.innerText || '').trim()))?.click();
  });
  const messages = () => run(() => new Promise((done, fail) => {
    const open = indexedDB.open('AetherOS_Data');
    open.onerror = () => fail(open.error);
    open.onsuccess = () => { const all = open.result.transaction('messages').objectStore('messages').getAll(); all.onsuccess = () => { open.result.close(); done(all.result.map(({ role, content }) => ({ role, content: String(content) }))); }; all.onerror = () => fail(all.error); };
  }));
  const say = async text => {
    await run(value => { const box = document.querySelector('.sully-chat-root textarea'); box.focus(); box.select(); document.execCommand('insertText', false, value); }, text);
    await sleep(300);
    await run(() => document.querySelector('.sully-chat-root textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    await until(`「${text}」存进聊天记录`, async () => (await messages()).some(message => message.role === 'user' && message.content === text));
  };

  console.log(await run(() => navigator.userAgent.match(/Chrome\/[\d.]+/)[0]));
  await until('桌面', async () => { await clearTheWay(); return run(() => !!document.querySelector('[data-launcher-item]')); }, 25_000);
  console.log('兼容脚本', requested.some(url => url.includes('browser-compat-')) ? '已加载' : '没有加载（浏览器能力齐全）');
  await shot('桌面');
  // 画布圆角只在活动画面里用到，逐个打开应用走不到，单独画一次
  if (!await run(() => { const canvas = document.createElement('canvas').getContext('2d'); canvas.roundRect(0, 0, 20, 20, [10, 0, 0, 0]); canvas.fill(); const alpha = (x, y) => canvas.getImageData(x, y, 1, 1).data[3]; return alpha(0, 0) === 0 && alpha(18, 1) === 255 && alpha(10, 10) === 255; })) throw new Error('画布圆角画得不对');
  // 提示可能一个接一个弹出来，进到聊天且输入框露在最上面才算到位
  await until('聊天输入框', async () => {
    await clearTheWay();
    return run(() => {
      const box = document.querySelector('.sully-chat-root textarea');
      if (!box) { document.querySelector('[data-launcher-item="chat"] button')?.click(); return false; }
      const { x, y, width, height } = box.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === box;
    });
  });
  await say('旧浏览器测试');
  // 顶栏的按钮：平时触发回复，回复中变成停止
  const trigger = icon => until(icon === 'stop' ? '停止按钮' : '可以触发回复', async () => {
    await clearTheWay();
    return run(stopping => {
      const button = document.querySelector('.sully-chat-trigger');
      if (!button || button.disabled || (button.dataset.icon === 'stop') !== stopping) return false;
      button.click();
      return true;
    }, icon === 'stop');
  });
  const settled = (what, done) => until(what, async () => {
    const failed = (await messages()).find(message => message.role === 'system' && message.content.includes('失败'));
    if (failed) throw new Error(failed.content);
    return done();
  });

  await trigger('reply');
  await settled('角色回复', async () => (await messages()).some(message => message.role === 'assistant' && message.content.includes('旧浏览器测试')));
  await shot('回复');
  console.log('通过：私聊回复');

  await say('#fake:slow-stream');
  await trigger('reply');
  await sleep(1500);
  await trigger('stop');
  await settled('停止后可以再次触发', () => run(() => document.querySelector('.sully-chat-trigger')?.dataset.icon !== 'stop'));
  await sleep(1000);
  await settled('停止不算失败', () => true);
  await shot('停止');
  console.log('通过：停止回复');

  // 逐个打开桌面上的应用，看有没有因为缺能力而报错
  const missing = () => [...new Set(problems.filter(text => /is not a function|is not defined|is not a constructor/.test(text)))];
  const goHome = () => until('回到桌面', () => run(() => {
    if (document.querySelector('[data-launcher-item]')) return true;
    history.back();
    return false;
  }), 8000);
  await goHome();
  const apps = await run(() => [...document.querySelectorAll('[data-launcher-kind=app]')].map(item => item.dataset.launcherItem));
  const broken = [];
  let opened = 0;
  for (const app of apps) {
    problems.length = 0;
    await run(id => document.querySelector(`[data-launcher-item="${id}"] button`)?.click(), app);
    await sleep(700);
    if (await run(() => !document.querySelector('[data-launcher-item]'))) opened++;
    if (missing().length) broken.push(`${app}：${missing().join('；')}`);
    try { await goHome(); } catch { await send('Page.navigate', { url: origin }); await sleep(2500); await goHome().catch(() => broken.push(`${app}：打开后回不到桌面`)); }
  }
  if (broken.length) throw new Error(`打开应用时报错：\n${broken.join('\n')}`);
  console.log(`通过：桌面上 ${apps.length} 个应用，打开了 ${opened} 个，没有报错`);
} finally {
  socket?.close();
  browser.kill();
  server.close();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
