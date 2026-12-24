/**
 * 代跑登记表（localStorage，按用户空间各存一份）：每交一次记一条，从交出到不再用得着都在这一处。
 *
 *   running  已交出（或正在交），还没有结论
 *   landed   落地了，等界面或后台整理收走
 *   failed   没成。点名判丢的（lost）只是没等到，晚到的结果照样收
 *   closed   不再用得着：停止、撤回、作废、被同一件事的下一份取代、收走。只留编号，用来认出重放和晚到的结果
 *
 * 交任务之前就写下 running：答复丢在路上时它是唯一的痕迹。记录不删，同一份结果会到达不止一次
 * （推送直达一次、补收又一次），落地不是幂等的，靠它认出来。closed 是终点，之后谁也改不动。
 *
 * 同一件事（角色 + 功能 + subject）云端同时只跑一份。上一份还没有结论时，新的一份发起之前先问一次云端
 * （askCloudGenSlot），全部用途都走这一处。
 *
 * 描述的是这台设备上的进度，不进备份、不随迁入为新用户带走（见 userSpaceBackup 的 privateLocalExcluded
 * 与 independentUserRemap 的 canMigrateLocalKey）。
 */

import { sleep, throwIfAborted } from '../abortSignal';
import { cloudApiCallLogId, settleCloudApiCall } from '../apiCallLog';
import { CLOUD_GEN_NAMESPACE, CLOUD_GEN_TOTAL_TIMEOUT_MS, cloudGenDateReplyKey, cloudGenJobKey, cloudGenSerializeKey, isCloudGenPurpose, isWaitedInPlaceCloudGenPurpose } from '../amsgCloudGenJob';
import { heldLockNames, runExclusive } from '../webLock';
import { trackCloudGenOutcome, type CloudGenSettleDetail } from './analytics';
import { CLOUD_GEN_JOBS_KEY, CLOUD_GEN_PURPOSE_META, type CloudGenJobRecord, type CloudGenPurpose } from './types';

export { CLOUD_GEN_JOBS_KEY, isCloudGenStorageKey } from './types';

/** running 超过这么久，前台巡查就去问一次云端任务状态。只管巡查多久问一次，能不能重新发起看问到的结果。 */
export const CLOUD_GEN_STALE_MS = 20 * 60_000;
/**
 * 用户在原处等、交任务时又没等到 Worker 答复的那种，过这么久巡查就去问：任务多半没建成，
 * 按 20 分钟算的话界面会一直停在等待中。请求还没返回的不算（见 whileSubmittingCloudGen），没等到答复的从断开那一刻起算。
 */
export const CLOUD_GEN_UNACCEPTED_STALE_MS = 30_000;

/**
 * 云端一直停在「待执行」、从最后一次有人领走它（没人领过就是从交出）算起满这么久：没有在跑，撤掉按失败收尾。
 * 正在跑的在上游也是「待执行」，区分不出来，所以按时长判：一份最长跑 CLOUD_GEN_TOTAL_TIMEOUT_MS，取三倍，
 * 留给排在同组上一份后面、读输入和图片、中途断掉后被重新领走。跑着的不会等到这个时候。
 */
export const CLOUD_GEN_STUCK_MS = 3 * CLOUD_GEN_TOTAL_TIMEOUT_MS;

/** 前台巡查该不该去问这一条了。 */
export const isCloudGenJobStale = (record: CloudGenJobRecord, now = Date.now()): boolean =>
  record.status === 'running' && (isWaitedInPlaceCloudGenPurpose(record.purpose) && !record.acceptedAt
    ? now - (record.unansweredAt ?? record.submittedAt) > CLOUD_GEN_UNACCEPTED_STALE_MS
    : now - record.submittedAt > CLOUD_GEN_STALE_MS);

/** 落地、失败的记录留这么久（从有结论时算），界面没收走也收掉。 */
export const CLOUD_GEN_RECORD_MAX_AGE_MS = 24 * 60 * 60_000;
/** 还可能有结果回来的（在跑的、判丢的）从交出时算留这么久：关掉应用过个周末再打开，那份已经付过费的结果还收得下。后台整理的不按时间收，见 isExpired。 */
export const CLOUD_GEN_OPEN_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** 后台整理一直问不到云端，满这么久就在记忆宫殿里提示用户。 */
export const CLOUD_GEN_STALLED_MS = 3 * 24 * 60 * 60_000;
/** 占着写库最多算这么久，与结果分发队列放行的时限相同。写到一半页面被杀的，过后又可以停止。 */
const SAVING_MAX_MS = 60_000;
/** 拉收件箱账本最多等这么久。拉取本身不掐断，拉完照样落地，只是这一次先按没读成算。 */
const DRAIN_WAIT_MS = 30_000;
/** closed 留几条：够挡住重放和几份结果先后回来。 */
const CLOSED_KEEP = 50;

/** 点名没有下文。只是没等到，结果晚到仍然收。 */
export const CLOUD_GEN_LOST: { code: string; message: string } = { code: 'lost', message: '云端任务已结束，但未收到结果' };
/** 任务建好了，但一直没有开始跑（后台任务暂停、起跳之后中途断掉），已经撤掉。 */
const CLOUD_GEN_NOT_STARTED = { code: 'not-started', message: '云端任务未能开始运行。请重试。' };

const HEADER = '[cloud-gen]';

// ─── 登记表 ───────────────────────────────────────────

const STATUSES: ReadonlySet<unknown> = new Set(['running', 'landed', 'failed', 'closed']);
const isRecord = (value: unknown): value is CloudGenJobRecord => {
  const r = value as Partial<CloudGenJobRecord> | null;
  return !!r && typeof r.jobId === 'string' && typeof r.charId === 'string' && isCloudGenPurpose(r.purpose)
    && typeof r.uuid === 'string' && typeof r.submittedAt === 'number' && typeof r.snapshotAt === 'number'
    && STATUSES.has(r.status);
};

/** 晚到的结果还收不收：在跑的、点名判丢的收；落过地的、停止的、被取代的、云端明确报失败的不收。只有这一处判断。 */
export const acceptsCloudGenResult = (record: CloudGenJobRecord): boolean =>
  record.status === 'running' || (record.status === 'failed' && record.error?.code === CLOUD_GEN_LOST.code);

/**
 * 之前判过丢的，含因为问不到又改回在跑的。那一次已经收过调用记录、报过统计、做过失败收尾，之后的结局据此不重复报。
 */
export const wasCloudGenJobLost = (record: CloudGenJobRecord): boolean =>
  record.lostAt !== undefined || record.error?.code === CLOUD_GEN_LOST.code;

/** 后台整理落地之后还要在队列外处理，由处理的一方收走：closed 就是处理过了。 */
const isAwaitingProcess = (record: CloudGenJobRecord): boolean => record.status === 'landed' && !!CLOUD_GEN_PURPOSE_META[record.purpose].silent;

/**
 * 后台整理还可能有结果回来的，留到问出结论、停止或收掉为止：按时间收的话，下一次自动触发会当成没有上一份，
 * 在本机把已经付过费的再做一遍。
 */
const isExpired = (record: CloudGenJobRecord, now: number): boolean => acceptsCloudGenResult(record)
  ? !CLOUD_GEN_PURPOSE_META[record.purpose].silent && now - record.submittedAt > CLOUD_GEN_OPEN_MAX_AGE_MS
  : !isAwaitingProcess(record) && now - (record.settledAt ?? record.submittedAt) > CLOUD_GEN_RECORD_MAX_AGE_MS;

const toClosed = (r: CloudGenJobRecord, now: number): CloudGenJobRecord => ({
  jobId: r.jobId, purpose: r.purpose, charId: r.charId, charName: '', uuid: r.uuid,
  submittedAt: r.submittedAt, snapshotAt: r.snapshotAt, status: 'closed', notify: false, context: null, settledAt: now,
  ...(r.subject === undefined ? {} : { subject: r.subject }),
  ...(r.revoked ? { revoked: true as const } : {}),
});

/**
 * 等满七天也没有结论的，到期那一刻收账：之后结果来不来都不再经过收尾，调用记录会一直停在「生成中」。
 * 当场写回，免得下一次读又收一遍；写不进去就留到写得进的那次。判过丢的那时已经收过。
 */
const settleTimedOut = (timedOut: CloudGenJobRecord[], records: CloudGenJobRecord[]): void => {
  try { localStorage.setItem(CLOUD_GEN_JOBS_KEY, JSON.stringify(records)); } catch (error) {
    console.warn(`${HEADER} 到期的登记收不掉，下次再收`, error);
    return;
  }
  for (const { jobId, purpose } of timedOut) {
    settleCloudApiCall({ id: cloudApiCallLogId(jobId), ok: false });
    trackCloudGenOutcome(purpose, 'failed', { error: CLOUD_GEN_LOST, leftPage: true });
  }
};

const readAll = (): CloudGenJobRecord[] => {
  let stored: CloudGenJobRecord[];
  try {
    const parsed = JSON.parse(localStorage.getItem(CLOUD_GEN_JOBS_KEY) || '[]');
    stored = Array.isArray(parsed) ? parsed.filter(isRecord) : [];
  } catch {
    return [];
  }
  const now = Date.now();
  const records = stored.map((r) => {
    if (r.status !== 'closed' && isExpired(r, now)) return toClosed(r, now);
    return r.saving && now - r.saving > SAVING_MAX_MS ? { ...r, saving: undefined } : r;
  });
  const timedOut = stored.filter((r, i) => r.status === 'running' && records[i].status === 'closed' && !wasCloudGenJobLost(r));
  if (timedOut.length > 0) settleTimedOut(timedOut, records);
  return records;
};

const listeners = new Set<() => void>();
const notify = () => { for (const cb of listeners) { try { cb(); } catch { /* 一个订阅者出错不连累别的 */ } } };

const writeAll = (records: CloudGenJobRecord[]): void => {
  const closed = records.filter((r) => r.status === 'closed').sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0));
  const dropped = new Set(closed.slice(CLOSED_KEEP));
  const kept = dropped.size ? records.filter((r) => !dropped.has(r)) : records;
  try {
    if (kept.length === 0) localStorage.removeItem(CLOUD_GEN_JOBS_KEY);
    else localStorage.setItem(CLOUD_GEN_JOBS_KEY, JSON.stringify(kept));
  } catch (error) {
    console.warn(`${HEADER} 登记表写不进去`, error);
  }
  notify();
};

/** 还用得着的记录（closed 的不算）。 */
export const listCloudGenJobs = (): CloudGenJobRecord[] => readAll().filter((r) => r.status !== 'closed');

/** 最近交出的那一条；同一毫秒交出的，后登记的算新。 */
const latestOf = (records: CloudGenJobRecord[]): CloudGenJobRecord | null =>
  records.reduce<CloudGenJobRecord | null>((last, r) => (last && last.submittedAt > r.submittedAt ? last : r), null);

/** 这个角色这个功能最近的那一条。 */
export const getCloudGenJob = (charId: string, purpose: CloudGenPurpose): CloudGenJobRecord | null =>
  latestOf(listCloudGenJobs().filter((r) => r.charId === charId && r.purpose === purpose));

export const getCloudGenJobById = (jobId: string): CloudGenJobRecord | null =>
  listCloudGenJobs().find((r) => r.jobId === jobId) ?? null;

/**
 * 自动的后台整理是不是因为一直问不到云端停住了：有一份在等结论，而且问不到已满三天。给了角色只看这个角色的：
 * 别的角色没有在等的，问不到时照常在本机整理。
 */
export const isBackgroundCloudGenStalled = (charId?: string, now = Date.now()): boolean =>
  listCloudGenJobs().some((r) => r.status === 'running' && !!CLOUD_GEN_PURPOSE_META[r.purpose].silent
    && (charId === undefined || r.charId === charId)
    && r.unreachableSince !== undefined && now - r.unreachableSince >= CLOUD_GEN_STALLED_MS);

/** 登记过、已经不再用得着。没登记过的返回 false。 */
export const isCloudGenJobClosed = (jobId: string): boolean => readAll().some((r) => r.jobId === jobId && r.status === 'closed');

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

/**
 * 新交一份。这个角色这个功能已有结论的旧记录随之收走，除了两种：还可能有结果回来的，只收同一件事的那条，另一件事
 * 晚到的照样能落地；后台整理落地后还没处理完的，留给处理的一方收，收早了会被当成处理过。
 */
export const putCloudGenJob = (record: CloudGenJobRecord): void => {
  installLeaveWatch();
  const now = Date.now();
  writeAll([
    ...readAll().filter((r) => r.jobId !== record.jobId).map((r) => (
      r.status !== 'closed' && r.charId === record.charId && r.purpose === record.purpose
        && (acceptsCloudGenResult(r) ? r.subject === record.subject : !isAwaitingProcess(r)) ? toClosed(r, now) : r)),
    record,
  ]);
};

/** 改一条；不在了或已经 closed 就什么都不做，返回 null。 */
export const updateCloudGenJob = (jobId: string, patch: Partial<CloudGenJobRecord>): CloudGenJobRecord | null => {
  const all = readAll();
  const index = all.findIndex((r) => r.jobId === jobId && r.status !== 'closed');
  if (index < 0) return null;
  all[index] = { ...all[index], ...patch, jobId };
  writeAll(all);
  return all[index];
};

/** 这一份不再用得着：之后到达的结果一律不收，同一件事可以马上再发起。 */
export const closeCloudGenJob = (jobId: string): void => {
  const all = readAll();
  const index = all.findIndex((r) => r.jobId === jobId && r.status !== 'closed');
  if (index < 0) return;
  all[index] = toClosed(all[index], Date.now());
  writeAll(all);
};

/** 给登记表里没有的一份留个编号（别的设备交的、旧格式的门牌整理），同一份再到就认得出。 */
export const noteClosedCloudGenJob = ({ jobId, charId, purpose }: Pick<CloudGenJobRecord, 'jobId' | 'charId' | 'purpose'>): void => {
  const all = readAll();
  if (all.some((r) => r.jobId === jobId)) return;
  const now = Date.now();
  writeAll([...all, { jobId, charId, purpose, charName: '', uuid: '', submittedAt: now, snapshotAt: now, status: 'closed', notify: false, context: null, settledAt: now }]);
};

/** 界面收走一条（用户点了「进入」、关掉小条，或原因已经看过）。在跑的不收；判丢的只标看过，结果晚到还要它。 */
export const dismissCloudGenJob = (jobId: string): void => {
  const record = getCloudGenJobById(jobId);
  if (!record || record.status === 'running') return;
  if (acceptsCloudGenResult(record)) updateCloudGenJob(jobId, { seen: true });
  else closeCloudGenJob(jobId);
};

/** 标成失败（调用记录那笔由调用方收）。不在了返回 null。 */
export const markCloudGenJobFailed = (jobId: string, error: { code: string; message: string }): CloudGenJobRecord | null =>
  updateCloudGenJob(jobId, { status: 'failed', error, settledAt: Date.now(), saving: undefined, unreachableSince: undefined });

/**
 * 落地函数写库之前调用：同步占住这份结果。返回 false 表示已经被停止、撤掉或收成失败，不能再写。
 * 等在原处的那一轮随之收起停止键，不会出现「显示已停止、内容却写进去了」。
 * 上次写到一半、或别的标签页写完了的（landed）照样放行，由落地函数自己认出已经写过。
 */
export const claimCloudGenSave = (jobId: string): boolean => {
  const record = getCloudGenJobById(jobId);
  if (!record || !acceptsCloudGenResult(record) && record.status !== 'landed') return false;
  return !!updateCloudGenJob(jobId, { saving: Date.now() });
};

// ─── 此刻有人在原处等的那几份 ─────────────────────────

const awaited = new Map<string, number>();
/** 等待期间登记一下，前台巡查对它拉得勤。返回取消登记。 */
export const markCloudGenJobAwaited = (jobId: string): (() => void) => {
  awaited.set(jobId, (awaited.get(jobId) ?? 0) + 1);
  return () => { const left = (awaited.get(jobId) ?? 1) - 1; if (left > 0) awaited.set(jobId, left); else awaited.delete(jobId); };
};
export const isCloudGenJobAwaited = (jobId: string): boolean => awaited.has(jobId);

// ─── 正在交、正在落地的那几份 ─────────────────────

const submitLock = (jobId: string): string => `sully-cloud-gen-submit:${jobId}`;
const landLock = (jobId: string): string => `sully-cloud-gen-land:${jobId}`;

/**
 * 交任务的请求（上传输入、建任务）放在这里跑。弱网下它可能超过半分钟，这期间云端还没有这一行，去问会误判成丢失，
 * 随后任务照样建成、照样计费。登记是各标签页共用的，所以持一把浏览器锁：页面被杀时锁自己释放，那份照常去问。
 */
export const whileSubmittingCloudGen = <T>(jobId: string, submit: () => Promise<T>): Promise<T> => runExclusive(submitLock(jobId), submit);

/** 落地放在这里跑（results.ts）：同一份会同时从推送和补收两条腿到，开着几个标签页时每页都会到。 */
export const whileLandingCloudGen = <T>(jobId: string, land: () => Promise<T>): Promise<T> => runExclusive(landLock(jobId), land);

/** 去掉哪个标签页正在交、或正在落地的。 */
const withoutBusy = async (records: CloudGenJobRecord[], locks: Array<(jobId: string) => string>): Promise<CloudGenJobRecord[]> => {
  if (records.length === 0) return records;
  const held = await heldLockNames();
  return records.filter(({ jobId }) => !locks.some((lock) => held.has(lock(jobId))));
};

// ─── 问云端 ───────────────────────────────────────────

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
 * 一份没成，从在等到失败的收尾只走这一处（云端报失败、结果取不回或不合格、点名没下文）：登记标失败、统计报一次、
 * 交给落地函数收尾。调用记录由调用方收，它手里可能有用量。已经有结论的什么都不做。
 *
 * 之前判过丢的，后两样当时都做过：登记换成这次的原因，不再报一遍；后台整理的失败仍从第一次算起，重试间隔不重新计。
 * 只有用户又在原处等了它一轮的，还要再告诉他一次。
 */
export const failCloudGenJob = async (
  jobId: string, error: { code: string; message: string }, detail: CloudGenSettleDetail = {},
): Promise<void> => {
  const record = getCloudGenJobById(jobId);
  if (!record || !acceptsCloudGenResult(record)) return;
  const silent = !!CLOUD_GEN_PURPOSE_META[record.purpose].silent;
  const lost = wasCloudGenJobLost(record);
  const failed = markCloudGenJobFailed(jobId, error);
  if (!failed) return;
  if (lost && silent) updateCloudGenJob(jobId, { settledAt: record.lostAt ?? record.settledAt });
  if (!lost) trackCloudGenOutcome(record.purpose, 'failed', { leftPage: cloudGenJobLeftPage(record), ...detail, error });
  if (record.status === 'running' && !(lost && silent)) await runFailedHook(failed, error);
};

/**
 * 问一次云端，把有结论的几份收掉：结果好了的当场落地，任务失败、没了或一直没开始跑的标失败。还在跑、问不到的记成 running。
 *
 * 任务行消失时结果多半正躺在账本上，所以下结论之前先拉一次账本，让结果先落地；账本没读成就不下结论。
 * 这一趟排在查状态之后，查之前刚写进账本的结果也不会漏。
 */
const consultCloud = async (records: CloudGenJobRecord[], now = Date.now()): Promise<void> => {
  const asked = await withoutBusy(records, [submitLock]);
  if (asked.length === 0) return;
  const { ActiveMsgClient } = await import('../activeMsgClient');
  /** 没有结论的：判丢过的也改回在跑，巡查会接着问，用户随时可以停止。`reached` 是这一次有没有问到云端。 */
  const stillRunning = ({ jobId }: CloudGenJobRecord, reached: boolean) => {
    const current = getCloudGenJobById(jobId); // 问的这一会儿它可能已经落地
    if (!current || !acceptsCloudGenResult(current)) return;
    const lost = current.status === 'failed';
    if (reached && !lost && current.unreachableSince === undefined) return;
    // 问不到的每次都写一遍：界面靠登记的变化重算满没满三天
    updateCloudGenJob(jobId, {
      unreachableSince: reached ? undefined : current.unreachableSince ?? now,
      ...(lost ? { status: 'running', error: undefined, settledAt: undefined, seen: undefined, lostAt: current.lostAt ?? current.settledAt } : {}),
    });
  };
  const ended: Array<{ record: CloudGenJobRecord; error: { code: string; message: string } }> = [];
  await Promise.all(asked.map(async (record) => {
    try {
      const status = await ActiveMsgClient.getRemoteTaskStatus(record.uuid);
      if (status.state === 'pending') {
        if (now - record.submittedAt - (status.touchedAfterMs ?? 0) < CLOUD_GEN_STUCK_MS) return stillRunning(record, true);
        ended.push({ record, error: CLOUD_GEN_NOT_STARTED });
        return;
      }
      ended.push({
        record,
        error: status.state === 'completed'
          ? { code: status.lastError?.errorCode || 'generation-failed', message: status.lastError?.reason || '云端生成失败' }
          : CLOUD_GEN_LOST,
      });
    } catch (error) {
      console.warn(`${HEADER} ${record.purpose} 问不到云端任务的状态，按还在跑算（job ${record.jobId}）`, error);
      stillRunning(record, false);
    }
  }));
  if (ended.length === 0) return;
  const { drainOutboxAndFlush } = await import('../activeMsgRuntime');
  const entries = await Promise.race([drainOutboxAndFlush('云端生成补收'), sleep(DRAIN_WAIT_MS).then(() => null)]);
  for (const { record, error } of ended) {
    const current = getCloudGenJobById(record.jobId);
    if (!current || !acceptsCloudGenResult(current)) continue; // 刚落地、被取消，或另一趟已经收过
    // 账本没读成，或结果就在账本上、只是这次没落成：下次再来
    if (!entries || entries.some((entry) => entry.push?.jobId === record.jobId)) { stillRunning(current, !!entries); continue; }
    if (current.status === 'failed' && error.code === CLOUD_GEN_LOST.code) continue; // 早就判过丢，提示和收尾都做过
    if (error === CLOUD_GEN_NOT_STARTED) {
      // 撤成功才算没了：没撤掉的说不定这时又跑起来，再交一份就是付两次。撤的时候已经不在的，是刚刚跑完，下次再问
      const gone = await ActiveMsgClient.cancelTask(record.uuid).then(({ alreadyGone }) => alreadyGone, (cancelError) => {
        console.warn(`${HEADER} ${record.purpose} 一直没有开始运行，但撤不掉，按还在跑算（job ${record.jobId}）`, cancelError);
        return null;
      });
      if (gone !== false) { stillRunning(current, gone !== null); continue; }
      void clearRemoteCloudGenInput(record);
    }
    console.warn(`${HEADER} ${record.purpose} 交出 ${Math.round((now - record.submittedAt) / 60_000)} 分钟没有结果（${error.code}），标为失败`, record.jobId);
    settleCloudApiCall({ id: cloudApiCallLogId(record.jobId), ok: false });
    await failCloudGenJob(record.jobId, error); // 不知道云端是什么时候结束的，用时报「未知」
  }
};

/** 跑太久的 running 去问一次云端。界面打开时调一次，前台巡查里到点也调。 */
export const sweepStaleCloudGenJobs = async (now = Date.now()): Promise<void> => {
  await consultCloud(readAll().filter((r) => isCloudGenJobStale(r, now)), now);
};

/** 要找哪一份：功能必给；角色不给就是全部角色（哔哔刷新每次随机抽角色）；subject 给了只认同一件事。 */
export interface CloudGenSlotQuery {
  purpose: CloudGenPurpose;
  charId?: string;
  subject?: string;
}

/**
 * 发起新的一份之前问一次：上一份还没有结论的话，现在到底怎么样了。各用途能不能重新发起只看这里的回答。
 *   null            没有上一份，或已经失败、云端查不到了：可以发起。确定没了的那份随之收走，由新的取代；
 *                   后台整理刚问出没了的先留着，提取的失败间隔从登记里读，要撑过重开。下次再问仍没有才收
 *   status running  还在跑，或这一刻问不到云端：接着等它，不交新的。问不到不等于没有，再交一份就是付两次钱；
 *                   一直问不到时用户可以停止，停止之后再发起就不再问
 *   status landed   刚刚落地：直接用
 *
 * 只在有没落地的上一份时才发请求。用户亲手停止的、已经落地的不算上一份：前者就是不要了，后者再点是要一份新的。
 * 问的半路 signal 中断时连上一份一起停：界面上显示着的就是它。它已经开始写库的停不了，用 onSaving 收起停止键。
 */
export const askCloudGenSlot = async (
  { purpose, charId, subject }: CloudGenSlotQuery, { signal, onSaving }: { signal?: AbortSignal; onSaving?: () => void } = {},
): Promise<CloudGenJobRecord | null> => {
  const listOpen = () => listCloudGenJobs().filter((r) => r.purpose === purpose && (charId === undefined || r.charId === charId)
    && acceptsCloudGenResult(r) && (subject === undefined || r.subject === subject));
  if (listOpen().length === 0) return null;
  // 读不到配置时不下结论，照问；那一步同样会按问不到算
  await endUnreachableCloudGenJobs().catch((error) => console.warn(`${HEADER} 读不到主动消息 2.0 的配置`, error));
  throwIfAborted(signal);
  const open = listOpen();
  const stop = () => { for (const { jobId } of open) void cancelCloudGenJob(jobId); };
  signal?.addEventListener('abort', stop, { once: true });
  const unsubscribe = subscribeCloudGenJobs(() => { if (open.some(({ jobId }) => getCloudGenJobById(jobId)?.saving)) onSaving?.(); });
  try { await consultCloud(open); } finally { unsubscribe(); signal?.removeEventListener('abort', stop); }
  throwIfAborted(signal);
  const now = open.map((r) => getCloudGenJobById(r.jobId));
  const found = now.find((r) => r?.status === 'running') ?? now.find((r) => r?.status === 'landed') ?? null;
  // 后台整理每轮触发都来问一次，在跑就让路，报出来只是同一份反复计数
  if (found && !(found.status === 'running' && CLOUD_GEN_PURPOSE_META[purpose].silent)) {
    trackCloudGenOutcome(purpose, 'reused', found.status === 'running' ? 'waiting' : 'landed');
  }
  if (!found) for (const [i, r] of now.entries()) {
    if (r && acceptsCloudGenResult(r) && !(CLOUD_GEN_PURPOSE_META[purpose].silent && open[i].status === 'running')) closeCloudGenJob(r.jobId);
  }
  return found;
};

// ─── 收尾 ─────────────────────────────────────────────

/** 正在上传的一方查它（可能是另一个标签页）：撤回赶在任务建成之前就发完了，等它建成要再撤一次。 */
export const isCloudGenJobRevoked = (jobId: string): boolean => readAll().some((r) => r.jobId === jobId && r.revoked === true);

/** 同一分组里刚停下的那一份的任务编号。撤回可能还没发到，下一份建任务时顺带顶替它，免得被它挡在分组串行后面。 */
export const stoppedCloudGenTaskUuid = (charId: string, purpose: CloudGenPurpose, subject?: string): string | undefined => {
  const group = cloudGenSerializeKey(charId, purpose, subject);
  const last = latestOf(readAll().filter((r) => r.uuid && cloudGenSerializeKey(r.charId, r.purpose, r.subject) === group));
  return last?.revoked ? last.uuid : undefined;
};

/** 本机这一头先收：收走登记、记下已撤回。要在第一个 await 之前调。 */
const closeAsRevoked = (jobId: string): void => {
  const all = readAll();
  const index = all.findIndex((r) => r.jobId === jobId);
  if (index < 0 || all[index].revoked) return;
  all[index] = toClosed({ ...all[index], revoked: true }, Date.now());
  writeAll(all);
};

/** 清掉交给云端的输入。失败只记日志（有 TTL 兜底）。 */
const clearRemoteCloudGenInput = async (record: CloudGenJobRecord): Promise<void> => {
  const options = { allowWhenDisabled: true };
  const which = { purpose: record.purpose, jobId: record.jobId, uuid: record.uuid };
  const { ActiveMsgClient } = await import('../activeMsgClient');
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
 * 撤掉云端那一头：取消任务行、清输入。失败只记日志（漏网的结果由登记表挡住，输入有 TTL 兜底）。
 * 总开关刚关掉时也照发，否则云端照样跑完、照样计费；Worker 地址已清空的撤不了。
 */
export const revokeRemoteCloudGenJob = async (record: CloudGenJobRecord): Promise<void> => {
  const { ActiveMsgClient } = await import('../activeMsgClient');
  try { await ActiveMsgClient.cancelTask(record.uuid, { allowWhenDisabled: true }); } catch (error) {
    console.warn(`${HEADER} 取消云端任务失败（输入照撤）`, { purpose: record.purpose, jobId: record.jobId, uuid: record.uuid }, error);
  }
  await clearRemoteCloudGenInput(record);
};

/**
 * 停止一条已交云端的生成（用户按了停止，或入口判断不再需要）。已经有结论的不动，判丢的也算没结论。
 * 已经开始写库的也不动：内容照样会写进去，不能显示成停止。
 *
 * 本机收尾在第一个 await 之前同步做完：登记收走，之后到达的结果一律挡在落地函数外面，同一功能可以
 * 马上再交一份。调用记录记成「已顶替」，不算失败。云端那一头尽力而为，不抛错。
 *
 * 上传途中也能调：那时任务还没建成，由 trySubmitCloudGeneration 在上传返回后补撤。
 */
export const cancelCloudGenJob = async (jobId: string): Promise<void> => {
  const record = getCloudGenJobById(jobId);
  if (!record || !acceptsCloudGenResult(record) || record.saving) return;
  closeAsRevoked(jobId);
  settleCloudApiCall({ id: cloudApiCallLogId(jobId), ok: false, superseded: true });
  // 与撤云端各走各的：本机占着的东西不该跟着网络等
  void import('./landers')
    .then(async ({ loadCloudGenLander }) => (await loadCloudGenLander(record.purpose)).onStopped?.(record))
    .catch((error) => console.warn(`${HEADER} ${record.purpose} 停止后的本机收尾出错`, error));
  await revokeRemoteCloudGenJob(record);
};

/**
 * 这几份的结果不会再有了，是用户自己的操作造成的：当场按失败收尾，原因给用户看，可以重试；云端那一头照停止的
 * 规矩撤掉，不等它。不当成停止静默收走：没有人按停止，结果没了要说明。但也不是故障，调用记录写「已顶替」，不进埋点。
 *
 * 任务还没建好的先不动，否则撤回会落在建任务之前；正在落地的让它写完。前台巡查会再来。
 */
const withdraw = async (reasonOf: (record: CloudGenJobRecord) => { code: string; message: string } | null): Promise<void> => {
  const open = listCloudGenJobs().filter((r) => acceptsCloudGenResult(r) && reasonOf(r));
  for (const { jobId } of await withoutBusy(open, [submitLock, landLock])) {
    const record = getCloudGenJobById(jobId); // 前一条收尾时可能已落地或被停止，重读
    if (!record || !acceptsCloudGenResult(record)) continue;
    if (record.status === 'failed') { closeCloudGenJob(jobId); continue; } // 判丢时已经提示过
    const error = reasonOf(record)!;
    const failed = markCloudGenJobFailed(jobId, error);
    if (!failed) continue;
    console.warn(`${HEADER} ${failed.purpose} 等待期间取消（${error.code}）`, jobId);
    settleCloudApiCall({ id: cloudApiCallLogId(jobId), ok: false, superseded: true });
    void revokeRemoteCloudGenJob(failed);
    await runFailedHook(failed, error);
  }
};

/**
 * 收掉结果取不回来的：关了 2.0 总开关、清空了 Worker 地址之后不再向 Worker 发请求；换了一台 Worker 的，
 * 新的那台查不到旧任务。前台巡查和发起之前都会调。读不到配置时抛错，不下结论。
 */
export const endUnreachableCloudGenJobs = async (): Promise<void> => {
  const [{ ActiveMsgStore }, { isAmsg2WorkerActive }] = await Promise.all([import('../activeMsgStore'), import('../amsgGlobalGate')]);
  const config = await ActiveMsgStore.getGlobalConfig();
  const active = isAmsg2WorkerActive(config);
  await withdraw((record) => !active ? { code: 'amsg2-off', message: '主动消息 2.0 已停用，本次云端生成已取消。请重试。' }
    : record.workerUrl && record.workerUrl !== config.workerUrl ? { code: 'worker-changed', message: '主动消息 2.0 的 Worker 已更换，本次云端生成已取消。请重试。' }
      : null);
};

/** 清空云端数据之后调：任务已经全部取消。 */
export const endClearedCloudGenJobs = (): Promise<void> =>
  withdraw(() => ({ code: 'cloud-cleared', message: '云端数据已清空，本次云端生成已取消。请重试。' }));

/**
 * 删角色时：撤掉这个角色还在飞的代跑（取消任务行、清输入），登记和待处理的结果一并收走。
 * best-effort，失败只记日志（输入有 TTL 兜底）。
 */
export const purgeCloudGenJobsForChar = async (charId: string): Promise<void> => {
  const { clearAllCloudGenPending } = await import('./pending');
  clearAllCloudGenPending(charId);
  const records = listCloudGenJobs().filter((r) => r.charId === charId);
  // 本机生成的结果没有登记记录，也要让界面知道刚清掉的那份没了
  if (records.length === 0) { notify(); return; }
  const open = records.filter(acceptsCloudGenResult);
  // 一起收，不逐份等：还在上传的那几份返回时要认得出已撤回
  for (const { jobId } of open) closeAsRevoked(jobId);
  for (const { jobId } of records) closeCloudGenJob(jobId);
  await Promise.all(open.map((record) => {
    settleCloudApiCall({ id: cloudApiCallLogId(record.jobId), ok: false });
    return revokeRemoteCloudGenJob(record);
  }));
};
