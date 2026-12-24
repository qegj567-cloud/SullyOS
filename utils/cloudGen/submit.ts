/**
 * 代跑的提交口：入口照原样拼好请求，调 trySubmitCloudGeneration 决定这次交云端还是本机跑。
 *
 * 返回三种结论，调用方各自照办：
 *   cloud  交出去了。本机不再生成，结果回来由这个功能的落地函数处理（landers/）。
 *   local  没交（原因见 CloudGenLocalReason），按原来的路在本机生成。
 *   busy   同一角色同一功能已有一份在云端跑。不交、也别在本机再生成一份。
 *
 * 门的顺序照门牌整理（plateCloudGate）：这套 API 配齐 → 2.0 开着 → 这个功能的云端生成开着
 * → Worker 认识这个功能的代跑 → 没有在飞的。Worker「问不到」时先看在飞：网络抖一下不等于路断，
 * 手上那份多半还在跑，这时转本机就是同一件事做两遍。
 *
 * 与本机请求一致：消息原样、模型名原样；本机 fetch 出口会做的两项改写（Claude 温度封顶、
 * 弃用采样参数的模型摘掉温度）在这里照做一遍，图片令牌同样还原。大图按内容哈希另存，任务里只带
 * 引用，Worker 到点填回（见 docs/amsg2-chat-blobs.md）。Anthropic 原生协议由 Worker 的出口转换。仍然不同的两处登记在 docs/amsg2-overview.md 的有意差异表里。
 */

import { cloudApiCallLogId, recordCloudApiCall, settleCloudApiCall } from '../apiCallLog';
import {
  CLOUD_GEN_KIND,
  CLOUD_GEN_NAMESPACE,
  CLOUD_GEN_PURPOSE_META_KEY,
  type CloudGenMessage,
  buildCloudGenJobInput,
  cloudGenJobKey,
  isCloudGenMessage,
  isWaitedInPlaceCloudGenPurpose,
} from '../amsgCloudGenJob';
import { buildCharGenCredRow } from '../amsgLlmCredentials';
import { ensureProviderConsent } from '../providerConsent';
import { clampClaudeTemperature, modelRejectsSamplingParams, stripSamplingParams } from '../samplingParamCompat';
import { trackCloudGenOutcome } from './analytics';
import {
  getCloudGenJob,
  isCloudGenJobRevoked,
  markCloudGenJobDone,
  putCloudGenJob,
  removeCloudGenJob,
  revokeRemoteCloudGenJob,
  sweepStaleCloudGenJobs,
  updateCloudGenJob,
  whileSubmittingCloudGen,
} from './registry';
import { getCloudGenFeatureSwitches } from './settings';
import {
  CLOUD_GEN_PURPOSE_META,
  type CloudGenJobRecord,
  type CloudGenLocalReason,
  type CloudGenSubmitInput,
  type CloudGenSubmitOutcome,
} from './types';

const HEADER = '[cloud-gen]';

/**
 * 用户在原处等的功能，问 Worker 能力最多等这么久。Worker 连不通时这个请求会一直挂到浏览器自己超时，
 * 而「问不到」不记缓存，每一轮都要重来；本机本来几秒就能开始生成。
 */
const INTERACTIVE_PROBE_TIMEOUT_MS = 4_000;
/** 等不到答案之后这么久内不再问，直接在本机生成。 */
const INTERACTIVE_PROBE_BACKOFF_MS = 60_000;
let interactiveProbeTimedOutAt = 0;

/** 只给单测用。 */
export const resetInteractiveProbeBackoffForTesting = (): void => { interactiveProbeTimedOutAt = 0; };

/**
 * 按本机 fetch 出口的规则整理请求体，拆成上游认的三块：温度、输出上限、其余字段。
 * 核心字段（model / messages）在后面写入，撞键时赢——与上游拼请求体的顺序一致。
 */
export const buildCloudGenRequestParams = (
  model: string,
  params: CloudGenSubmitInput['params'],
): { temperature?: number; maxTokens?: number; extraBody?: Record<string, unknown> } => {
  const body: Record<string, any> = { ...params, model };
  clampClaudeTemperature(body);
  if (modelRejectsSamplingParams(body.model)) stripSamplingParams(body);
  // stream 是传输方式，云端一律非流式（已登记的差异）；model / messages 由任务本身给。
  const { model: _model, messages: _messages, stream: _stream, temperature, max_tokens, ...extra } = body;
  return {
    ...(typeof temperature === 'number' ? { temperature } : {}),
    ...(typeof max_tokens === 'number' && max_tokens > 0 ? { maxTokens: max_tokens } : {}),
    ...(Object.keys(extra).length > 0 ? { extraBody: extra } : {}),
  };
};

export async function trySubmitCloudGeneration(input: CloudGenSubmitInput): Promise<CloudGenSubmitOutcome> {
  const { purpose, char } = input;
  const local = (reason: CloudGenLocalReason): CloudGenSubmitOutcome => {
    trackCloudGenOutcome(purpose, 'local', reason);
    return { route: 'local', reason };
  };

  const credRow = buildCharGenCredRow(char.id, purpose, input.api);
  if (!credRow) return local('no-credentials');

  const { isAmsg2GlobalReady } = await import('../amsg2ToolBridge');
  if (!await isAmsg2GlobalReady()) return local('amsg2-off');

  const switches = await getCloudGenFeatureSwitches(purpose);
  if (!switches.enabled) return local('feature-off');

  if (!input.messages.length || !input.messages.every(isCloudGenMessage)) {
    console.warn(`${HEADER} ${purpose} 的消息里有文本和图片以外的内容，这次在本机生成`);
    return local('unsupported-content');
  }

  // 未同意这家服务商就不交，消息和凭据都不上传；和没配齐一样是用户的选择，不进埋点。
  // 排在在飞判断前面，等待答复期间别处交出去的那份才看得见。
  if (!await ensureProviderConsent(credRow.value.apiUrl)) {
    console.warn(`${HEADER} ${purpose} 未同意该服务商，不交云端`);
    return local('no-credentials');
  }

  // 躺太久的先收掉，再判在飞：不然一份早就没了的会一直挡着。
  await sweepStaleCloudGenJobs().catch(() => {});

  const { ActiveMsgClient, mayHaveCreatedBackgroundJob, resolveChatMessagesForUpload } = await import('../activeMsgClient');
  let support: Awaited<ReturnType<typeof ActiveMsgClient.probeCloudGenSupportDetailed>>;
  if (!isWaitedInPlaceCloudGenPurpose(purpose)) {
    support = await ActiveMsgClient.probeCloudGenSupportDetailed(purpose);
  } else if (Date.now() - interactiveProbeTimedOutAt < INTERACTIVE_PROBE_BACKOFF_MS) {
    support = 'unknown';
  } else {
    let timer: ReturnType<typeof setTimeout> | undefined;
    support = await Promise.race([
      ActiveMsgClient.probeCloudGenSupportDetailed(purpose),
      new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), INTERACTIVE_PROBE_TIMEOUT_MS); }),
    ]).then((outcome) => {
      clearTimeout(timer);
      if (outcome !== 'timeout') return outcome;
      interactiveProbeTimedOutAt = Date.now();
      console.warn(`${HEADER} ${purpose} 问 Worker 能力超过 ${INTERACTIVE_PROBE_TIMEOUT_MS / 1000} 秒没有答复，接下来一分钟在本机生成`);
      return 'unknown' as const;
    });
  }
  if (support === 'unsupported') return local('worker-unsupported');
  const occupied = (): CloudGenSubmitOutcome | null => {
    const existing = getCloudGenJob(char.id, purpose);
    return existing?.status === 'running' ? { route: 'busy', jobId: existing.jobId } : null;
  };
  const busy = occupied();
  if (busy) return busy;
  if (support === 'unknown') return local('worker-unreachable');

  let messages = (await resolveChatMessagesForUpload(input.messages)) as CloudGenMessage[];
  if (messages.some((m) => typeof m.content !== 'string')) {
    const { packCloudGenMessages } = await import('../activeMsgClient');
    const packed = await packCloudGenMessages(messages);
    if (!packed) {
      console.warn(`${HEADER} ${purpose} 带图的请求超过体积上限，这次在本机生成`);
      return local('content-too-large');
    }
    messages = packed.messages;
    const { blobs } = packed;
    if (blobs.size > 0) {
      // 排在登记之前：补传可能要几十秒，期间页面被杀的话，登记会让界面等着一份从来没建成的任务。
      try {
        await ActiveMsgClient.ensureChatBlobs(blobs, input.signal);
      } catch (error) {
        input.signal?.throwIfAborted();
        const megabytes = ([...blobs.values()].reduce((sum, part) => sum + part.length, 0) / 1024 / 1024).toFixed(1);
        console.warn(`${HEADER} ${purpose} 的图片没能备齐（共 ${blobs.size} 段、约 ${megabytes} MB），这次在本机生成`, error);
        return local('submit-failed');
      }
    }
  }
  const request = buildCloudGenRequestParams(input.api.model, input.params);
  const notifyCopy = switches.notify
    ? (input.notifyCopy ?? { title: char.name, body: `${CLOUD_GEN_PURPOSE_META[purpose].label}已生成` })
    : null;
  const jobId = crypto.randomUUID();
  const uuid = crypto.randomUUID();
  const now = Date.now();
  const logId = cloudApiCallLogId(jobId);

  // 前面几步（问 Worker、补传图片）期间停止的这一轮不能再登记：同一角色同一功能只留一条，会顶掉用户随后发起的下一轮。
  input.signal?.throwIfAborted();
  // 上面那次在飞判断之后又等过网络（带图时可能几十秒），别的一件可能已经先登记。再看一次，到登记之间不能有 await。
  const taken = occupied();
  if (taken) return taken;

  // 登记和调用记录都在发请求之前落下：请求到了、答复丢了的那种，这是唯一的痕迹。
  const record: CloudGenJobRecord = {
    jobId, purpose, charId: char.id, charName: char.name, uuid,
    submittedAt: now, snapshotAt: input.snapshotAt ?? now,
    status: 'running', notify: !!notifyCopy, context: input.context,
  };
  putCloudGenJob(record);
  recordCloudApiCall({
    id: logId, route: 'cloud-generation', baseUrl: input.api.baseUrl, model: input.api.model,
    messages: input.messages, meta: input.apiMeta,
  });

  // 这次确定没在云端跑：撤掉登记，调用记录标成已顶替（本机那次另记一笔），
  // 底账记上，万一有一份结果漏网回来也不再落地。
  const rollBack = (reason: CloudGenLocalReason): CloudGenSubmitOutcome => {
    removeCloudGenJob(jobId);
    markCloudGenJobDone(jobId);
    settleCloudApiCall({ id: logId, ok: false, superseded: true });
    return local(reason);
  };

  // 上传的几秒里被别处撤回了（停用哔哔、关掉记忆宫殿、删角色、改成手动整理）：那次撤回赶在任务建成之前，这里补撤。
  // 仍返回 cloud、不转本机：不要的就是这件事本身。调用方照「交出去之后被撤回」处理。撤云端没有超时，不等它。
  const revokedWhileSubmitting = (error?: unknown): CloudGenSubmitOutcome | null => {
    if (!isCloudGenJobRevoked(jobId)) return null;
    console.warn(`${HEADER} ${purpose} 上传期间已撤回，补撤云端任务（job ${jobId}）`, ...(error ? [error] : []));
    void revokeRemoteCloudGenJob(record);
    return { route: 'cloud', jobId };
  };

  let dispatch: string | undefined;
  try {
    ({ dispatch } = await whileSubmittingCloudGen(jobId, () => ActiveMsgClient.scheduleBackgroundJob({
      kind: CLOUD_GEN_KIND,
      charId: char.id,
      charName: char.name,
      namespace: CLOUD_GEN_NAMESPACE,
      jobKey: cloudGenJobKey(jobId),
      jobId,
      uuid,
      jobInput: buildCloudGenJobInput({
        jobId, purpose, charId: char.id, charName: char.name, messages, notify: notifyCopy,
        ...(input.dateRerollReplaces ? { dateRerollReplaces: input.dateRerollReplaces } : {}),
      }),
      credRow,
      // 每次都覆盖云端那行：本机记的「上次传过什么」靠不住（别的入口、别的设备会改云端那行）。
      forceCredUpload: true,
      metadata: { [CLOUD_GEN_PURPOSE_META_KEY]: purpose },
      ...request,
    })));
  } catch (error) {
    const revoked = revokedWhileSubmitting(error);
    if (revoked) return revoked;
    if (mayHaveCreatedBackgroundJob(error)) {
      // 不知道交没交上：按交上了处理，本机不再生成一份。真没交上的，点名会标失败（用户在原处等的半分钟后，其余 20 分钟后）。
      updateCloudGenJob(jobId, { unansweredAt: Date.now() });
      console.warn(`${HEADER} ${purpose} 交任务没等到答复，按已交出处理`, error);
      trackCloudGenOutcome(purpose, 'submitted');
      return { route: 'cloud', jobId };
    }
    console.warn(`${HEADER} ${purpose} 交云端失败，这次在本机生成`, error);
    return rollBack('submit-failed');
  }

  const revoked = revokedWhileSubmitting();
  if (revoked) return revoked;

  if (dispatch !== 'kicked') {
    // 起跳器没叫醒，只能等 cron，而用户可能关着后台任务。页面此刻开着，本机生成是诚实的退路：
    // 撤掉任务和输入，免得 cron 之后又跑一遍。
    console.warn(`${HEADER} ${purpose} 任务没能立刻开跑（${dispatch ?? '未知'}），撤回后在本机生成`);
    // 先撤登记：撤云端那两步没有超时，登记还在的话会被点名当成丢失
    const outcome = rollBack('kick-failed');
    await ActiveMsgClient.cancelTask(uuid).catch((error) => console.warn(`${HEADER} 撤回任务失败`, error));
    await ActiveMsgClient.clearClientStateValue(CLOUD_GEN_NAMESPACE, cloudGenJobKey(jobId))
      .catch((error) => console.warn(`${HEADER} 撤回输入失败（等 TTL 兜底）`, error));
    return outcome;
  }

  updateCloudGenJob(jobId, { acceptedAt: Date.now() });
  trackCloudGenOutcome(purpose, 'submitted');
  console.log(`${HEADER} ${purpose} 已交给云端（job ${jobId}，任务 ${uuid}）`);
  return { route: 'cloud', jobId };
}
