// sully.audio.play 收的内嵌音频。设计见 docs/custom-apps.md「App 自带的声音」。
//
// 这段数据要交给宿主页面里的 <audio> 播放，宿主页面没有内容策略。格式名要是由 App 随便写，
// data:audio/mpegurl 这类流媒体播放列表（内容是一串网址）也能交进来，浏览器可能去请求里面的地址，App 就借此把数据发了出去。
// 所以格式名只收下面这张名单，内容的开头必须是对应格式的文件头；播放时用宿主自己定的类型生成 blob 地址（hostAudio.ts），
// 浏览器看到的类型不由 App 给的字符串决定。格式名和文件头对不上的一律拒。

type AudioContainer = 'mpeg' | 'mp4' | 'aac' | 'ogg' | 'wav' | 'webm' | 'flac';

/** 收的格式名（data:audio/<格式名>;base64,…）→ 容器。x-m4a、x-flac 是一些系统读文件时给的写法。 */
export const CUSTOM_APP_AUDIO_FORMATS: Readonly<Record<string, AudioContainer>> = {
  mp3: 'mpeg', mpeg: 'mpeg',
  mp4: 'mp4', m4a: 'mp4', 'x-m4a': 'mp4',
  aac: 'aac',
  ogg: 'ogg',
  wav: 'wav', 'x-wav': 'wav', wave: 'wav',
  webm: 'webm',
  flac: 'flac', 'x-flac': 'flac',
};

/** 交给 <audio> 时用的类型，由宿主定。 */
const CONTAINER_TYPES: Record<AudioContainer, string> = {
  mpeg: 'audio/mpeg', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', flac: 'audio/flac',
};

const startsWith = (bytes: Uint8Array, at: number, ascii: string) =>
  bytes.length >= at + ascii.length && Array.from(ascii).every((char, i) => bytes[at + i] === char.charCodeAt(0));

/** MPEG 音频的帧头：11 位同步位，版本和层都不是保留值（层为 0 的是 ADTS）。 */
const mpegFrameAt = (bytes: Uint8Array, at: number) =>
  bytes.length >= at + 2 && bytes[at] === 0xff && (bytes[at + 1] & 0xe0) === 0xe0 && (bytes[at + 1] & 0x18) !== 0x08 && (bytes[at + 1] & 0x06) !== 0;

/** 开头是 ID3 标签的，跳过整个标签（大小是 4 个 7 位的字节，带页脚再加 10）后必须紧接着一个 MPEG 帧头。 */
function isMpeg(bytes: Uint8Array): boolean {
  if (!startsWith(bytes, 0, 'ID3')) return mpegFrameAt(bytes, 0);
  if (bytes.length < 10) return false;
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  return mpegFrameAt(bytes, 10 + size + (bytes[5] & 0x10 ? 10 : 0));
}

// ---- MP4 ----
// MP4 / QuickTime 容器能在文件里写「去别的地址取数据」：dref 里带地址的数据引用、QuickTime 的引用影片（rmra/rmda/rdrf）、
// Mac 的别名记录（alis）。交给 <audio> 后播放器可能去请求文件之外的地址，没过审的包不允许有任何联网通道，所以出现就拒。

/**
 * ftyp 主品牌的名单：M4A / M4B 是 iTunes 的音频和有声书，mp41 / mp42 是 MP4 文件格式（ISO/IEC 14496-14），
 * isom、iso2、iso5、iso6 是 ISO 基础媒体文件格式（ISO/IEC 14496-12），dash 是 MPEG-DASH 分段，3gp4～3gp6 是 3GPP（TS 26.244）。
 * QuickTime 的 qt 不收：引用影片、别名这些外部引用都是它的写法。
 */
const MP4_BRANDS: ReadonlySet<string> = new Set(['M4A ', 'M4B ', 'mp41', 'mp42', 'isom', 'iso2', 'iso5', 'iso6', 'dash', '3gp4', '3gp5', '3gp6']);
/** 里面直接就是子原子的容器，往下走一遍核对长度、找 dref。 */
const MP4_CONTAINERS: ReadonlySet<string> = new Set(['moov', 'trak', 'mdia', 'minf', 'dinf', 'stbl', 'edts', 'udta', 'mvex', 'moof', 'traf', 'mfra']);
/** 引用影片和外部引用的原子类型：除了 mdat 的内容，文件里任何位置出现这几个字节就拒。 */
const MP4_REFERENCE_TYPES = ['rmra', 'rmda', 'rdrf', 'alis', 'urn '];

/** 往下走的嵌套层数上限。正常的音频 MP4 不到十层（moov/trak/mdia/minf/dinf/dref/url）；不设上限的话，层层嵌套的文件会撑爆调用栈。 */
const MP4_MAX_DEPTH = 16;

const uint32 = (bytes: Uint8Array, at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
const fourCC = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);

/**
 * 依次读 [start, end) 里的原子，交给 visit（类型、原子起点、内容起点、终点、所在层数）；长度越界、比头还短返回 false。
 * 长度 0 表示到末尾，只在顶层（depth 为 0）认；长度 1 表示后面跟 64 位长度。嵌套超过 MP4_MAX_DEPTH 层返回 false。
 */
function walkMp4Boxes(bytes: Uint8Array, start: number, end: number, depth: number, visit: (type: string, box: number, body: number, boxEnd: number, depth: number) => boolean): boolean {
  if (depth > MP4_MAX_DEPTH) return false;
  const topLevel = depth === 0;
  let at = start;
  while (at < end) {
    if (end - at < 8) return false;
    let size = uint32(bytes, at);
    let header = 8;
    if (size === 1) {
      if (end - at < 16) return false;
      size = uint32(bytes, at + 8) * 2 ** 32 + uint32(bytes, at + 12);
      header = 16;
    } else if (size === 0) {
      if (!topLevel) return false;
      size = end - at;
    }
    if (size < header || size > end - at) return false;
    if (!visit(fourCC(bytes, at + 4), at, at + header, at + size, depth)) return false;
    at += size;
  }
  return true;
}

/**
 * 核对一个 MP4：ftyp 在最前面且主品牌在名单里；原子结构合法；dref 里只有「数据就在本文件里」的 url 条目
 * （标志位 1、没有地址串，整条正好 12 字节）；除了 mdat 的内容，文件里不出现引用类的原子类型，也没有没走到的 dref。
 * 后两条是逐字节扫的，不靠认全所有容器：藏在没往下走的原子里的也找得到；元数据里碰巧有这几个字节的会被多拒。
 */
function isPlainMp4(bytes: Uint8Array): boolean {
  if (!startsWith(bytes, 4, 'ftyp') || uint32(bytes, 0) < 16 || !MP4_BRANDS.has(fourCC(bytes, 8))) return false;
  const mdats: Array<[number, number]> = [];
  const checkedDrefs = new Set<number>();
  const visit = (type: string, box: number, body: number, end: number, depth: number): boolean => {
    if (MP4_CONTAINERS.has(type)) return walkMp4Boxes(bytes, body, end, depth + 1, visit);
    // meta 是 FullBox，子原子在版本和标志位之后
    if (type === 'meta') return end - body >= 4 && walkMp4Boxes(bytes, body + 4, end, depth + 1, visit);
    if (type !== 'dref') return true;
    checkedDrefs.add(box + 4);
    if (end - body < 8) return false;
    let entries = 0;
    const selfContained = walkMp4Boxes(bytes, body + 8, end, depth + 1, (entry, entryBox, entryBody, entryEnd) => {
      entries++;
      return entry === 'url ' && entryEnd - entryBox === 12 && entryBody === entryBox + 8 && (bytes[entryBody + 3] & 1) === 1;
    });
    return selfContained && entries === uint32(bytes, body + 4);
  };
  // 只有顶层的 mdat 是音频数据，扫描时跳过它的内容；按先后顺序记，扫到时直接跳到它后面
  const topLevel = walkMp4Boxes(bytes, 0, bytes.length, 0, (type, box, body, end, depth) => {
    if (type !== 'mdat') return visit(type, box, body, end, depth);
    mdats.push([body, end]);
    return true;
  });
  if (!topLevel) return false;
  let next = 0;
  for (let at = 0; at + 4 <= bytes.length; at++) {
    if (next < mdats.length && at >= mdats[next][0]) {
      at = mdats[next++][1] - 1;
      continue;
    }
    const type = fourCC(bytes, at);
    if (MP4_REFERENCE_TYPES.includes(type) || (type === 'dref' && !checkedDrefs.has(at))) return false;
  }
  return true;
}

const HEADER_CHECKS: Record<AudioContainer, (bytes: Uint8Array) => boolean> = {
  mpeg: isMpeg,
  mp4: isPlainMp4,
  // ADTS：12 位同步位，层为 0
  aac: (bytes) => bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0,
  ogg: (bytes) => startsWith(bytes, 0, 'OggS'),
  wav: (bytes) => startsWith(bytes, 0, 'RIFF') && startsWith(bytes, 8, 'WAVE'),
  webm: (bytes) => bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3,
  flac: (bytes) => startsWith(bytes, 0, 'fLaC'),
};

const AUDIO_DATA_URL = /^data:audio\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/;

/** 校验过的一段声音：宿主定的类型和解出来的字节。 */
export interface CustomAppAudioData {
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** 读 App 给的内嵌音频。格式名不在名单里、不是 base64、文件头和格式名对不上（包括文字和播放列表）都返回 null。 */
export function readCustomAppAudio(dataUrl: string): CustomAppAudioData | null {
  const match = AUDIO_DATA_URL.exec(dataUrl);
  const container = match && Object.prototype.hasOwnProperty.call(CUSTOM_APP_AUDIO_FORMATS, match[1]) ? CUSTOM_APP_AUDIO_FORMATS[match[1]] : undefined;
  if (!match || !container) return null;
  let binary: string;
  try {
    binary = atob(match[2]);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return HEADER_CHECKS[container](bytes) ? { type: CONTAINER_TYPES[container], bytes } : null;
}
