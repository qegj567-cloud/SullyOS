import { afterEach, expect, it, vi } from 'vitest';
import config from '../vite.config';

afterEach(() => vi.unstubAllEnvs());

const pkg = (path: string) => `node_modules/.pnpm/x@1/node_modules/${path}`;

it.each([
    ['capacitor', ''],
    ['capacitor', 'android'],
    ['capacitor', 'ios'],
    ['production', ''],
] as const)('图标按依赖拆分，按需加载的依赖不进首屏 vendor (%s, %s)', async (mode, target) => {
    vi.stubEnv('VITE_NATIVE_TARGET', target);
    const { build } = await config({ command: 'build', mode });
    const output = build?.rollupOptions?.output;
    if (!output || Array.isArray(output) || typeof output.manualChunks !== 'function') throw new Error('未配置分包');
    const chunk = output.manualChunks as (id: string) => string | undefined;
    // 网页、iOS、Android 都让 Rollup 按实际依赖分配图标，不归进 vendor-react。
    expect(chunk(pkg('@phosphor-icons/react/dist/csr/FolderOpen.es.js'))).toBeUndefined();
    expect(chunk('node_modules/react/jsx-runtime.js')).toBe('vendor-react');
    expect(chunk('node_modules/react-dom/client.js')).toBe('vendor-react');
    expect(chunk('node_modules/@capacitor/core/dist/index.js')).toBe('vendor-capacitor');
    // 只被动态导入的库要有自己的具名分包：落进 vendor 会随首屏下载，返回 undefined 会被并进 vendor-pdf。
    expect(chunk(pkg('jszip/lib/index.js'))).toBe('vendor-jszip');
    expect(chunk(pkg('pako/index.js'))).toBe('vendor-jszip');
    expect(chunk(pkg('@zip.js/zip.js/index.js'))).toBe('vendor-zipjs');
    expect(chunk(pkg('qrcode/lib/browser.js'))).toBe('vendor-qrcode');
    expect(chunk(pkg('pdfjs-dist/build/pdf.js'))).toBe('vendor-pdf');
    expect(chunk(pkg('pdfjs-dist/cmaps/GB-H.bcmap?url'))).toBe('vendor-pdf-cmaps');
});
