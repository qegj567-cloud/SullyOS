import { afterEach, expect, it } from 'vitest';
import { COMPANION_VIDEO_PROVIDERS, companionVideoEndpoint } from './videoProviders';
import { companionVideoReady } from './vision';
import { setProxyWorkerUrlOverride } from '../proxyWorker';

afterEach(() => setProxyWorkerUrlOverride(null));

it('keeps previous unsupported official endpoints preview-only, with no implicit relay', () => {
  for (const preset of [{ baseUrl: 'https://ark.cn-beijing.volces.com/api/plan/v3', model: 'doubao-seed-2.1-pro' }, COMPANION_VIDEO_PROVIDERS.zhipu, { baseUrl: 'https://proxy.friedsully.com/api/companion/ark-plan', model: 'legacy' }]) {
    expect(companionVideoReady({ ...preset, apiKey: 'old' })).toBe(false);
    expect(() => companionVideoEndpoint(preset)).toThrow('自配跨域地址');
  }
});

it('always sends allowed video to the selected address even with a configured main proxy', () => {
  setProxyWorkerUrlOverride('https://my-proxy.example/relay');
  for (const baseUrl of [COMPANION_VIDEO_PROVIDERS.doubao.baseUrl, COMPANION_VIDEO_PROVIDERS.minimax.baseUrl, 'https://custom.test/v1']) {
    expect(companionVideoEndpoint({ baseUrl })).toBe(baseUrl + '/chat/completions');
  }
});
