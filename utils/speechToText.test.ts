import { SHOWN_IN_PLACE } from './requestFailure';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isOfficialMiniMaxBaseUrl,
  resolveMiniMaxSttApiKey,
  isSttProviderConfigured,
  resolveSttProvider,
  startStt,
  encodeWavFromFloat32,
  cleanFishAsrText,
  transcribeAudioWithProvider,
} from '../utils/speechToText';

describe('speechToText provider resolution & strict key guards', () => {
  it('only treats official MiniMax domains as MiniMax baseUrl', () => {
    expect(isOfficialMiniMaxBaseUrl('https://api.minimaxi.com/v1')).toBe(true);
    expect(isOfficialMiniMaxBaseUrl('https://api.minimax.io/v1')).toBe(true);
    expect(isOfficialMiniMaxBaseUrl('https://api.minimax.cn/v1')).toBe(true);
    expect(isOfficialMiniMaxBaseUrl('https://api.openai.com/v1')).toBe(false);
    expect(isOfficialMiniMaxBaseUrl('https://api.deepseek.com/v1')).toBe(false);
    expect(isOfficialMiniMaxBaseUrl('')).toBe(false);
  });

  it('never falls back to non-MiniMax main apiKey for MiniMax STT', () => {
    expect(
      resolveMiniMaxSttApiKey({
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-deepseek-123',
        minimaxApiKey: '',
      }),
    ).toBe('');

    expect(
      resolveMiniMaxSttApiKey({
        baseUrl: 'https://api.minimaxi.com/v1',
        apiKey: 'Bearer mm-main-key',
        minimaxApiKey: '',
      }),
    ).toBe('mm-main-key');

    expect(
      resolveMiniMaxSttApiKey({
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-deepseek-123',
        minimaxApiKey: 'mm-dedicated-key',
      }),
    ).toBe('mm-dedicated-key');
  });

  it('allows TTS on one platform and STT on another when the STT platform key is configured', () => {
    const config = {
      ttsProvider: 'minimax' as const,
      sttProvider: 'elevenlabs' as const,
      minimaxApiKey: 'mm-key',
      elevenLabsApiKey: 'el-key',
      fishAudioApiKey: '',
    };
    expect(isSttProviderConfigured('minimax', config)).toBe(true);
    expect(isSttProviderConfigured('elevenlabs', config)).toBe(true);
    expect(isSttProviderConfigured('fishaudio', config)).toBe(false);
    expect(resolveSttProvider(config)).toBe('elevenlabs');
  });

  it('only resolves a platform with a configured key', () => {
    // Explicit sttProvider is fishaudio, but fishAudioApiKey is empty; elevenlabs key is present
    expect(
      resolveSttProvider({
        ttsProvider: 'minimax',
        sttProvider: 'fishaudio',
        elevenLabsApiKey: 'el-key',
      }),
    ).toBe('elevenlabs');

    // No paid STT keys configured at all (even if main LLM apiKey is set for OpenAI)
    expect(
      resolveSttProvider({
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-openai',
        ttsProvider: 'minimax',
      }),
    ).toBeNull();
  });

  it('waits for an explicit API choice when restoring a system-recognition preference', async () => {
    const previous = { sttProvider: 'browser' as const, elevenLabsApiKey: 'test-key' };
    expect(resolveSttProvider(previous)).toBeNull();
    await expect(startStt('zh-CN', {}, previous)).rejects.toThrow('选择通话语音转文字平台');
    expect(resolveSttProvider({ ...previous, sttProvider: 'elevenlabs' })).toBe('elevenlabs');
  });
});

describe('speechToText WAV encoding & provider transcription', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('encodes Float32 samples into a 16kHz 16-bit mono WAV blob', async () => {
    const samples = new Float32Array(48000); // 1 second at 48kHz
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = Math.sin((i / 48000) * Math.PI * 2 * 440) * 0.5;
    }
    const blob = encodeWavFromFloat32(samples, 48000, 16000);
    expect(blob.type).toBe('audio/wav');
    // 1 second at 16kHz = 16000 samples * 2 bytes + 44 header = 32044 bytes
    expect(blob.size).toBe(32044);
    const buf = await blob.arrayBuffer();
    const view = new DataView(buf);
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000); // 16kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
  });

  it('strips speaker turn tags from Fish Audio ASR output', () => {
    expect(cleanFishAsrText('<|speaker:0|> 你好呀，今天过得怎么样？')).toBe('你好呀，今天过得怎么样？');
    expect(cleanFishAsrText('<|speaker:0|>第一句 <|speaker:1|>第二句')).toBe('第一句 第二句');
  });

  it('calls MiniMax, Fish Audio, and ElevenLabs official STT endpoints with expected headers and fields', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    globalThis.fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      calls.push({ url, init: init || {} });
      if (url.includes('minimax/stt')) {
        return new Response(JSON.stringify({ text: '海螺识别结果', duration: 1.2 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('fishaudio/stt')) {
        return new Response(JSON.stringify({ text: '<|speaker:0|> 鱼声识别结果', duration: 1.5 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ text: 'ElevenLabs 识别结果', language_code: 'zho' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as any;

    const wav = encodeWavFromFloat32(new Float32Array(1600), 16000, 16000);
    const apiConfig = {
      minimaxApiKey: 'mm-secret',
      minimaxRegion: 'overseas' as const,
      fishAudioApiKey: 'fish-secret',
      elevenLabsApiKey: 'el-secret',
    };

    const mmText = await transcribeAudioWithProvider(wav, 'minimax', 'yue', apiConfig);
    expect(mmText).toBe('海螺识别结果');
    expect(calls[0].url).toBe('/api/minimax/stt');
    expect((calls[0].init.headers as any)['Authorization']).toBe('Bearer mm-secret');
    expect((calls[0].init.headers as any)['X-MiniMax-Region']).toBe('overseas');
    expect((calls[0].init.headers as any)['language']).toBe('yue');

    const fishText = await transcribeAudioWithProvider(wav, 'fishaudio', 'zh-CN', apiConfig);
    expect(fishText).toBe('鱼声识别结果');
    expect(calls[1].url).toBe('/api/fishaudio/stt');
    expect((calls[1].init.headers as any)['Authorization']).toBe('Bearer fish-secret');
    expect((calls[1].init.headers as any)['model']).toBe('transcribe-1-pro');

    const elText = await transcribeAudioWithProvider(wav, 'elevenlabs', 'zh-CN', apiConfig);
    expect(elText).toBe('ElevenLabs 识别结果');
    expect(calls[2].url).toBe('/api/elevenlabs/stt');
    expect((calls[2].init.headers as any)['xi-api-key']).toBe('el-secret');
  });

  it.runIf(Boolean(process.env.ELEVENLABS_TEST_KEY))(
    'live: transcribes synthesized speech via in-app ElevenLabs STT pipeline and serverless handler',
    async () => {
      const { execSync } = await import('node:child_process');
      const { readFileSync, unlinkSync } = await import('node:fs');
      const { default: elevenLabsSttHandler } = await import('../api/elevenlabs/stt');

      const tmpRaw = '/tmp/sully_stt_live_test.wav';
      const spokenPrompt = '你好，我是糯米机的语音通话测试，今天天气真不错，语音转文字测试成功。';
      execSync(`say -v Tingting -o ${tmpRaw} --data-format=LEF32@48000 "${spokenPrompt}"`);
      const buf = readFileSync(tmpRaw);
      unlinkSync(tmpRaw);

      let dataOffset = 44;
      for (let i = 12; i < Math.min(buf.length - 8, 512); i += 1) {
        if (buf.toString('ascii', i, i + 4) === 'data') {
          dataOffset = i + 8;
          break;
        }
      }
      const aligned = buf.subarray(dataOffset);
      const floatSamples = new Float32Array(
        aligned.buffer.slice(aligned.byteOffset, aligned.byteOffset + aligned.byteLength - (aligned.byteLength % 4)),
      );

      // 1. Encode 48kHz Float32 PCM -> 16kHz 16-bit mono WAV via in-app encoder
      const wavBlob = encodeWavFromFloat32(floatSamples, 48000, 16000);
      expect(wavBlob.size).toBeGreaterThan(10000);

      // 2. Route `/api/elevenlabs/stt` through our actual api/elevenlabs/stt.ts proxy handler -> real ElevenLabs API
      globalThis.fetch = (async (input: any, init?: any) => {
        const url = String(input);
        if (url === '/api/elevenlabs/stt') {
          const serializedReq = new Request('http://localhost/api/elevenlabs/stt', {
            method: 'POST',
            headers: init?.headers,
            body: init?.body,
          });
          const rawReqBuf = Buffer.from(await serializedReq.arrayBuffer());
          const headersLower: Record<string, string> = {};
          serializedReq.headers.forEach((v, k) => {
            headersLower[k.toLowerCase()] = v;
          });

          let statusCode = 200;
          const resHeaders: Record<string, string> = {};
          let resBody = '';
          const mockReq = { method: 'POST', headers: headersLower, body: rawReqBuf };
          const mockRes = {
            setHeader: (k: string, v: string) => { resHeaders[k] = v; },
            status: (c: number) => { statusCode = c; return mockRes; },
            json: (obj: any) => { resBody = JSON.stringify(obj); return mockRes; },
            send: (txt: string) => { resBody = txt; return mockRes; },
            end: () => mockRes,
          };

          globalThis.fetch = originalFetch;
          await elevenLabsSttHandler(mockReq, mockRes);
          return new Response(resBody, { status: statusCode, headers: resHeaders });
        }
        return originalFetch(input, init);
      }) as any;

      const transcript = await transcribeAudioWithProvider(wavBlob, 'elevenlabs', 'zh-CN', {
        elevenLabsApiKey: process.env.ELEVENLABS_TEST_KEY,
        sttProvider: 'elevenlabs',
      });

      console.log('[LIVE ELEVENLABS STT RESULT]', {
        wavBytes: wavBlob.size,
        spokenPrompt,
        transcript,
      });
      expect(transcript).toMatch(/糯米[机鸡]/);
      expect(transcript).toContain('语音转文字测试成功');
    },
    30000,
  );
});

describe('speechToText microphone start-up (API providers)', () => {
  const config = { sttProvider: 'elevenlabs' as const, elevenLabsApiKey: 'test-key' };

  const setup = () => {
    const order: string[] = [];
    const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
    const tracks: any[] = [];
    const processors: any[] = [];
    const contexts: any[] = [];
    class FakeAudioContext {
      state = 'suspended';
      sampleRate = 48000;
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => {});
      suspend = vi.fn(async () => {});
      close = vi.fn(async () => {});
      constructor() { order.push('context'); contexts.push(this); }
      createMediaStreamSource() { return node(); }
      createScriptProcessor() { const processor = node(); processors.push(processor); return processor; }
    }
    vi.stubGlobal('window', {
      AudioContext: FakeAudioContext,
      setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimeout: (id: any) => clearTimeout(id),
    });
    const getUserMedia = vi.fn(async () => {
      order.push('getUserMedia');
      const track = { readyState: 'live', muted: false, stop: vi.fn() };
      tracks.push(track);
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    });
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    // 送一帧到最近打开的那条管线
    const feed = () => processors.at(-1).onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(4096) } });
    const cb = { onListening: vi.fn(), onError: vi.fn(), onEnd: vi.fn(), ended: vi.fn((): 'cancelled' | 'finished' | undefined => undefined) };
    return { order, tracks, contexts, getUserMedia, feed, cb };
  };

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('unlocks audio before the permission prompt and only reports listening once real audio arrives', async () => {
    const env = setup();
    const started = startStt('zh-CN', env.cb, config);
    expect(env.order).toEqual(['context', 'getUserMedia']);
    expect(env.contexts[0].resume).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.cb.onListening).not.toHaveBeenCalled();

    env.tracks[0].muted = true; // iOS can hand out a muted track after an audio-session interruption
    env.feed();
    await vi.advanceTimersByTimeAsync(0);
    expect(env.cb.onListening).not.toHaveBeenCalled();

    env.tracks[0].muted = false;
    env.feed();
    await started;
    expect(env.cb.onListening).toHaveBeenCalledTimes(1);
    expect(env.cb.onError).not.toHaveBeenCalled();
  });

  it('restarts a stuck audio context within the same press, without reopening the microphone', async () => {
    const env = setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(1000);
    expect(env.contexts[0].suspend).toHaveBeenCalledTimes(1);
    const resumed = env.contexts[0].resume.mock.calls.length;
    await vi.advanceTimersByTimeAsync(200);
    expect(env.contexts[0].resume.mock.calls.length).toBe(resumed + 1);
    env.feed();
    await started;
    expect(env.cb.onListening).toHaveBeenCalledTimes(1);
    expect(env.cb.onError).not.toHaveBeenCalled();
    expect(env.getUserMedia).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
  });

  it('reopens the microphone when restarting the audio context is not enough', async () => {
    const env = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(3000);
    expect(env.tracks[0].stop).toHaveBeenCalled();
    expect(env.contexts[0].close).toHaveBeenCalled();
    expect(env.getUserMedia).toHaveBeenCalledTimes(2);
    env.feed();
    await started;
    expect(env.cb.onListening).toHaveBeenCalledTimes(1);
    expect(env.cb.onError).not.toHaveBeenCalled();
    expect(env.tracks[1].stop).not.toHaveBeenCalled();
  });

  it('asks for a relaunch and logs the audio state when every recovery step stays silent', async () => {
    const env = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(3000);
    env.tracks[1].muted = true;
    await vi.advanceTimersByTimeAsync(2500);
    await started;
    expect(env.cb.onListening).not.toHaveBeenCalled();
    expect(env.cb.onError).toHaveBeenCalledWith('麦克风未能收音，请完全关闭应用或浏览器后重新打开');
    expect(env.cb.onEnd).toHaveBeenCalledTimes(1);
    for (const track of env.tracks) expect(track.stop).toHaveBeenCalled();
    for (const context of env.contexts) expect(context.close).toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toBe(SHOWN_IN_PLACE);
    expect(String(error.mock.calls[0][2])).toMatch(/启动后：音频处理 suspended.*重开麦克风后：.*被静音/);
  });

  it('keeps the silent state in the log when reopening the microphone is refused', async () => {
    const env = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(0);
    const refused = Object.assign(new Error('refused'), { name: 'NotAllowedError' });
    env.getUserMedia.mockRejectedValueOnce(refused);
    await vi.advanceTimersByTimeAsync(3000);
    await started;
    expect(env.cb.onError).toHaveBeenCalledWith(expect.stringContaining('麦克风权限被拒绝'));
    expect(error.mock.calls[0][1]).toContain('启动后');
    expect(error.mock.calls[0][2]).toBe(refused);
  });

  it('does not reopen the microphone after the user has left', async () => {
    const env = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(500);
    env.cb.ended.mockReturnValue('cancelled');
    await vi.advanceTimersByTimeAsync(2500);
    await started;
    expect(env.getUserMedia).toHaveBeenCalledTimes(1);
    expect(env.tracks[0].stop).toHaveBeenCalled();
    expect(env.cb.onError).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('releases the microphone when sound arrives after the user has left', async () => {
    const env = setup();
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(0);
    env.cb.ended.mockReturnValue('cancelled');
    env.feed();
    await started;
    expect(env.cb.onListening).not.toHaveBeenCalled();
    expect(env.tracks[0].stop).toHaveBeenCalled();
  });

  it('tells the user nothing was recorded when they finish before the microphone is ready', async () => {
    for (const recovers of [false, true]) {
      const env = setup();
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const started = startStt('zh-CN', env.cb, config);
      await vi.advanceTimersByTimeAsync(1500);
      env.cb.ended.mockReturnValue('finished');
      if (recovers) env.feed();
      await vi.advanceTimersByTimeAsync(1500);
      await started;
      expect(env.getUserMedia).toHaveBeenCalledTimes(1);
      expect(env.tracks[0].stop).toHaveBeenCalled();
      expect(env.cb.onListening).not.toHaveBeenCalled();
      expect(env.cb.onError).toHaveBeenCalledWith('麦克风未能及时启动，请重试，并在录音开始后说话');
      expect(error).toHaveBeenCalledTimes(1);
      error.mockRestore();
    }
  });

  it('treats silence caused by leaving the page as leaving, not as a fault', async () => {
    const env = setup();
    vi.stubGlobal('document', { hidden: false });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const started = startStt('zh-CN', env.cb, config);
    await vi.advanceTimersByTimeAsync(3500);
    vi.stubGlobal('document', { hidden: true });
    await vi.advanceTimersByTimeAsync(2000);
    await started;
    expect(env.cb.onError).not.toHaveBeenCalled();
    expect(env.cb.onEnd).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });
});
