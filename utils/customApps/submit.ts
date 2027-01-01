// 应用内送审：上传、提交、管理自己的 App。设计见 docs/custom-apps.md「在应用里送审」。
//
// 分两个后端：Discord 登录和文件直接找审核 Worker，认人和下单找中转（/t/<凭证>/_apps/*）。
// 身份、登录和请求与问题反馈共用，在 utils/community/account.ts。
import { CommunityError, callRelay, communityErrorCode, failureFrom, isRecord, localFailure, logCommunityFailure, postJson, unreadable } from '../community/account';
import { PACKAGE_MAX_BYTES } from './limits';
import { FINGERPRINT_PATTERN, normalizeCustomAppContentFlags, type CustomAppContentFlag } from './review';

/** 提交要验包、转到审核频道，最长一两分钟。 */
const COMMIT_TIMEOUT_MS = 170_000;
const BUSY_RETRY_MS = 5_000;
/** 上传这么久没有动静就算断了。按进度算，不按总时长：20 MB 在慢网络上可以传很久。 */
const UPLOAD_STALL_MS = 60_000;

/** 已过审的包重复送审时，后端随报错给出那个版本的指纹。 */
export const reviewedFingerprint = (error: unknown): string | undefined => {
  const fingerprint = error instanceof CommunityError ? error.body.fingerprint : undefined;
  return typeof fingerprint === 'string' && FINGERPRINT_PATTERN.test(fingerprint) ? fingerprint : undefined;
};

type AppsAction = 'overview' | 'upload' | 'submit' | 'screenshots' | 'description' | 'consent' | 'auto-publish' | 'publish' | 'delete';

const callApps = (credential: string, action: AppsAction, body?: unknown, timeoutMs?: number, signal?: AbortSignal) =>
  callRelay(credential, `_apps/${action}`, { ...(body === undefined ? {} : postJson(body)), timeoutMs, signal });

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
  const error = new CommunityError('publish_unrecorded', '帖子已发布，但登记失败。请再次点击「发布到论坛」完成登记，不会重复发帖。');
  logCommunityFailure('publish', error);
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
    xhr.onerror = () => settle(localFailure('network'));
    xhr.onabort = () => settle(stalled ? localFailure('timeout') : signal.reason);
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
        if (!(error instanceof CommunityError && error.code === 'upload_locked')) {
          if (error instanceof CommunityError) logCommunityFailure(`上传${file.name === 'package' ? '包' : '宣传图'}（${file.blob.size} 字节）`, error);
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
 * 提交一次，要传文件的先上传。失败时抛 CommunityError，同一个 job 可以直接重试：后端认得出同一份内容，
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
        if (communityErrorCode(error) !== 'busy' || Date.now() + BUSY_RETRY_MS > deadline) throw error;
        await wait(BUSY_RETRY_MS);
      }
    }
  } catch (error) {
    // 凭单用不了了，下次重试重新要一张、重新传
    if (['upload_expired', 'upload_changed'].includes(communityErrorCode(error))) job.ticket = undefined;
    throw error;
  }
}
