import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { stat, mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const count = Number(process.env.ROWS || 300000);
assert(Number.isSafeInteger(count) && count > 0);
const root = path.resolve('.tmp');
await mkdir(root, { recursive: true });
const site = await mkdtemp(path.join(root, 'vector-roundtrip-build-'));
const entry = '/test/fixtures/memory-backup-bench.html';
const origin = 'http://127.0.0.1:42423';
await build({ configFile: false, publicDir: false, logLevel: 'error', plugins: [react()],
    define: { __BUILD_BADGE_VISIBLE__: 'false', __BUILD_BRANCH__: '"benchmark"', __BUILD_COMMIT__: '"local"', __BUILD_TIME__: '"local"', __APP_BUILD_ID__: '"roundtrip"' },
    build: { outDir: site, minify: false, rollupOptions: { input: entry.slice(1) } } });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const contexts = [];
async function launch(profile = '') {
    const ctx = await chromium.launchPersistentContext(profile, { channel: 'msedge', headless: true, offline: true, serviceWorkers: 'block' });
    contexts.push(ctx);
    await ctx.routeWebSocket('**/*', socket => socket.close());
    await ctx.route('**/*', route => {
        const url = new URL(route.request().url());
        if (route.request().method() === 'GET' && url.origin === origin && !url.search &&
            (url.pathname === entry || /^\/assets\/[\w.-]+$/.test(url.pathname))) return route.fulfill({ path: path.join(site, url.pathname) });
        return route.abort();
    });
    const page = await ctx.newPage();
    await page.goto(origin + entry, {waitUntil: 'domcontentloaded', timeout: 120000});
    await page.waitForFunction(() => window.backupBench, undefined, {timeout: 120000});
    return page;
}
async function seed(page) {
    await page.evaluate(async count => {
        const { os, openSpaceDB } = window.backupBench;
        const db = await openSpaceDB('default'), charId = os.characters[0].id;
        const size = await new Promise(resolve => {
            const q = db.transaction('memory_vectors').objectStore('memory_vectors').count();
            q.onsuccess = () => resolve(q.result);
        });
        if (size === count) return;
        if (size) throw Error('Incomplete synthetic benchmark profile');
        let seed = 128392;
        const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
        const pool = Float32Array.from({ length: 2048 }, rand);
        for (let start = 0; start < count; start += 256) {
            const tx = db.transaction(['memory_vectors', 'memory_nodes'], 'readwrite');
            for (let i = start; i < Math.min(count, start + 256); i++) {
                const id = 'v' + String(i).padStart(7, '0'), offset = i % 1024;
                pool[offset] = rand(); pool[1024 + offset] = rand();
                tx.objectStore('memory_vectors').add({ memoryId: id, charId, dimensions: 1024, model: 'bench', vector: new Uint8Array(pool.slice(offset, offset + 1024).buffer) });
                tx.objectStore('memory_nodes').add({ id, charId, content: '样本' + i, room: 'living_room', importance: 5, embedded: true, createdAt: 1, lastAccessedAt: 1, accessCount: 1 });
            }
            await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onabort = () => fail(tx.error); });
        }
    }, count);
}
async function fingerprint(page) {
    return page.evaluate(async () => {
        const db = await window.backupBench.openSpaceDB('default');
        const hashes = [];
        const sizes = {};
        let query;
        const top = [];
        const enc = new TextEncoder();
        const add = async bytes => hashes.push(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
        for (const table of ['memory_nodes','memory_vectors','memory_links']) {
            let last, seen = 0;
            for (;;) {
                const rows = await new Promise((ok, fail) => {
                    const q = db.transaction(table).objectStore(table).getAll(last === undefined ? null : IDBKeyRange.lowerBound(last, true), 512);
                    q.onsuccess = () => ok(q.result); q.onerror = () => fail(q.error);
                });
                if (!rows.length) break;
                last = rows.at(-1).memoryId ?? rows.at(-1).id; seen += rows.length;
                if (table === 'memory_vectors') {
                    const bytes = new Uint8Array(rows.reduce((n,r)=>n+r.vector.byteLength,0));
                    let offset = 0;
                    for (const row of rows) {
                        const vector = new Float32Array(row.vector.buffer, row.vector.byteOffset, row.vector.byteLength / 4);
                        query ??= vector.slice();
                        const score = window.backupBench.cosineSimilarity(query, vector);
                        if (top.length < 30 || score > top.at(-1).score) {
                            top.push({ id: row.memoryId, score });
                            top.sort((a, b) => b.score - a.score);
                            if (top.length > 30) top.pop();
                        }
                        bytes.set(row.vector, offset);
                        offset += row.vector.byteLength;
                        delete row.vector;
                    }
                    await add(bytes);
                }
                await add(enc.encode(JSON.stringify(rows.map(r=>Object.fromEntries(Object.entries(r).sort(([a],[b])=>a.localeCompare(b)))))));
            }
            sizes[table] = seen;
        }
        const bytes = new Uint8Array(hashes.length*32);
        hashes.forEach((hash,i)=>bytes.set(hash,i*32));
        return {sizes, top, digest:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.')};
    });
}

// Put a small, linked character inside the full-size library. Calls still use the
// production per-character retrieval pipeline; only the embedding service is fixed.
async function prepareRecallCharacter(page) {
    await page.evaluate(async () => {
        const db = await window.backupBench.openSpaceDB('default');
        const tx = db.transaction(['memory_nodes', 'memory_vectors', 'memory_links'], 'readwrite');
        const charId = 'bench-recall';
        // A previous probe on this synthetic profile can have co-activated edges.
        tx.objectStore('memory_links').clear();
        for (let i = 0; i < 64; i++) {
            const id = 'v' + String(i).padStart(7, '0');
            for (const table of ['memory_nodes', 'memory_vectors']) {
                const store = tx.objectStore(table);
                const q = store.get(id);
                q.onsuccess = () => {
                    if (!q.result) return;
                    const row = { ...q.result, charId };
                    if (table === 'memory_nodes') Object.assign(row, {
                        content: (i % 2 ? '一起去海边听歌' : '在书房聊起约定') + i,
                        room: 'study', keywords: ['约定'], tags: [], emotion: '平静',
                        createdAt: 1792022400000, lastAccessedAt: 1792022400000, accessCount: 1,
                    });
                    store.put(row);
                    if (table === 'memory_nodes' && i > 0) tx.objectStore('memory_links').put({
                        id: 'bench-link-' + i, sourceId: 'v' + String(i - 1).padStart(7, '0'),
                        targetId: id, type: 'semantic', strength: 0.6123456789123 + i / 1000,
                    });
                };
            }
        }
        await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
    });
}

async function recall(page) {
    return page.evaluate(async rows => {
        const { openSpaceDB, retrieveMemories } = window.backupBench;
        const db = await openSpaceDB('default');
        const charId = 'bench-recall';
        const realNow = Date.now, realFetch = window.fetch;
        const time = 1792108800000;
        const results = [];
        Date.now = () => time;
        try {
            for (const [i, text] of ['一起去海边听过什么歌', '在书房聊过什么约定'].entries()) {
                const row = await new Promise((resolve, reject) => {
                    const q = db.transaction('memory_vectors').objectStore('memory_vectors').get('v' + String(i % rows).padStart(7, '0'));
                    q.onsuccess = () => resolve(q.result); q.onerror = () => reject(q.error);
                });
                const embedding = Array.from(new Float32Array(row.vector.buffer, row.vector.byteOffset, row.vector.byteLength / 4));
                window.fetch = (url, options) => {
                    if (url !== 'https://fixture.invalid/embeddings') return realFetch(url, options);
                    const { input } = JSON.parse(options.body);
                    return Promise.resolve(Response.json({ data: input.map((_, index) => ({ index, embedding })) }));
                };
                let ids = [];
                const output = await retrieveMemories([{ id: i + 1, charId, role: 'user', type: 'text', content: text, timestamp: time }],
                    charId, { baseUrl: 'https://fixture.invalid', model: 'bench', apiKey: 'offline' }, 'happy', 'emotional',
                    0, undefined, '用户', undefined, '角色', undefined, { onRecallReceipt: value => { ids = value; }, omitDates: true });
                if (!ids.length || !output) throw Error('Recall probe returned no memory');
                results.push({ ids, output });
            }
            return results;
        } finally { Date.now = realNow; window.fetch = realFetch; }
    }, count);
}
async function monitor(page) {
    if (process.env.PROFILE_SLOW === '1') {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Profiler.enable');
        await cdp.send('Profiler.setSamplingInterval', { interval: 5000 });
        await cdp.send('Profiler.start');
        let capturing = false;
        await page.exposeBinding('profileBackupPause', async (_, duration, message) => {
            if (capturing) return;
            capturing = true;
            try {
                const { profile } = await cdp.send('Profiler.stop');
                const nodes = new Map(profile.nodes.map(node => [node.id, node]));
                for (const node of nodes.values()) for (const child of node.children ?? []) nodes.get(child).parent = node;
                const stacks = new Map();
                let elapsed = 0;
                for (let i = profile.samples.length - 1; i >= 0 && elapsed <= duration + 40; i--) {
                    const dt = profile.timeDeltas[i] / 1000;
                    const chain = [];
                    for (let node = nodes.get(profile.samples[i]); node && chain.length < 8; node = node.parent) {
                        chain.push(node.callFrame.functionName || 'line ' + node.callFrame.lineNumber);
                    }
                    const key = chain.join(' <- ');
                    stacks.set(key, (stacks.get(key) ?? 0) + dt);
                    elapsed += dt;
                }
                console.log('Slow phase profile', { duration, message, stacks: [...stacks].sort((a,b) => b[1]-a[1]).slice(0, 8) });
                await cdp.send('Profiler.start');
            } finally { capturing = false; }
        });
    }
    await page.evaluate(() => {
        let last = performance.now(), max = 0, stalls = 0, peakHeap = 0;
        const phases = {};
        const slow = [];
        const longTasks = [];
        const started = last;
        const observer = new PerformanceObserver(list => {
            for (const entry of list.getEntries()) if (entry.duration >= 250 && longTasks.length < 100) {
                longTasks.push({ at: Math.round(entry.startTime - started), duration: Math.round(entry.duration) });
            }
        });
        observer.observe({ type: 'longtask' });
        const tick = () => {
            peakHeap = Math.max(peakHeap, performance.memory?.usedJSHeapSize || 0);
            const now = performance.now(), gap = now - last;
            max = Math.max(max, gap);
            if (gap >= 1000) stalls++;
            const { status, message } = window.backupBench.os.sysOperation;
            if (gap >= 800) void window.profileBackupPause?.(Math.round(gap), message.slice(0, 140));
            const phase = Object.entries({ '记忆向量': 'memory_vectors', '记忆节点': 'memory_nodes', '记忆连接': 'memory_links' }).find(([label]) => message.startsWith('正在打包' + label))?.[1] ?? status;
            if (gap >= 250 && slow.length < 100) slow.push({ at: Math.round(last - started), gap: Math.round(gap), message: message.slice(0, 140) });
            phases[phase] = (phases[phase] ?? 0) + gap;
            last = now;
        };
        const timer = setInterval(tick, 50);
        window.endBackupProbe = () => {
            clearInterval(timer);
            observer.disconnect();
            tick();
            const result = {
                ms: Math.round(performance.now() - started),
                maxGap: Math.round(max),
                stalls, slow, longTasks,
                peakJsMiB: Math.round(peakHeap / 1048576),
                phaseMs: Object.fromEntries(Object.entries(phases).map(([name, ms]) => [name, Math.round(ms)])),
            };
            sessionStorage.setItem('benchmark-timing', JSON.stringify(result));
            return result;
        };
        window.addEventListener('pagehide', window.endBackupProbe, { once: true });
    });
}

async function checkCancellation(page) {
    const result = await page.evaluate(async () => {
        const controller = new AbortController();
        let requested;
        const poll = setInterval(() => {
            if (!controller.signal.aborted && window.backupBench.os.sysOperation.message.startsWith('正在打包记忆向量')) {
                requested = performance.now();
                controller.abort();
            }
        }, 25);
        try {
            await window.backupBench.os.exportSystem('full', { signal: controller.signal });
            throw Error('Export completed before cancellation');
        } catch (error) {
            if (error.name !== 'AbortError') throw error;
            const ms = Math.round(performance.now() - requested);
            const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('backup-tmp');
            let files = 0;
            for await (const _ of dir.values()) files++;
            return { ms, files };
        } finally { clearInterval(poll); }
    });
    assert.equal(result.files, 0);
    console.log('Cancelled and released temporary files', JSON.stringify(result));
}
let scratch;
try {
    scratch = await mkdtemp(path.join(root, 'transfer-vector-'));
    const seeded = path.join(root, 'roundtrip-' + count + '-source');
    const cached = await stat(seeded).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
    });
    const source = await launch(cached?.isDirectory() ? seeded : path.join(scratch, 'source'));
    await seed(source);
    await prepareRecallCharacter(source);
    console.log('Seeded', count);
    const before = await fingerprint(source);
    assert.equal(before.sizes.memory_vectors, count);
    console.log('Checked source');
    if (process.env.CHECK_CANCEL === '1') {
        await checkCancellation(source);
        assert.deepEqual(await fingerprint(source), before);
    }
    await monitor(source);
    const downloaded = source.waitForEvent('download', { timeout: 0 });
    const bytes = await source.evaluate(async () => {
        const archive = await window.backupBench.os.exportSystem('full');
        window.testFile = archive;
        const link = document.createElement('a');
        link.href = URL.createObjectURL(archive);
        link.download = 'vector-roundtrip.zip';
        link.click();
        return archive.size;
    });
    const transfer = await downloaded;
    const file = path.join(scratch, 'roundtrip.zip');
    await transfer.saveAs(file);
    assert.equal((await stat(file)).size, bytes);
    const exp = await source.evaluate(() => window.endBackupProbe());
    console.log('Saved', JSON.stringify({ count, bytes, ...exp }));
    const previousRecall = await recall(source);
    await contexts.pop().close();
    const target = await launch();
    await target.evaluate(() => {
        const input = document.createElement('input');
        input.type = 'file';
        document.body.append(input);
    });
    const restoreFile = process.env.RESTORE_FROM_FILE ? path.resolve(process.env.RESTORE_FROM_FILE) : file;
    await target.locator('input[type=file]').setInputFiles(restoreFile);
    await monitor(target);
    const restoreStarted = performance.now();
    await target.evaluate(() => window.backupBench.os.importSystem(document.querySelector('input[type=file]').files[0], {
        confirmBackendRestore: () => false, confirmCanaryRestore: () => true,
    }));
    await target.waitForFunction(() => !document.querySelector('input[type=file]') && window.backupBench, undefined, { timeout: 120000 });
    const imp = await target.evaluate(() => JSON.parse(sessionStorage.getItem('benchmark-timing')));
    imp.reloadReadyMs = Math.round(performance.now() - restoreStarted);
    console.log('Restored', JSON.stringify(imp));
    assert.deepEqual(await fingerprint(target), before);
    console.log('Full digest and full-library cosine top 30 matched', JSON.stringify(before.sizes));
    assert.deepEqual(await recall(target), previousRecall);
    console.log('Recall IDs, order and text matched', previousRecall.map(result => result.ids.length));
    assert.equal(exp.stalls, 0, 'A foreground heartbeat stalled for at least one second during export');
    assert.equal(imp.stalls, 0, 'A foreground heartbeat stalled for at least one second during restore');
} finally {
    for (const ctx of contexts.reverse()) await ctx.close();
    for (const directory of [scratch, site].filter(Boolean)) {
        assert.equal(path.dirname(path.resolve(directory)), root);
        await rm(directory, { recursive: true, force: true });
    }
}
