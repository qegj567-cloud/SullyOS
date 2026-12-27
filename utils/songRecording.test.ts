import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, MusicProvider, SongAudio } from '../types';
import { loadSongAudioBlob } from './aceStepApi';
import { DB } from './db';
import { recordingAvailability, selectedRecordingProvider } from './songRecording';

vi.mock('./db', () => ({ DB: { getAssetRaw: vi.fn(), saveAssetRaw: vi.fn() } }));

const empty: APIConfig = { baseUrl: '', apiKey: '', model: '' };
const otherMain = { ...empty, baseUrl: 'https://chat.example.com/v1', apiKey: 'chat-only' };
const miniMax = { ...otherMain, minimaxApiKey: 'music-only' };
const aceStep = { ...empty, aceStepApiKey: 'replicate-only' };
const both = { ...miniMax, aceStepApiKey: aceStep.aceStepApiKey };

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('写歌录制凭据', () => {
  it.each([
    ['空配置', empty],
    ['未填地址的主对话密钥', { ...empty, apiKey: 'chat-only' }],
    ['其他平台的主对话密钥', otherMain],
    ['空白专用密钥', { ...otherMain, minimaxApiKey: '  ', aceStepApiKey: '  ' }],
  ] as const)('%s 不启用任何录制服务', (_, config) => {
    expect(recordingAvailability(config)).toEqual({ 'minimax-paid': false, 'ace-step': false });
  });

  it('MiniMax 专用密钥与官方主对话密钥均可用于录制', () => {
    const expected = { 'minimax-paid': true, 'ace-step': false };
    expect(recordingAvailability(miniMax)).toEqual(expected);
    expect(recordingAvailability({ ...otherMain, baseUrl: 'https://api.minimax.io/v1' })).toEqual(expected);
  });

  it('ACE-Step 只使用自己的凭据', () => {
    expect(recordingAvailability(aceStep)).toEqual({ 'minimax-paid': false, 'ace-step': true });
    expect(recordingAvailability(both)).toEqual({ 'minimax-paid': true, 'ace-step': true });
  });
});

describe('重录前的服务选择', () => {
  it.each(['minimax-paid', 'ace-step'] as const)('保留已明确选择且仍有凭据的 %s', provider => {
    expect(selectedRecordingProvider(provider, recordingAvailability(both))).toBe(provider);
  });

  it('原服务缺少凭据时不切到另一个已配置的付费服务', () => {
    expect(selectedRecordingProvider('minimax-paid', recordingAvailability(aceStep))).toBeNull();
    expect(selectedRecordingProvider('ace-step', recordingAvailability(miniMax))).toBeNull();
  });

  it.each([null, undefined, 'minimax-free', 'unknown', 'constructor'])(
    '新作品、旧免费作品或未知来源 %s 即使已有密钥也要重新选择',
    requested => {
      // 旧备份里的服务 ID 可能超出当前类型范围。
      const saved = requested as MusicProvider | null | undefined;
      for (const config of [miniMax, aceStep, both]) {
        expect(selectedRecordingProvider(saved, recordingAvailability(config))).toBeNull();
      }
    },
  );
});

describe('写歌预览读取历史录音', () => {
  it.each([
    ['minimax-free', 'mmmusic_old_free', 'audio/mpeg'],
    ['minimax-paid', 'mmmusic_old_paid', 'audio/mpeg'],
    ['ace-step', 'acestep_old', 'audio/wav'],
  ] as const)('没有任何录制密钥时仍能读取 %s 的本地音频', async (provider, assetKey, mimeType) => {
    const audio: Pick<SongAudio, 'provider' | 'assetKey' | 'mimeType'> = { provider, assetKey, mimeType };
    const blob = new Blob(['cached'], { type: mimeType });
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.mocked(DB.getAssetRaw).mockResolvedValueOnce({ blob, mimeType, createdAt: 1, lastUsedAt: 1 });
    vi.mocked(DB.saveAssetRaw).mockResolvedValueOnce(undefined);

    expect(selectedRecordingProvider(audio.provider, recordingAvailability(empty))).toBeNull();
    const restored = await loadSongAudioBlob(audio.assetKey);
    expect(DB.getAssetRaw).toHaveBeenCalledWith(assetKey);
    expect(restored?.blob).toBe(blob);
    expect(restored?.mimeType).toBe(audio.mimeType);
    expect(fetch).not.toHaveBeenCalled();
  });
});
