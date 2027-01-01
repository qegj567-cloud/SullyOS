// 社区账号：应用内送审和问题反馈共用的身份、Discord 登录和请求。送审的部分见 docs/custom-apps.md「在应用里送审」。
//
// 身份是中转令牌，或用 Discord 登录换来的登录凭证（aps_ 开头，连续 30 天没用才过期，每次使用自动顺延）。
// 凭证（两种都算）和登录编号等同密码：不写日志、不进统计；失败日志只写代号和操作名，不写地址，凭证就在地址里。
// 登录凭证存在本机一个键里，是设备状态：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除。
import { ActiveMsgStore } from '../activeMsgStore';
import { AMSG_RELAY_BASE, getRelayDeploymentSource, isRelayTokenWellFormed } from '../amsgRelay';
import { CUSTOM_APP_REVIEW_URL } from '../customApps/review';
import { logShownInPlace } from '../requestFailure';
import { clearFeedbackSeen } from './seen';

/** 键名是只有送审时起的，改名会让已经登录的人退出。 */
export const COMMUNITY_SESSION_KEY = 'sullyos_notice_custom_app_submit_session_v1';
/** 等用户在浏览器里登录时记着登录编号，应用被系统回收重开也能接着取结果。只放 sessionStorage，关掉应用就没有了。 */
const PENDING_LOGIN_KEY = 'sullyos_custom_app_submit_login_v1';

/** 和审核 Worker 的 SESSION_PATTERN 一致。 */
const SESSION_PATTERN = /^aps_[A-Za-z0-9_-]{43}$/;

const REQUEST_TIMEOUT_MS = 30_000;

/**
 * 当前来源能不能用社区账号：只有官方网址和官方安装包。凭证交给任意网址有被冒用的风险，
 * 所以自部署的站点不显示入口；服务端另按来源再拦一次。
 */
export const canUseCommunityAccount = async (): Promise<boolean> => await getRelayDeploymentSource() === 'official';

// ---- 报错 ----

/** 本机这一侧的几种失败：没连上、等不到回音、回来的内容读不懂。其余代号由后端给。 */
type LocalFailure = 'network' | 'timeout' | 'bad_response';
const LOCAL_MESSAGES: Record<LocalFailure, string> = {
  network: '网络连接失败，请检查网络后重试',
  timeout: '服务长时间未响应，请稍后重试',
  bad_response: '服务异常，请稍后重试',
};

export class CommunityError extends Error {
  /** 后端随报错带回的内容，按不可信输入读。 */
  readonly body: Record<string, unknown>;
  constructor(readonly code: string, message: string, options?: { cause?: unknown; body?: Record<string, unknown> }) {
    super(message, { cause: options?.cause });
    this.body = options?.body ?? {};
  }
}

export const localFailure = (code: LocalFailure, cause?: unknown) => new CommunityError(code, LOCAL_MESSAGES[code], { cause });

export const communityErrorCode = (error: unknown): string => (error instanceof CommunityError ? error.code : '');
export const communityErrorText = (error: unknown): string => (error instanceof Error && error.message ? error.message : '操作失败，请重试');
/** 凭证不能用了，要重新确认身份。 */
export const isCredentialError = (error: unknown): boolean => ['invalid_token', 'invalid_session'].includes(communityErrorCode(error));

/** 连不上、读不懂的进「查看报错」（不亮红点）；后端明说了原因的拒绝，以及用户不在等的（quiet）只记一行。都不带地址，凭证就在地址里。 */
export function logCommunityFailure(action: string, error: CommunityError, { status = 0, quiet = false } = {}) {
  const label = `[community] ${action} 失败（${error.code}${status ? `，HTTP ${status}` : ''}）`;
  if (error.code in LOCAL_MESSAGES && !quiet) logShownInPlace(label, error.cause ?? error);
  else console.warn(label, error.cause ?? '');
}

/** 请求成功、但内容不是约定的形状。 */
export function unreadable(action: string): CommunityError {
  const error = localFailure('bad_response');
  logCommunityFailure(action, error);
  return error;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** 报错的响应体一律是 { error, message }；不是这个形状的按读不懂处理。 */
export function failureFrom(body: unknown, cause?: unknown): CommunityError {
  if (!isRecord(body) || typeof body.error !== 'string') return localFailure('bad_response', cause);
  const message = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 500) : LOCAL_MESSAGES.bad_response;
  return new CommunityError(body.error, message, { body });
}

// ---- 请求 ----

export type CommunityRequest = RequestInit & {
  timeoutMs?: number;
  /** 用户不在等这次请求：失败只记一行警告。 */
  quiet?: boolean;
};

async function readJson(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new TypeError('返回的不是对象');
  return body;
}

/** action 只用来写日志。signal 中止时抛出的是中止本身，不算失败。 */
async function request<T>(action: string, url: string, { signal, timeoutMs = REQUEST_TIMEOUT_MS, quiet, ...init }: CommunityRequest, read: (response: Response) => Promise<T>): Promise<T> {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let status = 0;
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      ...init,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
      // 失败由界面写在原处，不进全局的报错提示
      __sullyHandlesFailure: true,
    } as RequestInit);
    status = response.status;
    try {
      if (response.ok) return await read(response);
      throw failureFrom(await response.json());
    } catch (error) {
      if (controller.signal.aborted || error instanceof CommunityError) throw error;
      throw localFailure('bad_response', error);
    }
  } catch (caught) {
    signal?.throwIfAborted();
    const error = caught instanceof CommunityError ? caught : localFailure(controller.signal.aborted ? 'timeout' : 'network', caught);
    logCommunityFailure(action, error, { status, quiet });
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export const postJson = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** 中转上按凭证认人的接口，path 是 `_apps/…`（送审）或 `_community/…`（问题反馈）。 */
async function viaRelay<T>(credential: string, path: string, init: CommunityRequest, read: (response: Response) => Promise<T>): Promise<T> {
  try {
    return await request(path.split('?')[0], `${AMSG_RELAY_BASE}/${credential}/${path}`, init, read);
  } catch (error) {
    // 失效的凭证留着没用；只删这一枚，免得删掉别处刚登录换来的
    if (communityErrorCode(error) === 'invalid_session' && readCommunitySession()?.credential === credential) localStorage.removeItem(COMMUNITY_SESSION_KEY);
    throw error;
  }
}
export const callRelay = (credential: string, path: string, init: CommunityRequest = {}) => viaRelay(credential, path, init, readJson);
/** 取一份文件。允许用浏览器缓存：同一张图反复打开不重复计流量。 */
export const fetchRelayBlob = (credential: string, path: string, init: CommunityRequest = {}) => viaRelay(credential, path, { cache: 'default', ...init }, (response) => response.blob());

// ---- 身份 ----

interface CommunitySession { credential: string; name: string }

/** 本机存着的登录凭证；没有、格式不对都是 null。过没过期只由后端说了算。 */
export function readCommunitySession(): CommunitySession | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(COMMUNITY_SESSION_KEY) ?? 'null');
    if (!isRecord(raw) || typeof raw.credential !== 'string' || !SESSION_PATTERN.test(raw.credential)) return null;
    return { credential: raw.credential, name: typeof raw.name === 'string' ? raw.name : '' };
  } catch {
    return null; // 读不出来就当没登录，重新登录会覆盖
  }
}

export interface CommunityIdentity {
  kind: 'token' | 'discord';
  credential: string;
  /** Discord 登录时的账号名，只作显示。 */
  name: string;
}

/**
 * 用哪个身份。登录凭证在时先用它：只有没有令牌、或者令牌失效时才会登录，它在就说明令牌用不了。
 * 没有凭证就用本机存的中转令牌，不看「大陆连接优化」开没开。读不出来当没有，请用户重新确认。
 */
export async function resolveCommunityIdentity(): Promise<CommunityIdentity | null> {
  const session = readCommunitySession();
  if (session) return { kind: 'discord', ...session };
  try {
    const token = (await ActiveMsgStore.getGlobalConfig()).relayToken?.trim();
    return token && isRelayTokenWellFormed(token) ? { kind: 'token', credential: token, name: '' } : null;
  } catch (error) {
    console.warn('[community] 读取本机的中转令牌失败', error);
    return null;
  }
}

/** 审核后端的开放状态：有没有开放应用内送审、有没有 Discord 登录。未开放（含连不上、旧后端）返回 null。 */
export async function fetchCommunityConfig(): Promise<{ discordLogin: boolean } | null> {
  try {
    const body = await request('读取开放状态', `${CUSTOM_APP_REVIEW_URL}/submit/config`, {}, readJson);
    if (body.v !== 1) { console.warn('[community] 开放状态的版本不认识'); return null; }
    return { discordLogin: body.discordLogin === true };
  } catch {
    return null; // 原因已记日志；对用户都是暂时不能用
  }
}

export interface PendingDiscordLogin { loginId: string; loginUrl: string; code: string; expiresAt: number }

/** 上次发起、还没过期的登录。 */
export function readPendingDiscordLogin(): PendingDiscordLogin | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(PENDING_LOGIN_KEY) ?? 'null') as PendingDiscordLogin | null;
    return raw && raw.expiresAt > Date.now() ? raw : null;
  } catch {
    return null; // 读不出来就重新发起
  }
}

export const clearPendingDiscordLogin = (): void => sessionStorage.removeItem(PENDING_LOGIN_KEY);

export async function startDiscordLogin(): Promise<PendingDiscordLogin> {
  const { loginId, loginUrl, code, expiresAt } = await request('发起登录', `${CUSTOM_APP_REVIEW_URL}/login/start`, { method: 'POST' }, readJson);
  // 地址会放进链接里，只收网址
  if (typeof loginId !== 'string' || typeof loginUrl !== 'string' || !/^https?:\/\//.test(loginUrl) || typeof code !== 'string' || typeof expiresAt !== 'number') {
    throw unreadable('发起登录');
  }
  const pending = { loginId, loginUrl, code, expiresAt };
  // 存不下只是离开这一页之后接不上
  try { sessionStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify(pending)); } catch (error) { console.warn('[community] 登录编号没存下', error); }
  return pending;
}

/** 问一次登录结果。done 时凭证已经存好；failed 是登录成了、凭证却读不懂或存不下。除 pending 外登录编号都作废。 */
export async function checkDiscordLogin(loginId: string): Promise<'pending' | 'done' | 'denied' | 'expired' | 'failed'> {
  // 每几秒问一次，断网时会连着失败，不进「查看报错」
  const body = await request('取登录结果', `${CUSTOM_APP_REVIEW_URL}/login/result`, { ...postJson({ loginId }), quiet: true }, readJson);
  if (body.status === 'denied' || body.status === 'expired') {
    clearPendingDiscordLogin();
    return body.status;
  }
  if (body.status !== 'done') return 'pending';
  const { credential, user } = body;
  // 编号过期之前再问，得到的是同一张凭证；取到就删，免得这段时间里它一直等同凭证
  clearPendingDiscordLogin();
  if (typeof credential !== 'string' || !SESSION_PATTERN.test(credential)) {
    unreadable('读取登录凭证');
    return 'failed';
  }
  const session: CommunitySession = { credential, name: isRecord(user) && typeof user.name === 'string' ? user.name : '' };
  try { localStorage.setItem(COMMUNITY_SESSION_KEY, JSON.stringify(session)); } catch (error) {
    logShownInPlace('[community] 登录凭证没存下', error);
    return 'failed';
  }
  return 'done';
}

/** 退出登录：本机的凭证和这个人的反馈未读记录先删，再通知后端作废；没通知到也不要紧，30 天没用自己过期。 */
export async function logoutCommunity(credential: string): Promise<void> {
  localStorage.removeItem(COMMUNITY_SESSION_KEY);
  clearFeedbackSeen();
  await callRelay(credential, '_apps/logout', { ...postJson({}), quiet: true }).catch(() => {}); // 原因已记日志
}
