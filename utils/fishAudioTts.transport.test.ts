import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { synthesizeSpeechFishDetailed } from './fishAudioTts';
import * as fishCatalog from './fishAudioModels';
import { getCachedTts, saveCachedTts } from './ttsCache';
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false }, CapacitorHttp: {} }));
vi.mock('./ttsCache', () => ({ hashTtsParams: () => 'fish-test', getCachedTts: vi.fn(), saveCachedTts: vi.fn(async () => {}) }));
vi.mock('./proxyWorker', () => ({ getProxyWorkerUrl: () => 'https://proxy.friedsully.com' }));
const char = { id: 'c', voiceProfile: { fishReferenceId: 'test-reference', fishModel: 's2-pro' } } as any;
const api = { fishAudioApiKey: 'test-only', fishAudioModel: 's2.1-pro', ttsProvider: 'fishaudio' } as any;
beforeEach(() => { vi.clearAllMocks(); vi.mocked(getCachedTts).mockResolvedValue(null); });
afterEach(() => vi.unstubAllGlobals());

it('新型号按原值转发，已从最新清单消失的角色型号不发请求，已缓存的声音不受影响', async () => {
  vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'friedsully.com' } });
  const transport = vi.fn(async (_url: string) => new Response(new Blob(['audio'], { type: 'audio/mpeg' })));
  vi.stubGlobal('fetch', transport);
  const selected = { ...api, fishAudioModel: 's4-pro' };
  const following = { ...char, voiceProfile: { ...char.voiceProfile, fishModel: '  ' } };
  const request = (actor: typeof char) => synthesizeSpeechFishDetailed('模拟短句', actor, selected);
  const catalog = vi.spyOn(fishCatalog, 'getRefreshedFishAudioModels').mockReturnValue(undefined);
  try {
    URL.revokeObjectURL((await request(following)).url);
    expect(transport.mock.calls[0][0]).toMatch(/model=s4-pro$/);
    catalog.mockReturnValue(['s4-pro']);
    await expect(request(char)).rejects.toThrow('计费');
    vi.mocked(getCachedTts).mockResolvedValueOnce(new Blob(['cached']));
    URL.revokeObjectURL((await request(char)).url);
    expect(transport).toHaveBeenCalledOnce();
  } finally {
    catalog.mockRestore();
  }
});

it.each(['friedsully.com', 'test.friedsully.com', 'sully-os-test.example.workers.dev'])('uses the existing Worker Fish route on %s', async hostname => {
  vi.stubGlobal('window', { location: { protocol: 'https:', hostname } });
  const transport = vi.fn(async () => new Response(new Blob(['audio'], { type: 'audio/mpeg' })));
  vi.stubGlobal('fetch', transport);
  const result = await synthesizeSpeechFishDetailed('固定测试短句', char, api);
  expect(transport.mock.calls[0][0]).toBe('https://proxy.friedsully.com/fishaudio/tts?model=s2-pro');
  expect(transport.mock.calls[0][1]).toMatchObject({ headers: { Authorization: 'Bearer test-only' } });
  URL.revokeObjectURL(result.url);
});

it('tests the new key over the network even with cached speech and passes cancellation through', async () => {
  vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'test.friedsully.com' } });
  vi.mocked(getCachedTts).mockResolvedValue(new Blob(['old-successful-audio']));
  const transport = vi.fn(async () => new Response('Invalid Token', { status: 401 }));
  vi.stubGlobal('fetch', transport);
  const controller = new AbortController();
  await expect(synthesizeSpeechFishDetailed('固定测试短句', char, api, { skipCache: true, signal: controller.signal })).rejects.toThrow('401');
  expect(transport.mock.calls[0][1]).toMatchObject({ signal: controller.signal });
  expect(getCachedTts).not.toHaveBeenCalled(); expect(saveCachedTts).not.toHaveBeenCalled();
  controller.abort();
  await expect(synthesizeSpeechFishDetailed('固定测试短句', char, api, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(transport).toHaveBeenCalledOnce();
});

it.each([
  ['s3-pro-free', undefined, undefined],
  ['s3-pro-free', 0.85, undefined],
  ['s2.1-pro-free', 0.85, undefined],
  ['s3-pro', undefined, { speed: 0.9 }],
  ['s3-pro', 0.85, { speed: 0.85 }],
])('sends custom speed only to models that accept it: %s with %s', async (fishModel, speed, prosody) => {
  vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'friedsully.com' } });
  const transport = vi.fn(async (_url: string, _init: RequestInit) => new Response(new Blob(['audio'], { type: 'audio/mpeg' })));
  vi.stubGlobal('fetch', transport);
  const result = await synthesizeSpeechFishDetailed('固定测试短句', { ...char, voiceProfile: { ...char.voiceProfile, fishModel, speed } }, api);
  expect(JSON.parse(String(transport.mock.calls[0][1].body)).prosody).toEqual(prosody);
  URL.revokeObjectURL(result.url);
});
