// A disposable offline browser restores a local single-space ZIP. Only timing and counts leave the page.
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const file = process.env.BACKUP_BENCH_SAMPLE;
assert(file && (await stat(file)).isFile(), 'Set BACKUP_BENCH_SAMPLE to a single-space backup.');
const scale = Number(process.env.BACKUP_BENCH_SCALE || 14);
assert(Number.isSafeInteger(scale) && scale >= 1);
const scaleLinks = process.env.BACKUP_BENCH_SCALE_LINKS !== '0';
const site = path.resolve('.tmp/memory-bench-sample-site-' + (scaleLinks ? 'graph' : 'vectors'));
await build({ configFile: false, publicDir: false, logLevel: 'error', plugins: [react()],
    define: { __BUILD_BADGE_VISIBLE__: 'false', __BUILD_BRANCH__: '"qa"', __BUILD_COMMIT__: '"benchmark"',
        __BUILD_TIME__: '"benchmark"', __APP_BUILD_ID__: '"memory-backup-benchmark"' },
    build: { outDir: site, minify: false, rollupOptions: { input: 'test/fixtures/memory-backup-bench.html' } } });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launchPersistentContext('', { headless: true, channel: process.env.BROWSER_CHANNEL || 'msedge',
    offline: true, serviceWorkers: 'block' });
try {
    const origin = 'http://127.0.0.1:42423';
    const entry = '/test/fixtures/memory-backup-bench.html';
    await browser.routeWebSocket('**/*', socket => socket.close());
    await browser.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (route.request().method() !== 'GET' || url.origin !== origin || url.search ||
            !(url.pathname === entry || /^\/assets\/[\w.-]+$/.test(url.pathname))) return route.abort();
        return route.fulfill({ path: path.join(site, url.pathname) });
    });
    const page = await browser.newPage();
    await page.exposeBinding('saveBenchZip', async ({ page }, url, expectedSize) => {
        const received = page.waitForEvent('download', { timeout: 120_000 });
        await page.evaluate(url => {
            const link = document.createElement('a');
            link.href = url;
            link.download = 'sample-benchmark.zip';
            link.click();
        }, url);
        assert.equal((await stat(await (await received).path())).size, expectedSize);
    });
    await page.goto(origin + entry);
    await page.waitForFunction(() => window.backupBench);
    await page.evaluate(() => {
        const input = document.createElement('input');
        input.type = 'file';
        document.body.appendChild(input);
    });
    await page.locator('input[type=file]').setInputFiles(file);
    // Reject cloud reconnection. The browser has no network access even if the backup contains credentials.
    await page.evaluate(async () => {
        await window.backupBench.os.importSystem(document.querySelector('input[type=file]').files[0],
            { confirmBackendRestore: () => false, confirmCanaryRestore: () => true });
    });
    await page.waitForFunction(() => !document.querySelector('input[type=file]') && window.backupBench);
    console.log('Restored sample in offline profile.');
    const reports = await page.evaluate(async ({ scale, scaleLinks }) => {
        const { os, DB, openSpaceDB, openBackupZip } = window.backupBench;
        const db = await openSpaceDB('default');
        const tables = ['memory_nodes', 'memory_links', 'memory_vectors'];
        const source = new Map();
        for (const table of tables) source.set(table, await DB.getRawStoreData(table));
        const expectedVectors = new Map(source.get('memory_vectors').map(row => [row.memoryId, row]));
        const reports = [];
        for (const copies of new Set([1, scale])) {
            for (let n = 1; n < copies; n++) {
                for (const table of tables) {
                    if (!scaleLinks && table === 'memory_links') continue;
                    const rows = source.get(table);
                    for (let start = 0; start < rows.length; start += 4000) {
                        const tx = db.transaction(table, 'readwrite');
                        const store = tx.objectStore(table);
                        for (const original of rows.slice(start, start + 4000)) {
                            const row = { ...original };
                            for (const key of ['id', 'memoryId', 'sourceId', 'targetId']) {
                                if (row[key]) row[key] = 'bench' + n + '_' + row[key];
                            }
                            store.add(row);
                        }
                        await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onabort = () => fail(tx.error); });
                    }
                }
            }
            const scanMs = {};
            const scan = DB.streamRawStoreData;
            DB.streamRawStoreData = async (table, visit) => {
                const since = performance.now();
                try { return await scan(table, visit); }
                finally { scanMs[table] = Math.round((scanMs[table] || 0) + performance.now() - since); }
            };
            let blob, buildMs, savedMs;
            try {
                const since = performance.now();
                blob = await os.exportSystem('full');
                buildMs = Math.round(performance.now() - since);
                const url = URL.createObjectURL(blob);
                try { await window.saveBenchZip(url, blob.size); }
                finally { URL.revokeObjectURL(url); }
                savedMs = Math.round(performance.now() - since);
            } finally { DB.streamRawStoreData = scan; }
            const zip = await openBackupZip(blob);
            try {
                const manifest = JSON.parse(await zip.file('manifest.json').async('string'));
                const index = JSON.parse(await zip.file('stores/memory_vectors.index.json').async('string'));
                const binary = await zip.file('stores/memory_vectors.bin').async('uint8array');
                const seen = new Set();
                let offset = 0;
                for (const v of index) {
                    const original = expectedVectors.get(v.memoryId.replace(/^bench\d+_/, ''));
                    const bytes = original?.vector;
                    if (!(bytes instanceof Uint8Array) || v.byteOffset !== offset || v.byteLength !== bytes.length ||
                        v.dimensions * 4 !== bytes.length || v.charId !== original.charId || v.model !== original.model ||
                        seen.has(v.memoryId)) throw Error('Vector index mismatch');
                    seen.add(v.memoryId);
                    for (let i = 0; i < bytes.length; i++) if (binary[offset + i] !== bytes[i]) throw Error('Vector byte mismatch');
                    offset += bytes.length;
                }
                if (seen.size !== expectedVectors.size * copies || manifest.vectors.count !== seen.size ||
                    offset !== binary.length || manifest.vectors.byteLength !== offset ||
                    manifest.stores.memoryLinks.count !== source.get('memory_links').length * (scaleLinks ? copies : 1) ||
                    manifest.stores.memoryNodes.count !== source.get('memory_nodes').length * copies) throw Error('Export count mismatch');
                reports.push({ copies, buildMs, savedMs, zipBytes: blob.size, nodes: manifest.stores.memoryNodes.count,
                    links: manifest.stores.memoryLinks.count, vectors: seen.size, vectorBytes: offset,
                    linkScanMs: scanMs.memory_links, vectorScanMs: scanMs.memory_vectors, messageScanMs: scanMs.messages });
            } finally { await zip.close(); }
        }
        return reports;
    }, { scale, scaleLinks });
    console.table(reports);
} finally { await browser.close(); }
