/**
 * 全局音乐播放上下文
 *
 * 让音乐在 App 间切换、锁屏、甚至后台退出时都能继续播放：
 *   1. <audio> 元素挂在 Provider 上，不随 MusicApp 卸载销毁。
 *   2. 播放队列、进度、用户 cookie/配置 全部在 Context 中。
 *   3. 用户空间负责持久化账号配置、专辑与播放队列。
 *   4. Media Session API 暴露锁屏控件 (Android/iOS 原生通知栏也能控制)。
 */
import React, {
  createContext, useCallback, useContext, useEffect,
  useMemo, useRef, useState, useSyncExternalStore,
} from 'react';
import { cachedCall as _cachedCall, invalidate as _invalidateCache, clearAll as _clearAllCache } from '../utils/musicCache';
import { DB } from '../utils/db';
import { getProxyWorkerUrl, DEFAULT_PROXY_WORKER, PROXY_WORKER_CHANGED_EVENT, isLegacyProxyWorkerUrl } from '../utils/proxyWorker';
import type { PostProcessMusicHooks } from '../utils/applyAssistantPostProcessing';
import { resolveRefToDataUrl } from '../utils/blobRef';
import { formatUnknownError } from '../utils/errorSelfCheck';
import { packageHas } from '../utils/iosPackage';
import { keepHiddenEntries } from '../utils/packageHiddenEntries';
import { readLocalTrackFile } from '../utils/localMusic';
import { changeMusicAlbum, LS_LOCAL_ALBUM_KEY, LS_STATE_KEY, readMusicAlbum, readMusicQueue, serializeMusicQueue } from '../utils/musicStorage';
import { flushLocalDocuments } from '../utils/localDocuments';

/* ───────────── 类型 ───────────── */
export type MusicQuality = 'standard' | 'higher' | 'exhigh' | 'lossless' | 'hires';

export interface MusicCfg {
  workerUrl: string;
  cookie: string;
  quality: MusicQuality;
}

export interface Song {
  id: number;
  name: string;
  artists: string;
  album: string;
  albumPic: string;
  duration: number;
  fee: number;
  // ── Local-source extensions (used for AI-generated songs from 写歌 App) ──
  /** True for songs not from netease — play them via blob from IndexedDB. */
  local?: boolean;
  /** IndexedDB key (under DB.assets) where the audio Blob lives. */
  localAssetKey?: string;
  /** 本地曲库里导入的文件（utils/localMusic.ts）。有它就是用户自己导入的音频，没有网易云 id。 */
  localFileId?: number;
  /** Optional MIME type — used to set <audio> source correctly. */
  localMimeType?: string;
  /** Cover gradient/color for songs without album art. */
  localCoverStyle?: string;
  /** Char ID(s) credited as co-author. */
  customAuthorCharIds?: string[];
  /** Raw lyric text (with [Verse]/[Chorus] markers OK) — for synced display. */
  localLyrics?: string;
  /** Manual timestamps (seconds) per visible lyric line — overrides auto distribution. */
  lyricLineTimings?: number[];
}

export interface LyricLine { t: number; text: string; }

export interface NeteaseProfile {
  userId: number;
  nickname: string;
  avatarUrl: string;
  signature?: string;
  backgroundUrl?: string;
  vipType?: number;
  province?: number;
  gender?: number;
  followeds?: number;
  follows?: number;
  eventCount?: number;
  playlistCount?: number;
}

/* ───────────── 默认 / 常量 ───────────── */
const LS_CFG_KEY = 'sully_music_cfg_v1';
// workerUrl 空串 = 跟随「设置 → 网络代理」的中心地址；非空 = 用户在播放器里手填的，
// 只在音乐这一处生效。存的是"跟不跟随"这个意图，不是当时中心地址的一份快照——
// 存快照的话事后分不清"用户敲的"和"当时抄的"，中心一改就留下打不通的幽灵地址。
export const MUSIC_DEFAULT_CFG: MusicCfg = {
  workerUrl: '',
  cookie: '',
  quality: 'exhigh',
};

/* ───────────── 工具 ───────────── */
const normalizeHost = (u: string): string => (u || '').trim().replace(/\/+$/, '');

/**
 * 音乐请求实际要打的地址。每次发请求现算，中心地址改了立刻生效。
 * @param central 只有 MusicProvider 传：它把中心地址放进了 state，好让界面在中心
 *                地址变化时重渲染；其余调用方省略，直接现读中心配置。
 */
export const resolveMusicWorkerUrl = (
  cfg?: Pick<MusicCfg, 'workerUrl'> | null,
  central?: string,
): string => normalizeHost(cfg?.workerUrl || '') || normalizeHost(central || '') || getProxyWorkerUrl();

// 存量迁移：把"其实是跟着中心走"的地址收敛成空串（= 跟随）。命中三种：
//   1. 已死的两个历史公共实例（sully-n.qegj567.workers.dev 国内超时、
//      sullymeow.ccwu213.cc 域名注册过期，2026-07 起 DNS 都解析不到）；
//   2. 当前的公共默认实例；
//   3. 跟当前中心地址一模一样的——老版本会把中心地址抄一份存进音乐配置。
// 只有跟以上都不同的地址才原样保留。读到需要改写时落盘一次。
const migrateWorkerUrl = (url: string | undefined): string => {
  const own = normalizeHost(url || '');
  if (!own) return '';
  const lower = own.toLowerCase();
  if (lower === normalizeHost(DEFAULT_PROXY_WORKER).toLowerCase()) return '';
  if (lower === normalizeHost(getProxyWorkerUrl()).toLowerCase()) return '';
  if (isLegacyProxyWorkerUrl(own)) return '';
  return own;
};

const loadCfg = (): MusicCfg => {
  try {
    const raw = localStorage.getItem(LS_CFG_KEY);
    if (!raw) return { ...MUSIC_DEFAULT_CFG };
    const cfg = { ...MUSIC_DEFAULT_CFG, ...JSON.parse(raw) };
    const migrated = migrateWorkerUrl(cfg.workerUrl);
    if (migrated !== cfg.workerUrl) {
      cfg.workerUrl = migrated;
      try { localStorage.setItem(LS_CFG_KEY, JSON.stringify(cfg)); } catch {}
    }
    return cfg;
  } catch { return { ...MUSIC_DEFAULT_CFG }; }
};

/**
 * 非 React 调用者（Proactive / activeMsgClient / prompt 构造层）读取当前 user 的
 * MusicCfg。读取用户空间的同步快照，不挂 Context。
 */
export const loadMusicCfgStandalone = (): MusicCfg => loadCfg();

/**
 * 实时播放快照 — 给 OSContext 主动消息流程读，避免 OSProvider 在 MusicProvider
 * 外层导致拿不到 useMusic()。MusicProvider mount 后会持续把当前播放状态写到这里。
 */
/**
 * 最近一次「一起听途中换歌」的记录 — 切歌本身不触发任何主动消息，
 * 只把信息留在这里，等 char 下一轮正常回复时经 prompt 注入"察觉"到换歌。
 */
export interface RecentTrackChange {
  previousSong: { id: number; name: string; artists: string };
  /** 换歌那一刻正在"一起听"的 char（只有这些 char 需要被提示） */
  charIds: string[];
  at: number;
}

export interface MusicPlaybackSnapshot {
  current: Song | null;
  playing: boolean;
  lyric: LyricLine[];
  activeLyricIdx: number;
  listeningTogetherWith: string[];
  cfg: MusicCfg;
  recentTrackChange?: RecentTrackChange | null;
}
let __musicPlaybackSnapshot: MusicPlaybackSnapshot | null = null;
// 展开一份副本：getter 形式的 activeLyricIdx 在取快照这一刻按实时进度算好并定住，
// 调用方之后隔着几次 await 再读，拿到的仍是发送那一刻的歌词行
export const loadMusicPlaybackSnapshot = (): MusicPlaybackSnapshot | null =>
  __musicPlaybackSnapshot ? { ...__musicPlaybackSnapshot } : null;

/**
 * 模块级 musicHooks 出口 — 给 ChatParser.MUSIC_ACTION 用的三个钩子打包成一个对象, 由
 * MusicProvider mount 后持续写入最新闭包. 让 useChatAI (本地 fetch 路径) 和
 * activeMsgRuntime (云端回复的冲刷) 都从这里取, 避免逻辑双份维护 / push 路径漏注入.
 * 行为细节见 chatParser.ts 的 MUSIC_ACTION 分支.
 */
let __musicHooks: PostProcessMusicHooks | null = null;
export const loadMusicHooks = (): PostProcessMusicHooks | null => __musicHooks;

const loadState = () => {
  let album: Song[];
  try { album = readMusicAlbum(); } catch (error) { console.warn('[Music] 专辑读取失败', error); album = []; }
  try {
    const state = readMusicQueue(album);
    return { ...(packageHas('neteaseMusic') ? state : withoutNeteaseSongs(state)), album, unreadable: false };
  } catch (error) {
    console.warn('[Music] 播放队列读取失败', error);
    // 出错的原串留给备份抢救，不能让切歌或页面初始化用空队列覆盖。
    return { queue: [] as Song[], idx: -1, album, unreadable: true };
  }
};

// iOS 包没有网易云音源（docs/ios-package.md）：备份带来的队列里的网易云歌只在内存里跳过，
// 存着的那份不改，导回网页版照常能续播。
const withoutNeteaseSongs = (state: { queue: Song[]; idx: number }) => {
  const current = state.queue[state.idx];
  const queue = state.queue.filter(s => s?.local);
  return { queue, idx: current ? queue.indexOf(current) : -1 };
};

/**
 * 角色能不能把这首收进自己的歌单。角色歌单按网易云歌曲 id 存、之后还会按 id 拉歌词，
 * 所以本地导入的文件和 iOS 包（没有网易云音源，见 docs/ios-package.md）都不提供。
 * 不知道在放哪首时按网页版原样放行。
 */
export const canAddSongToCharPlaylist = (song?: Song | null): boolean =>
  packageHas('neteaseMusic') && song?.localFileId == null;

const saveState = async (queue: Song[], idx: number, album: Song[]) => {
  const stored = localStorage.getItem(LS_STATE_KEY);
  if (queue.length === 0 && idx === -1 && !stored) return;
  const state = packageHas('neteaseMusic') ? { queue, idx } : withStoredNeteaseSongs(queue, idx);
  const next = serializeMusicQueue(state, album);
  if (next === stored) return;
  localStorage.setItem(LS_STATE_KEY, next);
  await flushLocalDocuments();
};

// iOS 包内存里的队列不含网易云歌（见 withoutNeteaseSongs）。写回时以存储里的队列为底，
// 网易云歌留在原位置，只把本地歌那几格换成现在的，回到网页版还能续播（docs/ios-package.md「数据往返无损」）。
const withStoredNeteaseSongs = (queue: Song[], idx: number) => {
  let stored: { queue?: unknown; idx?: unknown } | null = null;
  try { stored = JSON.parse(localStorage.getItem(LS_STATE_KEY) || 'null'); } catch { /* 存的那份读不了就按没有处理 */ }
  const storedQueue: Song[] = Array.isArray(stored?.queue) ? stored!.queue as Song[] : [];
  const merged = keepHiddenEntries(storedQueue, queue, s => !s?.local);
  // 正在放的是本地歌就指向它；没在放（网易云歌在 iOS 包里放不了）就保留存储里原来指向的那首网易云歌。
  const storedIdx = stored?.idx;
  const storedCurrent = typeof storedIdx === 'number' ? storedQueue[storedIdx] : undefined;
  const current = queue[idx] ?? (storedCurrent && !storedCurrent.local ? storedCurrent : undefined);
  return { queue: merged, idx: current ? merged.indexOf(current) : -1 };
};

export const parseLyric = (txt: string): LyricLine[] => {
  if (!txt) return [];
  const out: LyricLine[] = [];
  const re = /\[(\d+):(\d+)(?:\.(\d+))?\](.*)/;
  for (const line of txt.split(/\r?\n/)) {
    const m = re.exec(line); if (!m) continue;
    const mm = parseInt(m[1], 10), ss = parseInt(m[2], 10);
    const ms = m[3] ? parseInt(m[3].padEnd(3, '0').slice(0, 3), 10) : 0;
    const text = m[4].trim(); if (!text) continue;
    out.push({ t: mm * 60 + ss + ms / 1000, text });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
};

export const normalizeCookie = (raw: string): string => {
  const s = (raw || '').trim(); if (!s) return '';
  // 用户从浏览器开发者工具整段复制 Cookie 时可能包含多个键值对（如 "NMTID=xxx; MUSIC_U=yyy"），
  // 已含 MUSIC_U= 时原样保留（顺带保留 NMTID/__csrf），仅在裸填令牌值时补前缀。
  if (/(?:^|;\s*)MUSIC_U=/i.test(s)) return s;
  return `MUSIC_U=${s}`;
};

/**
 * 把网易云返回的 http:// 资源 URL 升级成 https://
 * 浏览器在 HTTPS 页面里加载 http:// 图片会抛 Mixed Content 警告、并强制升级请求，
 * 我们直接在映射层就升级，避免控制台噪音。
 * - 只处理明文 http:// 开头的；https / data / 相对路径保持原样
 * - 空/非字符串直接返回原值
 */
export const toHttps = (url: string): string => {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('http://')) return 'https://' + url.slice('http://'.length);
  return url;
};

/* ───────────── API ───────────── */
export const NETEASE_UNAVAILABLE_MESSAGE = '这个版本没有网易云音源';

// iOS 安装包不带网易云音源（非官方接口播放有版权的音乐，见 docs/ios-package.md）。
// 网易云请求都从 musicApi 出去，在这里一并拦下，缓存里的旧结果也不拿出来用。
const assertNeteaseAvailable = () => {
  if (!packageHas('neteaseMusic')) throw new Error(NETEASE_UNAVAILABLE_MESSAGE);
};

export const musicApi = {
  // 内部：真正打网络（不走缓存）
  async _raw(cfg: MusicCfg, path: string, body: any = {}) {
    assertNeteaseAvailable();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const cookie = normalizeCookie(cfg.cookie);
    if (cookie) headers['X-Netease-Cookie'] = cookie;
    const url = `${resolveMusicWorkerUrl(cfg)}/netease${path.startsWith('/') ? path : '/' + path}`;
    // 同一首歌的歌词请求由听歌房、角色上下文和播放器共用。超时要让共享请求
    // 失败并释放缓存占位，不能让所有角色一直等，也不能把中断的响应缓存成「无歌词」。
    const lyric = path === '/lyric' ? new AbortController() : undefined;
    const timer = lyric && setTimeout(() => lyric.abort(), 5_000);
    let res: Response;
    let j;
    try {
      res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body || {}), signal: lyric?.signal });
      j = await res.json().catch(error => {
        if (lyric?.signal.aborted) throw error;
        return {};
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (!res.ok) {
      // 兼容尚未更新的自建代理 Worker：detail 标明风控时转成可读提示，其余未知上游失败附带具体原因。
      const rawErr = formatUnknownError(j?.error ?? j?.message, '') || `HTTP ${res.status}`;
      const detail = typeof j?.detail === 'string' ? j.detail.trim() : '';
      if (/risk-control|code=-460|code=-7/i.test(detail)) {
        throw new Error('网易云接口触发风控，请稍后再试');
      }
      throw new Error(
        rawErr === 'netease upstream fetch failed (all sources)' && detail
          ? `${rawErr} (${detail})`
          : rawErr
      );
    }
    if (j?.code === -460 || j?.code === -7) {
      // 单上游旧版 Worker 可能将 HTTP 200 的风控报文直接透传；在此拦截抛错，避免污染本地缓存。
      throw new Error(j?.message || j?.msg || '网易云接口触发风控，请稍后再试');
    }
    return j;
  },
  // 对外：默认走 TTL 缓存 + in-flight 去重；无匹配规则的 path 会透传
  async call(cfg: MusicCfg, path: string, body: any = {}) {
    assertNeteaseAvailable();
    return _cachedCall(path, body, cfg.cookie, () => musicApi._raw(cfg, path, body));
  },
  search(cfg: MusicCfg, keyword: string, offset = 0) {
    return musicApi.call(cfg, '/search', { keyword, limit: 30, offset, type: 1 });
  },
  songUrl(cfg: MusicCfg, id: number) {
    return musicApi.call(cfg, '/song/url', { ids: [id], level: cfg.quality });
  },
  lyric(cfg: MusicCfg, id: number) {
    return musicApi.call(cfg, '/lyric', { id });
  },
  loginStatus(cfg: MusicCfg) {
    return musicApi.call(cfg, '/login/status', {});
  },
  userDetail(cfg: MusicCfg, uid: number) {
    return musicApi.call(cfg, '/user/detail', { uid });
  },
  userPlaylist(cfg: MusicCfg, uid: number) {
    return musicApi.call(cfg, '/user/playlist', { uid, limit: 60 });
  },
  userRecord(cfg: MusicCfg, uid: number, type = 1) {
    return musicApi.call(cfg, '/user/record', { uid, type });
  },
  userCloud(cfg: MusicCfg) {
    return musicApi.call(cfg, '/user/cloud', {});
  },
  userSubcount(cfg: MusicCfg) {
    return musicApi.call(cfg, '/user/subcount', {});
  },
  playlistDetail(cfg: MusicCfg, id: number) {
    return musicApi.call(cfg, '/playlist/detail', { id });
  },
  playlistTrackAll(cfg: MusicCfg, id: number, limit = 50, offset = 0) {
    return musicApi.call(cfg, '/playlist/track/all', { id, limit, offset });
  },
  recommendSongs(cfg: MusicCfg) {
    return musicApi.call(cfg, '/recommend/songs', {});
  },
  personalFm(cfg: MusicCfg) {
    return musicApi.call(cfg, '/personal_fm', {});
  },
  dailySignin(cfg: MusicCfg, type = 1) {
    return musicApi.call(cfg, '/daily_signin', { type });
  },
  toplist(cfg: MusicCfg) {
    return musicApi.call(cfg, '/toplist', {});
  },
  loginQrKey(cfg: MusicCfg) {
    return musicApi.call(cfg, '/login/qr/key', {});
  },
  loginQrCreate(cfg: MusicCfg, key: string) {
    return musicApi.call(cfg, '/login/qr/create', { key, qrimg: true });
  },
  loginQrCheck(cfg: MusicCfg, key: string) {
    return musicApi.call(cfg, '/login/qr/check', { key });
  },
  loginCellphone(cfg: MusicCfg, phone: string, captcha: string) {
    return musicApi.call(cfg, '/login/cellphone', { phone, captcha });
  },
  captchaSent(cfg: MusicCfg, phone: string) {
    return musicApi.call(cfg, '/captcha/sent', { phone });
  },
  logout(cfg: MusicCfg) {
    return musicApi.call(cfg, '/logout', {});
  },
};

/* ───────────── Context 定义 ───────────── */
type PlayMode = 'loop' | 'shuffle' | 'single';

interface MusicContextType {
  cfg: MusicCfg;
  setCfg: (next: MusicCfg) => Promise<boolean>;
  /** 当前真正在用的服务地址：cfg.workerUrl 留空时 = 中心代理地址 */
  effectiveWorkerUrl: string;

  // 播放队列 / 当前曲
  queue: Song[];
  setQueue: (next: Song[]) => void;
  idx: number;
  current: Song | null;

  // 播放状态（播放进度不在这里，见 useMusicProgress）
  playing: boolean;
  duration: number;
  loadingSong: boolean;

  // 歌词
  lyric: LyricLine[];
  tlyric: LyricLine[];

  // 用户
  profile: NeteaseProfile | null;
  profileLoading: boolean;
  setAccountViewOpen: (open: boolean) => void;
  likesStatus: 'loading' | 'ready' | 'error';
  retryAccount: () => void;

  // 操作
  playSong: (song: Song, opts?: { alsoSetQueue?: boolean; replaceQueue?: Song[]; startIdx?: number }) => Promise<void>;
  togglePlay: () => void;
  nextSong: () => void;
  prevSong: () => void;
  seek: (pct: number) => void;

  // 播放模式 & 喜欢
  playMode: PlayMode;
  setPlayMode: (m: PlayMode) => void;
  liked: boolean;
  toggleLike: () => Promise<boolean>;

  // 一起听 — 当前哪些 char 和 user 一起听（仅视觉状态，不影响播放）
  // 歌曲切换 / 结束时自动清空
  listeningTogetherWith: string[];
  addListeningPartner: (charId: string) => void;
  removeListeningPartner: (charId: string) => void;
  clearListeningPartners: () => void;
  /** 最近一次一起听途中换歌的记录（供 prompt 注入"察觉换歌"，不触发主动消息） */
  recentTrackChange: RecentTrackChange | null;

  // toast 转发 (解耦)
  toast: (msg: string, type?: 'info' | 'success' | 'error') => void;
  setToastHandler: (h: (msg: string, type?: 'info' | 'success' | 'error') => void) => void;

  // 「一起写的歌」专辑 — 从 写歌 App 同步过来的本地生成歌
  localAlbumSongs: Song[];
  addLocalSong: (song: Song, select?: boolean) => Promise<boolean>;
  removeLocalSong: (songId: number) => Promise<boolean>;
  /** 本地曲库删掉一个文件后调用：从队列里拿掉，正在放的就停下并释放 object URL。 */
  forgetLocalFile: (fileId: number) => void;
  // 实时重录状态 — 让音乐 App 即使在切到其他界面也能看到"正在重录"提示
  regeneratingId: number | null;
  regeneratingStatus: string;
  markRegenerating: (id: number | null, status?: string) => void;
}

const MusicContext = createContext<MusicContextType | undefined>(undefined);
// Animation consumers sample media time directly. Progress events must not
// re-render the entire desktop or route cross-origin audio through Web Audio.
export const SongClockContext = createContext<{
  track: number;
  playing: boolean;
  time: () => number;
  lyric: LyricLine[];
  duration: number;
  partners: string[];
} | null>(null);
export const MusicPreviewProvider = MusicContext.Provider;

// 播放进度单独一个订阅源。timeupdate 每秒约 4 次，进度若放在 MusicContext 的值里，
// 所有 useMusic() 的组件（包括只关心「当前播哪首」的彼方房间、写歌 App）都会跟着重渲染；
// 只有真要显示进度或当前歌词行的组件才用 useMusicProgress() 订阅。
interface MusicProgressStore {
  get: () => number;
  set: (seconds: number) => void;
  subscribe: (listener: () => void) => () => void;
}
const createMusicProgressStore = (): MusicProgressStore => {
  let seconds = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => seconds,
    set: next => {
      if (next === seconds) return;
      seconds = next;
      listeners.forEach(listener => listener());
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
};
// 没有 MusicProvider（预览、静态渲染）时进度恒为 0
const MusicProgressContext = createContext<MusicProgressStore>(createMusicProgressStore());

export const findActiveLyricIdx = (lyric: readonly LyricLine[], progress: number): number => {
  if (!lyric.length) return -1;
  let i = 0;
  for (let k = 0; k < lyric.length; k++) if (lyric[k].t <= progress) i = k; else break;
  return i;
};

export const useMusicProgress = (): { progress: number; activeLyricIdx: number } => {
  const store = useContext(MusicProgressContext);
  const progress = useSyncExternalStore(store.subscribe, store.get, store.get);
  const lyric = useContext(MusicContext)?.lyric;
  const activeLyricIdx = useMemo(() => findActiveLyricIdx(lyric || [], progress), [lyric, progress]);
  return { progress, activeLyricIdx };
};

/* ───────────── Provider ───────────── */
export const MusicProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // toast 转发
  const toastHandlerRef = useRef<(msg: string, type?: 'info' | 'success' | 'error') => void>(() => {});
  const toast = useCallback((msg: string, type: 'info' | 'success' | 'error' = 'info') => {
    try { toastHandlerRef.current(msg, type); } catch {}
  }, []);
  const setToastHandler = useCallback((h: (msg: string, type?: 'info' | 'success' | 'error') => void) => {
    toastHandlerRef.current = h;
  }, []);

  const [cfg, setCfgState] = useState<MusicCfg>(loadCfg);
  const setCfg = useCallback(async (next: MusicCfg) => {
    setCfgState(next);
    try {
      localStorage.setItem(LS_CFG_KEY, JSON.stringify(next));
      await flushLocalDocuments();
      return true;
    } catch (error) {
      console.warn('[Music] 音乐设置保存失败', error);
      setCfgState(loadCfg());
      toast('音乐设置未能保存，请先备份后重试。', 'error');
      return false;
    }
  }, [toast]);

  // 中心地址（设置 → 网络代理）。cfg.workerUrl 留空时用的就是它，进 state 是为了让
  // 设置页显示的"当前生效地址"能跟着变——请求那边不看这份，每次现读中心配置。
  const [centralWorkerUrl, setCentralWorkerUrl] = useState<string>(getProxyWorkerUrl);
  useEffect(() => {
    const onProxyChanged = () => {
      setCentralWorkerUrl(getProxyWorkerUrl());
      // 中心变了会带动存量迁移（存的地址正好等于新中心 → 收敛成"跟随"），重读一次。
      setCfgState(prev => {
        const next = loadCfg();
        return next.workerUrl === prev.workerUrl ? prev : next;
      });
    };
    window.addEventListener(PROXY_WORKER_CHANGED_EVENT, onProxyChanged);
    return () => window.removeEventListener(PROXY_WORKER_CHANGED_EVENT, onProxyChanged);
  }, []);

  const effectiveWorkerUrl = resolveMusicWorkerUrl(cfg, centralWorkerUrl);
  // 本页、其他页或保存失败回滚导致账号或代理切换时，都要丢弃旧响应。
  const lastSource = useRef({ cookie: cfg.cookie, effectiveWorkerUrl });
  useEffect(() => {
    if (lastSource.current.cookie === cfg.cookie && lastSource.current.effectiveWorkerUrl === effectiveWorkerUrl) return;
    lastSource.current = { cookie: cfg.cookie, effectiveWorkerUrl };
    _clearAllCache();
  }, [cfg.cookie, effectiveWorkerUrl]);

  // 只保留最新快照，避免换封面或换专辑后继续持有启动时的整套大图。
  const storedQueue = useRef<ReturnType<typeof loadState> | null>(null);
  if (!storedQueue.current) storedQueue.current = loadState();
  const [queue, setQueueState] = useState<Song[]>(storedQueue.current.queue);
  const [idx, setIdx] = useState<number>(storedQueue.current.idx);
  const current = idx >= 0 && idx < queue.length ? queue[idx] : null;

  // 「一起写的歌」本地专辑 — 由写歌 App 同步过来的 ACE-Step / MiniMax 出歌
  const [localAlbumSongs, setLocalAlbumSongs] = useState<Song[]>(storedQueue.current.album);
  const reloadLibrary = useCallback(() => {
    const next = loadState();
    storedQueue.current = next;
    setLocalAlbumSongs(next.album);
    setQueueState(next.queue);
    setIdx(next.idx);
  }, []);
  const updateAlbum = useCallback(async (songOrId: Song | number, select = false) => {
    try {
      await changeMusicAlbum(songOrId, select);
      reloadLibrary();
      return true;
    } catch (error) {
      console.warn('[Music] 专辑保存失败', error);
      reloadLibrary();
      return false;
    }
  }, [reloadLibrary]);
  const addLocalSong = useCallback((song: Song, select = false) => updateAlbum(song, select), [updateAlbum]);
  const removeLocalSong = useCallback((songId: number) => updateAlbum(songId), [updateAlbum]);

  // 重录状态 — 单个 id + 状态文案，跨 App 可见
  const [regeneratingId, setRegeneratingId] = useState<number | null>(null);
  const [regeneratingStatus, setRegeneratingStatus] = useState<string>('');
  const markRegenerating = useCallback((id: number | null, status: string = '') => {
    setRegeneratingId(id);
    setRegeneratingStatus(status);
  }, []);

  const setQueue = useCallback((next: Song[]) => {
    setQueueState(next);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === LS_CFG_KEY) setCfgState(loadCfg());
      if (e.key === null || e.key === LS_STATE_KEY || e.key === LS_LOCAL_ALBUM_KEY) reloadLibrary();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [reloadLibrary]);

  // 播放
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const progressStore = useMemo(createMusicProgressStore, []);
  const setProgress = progressStore.set;
  const [duration, setDuration] = useState(0);
  const [loadingSong, setLoadingSong] = useState(false);

  // 歌词
  const [lyric, setLyric] = useState<LyricLine[]>([]);
  const [tlyric, setTlyric] = useState<LyricLine[]>([]);

  // 初次加载、专辑提交和跨页通知都只读。避免将收到的旧快照再写回另一页。
  useEffect(() => {
    const stored = storedQueue.current;
    if (!stored || (stored.queue === queue && stored.idx === idx)) return;
    if (stored.unreadable) {
      toast('原播放队列无法读取，已保留原档，请先备份。', 'error');
      return;
    }
    storedQueue.current = { ...stored, queue, idx };
    void saveState(queue, idx, localAlbumSongs).catch(error => {
      console.warn('[Music] 播放队列保存失败', error);
      toast('播放队列未能保存，重新打开时可能恢复到上次的进度。', 'error');
    });
  }, [queue, idx, localAlbumSongs, toast]);

  // 用户信息
  const [accountViewOpen, setAccountViewOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retryAccount = () => {
    _invalidateCache('/login/status', cfg.cookie);
    _invalidateCache('/likelist', cfg.cookie);
    setAttempt(n => n + 1);
  };
  // 账号接口只依赖凭据和服务地址；切歌和调整音质无需重新读取。
  // iOS 包按未登录处理（docs/ios-package.md）：备份带来的凭据留在 cfg 里不动，只是不拿来用。
  const neteaseCookie = packageHas('neteaseMusic') ? cfg.cookie : '';
  const account = useMemo(() => ({ ...MUSIC_DEFAULT_CFG, cookie: neteaseCookie, workerUrl: effectiveWorkerUrl }),
    [neteaseCookie, effectiveWorkerUrl]);
  const [profileResult, setProfileResult] = useState<{ account: MusicCfg; value: NeteaseProfile | null } | null>(null);
  const [likesResult, setLikesResult] = useState<{ account: MusicCfg; ids: Set<number> | null } | null>(null);
  useEffect(() => {
    setProfileResult(null);
    setLikesResult(null);
    if (!accountViewOpen || !account.cookie) return;
    let active = true;
    musicApi.loginStatus(account).then(r => {
      const p = r?.data?.profile || r?.profile;
      if (active) setProfileResult({ account, value: p ? {
        userId: p.userId,
        nickname: p.nickname || '',
        avatarUrl: toHttps(p.avatarUrl || ''),
        signature: p.signature || '',
        backgroundUrl: toHttps(p.backgroundUrl || ''),
        vipType: p.vipType ?? 0,
        province: p.province,
        gender: p.gender,
        followeds: p.followeds,
        follows: p.follows,
        eventCount: p.eventCount,
        playlistCount: p.playlistCount,
      } : null });
    }).catch(() => { if (active) setProfileResult({ account, value: null }); });
    musicApi.call(account, '/likelist', {}).then(r => {
      const ids = r?.ids ?? r?.data?.ids;
      if (active) setLikesResult({ account, ids: Array.isArray(ids) ? new Set<number>(ids) : null });
    }).catch(() => { if (active) setLikesResult({ account, ids: null }); });
    return () => { active = false; };
  }, [accountViewOpen, account, attempt]);
  const profile = profileResult?.account === account ? profileResult.value : null;
  const profileLoading = !!account.cookie && profileResult?.account !== account;
  const likedSet = likesResult?.account === account ? likesResult.ids : undefined;
  const likesStatus = likedSet === undefined ? 'loading' : likedSet === null ? 'error' : 'ready';

  // 「喜欢」逻辑分两条路:
  //   - 网易云歌 → 走 likelist API
  //   - 本地歌 → 在 localAlbum 里就算喜欢，不在就不喜欢；toggle = add/remove
  const liked = !!current && (
    current.local
      ? localAlbumSongs.some(s => s.id === current.id)
      : !!likedSet?.has(current.id)
  );
  const toggleLike = useCallback(async () => {
    if (!current) return false;
    // ── 本地歌：toggle from album ──
    if (current.local) {
      const inAlbum = localAlbumSongs.some(s => s.id === current.id);
      const saved = await (inAlbum ? removeLocalSong(current.id) : addLocalSong(current));
      if (!saved) { toast('专辑未能保存，请先备份后重试。', 'error'); return false; }
      if (inAlbum) toast('已从「一起写的歌」移除', 'info');
      else toast('已加入「一起写的歌」', 'success');
      return true;
    }
    // ── 网易云歌 ──
    if (!cfg.cookie) { toast('需要登录网易云账号', 'error'); return false; }
    if (!likedSet) return false;
    const willLike = !likedSet.has(current.id);
    try {
      await musicApi.call(cfg, '/like', { id: current.id, like: willLike });
      _invalidateCache('/likelist', cfg.cookie);
      setLikesResult(prev => {
        if (prev?.account !== account || !prev.ids) return prev;
        const next = new Set(prev.ids);
        if (willLike) next.add(current.id); else next.delete(current.id);
        return { account, ids: next };
      });
      toast(willLike ? '已添加到喜欢' : '已取消喜欢', 'success');
      return true;
    } catch (e: any) {
      toast(`喜欢失败: ${e.message}`, 'error');
      return false;
    }
  }, [current, cfg, account, likedSet, localAlbumSongs, addLocalSong, removeLocalSong, toast]);

  // 播放模式
  const [playMode, setPlayMode] = useState<PlayMode>('loop');

  // 一起听 - char 加入后在 miniPlayer / 播放页显示徽标；切歌 / 结束自动清空
  const [listeningTogetherWith, setListeningTogetherWith] = useState<string[]>([]);
  const addListeningPartner = useCallback((charId: string) => {
    setListeningTogetherWith(prev => prev.includes(charId) ? prev : [...prev, charId]);
  }, []);
  const removeListeningPartner = useCallback((charId: string) => {
    setListeningTogetherWith(prev => prev.filter(id => id !== charId));
  }, []);
  const clearListeningPartners = useCallback(() => {
    setListeningTogetherWith(prev => prev.length ? [] : prev);
  }, []);

  // 切歌后清空上一首的"一起听"。只结束状态，不触发主动消息 ——
  // 换歌信息记进 recentTrackChange，char 下一轮正常回复时经 prompt 注入察觉，
  // 自行决定是否重新加入。
  const previousSongRef = useRef<Song | null>(null);
  const listeningTogetherRef = useRef(listeningTogetherWith);
  listeningTogetherRef.current = listeningTogetherWith;
  const [recentTrackChange, setRecentTrackChange] = useState<RecentTrackChange | null>(null);
  useEffect(() => {
    const previousSong = previousSongRef.current;
    if (previousSong && previousSong.id !== current?.id) {
      const wasListening = listeningTogetherRef.current;
      if (wasListening.length > 0) {
        setRecentTrackChange({
          previousSong: { id: previousSong.id, name: previousSong.name, artists: previousSong.artists },
          charIds: [...wasListening],
          at: Date.now(),
        });
      }
      setListeningTogetherWith([]);
    }
    previousSongRef.current = current;
  }, [current]);

  // 前进/后退 refs (避免循环依赖 & audio 事件闭包陷阱)
  const queueRef = useRef(queue); queueRef.current = queue;
  const idxRef = useRef(idx); idxRef.current = idx;
  const modeRef = useRef(playMode); modeRef.current = playMode;
  const cfgRef = useRef(cfg); cfgRef.current = cfg;
  const endedHandlerRef = useRef<() => void>(() => {});
  const playSeqRef = useRef(0);

  // 初始化 audio（仅 Provider 生命周期创建一次）
  useEffect(() => {
    const a = new Audio();
    a.preload = 'metadata';
    // 注意: 不要设置 crossOrigin — NetEase CDN 没有 CORS 头，会变成静默加载失败
    audioRef.current = a;

    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onTime = () => setProgress(a.currentTime);
    const onMeta = () => setDuration(a.duration || 0);
    // 播放出错 → 清掉 playing 状态 + 清掉"一起听"伙伴（防止 UI 卡在残留状态），并记录 MediaError 供报错自检诊断
    const onErr = () => {
      setPlaying(false);
      setListeningTogetherWith([]);
      // 主动清空或未加载曲目时不计为播放故障（浏览器对空 src 会派发 MEDIA_ERR_SRC_NOT_SUPPORTED）
      if (!a.getAttribute('src')) return;
      const mediaErrDesc = a.error ? formatUnknownError(a.error, '') : '';
      console.error('[Music] 音频播放失败', a.error || 'unknown media error');
      toast(mediaErrDesc ? `播放失败：${mediaErrDesc}` : '播放失败', 'error');
    };
    const onEnd = () => { endedHandlerRef.current(); };

    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('error', onErr);
    a.addEventListener('ended', onEnd);

    return () => {
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('error', onErr);
      a.removeEventListener('ended', onEnd);
      try { a.pause(); a.removeAttribute('src'); a.load(); } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 播放单曲
  const playSong = useCallback(async (song: Song, opts: { alsoSetQueue?: boolean; replaceQueue?: Song[]; startIdx?: number } = {}) => {
    const { alsoSetQueue = true, replaceQueue, startIdx } = opts;

    if (replaceQueue) {
      setQueueState(replaceQueue);
      setIdx(typeof startIdx === 'number' ? startIdx : replaceQueue.findIndex(s => s.id === song.id));
    } else if (alsoSetQueue) {
      const qnow = queueRef.current;
      const existing = qnow.findIndex(s => s.id === song.id);
      if (existing >= 0) {
        setIdx(existing);
      } else {
        setQueueState(q => [...q, song]);
        setIdx(qnow.length);
      }
    }

    const seq = ++playSeqRef.current;
    setLoadingSong(true); setLyric([]); setTlyric([]); setProgress(0); setDuration(0);
    try {
      // ── Local-source branch ── 本地生成的歌（写歌 App 出歌）和本地曲库导入的文件，从 IndexedDB 取 blob
      if (song.local && (song.localAssetKey || song.localFileId != null)) {
        const a = audioRef.current!;
        const entry = song.localFileId != null
          ? await readLocalTrackFile(song.localFileId).catch(() => null)
          : await DB.getAssetRaw(song.localAssetKey!).catch(() => null) as
            | { blob?: Blob; mimeType?: string }
            | Blob
            | null;
        if (seq !== playSeqRef.current) return;
        const blob: Blob | null = entry instanceof Blob ? entry : (entry?.blob instanceof Blob ? entry.blob : null);
        if (!blob) {
          toast('本地歌曲文件丢失', 'error');
          setLoadingSong(false);
          return;
        }
        const prevSrc = a.src;
        if (prevSrc.startsWith('blob:')) URL.revokeObjectURL(prevSrc);
        a.src = URL.createObjectURL(blob);
        a.play().catch(() => {});

        // ── 本地歌词时间分布 ──
        // MiniMax / ACE-Step 不返回带时间戳的歌词，但我们写歌时就有原文。
        // 等 metadata 加载完拿到 duration → 把每行歌词均匀铺到时长上，
        // 实现「跟着歌词滚动」的网易云播放器体验。
        if (song.localLyrics) {
          const distribute = () => {
            const dur = a.duration;
            if (!isFinite(dur) || dur <= 0) return;
            const lines = song.localLyrics!
              .split(/\r?\n/)
              .map(l => l.trim())
              // 跳过 [Verse]/[Chorus]/[Bridge] 等章节标记（纯时间标，不显示）
              // 也跳过空行
              .filter(l => l && !/^\[[^\]]+\]$/i.test(l));
            if (lines.length === 0) {
              setLyric([]);
              setTlyric([]);
              return;
            }
            // 用户手动对轴的优先用，没对过用平均分布兜底
            let synced: LyricLine[];
            if (song.lyricLineTimings && song.lyricLineTimings.length === lines.length) {
              synced = lines.map((text, i) => ({
                t: song.lyricLineTimings![i] ?? 0,
                text,
              }));
            } else {
              const intro = Math.min(2, dur * 0.05);
              const outro = Math.min(3, dur * 0.05);
              const usable = Math.max(dur - intro - outro, dur * 0.6);
              const step = usable / lines.length;
              synced = lines.map((text, i) => ({
                t: intro + i * step,
                text,
              }));
            }
            setLyric(synced);
            setTlyric([]);
          };
          if (a.readyState >= 1 && isFinite(a.duration) && a.duration > 0) {
            distribute();
          } else {
            const onMeta = () => { distribute(); a.removeEventListener('loadedmetadata', onMeta); };
            a.addEventListener('loadedmetadata', onMeta);
          }
        } else {
          setLyric([]);
          setTlyric([]);
        }

        if ('mediaSession' in navigator) {
          try {
            (navigator as any).mediaSession.metadata = new (window as any).MediaMetadata({
              title: song.name,
              artist: song.artists,
              album: song.album,
            });
          } catch {}
        }
        setLoadingSong(false);
        return;
      }

      // 播放直链与歌词各自结算：直链受风控或版权失败时仍正常落盘歌词，避免播放页误显示 no lyrics。
      const [urlOutcome, lyricOutcome] = await Promise.allSettled([
        musicApi.songUrl(cfgRef.current, song.id),
        musicApi.lyric(cfgRef.current, song.id),
      ]);
      if (seq !== playSeqRef.current) return;
      if (lyricOutcome.status === 'fulfilled' && lyricOutcome.value) {
        const lyricRes = lyricOutcome.value;
        setLyric(parseLyric(lyricRes?.lrc?.lyric || ''));
        setTlyric(parseLyric(lyricRes?.tlyric?.lyric || ''));
      }
      if (urlOutcome.status === 'rejected') {
        throw urlOutcome.reason;
      }
      const urlRes = urlOutcome.value;
      const url: string | null = urlRes?.data?.[0]?.url || null;
      if (!url) {
        toast(urlRes?.data?.[0]?.fee && !cfgRef.current.cookie ? '需要会员 cookie' : '暂无播放地址', 'error');
        setLoadingSong(false);
        return;
      }
      const a = audioRef.current!;
      if (a.src.startsWith('blob:')) URL.revokeObjectURL(a.src);
      a.src = url.replace(/^http:\/\//i, 'https://');
      a.play().catch(() => {});
      // 媒体会话（锁屏 / 通知栏）
      if ('mediaSession' in navigator) {
        try {
          // 锁屏/通知栏的封面不是 DOM，喂不了 blobref 令牌——那边只认能直接加载的地址。
          // 用户自己上传的歌曲封面存的就是令牌，不解析的话锁屏上是空白（而且不报错）。
          // resolveRefToDataUrl 对非令牌原样返回，所以可以无条件走。
          const artworkSrc = song.albumPic ? await resolveRefToDataUrl(song.albumPic) : '';
          (navigator as any).mediaSession.metadata = new (window as any).MediaMetadata({
            title: song.name,
            artist: song.artists,
            album: song.album,
            artwork: artworkSrc ? [
              { src: artworkSrc, sizes: '300x300', type: 'image/jpeg' },
              { src: artworkSrc, sizes: '512x512', type: 'image/jpeg' },
            ] : [],
          });
        } catch {}
      }
    } catch (e: any) {
      if (seq === playSeqRef.current) {
        toast(`播放失败：${e.message}`, 'error');
      }
    } finally {
      if (seq === playSeqRef.current) {
        setLoadingSong(false);
      }
    }
  }, [toast]);

  // 下一首 / 上一首
  const nextSong = useCallback(() => {
    const q = queueRef.current; if (!q.length) return;
    const cur = idxRef.current; if (cur < 0) return;
    let n: number;
    if (modeRef.current === 'shuffle' && q.length > 1) {
      do { n = Math.floor(Math.random() * q.length); } while (n === cur);
    } else if (modeRef.current === 'single') {
      n = cur;
    } else {
      n = (cur + 1) % q.length;
    }
    setIdx(n); playSong(q[n], { alsoSetQueue: false });
  }, [playSong]);

  const prevSong = useCallback(() => {
    const q = queueRef.current; if (!q.length) return;
    const cur = idxRef.current; if (cur < 0) return;
    const n = (cur - 1 + q.length) % q.length;
    setIdx(n); playSong(q[n], { alsoSetQueue: false });
  }, [playSong]);

  // 自动下一首（end 事件）— 通过 ref 转发，以免 useEffect([], []) 闭包陷阱
  useEffect(() => {
    endedHandlerRef.current = () => {
      if (modeRef.current === 'single') {
        const a = audioRef.current; if (a) { a.currentTime = 0; a.play().catch(() => {}); }
        return;
      }
      nextSong();
    };
  }, [nextSong]);

  const togglePlay = useCallback(() => {
    const a = audioRef.current; if (!a) return;
    // 刷新后 audio 元素是新创建的、尚未设置 src；此时按播放键应根据持久化的队列按需加载当前曲目
    if (!a.src) {
      const q = queueRef.current; const i = idxRef.current;
      const cur = i >= 0 && i < q.length ? q[i] : null;
      if (cur) playSong(cur, { alsoSetQueue: false });
      return;
    }
    if (a.paused) a.play().catch(() => {}); else a.pause();
  }, [playSong]);

  const seek = useCallback((pct: number) => {
    const a = audioRef.current; if (!a || !duration) return;
    a.currentTime = Math.max(0, Math.min(duration, duration * pct));
  }, [duration]);

  const forgetLocalFile = useCallback((fileId: number) => {
    const q = queueRef.current;
    const cur = q[idxRef.current];
    if (cur?.localFileId === fileId) {
      playSeqRef.current++; // 作废还在读文件的那次播放
      const a = audioRef.current;
      if (a) {
        a.pause();
        if (a.src.startsWith('blob:')) URL.revokeObjectURL(a.src);
        a.removeAttribute('src');
        a.load();
      }
      setProgress(0); setDuration(0); setLyric([]); setTlyric([]); setLoadingSong(false);
    }
    const next = q.filter(s => s.localFileId !== fileId);
    if (next.length === q.length) return;
    setQueueState(next);
    setIdx(cur ? next.indexOf(cur) : -1);
  }, []);

  // Media Session handlers (锁屏播放/暂停/上下首)
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    const ms = (navigator as any).mediaSession;
    try {
      ms.setActionHandler('play', () => {
        const a = audioRef.current; if (!a) return;
        if (!a.src) {
          const q = queueRef.current; const i = idxRef.current;
          const cur = i >= 0 && i < q.length ? q[i] : null;
          if (cur) playSong(cur, { alsoSetQueue: false });
          return;
        }
        if (a.paused) a.play().catch(() => {});
      });
      ms.setActionHandler('pause', () => {
        const a = audioRef.current; if (a && !a.paused) a.pause();
      });
      ms.setActionHandler('nexttrack', () => nextSong());
      ms.setActionHandler('previoustrack', () => prevSong());
      ms.setActionHandler('seekto', (details: any) => {
        const a = audioRef.current; if (!a) return;
        if (typeof details.seekTime === 'number') a.currentTime = details.seekTime;
      });
    } catch { /* ignore */ }
  }, [nextSong, prevSong, playSong]);

  // 播放状态同步到 mediaSession
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    try { (navigator as any).mediaSession.playbackState = playing ? 'playing' : 'paused'; } catch {}
  }, [playing]);

  // 把当前播放状态写到模块级快照，供非 React 调用者（OSContext.runProactive
  // 等位于 MusicProvider 上层的代码）读取。useMusic() 在那一层用不了。
  useEffect(() => {
    __musicPlaybackSnapshot = {
      current,
      playing,
      lyric,
      // 进度不进 React 状态，当前歌词行在读快照那一刻按实时进度算
      get activeLyricIdx() { return findActiveLyricIdx(lyric, progressStore.get()); },
      listeningTogetherWith,
      cfg,
      recentTrackChange,
    };
  }, [current, playing, lyric, listeningTogetherWith, cfg, recentTrackChange, progressStore]);

  // 把整组 musicHooks 写到模块级 slot — useChatAI 和 activeMsgRuntime 都从这里取.
  // current / addListeningPartner 变化时刷新闭包, 保证读到的是最新 React state.
  // addSongToCharPlaylist 直接落 DB, 落完广播 'char-music-profile-updated' 让 OSContext
  // 把新歌单同步回内存里的角色 (顺带刷主动消息 2.0 的云端快照).
  useEffect(() => {
    __musicHooks = {
      getListeningSnapshot: () => {
        if (!current) return null;
        return {
          songId: current.id,
          name: current.name,
          artists: current.artists,
          album: current.album,
          albumPic: current.albumPic,
          duration: current.duration,
          fee: current.fee,
        };
      },
      joinListeningTogether: (cid: string) => {
        addListeningPartner(cid);
      },
      addSongToCharPlaylist: async (cid, song, target) => {
        if (song.id === current?.id && !canAddSongToCharPlaylist(current)) {
          return current?.localFileId != null ? { refused: 'local-file' as const } : null;
        }
        try {
          const all = await DB.getAllCharacters();
          const targetChar = all.find(c => c.id === cid);
          if (!targetChar) return null;
          const profile = targetChar.musicProfile;
          if (!profile) return null;

          const now = Date.now();
          let playlists = profile.playlists.slice();
          let chosenIdx = -1;
          let created = false;

          if (target?.kind === 'new') {
            // 新建歌单 — 标题去重（已存在同名就当成 existing 处理）
            const dup = playlists.findIndex(p =>
              p.title.trim().toLowerCase() === target.title.trim().toLowerCase());
            if (dup >= 0) {
              chosenIdx = dup;
            } else {
              playlists.push({
                id: `pl-${now}-${playlists.length}`,
                title: target.title.trim(),
                description: (target.description || '').trim(),
                coverStyle: `gradient-0${(playlists.length % 6) + 1}`,
                songs: [],
                createdAt: now,
                updatedAt: now,
              });
              chosenIdx = playlists.length - 1;
              created = true;
            }
          } else if (target?.kind === 'existing') {
            const t = target.title.trim().toLowerCase();
            chosenIdx = playlists.findIndex(p => p.title.trim().toLowerCase() === t);
            if (chosenIdx < 0) chosenIdx = playlists.findIndex(p =>
              p.title.trim().toLowerCase().includes(t) || t.includes(p.title.trim().toLowerCase()));
            if (chosenIdx < 0 && playlists.length > 0) chosenIdx = 0;
          } else {
            if (playlists.length > 0) chosenIdx = 0;
          }

          if (chosenIdx < 0) {
            playlists.push({
              id: `pl-${now}-0`,
              title: '我喜欢的音乐',
              description: '',
              coverStyle: 'gradient-01',
              songs: [],
              createdAt: now,
              updatedAt: now,
            });
            chosenIdx = 0;
            created = true;
          }

          const pl = playlists[chosenIdx];
          if (pl.songs.find(s => s.id === song.id)) {
            return { playlistTitle: pl.title, created: false };
          }
          const updatedPl = { ...pl, songs: [...pl.songs, song], updatedAt: now };
          playlists[chosenIdx] = updatedPl;

          const updatedProfile = { ...profile, playlists, updatedAt: now };
          await DB.saveCharacter({ ...targetChar, musicProfile: updatedProfile });
          // 只落 DB 的话内存里那份角色还是旧歌单: 之后随便哪个 updateCharacter 都会拿旧内存
          // 合并写回, 把刚加的歌反向抹掉 (情绪 buff 踩过同一个坑); 主动消息 2.0 的云端快照
          // 也会停在加歌之前, 角色到点还当这首歌没收藏过。交给 OSContext 的监听补这两件事。
          window.dispatchEvent(new CustomEvent('char-music-profile-updated', {
            detail: { charId: cid, musicProfile: updatedProfile },
          }));
          return { playlistTitle: pl.title, created };
        } catch {
          return null;
        }
      },
    };
  }, [current, addListeningPartner]);

  const value: MusicContextType = {
    cfg, setCfg, effectiveWorkerUrl,
    queue, setQueue, idx, current,
    playing, duration, loadingSong,
    lyric, tlyric,
    profile, profileLoading, setAccountViewOpen, likesStatus, retryAccount,
    playSong, togglePlay, nextSong, prevSong, seek,
    playMode, setPlayMode,
    liked, toggleLike,
    listeningTogetherWith, addListeningPartner, removeListeningPartner, clearListeningPartners,
    recentTrackChange,
    toast, setToastHandler,
    localAlbumSongs, addLocalSong, removeLocalSong, forgetLocalFile,
    regeneratingId, regeneratingStatus, markRegenerating,
  };

  const clock = useMemo(() => current ? {
    track: current.id, playing: playing && !loadingSong,
    time: () => audioRef.current?.currentTime ?? 0,
    lyric, duration, partners: listeningTogetherWith,
  } : null, [current, playing, loadingSong, lyric, duration, listeningTogetherWith]);
  return <MusicContext.Provider value={value}>
    <MusicProgressContext.Provider value={progressStore}>
      <SongClockContext.Provider value={clock}>{children}</SongClockContext.Provider>
    </MusicProgressContext.Provider>
  </MusicContext.Provider>;
};

export const useMusic = (): MusicContextType => {
  const ctx = useContext(MusicContext);
  if (!ctx) throw new Error('useMusic must be used within MusicProvider');
  return ctx;
};
