// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { CompanionVoice } from './voice';
import { streamElevenLabsSpeech } from '../elevenLabsStream';
import { resolveTtsProvider } from '../ttsProvider';
import { SILENT_AUDIO } from '../voicePlayback';

const pcm = vi.hoisted(() => ({ currentTime: 0, push: vi.fn(), stop: vi.fn(), resume: vi.fn(async () => {}) }));
vi.mock('../voiceStream', () => ({ splitSpeechText: (text: string) => text.split('|'), PcmVoicePlayer: class {
  get currentTime() { return pcm.currentTime; }
  push = pcm.push; stop = pcm.stop;
  resume = pcm.resume; async finish() {}
} }));
vi.mock('../elevenLabsStream', () => ({ streamElevenLabsSpeech: vi.fn() }));
vi.mock('../ttsProvider', () => ({ resolveTtsProvider: vi.fn(() => 'elevenlabs') }));
vi.mock('../ttsRouter', () => ({ assertTtsLanguageSupported: () => {}, synthesizeSpeechDetailed: async () => ({ url: 'blob:voice', blob: new Blob(['audio'], { type: 'audio/mpeg' }) }), stripTtsMarkupForDisplay: (text: string) => text }));
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); pcm.currentTime = 0;
  vi.mocked(resolveTtsProvider).mockReturnValue('elevenlabs');
});

it('marks PCM as audible only after playback clock advances, not when network audio arrives', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', class { async resume() {} });
  let resolve!: () => void;
  vi.mocked(streamElevenLabsSpeech).mockImplementation(async (_text, _char, _api, options) => {
    options?.onAudio?.(new Uint8Array([1, 2]));
    options?.onCues?.([{ text: '甲', start: 0, end: 0.04 }, { text: '乙', start: 0.2, end: 0.4 }]);
    await new Promise<void>(r => { resolve = r; });
    return { blob: new Blob(), cues: [], duration: 1 };
  });
  const started = vi.fn(), position = vi.fn(), heard = vi.fn(), voice = new CompanionVoice();
  const done = voice.play('甲乙', {} as any, {} as any, new AbortController().signal, heard, started, { position });
  await vi.advanceTimersByTimeAsync(80);
  expect(pcm.push).toHaveBeenCalledOnce(); expect(started).not.toHaveBeenCalled();
  pcm.currentTime = 0.05; await vi.advanceTimersByTimeAsync(80);
  expect(started).toHaveBeenCalledOnce();
  expect(position).toHaveBeenLastCalledWith(0);
  pcm.currentTime = 0.21; await vi.advanceTimersByTimeAsync(80);
  expect(position).toHaveBeenLastCalledWith(1); expect(heard).toHaveBeenLastCalledWith('甲');
  resolve(); await done; expect(started).toHaveBeenCalledOnce();
});

it('marks MP3 audible on playing, not synthesis or play() resolving', async () => {
  vi.mocked(resolveTtsProvider).mockReturnValue('minimax');
  let audio: any;
  vi.stubGlobal('Audio', class {
    onplaying?: () => void; onended?: () => void;
    constructor() { audio = this; }
    async play() {} pause() {} removeAttribute() {}
  });
  vi.stubGlobal('URL', class extends URL { static revokeObjectURL = vi.fn(); });
  const started = vi.fn(), position = vi.fn(), heard = vi.fn();
  const done = new CompanionVoice().play('甲乙丙丁', {} as any, {} as any, new AbortController().signal, heard, started, { position });
  await Promise.resolve(); await Promise.resolve();
  expect(started).not.toHaveBeenCalled();
  audio.onplaying(); audio.onplaying?.(); expect(started).toHaveBeenCalledOnce();
  audio.duration = 8; audio.currentTime = 6; audio.ontimeupdate();
  expect(position).toHaveBeenLastCalledWith(2); expect(heard).not.toHaveBeenCalled();
  audio.onended(); await done; expect(audio.onplaying).toBeNull();
});

function mockMp3() {
  const players: AudioStub[] = [];
  class AudioStub {
    src = '';
    paused = true;
    onplaying?: () => void;
    onended?: () => void;
    constructor() { players.push(this); }
    play = vi.fn(async () => { this.paused = false; });
    pause() { this.paused = true; }
    removeAttribute() { this.src = ''; }
    load() {}
  }
  vi.stubGlobal('Audio', AudioStub);
  vi.stubGlobal('URL', class extends URL { static revokeObjectURL = vi.fn(); });
  const voice = new CompanionVoice(), heard = vi.fn(), audible = vi.fn(), record = vi.fn();
  const play = (text: string, controller = new AbortController()) =>
    voice.play(text, {} as any, {} as any, controller.signal, heard, audible, { record });
  return { players, voice, play, heard, audible, record };
}

it.each(['minimax','fishaudio'] as const)('uses one gesture-primed element for %s quick reply and every full reply segment', async provider => {
  vi.mocked(resolveTtsProvider).mockReturnValue(provider);
  const { players, voice, play, heard, audible, record } = mockMp3();
  voice.prime({} as any);
  const [player] = players;
  expect(player.src).toBe(SILENT_AUDIO);
  await Promise.resolve();
  expect(player.paused).toBe(true);
  expect(audible).not.toHaveBeenCalled();
  expect(record).not.toHaveBeenCalled();
  const quick = play('好');
  await Promise.resolve();
  expect(player.src).toBe('blob:voice');
  player.onplaying!();
  voice.prime({} as any); // a queued input must not interrupt active playback
  expect(player.src).toBe('blob:voice');
  expect(player.paused).toBe(false);
  player.onended!(); await quick;
  const full = play('甲|乙');
  for (let i = 0; i < 2; ++i) {
    await Promise.resolve(); await Promise.resolve();
    player.onplaying!(); player.onended!();
  }
  await full;
  expect(players).toHaveLength(1);
  expect(player.play).toHaveBeenCalledTimes(4);
  expect(heard.mock.calls.flat()).toEqual(['好','甲','甲乙']);
  expect(audible).toHaveBeenCalledTimes(2);
  expect(record).toHaveBeenCalledTimes(3);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3);
  voice.close();
  expect(player.src).toBe('');
});

it('keeps a blocked MP3 for manual replay without reporting it as heard', async () => {
  vi.mocked(resolveTtsProvider).mockReturnValue('fishaudio');
  const { players, voice, play, heard, audible, record } = mockMp3();
  voice.prime({} as any);
  players[0].play.mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
  await expect(play('接话')).rejects.toThrow('历史');
  expect(record).toHaveBeenCalledTimes(1);
  expect(record).toHaveBeenCalledWith(expect.any(Blob));
  expect(audible).not.toHaveBeenCalled();
  expect(heard).not.toHaveBeenCalled();
  expect(players[0].src).toBe('');
  players[0].play.mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
  await expect(voice.play('试听', {} as any, {} as any, new AbortController().signal, heard)).rejects.toThrow('播放权限');
});

it('isolates a late play rejection and queued ended callback after interruption', async () => {
  vi.mocked(resolveTtsProvider).mockReturnValue('minimax');
  const { players, voice, play, heard, audible, record } = mockMp3();
  voice.prime({} as any);
  const player = players[0], first = new AbortController();
  let fail!: (error: Error) => void;
  player.play.mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject; }));
  const pending = play('旧句', first);
  await Promise.resolve();
  const ended = player.onended!;
  first.abort();
  await expect(pending).rejects.toMatchObject({name:'AbortError'});
  const current = play('新句');
  await Promise.resolve();
  player.onplaying!();
  fail(new DOMException('late', 'NotAllowedError')); ended();
  await Promise.resolve();
  expect(player.paused).toBe(false);
  expect(heard).not.toHaveBeenCalled();
  player.onended!(); await current;
  expect(heard.mock.calls).toEqual([['新句']]);
  expect(record).toHaveBeenCalledTimes(1);
  expect(audible).toHaveBeenCalledTimes(1);
});

it.each([true,false])('cancels or times out a suspended PCM output without starting synthesis (abort=%s)', async interrupt => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', class { async close() {} });
  pcm.resume.mockImplementationOnce(() => new Promise<void>(() => {}));
  const controller = new AbortController(), voice = new CompanionVoice();
  const result = voice.play('等待', {} as any, {} as any, controller.signal, vi.fn());
  const assertion = interrupt ? expect(result).rejects.toMatchObject({name:'AbortError'}) : expect(result).rejects.toThrow('播放权限');
  if (interrupt) controller.abort();
  else await vi.advanceTimersByTimeAsync(3000);
  await assertion;
  expect(streamElevenLabsSpeech).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  voice.close();
});
