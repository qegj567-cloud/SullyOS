/**
 * 代跑的在飞登记表 + 已落地底账（localStorage，按用户空间各存一份）。
 *
 * 登记表：每交一次代跑记一条，界面的「云端生成」小条读它。交任务之前就写下（答复丢在
 * 路上时它是唯一的痕迹），running → landed / failed 之后留着，等界面收走（dismissCloudGenJob）
 * 或超过保留期；没人收也不挡下一次提交。标了 silent 的功能没有界面收，落地成功即删。
 * 同一角色同一功能只留一条：新交的一份顶掉旧的那条已结束记录；running 的那条挡住重复提交。
 *
 * 底账：哪些 job 已经落过地。同一份结果会到达不止一次（推送直达一次、补收又一次），
 * 落地不是幂等的，见过的直接销账。
 *
 * 两个键都是这台设备的进度，不进备份、不随迁入为新用户带走（见 userSpaceBackup 的
 * privateLocalExcluded 与 independentUserRemap 的 canMigrateLocalKey）。
 */

import { cloudApiCallLogId, settleCloudApiCall } from '../apiCallLog';
import { CLOUD_GEN_NAMESPACE, CLOUD_GEN_PURPOSES, cloudGenDateReplyKey, cloudGenJobKey, isCloudGenPurpose, isWaitedInPlaceCloudGenPurpose } from '../amsgCloudGenJob';
import { trackCloudGenOutcome } from './analytics';
import { CLOUD_GEN_DONE_KEY, CLOUD_GEN_JOBS_KEY, type CloudGenJobRecord, type CloudGenPurpose } from './types';

export { CLOUD_GEN_DONE_KEY, CLOUD_GEN_JOBS_KEY, isCloudGenStorageKey } from './types';

/** running 超过这么久就去问一次云端任务状态。 */
export const CLOUD_GEN_STALE_MS = 20 * 60_000;
/**
 * 用户在原处等、交任务时又没等到 Worker 答复的那种，过这么久就去点名：任务多半没建成，
 * 按 20 分钟算的话界面会一直停在等待中。请求还没返回的不算（见 whileSubmittingCloudGen），没等到答复的从断开那一刻起算。
 */
export const CLOUD_GEN_UNACCEPTED_STALE_MS = 30_000;

/** 这条在飞记录该不该去问云端了。 */
export const isCloudGenJobStale = (record: CloudGenJobRecord, now = Date.now()): boolean =>
  record.status === 'running' && (isWaitedInPlaceCloudGenPurpose(record.purpose) && !record.acceptedAt
    ? now - (record.unansweredAt ?? record.submittedAt) > CLOUD_GEN_UNACCEPTED_STALE_MS
    : now - record.submittedAt > CLOUD_GEN_STALE_MS);
/** 记录最多留这么久（从结束时算，没结束的从交出时算），界面没收走也清掉。 */
export const CLOUD_GEN_RECORD_MAX_AGE_MS = 24 * 60 * 60_000;
/** 底账留几条：够挡住重放和几份结果先后回来。 */
const DONE_KEEP = 50;

const HEADER = '[cloud-gen]';

// ─── 登记表 ───────────────────────────────────────────

const isRecord = (value: unknown): value is CloudGenJobRecord => {
  const r = value as Partial<CloudGenJobRecord> | null;
  return !!r && typeof r.jobId === 'string' && typeof r.charId === 'string' && isCloudGenPurpose(r.purpose)
    && typeof r.uuid === 'string' && typeof r.submittedAt === 'number' && typeof r.snapshotAt === 'number'
    && (r.status === 'running' || r.status === 'landed' || r.status === 'failed');
};

/** running 的也一样：一份跑了一整天的代跑不可能还在跑，留着只会一直挡住这个功能。 */
const isExpired = (record: CloudGenJobRecord, now: number): boolean =>
  now - (record.settledAt ?? record.submittedAt) > CLOUD_GEN_RECORD_MAX_AGE_MS;

const readAll = (): CloudGenJobRecord[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CLOUD_GEN_JOBS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
};

const listeners = new Set<() => void>();
const notify = () => { for (const cb of listeners) { try { cb(); } catch { /* 一个订阅者出错不连累别的 */ } } };

const writeAll = (records: CloudGenJobRecord[]): void => {
  const now = Date.now();
  const kept = records.filter((r) => !isExpired(r, now));
  try {
    if (kept.length === 0) localStorage.removeItem(CLOUD_GEN_JOBS_KEY);
    else localStorage.setItem(CLOUD_GEN_JOBS_KEY, JSON.stringify(kept));
  } catch (error) {
    console.warn(`${HEADER} 登记表写不进去`, error);
  }
  notify();
};

/** 全部记录（已过保留期的不算）。 */
export const listCloudGenJobs = (): CloudGenJobRecord[] => {
  const now = Date.now();
  return readAll().filter((r) => !isExpired(r, now));
};

/** 这个角色这个功能的那一条（每对只留一条）。 */
export const getCloudGenJob = (charId: string, purpose: CloudGenPurpose): CloudGenJobRecord | null =>
  listCloudGenJobs().find((r) => r.charId === charId && r.purpose === purpose) ?? null;

export const getCloudGenJobById = (jobId: string): CloudGenJobRecord | null =>
  listCloudGenJobs().find((r) => r.jobId === jobId) ?? null;

/** 登记表有变化时回调（本页写入和别的标签页写入都算）。返回取消订阅。 */
export const subscribeCloudGenJobs = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key.endsWith(CLOUD_GEN_JOBS_KEY)) notify();
  });
}

// ─── 期间离开过页面（只给埋点用） ─────────────────────

// 这次页面加载的起点；比它早交出的，中间页面一定关过或被杀过。
const PAGE_STARTED_AT = (typeof performance !== 'undefined' && performance.timeOrigin) || Date.now();

/** 页面进后台时给在飞的记上「离开过」。同步写：页面随时可能被杀，等不到下一拍。 */
export const markRunningCloudGenJobsLeft = (): void => {
  const all = readAll();
  let changed = false;
  for (const r of all) {
    if (r.status === 'running' && !r.leftPage) { r.leftPage = true; changed = true; }
  }
  if (changed) writeAll(all);
};

let leaveWatchInstalled = false;
const installLeaveWatch = (): void => {
  if (leaveWatchInstalled || typeof window === 'undefined' || typeof document === 'undefined') return;
  leaveWatchInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') markRunningCloudGenJobsLeft();
  });
  window.addEventListener('pagehide', markRunningCloudGenJobsLeft);
};

/** 交出之后页面进没进过后台。 */
export const cloudGenJobLeftPage = (record: CloudGenJobRecord): boolean =>
  record.leftPage === true || record.submittedAt < PAGE_STARTED_AT;

/** 新交一份：同一角色同一功能的旧记录一并顶掉。 */
export const putCloudGenJob = (record: CloudGenJobRecord): void => {
  installLeaveWatch();
  writeAll([
    ...readAll().filter((r) => r.jobId !== record.jobId && !(r.charId === record.charId && r.purpose === record.purpose)),
    record,
  ]);
};

/** 改一条；不在了（被界面收走、被顶掉）就什么都不做，返回 null。 */
export const updateCloudGenJob = (jobId: string, patch: Partial<CloudGenJobRecord>): CloudGenJobRecord | null => {
  const all = readAll();
  const index = all.findIndex((r) => r.jobId === jobId);
  if (index < 0) return null;
  const next = { ...all[index], ...patch, jobId };
  all[index] = next;
  writeAll(all);
  return next;
};

export const removeCloudGenJob = (jobId: string): void => {
  const all = readAll();
  if (all.some((r) => r.jobId === jobId)) writeAll(all.filter((r) => r.jobId !== jobId));
};

/** 界面收走一条（用户点了「进入」或关掉了小条）。running 的不收：结果回来还要它。 */
export const dismissCloudGenJob = (jobId: string): void => {
  const record = getCloudGenJobById(jobId);
  if (record && record.status !== 'running') removeCloudGenJob(jobId);
};

/** 标成失败（调用记录那笔由调用方收）。记录已不在时返回 null。 */
export const markCloudGenJobFailed = (jobId: string, error: { code: string; message: string }): CloudGenJobRecord | null =>
  updateCloudGenJob(jobId, { status: 'failed', error, settledAt: Date.now() });

// ─── 已落地底账 ───────────────────────────────────────

const readDone = (): string[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CLOUD_GEN_DONE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
};

export const isCloudGenJobDone = (jobId: string): boolean => readDone().includes(jobId);

export const markCloudGenJobDone = (jobId: string): void => {
  try {
    const next = [jobId, ...readDone().filter((id) => id !== jobId)].slice(0, DONE_KEEP);
    localStorage.setItem(CLOUD_GEN_DONE_KEY, JSON.stringify(next));
  } catch { /* 记不下就退回没有这道闸：重放会再落一次地 */ }
};

/**
 * 「待处理」（pending.ts）的那份已经做完。另记一笔是因为「待处理」存在文档库里，别的标签页的缓存要等广播才更新，
 * 而底账是原生 localStorage，拿到跨页锁的后来者马上看得到，不会把同一份再做一遍。
 */
export const markCloudGenPendingSettled = (jobId: string): void => markCloudGenJobDone(`settled:${jobId}`);
export const isCloudGenPendingSettled = (jobId: string): boolean => isCloudGenJobDone(`settled:${jobId}`);

/**
 * 这份已经撤回。另记一笔是给还在上传的那一方看的（可能是另一个标签页）：撤回赶在任务建成之前就发完了，等它建成要再撤一次。
 * 「登记没了」和底账都认不出来，正常落地的也会记底账、删登记。门牌整理（roomPlateCloud）也用。
 */
export const markCloudGenJobRevoked = (jobId: string): void => markCloudGenJobDone(`revoked:${jobId}`);
export const isCloudGenJobRevoked = (jobId: string): boolean => isCloudGenJobDone(`revoked:${jobId}`);

// ─── 交任务的请求还没返回的那几份 ─────────────────────

const submitting = new Set<string>();
const submitLock = (jobId: string): string => `sully-cloud-gen-submit:${jobId}`;

/**
 * 交任务的请求（上传输入、建任务）放在这里跑。弱网下它可能超过半分钟，这期间云端还没有这一行，去点名会误判成丢失，
 * 随后任务照样建成、照样计费。登记是各标签页共用的，所以另持一把浏览器锁：页面被杀时锁自己释放，那份照常点名。
 */
export const whileSubmittingCloudGen = async <T>(jobId: string, submit: () => Promise<T>): Promise<T> => {
  submitting.add(jobId);
  try {
    return typeof navigator !== 'undefined' && navigator.locks?.request
      ? await navigator.locks.request(submitLock(jobId), submit) as T
      : await submit();
  } finally {
    submitting.delete(jobId);
  }
};

/** 去掉交任务的请求还没返回的。不支持浏览器锁时只认得出本页的。 */
const withoutSubmitting = async (records: CloudGenJobRecord[]): Promise<CloudGenJobRecord[]> => {
  if (records.length === 0) return records;
  const held = typeof navigator !== 'undefined' && navigator.locks?.query ? (await navigator.locks.query()).held : undefined;
  return records.filter(({ jobId }) => !submitting.has(jobId) && !held?.some((lock) => lock.name === submitLock(jobId)));
};

/**
 * 正在落地的那几份（只管本页）。results.ts 用它挡住另一条腿送来的同一份：全局分发队列超时只放行不取消，
 * 没有这道闸两份会并行落地。收掉在飞的也看它，免得界面报失败、内容却写进去了。
 */
export const landingCloudGenJobs = new Set<string>();

// ─── 收尾 ─────────────────────────────────────────────

/** 云端报失败以外的失败（点名没下文、2.0 关了）也走落地函数的失败收尾：用户发起的功能靠它弹提示、还回占着的东西。 */
const runFailedHook = async (failed: CloudGenJobRecord, error: { code: string; message: string }): Promise<void> => {
  try {
    const { loadCloudGenLander } = await import('./landers');
    await (await loadCloudGenLander(failed.purpose)).onFailed?.(failed, error);
  } catch (hookError) {
    console.warn(`${HEADER} ${failed.purpose} 失败收尾出错`, hookError);
  }
};

/**
 * 跑太久的 running 去问一次云端：行没了（结果早该到了却没到）或已出清（失败）就标失败。
 * 还在排队、或这次问不到，都原样留着。交任务前和界面打开时各调一次，前台巡查里也会调。
 *
 * 任务行消失时结果多半正躺在账本上：离开很久再回来，这里往往比上线补收先跑完。所以标失败之前
 * 先拉一次账本，让结果先落地；账本没读成就不下结论。这一趟排在查状态之后，查之前刚写进账本的
 * 结果也不会漏。
 */
export const sweepStaleCloudGenJobs = async (now = Date.now()): Promise<void> => {
  const stale = await withoutSubmitting(readAll().filter((r) => isCloudGenJobStale(r, now)));
  if (stale.length === 0) return;
  const { ActiveMsgClient } = await import('../activeMsgClient');
  const ended: Array<{ record: CloudGenJobRecord; error: { code: string; message: string } }> = [];
  for (const record of stale) {
    let status;
    try {
      status = await ActiveMsgClient.getRemoteTaskStatus(record.uuid);
    } catch {
      continue;
    }
    if (status.state === 'pending') continue;
    ended.push({
      record,
      error: status.state === 'completed'
        ? { code: status.lastError?.errorCode || 'generation-failed', message: status.lastError?.reason || '云端生成失败' }
        : { code: 'lost', message: '云端任务已结束，但未收到结果' },
    });
  }
  if (ended.length === 0) return;
  const { drainOutboxAndFlush } = await import('../activeMsgRuntime');
  const entries = await drainOutboxAndFlush('云端生成补收');
  if (!entries) return;
  for (const { record, error } of ended) {
    if (getCloudGenJobById(record.jobId)?.status !== 'running') continue; // 刚落地、被取消，或另一趟点名已经收过
    if (entries.some((entry) => entry.push?.jobId === record.jobId)) continue; // 结果在账本上，只是这次没落成，下次再落
    console.warn(`${HEADER} ${record.purpose} 跑了 ${Math.round((now - record.submittedAt) / 60_000)} 分钟没回来，标为失败`, record.jobId);
    const failed = markCloudGenJobFailed(record.jobId, error);
    if (failed) {
      settleCloudApiCall({ id: cloudApiCallLogId(record.jobId), ok: false });
      // 点名时不知道云端是什么时候结束的，用时报「未知」。
      trackCloudGenOutcome(record.purpose, 'failed', { error, leftPage: cloudGenJobLeftPage(failed) });
      await runFailedHook(failed, error);
    }
  }
};

/**
 * 给下一份腾位置：这个角色这个功能还有一份在跑、没到点名时限的，返回 false。早该回来的点一次名（结果可能就在
 * 账本上），仍没有下文就撤掉：2.0 关了或 Worker 不通时，等登记自己过期要一天。返回 true 时结果可能刚落地，
 * 调用方自己看一眼「待处理」。
 */
export const releaseCloudGenSlot = async (charId: string, purpose: CloudGenPurpose): Promise<boolean> => {
  const running = () => {
    const job = getCloudGenJob(charId, purpose);
    return job?.status === 'running' ? job : null;
  };
  let job = running();
  if (!job) return true;
  if (Date.now() - job.submittedAt <= CLOUD_GEN_STALE_MS) return false;
  await sweepStaleCloudGenJobs().catch((error) => console.warn(`${HEADER} ${purpose} 点名失败`, error));
  job = running();
  if (job) void cancelCloudGenJob(job.jobId); // 撤云端那一头要发请求，不等
  return true;
};

/**
 * 撤掉云端那一头：取消任务行、清输入。失败只记日志（漏网的结果由底账或登记表挡住，输入有 TTL 兜底）。
 * 总开关刚关掉时也照发，否则云端照样跑完、照样计费；Worker 地址已清空的撤不了。
 */
export const revokeRemoteCloudGenJob = async (record: CloudGenJobRecord): Promise<void> => {
  markCloudGenJobRevoked(record.jobId); // 要在第一个 await 之前
  const options = { allowWhenDisabled: true };
  const which = { purpose: record.purpose, jobId: record.jobId, uuid: record.uuid };
  const { ActiveMsgClient } = await import('../activeMsgClient');
  try { await ActiveMsgClient.cancelTask(record.uuid, options); } catch (error) {
    console.warn(`${HEADER} 取消云端任务失败（输入照撤）`, which, error);
  }
  try { await ActiveMsgClient.clearClientStateValue(CLOUD_GEN_NAMESPACE, cloudGenJobKey(record.jobId), options); } catch (error) {
    console.warn(`${HEADER} 撤回云端输入失败（等 TTL 兜底）`, which, error);
  }
  // 见面那条回复按角色共用一个键：已经交了下一轮的，由下一轮覆盖，这里不清
  const next = getCloudGenJob(record.charId, 'date');
  if (record.purpose !== 'date' || (next && next.jobId !== record.jobId && next.status !== 'failed')) return;
  // 回复可能刚在云端写完、还没落到本机：Worker 记下的那条留着的话，之后的见面离开提醒会提到一句用户没见过的话。
  try { await ActiveMsgClient.clearClientStateValue(CLOUD_GEN_NAMESPACE, cloudGenDateReplyKey(record.charId), options); } catch (error) {
    console.warn(`${HEADER} 撤回云端记下的见面回复失败（等 TTL 兜底）`, which, error);
  }
};

/**
 * 停止一条已交云端的生成（用户按了停止，或入口判断不再需要）。只管还在跑的，已结束或查不到的不动。
 *
 * 本机收尾在第一个 await 之前同步做完：底账先记上，之后到达的结果一律挡在落地函数外面；登记表那条
 * 随之消失，同一功能可以马上再交一份。调用记录记成「已顶替」，不算失败。云端那一头尽力而为，不抛错。
 *
 * 上传途中也能调：那时任务还没建成，由 trySubmitCloudGeneration 在上传返回后补撤。
 */
export const cancelCloudGenJob = async (jobId: string): Promise<void> => {
  const record = getCloudGenJobById(jobId);
  if (record?.status !== 'running') return;
  markCloudGenJobDone(jobId);
  removeCloudGenJob(jobId);
  settleCloudApiCall({ id: cloudApiCallLogId(jobId), ok: false, superseded: true });
  // 与撤云端各走各的：那两步没有超时，本机占着的东西不该跟着等
  void import('./landers')
    .then(async ({ loadCloudGenLander }) => (await loadCloudGenLander(record.purpose)).onStopped?.(record))
    .catch((error) => console.warn(`${HEADER} ${record.purpose} 停止后的本机收尾出错`, error));
  await revokeRemoteCloudGenJob(record);
};

/**
 * 2.0 不能用了（关了总开关、清空了 Worker 地址）：之后不再向 Worker 发请求，结果取不回来，点名也问不到。
 * 在飞的当场按失败收尾，原因给用户看，可以重试（那时在本机生成）；云端那一头照停止的规矩撤掉，不等它。
 * 不当成停止静默收走：没有人按停止，结果没了要说明。但也不是故障，调用记录写「已顶替」，不进埋点。
 *
 * 任务还没建好的先不动，否则撤回会落在建任务之前；正在落地的让它写完（别的标签页在写的看 saving，
 * 写到一半被杀的到了点名时限照收）。前台巡查会再来。
 */
export const endCloudGenJobsWithoutWorker = async (): Promise<void> => {
  const error = { code: 'amsg2-off', message: '主动消息 2.0 已停用，本次云端生成已取消。请重试。' };
  for (const { jobId } of await withoutSubmitting(listCloudGenJobs().filter((r) => r.status === 'running'))) {
    const record = getCloudGenJobById(jobId); // 前一条收尾时可能已落地或被停止，重读
    if (record?.status !== 'running' || landingCloudGenJobs.has(jobId)) continue;
    if ((record.context as { saving?: true } | null)?.saving && !isCloudGenJobStale(record)) continue;
    markCloudGenJobDone(jobId);
    const failed = markCloudGenJobFailed(jobId, error);
    if (!failed) continue;
    console.warn(`${HEADER} ${failed.purpose} 等待期间主动消息 2.0 已停用，取消`, jobId);
    settleCloudApiCall({ id: cloudApiCallLogId(jobId), ok: false, superseded: true });
    void revokeRemoteCloudGenJob(failed);
    await runFailedHook(failed, error);
  }
};

/**
 * 删角色时：撤掉这个角色还在飞的代跑（取消任务行、清输入），登记表里的记录一并删掉。
 * best-effort，失败只记日志（输入有 TTL 兜底）。
 */
export const purgeCloudGenJobsForChar = async (charId: string): Promise<void> => {
  const { clearCloudGenPending } = await import('./pending');
  for (const purpose of [...CLOUD_GEN_PURPOSES, 'memory-plate'] as const) clearCloudGenPending(purpose, charId);
  const records = readAll().filter((r) => r.charId === charId);
  // 本机生成的结果没有登记记录，也要让界面知道刚清掉的那份没了
  if (records.length === 0) { notify(); return; }
  writeAll(readAll().filter((r) => r.charId !== charId));
  // 一起撤，不逐份等：撤回记号要当场全打上，还在上传的那几份返回时才认得出
  await Promise.all(records.filter((r) => r.status === 'running').map((record) => {
    settleCloudApiCall({ id: cloudApiCallLogId(record.jobId), ok: false });
    return revokeRemoteCloudGenJob(record);
  }));
};
