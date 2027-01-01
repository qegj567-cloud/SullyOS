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
import { playVoiceAudio, primeVoiceAudio, resumeVoiceAudio, stopVoiceAudio, suspendVoiceAudio } from '../voicePlayback';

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
  // 合成结果和 App 自带的声音都是本页临时的 blob: 地址，播完就没用了
  if (url.startsWith('blob:')) URL.revokeObjectURL(url);
};

type PageVisibility = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

/**
 * 一次运行的播放。App 关掉时 dispose 全部停掉。elements 不给就用模块级那组。
 *
 * 页面切到后台（换应用、锁屏、换标签页）时全部暂停，回来从原处接着放：App 没有后台，也不知道自己被切走了，
 * 不由宿主停的话背景音乐会在锁屏后一直响。暂停对 App 不可见，那一路照常占着，朗读也照常等读完才返回。
 */
export function createCustomAppAudio(
  elements: CustomAppAudioElement[] = audioElements(),
  page: PageVisibility | undefined = typeof document === 'undefined' ? undefined : document,
): CustomAppHostAudio {
  const [speechElement, ...channels] = elements;
  let disposed = false;
  /** 正在朗读的那一段的结算函数。停掉时要由这边结算：播放的回调已经被 stopVoiceAudio 摘掉了。 */
  let speaking: (() => void) | undefined;
  /** 编号 → 正在播的元素和它的 blob 地址。 */
  const playing = new Map<number, { element: CustomAppAudioElement; url: string }>();
  let nextId = 1;

  const followVisibility = () => {
    for (const element of elements) (page?.hidden ? suspendVoiceAudio : resumeVoiceAudio)(element as HTMLAudioElement);
  };
  page?.addEventListener('visibilitychange', followVisibility);

  /** 在后台要播的先占好位置，回到前台再出声。 */
  const start: typeof playVoiceAudio = (element, url, callbacks) => {
    const started = playVoiceAudio(element, url, callbacks);
    if (page?.hidden) suspendVoiceAudio(element);
    return started;
  };
  const warn = (error: unknown) => console.warn('[自定义 App] 声音播放失败', error);

  const stopSpeech = () => {
    const finish = speaking;
    silence(speechElement);
    finish?.();
  };

  const stop = (id?: number) => {
    for (const [key, { element, url }] of [...playing]) {
      if (id !== undefined && key !== id) continue;
      playing.delete(key);
      silence(element);
      revoke(url);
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
          silence(speechElement);
          revoke(url);
          if (failed) reject(new HostApiError('unavailable'));
          else resolve();
        };
        speaking = finish;
        speechElement.loop = false;
        speechElement.volume = 1;
        void start(speechElement as HTMLAudioElement, url, {
          onPlaying: () => undefined,
          // 失败时 playVoiceAudio 先报停止、再报错误，晚一拍再结算才分得出是哪一种
          onStopped: () => queueMicrotask(finish),
          onError: (error) => { failed = true; warn(error); },
        });
      });
    },
    stopSpeech,
    async play(sound, { volume, loop }) {
      if (disposed) throw new HostApiError('unavailable');
      const used = new Set([...playing.values()].map((item) => item.element));
      const element = channels.find((item) => !used.has(item));
      if (!element) throw new HostApiError('busy');
      const id = nextId++;
      // 用宿主定的类型生成 blob 地址再交给 <audio>：浏览器看到的类型不由 App 给的字符串决定（audioData.ts）
      const url = URL.createObjectURL(new Blob([sound.bytes], { type: sound.type }));
      const entry = { element, url };
      playing.set(id, entry);
      element.volume = volume;
      element.loop = loop;
      let failed = false;
      // 播完、被停掉都从这里空出这一路，只放一次地址。元素一并停掉：编号没了以后 App 和 dispose 都够不着它
      const release = () => {
        if (playing.get(id) !== entry) return;
        playing.delete(id);
        silence(element);
        revoke(url);
      };
      await start(element as HTMLAudioElement, url, {
        onPlaying: () => undefined,
        onStopped: release,
        onError: (error) => { failed = true; warn(error); },
      });
      // 开播前 App 就关掉了：这一路不能留着响（地址已经在 dispose 的 stop 里放掉了）
      if (disposed) {
        silence(element);
        throw new HostApiError('unavailable');
      }
      if (failed) {
        release();
        throw new HostApiError('unavailable');
      }
      return id;
    },
    stop,
    dispose() {
      disposed = true;
      page?.removeEventListener('visibilitychange', followVisibility);
      stopSpeech();
      stop();
    },
  };
}
