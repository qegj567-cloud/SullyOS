import type { APIConfig, CharacterProfile } from '../../types';
import { PcmVoicePlayer, pcmToWav, type VoiceCue, splitSpeechText } from '../voiceStream';
import { streamElevenLabsSpeech } from '../elevenLabsStream';
import { synthesizeSpeechDetailed, assertTtsLanguageSupported, stripTtsMarkupForDisplay } from '../ttsRouter';
import { fetchBlobForShare } from '../shareExport';
import { resolveTtsProvider } from '../ttsProvider';
import { primeVoiceAudio, stopVoiceAudio } from '../voicePlayback';
import { IS_PACKAGED_APP } from '../iosPackage';

const blocked = (error: unknown) => (error as {name?: string} | null)?.name === 'NotAllowedError';
const blockedMessage = IS_PACKAGED_APP ? '播放被阻止，请重试' : '播放被阻止，请检查当前页面的音频播放权限后重试';

// As in phone calls, a suspended audio context may never finish resuming.
// Don't start a paid stream until the output is ready.
function resumePlayer(player: PcmVoicePlayer, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error(blockedMessage)), 3000);
    const abort = () => finish(signal.reason);
    function finish(error?: unknown) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (error) reject(blocked(error) ? new Error(blockedMessage) : error);
      else resolve();
    }
    signal.addEventListener('abort', abort, { once: true });
    void player.resume().then(() => finish(), finish);
  });
}

/** One player owned by 同行. The signal stops both current audio and future utterances. */
export class CompanionVoice {
  private context?: AudioContext;
  private audio?: HTMLAudioElement;
  private stopSegment?: () => void;

  private getContext() {
    const Ctor = window.AudioContext || (window as any).webkitAudioContext;
    if (!this.context && Ctor) this.context = new Ctor();
    return this.context;
  }

  // Run synchronously in the gesture. Mobile playback permission can belong
  // to this particular media element, not to the tab or to a Web Audio context.
  prime(api: APIConfig) {
    try {
      if (resolveTtsProvider(api) === 'elevenlabs') {
        void this.getContext()?.resume().catch(() => {});
      } else if (!this.stopSegment) {
        primeVoiceAudio(this.audio ??= new Audio());
      }
    } catch { /* A failed warm-up must not prevent the user from sending text. */ }
  }

  close() {
    this.stopSegment?.();
    if (this.audio) {
      stopVoiceAudio(this.audio);
      this.audio.removeAttribute('src');
      this.audio = undefined;
    }
    void this.context?.close().catch(() => {});
    this.context = undefined;
  }

  async play(text: string, char: CharacterProfile, api: APIConfig, signal: AbortSignal, heard: (text: string) => void, onAudible?: () => void, options?: { skipCache?: boolean; language?: string; emotion?: string; record?(blob: Blob): void; position?(offset: number): void }) {
    signal.throwIfAborted();
    let started = false;
    const audible = () => { if (!started && !signal.aborted) { started = true; onAudible?.(); } };
    const languageBoost = options?.language;
    assertTtsLanguageSupported(char, api, languageBoost);
    if (resolveTtsProvider(api) === 'elevenlabs') {
      const context = this.getContext();
      if (!context) throw new Error('当前环境不支持音频播放');
      const player = new PcmVoicePlayer(context);
      const received: Uint8Array[] = [];
      let cues: VoiceCue[] = [];
      let duration = 0;
      const displayLength = stripTtsMarkupForDisplay(text, api).length;
      let previous = '';
      let finishedCues = 0, finishedText = '';
      const report = () => {
        const now = player.currentTime;
        if (now > 0) audible();
        while (finishedCues < cues.length && cues[finishedCues].end <= now) finishedText += cues[finishedCues++].text;
        const next = stripTtsMarkupForDisplay(finishedText, api);
        if (started && options?.position && !signal.aborted) {
          const active = cues[finishedCues];
          const offset = active && active.start <= now ? stripTtsMarkupForDisplay(finishedText + active.text, api).length - 1 : next.length - 1;
          options.position(!cues.length && duration > 0 ? Math.floor(Math.min(1, now / duration) * Math.max(0, displayLength - 1)) : Math.max(0, offset));
        }
        if (next !== previous) { previous = next; heard(next); }
      };
      const abort = () => {
        report();
        if (started && received.length) {
          let remaining = Math.floor(player.currentTime * player.sampleRate) * 2;
          const audibleBytes = received.map(part => {
            const prefix = part.subarray(0, Math.max(0, remaining)); remaining -= prefix.length; return prefix;
          }).filter(part => part.length);
          if (audibleBytes.length) options?.record?.(pcmToWav(audibleBytes));
        }
        player.stop();
      };
      signal.addEventListener('abort', abort, { once: true });
      const timer = setInterval(report, 80);
      try {
        await resumePlayer(player, signal);
        signal.throwIfAborted();
        const result = await streamElevenLabsSpeech(text, char, api, { signal, languageBoost, emotion: options?.emotion,
          onAudio: pcm => { if (options?.record) received.push(pcm); player.push(pcm); }, onCues: next => { cues = next; } });
        duration = result.duration;
        await player.finish();
        signal.throwIfAborted();
        report();
        options?.record?.(result.blob);
        heard(text);
      } finally {
        clearInterval(timer); signal.removeEventListener('abort', abort); player.stop();
      }
      return;
    }
    // Existing MP3 providers have no reliable character alignment. Only completed
    // short chunks are committed as heard, never an invented percentage of the text.
    let completed = '';
    for (const chunk of splitSpeechText(text, 160)) {
      signal.throwIfAborted();
      const { url, blob } = await synthesizeSpeechDetailed(chunk, char, api, { languageBoost, emotion: options?.emotion, skipCache: options?.skipCache, signal });
      let localUrl: string | undefined;
      try {
        signal.throwIfAborted(); // Some providers cannot abort an already submitted synthesis.
        const saved = blob || (options?.record ? await fetchBlobForShare(url, 'audio/mpeg', { signal }).catch(() => null) : null);
        signal.throwIfAborted();
        if (!blob && saved) localUrl = URL.createObjectURL(saved);
        const audio = this.audio ??= new Audio();
        const start = stripTtsMarkupForDisplay(completed, api).length;
        const end = stripTtsMarkupForDisplay(completed + chunk, api).length;
        await new Promise<void>((resolve, reject) => {
          this.stopSegment?.();
          stopVoiceAudio(audio);
          let recorded = false;
          const keepClip = () => {
            if (!recorded && saved?.size && options?.record) {
              recorded = true;
              options.record(saved);
            }
          };
          const finish = (error?: unknown) => {
            // A rejected play() from an interrupted turn can arrive after the
            // same element has started speaking the next reply.
            if (this.stopSegment !== abort) return;
            this.stopSegment = undefined;
            signal.removeEventListener('abort', abort);
            audio.onplaying = null;
            audio.ontimeupdate = null;
            stopVoiceAudio(audio);
            audio.removeAttribute('src');
            if (blocked(error) && !signal.aborted) {
              keepClip();
              reject(new Error(recorded ? '播放被阻止，可在本次同行的「历史」里重听已合成的片段' : blockedMessage));
            } else if (error) reject(error);
            else resolve();
          };
          const abort = () => finish(signal.reason ?? new DOMException('已停止', 'AbortError'));
          this.stopSegment = abort;
          audio.onended = () => {
            if (this.stopSegment !== abort) return;
            options?.position?.(Math.max(start, end - 1));
            finish();
          };
          audio.onplaying = () => {
            if (this.stopSegment !== abort) return;
            audio.onplaying = null;
            audible();
            options?.position?.(start);
            audio.ontimeupdate = () => {
              if (this.stopSegment === abort && !signal.aborted && Number.isFinite(audio.duration) && audio.duration > 0) {
                const fraction = Math.min(1, Math.max(0, audio.currentTime / audio.duration));
                options?.position?.(start + Math.floor(fraction * Math.max(0, end - start - 1)));
              }
            };
            keepClip();
          };
          audio.onerror = () => finish(new Error('语音播放失败，请检查音频权限或改用文字模式'));
          signal.addEventListener('abort', abort, { once: true });
          try {
            audio.src = localUrl || url;
            void audio.play().catch(finish);
          } catch (error) { finish(error); }
        });
      } finally { if (localUrl) URL.revokeObjectURL(localUrl); if (url.startsWith('blob:')) URL.revokeObjectURL(url); }
      signal.throwIfAborted();
      completed += chunk;
      heard(completed);
    }
  }
}
