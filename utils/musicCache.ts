/**
 * 网易云响应只缓存到当前页面的内存，账号或代理改变时失效。
 * 按 TTL、条数和序列化长度同时限制，歌单太大时仍返回结果，跳过缓存。
 */
type Entry = { data: unknown; expires: number; chars: number };
const MAX_ENTRIES = 200;
const MAX_ENTRY_CHARS = 512 * 1024;
const MAX_TOTAL_CHARS = 2 * 1024 * 1024;

/**
 * 每个 path 的默认 TTL（毫秒）。
 * 精确匹配优先于前缀匹配；没匹配上 → 不缓存（直接走网络）。
 */
const TTL_RULES: Array<{ path: string; ttl: number; exact?: boolean }> = [
  // 用户侧（合理地保守一点，防止登录后看到旧数据）
  { path: '/login/status',       ttl: 60 * 1000 },
  { path: '/user/detail',        ttl: 5 * 60 * 1000 },
  { path: '/user/playlist',      ttl: 5 * 60 * 1000 },
  { path: '/user/record',        ttl: 5 * 60 * 1000 },
  { path: '/user/cloud',         ttl: 10 * 60 * 1000 },
  { path: '/user/subcount',      ttl: 5 * 60 * 1000 },
  { path: '/likelist',           ttl: 5 * 60 * 1000 },

  // 歌单内容
  { path: '/playlist/detail',    ttl: 10 * 60 * 1000 },
  { path: '/playlist/track/all', ttl: 10 * 60 * 1000 },

  // 歌词基本不会改
  { path: '/lyric',              ttl: 24 * 60 * 60 * 1000 },

  // 榜单半小时够了
  { path: '/toplist',            ttl: 30 * 60 * 1000 },

  // CDN 链接一般 ~20min 内有效，给短点避免点进去放不出来
  { path: '/song/url',           ttl: 90 * 1000 },
];

/**
 * 不应该被缓存的 path（即使没匹配 TTL 也显式列出，防止将来手滑加 TTL）：
 *   /search             —— keyword 空间太大，用户会频繁变
 *   /recommend/songs    —— 每日推荐，且带随机
 *   /personal_fm        —— 随机电台
 *   /daily_signin       —— 写
 *   /like               —— 写
 *   /logout             —— 写
 *   /login/cellphone    —— 写
 *   /login/qr/*         —— 验证码态，必须实时
 *   /captcha/sent       —— 写
 */

const MEM = new Map<string, Entry>();
const INFLIGHT = new Map<string, Promise<any>>();
let cachedChars = 0;
let activeCookie = '';

const stableStringify = (v: any): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  const keys = Object.keys(v).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
};

const getTtl = (path: string): number | null => {
  for (const r of TTL_RULES) {
    if (r.path === path) return r.ttl;
  }
  for (const r of TTL_RULES) {
    if (path.startsWith(r.path)) return r.ttl;
  }
  return null;
};

function discard(key: string) {
  const entry = MEM.get(key);
  if (entry) {
    cachedChars -= entry.chars;
    MEM.delete(key);
  }
}

function remember(key: string, data: unknown, ttl: number) {
  let chars: number;
  try { chars = key.length + JSON.stringify(data).length; }
  catch { return; }
  if (chars > MAX_ENTRY_CHARS) return;
  const now = Date.now();
  for (const [k, entry] of MEM) if (entry.expires <= now) discard(k);
  discard(key);
  for (const k of MEM.keys()) {
    if (MEM.size < MAX_ENTRIES && cachedChars + chars <= MAX_TOTAL_CHARS) break;
    discard(k);
  }
  MEM.set(key, { data, expires: now + ttl, chars });
  cachedChars += chars;
}

const shouldStoreCache = (path: string, res: any): boolean => {
  if (!res || typeof res !== 'object') return false;
  // 业务异常码（如 -460 风控、301 未登录、400 参数错误）即使以 HTTP 200 返回也不进本地缓存，
  // 防止单次偶发失败把后续正常请求锁死在整个 TTL 窗口内（歌词 TTL 长达 24h）。
  if (typeof res.code === 'number' && res.code !== 200) return false;
  if (path === '/song/url') {
    const first = Array.isArray(res.data) ? res.data[0] : null;
    if (!first?.url) return false;
  }
  return true;
};

/**
 * 包装实际请求。不在缓存规则里的 path → 直接打网络。
 */
export async function cachedCall<T = any>(
  path: string,
  body: any,
  cookie: string | undefined,
  doCall: () => Promise<T>,
): Promise<T> {
  const ttl = getTtl(path);
  if (!ttl) return doCall();

  // 页面只为当前账号保留响应。完整比较凭据，避免两个账号的 Cookie 末尾相同，
  // 也不把凭据复制到每个键里。非 React 调用者同样经过此处。
  const account = (cookie || '').trim();
  if (account !== activeCookie) {
    clearAll();
    activeCookie = account;
  }
  const key = `${path}|${stableStringify(body ?? {})}`;
  const now = Date.now();

  const hit = MEM.get(key);
  if (hit && hit.expires > now) {
    MEM.delete(key);
    MEM.set(key, hit);
    return hit.data as T;
  }
  if (hit) discard(key);

  const pending = INFLIGHT.get(key);
  if (pending) return pending as Promise<T>;

  const p = doCall().then(
    (res) => {
      // 清缓存后旧代理的响应可能晚于新请求返回，不能回填或移除新请求。
      if (INFLIGHT.get(key) !== p) return res;
      INFLIGHT.delete(key);
      if (shouldStoreCache(path, res)) {
        remember(key, res, ttl);
      }
      return res;
    },
    (err) => {
      if (INFLIGHT.get(key) === p) INFLIGHT.delete(key);
      throw err;
    },
  );
  INFLIGHT.set(key, p);
  return p;
}

/**
 * 按路径前缀清除。旧账号迟到的失效请求不能清除新账号的数据。
 * 用例：
 *   toggleLike 后       → invalidate('/likelist', cfg.cookie)
 *   签到后              → invalidate('/user/subcount', cfg.cookie)
 *   登录 / 登出 / 换账号 → clearAll()
 */
export function invalidate(pathPrefix: string, cookie?: string) {
  if (cookie !== undefined && cookie.trim() !== activeCookie) return;
  for (const k of new Set([...MEM.keys(), ...INFLIGHT.keys()])) {
    if (k.startsWith(pathPrefix)) {
      discard(k);
      INFLIGHT.delete(k);
    }
  }
}

export function clearAll() {
  MEM.clear();
  INFLIGHT.clear();
  cachedChars = 0;
  activeCookie = '';
}
