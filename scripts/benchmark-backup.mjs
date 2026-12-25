// 备份导出与恢复的基准：在系统 Chrome（无头）里用真实的磁盘数据库造数，经设置页使用的 exportSystem / importSystem 计时。
// 用法见 docs/backup-pipeline.md「多用户格式与单用户格式的实测对比」。
//   node scripts/benchmark-backup.mjs --data memory --runs 3
//   node scripts/benchmark-backup.mjs --data media --compare ../另一份代码 --variants here:1,there:1 --throttle 4
// --compare 给出另一份检出的目录。--variants 列出要交替比较的跑法：here 是本仓库，there 是另一份，冒号后是用户目录里的用户数；
// 导出始终只含当前用户。--throttle 把页面主线程放慢几倍，用来接近手机。
import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { loadavg, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: options } = parseArgs({ options: {
    data: { type: 'string', default: 'mixed' },
    scale: { type: 'string', default: '1' },
    runs: { type: 'string', default: '3' },
    steps: { type: 'string', default: 'export,empty,same' },
    variants: { type: 'string' },
    throttle: { type: 'string', default: '1' },
    /** 机器与别的任务共用时，每轮开始前等最近一分钟的负载降到这个值以下。 */
    'max-load': { type: 'string', default: 'Infinity' },
    compare: { type: 'string' },
    port: { type: 'string', default: '5251' },
    /** 造好的数据、构建产物放这里并保留，下次同样的数据集不再重造。不给就用临时目录，跑完删除。 */
    work: { type: 'string' },
    out: { type: 'string' },
    /** 恢复后逐表核对内容（计时之外）。 */
    verify: { type: 'boolean', default: false },
    /** 改测强制回收后仍占着的内存峰值，这时的耗时不作数。 */
    'live-heap': { type: 'boolean', default: false },
    /** 记录主线程 CPU 采样，打印自身耗时最多的函数。 */
    profile: { type: 'boolean', default: false },
    chrome: { type: 'string', default: process.env.CHROME_PATH || (process.platform === 'darwin'
        ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome') },
} });
/** 每组数据的条数。图片大小在 30–300 KB 之间，互不相同。 */
const DATASETS = {
    memory: { links: 300_000, nodes: 60_000 },
    vectors: { vectors: 30_000 },
    media: { messages: 100_000, pictures: 2_000, gallery: 1_000 },
    mixed: { links: 60_000, nodes: 6_000, vectors: 6_000, messages: 30_000, pictures: 500, gallery: 300 },
};
if (!DATASETS[options.data]) throw new Error(`--data 可选：${Object.keys(DATASETS).join('、')}`);
const plan = Object.fromEntries(Object.entries(DATASETS[options.data]).map(([key, count]) => [key, Math.max(1, Math.round(count * Number(options.scale)))]));
const steps = options.steps.split(',');
const work = options.work ? path.resolve(options.work) : await mkdtemp(path.join(tmpdir(), 'backup-bench-'));
await mkdir(work, { recursive: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const exists = target => stat(target).then(() => true, () => false);
const page = '/test/fixtures/memory-backup-bench.html';
const port = Number(options.port), origin = `http://127.0.0.1:${port}`;

/** 每种跑法：一份代码加用户目录里的用户数。 */
const roots = { here: repo, there: options.compare && path.resolve(options.compare) };
const variants = (options.variants ?? (options.compare ? 'here:1,there:1' : 'here:1')).split(',').map(name => {
    const [side, count = '1'] = name.split(':');
    if (!roots[side]) throw new Error(`跑法 ${name} 没有对应的代码目录`);
    return { name, root: roots[side], spaces: Number(count), site: path.join(work, `site-${side}`) };
});

for (const { root, site } of variants.filter((variant, index) => variants.findIndex(other => other.site === variant.site) === index)) {
    await build({ configFile: false, root, publicDir: false, logLevel: 'error', cacheDir: path.join(work, 'vite-cache'), plugins: [react()],
        define: { __BUILD_BADGE_VISIBLE__: 'false', __BUILD_BRANCH__: '"benchmark"', __BUILD_COMMIT__: '"local"', __BUILD_TIME__: '"local"', __APP_BUILD_ID__: '"backup-benchmark"' },
        build: { outDir: site, emptyOutDir: true, minify: false, rollupOptions: { input: path.join(root, page) } } });
}
let served = variants[0].site;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = createServer(async (request, response) => {
    try {
        const body = await readFile(path.join(served, path.normalize(new URL(request.url, origin).pathname)));
        response.writeHead(200, { 'content-type': types[path.extname(new URL(request.url, origin).pathname)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { response.writeHead(404).end(); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });

/** 一个目录就是一台设备。只放行本机地址，其余域名一律解析失败。 */
async function openDevice(profile) {
    await mkdir(profile, { recursive: true });
    await rm(path.join(profile, 'DevToolsActivePort'), { force: true });
    const process_ = spawn(options.chrome, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
        '--no-default-browser-check', '--enable-precise-memory-info', '--disable-background-networking', '--disable-features=Translate,BackForwardCache',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: 'ignore' });
    const closed = new Promise(resolve => process_.once('exit', resolve));
    let debugPort;
    for (let i = 0; i < 100 && !debugPort; i++) {
        debugPort = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8').then(text => text.split('\n')[0], () => undefined);
        if (!debugPort) await sleep(100);
    }
    const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
    const socket = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let next = 0;
    const waiting = new Map(), listeners = new Set();
    socket.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.id) {
            const { resolve, reject } = waiting.get(message.id);
            waiting.delete(message.id);
            if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
        } else {
            if (message.method === 'Runtime.exceptionThrown') console.error(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
            for (const listener of listeners) listener(message);
        }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => { waiting.set(++next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params })); });
    const run = async (fn, ...args) => {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    };
    const until = async fn => {
        for (let i = 0; i < 1200; i++) {
            if (await run(fn).catch(() => false)) return; // 页面正在切换时执行环境不在，下一轮再问
            await sleep(100);
        }
        throw new Error('页面没有在两分钟内就绪');
    };
    for (const domain of ['Page', 'Runtime', 'DOM']) await send(`${domain}.enable`);
    await send('Page.navigate', { url: origin + page });
    await until(() => !!window.backupBench);
    return {
        send, run, until, listeners,
        async close() {
            await send('Browser.close').catch(() => undefined);
            if (await Promise.race([closed, sleep(5000).then(() => 'late')]) === 'late') { process_.kill('SIGKILL'); await closed; }
        },
    };
}

async function seed(plan) {
    const { openSpaceDB, DB, os } = window.backupBench;
    const db = await openSpaceDB('default'), charId = os.characters[0].id;
    let state = 128392;
    const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
    const pad = i => String(i).padStart(8, '0');
    const fill = async (table, count, row, batch = 2000) => {
        for (let start = 0; start < count; start += batch) {
            const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
            for (let i = start; i < Math.min(count, start + batch); i++) store.put(row(i));
            await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
        }
    };
    const words = '今天一起去海边散步听了很久的歌回来路上下起小雨于是在街角咖啡店坐到天黑聊起从前约定过的事'.split('');
    const text = length => { let out = ''; for (let i = 0; i < length; i++) out += words[Math.floor(random() * words.length)]; return out; };
    if (plan.nodes) await fill('memory_nodes', plan.nodes, i => ({ id: 'mn_' + pad(i), charId, content: text(30 + i % 50), room: 'living_room', tags: ['见面', '回忆'],
        importance: 1 + i % 9, mood: 'happy', embedded: false, createdAt: 1700000000000 + i, lastAccessedAt: 1700000000000 + i, accessCount: 1 }));
    if (plan.links) await fill('memory_links', plan.links, i => ({ id: 'ml_' + pad(i), sourceId: 'mn_' + pad(i % 13711), targetId: 'mn_' + pad((i * 7919 + 1) % 58687),
        type: i % 5 ? 'emotional' : 'temporal', strength: random() }));
    if (plan.vectors) {
        const pool = Float32Array.from({ length: 4096 }, () => random() - 0.5);
        await fill('memory_nodes', plan.vectors, i => ({ id: 'mv_' + pad(i), charId, content: text(40), room: 'study', tags: ['见面'], importance: 5, mood: 'calm',
            embedded: true, createdAt: 1700000000000 + i, lastAccessedAt: 1700000000000 + i, accessCount: 1 }));
        await fill('memory_vectors', plan.vectors, i => {
            const offset = i % 3072;
            pool[offset] = random() - 0.5;
            return { memoryId: 'mv_' + pad(i), charId, dimensions: 1024, model: 'bench', vector: new Uint8Array(pool.slice(offset, offset + 1024).buffer) };
        }, 256);
    }
    for (let i = 0; i < (plan.pictures ?? 0); i++) {
        const bytes = new Uint8Array(30_000 + Math.floor(random() * 270_000));
        for (let offset = 0; offset < bytes.length; offset += 65536) crypto.getRandomValues(bytes.subarray(offset, offset + 65536));
        await DB.putBlobAsset('bench_' + pad(i), new Blob([bytes], { type: 'image/webp' }));
    }
    const picture = i => 'blobref:bench_' + pad(i % plan.pictures);
    if (plan.messages) await fill('messages', plan.messages, i => {
        const base = { id: i + 1, charId, role: i % 2 ? 'assistant' : 'user', timestamp: 1700000000000 + i * 1000 };
        if (i % 20 === 0) return { ...base, type: 'image', content: picture(i / 20) };
        if (i % 20 === 7) return { ...base, type: 'text', content: text(400 + i % 600), metadata: { translation: text(200), source: 'bench' } };
        if (i % 20 === 13) return { ...base, type: 'text', content: text(30), metadata: { scoreCard: { title: text(8), items: [{ name: text(5), value: i }] } } };
        return { ...base, type: 'text', content: text(8 + i % 60) };
    });
    if (plan.gallery) await fill('gallery', plan.gallery, i => ({ id: 'g_' + pad(i), charId, url: picture(i * 2), timestamp: 1700000000000 + i, note: text(20) }));
}

/** 逐表逐行的摘要，图片按内容计入。 */
async function fingerprint() {
    const db = await window.backupBench.openSpaceDB('default'), result = {};
    const digest = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
    for (const table of ['messages', 'gallery', 'memory_nodes', 'memory_vectors', 'memory_links', 'blob_assets']) {
        let last, count = 0, hash = '';
        for (;;) {
            const [keys, rows] = await new Promise((resolve, reject) => {
                const tx = db.transaction(table), range = last === undefined ? undefined : IDBKeyRange.lowerBound(last, true);
                const limit = table === 'blob_assets' ? 32 : 1000;
                const reads = [tx.objectStore(table).getAllKeys(range, limit), tx.objectStore(table).getAll(range, limit)];
                tx.oncomplete = () => resolve(reads.map(read => read.result)); tx.onabort = () => reject(tx.error);
            });
            if (!keys.length) break;
            for (const row of rows) {
                if (row.blob) row.blob = [row.blob.type, await digest(await row.blob.arrayBuffer())];
                if (row.vector) row.vector = await digest(row.vector);
                delete row.preferredId; // 哪个编号先写进来，与内容无关
            }
            const sorted = rows.map(row => JSON.stringify(row, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
                ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1)) : value)).join('\n');
            hash = await digest(new TextEncoder().encode(hash + sorted));
            count += keys.length; last = keys.at(-1);
        }
        result[table] = `${count}:${hash.slice(0, 16)}`;
    }
    return result;
}

/** 每隔一会儿先回收垃圾再量，得到真正被占着的内存（含 ArrayBuffer）。会拖慢整个过程，所以和计时分开跑。 */
function watchLiveHeap(device) {
    let running = true, peak = 0;
    const watching = (async () => {
        while (running) {
            await device.send('HeapProfiler.collectGarbage');
            const usage = await device.send('Runtime.getHeapUsage');
            peak = Math.max(peak, usage.usedSize + (usage.backingStorageSize ?? 0));
            await sleep(50);
        }
    })();
    return async () => { running = false; await watching; return peak / 1048576; };
}

/** 从点按开始计时：耗时、JS 堆峰值、主线程最长一次没有响应的时间。恢复成功后页面会刷新，结果存 sessionStorage。 */
function startProbe() {
    const started = performance.now();
    let last = started, longest = 0, heap = 0;
    const base = performance.memory.usedJSHeapSize;
    const tick = () => {
        const now = performance.now();
        longest = Math.max(longest, now - last - 20);
        heap = Math.max(heap, performance.memory.usedJSHeapSize);
        last = now;
    };
    const timer = setInterval(tick, 20);
    window.finishProbe = () => {
        tick(); clearInterval(timer);
        const result = { seconds: (performance.now() - started) / 1000, heapMiB: heap / 1048576, baseHeapMiB: base / 1048576, stallMs: longest };
        sessionStorage.setItem('backup-bench', JSON.stringify(result));
        return result;
    };
    addEventListener('pagehide', window.finishProbe, { once: true });
}

async function profiled(device, action) {
    if (Number(options.throttle) > 1) await device.send('Emulation.setCPUThrottlingRate', { rate: Number(options.throttle) });
    if (options['live-heap']) {
        const stop = watchLiveHeap(device), result = await action();
        console.log(`回收后仍占用的峰值 ${Math.round(await stop())} MiB`);
        return result;
    }
    if (!options.profile) return action();
    await device.send('Profiler.enable');
    await device.send('Profiler.setSamplingInterval', { interval: 1000 });
    // 恢复成功后页面会刷新，采样随之作废，所以每隔一会儿收一次。
    const self = new Map();
    const collect = async () => {
        const { nodes, samples, timeDeltas } = (await device.send('Profiler.stop')).profile;
        const byId = new Map(nodes.map(node => [node.id, node.callFrame]));
        for (const [i, id] of samples.entries()) {
            const { functionName, url, lineNumber } = byId.get(id);
            const key = `${functionName || '(匿名)'} ${path.basename(url)}:${lineNumber + 1}`;
            self.set(key, (self.get(key) ?? 0) + timeDeltas[i] / 1000);
        }
    };
    await device.send('Profiler.start');
    let running = true;
    const collecting = (async () => { while (running) { await sleep(500); await collect(); await device.send('Profiler.start'); } })();
    const result = await action();
    running = false;
    await collecting;
    await collect();
    // 多用户格式的恢复自己留有分阶段耗时，一并打印。
    const stages = await device.run(() => sessionStorage.getItem('sully_debug_last_space_restore'));
    if (stages) console.log(stages);
    console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([key, ms]) => `${Math.round(ms).toString().padStart(7)} ms  ${key}`).join('\n'));
    return result;
}

async function exportOnce(device, file) {
    const result = await profiled(device, () => device.run(async (startProbe) => {
        (0, eval)(startProbe)();
        const blob = await window.backupBench.os.exportSystem('full', { userScope: 'current' });
        const result = window.finishProbe();
        window.exported = blob;
        return { ...result, bytes: blob.size };
    }, `(${startProbe})`));
    if (file) {
        const downloads = `${file}.parts`;
        await rm(downloads, { recursive: true, force: true });
        await mkdir(downloads);
        const done = new Promise(resolve => device.listeners.add(message => {
            if (message.method === 'Browser.downloadProgress' && message.params.state === 'completed') resolve();
        }));
        await device.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });
        await device.run(() => {
            const link = document.createElement('a');
            link.href = URL.createObjectURL(window.exported);
            link.download = 'backup.zip';
            link.click();
        });
        await done;
        await cp(path.join(downloads, (await readdir(downloads))[0]), file, { mode: constants.COPYFILE_FICLONE });
        await rm(downloads, { recursive: true });
    }
    return result;
}

async function restoreOnce(device, file) {
    await device.run(() => { const input = document.createElement('input'); input.type = 'file'; input.id = 'bench-file'; document.body.append(input); });
    const { result } = await device.send('Runtime.evaluate', { expression: 'document.querySelector("#bench-file")' });
    await device.send('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
    await profiled(device, async () => {
        await device.run((startProbe) => {
            (0, eval)(startProbe)();
            window.backupBench.os.importSystem(document.querySelector('#bench-file').files[0], { confirmBackendRestore: () => false, confirmCanaryRestore: () => true })
                .catch(error => { window.restoreError = String(error?.stack ?? error); });
        }, `(${startProbe})`);
        for (;;) {
            const state = await device.run(() => window.restoreError ? { error: window.restoreError } : { done: !document.querySelector('#bench-file') && !!window.backupBench }).catch(() => ({}));
            if (state.error) throw new Error(state.error);
            if (state.done) break;
            await sleep(100);
        }
    });
    return device.run(() => JSON.parse(sessionStorage.getItem('backup-bench')));
}

const results = [];
const useVariant = async (variant, profile, action) => {
    served = variant.site;
    const device = await openDevice(profile);
    try {
        await device.run(count => window.backupBench.saveUserSpaces([{ id: 'default', name: '用户' },
            ...Array.from({ length: count - 1 }, (_, i) => ({ id: `u_bench_${i}`, name: `用户 ${i + 2}` }))]), variant.spaces);
        return await action(device);
    } finally { await device.close(); }
};
try {
    const seeded = path.join(work, `seed-${options.data}-${options.scale}`);
    if (!await exists(path.join(seeded, 'ready.json'))) {
        await rm(seeded, { recursive: true, force: true });
        const digest = await useVariant({ ...variants[0], spaces: 1 }, seeded, async device => {
            await device.run(seed, plan);
            return device.run(fingerprint);
        });
        await writeFile(path.join(seeded, 'ready.json'), JSON.stringify(digest));
        console.log('数据已造好', digest);
    }
    const expected = JSON.parse(await readFile(path.join(seeded, 'ready.json'), 'utf8'));
    const scratch = path.join(work, 'device');
    const freshDevice = async source => {
        await rm(scratch, { recursive: true, force: true });
        if (source) await cp(source, scratch, { recursive: true, mode: constants.COPYFILE_FICLONE });
        return scratch;
    };
    const archive = variant => path.join(work, `${options.data}-${options.scale}-${variant.name.replace(':', '-')}.zip`);
    for (const step of steps) for (let run = 0; run < Number(options.runs); run++) {
        while (loadavg()[0] > Number(options['max-load'])) await sleep(5000);
        // 交替先后顺序，抵消磁盘缓存和机器负载的影响。
        for (const variant of run % 2 ? [...variants].reverse() : variants) {
            const measured = await useVariant(variant, await freshDevice(step === 'empty' ? undefined : seeded), async device => {
                if (step === 'export') return exportOnce(device, run === 0 ? archive(variant) : undefined);
                if (!await exists(archive(variant))) throw new Error('先跑一次 export，或用 --work 留着上次的包');
                const result = await restoreOnce(device, archive(variant));
                if (options.verify) {
                    await device.send('Emulation.setCPUThrottlingRate', { rate: 1 });
                    const actual = await device.run(fingerprint);
                    const wrong = Object.keys(expected).filter(table => actual[table] !== expected[table]);
                    if (wrong.length) throw new Error(`恢复后与原数据不同：${wrong.map(table => `${table} ${expected[table]} → ${actual[table]}`).join('，')}`);
                }
                return result;
            });
            results.push({ step, variant: variant.name, run, load: loadavg()[0], ...measured });
            console.log(step, variant.name, `第 ${run + 1} 次`, `${measured.seconds.toFixed(2)} 秒`, `堆 ${Math.round(measured.heapMiB)} MiB`, `最长停顿 ${Math.round(measured.stallMs)} ms`, measured.bytes ?? '', `负载 ${loadavg()[0].toFixed(1)}`);
        }
    }
    const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
    const summary = steps.flatMap(step => variants.map(({ name }) => {
        const rows = results.filter(row => row.step === step && row.variant === name);
        return { 数据: options.data, 步骤: { export: '导出', empty: '恢复到空库', same: '恢复到相同的库' }[step], 跑法: name,
            秒: Number(median(rows.map(row => row.seconds)).toFixed(2)), 堆峰值MiB: Math.round(median(rows.map(row => row.heapMiB))),
            最长停顿ms: Math.round(median(rows.map(row => row.stallMs))), 包MB: rows[0].bytes ? Number((rows[0].bytes / 1e6).toFixed(1)) : '' };
    }));
    console.table(summary);
    if (options.out) await writeFile(options.out, JSON.stringify({ summary, results }, null, 2));
} finally {
    server.close();
    await rm(path.join(work, 'device'), { recursive: true, force: true });
    if (!options.work) await rm(work, { recursive: true, force: true });
}
