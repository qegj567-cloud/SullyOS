// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { createCompanionClipRecorder, prepareCompanionMp4, startCompanionVideoLoop, type CompanionClip } from './capture';
import { observeCompanionVideo } from './vision';
import * as transport from '../safeApi';
import { convertCompanionWebm } from './androidVideo';

const bridge = vi.hoisted(() => ({ convert: vi.fn(), cancel: vi.fn(), available: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android', isPluginAvailable: bridge.available },
  registerPlugin: () => bridge,
}));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetAllMocks(); });

function webmCamera() {
  let recorder: Recorder;
  class Recorder {
    static isTypeSupported = (mime: string) => mime === 'video/webm;codecs=vp8';
    ondataavailable?: (e: {data: Blob}) => void;
    onstop?: () => void;
    state = 'inactive';
    start() { this.state = 'recording'; }
    stop() {
      this.state = 'inactive';
      this.ondataavailable?.({data: new Blob(['webm frames'])});
      this.onstop?.();
    }
    constructor() { recorder = this; }
  }
  vi.stubGlobal('MediaRecorder', Recorder);
  const stopPreview = vi.fn(), stopRecording = vi.fn();
  const stream = {getTracks: () => [{stop: stopPreview}], clone: () => ({getTracks: () => [{stop: stopRecording}]})} as unknown as MediaStream;
  return {stream, finish: () => recorder.stop(), stopRecording, stopPreview};
}

it('converts a complete WebM on Android only for a supported MiniMax session', async () => {
  const camera = webmCamera(), abort = new AbortController();
  bridge.available.mockReturnValue(false);
  expect(() => createCompanionClipRecorder(camera.stream, abort.signal, true)).toThrow('MP4');
  bridge.available.mockReturnValue(true);
  expect(() => createCompanionClipRecorder(camera.stream, abort.signal)).toThrow('MP4');
  const mp4 = btoa('\x00\x00\x00\x18ftypisom' + 'x'.repeat(65536));
  bridge.convert.mockResolvedValue({mp4});
  const decode = vi.spyOn(globalThis, 'atob');
  const read = vi.spyOn(FileReader.prototype, 'readAsDataURL');
  const send = vi.spyOn(transport, 'safeFetchJson').mockResolvedValue({choices: [{message: {content: '街景'}}]});
  const clip = createCompanionClipRecorder(camera.stream, abort.signal, true)().then(raw => prepareCompanionMp4(raw, abort.signal));
  camera.finish();
  await observeCompanionVideo(await clip, {provider:'minimax', baseUrl:'https://video.example/v1', apiKey:'test', model:'test'}, 'c', 'C', abort.signal);
  expect(JSON.parse(String(send.mock.calls[0][1].body)).messages[0].content[0].video_url.url).toBe('data:video/mp4;base64,' + mp4);
  expect(decode.mock.calls).toEqual([[mp4.slice(0, 12)]]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(bridge.convert).toHaveBeenCalledWith({id: expect.any(String), webm: btoa('webm frames')});
  abort.abort();
  expect(camera.stopRecording).toHaveBeenCalledOnce();
  expect(camera.stopPreview).not.toHaveBeenCalled();
});

it('checks the exact decoded size even when both sizes occupy the same base64 length', async () => {
  const signal = new AbortController().signal;
  const webm = 'data:video/webm;base64,' + btoa('webm');
  const bytes = '\x00\x00\x00\x18ftypis';
  bridge.convert.mockResolvedValueOnce({mp4: btoa(bytes)}).mockResolvedValueOnce({mp4: btoa(bytes + 'o')});
  await expect(convertCompanionWebm(webm, signal, bytes.length)).resolves.toBe('data:video/mp4;base64,' + btoa(bytes));
  await expect(convertCompanionWebm(webm, signal, bytes.length)).rejects.toThrow('大小无效');
});

it('cancels the active conversion and discards its late output', async () => {
  const camera = webmCamera(), abort = new AbortController();
  bridge.available.mockReturnValue(true);
  let finish!: (result: unknown) => void;
  bridge.convert.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  bridge.cancel.mockResolvedValue(undefined);
  const clip = createCompanionClipRecorder(camera.stream, abort.signal, true)().then(raw => prepareCompanionMp4(raw, abort.signal));
  camera.finish();
  await vi.waitFor(() => expect(bridge.convert).toHaveBeenCalledOnce());
  abort.abort();
  expect(bridge.cancel).toHaveBeenCalledWith({id: bridge.convert.mock.calls[0][0].id});
  finish({mp4: ''});
  await expect(clip).rejects.toMatchObject({name: 'AbortError'});
});

it('rejects an unconverted container before it can reach the observer', async () => {
  const camera = webmCamera(), abort = new AbortController();
  bridge.available.mockReturnValue(true);
  bridge.convert.mockResolvedValue({mp4: btoa('original webm frames')});
  const clip = createCompanionClipRecorder(camera.stream, abort.signal, true)().then(raw => prepareCompanionMp4(raw, abort.signal));
  camera.finish();
  await expect(clip).rejects.toThrow('未能生成有效的 MP4');
  abort.abort();
});

it('keeps recording during conversion and only converts the latest queued clip', async () => {
  const stop = new AbortController();
  let recorded!: (clip: CompanionClip) => void;
  let converted!: (output: {mp4: string}) => void;
  const record = () => new Promise<CompanionClip>(resolve => { recorded = resolve; });
  const observe = vi.fn().mockResolvedValue(undefined);
  bridge.convert.mockImplementation(() => new Promise(resolve => { converted = resolve; }));
  startCompanionVideoLoop({signal: stop.signal, record, observe, error: vi.fn()});
  const finish = (from: number) => recorded({blob: new Blob(['clip' + from], {type:'video/webm'}), from, to:from+8000});
  finish(0);
  await vi.waitFor(() => expect(bridge.convert).toHaveBeenCalledTimes(1));
  finish(8000); await Promise.resolve();
  finish(16000); await Promise.resolve();
  const output = {mp4:btoa('\x00\x00\x00\x18ftypisom')};
  converted(output);
  await vi.waitFor(() => expect(bridge.convert).toHaveBeenCalledTimes(2));
  expect(bridge.convert.mock.calls[1][0].webm).toBe(btoa('clip16000'));
  converted(output);
  await vi.waitFor(() => expect(observe).toHaveBeenCalledTimes(2));
  expect(observe.mock.calls.map(([clip]) => [clip.from, clip.mp4Url])).toEqual(
    [0, 16000].map(from => [from, 'data:video/mp4;base64,' + output.mp4]));
  stop.abort();
});
