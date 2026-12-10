import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundleSandboxEntry } from './custom-app-sandbox-plugin';

const ROOT = resolve(__dirname, '..');

describe('自定义 App 运行库打包', () => {
  it('打成一段经典脚本，体积在合理范围', async () => {
    const { code, inputs } = await bundleSandboxEntry(ROOT, 'utils/customApps/runtime.ts', true);
    // 能当函数体编译，就说明没有 import/export 语句和 import.meta，可以和 App 代码拼成经典脚本。
    expect(() => new Function(code)).not.toThrow();
    expect(code).not.toMatch(/\bprocess\.env\b/);
    // 压缩后约 50 KB；超过这个数多半是误把大依赖打了进去。
    expect(code.length).toBeLessThan(120 * 1024);
    expect(inputs).toContain(resolve(ROOT, 'utils/customApps/runtime.ts'));
    expect(inputs).toContain(resolve(ROOT, 'utils/customApps/protocol.ts'));
  });

  it('虚拟模块导出运行库和渲染器两段脚本', async () => {
    const { runtimeSource, rendererSource } = await import('virtual:custom-app-sandbox');
    for (const source of [runtimeSource, rendererSource]) {
      expect(source.length).toBeGreaterThan(0);
      expect(() => new Function(source)).not.toThrow();
    }
  });
});
