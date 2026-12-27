import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {APIConfig, MusicProvider, RecordingProvider} from '../types';
import {DB} from './db';
import {minimaxFetch} from './minimaxEndpoint';
import {
  loadMinimaxMusicBlob, MiniMaxMusicAccessError, synthesizeSongMinimax, type MinimaxMusicInput,
} from './minimaxMusic';

vi.mock('./minimaxEndpoint', () => ({minimaxFetch: vi.fn()}));
vi.mock('./db', () => ({DB: {getAssetRaw: vi.fn(), saveAssetRaw: vi.fn()}}));

const config = {minimaxApiKey: 'test-only'} as APIConfig;
const input: MinimaxMusicInput = {model: 'music-2.6', prompt: 'test', lyrics: 'test'};
const respond = (status: number, data: unknown) => vi.mocked(minimaxFetch).mockResolvedValueOnce({
  status, ok: status >= 200 && status < 300, json: async () => data,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(DB.getAssetRaw).mockResolvedValue(null);
  vi.mocked(DB.saveAssetRaw).mockResolvedValue(undefined);
});

describe('MiniMax 音乐录制', () => {
  it.each(['music-2.6-free', 'unknown', undefined])('拒绝旧模型或未知模型 %s，不自动切换至付费接口', async model => {
    await expect(synthesizeSongMinimax({...input, model} as MinimaxMusicInput, config)).rejects.toThrow('重新选择');
    expect(minimaxFetch).not.toHaveBeenCalled();
    expect(DB.saveAssetRaw).not.toHaveBeenCalled();
  });

  it('提交后离开时丢弃迟到的响应，保留原音频', async () => {
    const controller = new AbortController();
    vi.mocked(minimaxFetch).mockImplementationOnce(async (_url, init) => {
      expect(init.signal).toBe(controller.signal);
      controller.abort();
      return { status: 200, ok: true, json: async () => ({ data: { audio: '49443300' } }) };
    });
    await expect(synthesizeSongMinimax(input, config, {signal: controller.signal})).rejects.toMatchObject({name:'AbortError'});
    expect(DB.saveAssetRaw).not.toHaveBeenCalled();
  });

  it('历史免费录音仍可按原编号读取，不需要发起录制', async () => {
    const oldProvider: Exclude<MusicProvider, RecordingProvider> = 'minimax-free';
    const old = {provider: oldProvider, assetKey: 'mmmusic_legacy'};
    const blob = new Blob(['old']);
    vi.mocked(DB.getAssetRaw).mockResolvedValue({blob, mimeType: 'audio/mpeg'});
    expect((await loadMinimaxMusicBlob(old.assetKey))?.blob).toBe(blob);
    expect(DB.getAssetRaw).toHaveBeenCalledWith('mmmusic_legacy');
    expect(minimaxFetch).not.toHaveBeenCalled();
  });

  it('只请求明确指定的 music-2.6，保留原有音频格式与缓存前缀', async () => {
    respond(200, {base_resp: {status_code: '0'}, data: {audio: '49443300'}});
    const result = await synthesizeSongMinimax(input, config);
    URL.revokeObjectURL(result.url);
    expect(minimaxFetch).toHaveBeenCalledOnce();
    const [path, init] = vi.mocked(minimaxFetch).mock.calls[0];
    expect(path).toBe('/api/minimax/music');
    expect(JSON.parse(init.body!)).toMatchObject({...input, audio_setting: {format: 'mp3'}});
    expect(result.assetKey).toMatch(/^mmmusic_/);
    expect(result.blob.size).toBe(4);
    expect(DB.saveAssetRaw).toHaveBeenCalledWith(result.assetKey, expect.objectContaining({blob: result.blob}));
  });

  it.each([
    [200, {base_resp: {status_code: 2153, status_msg: 'private'}}],
    [403, {base_resp: {status_code: '2153'}}],
    [502, {message: 'gateway rejected', error: {response: {data: {base_resp: {status_code: '2153'}}}}}],
    [400, {error: {code: 2153, message: 'private'}}],
    [500, {detail: JSON.stringify({base_resp: {status_code: '2153'}})}],
    [200, {error: {message: 'This Music API is no longer available to new users. Existing paying customers can continue to use the service.'}}],
    [403, {error: 'Music API unavailable [2153]'}],
  ] as const)('HTTP %i 及代理返回的音乐权限错误统一提示一次', async (status, data) => {
    respond(status, data);
    const error = await synthesizeSongMinimax(input, config).catch(e => e);
    expect(error).toBeInstanceOf(MiniMaxMusicAccessError);
    expect(error.code).toBe(2153);
    expect(error.message).toMatch(/MiniMax 音乐权限.*2153.*不要盲目充值/);
    expect(error.message).not.toMatch(/private|new users/);
    expect(minimaxFetch).toHaveBeenCalledOnce();
    expect(DB.saveAssetRaw).not.toHaveBeenCalled();
  });

  it('其他业务错误和代理错误保留原提示，不把数字片段当作权限错误', async () => {
    respond(200, {base_resp: {status_code: 12153, status_msg: 'rate limit'}});
    await expect(synthesizeSongMinimax(input, config)).rejects.toThrow('MiniMax 业务错误: rate limit');
    respond(401, {error: {message: 'invalid key, request 2153'}});
    await expect(synthesizeSongMinimax(input, config)).rejects.toThrow('invalid key, request 2153');
  });
});
