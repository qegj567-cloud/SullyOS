// 在 iOS 模拟器的 Safari 里打开完整应用、真实弹出键盘，检查输入框有没有被盖住。
// 改键盘避让、弹窗外层或发版前跑一遍：
//   node scripts/ios-keyboard/run.mjs [只跑名称里含这几个字的] [--device "iPhone 17 Pro Max"]
// 需要 Xcode 和 xcodegen（brew install xcodegen）。截图和日志留在结尾打印的目录里。
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { SCENARIOS } from './scenarios.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const deviceAt = args.indexOf('--device');
const deviceName = deviceAt < 0 ? 'iPhone 17 Pro Max' : args.splice(deviceAt, 2)[1];
const wanted = SCENARIOS.filter(({ name }) => !args[0] || name.includes(args[0]));
if (!wanted.length) throw new Error(`没有名称含「${args[0]}」的检查项`);

const devices = Object.entries(JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j'])).devices)
  .flatMap(([runtime, list]) => list.map(item => ({ ...item, system: runtime.split('.').pop() })));
// 同名的取系统最新的
const device = devices.filter(({ name }) => name === deviceName).sort((a, b) => b.system.localeCompare(a.system, 'en', { numeric: true }))[0];
if (!device) throw new Error(`没有名为「${deviceName}」的模拟器`);
console.log(`${device.name}，${device.system}`);

const out = mkdtempSync(join(tmpdir(), 'ios-keyboard-'));
const TIMEOUT = 90000;
const results = [];
let offset, index = -1, started = Date.now(), order = { idle: true }, settle, shotTaken;

// 页面和界面测试都只跟这里说话：界面测试反复来问下一步，页面报要点的位置和结果。
const say = next => { order = next; };
const advance = () => {
  if (++index >= wanted.length) return say({ do: 'finish' });
  started = Date.now();
  say({ do: 'open', url: `${base}/?keyboard-check=${index}` });
};
const finish = result => {
  if (settle) return;
  const { name } = wanted[index], file = join(out, `${index + 1}-${name}.png`);
  results.push({ name, ...result });
  console.log(`${result.ok ? '通过' : '未通过'}  ${name}：${result.detail}`);
  shotTaken = new Promise(resolve => { settle = () => { settle = undefined; resolve(); setTimeout(advance, 300); }; });
  say({ do: 'shot', file });
};
const CALIBRATE = `<!doctype html><meta name="viewport" content="width=device-width,viewport-fit=cover"><body style="margin:0;height:100vh">
<script>addEventListener('pointerdown', e => fetch('/__keyboard-check/offset', { method: 'POST', body: JSON.stringify({ x: e.clientX, y: e.clientY }) }))</script>`;

const handle = async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const data = body ? JSON.parse(body) : undefined;
  const send = (value, type = 'application/json') => { response.setHeader('content-type', `${type}; charset=utf-8`); response.end(type === 'text/html' ? value : JSON.stringify(value)); };
  switch (request.url.split('?')[0]) {
    case '/calibrate': say({ do: 'tap', x: 200, y: 400 }); return send(CALIBRATE, 'text/html');
    case '/offset':
      if (!offset) { offset = { offsetX: 200 - data.x, offsetY: 400 - data.y }; advance(); }
      return send({});
    case '/current': return send({ scenario: wanted[index]?.name, offset });
    case '/tap': say({ do: 'tap', ...data }); return send({});
    case '/result': finish(data); await shotTaken; return send({});
    case '/shot-done': settle?.(); return send({});
    case '/order': {
      if (index < 0 && Date.now() - started > TIMEOUT) { console.error('校准页没有收到点按，Safari 可能停在提示页，请先在模拟器里打开一次'); say({ do: 'finish' }); }
      if (index >= 0 && index < wanted.length && !settle && Date.now() - started > TIMEOUT) finish({ ok: false, detail: '超时，页面没有报告结果' });
      const now = order;
      // 校准的点按可能落在页面就绪之前，一直重复到量出偏移为止；其余每步只做一次
      if (offset || now.do !== 'tap') say({ idle: true });
      if (now.do === 'finish') say(now);
      return send(now);
    }
    default: response.statusCode = 404; return send({});
  }
};

const server = await createServer({
  configFile: join(here, '../../vite.config.ts'), root: join(here, '../..'), logLevel: 'error',
  server: { port: 5199, strictPort: false, hmr: false },
  plugins: [{
    name: 'ios-keyboard-check',
    configureServer: ({ middlewares }) => { middlewares.use('/__keyboard-check', (request, response) => void handle(request, response).catch(error => { console.error(error); response.statusCode = 500; response.end('{}'); })); },
    transformIndexHtml: { order: 'post', handler: () => [
      // 算作用过的设备，不经过首次启动确认页
      { tag: 'script', children: `localStorage.setItem('sullyos_disclaimer_accepted', '1')`, injectTo: 'head-prepend' },
      { tag: 'script', attrs: { type: 'module', src: '/scripts/ios-keyboard/driver.js' }, injectTo: 'body' },
    ] },
  }],
});
await server.listen();
const base = `http://localhost:${server.httpServer.address().port}`;

const wasBooted = device.state === 'Booted';
try {
  if (!wasBooted) execFileSync('xcrun', ['simctl', 'boot', device.udid]);
  execFileSync('xcrun', ['simctl', 'bootstatus', device.udid]);
  for (const file of ['project.yml', 'Host.swift', 'KeyboardCheck.swift']) cpSync(join(here, file), join(out, 'project', file));
  execFileSync('xcodegen', ['-q'], { cwd: join(out, 'project') });
  started = Date.now() + 60000; // 编译界面测试的时间不算
  say({ do: 'open', url: `${base}/__keyboard-check/calibrate` });
  const log = [];
  const code = await new Promise((resolve, reject) => {
    const test = spawn('xcodebuild', ['test', '-project', 'KeyboardCheck.xcodeproj', '-scheme', 'KeyboardCheck', '-destination', `id=${device.udid}`, '-derivedDataPath', join(out, 'build')],
      { cwd: join(out, 'project'), env: { ...process.env, TEST_RUNNER_BASE: `${base}/__keyboard-check` } });
    test.stdout.on('data', chunk => log.push(chunk)); test.stderr.on('data', chunk => log.push(chunk));
    test.on('error', reject); test.on('close', resolve);
  });
  writeFileSync(join(out, 'xcodebuild.log'), Buffer.concat(log));
  if (code || results.length < wanted.length) console.error(`界面测试没有跑完（退出码 ${code}），原因见 xcodebuild.log`);
} finally {
  if (!wasBooted) execFileSync('xcrun', ['simctl', 'shutdown', device.udid]);
  await server.close();
}
const passed = results.filter(({ ok }) => ok).length;
console.log(`${passed}/${wanted.length} 通过。截图和日志：${out}`);
process.exit(passed === wanted.length ? 0 : 1);
