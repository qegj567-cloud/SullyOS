// @vitest-environment node
// 审核 Worker 直接用前端的 utils 源码（校验 App 包那一套），由 wrangler 从源码打包，部署时没有 Vite 的构建变量。
// 那边哪个文件在加载时读了 import.meta.env 或浏览器的东西，部署就会被拒；这里照 wrangler 的样子打包、加载一遍。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { buildSync } from 'esbuild';
import { expect, it } from 'vitest';

it('打包后在没有构建变量、没有 DOM 的环境里能加载', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'app-review-'));
    try {
        const outfile = path.join(dir, 'index.mjs');
        buildSync({ entryPoints: [fileURLToPath(new URL('./index.ts', import.meta.url))], bundle: true, format: 'esm', platform: 'browser', conditions: ['workerd', 'worker', 'browser'], outfile, logLevel: 'error' });
        // 另起一个进程：测试进程里有 vitest 给的 import.meta.env
        const script = `const m = await import(${JSON.stringify(pathToFileURL(outfile).href)}); console.log(typeof m.default.fetch)`;
        expect(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }).trim()).toBe('function');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
