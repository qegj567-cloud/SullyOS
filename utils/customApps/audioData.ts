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

const HEADER_CHECKS: Record<AudioContainer, (bytes: Uint8Array) => boolean> = {
  mpeg: isMpeg,
  mp4: (bytes) => startsWith(bytes, 4, 'ftyp'),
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
