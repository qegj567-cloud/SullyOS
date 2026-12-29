// 旧浏览器内核的补齐（docs/browser-support.md）：把检测脚本内联进每个页面的 <head>，补齐代码单独打成一个文件，
// 只有缺能力的浏览器才会去下载。它要赶在应用的模块脚本之前同步执行，所以打成 IIFE，不走 Vite 的模块图。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import type { Plugin, ResolvedConfig } from 'vite';

const LOADER = 'utils/browserCompat/loader.js';
const POLYFILLS = 'utils/browserCompat/polyfills.ts';

export async function bundlePolyfills(root: string, minify: boolean): Promise<string> {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [resolve(root, POLYFILLS)],
    bundle: true,
    format: 'iife',
    write: false,
    target: 'es2020',
    minify,
    logLevel: 'warning',
  });
  return result.outputFiles[0].text;
}

export function browserCompatPlugin(): Plugin {
  let root = process.cwd();
  let config: ResolvedConfig;
  let fileName = '';
  let code = '';
  return {
    name: 'sully-browser-compat',
    configResolved(value) { config = value; root = value.root; },
    async buildStart() {
      const building = config.command === 'build';
      code = await bundlePolyfills(root, building);
      const hash = createHash('sha256').update(code).digest('hex').slice(0, 8);
      fileName = `${config.build.assetsDir}/browser-compat-${hash}.js`;
      if (building) this.emitFile({ type: 'asset', fileName, source: code });
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url !== config.base + fileName) return next();
        response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        response.end(code);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{
        tag: 'script',
        attrs: { 'data-polyfills': config.base + fileName },
        children: readFileSync(resolve(root, LOADER), 'utf8'),
        injectTo: 'head-prepend',
      }],
    },
  };
}
