import type { CompanionSttConfig } from '../../types';
import { getProxyWorkerUrl } from '../proxyWorker';
import { IS_PACKAGED_APP } from '../iosPackage';
import { type AsrResult, asrPacket, asrStartPacket, AsrTranscript, parseAsrPacket } from './doubaoProtocol';
import { MICROPHONE_DENIED, type ListeningCallbacks, type ListeningDiagnostics } from './listening';

export function doubaoRelayUrl(location = window.location) {
  // 安装包的页面也在 localhost 上（iOS 是 capacitor://localhost，安卓是 https://localhost），那里没有本地转发
  const local = !IS_PACKAGED_APP && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const url = new URL(`${local ? location.origin : getProxyWorkerUrl()}/doubao/asr`);
  // 带参数的地址代理本来就拒收；在这里挡下，地址里的密钥也不会随 WebSocket 的报错进日志
  if (url.username || url.password || url.search || url.hash || !['https:', ...(local ? ['http:'] : [])].includes(url.protocol)) throw new Error('豆包识别的转发地址无效，请检查「自定义网络代理」');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.href;
}

/** 启动走到哪一步失败，就说哪一步的原因；只有申请麦克风那一步才提麦克风。 */
type StartStage = 'microphone' | 'audio' | 'connection';
function startFailure(stage: StartStage, error: unknown): string {
  const { name = '', message = '' } = (error ?? {}) as Partial<Error>;
  if (stage === 'microphone') {
    return name === 'NotAllowedError' ? MICROPHONE_DENIED
      : name === 'NotFoundError' ? '未检测到麦克风，请连接后重试'
      : name === 'NotReadableError' ? '麦克风无法读取，可能正被其他应用占用' : '麦克风未能启动，请重试';
  }
  if (stage === 'audio') return '录音处理模块未能加载，请重新打开糯米机后再试';
  return ownMessage(name, message) ?? '豆包识别连接失败，请检查网络后重试';
}
/** 本文件和协议解析抛出的 Error 都写好了给用户看的说明；浏览器抛的是英文，不直接显示。 */
const ownMessage = (name: string, message: string) => name === 'Error' && message ? message : undefined;

export function canUseDoubaoListening() {
  return typeof navigator !== 'undefined' && typeof window !== 'undefined'
    && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof window.AudioContext === 'function'
    && typeof window.AudioWorkletNode === 'function' && typeof window.WebSocket === 'function';
}

/** Returns disposal immediately, including while microphone permission or the WS handshake is pending. */
export function startDoubaoListening(config: CompanionSttConfig, callbacks: ListeningCallbacks, { detectEmotion = false, onPcm, onFinished }: {
  detectEmotion?: boolean;
  onPcm?: (bytes: ArrayBuffer) => void;
  onFinished?: (text?: string, snapshot?: AsrResult) => void;
} = {}) {
  if (!config.apiKey.trim()) throw new Error('请先在「设置 → 其他 API」填写豆包语音 Key');
  if (!canUseDoubaoListening()) throw new Error(IS_PACKAGED_APP ? '当前设备不支持豆包连续收音，请使用文字输入' : '此浏览器不支持豆包连续收音，请使用新版浏览器或文字输入');
  let stopped = false, ready = false;
  let finishing = false;
  let stream: MediaStream | undefined, socket: WebSocket | undefined, node: AudioWorkletNode | undefined;
  let source: MediaStreamAudioSourceNode | undefined, mute: GainNode | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setInterval> | undefined;
  const context = new AudioContext({ latencyHint: 'interactive' });
  const diagnostics: ListeningDiagnostics = { device: '', contextState: context.state, sampleRate: context.sampleRate,
    rms: 0, packets: 0, responses: 0, quietSeconds: 0, muted: false };
  let lastPacketAt = performance.now();
  const report = () => {
    if (stopped) return;
    const track = stream?.getAudioTracks()[0];
    callbacks.diagnostics?.({ ...diagnostics, contextState: context.state,
      device: track?.label || '默认麦克风', muted: track?.muted ?? false });
  };
  const transcript = new AsrTranscript();
  let audioStart: number | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true; clearTimeout(timer); clearInterval(watchdog);
    stream?.getTracks().forEach(track => track.stop());
    if (node) { node.port.onmessage = null; node.onprocessorerror = null; node.disconnect(); }
    source?.disconnect(); mute?.disconnect();
    if (socket && socket.readyState < 2) socket.close(1000, 'stopped');
    void context.close().catch(() => {});
  };
  const fail = (message: string, setting?: 'stt') => {
    if (stopped) return;
    stop();
    if (setting) callbacks.error(message, setting); else callbacks.error(message);
  };
  // Attach rejection handling immediately, even while microphone permission is still pending.
  const resume = context.resume().catch(() => fail('音频设备未能启动，请重新开启连续听'));
  callbacks.state?.('正在申请麦克风');
  void (async () => {
    let stage: StartStage = 'microphone';
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      if (stopped) { stream.getTracks().forEach(track => track.stop()); return; }
      stage = 'audio';
      callbacks.state?.('麦克风已允许，正在启动收音'); report();
      timer = setTimeout(() => fail('麦克风已允许，但音频仍未启动；请回到此页面，点击重新开启连续听'), 10_000);
      await resume;
      if (stopped) return;
      await context.audioWorklet.addModule(new URL('./doubaoPcm.worklet.js', import.meta.url));
      if (stopped) return;
      clearTimeout(timer);
      stage = 'connection';
      callbacks.state?.('正在连接豆包识别');
      socket = new WebSocket(doubaoRelayUrl()); socket.binaryType = 'arraybuffer';
      timer = setTimeout(() => fail('豆包识别连接超时，请检查网络和语音服务配置。', 'stt'), 20_000);
      socket.onopen = () => { if (!stopped) socket!.send(JSON.stringify({ type: 'start', apiKey: config.apiKey, resourceId: config.resourceId })); };
      let incoming = Promise.resolve();
      socket.onmessage = event => {
        incoming = incoming.then(async () => {
          if (stopped) return;
          if (typeof event.data === 'string') {
            const message = JSON.parse(event.data);
            if (message.type === 'error') {
              const code = typeof message.code === 'string' && /^(http-\d{3}|[a-z]+(?:-[a-z]+){0,2})$/.test(message.code) ? message.code : 'relay';
              if (code === 'http-401' || code === 'http-403') {
                fail(`豆包识别连接失败（${code}），请核对语音 Key 和服务开通状态。`, 'stt'); return;
              }
              fail(code === 'session-limit' ? '本次连续听已满 30 分钟，请重新开启' : `豆包识别连接失败（${code}），请检查语音 Key 和服务开通状态`); return;
            }
            if (message.type !== 'ready' || ready) return;
            ready = true; clearTimeout(timer);
            socket!.send(asrStartPacket(detectEmotion));
            source = context.createMediaStreamSource(stream!);
            node = new AudioWorkletNode(context, 'companion-pcm');
            node.onprocessorerror = () => fail('麦克风音频处理停止，已释放收音；请重新开启连续听');
            mute = context.createGain(); mute.gain.value = 0;
            source.connect(node); node.connect(mute); mute.connect(context.destination);
            node.port.onmessage = ({ data }) => {
              if (stopped || socket?.readyState !== WebSocket.OPEN) return;
              if (finishing && data?.tail instanceof ArrayBuffer) {
                if (data.tail.byteLength) onPcm?.(data.tail);
                socket.send(asrPacket(2, new Uint8Array(data.tail), true));
                stream?.getTracks().forEach(track => track.stop());
                return;
              }
              if (!(data instanceof ArrayBuffer) || data.byteLength !== 6400) { fail('麦克风音频分包异常'); return; }
              if (socket.bufferedAmount > 128 * 1024) { fail('语音上传网络过慢，已停止收音，请重新开启'); return; }
              socket.send(asrPacket(2, new Uint8Array(data)));
              onPcm?.(data);
              audioStart ??= Date.now() - 200; // Each 3200-sample PCM packet covers 200 ms at 16 kHz.
              // Measure the same PCM bytes sent upstream, not a separate microphone path.
              const samples = new DataView(data); let squares = 0;
              for (let i = 0; i < 3200; i++) { const value = samples.getInt16(i * 2, true) / 32768; squares += value * value; }
              diagnostics.rms = Math.sqrt(squares / 3200);
              diagnostics.packets++;
              diagnostics.quietSeconds = diagnostics.rms < 0.002 ? diagnostics.quietSeconds + 0.2 : 0;
              lastPacketAt = performance.now(); report();
            };
            lastPacketAt = performance.now();
            watchdog = setInterval(() => {
              report();
              if (performance.now() - lastPacketAt > 5000) fail(context.state === 'running'
                ? '麦克风已连接，但连续 5 秒没有音频数据；请检查当前使用的输入设备后重新开启'
                : '收音被暂停，已停止识别；请回到此页面重新开启连续听');
            }, 1000);
            report();
            callbacks.state?.('豆包正在听'); return;
          }
          if (!(event.data instanceof ArrayBuffer)) throw new Error('豆包识别响应格式异常');
          const result = await parseAsrPacket(event.data);
          if (stopped) return;
          diagnostics.responses++; report();
          const update = transcript.consume(result);
          if (update.partial || update.finals.length) {
            const offset = transcript.startTime;
            if (audioStart !== undefined && offset !== undefined && offset >= 0 && offset <= diagnostics.packets * 200) {
              callbacks.speechTime?.(audioStart + offset);
            }
            callbacks.speech();
          }
          callbacks.partial(update.partial);
          // Several definite segments from one snapshot are a single user turn.
          if (update.finals.length) callbacks.final(update.finals.join(''), detectEmotion ? update.tones : undefined);
          else if (!update.partial) callbacks.speechEnded?.();
          if (finishing && (new Uint8Array(event.data)[1] & 2)) {
            stop();
            onFinished?.(result.result?.text, result);
          }
        }).catch(error => {
          if (stopped) return;
          const { name = '', message = '' } = (error ?? {}) as Partial<Error>;
          // 解析 JSON 的报错会带上响应片段，里面可能有识别文字，只记类型
          console.warn('[companion] 豆包识别响应处理失败', name === 'SyntaxError' ? name : error);
          fail(ownMessage(name, message) ?? '豆包识别响应未能处理，请重新开启');
        });
      };
      socket.onerror = () => {
        if (!stopped) console.warn('[companion] 豆包识别连接出错', { ready });
        fail('豆包识别连接失败，请检查网络或「自定义网络代理」');
      };
      socket.onclose = event => {
        if (!stopped) console.warn('[companion] 豆包识别连接被关闭', { ready, code: event?.code });
        fail('豆包识别连接已结束，请重新开启连续听');
      };
      for (const track of stream.getAudioTracks()) track.onended = () => fail('麦克风已断开');
    } catch (error) {
      if (stopped) return;
      console.warn('[companion] 豆包识别启动失败', stage, error);
      fail(startFailure(stage, error));
    }
  })();
  return Object.assign(stop, { finish() {
    if (finishing || stopped) return;
    if (!ready || !node) { stop(); onFinished?.(); return; }
    finishing = true;
    clearInterval(watchdog);
    clearTimeout(timer);
    timer = setTimeout(() => fail('等待豆包返回最终文字超时，请重试'), 12_000);
    node.port.postMessage('finish');
  } });

}
