// 应用内送审：确认身份、上传、提交、管理自己的 App。设计见 docs/custom-apps.md「在应用里送审」。
//
// 分两个后端：Discord 登录和文件直接找审核 Worker，认人和下单找中转（/t/<凭证>/_apps/*）。
// 凭证（中转令牌、送审凭证）和登录编号等同密码：不写日志、不进统计；失败日志只写代号和操作名，不写地址，凭证就在地址里。
// 送审凭证存在本机一个键里，是设备状态：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除（7 天就过期，重新登录即可）。
import { ActiveMsgStore } from '../activeMsgStore';
import { AMSG_RELAY_BASE, isRelayTokenWellFormed } from '../amsgRelay';
import { stripImageMetadata } from '../imageMetadata';
import { processImageToBlob } from '../file';
import { logShownInPlace } from '../requestFailure';
import { PACKAGE_MAX_BYTES } from './limits';
import { sniffImageMime } from './package';
import { CUSTOM_APP_REVIEW_URL, FINGERPRINT_PATTERN, normalizeCustomAppContentFlags, type CustomAppContentFlag } from './review';

export const CUSTOM_APP_SUBMIT_SESSION_KEY = 'sullyos_notice_custom_app_submit_session_v1';
/** 等用户在浏览器里登录时记着登录编号，应用被系统回收重开也能接着取结果。只放 sessionStorage，关掉应用就没有了。 */
const PENDING_LOGIN_KEY = 'sullyos_custom_app_submit_login_v1';

/** 和审核 Worker 的 SESSION_PATTERN 一致。 */
const SESSION_PATTERN = /^aps_[A-Za-z0-9_-]{43}$/;

const REQUEST_TIMEOUT_MS = 30_000;
/** 提交要验包、转到审核频道，最长一两分钟。 */
const COMMIT_TIMEOUT_MS = 170_000;
const BUSY_RETRY_MS = 5_000;
/** 上传这么久没有动静就算断了。按进度算，不按总时长：20 MB 在慢网络上可以传很久。 */
const UPLOAD_STALL_MS = 60_000;

// ---- 报错 ----

/** 本机这一侧的几种失败：没连上、等不到回音、回来的内容读不懂。其余代号由后端给。 */
type LocalFailure = 'network' | 'timeout' | 'bad_response';
const LOCAL_MESSAGES: Record<LocalFailure, string> = {
  network: '网络连接失败，请检查网络后重试',
  timeout: '服务长时间未响应，请稍后重试',
  bad_response: '服务异常，请稍后重试',
};

export class CustomAppSubmitError extends Error {
  /** 已过审的包重复送审时，后端给出那个版本的指纹。 */
  readonly fingerprint?: string;
  constructor(readonly code: string, message: string, options?: { cause?: unknown; fingerprint?: unknown }) {
    super(message, { cause: options?.cause });
    if (typeof options?.fingerprint === 'string' && FINGERPRINT_PATTERN.test(options.fingerprint)) this.fingerprint = options.fingerprint;
  }
}

const localError = (code: LocalFailure, cause?: unknown) => new CustomAppSubmitError(code, LOCAL_MESSAGES[code], { cause });

const codeOf = (error: unknown): string => (error instanceof CustomAppSubmitError ? error.code : '');
/** 凭证不能用了，要重新确认身份。 */
export const isCredentialError = (error: unknown): boolean =>
  error instanceof CustomAppSubmitError && (error.code === 'invalid_token' || error.code === 'invalid_session');

const POLL_ACTION = '取登录结果';

/** 界面上不提示、也不影响用户的两种：登录结果每几秒问一次，断网时会连着失败；退出登录时本机的凭证已经删了。 */
const QUIET_ACTIONS = [POLL_ACTION, 'logout'];

/** 连不上、读不懂的进「查看报错」（不亮红点）；后端明说了原因的拒绝只记一行。两种都不带地址，凭证就在地址里。 */
function logSubmitFailure(action: string, error: CustomAppSubmitError, status = 0) {
  const label = `[customApps submit] ${action} 失败（${error.code}${status ? `，HTTP ${status}` : ''}）`;
  if (error.code in LOCAL_MESSAGES && !QUIET_ACTIONS.includes(action)) logShownInPlace(label, error.cause ?? error);
  else console.warn(label, error.cause ?? '');
}

/** 请求成功、但内容不是约定的形状。 */
function unreadable(action: string): CustomAppSubmitError {
  const error = localError('bad_response');
  logSubmitFailure(action, error);
  return error;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/** 报错的响应体一律是 { error, message }；不是这个形状的按读不懂处理。 */
function failureFrom(body: unknown, cause?: unknown): CustomAppSubmitError {
  if (!isRecord(body) || typeof body.error !== 'string') return localError('bad_response', cause);
  const message = typeof body.message === 'string' && body.message.trim() ? body.message.trim().slice(0, 500) : LOCAL_MESSAGES.bad_response;
  return new CustomAppSubmitError(body.error, message, { fingerprint: body.fingerprint });
}

/** action 只用来写日志。signal 中止时抛出的是中止本身，不算失败。 */
async function requestJson(action: string, url: string, { signal, ...init }: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Record<string, unknown>> {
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
      // 失败由送审页写在原处，不进全局的报错提示
      __sullyHandlesFailure: true,
    } as RequestInit);
    status = response.status;
    let body: unknown;
    try { body = await response.json(); } catch (error) {
      if (controller.signal.aborted) throw error;
      throw localError('bad_response', error);
    }
    if (!response.ok) throw failureFrom(body);
    if (!isRecord(body)) throw localError('bad_response');
    return body;
  } catch (caught) {
    signal?.throwIfAborted();
    const error = caught instanceof CustomAppSubmitError ? caught : localError(controller.signal.aborted ? 'timeout' : 'network', caught);
    logSubmitFailure(action, error, status);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

const postJson = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

// ---- 身份 ----

export interface CustomAppSubmitSession { credential: string; expiresAt: number; name: string }

/** 本机存着的送审凭证；没有、过期、格式不对都是 null。 */
export function readCustomAppSubmitSession(): CustomAppSubmitSession | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CUSTOM_APP_SUBMIT_SESSION_KEY) ?? 'null');
    if (!isRecord(raw) || typeof raw.credential !== 'string' || !SESSION_PATTERN.test(raw.credential)) return null;
    if (typeof raw.expiresAt !== 'number' || raw.expiresAt <= Date.now()) return null;
    return { credential: raw.credential, expiresAt: raw.expiresAt, name: typeof raw.name === 'string' ? raw.name : '' };
  } catch {
    return null; // 读不出来就当没登录，重新登录会覆盖
  }
}

export const clearCustomAppSubmitSession = (): void => localStorage.removeItem(CUSTOM_APP_SUBMIT_SESSION_KEY);

export interface CustomAppSubmitIdentity {
  kind: 'token' | 'discord';
  credential: string;
  /** Discord 登录时的账号名，只作显示。 */
  name: string;
}

/**
 * 用哪个身份送审。送审凭证在时先用它：只有没有令牌、或者令牌失效时才会登录，它在就说明令牌用不了。
 * 没有凭证就用本机存的中转令牌，不看「大陆连接优化」开没开。
 */
export async function resolveCustomAppSubmitIdentity(): Promise<CustomAppSubmitIdentity | null> {
  const session = readCustomAppSubmitSession();
  if (session) return { kind: 'discord', credential: session.credential, name: session.name };
  const token = (await ActiveMsgStore.getGlobalConfig()).relayToken?.trim();
  return token && isRelayTokenWellFormed(token) ? { kind: 'token', credential: token, name: '' } : null;
}

/** 应用内送审开没开放、有没有 Discord 登录。未开放（含连不上、旧后端）返回 null。 */
export async function fetchCustomAppSubmitConfig(): Promise<{ discordLogin: boolean } | null> {
  try {
    const body = await requestJson('读取开放状态', `${CUSTOM_APP_REVIEW_URL}/submit/config`);
    if (body.v !== 1) { console.warn('[customApps submit] 开放状态的版本不认识'); return null; }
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
  const { loginId, loginUrl, code, expiresAt } = await requestJson('发起登录', `${CUSTOM_APP_REVIEW_URL}/login/start`, { method: 'POST' });
  // 地址会放进链接里，只收网址
  if (typeof loginId !== 'string' || typeof loginUrl !== 'string' || !/^https?:\/\//.test(loginUrl) || typeof code !== 'string' || typeof expiresAt !== 'number') {
    throw unreadable('发起登录');
  }
  const pending = { loginId, loginUrl, code, expiresAt };
  // 存不下只是离开这一页之后接不上
  try { sessionStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify(pending)); } catch (error) { console.warn('[customApps submit] 登录编号没存下', error); }
  return pending;
}

/** 问一次登录结果。done 时凭证已经存好；failed 是登录成了、凭证却读不懂或存不下。除 pending 外登录编号都作废。 */
export async function checkDiscordLogin(loginId: string): Promise<'pending' | 'done' | 'denied' | 'expired' | 'failed'> {
  const body = await requestJson(POLL_ACTION, `${CUSTOM_APP_REVIEW_URL}/login/result`, postJson({ loginId }));
  if (body.status === 'denied' || body.status === 'expired') {
    clearPendingDiscordLogin();
    return body.status;
  }
  if (body.status !== 'done') return 'pending';
  const { credential, expiresAt, user } = body;
  // 编号过期之前再问，得到的是同一张凭证；取到就删，免得这段时间里它一直等同凭证
  clearPendingDiscordLogin();
  if (typeof credential !== 'string' || !SESSION_PATTERN.test(credential) || typeof expiresAt !== 'number') {
    unreadable('读取登录凭证');
    return 'failed';
  }
  const session: CustomAppSubmitSession = { credential, expiresAt, name: isRecord(user) && typeof user.name === 'string' ? user.name : '' };
  try { localStorage.setItem(CUSTOM_APP_SUBMIT_SESSION_KEY, JSON.stringify(session)); } catch (error) {
    logShownInPlace('[customApps submit] 登录凭证没存下', error);
    return 'failed';
  }
  return 'done';
}

/** 退出登录：本机的凭证先删，再通知后端作废；没通知到也不要紧，7 天后自己过期。 */
export async function logoutCustomAppSubmit(credential: string): Promise<void> {
  clearCustomAppSubmitSession();
  await callApps(credential, 'logout', {}).catch(() => {}); // 原因已记日志
}

// ---- 中转的送审接口 ----

type AppsAction = 'overview' | 'upload' | 'submit' | 'screenshots' | 'description' | 'consent' | 'auto-publish' | 'publish' | 'delete' | 'logout';

async function callApps(credential: string, action: AppsAction, body?: unknown, timeoutMs?: number, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const url = `${AMSG_RELAY_BASE}/${credential}/_apps/${action}`;
  try {
    return await requestJson(action, url, { ...(body === undefined ? {} : postJson(body)), signal }, timeoutMs);
  } catch (error) {
    // 失效的凭证留着没用；只删这一枚，免得删掉别处刚登录换来的
    if (error instanceof CustomAppSubmitError && error.code === 'invalid_session' && readCustomAppSubmitSession()?.credential === credential) clearCustomAppSubmitSession();
    throw error;
  }
}

export type CustomAppSubmissionKind = 'package' | 'screenshots' | 'description';
export type CustomAppSubmissionStatus = 'pending' | 'approved' | 'rejected' | 'superseded';

const UNLISTED_REASONS = ['off', 'revoked', 'taken', 'outdated'] as const;
/** 没列在应用市场里的原因，由审核后端给出（worker/app-review 的 unlistedReason）：未开启展示、审核已撤销、标识由其他作者先登记、有更新的版本。 */
export type CustomAppUnlistedReason = typeof UNLISTED_REASONS[number];
/** 应用市场里现在有没有，没有时是什么原因；认不出的原因是 null。 */
export interface CustomAppListing { listed: boolean; unlistedReason: CustomAppUnlistedReason | null }
const listingFrom = (value: Record<string, unknown>): CustomAppListing => ({
  listed: value.listed === true, unlistedReason: UNLISTED_REASONS.find((item) => item === value.unlistedReason) ?? null,
});

export interface MyCustomApp extends CustomAppListing {
  appId: string;
  name: string;
  version: string;
  fingerprint: string;
  revoked: boolean;
  revokeReason: string;
  description: string;
  contentFlags: CustomAppContentFlag[];
  screenshots: string[];
  /** 作者开没开展示。 */
  publicListing: boolean;
  autoPublish: boolean;
  /** 论坛帖子；没发过是空串。 */
  postUrl: string;
  canPublish: boolean;
}

export interface MyCustomAppSubmission {
  id: string;
  kind: CustomAppSubmissionKind;
  appId: string;
  name: string;
  version: string;
  fingerprint: string;
  status: CustomAppSubmissionStatus;
  /** 退回原因，或通过时审核人的附言。 */
  note: string;
  /** 送包时写的更新内容；改简介时是新简介。 */
  text: string;
  createdAt: number;
  /** 送的这一版自己现在能不能安装：通过了、没被撤销。同一个 App 别的版本怎么样不影响它。 */
  installable: boolean;
}

export interface CustomAppSubmitOverview {
  today: { used: number; limit: number };
  limits: { packageBytes: number; screenshots: number; screenshotBytes: number; notes: number; description: number };
  apps: MyCustomApp[];
  submissions: MyCustomAppSubmission[];
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback);
const KINDS: readonly unknown[] = ['package', 'screenshots', 'description'];
const STATUSES: readonly unknown[] = ['pending', 'approved', 'rejected', 'superseded'];

/** 认不出的条目跳过，不连累整页。 */
export function parseCustomAppSubmitOverview(body: Record<string, unknown>): CustomAppSubmitOverview {
  const { today, limits, apps, submissions } = body;
  if (!isRecord(today) || !Array.isArray(apps) || !Array.isArray(submissions)) throw unreadable('overview');
  const cap = isRecord(limits) ? limits : {};
  return {
    today: { used: count(today.used, 0), limit: count(today.limit, 6) },
    limits: {
      packageBytes: count(cap.packageBytes, PACKAGE_MAX_BYTES), screenshots: count(cap.screenshots, 4), screenshotBytes: count(cap.screenshotBytes, 5 * 1024 * 1024),
      notes: count(cap.notes, 500), description: count(cap.description, 300),
    },
    apps: apps.filter(isRecord).filter((app) => text(app.appId) && text(app.name)).map((app) => ({
      appId: text(app.appId), name: text(app.name), version: text(app.version), fingerprint: text(app.fingerprint),
      revoked: app.status !== 'reviewed', revokeReason: text(app.revokeReason), description: text(app.description),
      contentFlags: normalizeCustomAppContentFlags(app.contentFlags) ?? [],
      screenshots: Array.isArray(app.screenshots) ? app.screenshots.filter((item): item is string => typeof item === 'string' && FINGERPRINT_PATTERN.test(item)) : [],
      publicListing: app.publicListing === true,
      ...listingFrom(app),
      autoPublish: app.autoPublish === true,
      postUrl: /^https:\/\//.test(text(app.postUrl)) ? text(app.postUrl) : '', canPublish: app.canPublish === true,
    })),
    submissions: submissions.filter(isRecord).filter((item) => text(item.id) && KINDS.includes(item.kind) && STATUSES.includes(item.status)).map((item) => ({
      id: text(item.id), kind: item.kind as CustomAppSubmissionKind, appId: text(item.appId), name: text(item.name), version: text(item.version),
      fingerprint: text(item.fingerprint), status: item.status as CustomAppSubmissionStatus, note: text(item.note), text: text(item.text), createdAt: count(item.createdAt, 0),
      installable: item.status === 'approved' && item.versionStatus === 'reviewed',
    })),
  };
}

export const fetchCustomAppSubmitOverview = async (credential: string): Promise<CustomAppSubmitOverview> =>
  parseCustomAppSubmitOverview(await callApps(credential, 'overview'));

/** 返回改完之后列没列出来：同意了展示也可能没有。 */
export const setCustomAppListed = async (credential: string, appId: string, listed: boolean): Promise<CustomAppListing> =>
  listingFrom(await callApps(credential, 'consent', { appId, public: listed }));
export const setCustomAppAutoPublish = (credential: string, appId: string, autoPublish: boolean) =>
  callApps(credential, 'auto-publish', { appId, autoPublish });
/** 返回另外没办成的小事，没有是空串。帖子发了、但帖子地址没登记上的按失败抛出，再发布一次后端只补登记，不会重复发帖。 */
export async function publishCustomApp(credential: string, appId: string): Promise<string> {
  const { recorded, note } = await callApps(credential, 'publish', { appId }, COMMIT_TIMEOUT_MS);
  if (recorded === true) return text(note);
  const error = new CustomAppSubmitError('publish_unrecorded', '帖子已发布，但登记失败。请再次点击「发布到论坛」完成登记，不会重复发帖。');
  logSubmitFailure('publish', error);
  throw error;
}
/** 返回 false 表示已经删除、但帖子或文件没清干净，再调一次即可。 */
export const deleteCustomApp = async (credential: string, appId: string): Promise<boolean> =>
  (await callApps(credential, 'delete', { appId }, COMMIT_TIMEOUT_MS)).incomplete !== true;

// ---- 上传和提交 ----

/** 传一个文件。用 XHR 才有上传进度；取消时抛出的是中止本身。 */
function putFile(url: string, blob: Blob, signal: AbortSignal, onProgress: (sent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const xhr = new XMLHttpRequest();
    let stalled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => { stalled = true; xhr.abort(); }, UPLOAD_STALL_MS); };
    const abort = () => xhr.abort();
    const settle = (error?: unknown) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (error) reject(error); else resolve();
    };
    xhr.open('PUT', url);
    xhr.setRequestHeader('content-type', blob.type || 'application/octet-stream');
    xhr.upload.onprogress = (event) => { alive(); onProgress(Math.min(event.loaded, blob.size)); };
    xhr.onload = () => {
      if (xhr.status === 200) { onProgress(blob.size); settle(); return; }
      let body: unknown;
      try { body = JSON.parse(xhr.responseText); } catch { /* 不是 JSON 时按读不懂处理 */ }
      settle(failureFrom(body, new Error(`HTTP ${xhr.status}`)));
    };
    xhr.onerror = () => settle(localError('network'));
    xhr.onabort = () => settle(stalled ? localError('timeout') : signal.reason);
    signal.addEventListener('abort', abort);
    alive();
    xhr.send(blob);
  });
}

export interface CustomAppSubmitJob {
  /** package：送审新版本，带包，可以带宣传图。screenshots：只换宣传图。description：只改简介，没有要传的文件。 */
  kind: CustomAppSubmissionKind;
  appId: string;
  /** 送审新版本时是更新内容，改简介时是新简介。 */
  text: string;
  package?: Blob;
  screenshots: Blob[];
  /** 上传凭单和已经传完的文件，由 runCustomAppSubmitJob 填。 */
  ticket?: { uploadId: string; uploadUrl: string; done: Set<string> };
}

export type CustomAppSubmitProgress = { phase: 'uploading'; percent: number } | { phase: 'committing' };

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** 把文件传上去，返回上传凭单的编号。凭单还有效就跳过已经传完的文件。 */
async function uploadFiles(credential: string, job: CustomAppSubmitJob, signal: AbortSignal, onProgress: (progress: CustomAppSubmitProgress) => void): Promise<string> {
  const files = [
    ...(job.package ? [{ name: 'package', blob: job.package }] : []),
    ...job.screenshots.map((blob, index) => ({ name: `shot-${index + 1}`, blob })),
  ];
  const total = files.reduce((sum, file) => sum + file.blob.size, 0) || 1;
  onProgress({ phase: 'uploading', percent: 0 });
  if (!job.ticket) {
    const { uploadId, uploadUrl } = await callApps(credential, 'upload', { kind: job.kind, screenshots: job.screenshots.length }, undefined, signal);
    if (typeof uploadId !== 'string' || typeof uploadUrl !== 'string') throw unreadable('upload');
    job.ticket = { uploadId, uploadUrl, done: new Set() };
  }
  const { uploadId, uploadUrl, done } = job.ticket;
  let sent = 0;
  for (const file of files) {
    signal.throwIfAborted();
    if (!done.has(file.name)) {
      try {
        await putFile(`${uploadUrl}/${file.name}`, file.blob, signal, (bytes) => onProgress({ phase: 'uploading', percent: Math.floor((sent + bytes) / total * 100) }));
      } catch (error) {
        // 上次提交没等到回音、其实已经收下了：文件锁住不能再传，直接去提交，后端会回已经成功
        if (!(error instanceof CustomAppSubmitError && error.code === 'upload_locked')) {
          if (error instanceof CustomAppSubmitError) logSubmitFailure(`上传${file.name === 'package' ? '包' : '宣传图'}（${file.blob.size} 字节）`, error);
          throw error;
        }
      }
      done.add(file.name);
    }
    sent += file.blob.size;
  }
  signal.throwIfAborted();
  return uploadId;
}

/**
 * 提交一次，要传文件的先上传。失败时抛 CustomAppSubmitError，同一个 job 可以直接重试：后端认得出同一份内容，
 * 上次没等到回音也不会多出一条送审。signal 只在上传阶段管用，提交发出去之后收不回来。
 */
export async function runCustomAppSubmitJob(credential: string, job: CustomAppSubmitJob, signal: AbortSignal, onProgress: (progress: CustomAppSubmitProgress) => void): Promise<void> {
  const text = job.text.trim();
  try {
    const uploadId = job.kind === 'description' ? undefined : await uploadFiles(credential, job, signal, onProgress);
    const [action, body]: [AppsAction, object] = job.kind === 'package' ? ['submit', { uploadId, ...(text ? { notes: text } : {}) }]
      : job.kind === 'screenshots' ? ['screenshots', { appId: job.appId, uploadId }]
      : ['description', { appId: job.appId, description: text }];
    onProgress({ phase: 'committing' });
    const deadline = Date.now() + COMMIT_TIMEOUT_MS;
    for (;;) {
      try {
        await callApps(credential, action, body, COMMIT_TIMEOUT_MS);
        return;
      } catch (error) {
        // 自己的上一次提交还没处理完，等几秒再问
        if (codeOf(error) !== 'busy' || Date.now() + BUSY_RETRY_MS > deadline) throw error;
        await wait(BUSY_RETRY_MS);
      }
    }
  } catch (error) {
    // 凭单用不了了，下次重试重新要一张、重新传
    if (['upload_expired', 'upload_changed'].includes(codeOf(error))) job.ticket = undefined;
    throw error;
  }
}

/** 按字符数，和后端的数法一致：一个表情算一个。 */
export const countCharacters = (value: string): number => Array.from(value.trim()).length;

/**
 * 选好的宣传图在上传前处理：去掉拍摄地点等附带信息，超过上限的压缩后再传。
 * 后端按文件头只收 PNG、JPEG、WebP，别的格式在这里就说明，不白传一遍。
 */
export async function prepareCustomAppScreenshot(file: Blob, maxBytes: number): Promise<Blob> {
  const stripped = await stripImageMetadata(file);
  const mime = sniffImageMime(new Uint8Array(await stripped.slice(0, 16).arrayBuffer()));
  if (!mime || mime === 'image/gif') throw new Error('宣传图仅支持 PNG、JPEG、WebP 格式');
  if (stripped.size <= maxBytes) {
    // 损坏的图片在这里就报出来，不交给审核人；原文件不变，读进内存免得重试时原文件已被移走
    await processImageToBlob(stripped, { maxWidth: 64 });
    return new Blob([await stripped.arrayBuffer()], { type: mime });
  }
  const compressed = await processImageToBlob(stripped, { maxWidth: 2560, forceJpeg: true });
  if (compressed.size > maxBytes) throw new Error(`宣传图每张最多 ${Math.floor(maxBytes / 1024 / 1024)} MB`);
  return compressed;
}
