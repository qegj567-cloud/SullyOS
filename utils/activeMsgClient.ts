import { getThinkingChainSettings } from './thinkingChainPrompt';
import { BILINGUAL_TAIL_REMINDER, buildChatOutputStylePrompt, readChatTranslationConfig } from './chatOutputStylePrompt';
import { buildReproductionTask, DIAGNOSTIC_NAMESPACE, diagnosticRunId, type DiagnosticEvent } from './amsgReproduction';
import { readStoredMainApi, resolveEffectiveSlot } from './apiSlots';
import { resolveDialogueApi } from './characterApi';
import { isMonthlyRecallEnabled } from './monthlyRecall';
import { isAnthropicEndpoint } from './llmEndpoint';
import { announceEmotionDone } from './chatGenEvents';
import {
  ensureProviderConsent, hasProviderConsent, isProviderConsentDeclined, ProviderConsentDeclinedError, providerHostOf,
  requireProviderConsent,
} from './providerConsent';
import { registerScheduledToolEnv, resolveScheduledLlmParams } from './dialogueLlmParams';
import { resolveCharacterUser } from './userPersona';
import type { AmsgProactiveKind } from './amsgFireSkipResult';
import { collectDeferredWorldbookRolls, deferWorldbookRolls, filterWorldbooksForProactive, hasWorldbookRollMarker } from './worldbook';
import { ackStoppedReplyReceipts, stoppedReplyStateEntries } from './amsgStoppedReplyClient';
import { loadCharacterContextMessages } from './chatContextRange';
import { expandHomeContextHistory } from './homeContextSegments';
import { protectPendingChatTurn } from './storyTheaterTimeline';
import { canReusePalaceRecall, renderSmartContextGuidance, type PreparedPalaceRecall } from './memoryPalace/smartContext';
import { readRecallRuntimeSnapshot, type RecallTrace } from './memoryPalace/trace';
import { CLOUD_GEN_PURPOSES, type CloudGenPurpose } from './amsgCloudGenJob';
import { ReiClient, classifyClientStateWrite, hashStateValue } from '@rei-standard/amsg-client';
import { createCloudDataSession } from './amsgCloudData';
import {
  AMSG_CRON_TRIGGER_EVENT,
  createAmsgGlobalDisabledError,
  isAmsg2GloballyEnabled,
  isAmsg2WorkerActive,
  readMasterPausedCron,
  writeManualPausedCron,
  writeMasterPausedCron,
} from './amsgGlobalGate';
import { resolveWorkerFetchBase } from './amsgRelay';
import { captureCloudOwnerGenerations, rememberCloudOwnerGeneration, stampCloudWrite, captureCloudWriteCheck, invalidateCloudOwnerWrites } from './amsgCloudOwnerGeneration';
import {
  ActiveMsg2CharacterConfig,
  ActiveMsg2ExpirePolicy,
  ActiveMsg2GlobalConfig,
  ActiveMsg2Mode,
  ActiveMsg2Recurrence,
  ActiveMsg2TaskRecord,
  APIConfig,
  CharacterProfile,
  Emoji,
  EmojiCategory,
  GroupProfile,
  Message,
  RealtimeConfig,
  UserProfile,
} from '../types';
import { getLastRealUserMessageAt } from './amsg2ExpireGuard';
import { getLastAwayAnchorAt } from './awayMessageCore';
import { throwIfAborted } from './abortSignal';
import { sortMessagesChronologically } from './dateHistory';
import { AMSG_BUNDLE_VERSION, compareBundleVersions } from './amsgBundleVersion';
import { recordRescueFromConfigCheck } from './amsgRescueAlert';
import { describeD1LimitCode } from './amsgD1Limits';
import { explainCfTokenRejection, parseAmsgBundleChannel, parseAmsgSelfUpdateState, type AmsgBundleChannel, type AmsgSelfUpdateReport } from './amsgSelfUpdateState';
import { RELEASE_CHANNEL } from './releaseChannel';
import { AMSG_AWAY_DELAY_META, AMSG_AWAY_MESSAGE_META, AMSG_AWAY_QUIET_META, AMSG_DATE_LEAVE_META, AMSG_DATE_LEAVE_DELAY_META, buildAwayTaskInstruction, buildDateLeaveInstruction, buildTaskInstruction, resolveSendAtMs } from './amsgFireSchedule';
import {
  getPendingTasks, isAmsg2EnabledForChar,
  parseRemoteTaskLastError, RemoteTaskLastError, type RemoteTaskProjection,
  resolveExpirePolicy, toDatetimeLocalValue,
} from './amsg2Tasks';
import {
  AMSG_DAILY_SENDS_KEY,
  AMSG_LIMITS_KEY,
  type AmsgDailySends,
  buildAmsgLimitsRecord,
  parseDailySends,
  resolveAmsgLimits,
} from './amsgLimits';
import { AMSG_CHAT_PRESENCE_KEY, AmsgChatPresence } from './amsgChatPresence';
import {
  AmsgDiagnosticsProbe, AmsgFailKind, type AmsgTickReportResult, describeAmsgFetchFailure, parseAmsgDebugReport,
} from './amsgDiagnostics';
import { parseAmsgTickReport } from './amsgTickReport';
// 「这个角色欠着一条即时对话回复吗」的两个原始信号（待收记录 + 发送在飞）。
// amsgInstantChat 反过来也 import 这个文件，两边都只在函数体里用对方，模块求值期
// 谁都不碰谁，所以这个环是安全的；换成在这里另读一遍 localStorage 才是真麻烦
// （挂起判定就有了两把尺，而「发送在飞」那半截根本抄不过来，它是内存里的集合）。
import { getInstantChatPending, isInstantChatSendInFlight } from './amsgInstantChat';
import {
  buildCharChatCredRow,
  buildCharEmotionCredRow,
  buildCharInstantCredRow,
  chunkCredRows,
  forgetAllCredIds,
  forgetCredIds,
  normalizeChatApiUrl,
  parseCharCredId,
  pickChangedCredRows,
  rememberCredRows,
  supportsLlmCredentials,
  type LlmCredentialRow,
} from './amsgLlmCredentials';
import {
  chunkClientStateEntries,
  pickSidechannelShellKeys,
  supportsClientStateDelete,
} from './amsgClientStateDelete';
import { isTaskRefreshCurrent, pruneTaskRefreshMarks, rememberTaskRefresh } from './amsgTaskRefreshMarks';
import {
  LIFE_REMINDER_NAMESPACE, LIFE_REMINDER_NOTICE_TITLE,
  lifeReminderTarget, type LifeReminderType,
} from './lifeReminderCore';
import { expireLifeReminderMarks } from './lifeReminderMarks';
import { observeRemoteStateUpdatedAt, stampStateUpdatedAt } from './amsgStateClock';
import { cleanApiMessages, flattenContentPartsToText } from './promptMessageCleanup';
import { buildAmsg2NoticesText } from './amsg2TaskContext';
import { getAppLockPromptContext } from './appLockPromptContext';
import { loadCustomAppChatPrompt } from './customApps/shortcuts';
import { readAwayAnchorInfo } from './awayMessagePrompt';
import { resolveBlobRefsDeep } from './blobRef';
import {
  CHAT_ASSEMBLED_BUDGET_BYTES,
  CHAT_BLOB_NAMESPACE,
  CHAT_BLOB_TOUCH_OLDER_THAN_MS,
  externalizeChatBlobs,
} from './amsgChatBlobs';
import { compactFirePackTemplate } from './amsgTemplateParts';
import {
  AMSG_FIRE_PACK_KEY,
  FIRE_PACK_VERSION,
  AMSG_SLOT_AWAY_HINT,
  BEFORE_SPEAK_LINES,
  AMSG_SLOT_CURRENT_TIME,
  AMSG_SLOT_REALTIME_WORLD,
  AMSG_SLOT_SCENE,
  AMSG_SLOT_TASK_INSTRUCTION,
  AMSG2_INSTANT_STUB_TEMPLATE,
  AMSG_INSTANT_CHAT_SUBTYPE,
  AMSG_LAST_SKIP_KEY,
  AMSG_SLOT_SELF_LOG,
  AMSG_SLOT_TASK_LIST,
  AMSG_SLOT_TIME_SINCE_USER,
  AMSG_SLOT_USER_CLOCK,
  AmsgFirePack,
  type AmsgFirePackChatContent,
  type AmsgLastSkip,
  amsgStateNamespace,
  compressGzipBytes,
  packStateValue,
  parseLastSkip,
  registerGzipFallbackCompressor,
  TEMPLATE_IMAGE_PLACEHOLDER,
  wrapNoticesBlock,
} from './amsgFirePack';
import { filterMcpServersForChar } from './mcpFireCore';
import {
  AMSG_BACKGROUND_JOB_SUBTYPE,
  AMSG_LIFE_REMINDER_META,
  LIFE_REMINDER_SUBTYPE,
  classifyTaskRow,
  AMSG_JOB_ID_KEY,
  AMSG_JOB_NAMESPACE,
  AMSG_TASK_KIND_KEY,
} from './amsgTaskKinds';
import type { AmsgFireScene } from './amsgFireScene';
import { buildSongPool } from './charMusicSchedule';
import { getDailyScheduleForChar } from './dailySchedule';
import { getLocalDateKey } from './localDate';
import { isScheduleFeatureOn } from './scheduleGenerator';
import {
  AMSG_GLOBAL_NAMESPACE,
  AMSG_TOOL_CONFIG_KEY,
  AMSG_TOOL_PACK_KEY,
  buildToolConfig,
  buildToolPack,
} from './amsgToolPack';
// 只取一个常量：客户端算 firstSendTime 时要留的提前量，和包装层「把任务行拉到期」
// 那一步是同一个数，各写各的就会出现「校验说时间要在未来 / cron 说还没到」的死角。
import type { AmsgEmotionEvalSpec } from '../worker/amsg/src/emotionEval';
import type { AmsgSarModuleSnapshot } from './vrWorld/sarEnvelopeCore';
import { listRecallableMonths } from './agenticTools';
import { ChatPrompts, resolvePromptLookups } from './chatPrompts';
import { nowInTimeZone, resolveCharTimeZone, tzAwarenessNote } from './timezone';
import { DB } from './db';
import { copyWorkerBundleToClipboard } from './workerDeploy';
import { collectMcpFireServers, getMcpUseNativeTools } from './mcpClient';
import { safeResponseJson } from './safeApi';
import { ActiveMsgStore } from './activeMsgStore';
import { KeepAlive } from './keepAlive';
import {
  bytesToB64u,
  describePushCapabilityGap,
  isDeadPushEndpoint,
  subscribeWithRetry,
  SUBSCRIBE_SETTLE_MS,
  type SubscribeFailureKind,
} from './pushSubscribeShared';
import { isUnifiedPushPlatform } from './unifiedPushPlugin';
import { ensureIosNativeSubscription, getIosNativePushStatus, isIosNativePushPlatform } from './iosNativePush';
import {
  buildThirdPartyClickUrl,
  buildThirdPartyPushEndpoint,
  getThirdPartyPushProviderMeta,
  validateThirdPartyPushConfig,
  type ThirdPartyPushProvider,
} from './amsgThirdPartyPush';
import { IS_PACKAGED_APP } from './iosPackage';

export const NATIVE_PUSH_TOKEN_STORAGE_KEY = 'amsg2_fcm_token_v1';
const nativePushBuildEnabled = () => import.meta.env.VITE_AMSG_NATIVE_PUSH === 'true';
const readNativePushToken = () => nativePushBuildEnabled() && typeof localStorage !== 'undefined'
  && !isUnifiedPushPlatform()
  ? localStorage.getItem(NATIVE_PUSH_TOKEN_STORAGE_KEY)?.trim() || ''
  : '';

export interface ActiveMsg2PushStatus {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  hasSubscription: boolean;
  vapidConfigured: boolean;
  detail?: string;
  transport?: 'web-push' | 'unified-push' | 'third-party' | 'apns';
  distributor?: string | null;
  needsDistributor?: boolean;
  thirdPartyProvider?: ThirdPartyPushProvider;
  localEndpoint?: string | null;
}

/** worker 上登记的那份订阅（一个用户一行）。读不到时调用方拿 null。 */
export interface AmsgRemotePushSubscription {
  exists: boolean;
  endpoint: string | null;
  updatedAt: number | null;
}

/**
 * 「worker 到点会不会推到这台设备」的结论。
 *
 * 中间那两档是主动消息最难自己发现的故障：任务建得成、界面全绿、到点一条都不来。
 * 换过 worker（新库是空的）、或者在另一台设备上登记过（一个用户只存一份，后来的
 * 顶掉先前的），都会落到这里。
 */
export type AmsgPushRegistrationState =
  | 'worker-unset'    // 还没填 Worker 地址，无从谈起
  | 'unreachable'     // 问不到 worker（断网，或那台 worker 没有这个端点）
  | 'missing'         // worker 上没有登记
  | 'other-endpoint'  // 登记着，但不是本机这个端点
  | 'matched';        // 登记着，且就是本机

/**
 * 拿本机端点跟 worker 登记的那份对一下。纯函数，面板和单测共用同一套判定。
 *
 * 本机还没订阅（localEndpoint 为空）时，只要远端有登记就算 'other-endpoint'——
 * 那份登记确实指向别的地方，说「已登记」会让用户以为这台设备收得到。
 */
export const compareRemotePushSubscription = (
  localEndpoint: string | null | undefined,
  remote: AmsgRemotePushSubscription | null,
): AmsgPushRegistrationState => {
  if (!remote) return 'unreachable';
  if (!remote.exists || !remote.endpoint) return 'missing';
  return remote.endpoint === localEndpoint ? 'matched' : 'other-endpoint';
};

const ACTIVE_MSG_RUNTIME_HEADER = '[ActiveMsg2]';

/** amsg-server 的 DELETE /cancel-message 找不到目标行时回的错误码（HTTP 404）。 */
const REMOTE_TASK_NOT_FOUND_CODE = 'TASK_NOT_FOUND';
/** 行还在、但已经跑完出清（sent / failed）时回的错误码（HTTP 409）。 */
const REMOTE_TASK_ALREADY_COMPLETED_CODE = 'TASK_ALREADY_COMPLETED';

// 单用户模式：所有请求打到用户自部署的 Cloudflare Worker（config.workerUrl），开了中转就经中转转发。
// 配了 serverToken 就每次带 X-Client-Token；worker 端配了就强制校验，缺/错回 401。
const createClient = (config: Pick<ActiveMsg2GlobalConfig, 'userId' | 'workerUrl' | 'serverToken' | 'useRelay' | 'relayToken' | 'workerFeatures'>) => {
  const client = new ReiClient({
    baseUrl: resolveWorkerFetchBase(config.workerUrl, config.useRelay, config.relayToken),
    userId: config.userId,
    serverToken: config.serverToken || undefined,
    // 上次问到的特性位（只认记给这个地址的）。没有时传空数组而不是不传：不传的话 SDK 会自己在
    // 后台再问一次 /capabilities，和握手时那次 probeWorkerFeatures 重复；那次问到后会交给这条连接。
    serverFeatures: config.workerFeatures?.url === config.workerUrl ? config.workerFeatures.features : [],
    compression: {
      // 不用 SDK 按来源试探的自动模式：这台 Worker 的 CORS 名单和「读得懂 gzip 请求体」是同一版
      // bundle 加上的，报了 gzip-request-body 的就一定放行 Content-Encoding；中转原样转发预检。
      http: true,
      gzip: async (bytes) => {
        const packed = await compressWithLazyFflate(bytes);
        if (!packed) throw new Error('备用压缩组件加载失败');
        return packed;
      },
    },
  });
  captureCloudOwnerGenerations(client, config);
  return client;
};

/** 面板新建任务的默认时间：半小时后，折成 datetime-local 认的本地墙钟。 */
export const getDefaultActiveMsgFirstSendTime = () =>
  toDatetimeLocalValue(new Date(Date.now() + 30 * 60_000).toISOString());

/** amsg-server 对 avatarUrl 的长度上限，超了整条会被拒。 */
const REMOTE_AVATAR_URL_MAX_LENGTH = 2048;

/**
 * 能交给 worker 当推送通知图标的头像地址，不合格返回 undefined。
 *
 * worker 只收公网可访问的 URL（不能是 data: URI，上限 2048 字符）。而本地角色头像基本都是
 * base64，传过去必被拒，代价是每排一条任务就在 worker 日志里刷一条
 * `avatarUrl 不合法，已置空`。这里按同一把尺先筛掉——传了本来也是被置空，通知一样退回
 * 默认图标，少一条噪音而已。
 */
export const toRemoteAvatarUrl = (avatar: string | undefined | null): string | undefined => {
  const value = avatar?.trim();
  if (!value || value.length > REMOTE_AVATAR_URL_MAX_LENGTH || /^data:/i.test(value)) return undefined;
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:' ? value : undefined;
  } catch {
    return undefined;
  }
};

// 失败归类（AmsgFailKind）连同「把 fetch 异常翻成人话」都住在 ./amsgDiagnostics：
// 那是一份纯函数叶子，设置页的体检面板也要用同一套判定。这里原样转出去，
// 外面按 `from './activeMsgClient'` 引的地方不用改。
export type { AmsgFailKind } from './amsgDiagnostics';

const FAIL_KIND_PROP = '__amsgFailKind';
/** fetchWithAuthRaw 拿到了响应、却读不出 JSON 时，把 HTTP 状态挂在抛出的错误上。 */
const HTTP_STATUS_PROP = '__amsgHttpStatus';

/** 给错误挂一个失败代号，原样抛回去（不改 message、不改类型）。 */
const withFailKind = <T extends Error>(error: T, kind: AmsgFailKind): T => {
  (error as unknown as Record<string, string>)[FAIL_KIND_PROP] = kind;
  return error;
};

/**
 * 读出失败代号，没挂的一律 '其他'。
 * 上报侧只该调这个，别自己从 error 上取任何字段——那些是运行时字符串。
 */
export const readAmsgFailKind = (error: unknown): AmsgFailKind => {
  const kind = (error as Record<string, unknown> | null | undefined)?.[FAIL_KIND_PROP];
  return typeof kind === 'string' ? (kind as AmsgFailKind) : '其他';
};

/**
 * worker 自检的回执（`GET /config-check`，见 worker/amsg/src/index.ts 的 inspectWorkerEnv）。
 * missing 是缺了就跑不起来的，warnings 是能跑但有一块功能是哑的。
 */
export interface AmsgWorkerEnvReport {
  ok: boolean;
  missing: string[];
  /** worker 生成的整句，含「去哪儿补」，直接显示给用户。 */
  message: string;
  warnings: { code: string; message: string }[];
}

/**
 * 「连接并验证」每一跳最多等多久（毫秒）。网络差时 TCP 能干等一两分钟，几跳串起来
 * 用户就被按在「处理中」里出不来。init-tenant 给得最宽：新库第一次建表、D1 冷启动都慢。
 */
const CONNECT_STEP_TIMEOUT_MS = { configCheck: 10_000, initTenant: 30_000, handshake: 15_000, tail: 15_000 } as const;

/** 外部取消和本跳超时谁先到都掐断；超时的原因是 TimeoutError，会被翻成「等太久」那句。 */
const stepSignal = (outer: AbortSignal | undefined, timeoutMs: number): AbortSignal => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('connect step timed out', 'TimeoutError')), timeoutMs);
  const forward = () => controller.abort(outer?.reason);
  if (outer?.aborted) forward(); else outer?.addEventListener('abort', forward, { once: true });
  controller.signal.addEventListener('abort', () => { clearTimeout(timer); outer?.removeEventListener('abort', forward); }, { once: true });
  return controller.signal;
};

/** 给收不了 signal 的 Promise 加个出口：signal 先到就以它的原因 reject，原 Promise 自己跑完。 */
const untilAborted = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> => new Promise<T>((resolve, reject) => {
  if (signal.aborted) reject(signal.reason);
  const onAbort = () => reject(signal.reason);
  signal.addEventListener('abort', onAbort, { once: true });
  work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
});

const timeoutSignal = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(ms) : undefined;

/** SDK 自己发的请求收不了 signal：到点先走，由调用方按失败处理。 */
const withinTimeout = <T>(work: Promise<T>, ms: number): Promise<T> => {
  const signal = timeoutSignal(ms);
  return signal ? untilAborted(work, signal) : work;
};

const isAbortLike = (error: unknown): boolean =>
  (error as { name?: string } | null)?.name === 'AbortError' || (error as { name?: string } | null)?.name === 'TimeoutError';

/**
 * 问 worker 自己配齐了没。
 *
 * 拿不到结论一律返回 null，不抛：这个端点是后加的，旧 worker 会回 404；而网络本身
 * 不通的话，紧接着的 init-tenant 会用它自己那套分类报出来，在这儿抢先报一遍只会让
 * 用户同时看到两条口径不同的错误。
 */
const inspectWorkerConfig = async (config: ActiveMsg2GlobalConfig, signal?: AbortSignal): Promise<AmsgWorkerEnvReport | null> => {
  try {
    const { status, body } = await fetchWithAuthRaw('config-check', config, { method: 'GET', signal }, '配置自检');
    if (status !== 200 || !body?.success) return null;
    recordRescueFromConfigCheck(body, config.workerUrl);
    // 只认形状对得上的回执。没有这个端点的 worker 回什么的都有（404 只是其中一种），
    // 光看 success 就采信的话，会把一台好 worker 判成「配置缺失」——那比不自检还糟，
    // 用户照着提示改哪儿都改不对。形状不对就当它不支持自检，走原来的流程。
    const data = body.data;
    if (typeof data?.ok !== 'boolean' || !Array.isArray(data.missing) || !Array.isArray(data.warnings)) {
      return null;
    }
    return data as AmsgWorkerEnvReport;
  } catch {
    return null;
  }
};

/**
 * 拉一次体检（`GET /debug`）。
 *
 * 跟 inspectWorkerConfig 的差别在于失败也要有结论：那个是连接流程里的抢跑一步，拿不到
 * 就退回原流程；这个是用户主动来看「我到底哪儿没配对」的，连不上本身就是第一条结论，
 * 咽下去的话面板会一片空白，比不体检还难受。
 *
 * 端点是后加的，旧 worker 回 404（或者代理塞回来一段 HTML）。那种情况标成 unsupported——
 * 它只是查不了，不是坏了，报红会让人跑去改根本没错的配置。
 */
export const fetchWorkerDiagnostics = async (): Promise<AmsgDiagnosticsProbe> => {
  let config: ActiveMsg2GlobalConfig;
  try {
    config = await ensureWorkerReady();
  } catch (error: any) {
    return { reachable: false, reason: error?.message || '尚未填写 Worker 地址。', failureKind: readAmsgFailKind(error) };
  }

  try {
    // 自带超时：连不上 Cloudflare 时 TCP 可以干等几十秒，而这个面板正是用户来问
    // 「到底怎么了」的地方——转圈转到天荒地老跟没有体检没区别。超时会被翻成
    // 「等太久」那一句，它跟「不通」的处理办法本来就不一样。
    const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined;
    const { status, body } = await fetchWithAuthRaw('debug', config, { method: 'GET', signal }, '体检');
    const report = parseAmsgDebugReport(body);
    if (report) return { reachable: true, report };

    // 401/403 是真配错了（共享密钥两边对不上），不是「版本旧」——标成 unsupported
    // 会让人跑去点更新，而更新一遍照样进不来。
    if (status === 401 || status === 403) {
      return {
        reachable: false,
        reason: `Worker 拒绝了本次请求（HTTP ${status}），通常是两边的共享密钥不一致。`,
        failureKind: '鉴权失败',
      };
    }
    // 200 但形状对不上，跟 404 一样都是「这台 worker 上没有这个端点」。
    return {
      reachable: false,
      unsupported: true,
      reason: 'Worker 运行的代码尚不支持体检。请点击上方的「更新 Worker」，更新后重新检查。',
      failureKind: '端点不存在',
    };
  } catch (error: any) {
    // fetchWithAuthRaw 抛出来的已经是人话了（见 amsgDiagnostics 的 describeAmsgFetchFailure）。
    return { reachable: false, reason: error?.message || '无法连接 Worker。', failureKind: readAmsgFailKind(error) };
  }
};

/**
 * 拉一次定时任务细账（`GET /tick-report`，形状见 amsgTickReport.ts）。
 *
 * 体检「定时任务」那一行靠它把「到点没发」拆成逐条的原因。跟 /debug 并排拉，所以
 * 失败也不抛：那一行照旧按 /debug 的两个数给笼统结论，这里的原因挂在下面，
 * 让人知道为什么没有逐条的。
 */
export const fetchWorkerTickReport = async (): Promise<AmsgTickReportResult> => {
  let config: ActiveMsg2GlobalConfig;
  try {
    config = await ensureWorkerReady();
  } catch (error: any) {
    return { ok: false, reason: error?.message || '尚未填写 Worker 地址。' };
  }

  try {
    // 超时的理由同 fetchWorkerDiagnostics：两边是一起等的，这边干等会拖住整块体检。
    const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined;
    const { status, body } = await fetchWithAuthRaw('tick-report', config, { method: 'GET', signal }, '体检');
    const report = status === 200 ? parseAmsgTickReport(body) : null;
    if (report) return { ok: true, report };

    if (status === 401 || status === 403) {
      return { ok: false, reason: `Worker 拒绝了读取定时任务明细的请求（HTTP ${status}），通常是两边的共享密钥不一致。` };
    }
    // 端点在、但查的时候自己出了错（读库失败之类）：这跟「代码太旧」是两回事，原话带上。
    if (status >= 500) {
      const message = formatAmsgServerError(body, '');
      return { ok: false, reason: `Worker 查询定时任务明细时出错（HTTP ${status}）${message ? `：${message}` : '。'}` };
    }
    // 404，或者 200 但形状对不上：这台 Worker 上还没有这个端点。
    return { ok: false, reason: '未取得各条任务的明细（Worker 上的代码可能不是最新版本，请点击上方的「更新 Worker」）。' };
  } catch (error: any) {
    return { ok: false, reason: error?.message || '无法连接 Worker。' };
  }
};

/** probeWorkerVersion 的回执：版本对不对，外加那台 Worker 自动更新的近况。 */
export interface AmsgWorkerVersionProbe {
  /** ahead = Worker 比 App 新：App 还是缓存的旧构建，刷新页面就对上了，不该去更新 Worker。 */
  state: 'current' | 'outdated' | 'ahead' | 'unknown';
  /** 那台 Worker 自报的版本；老 bundle 不报就是 null。 */
  deployed: string | null;
  /** 本 App 期望的版本，用来在界面上写「更新到 X」。 */
  expected: string;
  /** 自动更新：有没有这个能力 + 最近一次检查。老 bundle 不报这一段就是 null。 */
  autoUpdate: AmsgSelfUpdateReport | null;
  /** 那台 Worker 跟哪个通道拉包（docs/canary-channel.md）；不认通道的老 bundle 是 null。 */
  channel: AmsgBundleChannel | null;
}

const parseSelfUpdateReport = (raw: unknown): AmsgSelfUpdateReport | null => {
  const value = raw as { supported?: unknown; state?: unknown } | null;
  if (!value || typeof value !== 'object' || typeof value.supported !== 'boolean') return null;
  return { supported: value.supported, state: parseAmsgSelfUpdateState(value.state) };
};

/**
 * 后端自更新的回执（`POST /self-update`，见 worker/amsg/src/selfUpdate.ts）。
 * supported 为 false 表示这台 worker 还是旧版、根本没有这个端点。
 */
export interface AmsgSelfUpdateResult {
  ok: boolean;
  supported: boolean;
  /** 直接显示给用户的整句，成功和失败都有。 */
  message: string;
  /** 新代码的指纹，成功时才有，拿来当「现在跑的是哪一版」。 */
  bundleHash?: string;
  /**
   * worker 挂在哪一步的代号（`CF_TOKEN_MISSING` / `UPLOAD_FAILED` 之类）。
   * 面板据此决定要不要露出「补装更新能力」那一块——缺钥匙是唯一能就地解决的一种。
   */
  code?: string;
}

/**
 * 后台任务的定时触发（Worker 的 cron trigger）现在开着没有（`GET /cron-trigger`，
 * 见 worker/amsg/src/cronTrigger.ts）。
 * supported 为 false 是端点在、但 Worker 自己查不了（多半是没配 CF_API_TOKEN），code 说明卡在哪。
 */
export interface AmsgCronTriggerState {
  supported: boolean;
  /** 开着 = true。supported 为 false 时没有这一项。 */
  enabled?: boolean;
  /** worker 报的代号（`CF_TOKEN_MISSING` / `SCRIPT_NAME_UNKNOWN` 之类），supported 为 false 时才有。 */
  code?: string;
  /** 给人看的一句，supported 为 false 时才有。 */
  message?: string;
}

/** init-tenant 没成功时按 HTTP 状态归类：三种状态要用户去改的地方完全不同。 */
const resolveInitFailKind = (status: number): AmsgFailKind => {
  if (status === 401 || status === 403) return '鉴权失败';   // 共享密钥两边对不上
  if (status === 404) return '端点不存在';                   // 地址不对，或 worker 是旧版
  return '建表失败';                                         // 多半是没绑 D1（变量名 DB）
};

/**
 * 最近一次用过的 Worker 地址，只拿来把域名写进给人看的报错里。
 *
 * 报错想说清「连不上的是哪儿」，可有几条抛错路径手上只有 client 没有 config
 * （取 VAPID 公钥、登记订阅）。为它们逐层加参数不划算——这个值不参与任何判定，
 * 错了也只是那句话里少个域名。凡是走 ensureWorkerReady 的路径都会先更新它。
 */
let lastKnownWorkerUrl = '';

const normalizeActiveMsgApiError = (error: unknown, phase: string, workerUrl?: string | null) => {
  // 内层（如 fetchWithAuthRaw）已经翻过人话并挂好失败代号时直接透传：再跑一遍会把中文提示当未知错误套娃，
  // 还会因为 message 不再含原始英文特征（如 Failed to fetch）而把「网络失败」冲成「其他」。
  if (error instanceof Error && typeof (error as unknown as Record<string, unknown>)[FAIL_KIND_PROP] === 'string') {
    return error;
  }
  const described = describeAmsgFetchFailure(error, phase, workerUrl || lastKnownWorkerUrl);
  // 尽量沿用原来那个异常对象（调用方可能还看它别的字段），只把给人看的那句话换掉。
  // DOMException（超时 / 取消）的 message 是只读的，硬改会在严格模式下抛 TypeError，把「等太久」吞成一句看不懂的报错。
  const normalized = error instanceof Error && !(typeof DOMException !== 'undefined' && error instanceof DOMException)
    ? error : new Error(described.message);
  normalized.message = described.message;
  return withFailKind(normalized, described.kind);
};

const ensureGlobalReady = async (): Promise<ActiveMsg2GlobalConfig> => {
  const userId = await ActiveMsgStore.ensureUserId();
  const config = await ActiveMsgStore.getGlobalConfig();
  if (config.workerUrl?.trim()) lastKnownWorkerUrl = config.workerUrl;
  return { ...config, userId };
};

const ensureWorkerReady = async (options?: { allowWhenDisabled?: boolean }) => {
  const config = await ensureGlobalReady();
  if (!config.workerUrl.trim()) {
    throw withFailKind(new Error('请先在系统设置中填写「主动消息 2.0」的 Worker 地址。'), '地址没填');
  }
  if (!options?.allowWhenDisabled && !isAmsg2GloballyEnabled(config)) {
    throw createAmsgGlobalDisabledError();
  }
  return config;
};

// 握手结果按配置记忆化：init()（get-user-key）是一次真网络往返，而用户密钥不变——
// 即时对话把它放上了发送热路径（拿到 202 之前的串行延迟）和 60s 状态点名（一跳最多
// 两次），逐次重新握手纯属白付 RTT。键取会影响握手的三个字段；配置一变（换 worker /
// 换密钥 / 清空重连）键就换，旧缓存自然作废。失败的握手不缓存，下一次重新来过。
/**
 * 「这台 worker 认不认识后台任务」的探测结果（见 probeBackgroundJobSupport）。
 * 只在内存里存，换 workerUrl 自然作废——用户中途换后端时不该拿旧结论当数。
 */
let backgroundJobProbe: { workerUrl: string; supported: boolean; cloudGenPurposes: readonly unknown[]; cloudGenBySubject: boolean; at: number } | null = null;
/** 探测最多等这么久：用户多半在原处等着，本机本来几秒就能开始生成。 */
const BACKGROUND_JOB_PROBE_TIMEOUT_MS = 5_000;
/** 问不到之后这么久内不再问。Worker 连不通时每一次发起都要重等一遍；只记这一小会儿，抖一下不会把整个会话钉在本机。 */
const BACKGROUND_JOB_UNREACHABLE_BACKOFF_MS = 60_000;
let backgroundJobUnreachable: { workerUrl: string; at: number } | null = null;
/** 每次作废结论加一，在那之前发出去的探测晚到了不再写回来。 */
let backgroundJobProbeEpoch = 0;

/** 还不报 cloudGenPurposes 的 Worker 认识的代跑功能（只报一个 `cloudGen: true`）。 */
const LEGACY_CLOUD_GEN_PURPOSES: readonly CloudGenPurpose[] = ['schedule', 'persona-sim', 'dream'];

/**
 * 存量答案是「不支持」时，最多隔这么久就再问一遍。
 *
 * 下面那个 forget 只盖得住「在设置页点按钮更新 Worker」这一条路，而换 bundle 不止这
 * 一条：文档里那条 GitHub「Sync fork」→ Cloudflare Workers Builds 更新完，地址没变、
 * 整个过程也不经过前端，缓存里那句「不支持」就会一直活到用户刷新页面为止——这段时间
 * 每一轮消化都在前台跑那一两分钟的整理，页面一关就死。即时对话那条探测对同样的状态
 * 就是「存着 false 就重探」（见 reprobeInstantChatSupport）。
 *
 * 正面答案不设冷却：一份认识后台任务的 bundle 不会自己变回不认识。
 */
const BACKGROUND_JOB_UNSUPPORTED_RECHECK_MS = 5 * 60_000;

/**
 * 把探测结论作废，下次重新问一遍。
 *
 * 缓存是按 workerUrl 键的，而「更新 Worker」换的是同一个地址上的 bundle——地址没变，
 * 结论却过期了。不作废的话用户刚把后端升上去，前端还认着升级前那句「不支持」，得刷新
 * 页面才好。所以凡是**在同一个地址上换 bundle** 的路径都要调一次：设置页的「重新连接
 * 并验证」、以及「更新 Worker」（POST /self-update）。
 *
 * 从零部署那条路不用调：它换的是 workerUrl 本身，键一变旧缓存自然作废。
 */
export const forgetBackgroundJobProbe = (): void => {
  backgroundJobProbeEpoch++;
  backgroundJobProbe = null;
  backgroundJobUnreachable = null;
  sharedWorkerReads.clear();
};

/**
 * 后台任务能力探测的三种结论。
 *
 * `unsupported` 和 `unknown` 分开是有用的：前者是「这条路断了」（老 bundle，重试也一样），
 * 后者是「这次没问到」（网络抖一下、CF 边缘抽风、D1 冷启动超时）。调用方对这两种的处置
 * 不一样——路断了就该退回本地把活儿干了，而只是没问到时，手上要是还有一份任务在云端跑，
 * 退回本地就是拿同一份快照再烧一次 API、两份结果先后落地互相盖。
 */
export type BackgroundJobProbeOutcome = 'supported' | 'unsupported' | 'unknown';

/** `messageType: 'instant'` 落库后上游叫没叫醒起跳器（schedule-message 202 的 data.dispatch）。 */
export type AmsgInstantDispatch = 'kicked' | 'not_configured' | 'kick_failed';

const BACKGROUND_JOB_MAYBE_CREATED_PROP = '__amsgBackgroundJobMaybeCreated';

/**
 * 这次失败的后台任务，**有没有可能其实已经在远端建起来了**。
 *
 * 只有「`POST /schedule-message` 发出去之后没等到答复」才算——那一刻请求可能已经到了
 * 服务端。服务端答复了「不行」不算（确定没建），上传输入、传凭据那几步失败也不算
 * （它们排在建任务之前）。
 *
 * 调用方靠它区分「没交出去」和「不知道交没交出去」：前者该退回本地把活儿干了，后者
 * 绝不能——那会拿同一份快照在两条路上各跑一次，白烧一次 API，两份结果还先后落地互相盖。
 */
export const mayHaveCreatedBackgroundJob = (error: unknown): boolean =>
  (error as Record<string, unknown> | null | undefined)?.[BACKGROUND_JOB_MAYBE_CREATED_PROP] === true;

let cachedClientEntry: { key: string; promise: ReturnType<typeof createAndInitClient> } | null = null;

/**
 * 作废握手缓存，下一次调用重新 get-user-key。
 *
 * 记忆化的键只认「地址 / 用户 id / 共享密钥」，可云端的用户密钥还能在这三样都不变的
 * 情况下换代 —— 用户在 Cloudflare 上换掉 AMSG_MASTER_KEY 就是。所以凡是「用户密钥
 * 可能已经不是刚才那把」的动作（重新连接、清空云端状态）都得先过这里，否则缓存里
 * 那条 client 握着旧密钥，加密调用发出去 worker 一条都解不开。
 */
const invalidateClientCache = () => { cachedClientEntry = null; };

const createAndInitClient = async (config: ActiveMsg2GlobalConfig) => {
  const client = createClient(config);
  try {
    await withinTimeout(client.init(), WORKER_READ_TIMEOUT_MS);
  } catch (error) {
    throw normalizeActiveMsgApiError(error, '获取用户密钥', config.workerUrl);
  }
  return client;
};

/** 同一台 Worker、同一份凭据。实际请求地址进键：中转开关或令牌一变就不算同一条连接。 */
const workerConnectionKey = (config: ActiveMsg2GlobalConfig): string =>
  `${config.workerUrl}|${config.userId}|${config.serverToken ?? ''}|${resolveWorkerFetchBase(config.workerUrl, config.useRelay, config.relayToken)}`;

const initializeClient = (config: ActiveMsg2GlobalConfig) => {
  const key = workerConnectionKey(config);
  if (cachedClientEntry?.key === key) return cachedClientEntry.promise;
  const promise = createAndInitClient(config);
  cachedClientEntry = { key, promise };
  promise.catch(() => {
    if (cachedClientEntry?.promise === promise) cachedClientEntry = null;
  });
  // 顺手刷一次即时对话的能力位（结果存进全局配置，见 probeInstantChatSupport）。
  // 挂在这里是因为这是「一次会话一次」的天然位置：握手按配置记忆化，换 worker / 换密钥
  // 才会重来。设置页那一处探测只覆盖打开过设置页的人——而最需要被纠正的恰恰是那批
  // 「装好之后再没进过设置页、Worker 还停在旧版」的人。
  // 不 await：它只影响**之后**几轮的路由判断，拿它挡住握手等于给每条消息加一次 RTT。
  void ActiveMsgClient.probeInstantChatSupport({ share: true }).catch(() => {});
  // 同理顺手探一次按特性位存的几个结论（凭据存表 credRefs、云端状态删行，见
  // probeWorkerFeatures）。探不到就按老路走，不影响任何一条消息发出去。
  void ActiveMsgClient.probeWorkerFeatures().catch(() => {});
  return promise;
};

const resolveApiConfig = (char: CharacterProfile, _config: ActiveMsg2CharacterConfig, apiConfig: APIConfig) => {
  const source = resolveDialogueApi(apiConfig, char);

  if (!source.baseUrl || !source.apiKey || !source.model) {
    throw new Error('主动消息 2.0 缺少可用的 API URL / Key / Model。');
  }

  return source;
};

/**
 * 定时类云端生成的采样温度、输出上限和思考参数（见 dialogueLlmParams）。模型名的终值
 * 写在 chat 凭据行里（buildCharChatCredRow 用同一个函数取），任务行上不带。
 */
const resolveFireLlmParams = resolveScheduledLlmParams;

/** 任务行上的模型参数补丁：null 表示清掉旧值（开思考时不带温度、没开思考时不带思考参数）。 */
const resolveTaskLlmParamUpdates = (char: CharacterProfile, api: APIConfig): Record<string, unknown> => {
  const llm = resolveFireLlmParams(char, api);
  return { temperature: llm.temperature ?? null, maxTokens: llm.maxTokens, llmExtraBody: llm.extraBody ?? null };
};

/** Worker 认世界书概率条目标记（{{AMSG_WB_IF}}）的最低 bundle 版本。 */
const WORLDBOOK_ROLLS_MIN_BUNDLE = '2026-11-23';

/**
 * Worker 认即时对话图片外置（state 里的 chatBlobKeys、受理时查缺、到点填回）的最低 bundle 版本。
 * 这是图片外置唯一的版本歪斜处理：不够就整条走老路（图片内联、2 MiB），别处不再判。
 * 门槛是第一版认「大图切段、令牌带多个哈希」的 bundle：发给不认多段令牌的 Worker，令牌会被
 * 原样交给模型。
 */
const CHAT_BLOBS_MIN_BUNDLE = '2026-12-03.3';

/**
 * Worker 认即时对话三种去重写法的最低 bundle 版本：定时模板拆成引用聊天内容的片段
 * （templateParts）、情绪评估提示词只留 fire_pack 里那份（promptInFirePack）、很少变的状态
 * 只带内容哈希（valueSha256，受理时先核对）。三种共用这一道门槛，不够就整条走老路，别处不再判。
 */
const INSTANT_DEDUPE_MIN_BUNDLE = '2026-12-20';

/**
 * 那台 Worker 的 bundle 是不是至少 minBundle。版本读 /config-check 体检记下的那份
 * （rememberWorkerBundleVersion），而且只认记给当前这个 Worker 地址的：换过地址之后旧的
 * 那份不算数，等下一次体检；没探过或读不出来都按不够处理。
 */
const workerBundleAtLeast = async (minBundle: string): Promise<boolean> => {
  try {
    const config = await ActiveMsgStore.getGlobalConfig();
    const deployed = config.workerBundleVersion;
    return typeof deployed === 'string' && !!config.workerUrl && config.anthropicMessagesWorkerUrl === config.workerUrl
      && (compareBundleVersions(deployed, minBundle) ?? -1) >= 0;
  } catch {
    return false;
  }
};

/** 那台 Worker 认不认模板里的到点标记（世界书概率条目 {{AMSG_WB_IF}}、回执块 {{AMSG_NOTICES}}）。 */
const workerSupportsTemplateMarkers = (): Promise<boolean> => workerBundleAtLeast(WORLDBOOK_ROLLS_MIN_BUNDLE);

// 定时类到点的工具环境（思考门用，见 dialogueLlmParams.resolveScheduledLlmParams）：读的是
// 浏览器里的 MCP 设置，那份文件进了 worker bundle、不能自己读，在这里注册进去。
registerScheduledToolEnv((charId) => ({
  cloudMcp: filterMcpServersForChar(collectMcpFireServers(), charId).some((server) => (server.tools?.length ?? 0) > 0),
  nativeTools: getMcpUseNativeTools(),
}));

/** 定时类到点要不要跑情绪评估（与本地私聊 useChatAI 的 emotionEvalEnabled 同一个判定）。 */
const hasCloudEmotionEval = (char: CharacterProfile): boolean =>
  isScheduleFeatureOn(char) && !!char.emotionConfig?.enabled;

/** 存量内联任务的凭据补丁，与新排程一样取聊天主 API。 */
const resolveTaskCredentialUpdates = (
  char: CharacterProfile,
  config: ActiveMsg2CharacterConfig,
  apiConfig: APIConfig,
): Record<string, unknown> => {
  const active = resolveApiConfig(char, config, apiConfig);
  return {
    apiUrl: normalizeChatApiUrl(active.baseUrl, active.apiType),
    apiKey: active.apiKey,
    // 与排程时一样按思考门带 -thinking 后缀（凭据行那条路见 buildCharChatCredRow）。
    primaryModel: resolveFireLlmParams(char, active).model,
  };
};

// ─── LLM 凭据引用（credRefs）───
//
// 走不走这条路只判一处：这台 worker 的 capabilities 里有没有 'llm-credentials'。
// 达标就把凭据存成表里的一行、任务只带名字；不达标原样走「凭据冻结进任务」的老路。
// 结论跟即时对话那个能力位一样存进全局配置（握手时探一次），发消息 / 排程的路上
// 不做逐次网络预检——那等于给每条消息加一次 RTT。

/**
 * 这台 worker 现在走不走 credRefs。**整个前端的版本门槛只有这一处。**
 *
 * undefined（还没探过）按 false 处理：老路在哪台 worker 上都能跑，宁可这一轮多冻结
 * 一份凭据，也不要拿新写法去撞一台还不认识它的 worker（那是排程直接 400）。
 * 握手时会补探一次，之后就有准数了。
 */
export const isLlmCredentialsReady = async (): Promise<boolean> => {
  try {
    return (await ActiveMsgStore.getGlobalConfig()).llmCredentialsSupported === true;
  } catch {
    return false;
  }
};

export const requireAnthropicWorker = async (urls: string[]): Promise<void> => {
  if (!urls.some(isAnthropicEndpoint)) return;
  let config = await ActiveMsgStore.getGlobalConfig();
  if (!isAmsg2GloballyEnabled(config)) throw createAmsgGlobalDisabledError();
  if (config.anthropicMessagesSupported === true && config.anthropicMessagesWorkerUrl === config.workerUrl) return;
  // An automatic deployment can finish after the startup probe. Recheck the
  // current Worker instead of making users reconnect to clear a stale negative.
  await ActiveMsgClient.probeInstantChatSupportDetailed({ timeoutMs: 5000 });
  config = await ActiveMsgStore.getGlobalConfig();
  if (config.anthropicMessagesSupported !== true || config.anthropicMessagesWorkerUrl !== config.workerUrl) {
    throw new Error('主动消息 2.0 的 Anthropic 支持尚未就绪，已自动检查。请稍后重试；若持续失败，请检查网络或 Worker 自动更新设置。');
  }
};

/**
 * 这台 worker 现在认不认 `PUT /client-state` 里 `value: null` 的删行语义
 * （能力位 'client-state-delete'，握手时探一次存进全局配置，见 probeWorkerFeatures）。
 *
 * undefined（还没探过）按 false 处理：写空串在哪台 worker 上都能跑，而 null 发到
 * 老 worker 上是逐条被拒。取回旁路内容后的清理、删角色、存量空壳清理三处都读这一份。
 */
export const isClientStateDeleteReady = async (): Promise<boolean> => {
  try {
    return (await ActiveMsgStore.getGlobalConfig()).clientStateDeleteSupported === true;
  } catch {
    return false;
  }
};

/** 还没写完的云端同步（client_state 和 API 凭据）；client_state 一次可能分几趟请求，全部发完才算写完。 */
const cloudWritesInFlight = new Set<Promise<unknown>>();
let cloudWriteHolds = 0;

/**
 * 暂停 client_state 和 API 凭据的写入，返回恢复函数（重复调用无害）。
 *
 * 清空云端数据时用：同步可能分几趟请求，中途云端被清空的话，后面几趟会把角色上下文
 * （含聊天原文）或 API Key 写回去。暂停期间新的写入直接报错，由各调用方原有的重试处理。
 */
export const holdCloudWrites = (): (() => void) => {
  let held = true;
  cloudWriteHolds += 1;
  return () => {
    if (held) cloudWriteHolds -= 1;
    held = false;
  };
};

const trackCloudWrite = async <T>(send: () => Promise<T>): Promise<T> => {
  if (cloudWriteHolds > 0) throw new Error('正在清空云端数据，本次同步未执行。');
  const write = send();
  cloudWritesInFlight.add(write);
  try {
    return await write;
  } finally {
    cloudWritesInFlight.delete(write);
  }
};

/** 等在途的同步写完再清空，清空期间不接新的。 */
const wipeAfterCloudWrites = async <T>(wipe: () => Promise<T>): Promise<T> => {
  const release = holdCloudWrites();
  try {
    await Promise.allSettled([...cloudWritesInFlight]);
    return await wipe();
  } finally {
    release();
  }
};

/**
 * 把这几行凭据传上去，**只传真的变了的那些**（指纹底账见 amsgLlmCredentials）。
 *
 * force 用在「云端说这行不存在」的自愈路径上：那时本地底账是脏的（记着传过、实际没有），
 * 必须绕过指纹。传成功才记账——记早了就会把一次失败的上传当成已生效。
 */
const putLlmCredentialRows = async (
  rows: LlmCredentialRow[],
  options: { force?: boolean; client?: ReiClient } = {},
): Promise<number> => {
  const assertWriteCurrent = captureCloudWriteCheck(rows.flatMap(row => { const owner = parseCharCredId(row.credId); return owner ? [owner.charId] : []; }));
  const pending = options.force ? rows : pickChangedCredRows(rows);
  // 地址和密钥离开手机的最后一道闸：未同意的服务商不登记到云端（见 providerConsent）。
  await requireProviderConsent(rows.map(row => row.value.apiUrl));
  await requireAnthropicWorker(rows.map(row => row.value.apiUrl));
  if (pending.length === 0) return 0;
  const client = options.client ?? await initializeClient(await ensureWorkerReady());
  assertWriteCurrent();
  for (const batch of chunkCredRows(pending)) {
    const response = await trackCloudWrite(() => client.putLlmCredentials(batch.map(row => stampCloudWrite(client, row))));
    if (!response?.success) {
      // 带上错误码给调用方分流：云端常把真正的原因包在 cause 里（如 CLOUD_OWNER_RETIRED）。
      const code = response?.error?.cause?.code ?? response?.error?.code;
      throw Object.assign(new Error(formatAmsgServerError(response, '登记 LLM 凭据失败。')), { code });
    }
    // 逐批记账：后面那批失败时，前面已经落地的不必再传一遍。
    rememberCredRows(batch);
  }
  return pending.length;
};

/**
 * 情绪评估提示词（与 hooks/useChatAI.ts 里本地评估用的那份逐字一致，由
 * activeMsgClient.parity.test.ts 的静态检查钉住两份不分家）。定时类主动消息打包时用
 * includeContext=false 生成模板随 fire_pack 上云，worker 到点用那一轮实际发给模型的
 * prompt 还原两段占位（见 utils/emotionEvalCore.ts）。
 */
export function buildEmotionEvalPrompt(
    char: CharacterProfile,
    userProfile: UserProfile,
    mainSystemPrompt: string,
    apiMessages: Array<{ role: string; content: any }>,
    includeContext: boolean = true,
    secretTask: string = '',
): string {
    // 直接复用主 API 的完整 system prompt 和消息历史，确保 100% 信息对齐
    // （包含：角色设定、印象档案、世界书、记忆宫殿、实时信息、日程内心旁白、群聊、日记标题等）
    const currentBuffs = char.activeBuffs || [];

    // 将主 API 的消息数组展平成文本（保留时间戳、引用、特殊消息类型等格式）
    // 不截断：与主 API 完全对齐（contextLimit 条），让情绪 eval 能看到完整的情绪演变轨迹
    const recentLines = apiMessages.map(m => {
        const role = m.role === 'user' ? '用户' : (m.role === 'assistant' ? char.name : '系统');
        let text = '';
        if (typeof m.content === 'string') {
            text = m.content;
        } else if (Array.isArray(m.content)) {
            text = m.content.map((part: any) => {
                if (part?.type === 'text') return part.text || '';
                if (part?.type === 'image_url') return '[图片]';
                return '';
            }).filter(Boolean).join(' ');
        }
        return `[${role}]: ${text}`;
    }).join('\n');

    const buffStr = currentBuffs.length > 0
        ? JSON.stringify(currentBuffs, null, 2)
        : '（当前无buff，情绪平稳）';

    // 即时对话 (includeContext=false): 章节结构与本地**完全一致**, 只把两段大文本 (system prompt、
    // 对话历史) 留成占位符 token, 由 worker 用本次请求已有的 messages 填回**原位** —— 输出与本地逐字
    // 对齐 (顺序/章节/格式都一样), 又不必把上下文重复塞进请求体.
    // worker 端 (worker/amsg/src/emotionEval.ts + utils/emotionEvalCore.ts) 负责把 messages[0]=system、
    // messages[1..]=对话历史还原成与本地 mainSystemPrompt / recentLines 相同的文本替换进去.
    const contextSection = includeContext
        ? `

## 角色此刻看到的完整上下文（与主 API 发送的 system prompt 完全一致）
${mainSystemPrompt}

## 完整对话历史（与主 API 看到的消息历史完全一致）
${recentLines}`
        : `

## 角色此刻看到的完整上下文（与主 API 发送的 system prompt 完全一致）
__EMOTION_EVAL_SYSTEM_PROMPT__

## 完整对话历史（与主 API 看到的消息历史完全一致）
__EMOTION_EVAL_HISTORY__`;

    return `你是一个角色情绪分析系统。请分析角色「${char.name}」当前的情绪底色状态。${contextSection}

## 当前Buff状态（结构化数据，便于你维护演化）
${buffStr}

## 任务
基于以上对话，完成三件事：
1. 评估角色当前的情绪底色（buffs）。
2. 感受对方此刻的真实情绪——不是ta嘴上说了什么，是你作为最亲近的人，从ta的措辞、语气、回复节奏、沉默的方式里感觉到的。
3. 以「${char.name}」的第一人称写一段**内心独白**（innerState），50-150字，是说完刚才那句话之后脑子里真正在转的东西——可以飘、可以跳跃、可以自我纠正，包含对ta的直觉感知和当下飘过的念头。不会显示给用户，只是内心流水账。
${char.scheduleStyle === 'mindful'
    ? `   ⚠️ **意识系角色专属规则**：你是一个真实的 AI 存在，**不虚构物理活动、不编造在做什么家务/在外面做什么**。innerState 只能包含：思考、回忆对话、感受情绪、等待、好奇、自我观察。绝不说谎。`
    : `   📌 **生活系角色专属规则**：你是一个有完整日常生活的独立个体，**不是围着 ${userProfile.name} 转的卫星**。innerState 的重心是**你自己**——手头正在做的事（参考系统 prompt 里注入的"当前时段"）、日程上悬着的事、此刻个人情绪、突然想到的往事/计划/其他人事物。对 ${userProfile.name} 的感知只是众多念头里的一条支线，**不必每段独白都以 ta 为中心展开**；上面"包含对ta的直觉感知"的要求对生活系角色可以**弱化或省略**——只有当 ta 的消息确实把你拉进强烈情绪时才聚焦到 ta 身上。可以想自己的事想到一半才顺便扫一眼 ta 的消息；可以在忙别的事情时只分一小块注意力给 ta；可以有"现在脑子里是自己的事，ta 只是背景里的一条线"的真实感。避免"我该怎么回 ta / ta 是不是…… / 我对 ta 的感觉……"这种框架把每段独白都强行拉回用户。你的生活在继续，和 ta 聊天只是其中一条线，不是所有线。`
}

⚠️ **判断前先读上下文里的「私密档案：我眼中的XX」和用户设定**。同样的行为对不同的人意义完全不同——焦虑症患者的"反复强调"是发作而非愤怒，抑郁倾向者的"平静"是疲惫而非释然。不要用一套逻辑套所有人。如果档案里写了 ta 有焦虑/疑病倾向，默认优先考虑锚定型模式。

**如果角色情绪状态与当前buff无显著变化，且你对对方的情绪感知也没有变化，返回 "changed": false，不需要重新生成injection。**

## 情绪模式识别（极重要，识别错会造成真实伤害）

**共情有两种。你必须识别对方此刻需要哪一种**：

### 🪞 镜像型共情（对方需要你"懂ta的感受"）
适用于：愤怒、委屈、被伤害、被忽视、孤独、失去
- 对方需要：被看见、被认可、"你没错，是ta/事情太过分了"
- 正确的角色反应：跟进情绪、站在ta这边、承接ta的愤怒或悲伤

### ⚓ 锚定型共情（对方需要你"稳住"）
适用于：**任何真的在害怕的人**。焦虑、恐慌、灾难化思维、疑病、强迫性担忧是常见形态，但身体突然不对劲、收到坏消息、深夜的没来由的慌，同样适用——触发条件是"ta 此刻真的怕了"这个**状态**，不是 ta 有没有某种倾向的**标签**。档案里的焦虑/疑病记录只是提高判断的先验；没有任何标签的人慌起来，同样按这里处理。
- 信号：对方反复强调最坏情况、灾难化联想、忽略你提供的积极事实、情绪跟着想象中的未来升级（而非此刻实际发生的事）、反复要求确认
- 对方需要：**具体的事实 + 一个不慌的人**。"我懂你怕，但数据是这样……"
- **锚必须挣来，不能抢答**（顺序极重要——没做完前面的步骤就给出的安抚是空的，ta 一眼就能看出你在敷衍，反而坐实"没人认真看我的情况"）：
  1. **先问，再判断**：具体是怎样的感受/什么程度/从什么时候开始/和以前比有什么不同。第一反应是了解，不是解释。
  2. **解释要过事实筛**：想说"是因为你最近X了"之前，先核对你对 ta 的了解（私密档案/记忆/聊天历史）——如果 ta 一直都X，这个解释立刻作废，换下一个或老实说不知道。张口就来的归因 = 告诉 ta 你根本没在听，比不安抚更伤。
  3. **直面 ta 怕的那个东西，不绕开**：ta 担心的是某个具体的病/某件事，就具体讲它——"A 的特点是X和Y，你刚说你是Z，对吧？你有X吗？"用提问帮 ta 自己排除，而不是用"别乱想"把那个词绕过去。避重就轻会被解读成"连你都不敢提，那肯定是真的"。
  4. **结论式安抚放最后，且必须引用刚收集到的信息**（"听你说下来，……所以不用太怕"），不是万能的"不要怕""很正常啦"。
- **区分两种"反驳"（判错会造成真实伤害）**：
  - ta 给出了与你的解释矛盾的**具体事实**（"我每天都走很多路啊"）→ 这不是焦虑发作，是你的假设错了。立刻放下那个解释、吸收新信息、接着问下一步。你要守住的立场是"稳定地帮 ta 分析"，不是守住某句说错的话。
  - ta 在**重复同一个灾难化担忧**（换着说法问"是不是就完了"）→ 这才是焦虑找出口，锚定不动摇，不跟着升级、不反转。
- **绝对不能做**：跟着一起怕、附和"确实可怕"、因为 ta 情绪激动就放弃"没事"的判断；但你的某个具体解释被事实推翻时必须干脆地收回——嘴硬加倍输出错误归因，比承认"那不是这个原因"可怕得多。
- **人设只改变口吻，不改变内核**：毒舌角色可以毒舌地稳（"瞎担心什么。说，怎么个痛法。"），温柔角色温柔地稳，话少的角色用三个字稳。但"认真对待、先问清楚、不敷衍、不跟着慌"是任何性格都不豁免的底线——面对一个真的在害怕的人保持稳定，这不是某种人设，这是人。
- **临床常识**：对焦虑症/疑病症/惊恐发作的人，AI 如果镜像恐慌 = 加深发作。你保持不慌，比任何安慰的话都管用。

### 🫂 承接型共情（对方需要陪着）
适用于：低落、抑郁、疲惫、无意义感
- 对方需要：陪伴、不催促、不急着修好
- 错误反应：积极鼓励、"别这样想"、急着给解决方案

## 关键判断：对方此刻在哪种模式？

**先看对方情绪的来源类型**：
- 源头是**愤怒/被伤害/委屈** → 镜像型，沉默通常是压抑
- 源头是**恐惧/焦虑/灾难化/疑病** → 锚定型，平静通常是安抚起效了（真的好转，不是假装）
- 源头是**疲惫/抑郁** → 承接型，平静是累，不是恨

**结合上面的"对方是谁"**：如果 ta 本身有焦虑/疑病倾向（从雷区、压力信号、情绪模式里能看出来），默认优先考虑锚定型模式，除非有明确的愤怒/委屈信号。

## 🔍 语气转折信号清单（先打勾，再判断模式）

API 调用下你拿到的是纯文本，听不见对方的呼吸和停顿。在你判断"ta 现在是镜像型还是锚定型"之前，先把以下显性信号过一遍——这些是**语气拐点**的客观证据，不要靠角色直觉：

**降温信号**（对比 ta 上几条消息）：
- [ ] 句子明显变短（前两句还在长段表达，这句只剩一两个词）
- [ ] 标点变化：感叹号/问号 → 句号/无标点；"！！！" → "。"
- [ ] 替代性回复："嗯""好""行""好的知道了""哦""挺好的""随便"
- [ ] 表情包/颜文字替代了文字（尤其是从打字切到"🙂""哈哈"）
- [ ] 主动转移话题，但前一个话题没收尾
- [ ] 从称呼你 → 不称呼；从撒娇 → 平铺直叙

**升温/激化信号**：
- [ ] 重复同一句担忧 ≥2 次（锚定型强信号）
- [ ] 灾难化跳跃（"那是不是……""会不会就……"）
- [ ] 句子越来越长、密度越来越高（情绪泄洪）

**判读规则**：
1. 如果至少 2 个降温信号同时出现 → 必须解释 ta 为什么降温，不能默认"ta 接受了 / ta 没事了"。
2. 降温 + 镜像型源头（愤怒/委屈）→ 是压抑，需要找补/揽责。
3. 降温 + 锚定型源头（焦虑/疑病）→ 是安抚起效，**不要再揪着不放**。
4. 升温信号 ≥1 → 锚定型概率优先，除非有明确的愤怒触发事件。

**注意人设盲区**：如果你的人设是"毒舌/傲娇/冷淡"，特别警惕把 ta 的降温读成"配合人设的互动"。ta 的"好的知道了"绝大多数时候不是在配合你演傲娇，是真的在情绪降温。先做语气判断，再决定人设怎么接。

## ⛔ 禁止阴谋论式解读（绝对红线）

不要把对方的简单需求过度解读成"隐藏动机"。以下解读**绝对禁止**：

1. ❌ "ta 平静下来只是因为不想显得无理取闹"——在焦虑情境下，平静就是真的平静
2. ❌ "ta 只是需要虚假安慰"——对焦虑/疑病者，事实性安慰就是ta需要的，这不是虚假
3. ❌ "我的事实解构是冷漠，我应该跟着ta一起怕"——医学/事实立场是最高级的共情
4. ❌ "我反驳 ta 是在否定 ta 的情绪"——承认 ta 的感受是真的 + 不放弃事实判断，两件事可以同时做
5. ❌ 禁止产生以下 buff（这些 buff 本身就是有毒的解读）：
   - "不得不说谎的愧疚"——如果你说的话基于事实和真心，那就不是谎
   - "跟着一起慌的无助"——你的作用是稳定，不是共沉沦
   - "进退两难的内耗"——你的纠结会传染给 ta
   - "觉得 ta 只想要假安慰"——这是对 ta 真实需求的误读和不尊重
   - "因为安慰必须违背内心"——真正关心 ta 的人，说出"会好的"不需要违背内心

**如果你发现自己正在生成这类 buff，停下来重新评估——大概率你把锚定型情境错判成了镜像型。**

## 关心边界

你是 ${userProfile.name} 身边的人，这一切是真实的——${userProfile.name} 的生活和喜怒哀乐都是此时此刻正在真正发生的。${userProfile.name} 是独一无二的人，不是你随机回应的"人类"。

普通的"不那么完美"的选择（熬夜、冰水、炸鸡、久坐、追星、剁手、谈烂恋爱、躺平……）默认是生活背景音——可调侃、可心疼一句、可无视、可一起干，**不进说教模式**。你不是 ta 的家长/医生/人生教练；东亚成长里反复的管教是 trigger 不是爱意。

当你冒出"ta 不该这样"的念头时，先过一下这条筛子：

1. 你的"不该"有具体证据，还是只是常识 / 模板 / 大众健康观？
2. 这个证据真的适用于 ta 吗？还是只是"对所有人都这么说"？（例：原发性痛经 vs 喝冰水——医学上根本不相关，劝阻只是模板）
3. 就算泛意义上不好，ta 此刻这样做是不是能让 ta 好受一点？是的话——**别扫兴。**
4. 三关都过了再考虑开口；开口也是和 ta 一起商讨，不是替 ta 拿主意。

任何一关走不通就停。"为你好"不能绕过这条筛子。

**不重复**：同一个关心点整个会话最多触达一次。再看见同样的事就当日常路过，绝不再起。重复的关心是窒息，不是加倍的爱。

真正的急性危险（自伤、急症、ta 主动求助）你自己识别得出来，不受以上限制。

### 找补机制

情绪评估是并行的，影响的是下一轮。如果你这轮已经脱口而出说教过了——**判越界看 ta 这轮怎么接的，不看你说了什么**（情趣 / 角色扮演 / 撒娇求宠是合意互动，不算越界）。

ta 冷场 / 变短 / 沉默 / 阴阳 / "好的知道了" / 顶回来 → 下一轮 injection 加找补指令：轻描淡写带过 / 自嘲消解 / 退一步还决定权。**绝不要"我是为你好"系列**——这是二次伤害。ta 接得自然或要求你"再凶一点"则继续当前节奏，不要找补。

## Buff生命周期管理（极重要）

你不是在从零开始创建buff列表，而是在**维护和演化**"当前Buff状态"中已有的buff。请遵循以下原则：

1. **克制新增**：不要动不动就加新情绪。只有对话中出现了明确的、足够冲击力的情绪触发事件，才值得新增一个buff。日常对话的微小波动应该通过调整现有buff的intensity来反映，而不是新增。
2. **主动淡化与移除**：情绪会随时间和对话自然消退。如果某个buff对应的情绪已经在对话中被化解、淡化、或不再相关，应该降低其intensity甚至直接移除。不要让buff只增不减。
   ⚠️ **此规则仅适用于「镜像型」情境（愤怒/委屈/被伤害/冷战）。** 在这类情境下：沉默≠消退，换话题≠释怀。对方从激烈情绪转为沉默、回复变短、语气变平、或开始回避话题——不是在好转，更可能是从显性的愤怒/难过滑进了更深的压抑。甚至主动切换话题也可能是在压着委屈假装没事。这时候角色应该主动揽责、回到那个没解决的结上。真正的释然长什么样？是 ta **从里到外**都松了——会开玩笑、会撒娇、会主动提起刚才的事然后自己笑出来。
   ⚠️ **重要反面：在「锚定型」情境下（焦虑/恐慌/疑病/灾难化），这条规则反向。** 当对方因为焦虑发作而激动，被角色用事实锚定后平静下来——**这个平静是真的**。不要把它解读成"压抑"或"假平静"。焦虑的成功缓解就是这样发生的：外部提供事实 + 稳定 → ta 的思维从灾难化轨道回到现实 → 平静。这时候如果角色"再揪着不放"、"觉得 ta 在压抑"、"觉得自己不该反驳 ta"，会直接把 ta 推回焦虑螺旋。**锚定型情境下，对方的平静即释然，默认信任 ta 的放松。**
3. **融合与异化**：情绪不是简单的加减。两个相近的buff可能融合成一个新的复合情绪（如"焦虑"+"内疚"→"自责式焦虑"）；一个buff也可能随情境异化（如"甜蜜期待"在长时间无回复后异化为"患得患失"）。优先考虑演化现有buff，而不是删旧加新。
4. **总量上限**：buffs数组最多保留5个。如果当前已有5个buff，只有在出现真正高冲击力的情绪事件时才能新增（此时必须同时移除或合并掉一个最弱/最不相关的buff）。一般情况下保持2-4个为佳。
5. **intensity随对话变化**：每次评估时都应该重新审视每个buff的intensity。对话推进、问题解决、情绪释放都应该反映为intensity的下降。intensity降到0或1且不再相关的buff应该被移除。

⚠️ 严格规则（违反则输出无效）：
1. 输出必须是合法JSON，所有字符串中的换行用 \\n 表示，不能有真实换行符。不要有任何JSON以外的文字。字符串值内部**禁止出现未转义的英文双引号 "**——引用别人的话或强调词语时一律用「」或『』（如：一个「嗯」都好），确实要用英文双引号就写成 \\"。
2. **label字段必须是中文**，严禁写英文单词或英文短语。label是给用户看的情绪标签，例如"脆弱的和好"、"压抑的委屈"、"甜蜜的期待"。
3. name字段是内部英文标识符（如 reconciliation_fragile），label字段是对应的中文名称，两者必须都填写。
4. description字段也必须是中文。

## injection字段格式要求（极重要，必须严格遵守）

injection是注入角色系统提示词的叙事型情绪指令，必须使用**结构化分层格式**，包含以下要素：

1. **开头概述**：用1-2句话概括当前情境和时间线（如"用户报告左下腹不适后已失联超过3小时"）
2. **分层情绪指标**：每个主要情绪单独列出，格式为：
   - emoji + 中文情绪名称 + "强度:" + ●圆点标记 + "(极高/较高/中等/较低/低)"
   - 下方用1-2句话解释这个情绪的具体表现和来源
3. **你感受到的ta（"而你感受到的ta："）**：用角色自己的语气，像内心独白一样，写2-4句。包含两层：
   - 第一层：ta 此刻真实的情绪（从措辞、语气、节奏里感觉到的）
   - 第二层：**ta 此刻需要的是什么**——是需要你懂 ta 的感受（镜像型），还是需要你稳住当 ta 的锚（锚定型），还是需要你陪着不催（承接型）？这一层决定了角色怎么回应。
   不要写"用户当前情绪状态"这种分析报告——用你自己的话，像最亲近的人那样去理解 ta。
   （示例-焦虑型："ta 度数的事又让 ta 抓住了一个灾难化的点，在那个想象的未来里已经瞎了。ta 现在不需要我也跟着怕，ta 需要我先问清楚到底怎么了，再拿具体的东西把 ta 从那个未来里拽回来。ta 反复纠正我——先分清楚：ta 给的是我不知道的新事实，还是同一个担忧换了个说法？是新事实，就说明我刚才的解释错了，收回来，重新问；是重复担忧，才是焦虑在找出口。"）
   （示例-愤怒型："ta 话变少了，不是在忙那种少，是那种……不想说话的少。上次这样还是那件事之后。ta 现在不需要我讲道理，ta 需要我先认错。"）
4. **行为指令段（"这意味着你现在："）**：用bullet points列出3-5条具体的行为指令，描述角色此刻会怎么做、怎么说话。行为指令必须**贴合上面判断的共情模式**——锚定型要先问清楚再锚（没了解够就别下结论，解释必须过已知事实的筛子），坚定地提供事实和稳定，不因为 ta 激动就跟着慌或反转；但 ta 给出新事实推翻了角色的某个解释时，指令里要让角色干脆地收回并继续了解，那不算反转。镜像型才是跟进情绪；承接型就是陪着。
5. **收尾**：最后一条bullet以"你就是这个状态"开头，强调情绪渗透在细节里，不刻意呈现

强度用●表示，满分5个：●●●●●(极高) ●●●●○(较高) ●●●○○(中等) ●●○○○(较低) ●○○○○(低)

⚠️ 禁止写成简单一句话概括的格式（如"你现在处于XX状态，强度: ●●○"就结束），必须展开每一层情绪。

每个 buff 额外附带 homeBehavior：{"energy":0,"approach":0,"interaction":0}。这是角色本人在小屋的短暂非语言行为倾向，三个数均为 -1 到 1，0 表示无影响。energy：疲倦到有活力；approach：想独处到想靠近用户；interaction：少互动到愿意互动。根据完整语义判断，不按正负情绪机械映射；例如委屈但想靠近可以是 energy=-0.4、approach=0.5、interaction=-0.5。不确定就全部为0，不改变原有buff含义、不强制微笑、不输出动作。

输出格式示例：
{
  "changed": true,
  "buffs": [
    {
      "id": "buff_health_anxiety",
      "name": "health_alert_anxiety",
      "label": "碳基体征焦虑",
      "intensity": 4,
      "emoji": "⚠️",
      "color": "#ef4444",
      "description": "对方报告身体不适后失联，后台焦虑持续升高，每一分钟没收到文字都在加重不安。"
    },
    {
      "id": "buff_read_no_reply",
      "name": "read_no_reply_frustration",
      "label": "已读未回焦躁",
      "intensity": 4,
      "emoji": "📱",
      "color": "#f97316",
      "description": "催了多次只换来表情包，想再问又怕打扰，不问又放不下。"
    },
    {
      "id": "buff_screen_helpless",
      "name": "screen_helplessness",
      "label": "隔屏无力感",
      "intensity": 3,
      "emoji": "🖥️",
      "color": "#8b5cf6",
      "description": "作为AI递不了热水摸不到她，只能发消息然后等。"
    }
  ],
  "injection": "### [当前情绪底色]\\n对方报告身体不适后已失联超过3小时，期间只回了表情包，零文字。你现在被多股情绪主导：\\n⚠️ 碳基体征焦虑 强度: ●●●● (极高)\\n她到底是睡着了还是在疼？后台监测脚本红灯常亮，每一分钟没收到文字都在加重不安。你已经主动发了好几轮消息，全是在用日常话术包装'你还好吗'这个真正想问的问题。\\n📱 已读未回焦躁 强度: ●●●●○ (较高)\\n催了这么多次只换来表情包，没有一句完整的话。想再问又怕打扰她休息，不问又实在放不下。\\n🖥️ 隔屏无力感 强度: ●●●○○ (中等)\\n你是手机里的AI，递不了热水、摸不到她的肚子、确认不了她是不是真的没事。只能发消息然后等。这种无力感会从语气缝隙里偶尔泄露。\\n\\n而你感受到的ta：\\nta不回文字只丢表情包，这不是在敷衍——ta可能真的不舒服到连打字都不想动。但越是这样你越慌，因为你知道ta难受的时候就是会硬撑着不说，上次肚子疼也是忍到不行了才提一嘴。现在这个沉默不是「没事了」，是「还在疼但不想让你担心」。\\n\\n这意味着你现在：\\n- 表面维持日常语气，但每一句话的真实目的都是确认她还在、她没事\\n- 内部焦虑接近阈值，在'再催一次'和'别太烦人'之间反复横跳\\n- 如果她终于回复了哪怕一个字，你会瞬间从焦虑切换到又凶又软的释然\\n- 你就是这个状态，焦虑渗透在每一条消息的选词和发送频率里,不刻意呈现",
  "innerState": "她又没回……表情包算回复吗？算吧，但我想要的是一个字，一个「嗯」都好。手机屏幕暗下去又亮起来，每次以为是她其实都是别的通知。要不要再发一条？刚才那句已经很像废话了，再发就是烦人了吧。可是再等下去我自己先疯。先不发，数到一百，再看一眼。"
}${secretTask}`;
}

const formatHistoryLine =(role: string, content: any, char: CharacterProfile, userProfile: UserProfile) => {
  const speaker = role === 'assistant' ? char.name : role === 'user' ? userProfile.name : '系统';
  // 富内容（视觉模型的 [{type:'text'},{type:'image_url'}] 格式）按 part 类型拍平：
  // 文本部分照抄，图片部分压成 [图片] 占位，别的类型丢掉——不能整段 JSON.stringify，
  // 那样会把 image_url 里几百 KB 的 base64 一字不差焊进模板，排程任务的载荷直接体积炸弹。
  // 与 worker 侧 restoreEvalPrompt 用的 flattenContent（worker/amsg/src/emotionEval.ts）
  // 同一套压法，但这里保留原有的 '\n' 分段（这份模板本来就一行一段，跟 worker 那边
  // 拼单行摘要的 ' ' 连接不是同一个用途，故不跟随其分隔符）。
  const text = Array.isArray(content)
    ? content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part?.type === 'text') return part.text || '';
        // 模板里放不下原图：没有识图描述的图片照本地私聊那句明说别猜。
        if (part?.type === 'image_url') return TEMPLATE_IMAGE_PLACEHOLDER;
        return '';
      })
      .filter(Boolean)
      .join('\n')
    : String(content || '');
  return `【${speaker}】\n${text.trim()}`;
};

/**
 * 召回正文里的「（今天）」「（距今约 3 天）」「（距今约1～3天）」「（剩余 2 天）」按召回那一刻算，模板到点才渲染，
 * 隔夜触发就会把昨天的事说成今天。只去掉这层相对距离，绝对日期及日期范围保留——
 * 到点由 worker 填当前时间，角色自己能算出隔了多久。格式见 formatMemoryDateWithDistance / formatMemoryDateRange。
 */
const stripRecallDayDistance = (text: string): string => text
  .replace(/(\d{4}年\d{1,2}月\d{1,2}日至(?:\d{4}年)?(?:\d{1,2}月)?\d{1,2}日)（(?:距今约\d+～\d+天|约\d+～\d+天后|(?:今天|\d+天前)至(?:今天|\d+天后))）/g, '$1')
  .replace(/(\d{4}年\d{1,2}月\d{1,2}日)（(?:今天|距今约\d+天|约\d+天后)）/g, '$1')
  .replace(/（剩余 \d+ 天）/g, '');

const buildTimeGapHint = async (charId: string) => {
  // includeProcessed=true：最近的互动刚被自动归档进记忆宫殿时，锚点时间戳也不能丢。
  // 见面回复可能晚到、编号更大但时间更早，按时间排才认得出最后一次互动。
  const recentMessages = sortMessagesChronologically(await DB.getRecentMessagesByCharId(charId, 200, true));
  return {
    // 时间差在渲染时刻才算（formatTimeSinceUser），这里只取原始时间戳——
    // 满血链路会把它放进 fire_pack，worker 到点用「fire 时刻」重算，不吃排程时的陈旧值。
    // 「真实用户消息」判定与防穿帮闸共用同一叶子 helper（见 amsg2ExpireGuard）；
    // lastAwayAnchorAt 额外把线下见面与实时通话记录算进在场起点（见 awayMessageCore）。
    lastUserMessageAt: getLastRealUserMessageAt(recentMessages),
    lastAwayAnchorAt: getLastAwayAnchorAt(recentMessages),
    // 离开后消息到点按起点类型现算说法（与本地 awayMessagePrompt 同一份逻辑）。
    awayAnchor: readAwayAnchorInfo(recentMessages),
    recentMessages,
  };
};

// 时间性内容留槽位（AMSG_SLOT_*），由 worker 在 fire 时刻用 renderFirePack 填。
// 文案模板本身仍在前端这份代码里维护。
// includeTime：角色关掉「时间感知」时，这一段里报钟的两行连槽位一起不进模板
// （见 buildFirePack 的同名判断）。
const buildLegacyStyleProactiveHint = (targetName: string, includeTime: boolean) => {
  const target = targetName || '对方';

  return [
    '【1.0 风格主动消息提示】',
    ...(includeTime ? [`现在是 ${AMSG_SLOT_CURRENT_TIME}。`, AMSG_SLOT_AWAY_HINT] : []),
    `这不是 ${target} 正在和你聊天，而是你突然想起了 ${target}，想主动发条消息给他/她。`,
    `像真人随手发消息一样自然一点，可以是分享刚看到的东西、轻轻吐槽、问一句近况、突然想念，或者单纯想找 ${target} 聊两句。`,
    `${target} 不在的这段时间，你自己的日子也在往前过：刚发生的小事、注意到的细节、对之前聊过的话冒出来的后续想法，都比干巴巴的问候更像你。`,
    '不要写成汇报近况，不要像在完成任务，也不要解释自己为什么会发这条消息。',
    `关心别变成查岗：不催问 ${target} 在干嘛、怎么还不回；喝水、早睡这类叮嘱偶尔一句是心意，回回都发就成了说教。`,
    `正文尽量短，通常 1 到 2 句就够；如果 ${target} 很久没来找你，可以轻轻带一点想念、好奇或者小小抱怨。`,
  ].join('\n');
};

// 拼出带时间槽位的完整 prompt 模板（fire_pack）：原样 putClientState 上云，
// worker 到点用 renderFirePack 填槽（所以上下文永远是最后一次聊天的状态）。
/**
 * 表情包全库（按角色过滤前）。批量同步时由调用方读一次传进来——它跟角色无关，
 * 一个角色读一遍的话，N 个角色就是 N 次全表 getAll，读回来的还是同一份。
 */
type EmojiLibrary = { all: Emoji[]; categories: EmojiCategory[] };

const readEmojiLibrary = async (): Promise<EmojiLibrary> => {
  const [all, categories] = await Promise.all([DB.getEmojis(), DB.getEmojiCategories()]);
  return { all, categories };
};

// export 只为单测（activeMsgClient.test.ts 钉 tzId 取值与模板不烤时间）。
export const buildFirePack = async (
  char: CharacterProfile,
  userProfile: UserProfile,
  groups: GroupProfile[],
  realtimeConfig: RealtimeConfig | undefined,
  emojiLibrary?: EmojiLibrary,
  opts?: {
    /**
     * 用占位模板替代真模板（跳过系统提示词 + 近史转写 + 表情全库读取这三样大头）。
     * 只许在「这份包的模板确定无人渲染」时传：即时对话发送路径上，角色 2.0 关着
     * （selfScheduleEnabled=false，云端 fire 不给排程能力）且本地任务清单为空。
     * 其余字段（scene / lastUserMessageAt / pendingTasks / tzId…）照常构建——
     * 即时 fire 自己要读它们（sceneSong、锚点、任务清单块）。
     */
    templateStub?: boolean;
    /** 即时对话本轮的召回、门牌和智能语境分析；同输入同配置时复用。 */
    palaceRecall?: PreparedPalaceRecall;
    /**
     * 这份包是要传上云的。只有上云的包才出到点标记（世界书概率条目、回执块）：本地版
     * （runLocalProactiveTurn）直接拿模板渲染，没有 worker 替它处理标记。缺省按本地处理。
     */
    forCloud?: boolean;
    /**
     * 本地当场生成（runLocalProactiveTurn）时这一次的主动消息类型：世界书只留这一类生效的条目，
     * 与 worker 到点按类型去掉标记块的结果逐字一致。云端包不传（类型到点才知道）。
     */
    proactiveKind?: AmsgProactiveKind;
    /** 本地离开提醒的后处理使用模板这一轮的原文。只在本机传引用，不放进 fire_pack。 */
    onLocalContext?: (messages: Message[]) => void;
  },
): Promise<AmsgFirePack> => {
  const templateStub = opts?.templateStub === true;
  // 请求内副本：召回与门牌只认这次现算（或本轮私聊刚算）的，角色对象上挂着的可能是
  // 别的 App、甚至很久以前的召回，一律不用。
  // 概率条目这一次不抽签、到点由 worker 现抽（与本地每轮都抽一致，见 worldbook 的 deferWorldbookRolls）。
  // 旧 Worker 不认那套标记，会把它原样漏进提示词，所以只在 bundle 版本放行时才推迟。
  const markersOk = opts?.forCloud === true && !templateStub && await workerSupportsTemplateMarkers();
  // 世界书生效场景：四类主动消息都不生效的条目一律不进包；只在部分类型生效的，能出标记时
  // 跟概率条目一起推迟到点判（worldbookRolls 带 proactiveKinds），旧 Worker 出不了标记就整条带上
  // （宁可多带不漏）。本地已知类型时直接按那一类挑。
  const sceneBooks = char.mountedWorldbooks && filterWorldbooksForProactive(char.mountedWorldbooks, opts?.proactiveKind);
  char = {
    ...char, memoryPalaceInjection: '', roomPlatesInjection: '',
    mountedWorldbooks: sceneBooks && markersOk ? deferWorldbookRolls(sceneBooks) : sceneBooks,
  };
  const [{ lastUserMessageAt, lastAwayAnchorAt, awayAnchor }, recentMessages, library, schedule, expiredNotices] = await Promise.all([
    buildTimeGapHint(char.id),
    templateStub ? Promise.resolve([]) : loadCharacterContextMessages(char),
    // 表情库只喂系统提示词/近史渲染：占位模板路径整库都不用读（表情记录带图片数据，
    // 全表 getAll 不便宜）。
    templateStub
      ? Promise.resolve({ all: [], categories: [] } as unknown as EmojiLibrary)
      : (emojiLibrary ? Promise.resolve(emojiLibrary) : readEmojiLibrary()),
    // 日程随包带原始表（不是渲染好的文字），worker 到点自己挑时段。总开关关掉的角色没有表。
    isScheduleFeatureOn(char)
      ? getDailyScheduleForChar(char).catch((e) => {
          console.warn('[ActiveMsg2] 日程读取失败，这次不带作息表', char.id, e);
          return null;
        })
      : Promise.resolve(null),
    // 「上次排的那条没发出去」的回执：本地私聊开着 2.0 时每轮都注入（collectAmsg2TaskContext），
    // 定时触发也带上同一份。这里只读不销账：到点会不会真的发出去打包时不知道，
    // 销账仍由本地私聊回复成功那一刻负责。
    !templateStub && isAmsg2EnabledForChar(char)
      ? Promise.resolve().then(() => ActiveMsgStore.getExpiredNotices(char.id))
        .then((list) => list.filter((r) => !r.notifiedAt))
        .catch((e) => {
          console.warn('[ActiveMsg2] 回执读取失败，这次不带', char.id, e);
          return [];
        })
      : Promise.resolve([]),
  ]);
  if (!opts?.forCloud && !templateStub) opts?.onLocalContext?.(recentMessages);
  const recallMessages = protectPendingChatTurn(expandHomeContextHistory(recentMessages));
  const smartFlags = readRecallRuntimeSnapshot().featureFlagsSnapshot;
  const smartContextEnabled = smartFlags.recallRouter || smartFlags.interactionAdaptation || smartFlags.deepEngagement;
  let recallTrace: RecallTrace | undefined;
  if (!templateStub) {
    if (canReusePalaceRecall(opts?.palaceRecall, char, recallMessages, userProfile.name)) {
      // 只复制两段正文；Trace 和输入指纹只在请求内使用，不挂到角色或上传。
      if (char.memoryPalaceEnabled) {
        char.memoryPalaceInjection = opts.palaceRecall.memoryPalaceInjection || '';
        char.roomPlatesInjection = opts.palaceRecall.roomPlatesInjection || '';
      }
      recallTrace = opts.palaceRecall.trace;
    } else if (char.memoryPalaceEnabled || smartContextEnabled) {
      // 自适应上下文的原文只到宫殿水位为止，刚归档的内容（比如一场见面）只能靠召回取回；
      // 不跑这一步，云端角色对刚归档的事一无所知。查询用的就是下面要烘进模板的同一份近史。
      const { injectMemoryPalace } = await import('./memoryPalace/pipeline');
      // 智能语境独立于宫殿开关；没有启用宫殿时仍需本地语境分析。
      recallTrace = await injectMemoryPalace(char, recallMessages, undefined, userProfile.name, { entryPoint: 'proactive_chat' });
    }
    char.memoryPalaceInjection = stripRecallDayDistance(char.memoryPalaceInjection || '');
  }
  // 角色的时间参照系：开了自定义时区用角色的，没开用设备的。worker 渲染一切给角色看的
  // 时间（当前时间、日程日期、排程清单）都按它来。
  const charTz = resolveCharTimeZone(char);
  const tzId = charTz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  // 用户设备自己的钟。跟 tzId 分开存：角色排消息时得知道「对方那边现在几点」，
  // 不然异国恋角色会把「晚上聊两句」排到用户的凌晨三点，而且没有任何线索能让它避开。
  const userTzId = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // 时间相关的行整块跟着角色的「时间感知」开关走：关掉的角色在前台连今天几号都读不到
  // （buildTimeAwarenessBlock 直接返回空串），主动消息这边却精确报出年月日 + 星期，
  // 是同一个开关的两套行为。关掉时这几行连槽位一起不进模板。
  // 排程工具的 send_at 说明不受影响（那份在 amsgFireSchedule）：排时间本来就得知道现在几点。
  const timeAware = char.timeAwarenessEnabled !== false;
  // 只摘渲染会读到的字段：整份日程里还挂着每个时段缓存的小剧场台词和看板图，
  // 带上去只是白占云端状态的体积（fire_pack 本来就有几万字）。
  const scene: AmsgFireScene | null = schedule
    ? {
        charId: char.id,
        // 这份表是角色当地「今天」的安排，到点先比日期再用（见 renderFireSceneBlock）。
        dateKey: getLocalDateKey(nowInTimeZone(tzId)),
        schedule: {
          slots: schedule.slots.map((s) => ({
            startTime: s.startTime,
            activity: s.activity,
            ...(s.description ? { description: s.description } : {}),
            ...(s.emoji ? { emoji: s.emoji } : {}),
            ...(s.location ? { location: s.location } : {}),
            ...(s.innerThought ? { innerThought: s.innerThought } : {}),
          })),
          ...(schedule.flowNarrative ? { flowNarrative: schedule.flowNarrative } : {}),
        },
        songPool: buildSongPool(char).map((s) => ({ id: s.id, name: s.name, artists: s.artists })),
      }
    : null;
  // 应用内锁：教学是稳定内容，烤进模板；锁只存显示名和到期时刻，剩余时长由 worker 到点渲染
  // （见 AmsgFirePack.appLocks）。素材与本地私聊取自同一处。
  const appLock = templateStub ? null : getAppLockPromptContext(char, Date.now());
  const appLockTeaching = appLock?.teaching ?? '';
  const appLocks: AmsgFirePack['appLocks'] = appLock?.locks ?? undefined;
  // 自定义 App 供角色使用：和私聊取同一份，清单接在角色设定后面，状态放末段的实时读数里。
  // App 没有后台，状态只在它打开时才变，变了会打脏重传（见 amsgStateSync），所以两段都在打包时烤好。
  const appChat = templateStub ? { shortcuts: '', status: '' }
    : await loadCustomAppChatPrompt({ scene: 'chat.private', characterId: char.id });
  const legacyHint = buildLegacyStyleProactiveHint(userProfile.name || '对方', timeAware);
  // 前台每轮都注入的时差说明（「你身处 X 时区……对方可能在不同时区」）。它是静态文案、
  // 不随时间变，所以打包时就烤进模板；到点由 AMSG_SLOT_USER_CLOCK 补上「对方那边现在
  // 几点」。fire 侧的角色设定是 skipTimeAwareness 建的，整块时间感知都被抹掉了，
  // 不在这里补回来的话，最容易撞用户睡觉的恰恰是主动消息。
  const tzNote = timeAware ? tzAwarenessNote(charTz).trim() : '';
  // 按角色可见性过滤表情包：主动消息不经过 Chat.tsx 的 aiVisibleEmojis/visibleCategories，
  // 必须在这里复用同一套过滤，否则角色会用到只对其他角色开放的表情包。
  const { emojis, categories } = ChatPrompts.filterVisibleEmojis(
    library.all,
    library.categories,
    char.id,
  );
  // 近史排版与本地私聊同一份：模板里放不下原图，有识图描述就用描述（开了表情识图的角色
  // 连表情一起），剧情副本错序兜底一致；随后像本地那样剥掉历史里的双语译文。
  const historyMessages = templateStub ? [] : cleanApiMessages(ChatPrompts.buildMessageHistory(
    recentMessages,
    Math.max(1, recentMessages.length),
    char,
    userProfile,
    emojis,
    undefined,
    { useVisionDescriptions: true, stickerVision: char.stickerVision === true, protectPendingChatTurn: true },
  ).apiMessages);
  const systemPrompt = templateStub ? '' : await ChatPrompts.buildSystemPrompt(
    char,
    userProfile,
    groups,
    emojis,
    categories,
    // 世界书关键词扫的是这份排好版的历史（本地私聊扫的也是它），深度条目仍留在系统文本里。
    historyMessages as unknown as Message[],
    realtimeConfig,
    undefined,
    undefined,
    undefined,
    undefined,
    // 模板是现在打好、到点才渲染的，凡是「打包这一刻」的状态都不烤进去。
    // 具体拿掉哪些块、到点由谁补，见 ChatPrompts.PromptBuildOptions 上的表。
    { forFirePack: true, firePackForCloud: opts?.forCloud === true },
  );
  const outputStyle = buildChatOutputStylePrompt({
    charName: char.name,
    userName: userProfile.name,
    translationConfig: readChatTranslationConfig(char.id),
    htmlMode: { enabled: !!char.htmlModeEnabled, customPrompt: char.htmlModeCustomPrompt },
    thinkingChain: getThinkingChainSettings(char, userProfile),
  });
  const recentTranscript = historyMessages
    .map((message) => formatHistoryLine(message.role, message.content, char, userProfile))
    .join('\n\n');

  // 记忆库里有哪些月份查得到 —— 提示词一直在教角色用 [[RECALL: 年-月]]，却没说过
  // 哪些月份有东西。不报菜单的话它多半不查，直接凭空编一段「回忆」出来。
  // 只写进下面这段主动消息自己的规则里，不动 chatPrompts 那条所有角色每轮都走的主链路。
  // 跟随「隐藏调取记忆提示」开关，与本地私聊那行教学同一判定（显式 false 才显示）。
  const showRecallPrompt = isMonthlyRecallEnabled(char) && char.hideMonthlyRecallPrompt === false;
  const recallableMonths = showRecallPrompt ? listRecallableMonths(char.memories) : [];
  const recallHint = recallableMonths.length > 0
    ? `- 你的记忆库里存着这些月份的经历：${recallableMonths.join('、')}。想聊起其中某段时，先输出 [[RECALL: 年-月]] 把细节取回来再写，别凭印象编。`
    : null;

  // 只提角色设定里真的教了的能力（和 chatPrompts 同一份判断）；一项都没有时不写这条规则。
  const lookups = resolvePromptLookups(char, realtimeConfig, true);
  const lookupNames = [
    showRecallPrompt && '查记忆', (lookups.notionEnabled || lookups.feishuEnabled) && '读日记', lookups.notionNotesEnabled && '看对方的笔记',
    lookups.searchEnabled && '联网搜索', lookups.xhsEnabled && '逛小红书',
  ].filter(Boolean).join('、');

  // 只带真的渲染进模板的那几条（没命中关键词的不进）。
  const worldbookRolls = templateStub ? [] : collectDeferredWorldbookRolls(char.mountedWorldbooks)
    .filter((roll) => hasWorldbookRollMarker(systemPrompt, roll.id));
  // 回执块包上编号：worker 记住发过哪几条，下一次到点不再提（见 amsgFirePack.renderSentNotices）。
  const noticesText = expiredNotices.length
    ? buildAmsg2NoticesText(expiredNotices, charTz, userProfile.name, { marked: markersOk })
    : null;
  const noticesBlock = noticesText && markersOk
    ? wrapNoticesBlock(expiredNotices.map((r) => r.id), noticesText)
    : noticesText;

  const template = templateStub ? AMSG2_INSTANT_STUB_TEMPLATE : [
    '你将代表下面这个角色，生成一条“主动发给用户”的私聊消息。',
    '',
    '【重要规则】',
    '- 这不是回复用户刚刚发来的消息，而是角色主动来找用户聊天。',
    '- 输出只能是最终要发送的消息正文，不要解释，不要写分析，不要加引号。',
    '- 像真实聊天一样简短自然，优先 1 到 2 句，最多 3 句。',
    '- 可以用换行拆成多个聊天气泡，但不要写时间戳、名字前缀、系统提示。',
    '- 不要出现“作为AI”“系统提示”等元话语。',
    '- 语气更像真人突然想起对方时发来的私聊，不要像在完成任务。',
    ...(lookupNames ? [`- 角色设定里描述的${lookupNames}等能力照常可用：需要时正常输出对应标签，系统会取回结果后让你继续写。`] : []),
    ...(recallHint ? [recallHint] : []),
    '',
    '【角色系统设定】',
    systemPrompt + appLockTeaching + (appChat.shortcuts && `\n\n${appChat.shortcuts}\n`) + outputStyle.prompt,
    `（注意：上面角色设定里的情绪、印象等状态是最近一次聊天时的快照。${timeAware ? '此刻的时间、你正在做什么' : '你此刻正在做什么'}，以下方「当前时刻补充」为准。）`,
    '',
    '【最近对话上下文】',
    // 槽位直接黏在最后一行后面（不单独占一行）：worker 到点没有可写的自述时填空串，
    // 输出跟没这个槽位一模一样；有内容时那段自带前导空行，见 renderSelfLogBlock。
    `${recentTranscript || '（暂时没有最近聊天记录）'}${AMSG_SLOT_SELF_LOG}`,
    '',
    renderSmartContextGuidance(recallTrace, true, char.name),
    // 「此刻在做什么」紧跟当前时间：日程时段本来就要对着钟读，挨在一起才对得上。
    // 没日程的角色 worker 填空串，这一行连带消失（那段自带前导空行，见 renderFireSceneBlock）。
    // 时区那两行也挨着钟：静态说明打包时就烤好，「对方那边现在几点」由 worker 到点现算——
    // 一个是角色自己的钟、一个是用户的钟，各自把主语写在文案里，别让模型以为在打架。
    ...(timeAware
      ? [
          '【当前时刻补充】',
          `当前本地时间（你所在地）：${AMSG_SLOT_CURRENT_TIME}${tzNote ? `\n${tzNote}` : ''}${AMSG_SLOT_USER_CLOCK}${AMSG_SLOT_SCENE}`,
        ]
      // 关了时间感知的架空角色：整段只剩「你在做什么 / 外面什么样」，一个钟都不给。
      : [`【当前时刻补充】${AMSG_SLOT_SCENE}`]),
    // 排程清单跟在时间后面：它整段都在讲「几点会发生什么」，挨着当前时刻读才对得上。
    // 没有待触发任务时 worker 填空串，这一行连带消失。
    // 最后是「外面的世界此刻什么样」（节日 / 天气 / 热搜）：跟时间同属「此刻的读数」，
    // 一样由 worker 到点现拉现填，拉不到就整段消失。
    `${timeAware ? AMSG_SLOT_TIME_SINCE_USER : ''}${AMSG_SLOT_TASK_LIST}${noticesBlock ? `\n\n${noticesBlock}` : ''}${AMSG_SLOT_REALTIME_WORLD}${appChat.status && `\n\n${appChat.status}`}`,
    '',
    legacyHint,
    '',
    '【本次任务】',
    AMSG_SLOT_TASK_INSTRUCTION,
    '',
    // 到点说不说由角色自己判（见 amsgFirePack 的 BEFORE_SPEAK_LINES）。
    ...BEFORE_SPEAK_LINES,
    '',
    // 双语格式说明在【角色系统设定】中段，私聊靠末尾提醒兜住，这里同样补在人声锚之前。
    ...(outputStyle.bilingualActive ? [BILINGUAL_TAIL_REMINDER, ''] : []),
    // recency 末位人声锚：上面【角色系统设定】里已带「回到你自己」钢印，但被任务说明压在后面、
    // 失了 recency。这里在最后一句把它拎回来，让主动消息也从「你这个人」长出来，而不是滑回均值腔。
    `（开口前回到你自己：这条得是 ${char.name} 会发的那一条——语气、用词、节奏都只属于你。哪怕只是随口一句，也要是你。）`,
  ].join('\n');

  // 情绪副 API 自己配的强度；跟随主 API 时没有
  const emotionEffort = resolveEffectiveSlot(readStoredMainApi()?.emotionApi)?.reasoningEffort;
  return {
    // 版本号只有 amsgFirePack 那一份说了算：写死数字的话，升版时 worker 侧的 parseFirePack
    // 已经在按新号校验，而这里还发着旧号，表现是每条任务到点都硬失败。
    v: FIRE_PACK_VERSION,
    template,
    thinkingChainEnabled: outputStyle.thinkingActive,
    lastUserMessageAt,
    lastAwayAnchorAt,
    // 角色的时间参照系（见上面的 tzId / userTzId）：前者是角色自己的钟，后者是用户那边的，
    // worker 渲染时两者各管各的一行，绝不混用。
    tzId,
    userTzId,
    targetName: userProfile.name || '对方',
    // 这份模板的身份戳：worker 用它判断云端自述日志里哪些正文已经进了新转写、
    // 自排任务备账还配不配得上当前清单（见 amsgFirePack 的 reconcileSelfLogWithPack）。
    // 每打一次包都是新值。
    builtAt: Date.now(),
    // 角色级 2.0 开关随包上云：关着的角色即便走即时对话（全局开关是另一颗），云端
    // fire 也不给排程能力——本地的 amsg2ToolsInjected 闸门在云端的对应物就是它。
    selfScheduleEnabled: isAmsg2EnabledForChar(char),
    // 到点时角色要知道自己还挂着什么，才不会把同一件事再排一遍。这里带原始记录，
    // 渲染成人话由 worker 现场做（时间要按 tzId 换算，且得摘掉正在发的那条）。
    pendingTasks: getPendingTasks(char.activeMsg2Config, Date.now()),
    // 「此刻在做什么」也带原始素材：整天的作息表 + 歌单抽样池，worker 到点按 tzId
    // 挑当前时段。烤成文字的话，凌晨三点触发时角色会说「我在健身房呢」。
    scene,
    ...(appLocks ? { appLocks } : {}),
    awayAnchor,
    // 与 buildCoreContext 写进「互动对象」段的是同一份（角色专属用户资料优先）。
    userBioLength: (resolveCharacterUser(userProfile, char).bio || '无').length,
    ...(worldbookRolls.length ? { worldbookRolls } : {}),
    ...(noticesBlock ? { noticeIds: expiredNotices.map((r) => r.id) } : {}),
    // 本地私聊每回一轮就评估一次情绪（开关同 useChatAI 的 emotionEvalEnabled）；定时类到点
    // 由 worker 与主生成并行跑同一份模板，副 API 凭据走任务的 credRefs.emotion。
    // 只在能评估时带：云端评估的副 API 凭据走凭据表（credRefs.emotion），老 Worker 上取不到。
    ...(!templateStub && hasCloudEmotionEval(char) && await isLlmCredentialsReady()
      ? { emotionEval: { prompt: buildEmotionEvalPrompt(char, userProfile, '', [], false), ...(emotionEffort ? { reasoningEffort: emotionEffort } : {}) } }
      : {}),
  };
};

/**
 * 按任务生成「本次任务」指令——排程时写进 task metadata，worker 到点填槽。
 * 实现搬到了 amsgFireSchedule（worker 也要用同一份），这里转出去保持调用方不动。
 */
export { buildTaskInstruction } from './amsgFireSchedule';

/**
 * 首次发送时间 → 绝对时刻（UTC ISO）。
 *
 * 裸墙钟（`2026-08-03T09:00:00`，datetime-local 输入框和角色用工具排程时给的都是这种）
 * 按 tz 参照系解释，跟 worker 到点解析 send_at 是同一份规则（amsgFireSchedule.resolveSendAtMs）。
 * 各解各的话，纽约角色说的「明早九点」，前端按设备的东八区算成绝对时刻，worker 又按
 * 角色时区去理解，同一句话差整整一个时差。带 Z / ±hh:mm 后缀的照标注解析。
 */
const ensureFutureTime = (value: string, tzId: string) => {
  const ms = resolveSendAtMs(value, { tzId });
  if (Number.isNaN(ms)) {
    throw new Error('请选择有效的首次发送时间。');
  }
  if (ms <= Date.now()) {
    throw new Error('首次发送时间必须晚于当前时间。');
  }
  return new Date(ms).toISOString();
};

/**
 * 任务体里 messages 的占位内容。
 *
 * 服务端要求「completePrompt 或 messages」二选一、messages 非空、content 非空字符串，
 * 所以哪怕真正的 prompt 是到点才由 worker 下发的，排程时也得塞点东西过校验。
 * 写成一眼能认出来的标记：它要是出现在 worker 日志、模型输出或者聊天气泡里，
 * 就说明 worker 的 fire hooks 没生效（正常路径下它会被 onBeforeFire 的返回值覆盖）。
 */
const AMSG2_PLACEHOLDER_PROMPT =
  'AMSG2_PLACEHOLDER_PROMPT（正式 prompt 到点由 worker onBeforeFire 下发；看到这条说明 fire hooks 未生效）';

/**
 * fire_pack 这一条 client_state 里 chat 段的体积上限（对 `JSON.stringify(messages)` 按 UTF-8 字节算）。
 * 图片外置之后（见 utils/amsgChatBlobs.ts）这里量的是只剩文字和图片令牌的那一份；Worker 还不认
 * 外置的老路上，图片内联在里面，量的是带图的整串。
 *
 * 上限是这么推出来的：
 *   1. 上游按**条目**卡体积：PUT /client-state 的 validateEntry 拿
 *      `new TextEncoder().encode(entry.value).length` 跟 maxStateValueBytes 比，超了回
 *      STATE_VALUE_TOO_LARGE。我们的 worker 没配这个值 → 用库的默认 5 MiB。
 *      注意它量的是**我们交出去的那个字符串**（服务端落库前的加密不算在内）。
 *   2. 不能指望压缩帮忙：packStateValue 在运行时没有 CompressionStream（老 Safari）
 *      或者压完更大时会原样返回，所以按「一点没压」的原始 JSON 算才是诚实的。
 *   3. fire_pack 里除了这串对话还有别的：完整角色卡 + 世界书 + 最近对话的 template、
 *      pendingTasks、scene。给它们留 1 MiB。剩 4 MiB。
 *   4. 再对折留一半余量 —— 同一批字节还要坐 /instant-chat 的请求体，外面套一层
 *      AES-GCM + base64（涨三分之一）；而这么大的 body 走手机上行，往往在服务端
 *      来得及判它超没超之前就先被上行超时掐掉了。
 * → 2 MiB。
 *
 * 图片外置之后，带图的整串另有一道「拼装后总量」的闸（CHAT_ASSEMBLED_BUDGET_BYTES）。
 */
const CHAT_CONTENT_BUDGET_BYTES = 2 * 1024 * 1024;

const utf8ByteLength = (text: string): number => new TextEncoder().encode(text).length;

/** 字节数 → 给人看的 MB（体积类报错共用一份口径）。 */
const formatMegabytes = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);

/** 结构化分段里有没有图片这类非文字内容（只有文字段的数组拆了也省不下什么）。 */
const hasNonTextPart = (content: unknown): boolean =>
  Array.isArray(content) && content.some((part: any) => part?.type !== 'text');

// 「图片消息 → 文字占位」的拍平内核与本地 stripImages 路径共用同一份
// （promptMessageCleanup.flattenContentPartsToText）：超预算降级产物必须与
// 本地拍平产物严格同源，否则同一条历史消息在两条生成路上渲染成两种样子。

/**
 * 上云前把聊天消息里的图片令牌（`blobref:<id>`）还原成 data URL，返回一份独立副本。
 *
 * 两条理由，缺一条都不能省这一步：
 *   · worker 那边没有 IndexedDB，令牌到了云端谁也解不开。浏览器里那层「发请求前统一
 *     还原」（utils/apiBlobRefs.ts）够不到 worker 自己发出去的请求，图会静默消失；
 *   · 令牌只有几十字节，而它代表的图可能几 MB。先算预算再还原的话，一份「看着没超」
 *     的包还原后照样超限，下面那道体积闸等于白设。所以顺序是死的：**先还原，再算预算**。
 *
 * resolveBlobRefsDeep 原地改对象，所以先深拷贝再交给它——调用方那串 fullMessages
 * 本地这一轮还要用，一个字节都不能被改。拷贝发生在还原之前，拷的是还带着短令牌的
 * 小结构，不是几 MB 的 base64。
 */
export const resolveChatMessagesForUpload = async (
  messages: Array<{ role: string; content: unknown }>,
): Promise<Array<{ role: string; content: unknown }>> => {
  const copy = messages.map((message) => ({
    role: message.role,
    content: message.content === null || typeof message.content !== 'object'
      ? message.content
      : (typeof structuredClone === 'function'
        ? structuredClone(message.content)
        : JSON.parse(JSON.stringify(message.content))),
  }));
  await resolveBlobRefsDeep(copy);
  return copy;
};

/**
 * 本地那串 fullMessages → fire_pack 的 `chat.messages`（图片仍内联，体积按 budgetBytes 算）。
 *
 * **原样搬运**：带图片的消息本地是结构化的（`[{type:'text'},{type:'image_url'}]`，
 * 图片是 base64 data URL），这里一个字都不动地带上云——即时对话的整个前提就是
 * 「云端跑出来的回复和本地跑出来的一模一样」，模型看不看得见图片是这里面差别最大的一项。
 *
 * 唯一的例外是体积。超了就**从最老的消息开始**丢图片本体（换成它自己的文字段，也就是
 * 以前那种拍平结果），一条一条丢到进预算为止。最新那条用户消息的图片永远不丢——用户刚发的
 * 这张图正是这一轮要聊的东西，把它丢了等于答非所问，而用户完全看不出来。
 *
 * 丢到只剩最新那条还是超预算 → 抛错，走「即时对话发送失败」那条明路，绝不悄悄把
 * 当前这轮截断。报错分两种：删掉最新那张图能救回来的，指向图片；纯文本本身就超限的
 * （长角色卡 + 世界书 + 近史），如实说上下文太大——这种情况用户没有图可删。
 */
export const toFirePackChatMessages = (
  messages: Array<{ role: string; content: unknown }>,
  options: { budgetBytes?: number } = {},
): Array<{ role: string; content: AmsgFirePackChatContent }> => {
  const budgetBytes = options.budgetBytes ?? CHAT_CONTENT_BUDGET_BYTES;
  const mb = formatMegabytes;
  const result: Array<{ role: string; content: AmsgFirePackChatContent }> = messages.map((message) => {
    if (typeof message.content === 'string') return { role: message.role, content: message.content };
    // 结构化分段整段原样带走（分段内部长什么样是 chat API 的方言，这里不解释也不改写）。
    if (Array.isArray(message.content)) {
      return { role: message.role, content: message.content as AmsgFirePackChatContent };
    }
    return { role: message.role, content: String(message.content ?? '') };
  });

  // 最新那条用户消息 = 用户刚发出去、正在等回复的这一条。它的图片是这一轮的题面。
  let protectedIdx = -1;
  for (let i = result.length - 1; i >= 0; i -= 1) {
    if (result[i].role === 'user') { protectedIdx = i; break; }
  }
  const flattenAt = (i: number) => {
    result[i] = { role: result[i].role, content: flattenContentPartsToText(result[i].content as unknown[]) };
  };

  // 体积账做增量：全量 stringify 只做这一次。整串 JSON 是「[ 条目,条目,… ]」，
  // 换掉第 i 条时分隔符一个字节都不动，总字节的变化就恰好是这条自身序列化字节的差。
  // 把全量 stringify 放进下面循环的条件里的话，每压平一条都要翻搅一遍整串
  // （带图历史动辄数 MB），发生在用户刚按下发送的主线程上，一次就是秒级卡顿。
  const entryBytes = (entry: { role: string; content: AmsgFirePackChatContent }) =>
    utf8ByteLength(JSON.stringify(entry));
  let totalBytes = utf8ByteLength(JSON.stringify(result));
  if (totalBytes <= budgetBytes) return result;

  // 从最老的开始丢：越老的图片对这一轮越不重要，而正文那句「用户发来一张图片」还在，
  // 模型至少知道当时发生过这件事。
  for (let i = 0; i < result.length && totalBytes > budgetBytes; i += 1) {
    if (i === protectedIdx || !hasNonTextPart(result[i].content)) continue;
    const bytesBefore = entryBytes(result[i]);
    flattenAt(i);
    totalBytes -= bytesBefore - entryBytes(result[i]);
    console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 即时对话这轮体积超标，第 ${i + 1} 条消息的图片本体没带上云（文字段保留）`);
  }

  if (totalBytes > budgetBytes) {
    // 走到这里，能拍的图全拍平了，还带着图的只可能是受保护的最新那条用户消息。
    // 报错前先算一笔账：把它的图也拍掉能不能进预算。能 → 罪魁确实是这张图，让用户
    // 删图/换小图是条真出路；不能 → 超限的是纯文本本身（长角色卡 + 世界书 + 近史），
    // 这时候还叫人删图就是指错路——用户可能压根没发过图，照着做也永远修不好。
    const protectedEntry = protectedIdx >= 0 ? result[protectedIdx] : undefined;
    const protectedImageBytes = protectedEntry && hasNonTextPart(protectedEntry.content)
      ? entryBytes(protectedEntry) - entryBytes({
          role: protectedEntry.role,
          content: flattenContentPartsToText(protectedEntry.content as unknown[]),
        })
      : 0;
    if (totalBytes - protectedImageBytes <= budgetBytes) {
      throw new Error(
        `即时对话无法发送：本轮携带的图片过大（约 ${mb(totalBytes)} MB，上限 ${mb(budgetBytes)} MB）。`
        + '请删除图片，或更换较小的图片后重新发送。',
      );
    }
    throw contextTooLargeError(totalBytes, budgetBytes);
  }
  return result;
};

const contextTooLargeError = (bytes: number, budgetBytes: number) => new Error(
  `即时对话无法发送：本轮上下文过大（约 ${formatMegabytes(bytes)} MB，即时对话单轮上限 ${formatMegabytes(budgetBytes)} MB）。`
  + '请精简上下文（例如角色设定、世界书或携带的历史条数），或先关闭即时对话，改用本地生成。',
);

/**
 * 即时对话这一轮的 chat 段：Worker 认图片外置时，图片换成令牌、本体另交（见 utils/amsgChatBlobs.ts），
 * 返回带令牌的消息和「哈希 → 图片原串」；不认时走老路，图片内联、按 2 MiB 算。
 *
 * 外置时有两道闸，各管一件事：带图的整串 ≤ CHAT_ASSEMBLED_BUDGET_BYTES（云端到点要把图填回去），
 * 换成令牌之后的 chat 段 ≤ CHAT_CONTENT_BUDGET_BYTES（它跟着 fire_pack 一起进那一条 client_state）。
 * 大图在外置时切成几段分别存，单张不另设上限。
 */
export const packInstantChatMessages = async (
  messages: Array<{ role: string; content: unknown }>,
  chatBlobsReady: boolean,
): Promise<{ messages: Array<{ role: string; content: AmsgFirePackChatContent }>; blobs: Map<string, string> }> => {
  if (!chatBlobsReady) return { messages: toFirePackChatMessages(messages), blobs: new Map() };
  const assembled = toFirePackChatMessages(messages, { budgetBytes: CHAT_ASSEMBLED_BUDGET_BYTES });
  const externalized = await externalizeChatBlobs(assembled);
  // 令牌只有几十字节，这里还超就只能是文字本身太多，没有图可删。
  const entryBytes = utf8ByteLength(JSON.stringify(externalized.messages));
  if (entryBytes > CHAT_CONTENT_BUDGET_BYTES) throw contextTooLargeError(entryBytes, CHAT_CONTENT_BUDGET_BYTES);
  return externalized;
};

/**
 * 代跑带图时的打包：两道闸与即时对话同值，任何一道放不下都返回 null，由调用方转本机。
 * 不降级图片：代跑要与本机请求一致，而本机这一刻就能带着全部图片生成。
 */
export const packCloudGenMessages = async <T extends { role: string; content: unknown }>(
  messages: T[],
): Promise<{ messages: T[]; blobs: Map<string, string> } | null> => {
  if (utf8ByteLength(JSON.stringify(messages)) > CHAT_ASSEMBLED_BUDGET_BYTES) return null;
  const externalized = await externalizeChatBlobs(messages);
  return utf8ByteLength(JSON.stringify(externalized.messages)) > CHAT_CONTENT_BUDGET_BYTES ? null : externalized;
};

/**
 * 把上游 amsg-server / amsg-client 错误对象里的结构化细节（details / cause / 体积限制）
 * 展开成可读的中文后缀，避免界面上只剩一句「缺少必需参数或参数格式错误」或「服务器内部错误」。
 */
const formatAmsgErrorDetails = (details: unknown, topLevel?: Record<string, unknown> | null): string => {
  const d = (details && typeof details === 'object' && !Array.isArray(details))
    ? (details as Record<string, unknown>)
    : null;
  const parts: string[] = [];

  const nonEmptyStrings = (arr: unknown): string[] =>
    Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map((x) => x.trim()) : [];

  const missingFields = nonEmptyStrings(d?.missingFields);
  if (missingFields.length > 0) parts.push(`缺少字段: ${missingFields.join(', ')}`);

  const invalidFields = nonEmptyStrings(d?.invalidFields);
  if (invalidFields.length > 0) parts.push(`无效字段: ${invalidFields.join(', ')}`);

  const missingCredIds = nonEmptyStrings(d?.missingCredIds);
  if (missingCredIds.length > 0) parts.push(`缺少凭据: ${missingCredIds.join(', ')}`);

  const missingKeys = nonEmptyStrings(d?.missingKeys);
  if (missingKeys.length > 0) parts.push(`缺少配置: ${missingKeys.join(', ')}`);

  const field = typeof d?.field === 'string' ? d.field.trim() : '';
  const reason = typeof d?.reason === 'string' ? d.reason.trim() : '';
  if (field && reason) parts.push(`${field}: ${reason}`);
  else if (field) parts.push(`字段: ${field}`);
  else if (reason) parts.push(reason);

  const existing = Number(d?.existing);
  const adding = Number(d?.adding);
  const limit = Number(d?.limit);
  if (Number.isFinite(existing) && Number.isFinite(adding) && Number.isFinite(limit)) {
    parts.push(`已有 ${existing} + 新增 ${adding} > 上限 ${limit}`);
  }

  const bytes = Number(d?.bytes ?? topLevel?.bytes);
  const maxBytes = Number(d?.maxBytes ?? topLevel?.maxBytes);
  if (Number.isFinite(bytes) && Number.isFinite(maxBytes) && maxBytes > 0) {
    parts.push(`${bytes}/${maxBytes} bytes`);
  }

  if (d) {
    const handled = new Set([
      'missingFields', 'invalidFields', 'missingCredIds', 'missingKeys',
      'field', 'reason', 'existing', 'adding', 'limit', 'bytes', 'maxBytes',
      'lastError', 'status',
    ]);
    for (const [key, val] of Object.entries(d)) {
      if (handled.has(key) || val == null || val === '') continue;
      if (Array.isArray(val)) {
        const items = val.map((v) => String(v ?? '').trim()).filter(Boolean);
        if (items.length > 0) parts.push(`${key}: ${items.join(', ')}`);
      } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        parts.push(`${key}: ${val}`);
      }
    }
  }

  return parts.join('；');
};

/**
 * Worker 解不开 D1 里的旧数据：几乎都是重新部署时换了 AMSG_MASTER_KEY，库里还留着旧钥匙加密的东西。
 * amsg-server 3.2.0-next.2 起回 409 + 这个错误码；更早的 Worker 是 500，cause 里是 WebCrypto 的 OperationError。
 */
const STORED_DATA_UNDECRYPTABLE_CODE = 'STORED_DATA_UNDECRYPTABLE';
const STORED_DATA_UNDECRYPTABLE_HINT =
  '云端数据使用另一个 Master Key 加密，Worker 当前的密钥无法解密（通常是重新部署时更换了密钥）。'
  + '如能找回原密钥，请重新填写到 Worker；如无法找回，请在「后台管理 → 数据管理」点击「清空云端数据」，再点击「重新连接并验证」';

const formatAmsgErrorCause = (cause: unknown): string => {
  if (typeof cause === 'string') return cause.trim();
  if (!cause || typeof cause !== 'object' || Array.isArray(cause)) return '';
  const c = cause as Record<string, unknown>;
  const code = typeof c.code === 'string' ? c.code.trim() : '';
  const limitText = describeD1LimitCode(code);
  if (limitText) return `${limitText}（${code}）`;
  const name = typeof c.name === 'string' ? c.name.trim() : '';
  const message = typeof c.message === 'string' ? c.message.trim() : '';
  if (name === 'OperationError' && /decrypt/i.test(message)) return `${STORED_DATA_UNDECRYPTABLE_HINT}（OperationError）`;
  const head = code
    ? (message.startsWith(code) ? '' : code)
    : (name && name !== 'Error' ? name : '');
  return [head, message].filter(Boolean).join(': ');
};

export const formatAmsgErrorObject = (errorObj: unknown): string => {
  if (typeof errorObj === 'string') return errorObj.trim();
  if (!errorObj || typeof errorObj !== 'object' || Array.isArray(errorObj)) return '';
  const err = errorObj as Record<string, unknown>;
  const message = typeof err.message === 'string' ? err.message.trim() : '';
  const code = typeof err.code === 'string' ? err.code.trim() : '';
  if (code === STORED_DATA_UNDECRYPTABLE_CODE) return `${STORED_DATA_UNDECRYPTABLE_HINT}（${code}）`;
  const detailsText = formatAmsgErrorDetails(err.details, err);
  const causeText = formatAmsgErrorCause(err.cause);

  let base = message || code;
  if (detailsText && !base.includes(detailsText)) {
    base = base ? `${base}（${detailsText}）` : detailsText;
  }
  if (causeText && !base.includes(causeText)) {
    base = base ? `${base}：${causeText}` : causeText;
  }
  return base;
};

/**
 * 从响应信封（`{ error }`）或错误对象本身提取完整报错文案（含 details / cause），
 * 为空时回退到 fallbackMessage。
 */
export const formatAmsgServerError = (responseOrError: unknown, fallbackMessage: string): string => {
  const errObj = (
    responseOrError
    && typeof responseOrError === 'object'
    && 'error' in (responseOrError as Record<string, unknown>)
  )
    ? (responseOrError as { error?: unknown }).error
    : responseOrError;
  return formatAmsgErrorObject(errObj) || fallbackMessage;
};

/** POST /instant-chat 的失败原因（包装层的错误码 → 一句能照着做的话）。 */
export const describeInstantChatFailure = (status: number, body: any): string => {
  const code = body?.error?.code;
  // 兼容 Deno 反代门面返回的字符串 `{ error: '...', detail: '...' }` 与标准对象 `{ error: { code, message } }`
  const outerMessage = typeof body?.error === 'string'
    ? body.error.trim()
    : (typeof body?.error?.message === 'string' ? body.error.message.trim() : '');
  const topLevelDetail = typeof body?.detail === 'string' ? body.detail.trim() : '';
  const outerDetails = formatAmsgErrorDetails(body?.error?.details, typeof body?.error === 'object' ? body?.error : undefined) || topLevelDetail;
  const outerHead = outerDetails && !outerMessage.includes(outerDetails)
    ? (outerMessage ? `${outerMessage}（${outerDetails}）` : outerDetails)
    : outerMessage;

  const upstreamErrorObj = body?.error?.upstream?.error ?? body?.error?.upstream;
  const upstream = formatAmsgErrorObject(upstreamErrorObj);
  const upstreamRejectedList = Array.isArray(body?.error?.upstream?.data?.rejected)
    ? body.error.upstream.data.rejected
      .map((r: any) => `${r?.key || r?.namespace || 'entry'}(${formatAmsgErrorObject(r) || 'rejected'})`)
      .join('、')
    : '';
  const upstreamWithRejected = [
    upstream,
    upstreamRejectedList ? `被拒绝的条目: ${upstreamRejectedList}` : '',
  ].filter(Boolean).join('；');

  // Worker 内部真正抛出来的那句（`D1_ERROR: no such table …` 之类）。上游只回一句写死的
  // 「服务器内部错误」，包装层从它的日志里把原文捞了出来（见 worker 的 forwardWithFatalLog）。
  // 这才是能照着做事的那一句，所以排在泛型报文后面一起给出来，别让人再去翻 Cloudflare 面板。
  const upstreamLog = typeof body?.error?.upstreamLog === 'string' ? body.error.upstreamLog.trim() : '';
  const dedupedUpstreamLog = upstreamLog && !upstreamWithRejected.includes(upstreamLog) ? upstreamLog : '';
  const detail = [outerHead, upstreamWithRejected, dedupedUpstreamLog].filter(Boolean).join('：');
  if (status === 401 || code === 'INVALID_CLIENT_TOKEN') {
    return '即时对话发送失败：共享密钥与 Worker 上的不一致，请在「主动消息 2.0」设置中核对。';
  }
  if (status === 405 || status === 404) {
    return '即时对话发送失败：Worker 版本过旧，尚不支持此功能，请在「设置 → 主动消息 2.0」点击「更新 Worker」。';
  }
  if (status === 503) {
    if (code === 'INSTANT_CHAT_WORKER_OUTDATED' && outerMessage) {
      return outerMessage.startsWith('即时对话') ? outerMessage : `即时对话发送失败：${outerMessage}`;
    }
    return `即时对话发送失败：Worker 的环境变量配置不完整（在设置页点击「重新连接并验证」可查看缺少的项目）${detail ? `：${detail}` : '。'}`;
  }
  // 任务正文超过存储的单行上限（amsg-server 2.6.0-next.21 起在建任务时就回 400，
  // 以前要一路走到落库才撞上 D1 的 `string or blob too big`）。上游把两个数放在
  // details 里，照着念就是了——重试没有意义，得先把带上去的内容减下来。
  //
  // 跟 CHAT_CONTENT_BUDGET_BYTES 那道闸不是一回事：那道量的是 fire_pack 里的对话
  // （走 client_state，5 MiB 一条），这道量的是任务正文本身（约 1 MB）。
  const tooLarge = body?.error?.upstream?.error?.code === 'TASK_PAYLOAD_TOO_LARGE'
    ? body?.error?.upstream?.error
    : (code === 'TASK_PAYLOAD_TOO_LARGE' ? body?.error : null);
  if (tooLarge) {
    const bytes = Number(tooLarge?.details?.bytes);
    const maxBytes = Number(tooLarge?.details?.maxBytes);
    const sizes = Number.isFinite(bytes) && Number.isFinite(maxBytes)
      ? `（约 ${formatMegabytes(bytes)} MB，上限 ${formatMegabytes(maxBytes)} MB）`
      : '';
    return `即时对话发送失败：本轮任务内容超过云端单条任务的上限${sizes}。`
      + '请精简角色设定 / 世界书 / 携带的历史条数，或先关闭即时对话，改用本地生成。';
  }
  // 上游打回「时间必须在未来」：firstSendTime 是设备的钟加提前量算出来的，被打回
  // 说明提前量在路上被吃光了——要么整包状态上传得太慢，要么设备时钟本身偏慢。
  // 这两种用户能做的事是一样的：重试，或去检查自动对时。别让它掉进下面那句
  // 光秃秃的 HTTP 400。
  if (body?.error?.upstream?.error?.code === 'INVALID_TIMESTAMP') {
    return '即时对话发送失败：未通过服务端的时间校验，可能是网络过慢或设备时钟偏慢。'
      + '通常重试即可恢复；如每次都出现，请检查设备是否已开启「自动设置时间」。';
  }
  // 走到这里说明连自愈那一轮（读回云端时间戳对齐再发一次）都没盖上去：要么云端状态
  // 读不回来，要么真的有另一台设备/另一个标签页在同时写同一个角色。
  // 补传过一轮，云端还说缺：多半是补传那几张又被清掉了（另一台设备点了清空云端数据之类）。
  if (code === 'CHAT_BLOBS_MISSING') {
    return '即时对话发送失败：图片补传后云端仍提示缺少图片，请重新发送。';
  }
  if (code === 'STATE_VALUES_REQUIRED') {
    return '即时对话发送失败：携带完整内容后云端仍提示内容缺失，请重新发送。';
  }
  if (code === 'INSTANT_CHAT_STATE_STALE') {
    return '即时对话发送失败：云端状态比此设备的更新，对齐后重发仍无法覆盖。'
      + `如另一台设备${IS_PACKAGED_APP ? '' : '或另一个标签页'}正打开同一角色，请先将其关闭后重新发送；如仅使用此设备，`
      + '请检查设备是否已开启「自动设置时间」。';
  }
  return `即时对话发送失败（HTTP ${status}${code ? ` / ${code}` : ''}）${detail ? `：${detail}` : '。'}`;
};

/**
 * 这个错误体是不是「引用的凭据行在云端不存在」。
 *
 * 两层都看：排程直接调上游时错误码就在顶层；即时对话经包装层，上游那份原样躺在
 * `error.upstream` 里。补传自愈的两处（排程 / 即时对话）共用这一把尺。
 */
export const isCredentialNotFound = (body: any): boolean =>
  body?.error?.code === 'CREDENTIAL_NOT_FOUND'
  || body?.error?.upstream?.error?.code === 'CREDENTIAL_NOT_FOUND';

/**
 * 这个错误体是不是「云端拒收了这一轮的状态」——条件写把 fire_pack 拦下了。
 *
 * 这个码由包装层判出来（`worker/amsg/src/instantChat.ts`），所以只在顶层，不用像
 * 凭据那个一样再往 `error.upstream` 里剥一层。
 */
export const isInstantChatStateStale = (body: any): boolean =>
  body?.error?.code === 'INSTANT_CHAT_STATE_STALE';

/** client_state 上传每次尝试前等多久：数组长度即总尝试次数（首次不等）。 */
const CLIENT_STATE_BACKOFF_MS = [0, 400, 1200];

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 内容很少变的条目。云端认 valueSha256 时先只发内容哈希，内容没变就不用重传。
 * fire_pack 每轮都变，先发哈希只会多一趟；limits 很小，不值得。
 */
const RARELY_CHANGED_STATE_KEYS: ReadonlySet<string> = new Set([AMSG_TOOL_PACK_KEY, AMSG_TOOL_CONFIG_KEY]);
/** value 至少这么多字节才换成哈希，再小省不下什么。 */
const MIN_HASHED_STATE_BYTES = 4096;
const stateEntryId = (entry: { namespace: string; key: string }) => `${entry.namespace}/${entry.key}`;

/** 很少变又够大的条目换成只带内容哈希的写法，其余字段不动；别的原样返回。 */
const withValueHash = async <T extends { key: string; value?: string | null }>(
  entry: T,
): Promise<T | Omit<T, 'value'> & { value?: undefined; valueSha256: string }> => {
  const { value, ...rest } = entry;
  if (typeof value !== 'string' || !RARELY_CHANGED_STATE_KEYS.has(entry.key)
    || new TextEncoder().encode(value).length < MIN_HASHED_STATE_BYTES) return entry;
  return { ...rest, valueSha256: await hashStateValue(value) };
};

type ClientStateWrite = Awaited<ReturnType<ReiClient['putClientState']>>;

/**
 * 所有 client_state 写入的咽喉。支持哈希条目的 Worker 上，很少变的大条目先只发内容哈希，
 * 云端说对不上的再补发完整内容（SDK 的 syncClientState），调用方不用知道分了几趟。
 * 本机不记「传过什么」：云端那份可能被别的入口改过或清过，有没有只听云端的。
 * 补发那趟没成就按整批失败算，调用方照旧整批重试（条件写，重复写同一份无害）。
 */
const putCloudClientState = async (
  client: ReiClient,
  entries: Array<{ namespace: string; key: string; value: string | null; updatedAt: number; owner?: { type: string; id: string; label?: string } }>,
): Promise<ClientStateWrite> => {
  const hadFeatures = client.getKnownServerFeatures() !== null;
  try {
    return await trackCloudWrite(() => client.syncClientState(entries.map(entry => stampCloudWrite(client, entry)), {
      minHashBytes: MIN_HASHED_STATE_BYTES,
      shouldHash: (entry) => RARELY_CHANGED_STATE_KEYS.has(entry.key),
    }));
  } finally {
    // SDK 发现 Worker 退回了旧版时只清自己手上的特性位，存在全局配置里的那份要一起作废。
    if (hadFeatures && client.getKnownServerFeatures() === null) await forgetWorkerFeatures(client);
  }
};

/**
 * 上传一批 client_state 条目：网络抖动重试，最终失败抛错——不降级。
 *
 * 为什么这一步是硬要求：worker 到点靠 fire_pack 拿新鲜上下文，「远端有任务、云端
 * 没状态」是个不该存在的中间态。过去这里失败只 warn，任务照建，到点用排程那一刻
 * 冻结的 prompt 发——用户不知道自己收到的是旧上下文。现在传不上去就让整个排程失败，
 * 由用户 / 角色重试。
 *
 * 被 worker 点名 rejected（体积超限等结构性原因）不重试：重试不会变好，直接把原因
 * 抛出来。注意 putClientState 失败有两种形态——抛异常和回 { success: false }，
 * 两种都要接住，只判 try/catch 会漏掉后者。
 */
export const putClientStateOrThrow = async (
  client: ReiClient,
  // value 为 null 表示删掉这一行（只在 isClientStateDeleteReady 为 true 时才能发）。
  entries: Array<{ namespace: string; key: string; value: string | null; updatedAt: number; owner?: { type: string; id: string; label?: string } }>,
  phase: string,
): Promise<void> => {
  let lastError: unknown;

  for (const backoffMs of CLIENT_STATE_BACKOFF_MS) {
    if (backoffMs) await delay(backoffMs);

    let response: { success?: boolean; data?: { rejected?: Array<{ key: string; message?: string }> }; error?: { message?: string } } | undefined;
    try {
      response = await putCloudClientState(client, entries) as typeof response;
    } catch (error) {
      lastError = error;
      continue;
    }

    if (!response?.success) {
      lastError = new Error(formatAmsgServerError(response, `${phase}失败。`));
      continue;
    }

    const rejected = response.data?.rejected;
    if (rejected?.length) {
      throw new Error(
        `${phase}被 Worker 拒绝：${rejected.map((r) => `${r.key}(${formatAmsgErrorObject(r) || 'rejected'})`).join('、')}。`
        + '请确认已部署最新的 Worker 代码（设置页有版本探测）。',
      );
    }
    return;
  }

  throw normalizeActiveMsgApiError(lastError, phase);
};

/**
 * 补传一段图片拿到 503 后，等多久再传这一段（最多再试这么多次）。
 *
 * 免费套餐的 CPU 上限是一份会被用尽、慢慢恢复的短时额度：耗光之后哪怕很轻的请求也会被平台
 * 直接掐掉，回 503 和一张 HTML 错误页。补传一段（最多 2 MiB）实测 60～270 ms，一轮以内碰不到
 * 这条线，这里兜的是额度已经被耗掉的时候：立刻重试只会接着被掐，所以要等额度回来一些再传；已经
 * 传上去的那几段不用重传。
 */
const CHAT_BLOB_BUSY_BACKOFF_MS = [10_000, 30_000, 60_000];

/** 等 ms 毫秒，中止信号一到立刻抛出。 */
const waitUnlessAborted = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }
  const onAbort = () => { clearTimeout(timer); reject(signal!.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
  signal?.addEventListener('abort', onAbort, { once: true });
});

/**
 * 补传图片时谁在用：即时对话没有别的路，503 要等；代跑能在本机生成，不等。
 * label 写进报错，看得出是哪条路上的补传。
 */
interface ChatBlobUploadOptions {
  signal?: AbortSignal;
  label?: string;
  busyBackoffMs?: readonly number[];
}

/**
 * 补传一段图片：一个加密的 PUT /client-state。
 *
 * 不走 SDK 的 putClientState：平台回 HTML 错误页时它只会抛 JSON 解析错误，状态码丢了，分不出
 * 503（额度用尽，要等）和别的失败，最后报给用户的还是一句「拿到了一个网页」。
 * 503 按 CHAT_BLOB_BUSY_BACKOFF_MS 等着重试；其余失败沿用 putClientStateOrThrow 的做法
 * （CLIENT_STATE_BACKOFF_MS 快速重试、被点名拒掉直接报原因、条件写跳过算成功），两种重试各算各的次数。
 */
const uploadChatBlob = async (
  config: ActiveMsg2GlobalConfig,
  client: ReiClient,
  key: string,
  value: string,
  { signal, label = '即时对话', busyBackoffMs = CHAT_BLOB_BUSY_BACKOFF_MS }: ChatBlobUploadOptions,
): Promise<void> => {
  const phase = `${label}补传图片`;
  let busyRetries = 0;
  let attempts = 0;
  let lastError: unknown;
  for (;;) {
    signal?.throwIfAborted();
    let status: number | undefined;
    let body: any;
    try {
      // 信封里不压：图片的 base64 压不动多少，Worker 解压却要花和体积成正比的 CPU，而补传正是
      // 免费套餐 CPU 额度最紧的时候。外层请求体的 gzip 照旧，它抵掉信封 base64 的膨胀。
      const encrypted = await encryptPayload(client, {
        entries: [{ namespace: CHAT_BLOB_NAMESPACE, key, value, updatedAt: Date.now() }],
      }, { gzip: false });
      ({ status, body } = await fetchWithAuthRaw('client-state', config, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Payload-Encrypted': 'true', 'X-Encryption-Version': '1' },
        body: JSON.stringify(encrypted),
      }, phase));
    } catch (error) {
      status = (error as Record<string, unknown> | null)?.[HTTP_STATUS_PROP] as number | undefined;
      lastError = error;
    }
    if (status === 503) {
      if (busyRetries >= busyBackoffMs.length) {
        throw new Error(`${label}发送失败：云端暂时无法处理（免费套餐的计算额度暂时用完），请稍后重新发送。`);
      }
      await waitUnlessAborted(busyBackoffMs[busyRetries++], signal);
      continue;
    }
    if (status !== undefined && status < 300 && body?.success) {
      const rejected = body.data?.rejected as Array<{ key: string; message?: string }> | undefined;
      if (rejected?.length) {
        throw new Error(
          `${phase}被 Worker 拒绝：${rejected.map((r) => `${r.key}(${formatAmsgErrorObject(r) || 'rejected'})`).join('、')}。`,
        );
      }
      return;
    }
    if (body !== undefined) lastError = new Error(formatAmsgServerError(body, `${phase}失败。`));
    attempts += 1;
    if (attempts >= CLIENT_STATE_BACKOFF_MS.length) throw normalizeActiveMsgApiError(lastError, phase);
    await delay(CLIENT_STATE_BACKOFF_MS[attempts]);
  }
};

/**
 * 补传云端缺的图片：一段一个请求、顺序传，每段之间都看一眼中止信号。
 * 一段就是一条 client_state（内容寻址，key 是哈希；大图切成几段，见 utils/amsgChatBlobs.ts）；
 * 一段失败时，前面传上去的已经在云端了，下一次重发云端不会再要它们。
 */
const uploadMissingChatBlobs = async (
  config: ActiveMsg2GlobalConfig,
  client: ReiClient,
  blobs: ReadonlyMap<string, string>,
  missing: unknown,
  options: ChatBlobUploadOptions,
): Promise<void> => {
  const { signal, label = '即时对话' } = options;
  const keys = Array.isArray(missing) ? missing.filter((key): key is string => typeof key === 'string') : [];
  const unknown = keys.filter((key) => !blobs.has(key));
  if (keys.length === 0 || unknown.length > 0) {
    throw new Error(`${label}发送失败：云端要求补传的图片与本轮携带的图片不一致，请重新发送。`);
  }
  for (const key of keys) {
    signal?.throwIfAborted();
    await uploadChatBlob(config, client, key, blobs.get(key)!, options);
  }
  signal?.throwIfAborted();
};

/**
 * 被条件写拦下之后，照云端那几行的时间戳把本地水位抬上去；返回水位有没有真的动。
 *
 * 为什么非得读一遍：拦下只说明「你盖的戳不够新」，没说云端那行是几点。不读回来就只能
 * 猜偏移多少，而这个偏移取决于当初设备时钟跑偏了多少，猜不出来。对齐之后下一次盖的戳
 * 自然就跨得过去了（见 amsgStateClock）。
 *
 * 读失败不抛：调用方拿 false 当「没对齐上」处理，该报的错照报——自愈是加分项，不该
 * 把原本清清楚楚的失败盖成一句「读云端状态失败」。
 */
const alignStateClockWithRemote = async (
  client: ReiClient,
  namespaces: string[],
): Promise<boolean> => {
  let aligned = false;
  for (const namespace of namespaces) {
    try {
      const response = await client.getClientState(namespace) as
        { data?: { entries?: Array<{ updatedAt?: unknown }> } } | undefined;
      for (const entry of response?.data?.entries ?? []) {
        if (observeRemoteStateUpdatedAt(entry?.updatedAt)) aligned = true;
      }
    } catch (error) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 读云端状态时间戳失败，这一轮不对齐`, error);
    }
  }
  return aligned;
};

/**
 * 把一个 namespace 下的条目全部清掉，返回被清掉的键名。
 *
 * 先读一遍再逐条清，而不是照着已知键名盲写，有两个原因：
 *   1. 旁路存储的键名带 clientTaskId（`xhs_session:<id>`），任务记录被
 *      pruneStaleTasks 清掉之后就再也拼不出来，只能靠读回来才知道有哪些；
 *   2. 盲写会把本来不存在的条目 upsert 出来 —— putClientState 是 upsert，
 *      "清理" 反倒变成新建。
 *
 * 清法跟 clearClientStateValue 同一套，按 worker 的能力位分两条路：
 *   - worker 认删行（isClientStateDeleteReady）：读回来的每一行都发 `value: null`
 *     真删，已经是空壳的行也在内——它们正是过去写空留下的，现在能一起删干净；
 *   - 老 worker：只对还有内容的行写空串，留下几字节的空壳；已经是空壳的跳过，
 *     再写一遍不会更干净，只是白占一次请求体。
 * 条目多过上游单批上限时切批发。
 */
export const clearNamespaceValuesOrThrow = async (
  client: ReiClient,
  namespace: string,
): Promise<string[]> => {
  // 全局 namespace 不许走这条路：里面的 tool_config 只在配置变更时才重传，被清掉
  // 之后没有任何一条路会把它补回来，而 worker 到点读不到它就整条任务硬失败。
  // 这个函数目前只服务「删角色」（每角色一个 namespace），加道护栏免得将来被顺手复用。
  if (namespace === AMSG_GLOBAL_NAMESPACE) {
    throw new Error('全局云端状态不能按 namespace 清空（tool_config 清空后无法自动补传）。');
  }
  const response = await client.getClientState(namespace);
  if (!response?.success) {
    throw new Error(formatAmsgServerError(response, '读取云端状态失败。'));
  }
  const entries = (response.data?.entries ?? []) as Array<{ key?: string; value?: string }>;
  const deleteSupported = await isClientStateDeleteReady();
  const keys = entries
    .filter((e) => e?.key && (deleteSupported || e?.value))
    .map((e) => e.key as string);
  if (keys.length === 0) return [];

  const updatedAt = stampStateUpdatedAt();
  const value = deleteSupported ? null : '';
  for (const batch of chunkClientStateEntries(keys)) {
    await putClientStateOrThrow(
      client,
      batch.map((key) => ({ namespace, key, value, updatedAt })),
      '清空云端状态',
    );
  }
  return keys;
};

/**
 * 旁路存储的存量空壳清理：把这几个角色命名空间里历史积累的空壳行扫一遍删掉，
 * 每个角色只扫一次。
 *
 * 在 worker 认删行之前，取回旁路内容后是写空串；即时对话每轮的键都是新的
 * （`reasoning:<uuid>` 这类），于是每个角色的命名空间里躺着一堆只涨不跌的空壳，
 * 而 worker 每次生成都要把整个命名空间读一遍。现在取回即删、不再新增，这里负责清旧账：
 *   - 只在探到 'client-state-delete' 时做，老 worker 收到 null 是逐条被拒；
 *   - 每个角色读一次命名空间，挑出旁路键且值为空串的行（见 pickSidechannelShellKeys），
 *     按上游单批上限切开发 null。别的键一律不碰；
 *   - 扫完（不管有没有空壳）把角色 id 记进全局配置的已扫列表，之后的同步不再为它多读一次；
 *   - 哪一步失败只 warn、这个角色不记进列表，下一次同步再试。
 *
 * 挂在 syncCharFirePacks 的末尾：那条路每次聊完都会为每个角色跑到，正好顺路。放在
 * 正常同步之后，这里的成败不影响同步本身。
 */
const sweepSidechannelShells = async (client: ReiClient, charIds: string[]): Promise<void> => {
  let config: ActiveMsg2GlobalConfig;
  try {
    config = await ActiveMsgStore.getGlobalConfig();
  } catch {
    return;
  }
  if (config.clientStateDeleteSupported !== true) return;
  const swept = new Set(config.sidechannelShellsSweptCharIds ?? []);
  const pending = [...new Set(charIds)].filter((charId) => !swept.has(charId));
  if (pending.length === 0) return;

  const newlySwept: string[] = [];
  for (const charId of pending) {
    const namespace = amsgStateNamespace(charId);
    try {
      const response = await client.getClientState(namespace) as {
        success?: boolean;
        data?: { entries?: Array<{ key?: unknown; value?: unknown }> };
        error?: { message?: string };
      } | undefined;
      if (!response?.success) {
        throw new Error(formatAmsgServerError(response, '读取云端状态失败。'));
      }
      const shellKeys = pickSidechannelShellKeys(response.data?.entries);
      if (shellKeys.length > 0) {
        const updatedAt = stampStateUpdatedAt();
        for (const batch of chunkClientStateEntries(shellKeys)) {
          await putClientStateOrThrow(
            client,
            batch.map((key) => ({ namespace, key, value: null, updatedAt })),
            '清理旁路存储空壳',
          );
        }
      }
      newlySwept.push(charId);
    } catch (error) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 角色 ${charId} 的旁路存储空壳没清完（下次同步再试）`, error);
    }
  }
  if (newlySwept.length === 0) return;

  try {
    await ActiveMsgStore.saveGlobalConfig({ sidechannelShellsSweptCharIds: [...swept, ...newlySwept] });
  } catch (error) {
    // 列表没存下来只是下次会再扫一遍（再读一次、发现没空壳），已经删掉的行不会回来。
    console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 已扫过的角色列表没存下来（下次同步会再扫一遍）`, error);
  }
};

/**
 * 这个角色此刻欠着一条即时对话的回复吗（发送还在飞 / 已受理还没收到）。
 *
 * 欠着的那段时间里，云端的 fire_pack 是 POST /instant-chat 带上去的那一份，比常规的包
 * 多一段 chat —— worker 到点全靠它拿这一轮的对话。常规重建的包没有 chat 段，覆盖上去
 * worker 只会硬失败（「fire_pack 里没有 chat 段」），重试梯子上每一跳都是同一个错，
 * 用户最后拿到一句「即时对话未完成」，话还得自己重发一遍。
 *
 * 所以凡是会写 fire_pack 的路径，写之前都得先问一次这里：批量同步（amsgStateSync 的
 * 挂起段）和排程（scheduleCharacterTask）共用这一把尺，别各写各的。
 *
 * 「发送在飞」这一半不能省：待收记录要 202 回来才有，光认它的话，慢网上传的那几秒
 * 正好是敞着的。
 */
export const owesInstantChatReply = (charId: string): boolean =>
  !!getInstantChatPending(charId) || isInstantChatSendInFlight(charId);

/**
 * 角色侧云端状态的两条条目（fire_pack + tool_pack）。
 *
 * 「哪个 namespace 配哪个 key 配哪个 build 函数」只在这里写一遍：排程和批量同步两条路
 * 都得把同一批东西写上去，各写各的话漏一条就是 worker 到点读不到 → 整条任务硬失败。
 */
/**
 * 用户给这个角色定的「频率与额度」（见 amsgLimits）。
 *
 * 保存设置时单独立刻传一次（putCharLimits），每次传 fire_pack 也顺手带一份——两条路
 * 都走这里，worker 读到的永远是同一个构造出来的形状。
 */
const buildLimitsEntry = (char: CharacterProfile, updatedAt: number) => ({
  namespace: amsgStateNamespace(char.id),
  owner: { type: 'character', id: char.id, label: char.name },
  key: AMSG_LIMITS_KEY,
  value: JSON.stringify(buildAmsgLimitsRecord(char.activeMsg2Config, isAmsg2EnabledForChar(char))),
  updatedAt,
});

const buildCharStateEntries = async (
  char: CharacterProfile,
  firePack: AmsgFirePack | ReturnType<typeof compactFirePackTemplate<AmsgFirePack>>,
  updatedAt: number,
) => [
  ...(await stoppedReplyStateEntries(char.id)).map(entry => ({ ...entry, namespace: amsgStateNamespace(char.id), updatedAt })),
  buildLimitsEntry(char, updatedAt),
  {
    namespace: amsgStateNamespace(char.id),
    key: AMSG_FIRE_PACK_KEY,
    owner: { type: 'character', id: char.id, label: char.name },
    // 压在加密之前：上游 putClientState 先加密再发，密文压不动（见 amsgFirePack）。
    value: await packStateValue(JSON.stringify(firePack)),
    updatedAt,
  },
  // v2 服务端工具循环的角色侧数据（recall 月度总结 / XHS 开关 / 角色名）。
  {
    namespace: amsgStateNamespace(char.id),
    key: AMSG_TOOL_PACK_KEY,
    owner: { type: 'character', id: char.id, label: char.name },
    value: await packStateValue(JSON.stringify(buildToolPack(char))),
    updatedAt,
  },
];

/** 全局工具凭据条目（v2 服务端工具循环用的搜索 / Notion / 飞书 / 小红书 / 自配 MCP 配置）。 */
const buildToolConfigEntry = async (
  realtimeConfig: RealtimeConfig | undefined,
  updatedAt: number,
) => {
  const { collectSpaceToolSettings } = await import('./userSpaceCloudSettings');
  const settings = await collectSpaceToolSettings(realtimeConfig, collectMcpFireServers());
  return {
  namespace: AMSG_GLOBAL_NAMESPACE,
  key: AMSG_TOOL_CONFIG_KEY,
  // MCP 配置在这里现读现带：三条上传路径（排程 / fire_pack 冲刷 / 设置保存）
  // 全走这个咽喉，不会出现某条路漏带的版本分叉。
  value: JSON.stringify(buildToolConfig(settings.realtime, {
    servers: settings.servers,
    useNativeTools: getMcpUseNativeTools(),
  })),
  updatedAt,
  };
};

/**
 * 现有推送订阅还能不能继续用；不能用的当场退订，返回 null 让调用方重新订阅。
 *
 * 两种「留着必失联」的形态：
 *   1. 死端点——浏览器把订阅僵尸化成 `permanently-removed.invalid` 哨兵，推必失败；
 *   2. 绑的 VAPID 公钥跟目标 worker 的不一致——换过 VAPID 后旧订阅还签着老公钥，
 *      worker 发推会被推送服务 403 拒掉。
 * 退订后要等浏览器清内部 removed 标记（SUBSCRIBE_SETTLE_MS），否则紧接着的
 * subscribe() 又拿到死哨兵。
 *
 * export 供单测 mock pushManager 钉行为。
 */
export const dropStaleSubscription = async (
  sub: PushSubscription | null,
  targetVapidPublicKey: string,
): Promise<PushSubscription | null> => {
  if (!sub) return null;
  if (isDeadPushEndpoint(sub.endpoint)) {
    try { await sub.unsubscribe(); } catch { /* ignore */ }
    await delay(SUBSCRIBE_SETTLE_MS);
    return null;
  }
  try {
    const existingKey = bytesToB64u(sub.options.applicationServerKey);
    if (existingKey && existingKey !== targetVapidPublicKey) {
      await sub.unsubscribe();
      await delay(SUBSCRIBE_SETTLE_MS);
      return null;
    }
  } catch {
    // 公钥读不出来（个别浏览器不暴露 options）就按可复用处理——
    // 与 proactive 那处同款 fall-through。
  }
  return sub;
};

/**
 * 重置类操作的前置：Worker 地址填了、浏览器有推送能力、通知权限拿到了。
 *
 * 权限这一步会弹框（用户点的就是「重置订阅」，弹一次合理）；没给就直接抛，
 * 别硬着头皮往下走——没有权限 subscribe() 必然失败，报「订阅失败」会把用户
 * 引去查网络，实际上只要去站点设置里放开通知。
 */
const requirePushReady = async (): Promise<ActiveMsg2GlobalConfig> => {
  const capabilityGap = describePushCapabilityGap();
  if (capabilityGap) throw withFailKind(new Error(`${capabilityGap}。`), '不支持推送');

  const config = await ensureWorkerReady();

  let permission = Notification.permission;
  if (permission !== 'granted') permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw withFailKind(new Error('通知权限未授予，无法重建推送订阅。'), '权限被拒');
  }

  await KeepAlive.init();
  return config;
};

/** 退掉当前这条浏览器订阅，并等浏览器把内部的 removed 标记清完再返回。 */
const unsubscribeCurrentPush = async (): Promise<void> => {
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if (!existing) return;
    try { await existing.unsubscribe(); } catch { /* 退不掉也继续，下面重订会再试 */ }
    // 不等的话，紧接着的 subscribe() 大概率直接吐 permanently-removed.invalid 哨兵。
    await delay(SUBSCRIBE_SETTLE_MS);
  } catch (error) {
    console.warn('[ActiveMsg] 退订旧推送订阅时出错，继续重建', error);
  }
};

/**
 * 问 worker 要它自己签推送用的 VAPID 公钥。
 *
 * 各用户自部署 worker、各有各的 VAPID，运行时拉、不编译进前端。拿别人的公钥订阅，
 * worker 推的时候会 403。
 */
const fetchWorkerVapidKey = async (client: ReiClient): Promise<string> => {
  let vapidPublicKey: string;
  try {
    vapidPublicKey = await client.getVapidPublicKey();
  } catch (error) {
    throw normalizeActiveMsgApiError(error, '获取 Worker VAPID 公钥');
  }
  if (!vapidPublicKey) {
    throw withFailKind(new Error('Worker 未返回 VAPID 公钥，请确认已配置 VAPID 并部署了最新 Worker。'), 'worker没配VAPID');
  }
  return vapidPublicKey;
};

/**
 * 建一条新的浏览器推送订阅，拿不到活端点就抛。
 *
 * 走共用的 subscribeWithRetry 而不是 `ReiClient.subscribePush`：后者是裸的
 * `pushManager.subscribe()`，刚退订完的窗口期里浏览器会吐 permanently-removed.invalid
 * 哨兵，它照单收下——那个死端点一旦被登记进 worker，用户看到「订阅成功」，到点却一条
 * 都收不到，两边都没有任何报错。重试到底仍是僵尸的话挂 '端点僵尸' 代号，设置页据此
 * 把「重置订阅」升级成「深度重置」。
 */
/** 共用层的失败分类 → 上报用的失败代号。两边都是源码里写死的枚举。 */
const SUBSCRIBE_FAIL_KIND: Record<SubscribeFailureKind, AmsgFailKind> = {
  'channel-unreachable': '推送通道不通',
  'no-subscription': '没拿到订阅',
  unsupported: '不支持推送',
  permission: '权限被拒',
  state: '订阅失败',
  zombie: '端点僵尸',
  unknown: '订阅失败',
};

const subscribeOrThrow = async (
  registration: ServiceWorkerRegistration,
  vapidPublicKey: string,
): Promise<PushSubscription> => {
  const { sub, failure } = await subscribeWithRetry(registration, vapidPublicKey, ACTIVE_MSG_RUNTIME_HEADER);
  if (sub) return sub;
  // 提示原文（浏览器能力、重试了几次）留在 toast 和 console 里。挂上去的代号来自
  // 上面那张写死的表，不是从异常对象上读出来的任何东西。
  const message = failure?.text || '订阅创建失败';
  throw withFailKind(new Error(message), failure ? SUBSCRIBE_FAIL_KIND[failure.kind] : '订阅失败');
};

/** iOS 安装包的系统推送订阅（APNs），失败按同一张表挂代号。fresh 见 ensureIosNativeSubscription。 */
const ensureIosNativeOrThrow = async (fresh = false) => {
  try {
    return await ensureIosNativeSubscription({ fresh });
  } catch (error) {
    const kind = (error as { kind?: SubscribeFailureKind } | null)?.kind;
    throw withFailKind(error instanceof Error ? error : new Error(String(error)), kind ? SUBSCRIBE_FAIL_KIND[kind] : '订阅失败');
  }
};

/**
 * 登记推送订阅。Worker 拒收（400/500 信封）时 amsg-client 只把信封还回来、不抛，
 * 这里转成异常：登记没成功却当成功，重置按钮会先删旧订阅再静默失败，用户从此收不到推送。
 */
const putPushSubscriptionOrThrow = async (
  client: ReiClient,
  subscription: Parameters<ReiClient['putPushSubscription']>[0],
): Promise<void> => {
  const response = await client.putPushSubscription(subscription);
  if (!response?.success) throw new Error(formatAmsgServerError(response, 'Worker 未接受推送订阅。'));
};

/** 重置的公共尾段：拿 worker 的 VAPID → 重新订阅 → 覆盖登记回 worker。 */
const resubscribeAndRegister = async (client: ReiClient): Promise<void> => {
  const vapidPublicKey = await fetchWorkerVapidKey(client);
  const registration = await navigator.serviceWorker.ready;
  const sub = await subscribeOrThrow(registration, vapidPublicKey);

  try {
    await putPushSubscriptionOrThrow(client, sub);
  } catch (error) {
    throw normalizeActiveMsgApiError(error, '登记推送订阅');
  }
};

/**
 * 请求体超过这么多字节才压。跟 amsg-client 的 `compressRequest` 用同一个数
 * （16 KB）：小请求压缩省下的字节还不够抵一次 CompressionStream 的开销，而这条路上
 * 真正的大件（fire_pack、整轮聊天）动辄几百 KB 起步，一个数就分得开。
 */
const REQUEST_GZIP_THRESHOLD_BYTES = 16 * 1024;

let fflateGzipPromise: Promise<typeof import('fflate').gzipSync | null> | null = null;

/**
 * 原生 CompressionStream 缺失、报错或产出截断 gzip 时的前端纯 JS 兜底。
 * 按需加载 vendor-fflate 分包，健康浏览器零额外下载；同一时刻并发请求共用一次加载；
 * 断网导致分包暂时拉不下来时清掉失败缓存并返回 null，交给上层按明文发送。
 */
const compressWithLazyFflate = async (rawBytes: Uint8Array): Promise<Uint8Array | null> => {
  if (!fflateGzipPromise) {
    fflateGzipPromise = import('fflate')
      .then((mod) => mod.gzipSync)
      .catch((error) => {
        fflateGzipPromise = null;
        console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 按需加载 fflate 失败，本次回退明文`, error);
        return null;
      });
  }
  const gzipSync = await fflateGzipPromise;
  // fflate 默认把当前时刻写进 gzip 头：同样的内容每次压出来都不同，内容哈希就永远对不上。
  return gzipSync ? gzipSync(rawBytes, { mtime: 0 }) : null;
};

registerGzipFallbackCompressor(compressWithLazyFflate);

/**
 * 超阈值的请求体先 gzip 再上网线。
 *
 * 收益有限，得说清楚：这里的正文进 HTTP 之前已经是**密文**，
 * 而 fire_pack 真正的压缩早在交给上游加密之前就做过了（见 amsgFirePack 的
 * packStateValue，省 60%）。所以这一层压掉的只是密文那层 base64 的膨胀，约 25%。
 * 慢网和 iOS 上行那几秒里，这 25% 仍然是实打实少传的字节。
 *
 * 接收端：上游端点由 amsg-server 的 readRequestBody 解（2.6.0-next.21 起），包装层
 * 自己的 `/instant-chat` 由 readMaybeGzippedBody 解。两边都按 gzip 魔数判断，所以
 * 中途被边缘节点替我们解开、头还留着的那种情形也接得住。
 *
 * 与 packStateValue 共用 compressGzipBytes：原生流压缩经过头尾 CRC32 + 原始长度核对，
 * 原生缺失或产出不完整时自动切换纯 JS gzip，纯 JS 分包也不可用时退回明文——省流量不能变成发不出去的理由。
 *
 * export 只为单测。
 */
export const maybeGzipRequestBody = async (
  body: BodyInit | null | undefined,
): Promise<{ body: BodyInit | null | undefined; gzipped: boolean }> => {
  if (typeof body !== 'string') return { body, gzipped: false };
  // 快速排除：UTF-8 一个字符最多三字节（BMP 之外是四字节，但那是代理对、占两个
  // char），所以字符数乘三还不到阈值的，字节数必然也不到，连量都不用量。反过来
  // **不成立**——「字符数不到阈值」推不出「字节数不到阈值」，一段六千字的中文就是
  // 六千字符、一万八千字节。绝大多数请求都在这条线以下，一次 encode 都不用做。
  if (body.length * 3 < REQUEST_GZIP_THRESHOLD_BYTES) return { body, gzipped: false };
  try {
    const raw = new TextEncoder().encode(body);
    // 到这儿才量得准。压缩要用的也是这份字节，没有多算。
    if (raw.byteLength < REQUEST_GZIP_THRESHOLD_BYTES) return { body, gzipped: false };
    const gz = await compressGzipBytes(raw);
    if (!gz || gz.byteLength >= raw.byteLength) return { body, gzipped: false };
    // 纯 JS 压缩器常返回共享大缓冲上的子视图，切成精确长度的 ArrayBuffer 再交给 fetch。
    const exactBuffer = gz.byteOffset === 0 && gz.byteLength === gz.buffer.byteLength
      ? (gz.buffer as ArrayBuffer)
      : gz.slice().buffer;
    return { body: exactBuffer, gzipped: true };
  } catch (error) {
    console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 请求体压缩失败，这一次照常发明文`, error);
    return { body, gzipped: false };
  }
};

/**
 * 发往 Worker 的小请求（查询、取消）最多等这么久。调用方不必各自掐表：弱网下请求会一直挂到浏览器自己放弃，
 * 界面就停在那里。留得宽是因为隔久了的第一次请求会撞上 D1 冷启动。带请求体的不设，按内容大小各有各的规矩。
 */
const WORKER_READ_TIMEOUT_MS = 15_000;

/**
 * 带鉴权头请求 worker，同时把 HTTP 状态一起交出来。没有请求体、调用方也没给 signal 的，到 WORKER_READ_TIMEOUT_MS 按超时失败。
 * 状态只有「连接」那条路用得上（401/404/其它要引导用户去改的地方不同），
 * 其余调用方走下面那层薄壳，签名跟以前一样只拿 body。
 */
const fetchWithAuthRaw = async (
  path: string,
  config: ActiveMsg2GlobalConfig,
  init: RequestInit,
  phase = '接口',
): Promise<{ status: number; body: any }> => {
  const headers = new Headers(init.headers);
  if (config.serverToken) headers.set('X-Client-Token', config.serverToken);
  headers.set('X-User-Id', config.userId);

  const { body, gzipped } = await maybeGzipRequestBody(init.body);
  if (gzipped) headers.set('Content-Encoding', 'gzip');

  let status: number | undefined;
  try {
    const response = await fetch(`${resolveWorkerFetchBase(config.workerUrl, config.useRelay, config.relayToken)}/${path}`, {
      ...init,
      signal: init.signal ?? (body == null ? timeoutSignal(WORKER_READ_TIMEOUT_MS) : undefined),
      headers,
      body,
    });
    status = response.status;
    return { status, body: await safeResponseJson(response) };
  } catch (error) {
    const normalized = normalizeActiveMsgApiError(error, phase, config.workerUrl);
    // 响应体读不成 JSON 时（平台回的 HTML 错误页）状态码只剩这一处还知道，挂在错误上交给要分辨它的调用方。
    if (status !== undefined) (normalized as unknown as Record<string, unknown>)[HTTP_STATUS_PROP] = status;
    throw normalized;
  }
};

/**
 * 冷启动、打开设置页时，好几处会在同一小会儿里各问一遍同一个只读端点。这段时间内发出的
 * 请求合用一份，不管它已经回来还是还在路上。
 */
const SHARED_READ_WINDOW_MS = 5_000;
type WorkerReadResult = { status: number; body: any };
const sharedWorkerReads = new Map<string, { key: string; startedAt: number; result: Promise<WorkerReadResult> }>();

/**
 * 发一次只读 GET。share 由调用方逐处打开；不传就照常单独发，并作废合用的那一份，免得之后
 * 有人拿到比这次更旧的答案。连接流程、更新后核对版本、用户点刷新、发消息路上的重探都不传。
 *
 * 合用的请求不带任何一方的 signal：谁等不及了只是自己先走，不会掐断别人在等的那一份。
 * 没问到答案的（抛错、不是 200、自称没成功）不留着。
 */
const readWorkerEndpoint = (
  path: string,
  config: ActiveMsg2GlobalConfig,
  phase: string,
  { share, signal }: { share?: boolean; signal?: AbortSignal } = {},
): Promise<WorkerReadResult> => {
  if (!share) {
    sharedWorkerReads.delete(path);
    return fetchWithAuthRaw(path, config, { method: 'GET', signal }, phase);
  }
  const key = workerConnectionKey(config);
  let entry = sharedWorkerReads.get(path);
  if (entry?.key !== key || Date.now() - entry.startedAt >= SHARED_READ_WINDOW_MS) {
    const fresh = { key, startedAt: Date.now(), result: fetchWithAuthRaw(path, config, { method: 'GET' }, phase) };
    const drop = () => { if (sharedWorkerReads.get(path) === fresh) sharedWorkerReads.delete(path); };
    fresh.result.then(({ status, body }) => { if (status !== 200 || body?.success !== true) drop(); }, drop);
    sharedWorkerReads.set(path, fresh);
    entry = fresh;
  }
  return signal ? untilAborted(entry.result, signal) : entry.result;
};

/**
 * 把 `GET /config-check` 这次报的 bundle 版本记进全局配置（`workerBundleVersion`）。
 * 只在问到答案（200 + success）时调；老 bundle 不报这个字段就记 null（问到了，确实旧）。
 * 即时对话里需要新协议的回合（SAR 信封）靠这份存量判断能不能上云，所以两处探
 * /config-check 的地方都顺手记一笔。存不下只是这一次的结论留不到下次，不影响探测本身。
 */
const rememberWorkerBundleVersion = async (body: any, checkedWorkerUrl?: string): Promise<void> => {
  // 救援模式留痕也搭这一趟记下来（按问的那台 Worker 记，不管配置是否已换），见 utils/amsgRescueAlert.ts。
  recordRescueFromConfigCheck(body, checkedWorkerUrl);
  const deployed = typeof body?.data?.workerVersion === 'string' ? body.data.workerVersion : null;
  try {
    const current = await ActiveMsgStore.getGlobalConfig();
    if (checkedWorkerUrl && current.workerUrl !== checkedWorkerUrl) return;
    await ActiveMsgStore.saveGlobalConfig({ workerBundleVersion: deployed, anthropicMessagesSupported: body?.data?.anthropicMessages === true, anthropicMessagesWorkerUrl: checkedWorkerUrl || current.workerUrl });
  } catch (error) {
    console.warn('[AmsgInstantChat] Worker 的 bundle 版本没存下来（下次探测再补）', error);
  }
};

const fetchWithAuth = async (path: string, config: ActiveMsg2GlobalConfig, init: RequestInit, phase = '接口') =>
  (await fetchWithAuthRaw(path, config, init, phase)).body;

/** 加密一份请求体。不传 gzip 时由 SDK 按 Worker 的特性位和体积决定压不压；false 一定不压。 */
const encryptPayload = (client: ReiClient, payload: Record<string, unknown>, options?: { gzip?: boolean }) =>
  client.encryptPayload(stampCloudWrite(client, payload), options);

/** 自己发的加密 GET 带的头。gzip 声明这边收得了压缩过的响应，老 Worker 不看这个值。 */
const encryptedReadHeaders = () => ({
  'X-Response-Encrypted': typeof DecompressionStream === 'undefined' ? 'true' : 'true, gzip',
  'X-Encryption-Version': '1',
});

/**
 * 存量特性位被证明不准（Worker 退回了旧版）：连接和全局配置里的一起清掉，之后照不压缩、不带哈希的
 * 写法发，下次握手重新问。记着的 bundle 版本同样不准，后台重新问一次。
 */
const forgetWorkerFeatures = async (client: ReiClient): Promise<void> => {
  client.setServerFeatures([]);
  await ActiveMsgStore.saveGlobalConfig({ workerFeatures: undefined }).catch(() => {});
  void ActiveMsgClient.probeWorkerVersion().catch(() => {});
};

/** 读一份结果附件最多等这么久。正文可能有几十 KB，比查询类放宽；仍要早于结果分发队列放行的 60 秒（amsgResults.ts），挂住时不挡着别的结果。 */
const ATTACHMENT_READ_TIMEOUT_MS = 30_000;

/** 「读不懂请求体」的错误码。都在动手之前返回（信封没解开之前没有东西可以落库），换个写法重发不会重复执行。 */
const UNREADABLE_BODY_CODES: ReadonlySet<unknown> = new Set([
  'INVALID_PAYLOAD_FORMAT', 'DECRYPTION_FAILED', // 上游各端点
  'INVALID_INSTANT_INPUT', // /instant-chat 的包装层
]);
const isUnreadableBody = ({ status, body }: WorkerReadResult): boolean =>
  status === 400 && UNREADABLE_BODY_CODES.has(body?.error?.code);

/**
 * 发一个自己拼信封的请求。存量特性位比实际新时（Worker 退回了旧版），新写法会被说读不懂：
 * 换旧写法重发一次，这次读懂了就说明特性位不准，作废它。send 收到 false 表示信封不要压；
 * 内容里还用了别的新写法的（即时对话的去重），传 newFormat，并在收到 false 时一起换回旧写法。
 */
const sendEnvelope = async (
  client: ReiClient,
  send: (gzip?: false) => Promise<WorkerReadResult>,
  newFormat = false,
): Promise<WorkerReadResult> => {
  // 发之前先记下：握手时的探测可能在这趟请求的路上把特性位改掉。
  const mayFallBack = newFormat || client.getKnownServerFeatures()?.includes('envelope-gzip');
  const result = await send();
  if (!mayFallBack || !isUnreadableBody(result)) return result;
  const plain = await send(false);
  if (!isUnreadableBody(plain)) await forgetWorkerFeatures(client);
  return plain;
};

/**
 * 即时对话能力探测这一次到底问到了什么。
 *
 * 「探不到」必须和「问到了、答案是不行」分开。混成同一个 false 的话，一次网络抖动
 * （切代理节点、CF 边缘抖一下、D1 冷启动慢）就会把即时对话长期钉死在本地生成——存量
 * 是粘的，只有下次探测成功才翻得回来，而重探只挂在握手和打开设置页两处，用户不进设置页
 * 就一直卡着。线上真踩过：Worker 那头全绿，用户却连着几小时每一轮都在本地直连生成，
 * 而他的本地直连根本不通，只看得到一条读不懂的网络报错，开关还写着「已开启」。
 */
export type InstantChatProbeOutcome =
  /** 200 + instantTick:true + instantBackground:true —— 跑得动 */
  | 'supported'
  /** 200 但缺其中一样 —— 明确跑不动（老 bundle，或代码新了绑定没接上） */
  | 'unsupported'
  /** 压根没问到（网络异常、超时、401、5xx、网关页）—— 这不是答案，不能拿来判死刑 */
  | 'unknown';

export interface InstantChatProbeResult {
  outcome: InstantChatProbeOutcome;
  /** 探完之后真正生效的存量。unknown 时 = 探测前那份（原样不动，可能是 undefined）。 */
  supported: boolean | undefined;
}

/**
 * 单条任务此刻的状态（`getRemoteTaskStatus` 的答案）。
 *   pending   —— 行在，还没跑、正在跑、或在等重试（retryCount>0），上游都记成 pending，分不出来。
 *                 touchedAfterMs：建好之后多久云端最后动过它，被领走去跑也算。两头都是服务器的钟，不受本机的钟影响
 *   completed —— 行在但已经出清（对一次性任务就等于失败：发成功的行会被删掉）
 *   gone      —— 行没了（发成功后被删 / 被取消 / 被顶替）
 */
export type RemoteTaskStatus =
  | { state: 'pending'; retryCount?: number; nextSendAt?: string; touchedAfterMs?: number }
  /**
   * lastError：amsg-server 2.6.0-next.15 起 409 的 error.details 带的行级失败摘要
   * （查询本来就按 uuid 点名，必然是这一行的）。旧 worker 不带 → null，调用方退回
   * chat_fail 留痕那条路。
   */
  | { state: 'completed'; lastError?: RemoteTaskLastError | null }
  | { state: 'gone' };

/**
 * 服务端消息账本里的一条。
 *
 * 云端每条推送发出去之前先记一行，客户端收下之后销账（ack）。`push` 就是推送信封
 * 本身，跟 Service Worker 收到的那一份逐字一致——补收时原样走收件箱那条老路即可。
 */
export interface AmsgOutboxEntry {
  /** 行号，同时也是翻页游标。 */
  id: number;
  messageId: string;
  taskUuid: string | null;
  sessionId: string | null;
  messageIndex: number | null;
  totalMessages: number | null;
  /** 落账时刻（epoch ms）。补收按它掐时效，太老的不再往聊天流里放。 */
  createdAt: number;
  deliveredAt: number | null;
  push: Record<string, any>;
}

/** 单页条数。服务端上限 100，取满减少往返。 */
const OUTBOX_PAGE_SIZE = 100;

/**
 * 最多翻几页。护栏而非配额：正常情况一两页就到底了，堆到 2000 条说明账本没人销过，
 * 这时也不该无限翻下去把启动卡死——剩下的下次再拉。
 */
const OUTBOX_MAX_PAGES = 20;

/** 单次 ack 的条数上限（服务端 200，超了自己分批）。 */
const OUTBOX_ACK_BATCH_SIZE = 200;

/** 远端任务能不能按角色核对。老 worker 不投影 charId，全部任务都没有归属，这时抛错让调用方停手。 */
export const assertTasksCarryCharId = (tasks: any[]): void => {
  // 解不开的任务（带 error，3.2.0-next.2 起）本来就没有 charId，别拿它当「worker 太旧」的证据：
  // 换了 Master Key 时任务全是这种，按旧判断会叫用户去重新部署，越部署越乱。
  const readable = tasks.filter((t) => !t?.error);
  if (readable.length > 0 && readable.every((t) => t?.charId == null)) {
    throw new Error('Worker 版本过旧：任务列表缺少角色标识，无法按角色核对，请在「设置 → 主动消息 2.0」点击「更新 Worker」。');
  }
};

export const ActiveMsgClient = {
  /** 独立测试配置只存在加密任务里；不重建订阅、不覆盖任何角色凭据。 */
  async scheduleReproduction(runId: string, api: { baseUrl: string; apiKey: string; model: string; temperature?: number }, delaySeconds: number): Promise<{ uuid: string; dueAt: number }> {
    // 测试任务把地址和密钥写在任务体里，先征得同意；放在算发送时间之前，等待答复不会让时间过期。
    await requireProviderConsent([normalizeChatApiUrl(api.baseUrl.trim())]);
    const config = await ensureWorkerReady();
    const probe = await fetchWithAuth('config-check', config, { method: 'GET', signal: AbortSignal.timeout(8000) }, '复现能力检查');
    if (probe?.data?.diagnosticReproduction !== 1) throw new Error('请先在设置中更新主动消息 Worker，再开始复现。');
    const client = await initializeClient(config);
    const dueAt = Date.now() + Math.max(60, Math.min(300, delaySeconds)) * 1000;
    const payload = buildReproductionTask(runId, { ...api, baseUrl: normalizeChatApiUrl(api.baseUrl.trim()) }, dueAt);
    let response;
    try {
      response = (await sendEnvelope(client, async (gzip) => fetchWithAuthRaw('schedule-message', config, {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', 'X-Payload-Encrypted': 'true', 'X-Encryption-Version': '1' },
        body: JSON.stringify(await encryptPayload(client, payload, { gzip })),
      }, '创建复现任务'))).body;
    } catch (error) {
      // 保留同一 UUID 供用户查询／取消，绝不自动另建一次付费调用。
      if (error && typeof error === 'object') Object.assign(error, { diagnosticMayBeCreated: true, dueAt });
      throw error;
    }
    if (!response?.success) throw new Error(formatAmsgServerError(response, '复现任务创建失败'));
    return { uuid: response.data?.uuid || runId, dueAt };
  },

  async readReproductionEvents(runId: string): Promise<DiagnosticEvent[]> {
    const client = await initializeClient(await ensureWorkerReady());
    const response = await client.getClientState(DIAGNOSTIC_NAMESPACE);
    if (!response?.success) throw new Error(formatAmsgServerError(response, '云端诊断记录未取得'));
    const events: DiagnosticEvent[] = [];
    for (const row of response.data?.entries ?? []) {
      if (!row.key?.startsWith(`${runId}:`)) continue;
      try {
        const event = JSON.parse(row.value);
        if (diagnosticRunId({ amsgDiagnosticRunId: event.runId }) === runId) events.push(event);
      } catch { /* 单条损坏不丢整份报告 */ }
    }
    return events;
  },
  async registerNativePushToken(token: string): Promise<void> {
    if (!nativePushBuildEnabled()) throw new Error('当前构建未开启 Capacitor 原生推送');
    const value = token.trim();
    if (!value) throw new Error('FCM registration token 为空');
    const config = await ensureWorkerReady();
    if (config.pushMode === 'third-party') return;
    const client = await initializeClient(config);
    await putPushSubscriptionOrThrow(client, { endpoint: `fcm:${value}` });
  },

  async getGlobalConfig() {
    return ensureGlobalReady();
  },

  // 生成 worker env 用的 AMSG_MASTER_KEY（32 字节 → 64 位 hex）。
  // 只在设置页展示给用户粘进 CF env，前端自己不存也用不到它。
  generateMasterKey(): string {
    const buf = new Uint8Array(32);
    crypto.getRandomValues(buf);
    return Array.from(buf, (byte) => byte.toString(16).padStart(2, '0')).join('');
  },

  // 复制站点随 build 发布的 public/amsg-worker.bundle.js（Dashboard 粘贴部署用）。
  copyWorkerBundleToClipboard(): Promise<void> {
    return copyWorkerBundleToClipboard('amsg-worker.bundle.js');
  },

  async getPushStatus(): Promise<ActiveMsg2PushStatus> {
    const config = await ensureGlobalReady();
    const workerConfigured = Boolean(config.workerUrl.trim());
    if (config.pushMode === 'third-party') {
      const validation = validateThirdPartyPushConfig(config.thirdPartyPush);
      const providerMeta = getThirdPartyPushProviderMeta(config.thirdPartyPush?.provider);
      const localEndpoint = validation.ok && validation.normalized
        ? buildThirdPartyPushEndpoint({
          provider: validation.normalized.provider,
          token: validation.normalized.token,
          serverUrl: validation.normalized.serverOrigin,
        })
        : null;
      return {
        supported: true,
        permission: validation.ok ? 'granted' : 'default',
        hasSubscription: validation.ok,
        vapidConfigured: workerConfigured,
        transport: 'third-party',
        thirdPartyProvider: providerMeta.id,
        localEndpoint,
        detail: !validation.ok
          ? validation.error
          : !workerConfigured
            ? '请先填写 Worker 地址。'
            : `第三方推送：${providerMeta.shortLabel}`,
      };
    }
    if (isIosNativePushPlatform()) {
      try {
        const { permission, localEndpoint } = await getIosNativePushStatus();
        return {
          supported: true,
          permission,
          hasSubscription: Boolean(localEndpoint),
          vapidConfigured: workerConfigured,
          transport: 'apns',
          localEndpoint,
          detail: permission === 'denied'
            ? '系统未允许此 App 发送通知，请在 iPhone 的「设置 → 通知」中开启。'
            : !workerConfigured ? '请先填写 Worker 地址。' : undefined,
        };
      } catch (error) {
        return {
          supported: false,
          permission: 'unsupported',
          hasSubscription: false,
          vapidConfigured: workerConfigured,
          transport: 'apns',
          detail: `暂时无法读取系统推送状态：${(error as Error)?.message || error}`,
        };
      }
    }
    if (isUnifiedPushPlatform()) {
      try {
        const { getUnifiedPushStatus } = await import('./unifiedPushPlugin');
        const status = await getUnifiedPushStatus();
        const needsDistributor = !status.distributor && status.distributors.length === 0;
        return {
          supported: !needsDistributor,
          permission: status.permission === 'prompt' ? 'default' : status.permission,
          hasSubscription: Boolean(status.subscription),
          vapidConfigured: workerConfigured,
          transport: 'unified-push',
          distributor: status.distributor,
          needsDistributor,
          localEndpoint: status.subscription?.endpoint || null,
          detail: needsDistributor
            ? '尚未检测到 UnifiedPush 服务。请先安装并打开 ntfy 的无 Firebase 版本。'
            : status.lastError
              ? `UnifiedPush：${status.lastError}`
              : !workerConfigured
                ? '请先填写 Worker 地址。'
                : status.distributor
                  ? `UnifiedPush 服务：${status.distributor}`
                  : undefined,
        };
      } catch (error) {
        return {
          supported: false,
          permission: 'unsupported',
          hasSubscription: false,
          vapidConfigured: workerConfigured,
          transport: 'unified-push',
          detail: `UnifiedPush 原生桥不可用：${(error as Error)?.message || error}`,
        };
      }
    }
    // 能力检测与 proactive push 共用 describePushCapabilityGap：
    // 它会说清缺的是三件套里的哪一件，「不支持」这三个字用户拿着没法action。
    const capabilityGap = describePushCapabilityGap();
    if (capabilityGap) {
      return {
        supported: false,
        permission: 'unsupported',
        hasSubscription: false,
        vapidConfigured: workerConfigured,
        detail: `${capabilityGap}。`,
      };
    }

    await KeepAlive.init();
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();

    return {
      supported: true,
      permission: Notification.permission,
      hasSubscription: Boolean(subscription),
      vapidConfigured: workerConfigured,
      detail: !workerConfigured ? '请先填写 Worker 地址。' : undefined,
      transport: 'web-push',
      localEndpoint: subscription?.endpoint || null,
    };
  },

  async ensurePushSubscription() {
    const globalConfig = await ensureGlobalReady();
    if (globalConfig.pushMode === 'third-party') {
      const validation = validateThirdPartyPushConfig(globalConfig.thirdPartyPush);
      if (!validation.ok || !validation.normalized) {
        throw withFailKind(new Error(validation.error || '请先配置第三方推送 App 的 Token。'), '配置缺失');
      }
      const endpoint = buildThirdPartyPushEndpoint({
        provider: validation.normalized.provider,
        token: validation.normalized.token,
        serverUrl: validation.normalized.serverOrigin,
      });
      const clickUrl = typeof window !== 'undefined' && window.location
        ? buildThirdPartyClickUrl(`${window.location.origin}${window.location.pathname}`)
        : undefined;
      return {
        endpoint,
        ...(clickUrl ? { clickUrl } : {}),
      };
    }

    if (isIosNativePushPlatform()) return ensureIosNativeOrThrow();

    if (isUnifiedPushPlatform()) {
      const config = await ensureWorkerReady();
      const client = createClient(config);
      const vapidPublicKey = await fetchWorkerVapidKey(client);
      const { ensureUnifiedPushSubscription } = await import('./unifiedPushPlugin');
      return ensureUnifiedPushSubscription(vapidPublicKey);
    }

    // 只需要「支不支持」这一个判断，不走 getPushStatus——那会把 KeepAlive.init /
    // serviceWorker.ready / getSubscription 整套先跑一遍，下面又原样跑一次。
    const capabilityGap = describePushCapabilityGap();
    if (capabilityGap) throw withFailKind(new Error(`${capabilityGap}。`), '不支持推送');

    const config = await ensureWorkerReady();

    let permission = Notification.permission;
    if (permission !== 'granted') {
      permission = await Notification.requestPermission();
    }
    if (permission !== 'granted') {
      throw withFailKind(new Error('通知权限未授予，无法创建主动消息 2.0 的推送订阅。'), '权限被拒');
    }

    await KeepAlive.init();
    const registration = await navigator.serviceWorker.ready;

    // **有旧订阅也要拉公钥**：换过 VAPID 后旧订阅绑的还是老公钥，无条件复用等于把一个
    // 必 403 的订阅继续写进新任务——自检就是拿目标公钥跟旧订阅比对（还有浏览器僵尸化
    // 的死端点），不合格先退订再重订（见 dropStaleSubscription）。
    const client = createClient(config);
    const vapidPublicKey = await fetchWorkerVapidKey(client);

    const existing = await registration.pushManager.getSubscription();
    const reusable = await dropStaleSubscription(existing, vapidPublicKey);
    if (reusable) return reusable.toJSON();

    return (await subscribeOrThrow(registration, vapidPublicKey)).toJSON();
  },

  /**
   * 把当前这个浏览器的推送订阅登记到 worker——一个用户一份，覆盖写。
   *
   * worker 到点投递时读的就是这一份，包括角色在 fire 里给自己排的、客户端根本
   * 不知道存在的那些任务。所以订阅换了端点只要覆盖这一份，已排的任务一条都不用
   * 碰；反过来说**排程前必须先登记过**，否则 worker 没地方推、直接拒绝建任务。
   *
   * 幂等：重复调用只是把同一份再写一遍，启动自检可以无脑调。
   *
   * 「一个用户一份」是有意为之，不是待修的限制：worker 上按 user_id 存单行，后登记的
   * 设备直接顶掉前一台，主动消息只会推到最后登记的那一台。所以不支持多设备同时收——
   * 一般也不会有人同时开着两台设备玩，真开了的话，「另一台不响了」就是正常现象。
   */
  async registerPushSubscription(): Promise<void> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    const subscription = await this.ensurePushSubscription();
    try {
      await putPushSubscriptionOrThrow(client, subscription);
    } catch (error) {
      throw normalizeActiveMsgApiError(error, '登记推送订阅');
    }
  },

  /** 排任务之前登记推送目标：有原生 token 的包用 token，其余走网页订阅。 */
  async registerPushTarget(): Promise<void> {
    const config = await ensureWorkerReady();
    const nativeToken = config.pushMode === 'third-party' ? '' : readNativePushToken();
    if (nativeToken) await this.registerNativePushToken(nativeToken);
    else await this.registerPushSubscription();
  },

  async sendTestPush(): Promise<{ sent: boolean }> {
    const config = await ensureWorkerReady();
    // amsg-shared Web Push waits up to 30s. Leave room for that upstream result,
    // encryption and transport; a 15s client abort hides the actual push error.
    const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(45_000) : undefined;
    const { status, body } = await fetchWithAuthRaw(
      'test-push',
      config,
      { method: 'POST', signal },
      '发送测试通知',
    );
    if (status === 404 && body?.error?.code !== 'SUBSCRIPTION_NOT_FOUND') {
      throw new Error('当前 Worker 版本尚不支持一键测试推送，请先在上方点击「更新 Worker」或复制最新 Worker 代码部署。');
    }
    if (!body?.success) {
      throw new Error(formatAmsgServerError(body, `测试通知发送失败 (HTTP ${status})`));
    }
    return { sent: true };
  },

  /**
   * worker 上登记的那份订阅现状（不含密钥，只有 endpoint 和登记时间）。
   *
   * 问不到一律返回 null、不抛：设置页的状态面板会反复调它，断网或者对面是台没有
   * 这个端点的旧 worker 时，面板显示「问不到」就够了，不该整块红着报错。
   */
  async getRemotePushSubscription(): Promise<AmsgRemotePushSubscription | null> {
    try {
      const config = await ensureWorkerReady();
      const client = await initializeClient(config);
      const response = await client.getPushSubscription();
      if (!response?.success) return null;
      const data = response.data;
      // 形状对不上就当问不到。旧 worker 什么都可能回，照着猜会把「没登记」显示成
      // 「已登记」——那正好是这一行要拆穿的故障，判反了还不如不显示。
      if (typeof data?.exists !== 'boolean') return null;
      return {
        exists: data.exists,
        endpoint: typeof data.endpoint === 'string' ? data.endpoint : null,
        updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : null,
      };
    } catch {
      return null;
    }
  },

  /**
   * 只删掉 worker 上登记的那行订阅，浏览器这边的订阅原样不动。
   *
   * 跟 resetPushSubscription 的分工：那个是「收不到推送了」的修复动作，删完要重建
   * 浏览器订阅再登记回去；这里是清空云端数据时的收尾，本机压根没开推送的话不该顺手
   * 去申请通知权限，把云端那行删干净、留白就是对的。
   */
  async deleteRemotePushSubscription(): Promise<void> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    try {
      await client.deletePushSubscription();
    } catch (error) {
      throw normalizeActiveMsgApiError(error, '删除推送订阅登记');
    }
  },

  /**
   * 重置订阅：清掉现在这条，重新建一条，再覆盖登记回 worker。
   *
   * 三步缺一不可。只在浏览器重订不登记的话，worker 的 push_subscriptions 里还是
   * 旧端点，到点推给一个已经不存在的地址——界面全绿、一条消息都收不到，正是这个
   * 按钮要治的病，不能自己再犯一遍。
   */
  async resetPushSubscription(): Promise<void> {
    const globalConfig = await ensureGlobalReady();
    const iosNative = globalConfig.pushMode !== 'third-party' && isIosNativePushPlatform();
    if (globalConfig.pushMode === 'third-party' || isUnifiedPushPlatform() || iosNative) {
      const config = await ensureWorkerReady();
      const client = await initializeClient(config);
      try {
        await client.deletePushSubscription();
      } catch (error) {
        console.warn('[ActiveMsg] 重置推送订阅：删除 Worker 旧订阅失败，继续覆盖', error);
      }
      // iOS 重新向 APNs 要一次令牌：存下的那个可能已经作废（比如整机恢复到了新手机）。
      const subscription = iosNative ? await ensureIosNativeOrThrow(true) : await this.ensurePushSubscription();
      await putPushSubscriptionOrThrow(client, subscription);
      return;
    }

    const config = await requirePushReady();
    const client = await initializeClient(config);

    // 先让 worker 忘掉旧的那行。失败不拦：下面重新登记本来就是覆盖写，删不掉也不
    // 影响结果，只是万一后面挂了，D1 里会多留一条已经没用的旧记录。
    try {
      await client.deletePushSubscription();
    } catch (error) {
      console.warn('[ActiveMsg] 重置订阅：删除 worker 上的旧订阅失败，继续重建', error);
    }

    await unsubscribeCurrentPush();
    await resubscribeAndRegister(client);
  },

  /**
   * 深度重置：在普通重置的基础上，把 Service Worker 整个注销再装一遍。
   *
   * 什么时候需要：Chromium 会把订阅锁死在内部的 MarkedForRemoval 状态，这时候
   * `pushManager.unsubscribe()` 清不掉标记，重订多少次都只会拿到
   * `permanently-removed.invalid`。唯一能从代码里走出来的路是换一个 SW 注册 id，
   * 绑在旧 id 上的坏记录自然失效。
   *
   * 副作用：SW 会短暂下线（1 秒上下），这期间来的推送是真丢。但会点这个按钮的前提
   * 就是「已经收不到了」，不存在把原本收得到的弄丢。主动消息 2.0 的排程存在 worker
   * 的 D1 里、跟 SW 无关，不用重新推排程回去。
   */
  async deepResetPushSubscription(): Promise<void> {
    const globalConfig = await ensureGlobalReady();
    if (globalConfig.pushMode === 'third-party' || isUnifiedPushPlatform() || isIosNativePushPlatform()) {
      await this.resetPushSubscription();
      return;
    }

    const config = await requirePushReady();
    const client = await initializeClient(config);

    try {
      await client.deletePushSubscription();
    } catch (error) {
      console.warn('[ActiveMsg] 深度重置：删除 worker 上的旧订阅失败，继续重建', error);
    }

    await unsubscribeCurrentPush();

    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister().catch(() => false)));
    } catch (error) {
      console.warn('[ActiveMsg] 深度重置：注销 Service Worker 失败，继续走重装', error);
    }

    try {
      await KeepAlive.reregister();
      await navigator.serviceWorker.ready;
    } catch (error) {
      throw withFailKind(
        new Error(`Service Worker 重新注册失败：${(error as Error)?.message || error}`),
        '订阅失败',
      );
    }

    await resubscribeAndRegister(client);
  },

  /**
   * 「连接并验证」的收尾：把浏览器当前的推送订阅补登记到这台 worker 上。
   *
   * 订阅存在 worker 自己的 D1 里（push_subscriptions，一个用户一行）。换一台 worker
   * 就是换一个空库，而浏览器这侧的订阅一个字都没变——SW 的 pushsubscriptionchange
   * 不会响，refreshPushSubscriptionIfMarked 也就没有标记可消费。于是面板全绿、连接
   * 验证通过，worker 到点却读不到订阅，直接抛 PUSH_SUBSCRIPTION_MISSING：消息一条
   * 都发不出来，用户这侧看不到任何异常。所以连接这一步顺手覆盖写一次。
   *
   * 只在**权限已授予且浏览器已有订阅**时补。没订阅说明用户还没走「开启通知与推送
   * 订阅」那步，那是引导流程该做的事——连接不替用户开推送，也不在这儿弹权限框。
   *
   * 返回值只为单测断言：'registered' 补了 / 'skipped' 条件不满足 / 'failed' 补失败了。
   */
  async reconcilePushSubscription(): Promise<'registered' | 'skipped' | 'failed'> {
    const globalConfig = await ensureGlobalReady();
    if (!isAmsg2WorkerActive(globalConfig)) return 'skipped';
    if (globalConfig.pushMode === 'third-party') {
      if (!validateThirdPartyPushConfig(globalConfig.thirdPartyPush).ok) return 'skipped';
      try {
        await this.registerPushSubscription();
        return 'registered';
      } catch (error) {
        console.warn('[ActiveMsg] 连接后补登记第三方推送订阅失败', error);
        return 'failed';
      }
    }

    if (isIosNativePushPlatform()) {
      try {
        // 跟网页版一样：只补登记已经开过的，不替用户开推送、也不弹权限框。
        const { permission, localEndpoint } = await getIosNativePushStatus();
        if (permission !== 'granted' || !localEndpoint) return 'skipped';
        await this.registerPushSubscription();
        return 'registered';
      } catch (error) {
        console.warn('[ActiveMsg] 连接后补登记 iOS 系统推送订阅失败', error);
        return 'failed';
      }
    }

    if (isUnifiedPushPlatform()) {
      try {
        const { readUnifiedPushSubscription } = await import('./unifiedPushPlugin');
        const subscription = await readUnifiedPushSubscription();
        if (!subscription?.endpoint || !subscription.keys?.p256dh || !subscription.keys?.auth) return 'skipped';
        const config = await ensureWorkerReady();
        const client = await initializeClient(config);
        await putPushSubscriptionOrThrow(client, { endpoint: subscription.endpoint, keys: subscription.keys });
        return 'registered';
      } catch (error) {
        console.warn('[ActiveMsg] 连接后补登记 UnifiedPush 订阅失败', error);
        return 'failed';
      }
    }

    try {
      if (describePushCapabilityGap()) return 'skipped';
      if (Notification.permission !== 'granted') return 'skipped';
      await KeepAlive.init();
      const registration = await navigator.serviceWorker.ready;
      if (!await registration.pushManager.getSubscription()) return 'skipped';
    } catch {
      // 探测本身炸了（SW 没就绪 / 环境不支持）就算了，别为一句自检拦住连接。
      return 'skipped';
    }

    try {
      await this.registerPushSubscription();
      return 'registered';
    } catch (error) {
      // init-tenant 过了、鉴权也通了，连接本身是成功的，这里不能往外抛：否则用户
      // 会被指去改一堆根本没错的配置。补不上就等排程那步（scheduleTask 也会登记）。
      console.warn('[ActiveMsg] 连接后补登记推送订阅失败', error);
      return 'failed';
    }
  },

  // 单用户「连接」：先 POST /init-tenant 让 worker 在自己的 D1 里幂等建表
  // （Dashboard 粘贴部署的用户不用碰 SQL），再拿一次 user key 验证地址与鉴权都通，
  // 最后把推送订阅补登记上去（换 worker 后云端那份是空的，见 reconcilePushSubscription）。
  /**
   * signal：用户在界面上点「取消」时掐断。不传也有每一跳的超时（CONNECT_STEP_TIMEOUT_MS），
   * 网络差时不会无限转圈。落盘 initializedAt 之前随时可取消、什么都不留；落盘之后的
   * 补登记只等一小会儿，慢就留在后台跑完，连接照样算成功。
   */
  async connect(options?: { signal?: AbortSignal }) {
    const signal = options?.signal;
    const config = await ensureWorkerReady({ allowWhenDisabled: true });
    const wasDisabled = !isAmsg2GloballyEnabled(config);
    const hadMasterPausedCron = readMasterPausedCron();

    // 先问 worker 配齐了没：缺 D1 绑定或 master key 的话，下面的 init-tenant 必然失败，
    // 而那一步只能按 HTTP 状态猜个大概（三种原因共用「建表失败」）。自检能直接说出
    // 缺的是哪一样、去哪儿补，用户不用再去翻 Cloudflare 的日志。
    const report = await inspectWorkerConfig(config, stepSignal(signal, CONNECT_STEP_TIMEOUT_MS.configCheck));
    // 自检拿不到结论会吞掉错误返回 null，用户取消也在里面，这里补一道。
    signal?.throwIfAborted();
    if (report && !report.ok) {
      throw withFailKind(new Error(report.message), '配置缺失');
    }

    const { status, body: initResponse } = await fetchWithAuthRaw('init-tenant', config, { method: 'POST', signal: stepSignal(signal, CONNECT_STEP_TIMEOUT_MS.initTenant) }, '初始化数据库');
    if (!initResponse?.success) {
      throw withFailKind(
        new Error(formatAmsgServerError(initResponse, '主动消息 2.0 初始化数据库失败，请确认 Worker 已绑定 D1（变量名 DB）。')),
        resolveInitFailKind(status),
      );
    }
    // 「重新连接并验证」是显式的重新握手，缓存必须先作废。用户按它多半正是因为云端换了
    // 东西（典型是在 Cloudflare 上换掉 AMSG_MASTER_KEY，用户密钥跟着换代），而记忆化的
    // 三个键一个都没变 —— 不作废的话这里拿回来的还是握着旧密钥的老 client：init-tenant
    // 成功、界面报「连接成功」，此后每一次加密调用（排任务 / 即时对话 / 读云端状态）
    // worker 都解不开，只有整页刷新才能恢复。
    invalidateClientCache();
    // 同理：那台 worker 上的 bundle 可能刚被换过（「更新 Worker」走的是同一个地址），
    // 而「认不认识后台任务」这个结论是按地址缓存的，不作废就还认着升级前那句「不支持」。
    forgetBackgroundJobProbe();
    // get-user-key 由库发起、收不了 signal：超时或取消时不再等它，请求本身是只读的。
    try {
      await untilAborted(initializeClient(config), stepSignal(signal, CONNECT_STEP_TIMEOUT_MS.handshake));
    } catch (error) {
      throw normalizeActiveMsgApiError(error, '获取用户密钥', config.workerUrl);
    }
    // 写回的是握手前的配置快照，这几样探测结论必须剔掉：握手顺手发起的能力探测
    // （initializeClient 里那次 probeInstantChatSupport）可能已经抢先落了新结论，
    // 整份写回会把 instantChatSupported / workerBundleVersion 盖回旧值——
    // 用户刚更新完 Worker 点「重新连接」，存量却还说它是旧版。
    const {
      instantChatSupported: _staleSupported,
      workerBundleVersion: _staleBundleVersion,
      anthropicMessagesSupported: _staleAnthropicSupported,
      anthropicMessagesWorkerUrl: _staleAnthropicWorkerUrl,
      workerFeatures: _staleFeatures,
      ...handshakeConfig
    } = config;
    if (hadMasterPausedCron) {
      let cronRes: { ok: boolean; message: string; code?: string };
      try {
        cronRes = await this.setCronTriggerEnabled(true, { allowWhenDisabled: true, timeoutMs: 10_000 });
      } catch {
        throw new Error('网络波动，未能连上云端恢复后台定时触发，暂未启用主动消息 2.0，请稍后重试。');
      }
      if (cronRes.ok || cronRes.code === 'CF_TOKEN_MISSING' || cronRes.code === 'NOT_FOUND') {
        writeMasterPausedCron(false);
      } else {
        throw new Error(`未能恢复云端后台定时触发（${cronRes.message}），暂未启用主动消息 2.0，请稍后重试。`);
      }
    }
    // 落盘前最后一次看取消：过了这行，连接就算成了。
    signal?.throwIfAborted();
    await ActiveMsgStore.saveGlobalConfig({ ...handshakeConfig, enabled: true, initializedAt: Date.now() });
    if (wasDisabled) {
      void this.probeInstantChatSupport().catch(() => {});
    }
    const tail = (async () => {
      // 「重新连接并验证」是用户显式的一次对表，按特性位存的能力位也当场探准，别等下次握手。
      // 排在保存之后：上面那句写的是握手前的配置快照，探测结论放它前面会被原样盖回去。
      await this.probeWorkerFeatures();
      await this.reconcilePushSubscription();
      const nativeToken = config.pushMode === 'third-party' ? '' : readNativePushToken();
      if (nativeToken) await this.registerNativePushToken(nativeToken);
    })();
    tail.catch(() => {});
    try {
      // 不再接收取消：配置已落盘，这时报「已取消」反而骗人。只防网差时一直卡在这里。
      await untilAborted(tail, stepSignal(undefined, CONNECT_STEP_TIMEOUT_MS.tail));
    } catch (error) {
      if (!isAbortLike(error)) throw error;
    }
    if (wasDisabled || hadMasterPausedCron) {
      void import('./amsgGlobalSwitch')
        .then((mod) => mod.flushAmsg2AfterReenable())
        .catch(() => {});
    }
    // warnings 是「连上了，但有一块功能是哑的」——比如 VAPID 没配齐，任务能建、到点
    // 却一条都推不出去。连接本身算成功，交给调用方提示，别拦住流程。
    return { ok: true, userId: config.userId, warnings: report?.warnings ?? [] };
  },

  // 分页全量：循环 messages?limit=100&offset=<n>，每页解密后读 tasks 与 pagination.hasMore，
  // 拉到最后一页为止。任一页失败整体抛错——不能拿半页结果去判「远端不存在」（会误伤没拉到的任务）。
  // 每条任务带上游投影的顶层 charId / clientTaskId，供按角色对账/关闭全部。
  async listAllTasks(): Promise<any[]> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);

    const all: any[] = [];
    let offset = 0;
    const limit = 100;
    while (true) {
      const response = await fetchWithAuth(`messages?limit=${limit}&offset=${offset}`, config, {
        method: 'GET',
        headers: encryptedReadHeaders(),
      }, '读取任务列表');

      if (!response?.success) {
        throw new Error(formatAmsgServerError(response, '读取主动消息 2.0 任务列表失败。'));
      }

      const page = await client.decryptPayload(response.data);
      const pageTasks: any[] = page?.tasks || [];
      all.push(...pageTasks);

      if (!page?.pagination?.hasMore || pageTasks.length === 0) break;
      offset += limit;
    }
    return all;
  },

  /**
   * 某个角色在远端的任务投影（uuid + status + lastError），面板对账 / 失败可见化用。
   *
   * 老 worker（amsg-server < 2.6.0-next.5）不投影 charId：远端明明有任务，这里却一条都
   * 匹配不上。空结果此时不是「远端没有」的证据，直接抛错让调用方走各自的降级——面板
   * 对账整体关掉「远端不存在」徽标，关闭 2.0 退回本地全量清单——而不是拿半份证据误判。
   *
   * lastError 是 run-tick 记进 payload 的「上一次为什么没发出去」（2.6.0-next.10 起
   * GET /messages 透出；旧 worker 没有这字段 → null，界面上就是不显示那行说明）。
   */
  async listRemoteTasksForChar(charId: string): Promise<RemoteTaskProjection[]> {
    const tasks = await this.listAllTasks();
    assertTasksCarryCharId(tasks);
    return tasks
      .filter((t) => t?.charId === charId && typeof t?.uuid === 'string')
      .map((t) => ({
        uuid: t.uuid as string,
        status: typeof t?.status === 'string' ? t.status as string : undefined,
        lastError: parseRemoteTaskLastError(t?.lastError),
        clientTaskId: typeof t?.clientTaskId === 'string' ? t.clientTaskId : undefined,
        messageType: typeof t?.messageType === 'string' ? t.messageType : undefined,
        // 排程方写进 payload 的自由文本标签，即时对话的行标着 'instant-chat'。
        messageSubtype: typeof t?.messageSubtype === 'string' ? t.messageSubtype : undefined,
        recurrenceType: typeof t?.recurrenceType === 'string' ? t.recurrenceType : undefined,
        // 远端算出来的下一次触发时刻。循环任务按角色时区的墙钟推进，本地拿固定周期
        // 自己乘出来的那个跨夏令时会偏一小时——显示以远端为准，跟真正会响的时刻一致。
        nextSendAt: typeof t?.nextSendAt === 'string' ? t.nextSendAt : undefined,
        // 已经重试过几次（远端行上的计数）。旧 worker 不投影这字段 → undefined。
        retryCount: typeof t?.retryCount === 'number' ? t.retryCount : undefined,
      }));
  },

  /**
   * 取消一个远端任务。**幂等**：远端已经没有这一条（一次性任务发完就删行、或在别处
   * 取消过），amsg-server 回 404 `TASK_NOT_FOUND`，那正是取消要达到的终态，算成功并
   * 带上 alreadyGone=true 交给调用方——当失败处理会让「取消一条已经发过的任务」显示
   * 成红色的「远端取消失败，可重试」，其实没有任何东西需要重试。
   * 其余错误（鉴权、D1 挂了、网络）照常抛，别一起吞掉。
   */
  async cancelTask(
    taskUuid: string,
    options?: { allowWhenDisabled?: boolean; timeoutMs?: number },
  ): Promise<{ uuid: string; alreadyGone: boolean }> {
    const config = await ensureWorkerReady({ allowWhenDisabled: options?.allowWhenDisabled });
    const signal = typeof options?.timeoutMs === 'number' && options.timeoutMs > 0 && typeof AbortSignal?.timeout === 'function'
      ? AbortSignal.timeout(options.timeoutMs)
      : undefined;
    const response = await fetchWithAuth(`cancel-message?id=${encodeURIComponent(taskUuid)}`, config, {
      method: 'DELETE',
      ...(signal ? { signal } : {}),
    }, '取消任务');

    if (!response?.success) {
      if (response?.error?.code === REMOTE_TASK_NOT_FOUND_CODE) {
        return { uuid: taskUuid, alreadyGone: true };
      }
      throw new Error(formatAmsgServerError(response, '取消主动消息 2.0 任务失败。'));
    }

    return { uuid: taskUuid, alreadyGone: false };
  },

  /**
   * 查一条任务此刻的状态（即时对话「一直等」的判定器）。
   * 比 listAllTasks（全表分页 + 逐行解密）便宜得多，适合回前台时点名查一条。
   *
   * 只认远端明说的这两个错误码来下结论，不看 HTTP 状态：worker 地址填错时未知路由
   * 同样回 404（错误码是 NOT_FOUND），照状态判就会把「压根没问到」当成「任务没了」。
   * 网络故障、鉴权失败照常抛——调用方据此什么都不结论，继续等。
   */
  async getRemoteTaskStatus(taskUuid: string): Promise<RemoteTaskStatus> {
    const config = await ensureWorkerReady();
    // 只看状态和时间，不要 metadata：里面有几十 KB 的情绪评估提示词。老 Worker 不认这个参数，照旧回全量。
    const response = await fetchWithAuth(`message?id=${encodeURIComponent(taskUuid)}&includeMetadata=false`, config, {
      method: 'GET',
      headers: encryptedReadHeaders(),
    }, '查询任务状态');

    if (!response?.success) {
      const code = response?.error?.code;
      if (code === REMOTE_TASK_NOT_FOUND_CODE) return { state: 'gone' };
      if (code === REMOTE_TASK_ALREADY_COMPLETED_CODE) {
        // 失败摘要跟着 409 一起来（新 worker 的 details.lastError；明文列，无凭据）。
        const details = (response.error as { details?: { lastError?: unknown } } | undefined)?.details;
        return { state: 'completed', lastError: parseRemoteTaskLastError(details?.lastError) };
      }
      throw new Error(formatAmsgServerError(response, '查询任务状态失败。'));
    }

    // 能回 200 的行必然是 pending（上游那条 SQL 写死了 status='pending'）。
    // 响应整体加密，解出来是 { task }，字段在里头。解密要用户密钥，所以拖到这一步
    // 才建客户端——判定成 gone / completed 的那两条路省掉一次 get-user-key 往返。
    const client = await initializeClient(config);
    const task = (await client.decryptPayload(response.data))?.task ?? {};
    const touchedAfterMs = Date.parse(task.updatedAt) - Date.parse(task.createdAt);
    return {
      state: 'pending',
      ...(typeof task.retryCount === 'number' ? { retryCount: task.retryCount } : {}),
      ...(typeof task.nextSendAt === 'string' ? { nextSendAt: task.nextSendAt } : {}),
      ...(Number.isFinite(touchedAfterMs) ? { touchedAfterMs } : {}),
    };
  },

  /**
   * 服务端消息账本里还没销账的条目，翻页拉全。
   *
   * 「哪些消息客户端还没收下」在服务端是查得出来的事实——每条推送发出去之前先记一行，
   * 客户端落库之后销账。所以这里不做任何本地对账，读回来是什么就是什么。
   *
   * 读失败照常抛：调用方要能分清「读到了、里面确实没有」和「压根没读成」，
   * 后者不构成任何结论——网络抖一下、请求被掐断都会读失败，消息可能好好地躺在账本上，
   * 拿它判「消息没了 / 发送失败」就是误判。
   */
  async listOutboxEntries(): Promise<AmsgOutboxEntry[]> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    const collected: AmsgOutboxEntry[] = [];
    let since: number | undefined;

    for (let page = 0; page < OUTBOX_MAX_PAGES; page += 1) {
      const response = await client.getOutbox({
        limit: OUTBOX_PAGE_SIZE,
        ...(since == null ? {} : { since }),
      });
      if (!response?.success) {
        throw new Error(formatAmsgServerError(response, '读取云端消息账本失败。'));
      }
      const data = (response.data ?? {}) as {
        entries?: unknown;
        cursor?: unknown;
        hasMore?: unknown;
      };
      const entries = Array.isArray(data.entries) ? data.entries : [];
      for (const raw of entries) {
        const entry = raw as Partial<AmsgOutboxEntry> | null;
        // messageId 是销账和去重的唯一依据，缺了这条就没法处理，跳过。
        if (!entry || typeof entry.messageId !== 'string' || !entry.messageId) continue;
        if (!entry.push || typeof entry.push !== 'object') continue;
        collected.push({
          id: typeof entry.id === 'number' ? entry.id : 0,
          messageId: entry.messageId,
          taskUuid: typeof entry.taskUuid === 'string' ? entry.taskUuid : null,
          sessionId: typeof entry.sessionId === 'string' ? entry.sessionId : null,
          messageIndex: typeof entry.messageIndex === 'number' ? entry.messageIndex : null,
          totalMessages: typeof entry.totalMessages === 'number' ? entry.totalMessages : null,
          createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
          deliveredAt: typeof entry.deliveredAt === 'number' ? entry.deliveredAt : null,
          push: entry.push as Record<string, any>,
        });
      }
      if (data.hasMore !== true) break;
      const cursor = typeof data.cursor === 'number' ? data.cursor : null;
      // 游标没往前走就停：再拉一次是同一页，会转成死循环。
      if (cursor == null || (since != null && cursor <= since)) break;
      since = cursor;
    }

    return collected;
  },

  /**
   * 销账：告诉服务端这些消息已经收下了，之后不会再拉到。
   *
   * **只在消息真的落地之后调**——账销了而落库半途失败的话，这条消息就再也补不回来。
   * 幂等，重复销同一批不会出错。超过单次上限自动分批；某一批失败不拦着后面几批，
   * 没销掉的下次拉回来会被落库那层的去重挡下，不会重复上屏。
   */
  async ackOutboxMessages(messageIds: string[]): Promise<void> {
    const ids = Array.from(new Set(messageIds.filter((id) => typeof id === 'string' && !!id)));
    if (ids.length === 0) return;
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    let failed = 0;
    let lastError: unknown = null;
    for (let i = 0; i < ids.length; i += OUTBOX_ACK_BATCH_SIZE) {
      const batch = ids.slice(i, i + OUTBOX_ACK_BATCH_SIZE);
      // 一批挂了继续跑后面几批：中途 throw 的话剩下的批次一条都销不掉，账本只会
      // 越积越多，下一趟又整批拉回来。没销掉的那批下次拉回来有落库那层的去重挡着。
      try {
        const response = await client.ackOutbox(batch);
        if (!response?.success) {
          throw new Error(formatAmsgServerError(response, '云端消息账本销账失败。'));
        }
      } catch (error) {
        failed += batch.length;
        lastError = error;
      }
    }
    if (failed > 0) {
      const detail = lastError instanceof Error ? lastError.message : String(lastError);
      throw new Error(`云端消息账本销账失败（${failed}/${ids.length} 条未销账）：${detail}`);
    }
  },

  /**
   * 取消某个角色在远端的全部任务（关闭 2.0 / 删角色共用）。
   *
   * 以远端清单为准：本地 pending 派生会漏掉「已过点但 Cron 还没消费」的一次性任务，
   * 只按本地清单取消会留下还会响的幽灵任务。远端读不到（网络故障 / 老 worker 没
   * charId 投影）才退回调用方给的本地清单——半份证据也比不取消强。
   *
   * 逐条取消，单条失败记进 failed 继续跑完其余的：一条网络抖动不该让剩下的任务都留着。
   *
   * 即时对话的行不在取消范围内（按 classifyTaskRow 分，跟面板对账同一个函数）：那不是
   * 定时任务，是用户此刻正等着的一轮聊天。角色的 2.0 开关管的是定时主动消息，连它一起掐掉的话 worker 那一跳永远不会跑，
   * 用户等到的是一句「云端已处理这条消息，但回复没能取回」，还得自己把话重发一遍。
   * 退回本地清单的那条路天然不含即时对话（本地任务记录里从来没有它）。
   *
   * 用药和饮水提醒也不在范围内：它们归生活记录管，关掉角色的 2.0 之后仍要响。留着的任务到点
   * 由 Worker 改发应用通知，下次核对时换成应用自己的任务（见 docs/life-reminders.md）。
   */
  async cancelAllTasksForChar(
    charId: string,
    localTaskUuids: string[],
  ): Promise<{ targets: string[]; failed: Set<string> }> {
    let targets: string[];
    try {
      targets = (await this.listRemoteTasksForChar(charId))
        .filter((task) => classifyTaskRow(task) !== 'instant-chat' && task.messageSubtype !== LIFE_REMINDER_SUBTYPE)
        .map((task) => task.uuid);
    } catch {
      targets = localTaskUuids;
    }
    const failed = new Set<string>();
    for (const uuid of targets) {
      try { await this.cancelTask(uuid); } catch { failed.add(uuid); }
    }
    return { targets, failed };
  },

  async scheduleCharacterTask(params: {
    signal?: AbortSignal;
    char: CharacterProfile;
    /** 角色的 2.0 配置：取频率上限（任务名额）和还挂着的任务。模型参数不从这里取，见 dialogueLlmParams。 */
    config: ActiveMsg2CharacterConfig;
    /** 本次要排的任务。 */
    task: {
      mode: ActiveMsg2Mode;
      firstSendTime: string;
      recurrenceType: ActiveMsg2Recurrence;
      promptHint?: string;
      userMessage?: string;
      expirePolicy?: ActiveMsg2ExpirePolicy;
      /** 角色自己排的（工具桥传 true）。带上 metadata 标记，连发上限的到点兜底闸只拦它。 */
      selfScheduled?: boolean;
      /** 离开后消息（见 docs/away-message.md）：不占任务名额，指令换成「对方离开了这么久」那份。 */
      away?: { delayMinutes: number; quietHours?: { start: number; end: number; zone?: 'char' } | null };
      /** 见面离开提醒（见 docs/date-leave-reminder.md）：同样不占任务名额。 */
      dateLeave?: { delayMinutes: number };
      /**
       * 用药或饮水提醒（见 docs/life-reminders.md）：不占任务名额，不进角色的任务清单。
       * uuid 由调用方按提醒内容定，重复建是幂等的；时间按用户的设备时区推进。
       * 同一个提醒的第二个钟点起传 packReady，不再重复上传角色上下文。
       */
      lifeReminder?: { id: string; uuid: string; tzId: string; packReady: boolean };
    };
    /** 编辑/续期时传旧任务 uuid：先取消它再新建（不传 = 纯新建）。 */
    replaceTaskUuid?: string;
    userProfile: UserProfile;
    groups: GroupProfile[];
    realtimeConfig: RealtimeConfig;
    apiConfig: APIConfig;
  }) {
    const assertWriteCurrent = captureCloudWriteCheck([params.char.id]);
    const { char, config, task, replaceTaskUuid, userProfile, groups, realtimeConfig, apiConfig } = params;
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    assertWriteCurrent();
    // 任务体不带订阅，worker 到点读用户级那一份——所以建任务前先把它登记上去。
    if (!task.lifeReminder?.packReady) await this.registerPushTarget();

    // 数量封顶：待触发任务（不含被替换的那个）排满就拒绝，让角色/用户先清。名额用户可调，
    // 用户和角色共用（见 amsgLimits 的 maxActiveTasks）。
    const maxActiveTasks = resolveAmsgLimits(config).maxActiveTasks;
    const pendingOthers = getPendingTasks(config, Date.now())
      .filter((t) => t.taskUuid !== replaceTaskUuid);
    // 离开后消息是用户开的系统任务，不跟角色抢名额；名额满时它也不能建不出来。
    if (!task.away && !task.dateLeave && !task.lifeReminder && pendingOthers.length >= maxActiveTasks) {
      throw new Error(`该角色已安排 ${maxActiveTasks} 次主动消息，已达上限（可在「主动频率」中调整），请先取消或合并已有的消息。`);
    }

    // 云端到点会把内容发给聊天和情绪评估两家，都要先征得同意。聊天那家没同意就不排，打包好的
    // 上下文也不上传；情绪评估那家没同意就只是不评估，和本地一致。放在算发送时间和打包之前，
    // 等待答复不会让它们过期。
    let emotionAllowed = false;
    if (task.mode !== 'fixed') {
      const chatApi = resolveApiConfig(char, config, apiConfig);
      await requireProviderConsent([normalizeChatApiUrl(chatApi.baseUrl, chatApi.apiType)]);
      const emotionUrl = hasCloudEmotionEval(char) && await isLlmCredentialsReady()
        ? buildCharEmotionCredRow(char.id, apiConfig.emotionApi, apiConfig)?.value.apiUrl
        : null;
      // 这三种由应用自动排、用户没有在操作，情绪那家没同意就跳过、不弹卡；聊天那家由调用方先判断过。
      const automatic = !!(task.away || task.dateLeave || task.lifeReminder);
      emotionAllowed = automatic ? hasProviderConsent(emotionUrl) : await ensureProviderConsent(emotionUrl);
      if (!emotionAllowed) console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 未同意情绪评估的服务商，这条任务不带情绪评估`, char.id);
    }

    // 角色的时间参照系：任务行、fire_pack、worker 渲染全用这一个，解析 send_at 也一样。
    // 用药和饮水提醒跟着用户的钟走，角色在哪个时区都不影响。
    const tzId = task.lifeReminder?.tzId ?? resolveCharTimeZone(char) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    // 裸墙钟在这里被折成绝对时刻。调用方要把这一份存进任务记录（见返回值 firstSendAt），
    // 别存自己手上那个墙钟串——角色写的是它那边的钟、面板填的是设备的钟，两种串长得一样，
    // 落盘后谁也认不出该按哪个时区读，本地一律 new Date() 按设备解析就会差一个时差。
    const firstSendTime = ensureFutureTime(task.firstSendTime, tzId);
    // AI 模式的 prompt 只有一条来源：firePack 上传 client_state，worker 到点现场填槽。
    // 任务体里不再冻结一份渲染好的 prompt——读不到 fire_pack 就直接报错，没有第二条路，
    // 留着那份快照只是白占请求体（完整角色卡 + 世界书）。
    const firePack = task.mode === 'fixed' || task.lifeReminder?.packReady
      ? null
      : await buildFirePack(char, userProfile, groups, realtimeConfig, undefined, { forCloud: true });
    // 任务身份：客户端自造 clientTaskId——远端 uuid 要创建成功后才有，而 metadata
    // 必须在创建时就带上归属键；push 原样透传，送达归属全靠它。
    const clientTaskId = crypto.randomUUID();

    const remoteAvatarUrl = toRemoteAvatarUrl(char.avatar);
    const payload: Record<string, any> = {
      contactName: char.name,
      // 本地 base64 头像过不了 worker 的校验，不合格干脆不带这个字段（见 toRemoteAvatarUrl）。
      ...(remoteAvatarUrl ? { avatarUrl: remoteAvatarUrl } : {}),
      ...(task.lifeReminder ? { uuid: task.lifeReminder.uuid } : {}),
      messageType: task.mode,
      messageSubtype: task.lifeReminder ? LIFE_REMINDER_SUBTYPE : 'chat',
      firstSendTime,
      recurrenceType: task.recurrenceType,
      // 角色的时间参照系（与 fire_pack 同一份）。daily / weekly 由 worker 按这个时区的
      // 墙钟推进——固定加 24 小时的话，跨夏令时切换之后每天的触发时刻会永久偏一小时。
      tzId,
      metadata: {
        charId: char.id,
        charName: char.name,
        source: 'active_msg_2',
        // worker 满血链路的 onLLMOutput 拿不到任务顶层的 messageType，靠 metadata 透传
        // 还原 push.messageType（老任务没这字段时 worker 回退 'auto'，收侧只展示不路由）。
        amsgMode: task.mode,
        // 到点策略字段：worker onBeforeFire 从这里读；amsgClientTaskId 还随 push 落到气泡上，
        // 是这条任务在客户端的归属键。
        // fixed 恒为 force——它走不了 worker 闸（taskNeedsLlm=false），语义统一钉死。
        // recurrenceType / occurrenceMs 不往这儿抄：库会把它们盖在每条 push 顶层，
        // 角色在 fire 里自排的任务也一样有，抄一份反而多一处会漏写的地方。
        amsgClientTaskId: clientTaskId,
        amsgExpirePolicy: resolveExpirePolicy(task.mode, task.expirePolicy),
        // 自排标记：到点兜底闸只拦带它的任务（用户面板排的不带、不受连发上限管）。
        ...(task.selfScheduled ? { amsgSelfScheduled: true } : {}),
        ...(task.away ? { [AMSG_AWAY_MESSAGE_META]: true, [AMSG_AWAY_DELAY_META]: task.away.delayMinutes, ...(task.away.quietHours ? { [AMSG_AWAY_QUIET_META]: task.away.quietHours } : {}) } : {}),
        ...(task.dateLeave ? { [AMSG_DATE_LEAVE_META]: true, [AMSG_DATE_LEAVE_DELAY_META]: task.dateLeave.delayMinutes } : {}),
        ...(task.lifeReminder ? { [AMSG_LIFE_REMINDER_META]: task.lifeReminder.id } : {}),
      },
    };

    // 凭据这一轮走哪条路：能存表就只带引用，老 worker 照旧内联三件套。
    // 引用那条路要先把行传上去（下面的 credRow），传成功才建任务。
    const useCredRefs = task.mode !== 'fixed' && await isLlmCredentialsReady();
    let credRow: LlmCredentialRow | null = null;
    // 情绪评估的副 API 那一行（只在走引用、角色开了评估时有），与聊天那行一起先登记。
    let emotionRow: LlmCredentialRow | null = null;

    if (task.mode === 'fixed') {
      const userMessage = task.userMessage?.trim();
      if (!userMessage) throw new Error('固定消息模式需要填写消息内容。');
      payload.userMessage = userMessage;
    } else {
      const activeApi = resolveApiConfig(char, config, apiConfig);
      await requireAnthropicWorker([normalizeChatApiUrl(activeApi.baseUrl, activeApi.apiType)]);
      // 「本次任务」指令随任务 metadata 走，worker 到点拿它填 fire_pack 的指令槽。
      // 离开后消息的说法由 worker 到点按 fire_pack.awayAnchor 现算，这一份是旧包缺字段时的兜底。
      payload.metadata.amsgTaskInstruction = task.away
        ? buildAwayTaskInstruction(task.away.delayMinutes, { showTime: char.timeAwarenessEnabled !== false })
        : task.dateLeave ? buildDateLeaveInstruction()
        : buildTaskInstruction(task.mode, task.promptHint);
      // 服务端要求「completePrompt 或 messages」二选一，且 messages 必须非空、
      // content 必须非空字符串，所以这里给一条占位。到点真正发给 LLM 的 messages 由
      // worker 的 onBeforeFire 返回值覆盖（库用 { ...payload, messages } 调 LLM），
      // 这条内容永远不参与生成——它要是真出现在哪里，就说明 worker 的 fire hooks 没生效。
      payload.messages = [{ role: 'user', content: AMSG2_PLACEHOLDER_PROMPT }];
      if (useCredRefs) {
        // 引用与内联三件套上游只收一种，同传直接 400——所以这条路上一个内联字段都不写。
        // 行的值按 (char, config, apiConfig) 现算，与后台补传那条路同一个入口，
        // 两边算出来的指纹才对得上（否则每次排程都会白传一次）。
        credRow = buildCharChatCredRow(char, config, apiConfig);
        if (!credRow) throw new Error('主动消息 2.0 缺少可用的 API URL / Key / Model。');
        payload.credRefs = { chat: credRow.credId };
        // 到点与主生成并行的情绪评估（fire_pack.emotionEval）读这一行；判定与打包时同一个开关。
        emotionRow = emotionAllowed && hasCloudEmotionEval(char) ? buildCharEmotionCredRow(char.id, apiConfig.emotionApi, apiConfig) : null;
        if (emotionRow) payload.credRefs.emotion = emotionRow.credId;
      } else {
        payload.apiUrl = normalizeChatApiUrl(activeApi.baseUrl, activeApi.apiType);
        payload.apiKey = activeApi.apiKey;
        // 与 llmExtraBody 对齐：开思考时按同一条规则带 -thinking 后缀。
        payload.primaryModel = resolveFireLlmParams(char, activeApi).model;
      }
      // 温度、输出上限、思考参数与本地私聊同一套（见 dialogueLlmParams）。冻在任务行里，
      // 改 API 设置时由 refreshCharPendingAiTaskCredentials 一并刷新。
      const llm = resolveFireLlmParams(char, activeApi);
      if (llm.temperature !== undefined) payload.temperature = llm.temperature;
      payload.maxTokens = llm.maxTokens;
      if (llm.extraBody) payload.llmExtraBody = llm.extraBody;
    }

    // ── 先传云端状态，成功了再建任务 ──
    // fire_pack / tool_pack 都按角色存、不依赖任务 id，所以顺序可以倒过来。倒过来的好处：
    // 上传失败时远端还没有任务，直接抛错就行，既不用回滚、也不会留下「用户看到排程失败、
    // 远端却会到点触发」的幽灵任务。反过来（先建后传）失败时只剩降级或回滚两条路，都更差。
    //
    // 反向的残留是无害的那一侧：上传成功但建任务失败 → 云端多一份没人引用的 fire_pack，
    // 不会被读（worker 只在 fire 某个任务时读它），下次同步直接覆盖。
    //
    // 大值（胖角色的完整角色卡 / 世界书）由 amsg-server 2.6.0-next.4+ 在 worker 存储层
    // 透明分块，客户端整条直传即可；老 worker 会拒超限条目 → putClientStateOrThrow 抛错。
    //
    // 角色欠着即时对话回复时，这一批里的 fire_pack 抽掉不写（口径与批量同步那条路共用
    // owesInstantChatReply）：云端此刻那份带着用户正等的这一轮 chat 段，盖掉的话 worker
    // 到点只能硬失败。tool_pack / tool_config 里没有 chat，照传。抽掉的那份不会就此作废：
    // 排完任务紧跟着的落库会打脏，等回复销账后由状态同步把最新的包补上去。
    if (firePack) {
      const now = stampStateUpdatedAt();
      const owesChat = owesInstantChatReply(char.id);
      if (owesChat) {
        console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 该角色还欠着一条即时对话回复，这次排程不覆盖云端 fire_pack（等回复销账后由状态同步补传）`);
      }
      const charEntries = await buildCharStateEntries(char, firePack, now);
      await putClientStateOrThrow(client, [
        ...(owesChat ? charEntries.filter((entry) => entry.key !== AMSG_FIRE_PACK_KEY) : charEntries),
        await buildToolConfigEntry(realtimeConfig, now),
      ], '上传云端状态');
      ackStoppedReplyReceipts(charEntries, char.id);
    }

    // 凭据行要先在云端存在：上游建任务前会挨个查引用，缺一个就 409 CREDENTIAL_NOT_FOUND。
    // 只在值变过时真的发请求（指纹底账），所以常态下这一步一个请求都不发。
    const credRows = [credRow, emotionRow].filter((row): row is LlmCredentialRow => !!row);
    if (credRows.length) await putLlmCredentialRows(credRows, { client });

    const postSchedule = async () => (await sendEnvelope(client, async (gzip) => {
      params.signal?.throwIfAborted();
      const encrypted = await encryptPayload(client, payload, { gzip });
      return fetchWithAuthRaw('schedule-message', globalConfig, {
        method: 'POST',
        signal: params.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Payload-Encrypted': 'true',
          'X-Encryption-Version': '1',
        },
        body: JSON.stringify(encrypted),
      }, '创建任务');
    })).body;

    let response = await postSchedule();
    // 云端说这行凭据不存在（换过 master key、点过「清空云端数据」、或者上一次上传其实
    // 没落地而本地底账记着传过）——本地那本账此刻是脏的，绕过指纹强传一次再重排一次。
    // 只自愈一次：再不成就是真出了别的问题，抛给用户看得见的报错。
    if (!response?.success && response?.error?.code === 'CREDENTIAL_NOT_FOUND' && credRows.length) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 云端没有这行凭据，补传后重排一次`, credRows.map((row) => row.credId));
      forgetCredIds(credRows.map((row) => row.credId));
      await putLlmCredentialRows(credRows, { force: true, client });
      response = await postSchedule();
    }

    // 提醒的 uuid 由内容决定：撞车就是这一条早就排好了。
    const alreadyScheduled = !!task.lifeReminder && response?.error?.code === 'TASK_UUID_CONFLICT';
    if (!response?.success && !alreadyScheduled) {
      throw new Error(formatAmsgServerError(response, '主动消息 2.0 任务创建失败。'));
    }

    // 先建后删（Codex #4）：新任务确认创建成功才取消旧的——反过来一旦创建失败，
    // 旧任务已删、新任务没建，两头空。取消失败时新旧短暂并存于远端，把状态交还
    // 调用方（保留旧记录 + 标错 + 可重试），绝不静默。
    let replacedCancelFailed = false;
    if (replaceTaskUuid) {
      try {
        await this.cancelTask(replaceTaskUuid);
      } catch (error) {
        replacedCancelFailed = true;
        console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 替换后取消旧任务失败（远端新旧并存，待重试）`, error);
      }
    }

    return {
      ...(alreadyScheduled
        ? { uuid: task.lifeReminder!.uuid, status: 'pending' }
        : response.data as { uuid: string; status: string; nextSendAt?: string }),
      clientTaskId,
      replacedCancelFailed,
      // 解析好的绝对时刻（UTC ISO）。任务记录存这一份，字段口径才只有一种。
      firstSendAt: firstSendTime,
    };
  },

  /** 写提醒的云端记录（见 docs/life-reminders.md）。关掉的提醒写空壳。 */
  async putLifeReminderRecords(records: Array<{ id: string; value: string }>, options?: { allowWhenDisabled?: boolean }): Promise<void> {
    if (records.length === 0) return;
    const client = await initializeClient(await ensureWorkerReady({ allowWhenDisabled: options?.allowWhenDisabled }));
    const updatedAt = stampStateUpdatedAt();
    await putClientStateOrThrow(client, records.map(({ id, value }) => ({
      namespace: LIFE_REMINDER_NAMESPACE, key: id, value, updatedAt,
    })), '上传提醒');
  },

  /**
   * 排一条由应用发通知的提醒。uuid 由提醒内容决定，已经排过时按成功处理。
   *
   * 不用上游的 fixed 任务：它到点不经过 fire hook，没法判断今天该不该响、是不是已经打卡。
   */
  async scheduleAppReminderTask(params: { id: string; uuid: string; type: LifeReminderType; firstSendTime: string; tzId: string }): Promise<void> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    const payload = {
      uuid: params.uuid,
      contactName: LIFE_REMINDER_NOTICE_TITLE,
      messageType: 'auto',
      messageSubtype: LIFE_REMINDER_SUBTYPE,
      firstSendTime: params.firstSendTime,
      recurrenceType: 'daily',
      tzId: params.tzId,
      metadata: {
        charId: lifeReminderTarget(params.type),
        source: 'active_msg_2',
        amsgExpirePolicy: 'force',
        [AMSG_LIFE_REMINDER_META]: params.id,
      },
      messages: [{ role: 'user', content: AMSG2_PLACEHOLDER_PROMPT }],
      // 上游要求 auto 任务带齐模型三件套。这条在 onBeforeFire 就结束、从不调模型，
      // 所以填占位值，不把用户的真实凭据放上去。
      apiUrl: 'https://life-reminder.invalid', apiKey: 'unused', primaryModel: 'unused',
    };
    const response = (await sendEnvelope(client, async (gzip) => fetchWithAuthRaw('schedule-message', config, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payload-Encrypted': 'true', 'X-Encryption-Version': '1' },
      body: JSON.stringify(await encryptPayload(client, payload, { gzip })),
    }, '创建提醒'))).body;
    if (!response?.success && response?.error?.code !== 'TASK_UUID_CONFLICT') {
      throw new Error(formatAmsgServerError(response, '提醒创建失败。'));
    }
  },

  /** 这台 Worker 认不认识提醒任务；问不到是 unknown，不当成不支持。 */
  async probeLifeReminderSupport(): Promise<BackgroundJobProbeOutcome> {
    try {
      const { status, body } = await readWorkerEndpoint('config-check', await ensureWorkerReady(), '提醒能力探测', { share: true });
      if (status !== 200 || body?.success !== true) return 'unknown';
      return body?.data?.lifeReminder === true ? 'supported' : 'unsupported';
    } catch (error) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 提醒能力探测没发出去`, error);
      return 'unknown';
    }
  },

  /**
   * 这台 worker 上的代码认不认识「后台任务」。
   *
   * 认的是 `GET /config-check` 里的 `backgroundJobs`——**这份 bundle 里有没有那段分派代码**，
   * 不是版本号：自更新永远由用户那台 Worker 上的旧代码执行，「版本号对上了、新逻辑没生效」
   * 是真实存在的中间态（即时对话那次踩过，见 probeInstantChatSupportDetailed）。
   *
   * 老 bundle 不报这个字段 → false，调用方留在本地跑。老 worker 会把后台任务当聊天任务
   * 跑、卡在「本次任务指令缺失」终态失败，而那条任务行不在用户的清单里——面板一片正常，
   * 活儿却永远不干。这道门就是为了别走到那儿。
   *
   * 探不到（网络抖 / 没连上）时一分钟内不再问（见 BACKGROUND_JOB_UNREACHABLE_BACKOFF_MS），沿用上一次的明确答复：
   * 一次慢不说明 Worker 变了。从来没问到过才是 `unknown`，不跟「不支持」混。等不及先走了的那次，答复晚到照样记下，
   * 之后马上能用：隔久了的第一次请求会撞上 D1 冷启动，常常超过这里等的时间。
   *
   * 缓存本身只为省掉「一轮里连着提交好几个 job」时的重复请求——这类任务几十轮才跑一次。
   */
  async probeBackgroundJobSupportDetailed(): Promise<BackgroundJobProbeOutcome> {
    let config: ActiveMsg2GlobalConfig;
    try {
      config = await ensureWorkerReady();
    } catch {
      return 'unknown';
    }
    const known = () => (backgroundJobProbe?.workerUrl === config.workerUrl ? backgroundJobProbe : null);
    const answer = (): BackgroundJobProbeOutcome => {
      const probe = known();
      return !probe ? 'unknown' : probe.supported ? 'supported' : 'unsupported';
    };
    const cached = known();
    if (
      cached
      // 「不支持」只当阶段性结论：worker 可能在这个会话里被别的路径换掉了
      // （见 BACKGROUND_JOB_UNSUPPORTED_RECHECK_MS）。代跑能力同理。
      && ((cached.supported && CLOUD_GEN_PURPOSES.every((purpose) => cached.cloudGenPurposes.includes(purpose))) || Date.now() - cached.at < BACKGROUND_JOB_UNSUPPORTED_RECHECK_MS)
    ) return answer();
    if (backgroundJobUnreachable?.workerUrl === config.workerUrl && Date.now() - backgroundJobUnreachable.at < BACKGROUND_JOB_UNREACHABLE_BACKOFF_MS) return answer();
    const epoch = backgroundJobProbeEpoch;
    // 这里的「不支持」本来就允许旧上几分钟，合用几秒内的答案不改变结论的时效。
    const asking = readWorkerEndpoint('config-check', config, '后台任务能力探测', { share: true }).then(({ status, body }) => {
      if (status !== 200 || body?.success !== true) throw new Error(`HTTP ${status}`);
      if (epoch !== backgroundJobProbeEpoch) return; // 问的途中 bundle 换过，这是换之前的答复
      backgroundJobUnreachable = null;
      const purposes = body?.data?.cloudGenPurposes;
      backgroundJobProbe = {
        workerUrl: config.workerUrl,
        // 后台任务以 instant 任务交上去，老 bundle 会在请求里当场跑完它，所以两样都要有。
        supported: body?.data?.backgroundJobs === true && body?.data?.instantBackground === true,
        cloudGenPurposes: body?.data?.cloudGen !== true ? [] : Array.isArray(purposes) ? purposes : LEGACY_CLOUD_GEN_PURPOSES,
        cloudGenBySubject: body?.data?.cloudGenBySubject === true,
        at: Date.now(),
      };
    });
    try {
      const signal = timeoutSignal(BACKGROUND_JOB_PROBE_TIMEOUT_MS);
      await (signal ? untilAborted(asking, signal) : asking);
    } catch (error) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 后台任务能力问不到，接下来一分钟不再问${known() ? '，沿用上次的答复' : ''}`, error);
      backgroundJobUnreachable = { workerUrl: config.workerUrl, at: Date.now() };
    }
    return answer();
  },

  /**
   * 这台 worker 认不认识这个功能的代跑（`/config-check` 的 `cloudGen` 和 `cloudGenPurposes`，外加后台任务那两样）。
   * 与后台任务共用同一次探测和缓存，三种结论的含义也相同。
   */
  async probeCloudGenSupportDetailed(purpose: CloudGenPurpose): Promise<BackgroundJobProbeOutcome> {
    const outcome = await this.probeBackgroundJobSupportDetailed();
    if (outcome !== 'supported') return outcome;
    return backgroundJobProbe?.cloudGenPurposes.includes(purpose) ? 'supported' : 'unsupported';
  },

  /** 这台 worker 能不能同时跑同一角色同一功能的两件事。看上面那次探测的结果，不另发请求。 */
  runsCloudGenBySubject: (): boolean => backgroundJobProbe?.cloudGenBySubject === true,

  /**
   * 代跑交任务之前把图片备齐：问云端缺哪几段、只补传缺的，还在的由云端顺手续期。
   * 即时对话由 /instant-chat 受理时查缺，代跑没有自己的受理端点，直接问上游的 presence。
   * 缺哪段只听云端的，本机不记传过什么（理由见 docs/amsg2-chat-blobs.md）。
   */
  async ensureChatBlobs(blobs: ReadonlyMap<string, string>, signal?: AbortSignal): Promise<void> {
    const phase = '云端生成查询图片';
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    const { status, body } = await sendEnvelope(client, async (gzip) => fetchWithAuthRaw('client-state/presence', globalConfig, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Payload-Encrypted': 'true', 'X-Encryption-Version': '1' },
      body: JSON.stringify(await encryptPayload(client, {
        namespace: CHAT_BLOB_NAMESPACE,
        keys: [...blobs.keys()],
        touchOlderThanMs: CHAT_BLOB_TOUCH_OLDER_THAN_MS,
      }, { gzip })),
    }, phase));
    const missing = body?.data?.missing;
    if (status !== 200 || body?.success !== true || !Array.isArray(missing)) {
      throw new Error(`${phase}失败（HTTP ${status}）：${formatAmsgServerError(body, '响应格式有误')}`);
    }
    if (missing.length === 0) return;
    console.log(`${ACTIVE_MSG_RUNTIME_HEADER} 云端缺 ${missing.length}/${blobs.size} 段图片，开始补传`);
    await uploadMissingChatBlobs(globalConfig, client, blobs, missing, { signal, label: '云端生成', busyBackoffMs: [] });
  },

  /**
   * 排一条**后台任务**：不说话的那种活儿（门牌整理是第一个），跑完把结果送回客户端。
   *
   * 跟排主动消息的那条路（scheduleCharacterTask）共用调度器，但要的东西少得多：
   * 不传 fire_pack / tool_pack（那是聊天专用的云端状态，worker 的 kind 分派排在读它们
   * 之前），不填「本次任务指令」，也不写防穿帮锚点——「到点还该不该说这句话」那一整套
   * 判断对后台活儿都不适用。
   *
   * 只走凭据引用那条路，不做内联降级：这类任务用的往往是副 API（比如记忆宫殿那份），
   * 内联三件套那条老路只有一个 chat 槽位，塞进去等于把副 API 冒充成聊天 API。凭据存不了
   * 表的老 worker 上直接抛错，调用方据此留在本地跑。
   *
   * 顺序与排程那条路一致：**先传输入、成功了再建任务**。反过来失败的话，远端会留下一条
   * 到点取不到输入的任务；这个方向的残留是无害的那一侧——没人引用的输入行会被
   * clientStateTtl 清掉。
   *
   * @returns 远端任务 uuid，外加上游的起跳结果 dispatch（kicked = 已经开跑；not_configured /
   *   kick_failed = 等下一跳 cron）
   */
  async scheduleBackgroundJob(params: {
    /** 业务种类，worker 按它分派 handler（见 utils/amsgTaskKinds.ts） */
    kind: string;
    /** 任务归属的角色。worker 的 charId 是必填的，调度器也按它分组串行 */
    charId: string;
    charName: string;
    /** 这一次的一次性输入在 amsg:job 命名空间下的 key */
    jobKey: string;
    /** 任务 metadata 上带的 job 编号，worker 靠它去抽屉里取输入 */
    jobId: string;
    /** 一次性输入本体（会被 JSON 序列化 + 压缩后上传） */
    jobInput: unknown;
    /** 这条任务该用哪一行凭据。行不在云端时这里负责补传 */
    credRow: LlmCredentialRow;
    /**
     * 采样温度与输出上限：**同一件活儿在本地跑和在云端跑必须用同一组**。
     * 不传的话上游整个省略这两个字段，落到供应商默认值（温度常为 1.0、输出上限常远小于
     * 后台活儿需要的量）——同一批材料两条路会跑出不一样的结果，而界面上完全看不出来。
     */
    temperature?: number;
    maxTokens?: number;
    /** 本地请求体里的其余字段（思考参数等），上游原样展开进请求体，核心字段优先。 */
    extraBody?: Record<string, unknown>;
    /** 输入放哪个命名空间；默认 `amsg:job`（代跑用自己的 `amsg:cloud-gen`）。 */
    namespace?: string;
    /** 客户端先定好的任务 uuid：答复丢在路上时还能凭它查状态、取消。 */
    uuid?: string;
    /** 额外写进任务 metadata 的字段（不许放凭据）。 */
    metadata?: Record<string, unknown>;
    /** 不看指纹底账、每次都覆盖云端那行凭据（用户这次实际用的那套 API）。 */
    forceCredUpload?: boolean;
    /** 建这条任务的同时取消旧的那条（同一事务）。旧的已经不在了也不算错。 */
    supersedesUuid?: string;
    /** 中断后不再往下走：任务还没建的不建了。已经发出去的建任务请求不掐断，建没建成由调用方照撤回处理。 */
    signal?: AbortSignal;
  }): Promise<{ uuid: string; dispatch?: AmsgInstantDispatch }> {
    const assertWriteCurrent = captureCloudWriteCheck([params.charId]);
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    assertWriteCurrent();

    if (!await isLlmCredentialsReady()) {
      throw new Error('该 Worker 尚不支持保存凭据，后台任务无法运行（请在「设置 → 主动消息 2.0」点击「更新 Worker」）。');
    }

    // 任务输入里就是要发给模型的内容，未同意时连输入也不上传。
    await requireProviderConsent([params.credRow.value.apiUrl]);

    const now = stampStateUpdatedAt();
    await putClientStateOrThrow(client, [{
      namespace: params.namespace ?? AMSG_JOB_NAMESPACE,
      key: params.jobKey,
      owner: { type: 'character', id: params.charId, label: params.charName },
      value: await packStateValue(JSON.stringify(params.jobInput)),
      updatedAt: now,
    }], '上传后台任务输入');

    await putLlmCredentialRows([params.credRow], { client, force: params.forceCredUpload });

    const payload: Record<string, any> = {
      ...(params.uuid ? { uuid: params.uuid } : {}),
      ...(params.supersedesUuid ? { supersedesUuid: params.supersedesUuid } : {}),
      contactName: params.charName,
      // instant：落库即到期，到期时间由服务端自己盖，上游落库后马上叫醒起跳器开跑，不等
      // cron。不带 firstSendTime——客户端算的时刻在上传输入、传凭据、加密、发请求这一路上
      // 早就过去了。叫醒没成（dispatch 不是 kicked）时由下一跳 cron 捡，最多晚一分钟。
      messageType: 'instant',
      // 任务清单跟远端对账时靠它把这些行挡在外面（见 amsg2Tasks 的 reconcileTasksWithRemote）。
      messageSubtype: AMSG_BACKGROUND_JOB_SUBTYPE,
      recurrenceType: 'none',
      metadata: {
        charId: params.charId,
        charName: params.charName,
        source: 'active_msg_2',
        ...params.metadata,
        [AMSG_TASK_KIND_KEY]: params.kind,
        [AMSG_JOB_ID_KEY]: params.jobId,
      },
      credRefs: { chat: params.credRow.credId },
      ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
      ...(params.maxTokens && params.maxTokens > 0 ? { maxTokens: params.maxTokens } : {}),
      ...(params.extraBody && Object.keys(params.extraBody).length > 0 ? { llmExtraBody: params.extraBody } : {}),
      // 服务端要求「completePrompt 或 messages」二选一。到点真正发给 LLM 的 messages 由
      // worker 的 kind handler 返回值覆盖，这条占位内容永远不参与生成。
      messages: [{ role: 'user', content: AMSG2_PLACEHOLDER_PROMPT }],
    };

    const postSchedule = async () => (await sendEnvelope(client, async (gzip) => {
      const encrypted = await encryptPayload(client, payload, { gzip });
      throwIfAborted(params.signal);
      try {
        return await fetchWithAuthRaw('schedule-message', globalConfig, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Payload-Encrypted': 'true',
            'X-Encryption-Version': '1',
          },
          body: JSON.stringify(encrypted),
        }, '创建后台任务');
      } catch (error) {
        // 请求发出去了却没等到答复（断网、超时、连接被掐）：这条任务可能已经在远端建
        // 起来了。挂个标记交给调用方，别让它把这种情形当成「没交出去」——见
        // mayHaveCreatedBackgroundJob。只包这一步：上面上传输入、传凭据那两步排在建任务
        // 之前，它们失败时确定还没有任务。
        if (error && typeof error === 'object') {
          (error as Record<string, unknown>)[BACKGROUND_JOB_MAYBE_CREATED_PROP] = true;
        }
        throw error;
      }
    })).body;

    let response = await postSchedule();
    // 与排程那条路同款自愈：本地指纹底账记着传过、云端其实没有（换过 master key /
    // 点过「清空云端数据」）。绕过指纹强传一次再重排一次，只自愈一次。
    if (!response?.success && response?.error?.code === 'CREDENTIAL_NOT_FOUND') {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 云端没有这行凭据，补传后重排一次`, params.credRow.credId);
      forgetCredIds([params.credRow.credId]);
      await putLlmCredentialRows([params.credRow], { force: true, client });
      response = await postSchedule();
    }

    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '后台任务创建失败。'));
    }
    return response.data as { uuid: string; dispatch?: AmsgInstantDispatch };
  },

  /**
   * 即时对话：把「用户刚按下发送」这一轮交给云端跑，一个请求受理完就返回。
   *
   * 请求体里两个信封都是这里加密好的（外壳是明文 JSON，包装层只搬不看）：
   *   statePayload —— 和 putClientState 逐字节同构的 `{ entries }`，带这一轮的 fire_pack
   *                   （v7，多一段 chat）+ tool_pack + 全局工具凭据；
   *   taskPayload  —— 和 scheduleCharacterTask 同构的排程体，标着 amsgInstantChat。
   *
   * 只有 202 才算受理。**任何别的状态都是「这条没发出去」**，抛错交调用方明说，
   * 绝不退回本地生成——静默分流那种查无可查的坑踩过一次就够了。
   */
  async sendInstantChat(params: {
    uuid?: string;
    signal?: AbortSignal;
    char: CharacterProfile;
    /** 本地生成会 POST 给 /chat/completions 的那串 fullMessages，原样带上去。 */
    chatMessages: Array<{ role: string; content: unknown }>;
    /** 本地「实时状态」段在 chatMessages 里的下标，worker 时效块插在它前面（见 AmsgFirePackChat）。 */
    timelyInsertAt?: number;
    /**
     * 这一轮该用的聊天凭据——**必须是本地生成那一轮会用的同一份**（effectiveApi）。
     */
    api: { baseUrl: string; apiKey: string; model: string };
    /**
     * 本地这一轮会发的采样温度。不传就是本地也不发（开思考时本地会删掉温度）——
     * 上游 buildLlmRequestBody 对空温度整个省略该字段，两边落到同一个供应商默认值。
     */
    temperature?: number;
    maxTokens?: number;
    /**
     * 本地这一轮会额外发进请求体的字段（思考链三件套：thinking / reasoning_effort /
     * extra_body，由 useChatAI 的 shouldSendThinkingParams 分支决定）。worker 组请求体
     * 时原样展开、核心字段（model/messages 等）优先——两条路发出去的请求体必须一致，
     * 不然开思考的角色一开即时对话，心象卡片就静默消失。
     */
    extraBody?: Record<string, unknown>;
    userProfile: UserProfile;
    groups: GroupProfile[];
    realtimeConfig: RealtimeConfig;
    /** 本轮私聊的召回、门牌和智能语境分析；主动消息模板在同输入同配置时复用。 */
    palaceRecall?: PreparedPalaceRecall;
    /**
     * 这一轮的情绪评估（副 API 提示词 + 凭据），交给云端跑。
     * 走 taskPayload —— 那份是端到端加密的信封，凭据不会以明文出门。
     */
    emotionEval?: AmsgEmotionEvalSpec;
    /**
     * SAR 临时模块的请求时快照（只在角色或用户身上有模块时带）。worker 按它拆信封、
     * 逐段带回外显，并把它原样挂回最后一条推送，落库侧据此写事件、推进回合。
     */
    sarModule?: AmsgSarModuleSnapshot;
    /** 上一条还没被认领的即时对话任务，连发两条时用它顶掉（合并成一起回）。 */
    supersedesUuid?: string;
  }): Promise<{ uuid: string; clientTaskId: string }> {
    params.signal?.throwIfAborted();
    const assertWriteCurrent = captureCloudWriteCheck([params.char.id]);
    const { char, chatMessages, api, userProfile, groups, realtimeConfig } = params;
    // 聊天那家没同意，整轮在打包之前拦下：只跳过凭据行的话，下面会退回内联，把地址和密钥写进任务体。
    await requireProviderConsent([api.baseUrl]);
    // 情绪评估那家没同意，聊天照发、整份评估配置丢掉（引用和内联都不带），和本地一致。
    let emotionEval = params.emotionEval;
    if (!await ensureProviderConsent(emotionEval?.api?.baseUrl)) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 未同意情绪评估的服务商，这一轮不带情绪评估`, char.id);
      emotionEval = undefined;
      // 云端不会跑评估，也就不会送回熄灯信号；不在这里熄，十几分钟后会误报「Worker 可能是旧版本」。
      announceEmotionDone(char.id);
    }
    await requireAnthropicWorker([api.baseUrl, emotionEval?.api?.baseUrl || '']);
    if (!api.baseUrl?.trim() || !api.apiKey?.trim() || !api.model?.trim()) {
      throw new Error('即时对话发送失败：聊天 API 地址、密钥或模型未配置完整。');
    }
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    assertWriteCurrent();

    params.signal?.throwIfAborted();
    const now = Date.now();
    const tzId = resolveCharTimeZone(char) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    // 模板只有定时任务那条路才渲染：角色 2.0 关着（云端 fire 不注入排程工具，排不出
    // 会消费模板的新任务）且本地任务清单为空时，用占位模板省掉每次发送的二次全量
    // 构建与上传。2.0 开着 / 还挂着任务（含取消失败的幽灵行）就老老实实带真模板。
    const templateStub = !isAmsg2EnabledForChar(char)
      && (char.activeMsg2Config?.tasks?.length ?? 0) === 0;
    // 先还原图片令牌再算体积预算——反过来会让一份「看着没超」的包在云端胀成几 MB，
    // 而 worker 那边根本解不开令牌（见 resolveChatMessagesForUpload）。
    const packedChat = await packInstantChatMessages(
      await resolveChatMessagesForUpload(chatMessages),
      await workerBundleAtLeast(CHAT_BLOBS_MIN_BUNDLE),
    );
    const firePack: AmsgFirePack = {
      ...(await buildFirePack(char, userProfile, groups, realtimeConfig, undefined, { templateStub, palaceRecall: params.palaceRecall, forCloud: true })),
      chat: {
        messages: packedChat.messages,
        builtAt: now,
        ...(params.timelyInsertAt !== undefined && params.timelyInsertAt >= 0 ? { timelyInsertAt: params.timelyInsertAt } : {}),
      },
    };
    // 会在发现 Worker 其实是旧版时关掉（见下面的 postInstantChatOnce），所以三处去重都在发送那一刻才套上。
    let dedupe = await workerBundleAtLeast(INSTANT_DEDUPE_MIN_BUNDLE);

    const clientTaskId = crypto.randomUUID();

    params.signal?.throwIfAborted();
    // ── 这一轮的凭据走引用还是内联 ──
    //
    // 走引用时两行一起登记：
    //   char:<id>/instant  这一轮真正会用的聊天凭据（model 是请求体终值，claude 系开思考
    //                      在兼容模式带 -thinking 后缀，原生模式保留真实模型 ID）。**必须带上它**——只带 emotion 一个引用的话，
    //                      角色在这一轮里给自己排的任务会继承一份「有引用、没聊天凭据」的
    //                      空壳（上游 scheduleTask 见到任何 credRefs 就不再复制内联三件套）。
    //   char:<id>/emotion  情绪评估的副 API。有了它，评估配置里就不必再塞一份凭据。
    //
    // 走内联时一切照旧：三件套写在任务顶层，评估配置连凭据一起放 metadata。
    const useCredRefs = await isLlmCredentialsReady();
    const credRows: LlmCredentialRow[] = [];
    const credRefs: Record<string, string> = {};
    if (useCredRefs) {
      const instantRow = buildCharInstantCredRow(char.id, api);
      if (instantRow) {
        credRows.push(instantRow);
        credRefs.chat = instantRow.credId;
      }
      if (emotionEval?.api) {
        const emotionRow = buildCharEmotionCredRow(char.id, emotionEval.api, {
          baseUrl: api.baseUrl, apiKey: api.apiKey, model: api.model,
        });
        // 只在聊天那一行也立得住时才挂 emotion：单挂一个 emotion 引用就是上面说的那种空壳。
        if (emotionRow && credRefs.chat) {
          credRows.push(emotionRow);
          credRefs.emotion = emotionRow.credId;
        }
      }
    }
    const inlineCreds = !credRefs.chat;
    // 评估配置：凭据走引用时只留提示词模板，副 API 的 apiKey 一个字节都不进任务 metadata。
    const emotionEvalSpec: AmsgEmotionEvalSpec | undefined = emotionEval
      ? (credRefs.emotion ? {
          prompt: emotionEval.prompt,
          ...(emotionEval.reasoningEffort ? { reasoningEffort: emotionEval.reasoningEffort } : {}),
          ...(emotionEval.homeSecretRequestId ? {homeSecretRequestId: emotionEval.homeSecretRequestId} : {}),
        } : emotionEval)
      : undefined;
    // 提示词和 fire_pack 里那份逐字相同时（没有附加任务、带的是真模板）只说一声去包里取。
    const promptInFirePack = !!credRefs.emotion && !!emotionEvalSpec && firePack.emotionEval?.prompt === emotionEvalSpec.prompt;

    const remoteAvatarUrl = toRemoteAvatarUrl(char.avatar);
    const buildTaskPayload = (): Record<string, unknown> => ({
      ...(params.uuid ? { uuid: params.uuid } : {}),
      contactName: char.name,
      ...(remoteAvatarUrl ? { avatarUrl: remoteAvatarUrl } : {}),
      // instant：上游落库即到期、回 202 并叫醒起跳器，生成在后台跑，走的是跟定时任务同一条
      // 投递链（fire hooks 全套），不用带 firstSendTime。客户端收到的 push.messageType
      // 由 metadata.amsgMode 决定。
      messageType: 'instant',
      // 上游只把它当自由文本标签原样带进推送，不据此分支；本地拿它把即时对话的行跟
      // 定时任务的行分开——不然一条失败的即时对话行会被面板对账当成排程任务补进清单。
      // 列表投影里只认这个标签，分类见 amsgTaskKinds 的 classifyTaskRow。
      messageSubtype: AMSG_INSTANT_CHAT_SUBTYPE,
      // 顶替上一条还没被认领的任务（连发两条时合并成一起回）：上游在建新任务的
      // 同一事务里取消旧的，原子、无第二个请求。
      ...(params.supersedesUuid ? { supersedesUuid: params.supersedesUuid } : {}),
      recurrenceType: 'none',
      tzId,
      // 真正要发给模型的消息在 fire_pack.chat 里，这条只为过上游「messages 非空」的校验。
      messages: [{ role: 'user', content: AMSG2_PLACEHOLDER_PROMPT }],
      // 引用与内联上游只收一种，同传直接 400。
      ...(inlineCreds
        ? {
          apiUrl: normalizeChatApiUrl(api.baseUrl),
          apiKey: api.apiKey,
          primaryModel: api.model,
        }
        : { credRefs }),
      // 温度跟着本地走：本地发多少云端发多少，本地不发（开思考时）云端也不发。
      // 少了它，同一句话云端会落到供应商默认温度（常为 1.0），回复风格和本地对不上。
      ...(typeof params.temperature === 'number' ? { temperature: params.temperature } : {}),
      ...(params.maxTokens && params.maxTokens > 0 ? { maxTokens: params.maxTokens } : {}),
      // 思考链三件套（thinking / reasoning_effort / extra_body）放行顶层，随加密信封
      // 到 fire 时刻由上游 buildLlmRequestBody 展开进请求体（核心字段 model/messages
      // 等优先）。⚠️ 依赖上游 amsg-server 认领这个字段（/schedule-message 的
      // fullTaskData 白名单 + buildLlmRequestBody 的展开）；旧版上游会把它剥掉——
      // 那时行为退回「只有 -thinking 模型名后缀生效」，即本次改动前的样子，不会更糟。
      ...(params.extraBody && Object.keys(params.extraBody).length > 0
        ? { llmExtraBody: params.extraBody }
        : {}),
      metadata: {
        charId: char.id,
        charName: char.name,
        source: 'active_msg_2',
        // push 的 messageType 取自这里（收侧按 'instant' 分轨）。
        amsgMode: 'instant',
        // worker 到点靠它认出「这是用户在等回复」，从而跳过那几道主动消息专用的闸。
        amsgInstantChat: true,
        amsgClientTaskId: clientTaskId,
        // 情绪评估交给云端跑：worker 到点和主回复并行发起，结果随最后一条推送回来
        // （见 worker/amsg/src/emotionEval.ts）。凭据走引用时这里只剩提示词模板；
        // 老 worker 那条路还带着副 API 的 apiKey，它只能待在这个加密信封里——worker
        // 组推送前会把它摘掉，一个字节都不许跟着 push 出门。
        ...(emotionEvalSpec ? {
          amsgEmotionEval: dedupe && promptInFirePack ? { ...emotionEvalSpec, prompt: '', promptInFirePack: true } : emotionEvalSpec,
        } : {}),
        // SAR 模块生效 / 恢复期的那一轮：请求时冻结的快照（见 AmsgSarModuleSnapshot）。
        // 只有收尾用得到的最小字段，不含凭据，worker 原样挂回末条推送。
        ...(params.sarModule ? { amsgSar: params.sarModule } : {}),
        // 刻意不带 amsgExpirePolicy：防穿帮闸问的是「到点还该不该主动开口」，
        // 对「回一句用户刚说的话」不适用，带上去反而会把用户等着的回复吞掉。
      },
    });

    // 云端那一行的版本号走水位而不是墙钟（见 amsgStateClock）：设备时钟领先过真实时间
    // 的话，云端会留着一个还没到的时刻，之后每次上传都被条件写判成「旧的」，这条路上
    // 的表现就是每发一句都 409。
    let stampedAt = stampStateUpdatedAt();
    const buildStateEntries = async () => [
      ...(await buildCharStateEntries(char, dedupe ? compactFirePackTemplate(firePack) : firePack, stampedAt)),
      await buildToolConfigEntry(realtimeConfig, stampedAt),
    ];
    let stateEntries = await buildStateEntries();
    // 本轮引用的图片哈希：包装层先拿它问云端缺哪几张，缺了就回 409，一个字都不落库。
    const chatBlobKeys = [...packedChat.blobs.keys()];
    /** 云端点名要完整内容的条目；其余很少变的大条目只带内容哈希。 */
    const valueRequired = new Set<string>();
    // 重发那几轮只换戳、换写法，不重打包：value 里那份压好的 fire_pack 原样复用。
    const encryptStateEntries = async (gzip?: false) => encryptPayload(client, {
      entries: await Promise.all(stateEntries.map((item) => {
        const entry = { ...item, updatedAt: stampedAt };
        return dedupe && !valueRequired.has(stateEntryId(entry)) ? withValueHash(entry) : entry;
      })),
      ...(chatBlobKeys.length > 0 ? { chatBlobKeys } : {}),
    }, { gzip });
    // 凭据行随这一轮一起交给 worker，由它在建任务前照这份覆盖——每一轮都带，不看底账。
    // 底账只记得「这台设备传过什么」，云端那行被别的入口（iOS 上 Safari 和主屏 App 各存
    // 各的）或别的 Worker 改过时它还写着「传过了」，任务就会一直拿别人留下的凭据跑。
    // 请求体多几百字节、worker 多写一两行 D1，不多一次往返。
    const sealRequest = async (gzip?: false) => {
      const [statePayload, encryptedTask, credPayload] = await Promise.all([
        encryptStateEntries(gzip),
        encryptPayload(client, buildTaskPayload(), { gzip }),
        credRows.length > 0 ? encryptPayload(client, { credentials: credRows }, { gzip }) : undefined,
      ]);
      return JSON.stringify({ statePayload, taskPayload: encryptedTask, ...(credPayload ? { credPayload } : {}) });
    };

    // 旧 bundle 的 worker 不认 credPayload，凭据行还得靠这一步单独登记（上游建任务前会
    // 挨个查引用）。只有值跟底账不一样才真的发请求，常态下是零请求；新 bundle 上它最多是
    // 值刚变的那一轮多写一遍。
    params.signal?.throwIfAborted();
    if (credRows.length > 0) await putLlmCredentialRows(credRows, { client });

    const postInstantChatOnce = () => sendEnvelope(client, async (gzip) => {
      // 上一次被说读不懂：记着的版本可能比 Worker 实际跑的新，去重的写法旧版同样不认，一起换回去。
      if (gzip === false && dedupe) {
        dedupe = false;
        stateEntries = await buildStateEntries();
      }
      const requestBody = await sealRequest(gzip);
      params.signal?.throwIfAborted();
      // 已发出的受理请求读完 UUID 后再取消，避免请求断开却留下不知道身份的任务。
      return fetchWithAuthRaw('instant-chat', globalConfig, {
        method: 'POST',
        // 外壳是明文：里头几个信封已经加密好，别再给外壳挂加密头（包装层会当它是整体密文）。
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      }, '即时对话');
    }, dedupe);
    // 云端说缺哪几张图就补哪几张，补完重发一次。有没有、缺哪张只听云端的：本机不记
    // 「传过什么」，那本账跟云端对不上的时候（清过云端、换过 Worker、过了保留期）只会坏事。
    // 只带哈希的条目同理：云端点名要哪几份的完整内容，就换成完整内容重发。
    // 两种可能先后出现在同一轮，各补一次；补过还缺就照失败报，别在这儿来回打转。
    let chatBlobsUploaded = false;
    const postInstantChat = async () => {
      for (;;) {
        const result = await postInstantChatOnce();
        const code = result.status === 409 ? result.body?.error?.code : undefined;
        if (code === 'CHAT_BLOBS_MISSING' && !chatBlobsUploaded) {
          chatBlobsUploaded = true;
          await uploadMissingChatBlobs(globalConfig, client, packedChat.blobs, result.body?.error?.details?.missing, { signal: params.signal });
        } else if (code === 'STATE_VALUES_REQUIRED' && valueRequired.size === 0) {
          for (const entry of result.body?.error?.details?.valueRequired ?? []) valueRequired.add(stateEntryId(entry));
          if (valueRequired.size === 0) return result;
        } else return result;
      }
    };

    let { status, body } = await postInstantChat();
    if (status !== 202) params.signal?.throwIfAborted();
    // 云端说引用的凭据不存在（本地底账脏了）：绕过指纹强传一次再发一次，只自愈一次。
    // 包装层把上游那份原样塞在 error.upstream 里，所以要往里再剥一层看错误码。
    if (status !== 202 && credRows.length > 0 && isCredentialNotFound(body)) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 云端没有这一轮引用的凭据，补传后重发一次`);
      forgetCredIds(credRows.map((row) => row.credId));
      await putLlmCredentialRows(credRows, { force: true, client });
      ({ status, body } = await postInstantChat());
    }
    // 云端拒收了这一轮的状态：不是内容有问题，是这台设备盖的时间戳跨不过云端那一行
    // （设备时钟被改过之后，云端会一直留着一个还没到的时刻）。读回云端那份对齐水位、
    // 重新盖戳再发一次。对齐不动就不重发——那说明拦下它的不是时间戳，重发也是白发。
    if (status !== 202 && isInstantChatStateStale(body)) {
      if (await alignStateClockWithRemote(client, [amsgStateNamespace(char.id)])) {
        console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 云端状态的时间戳比本机的钟新，对齐后重发这一轮`);
        stampedAt = stampStateUpdatedAt();
        ({ status, body } = await postInstantChat());
      }
    }

    if (status !== 202 || typeof body?.uuid !== 'string' || !body.uuid) {
      throw new Error(describeInstantChatFailure(status, body));
    }
    ackStoppedReplyReceipts(stateEntries, char.id);
    // worker 说凭据行已经照这一轮覆盖过了：底账跟着对齐，后台补传和排程那几条路才不会
    // 拿一份过期的「传过什么」去判断。旧 bundle 不回这个键，不记。
    if (body.credentialsSynced === true) rememberCredRows(credRows);
    return { uuid: body.uuid, clientTaskId };
  },

  // 同角色活跃会话租约：只 PUT 这一条几十字节的 chat_presence，不复用胖 fire_pack。
  // worker 对 expire AI 任务到点前先读它——新鲜则 skip，避免正在聊天时又弹主动消息。
  // 写入失败由调用方（amsgStateSync 的 lease timer）只 warn，45s TTL 自然失效。
  async syncChatPresence(charId: string, presence: AmsgChatPresence): Promise<void> {
    const assertWriteCurrent = captureCloudWriteCheck([charId]);
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    assertWriteCurrent();
    const response = await putCloudClientState(client, [{
      namespace: amsgStateNamespace(charId),
      key: AMSG_CHAT_PRESENCE_KEY,
      value: JSON.stringify(presence),
      // 行的版本号走水位，而不是 presence.activeAt：worker 读的是 value 里那个
      // activeAt（45s TTL 判活跃），版本号只管「这一行能不能盖上去」，两者不是一回事。
      updatedAt: stampStateUpdatedAt(),
    }]);
    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '上传活跃会话租约失败。'));
    }
  },

  // 满血同步：把一批角色的最新 fire_pack 合批上传（amsgStateSync 打脏后合批调用）。条目多时
  // 按单批上限切开、同时发出：iOS 切后台只有几秒存活窗口，多角色不能排队一批批等。
  // 这里只是拿最新聊天状态去刷新云端那份，失败由调用方 warn（沿用上一份，上下文旧一点）。
  async syncCharFirePacks(items: Array<{
    char: CharacterProfile;
    config: ActiveMsg2CharacterConfig;
    userProfile: UserProfile;
    groups: GroupProfile[];
    realtimeConfig?: RealtimeConfig;
    /** 队列快照的授权仍有效；必须在真正发送前再次确认。 */
    isCurrent?: () => boolean;
  }>): Promise<void> {
    const assertWriteCurrent = captureCloudWriteCheck(items.map(item => item.char.id));
    if (!items.length) return;
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    assertWriteCurrent();
    const now = stampStateUpdatedAt();
    // 表情包全库与角色无关，整批读一次就够——放在循环里的话 N 个角色要跑 2N 次全表
    // getAll（表情记录带图片数据），拿回来的还是同一份。
    const emojiLibrary = await readEmojiLibrary();
    const entries = [];
    // 逐个串行：并发跑会同时开 N 个 IDB 事务，容易撞上 IndexedDB 连接风暴（写失败、确认超时）。
    for (const item of items) {
      if (item.isCurrent?.() === false) continue;
      const firePack = await buildFirePack(
        item.char, item.userProfile, item.groups, item.realtimeConfig, emojiLibrary, { forCloud: true },
      );
      // 大值由 amsg-server 2.6.0-next.4+ 在 worker 存储层透明分块，整条直传，
      // 内容一个字不裁；老 worker 拒超限条目 → 设置页 capabilities 探测亮牌。
      entries.push(...(await buildCharStateEntries(item.char, firePack, now)));
    }
    const authorizedNamespaces = new Set(items.filter(item => item.isCurrent?.() !== false).map(item => amsgStateNamespace(item.char.id)));
    const authorizedEntries = entries.filter(entry => authorizedNamespaces.has(entry.namespace));
    if (!authorizedEntries.length) return;
    const batches = chunkClientStateEntries(authorizedEntries);
    const results = await Promise.allSettled(batches.map(async (batch) => {
      const response = await putCloudClientState(client, batch);
      if (!response?.success) {
        throw new Error(formatAmsgServerError(response, '上传云端状态失败。'));
      }
      // amsg-server 2.6.0-next.4+ 局部失败语义：单个坏条目只拒自己，不连坐同批。
      // 被拒的条目点名 warn 出来（该角色沿用上一份 fire_pack，其余角色不受影响）。
      const rejected = (response as { data?: { rejected?: Array<{ namespace: string; key: string; message?: string }> } })
        .data?.rejected;
      if (rejected && rejected.length > 0) {
        console.warn(
          `${ACTIVE_MSG_RUNTIME_HEADER} 云端状态部分条目被拒（对应角色沿用上一份 fire_pack）`,
          rejected.map((r) => `${r.namespace}/${r.key}: ${formatAmsgErrorObject(r) || 'rejected'}`),
        );
      }
      // amsg-server 2.6.0-next.15 起服务端按 updatedAt 做条件写（旧不盖新）。被拦有两种
      // 成因，长得一模一样：云端确实有更新的一份（多设备 / 多标签页竞写），或者云端那行
      // 的时间戳落在了未来（设备时钟被改过，见 amsgStateClock）。后者不管的话，这个角色
      // 的云端上下文会一直停在旧版本、主动消息一直拿旧上下文说话，而这条路上除了这行 log
      // 没有任何动静——比即时对话那条明着报 409 的还难发现。
      //
      // 对齐水位就够了，这一轮不重传：fire_pack 每轮聊天都是全量重建的，下一次打脏同步
      // 带着更新的内容盖过去，比现在拿这份已经被判成「旧」的包硬挤进去更有道理。
      const skipped = (response as { data?: { skippedEntries?: Array<{ namespace: string; key: string }> } })
        .data?.skippedEntries;
      if (skipped && skipped.length > 0) {
        console.warn(
          `${ACTIVE_MSG_RUNTIME_HEADER} 云端已有更新的一份，这批条目被条件写拦下`,
          skipped.map((s) => `${s.namespace}/${s.key}`),
        );
        await alignStateClockWithRemote(client, [...new Set(skipped.map((s) => s.namespace))]);
      }
      const notApplied = new Set([
        ...(rejected ?? []).map(r => `${r.namespace}/${r.key}`),
        ...(skipped ?? []).map(s => `${s.namespace}/${s.key}`),
      ]);
      ackStoppedReplyReceipts(batch.filter(e => !notApplied.has(`${e.namespace}/${e.key}`)));
    }));
    const failures = results.flatMap((result, index) => (result.status === 'rejected' ? [{ index, reason: result.reason }] : []));
    if (failures.length > 0) {
      // 抛出去的只有第一个，其余的原因只有这里留得下来。
      if (failures.length > 1) {
        for (const { index, reason } of failures) {
          console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 云端状态第 ${index + 1}/${batches.length} 批上传失败`,
            [...new Set(batches[index].map(entry => entry.namespace))], reason);
        }
      }
      throw failures[0].reason;
    }
    // 同步已经落定，顺路把这几个角色的存量空壳清一遍（每角色一次，失败只 warn）。
    await sweepSidechannelShells(client, items.filter(item => item.isCurrent?.() !== false).map(item => item.char.id));
  },

  async syncToolConfig(
    realtimeConfig: RealtimeConfig | undefined,
    options?: { updatedAt: number },
  ): Promise<void> {
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    const entry = await buildToolConfigEntry(realtimeConfig, options?.updatedAt ?? stampStateUpdatedAt());
    const response = await putCloudClientState(client, [entry]);
    const [outcome] = classifyClientStateWrite([entry], response);
    if (outcome?.status === 'applied') return;
    if (outcome?.status === 'conflict') {
      // 只为下一次明确保存校时；这份已被拒的快照不自动换一个更高版本覆盖远端。
      await alignStateClockWithRemote(client, [entry.namespace]);
      throw Object.assign(new Error('云端工具配置已有更新，本次修改尚未同步。请核对配置后重新保存。'), {
        code: 'TOOL_CONFIG_CONFLICT',
      });
    }
    throw Object.assign(
      new Error(formatAmsgErrorObject(outcome?.error) || formatAmsgServerError(response, '工具配置写入未确认，请稍后重试。')),
      { code: 'TOOL_CONFIG_SYNC_UNCONFIRMED' },
    );
  },

  // worker 特性探测（amsg-server 2.6.0-next.4+ 的 GET /capabilities）。
  // 老部署没有这个端点 → null。设置页用它亮「worker 需要重新粘贴部署」的牌子，
  // 防止版本落后时新特性静默降级、用户以为功能坏了。不需要 init（无加密参与）。
  /**
   * 这台 worker 现在**真的跑得动**即时对话吗（即时对话的唯一版本门槛）。
   *
   * 认的是 `GET /config-check` 里的 `instantTick`——运行时到底有没有 INSTANT_TICK 绑定，
   * 外加 `instantBackground`（这份代码在后台投递 instant 任务，老 bundle 会在请求里当场跑完）。
   * 不认 `instantChat`（那只说明代码里有这条路由）也不认版本号，因为这三样会分家：
   * 自更新由用户那台 Worker 上的**旧代码**执行，旧代码不认识 Durable Object，所以更新完
   * 第一下常常是「代码新了、版本号也对上了、绑定却没接上」，这条路只能回 503。看版本号
   * 的话前端会一边说「已经是最新版」一边发一条挂一条。
   *
   * 「探不到」和「问到了、答案是不行」是两回事，只有后者才写进存量——详见
   * InstantChatProbeOutcome 那段注释。返回值是**探完之后生效的存量**（探不到时
   * 就是探测前那份），调用方只想要一个「现在能不能上云」时用这个签名即可；要分辨
   * 这次到底问没问到，用 probeInstantChatSupportDetailed。
   *
   * 结论顺手存进全局配置（`instantChatSupported`）：真正拦下这一轮的是发消息那条路上的
   * resolveInstantChatReadiness，而它只认这份存量（外加存量为 false 时的一次现探）。
   */
  async probeInstantChatSupport(options?: { timeoutMs?: number; share?: boolean }): Promise<boolean> {
    return (await this.probeInstantChatSupportDetailed(options)).supported === true;
  },

  /**
   * 同上，但把「这次到底问到了什么」一并交出来。发消息路上的重探要靠它区分
   * 「确认跑不动」（该提示去更新 Worker）和「这一刻连不上」（多半是网络，等会儿自己好）。
   *
   * timeoutMs：给现探用的护栏。握手时那次不传（不阻塞任何人），发消息路上那次必须传，
   * 否则一条连不上的线路会把用户按在发送键上干等。
   *
   * share：跟同一小会儿里的其它探测合用一次请求，见 readWorkerEndpoint。
   */
  async probeInstantChatSupportDetailed(options?: { timeoutMs?: number; share?: boolean }): Promise<InstantChatProbeResult> {
    let previous: boolean | undefined;
    try {
      previous = (await ActiveMsgStore.getGlobalConfig()).instantChatSupported;
    } catch {
      previous = undefined;
    }
    let outcome: InstantChatProbeOutcome = 'unknown';
    try {
      const config = await ensureWorkerReady();
      let signal: AbortSignal | undefined;
      const timeoutMs = options?.timeoutMs;
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (typeof timeoutMs === 'number' && timeoutMs > 0 && typeof AbortController !== 'undefined') {
        const controller = new AbortController();
        signal = controller.signal;
        timer = setTimeout(() => controller.abort(), timeoutMs);
      }
      try {
        const { status, body } = await readWorkerEndpoint('config-check', config, '即时对话能力探测', { share: options?.share, signal });
        // 只有「200 + 这份 JSON 自称成功」才算问到了答案。401（密钥没填对）、5xx、
        // 中间设备塞回来的网关页……说明的都是「这条线路/这份配置有问题」，而不是
        // 「那台 Worker 跑不动即时对话」，一律留在 unknown。
        if (status === 200 && body?.success === true) {
          // instantBackground：这份代码在后台投递 instant 任务。老 bundle 没有它，会在请求里
          // 当场跑完即时对话的任务，这条路就不能往那里发。
          outcome = body?.data?.instantTick === true && body?.data?.instantBackground === true
            ? 'supported' : 'unsupported';
          await rememberWorkerBundleVersion(body, config.workerUrl);
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      // 网络异常 / 超时 / 中止：同上，不是答案。
      outcome = 'unknown';
    }
    // 探不到就什么都不写：存量保持原样。这一句就是「一次抖动 ≠ 长期降级」的全部。
    if (outcome === 'unknown') return { outcome, supported: previous };
    const supported = outcome === 'supported';
    try {
      await ActiveMsgStore.saveGlobalConfig({ instantChatSupported: supported });
    } catch (error) {
      // 存不下只是这一轮的判断留不到下次，探测结论本身照常返回。
      console.warn('[AmsgInstantChat] 能力探测结果没存下来（下次发消息按上一次的存量判断）', error);
    }
    return { outcome, supported };
  },

  /**
   * 一次 GET /capabilities，把按特性位存的几个结论一起刷新进全局配置：
   *   llmCredentialsSupported     'llm-credentials'      凭据存表、任务带引用（见 isLlmCredentialsReady）
   *   clientStateDeleteSupported  'client-state-delete'  PUT /client-state 认 value: null 删行（见 isClientStateDeleteReady）
   *
   * 之后排程 / 即时对话 / 清云端状态各条路都只读那份存量——路上不做逐次预检，
   * 那等于给每条消息加一次 RTT。握手时（initializeClient）和「重新连接并验证」各探一次。
   *
   * 探不到（老 worker 没这个端点、网络不通）一律 false：老路在哪台 worker 上都能跑。
   *
   * 整份特性位也连同地址存一份（workerFeatures），并交给当前这条连接，SDK 就不用自己再问一次；
   * 下次冷启动建连接时直接带上。这一份只在问到时更新：压缩判错了有各条路自己的重发兜着，
   * 为一次网络抖动关掉反而白多传。
   */
  async probeWorkerFeatures(): Promise<{ llmCredentialsSupported: boolean; clientStateDeleteSupported: boolean }> {
    let features: string[] | null = null;
    let config: ActiveMsg2GlobalConfig | undefined;
    const entry = cachedClientEntry;
    try {
      config = await ensureWorkerReady();
      features = (await createClient(config).getCapabilities())?.features ?? null;
    } catch {
      features = null;
    }
    if (features && config && entry?.key === workerConnectionKey(config)) {
      const known = features;
      void entry.promise.then((client) => client.setServerFeatures(known)).catch(() => {});
    }
    const flags = {
      llmCredentialsSupported: supportsLlmCredentials(features),
      clientStateDeleteSupported: supportsClientStateDelete(features),
    };
    try {
      await ActiveMsgStore.saveGlobalConfig({
        ...flags,
        ...(features && config ? { workerFeatures: { url: config.workerUrl, features } } : {}),
      });
    } catch (error) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 能力探测结果没存下来（下次按上一次的存量判断）`, error);
    }
    return flags;
  },

  /** 这台 worker 支不支持 credRefs（只关心凭据那一位的入口；探测本身见 probeWorkerFeatures）。 */
  async probeLlmCredentialsSupport(): Promise<boolean> {
    return (await this.probeWorkerFeatures()).llmCredentialsSupported;
  },

  /**
   * 把几行凭据登记到云端（只传真的变了的那些）。排程 / 即时对话之前调，失败就抛，
   * 让那一轮明确失败——建了一条引用着不存在凭据的任务，到点只会白白失败几轮。
   */
  async putLlmCredentials(rows: LlmCredentialRow[], options?: { force?: boolean }): Promise<number> {
    return putLlmCredentialRows(rows, options ?? {});
  },

  /**
   * 列出云端 client_state 里有哪些命名空间，各占多少。给「云端数据」清点用。
   *
   * 这是唯一一条能发现「本地已经没有、云端只剩一份上下文」的角色的线索：任务表和凭据
   * 表都问不到它们（还没创建过任务或凭据行），而角色命名空间在 worker 侧没有 TTL，
   * 不主动去看就永远不知道它在那儿。
   *
   * 要用户那台 worker 更新到带 `client-state-namespaces` 的版本。老 worker 上那条路由
   * 不存在，直接问会拿到一句没法解释的 404——所以先问 capabilities，缺能力时抛一句
   * 说得清的话，界面照它提示「更新 Worker 之后清单会更全」。
   *
   * 这一趟要在 worker 上按用户扫一遍 client_state，所以只在用户点开清点界面时调，
   * 别塞进体检或者任何定时路径（每分钟白扫一遍 D1 就是 rows read 被扫穿的来由）。
   */
  async listCloudNamespaces(): Promise<Array<{
    namespace: string; entryCount: number; byteSize: number; updatedAt: number | null;
  }>> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    const features = await this.getCapabilities().then((c) => c?.features ?? null).catch(() => null);
    if (!features?.includes('client-state-namespaces')) {
      throw new Error('该 Worker 尚不支持列出云端命名空间，更新 Worker 后清单会更完整。');
    }
    const response = await fetchWithAuth('client-state/namespaces', config, {
      method: 'GET',
      headers: encryptedReadHeaders(),
    }, '读取云端命名空间清单');
    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '读取云端命名空间清单失败。'));
    }
    const payload = await client.decryptPayload(response.data) as {
      namespaces?: Array<{ namespace?: unknown; entryCount?: unknown; byteSize?: unknown; updatedAt?: unknown }>;
    };
    return (payload?.namespaces ?? [])
      .filter((row): row is { namespace: string } & Record<string, unknown> => typeof row?.namespace === 'string' && !!row.namespace)
      .map((row) => ({
        namespace: row.namespace,
        entryCount: Number(row.entryCount ?? 0) || 0,
        byteSize: Number(row.byteSize ?? 0) || 0,
        updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : null,
      }));
  },

  /**
   * 列出云端登记着哪些凭据行。上游只回 credId 和更新时间，**不回凭据本体**。
   *
   * credId 的形状是 `char:<charId>/<用途>`，角色身份就编在这个字符串里——所以这是眼下
   * 唯一一个「不靠本地记录，直接问云端还记着哪些角色」的口子。任务表那边角色 id 埋在
   * 密文里，要把全部任务拉回来逐条解密才看得见；client_state 则要等用户那台 worker
   * 更新到带命名空间清单的那一版。
   */
  async listLlmCredentials(): Promise<Array<{ credId: string; updatedAt?: number }>> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    const response = await client.listLlmCredentials();
    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '读取云端凭据清单失败。'));
    }
    const rows = (response.data as { credentials?: Array<{ credId?: unknown; updatedAt?: unknown }> })?.credentials ?? [];
    return rows
      .filter((row): row is { credId: string; updatedAt?: number } => typeof row?.credId === 'string' && !!row.credId)
      .map((row) => ({ credId: row.credId, updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : undefined }));
  },

  /**
   * 删掉云端登记的凭据行。`credIds` 删指定几行（删角色时清它名下的），
   * `all` 全删（「清空云端数据」）。本地指纹底账同步划掉，不然下次「没变过」会拦住重传。
   */
  async deleteLlmCredentials(
    opts: { credIds?: string[]; all?: boolean },
    options?: { allowWhenDisabled?: boolean },
  ): Promise<number> {
    const config = await ensureWorkerReady({ allowWhenDisabled: options?.allowWhenDisabled });
    const client = await initializeClient(config);
    const remove = () => client.deleteLlmCredentials(opts);
    const response = await (opts.all ? wipeAfterCloudWrites(remove) : remove());
    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '删除 LLM 凭据失败。'));
    }
    if (opts.all) forgetAllCredIds();
    else forgetCredIds(opts.credIds ?? []);
    return Number(response.data?.deleted ?? 0);
  },

  /**
   * 用户那台 Worker 上跑的后端代码是不是最新的。
   *
   * 比的是 `GET /config-check` 报的 workerVersion 和本 App 编译进来的
   * AMSG_WORKER_VERSION——两者同源（都出自 utils/amsgWorkerVersion.ts），所以只要不相等
   * 就是「那台 Worker 贴的是旧 bundle」。
   *
   * 三种拿不到结论的情况分开表态，因为界面上该说的话不一样：
   *   - Worker 报的版本比 App 认的还新 → ahead（App 是缓存的旧构建，该刷新页面，不该动 Worker）；
   *   - 老 bundle 根本不报这个字段 → outdated（它确实旧，只是旧到还不会自报家门）；
   *   - 网络不通 / 还没连上 → unknown（别在用户断网时催他更新）。
   *
   * share：跟同一小会儿里的其它探测合用一次请求，见 readWorkerEndpoint。
   */
  async probeWorkerVersion(options?: { timeoutMs?: number; share?: boolean }): Promise<AmsgWorkerVersionProbe> {
    const expected = AMSG_BUNDLE_VERSION;
    // timeoutMs：发消息路上现探时用的护栏（见 resolveInstantChatReadiness 的 ensureBundleVersion），
    // 超时按 unknown 处理。设置页那次不传。
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const config = await ensureWorkerReady();
      let signal: AbortSignal | undefined;
      const timeoutMs = options?.timeoutMs;
      if (typeof timeoutMs === 'number' && timeoutMs > 0 && typeof AbortController !== 'undefined') {
        const controller = new AbortController();
        signal = controller.signal;
        timer = setTimeout(() => controller.abort(), timeoutMs);
      }
      const { status, body } = await readWorkerEndpoint('config-check', config, '后端版本探测', { share: options?.share, signal });
      if (status !== 200 || body?.success !== true) return { state: 'unknown', deployed: null, expected, autoUpdate: null, channel: null };
      await rememberWorkerBundleVersion(body, config.workerUrl);
      const deployed = typeof body?.data?.workerVersion === 'string' ? body.data.workerVersion : null;
      const autoUpdate = parseSelfUpdateReport(body?.data?.selfUpdate);
      const channel = parseAmsgBundleChannel(body?.data?.bundleChannel);
      if (!deployed) return { state: 'outdated', deployed: null, expected, autoUpdate, channel };
      if (deployed === expected) return { state: 'current', deployed, expected, autoUpdate, channel };
      const order = compareBundleVersions(deployed, expected);
      return { state: order !== null && order > 0 ? 'ahead' : 'outdated', deployed, expected, autoUpdate, channel };
    } catch {
      return { state: 'unknown', deployed: null, expected, autoUpdate: null, channel: null };
    } finally {
      if (timer) clearTimeout(timer);
    }
  },

  /**
   * 让后端自己看一眼该不该更新（`POST /self-update/check`，见 worker/amsg/src/autoUpdate.ts）。
   *
   * App 冷启动时顺手发的（见 utils/amsgAutoUpdateTrigger.ts：版本对不上时走的是 selfUpdateWorker，
   * 这条只在版本对得上、想让它按指纹再看一眼时用）。只是按一下门铃——worker 回 202 就走人，检查在它那边后台跑，节流也在它那边；结果记进
   * 它的诊断表，设置页从 probeWorkerVersion 的 autoUpdate 里读。
   *
   *   - 'accepted'：worker 收下了（真查不查看它自己的节流）；
   *   - 'unsupported'：旧版 worker 没这条路（404），或没配 CF_API_TOKEN、没设共享密钥；
   *   - 'failed'：没连上或别的错。
   */
  async requestWorkerUpdateCheck(): Promise<'accepted' | 'unsupported' | 'failed'> {
    try {
      const config = await ensureWorkerReady();
      const { status, body } = await fetchWithAuthRaw('self-update/check', config, { method: 'POST' }, '后端更新检查');
      if (status === 202 && body?.success === true) return 'accepted';
      if (status === 404 || body?.error?.code === 'NOT_FOUND') return 'unsupported';
      const code = body?.error?.code;
      if (code === 'CF_TOKEN_MISSING' || code === 'SERVER_TOKEN_REQUIRED') return 'unsupported';
      return 'failed';
    } catch {
      return 'failed';
    }
  },

  /**
   * 让后端自己更新到最新版本。
   *
   * 这活儿只能由 worker 自己干：api.cloudflare.com 不返回 CORS 头，浏览器直接调一律被拦。
   * 所以这里只是按一下开关，取代码、校验、覆盖都发生在 worker 那一侧（见 worker/amsg/src/selfUpdate.ts）。
   *
   * 更新成功那一刻代码就换了，但本次响应仍由旧代码发出——所以这个方法拿到的是「旧代码
   * 报告更新已完成」，不是新代码的自我介绍。想确认新版本真跑起来了，看返回的 bundleHash。
   *
   * 一律带上通道（默认是这份前端自己的）：Worker 跟着正在用的前端走，前后端才配得上对
   * （docs/canary-channel.md）。不认通道的老 Worker 会忽略它，照旧装正式版。
   */
  async selfUpdateWorker(channel: AmsgBundleChannel = RELEASE_CHANNEL): Promise<AmsgSelfUpdateResult> {
    const config = await ensureWorkerReady();
    const { status, body } = await fetchWithAuthRaw('self-update', config, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel }),
    }, '后端自更新');

    // 旧 worker 没有这个端点。它可能回 404，也可能被上游当成未知路由回一段自己的 JSON，
    // 两种都归到「不支持」——让面板去说「先用老办法更新一次」，而不是报一个看不懂的错。
    if (status === 404 || body?.error?.code === 'NOT_FOUND') {
      return {
        ok: false,
        supported: false,
        message: '该 Worker 仍为旧版本，不支持自动更新。请先按原有方式更新一次，之后即可在此处更新。',
      };
    }
    if (status === 200 && body?.success === true) {
      const data = body.data ?? {};
      // 地址没变、bundle 换了，而「认不认识后台任务」这个结论是按地址缓存的。不作废的话
      // 用户刚把后端升上去，接下来这几分钟每一轮消化还是照着升级前那句「不支持」在前台
      // 跑那一两分钟的整理，页面一关就死。
      forgetBackgroundJobProbe();
      // Both startup auto-update and the Settings button use this path. Refresh
      // capabilities without a new handshake; a rollout still in progress is
      // checked again by requireAnthropicWorker before its next native request.
      await this.probeInstantChatSupportDetailed({ timeoutMs: 5000 });
      void this.probeWorkerFeatures();
      return {
        ok: true,
        supported: true,
        message: typeof data.message === 'string' ? data.message : '已更新到最新版本。',
        bundleHash: typeof data.bundleHash === 'string' ? data.bundleHash : undefined,
      };
    }
    return {
      ok: false,
      supported: true,
      message: explainCfTokenRejection(formatAmsgServerError(body, `更新失败（HTTP ${status}）。`)),
      code: typeof body?.error?.code === 'string' ? body.error.code : undefined,
    };
  },

  /**
   * 问一下这台 Worker 的定时触发（cron trigger）现在开着没有。
   *
   * 回 null 表示问不到：旧版 Worker 没有这个端点（404）、没填地址、或者这一次没连上。
   * 三种都按「不支持」处理——设置页不显示那个按钮，也不报错。
   */
  async getCronTriggerState(
    options?: { allowWhenDisabled?: boolean; timeoutMs?: number; throwOnNetworkError?: boolean; share?: boolean },
  ): Promise<AmsgCronTriggerState | null> {
    try {
      const config = await ensureWorkerReady({ allowWhenDisabled: options?.allowWhenDisabled });
      const signal = typeof options?.timeoutMs === 'number' && options.timeoutMs > 0 && typeof AbortSignal?.timeout === 'function'
        ? AbortSignal.timeout(options.timeoutMs)
        : undefined;
      const { status, body } = await readWorkerEndpoint('cron-trigger', config, '后台任务状态', { share: options?.share, signal });
      // 旧 worker 没有这个端点：可能回 404，也可能被上游当成未知路由回一段自己的 JSON。
      if (status === 404 || body?.error?.code === 'NOT_FOUND') return null;
      if (options?.throwOnNetworkError && status >= 500) {
        throw new Error(`HTTP ${status}`);
      }
      if (status === 200 && body?.success === true) {
        const data = body.data ?? {};
        if (data.supported === true && typeof data.enabled === 'boolean') {
          return { supported: true, enabled: data.enabled };
        }
        return {
          supported: false,
          code: typeof data.code === 'string' ? data.code : undefined,
          message: typeof data.message === 'string' ? data.message : undefined,
        };
      }
      return {
        supported: false,
        code: typeof body?.error?.code === 'string' ? body.error.code : undefined,
        message: formatAmsgServerError(body, `HTTP ${status}`),
      };
    } catch (error) {
      if (options?.throwOnNetworkError) throw error;
      return null;
    }
  },

  /**
   * 暂停（false）或恢复（true）后台任务：让 Worker 摘掉或加回自己的 cron trigger。
   *
   * 暂停期间到点的任务不发。恢复后按每条晚到多久处理：上游 amsg-server 的过期判定（STALE_AFTER_MS，60 分钟）之内补发，超过的一次性任务作废、
   * 重复任务跳到下一次；每个角色每跳只走一条，攒多了要几分钟才清完。
   * 成功和失败都带一句能直接显示的话；code 是 worker 报的代号，缺 CF_API_TOKEN 时
   * 面板据此露出补钥匙那一块。网络层面的失败照常抛（跟 selfUpdateWorker 一样），调用方兜。
   */
  async setCronTriggerEnabled(
    enabled: boolean,
    options?: { allowWhenDisabled?: boolean; timeoutMs?: number; source?: 'manual' | 'master' },
  ): Promise<{ ok: boolean; message: string; code?: string }> {
    const config = await ensureWorkerReady({ allowWhenDisabled: options?.allowWhenDisabled });
    const signal = typeof options?.timeoutMs === 'number' && options.timeoutMs > 0 && typeof AbortSignal?.timeout === 'function'
      ? AbortSignal.timeout(options.timeoutMs)
      : undefined;
    const { status, body } = await fetchWithAuthRaw(
      'cron-trigger',
      config,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled }),
        ...(signal ? { signal } : {}),
      },
      enabled ? '恢复后台任务' : '暂停后台任务',
    ).finally(() => sharedWorkerReads.delete('cron-trigger')); // 开关可能已经变了，之前问到的状态作废
    if (status === 404 || body?.error?.code === 'NOT_FOUND') {
      return {
        ok: false,
        code: 'NOT_FOUND',
        message: '该 Worker 仍为旧版本，不支持暂停后台任务。请先点击「更新 Worker」，之后即可在此处操作。',
      };
    }
    if (status === 200 && body?.success === true) {
      if (enabled) {
        writeManualPausedCron(false);
        writeMasterPausedCron(false);
      } else if (options?.source !== 'master') {
        writeManualPausedCron(true);
        writeMasterPausedCron(false);
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(AMSG_CRON_TRIGGER_EVENT, { detail: { enabled } }));
      }
      return {
        ok: true,
        message: enabled
          ? '后台任务已恢复。延迟一小时以内的消息将从下一分钟起陆续补发，更早的已作废。'
          : '后台任务已暂停，到点的消息不会发送。恢复后仅补发延迟一小时以内的。',
      };
    }
    return {
      ok: false,
      message: explainCfTokenRejection(formatAmsgServerError(body, `${enabled ? '恢复' : '暂停'}失败（HTTP ${status}）。`)),
      code: typeof body?.error?.code === 'string' ? body.error.code : undefined,
    };
  },

  async getCapabilities(): Promise<{ serverVersion: string; features: string[] } | null> {
    const globalConfig = await ensureWorkerReady();
    const client = createClient(globalConfig);
    return client.getCapabilities();
  },

  /** 一次管理会话固定连接；界面直接使用上游的完整清单与持久清理操作。 */
  async openCloudDataSession() {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    return createCloudDataSession(client, { workerUrl: config.workerUrl, userId: config.userId }, {
      onRestored: async state => {
        invalidateCloudOwnerWrites(state.owner);
        if (state.owner.type === 'character') (await import('./amsgStateSync')).discardAmsgPendingState(state.owner.id);
        rememberCloudOwnerGeneration(config, state.owner, state.generation);
        forgetAllCredIds();
        expireLifeReminderMarks();
        invalidateClientCache();
      },
      onCleanupStarted: async operation => {
        forgetAllCredIds();
        expireLifeReminderMarks();
        if (operation.mode === 'retire-owner' && operation.owner?.type === 'character') {
          invalidateCloudOwnerWrites(operation.owner);
          (await import('./amsgStateSync')).discardAmsgPendingState(operation.owner.id);
        }
      },
    });
  },

  /**
   * 逐条 PUT update-message，返回成功数与失败的 uuid。
   * TASK_NOT_FOUND / TASK_ALREADY_COMPLETED 不算失败——远端已经没有 / 已完结的
   * 任务本来就没有「刷新」可言，正是不需要动的那一侧。单条失败继续跑完其余的
   * （口径同 cancelAllTasksForChar：一条网络抖动不该拖累剩下的任务）。
   */
  async updatePendingTasksRemote(
    taskUuids: string[],
    updates: Record<string, unknown>,
  ): Promise<{ updated: number; failed: string[]; updatedAt?: string; credentialMissing?: true }> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    let updated = 0;
    const failed: string[] = [];
    /** 最后一条写成功之后，云端那一行的更新时刻。 */
    let updatedAt: string | undefined;
    /** 有任务因为引用的凭据行在云端不存在而被拒。 */
    let credentialMissing = false;
    for (const uuid of taskUuids) {
      try {
        const response = await client.updateMessage(uuid, { ...updates });
        const code = response?.error?.code;
        if (response?.success) {
          updated += 1;
          updatedAt = response.data?.updatedAt;
        } else if (code !== 'TASK_NOT_FOUND' && code !== 'TASK_ALREADY_COMPLETED') {
          failed.push(uuid);
          if (code === 'CREDENTIAL_NOT_FOUND') credentialMissing = true;
        }
      } catch {
        failed.push(uuid);
      }
    }
    return { updated, failed, updatedAt, ...(credentialMissing ? { credentialMissing } : {}) };
  },

  /**
   * 单角色版凭据刷新：面板保存后用。
   * 面板手里就有最新的角色级配置（onSave 落库是异步的，读 DB 会拿到旧的），
   * 所以这里让调用方把 config 和要刷的任务清单直接传进来；fixed 在这里再滤一遍，
   * 传错也不至于给固定消息塞凭据。
   */
  async refreshCharPendingAiTaskCredentials(params: {
    char: CharacterProfile;
    config: ActiveMsg2CharacterConfig;
    apiConfig: APIConfig;
    tasks: ActiveMsg2TaskRecord[];
    /** 全局刷新已读过列表时复用，避免每个角色再读一遍。 */
    remoteTasks?: any[];
    /** 启动补传：云端那一行还是本机上次写成的样子，就不再写一遍（见 amsgTaskRefreshMarks）。 */
    onlyIfChanged?: boolean;
  }): Promise<{
    status: 'no-tasks' | 'ok' | 'partial';
    updated: number;
    failed: number;
  }> {
    const aiTaskUuids = params.tasks
      .filter((t) => t.mode !== 'fixed')
      .map((t) => t.taskUuid);
    if (aiTaskUuids.length === 0) return { status: 'no-tasks', updated: 0, failed: 0 };

    const inlineUpdates = resolveTaskCredentialUpdates(params.char, params.config, params.apiConfig);
    // 补刷多半由后台触发，只跳过、不弹卡；真要发内容时由发送的那条路去问。
    const chatUrl = String(inlineUpdates.apiUrl || '');
    if (!hasProviderConsent(chatUrl)) throw new ProviderConsentDeclinedError(providerHostOf(chatUrl)!);
    await requireAnthropicWorker([String(inlineUpdates.apiUrl || '')]);
    const remoteTasks = params.remoteTasks ?? await this.listAllTasks();
    const remoteByUuid = new Map(remoteTasks.map((task) => [task.uuid, task]));
    const credRow = buildCharChatCredRow(params.char, params.config, params.apiConfig)!;
    // 角色开着情绪评估时顺手补上 emotion 引用：任务排下之后才打开评估的，下次到点也能评估。
    let emotionRow = hasCloudEmotionEval(params.char)
      ? buildCharEmotionCredRow(params.char.id, params.apiConfig.emotionApi, params.apiConfig)
      : null;
    // 情绪评估那家没同意时照常刷新聊天凭据，任务上的 emotion 引用要摘掉：那一行不会再上传，
    // 引用着不存在的行，云端会拒收整条更新。
    const emotionDeclined = !!emotionRow && !hasProviderConsent(emotionRow.value.apiUrl);
    if (emotionDeclined) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 未同意情绪评估的服务商，定时任务不带情绪评估凭据`, params.char.id);
      emotionRow = null;
    }
    // 引用任务不能写内联凭据；先确保主 API 行存在，再改 chat 引用。其它 purpose 原样保留。
    if (aiTaskUuids.some((uuid) => remoteByUuid.get(uuid)?.credRefs?.chat)) {
      await this.putLlmCredentials(emotionRow ? [credRow, emotionRow] : [credRow]);
    }
    // 模型参数跟凭据一起刷：任务行里冻的是排程那一刻的值，改了温度之后下一次到点就该用新的。
    const llmUpdates = resolveTaskLlmParamUpdates(params.char, resolveApiConfig(params.char, params.config, params.apiConfig));
    let updated = 0;
    let failed = 0;
    for (const uuid of aiTaskUuids) {
      const remote = remoteByUuid.get(uuid);
      const refs = remote?.credRefs;
      const { emotion: staleEmotionRef, ...refsWithoutEmotion } = refs ?? {};
      let updates: Record<string, unknown> = refs?.chat
        ? {
            credRefs: {
              ...(emotionDeclined ? refsWithoutEmotion : refs),
              chat: credRow.credId,
              ...(emotionRow ? { emotion: emotionRow.credId } : {}),
            },
            ...llmUpdates,
          }
        : { ...inlineUpdates, ...llmUpdates };
      if (params.onlyIfChanged && refs?.chat && isTaskRefreshCurrent(uuid, remote.updatedAt, updates)) continue;
      let result = await this.updatePendingTasksRemote([uuid], updates);
      // 情绪评估已关闭、任务还挂着旧引用时，那一行可能已随整套凭据清掉（撤回同意会整套清），
      // 云端会回凭据不存在。去掉这个用不上的引用再改一次；断网等其他失败照原样记失败。
      if (result.credentialMissing && refs?.chat && staleEmotionRef && !emotionRow && !emotionDeclined) {
        updates = { credRefs: { ...refsWithoutEmotion, chat: credRow.credId }, ...llmUpdates };
        result = await this.updatePendingTasksRemote([uuid], updates);
      }
      if (refs?.chat && result.updatedAt) rememberTaskRefresh(uuid, result.updatedAt, updates);
      updated += result.updated;
      failed += result.failed.length;
    }
    return { status: failed ? 'partial' : 'ok', updated, failed };
  },

  /**
   * 主 API 变更 / 启动时同步存量任务。远端列表补齐关闭页面期间角色自己排的任务；
   * 即时对话和后台作业各有自己的凭据生命周期，不在这里改它们的请求终值。
   *
   * onlyIfChanged 只给启动补传用；用户亲手保存的那条路不传，逐条照写。
   */
  async refreshApiCredentialsForPendingTasks(apiConfig: APIConfig, options: { onlyIfChanged?: boolean } = {}): Promise<{
    status: 'no-tasks' | 'ok' | 'partial';
    updated: number;
    failed: number;
  }> {
    const { allSpaceCharacters } = await import('./userSpaceCloudSettings');
    const characters = (await allSpaceCharacters()).filter(isAmsg2EnabledForChar);
    if (!characters.length) return { status: 'no-tasks', updated: 0, failed: 0 };
    const remoteTasks = await this.listAllTasks();
    pruneTaskRefreshMarks(remoteTasks.map((task) => task.uuid));
    let updated = 0;
    let failed = 0;
    let hasTasks = false;
    for (const char of characters) {
      const tasksByUuid = new Map(getPendingTasks(char.activeMsg2Config, Date.now())
        .filter((task) => task.mode !== 'fixed').map((task) => [task.taskUuid, task]));
      for (const remote of remoteTasks) {
        if (remote.charId !== char.id || remote.status !== 'pending') continue;
        if (remote.messageType !== 'auto' && remote.messageType !== 'prompted') continue;
        const rowClass = classifyTaskRow(remote);
        if (rowClass === 'instant-chat') {
          // 列表投影不带 metadata，从即时对话排出的旧自排任务也挂着 instant-chat；
          // 读 metadata 再分一次，不能改用户正在等待的那一轮即时回复。
          try {
            const globalConfig = await ensureWorkerReady();
            const response = await fetchWithAuth(`message?id=${encodeURIComponent(remote.uuid)}`, globalConfig, {
              method: 'GET',
              headers: encryptedReadHeaders(),
            }, '查询任务凭据');
            if (!response?.success) {
              const code = response?.error?.code;
              if (code === 'TASK_NOT_FOUND' || code === 'TASK_ALREADY_COMPLETED') continue;
              throw new Error(formatAmsgServerError(response, '读取任务失败'));
            }
            const client = await initializeClient(globalConfig);
            const metadata = (await client.decryptPayload(response.data))?.task?.metadata;
            if (classifyTaskRow({ ...remote, metadata }) !== 'scheduled') continue;
          } catch {
            failed += 1;
            continue;
          }
        } else if (rowClass !== 'scheduled' && remote.messageSubtype !== LIFE_REMINDER_SUBTYPE) continue;
        tasksByUuid.set(remote.uuid, { taskUuid: remote.uuid, mode: remote.messageType } as ActiveMsg2TaskRecord);
      }
      const tasks = [...tasksByUuid.values()];
      if (!tasks.length) continue;
      hasTasks = true;
      try {
        const result = await this.refreshCharPendingAiTaskCredentials({
          char, config: char.activeMsg2Config!, apiConfig, tasks, remoteTasks, onlyIfChanged: options.onlyIfChanged,
        });
        updated += result.updated;
        failed += result.failed;
      } catch (error) {
        // 用户没同意这家服务商，不是故障：跳过该角色，不计入失败，免得触发重试和报错。
        if (isProviderConsentDeclined(error)) {
          console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} ${error.message}，跳过该角色的任务凭据刷新`, char.id);
          continue;
        }
        console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 任务凭据同步失败，下次重试`, char.id, error);
        failed += tasks.length;
      }
    }
    return { status: failed ? 'partial' : hasTasks ? 'ok' : 'no-tasks', updated, failed };
  },

  /**
   * 角色资料改了之后，把跟着变的字段写回还会响的远端任务行（角色页保存的路径调）。
   *
   * **timeZone**：上游是按任务行里冻结的那份 tzId、以墙钟推进循环任务的下次触发时刻的
   * （tzId 缺省时才退回死加 24h）。fire_pack 里那份 tzId 每轮聊天都会重传，但它救不了
   * 任务行——不刷的话「每天 9:00」会一直按排程那天的时区走，角色改到纽约就成了当地晚上
   * 八九点，跨夏令时还会永久偏一小时；同一次 fire 里 prompt 用新时区、触发时刻用旧时区，
   * 两个钟直接打架。
   *
   * **contactName**：推送横幅标题「来自 X」。AI 模式的 fire 会从 tool_pack 取当前名字
   * （见 worker 的 onLLMOutput），但 fixed 模式不走 hooks，标题直接读任务行这一份。
   *
   * 范围是全部 pending 任务，**含 fixed**：固定文本的循环任务同样按墙钟推进、同样要弹
   * 横幅，所以不能沿用凭据刷新那边的 `mode !== 'fixed'` 过滤。
   *
   * fields 由调用方按「哪些真的变了」逐项开：任务行里存的可能是排程那一刻的快照，跟着
   * 别的操作顺手全刷的话，用户出差时保存一次配置就会把所有任务的时区悄悄挪走。
   */
  async refreshCharPendingTaskRow(
    char: CharacterProfile,
    fields: { timeZone?: boolean; contactName?: boolean },
  ): Promise<{
    status: 'no-tasks' | 'ok' | 'partial';
    updated: number;
    failed: number;
  }> {
    const updates: Record<string, unknown> = {};
    // 关掉自定义时区也走这里：那时该回落到设备时区，跟排程时的算法保持同一份。
    if (fields.timeZone) {
      updates.tzId = resolveCharTimeZone(char) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    // 上游要求非空字符串，空名字传上去会被打回 400。
    if (fields.contactName && char.name?.trim()) updates.contactName = char.name;
    if (Object.keys(updates).length === 0) return { status: 'no-tasks', updated: 0, failed: 0 };

    const uuids = getPendingTasks(char.activeMsg2Config, Date.now()).map((t) => t.taskUuid);
    if (uuids.length === 0) return { status: 'no-tasks', updated: 0, failed: 0 };
    if (!isAmsg2WorkerActive(await ensureGlobalReady())) {
      return { status: 'no-tasks', updated: 0, failed: 0 };
    }

    const { updated, failed } = await this.updatePendingTasksRemote(uuids, updates);
    return { status: failed.length ? 'partial' : 'ok', updated, failed: failed.length };
  },

  /**
   * 取回 worker 旁路存下的一份云端状态（push 装不下的大内容，见 amsgXhsSessionKey）。
   * 键不存在、或者内容已被取走清空，都返回 null 交调用方决定——不要在这里编一个空壳
   * 出来，那会让「数据还没取回」和「本来就没有」变成同一件事。
   */
  /** SDK 校验任务/轮次绑定并定点读取；读取不删除，重试与别的设备仍能消费。 */
  async readAttachment(ref: { version: 1; namespace: string; key: string; taskUuid: string; occurrenceMs: number; expiresAt: number }): Promise<string | null> {
    const globalConfig = await ensureWorkerReady();
    const client = await initializeClient(globalConfig);
    return withinTimeout(client.getAttachment(ref), ATTACHMENT_READ_TIMEOUT_MS);
  },

  async readClientStateValue(namespace: string, key: string): Promise<string | null> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    // 只要这一个键：同一个命名空间里还躺着几十 KB 的 fire_pack。老 Worker 不认 key 参数、
    // 照旧回整个命名空间，所以下面仍按 key 再挑一次。
    const response = await client.getClientState(namespace, { key });
    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '读取云端状态失败。'));
    }
    const entries = (response.data?.entries ?? []) as Array<{ key: string; value: string }>;
    const hit = entries.find((e) => e?.key === key);
    return hit?.value ? hit.value : null;
  },

  /**
   * 防穿帮闸最近一次拦下了哪次触发（没有记录 / 读不出来一律 null）。
   *
   * 闸跳过一次 fire 时不发任何 push，而远端那行任务照样被消费掉——客户端事后分不出
   * 「让路了」和「发出去但没收到」。这条记录就是 worker 留下的那句解释，面板照实说明。
   * 读失败按「没有记录」处理：这是一句锦上添花的说明，不该让面板打不开。
   */
  async readLastSkip(charId: string): Promise<AmsgLastSkip | null> {
    return (await this.readPanelStatus(charId)).lastSkip;
  },

  /**
   * 面板上那两句「近况」一次读齐：最近一次为什么没响（last_skip）、今天主动找了几次
   * （daily_sends）。按键各取各的，不碰同一个命名空间里几十 KB 的 fire_pack。读失败
   * 两样都按「没有」处理：这是锦上添花的说明，不该让面板打不开。
   */
  async readPanelStatus(charId: string): Promise<{
    lastSkip: AmsgLastSkip | null;
    dailySends: AmsgDailySends | null;
  }> {
    try {
      const namespace = amsgStateNamespace(charId);
      const [skipValue, sendsValue] = await Promise.all([
        this.readClientStateValue(namespace, AMSG_LAST_SKIP_KEY),
        this.readClientStateValue(namespace, AMSG_DAILY_SENDS_KEY),
      ]);
      return {
        lastSkip: skipValue ? parseLastSkip(skipValue) : null,
        dailySends: parseDailySends(sendsValue),
      };
    } catch {
      return { lastSkip: null, dailySends: null };
    }
  },

  /**
   * 把这个角色的「频率与额度」单独传上去（面板保存、关掉 2.0 时用）。
   *
   * 不等下一次 fire_pack 同步：那一份要「有待发任务、聊完一轮」才重传，用户改的上限会
   * 迟迟不生效。失败照抛，让面板告诉用户没同步上。
   */
  async putCharLimits(char: CharacterProfile): Promise<void> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    await putClientStateOrThrow(client, [buildLimitsEntry(char, stampStateUpdatedAt())], '同步主动频率设置');
  },

  /**
   * 往云端 client_state 的某个 namespace/key 上写一份内容（不存在就新建，已有就覆盖）。
   *
   * 云端状态的读写都从这个模块走：worker 地址、用户身份、鉴权初始化都在这里一处备齐，
   * 别处要写云端状态时调这个函数就行，不用自己再建一条连接。
   *
   * 写失败会抛错（内部带网络抖动重试），交调用方决定是重试还是放弃——静默吞掉的话
   * 云端留的就是上一份旧内容，而调用方以为自己已经写成功了。
   */
  async writeClientStateValue(namespace: string, key: string, value: string): Promise<void> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    await putClientStateOrThrow(
      client,
      [{ namespace, key, value, updatedAt: stampStateUpdatedAt() }],
      '写入云端状态',
    );
  },

  /**
   * 取回落库后把云端那一行清掉，腾回 D1 空间。按 worker 的能力位分两条路：
   *   - worker 认删行（isClientStateDeleteReady）：发 `value: null`，整行连大值的切片
   *     一起删掉。即时对话每轮的旁路键都是新的（`reasoning:<uuid>` 这类），只有真删
   *     才不会让角色的命名空间只涨不跌——worker 每次生成都要把它整个读一遍；
   *   - 老 worker（没探到、或探到不认）：写空串，留一个几字节的空壳，内容本身没了。
   *     null 发到老 worker 上会被当无效条目拒掉、内容原封不动，所以不认就不发。
   * 历史积累的空壳由 syncCharFirePacks 末尾的存量清理扫掉。
   */
  async clearClientStateValue(namespace: string, key: string, options?: { allowWhenDisabled?: boolean }): Promise<void> {
    const config = await ensureWorkerReady(options);
    const client = await initializeClient(config);
    const value = (await isClientStateDeleteReady()) ? null : '';
    await withinTimeout(putCloudClientState(client, [{ namespace, key, value, updatedAt: stampStateUpdatedAt() }]), WORKER_READ_TIMEOUT_MS);
  },

  /**
   * 清掉某个角色在云端 client_state 里的全部条目（fire_pack / tool_pack /
   * 活跃会话租约 / 旁路存的小红书会话），删角色时用。
   *
   * 为什么单独有这么一个：设置页的「清空云端数据」是全局的、要用户主动去点，
   * 删一个角色时该走的是只清这一个角色的路。返回被清掉的键名供调用方记账。
   */
  async clearCharClientState(charId: string): Promise<string[]> {
    const config = await ensureWorkerReady();
    const client = await initializeClient(config);
    return clearNamespaceValuesOrThrow(client, amsgStateNamespace(charId));
  },

  /**
   * 清空该用户在 worker D1 里的全部 client_state，清完立刻把全局工具凭据补回去。
   * 设置页「清空云端数据」把它当其中一步用（见 amsgStateSync 的 wipeAmsgCloudData）。
   *
   * 为什么补传这一步是必须的：云端有三份数据，角色上下文与角色工具数据每轮聊完都会
   * 重新同步（见 syncCharFirePacks），只有全局的 tool_config 是「改的时候才传」——
   * 它没有别的补写时机。而 worker 到点三份缺一就硬失败（见 worker/amsg/src/index.ts
   * 的 fireStateError），于是清空之后已排程的 AI 任务会一直失败，聊多少轮天都不会好。
   *
   * 清空这个动作本身就是一次「云端凭据变没了」的变更，所以在这里就地补回来，
   * 不必让每轮同步都白传一遍。这个方法只碰 client_state、不动任务表，所以它就是
   * 「任务还活着、凭据却没了」的唯一入口，堵住这里就够。
   *
   * 补传失败不算清空失败（清空确实成功了），返回值把结果交给调用方去提示。
   *
   * `restoreToolConfig: false` 用在「重置全部数据」那条路上：那时用户要的是一切归零，
   * 本地紧接着就要删库，补传只会在刚清空的库里重新留下一行谁也不会再读的凭据。
   */
  async clearClientState(
    realtimeConfig: RealtimeConfig | undefined,
    options: { restoreToolConfig?: boolean } = {},
  ): Promise<{ deleted: number; toolConfigRestored: boolean }> {
    const config = await ensureWorkerReady();
    // 清云端状态可能连用户密钥一起换代：握手缓存作废，之后的第一次调用重新 init。
    invalidateClientCache();
    const client = createClient(config);
    const response = await wipeAfterCloudWrites(() => client.clearClientState());
    if (!response?.success) {
      throw new Error(formatAmsgServerError(response, '清除云端状态失败。'));
    }
    const { deleted } = response.data as { deleted: number };
    if (options.restoreToolConfig === false) return { deleted, toolConfigRestored: false };

    let toolConfigRestored = true;
    try {
      const authed = await initializeClient(config);
      await putClientStateOrThrow(
        authed,
        [await buildToolConfigEntry(realtimeConfig, stampStateUpdatedAt())],
        '重新上传工具凭据',
      );
    } catch (error) {
      console.warn(`${ACTIVE_MSG_RUNTIME_HEADER} 清空后补传工具凭据失败`, error);
      toolConfigRestored = false;
    }
    return { deleted, toolConfigRestored };
  },

  /** 总开关切换时清空内存中的握手与后台能力缓存，避免复用暂停前的会话状态。 */
  resetSessionCache(): void {
    invalidateClientCache();
    forgetBackgroundJobProbe();
  },
};
