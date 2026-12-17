// 宿主替自定义 App 播声音：朗读播完才返回、新的一段停掉上一段、同时最多几路、App 关掉后什么都不留着响。
// 真的 <audio> 在 node 里没有，这里用一个照着浏览器行为写的假元素；各平台实际能不能出声要在浏览器里看。
import { describe, expect, it } from 'vitest';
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
  play() {
    if (this.src.includes('broken')) return Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }));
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
    const a = await audio.play('data:audio/wav;base64,AAAA', { volume: 0.3, loop: true });
    const b = await audio.play('data:audio/wav;base64,BBBB', { volume: 1, loop: false });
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
    for (let i = 0; i < AUDIO_MAX_CHANNELS; i++) await audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: false });
    await expect(audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: false })).rejects.toThrow('busy');
    channels[2].end();
    await expect(audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: false })).resolves.toBeTypeOf('number');
  });

  it('播不出来报 unavailable，那一路不占着', async () => {
    const { audio } = setup();
    await expect(audio.play('data:audio/wav;base64,broken', { volume: 1, loop: false })).rejects.toThrow('unavailable');
    for (let i = 0; i < AUDIO_MAX_CHANNELS; i++) await audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: false });
  });
});

describe('App 关掉', () => {
  it('循环播放的声音和朗读都停掉，循环也关掉，什么都不留着响', async () => {
    const { audio, speech, channels } = setup();
    await audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: true });
    await audio.play('data:audio/wav;base64,BBBB', { volume: 1, loop: true });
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
    await expect(audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: true })).rejects.toThrow('unavailable');
    await expect(audio.speak('data:audio/mpeg;base64,AAAA')).resolves.toBeUndefined();
    expect([speech, ...channels].every((element) => element.paused)).toBe(true);
  });

  it('开播的过程中关掉：那一路开播后立刻停掉', async () => {
    const { audio, channels } = setup();
    const pending = audio.play('data:audio/wav;base64,AAAA', { volume: 1, loop: true });
    audio.dispose();
    await expect(pending).rejects.toThrow('unavailable');
    expect(channels[0].paused).toBe(true);
  });
});
