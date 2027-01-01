// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startStt } from '../speechToText';
import { canUseDoubaoListening, doubaoRelayUrl, startDoubaoListening } from './doubaoListening';
vi.mock('../proxyWorker', () => ({ getProxyWorkerUrl: () => 'https://proxy.test' }));

const config = { provider: 'doubao', apiKey: 'test-key', resourceId: 'volc.seedasr.sauc.duration' } as const;
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const callbacks = () => ({ speech: vi.fn(), partial: vi.fn(), final: vi.fn(), error: vi.fn(), state: vi.fn(), diagnostics: vi.fn() });
class Context {
  state = 'running'; sampleRate = 48000;
  static blockResume = false;
  static instances: Context[] = [];
  audioWorklet = { addModule: vi.fn(async () => {}) };
  destination = {}; resume = vi.fn(() => Context.blockResume ? new Promise<void>(() => {}) : Promise.resolve()); close = vi.fn(async () => {});
  createMediaStreamSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
  createGain = vi.fn(() => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }));
  constructor() { Context.instances.push(this); }
}
class Worklet {
  onprocessorerror: (() => void) | null = null;
  static instances: Worklet[] = [];
  port = { onmessage: null as any, postMessage: vi.fn() }; connect = vi.fn(); disconnect = vi.fn();
  constructor() { Worklet.instances.push(this); }
}
class Socket {
  static OPEN = 1; static instances: Socket[] = [];
  readyState = 1; binaryType = ''; bufferedAmount = 0;
  onopen?: () => void; onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void; onclose?: () => void;
  send = vi.fn(); close = vi.fn(() => { this.readyState = 3; });
  constructor(public url: string) { Socket.instances.push(this); }
  receive(data: unknown) { this.onmessage?.({ data }); }
}
const response = (utterances: unknown[]) => {
  const payload = new TextEncoder().encode(JSON.stringify({ result: { utterances } }));
  const result = new ArrayBuffer(8 + payload.length);
  new Uint8Array(result).set([0x11, 0x90, 0x10, 0]);
  new DataView(result).setUint32(4, payload.length); new Uint8Array(result, 8).set(payload); return result;
};
let track: { stop: ReturnType<typeof vi.fn>; onended?: () => void }, media: any;
beforeEach(() => {
  vi.useFakeTimers(); Context.instances = []; Context.blockResume = false; Socket.instances = []; Worklet.instances = [];
  vi.stubGlobal('AudioContext', Context); vi.stubGlobal('AudioWorkletNode', Worklet); vi.stubGlobal('WebSocket', Socket);
  track = { stop: vi.fn() }; media = { getTracks: () => [track], getAudioTracks: () => [track] };
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => media) } });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('uses local relay in preview, production proxy otherwise, without credentials in either URL', () => {
  expect(doubaoRelayUrl({ hostname: '127.0.0.1', origin: 'http://127.0.0.1:5175' } as Location)).toBe('ws://127.0.0.1:5175/doubao/asr');
  expect(doubaoRelayUrl({ hostname: 'app.test', origin: 'https://app.test' } as Location)).toBe('wss://proxy.test/doubao/asr');
  expect(canUseDoubaoListening()).toBe(true);
});

it('interrupts on interim, commits once on definite, and releases mic/audio/connection on stop', async () => {
  const cb = callbacks(), stop = startDoubaoListening(config, cb); await flush();
  const socket = Socket.instances[0]; socket.onopen!();
  expect(socket.url).not.toContain(config.apiKey);
  expect(JSON.parse(socket.send.mock.calls[0][0])).toEqual({ type: 'start', apiKey: 'test-key', resourceId: config.resourceId });
  socket.receive('{"type":"ready"}'); await flush();
  Worklet.instances[0].port.onmessage({ data: new ArrayBuffer(6400) });
  expect((socket.send.mock.calls.at(-1)![0] as ArrayBuffer).byteLength).toBe(6408);
  const utterance = { text: '这件怎么样', start_time: 0, end_time: 900 };
  socket.receive(response([utterance])); await flush();
  expect(cb.speech).toHaveBeenCalledOnce(); expect(cb.final).not.toHaveBeenCalled();
  socket.receive(response([{ ...utterance, definite: true }])); await flush();
  expect(cb.final).toHaveBeenCalledWith('这件怎么样', undefined);
  const count = cb.speech.mock.calls.length;
  socket.receive(response([{ ...utterance, definite: true }])); await flush();
  expect(cb.final).toHaveBeenCalledOnce(); expect(cb.speech).toHaveBeenCalledTimes(count);
  stop(); socket.receive(response([{ text: '晚到的结果', start_time: 1000, end_time: 2000, definite: true }])); await flush();
  expect(cb.final).toHaveBeenCalledOnce(); expect(cb.error).not.toHaveBeenCalled();
  expect(track.stop).toHaveBeenCalledOnce(); expect(Context.instances[0].close).toHaveBeenCalledOnce();
  expect(socket.close).toHaveBeenCalled(); expect(Worklet.instances[0].disconnect).toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it('flushes the last partial microphone packet on release and waits for the final response', async () => {
  const cb = callbacks(), onPcm = vi.fn(), onFinished = vi.fn();
  const session = startDoubaoListening(config, cb, { onPcm, onFinished }); await flush();
  const socket = Socket.instances[0]; socket.onopen!(); socket.receive('{"type":"ready"}'); await flush();
  const port = Worklet.instances[0].port;
  port.onmessage({ data: new ArrayBuffer(6400) });
  session.finish();
  expect(port.postMessage).toHaveBeenCalledWith('finish');
  port.onmessage({ data: { tail: new ArrayBuffer(190) } });
  expect(onPcm.mock.calls.map(call => call[0].byteLength)).toEqual([6400, 190]);
  expect(new Uint8Array(socket.send.mock.calls.at(-1)![0])[1]).toBe(0x22);
  expect(onFinished).not.toHaveBeenCalled();
  const packet = response([{ text: '松手前的最后一个字', definite: true, start_time: 0, end_time: 210 }]);
  new Uint8Array(packet)[1] |= 2;
  socket.receive(packet); await flush();
  expect(cb.final).toHaveBeenCalledWith('松手前的最后一个字', undefined);
  expect(onFinished).toHaveBeenCalledOnce(); expect(socket.close).toHaveBeenCalledOnce();
});

it('requests emotion for companion and delivers only documented final sentence labels alongside the transcript', async () => {
  const cb = callbacks();
  const stop = startDoubaoListening(config, cb, { detectEmotion: true }); await flush();
  const socket = Socket.instances[0]; socket.onopen!(); socket.receive('{"type":"ready"}'); await flush();
  const packet = socket.send.mock.calls[1][0] as ArrayBuffer;
  expect(JSON.parse(new TextDecoder().decode(packet.slice(8))).request.enable_emotion_detection).toBe(true);
  const a = { text: '好看。', start_time: 0, end_time: 600, definite: true, additions: { emotion: 'happy' } };
  const b = { text: '哦？', start_time: 650, end_time: 900, additions: { emotion: 'angry' } };
  socket.receive(response([a, b])); await flush(); expect(cb.final).not.toHaveBeenCalled();
  const settled = [a, { ...b, definite: true, additions: { emotion: 'surprise' } },
    { text: '走吧', start_time: 1000, end_time: 1200, definite: true, additions: { emotion: 'constructor' } }];
  socket.receive(response(settled)); socket.receive(response(settled)); await flush();
  expect(cb.final).toHaveBeenCalledOnce();
  expect(cb.final).toHaveBeenCalledWith('好看。哦？走吧', [
    { start: 0, end: 3, emotion: 'happy' }, { start: 3, end: 5, emotion: 'surprise' },
  ]);
  stop();
});

it.each([true,false])('waits for final labels, without duplicating confirmed sentences (recording %s)', async recording => {
  const onFinal = vi.fn(), onRecording = vi.fn(), onTranscribing = vi.fn();
  const session = await startStt('zh-CN', {onFinal, onTranscribing, onRecording:recording?onRecording:undefined},
    {sttProvider:'doubao', companionStt:config});
  await flush();
  const socket = Socket.instances[0]; socket.onopen!(); socket.receive('{"type":"ready"}'); await flush();
  const packet = socket.send.mock.calls[1][0] as ArrayBuffer;
  expect(JSON.parse(new TextDecoder().decode(packet.slice(8))).request.enable_emotion_detection).toBe(true);
  const port = Worklet.instances[0].port;
  port.onmessage({ data: new ArrayBuffer(6400) });
  const a = {text:'真的',start_time:0,end_time:600,definite:true};
  const b = {text:'好吗',start_time:700,end_time:1200,definite:true,additions:{emotion:'surprise'}};
  socket.receive(response([a])); await flush();
  socket.receive(response([a,b])); await flush();
  session.stop(); port.onmessage({ data: {tail:new ArrayBuffer(190)} });
  expect(onFinal).not.toHaveBeenCalled();
  const last = response([{...a,additions:{emotion:'sad'}},b]);
  new Uint8Array(last)[1] |= 2;
  socket.receive(last); await flush();
  expect(onFinal).toHaveBeenCalledOnce();
  expect(onFinal).toHaveBeenCalledWith('真的好吗', [{start:0,end:2,emotion:'sad'},{start:2,end:4,emotion:'surprise'}]);
  expect(onRecording).toHaveBeenCalledTimes(recording ? 1 : 0);
  expect(onTranscribing).toHaveBeenLastCalledWith(false);
});

it('cancels while permission is pending and disposes the late stream without ever opening a socket', async () => {
  let grant!: (value: MediaStream) => void;
  vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(() => new Promise(resolve => { grant = resolve; }));
  const cb = callbacks(), stop = startDoubaoListening(config, cb);
  stop(); grant(media); await flush();
  expect(track.stop).toHaveBeenCalledOnce(); expect(Socket.instances).toHaveLength(0); expect(cb.error).not.toHaveBeenCalled();
});

it('reports the actual outgoing PCM level and packet/response counts without treating noise as speech', async () => {
  const cb = callbacks(), stop = startDoubaoListening(config, cb); await flush();
  Socket.instances[0].receive('{"type":"ready"}'); await flush();
  const pcm = new ArrayBuffer(6400), view = new DataView(pcm);
  for (let i = 0; i < 3200; i++) view.setInt16(i * 2, 16384, true);
  Worklet.instances[0].port.onmessage({ data: pcm });
  expect(cb.diagnostics.mock.calls.at(-1)![0]).toMatchObject({ rms: 0.5, packets: 1, responses: 0, quietSeconds: 0 });
  expect(cb.speech).not.toHaveBeenCalled();
  Socket.instances[0].receive(response([])); await flush();
  expect(cb.diagnostics.mock.calls.at(-1)![0].responses).toBe(1);
  for (let i = 0; i < 30; i++) Worklet.instances[0].port.onmessage({ data: new ArrayBuffer(6400) });
  expect(cb.diagnostics.mock.calls.at(-1)![0].quietSeconds).toBeCloseTo(6);
  stop(); expect(vi.getTimerCount()).toBe(0);
});

it('releases the microphone if a worklet crashes or stops delivering audio', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const cb = callbacks(); startDoubaoListening(config, cb); await flush();
  Socket.instances[0].receive('{"type":"ready"}'); await flush();
  Worklet.instances[0].onprocessorerror?.();
  expect(cb.error).toHaveBeenCalledWith(expect.stringContaining('音频处理停止'));
  expect(track.stop).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
  startDoubaoListening(config, cb); await flush();
  Socket.instances[1].receive('{"type":"ready"}'); await flush();
  clock.mockReturnValue(6000);
  await vi.advanceTimersByTimeAsync(6000);
  expect(cb.error).toHaveBeenLastCalledWith(expect.stringContaining('没有音频数据'));
  expect(vi.getTimerCount()).toBe(0);
});

it('does not leave the mic on indefinitely when browser audio resume never resolves', async () => {
  Context.blockResume = true;
  const cb = callbacks(); startDoubaoListening(config, cb); await flush();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(cb.error).toHaveBeenCalledWith(expect.stringContaining('音频仍未启动'));
  expect(track.stop).toHaveBeenCalledOnce(); expect(Socket.instances).toHaveLength(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('stops capture on authentication errors and network stalls, without retrying or falling back', async () => {
  const cb = callbacks(); startDoubaoListening(config, cb); await flush();
  Socket.instances[0].receive('{"type":"error","code":"http-401"}'); await flush();
  expect(cb.error).toHaveBeenCalledWith(expect.stringContaining('http-401'), 'stt'); expect(track.stop).toHaveBeenCalledOnce();
  const other = callbacks(); startDoubaoListening(config, other); await flush();
  vi.advanceTimersByTime(20_000);
  expect(other.error).toHaveBeenCalledWith(expect.stringContaining('超时'), 'stt'); expect(Socket.instances).toHaveLength(2);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  ['NotAllowedError', '权限'], ['NotFoundError', '未检测到麦克风'], ['NotReadableError', '占用'], ['OverconstrainedError', '麦克风未能启动'],
])('申请麦克风失败（%s）时说麦克风的原因', async (name, text) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = new DOMException('raw browser text', name);
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(error) } });
  const cb = callbacks(); startDoubaoListening(config, cb); await flush();
  expect(cb.error).toHaveBeenCalledWith(expect.stringContaining(text));
  expect(cb.error.mock.calls[0][0]).not.toContain('raw browser text');
  expect(warn).toHaveBeenCalledWith(expect.any(String), 'microphone', error);
});

it('麦克风已允许、后面的步骤失败时不提麦克风，日志带原始错误、不带 Key', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const cb = callbacks(), broken = new DOMException('Unable to load a worklet', 'AbortError');
  vi.stubGlobal('AudioContext', class extends Context { audioWorklet = { addModule: vi.fn(async () => { throw broken; }) }; });
  startDoubaoListening(config, cb); await flush();
  expect(cb.error).toHaveBeenLastCalledWith(expect.stringContaining('录音处理模块'));
  expect(warn).toHaveBeenLastCalledWith(expect.any(String), 'audio', broken);

  vi.stubGlobal('AudioContext', Context);
  startDoubaoListening(config, cb); await flush();
  Socket.instances.at(-1)!.onerror!();
  expect(cb.error).toHaveBeenLastCalledWith(expect.stringContaining('检查网络'));
  for (const [message] of cb.error.mock.calls) expect(message).not.toMatch(/麦克风|重启预览|主代理/);
  expect(JSON.stringify(warn.mock.calls)).not.toContain(config.apiKey);
});

it('转发地址带参数时说明地址无效，不去连接', () => {
  expect(() => doubaoRelayUrl({ hostname: 'localhost', origin: 'http://localhost:5175/?k=SECRET' } as Location)).toThrow('转发地址无效');
});
