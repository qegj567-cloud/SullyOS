#!/usr/bin/env node
// node >= 20
//
// Builds every esbuild-bundled Worker in the WORKERS manifest. Dual-output:
//   worker/<name>/worker.bundle.js   ← user copies this into the CF dashboard
//   public/<outName>                 ← vite ships to dist/, Modal fetch reads it
//
// Adding a new Worker:
//   1. drop the entry at worker/<new>/src/index.ts
//   2. add a row to WORKERS below
//   3. that's it — `pnpm run build` (which chains to build:workers) picks it up
//
// Why a manifest array instead of auto-discover: the manifest is explicit
// about which workers go through this pipeline.

import { build } from 'esbuild';
import { existsSync, statSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { workerBundleBanner, workerBundleOptions } from './worker-bundle-options.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

// Each entry can override entry/outPublic paths so we can bundle:
//   - per-worker dirs (worker/<name>/src/index.ts → worker/<name>/worker.bundle.js + public/<outName>)
//   - flat single-file workers (worker/<name>.ts → public/<name>.js only — no worker.bundle.js sibling)
const WORKERS = [
  // sw-keep-alive 是 SullyOS 的 service worker, 唯一消费者是浏览器从 /public 静态读, 不需要
  // CF wrangler 单独部署 (没 worker.bundle.js sibling). 之前 bundle 是手工跑 esbuild, Round 2
  // 起接进 build:workers 一起做, 避免 worker/sw-keep-alive.ts 跟 public/sw-keep-alive.js 漂移.
  {
    name: 'sw-keep-alive',
    entryPath: 'worker/sw-keep-alive.ts',
    outPublic: 'public/sw-keep-alive.js',
    skipWorkerOut: true,
  },
  // post-office 是纯后端（跨用户漂流信），不被前端静态 fetch，所以只产 worker.bundle.js
  // 供粘进 CF 面板（选 ES Module 格式）或对照 wrangler deploy，不写 public/。
  {
    name: 'post-office',
    skipPublicOut: true,
  },
  // amsg = 主动消息 2.0 的单用户 worker（amsg-server/cloudflare, D1 + Cron Trigger）。
  // public/ 副本给设置页「复制 Worker 代码」按钮 fetch。amsg-server 2.6.0-next.2 起
  // 全 Web Crypto，免 nodejs_compat flag。
  { name: 'amsg', outName: 'amsg-worker.bundle.js' },
];

console.log(`Building ${WORKERS.length} worker bundle(s)...`);

for (const w of WORKERS) {
  const entry = resolve(root, w.entryPath || `worker/${w.name}/src/index.ts`);
  if (!existsSync(entry)) {
    console.error(`ERROR: entry not found for "${w.name}": ${entry}`);
    process.exit(1);
  }

  const outputs = [];

  let outWorker = null;
  if (!w.skipWorkerOut) {
    outWorker = resolve(root, `worker/${w.name}/worker.bundle.js`);
    outputs.push(outWorker);
  }
  let outPublic = null;
  if (!w.skipPublicOut) {
    outPublic = resolve(root, w.outPublic || `public/${w.outName}`);
    outputs.push(outPublic);
  }
  if (outputs.length === 0) {
    console.error(`ERROR: "${w.name}" skips both worker and public output — nothing to build`);
    process.exit(1);
  }

  for (const out of outputs) {
    await build({ ...workerBundleOptions, entryPoints: [entry], outfile: out, banner: workerBundleBanner });
  }

  const sizeRef = outWorker || outPublic;
  const sizeKb = (statSync(sizeRef).size / 1024).toFixed(1);
  const dest = [
    outWorker && `worker/${w.name}/worker.bundle.js`,
    outPublic && (w.outPublic || `public/${w.outName}`),
  ].filter(Boolean).join(' + ');
  console.log(`✓ ${w.name.padEnd(16)} ${sizeKb} KB  → ${dest}`);
}
