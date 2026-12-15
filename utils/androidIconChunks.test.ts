import { afterEach, expect, it, vi } from 'vitest';
import config from '../vite.config';

afterEach(() => vi.unstubAllEnvs());

it.each([
    ['capacitor', '', undefined],
    ['capacitor', 'android', undefined],
    ['capacitor', 'ios', 'vendor-react'],
    ['production', '', 'vendor-react'],
] as const)('图标随依赖拆分只用于 Android 安装包 (%s, %s)', async (mode, target, expected) => {
    vi.stubEnv('VITE_NATIVE_TARGET', target);
    const { build } = await config({ command: 'build', mode });
    const output = build?.rollupOptions?.output;
    if (!output || Array.isArray(output) || typeof output.manualChunks !== 'function') throw new Error('未配置分包');
    const chunk = output.manualChunks as (id: string) => string | undefined;
    expect(chunk('node_modules/.pnpm/@phosphor-icons+react@2/node_modules/@phosphor-icons/react/dist/csr/FolderOpen.es.js')).toBe(expected);
    expect(chunk('node_modules/react/jsx-runtime.js')).toBe('vendor-react');
    expect(chunk('node_modules/react-dom/client.js')).toBe('vendor-react');
    expect(chunk('node_modules/@capacitor/core/dist/index.js')).toBe('vendor-capacitor');
});
