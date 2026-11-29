#!/usr/bin/env node
// 把 Live2D Cubism Core 下载到 public/vendor/，随安装包分发；该文件不进仓库，见 public/vendor/README.md。
// 用法：node scripts/fetch-live2d-core.mjs [--force]
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 与 utils/live2dCore.ts 的官方地址保持一致（Core 5.3，支持 moc3 版本 6）
const SOURCE = 'https://cubism.live2d.com/sdk-web/core/06/live2dcubismcore.min.js';
const target = resolve(dirname(fileURLToPath(import.meta.url)), '../public/vendor/live2dcubismcore.min.js');

if (existsSync(target) && !process.argv.includes('--force')) {
  console.log(`已存在，跳过：${target}（加 --force 重新下载）`);
  process.exit(0);
}

try {
  const response = await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
  const body = Buffer.from(await response.arrayBuffer());
  // 错误页也可能返回 200，写盘前确认拿到的是 Core 脚本
  if (!body.includes('Live2DCubismCore')) throw new Error('响应内容不是 Cubism Core 脚本');
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, body);
  console.log(`已下载 ${body.length} 字节 → ${target}`);
} catch (error) {
  console.error(`Live2D Cubism Core 下载失败：${SOURCE}`);
  console.error(error?.cause?.message ?? error?.message ?? String(error));
  process.exit(1);
}
