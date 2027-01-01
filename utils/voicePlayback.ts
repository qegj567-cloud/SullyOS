/**
 * 聊天语音条：什么时候合成、合成完要不要立刻响。
 *
 * 一句话版本：角色开了「收到后自动播放」，AI 的语音消息才会自己合成并响；
 * 没开就只留一条空语音条，用户点了才合成，合成完直接播。
 */

/**
 * AI 消息到达后要不要顺手把语音合成出来。
 *
 * 只认「收到后自动播放」这一个开关：没开的话合出来也不会响，等于替用户白花一次 TTS 调用
 * （还占着额度和时间）。空语音条照常显示，想听点一下就合成——那条路走的是下面的手动分支，
 * 合完立刻播，体验上只多等一次合成。
 */
export function shouldAutoGenerateVoice(opts: {
  /** 角色的「收到后自动播放」开关，未设置视作关 */
  autoPlayEnabled?: boolean;
}): boolean {
  return !!opts.autoPlayEnabled;
}

/**
 * 语音合成完要不要立刻响。两条规则各有来由，别合并简化：
 *  - AI 自动发来的语音，跟着「收到后自动播放」走（也只有开了这个开关才会自动合成）。
 *  - 用户主动要的语音（长按「转换语音」、点还没合成的空语音条），无论开关怎么设都播——
 *    他点这一下的意思就是「我现在要听」，还要再点一次播放属于白跑一趟。
 */
export function shouldAutoPlayGeneratedVoice(opts: {
  /** 这次合成是 AI 消息到达后自动触发的（false = 用户主动点的） */
  autoTriggered: boolean;
  /** 角色的「收到后自动播放」开关，未设置视作关 */
  autoPlayEnabled?: boolean;
}): boolean {
  if (!opts.autoTriggered) return true;
  return !!opts.autoPlayEnabled;
}

// 解锁播放用的静音：16 位单声道 8kHz、0.1 秒（800 个采样，后面一串 A 全是零）。
// iOS 解不开 8 位、只有 4 个采样的 WAV，play() 会一直悬着不返回，元素永远停在「正在解锁」。
export const SILENT_AUDIO = `data:audio/wav;base64,UklGRmQGAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YUAGAAAA${'A'.repeat(2132)}`;
interface AudioOperation {
  priming: boolean;
  source?: string;
  /** 被 suspendVoiceAudio 暂停着：元素停了，但这次播放还没结束。 */
  suspended?: boolean;
  /** 最近一次 play() 的编号。暂停会打断还没成功的那次，它迟到的失败不算数。 */
  attempt: number;
  fail?: (error: unknown) => void;
}
const audioOperations = new WeakMap<HTMLAudioElement, AudioOperation>();

export const isVoiceAudioPriming = (audio: HTMLAudioElement): boolean => {
  const operation = audioOperations.get(audio);
  return operation?.priming === true && audio.src === operation.source;
};

/** Must run inside the click handler, before waiting for synthesis/network. */
export function primeVoiceAudio(audio: HTMLAudioElement): void {
  if (!audio.paused && audio.src) return;
  const operation: AudioOperation = { priming: true, source: SILENT_AUDIO, attempt: 0 };
  audioOperations.set(audio, operation);
  audio.src = SILENT_AUDIO;
  try {
    void Promise.resolve(audio.play()).then(() => {
      if (audioOperations.get(audio) !== operation || audio.src !== SILENT_AUDIO) return;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      operation.priming = false;
    }, () => { operation.priming = false; });
  } catch { operation.priming = false; }
}

export function stopVoiceAudio(audio: HTMLAudioElement): void {
  audioOperations.delete(audio);
  audio.onended = null;
  audio.onerror = null;
  audio.onpause = null;
  audio.pause();
}

async function attemptPlay(audio: HTMLAudioElement, operation: AudioOperation): Promise<void> {
  const attempt = ++operation.attempt;
  try {
    await audio.play();
  } catch (error) {
    if (operation.attempt === attempt) operation.fail?.(error);
  }
}

/** 暂停正在进行的播放，之后用 resumeVoiceAudio 从原处接着放；这期间不算停止，不触发 onStopped。 */
export function suspendVoiceAudio(audio: HTMLAudioElement): void {
  const operation = audioOperations.get(audio);
  // 放完的、没在放的不算，否则恢复时会从头再响一遍
  if (!operation || operation.priming || audio.paused) return;
  operation.suspended = true;
  operation.attempt++;
  audio.pause();
}

export function resumeVoiceAudio(audio: HTMLAudioElement): void {
  const operation = audioOperations.get(audio);
  if (!operation?.suspended) return;
  operation.suspended = false;
  void attemptPlay(audio, operation);
}

export function voicePlaybackErrorMessage(error: unknown, replayLabel = '语音条'): string {
  if ((error as { name?: string })?.name === 'NotAllowedError') {
    return `播放被阻止，请点击“${replayLabel}”继续；无需重新生成语音。`;
  }
  return `音频加载或播放失败，请点击“${replayLabel}”重试播放；若是旧音频链接，可能已过期。`;
}

/** Report playback only after play() succeeds; stale attempts cannot reset a newer voice. */
export async function playVoiceAudio(audio: HTMLAudioElement, url: string, callbacks: {
  onPlaying: () => void; onStopped: () => void; onError: (error: unknown) => void;
}): Promise<void> {
  const operation: AudioOperation = { priming: false, attempt: 0 };
  audioOperations.set(audio, operation);
  let failed = false;
  const isCurrent = () => audioOperations.get(audio) === operation;
  const fail = (error: unknown) => {
    if (!isCurrent() || failed) return;
    failed = true;
    callbacks.onStopped();
    callbacks.onError(error);
  };
  operation.fail = fail;
  audio.onended = () => { if (isCurrent()) callbacks.onStopped(); };
  audio.onpause = () => { if (isCurrent() && audio.paused && !operation.suspended) callbacks.onStopped(); };
  audio.onerror = () => fail(audio.error);
  audio.src = url;
  await attemptPlay(audio, operation);
  if (isCurrent() && !failed && !audio.paused) callbacks.onPlaying();
}

/** Remote fallbacks must stay out of WebAudio: cross-origin media sources output silence. */
export function canAnalyzeVoiceSource(url: string, pageOrigin?: string): boolean {
  if (/^(blob:|data:audio\/)/i.test(url)) return true;
  try {
    const origin = pageOrigin ?? (typeof location !== 'undefined' ? location.origin : undefined);
    return !!origin && new URL(url, origin).origin === origin;
  } catch { return false; }
}
