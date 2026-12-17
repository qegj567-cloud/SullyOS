// 宿主替自定义 App 播声音：语音合成的朗读（sully.speech）和 App 自带的声音（sully.audio）。设计见 docs/custom-apps.md「识图与语音合成」「App 自带的声音」。
// 播放复用聊天语音条那一套（utils/voicePlayback.ts）：同样用 <audio> 元素、同样的开播和停止，各平台的播放限制在那边处理过。
// 和主应用自己的声音互不打断：聊天语音条、音乐用的是各自的元素，这里的元素只归自定义 App。
//
// iOS 要求一个元素第一次出声发生在用户的点按里，之后才能在等合成、等消息之后再播。
// App 里的点按在隔离框里，主页面接不到，所以元素是模块级的一组，打开 App 的那一下点按里先用静音把它们全部解锁（primeCustomAppAudio）。
// 只给会出声的 App 解锁（customAppPlaysSound），见那个函数的说明。
import { AUDIO_MAX_CHANNELS } from './limits';
import { HostApiError } from './protocol';
import type { CustomAppHostAudio } from './hostApi';
import type { CustomAppPermission } from './types';
import { playVoiceAudio, primeVoiceAudio, stopVoiceAudio } from '../voicePlayback';

/** 用到的 <audio> 元素的那几样，测试里用假的。 */
export type CustomAppAudioElement = Pick<HTMLAudioElement, 'src' | 'loop' | 'volume' | 'paused' | 'play' | 'pause' | 'load' | 'removeAttribute' | 'onended' | 'onerror' | 'onpause' | 'error'>;

let pool: HTMLAudioElement[] | null = null;
/** 第一个给朗读，其余给 App 自带的声音，一路一个。 */
const audioElements = (): HTMLAudioElement[] => (pool ??= Array.from({ length: AUDIO_MAX_CHANNELS + 1 }, () => new Audio()));

/**
 * 这个 App 会不会出声：申请了语音合成或播放声音。只有会出声的 App 打开时才解锁，
 * 解锁要放一下静音，iOS 网页版上会打断别的 App 正在放的音乐。
 */
export const customAppPlaysSound = (permissions: readonly CustomAppPermission[]): boolean =>
  permissions.includes('speech') || permissions.includes('audio');

/** 在打开 App 的点按里调：用静音解锁这组元素，之后 App 要播声音时 iOS 才放行。 */
export function primeCustomAppAudio(): void {
  if (typeof Audio === 'undefined') return;
  for (const element of audioElements()) primeVoiceAudio(element);
}

/** 停掉一个元素，循环也关掉，免得留着的状态在下一次播放时带过去。 */
const silence = (element: CustomAppAudioElement) => {
  stopVoiceAudio(element as HTMLAudioElement);
  element.loop = false;
};

const revoke = (url: string) => {
  // 合成结果是本页临时的 blob: 地址，播完就没用了
  if (url.startsWith('blob:')) URL.revokeObjectURL(url);
};

/** 一次运行的播放。App 关掉时 dispose 全部停掉。elements 不给就用模块级那组。 */
export function createCustomAppAudio(elements: CustomAppAudioElement[] = audioElements()): CustomAppHostAudio {
  const [speechElement, ...channels] = elements;
  let disposed = false;
  /** 正在朗读的那一段的结算函数。停掉时要由这边结算：播放的回调已经被 stopVoiceAudio 摘掉了。 */
  let speaking: (() => void) | undefined;
  /** 编号 → 正在播的元素。 */
  const playing = new Map<number, CustomAppAudioElement>();
  let nextId = 1;

  const stopSpeech = () => {
    const finish = speaking;
    silence(speechElement);
    finish?.();
  };

  const stop = (id?: number) => {
    for (const [key, element] of [...playing]) {
      if (id !== undefined && key !== id) continue;
      playing.delete(key);
      silence(element);
    }
  };

  return {
    speak(url) {
      stopSpeech();
      if (disposed) {
        revoke(url);
        return Promise.resolve();
      }
      return new Promise<void>((resolve, reject) => {
        let failed = false;
        // 播完、播不出来、被停掉（新的一段、stop、App 关掉）都从这里结算，只结算一次。被停掉也算播完，App 照常拿到返回
        const finish = () => {
          if (speaking !== finish) return;
          speaking = undefined;
          revoke(url);
          if (failed) reject(new HostApiError('unavailable'));
          else resolve();
        };
        speaking = finish;
        speechElement.loop = false;
        speechElement.volume = 1;
        void playVoiceAudio(speechElement as HTMLAudioElement, url, {
          onPlaying: () => undefined,
          // 失败时 playVoiceAudio 先报停止、再报错误，晚一拍再结算才分得出是哪一种
          onStopped: () => queueMicrotask(finish),
          onError: () => { failed = true; },
        });
      });
    },
    stopSpeech,
    async play(dataUrl, { volume, loop }) {
      if (disposed) throw new HostApiError('unavailable');
      const used = new Set(playing.values());
      const element = channels.find((item) => !used.has(item));
      if (!element) throw new HostApiError('busy');
      const id = nextId++;
      playing.set(id, element);
      element.volume = volume;
      element.loop = loop;
      let failed = false;
      await playVoiceAudio(element as HTMLAudioElement, dataUrl, {
        onPlaying: () => undefined,
        onStopped: () => { if (playing.get(id) === element) playing.delete(id); },
        onError: () => { failed = true; },
      });
      // 开播前 App 就关掉了：这一路不能留着响
      if (disposed) {
        silence(element);
        throw new HostApiError('unavailable');
      }
      if (failed) {
        playing.delete(id);
        throw new HostApiError('unavailable');
      }
      return id;
    },
    stop,
    dispose() {
      disposed = true;
      stopSpeech();
      stop();
    },
  };
}
