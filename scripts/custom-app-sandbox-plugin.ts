// 提供虚拟模块 virtual:custom-app-sandbox：把自定义 App 的运行库和渲染器各打成一段 IIFE 字符串。
// 运行库要和 App 代码拼成同一段经典脚本塞进 Worker，渲染器要内联进隔离框的 <script>，
// 两者都不能是模块，也不能引用主应用的 chunk，所以单独用 esbuild 打包，而不走 Vite 的模块图。
// dev、build、build:ios 用的是同一份 vite.config.ts，都会经过这里。
import { resolve } from 'node:path';
import { build } from 'esbuild';
import type { Plugin } from 'vite';

const VIRTUAL_ID = 'virtual:custom-app-sandbox';
const RESOLVED_ID = '\0' + VIRTUAL_ID;
const RUNTIME_ENTRY = 'utils/customApps/runtime.ts';
const RENDERER_ENTRY = 'utils/customApps/rendererEntry.ts';

/** 打包一个入口，返回 IIFE 源码和参与打包的全部输入文件（绝对路径）。 */
export async function bundleSandboxEntry(root: string, entry: string, minify: boolean) {
  const result = await build({
    absWorkingDir: root,
    entryPoints: [resolve(root, entry)],
    bundle: true,
    format: 'iife',
    write: false,
    target: 'es2020',
    minify,
    metafile: true,
    logLevel: 'warning',
  });
  return {
    code: result.outputFiles[0].text,
    inputs: Object.keys(result.metafile.inputs).map((input) => resolve(root, input)),
  };
}

export function customAppSandboxPlugin(): Plugin {
  let root = process.cwd();
  let minify = false;
  return {
    name: 'sully-custom-app-sandbox',
    configResolved(config) {
      root = config.root;
      minify = config.command === 'build';
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined;
    },
    async load(id) {
      if (id !== RESOLVED_ID) return undefined;
      const [runtime, renderer] = await Promise.all([
        bundleSandboxEntry(root, RUNTIME_ENTRY, minify),
        bundleSandboxEntry(root, RENDERER_ENTRY, minify),
      ]);
      // 开发时这些文件一改，Vite 就让本模块失效、重新打包。
      for (const file of [...runtime.inputs, ...renderer.inputs]) {
        if (!file.includes('node_modules')) this.addWatchFile(file);
      }
      return `export const runtimeSource = ${JSON.stringify(runtime.code)};\n`
        + `export const rendererSource = ${JSON.stringify(renderer.code)};\n`;
    },
  };
}
