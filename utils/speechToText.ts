import { fishSpeech, scribeSpeech } from './speechCues';
import { AsrTranscript, type AsrResult, shiftedTones, type SpeechTone } from './companion/doubaoProtocol';
import { startDoubaoListening } from './companion/doubaoListening';
/**
 * Unified speech-to-text (STT), used by the Call app, private chat voice input and the Companion app.
 *
 * Supports four user-selectable STT routes:
 *   - 'doubao'     → Doubao streaming ASR 2.0 over WebSocket (`companion/doubaoListening.ts`)
 *   - 'minimax'    → MiniMax official ASR (`POST /v1/speech_to_text`, model `asr-1.0`)
 *   - 'fishaudio'  → Fish Audio official ASR (`POST /v1/asr`, model `transcribe-1-pro`)
 *   - 'elevenlabs' → ElevenLabs official Scribe (`POST /v1/speech-to-text`, model `scribe_v2`)
 *
 * Strict policy:
 *   - Paid STT providers are only selectable/usable when the corresponding official platform
 *     API Key is configured.
 *   - Never fall back to unrelated third-party dialogue LLM endpoints or non-MiniMax keys.
 */
import { Capacitor } from '@capacitor/core';
import type { APIConfig, SttProvider } from '../types';
import { normalizeApiKey } from './minimaxApiKey';
import { getMinimaxRegion, normalizeMinimaxRegion } from './minimaxEndpoint';
import { getProxyWorkerUrl } from './proxyWorker';
import { IS_PACKAGED_APP } from './iosPackage';
import { allowInSettings } from './platformWording';
import { isStaticWebDeployment } from './staticWebDeployment';
import { formatUnknownError } from './errorSelfCheck';
import { summarizeHtmlErrorBody } from './networkFailureDiagnosis';
import { logShownInPlace } from './requestFailure';

export interface SttCallbacks {
  /** Keep the same microphone take for playback when composing a chat voice message. */
  onRecording?: (wav: Blob) => void;
  onListening?: () => void;
  onPartial?: (text: string) => void;
  /** Fired once with the final transcript when recognition settles. */
  onFinal?: (text: string, tones?: SpeechTone[]) => void;
  /** Fired when an API provider starts/finishes uploading & transcribing recorded audio. */
  onTranscribing?: (transcribing: boolean) => void;
  /** Fired on any recognition error (already turned into a friendly message). */
  onError?: (message: string) => void;
  /** Fired when the session ends for any reason (success, error, or stop). */
  onEnd?: () => void;
  /**
   * 会话对象要等收到声音才交出，在那之前用它得知用户已经结束。
   * cancelled 是不要了：静默释放。finished 是以为说完了：不再重开麦克风，但要告诉用户没有录到。
   */
  ended?: () => 'cancelled' | 'finished' | undefined;
}

export interface SttSession {
  /** Stop listening (and trigger transcription for API providers). Safe to call multiple times. */
  stop: () => void;
  cancel?: () => void;
}

export interface SttProviderOption {
  id: SttProvider;
  label: string;
  shortLabel: string;
  desc: string;
  keyHint: string;
}

export const STT_PROVIDER_OPTIONS: SttProviderOption[] = [
  { id: 'doubao', label: '豆包流式语音识别 2.0', shortLabel: '豆包', desc: '实时转写，支持分句语气参考', keyHint: '请先填写豆包语音 Key' },
  {
    id: 'minimax',
    label: 'MiniMax ASR',
    shortLabel: 'MiniMax',
    desc: '海螺官方 asr-1.0 · 支持中/粤/英/日等多语种与中英混说',
    keyHint: '需先填写 MiniMax API Key',
  },
  {
    id: 'fishaudio',
    label: '鱼声 Fish ASR',
    shortLabel: '鱼声 Fish',
    desc: '官方 transcribe-1-pro · 多语种转写，可带语气和声音标签',
    keyHint: '需先填写鱼声 Fish Audio Key',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs Scribe',
    shortLabel: 'ElevenLabs',
    desc: '官方 Scribe v2 · 多语种转写，可标注笑声等声音事件',
    keyHint: '需先填写 ElevenLabs API Key',
  },
];

const isNative = (): boolean => {
  try { return Capacitor.isNativePlatform(); } catch { return false; }
};

const useStaticWorker = (): boolean => {
  if (typeof window === 'undefined') return false;
  return isStaticWebDeployment(window.location.protocol, window.location.hostname);
};

/**
 * Check whether a baseUrl explicitly points to an official MiniMax API domain.
 * Prevents accidentally treating a third-party OpenAI/DeepSeek dialogue key as a MiniMax key.
 */
export const isOfficialMiniMaxBaseUrl = (baseUrl?: string | null): boolean => {
  const raw = (baseUrl || '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
    return /(^|\.)(minimaxi\.com|minimax\.io|minimax\.cn|minimax\.chat)$/i.test(parsed.hostname);
  } catch {
    return /(minimaxi\.com|minimax\.io|minimax\.cn|minimax\.chat)/i.test(raw);
  }
};

/**
 * Strictly resolve MiniMax API Key for STT:
 * Only accepts dedicated `minimaxApiKey`, or main `apiKey` when `baseUrl` is an official MiniMax domain.
 */
export const resolveMiniMaxSttApiKey = (apiConfig?: Partial<APIConfig> | null): string => {
  if (!apiConfig) return '';
  const dedicated = normalizeApiKey(apiConfig.minimaxApiKey || '');
  if (dedicated) return dedicated;
  if (isOfficialMiniMaxBaseUrl(apiConfig.baseUrl)) {
    return normalizeApiKey(apiConfig.apiKey || '');
  }
  return '';
};

export const resolveFishAudioSttApiKey = (apiConfig?: Partial<APIConfig> | null): string =>
  normalizeApiKey(apiConfig?.fishAudioApiKey || '');

export const resolveElevenLabsSttApiKey = (apiConfig?: Partial<APIConfig> | null): string =>
  normalizeApiKey(apiConfig?.elevenLabsApiKey || '');

export const isSttProviderConfigured = (
  provider: SttProvider,
  apiConfig?: Partial<APIConfig> | null,
): boolean => {
  if (provider === 'doubao') return !!apiConfig?.companionStt?.apiKey?.trim();
  if (provider === 'minimax') return Boolean(resolveMiniMaxSttApiKey(apiConfig));
  if (provider === 'fishaudio') return Boolean(resolveFishAudioSttApiKey(apiConfig));
  if (provider === 'elevenlabs') return Boolean(resolveElevenLabsSttApiKey(apiConfig));
  return false;
};

export const getConfiguredApiSttProviders = (
  apiConfig?: Partial<APIConfig> | null,
): Array<'minimax' | 'fishaudio' | 'elevenlabs'> => {
  const providers: Array<'minimax' | 'fishaudio' | 'elevenlabs'> = ['elevenlabs', 'fishaudio', 'minimax'];
  return providers.filter((p) => isSttProviderConfigured(p, apiConfig));
};

/** A saved system-recognition choice requires a new opt-in before using a paid API. */
export const resolveSttProvider = (apiConfig?: Partial<APIConfig> | null): SttProvider | null => {
  const explicit = apiConfig?.sttProvider;
  if (explicit === 'browser') return null;
  if (explicit === 'doubao') return isSttProviderConfigured('doubao', apiConfig) ? 'doubao' : null;
  if (explicit && isSttProviderConfigured(explicit, apiConfig)) {
    return explicit;
  }

  const tts = apiConfig?.ttsProvider;
  if (tts === 'elevenlabs' || tts === 'fishaudio' || tts === 'minimax') {
    if (isSttProviderConfigured(tts, apiConfig)) {
      return tts;
    }
  }

  return getConfiguredApiSttProviders(apiConfig)[0] ?? null;
};

export const getSttProviderLabel = (provider: SttProvider | null): string =>
  STT_PROVIDER_OPTIONS.find((option) => option.id === provider)?.shortLabel ?? '未选择语音识别平台';

/** Whether microphone audio capture (`getUserMedia`) is available for API STT. */
export const isAudioRecordingSupported = (): boolean =>
  typeof navigator !== 'undefined' &&
  !!navigator.mediaDevices &&
  typeof navigator.mediaDevices.getUserMedia === 'function';

const microphoneError = (raw: string): string => {
  if (/not.?allowed|permission|denied/i.test(raw)) return IS_PACKAGED_APP ? `麦克风权限被拒绝，${allowInSettings('使用麦克风')}` : '麦克风权限被拒绝，请在浏览器或系统设置中允许';
  if (/not.?found|audio-capture/i.test(raw)) return '未找到可用的麦克风';
  return `无法启动麦克风（${raw}）`;
};

/**
 * Downsample mono Float32 PCM samples to targetSampleRate (default 16kHz)
 * and encode as a 16-bit PCM WAV Blob (`audio/wav`).
 */
export const encodeWavFromFloat32 = (
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = 16000,
): Blob => {
  const srcRate = Math.max(1, Math.floor(sourceSampleRate || targetSampleRate));
  const dstRate = Math.max(1, Math.floor(targetSampleRate));

  let resampled: Float32Array;
  if (srcRate === dstRate || samples.length === 0) {
    resampled = samples;
  } else {
    const ratio = srcRate / dstRate;
    const newLength = Math.max(1, Math.round(samples.length / ratio));
    resampled = new Float32Array(newLength);
    for (let i = 0; i < newLength; i += 1) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j += 1) {
        sum += samples[j];
      }
      resampled[i] = sum / (end - start);
    }
  }

  const buffer = new ArrayBuffer(resampled.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < resampled.length; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return pcmWave([buffer], dstRate);
};

function pcmWave(chunks: ArrayBuffer[], dstRate: number): Blob {
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format = 1
  view.setUint16(22, 1, true);  // Mono = 1 channel
  view.setUint32(24, dstRate, true);
  view.setUint32(28, dstRate * 2, true); // byte rate (sampleRate * blockAlign)
  view.setUint16(32, 2, true);  // block align (1 channel * 2 bytes)
  view.setUint16(34, 16, true); // bits per sample = 16
  writeString(36, 'data');
  view.setUint32(40, size, true);
  return new Blob([header, ...chunks], { type: 'audio/wav' });
}

const shouldRetryWithWorker = (res: Response): boolean => {
  if (res.status === 404 || res.status === 405) return true;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  return contentType.includes('text/html') || contentType.includes('application/xhtml+xml');
};

const postSttMultipart = async (
  localProxyPath: string,
  workerPath: string,
  buildFormData: () => FormData,
  headers: Record<string, string>,
): Promise<Response> => {
  const workerUrl = `${getProxyWorkerUrl()}${workerPath}`;
  if (isNative() || useStaticWorker()) {
    return fetch(workerUrl, {
      method: 'POST',
      headers,
      body: buildFormData(),
    });
  }

  try {
    const res = await fetch(localProxyPath, {
      method: 'POST',
      headers,
      body: buildFormData(),
    });
    if (shouldRetryWithWorker(res)) {
      return fetch(workerUrl, {
        method: 'POST',
        headers,
        body: buildFormData(),
      });
    }
    return res;
  } catch {
    return fetch(workerUrl, {
      method: 'POST',
      headers,
      body: buildFormData(),
    });
  }
};

const extractApiErrorDetail = (rawText: string): string => {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return '';
  if (/^\s*<(?:!doctype|html|head|body)\b/i.test(trimmed)) {
    return summarizeHtmlErrorBody(trimmed).headline.slice(0, 180);
  }
  try {
    const parsed = JSON.parse(trimmed);
    const extracted = formatUnknownError(parsed, '');
    if (extracted) return extracted.slice(0, 180);
  } catch {
    // plain text
  }
  return trimmed.slice(0, 180);
};

const formatSttHttpError = (providerLabel: string, status: number, rawText: string): string => {
  const detail = extractApiErrorDetail(rawText);
  const lower = `${rawText || ''}\n${detail}`.toLowerCase();
  if (status === 402 || lower.includes('insufficient_balance') || lower.includes('quota') || lower.includes('credits') || lower.includes('payment')) {
    return `${providerLabel} 账户余额或配额不足`;
  }
  if (lower.includes('unusual_activity') || lower.includes('free tier')) {
    return `${providerLabel} 触发风控或免费额度限制${detail ? `（${detail}）` : ''}`;
  }
  if (status === 401 || lower.includes('invalid api key') || lower.includes('invalid_api_key') || lower.includes('unauthorized') || lower.includes('authorized_error')) {
    return `${providerLabel} API Key 无效或未开通语音识别权限，请前往「设置 → 语音与写歌」检查`;
  }
  if (status === 403) {
    return `${providerLabel} 拒绝访问，请检查 Key 权限${detail ? `（${detail}）` : ''}`;
  }
  if (status === 429 || lower.includes('rate_limit') || lower.includes('too many requests')) {
    return `${providerLabel} 请求过于频繁，请稍后再试`;
  }
  return `${providerLabel} 语音转写失败 (HTTP ${status})${detail ? `：${detail}` : ''}`;
};

/**
 * Strip Fish Audio `transcribe-1-pro` speaker turn prefixes such as `<|speaker:0|>`.
 */
export const cleanFishAsrText = (raw: string): string =>
  (raw || '').replace(/<\|speaker:\d+\|>/gi, '').replace(/\s+/g, ' ').trim();

/**
 * Send a recorded WAV blob to the specified paid STT provider and return the transcript.
 */
export async function transcribeAudioWithProvider(
  wavBlob: Blob,
  provider: 'minimax' | 'fishaudio' | 'elevenlabs',
  lang: string,
  apiConfig?: Partial<APIConfig> | null,
  receiveTones?: (tones: SpeechTone[]) => void,
): Promise<string> {
  const normalizedLang = (lang || '').trim().toLowerCase();

  if (provider === 'minimax') {
    const apiKey = resolveMiniMaxSttApiKey(apiConfig);
    if (!apiKey) {
      throw new Error('未配置官方 MiniMax API Key，请在「设置 → 语音与写歌」填写，或切换至 ElevenLabs / 鱼声 Fish');
    }
    const region = normalizeMinimaxRegion(apiConfig?.minimaxRegion || getMinimaxRegion());
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'X-MiniMax-Region': region,
    };
    if (normalizedLang === 'yue') {
      headers['language'] = 'yue';
    }

    const res = await postSttMultipart(
      '/api/minimax/stt',
      `/minimax/stt?region=${encodeURIComponent(region)}`,
      () => {
        const form = new FormData();
        form.append('model', 'asr-1.0');
        form.append('response_format', 'json');
        form.append('file', wavBlob, 'speech.wav');
        return form;
      },
      headers,
    );

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(formatSttHttpError('MiniMax ASR', res.status, rawText));
    }

    let data: any;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error('MiniMax ASR 返回格式异常');
    }
    if (data?.type === 'error' || data?.error) {
      throw new Error(formatSttHttpError('MiniMax ASR', Number(data?.error?.http_code) || 400, rawText));
    }
    if (data?.base_resp?.status_code && data.base_resp.status_code !== 0) {
      throw new Error(formatSttHttpError('MiniMax ASR', 400, rawText));
    }
    return String(data?.text || '').trim();
  }

  if (provider === 'fishaudio') {
    const apiKey = resolveFishAudioSttApiKey(apiConfig);
    if (!apiKey) {
      throw new Error('未配置鱼声 Fish Audio API Key，请在「设置 → 语音与写歌」填写');
    }
    const model = 'transcribe-1-pro';
    const res = await postSttMultipart(
      '/api/fishaudio/stt',
      `/fishaudio/stt?model=${encodeURIComponent(model)}`,
      () => {
        const form = new FormData();
        form.append('audio', wavBlob, 'speech.wav');
        form.append('ignore_timestamps', 'true');
        form.append('tag_audio_events', receiveTones ? 'true' : 'false');
        if (normalizedLang === 'yue') {
          form.append('language', 'yue');
        }
        return form;
      },
      {
        Authorization: `Bearer ${apiKey}`,
        model,
      },
    );

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(formatSttHttpError('鱼声 Fish ASR', res.status, rawText));
    }

    let data: any;
    try {
      data = JSON.parse(rawText);
    } catch {
      throw new Error('鱼声 Fish ASR 返回格式异常');
    }
    const text = cleanFishAsrText(String(data?.text || ''));
    if (!receiveTones) return text;
    const parsed = fishSpeech(text);
    receiveTones(parsed.tones);
    return parsed.text;
  }

  // provider === 'elevenlabs'
  const apiKey = resolveElevenLabsSttApiKey(apiConfig);
  if (!apiKey) {
    throw new Error('未配置 ElevenLabs API Key，请在「设置 → 语音与写歌」填写');
  }

  const res = await postSttMultipart(
    '/api/elevenlabs/stt',
    '/elevenlabs/stt',
    () => {
      const form = new FormData();
      form.append('model_id', 'scribe_v2');
      form.append('tag_audio_events', receiveTones ? 'true' : 'false');
      if (normalizedLang === 'yue') {
        form.append('language_code', 'yue');
      }
      form.append('file', wavBlob, 'speech.wav');
      return form;
    },
    {
      'xi-api-key': apiKey,
    },
  );

  const rawText = await res.text();
  if (!res.ok) {
    throw new Error(formatSttHttpError('ElevenLabs Scribe', res.status, rawText));
  }

  let data: any;
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('ElevenLabs Scribe 返回格式异常');
  }
  const text = String(data?.text || '').trim();
  if (!receiveTones) return text;
  const parsed = scribeSpeech(text, data?.words);
  receiveTones(parsed.tones);
  return parsed.text;
}

const MAX_RECORDING_MS = 60_000;
const MIN_RECORDING_SAMPLES_AT_16K = 3200; // ~0.2s
// 三段等待：正常启动；暂停再恢复音频处理之后；重开麦克风之后。蓝牙耳机开麦要一两秒，前两段合计不宜少于 3 秒。
const MIC_READY_MS = 1000;
const MIC_RESUMED_MS = 2000;
const MIC_REOPENED_MS = 2500;
// suspend 之后立刻 resume，iOS 可能不重启音频设备
const RESUME_DELAY_MS = 200;

const getAudioContextClass = (): typeof AudioContext | undefined =>
  (window as any).AudioContext || (window as any).webkitAudioContext;

/** 打开麦克风并接好录音管线。返回时不保证有声音，由 waitForSound 确认。 */
const openMicPipeline = async (AudioCtx: typeof AudioContext) => {
  // 必须趁还在点按的手势里建好并 resume：iOS（尤其 Edge 等第三方浏览器）等麦克风授权弹窗过后
  // 再建，AudioContext 常停在 suspended，整段录音一帧都收不到，松手只得到「录音时间太短」。
  const audioCtx = new AudioCtx();
  // resume / suspend / close 的失败都不单独处理：有没有声音由 waitForSound 判断，状态写进 describe
  audioCtx.resume().catch(() => {});

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (error) {
    audioCtx.close().catch(() => {});
    throw error;
  }
  // 授权弹窗、开麦切换音频会话都可能把它打断。不 await：处于打断状态时 resume 可能一直不返回。
  if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});

  let source: MediaStreamAudioSourceNode;
  let processor: ScriptProcessorNode;
  try {
    source = audioCtx.createMediaStreamSource(stream);
    processor = audioCtx.createScriptProcessor(4096, 1, 1);
  } catch (error) {
    stream.getTracks().forEach((t) => t.stop());
    audioCtx.close().catch(() => {});
    throw error;
  }
  const track = stream.getAudioTracks()[0];
  const chunks: Float32Array[] = [];
  let samples = 0;
  let released = false;
  let markFlowing: (() => void) | undefined;

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (released) return;
    const copy = new Float32Array(event.inputBuffer.getChannelData(0));
    chunks.push(copy);
    samples += copy.length;
    // iOS 音频会话被打断后可能交出静音或已结束的轨道，帧照样会来，但全是空的。
    if (track?.readyState === 'live' && !track.muted) markFlowing?.();
  };
  source.connect(processor);
  processor.connect(audioCtx.destination);

  return {
    chunks,
    sampleRate: audioCtx.sampleRate || 48000,
    samples: () => samples,
    waitForSound: (ms: number) => new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => { markFlowing = undefined; resolve(false); }, ms);
      markFlowing = () => { window.clearTimeout(timer); markFlowing = undefined; resolve(true); };
    }),
    restartAudio: () => {
      audioCtx.suspend().catch(() => {});
      window.setTimeout(() => { if (!released) audioCtx.resume().catch(() => {}); }, RESUME_DELAY_MS);
    },
    /** 时钟停在 0 而状态是 running，就是音频处理卡死；静音则是系统没把麦克风交出来。 */
    describe: () => `音频处理 ${audioCtx.state}（时钟 ${(audioCtx.currentTime ?? 0).toFixed(1)}s），麦克风 ${track?.readyState ?? '无'}${track?.muted ? '、被静音' : ''}，已收 ${samples} 个采样`,
    release: () => {
      if (released) return;
      released = true;
      try {
        processor.disconnect();
        source.disconnect();
      } catch { /* 已经断开 */ }
      stream.getTracks().forEach((t) => t.stop());
      audioCtx.close().catch(() => {});
    },
  };
};

const startApiStt = async (
  provider: 'minimax' | 'fishaudio' | 'elevenlabs',
  lang: string,
  apiConfig: Partial<APIConfig> | null | undefined,
  cb: SttCallbacks,
): Promise<SttSession> => {
  const endWithoutSession = (message?: string): SttSession => {
    if (message) cb.onError?.(message);
    cb.onEnd?.();
    return { stop: () => {} };
  };
  if (!isAudioRecordingSupported()) {
    return endWithoutSession(IS_PACKAGED_APP ? '当前设备无法使用麦克风录音' : '当前环境不支持麦克风录音，请检查浏览器权限或改用 HTTPS 访问');
  }
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return endWithoutSession('当前环境不支持录音');

  // 收到第一帧真实声音才告诉界面「在录了」，免得用户对着一条没在收音的管线说完一整段。
  // iOS 网页切后台再回来，音频处理可能卡死（WebKit 263627、281566），再按多少次都一样，所以在这一次按住里自己恢复：
  // 先暂停再恢复，仍无声就连麦克风一起重开。重开可能再次弹出授权，因此放在后面。
  let mic: Awaited<ReturnType<typeof openMicPipeline>>;
  const attempts: string[] = [];
  // 切到后台时系统会静音麦克风，收不到声音不算故障
  const hasLeft = () => cb.ended?.() === 'cancelled' || (typeof document !== 'undefined' && document.hidden);
  const missedSpeech = () => {
    mic.release();
    logShownInPlace('[STT] 用户结束时麦克风仍未开好', new Error(attempts.join('；')));
    return endWithoutSession('麦克风未能及时启动，请重试，并在录音开始后说话');
  };
  try {
    mic = await openMicPipeline(AudioCtx);
    let flowing = await mic.waitForSound(MIC_READY_MS);
    if (!flowing) {
      attempts.push(`启动后：${mic.describe()}`);
      mic.restartAudio();
      flowing = await mic.waitForSound(MIC_RESUMED_MS);
    }
    if (!flowing) {
      attempts.push(`恢复音频处理后：${mic.describe()}`);
      mic.release();
      // 用户已经结束或离开，不该再请求授权
      if (hasLeft()) return endWithoutSession();
      if (cb.ended?.()) return missedSpeech();
      mic = await openMicPipeline(AudioCtx);
      flowing = await mic.waitForSound(MIC_REOPENED_MS);
    }
    if (!flowing) {
      attempts.push(`重开麦克风后：${mic.describe()}`);
      mic.release();
      if (hasLeft()) return endWithoutSession();
      logShownInPlace('[STT] 麦克风未能收音，自动恢复无效', new Error(attempts.join('；')));
      return endWithoutSession(`麦克风未能收音，请完全关闭${IS_PACKAGED_APP ? ' App ' : '应用或浏览器'}后重新打开`);
    }
  } catch (e: any) {
    if (hasLeft()) {
      console.warn('[STT] 用户离开后麦克风启动失败', e);
      return endWithoutSession();
    }
    if (attempts.length) logShownInPlace(`[STT] 重开麦克风失败（${attempts.join('；')}）`, e);
    else console.warn('[STT] 麦克风启动失败', e);
    return endWithoutSession(microphoneError(e?.name || e?.message || 'unknown'));
  }
  if (cb.ended?.() === 'cancelled') {
    mic.release();
    return endWithoutSession();
  }
  // 恢复期间就结束了：说的话都没录到，别交给转写再报「录音时间过短」
  if (attempts.length && cb.ended?.()) return missedSpeech();
  if (attempts.length) console.warn(`[STT] 麦克风自动恢复成功（${attempts.join('；')}）`);
  cb.onListening?.();

  let stopped = false;
  const stopRecordingAndTranscribe = async (discard = false) => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(autoStopTimer);
    const { sampleRate, chunks } = mic;
    const totalSamples = mic.samples();
    mic.release();

    if (discard) return;
    const merged = new Float32Array(totalSamples);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    const estimated16kSamples = Math.round((totalSamples / sampleRate) * 16000);
    if (estimated16kSamples < MIN_RECORDING_SAMPLES_AT_16K) {
      cb.onError?.('录音时间过短，请重新录音');
      cb.onEnd?.();
      return;
    }

    cb.onTranscribing?.(true);
    try {
      const wavBlob = encodeWavFromFloat32(merged, sampleRate, 16000);
      let tones: SpeechTone[] | undefined;
      const transcript = await transcribeAudioWithProvider(wavBlob, provider, lang, apiConfig, cues => { tones = cues; });
      if (transcript) {
        cb.onRecording?.(wavBlob);
        cb.onFinal?.(transcript, tones?.length ? tones : undefined);
      } else {
        cb.onError?.('未能识别语音，请靠近麦克风后重试');
      }
    } catch (err: any) {
      cb.onError?.(err?.message || '语音转写失败');
    } finally {
      cb.onTranscribing?.(false);
      cb.onEnd?.();
    }
  };

  const autoStopTimer = window.setTimeout(() => {
    void stopRecordingAndTranscribe();
  }, MAX_RECORDING_MS);

  return {
    cancel: () => { void stopRecordingAndTranscribe(true); },
    stop: () => {
      void stopRecordingAndTranscribe();
    },
  };
};

export const startStt = async (
  lang: string,
  cb: SttCallbacks,
  apiConfig?: Partial<APIConfig> | null,
): Promise<SttSession> => {
  const language = lang || 'zh-CN';
  const provider = resolveSttProvider(apiConfig);
  if (provider === 'doubao') {
    if (!apiConfig?.companionStt?.apiKey.trim()) throw new Error('请先在「设置 → 语音与写歌」填写豆包语音 Key');
    // The call microphone is push-to-talk. Keep confirmed segments plus the current
    // partial in one editable draft until the user stops, including between pauses.
    let confirmed = '';
    const tones: SpeechTone[] = [];
    let partial = '';
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const chunks: ArrayBuffer[] = [];
    const complete = (snapshot?: string, packet?: AsrResult) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      const text = (snapshot || confirmed + partial).trim();
      cb.onTranscribing?.(false);
      if (text && (!cb.onRecording || chunks.length)) {
        if (cb.onRecording) cb.onRecording(pcmWave(chunks, 16000));
        // A service can add labels to already committed sentences on release.
        // Accept only exact text matches. Never reuse offsets after corrections.
        const cues = text.startsWith(confirmed) ? tones.slice() : [];
        const last = packet && new AsrTranscript().consume(packet);
        if (last?.tones?.length && text === last.finals.join('')) {
          for (const cue of last.tones) {
            const i = cues.findIndex(t => t.start === cue.start && t.end === cue.end);
            if (i >= 0) cues[i] = cue;
            else cues.push(cue);
          }
          cues.sort((a,b) => a.start - b.start);
        }
        cb.onFinal?.(text, cues.length ? cues : undefined);
      } else if (cb.onRecording) cb.onError?.('未能识别语音，请重试');
      cb.onEnd?.();
    };
    const publish = () => cb.onPartial?.(confirmed + partial);
    const release = startDoubaoListening(apiConfig.companionStt, {
      speech() {},
      state(label) { if (label === '豆包正在听') cb.onListening?.(); },
      partial(text) { if (!ended) { partial = text; publish(); } },
      final(text, cues) {
        if (ended) return;
        tones.push(...shiftedTones(cues, confirmed.length));
        confirmed += text;
        partial = '';
        publish();
      },
      error(message) {
        if (ended) return;
        ended = true; clearTimeout(timer); cb.onTranscribing?.(false); cb.onError?.(message); cb.onEnd?.();
      },
    }, { detectEmotion: true, onFinished: complete, onPcm: cb.onRecording ? bytes => chunks.push(bytes) : undefined });
    const stop = () => {
      if (ended) return;
      cb.onTranscribing?.(true);
      release.finish();
    };
    if (cb.onRecording) timer = setTimeout(stop, MAX_RECORDING_MS);
    return { stop, cancel() { ended = true; clearTimeout(timer); release(); } };
  }
  if (!provider) throw new Error('请先在「语音与写歌」填写平台 Key，并选择通话语音转文字平台');
  return startApiStt(provider, language, apiConfig, cb);
};
