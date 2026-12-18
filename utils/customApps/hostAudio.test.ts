// 宿主替自定义 App 播声音：朗读播完才返回、新的一段停掉上一段、同时最多几路、App 关掉后什么都不留着响。
// 真的 <audio> 在 node 里没有，这里用一个照着浏览器行为写的假元素；各平台实际能不能出声要在浏览器里看。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCustomAppAudio, customAppPlaysSound, type CustomAppAudioElement } from './hostAudio';
import { AUDIO_MAX_CHANNELS } from './limits';

class FakeAudio {
  src = '';
  loop = false;
  volume = 1;
  paused = true;
  error = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onpause: (() => void) | null = null;
  /** 这个元素拒绝播放（浏览器不放行、数据坏了）。 */
  refuse = false;
  play() {
    if (this.refuse || this.src.includes('broken')) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.onpause?.();
  }
  load() {}
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  /** 播到结尾。循环的不会结束。 */
  end() {
    if (this.loop) return;
    this.paused = true;
    this.onended?.();
  }
}

const setup = () => {
  const elements = Array.from({ length: AUDIO_MAX_CHANNELS + 1 }, () => new FakeAudio());
  const audio = createCustomAppAudio(elements as unknown as CustomAppAudioElement[]);
  const [speech, ...channels] = elements;
  return { audio, speech, channels };
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
/** 校验过的一段声音（hostApi.ts 交过来的形状）。 */
const sound = (type = 'audio/wav') => ({ type, bytes: new Uint8Array([1, 2, 3]) });

afterEach(() => vi.restoreAllMocks());

describe('打开时要不要解锁', () => {
  it('申请了 speech 或 audio 的才解锁；不出声的 App 不放那一下静音', () => {
    expect(customAppPlaysSound(['speech'])).toBe(true);
    expect(customAppPlaysSound(['characters', 'audio'])).toBe(true);
    expect(customAppPlaysSound([])).toBe(false);
    expect(customAppPlaysSound(['characters', 'model', 'vision', 'images.pick', 'write'])).toBe(false);
  });
});

describe('朗读', () => {
  it('播完才返回', async () => {
    const { audio, speech } = setup();
    let done = false;
    const pending = audio.speak('data:audio/mpeg;base64,AAAA').then(() => { done = true; });
    await tick();
    expect(speech.paused).toBe(false);
    expect(done).toBe(false);
    speech.end();
    await pending;
    expect(done).toBe(true);
  });

  it('新的一段开始时停掉上一段，上一段照常返回', async () => {
    const { audio, speech } = setup();
    const first = audio.speak('data:audio/mpeg;base64,AAAA');
    await tick();
    const second = audio.speak('data:audio/mpeg;base64,BBBB');
    await expect(first).resolves.toBeUndefined();
    await tick();
    expect(speech.src).toBe('data:audio/mpeg;base64,BBBB');
    audio.stopSpeech();
    await expect(second).resolves.toBeUndefined();
    expect(speech.paused).toBe(true);
  });

  it('播不出来报 unavailable', async () => {
    const { audio } = setup();
    await expect(audio.speak('data:audio/mpeg;base64,broken')).rejects.toThrow('unavailable');
  });
});

describe('App 自带的声音', () => {
  it('每路一个编号，按编号停一路，不给编号停全部', async () => {
    const { audio, channels } = setup();
    const a = await audio.play(sound(), { volume: 0.3, loop: true });
    const b = await audio.play(sound(), { volume: 1, loop: false });
    expect(a).not.toBe(b);
    expect(channels[0]).toMatchObject({ paused: false, loop: true, volume: 0.3 });
    audio.stop(a);
    expect(channels[0].paused).toBe(true);
    expect(channels[1].paused).toBe(false);
    audio.stop();
    expect(channels[1].paused).toBe(true);
  });

  it('同时最多几路，满了报 busy；播完的那一路空出来', async () => {
    const { audio, channels } = setup();
    for (let i = 0; i < AUDIO_MAX_CHANNELS; i++) await audio.play(sound(), { volume: 1, loop: false });
    await expect(audio.play(sound(), { volume: 1, loop: false })).rejects.toThrow('busy');
    channels[2].end();
    await expect(audio.play(sound(), { volume: 1, loop: false })).resolves.toBeTypeOf('number');
  });

  it('播不出来报 unavailable，那一路不占着', async () => {
    const { audio, channels } = setup();
    channels[0].refuse = true;
    await expect(audio.play(sound(), { volume: 1, loop: false })).rejects.toThrow('unavailable');
    channels[0].refuse = false;
    for (let i = 0; i < AUDIO_MAX_CHANNELS; i++) await audio.play(sound(), { volume: 1, loop: false });
  });
});

describe('交给 <audio> 的地址', () => {
  it('是宿主用自己定的类型生成的 blob 地址，不是 App 给的字符串；停掉、播完、播不出来、App 关掉时都释放', async () => {
    const created: Blob[] = [];
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      created.push(blob as Blob);
      return `blob:sound-${created.length}`;
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { audio, channels } = setup();

    const stopped = await audio.play(sound('audio/mpeg'), { volume: 1, loop: true });
    expect(channels[0].src).toBe('blob:sound-1');
    expect(created[0].type).toBe('audio/mpeg');
    expect([...new Uint8Array(await created[0].arrayBuffer())]).toEqual([1, 2, 3]);
    audio.stop(stopped);
    expect(revoke).toHaveBeenLastCalledWith('blob:sound-1');

    await audio.play(sound(), { volume: 1, loop: false });
    channels[0].end();
    expect(revoke).toHaveBeenLastCalledWith('blob:sound-2');

    channels[0].refuse = true;
    await expect(audio.play(sound(), { volume: 1, loop: false })).rejects.toThrow('unavailable');
    expect(revoke).toHaveBeenLastCalledWith('blob:sound-3');
    channels[0].refuse = false;

    await audio.play(sound(), { volume: 1, loop: true });
    audio.dispose();
    expect(revoke).toHaveBeenLastCalledWith('blob:sound-4');
    expect(create).toHaveBeenCalledTimes(4);
    expect(revoke).toHaveBeenCalledTimes(4);
  });
});

describe('App 关掉', () => {
  it('循环播放的声音和朗读都停掉，循环也关掉，什么都不留着响', async () => {
    const { audio, speech, channels } = setup();
    await audio.play(sound(), { volume: 1, loop: true });
    await audio.play(sound(), { volume: 1, loop: true });
    const speaking = audio.speak('data:audio/mpeg;base64,CCCC');
    await tick();
    audio.dispose();
    await expect(speaking).resolves.toBeUndefined();
    for (const element of [speech, ...channels]) {
      expect(element.paused).toBe(true);
      expect(element.loop).toBe(false);
    }
  });

  it('关掉之后再要播一律不出声', async () => {
    const { audio, speech, channels } = setup();
    audio.dispose();
    await expect(audio.play(sound(), { volume: 1, loop: true })).rejects.toThrow('unavailable');
    await expect(audio.speak('data:audio/mpeg;base64,AAAA')).resolves.toBeUndefined();
    expect([speech, ...channels].every((element) => element.paused)).toBe(true);
  });

  it('开播的过程中关掉：那一路开播后立刻停掉', async () => {
    const { audio, channels } = setup();
    const pending = audio.play(sound(), { volume: 1, loop: true });
    audio.dispose();
    await expect(pending).rejects.toThrow('unavailable');
    expect(channels[0].paused).toBe(true);
  });
});
