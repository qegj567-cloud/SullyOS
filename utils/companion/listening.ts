import { IS_IOS_PACKAGE, IS_PACKAGED_APP } from '../iosPackage';
import { allowInSettings } from '../platformWording';
import type { SpeechTone } from './doubaoProtocol';

/** 免 Key 的连续听写在界面上的叫法。iOS 的 WebKit 用系统的语音识别实现这个接口；安装包里没有浏览器。 */
export const BROWSER_STT_LABEL = IS_PACKAGED_APP ? '系统识别' : '浏览器识别';

export const MICROPHONE_DENIED = IS_PACKAGED_APP ? `麦克风权限被拒绝，${allowInSettings('使用麦克风')}` : '麦克风权限未允许';

const recognitionErrorMessage = (code: string): string => {
  if (code === 'not-allowed') return MICROPHONE_DENIED;
  // 没有语音识别权限，或系统没开 Siri 和听写时，WebKit 报这个码；去设置里打开之前，重新开启不会成功
  if (IS_IOS_PACKAGE && code === 'service-not-allowed') return `语音识别不可用，${allowInSettings('使用语音识别')}，并开启 Siri 或听写`;
  return `连续识别中断（${code}），可重新开启或输入文字`;
};

/** Browser-only streaming recognizer for the demo. Paid file STT is not relabelled as realtime. */
export interface ListeningDiagnostics {
  device: string;
  contextState: string;
  sampleRate: number;
  rms: number;
  packets: number;
  responses: number;
  quietSeconds: number;
  muted: boolean;
}
export interface ListeningCallbacks {
  /** Estimated local capture time from a provider's audio timeline. */
  speechTime?(at: number): void;
  speech(): void; partial(text: string): void; final(text: string, tones?: SpeechTone[]): void; error(message: string, setting?: 'stt'): void;
  speechEnded?(): void;
  state?(message: string): void;
  diagnostics?(data: ListeningDiagnostics): void;
}
export function canListenContinuously() {
  return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
}

export function startCompanionListening(callbacks: ListeningCallbacks) {
  const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!Ctor) throw new Error('此设备不支持连续识别，请使用文字输入');
  let stopped = false;
  let restart: ReturnType<typeof setTimeout> | undefined;
  let finalize: ReturnType<typeof setTimeout> | undefined;
  let pending = '';
  const recognition = new Ctor();
  recognition.lang = 'zh-CN';
  recognition.continuous = true;
  recognition.interimResults = true;
  const flush = () => {
    clearTimeout(finalize);
    const text = pending.trim(); pending = '';
    if (stopped) return;
    callbacks.partial('');
    if (text) callbacks.final(text);
    else callbacks.speechEnded?.();
  };
  // speechstart may be triggered by ambient noise. Interrupt on actual recognized
  // partial text, before finalization, rather than treating all noise as a user turn.
  recognition.onresult = (event: any) => {
    if (stopped) return;
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) pending += result[0].transcript;
      else interim += result[0].transcript;
    }
    if ((pending + interim).trim()) callbacks.speech();
    callbacks.partial(pending + interim);
    if (!pending && !interim) callbacks.speechEnded?.();
    clearTimeout(finalize);
    if (pending && !interim) finalize = setTimeout(flush, 650);
  };
  recognition.onerror = (event: any) => {
    if (stopped || event.error === 'no-speech' || event.error === 'aborted') return;
    stopped = true; clearTimeout(restart); clearTimeout(finalize); recognition.abort();
    callbacks.error(recognitionErrorMessage(event.error));
  };
  recognition.onend = () => {
    if (stopped) return;
    flush();
    restart = setTimeout(() => { if (!stopped) { try { recognition.start(); } catch { stopped = true; callbacks.error('识别未能继续，请重新开启'); } } }, 300);
  };
  recognition.start();
  return () => { stopped = true; clearTimeout(restart); clearTimeout(finalize); recognition.abort(); };
}
