/**
 * 代跑的提交口：入口照原样拼好请求，调 trySubmitCloudGeneration 决定这次交云端还是本机跑。
 *
 * 返回四种结论，调用方各自照办：
 *   cloud   交出去了。本机不再生成，结果回来由这个功能的落地函数处理（landers/）。
 *   busy    同一件事的上一份还在云端跑（问不到云端时也算）。不交、也别在本机再生成一份，接着等它。
 *   landed  同一件事的上一份刚刚落地，直接用。
 *   local   没交（原因见 CloudGenLocalReason），按原来的路在本机生成。
 *
 * 门的顺序：上一份有结论（registry.ts 的 askCloudGenSlot）→ 2.0 开着 → 这套 API 配齐 → 这个功能的云端生成开着
 * → 内容能交 → 用户同意这家服务商 → Worker 认识这个功能的代跑。问上一份排在开关和配置前面：关掉开关、换了内容
 * 都不改变那一份已经付过费，在本机再生成一份就是付两次。
 *
 * 与本机请求一致：消息原样、模型名原样；本机 fetch 出口会做的两项改写（Claude 温度封顶、
 * 弃用采样参数的模型摘掉温度）在这里照做一遍，图片令牌同样还原。大图按内容哈希另存，任务里只带
 * 引用，Worker 到点填回（见 docs/amsg2-chat-blobs.md）。Anthropic 原生协议由 Worker 的出口转换。仍然不同的两处登记在 docs/amsg2-overview.md 的有意差异表里。
 */

import { throwIfAborted } from '../abortSignal';
import { cloudApiCallLogId, recordCloudApiCall, settleCloudApiCall } from '../apiCallLog';
import {
  CLOUD_GEN_KIND,
  CLOUD_GEN_NAMESPACE,
  CLOUD_GEN_PURPOSE_META_KEY,
  CLOUD_GEN_SUBJECT_META_KEY,
  type CloudGenMessage,
  buildCloudGenJobInput,
  cloudGenJobKey,
  isCloudGenMessage,
  isOneAtATimeCloudGenPurpose,
} from '../amsgCloudGenJob';
import { buildCharGenCredRow } from '../amsgLlmCredentials';
import { isWorkerReachableUrl } from '../amsgToolPack';
import { ensureProviderConsent } from '../providerConsent';
import { clampClaudeTemperature, modelRejectsSamplingParams, stripSamplingParams } from '../samplingParamCompat';
import { trackCloudGenOutcome } from './analytics';
import {
  askCloudGenSlot,
  cancelCloudGenJob,
  closeCloudGenJob,
  getCloudGenJobById,
  isCloudGenJobRevoked,
  listCloudGenJobs,
  putCloudGenJob,
  revokeRemoteCloudGenJob,
  stoppedCloudGenTaskUuid,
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
  const { purpose, char, subject, signal } = input;
  const local = (reason: CloudGenLocalReason): CloudGenSubmitOutcome => {
    trackCloudGenOutcome(purpose, 'local', reason);
    return { route: 'local', reason };
  };

  // 先问上一份，再决定要不要发起：它可能已经好了、还在跑，再交一份就是付两次钱。没有上一份时不发请求。
  const previous = await askCloudGenSlot({ purpose, charId: char.id, subject }, { signal, onSaving: input.onSaving });
  if (previous) return { route: previous.status === 'landed' ? 'landed' : 'busy', jobId: previous.jobId };

  const { isAmsg2GlobalReady } = await import('../amsg2ToolBridge');
  if (!await isAmsg2GlobalReady()) return local('amsg2-off');

  const { ActiveMsgClient, mayHaveCreatedBackgroundJob, resolveChatMessagesForUpload } = await import('../activeMsgClient');
  /** 此刻这个角色这个功能有没有别的在跑、不能再交。只看登记，不发请求。 */
  const occupied = (): CloudGenSubmitOutcome | null => {
    const running = listCloudGenJobs().filter((r) => r.charId === char.id && r.purpose === purpose && r.status === 'running');
    const same = running.find((r) => r.subject === subject);
    if (same) return { route: 'busy', jobId: same.jobId };
    // 另一件事（另一条动态、另一个虚构应用）各跑各的。一次只能做一件的功能，和还不会分开排的 Worker，这件不交。
    if (running.length === 0 || !isOneAtATimeCloudGenPurpose(purpose) && ActiveMsgClient.runsCloudGenBySubject()) return null;
    console.warn(`${HEADER} ${purpose} 同一角色的另一件事正在云端生成，这次不交云端`);
    return local('occupied');
  };

  const credRow = buildCharGenCredRow(char.id, purpose, input.api);
  if (!credRow) return local('no-credentials');

  const switches = await getCloudGenFeatureSwitches(purpose);
  if (!switches.enabled) return local('feature-off');

  // 云端连不到用户自己电脑或局域网里的模型，交上去每次都失败；本机直连得到。
  if (!isWorkerReachableUrl(credRow.value.apiUrl)) {
    console.warn(`${HEADER} ${purpose} 的模型地址只有本机或局域网能访问，在本机生成`);
    return local('api-unreachable');
  }

  if (!input.messages.length || !input.messages.every(isCloudGenMessage)) {
    console.warn(`${HEADER} ${purpose} 的消息里有文本和图片以外的内容，这次在本机生成`);
    return local('unsupported-content');
  }

  // 未同意这家服务商就不交，消息和凭据都不上传；和没配齐一样是用户的选择，不进埋点。
  if (!await ensureProviderConsent(credRow.value.apiUrl)) {
    console.warn(`${HEADER} ${purpose} 未同意该服务商，不交云端`);
    return occupied() ?? local('no-credentials'); // 等待答复期间别处可能交出去了一份
  }

  const support = await ActiveMsgClient.probeCloudGenSupportDetailed(purpose);
  const busy = occupied();
  if (busy) return busy;
  if (support === 'unsupported') return local('worker-unsupported');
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
        await ActiveMsgClient.ensureChatBlobs(blobs, signal);
      } catch (error) {
        throwIfAborted(signal);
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
  const { workerUrl } = await (await import('../activeMsgStore')).ActiveMsgStore.getGlobalConfig();
  const jobId = crypto.randomUUID();
  const uuid = crypto.randomUUID();
  const now = Date.now();
  const logId = cloudApiCallLogId(jobId);

  // 前面几步（问 Worker、补传图片）期间停止的这一轮不能再登记：用户随后发起的下一轮可能已经登记了。
  throwIfAborted(signal);
  // 上面那次在飞判断之后又等过网络（带图时可能几十秒），别的一件可能已经先登记。再看一次，到登记之间不能有 await。
  const taken = occupied();
  if (taken) return taken;

  const supersedesUuid = stoppedCloudGenTaskUuid(char.id, purpose, subject);
  // 登记和调用记录都在发请求之前落下：请求到了、答复丢了的那种，这是唯一的痕迹。
  const record: CloudGenJobRecord = {
    jobId, purpose, charId: char.id, charName: char.name, uuid,
    submittedAt: now, snapshotAt: input.snapshotAt ?? now,
    status: 'running', notify: !!notifyCopy, context: input.context, workerUrl,
    ...(subject === undefined ? {} : { subject }),
  };
  putCloudGenJob(record);
  // 本机存储写不进去：没有登记，结果回来也认不出，不如当场在本机生成
  if (!getCloudGenJobById(jobId)) return local('submit-failed');
  recordCloudApiCall({
    id: logId, route: 'cloud-generation', baseUrl: input.api.baseUrl, model: input.api.model,
    messages: input.messages, meta: input.apiMeta,
  });

  // 这次确定没在云端跑：撤掉登记，调用记录标成已顶替（本机那次另记一笔），
  // 万一有一份结果漏网回来也不再落地。
  const rollBack = (reason: CloudGenLocalReason): CloudGenSubmitOutcome => {
    closeCloudGenJob(jobId);
    settleCloudApiCall({ id: logId, ok: false, superseded: true });
    return local(reason);
  };

  // 上传的几秒里被别处撤回了（停用哔哔、关掉记忆宫殿、删角色）：那次撤回赶在任务建成之前，这里补撤。
  // 仍返回 cloud、不转本机：不要的就是这件事本身。调用方照「交出去之后被撤回」处理。不等云端那一头。
  const revokedWhileSubmitting = (error?: unknown): CloudGenSubmitOutcome | null => {
    if (!isCloudGenJobRevoked(jobId)) return null;
    console.warn(`${HEADER} ${purpose} 上传期间已撤回，补撤云端任务（job ${jobId}）`, ...(error ? [error] : []));
    void revokeRemoteCloudGenJob(record);
    return { route: 'cloud', jobId };
  };

  // 上传途中按了停止：当场收走登记，用户可以马上再发起；任务万一已经建成，由上面那一步补撤
  const stop = () => { void cancelCloudGenJob(jobId); };
  signal?.addEventListener('abort', stop, { once: true });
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
      ...(supersedesUuid ? { supersedesUuid } : {}),
      ...(signal ? { signal } : {}),
      metadata: { [CLOUD_GEN_PURPOSE_META_KEY]: purpose, ...(subject === undefined ? {} : { [CLOUD_GEN_SUBJECT_META_KEY]: subject }) },
      ...request,
    })));
  } catch (error) {
    const revoked = revokedWhileSubmitting(error);
    if (revoked) return revoked;
    if (mayHaveCreatedBackgroundJob(error)) {
      // 不知道交没交上：按交上了处理，本机不再生成一份。真没交上的，前台巡查去问时会标失败（用户在原处等的半分钟后，其余 20 分钟后）。
      updateCloudGenJob(jobId, { unansweredAt: Date.now() });
      console.warn(`${HEADER} ${purpose} 交任务没等到答复，按已交出处理`, error);
      trackCloudGenOutcome(purpose, 'submitted');
      return { route: 'cloud', jobId };
    }
    console.warn(`${HEADER} ${purpose} 交云端失败，这次在本机生成`, error);
    return rollBack('submit-failed');
  } finally {
    signal?.removeEventListener('abort', stop);
  }

  const revoked = revokedWhileSubmitting();
  if (revoked) return revoked;

  if (dispatch !== 'kicked') {
    // 起跳器没叫醒，只能等 cron，而用户可能关着后台任务。页面此刻开着，本机生成是诚实的退路：
    // 撤掉任务和输入，免得 cron 之后又跑一遍。
    console.warn(`${HEADER} ${purpose} 任务没能立刻开跑（${dispatch ?? '未知'}），撤回后在本机生成`);
    const outcome = rollBack('kick-failed');
    void revokeRemoteCloudGenJob(record);
    return outcome;
  }

  updateCloudGenJob(jobId, { acceptedAt: Date.now() });
  trackCloudGenOutcome(purpose, 'submitted');
  console.log(`${HEADER} ${purpose} 已交给云端（job ${jobId}，任务 ${uuid}）`);
  return { route: 'cloud', jobId };
}
