import type { APIConfig, CharacterProfile, CompanionSttConfig, CompanionVideoApiConfig, VisionApiConfig } from '../../types';
import { dialogueMaxTokens, resolveAppDialogueApi } from '../characterApi';
import { withReasoningEffort } from '../reasoningEffort';
import { safeFetchJson, extractContent } from '../safeApi';
import { MIN_FIXED_OUTPUT_TOKENS } from '../outputLimit';
import { blobDataUrl } from './capture';
import { isOfficialCompanionMiniMax, companionVideoEndpoint, videoRequestParameters } from './videoProviders';
import { companionTestImage, companionTestVideo } from './testMedia';
import referenceClipUrl from './reference-shapes.mp4?url';
import { CompanionVoice } from './voice';
import { startCompanionListening, type ListeningCallbacks, type ListeningDiagnostics } from './listening';
import { startDoubaoListening } from './doubaoListening';
import { speechEmotionNames } from './doubaoProtocol';
import { IS_PACKAGED_APP } from '../iosPackage';
import { HOST } from '../platformWording';

export interface CompanionTestResult { summary: string; detail?: string }
export type CompanionTestProgress = (message: string, diagnostics?: ListeningDiagnostics) => void;
export type CompanionTestRun = (signal: AbortSignal, progress: CompanionTestProgress) => Promise<CompanionTestResult>;
type Endpoint = Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model'>;

async function probe(api: Endpoint, body: object, signal: AbortSignal, char?: CharacterProfile, endpoint?: string, fixedOutputLimit = false) {
  const url = new URL(api.baseUrl.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('请填写有效的 HTTP(S) API 地址');
  if (!api.model.trim()) throw new Error('请填写模型 ID');
  const response = await safeFetchJson(endpoint ?? `${api.baseUrl.trim().replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST', signal, __sullyAutoRetries: 0, __sullyFixedOutputLimit: fixedOutputLimit, ...(endpoint ? { redirect: 'error' as const, credentials: 'omit' as const } : {}),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
    body: JSON.stringify({ model: api.model, ...body }),
  }, 0, 60_000, { appId: 'companion', appName: '同行', charId: char?.id, charName: char?.name, purpose: '测试连接' });
  signal.throwIfAborted();
  const text = extractContent(response).trim();
  if (!text) throw new Error('接口已响应，但没有返回正文；请检查模型、输出额度或思考参数');
  return text;
}

// Fixed diagnostic prompts intentionally do not load character context, memories or chat history.
export async function testCompanionDialogue(api: APIConfig, char: CharacterProfile | undefined, signal: AbortSignal) {
  const selected = resolveAppDialogueApi(api, char, api.companionDialogueApi);
  const detail = await probe(selected, withReasoningEffort({ model: selected.model, stream: selected.stream ?? true, max_tokens: dialogueMaxTokens(selected),
    messages: [{ role: 'user', content: '这是接口连通测试，请只回复一句简短的中文问候。' }] }, selected), signal, char);
  return { summary: '已收到对话模型回复', detail };
}

export async function testCompanionImage(api: APIConfig | VisionApiConfig, signal: AbortSignal, char?: CharacterProfile, dialogue = false) {
  const detail = await probe(api, { stream: dialogue ? (api as APIConfig).stream ?? true : false,
    max_tokens: dialogue ? dialogueMaxTokens(api as APIConfig) : MIN_FIXED_OUTPUT_TOKENS, messages: [{ role: 'user', content: [
    { type: 'text', text: '请简短描述图片中的形状和颜色。' },
    { type: 'image_url', image_url: { url: companionTestImage() } },
  ] }] }, signal, char, undefined, !dialogue);
  return { summary: '已收到图片描述，请核对是否为白底红色圆形', detail };
}

export async function testCompanionVideo(api: CompanionVideoApiConfig, signal: AbortSignal, progress: (text: string) => void, char?: CharacterProfile) {
  progress('正在生成 2 秒图形样片，不使用摄像头');
  const clip = await companionTestVideo(signal), url = await blobDataUrl(clip.blob, signal);
  progress('样片已生成，正在请求视频模型');
  return sendVideoTest(api, signal, url, clip.blob.size, char);
}

export async function testMiniMaxReferenceVideo(api: CompanionVideoApiConfig, signal: AbortSignal, progress: (text: string) => void) {
  if (!isOfficialCompanionMiniMax(api)) {
    throw new Error('MiniMax 共享 Key 仅用于所选地区的官方视频地址');
  }
  // The bundled H.264 clip has four seconds per scene and regular keyframes.
  signal.throwIfAborted();
  const response = await fetch(referenceClipUrl, { signal });
  if (!response.ok) throw new Error('无法读取标准样片，请刷新测试站后重试');
  const clip = await response.blob();
  const url = await blobDataUrl(clip.slice(0, clip.size, 'video/mp4'), signal);
  progress('正在向 MiniMax 发送 8 秒标准样片');
  return sendVideoTest(api, signal, url, clip.size);
}

async function sendVideoTest(api: CompanionVideoApiConfig, signal: AbortSignal, url: string, bytes: number, char?: CharacterProfile) {
  signal.throwIfAborted();
  const endpoint = companionVideoEndpoint(api);
  const checkMiniMax = isOfficialCompanionMiniMax(api);
  const started = performance.now();
  const receipt = () => {
    if (!checkMiniMax) return '';
    const observed = performance.getEntriesByName?.(endpoint, 'resource').some(entry => entry.startTime >= started);
    return `样片 ${bytes} 字节 · ${observed ? `${HOST}网络记录` : `请求目标（${HOST}未提供网络记录）`} api.minimax.cn · 禁止重定向`;
  };
  let detail: string;
  try { detail = await probe(api, { stream: false, ...videoRequestParameters(api), messages: [{ role: 'user', content: [
    { type: 'video_url', video_url: { url, ...(['doubao', 'minimax'].includes(api.provider ?? '') ? { fps: 1 } : {}) } },
    { type: 'text', text: '请按先后顺序，简短描述这段视频中形状和颜色的变化。' },
  ] }] }, signal, char, endpoint, true); }
  catch (error) {
    signal.throwIfAborted();
    if (!checkMiniMax) throw error;
    throw new Error(`${error instanceof Error ? error.message : '视频请求失败'} · ${receipt()}`);
  }
  return { summary: '已收到视频描述，请核对是否为红色圆形 → 蓝色方形', detail: [detail, receipt()].filter(Boolean).join('\n\n') };
}

export async function testCompanionVoice(api: APIConfig, char: CharacterProfile, signal: AbortSignal, progress: (text: string) => void) {
  signal.throwIfAborted();
  const voice = new CompanionVoice(); voice.prime(api);
  const close = () => voice.close(); signal.addEventListener('abort', close, { once: true });
  let audible = false;
  progress('正在合成测试短句，请留意声音');
  try {
    await voice.play('这是同行的语音测试，我能陪你一起逛街。', char, api, signal, () => {}, () => {
      audible = true; progress('正在播放当前角色的音色');
    }, { skipCache: true });
    signal.throwIfAborted();
    if (!audible) throw new Error(`接口已结束，但未检测到音频播放，请检查音色、额度和${IS_PACKAGED_APP ? '设备音量' : '浏览器音频权限'}`);
    return { summary: '已合成并完成播放', detail: '若仍听不到声音，请检查设备音量和输出设备。' };
  } finally { signal.removeEventListener('abort', close); close(); }
}

export function testCompanionStt(config: CompanionSttConfig, signal: AbortSignal, progress: CompanionTestProgress): Promise<CompanionTestResult> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let stop: (() => void) | undefined, settled = false, latest = '请允许麦克风，说一句话后稍作停顿；最长 30 秒';
    let diagnostics: ListeningDiagnostics | undefined;
    const publish = (message = latest) => { latest = message; if (!settled) progress(message, diagnostics); };
    const finish = (error?: unknown, text?: string) => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal.removeEventListener('abort', cancel); stop?.();
      if (error) reject(error); else resolve({ summary: '已收到最终识别文字', detail: text });
    };
    const cancel = () => finish(signal.reason ?? new DOMException('已取消', 'AbortError'));
    const timer = setTimeout(() => finish(new Error('30 秒内未得到确认文字；请检查麦克风输入、权限或识别服务后重试')), 30_000);
    signal.addEventListener('abort', cancel, { once: true });
    publish();
    const callbacks: ListeningCallbacks = {
      speech: () => {}, partial: text => { if (text) publish(`临时识别：${text}`); },
      final: (text, tones) => {
        if (!text.trim()) return;
        const tone = tones?.map(item => speechEmotionNames[item.emotion]).join(' → ') || '本句未返回标签';
        finish(undefined, config.provider === 'doubao' ? `${text.trim()}\n豆包估计的语气：${tone}` : text.trim());
      },
      error: message => finish(new Error(message)),
      state: text => publish(`${text}；请说一句话后稍作停顿`),
      diagnostics: data => { diagnostics = data; publish(); },
    };
    try { stop = config.provider === 'doubao' ? startDoubaoListening(config, callbacks, { detectEmotion: true }) : startCompanionListening(callbacks); if (settled) stop(); }
    catch (error) { finish(error); }
  });
}

/** Provider errors can echo credentials. Redact before rendering, copying or keeping results in UI state. */
export function redactCompanionTestText(text: string, config: unknown) {
  const secrets: string[] = [];
  const scan = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string' && /key|token|secret|password/i.test(key) && item.trim()) secrets.push(item, encodeURIComponent(item));
      else if (item && typeof item === 'object') scan(item);
    }
  };
  scan(config);
  for (const secret of secrets.sort((a, b) => b.length - a.length)) text = text.split(secret).join('[已隐藏凭据]');
  return text.replace(/https?:\/\/[^\s<>"']+/g, '[接口地址]').slice(0, 1600);
}
