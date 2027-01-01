import { useCallback, useEffect, useRef, useState } from 'react';
import type { APIConfig } from '../types';
import { startStt, type SttCallbacks, type SttSession } from '../utils/speechToText';

interface Run { ended?: 'cancelled' | 'finished'; session?: SttSession; resolve?: (success: boolean) => void; received?: boolean }

/**
 * 点一下开始、再点一下结束的语音输入（电话）。
 * 麦克风要几秒才能开好，期间用户可能已经点了结束、挂断或又开了一次，所以每次输入各记一份，过期的那份不再碰界面。
 */
export function useSttInput() {
  const [isListening, setIsListening] = useState(false);
  /** 已经收到声音。为 false 时界面不能显示「正在录音」，否则用户会对着没开好的麦克风说话。 */
  const [isMicReady, setIsMicReady] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const current = useRef<Run | null>(null);

  /** 说完了：把录到的内容转成文字。 */
  const finish = useCallback(() => {
    const run = current.current;
    if (!run) return;
    run.ended = 'finished';
    run.session?.stop();
  }, []);

  // The send button can be pressed before the server returns the final words.
  const finishAndWait = useCallback(() => {
    const run = current.current;
    if (!run) return Promise.resolve(false);
    return new Promise<boolean>(resolve => { run.resolve = resolve; finish(); });
  }, [finish]);

  /** 不要了（挂断、离开页面）：丢弃录音，不转写。 */
  const cancel = useCallback(() => {
    const run = current.current;
    if (!run) return;
    current.current = null;
    run.ended = 'cancelled';
    run.resolve?.(false);
    run.session?.cancel?.();
    setIsListening(false);
    setIsTranscribing(false);
  }, []);
  useEffect(() => cancel, [cancel]);

  const start = async (lang: string, cb: Pick<SttCallbacks, 'onPartial' | 'onFinal' | 'onError'>, apiConfig?: Partial<APIConfig> | null) => {
    const run: Run = {};
    current.current = run;
    const live = () => current.current === run;
    setIsMicReady(false);
    setIsListening(true);
    try {
      const session = await startStt(lang, {
        ended: () => run.ended,
        onListening: () => { if (live()) setIsMicReady(true); },
        onPartial: (text) => { if (live()) cb.onPartial?.(text); },
        onFinal: (text, tones) => { if (live()) { run.received = true; cb.onFinal?.(text, tones); } },
        onTranscribing: (busy) => { if (live()) setIsTranscribing(busy); },
        onError: (message) => { if (live()) cb.onError?.(message); },
        onEnd: () => { if (live()) { current.current = null; setIsListening(false); run.resolve?.(!!run.received); } },
      }, apiConfig);
      run.session = session;
      if (run.ended === 'cancelled') session.cancel?.();
      else if (run.ended === 'finished') session.stop();
    } catch (error) {
      if (!live()) { console.warn('[STT] 已放弃的语音输入启动失败', error); return; }
      cancel();
      throw error;
    }
  };

  return { isListening, isMicReady, isTranscribing, start, finish, finishAndWait, cancel };
}
