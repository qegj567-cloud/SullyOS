// @vitest-environment jsdom
// 安装包的页面主机名也是 localhost，豆包识别要连主代理，不能当成本地开发去连安装包自己。
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.doUnmock('@capacitor/core'); vi.resetModules(); });

it.each([['ios', 'capacitor://localhost'], ['android', 'https://localhost']])('%s 安装包连主代理', async (platform, origin) => {
  vi.resetModules();
  vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => platform } }));
  vi.doMock('../proxyWorker', () => ({ getProxyWorkerUrl: () => 'https://proxy.test' }));
  const { doubaoRelayUrl } = await import('./doubaoListening');
  expect(doubaoRelayUrl({ hostname: 'localhost', origin } as Location)).toBe('wss://proxy.test/doubao/asr');
});
