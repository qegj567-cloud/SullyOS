// Every run starts a localhost server and uses a fresh browser profile.
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { build, preview } from 'vite';
import react from '@vitejs/plugin-react';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const count = Number(process.env.BACKUP_BENCH_ROWS || 3_000_000);
const table = process.env.BACKUP_BENCH_TABLE || 'memory_links';
assert(Number.isSafeInteger(count) && count > 0);
assert(['memory_nodes', 'memory_links'].includes(table));
const config = { configFile: false, publicDir: false, logLevel: 'error', plugins: [react()],
    define: { __BUILD_BADGE_VISIBLE__: 'false', __BUILD_BRANCH__: '"qa"', __BUILD_COMMIT__: '"benchmark"',
        __BUILD_TIME__: '"benchmark"', __APP_BUILD_ID__: '"memory-backup-benchmark"' },
    build: { outDir: '.tmp/memory-bench-site-' + table, minify: false, rollupOptions: { input: 'test/fixtures/memory-backup-bench.html' } } };
await build(config);
const server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launchPersistentContext('', { channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true, serviceWorkers: 'block' });
try {
    const base = new URL(server.resolvedUrls.local[0]);
    const page = await browser.newPage();
    await page.exposeBinding('downloadBenchFile', async ({ page }, url, expectedBytes) => {
        const received = page.waitForEvent('download');
        await page.evaluate(url => {
            const link = document.createElement('a');
            link.href = url;
            link.download = 'memory-benchmark.zip';
            link.click();
        }, url);
        const path = await (await received).path();
        assert.equal((await stat(path)).size, expectedBytes);
    });
    await page.route('**/*', route => new URL(route.request().url()).origin === base.origin
        ? route.continue() : route.abort());
    page.on('pageerror', error => console.error(error.message));
    page.on('console', msg => { if (msg.type() === 'error' || msg.text().startsWith('[benchmark]')) console.log(msg.text()); });
    await page.goto(new URL('/test/fixtures/memory-backup-bench.html', base).href);
    await page.waitForFunction(() => window.backupBench);
    const result = await page.evaluate(async ({ count, table }) => {
        const { os, openSpaceDB, saveUserSpaces, openBackupZip, shardFileName } = window.backupBench;
        const db = await openSpaceDB('default');
        const prefix = table === 'memory_nodes' ? 'mn_bench_' : 'ml_bench_';
        const sample = i => {
            const id = prefix + String(i).padStart(9, '0');
            if (table === 'memory_links') return {
                id, sourceId: 'mn_' + (i % 13711), targetId: 'mn_' + ((i * 7919 + 1) % 58687),
                type: i % 5 ? 'emotional' : 'temporal', strength: ((i * 131) % 100000) / 100000,
            };
            return {
                id, charId: 'bench', content: '一起在街角聊起从前的事，这是我们第' + i + '次见面。',
                room: 'living_room', tags: ['见面', '回忆'], importance: 6, mood: 'happy',
                embedded: false, createdAt: 1700000000000 + i, lastAccessedAt: 1700000000000 + i, accessCount: 1,
            };
        };
        for (let start = 0; start < count; start += 5000) {
            if (start % 500000 === 0) console.log('[benchmark] Seeding at row ' + start);
            const tx = db.transaction(table, 'readwrite');
            const store = tx.objectStore(table);
            for (let i = start; i < Math.min(count, start + 5000); i++) store.add(sample(i));
            await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onabort = () => fail(tx.error); });
        }
        const results = [];
        console.log('[benchmark] Finished seeding ' + count + ' ' + table);
        for (const spaceCount of [1, 2]) {
            const spaces = [{ id: 'default', name: '测试' }];
            if (spaceCount === 2) spaces.push({ id: 'u_bench_empty', name: '空空间' });
            saveUserSpaces(spaces);
            const started = performance.now();
            const blob = await os.exportSystem('full', { userScope: 'all' });
            const ms = Math.round(performance.now() - started);
            console.log('[benchmark] Exported ' + spaceCount + ' space(s) in ' + ms + ' ms');
            const url = URL.createObjectURL(blob);
            try { await window.downloadBenchFile(url, blob.size); }
            finally { URL.revokeObjectURL(url); }
            const savedMs = Math.round(performance.now() - started);
            const zip = await openBackupZip(blob);
            try {
                const field = table === 'memory_nodes' ? 'memoryNodes' : 'memoryLinks';
                const paths = spaceCount === 2
                    ? JSON.parse(await zip.file('user-spaces.json').async('string')).spaces[0].stores[table]
                    : Array.from({ length: JSON.parse(await zip.file('manifest.json').async('string')).stores[field].parts },
                        (_, index) => shardFileName(field, index));
                let seen = 0;
                for (const path of paths) {
                    const rows = JSON.parse(await zip.file(path).async('string'));
                    for (const row of rows) {
                        const expected = sample(seen++);
                        for (const key of Object.keys(expected)) {
                            if (JSON.stringify(row[key]) !== JSON.stringify(expected[key])) throw Error('Invalid ' + key + ' at row ' + seen);
                        }
                    }
                }
                if (seen !== count) throw Error('Missing rows: ' + seen + '/' + count);
                results.push({ spaceCount, table, verifiedRows: seen, ms, savedMs, zipBytes: blob.size, shards: paths.length });
            } finally { await zip.close(); }
        }
        return results;
    }, { count, table });
    console.table(result);
    if (count >= 3_000_000 && result.some(run => run.savedMs > 120_000)) process.exitCode = 1;
} finally { await browser.close(); server.httpServer.close(); }
