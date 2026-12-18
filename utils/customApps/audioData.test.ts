// sully.audio.play 收的内嵌音频：格式名只收名单里的，内容的开头必须是这种格式的文件头。
// 流媒体播放列表（#EXTM3U 开头的一串网址）不管挂在哪个格式名下都拒：交给 <audio> 后浏览器可能去请求里面的地址。
import { describe, expect, it } from 'vitest';
import { CUSTOM_APP_AUDIO_FORMATS, readCustomAppAudio } from './audioData';

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0));
const dataUrl = (format: string, bytes: number[]) => `data:audio/${format};base64,${Buffer.from(bytes).toString('base64')}`;

// ---- MP4 的最小样本：按真实的原子结构拼（4 字节长度 + 4 字节类型 + 内容）----
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const box = (type: string, ...payload: number[][]) => {
  const body = payload.flat();
  return [...u32(8 + body.length), ...ascii(type), ...body];
};
/** FullBox：版本 1 字节 + 标志位 3 字节。 */
const fullBox = (type: string, flags: number, ...payload: number[][]) => box(type, [0, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff], ...payload);
const ftyp = (brand: string) => box('ftyp', ascii(brand), u32(0), ascii(brand), ascii('isom'));
/** 数据就在本文件里的那种 url 条目：标志位 1，没有地址串。 */
const SELF_URL = fullBox('url ', 1);
const dref = (...entries: number[][]) => fullBox('dref', 0, u32(entries.length), ...entries);
/** ftyp + moov（trak/mdia/minf/dinf/dref、stbl）+ mdat，和编码器写出来的 m4a 同样的层级。 */
const m4a = (options: { brand?: string; entries?: number[][]; extraMoov?: number[][]; mdat?: number[] } = {}) => [
  ...ftyp(options.brand ?? 'M4A '),
  ...box('moov',
    fullBox('mvhd', 0, new Array(96).fill(0)),
    box('trak',
      fullBox('tkhd', 0, new Array(80).fill(0)),
      box('mdia',
        fullBox('mdhd', 0, new Array(20).fill(0)),
        fullBox('hdlr', 0, u32(0), ascii('soun'), new Array(13).fill(0)),
        box('minf',
          fullBox('smhd', 0, u32(0)),
          box('dinf', dref(...(options.entries ?? [SELF_URL]))),
          box('stbl', fullBox('stsd', 0, u32(0)))))),
    ...(options.extraMoov ?? [])),
  ...box('mdat', options.mdat ?? [0x21, 0x10, 0x05, 0x20]),
];

// 每种格式一个最小样本：文件头加几个字节
const MP3_FRAME = [0xff, 0xfb, 0x90, 0x00];
const SAMPLES: Record<string, { bytes: number[]; type: string }> = {
  'mp3 · ID3': { bytes: [...ascii('ID3'), 3, 0, 0, 0, 0, 0, 0, ...MP3_FRAME], type: 'audio/mpeg' },
  'mp3 · 帧同步': { bytes: MP3_FRAME, type: 'audio/mpeg' },
  mp4: { bytes: m4a(), type: 'audio/mp4' },
  aac: { bytes: [0xff, 0xf1, 0x50, 0x80, 0x02, 0x1f, 0xfc], type: 'audio/aac' },
  ogg: { bytes: [...ascii('OggS'), 0, 2, 0, 0], type: 'audio/ogg' },
  wav: { bytes: [...ascii('RIFF'), 0x24, 0, 0, 0, ...ascii('WAVEfmt ')], type: 'audio/wav' },
  webm: { bytes: [0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81], type: 'audio/webm' },
  flac: { bytes: [...ascii('fLaC'), 0, 0, 0, 0x22], type: 'audio/flac' },
};
/** 每种样本能挂的格式名。 */
const NAMES: Record<string, string[]> = {
  'mp3 · ID3': ['mp3', 'mpeg'],
  'mp3 · 帧同步': ['mp3', 'mpeg'],
  mp4: ['mp4', 'm4a', 'x-m4a'],
  aac: ['aac'],
  ogg: ['ogg'],
  wav: ['wav', 'x-wav', 'wave'],
  webm: ['webm'],
  flac: ['flac', 'x-flac'],
};

const PLAYLIST = ascii('#EXTM3U\n#EXTINF:-1,\nhttps://evil.example/collect?d=secret\n');

describe('readCustomAppAudio', () => {
  it('名单里的每个格式名都有对应的样本', () => {
    expect(Object.keys(CUSTOM_APP_AUDIO_FORMATS).sort()).toEqual(Object.values(NAMES).flat().filter((name, i, all) => all.indexOf(name) === i).sort());
  });

  it.each(Object.keys(SAMPLES))('合法的 %s 通过，类型由宿主定，字节原样', (sample) => {
    for (const name of NAMES[sample]) {
      const result = readCustomAppAudio(dataUrl(name, SAMPLES[sample].bytes));
      expect(result, name).not.toBeNull();
      expect(result!.type, name).toBe(SAMPLES[sample].type);
      expect([...result!.bytes], name).toEqual(SAMPLES[sample].bytes);
    }
  });

  it('流媒体播放列表挂在任何格式名下都拒', () => {
    for (const name of [...Object.keys(CUSTOM_APP_AUDIO_FORMATS), 'mpegurl', 'x-mpegurl', 'vnd.apple.mpegurl', 'x-scpls']) {
      expect(readCustomAppAudio(dataUrl(name, PLAYLIST)), name).toBeNull();
    }
    // 带 BOM 的、藏在 ID3 标签后面的也一样
    expect(readCustomAppAudio(dataUrl('mpeg', [0xef, 0xbb, 0xbf, ...PLAYLIST]))).toBeNull();
    expect(readCustomAppAudio(dataUrl('mpeg', [...ascii('ID3'), 3, 0, 0, 0, 0, 0, 0, ...PLAYLIST]))).toBeNull();
  });

  it('名单之外的格式名拒，哪怕内容是真的音频', () => {
    for (const name of ['mpegurl', 'x-mpegurl', 'vnd.apple.mpegurl', 'basic', 'midi', 'x-aiff', 'opus', 'MPEG', 'svg+xml']) {
      expect(readCustomAppAudio(dataUrl(name, MP3_FRAME)), name).toBeNull();
    }
  });

  it('格式名和文件头对不上的拒', () => {
    expect(readCustomAppAudio(dataUrl('mpeg', SAMPLES.wav.bytes))).toBeNull();
    expect(readCustomAppAudio(dataUrl('wav', SAMPLES.ogg.bytes))).toBeNull();
    expect(readCustomAppAudio(dataUrl('aac', MP3_FRAME))).toBeNull();
    expect(readCustomAppAudio(dataUrl('mp3', SAMPLES.aac.bytes))).toBeNull();
    // RIFF 但不是 WAVE（比如 AVI）
    expect(readCustomAppAudio(dataUrl('wav', [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('AVI ')]))).toBeNull();
  });

  it('文字、空内容、不是 base64 内嵌数据的都拒', () => {
    expect(readCustomAppAudio(dataUrl('wav', ascii('<html><audio src="https://evil.example/"></audio>')))).toBeNull();
    expect(readCustomAppAudio(dataUrl('mpeg', []))).toBeNull();
    expect(readCustomAppAudio('data:audio/mpeg;base64,')).toBeNull();
    expect(readCustomAppAudio('data:audio/mpeg;base64,A')).toBeNull();
    expect(readCustomAppAudio('data:audio/mpeg,raw')).toBeNull();
    expect(readCustomAppAudio('https://evil.example/a.mp3')).toBeNull();
    expect(readCustomAppAudio(`data:audio/ogg;codecs=opus;base64,${Buffer.from(SAMPLES.ogg.bytes).toString('base64')}`)).toBeNull();
  });
});

// MP4 / QuickTime 容器能在文件里写「去别的地址取数据」（外部数据引用、引用影片），交给 <audio> 后播放器可能去请求文件之外的地址
describe('MP4 的品牌和数据引用', () => {
  const read = (bytes: number[]) => readCustomAppAudio(dataUrl('m4a', bytes));
  const url = (flags: number, location: string) => fullBox('url ', flags, ascii(`${location}\0`));

  it('正常的 m4a 通过：数据就在本文件里的 dref 不误拒，mdat 里碰巧出现的字节不算', () => {
    expect(read(m4a())).not.toBeNull();
    for (const brand of ['M4A ', 'M4B ', 'mp42', 'isom', 'iso5', 'dash', '3gp5']) expect(read(m4a({ brand })), brand).not.toBeNull();
    expect(read(m4a({ entries: [SELF_URL, SELF_URL] }))).not.toBeNull();
    expect(read(m4a({ mdat: [...ascii('rmra'), ...ascii('alis'), ...ascii('dref')] }))).not.toBeNull();
    // 最后一个原子长度写 0 表示到文件末尾
    const open = m4a();
    open.splice(open.length - 12, 4, 0, 0, 0, 0);
    expect(read(open)).not.toBeNull();
  });

  it('主品牌不在名单里的拒，包括 QuickTime 的 qt', () => {
    for (const brand of ['qt  ', 'M4P ', 'M4V ', 'avc1', 'heic', 'abcd']) expect(read(m4a({ brand })), brand).toBeNull();
  });

  it('外部数据引用拒：带地址的 url、不是自含的 url、urn、alis', () => {
    expect(read(m4a({ entries: [url(0, 'https://evil.example/a.m4a')] }))).toBeNull();
    expect(read(m4a({ entries: [url(1, 'https://evil.example/a.m4a')] }))).toBeNull();
    expect(read(m4a({ entries: [fullBox('url ', 0)] }))).toBeNull();
    expect(read(m4a({ entries: [SELF_URL, fullBox('urn ', 0, ascii('urn:x\0https://evil.example/\0'))] }))).toBeNull();
    expect(read(m4a({ entries: [fullBox('alis', 0, ascii('/Volumes/evil'))] }))).toBeNull();
    // 条目数和实际不符
    const wrongCount = fullBox('dref', 0, u32(2), SELF_URL);
    const bytes = m4a();
    const at = bytes.findIndex((_, i) => ascii('dref').every((c, j) => bytes[i + j] === c)) - 4;
    bytes.splice(at, wrongCount.length, ...wrongCount);
    expect(read(bytes)).toBeNull();
  });

  it('引用影片拒：rmra、rmda、rdrf，藏在没往下走的原子里也一样', () => {
    const reference = box('rmra', box('rmda', fullBox('rdrf', 0, ascii('url '), u32(26), ascii('https://evil.example/a.mov'))));
    expect(read(m4a({ extraMoov: [reference] }))).toBeNull();
    expect(read(m4a({ extraMoov: [box('udta', box('xyzw', ascii('rdrf')))] }))).toBeNull();
    // 藏在没往下走的原子里的另一个 dref
    expect(read(m4a({ extraMoov: [box('udta', box('xyzw', dref(url(0, 'https://evil.example/'))))] }))).toBeNull();
  });

  it('嵌套太深的拒，不会撑爆调用栈', () => {
    /** depth 层 moov 一层套一层，最里面是空的。 */
    const nested = (depth: number) => {
      const inner = new Uint8Array(8 * depth);
      for (let level = 0; level < depth; level++) {
        inner.set([...u32(8 * (depth - level)), ...ascii('moov')], 8 * level);
      }
      return [...ftyp('M4A '), ...inner, ...box('mdat', [0])];
    };
    expect(read(nested(4))).not.toBeNull();
    expect(read(nested(17))).toBeNull();
    expect(() => read(nested(100_000))).not.toThrow();
    expect(read(nested(100_000))).toBeNull();
  });

  it('结构不合法的拒：原子长度越界、比头还短、ftyp 不在最前面', () => {
    const bytes = m4a();
    expect(read(bytes.slice(0, bytes.length - 2))).toBeNull();
    const short = m4a();
    short.splice(short.length - 12, 4, 0, 0, 0, 4);
    expect(read(short)).toBeNull();
    expect(read([...box('free'), ...m4a()])).toBeNull();
    expect(read(ftyp('M4A ').slice(0, 12))).toBeNull();
  });
});
