import { ApiInput, ApiSecretInput } from './ApiInput';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import AmsgTabBar from './AmsgTabBar';
import SettingsDetailPage, { focusSettingsBackIfNeeded } from './SettingsDetailPage';
import AmsgConnectionTransfer, { type AmsgDiscoveryRequest } from './AmsgConnectionTransfer';
import PushSubscriptionPanel from './PushSubscriptionPanel';
import PushModeSelector, { thirdPartyPushProvidersForDisplay } from './PushModeSelector';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP, packageHas } from '../../utils/iosPackage';
import AmsgOverview from './AmsgOverview';
import AmsgCloudGenSettings, { mergeCloudGenSwitch } from './AmsgCloudGenSettings';
import type { CloudGenSwitchKey } from '../../utils/cloudGen/types';
import type { CloudGenFeatureSwitches } from '../../utils/cloudGen/settings';
import { trackCloudGenSwitch } from '../../utils/cloudGen/analytics';
import AmsgConnectionGate from './AmsgConnectionGate';
import BackButton from '../os/BackButton';
import AmsgVisitedPanel from './AmsgVisitedPanel';
import type { AmsgConnection } from '../../utils/amsgConnectionCode';
import { detectCapacitorNative } from '../../utils/pushSubscribeShared';
import { AmsgIcon, AmsgNavRow } from './AmsgArtwork';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import ConfirmDialog from '../os/ConfirmDialog';
import Switch from '../os/Switch';
import ChoiceMark from './ChoiceMark';
import SegmentedControl from '../os/SegmentedControl';
import { FIELD_CLASS, FIELD_LABEL_CLASS, FIELD_HELP_CLASS, COLLAPSE_ROW_CLASS, CARD_CLASS, CARD_HEADER_CLASS, CARD_TITLE_CLASS, CARD_META_CLASS, CARD_CAPTION_CLASS, ROW_CLASS, ROW_TITLE_CLASS, ROW_SUB_CLASS, INLINE_BUTTON_CLASS, CALLOUT_WARNING_CLASS, CALLOUT_INFO_CLASS } from '../os/fieldStyles';
import { MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS, MODAL_DANGER_BUTTON_CLASS } from '../os/Modal';
import { ArrowUpRight, CaretRight } from '@phosphor-icons/react';
import AmsgIntroDemo from './AmsgIntroDemo';
import { ActiveMsg2GlobalConfig, CharacterGroup, CharacterProfile, RealtimeConfig } from '../../types';
import {
  ActiveMsgClient, ActiveMsg2PushStatus, fetchWorkerDiagnostics, fetchWorkerTickReport, readAmsgFailKind,
  type AmsgCronTriggerState,
  type AmsgWorkerVersionProbe,
} from '../../utils/activeMsgClient';
import { describeAmsgSelfUpdate } from '../../utils/amsgSelfUpdateState';
import {
  AmsgDiagnosticLevel, AmsgDiagnosticsProbe, type AmsgTickReportResult,
  buildAmsgDiagnosticRows, summarizeAmsgDiagnostics, visibleAmsgDiagnosticRows,
  INSTANT_CHAT_BLOCKER_HINTS, resolveInstantChatBlocker,
  type InstantChatGateInput,
} from '../../utils/amsgDiagnostics';
import { ActiveMsgStore, isInstantChatSwitchedOn, maskActiveMsgUserId } from '../../utils/activeMsgStore';
import { showInstantChatSendHelp } from '../../utils/instantChatSendHelp';
import { AmsgRescueSettingsBanner } from '../AmsgRescueAlert';
import {
  AMSG_CRON_TRIGGER_EVENT,
  AMSG_GLOBAL_CONFIG_EVENT,
  isAmsg2GloballyEnabled,
  isAmsg2WorkerActive,
} from '../../utils/amsgGlobalGate';
import { setAmsg2GlobalEnabled } from '../../utils/amsgGlobalSwitch';
import { formatTaskTime } from '../../utils/amsg2Tasks';
import { isWorkerUrlCleared, wipeAmsgCloudData } from '../../utils/amsgStateSync';
import { rememberDetachedWorker } from '../../utils/amsgDetachedWorkers';
import { generateClientToken } from '../../utils/vapidGen';
import { loadPushVapid, savePushVapid } from '../../utils/pushVapid';
import {
  attachUpdateCapability,
  AMSG_SCRIPT_NAME,
  createAmsgReplacementPlan,
  type AmsgReplacementPlan,
  type ExistingAmsgBackend,
  provisionAmsgBackend,
  waitForWorkerReady,
  type CfAccount,
  type ProvisionProgress,
} from '../../utils/cfProvision';
import { isAmsgServerVersionAtLeast } from '../../utils/amsgWorkerVersion';
import { trackEvent } from '../../utils/analytics';
import { canRelayWorkerUrl, hasRelayConsent, RELAY_CONSENT_VERSION, resolveWorkerFetchBase } from '../../utils/amsgRelay';
import { trackRelaySwitch } from '../../utils/proxyRelayAnalytics';
import { RelayConsentDialog, RelayTokenField, RelayUnofficialNotice, useRelayDeployment } from './RelaySettings';
import {
  getThirdPartyPushProviderMeta,
  validateThirdPartyPushConfig,
  type ThirdPartyPushProvider,
} from '../../utils/amsgThirdPartyPush';

// 满血链路吃满这些 worker 特性（amsg-server 2.6.0-next.4+）。探测不到端点（老部署
// 404 → null）或缺任何一项，就亮「重新部署」提示——worker 跑在用户自己的账号里，
// 站点这边发新版不会自动同步过去。
const REQUIRED_WORKER_FEATURES = [
  'client-state',
  'client-state-chunking',
  'agentic-hooks',
  'agentic-scratch',
  // 后台 fire 每轮把 tools 参数带给 LLM（角色在主动消息里用得上用户自配的 MCP 工具）。
  'agentic-fire-tools',
  // hook 载荷自带 readState / writeState，配置级 hook 不用再自己攒一份写口。
  'hook-state-accessors',
  // onAfterSend 拿到本次 fire 的 scratch：自述回写按真正送出去的段数落账。
  'after-send-scratch',
  // 任务身份直接挂在 ctx 和 push 顶层，两条排程路径不用各抄一份 metadata。
  'fire-task-identity',
  'push-task-identity',
  // 库导出信封余量常量，push 体积按「库补完字段之后」的尺寸算。
  'push-envelope-reserved-bytes',
  // 角色自排撞车时回已存在那行的投影，重跑那轮也记得下账。
  'schedule-task-duplicate-row',
  // 循环任务的过期快进也回调，攒下的那几次跳过在面板上看得见。
  'recurring-stale-skip-hook',
  // 任务行带时区，daily / weekly 按角色所在时区的墙钟推进。
  'task-timezone',
  // 推送订阅按用户存一份，排程不再携带；换订阅后已排的任务自动跟上。
  'user-push-subscription',
  // 凭据存成表里的一行、任务只带引用（credRefs）。换 Key 只要覆盖那一行，已排的任务
  // ——包括角色在触发时给自己排的那些——下次触发就用新凭据。缺了它就退回「凭据冻结
  // 进每条任务」的老路：换 Key 要逐条补刷，漏一条到点就是 401。
  'llm-credentials',
  // 即时对话通过正式策略关闭生成重试，收尾读取上游的 willRetry 决定。
  'max-generation-retries',
  // 即时任务绑定独立输入；后台按 key 读取、核对实际任务并保存不可变附件。
  'task-input',
  'client-state-key',
  'agentic-list-tasks',
  'agentic-tool-allowlist',
  'attachments',
];
// features 之外还必须比版本：这波依赖的能力大多没发独立 flag，光查 features 分不出新旧。
//   next.5 — GET /messages 投影（charId/clientTaskId）、onBeforeFire 的 { skip } 出口
//   next.6 — 任务占位租约（带工具的 AI 任务常跑过一分钟，没有占位会被相邻 cron tick 重复推）
//   next.7 — hook 的 writeState（大内容旁路存 client_state）、Web Push payload 大小护栏
//   next.8 — fire 循环透传 tools 请求参数（后台调用户自配 MCP 的前置）
//   next.9 — 这一档还兼做「bundle 里有没有自述回写」的判据：角色发完把正文记回
//            client_state、下次到点接着说（fire_pack 的 self_log 槽位），是随本波
//            bundle 一起上去的。旧 bundle 收到带槽位的 fire_pack 只会把
//            `{{AMSG_SELF_LOG}}` 原样发给 LLM，而 SERVER_VERSION 是打包时那份
//            amsg-server 的版本号，正好能把这类旧粘贴认出来。
//   next.11 — 推送订阅改成按用户存一份：这一档起排程不再携带订阅，前端走
//            /push-subscription 端点登记，旧 worker 上这个端点不存在。
//   next.12 — 「角色说过什么」的落盘改挂在 onFireSettled 上（不论这次是发出去了、
//            跳过了还是抛错了都调一次）。旧 worker 认不得这个 hook，会把它当成
//            无关配置直接忽略——而 bundle 这边已经不再用 onAfterSend，表现就是
//            self_log 永远不写：角色到点不知道自己上次说过什么，天天重复同一句。
//            同一档还带 run-tick 的同角色任务串行（serializeBy）。
//   next.15 — 这一档能力密集，而且 bundle 里的 wrapper 已经按新上游行为改写：
//            即时对话 immediate 落库即到期 + supersedesUuid 原子顶替；llmExtraBody
//            （思考链三件套上云）；租约心跳续租（wrapper 不再配 claimLeaseMs，旧
//            上游没有心跳 → 退回 10 分钟死租约，isolate 死后任务干等）；fire ctx
//            的 cancelTask / renewTask（角色取消 / 改期自己的排程）；client_state
//            条件写（旧包不盖新包）；任务行 last_error（失败原因可查）。
//   next.16 — 即时对话改由 Durable Object 起跳，靠的就是这一档的 runTask（按 uuid
//            跑单条）；错误响应带 error.cause（真因不再只进 worker 日志）；
//            getSchemaVersion（表结构对不对得上，由上游按自己的建表语句比对）。
//   next.17 — 用户级 LLM 凭据表（PUT/GET/DELETE /llm-credentials）、任务的 credRefs、
//            fire hook 的 resolveLlmCredential。这一档有独立 flag（上面那条
//            'llm-credentials'），版本号列在这里只是备个案。
//   next.20 — 推送被推送服务判死（410 / 404）时当终态，不再空转重试——投递是先生成
//            后推送，每重试一跳就白跑一整轮 LLM；同时把状态码结构化写进 last_error
//            的 pushStatus，体检的「这台设备」靠它拆穿「登记全绿但一条都不来」。
//            另外 client_state 的前缀清理改走字典序范围：D1 把 LIKE pattern 压到
//            50 字节（官方文档没写），key 一长就整条语句报 pattern too complex，
//            同批的状态写入跟着一起回滚。
//   next.21 — 带 body 的端点认 `Content-Encoding: gzip`：即时对话那条路上的正文
//            （整轮聊天）在客户端压过再发，旧 worker 不认这个头，会把压缩字节当
//            明文读，报出来是一句「请求体不是合法的 JSON」——大消息一条都发不出去。
//            同一档还有失败记录里的 errorCode（`LLM_CALL_FAILED` 之类）和上游拒绝
//            请求时的原话：卡片上那句「生成失败」从此说得出到底是模型名写错了、
//            余额不够，还是订阅失效该去重新登记。
//   next.23 — 跟着 amsg-shared 0.4.0-next.8 一起升：shared 的通知字段校验放行了
//            `silent: 'when-visible'`（静音改由 Service Worker 按窗口可见性算）。
//            server 侧没有行为变化，单升这一档不解决任何问题；这批真正要用户去点
//            一次「更新 Worker」的是通知策略本身，见 utils/amsgBundleVersion.ts。
//   next.26 — client_state 的条件写不再被「来自未来」的时间戳锁死。设备时钟只要
//            领先过真实时间，那一刻同步上去的行就带着一个还没到的时刻，之后这台
//            设备发什么都被判成「旧的」，云端那行要等真实时间追上来才解得开；用户
//            侧的表现是某个角色的即时对话一直发不出去，删消息、重装、重填地址全都
//            不管用。这一档两件事：库里那种行不再有拦人的资格（存量能被覆盖回来），
//            以及新写入的护栏值钳到服务端当前时刻（不再产生新的脏行）。旧部署上前端
//            的水位（utils/amsgStateClock.ts）能兜住发不出去这一半，但云端那行会一直
//            停在未来，只有升上来才会第一次写入就回到现实。
//   next.27 — 两件事。一、cron 每跳顺手跑的几条清理 DELETE 有了索引：client_state 和
//            message_outbox 上原先没有对应的索引，每分钟整表扫一遍，扫过的行全算进
//            D1 的 rows read，两张表合计一千七百行就把免费额度（每天 500 万行）用完，
//            之后整个 worker 报「exceeded daily row read limit」、所有查询都拒。索引在
//            用户点「重新连接并验证」（POST /init-tenant）时补上，「更新 Worker」会自动
//            接一次。二、PUT /client-state 认 value: null 删行：客户端取回旁路存的大
//            内容后把那行真的删掉，不再留空壳（即时对话每轮的键都是新的，空壳只涨不
//            跌，worker 每次生成都要把整个角色命名空间读一遍）。前端接入见
//            utils/activeMsgClient.ts 的 clearClientStateValue 与存量空壳清理。
//   next.28 — 跟着 amsg-shared 0.4.0-next.10 一起升：中转站回 HTTP 200、响应体里却是
//            报错时，按模型调用失败处理，原话写进 last_error、任务照常重试。旧 worker
//            上这类响应被当成模型「这轮没说话」静默跳过，面板上只写「没写出要说的话」，
//            看不出是中转站在报错。同一批还带上 0.4.0-next.9 的脱敏补漏：形状像模型名
//            的自建网关 Key 不再明文进 last_error。
//   next.31 — 正式支持按任务配置生成重试次数。即时对话设为 0，失败立即结束；
//            已整批入箱的内容仍可补推。收尾通过 willRetry 读取上游决定，不修改错误对象。
//            旧部署缺少这项策略，会继续让用户等自动重试，需更新 Worker。
//   next.32 — 执行中的即时对话可取消，模型请求与工具循环共享取消信号。
//   next.33 — onBeforeFire 可以推迟一次触发（{ defer }）。到点时页面正在本地生成回复，
//            定时消息靠它等那一轮结束再生成。
// 不比版本的话，旧粘贴部署会被误判为最新，问题全在 worker 侧静默发生。
//
// 3.1.0 修复云端数据清单与清理在分块大值与海量收件箱下的内存/CPU 耗尽；投递或某项清理出错时，
// 其余库存清理照跑；D1 存储满与每日额度用完的报错带机读代码，界面能说清楚原因。
// 3.2.0-next 给任务占位加了租约令牌，并收紧了入参校验；3.2.0-next.2 把解不开的旧数据报成
// STORED_DATA_UNDECRYPTABLE。
//
// 4.0.0-next.3 起 `messageType: 'instant'` 落库即回 202，生成交给 Durable Object 起跳器在后台跑。
// 即时对话和后台任务都以 instant 任务交上去；旧部署会在请求里当场跑完它，所以前端只往
// 体检报了 instantBackground 的 Worker 发，旧部署上这两样退回本机，这里提示更新。
// 4.0.0-next.5 起推迟可以带 reschedule，离开后消息和见面离开提醒推迟时改期。旧部署上推迟超过
// 60 分钟会被当成过期作废，见面开一个多小时走开就收不到提醒。
const REQUIRED_WORKER_VERSION = '4.0.0-next.5';
// 4.0.0-next.6 把单次模型请求的默认超时从 300 秒放宽到 600 秒。前端不依赖这项变化，旧部署照常能用，
// 门槛保持 next.5；Worker 自动更新会带上新版。
// 4.0.0-next.7 加了「一批 key 在不在」的查询和一次读多个 key，即时对话的聊天图片靠它们按哈希只存一份
// （docs/amsg2-chat-blobs.md）。认不认这套由 bundle 版本单独把关，旧部署上图片照旧内联上传，门槛不抬。
// 4.0.0-next.8 只是把大值读写的字节编码换成更省 CPU 的写法，存储格式不变。
// 4.0.0-next.9 加了按命名空间限制存储总量（聊天图片池的上限）。只在 Worker 一侧生效，前端不依赖它。
// 4.0.0 是 next.9 的正式版，代码没有变化。
// 4.1.0 加了传输压缩、不带 metadata 的任务查询和「状态没变只传哈希」。前两样按特性位自动启用，即时对话的
// 去重由 bundle 版本把关，旧部署上照原来的写法传，门槛不抬。
// 4.1.1 只改「只带哈希的条目怎么算进存储上限」。设了上限的只有聊天图片池，图片每次都传完整内容，用不上，门槛不抬。
const WORKER_VERSION_LAG_ACK = '4.1.1';

/** 手动部署的图文教程，收在「曾使用过或正在使用 → 手动部署」页里，点开才出现。 */
const MANUAL_SETUP_TUTORIAL_URL = 'https://discord.com/channels/1487742660314923100/1533520151784460449';
/** workers.dev 在当前网络连不上时怎么直连的教程，挂在 Worker 地址输入框下面。 */
const DIRECT_CONNECT_TUTORIAL_URL = 'https://discord.com/channels/1487742660314923100/1536968535727677450';
/** 一键部署要的那枚 API Token 在这里建。 */
const CF_TOKEN_URL = 'https://dash.cloudflare.com/profile/api-tokens';
/** 建这枚 Token 的逐步截图（Discord 帖子），Cloudflare 改版时跟着帖子一起更新。 */
const CF_TOKEN_TUTORIAL_URL = 'https://discord.com/channels/1487742660314923100/1535999029090066512/1570821906456645696';
/** 还没有 Cloudflare 账号时去这里注册。 */
const CF_SIGNUP_URL = 'https://dash.cloudflare.com/sign-up';

// 浏览器的 SW ready 和存储读取都可能一直不返回，不能让配置入口跟着消失。
const SETTINGS_CHECK_TIMEOUT_MS = 10_000;
const waitForSettingsCheck = async <T,>(check: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      check,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('设置检查超时');
          error.name = 'TimeoutError';
          reject(error);
        }, SETTINGS_CHECK_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

// 探测结果每次会话只报一次。refresh() 在开面板、连接成功、订阅成功后都会跑一遍，
// 一个连不上、反复点「连接」的人否则能一个人刷出十几条同样的结果，把分布带歪。
let workerCapsReported = false;
// 「即时对话开不了卡在哪」同样每次会话只报一次，理由同上。
let instantChatGateReported = false;

/** 体检每一行的配色与那一列小字。unknown 用灰：查不出结论时别拿颜色暗示好坏。 */
const DIAGNOSTIC_STYLES: Record<AmsgDiagnosticLevel, { dot: string; text: string; word: string }> = {
  ok: { dot: 'bg-emerald-500', text: 'text-emerald-700', word: '正常' },
  warn: { dot: 'bg-amber-500', text: 'text-amber-700', word: '注意' },
  bad: { dot: 'bg-red-500', text: 'text-red-600', word: '异常' },
  unknown: { dot: 'bg-slate-300', text: 'text-slate-500', word: '无法确认' },
};

/** 刚生成的密钥明文：输入框是 password 型，只能在这一处让用户看见并复制。 */
const SecretReveal: React.FC<{ value: string; className?: string }> = ({ value, className = '' }) => {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => setCopyState('idle'), [value]);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
  };
  return (
    <div className={`flex items-start gap-2 bg-white border border-slate-200 rounded-xl px-2 py-1.5 ${className}`}>
      {/* body 全局 user-select:none，这里得单独放开，否则连手动复制都做不到 */}
      <p
        className="flex-1 font-mono text-xs leading-relaxed text-slate-500 break-all"
        style={{ userSelect: 'all', WebkitUserSelect: 'all' }}
      >
        {value}
      </p>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] shrink-0 text-xs font-bold text-slate-500 active:scale-95 transition-transform"
      >
        {copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败' : '复制'}
      </button>
    </div>
  );
};

/** 引导的四步（介绍页是第 0 屏，不算在里面）。 */
const GUIDE_STEPS = ['部署后端', '开启通知', '云端生成', '角色设置'];
/**
 * 首次部署时「装后端」拆成的小步：每屏只让用户做一件事。进度条把这几步和后面三步连起来数。
 * 重走向导和重新部署不走这几步（连接已有、Token 已知），仍按四大步显示。
 */
const DEPLOY_SUBSTEPS = ['网络环境', 'Cloudflare 账号', '创建 Token', '开始部署'];

interface ActiveMsgGlobalSettingsModalProps {
  isOpen: boolean;
  covered?: boolean;
  workspaceSection?: 'overview' | 'config' | 'push' | 'features';
  connectionRequest?: number;
  onSelectWorkspace?: (page: 'overview' | 'config' | 'push' | 'features') => void;
  characters?: CharacterProfile[];
  characterGroups?: CharacterGroup[];
  onConfigureCharacter?: (id: string) => void;
  onClose: () => void;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  /** 「清空云端数据」清完要立刻把工具凭据补传回去，所以这里需要当前这份配置。 */
  realtimeConfig: RealtimeConfig;
  /** 由 Settings 注入：点「前往推送凭据面板」时打开顶层 PushVapidSettingsModal */
  onOpenVapid?: () => void;
  /** 打开「云端数据」清点页（跟 onOpenVapid 一样，由设置页负责渲染那个面板）。 */
  onOpenCloudData?: () => void;
  onRestoreBackup?: () => void;
  /** 由设置页传入的总开关处理器（带完整角色/API 上下文以便恢复时对齐快照）。 */
  onToggleGlobalEnabled?: (next: boolean) => Promise<void>;
  /** 暂停态下通过「重新连接 / 一键部署」直接恢复启用后，由设置页补刷角色与 API 快照。 */
  onReenabledAfterConnect?: () => void;
  onOpenPushStatus?: () => void;
}

const ActiveMsgGlobalSettingsModal: React.FC<ActiveMsgGlobalSettingsModalProps> = ({
  isOpen,
  covered = false,
  workspaceSection,
  connectionRequest = 0,
  onSelectWorkspace,
  characters = [],
  characterGroups = [],
  onConfigureCharacter,
  onClose,
  addToast,
  realtimeConfig,
  onOpenVapid,
  onOpenCloudData,
  onRestoreBackup,
  onToggleGlobalEnabled,
  onReenabledAfterConnect,
  onOpenPushStatus,
}) => {
  const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
  const [config, setConfig] = useState<ActiveMsg2GlobalConfig | null>(null);
  const [configLoadError, setConfigLoadError] = useState('');
  const configRequestIdRef = useRef(0);
  const pushRequestIdRef = useRef(0);
  const [loading, setLoading] = useState(false);
  const [testPushResult, setTestPushResult] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const [showNtfyInfo, setShowNtfyInfo] = useState(false);
  useEffect(() => { setTestPushResult('idle'); }, [config?.workerUrl, config?.pushMode, config?.thirdPartyPush?.token]);
  // 这次打开看哪一面：没连上后端的人走引导（介绍 → 三步），连上的直接进面板。
  // 配置读回来时定一次、之后只由用户点按钮切换——引导走到一半连上了后端，不能把人直接甩进面板。
  const [view, setView] = useState<'guide' | 'panel' | null>(null);
  /** 引导走到第几屏：0 是介绍，1~4 对应 GUIDE_STEPS。 */
  const [guideStep, setGuideStep] = useState(0);
  const [panelTab, setPanelTab] = useState('worker');
  const [featureTab, setFeatureTab] = useState('connection');
  const connectionVisible = workspaceSection === 'config' || (workspaceSection === 'features' && featureTab === 'connection');
  const migrationVisible = workspaceSection === 'features' && featureTab === 'migration';
  useEffect(() => { setFeatureTab('connection'); }, [connectionRequest]);
  const initialDestinationChosen = useRef(false);
  useEffect(() => {
    if (!isOpen) { initialDestinationChosen.current = false; return; }
    if (!config || initialDestinationChosen.current || !workspaceSection) return;
    initialDestinationChosen.current = true;
    if (!(config.initializedAt && config.workerUrl?.trim())) onSelectWorkspace?.('config');
  }, [isOpen, config, workspaceSection, onSelectWorkspace]);
  /** 「曾使用过或正在使用」：先是「选择恢复方式」选择页，选了哪一行再进对应子页。 */
  const [existingSetup, setExistingSetup] = useState(false);
  const [existingPage, setExistingPage] = useState<'code' | 'backup' | 'token' | 'manual' | null>(null);
  const openExistingSetup = (page: typeof existingPage = null) => { setExistingSetup(true); setExistingPage(page); };
  /** 首次部署走到「装后端」的第几小步（1 起，见 DEPLOY_SUBSTEPS）；0 表示这次引导不拆小步。 */
  const [deploySubStep, setDeploySubStep] = useState(0);
  const [networkAnswer, setNetworkAnswer] = useState<'yes' | 'no' | ''>('');
  const [accountAnswer, setAccountAnswer] = useState<'yes' | 'no' | ''>('');
  /** 正在进行的「连接并验证」；有值时显示「取消连接」。 */
  const connectAbortRef = useRef<AbortController | null>(null);
  const [reconfigure, setReconfigure] = useState<'review' | 'backend' | null>(null);
  /** 进重配前停在哪儿；退出时回到原处（从「数据管理」进的重新部署退回「数据管理」）。 */
  const reconfigureOrigin = useRef<{ view: 'guide' | 'panel' | null; step: number; tab?: string } | null>(null);
  const [verifiedConnection, setVerifiedConnection] = useState<{ workerUrl: string; serverToken: string } | null>(null);
  const [discoveryRequest, setDiscoveryRequest] = useState<AmsgDiscoveryRequest | null>(null);
  const tabPrefix = useId();
  const topRef = useRef<HTMLDivElement>(null);
  // 只重置本页滚动：scrollIntoView 会在长页滚掉顶部 padding，短页却保留它，导致导航上下跳。
  useLayoutEffect(() => {
    if (!isOpen || covered) return;
    const scroll = topRef.current?.closest('.amsg-detail-scroll');
    if (scroll) scroll.scrollTop = 0;
    focusSettingsBackIfNeeded(topRef.current);
  }, [view, guideStep, deploySubStep, panelTab, workspaceSection, featureTab, existingSetup, existingPage, reconfigure]);
  const [pushStatus, setPushStatus] = useState<ActiveMsg2PushStatus | null>(null);
  const [checkingPush, setCheckingPush] = useState(false);
  const [pushCheckError, setPushCheckError] = useState('');
  // 生成的 Master Key 明文只在本次打开期间展示；本机另存一份进 config.masterKey，供连接码和一键重装沿用。
  const [generatedMasterKey, setGeneratedMasterKey] = useState('');
  const [generatedServerToken, setGeneratedServerToken] = useState('');
  const [serverTokenOpen, setServerTokenOpen] = useState(false);
  const [masterKeyOpen, setMasterKeyOpen] = useState(false);

  // 一键部署：填一枚 CF Token，剩下的（建库、传 worker、写密钥、加定时）都自动做完。
  // Token 只在这次部署期间留在内存里，成功与否都不落盘——它是能改整个账号 Workers 的
  // 权限，真正需要长期留着的那一份已经作为 secret 写进用户自己的 worker 了（自更新用）。
  const [cfToken, setCfToken] = useState('');
  const [provisioning, setProvisioning] = useState(false);
  const [provisionStep, setProvisionStep] = useState('');
  /** token 能用在多个账号上时让用户挑一个。 */
  const [provisionAccounts, setProvisionAccounts] = useState<CfAccount[] | null>(null);
  /** 全新的 CF 账号还没有 workers.dev 子域，得先起一个。 */
  const [needsSubdomain, setNeedsSubdomain] = useState(false);
  const [desiredSubdomain, setDesiredSubdomain] = useState('');
  const [provisionError, setProvisionError] = useState('');
  const [replacementNotice, setReplacementNotice] = useState('');
  const [replacementHint, setReplacementHint] = useState<{ accountId: string; scriptName: string } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void ActiveMsgStore.getReplacementHint().then(hint => { if (active) setReplacementHint(hint); }).catch(() => {});
    return () => { active = false; };
  }, [isOpen]);
  const [replacementPlan, setReplacementPlan] = useState<AmsgReplacementPlan | null>(null);
  /** 账号里的同名库有旧数据、本机又没旧钥匙：记下是哪个账号，等用户确认清空后接着装。 */
  const [staleDatabase, setStaleDatabase] = useState<{ accountId?: string } | null>(null);

  // 补装更新能力：老办法装的后端里没有 CF_API_TOKEN，点更新会被顶回来。
  // 粘一枚 token 就能就地补上，不用去 Cloudflare 面板。只在真的缺钥匙时才露出来。
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachToken, setAttachToken] = useState('');
  const [attachScriptName, setAttachScriptName] = useState('');
  const [attachNeedsScriptName, setAttachNeedsScriptName] = useState(false);
  const [attachAccounts, setAttachAccounts] = useState<CfAccount[] | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState('');

  // 体检：worker 的 GET /debug 结果。它早就把「缺哪个变量、缺哪张表、缺哪几列、cron
  // 有没有停」都算好了，但入口一直只有手拼 URL——而这几样恰恰是「界面上一切正常、
  // 就是一条都不发」的全部原因。存原始探测结果，红绿灯在渲染时算（推送状态一变就跟着走）。
  const [diagnosticsProbe, setDiagnosticsProbe] = useState<AmsgDiagnosticsProbe | null>(null);
  // 定时任务的逐条细账（GET /tick-report）。/debug 只知道「几条到点没发」，为什么没发要看这份。
  const [tickReportResult, setTickReportResult] = useState<AmsgTickReportResult | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  // 体检结果放在独立分区；异步结果不切换当前标签。
  // 标题那一行已经把结论说了，要看是哪一项才需要点开。

  const [workerOutdated, setWorkerOutdated] = useState(false);
  /**
   * 用户那台 Worker 上的后端代码是不是最新的（见 ActiveMsgClient.probeWorkerVersion）。
   * null = 还没探到（没填地址 / 正在探）。界面拿它决定更新按钮是高亮催更新还是弱化。
   */
  const [workerVersion, setWorkerVersion] = useState<AmsgWorkerVersionProbe | null>(null);
  /** 自更新成功后 worker 报回来的代码指纹，显示出来好让人确认这次真换了。 */
  const [selfUpdateHash, setSelfUpdateHash] = useState('');
  /**
   * 后台任务的定时触发（Worker 的 cron trigger）现在开着没有，见 ActiveMsgClient.getCronTriggerState。
   * null = 这台 Worker 没有这个端点（旧版）或没读到，按钮整个不显示。
   * token-missing = 端点在、但 Worker 没配 CF_API_TOKEN，点按钮先引导补钥匙。
   */
  const [cronState, setCronState] = useState<
    { kind: 'known'; enabled: boolean } | { kind: 'token-missing'; message: string } | null
  >(null);
  const cronPausedNow = cronState?.kind === 'known' && !cronState.enabled;
  /** 「暂停后台任务」的确认框开着没有。恢复不用确认。 */
  const [pauseConfirmOpen, setPauseConfirmOpen] = useState(false);
  const [relayConfirmOpen, setRelayConfirmOpen] = useState(false);
  const [showThirdPartyToken, setShowThirdPartyToken] = useState(false);
  useLocalBackHandler(() => { setPauseConfirmOpen(false); return true; }, 60, isOpen && !covered && pauseConfirmOpen);
  const leaveReconfigure = () => {
    const origin = reconfigureOrigin.current;
    setView(origin?.view ?? view);
    setGuideStep(origin?.step ?? 0);
    if (origin?.tab) setFeatureTab(origin.tab);
    setReconfigure(null); reconfigureOrigin.current = null;
  };
  /** 「重新运行设置向导」：保留后台，从连接验证开始逐步检查；不删数据。 */
  const startReviewGuide = () => {
    reconfigureOrigin.current = { view, step: guideStep };
    setReconfigure('review'); setVerifiedConnection(null); setDeploySubStep(0); setGuideStep(1); setView('guide');
  };
  /** 首次部署从第一小步开始；已经连上的人（重看介绍）直接看连接结果，不拆小步。 */
  const startFirstDeploy = () => { setDeploySubStep(config?.initializedAt && config.workerUrl?.trim() ? 0 : 1); setGuideStep(1); setView('guide'); };
  /** 「配置向导」标题旁的返回：整个退出向导，回到进向导前的地方（重走向导回原处，首次部署回「两条路」）。 */
  const exitGuide = () => {
    if (provisioning || loading) return;
    setReplacementPlan(null); setDeploySubStep(0);
    if (reconfigure) { leaveReconfigure(); return; }
    setGuideStep(0);
    if (config?.initializedAt && config.workerUrl?.trim()) setView('panel');
  };
  const backWithinSettings = () => {
    if (provisioning || loading) return true;
    // 子页 → 「选择恢复方式」 → 原来的页面。
    if (existingSetup) {
      if (existingPage) setExistingPage(null);
      else setExistingSetup(false);
      return true;
    }
    if (reconfigure === 'backend' || (reconfigure === 'review' && guideStep === 1)) {
      leaveReconfigure(); setReplacementPlan(null);
      return true;
    }
    if (view === 'guide' && guideStep === 1 && deploySubStep > 1) {
      setDeploySubStep(step => step - 1);
      return true;
    }
    if (view === 'guide' && guideStep > 0) {
      if (guideStep === 1) setReplacementPlan(null);
      setGuideStep(step => step - 1);
      if (guideStep === 1 && config?.initializedAt && config.workerUrl?.trim()) setView('panel');
      return true;
    }
    return false;
  };
  useLocalBackHandler(backWithinSettings, 35, isOpen && !covered && (!workspaceSection || connectionVisible));
  useLocalBackHandler(() => true, 55, isOpen && !covered && provisioning);
  // 这台 worker 认不认 /instant-chat。即时对话的**唯一**版本门槛就在这儿，
  // 别处不做逐调用预检——每发一条消息多探一次网络，探失败还分不清是旧版还是网抖。
  const [instantChatSupported, setInstantChatSupported] = useState(false);

  // 特性探测：确认「过老」（端点 404 → null，或缺关键特性）才亮牌；
  // 探测本身失败（断网 / 密钥不对 / 没填地址）不亮，避免误报。
  const probeWorkerCaps = async (workerConfigured: boolean) => {
    if (!workerConfigured) {
      setWorkerOutdated(false);
      return;
    }
    // 只有配了地址才报：没填地址时这次探测必然失败，那不是版本问题。
    const shouldReport = workerConfigured && !workerCapsReported;
    if (shouldReport) workerCapsReported = true;
    try {
      const caps = await ActiveMsgClient.getCapabilities();
      const missingFeature = !caps || REQUIRED_WORKER_FEATURES.some((f) => !caps.features.includes(f));
      const versionTooOld = !caps || !isAmsgServerVersionAtLeast(caps.serverVersion, REQUIRED_WORKER_VERSION);
      setWorkerOutdated(missingFeature || versionTooOld);
      // 跑着旧 worker 的表现是**静默错**（自述回写不落盘、任务重复推），用户不会来报，
      // 面板这一句提示是唯一的出口。这里数的就是「有多少人正跑着一个不该跑的版本」。
      if (shouldReport) {
        trackEvent('探测 2.0 Worker 能力', {
          result: !caps ? '端点不存在' : missingFeature ? '缺特性' : versionTooOld ? '版本过旧' : 'ok',
        });
      }
    } catch {
      setWorkerOutdated(false);
      // 探测本身炸了（断网 / 地址不通）不亮牌，免得误报；但它跟「版本旧」是两回事，
      // 单独占一格，看分布时能一眼把这批人排除掉。
      if (shouldReport) trackEvent('探测 2.0 Worker 能力', { result: '探测失败' });
    }
  };

  // 已经存过盘的那个 Worker 地址与共享密钥。清空确认要用地址；两个一起记下可避免打开弹窗时无改动空写库。
  const savedWorkerUrlRef = useRef('');
  const savedServerTokenRef = useRef('');

  /**
   * 拉一次体检。没填地址时不拉——那时候唯一该做的事是把地址填上，
   * 摆一排红灯只会让人以为哪儿坏了。
   */
  const runDiagnostics = async () => {
    setDiagnosing(true);
    try {
      // 两个端点互不依赖，并排拉；细账那边失败不抛，不会拖垮体检本身。
      const [probe, tickReport] = await Promise.all([fetchWorkerDiagnostics(), fetchWorkerTickReport()]);
      setDiagnosticsProbe(probe);
      setTickReportResult(tickReport);
    } finally {
      setDiagnosing(false);
    }
  };

  /** 把 worker 报回来的定时触发状态翻成界面上的三态（见 cronState 的说明）。 */
  const applyCronTriggerState = (state: AmsgCronTriggerState | null) => {
    if (!state) {
      setCronState(null);
      return;
    }
    if (state.supported && typeof state.enabled === 'boolean') {
      setCronState({ kind: 'known', enabled: state.enabled });
      return;
    }
    if (state.code === 'CF_TOKEN_MISSING') {
      setCronState({ kind: 'token-missing', message: state.message || '' });
      return;
    }
    // 别的原因（认不出 Worker 名、CF 那边读不到）：按钮不显示，原因留在 console 里备查。
    if (state.message) console.warn('[amsg2] 读不到后台任务的定时触发状态：', state.message);
    setCronState(null);
  };

  /**
   * 报一次「即时对话此刻能不能开、开不了卡在哪」。
   *
   * 这一格只能在这儿收：开关灰着的时候用户什么都点不动，也就不会产生任何别的事件——
   * 光看配置快照里那个开/关，被挡在门外的人和「不想要这功能的人」长得一模一样。
   * 判定跟界面上那行黄字共用 resolveInstantChatBlocker，两处不会各说各话。
   */
  const reportInstantChatGate = (gate: InstantChatGateInput, enabled: boolean) => {
    if (instantChatGateReported) return;
    instantChatGateReported = true;
    trackEvent('即时对话能不能开', {
      result: resolveInstantChatBlocker(gate) ?? '可以开',
      // 已经开着的人也报：他们卡住意味着「开的时候好好的，后来 Worker 退回旧版了」，
      // 那是一种发一条挂一条、但设置页还写着「已开启」的坏法。
      state: enabled ? '已开着' : '还没开',
    });
  };

  // share：打开页面、切分区时跟同时在问的别处合用一次请求；点刷新、重试和连接更新之后都重新问。
  const refreshPushStatus = async (nextConfig: ActiveMsg2GlobalConfig, share = false) => {
    const requestId = ++pushRequestIdRef.current;
    setCheckingPush(true);
    setPushCheckError('');
    setPushStatus(null);
    try {
      const nextPushStatus = await waitForSettingsCheck(ActiveMsgClient.getPushStatus());
      if (requestId !== pushRequestIdRef.current) return;
      setPushStatus(nextPushStatus);
      if (isAmsg2WorkerActive(nextConfig)) {
        void ActiveMsgClient.probeInstantChatSupport({ share }).then((supported) => {
          if (requestId !== pushRequestIdRef.current) return;
          setInstantChatSupported(supported);
          reportInstantChatGate({
            connected: Boolean(nextConfig.initializedAt),
            pushSubscribed: Boolean(nextPushStatus.hasSubscription),
            workerSupportsInstantChat: supported,
          }, isInstantChatSwitchedOn(nextConfig));
        }).catch(() => {
          if (requestId === pushRequestIdRef.current) setInstantChatSupported(false);
        });
      }
    } catch (error) {
      if (requestId !== pushRequestIdRef.current) return;
      setPushCheckError(error instanceof Error && error.name === 'TimeoutError'
        ? '推送状态检查超时，可以重试；其他配置仍可正常修改。'
        : '推送状态读取失败，可以重试；其他配置仍可正常修改。');
    } finally {
      if (requestId === pushRequestIdRef.current) setCheckingPush(false);
    }
  };

  const refresh = async (share = false) => {
    const requestId = ++configRequestIdRef.current;
    ++pushRequestIdRef.current;
    setConfigLoadError('');
    let nextConfig: ActiveMsg2GlobalConfig;
    try {
      nextConfig = await waitForSettingsCheck(ActiveMsgClient.getGlobalConfig());
    } catch (error) {
      if (requestId !== configRequestIdRef.current) return;
      setConfigLoadError(error instanceof Error && error.name === 'TimeoutError'
        ? '本地配置读取超时，请重试。'
        : '本地配置读取失败，请重试。');
      throw error;
    }
    if (requestId !== configRequestIdRef.current) return;
    savedWorkerUrlRef.current = nextConfig.workerUrl || '';
    savedServerTokenRef.current = nextConfig.serverToken || '';
    // 先交出表单，推送就绪与否只影响推送区域，不挡住整个面板。
    setConfig(nextConfig);
    setView((prev) => prev ?? (nextConfig.initializedAt && nextConfig.workerUrl?.trim() ? 'panel' : 'guide'));
    void refreshPushStatus(nextConfig, share);
    const workerActive = isAmsg2WorkerActive(nextConfig);
    if (workerActive) {
      void probeWorkerCaps(true);
      void ActiveMsgClient.probeWorkerVersion({ share }).then(setWorkerVersion);
      void runDiagnostics();
      // 已连接才问定时触发开没开：没连上的时候这事还轮不到操心。
      if (nextConfig.initializedAt) void ActiveMsgClient.getCronTriggerState({ share }).then(applyCronTriggerState);
      else setCronState(null);
    } else {
      setWorkerOutdated(false);
      setInstantChatSupported(Boolean(nextConfig.instantChatSupported));
      setDiagnosticsProbe(null);
      setTickReportResult(null);
      setWorkerVersion(null);
      setCronState(null);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setConfig(null);
    setPushStatus(null);
    setInstantChatSupported(false);
    setView(null);
    setGuideStep(0);
    setPanelTab('worker');
    setDeploySubStep(0); setNetworkAnswer(''); setAccountAnswer('');
    // 两个明文密钥都要清：留到下次打开面板还挂在页面上，就是白白多摊一次。
    setGeneratedMasterKey('');
    setGeneratedServerToken('');
    // CF Token 更要清：它比上面两个都重，绝不留到下次打开。
    setCfToken('');
    setShowThirdPartyToken(false);
    setDiscoveryRequest(null);
    setExistingSetup(false); setExistingPage(null);
    setReconfigure(null); reconfigureOrigin.current = null; setVerifiedConnection(null);
    setReplacementPlan(null);
    setReplacementNotice('');
    setProvisionAccounts(null);
    setNeedsSubdomain(false);
    setDesiredSubdomain('');
    setProvisionError('');
    setAttachOpen(false);
    setAttachToken('');
    setAttachScriptName('');
    setAttachNeedsScriptName(false);
    setAttachAccounts(null);
    setAttachError('');
    setPauseConfirmOpen(false);
    // refresh 已把读取错误放进面板；操作按钮仍可用它的 rejection 显示操作失败。
    void refresh(true).catch(() => {});
    return () => {
      ++configRequestIdRef.current;
      ++pushRequestIdRef.current;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onCronChanged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
      if (detail && typeof detail.enabled === 'boolean') {
        setCronState({ kind: 'known', enabled: detail.enabled });
      }
    };
    window.addEventListener(AMSG_CRON_TRIGGER_EVENT, onCronChanged);
    return () => window.removeEventListener(AMSG_CRON_TRIGGER_EVENT, onCronChanged);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && !covered && workspaceSection === 'push' && config) void refreshPushStatus(config, true);
    if (isOpen && !covered && config && config.initializedAt && isAmsg2WorkerActive(config)) {
      void ActiveMsgClient.getCronTriggerState({ share: true }).then(applyCronTriggerState);
    }
    // Re-entering the device page rechecks permissions without saving or registering a subscription.
  }, [workspaceSection, covered]);

  /**
   * 地址被清空时的收尾：把「那边还留着东西」说清楚，把旧地址记一笔，**不动云端数据**。
   *
   * 早先这里会顺手把远端任务全取消掉，理由是「地址一清，回复推回来这边也接不住」。
   * 但清空地址本身没有毁灭的意味：用户可能只是要换个反代端点、换个自定义域名，背后
   * 还是同一台 worker、同一个 D1，照着「地址变了」就去销毁任务，等于把人家排好的东西
   * 删了。真想清有专门的入口——「清空云端数据」是用户亲手点的，那里才该动手。
   *
   * 代价得说在明处：光存空值的话，前端这边所有同步立刻停摆，D1 里的任务却一条没少，
   * cron 每分钟照常消费、照烧 LLM、照推送，只是内容永远停在最后一次同步的样子。所以
   * 这句提示必须把「任务不会被取消」写明白，并且把旧地址记进备忘——地址一清，本地就
   * 再没有别的地方记得它，用户想回去清都找不到门。
   */
  const confirmDetachWorker = async (previousUrl: string): Promise<boolean> => {
    const ok = await requestConfirm({
      title: '清空 Worker 地址？',
      message: (
        <div className="space-y-2">
          <p>清空 Worker 地址之后，该 Worker 上已安排的定时任务不会被取消，仍会按时触发并推送，但无法再从此处管理。</p>
          <p className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 break-all text-slate-700">{previousUrl}</p>
          <p>如需一并停止任务，请先打开「云端数据管理」清理相应任务，再返回清空地址。</p>
        </div>
      ),
      confirmText: '仍然清空',
      cancelText: '保留地址',
      variant: 'warning',
    });
    if (!ok) return false;
    rememberDetachedWorker(previousUrl);
    addToast('地址已清空，云端数据未改动。如需清理，请重新填写地址，并在「云端数据管理」中操作。', 'info');
    return true;
  };

  const persistGlobalConfig = async () => {
    if (!config) return;
    const previousUrl = savedWorkerUrlRef.current;
    const nextUrl = config.workerUrl || '';
    if (isWorkerUrlCleared(previousUrl, nextUrl)) {
      if (!await confirmDetachWorker(previousUrl)) {
        // 用户反悔：把地址填回输入框，别留一个「界面空着、库里还存着」的错位。
        patchConfig({ workerUrl: savedWorkerUrlRef.current });
        return;
      }
    } else if (previousUrl && nextUrl && previousUrl !== nextUrl) {
      // 换地址：多半只是换了个入口（反代端点、自定义域名），背后还是同一台 worker，
      // 所以一个字节都不动，只把旧地址记一笔——万一真是换了后端，用户还有地方找回去。
      rememberDetachedWorker(previousUrl);
    }
    await ActiveMsgStore.saveGlobalConfig({
      workerUrl: config.workerUrl,
      serverToken: config.serverToken,
      instantChatEnabled: config.instantChatEnabled,
      pushMode: config.pushMode,
      thirdPartyPush: config.thirdPartyPush,
      // 一键部署生成的 Master Key 也要跟着存：这是本地唯一的一份，Worker 那边读不回来。
      masterKey: config.masterKey,
    });
    savedWorkerUrlRef.current = config.workerUrl || '';
    savedServerTokenRef.current = config.serverToken || '';
  };

  useEffect(() => {
    if (!isOpen || !config) return;
    if (
      (config.workerUrl || '') === savedWorkerUrlRef.current
      && (config.serverToken || '') === savedServerTokenRef.current
    ) {
      return;
    }
    const timer = setTimeout(() => { void persistGlobalConfig(); }, 1000);
    return () => clearTimeout(timer);
  }, [config?.workerUrl, config?.serverToken, isOpen]);

  const patchConfig = (updates: Partial<ActiveMsg2GlobalConfig>) => {
    setConfig((prev) => ({
      ...(prev || { userId: '', workerUrl: '' }),
      ...updates,
    }));
  };

  // 立刻存盘，不等「连接」：一键部署后等 Worker 生效、连接建表，都按存盘的配置发请求
  const saveRelay = async (next: boolean, consented = false) => {
    const updates = { useRelay: next, ...(consented ? { relayConsentVersion: RELAY_CONSENT_VERSION } : {}) };
    patchConfig(updates);
    trackRelaySwitch('amsg2', next);
    await ActiveMsgStore.saveGlobalConfig(updates);
  };

  const saveRelayToken = async (relayToken: string) => {
    patchConfig({ relayToken });
    await ActiveMsgStore.saveGlobalConfig({ relayToken });
  };

  const relayDeployment = useRelayDeployment();
  const relayAllowed = relayDeployment === 'official';

  // 打开要先过数据边界的提醒；关掉直接生效
  const handleToggleRelay = (next: boolean) => {
    if (next && !hasRelayConsent(config)) setRelayConfirmOpen(true);
    else void saveRelay(next);
  };

  const handleSwitchPushMode = async (nextMode: 'web-push' | 'third-party') => {
    if (!config) return;
    setShowNtfyInfo(false);
    setShowThirdPartyToken(false);
    // 没配过就预选列表第一项（iOS 包里是 Bark）；已有的配置原样保留。
    const nextThirdParty = config.thirdPartyPush || { provider: thirdPartyPushProvidersForDisplay()[0].id, token: '' };
    patchConfig({ pushMode: nextMode, thirdPartyPush: nextThirdParty });
    await ActiveMsgStore.saveGlobalConfig({
      instantChatEnabled: config.instantChatEnabled,
      pushMode: nextMode,
      thirdPartyPush: nextThirdParty,
    });
    if (nextMode === 'web-push' && config.initializedAt) {
      void ActiveMsgClient.reconcilePushSubscription().catch(() => {});
    }
    await refreshPushStatus({ ...config, pushMode: nextMode, thirdPartyPush: nextThirdParty });
  };

  const handleSelectThirdPartyProvider = async (nextProvider: ThirdPartyPushProvider) => {
    if (!config) return;
    setShowNtfyInfo(false);
    setShowThirdPartyToken(false);
    const prevTp = config.thirdPartyPush || { provider: 'wxpusher' as const, token: '' };
    const nextThirdParty = {
      ...prevTp,
      provider: nextProvider,
    };
    patchConfig({ pushMode: 'third-party', thirdPartyPush: nextThirdParty });
    await ActiveMsgStore.saveGlobalConfig({
      instantChatEnabled: config.instantChatEnabled,
      pushMode: 'third-party',
      thirdPartyPush: nextThirdParty,
    });
    await refreshPushStatus({ ...config, pushMode: 'third-party', thirdPartyPush: nextThirdParty });
  };

  const handleSaveThirdPartyPush = async () => {
    if (!config) return;
    const tp = config.thirdPartyPush || { provider: 'wxpusher' as const, token: '' };
    const validation = validateThirdPartyPushConfig(tp);
    if (!validation.ok) {
      addToast(validation.error || '请填写有效的第三方推送配置。', 'error');
      return;
    }

    setLoading(true);
    try {
      await ActiveMsgStore.saveGlobalConfig({
        instantChatEnabled: config.instantChatEnabled,
        pushMode: 'third-party',
        thirdPartyPush: tp,
      });
      if (isAmsg2WorkerActive(config)) {
        await ActiveMsgClient.registerPushSubscription();
        await refresh();
        addToast('第三方推送通道已保存并登记到 Worker。', 'success');
      } else {
        await refreshPushStatus({ ...config, pushMode: 'third-party', thirdPartyPush: tp });
        addToast(
          config.workerUrl?.trim()
            ? '第三方推送配置已保存，恢复总开关后会自动登记到 Worker。'
            : '第三方推送配置已保存，连接 Worker 后会自动登记。',
          'success',
        );
      }
      trackEvent('开启通知与推送订阅', { result: 'ok' });
    } catch (error: any) {
      addToast(error?.message || '登记第三方推送失败。', 'error');
      trackEvent('开启通知与推送订阅', { result: readAmsgFailKind(error) });
    } finally {
      setLoading(false);
    }
  };

  const handleSendTestPush = async () => {
    setLoading(true);
    setTestPushResult('sending');
    try {
      await ActiveMsgClient.sendTestPush();
      setTestPushResult('sent');
      addToast('测试通知已发出，请查看手机通知栏是否收到！', 'success');
    } catch (error: any) {
      setTestPushResult('failed');
      addToast(error?.message || '发送测试通知失败。', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateSubscription = async () => {
    setLoading(true);
    try {
      // 建完浏览器订阅还要登记到 worker 上那一份用户级订阅——worker 到点读的是它，
      // 只在浏览器建订阅的话云端仍是空的，到点会抛 PUSH_SUBSCRIPTION_MISSING，
      // 而这句 toast 已经报了「准备完成」。
      await ActiveMsgClient.registerPushSubscription();
      await refresh();
      addToast('通知权限和推送订阅已准备完成。', 'success');
      trackEvent('开启通知与推送订阅', { result: 'ok' });
    } catch (error: any) {
      addToast(error?.message || '创建推送订阅失败。', 'error');
      // 只报抛错那一刻挂上的代号（源码里写死的枚举）。错误原文可能带 push endpoint，
      // 留在 toast 和 console 里，不进上报。
      trackEvent('开启通知与推送订阅', { result: readAmsgFailKind(error) });
    } finally {
      setLoading(false);
    }
  };

  /**
   * 一键部署：只要一枚 Cloudflare API Token，把后端从零装好，装完顺手连上。
   *
   * 密钥全部在本地生成，用户不用复制粘贴任何东西。已经有的一律沿用——Master Key 换了
   * 之前排的任务全解不开，VAPID 换了浏览器现有的推送订阅会全部 403。
   *
   * Token 只在这次操作期间留在内存里，成功与否都不落盘。需要长期留着的那一份已经作为
   * secret 写进用户自己的 Worker 了（以后「更新后端」用的就是它）。
   */
  const handleOneClickDeploy = async (accountId?: string, resetExistingDatabase = false, replacement = replacementPlan, tokenInput = cfToken) => {
    const token = tokenInput.trim();
    if (!token) {
      addToast('请先填写 Cloudflare API Token。', 'error');
      return;
    }

    setProvisioning(true);
    setProvisionError('');
    if (!replacement) setReplacementNotice('');
    setProvisionStep('');
    setStaleDatabase(null);
    try {
      const vapid = loadPushVapid();
      const result = await provisionAmsgBackend({
        token,
        accountId: replacement?.accountId || accountId || undefined,
        scriptName: replacement?.scriptName,
        replacement: replacement || undefined,
        desiredSubdomain: desiredSubdomain.trim() || undefined,
        secrets: {
          AMSG_MASTER_KEY: config?.masterKey || undefined,
          VAPID_PUBLIC_KEY: vapid.vapidPublicKey || undefined,
          VAPID_PRIVATE_KEY: vapid.vapidPrivateKey || undefined,
          VAPID_EMAIL: vapid.vapidEmail || undefined,
          AMSG_SERVER_TOKEN: config?.serverToken || undefined,
        },
        resetExistingDatabase,
        ...(config?.useRelay ? { relay: { useRelay: config.useRelay, relayToken: config.relayToken } } : {}),
        onProgress: (p: ProvisionProgress) => setProvisionStep(p.message),
      });

      if (!result.ok) {
        setProvisionStep('');
        if (result.code === 'REPLACEMENT_COMPLETED_ELSEWHERE') {
          setReplacementPlan(null); setReconfigure(null);
          setDiscoveryRequest({ token, scriptName: replacement?.scriptName || AMSG_SCRIPT_NAME });
          setCfToken(''); openExistingSetup('token'); setFeatureTab('connection');
          onSelectWorkspace?.('config'); addToast(result.message, 'info');
          return;
        }
        if (result.code === 'REPLACEMENT_DRAINING') {
          setReplacementNotice(result.message);
          await ActiveMsgStore.saveGlobalConfig({ initializedAt: undefined });
          patchConfig({ initializedAt: undefined });
          return;
        }
        // 这两种不是失败，是「还差一个信息」，界面上补个输入再点一次就能接着走。
        if (result.code === 'ACCOUNT_AMBIGUOUS') {
          setProvisionAccounts(result.accounts || []);
          trackEvent('一键部署 2.0 后端', { result: '要选账号' });
          return;
        }
        if (result.code === 'SUBDOMAIN_MISSING') {
          setNeedsSubdomain(true);
          setProvisionError(result.message);
          trackEvent('一键部署 2.0 后端', { result: '要起子域名' });
          return;
        }
        if (result.code === 'DATABASE_KEY_MISSING') {
          setStaleDatabase({ accountId });
          setProvisionError(result.message);
          trackEvent('一键部署 2.0 后端', { result: '旧库缺密钥' });
          return;
        }
        if (result.code === 'SCRIPT_EXISTS' && workspaceSection) {
          setDiscoveryRequest({ token, scriptName: AMSG_SCRIPT_NAME });
          setCfToken(''); setProvisionAccounts(null);
          openExistingSetup('token'); setFeatureTab('connection');
          onSelectWorkspace?.('config');
        } else {
          setProvisionError(result.message);
        }
        trackEvent('一键部署 2.0 后端', { result: '失败' });
        return;
      }

      const wasDisabled = !isAmsg2GloballyEnabled(config);
      // 先把密钥落盘（保留当前总开关状态，等 connect 握手成功后再切为开启），防止等待超时或建表失败时提前误置为已开启。
      const { secrets } = result;
      savePushVapid({
        vapidPublicKey: secrets.VAPID_PUBLIC_KEY,
        vapidPrivateKey: secrets.VAPID_PRIVATE_KEY,
        vapidEmail: secrets.VAPID_EMAIL || undefined,
      });
      // instantChatEnabled 跟着一起写：面板渲染时 config 一定不是 null（文件末尾有空值
      // 早退），读到的就是界面上当前的值，不显式带上会被这次保存冲掉。
      await ActiveMsgStore.saveGlobalConfig({
        enabled: config?.enabled,
        workerUrl: result.workerUrl,
        serverToken: secrets.AMSG_SERVER_TOKEN,
        masterKey: secrets.AMSG_MASTER_KEY,
        ...(replacement ? { initializedAt: undefined } : {}),
        instantChatEnabled: config?.instantChatEnabled,
        pushMode: config?.pushMode,
        thirdPartyPush: config?.thirdPartyPush,
      });
      patchConfig({
        workerUrl: result.workerUrl,
        serverToken: secrets.AMSG_SERVER_TOKEN,
        masterKey: secrets.AMSG_MASTER_KEY,
        ...(replacement ? { initializedAt: undefined } : {}),
      });
      savedWorkerUrlRef.current = result.workerUrl;
      savedServerTokenRef.current = secrets.AMSG_SERVER_TOKEN || '';
      // The new credentials now live in the normal connection store. A separate
      // checkpoint is only needed while cloud replacement is still in progress.
      if (replacement) { await ActiveMsgStore.saveReplacementPlan(replacement.accountId, replacement.scriptName, null); setReplacementHint(null); }

      setProvisionAccounts(null);
      setNeedsSubdomain(false);
      setCfToken('');
      setReplacementPlan(null);
      setReplacementNotice('');
      result.warnings.forEach((warning) => addToast(warning, 'info'));
      // 别在这儿说「装好了」就完事：地址还要几十秒才在各个边缘节点上生效，而上面那句
      // patchConfig 一落地，一键部署那张卡片就因为「地址已填」收起来了——进度条跟着消失，
      // 看上去像是全部办妥。用户于是去点「连接并启用」，撞上还没生效的地址。
      addToast(`后端已部署：${result.workerUrl}。地址需几十秒后生效，届时将自动连接。`, 'success');
      trackEvent('一键部署 2.0 后端', { result: '成功' });

      // 刚建好的 workers.dev 地址要等一会儿才解析得到，等它活过来再建表。
      setProvisionStep('等待 Worker 启动…');
      const ready = await waitForWorkerReady(resolveWorkerFetchBase(result.workerUrl, config?.useRelay, config?.relayToken));
      if (!ready) {
        addToast('Worker 已部署，但地址尚未生效。请在一两分钟后点击「连接并启用」。', 'info');
        return;
      }
      setProvisionStep('正在创建数据表…');
      const { warnings } = await ActiveMsgClient.connect();
      if (wasDisabled) onReenabledAfterConnect?.();
      await refresh();
      setVerifiedConnection({ workerUrl: result.workerUrl, serverToken: secrets.AMSG_SERVER_TOKEN || '' });
      warnings.forEach((warning) => addToast(warning.message, 'info'));
      addToast('连接成功，主动消息 2.0 已可使用。', 'success');
    } catch (error: any) {
      // 报错原文只进界面，不进上报（可能带地址、账号 id）。
      setProvisionError(error?.message || '部署过程中发生错误。');
      trackEvent('一键部署 2.0 后端', { result: '失败' });
    } finally {
      setProvisioning(false);
      setProvisionStep('');
    }
  };

  const handleRedeploy = async (token: string, backend: ExistingAmsgBackend) => {
    setProvisioning(true);
    try {
      const plan = await createAmsgReplacementPlan(backend);
      setReplacementHint({ accountId: plan.accountId, scriptName: plan.scriptName });
      if (!reconfigureOrigin.current) reconfigureOrigin.current = { view, step: guideStep };
      setReconfigure('review'); setVerifiedConnection(null); setDeploySubStep(0);
      setReplacementPlan(plan); setCfToken(token); setExistingSetup(false);
      setView('guide'); setGuideStep(1); setFeatureTab('connection');
      onSelectWorkspace?.('config');
      await handleOneClickDeploy(plan.accountId, false, plan, token);
    } finally { setProvisioning(false); }
  };

  const handleConnect = async () => {
    if (!config?.workerUrl.trim()) {
      addToast('请先填写你部署的 Worker 地址。', 'error');
      return;
    }

    setLoading(true); setVerifiedConnection(null);
    const controller = new AbortController();
    connectAbortRef.current = controller;
    try {
      const wasDisabled = !isAmsg2GloballyEnabled(config);
      await ActiveMsgStore.saveGlobalConfig({
        workerUrl: config.workerUrl,
        serverToken: config.serverToken,
        instantChatEnabled: config.instantChatEnabled,
        pushMode: config.pushMode,
        thirdPartyPush: config.thirdPartyPush,
      });
      savedWorkerUrlRef.current = config.workerUrl || '';
      savedServerTokenRef.current = config.serverToken || '';
      const { warnings } = await ActiveMsgClient.connect({ signal: controller.signal });
      if (wasDisabled) onReenabledAfterConnect?.();
      await refresh();
      setVerifiedConnection({ workerUrl: config.workerUrl, serverToken: config.serverToken || '' });
      // 从「手动部署」页连上的：引导停在第 0 步，不收起的话会掉进介绍页。
      if (existingSetup && existingPage === 'manual') { setExistingSetup(false); setView('panel'); }
      addToast('连接成功，主动消息 2.0 已可使用。', 'success');
      // 连上了但有一块是哑的（最典型是 VAPID 没配齐：任务建得成、到点一条都推不出去，
      // 而界面上没有任何异常）。这类问题用户自己发现不了，连接这一刻不说就没人说了。
      warnings.forEach((warning) => addToast(warning.message, 'info'));
      // 只报「这次连接成没成 / 卡在哪一类」。连接串 / tenantToken / 错误原文一概不带，
      // 也不报「之前配没配过 tenant」——那等于把两项凭据的配置状态压成一位发出去。
      // 失败代号是抛错时按 HTTP 状态挂上的字面量（见 activeMsgClient 的 AmsgFailKind），
      // 分开是因为「密钥对不上」和「D1 没绑」要用户去改的地方完全不同。
      trackEvent('连接并启用主动消息 2.0', { result: 'ok' });
    } catch (error: any) {
      // 用户自己点的取消不算失败，也不进统计：取消的人多半是网差，混进失败会冲淡真正的故障分布。
      if (controller.signal.aborted) addToast('已取消连接，本机连接状态未改变。', 'info');
      else {
        addToast(error?.message || '连接失败。', 'error');
        trackEvent('连接并启用主动消息 2.0', { result: readAmsgFailKind(error) });
      }
    } finally {
      if (connectAbortRef.current === controller) connectAbortRef.current = null;
      setLoading(false);
    }
  };

  const handleRestoreConnection = async (connection: AmsgConnection) => {
    const wasDisabled = !isAmsg2GloballyEnabled(config);
    if (savedWorkerUrlRef.current && savedWorkerUrlRef.current !== connection.workerUrl) rememberDetachedWorker(savedWorkerUrlRef.current);
    const restored = { ...config, ...connection, initializedAt: undefined, instantChatSupported: undefined, workerBundleVersion: undefined, anthropicMessagesSupported: undefined, anthropicMessagesWorkerUrl: undefined };
    await ActiveMsgStore.saveGlobalConfig(restored);
    savedWorkerUrlRef.current = connection.workerUrl;
    savedServerTokenRef.current = connection.serverToken || '';
    setConfig(restored);
    // Only this explicit action registers this device; preview/discovery never changes a subscription.
    const { warnings } = await ActiveMsgClient.connect();
    if (wasDisabled) onReenabledAfterConnect?.();
    warnings.forEach(warning => addToast(warning.message, 'info'));
    await refresh();
    setExistingSetup(false);
    if (reconfigure === 'review') {
      setVerifiedConnection({ workerUrl: connection.workerUrl, serverToken: connection.serverToken || '' });
      setGuideStep(2); setView('guide');
    } else setView('panel');
  };

  /**
   * 让后端自己更新到最新版本。
   *
   * 三种装法（fork 后连 Git / Deploy 按钮 / 找人代配）此前更新方式各不相同，最麻烦的一种
   * 要在两个网站之间倒腾一个几百 KB 的文件。有了这个按钮都变成点一下。
   *
   * 更新成功后接着跑一次「连接并验证」（POST /init-tenant，幂等）。
   *
   * 这一步不是可有可无的收尾：新版后端可能带了新的表结构，而 D1 的建表只在这个端点里做。
   * 少了它，Worker 代码是新的、库还是旧的，cron 每分钟静默失败，主动消息整个停摆——
   * 而界面上一切正常，用户完全看不出来（这个坑踩过）。让「更新」自己把它带上，
   * 就不必指望每个人都记得再手动点一次。
   *
   * 失败不改判这次更新：代码确实已经换上了，只是库没跟上。分开报，用户才知道该点哪个。
   */
  /** 自动更新近况那一行；没能力（没钥匙）时是 null。 */
  const autoUpdateText = describeAmsgSelfUpdate(workerVersion?.autoUpdate ?? null);

  const handleSelfUpdateWorker = async () => {
    setLoading(true);
    try {
      const result = await ActiveMsgClient.selfUpdateWorker();
      if (result.ok) {
        setSelfUpdateHash(result.bundleHash || '');
        setAttachOpen(false);
        addToast(result.message, 'success');
        try {
          await ActiveMsgClient.connect();
          await refresh();
        } catch (error: any) {
          addToast(
            `后端已更新，但随后的验证未通过：${error?.message || '未知原因'}。请手动点击「重新连接并验证」。`,
            'error',
          );
        }
      } else {
        addToast(result.message, result.supported ? 'error' : 'info');
        // 「缺 CF_API_TOKEN」是这里唯一能就地解决的一种：露出补装那一块，
        // 用户粘一枚 token 就好，不用去 Cloudflare 面板加变量。
        if (result.code === 'CF_TOKEN_MISSING') setAttachOpen(true);
      }
      trackEvent('更新后端 Worker', {
        result: result.ok ? 'ok' : result.supported ? 'failed' : 'unsupported',
      });
    } catch (error: any) {
      addToast(error?.message || '更新失败。', 'error');
      trackEvent('更新后端 Worker', { result: 'failed' });
    } finally {
      setLoading(false);
    }
  };

  /**
   * 暂停 / 恢复后台任务：让 Worker 摘掉或加回自己的 cron trigger（见 worker/amsg/src/cronTrigger.ts）。
   *
   * 暂停期间到点的任务不发。恢复后晚到一小时以内的补发，超过的作废或跳到下一次，阈值是上游 amsg-server 的过期判定（STALE_AFTER_MS，60 分钟）。
   * 走 GitHub 的 Sync fork 重新部署会按 wrangler.toml 把 cron 加回来，所以这不是永久开关。
   */
  const applyCronTrigger = async (enabled: boolean) => {
    setPauseConfirmOpen(false);
    setLoading(true);
    const action = enabled ? 'resume' : 'pause';
    try {
      const result = await ActiveMsgClient.setCronTriggerEnabled(enabled);
      if (result.ok) {
        setCronState({ kind: 'known', enabled });
        addToast(result.message, 'success');
      } else {
        addToast(result.message, 'error');
        // 缺 CF_API_TOKEN 是这里唯一能就地解决的一种，跟自更新一样露出补钥匙那一块。
        if (result.code === 'CF_TOKEN_MISSING') setAttachOpen(true);
      }
      trackEvent('暂停后台任务', { action, result: result.ok ? 'ok' : 'failed' });
    } catch (error: any) {
      addToast(error?.message || (enabled ? '恢复失败。' : '暂停失败。'), 'error');
      trackEvent('暂停后台任务', { action, result: 'failed' });
    } finally {
      setLoading(false);
    }
  };

  /**
   * 清空云端数据：删掉这个用户在 Worker 里的任务、角色上下文、工具凭据、API 凭据登记和推送登记，
   * 连接和密钥都不动，清完当场补传工具凭据、重新登记这台设备的推送，接着就能用。
   * 换过 AMSG_MASTER_KEY、旧数据解不开时也走这里（四样各清各的，一步失败不拦后面）。
   */
  const handleWipeCloudData = async () => {
    const ok = await requestConfirm({
      title: '清空云端数据？',
      message: <>
        <p>将删除云端的定时任务（含角色自己安排的）、角色上下文、工具凭据、API 凭据登记和推送登记。后台连接和密钥保留，本机的角色和聊天不受影响。</p>
        <p className="mt-2">任务需重新安排。其他连接此后台的设备需重新开启通知。</p>
      </>,
      confirmText: '清空',
      variant: 'danger',
    });
    if (!ok) return;
    setLoading(true);
    try {
      const result = await wipeAmsgCloudData(realtimeConfig, {
        pushRegistered: Boolean(pushStatus?.hasSubscription),
      });
      // 没清干净的逐条说明：这个按钮多半是在云端已经出问题时点的，含糊一句「部分失败」没法照着做。
      const problems: string[] = [];
      if (!result.tasks.listed) {
        problems.push('任务清单无法读取（更换过 Master Key 后旧任务无法解密时会出现此情况），这些任务到点会失败，Worker 将在 7 天后自动清除');
      } else if (result.tasks.failed > 0) {
        problems.push(`${result.tasks.failed} 个任务取消失败，可在角色的主动消息面板逐个处理`);
      }
      if (result.stateDeleted === null) {
        problems.push('角色上下文删除失败');
      } else if (!result.toolConfigRestored) {
        problems.push('工具凭据重新上传失败，请前往「实时感知」重新保存一次配置');
      }
      if (result.llmCredentialsDeleted === null) {
        problems.push('API 凭据登记删除失败（Worker 版本较旧时不包含此项）');
      }
      if (result.push === 'failed') {
        problems.push('推送登记处理失败，请前往「通知设置」重置订阅');
      }
      if (problems.length > 0) {
        addToast(`云端数据未能全部清空：${problems.join('；')}。`, 'error');
      } else {
        const done = [`任务 ${result.tasks.total} 个`, `上下文 ${result.stateDeleted} 条`, `API 凭据 ${result.llmCredentialsDeleted} 行`];
        if (result.push === 'reregistered') done.push('推送已重新登记');
        addToast(`已清空云端数据（${done.join('、')}）。`, 'success');
      }
    } catch (error: any) {
      addToast(error?.message || '清空云端数据失败。', 'error');
    } finally {
      setLoading(false);
      void refresh();
    }
  };

  /** 暂停要先确认（点错一下角色就全哑了），恢复直接做。 */
  const handleCronTriggerClick = () => {
    if (!cronState) return;
    if (cronState.kind === 'token-missing') {
      // 钥匙还没装，先把补装那一块露出来；装好之后再点就能真的暂停了。
      addToast(cronState.message || '该 Worker 尚未配置 CF_API_TOKEN，无法暂停或恢复后台任务。请先在下方补充 Cloudflare API Token。', 'info');
      setAttachOpen(true);
      return;
    }
    if (cronState.enabled) setPauseConfirmOpen(true);
    else void applyCronTrigger(true);
  };

  /**
   * 给已经装好的后端补上「自己更新自己」的钥匙。
   *
   * 只写 CF_API_TOKEN / CF_SCRIPT_NAME 两条密钥，不碰脚本也不碰别的绑定——手动部署的
   * 用户，前端手里根本没有他们的 Master Key，走重传那条路会把密钥抹掉。
   */
  const handleAttachUpdateKey = async (accountId?: string) => {
    const token = attachToken.trim();
    if (!token) {
      addToast('请先填写 Cloudflare API Token。', 'error');
      return;
    }
    if (!config?.workerUrl.trim()) {
      addToast('请先填写 Worker 地址。', 'error');
      return;
    }

    setAttaching(true);
    setAttachError('');
    try {
      const result = await attachUpdateCapability({
        token,
        workerUrl: config.workerUrl,
        scriptName: attachScriptName.trim() || undefined,
        accountId,
        ...(config.useRelay ? { relay: { useRelay: config.useRelay, relayToken: config.relayToken } } : {}),
      });

      if (!result.ok) {
        if (result.code === 'SCRIPT_NAME_UNKNOWN') {
          setAttachNeedsScriptName(true);
          setAttachError(result.message);
          trackEvent('补装后端更新能力', { result: '要填Worker名' });
          return;
        }
        if (result.code === 'ACCOUNT_AMBIGUOUS') {
          setAttachAccounts(result.accounts || []);
          trackEvent('补装后端更新能力', { result: '要选账号' });
          return;
        }
        setAttachError(result.message);
        trackEvent('补装后端更新能力', { result: '失败' });
        return;
      }

      setAttachToken('');
      setAttachAccounts(null);
      setAttachNeedsScriptName(false);
      addToast('密钥已写入，现在可以点击上方的「更新 Worker」。', 'success');
      trackEvent('补装后端更新能力', { result: '成功' });
      // 钥匙一到位，暂停后台任务那个按钮也能用了，重新问一次它的状态。
      void ActiveMsgClient.getCronTriggerState().then(applyCronTriggerState);
    } catch (error: any) {
      setAttachError(error?.message || '密钥写入失败。');
      trackEvent('补装后端更新能力', { result: '失败' });
    } finally {
      setAttaching(false);
    }
  };

  // 手动配置用：把打包好的 Worker 代码复制出来，贴进 CF 后台的 Edit code。
  const handleCopyWorkerBundle = async () => {
    try {
      await ActiveMsgClient.copyWorkerBundleToClipboard();
      addToast('Worker 代码已复制，请在 CF 后台的 Edit code 中粘贴覆盖。', 'success');
      trackEvent('复制 2.0 Worker 代码', { result: 'ok' });
    } catch (error: any) {
      addToast(`复制失败（${error?.message || error}）。也可以从仓库 worker/amsg/worker.bundle.js 获取。`, 'error');
      // 剪贴板 API 在非 HTTPS / 部分 WebView 里会直接抛，这条就是那批人的规模。
      trackEvent('复制 2.0 Worker 代码', { result: 'failed' });
    }
  };

  /**
   * 复制密钥时带不带 `变量名=` 前缀，看 Worker 地址填了没：
   * 空着 = 还没装后端，用户要去 Cloudflare 的 Variables and secrets 里新建变量，
   * 给整行最省事（粘一行进去会自动拆成名字和值两栏，不用对着抄名字）；
   * 填了 = 后端早装好了，这会儿是回来改某一项的值，光标就停在值那一栏，
   * 整行粘进去会把变量名一起写成值。
   */
  const copyWholeEnvLine = !config?.workerUrl?.trim();

  /**
   * 把刚生成的密钥交给用户：存进 state 供展示 + 尽量复制到剪贴板。
   * 输入框是 password 型看不见内容，所以生成时必须把值显示出来，
   * 否则「把同样的值填进 Worker 环境变量」这一步没法做。
   * 剪贴板不可用时用户是从下方手抄的，所以展示的那份要和复制的一模一样。
   */
  const revealAndCopy = async (value: string, reveal: (v: string) => void, envName: string) => {
    const text = copyWholeEnvLine ? `${envName}=${value}` : value;
    reveal(text);
    try {
      await navigator.clipboard.writeText(text);
      addToast(
        copyWholeEnvLine
          ? `已复制 ${envName} 整行，粘贴到 Worker 的 Variables 后会自动填入名称和值。`
          : `已复制 ${envName} 的值（不含变量名），请直接粘贴到 Cloudflare 的值一栏。`,
        'success',
      );
    } catch {
      addToast(copyWholeEnvLine ? '已生成，请手动从下方复制整行。' : '已生成，请手动从下方复制。', 'info');
    }
  };

  /**
   * 本机那份 Master Key 立刻落盘，不走地址/共享密钥的去抖自动保存。它只是副本（Worker 上的读不回来），
   * 用处是连接码带给新设备、一键部署重装时沿用；有了它，一键部署会直接沿用旧库，所以填错的代价是旧数据解不开。
   */
  const saveMasterKey = async (raw: string) => {
    // 手动教程默认复制「变量名=值」整行，粘回来时把变量名去掉。
    const masterKey = raw.trim().replace(/^AMSG_MASTER_KEY\s*=\s*/, '').trim() || undefined;
    patchConfig({ masterKey });
    await ActiveMsgStore.saveGlobalConfig({ masterKey });
    // Worker 对非 64 位 hex 也照跑（见 inspectWorkerEnv），所以这里只提醒不拦。
    if (masterKey && !/^[0-9a-f]{64}$/i.test(masterKey)) {
      addToast('已保存，但内容不是 64 位十六进制。请确认与 Worker 上的 AMSG_MASTER_KEY 完全一致。', 'info');
    }
  };

  const handleGenerateMasterKey = async () => {
    if (config?.masterKey) {
      const ok = await requestConfirm({
        title: '重新生成主密钥？',
        message: '将覆盖本机保存的主密钥。新密钥需同步填写到 Cloudflare Worker 的 AMSG_MASTER_KEY；Worker 更换为新密钥后，使用旧主密钥加密的云端任务和数据将无法解密。',
        confirmText: '确认重新生成',
        variant: 'warning',
      });
      if (!ok) return;
    }
    // 只报「生成了哪一个」，密钥本体不进上报。
    trackEvent('生成 2.0 Worker 密钥', { which: 'master_key' });
    const masterKey = ActiveMsgClient.generateMasterKey();
    await saveMasterKey(masterKey);
    return revealAndCopy(masterKey, setGeneratedMasterKey, 'AMSG_MASTER_KEY');
  };

  /**
   * 开关即时对话。直接落盘而不是走那条 1 秒去抖的自动保存：开关是一次明确的动作，
   * 点完立刻生效（下一条消息就按新路走），而不是「点完还得等一下」。
   */
  const handleToggleInstantChat = async () => {
    const next = !(config && isInstantChatSwitchedOn(config));
    // 开了又关是这条路上最值钱的信号：能开、开过、然后放弃了，跟「压根没开」不是一回事。
    trackEvent('切换即时对话', { action: next ? '开' : '关' });
    patchConfig({ instantChatEnabled: next });
    await ActiveMsgStore.saveGlobalConfig({ instantChatEnabled: next });
    if (next) showInstantChatSendHelp('cloud', true);
    addToast(next ? '私聊已开启云端生成，角色各自关闭的设置会保留。' : '私聊已关闭云端生成，所有角色的聊天回到本机生成。', 'success');
  };

  /**
   * 日程 / 人格模拟 / 梦境 / 见面 / 哔哔 / 查手机的「云端生成」「完成时通知」，和「记忆整理」的「云端生成」。和私聊开关一样点完立刻落盘；
   * saveGlobalConfig 只做浅合并，所以把整份 cloudGen 合好再写，别的功能的开关原样带上。
   */
  const handleCloudGenChange = async (key: CloudGenSwitchKey, patch: Partial<CloudGenFeatureSwitches>) => {
    trackCloudGenSwitch(key, patch);
    const next = mergeCloudGenSwitch(config?.cloudGen, key, patch);
    patchConfig({ cloudGen: next });
    await ActiveMsgStore.saveGlobalConfig({ cloudGen: next });
  };

  const handleGenerateServerToken = async () => {
    const hasExisting = Boolean(
      config?.serverToken?.trim()
      || savedServerTokenRef.current.trim()
      || (config?.initializedAt && config?.workerUrl?.trim()),
    );
    if (hasExisting) {
      const ok = await requestConfirm({
        title: '重新生成共享密钥？',
        message: '生成新密钥会覆盖当前共享密钥。在把新密钥同步更新到 Cloudflare Worker 的 AMSG_SERVER_TOKEN 之前，现有 Worker 的请求都会返回 401。',
        confirmText: '确认重新生成',
        variant: 'warning',
      });
      if (!ok) return;
    }
    const token = generateClientToken();
    patchConfig({ serverToken: token });
    trackEvent('生成 2.0 Worker 密钥', { which: 'server_token' });
    return revealAndCopy(token, setGeneratedServerToken, 'AMSG_SERVER_TOKEN');
  };

  if (!config) {
    return (
      <SettingsDetailPage isOpen={isOpen} hidden={covered} title="主动消息 2.0" onClose={onClose}>
        <div className="space-y-3 text-sm text-slate-600">
          <p role={configLoadError ? 'alert' : 'status'}>
            {configLoadError || '正在读取本地配置…'}
          </p>
          {configLoadError ? (
            <button
              type="button"
              onClick={() => void refresh().catch(() => {})}
              className="w-full py-2.5 bg-primary-fill text-on-primary hover:bg-primary-fill-focus font-bold rounded-xl active:scale-95 transition-transform"
            >
              重试读取配置
            </button>
          ) : null}
        </div>
      </SettingsDetailPage>
    );
  }

  const isConnected = Boolean(config.initializedAt && config.workerUrl?.trim());
  const reconfigureVerified = verifiedConnection?.workerUrl === config.workerUrl
    && verifiedConnection?.serverToken === (config.serverToken || '');
  const canContinueConnection = isConnected && !replacementPlan && (reconfigure !== 'review' || reconfigureVerified);
  const globallyEnabled = isAmsg2GloballyEnabled(config);
  const globallyPaused = Boolean(config.workerUrl?.trim()) && !globallyEnabled;
  const instantChatOn = isInstantChatSwitchedOn(config);

  const handleToggleMasterSwitch = async () => {
    if (loading) return;
    const next = !globallyEnabled;
    setLoading(true);
    try {
      if (onToggleGlobalEnabled) {
        await onToggleGlobalEnabled(next);
      } else {
        const res = await setAmsg2GlobalEnabled(next, { realtimeConfig });
        if (!res.ok) {
          addToast(
            res.errorMessage || '网络波动，未成功开启主动消息 2.0，请稍后重试。',
            'error',
          );
        } else {
          addToast(
            res.cronNotice || (next ? '已恢复主动消息 2.0。' : '已暂停主动消息 2.0，连接配置已保留。'),
            res.cronNotice ? 'info' : 'success',
          );
        }
      }
      await refresh();
    } finally {
      setLoading(false);
    }
  };

  // 体检：探测结果 + 「这台设备订阅了没」这个只有前端知道的事实，红绿灯判定全在
  // amsgDiagnostics 那份纯函数里（那边有回归测试钉着）。
  const diagnosticRows = diagnosticsProbe && pushStatus
    ? buildAmsgDiagnosticRows({
      probe: diagnosticsProbe,
      localPushSubscribed: Boolean(pushStatus?.hasSubscription),
      pushMode: config.pushMode,
      // 跟任务卡片同一种写法：cron 一分钟一跳，秒位没有意义。
      formatTime: (atMs) => formatTaskTime(atMs),
      tickReport: tickReportResult,
      // 用户自己暂停了后台任务的话，任务攒着是意料之中，那一行不能报成触发器坏了。
      cronPaused: cronState?.kind === 'known' && !cronState.enabled,
    })
    : [];
  const diagnosticLevel = diagnosticRows.length ? summarizeAmsgDiagnostics(diagnosticRows) : 'unknown';

  const instantChatBlocker = globallyPaused
    ? null
    : resolveInstantChatBlocker({
      connected: isConnected,
      pushSubscribed: Boolean(pushStatus?.hasSubscription),
      workerSupportsInstantChat: instantChatSupported,
    });
  const instantChatBlockedReason = globallyPaused
    ? '总开关已暂停，当前聊天在本机生成；恢复总开关后将恢复云端生成。'
    : isConnected && checkingPush
      ? '正在检查推送状态…'
      : isConnected && pushCheckError
        ? '暂时无法确认推送状态，请先重试推送检查。'
        : instantChatBlocker ? INSTANT_CHAT_BLOCKER_HINTS[instantChatBlocker] : '';

  // ── 各块的内容 ──────────────────────────────────────────────────────────────
  // 引导和六个横向分区共用同一份内容；切换分区不保存、重载或重置表单。

  /* 体检。主动消息坏掉的那几种方式在界面上全是隐形的：D1 没绑、表结构是旧的、
     VAPID 没配、云端没登记收件设备——任务照建、面板照常，就是一条都不发。
     Worker 的 /debug 一直算得出这些，这里只是把它摆到看得见的地方。 */
  const diagnosticsCard = isAmsg2WorkerActive(config) ? (
          <section className={`amsg-diagnostics ${CARD_CLASS}`}>
            <div className={CARD_HEADER_CLASS}>
              <span className="flex min-w-0 items-center gap-2">
                <span className={CARD_TITLE_CLASS}>体检</span>
                {diagnosticRows.length ? (
                  <span className={`text-xs font-bold ${DIAGNOSTIC_STYLES[diagnosticLevel].text}`}>
                    {diagnosticLevel === 'ok' ? '全部正常' : diagnosticLevel === 'bad' ? '存在异常' : diagnosticLevel === 'warn' ? '有提醒' : '检查不完整'}
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                onClick={() => void runDiagnostics()}
                disabled={diagnosing}
                className={INLINE_BUTTON_CLASS}
              >
                {diagnosing ? '检查中…' : '重新检查'}
              </button>
            </div>

            {diagnosticRows.length ? (
              <div>
                {visibleAmsgDiagnosticRows(diagnosticRows).map((row) => {
                  const style = DIAGNOSTIC_STYLES[row.level];
                  return (
                    <div key={row.key} className="border-t border-slate-100 py-3">
                      <div className="flex items-center gap-2">
                        <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${style.dot}`} />
                        <span className="flex-1 text-sm font-semibold text-slate-700">{row.label}</span>
                        <span className={`shrink-0 text-xs font-bold ${style.text}`}>{style.word}</span>
                      </div>
                      {/* 正常的行不展开说明：全绿时这一列要短到能一眼扫完。 */}
                      {row.level === 'ok' ? null : (
                        <p className="mt-1 pl-3.5 text-xs leading-[18px] text-slate-500 whitespace-pre-line">
                          {row.detail}
                        </p>
                      )}
                      {/* 逐条细目（比如每条到点没发的任务现在算哪种情况）。报错原文默认收着：
                          多半很长，摊开会把整块体检撑满，但排查时又必须看得到原话。 */}
                      {row.level === 'ok' || !row.items?.length ? null : (
                        <div className="mt-1.5 pl-3.5 space-y-1.5">
                          {row.items.map((item, index) => (
                            <div key={index} className="border-l-2 border-slate-100 pl-2 text-xs leading-[18px] text-slate-500">
                              <p className="whitespace-pre-line">{item.text}</p>
                              {item.raw ? (
                                <details className="amsg-details mt-0.5">
                                  <summary className="relative before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] text-xs font-bold text-slate-500">原文<AmsgIcon name="chevron" className="amsg-details-chevron" /></summary>
                                  <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-slate-500 bg-slate-50 rounded-lg p-2 select-text">
                                    {item.raw}
                                  </pre>
                                </details>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="border-t border-slate-100 py-3 text-xs leading-[18px] text-slate-500">
                {checkingPush ? '正在检查此设备的推送状态…'
                  : pushCheckError ? '推送状态暂时无法确认，请先重试推送检查。'
                  : diagnosing ? '正在查询 Worker…' : '暂无结果，请点击右上角重新检查。'}
              </p>
            )}
          </section>
  ) : null;

  // Existing connections keep their maintenance view; explicit replacements
  // retain this card until the stopped backend has safely been activated.
  // 建 Token 的教程拆在引导的前几小步里，这里只剩粘 Token 和部署本身。
  const deployCard = config.workerUrl?.trim() && !replacementPlan ? null : (
        <div className={`amsg-deploy-form ${CARD_CLASS} space-y-4 py-5`}>
          {replacementPlan && <span className="block font-bold text-slate-700">重新部署 · {replacementPlan.scriptName}</span>}
          {replacementNotice && <p role="status" className="amsg-form-notice">{replacementNotice}</p>}
          <ApiSecretInput
            value={cfToken}
            onApply={next => setCfToken(next)}
            placeholder="粘贴 Cloudflare API Token"
            className={FIELD_CLASS}
          />

          {provisionAccounts?.length ? (
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-600">该 Token 可用于多个账号，请选择目标账号</p>
              {provisionAccounts.map((account) => (
                <button
                  key={account.id}
                  type="button"
                  disabled={provisioning}
                  onClick={() => void handleOneClickDeploy(account.id)}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-600 text-left active:scale-95 transition-transform disabled:opacity-50"
                >
                  {account.name}
                </button>
              ))}
            </div>
          ) : null}

          {needsSubdomain ? (
            <div>
              <p className={FIELD_LABEL_CLASS}>为该账号设置 workers.dev 子域名</p>
              <ApiInput
                type="text"
                value={desiredSubdomain}
                onChange={(e) => setDesiredSubdomain(e.target.value)}
                placeholder="例如 my-name（须全局唯一）"
                className={FIELD_CLASS}
              />
              <p className={FIELD_HELP_CLASS}>
                该账号下所有 Worker 共用此子域名，设定后不便更改。
              </p>
            </div>
          ) : null}

          <button
            type="button"
            disabled={provisioning || !cfToken.trim()}
            onClick={() => void handleOneClickDeploy()}
            className={MODAL_PRIMARY_BUTTON_CLASS}
          >
            {provisioning ? provisionStep || '部署中…' : replacementNotice ? '检查并继续重新部署' : '开始部署'}
          </button>

          {provisionError ? (
            <p className="text-xs leading-relaxed text-red-600 whitespace-pre-line">{provisionError}</p>
          ) : null}

          {staleDatabase ? (
            <button
              type="button"
              disabled={provisioning || !cfToken.trim()}
              onClick={async () => {
                const ok = await requestConfirm({
                  title: '清空旧数据库并继续部署？',
                  message: '旧数据库中的数据将全部清除（已安排的主动消息、云端保存的角色状态和凭据），清除后无法恢复。',
                  confirmText: '清空并部署',
                  variant: 'danger',
                });
                if (!ok) return;
                void handleOneClickDeploy(staleDatabase.accountId, true);
              }}
              className={MODAL_DANGER_BUTTON_CLASS}
            >
              清空旧数据并继续部署
            </button>
          ) : null}

          <details className="amsg-disclosure amsg-details">
            <summary>数据去向<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
            <p className="text-xs leading-relaxed text-slate-500">
              Token 和部署时新生成的后端密钥会经项目的网络代理转发一次，部署完成后存入<strong>你自己的</strong> Worker，之后更新后端也使用该 Token。
              如不接受，可改用手动部署。
            </p>
          </details>
        </div>
  );

  // 手动部署要用到的东西：只给选了「手动部署」的人看，默认收着。
  const manualSetupTutorial = (
    <details
      className={`amsg-details ${CARD_CLASS}`}
      // 只在展开时记一笔：收起也记的话同一个人会被数两次。
      onToggle={event => { if (event.currentTarget.open) trackEvent('展开 2.0 部署指引', { mode: '手动配置' }); }}
    >
      <summary className={`${COLLAPSE_ROW_CLASS} min-h-[56px] text-sm text-slate-700`}>手动部署教程<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
      <div className="space-y-2.5 pb-4">
        <a
          href={MANUAL_SETUP_TUTORIAL_URL}
          target="_blank"
          rel="noreferrer"
          onClick={() => trackEvent('打开 2.0 部署外链', { target: '手动配置教程' })}
          className={MODAL_SECONDARY_BUTTON_CLASS}
        >
          手动配置教程（Discord）<ArrowUpRight size={16} aria-hidden="true" />
        </a>
        <button
          type="button"
          onClick={() => void handleCopyWorkerBundle()}
          className={MODAL_SECONDARY_BUTTON_CLASS}
        >
          复制 Worker 代码
        </button>
        <div className="pt-2 text-xs">
          <p className="pb-2 text-sm font-semibold text-slate-700">环境变量清单</p>

          <div className="space-y-1 border-t border-slate-100 py-3">
            <div className="flex items-center justify-between gap-2">
              <code className="font-mono text-xs text-slate-600">AMSG_MASTER_KEY</code>
              <button
                type="button"
                onClick={() => void handleGenerateMasterKey()}
                className={INLINE_BUTTON_CLASS}
              >
                生成并复制
              </button>
            </div>
            {generatedMasterKey ? (
              <SecretReveal value={generatedMasterKey} />
            ) : (
              <p className="text-xs text-slate-500">
                {copyWholeEnvLine
                  ? <>复制的内容为 <code className="font-mono">变量名=值</code> 整行，粘贴到 CF 的 Variables 后会自动分为两栏。</>
                  : <>复制的内容仅为值本身，请直接粘贴到 CF 中对应项的值一栏。</>}
              </p>
            )}
          </div>

          <div className="space-y-1 border-t border-slate-100 py-3">
            <div className="flex items-center justify-between gap-2">
              <code className="font-mono text-xs text-slate-600">VAPID_EMAIL / PUBLIC_KEY / PRIVATE_KEY</code>
              {onOpenVapid ? (
                <button
                  type="button"
                  onClick={onOpenVapid}
                  className={INLINE_BUTTON_CLASS}
                >
                  前往推送凭据面板
                </button>
              ) : null}
            </div>
            <p className="text-xs text-slate-500">
              必须与「推送凭据 (VAPID)」面板中的是<strong>同一对</strong>。
            </p>
          </div>

          <div className="space-y-1 border-t border-slate-100 pt-3">
            <code className="font-mono text-xs text-slate-600">AMSG_SERVER_TOKEN（可选）</code>
            <p className="text-xs text-slate-500">
              值为下方「共享密钥」（点击「展开」后显示）中填写的内容，两边一致即可；不配置则端点全部开放。
            </p>
          </div>
        </div>
      </div>
    </details>
  );

  // 建 Token 的教程，文字跟 Cloudflare 后台的按钮名一一对应；图文教程放在底部。
  const tokenTutorialLink = (
    <a
      href={CF_TOKEN_TUTORIAL_URL}
      target="_blank"
      rel="noreferrer"
      onClick={() => trackEvent('打开 2.0 部署外链', { target: 'Token图文教程' })}
      className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] inline-flex items-center gap-1 text-xs font-bold text-primary-text"
    >
      图文教程<ArrowUpRight size={14} aria-hidden="true" />
    </a>
  );
  const tutorialTextClass = 'text-xs leading-relaxed text-slate-600';

  // 和「设置 → 大陆连接优化」里的「主动消息 2.0」是同一个开关；部署和连接时就要用，所以这里也留一份。
  // 数据边界放在打开时的确认弹窗里（RelayConsentDialog），这里只留一句用途
  // 卡片里的一行；单独出现（引导、接回子页）时外面套一张卡片。
  const relayRow = (
    <div className="space-y-3 border-t border-slate-100 py-3 first:border-t-0">
      <label className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className={ROW_TITLE_CLASS}>大陆连接优化</span>
          <span className={ROW_SUB_CLASS}>
            大陆网络无法连接 Worker 时开启，请求将经维护者的中转服务器转发至你的 Worker。
          </span>
          {relayDeployment === 'other' ? (
            <RelayUnofficialNotice />
          ) : null}
          {relayAllowed && config.useRelay && config.workerUrl?.trim() && !canRelayWorkerUrl(config.workerUrl) ? (
            <span className="mt-1 block text-xs leading-[18px] text-orange-700">
              中转仅支持 https 域名地址，不能是 IP，也不能包含端口或路径。当前地址将直接连接。
            </span>
          ) : null}
        </span>
        <Switch
          checked={relayAllowed && !!config.useRelay}
          disabled={!relayAllowed}
          aria-label="大陆连接优化"
          onChange={(next) => handleToggleRelay(next)}
          className="mt-0.5 shrink-0"
        />
      </label>
      {relayAllowed && config.useRelay ? (
        <RelayTokenField
          token={config.relayToken}
          onApply={next => void saveRelayToken(next)}
          queryUsage={isOpen && isAmsg2GloballyEnabled(config)}
        />
      ) : null}
    </div>
  );
  const relayToggle = <div className={CARD_CLASS}>{relayRow}</div>;

  const workerBody = (
    <>
          {/* 这一串是卡片里的行，调用处负责套 CARD_CLASS。 */}
          {workerOutdated ? (
            <div className="py-4">
              <div className={CALLOUT_WARNING_CLASS}>
                Worker 运行的仍是旧版代码。
                点击下方的<strong>「更新 Worker」</strong>即可更新到新版，已有数据和任务不受影响。
              </div>
            </div>
          ) : null}

          <div className="border-t border-slate-100 py-4 first:border-t-0">
            <label className={FIELD_LABEL_CLASS}>
              Worker 地址
            </label>
            <ApiInput
              type="text"
              value={config.workerUrl}
              onChange={(event) => patchConfig({ workerUrl: event.target.value })}
              placeholder="https://amsg.你的账号.workers.dev"
              className={`${FIELD_CLASS} font-mono`}
            />
            <a
              href={DIRECT_CONNECT_TUTORIAL_URL}
              target="_blank"
              rel="noreferrer"
              onClick={() => trackEvent('打开 2.0 部署外链', { target: '直连教程' })}
              className="relative before:absolute before:-top-2 before:-bottom-3 before:inset-x-0 before:content-[''] mt-2 mx-1 flex items-center justify-between gap-2 text-xs font-semibold text-slate-500"
            >
              <span>此地址无法连接？查看直连教程</span>
              <ArrowUpRight size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
            </a>
          </div>

          {relayRow}

          {/*
            共享密钥默认收着：一键部署会自己生成并填好，跟 Worker 上的 AMSG_SERVER_TOKEN 是同一串。
            这里一改（尤其是误点「随机」）两边就对不上，之后每个请求都 401。只有手动配置或
            从别的设备搬过来的人才需要动它，所以入口做成一行浅色小字，点开才有输入框。
          */}
          <div className="border-t border-slate-100">
            <button
              type="button"
              aria-expanded={serverTokenOpen}
              onClick={() => setServerTokenOpen((prev) => !prev)}
              className={`${COLLAPSE_ROW_CLASS} min-h-[52px]`}
            >
              <span>共享密钥 · {config.serverToken ? '已填' : '未填'}</span>
              <span className="flex items-center gap-1 text-xs font-medium text-slate-500">{serverTokenOpen ? '收起' : '展开'}<CaretRight size={14} className={`text-slate-400 transition-transform ${serverTokenOpen ? 'rotate-90' : ''}`} aria-hidden="true" /></span>
            </button>
            {serverTokenOpen ? (
              <>
                <div className="space-y-2 pb-4">
                <p className="text-xs leading-[18px] text-slate-500 mx-1">
                  一键部署已自动填写，无需修改。如需修改，请与 Worker 上的 AMSG_SERVER_TOKEN 保持一致，否则无法连接。
                </p>
                <div className="flex gap-2">
                  <ApiSecretInput
                    value={config.serverToken || ''}
                    onApply={next => patchConfig({ serverToken: next })}
                    placeholder="仅在 Worker 配置了 AMSG_SERVER_TOKEN 时需要填写"
                    className={`${FIELD_CLASS} flex-1`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleGenerateServerToken()}
                    className={`${INLINE_BUTTON_CLASS} min-h-[44px] rounded-2xl`}
                  >
                    随机
                  </button>
                </div>
                {generatedServerToken ? (
                  <SecretReveal value={generatedServerToken} className="mt-1.5" />
                ) : null}
                </div>
              </>
            ) : null}
          </div>

          {/*
            主密钥同样默认收着。一键部署自动存好；手动部署的人在这里补一份本机副本，
            连接码才带得过去，以后改走一键部署也会沿用这把而不是被拦下。「随机」给新装或
            要换主密钥的人用，本机已有一份时先确认，因为 Worker 换成新的之后旧数据解不开。
          */}
          <div className="border-t border-slate-100">
            <button
              type="button"
              aria-expanded={masterKeyOpen}
              onClick={() => setMasterKeyOpen((prev) => !prev)}
              className={`${COLLAPSE_ROW_CLASS} min-h-[52px]`}
            >
              <span>主密钥 · {config.masterKey ? '已填' : '未填'}</span>
              <span className="flex items-center gap-1 text-xs font-medium text-slate-500">{masterKeyOpen ? '收起' : '展开'}<CaretRight size={14} className={`text-slate-400 transition-transform ${masterKeyOpen ? 'rotate-90' : ''}`} aria-hidden="true" /></span>
            </button>
            {masterKeyOpen ? (
              <>
                <div className="space-y-2 pb-4">
                <p className="text-xs leading-[18px] text-slate-500 mx-1">
                  手动部署时填写 Worker 上的 AMSG_MASTER_KEY，必须完全一致。不填写也可连接，但连接码不会包含主密钥，之后改用一键部署重新安装时也会被拦截。
                </p>
                <div className="flex gap-2">
                  <ApiSecretInput
                    value={config.masterKey || ''}
                    onApply={next => void saveMasterKey(next)}
                    placeholder="粘贴 AMSG_MASTER_KEY"
                    aria-label="主密钥"
                    className={`${FIELD_CLASS} flex-1 text-left`}
                  />
                  <button
                    type="button"
                    onClick={() => void handleGenerateMasterKey()}
                    className={`${INLINE_BUTTON_CLASS} min-h-[44px] rounded-2xl`}
                  >
                    随机
                  </button>
                </div>
                {generatedMasterKey ? (
                  <SecretReveal value={generatedMasterKey} className="mt-1.5" />
                ) : null}
                </div>
              </>
            ) : null}
          </div>

          {/*
            部署还没收尾时这个按钮必须是点不动的：刚建好的 workers.dev 地址要过几十秒才在
            各个边缘节点上都解析得到，这期间点连接必然报「连不上 Worker」。一键部署那条路
            自己会等（waitForWorkerReady），等到了还会顺手把表建好——用户抢在前面点，
            收获的只有一次莫名其妙的失败。
          */}
          <div className="space-y-2 border-t border-slate-100 py-4">
          <button
            onClick={handleConnect}
            disabled={loading || provisioning}
            className={MODAL_PRIMARY_BUTTON_CLASS}
          >
            {provisioning
              ? provisionStep || '部署中…'
              : loading ? (connectAbortRef.current ? '正在连接…' : '处理中...') : isConnected ? '重新连接并验证' : '连接并启用'}
          </button>
          {loading && connectAbortRef.current ? (
            <button type="button" onClick={() => connectAbortRef.current?.abort()} className={MODAL_SECONDARY_BUTTON_CLASS}>
              取消连接
            </button>
          ) : null}
          </div>

          {isConnected ? (
            <div className="space-y-2 border-t border-slate-100 py-4">
              {/*
                按钮常驻，但有更新时才抢眼：有新版就实心高亮并写明更新到哪一版，
                没新版时弱化成一行浅色的「重新检查并更新」——想手动重跑一次的人照样点得到，
                不用为了这个去别处找入口。
              */}
              <button
                onClick={handleSelfUpdateWorker}
                disabled={loading || globallyPaused}
                className={workerVersion?.state === 'outdated' ? MODAL_PRIMARY_BUTTON_CLASS : MODAL_SECONDARY_BUTTON_CLASS}
              >
                {loading
                  ? '处理中...'
                  : workerVersion?.state === 'outdated'
                    ? `更新 Worker 到 ${workerVersion.expected}`
                    : '重新检查并更新 Worker'}
              </button>
              {workerVersion?.state === 'outdated' ? (
                <p className="mx-1 text-xs leading-[18px] text-slate-500">
                  你的 Worker 当前运行的是
                  {workerVersion.deployed ? <code className="font-mono"> {workerVersion.deployed} </code> : '更早的版本'}
                  。
                </p>
              ) : workerVersion?.state === 'ahead' ? (
                <p className="mx-1 text-xs leading-[18px] text-slate-500">
                  后端已是较新版本
                  <code className="font-mono"> {workerVersion.deployed} </code>
                  {IS_PACKAGED_APP ? '，此 App 仍为旧版（' : '，当前页面仍为旧版（'}<code className="font-mono">{workerVersion.expected}</code>{IS_PACKAGED_APP ? '），更新 App 后即可使用新版。' : '），刷新页面即可使用新版 App。'}
                </p>
              ) : workerVersion?.state === 'current' ? (
                <p className="mx-1 text-xs leading-[18px] text-slate-500">
                  后端已是最新版（<code className="font-mono">{workerVersion.expected}</code>）。
                </p>
              ) : null}
              {/*
                装了钥匙的（一键部署、或补过钥匙）后端会自己定期查新代码，这里报它的近况；
                没钥匙的沿用原来那段说明。文案出自 describeAmsgSelfUpdate，跟 worker 记的状态同源。
              */}
              {autoUpdateText ? (
                <p className={`mx-1 text-xs leading-[18px] ${workerVersion?.autoUpdate?.state?.lastOutcome === 'failed' ? 'text-orange-700' : 'text-slate-500'}`}>
                  {autoUpdateText}
                </p>
              ) : null}
              {selfUpdateHash ? (
                <p className="mx-1 text-xs leading-[18px] text-slate-500">
                  当前后端代码指纹：<code className="font-mono">{selfUpdateHash}</code>
                </p>
              ) : null}

              {/* 暂停入口在「数据管理」；这里只在已暂停时就近给出恢复。 */}
              {cronPausedNow ? (
                <>
                  <button
                    onClick={handleCronTriggerClick}
                    disabled={loading}
                    className={MODAL_PRIMARY_BUTTON_CLASS}
                  >
                    {loading ? '处理中...' : '恢复后台任务'}
                  </button>
                  <p className="mx-1 text-xs leading-[18px] text-slate-500">
                    后台任务已暂停，到点的主动消息、离开后消息和见面提醒均不发送。恢复后仅补发延迟一小时以内的，更早的作废，每天或每周重复的顺延至下一次。
                  </p>
                </>
              ) : null}

              {attachOpen ? (
                <div className="border-t border-slate-100 pt-4 space-y-2.5">
                  <p className="text-sm font-semibold text-slate-700">为该后端补充更新所需的密钥</p>
                  <p className="text-xs leading-[18px] text-slate-500">
                    请创建仅含 <strong>Workers Scripts</strong> 权限（勾选 Read 和 Edit）的 Cloudflare API Token
                    并粘贴到下方。
                  </p>
                  <a
                    href={CF_TOKEN_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => trackEvent('打开 2.0 部署外链', { target: 'CF面板' })}
                    className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] inline-flex items-center gap-1 text-xs font-bold text-primary-text"
                  >
                    前往 Cloudflare 创建 Token<ArrowUpRight size={14} aria-hidden="true" />
                  </a>
                  <ApiSecretInput
                    value={attachToken}
                    onApply={next => setAttachToken(next)}
                    placeholder="粘贴 Cloudflare API Token"
                    className={FIELD_CLASS}
                  />

                  {attachNeedsScriptName ? (
                    <ApiInput
                      type="text"
                      value={attachScriptName}
                      onChange={(e) => setAttachScriptName(e.target.value)}
                      placeholder="该 Worker 在 Cloudflare 上的名称"
                      className={FIELD_CLASS}
                    />
                  ) : null}

                  {attachAccounts?.length ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold text-slate-600">多个账号下存在同名 Worker，请选择：</p>
                      {attachAccounts.map((account) => (
                        <button
                          key={account.id}
                          type="button"
                          disabled={attaching}
                          onClick={() => void handleAttachUpdateKey(account.id)}
                          className="w-full px-3 py-2.5 rounded-xl text-xs font-bold bg-slate-100 text-slate-600 text-left active:scale-95 transition-transform disabled:opacity-50"
                        >
                          {account.name}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    disabled={attaching || !attachToken.trim()}
                    onClick={() => void handleAttachUpdateKey()}
                    className={MODAL_PRIMARY_BUTTON_CLASS}
                  >
                    {attaching ? '写入中…' : '写入密钥'}
                  </button>

                  {attachError ? (
                    <p className="text-xs leading-relaxed text-red-600 whitespace-pre-line">{attachError}</p>
                  ) : null}

                  <details className="amsg-disclosure amsg-details">
                    <summary>数据去向<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
                    <p className="text-xs leading-relaxed text-slate-500">
                      Token 写入后仅保存在你自己的 Worker 中。
                    </p>
                  </details>
                </div>
              ) : null}
            </div>
          ) : null}
    </>
  );

  // 安卓 App 只能走 ntfy 等第三方接收；iOS 包的系统推送走 APNs，和网页版一样是「系统推送 / 第三方推送 App」二选一。
  const nativeApp = !IS_IOS_PACKAGE && (detectCapacitorNative() || pushStatus?.transport === 'unified-push');
  const pushTitle = config.pushMode === 'third-party'
    ? '第三方推送 App'
    : nativeApp ? '第三方推送 · ntfy' : '通知与推送通道';
  const pushProviders = thirdPartyPushProvidersForDisplay();
  const nativePermissionMissing = (pushStatus?.transport === 'unified-push' || pushStatus?.transport === 'apns') && pushStatus.permission !== 'granted';
  const pushStatusText = globallyPaused ? '已暂停' : checkingPush ? '检查中…' : pushCheckError ? '暂时无法检查' : pushStatus?.hasSubscription ? nativePermissionMissing ? '已连接 · 待允许通知' : '已开启' : '未开启';
  const pushStatusClass = globallyPaused || checkingPush || pushCheckError ? 'text-slate-500' : pushStatus?.hasSubscription && !nativePermissionMissing ? 'text-emerald-700' : 'text-amber-700';
  const pushBody = (
    <>
          <PushModeSelector nativeApp={nativeApp} thirdParty={nativeApp || config.pushMode === 'third-party'} disabled={loading}
            onSelect={mode => { if (!nativeApp) void handleSwitchPushMode(mode); }} />

          {nativeApp && <>
            <p id={`${tabPrefix}-native-push-note`} className="amsg-native-push-note text-xs leading-relaxed text-slate-500">当前为 App 版本，系统推送仅适用于网页 / PWA。请使用 ntfy 等第三方接收方案。</p>
            <div className="amsg-native-provider">
              <label htmlFor={`${tabPrefix}-native-provider`} className={FIELD_LABEL_CLASS}>第三方接收方案</label>
              <select id={`${tabPrefix}-native-provider`} className={FIELD_CLASS} disabled={loading} value={config.pushMode === 'third-party' ? getThirdPartyPushProviderMeta(config.thirdPartyPush?.provider).id : 'ntfy'} onChange={event => {
                const provider = event.target.value;
                // ntfy remains on the existing UnifiedPush path. Presentation must not migrate stored pushMode.
                if (provider === 'ntfy') { if (config.pushMode === 'third-party') void handleSwitchPushMode('web-push'); }
                else void handleSelectThirdPartyProvider(provider as ThirdPartyPushProvider);
              }}>
                <option value="ntfy">ntfy（UnifiedPush）</option>
                {pushProviders.map(provider => <option key={provider.id} value={provider.id}>{provider.label}</option>)}
              </select>
            </div>
          </>}

          {config.pushMode === 'third-party' ? (
            (() => {
              const tp = config.thirdPartyPush || { provider: pushProviders[0].id, token: '' };
              const providerMeta = getThirdPartyPushProviderMeta(tp.provider);
              const liveValidation = validateThirdPartyPushConfig(tp);
              const savedAndMatched = Boolean(
                liveValidation.ok
                && pushStatus?.hasSubscription
                && pushStatus?.thirdPartyProvider === providerMeta.id,
              );
              const liveDetail = !liveValidation.ok
                ? liveValidation.error
                : !config.workerUrl?.trim()
                  ? '请先填写 Worker 地址。'
                  : savedAndMatched
                    ? `第三方推送：${providerMeta.shortLabel}`
                    : `已填写 ${providerMeta.shortLabel} 配置，请点击下方「保存并登记推送」生效。`;
              return (
                <div className="space-y-3">
                  <details className="amsg-disclosure amsg-details">
                    <summary>说明<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
                    <p className="text-xs leading-relaxed text-slate-500">
                      {IS_IOS_PACKAGE ? '通过手机上的第三方推送 App 转发系统级通知。打开 App 时会自动从云端收件箱拉取完整角色消息。' : <>
                      通过手机上的第三方推送 App 转发系统级通知，可绕过老版本 iOS 不支持网页推送（Web Push）的限制，
                      也不受 Google 推送服务器在国内网络波动的影响。打开 SullyOS 时会自动从云端收件箱拉取完整角色消息。</>}
                    </p>
                  </details>

                  {!nativeApp && <div className={CARD_CLASS}>
                    <div className={CARD_HEADER_CLASS}>
                      <span className={CARD_TITLE_CLASS}>选择推送平台</span>
                    </div>
                    {pushProviders.map((item) => {
                      const selected = !showNtfyInfo && providerMeta.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => void handleSelectThirdPartyProvider(item.id as ThirdPartyPushProvider)}
                          className={ROW_CLASS}
                        >
                          <ChoiceMark checked={selected} />
                          <span className={`${ROW_TITLE_CLASS} min-w-0 flex-1`}>{item.label}</span>
                          <span className={CARD_META_CLASS}>{item.badge}</span>
                        </button>
                      );
                    })}
                    {!IS_PACKAGED_APP && <button type="button" aria-label="ntfy（APK 自动连接）" aria-pressed={showNtfyInfo} onClick={() => setShowNtfyInfo(true)} className={ROW_CLASS}>
                      <ChoiceMark checked={showNtfyInfo} />
                      <span className={`${ROW_TITLE_CLASS} min-w-0 flex-1`}>ntfy</span><span className={CARD_META_CLASS}>APK 自动连接</span>
                    </button>}
                  </div>}

                  {!IS_PACKAGED_APP && showNtfyInfo ? <div className={`${CALLOUT_INFO_CLASS} space-y-2`} role="status">
                    <h4 className="font-semibold">ntfy · 在 Android App 中连接</h4>
                    <p>请在 Android App 的「通知与设备 → 第三方推送 App」选择「ntfy（UnifiedPush）」，然后连接通知。</p>
                    <p>网页无法调用 App 的自动连接，请在原设备上检查或重新连接。</p>
                  </div> : <div className={`${CARD_CLASS} space-y-3 py-4`}>
                  <p className="text-xs leading-relaxed text-slate-500">
                    {pushProviders.find(item => item.id === providerMeta.id)?.helpText ?? providerMeta.helpText}
                  </p>

                  <div>
                    <div className="flex items-start justify-between">
                      <label className={FIELD_LABEL_CLASS}>
                        {providerMeta.tokenLabel}
                      </label>
                      {tp.token ? (
                        <button
                          type="button"
                          onClick={() => setShowThirdPartyToken((v) => !v)}
                          className="relative before:absolute before:-inset-x-2 before:-top-3.5 before:-bottom-1.5 before:content-[''] text-xs font-medium text-slate-500 hover:text-slate-700 px-1"
                        >
                          {showThirdPartyToken ? '隐藏' : '显示'}
                        </button>
                      ) : null}
                    </div>
                    <ApiSecretInput
                      revealed={showThirdPartyToken}
                      value={tp.token || ''}
                      onApply={next => {
                        const nextToken = next;
                        if (!nextToken) setShowThirdPartyToken(false);
                        patchConfig({
                          pushMode: 'third-party',
                          thirdPartyPush: {
                            ...tp,
                            provider: providerMeta.id,
                            token: nextToken,
                          },
                        });
                      }}
                      placeholder={providerMeta.tokenPlaceholder}
                      className={`${FIELD_CLASS} font-mono`}
                    />
                  </div>

                  {providerMeta.supportsCustomServer ? (
                    <div>
                      <label className={FIELD_LABEL_CLASS}>
                        自定义服务器地址（可选，留空用官方服务器）
                      </label>
                      <ApiInput
                        type="text"
                        value={tp.serverUrl || ''}
                        onChange={(e) => patchConfig({
                          pushMode: 'third-party',
                          thirdPartyPush: {
                            ...tp,
                            provider: providerMeta.id,
                            serverUrl: e.target.value,
                          },
                        })}
                        placeholder={providerMeta.defaultServerOrigin || 'https://'}
                        className={`${FIELD_CLASS} font-mono`}
                      />
                    </div>
                  ) : null}

                  {liveDetail ? (
                    <p className={`mx-1 text-xs leading-[18px] ${savedAndMatched ? 'text-emerald-700' : 'text-orange-700'}`}>
                      {liveDetail}
                    </p>
                  ) : null}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveThirdPartyPush()}
                      disabled={loading}
                      className={MODAL_PRIMARY_BUTTON_CLASS}
                    >
                      {loading ? '处理中...' : '保存并登记推送'}
                    </button>
                    {isConnected && pushStatus?.hasSubscription ? (
                      <button
                        type="button"
                        onClick={() => void handleSendTestPush()}
                        disabled={loading || globallyPaused}
                        className={MODAL_SECONDARY_BUTTON_CLASS}
                      >
                        发送测试通知
                      </button>
                    ) : null}
                  </div>
                  </div>}
                </div>
              );
            })()
          ) : (
            // 说明和两颗按钮放进一张卡片：次要按钮的浅灰底和页面底色几乎一样，直接摆在页面上会看不出是按钮。
            <div className={`${CARD_CLASS} space-y-3 py-4`}>
              {nativeApp ? (
                <p className="text-xs leading-relaxed text-slate-500">
                  保持 ntfy 在后台运行，并允许本 App 发送通知。更换设备后，请在此重新连接通知，接收位置将切换到此设备。
                </p>
              ) : IS_IOS_PACKAGE ? (
                <>
                  <p className="text-xs leading-relaxed text-slate-500">
                    更换手机后，请在新手机上点击「开启通知与推送」，之后通知仅发送至新手机。
                  </p>
                  <details className="amsg-disclosure amsg-details">
                    <summary>数据去向<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
                    <p className="text-xs leading-relaxed text-slate-500">
                      通知经苹果推送服务送达此 iPhone，转发服务器和苹果仅经手加密后的内容。
                    </p>
                  </details>
                </>
              ) : (
                <p className="text-xs leading-relaxed text-slate-500">
                  更换设备或浏览器后，请在新设备上点击「开启通知与推送」，新订阅会覆盖原有订阅，之后通知仅发送至新设备。
                </p>
              )}
              {pushStatus?.needsDistributor ? (
                <a
                  href="https://docs.ntfy.sh/subscribe/phone/"
                  target="_blank"
                  rel="noreferrer"
                  className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] block text-xs font-bold text-primary-text underline"
                >
                  安装并打开 ntfy（选择无 Firebase 版本）
                </a>
              ) : null}
              {pushStatus?.detail ? (
                <p className={`text-xs leading-relaxed ${pushStatus.hasSubscription && pushStatus.permission === 'granted' ? 'text-slate-500' : 'text-orange-700'}`}>{pushStatus.detail}</p>
              ) : null}
              {pushCheckError ? (
                <div role="alert" className="space-y-2 text-xs text-orange-700">
                  <p>{pushCheckError}</p>
                  <button type="button" onClick={() => void refreshPushStatus(config)} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] font-bold underline">
                    重试推送检查
                  </button>
                </div>
              ) : null}
              <div className="flex gap-2">
                <button
                  onClick={handleCreateSubscription}
                  disabled={loading || globallyPaused || !isConnected}
                  className={MODAL_PRIMARY_BUTTON_CLASS}
                >
                  {/* 按钮文案按当前状态写：已经开着时点它是重建一遍订阅，不写成「开启」 */}
                  {loading ? '处理中...' : nativeApp ? (pushStatus?.hasSubscription && !nativePermissionMissing ? '重新连接通知' : '连接 ntfy 并开启通知') : pushStatus?.hasSubscription ? '重新连接通知' : '开启通知与推送'}
                </button>
                {isConnected && pushStatus?.hasSubscription ? (
                  <button
                    type="button"
                    onClick={() => void handleSendTestPush()}
                    disabled={loading || globallyPaused}
                    className={MODAL_SECONDARY_BUTTON_CLASS}
                  >
                    发送测试通知
                  </button>
                ) : null}
              </div>
            </div>
          )}
          {onOpenPushStatus && !workspaceSection && <button type="button" onClick={onOpenPushStatus} className="flex w-full items-center gap-1 py-3 text-left text-xs font-semibold text-primary-text">查看通知状态与补收<CaretRight size={14} aria-hidden="true" /></button>}
    </>
  );

  /* 云端生成：私聊（即时对话）以及日程、人格模拟、梦境、见面、哔哔、查手机、记忆整理交给云端跑。私聊几道门缺一不可，缺哪道就把哪道写出来——
     置灰而不说原因的话，用户只会反复点它。
     开着但有门没过时状态不能只写「已开启」——那几道门是真的会让这一轮走本地生成的，
     标成绿色的「已开启」就是在骗人：用户以为聊天在云端跑，实际一直在本地。 */
  const instantStatusText = !instantChatOn ? '私聊未开启' : instantChatBlockedReason ? '私聊已开启 · 暂不生效' : '私聊已开启';
  const instantStatusClass = !instantChatOn ? 'text-slate-500' : instantChatBlockedReason ? 'text-amber-700' : 'text-emerald-700';
  const instantBody = (
    <>
      {instantChatBlockedReason ? (
        <p className="text-xs leading-relaxed text-orange-700">{instantChatBlockedReason}</p>
      ) : null}
      {/* 容易被读成「秒回、不走模型」，说明里第一句先把这个误会拆掉，再讲两种差在哪。 */}
      <details className="amsg-disclosure amsg-details">
        <summary>说明<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
        <div className="space-y-2.5 pb-3 text-xs leading-relaxed text-slate-500">
          <p>
            云端生成并非即时回复。内容仍由你配置的模型生成，等待时间与 API 费用均与平时相同，区别仅在于<strong>生成位置</strong>。
          </p>
          <div className="border-t border-slate-100 divide-y divide-slate-100">
            <div className="py-2.5">
              <p className="font-bold text-slate-600">本机生成</p>
              <p>在此设备的页面中生成。生成完成前页面需保持打开，切到后台、锁屏或 App 被关闭都会中断本次生成。</p>
            </div>
            <div className="py-2.5">
              <p className="font-bold text-primary-text">云端生成</p>
              <p>在你的云端后端中生成，完成后送回此设备。请求提交后关闭 App 也不受影响，返回时即可看到内容。</p>
            </div>
          </div>
          <p>
            私聊开启云端生成后不逐字显示，生成期间显示「正在输入…」；仅在云端明确报错时提示重发，生成或重试期间会持续等待（LLM 响应慢不视为失败）。
          </p>
        </div>
      </details>
      <AmsgCloudGenSettings
        prefix={tabPrefix}
        instantOn={instantChatOn}
        instantDisabled={loading || (!globallyPaused && !instantChatOn && !!instantChatBlockedReason)}
        onToggleInstant={() => void handleToggleInstantChat()}
        cloudGen={config.cloudGen}
        disabled={loading}
        onChangeCloudGen={(key, patch) => void handleCloudGenChange(key, patch)}
      />
    </>
  );

  // 卡片里的行：调用处负责套 CARD_CLASS。
  const advancedBody = (
            <>
              <div className={ROW_CLASS}>
                <span className={`${ROW_TITLE_CLASS} min-w-0 flex-1`}>X-User-Id</span>
                <span className="shrink-0 font-mono text-[13px] text-slate-500">{maskActiveMsgUserId(config.userId)}</span>
              </div>
              <details className="amsg-details border-t border-slate-100">
                <summary className={`${COLLAPSE_ROW_CLASS} min-h-[56px] text-sm text-slate-700`}>说明<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
                <p className="pb-4 text-xs leading-[18px] text-slate-500">
                  发布的 Worker 代码默认 CORS 全开
                  （<code className="font-mono">origin: '*'</code>），如需限制来源，请改为自己站点的域名后再部署。
                </p>
              </details>
            </>
  );

  // ── 引导 ────────────────────────────────────────────────────────────────────

  // 引导里的推送、云端生成两步，里面的选择器各自带卡片，这里只摆一行标题和状态，不再外套一层框。
  const cardHeader = (title: string, status: string, statusClass: string) => (
    <div className="mx-1 flex items-center justify-between gap-3">
      <span className="text-sm font-semibold text-slate-700">{title}</span>
      <span className={`text-xs font-bold ${statusClass}`}>{status}</span>
    </div>
  );
  // 首次部署把「装后端」拆成小步，进度条按小步连同后面三步一起数；其余情况按四大步。
  const progressSteps = deploySubStep > 0 ? [...DEPLOY_SUBSTEPS, ...GUIDE_STEPS.slice(1)] : GUIDE_STEPS;
  const progressIndex = deploySubStep > 0 ? (guideStep === 1 ? deploySubStep : DEPLOY_SUBSTEPS.length + guideStep - 1) : guideStep;
  /** 还在「装后端」的问答和教程小步里（最后一小步是部署本身，按原来的规则放行）。 */
  const inDeployQuestion = guideStep === 1 && deploySubStep > 0 && deploySubStep < DEPLOY_SUBSTEPS.length;
  const deployQuestionAnswered = deploySubStep === 1 ? Boolean(networkAnswer) : deploySubStep === 2 ? Boolean(accountAnswer) : true;
  const stepHeader = (title: string, desc = '') => (
    <div className="space-y-2">
      <div className="amsg-subpage-head !mb-3"><BackButton onClick={exitGuide} /><p className="text-base font-semibold">配置向导</p></div>
      <div className="flex gap-1.5" aria-hidden="true">
        {progressSteps.map((name, index) => (
          <span key={name} className={`h-1 flex-1 rounded-full ${index < progressIndex ? 'bg-primary' : 'bg-slate-200'}`} />
        ))}
      </div>
      <p className="text-xs font-bold text-primary-text">
        第 {progressIndex} 步，共 {progressSteps.length} 步 · {progressSteps[progressIndex - 1]}
      </p>
      <h4 className="text-base font-bold text-slate-800">{title}</h4>
      {desc && <p className="text-xs leading-relaxed text-slate-500">{desc}</p>}
    </div>
  );

  const guideContent = guideStep === 0 ? (
    <>
      <AmsgIntroDemo />
      <h4 className="text-base font-bold text-slate-800 text-center">App 关着，TA 也能来找你</h4>
      <p className="text-xs leading-relaxed text-slate-500">
        通常情况下，角色仅能在页面打开时发送消息，App 关闭后便无法收到。主动消息 2.0 会为你部署一个持续运行的云端后台：到达设定时间后，由它生成角色的消息，并通过通知发送到你的手机。
      </p>
      <ul className="bg-primary/5 rounded-2xl p-4 space-y-2 text-xs leading-relaxed text-slate-600">
        <li><strong>TA 会自行安排时间联系你</strong>，你也可以为 TA 设定每天的发送时间。</li>
        <li><strong>你长时间未发消息时</strong>，TA 的「离开后消息」可直接推送到手机。</li>
        <li><strong>聊天也可由云端生成</strong>：发送消息后即使关闭 App，回复生成后也会推送给你。</li>
      </ul>
      {/* 数据会进用户自己的 Worker 这件事，要在动手装之前就说，不能等装完才在折叠区里看到。 */}
      <div className="space-y-1.5 text-xs leading-relaxed text-slate-500">
        <p><strong className="text-slate-700">所需准备：</strong>一个 Cloudflare 账号（免费版即可），用时两三分钟。</p>
        <p>
          <strong className="text-slate-700">数据说明：</strong>消息内容、提示词和 API Key 会存入此后台及其数据库。后台部署在你自己的账号中，数据不会存入项目方的服务器；一键部署和后台调用搜索等工具时，请求默认经项目的网络代理转发。如不接受，请勿开启。
        </p>
      </div>
      <button
        type="button"
        onClick={() => setView('panel')}
        className="w-full min-h-[44px] text-center text-xs font-semibold text-slate-500"
      >
        跳过引导，直接查看全部设置
      </button>
    </>
  ) : inDeployQuestion && deploySubStep === 1 ? (
    <>
      {stepHeader('你的网络环境是否通常处于大陆，或连接 Cloudflare 海外服务不稳定？')}
      <SegmentedControl
        aria-label="网络环境"
        options={[{ value: 'yes', label: '是' }, { value: 'no', label: '否' }]}
        value={networkAnswer}
        onChange={setNetworkAnswer}
      />
      {/* 选「是」也不强制打开：之后在后台连接页还能改。 */}
      {networkAnswer === 'yes' && relayToggle}
    </>
  ) : inDeployQuestion && deploySubStep === 2 ? (
    <>
      {stepHeader('是否已有 Cloudflare 账号？')}
      <SegmentedControl
        aria-label="Cloudflare 账号"
        options={[{ value: 'yes', label: '有' }, { value: 'no', label: '没有' }]}
        value={accountAnswer}
        onChange={setAccountAnswer}
      />
      {accountAnswer === 'no' && <div className="space-y-2">
        <a href={CF_SIGNUP_URL} target="_blank" rel="noreferrer" className={MODAL_PRIMARY_BUTTON_CLASS}>注册 Cloudflare<ArrowUpRight size={16} aria-hidden="true" /></a>
        <p className={tutorialTextClass}>免费版即可满足需要。注册完成后返回此处，点击「下一步」。</p>
      </div>}
    </>
  ) : inDeployQuestion ? (
    <>
      {stepHeader('创建 Cloudflare Token')}
      <a
        href={CF_TOKEN_URL}
        target="_blank"
        rel="noreferrer"
        onClick={() => trackEvent('打开 2.0 部署外链', { target: 'CF面板' })}
        className={MODAL_PRIMARY_BUTTON_CLASS}
      >
        前往 Cloudflare 创建 Token<ArrowUpRight size={16} aria-hidden="true" />
      </a>
      <ol className={`${tutorialTextClass} space-y-2 list-decimal list-outside pl-4`}>
        <li>点击 <strong>Create Token</strong> → 在 Policies 中点击 <strong>Start from scratch</strong> → <strong>Start with an Account policy</strong>，账号保持 All accounts。</li>
        <li>在搜索框中依次搜索并勾选以下三项：
          <ul className="mt-1 space-y-0.5 list-disc list-outside pl-4">
            <li><code className="font-mono">Workers Scripts</code> : 勾选 Read 和 Edit</li>
            <li><code className="font-mono">D1</code> : 勾选 Read 和 Edit</li>
            <li><code className="font-mono">Account Settings</code> : 仅勾选 Read</li>
          </ul>
        </li>
        <li>有效期和 IP 限制无需修改，点击 <strong>Continue to summary</strong>，确认列出以上五项后点击 <strong>Create Token</strong>，并复制生成的 Token（仅显示一次）。</li>
      </ol>
      {tokenTutorialLink}
    </>
  ) : guideStep === 1 ? (
    <>
      {deploySubStep > 0 ? stepHeader('粘贴 Token，开始部署') : stepHeader(
        replacementNotice ? '等待旧任务结束' : reconfigure === 'review' ? '确认后台连接' : '部署你自己的后端',
        replacementNotice ? '进度已保存，新后台暂不接收任务。' : reconfigure === 'review' ? '检查地址并重新验证，再依次确认通知、云端生成和角色设置。' : '',
      )}
      {isConnected && reconfigure !== 'review' && !replacementPlan ? (
        <div className={CARD_CLASS}>
          <div className={ROW_CLASS}>
            <span className="min-w-0 flex-1">
              <span className={ROW_TITLE_CLASS}>后端已连接</span>
              <span className={`${ROW_SUB_CLASS} font-mono break-all`}>{config.workerUrl}</span>
            </span>
          </div>
        </div>
      ) : (
        <>
          {deployCard}
          {/* 地址和密钥那几栏只在一键部署已经把地址填好、正在等它生效时出现（重走向导时就是现有地址）。 */}
          {!replacementPlan && config.workerUrl?.trim() ? (
            <><div className={CARD_CLASS}>{workerBody}</div>
              {reconfigure === 'review' && <div className={CARD_CLASS}><AmsgNavRow disabled={loading || provisioning} onClick={() => openExistingSetup()} title="改用连接码或备份恢复连接" /></div>}
            </>
          ) : <>
            {/* 首次部署在第一小步问过网络环境，中转开关在那里；重新部署时就地留一份。 */}
            {deploySubStep === 0 && relayToggle}
            {/* 首屏已经分开了「第一次用」和「曾使用过或正在使用」，引导里不再放接回入口；只有旧弹窗模式还指去全部设置。 */}
            {!replacementPlan && !workspaceSection && <button
              type="button"
              onClick={() => setView('panel')}
              className="w-full min-h-[44px] text-center text-xs font-semibold text-slate-500"
            >
              已有后端地址？前往全部设置填写
            </button>}
          </>}
        </>
      )}
    </>
  ) : guideStep === 2 ? (
    <>
      {stepHeader(
        '让消息送达手机',
        nativeApp ? '连接 ntfy，并在手机系统弹窗中允许 App 发送通知。'
          : IS_IOS_PACKAGE ? '请点击下方按钮，并在系统询问是否允许通知时选择「允许」。'
            : '请点击下方按钮，并在浏览器询问是否允许通知时选择「允许」。',
      )}
      {cardHeader(pushTitle, pushStatusText, pushStatusClass)}
      <div className="space-y-4">{pushBody}</div>
    </>
  ) : guideStep === 3 ? (
    <>
      {stepHeader('确认云端生成开关')}
      {cardHeader('云端生成（防杀后台）', instantStatusText, instantStatusClass)}
      <div className="space-y-3">{instantBody}</div>
    </>
  ) : (
    <>
      {/* 全局配好只是「能用」，角色那边的开关不开的话一条都不会来——引导在前一步就结束的话，
          用户会以为装坏了。所以单独占一屏，不跟别的内容挤在一起。 */}
      {stepHeader(
        '为每个角色单独开启',
        '未开启的角色不会主动联系你。',
      )}
      <ol className="bg-primary/5 rounded-2xl p-4 space-y-2 text-xs leading-relaxed text-slate-600 list-decimal list-outside pl-8">
        <li>回到和 TA 的聊天。</li>
        <li>点击输入框旁边的<strong>「+」</strong>，打开功能菜单。</li>
        <li>找到<strong>「主动消息 2.0」</strong>，开启<strong>「启用主动消息 2.0」</strong>开关。</li>
      </ol>
      {workspaceSection ? (
        <p className="text-xs leading-relaxed text-slate-500">完成后也可以在「功能总览」中进入各角色的配置页。</p>
      ) : null}
    </>
  );

  // ── 面板 ────────────────────────────────────────────────────────────────────

  const cronPaused = cronState?.kind === 'known' && !cronState.enabled;
  // 功能总览能力表：Worker 以体检探测为准（这一刻连不连得上），旧 Worker 没有体检端点也算版本过旧。
  const capabilityWorker = !diagnosticsProbe ? 'checking' as const
    : diagnosticsProbe.reachable ? (workerOutdated || workerVersion?.state === 'outdated' ? 'outdated' as const : 'ok' as const)
      : diagnosticsProbe.unsupported ? 'outdated' as const : 'unreachable' as const;
  const capabilityPush = checkingPush || (!pushStatus && !pushCheckError) ? 'checking' as const
    : pushCheckError ? 'error' as const : pushStatus?.hasSubscription ? 'ok' as const : 'none' as const;
  const panelTabs = [
    { id: 'worker', label: '后端连接', attention: !isConnected || workerOutdated || workerVersion?.state === 'outdated' || cronPaused },
    { id: 'push', label: '通知设置', attention: Boolean(pushCheckError) || nativePermissionMissing || Boolean(pushStatus && !pushStatus.hasSubscription) },
    { id: 'instant', label: '云端生成', attention: instantChatOn && Boolean(instantChatBlockedReason) },
    { id: 'diagnostics', label: '运行体检', attention: diagnosticLevel === 'bad' || diagnosticLevel === 'warn' },
    { id: 'privacy', label: '数据去向' },
    { id: 'advanced', label: '高级管理' },
  ];
  const globalSwitchCard = config.workerUrl?.trim() ? (
        <div className={`rounded-2xl border px-4 py-3.5 flex items-center justify-between gap-3 ${
          globallyEnabled ? 'bg-white border-slate-200' : 'bg-amber-50 border-amber-200'
        }`}>
          <div className="min-w-0">
            <div className="text-xs font-bold text-slate-700">
              主动消息 2.0 总开关 · {globallyEnabled ? '开启' : '已暂停'}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              {globallyEnabled
                ? '暂停后会立即停止本机所有 Worker 请求、后台同步与云端生成，同时尽力暂停云端定时触发，连接与角色配置原样保留。'
                : '当前已暂停全部 Worker / 中转请求，聊天在本机直接生成。如需恢复云端主动消息或修改远端配置，请开启此开关。'}
            </p>
          </div>
          <Switch
            checked={globallyEnabled}
            aria-label="主动消息 2.0 总开关"
            disabled={loading || provisioning}
            onChange={() => void handleToggleMasterSwitch()}
          />
        </div>
      ) : null;
  const panelContent = (
    <>
      {globalSwitchCard}
      {!globallyPaused && cronPaused && <p className="text-xs leading-relaxed text-amber-700">后台任务已暂停，到点的消息不会发送。恢复后仅补发延迟一小时以内的。</p>}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span className={isConnected ? 'text-slate-500' : 'text-amber-700'}>后端{globallyPaused ? '已暂停' : isConnected ? '已连接' : '未连接'}</span>
        <span className={pushStatusClass}>通知{pushStatusText}</span>
      </div>
      <AmsgTabBar tabs={panelTabs} selected={panelTab} onSelect={setPanelTab} label="主动消息设置分区" prefix={tabPrefix} />
      {pushCheckError && panelTab !== 'push' && <div role="status" className="text-xs text-amber-700 space-y-2"><p>{pushCheckError}</p><button type="button" onClick={() => void refreshPushStatus(config)} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] font-semibold underline">重试推送检查</button></div>}
      {panelTabs.map(tab => <div key={tab.id} id={`${tabPrefix}-panel-${tab.id}`} role="tabpanel" aria-labelledby={`${tabPrefix}-tab-${tab.id}`} hidden={panelTab !== tab.id} className="amsg-config-panel">
        {panelTab === tab.id && <div className="space-y-3">
          {tab.id === 'worker' && <>{deployCard}<h3>后端 Worker</h3><div className={CARD_CLASS}>{workerBody}</div></>}
          {tab.id === 'push' && <><h3>{pushTitle}</h3>{pushBody}</>}
          {tab.id === 'instant' && <><div className="flex flex-wrap items-center justify-between gap-2"><h3>云端生成（防杀后台）</h3><span className={`text-xs ${instantStatusClass}`}>{instantStatusText}</span></div>{instantBody}</>}
          {tab.id === 'diagnostics' && (diagnosticsCard || <p className="text-xs text-slate-500 leading-relaxed">连接后端后，可以在这里检查运行状态。</p>)}
          {tab.id === 'privacy' && <><h3>数据存储位置</h3><div className="text-xs leading-relaxed text-slate-600 space-y-3">
            <p>开启 2.0 后，主动消息内容、提示词和相关配置都会进入你自己部署的 Worker 及其 D1 数据库。</p>
            <p>Worker 和数据库均属于你自己，数据不会存入项目方的服务器。但一键部署、后台调用搜索 / Notion / 飞书{packageHas('xiaohongshu') ? ' / 小红书' : ''}工具时，请求默认经项目的网络代理转发；开启「大陆连接优化」后，发送至 Worker 的请求还会经过官方中转。数据入库后，能够访问该 Worker / 数据库的人（即你自己）可以看到这些内容。</p>
            <p>如不接受将私密提示词、API Key 存入自己部署的服务，请勿开启 2.0。</p>
          </div></>}
          {tab.id === 'advanced' && <><h3>高级信息与云端管理</h3><div className={CARD_CLASS}>{advancedBody}</div></>}
        </div>}
      </div>)}
      <p className="text-xs leading-relaxed text-slate-500">主动消息需按角色单独开启：在与 TA 的聊天中点击「+」→「主动消息 2.0」。</p>
      <button type="button" onClick={() => { setGuideStep(0); setView('guide'); }} className="w-full py-2 text-left text-xs font-semibold text-slate-500">重新查看功能介绍</button>
    </>
  );

  // 跟 Worker 打交道的（首次连接、体检、地址与更新）都在第一格；换机是偶尔才做的事，排在后面。
  const modernTabs = [
    { id: 'connection', label: '后台连接', attention: !isConnected || workerOutdated || workerVersion?.state === 'outdated' || cronPaused || diagnosticLevel === 'bad' || diagnosticLevel === 'warn' },
    { id: 'migration', label: '换机与迁移' },
    { id: 'cloud', label: '数据管理' },
    { id: 'advanced', label: '高级设置' },
  ];
  // 已连接时临时清空地址（准备换自己的域名）仍算已连接，不能把编辑框换成首次连接的入口。
  const keepsConnectedView = isConnected || Boolean(config.initializedAt && savedWorkerUrlRef.current.trim());
  // 子页左上角的返回：一个面板只留这一个出口，底部不再放「返回」文字按钮。
  const subpageHead = (title: string) => <div className="amsg-subpage-head"><BackButton onClick={() => { backWithinSettings(); }} /><h4>{title}</h4></div>;
  const connectionContent = <div className="amsg-section-body">
      {replacementHint && !reconfigure && !existingSetup && <div className="amsg-connect-notice">
        <div><strong>有未完成的重新配置</strong><p>{replacementHint.scriptName}</p></div>
        <button type="button" onClick={() => { reconfigureOrigin.current = { view, step: guideStep }; setReconfigure('backend'); }}>继续重新配置<CaretRight size={14} aria-hidden="true" /></button>
      </div>}
      {reconfigure === 'backend' ? <>
        {subpageHead('重新部署后台')}
        <AmsgConnectionTransfer key="reconfigure-backend" config={config} onApply={handleRestoreConnection} receive intent="redeploy" initialScriptName={replacementHint?.scriptName} onRedeploy={handleRedeploy} active={isOpen && !covered && connectionVisible} />
      </> : existingSetup && existingPage === 'code' ? <>
        {subpageHead('原设备仍可使用')}
        <AmsgConnectionTransfer key="existing-code" part="code" config={config} onApply={handleRestoreConnection} receive active={isOpen && !covered && connectionVisible} />
        {relayToggle}
      </> : existingSetup && existingPage === 'backup' ? <>
        {subpageHead('有带后台连接的备份')}
        <p className="amsg-caption">导出备份时需勾选「包含主动消息 2.0 的后端连接」，恢复时同意恢复连接。</p>
        {onRestoreBackup && <button type="button" className={MODAL_PRIMARY_BUTTON_CLASS} onClick={onRestoreBackup}>从备份恢复</button>}
      </> : existingSetup && existingPage === 'token' ? <>
        {subpageHead('用 Cloudflare Token 重新部署')}
        {/* Cloudflare 不返回已存的密钥，只有 Token 时接不回原身份，找到后台后能做的只有换全部密钥重新部署。 */}
        <div className="space-y-2">
          <p className="amsg-caption">仅凭 Token 无法取回原有密钥，找到后台后将更换全部密钥并使用新数据库重新部署。如有连接码或备份，请返回上一步选择对应选项。</p>
          <p className="amsg-caption">忘记 Token：在 Cloudflare 的 API Tokens 页对原 Token 点击 Roll，然后粘贴新生成的 Token。</p>
        </div>
        <AmsgConnectionTransfer key="existing-token" part="token" intent="redeploy" config={config} onApply={handleRestoreConnection} receive initialToken={cfToken} discoveryRequest={discoveryRequest} onDiscoveryStarted={() => setDiscoveryRequest(null)} onRedeploy={handleRedeploy} active={isOpen && !covered && connectionVisible} />
        {relayToggle}
      </> : existingSetup && existingPage === 'manual' ? <>
        {subpageHead('手动部署')}
        {manualSetupTutorial}
        {/* workerBody 里已经带着「大陆连接优化」，这里不再另放一份。 */}
        <div className={CARD_CLASS}>{workerBody}</div>
      </> : existingSetup ? <>
        {/* 每一行只对应一种手上有的东西，选了再进对应的子页。 */}
        {subpageHead('选择恢复方式')}
        <section className={`amsg-existing-options ${CARD_CLASS}`} aria-label="选择恢复方式">
          <AmsgNavRow onClick={() => setExistingPage('code')} title="原设备仍可使用" sub="在原设备生成连接码，并粘贴到此处" />
          <AmsgNavRow onClick={() => setExistingPage('backup')} title="有带后台连接的备份" sub="从个人备份恢复后台连接" />
          <AmsgNavRow onClick={() => setExistingPage('token')} title="记得或能重置 Cloudflare Token" sub="能登录 Cloudflare 账号即可，找到原后台后更换全部密钥并重新部署" />
          {/* 手动部署的后台也算「装过」：没有连接码、只有地址和共享密钥时从这里填。 */}
          {!keepsConnectedView && <AmsgNavRow onClick={() => { setExistingPage('manual'); trackEvent('展开 2.0 部署指引', { mode: '直接填地址' }); }} title="手动部署，有地址和共享密钥" sub="填写 Worker 地址连接" />}
        </section>
      </> : !keepsConnectedView && guideStep === 0 ? <>
        {/* 只问一件事：装没装过。接回、填地址、接不回时的重新部署都在「装过」那边。 */}
        <div>
          <div className={`amsg-start-options ${CARD_CLASS}`}>
            <AmsgNavRow onClick={startFirstDeploy} title={<>首次使用：一键部署<em className="amsg-option-badge">推荐</em></>} sub="准备 Cloudflare Token，后台将自动部署" />
            <AmsgNavRow onClick={() => openExistingSetup()} title="曾使用过或正在使用" sub="连接原有后台，或使用 Cloudflare Token 重新部署" />
          </div>
          <p className={CARD_CAPTION_CLASS}>后台部署在你自己的 Cloudflare 账号中，会保存主动消息所需的上下文和 API Key。</p>
        </div>
      </> : view === 'guide' ? guideContent : <>
        {diagnosticsCard}
        <section className={CARD_CLASS} aria-label="后台连接">
          <div className={`amsg-page-heading ${CARD_HEADER_CLASS}`}>
            <span className="min-w-0">
              <span className={`amsg-connection-state ${CARD_TITLE_CLASS}`}><i />{isConnected ? '已保存后台连接' : '等待连接验证'}</span>
              <span className={`amsg-endpoint ${ROW_SUB_CLASS} break-all`}>{config.workerUrl}</span>
            </span>
          </div>
          <div className="border-t border-slate-100">{workerBody}</div>
        </section>
        {/* 「此设备的通知」和「重新运行设置向导」都是跳去别处的入口，排在同一张卡片里。 */}
        <div className={CARD_CLASS}>
          <AmsgNavRow onClick={onOpenPushStatus} title="此设备的通知" sub={pushStatusText} meta={<span className={CARD_META_CLASS}>查看</span>} />
          {keepsConnectedView && !reconfigure && <AmsgNavRow disabled={loading || provisioning} onClick={startReviewGuide} title="重新运行设置向导" sub="逐步检查连接、通知和功能开关，不会删除数据" />}
        </div>
      </>}
    </div>;
  // 会改动云端的操作都集中在这里，从上到下破坏性递增。新加的同类操作按破坏性插进对应位置，
  // 别再散到别的分区；就近修复的入口（通知页的重置订阅、后台连接里的恢复后台任务）可以另留一份。
  const dataContent = <AmsgConnectionGate connected={isConnected} onConnect={() => setFeatureTab('connection')}>
    <section className={CARD_CLASS} aria-label="数据与重置">
        {onOpenPushStatus && <AmsgNavRow onClick={onOpenPushStatus} title="重置推送订阅" sub="仅重建此设备的通知通道" />}
        {cronState && <AmsgNavRow disabled={loading} onClick={() => { if (cronState.kind === 'token-missing') setFeatureTab('connection'); handleCronTriggerClick(); }}
          title={cronPausedNow ? '恢复后台任务' : '暂停后台任务'} sub={cronPausedNow ? '已暂停，恢复后仅补发延迟一小时以内的' : '到点的主动消息暂不发送，可随时恢复'} />}
        {onOpenCloudData && <AmsgNavRow onClick={onOpenCloudData} title="按项清理云端数据" sub="查看云端保存的任务、上下文和凭据，勾选删除" />}
        <AmsgNavRow danger disabled={loading || provisioning} onClick={() => void handleWipeCloudData()} title="清空云端数据" sub="全部删除，后台连接和密钥保留" />
        <AmsgNavRow danger disabled={loading || provisioning} onClick={() => { reconfigureOrigin.current = { view, step: guideStep, tab: 'cloud' }; setReconfigure('backend'); setFeatureTab('connection'); }} title="重新部署后台" sub="更换全部密钥和数据库，旧任务不再接续，其他设备需重新连接" />
    </section>
  </AmsgConnectionGate>;
  const migrationContent = <div className="amsg-section-body">
      <AmsgConnectionTransfer config={config} onApply={handleRestoreConnection} onRestoreBackup={onRestoreBackup} onRedeploy={handleRedeploy} active={isOpen && !covered && migrationVisible} />
      <div>
      <details className={`amsg-details amsg-backup-note ${CARD_CLASS}`} aria-label="数据与备份说明">
        <summary className={`${COLLAPSE_ROW_CLASS} min-h-[56px] text-sm text-slate-700`}>数据与备份说明<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary>
        <div className="space-y-4 pb-4">
          <section className="space-y-3"><h5>数据保存在你自己的账号中</h5><p>主动消息的上下文、提示词与 API Key 会进入你部署的 Worker 及其 D1 数据库。项目不额外接入中心消息服务器。</p></section>
          <section className="space-y-3"><h5>个人换机备份</h5><p>个人云端备份会自动带上 2.0 的地址、密钥、原用户身份和设置。使用文件换机时，在「备份与恢复」勾选「导出文件包含主动消息 2.0 的后端连接」。恢复时同意恢复连接，再为新设备开启通知。</p><p>如仅需转移后台连接，可在本页生成连接码。连接码不包含角色和聊天记录。</p></section>
          <section className="space-y-3"><p>「迁入独立用户」保留目的地后台，不接续来源任务。</p></section>
        </div>
      </details>
      {/* 安全提醒，不收进折叠：拿到连接码或带连接的备份就能访问后台。 */}
      <p className={CARD_CAPTION_CLASS}>连接码和包含后端连接的备份，都能用于访问你的后台，请仅保存在自己的设备上。分享给他人的备份请勿勾选后端连接。</p>
      </div>
    </div>;
  const workspaceContent = <>
    <div hidden={workspaceSection !== 'overview'} className="amsg-section-body">
      <AmsgVisitedPanel active={isOpen && workspaceSection === 'overview'}>
      <AmsgConnectionGate connected={isConnected} onConnect={() => onSelectWorkspace?.('config')}>
        <AmsgOverview connected={isConnected} active={isOpen && !covered && workspaceSection === 'overview'} enabled={globallyEnabled} cronEnabled={cronState ? cronState.kind === 'token-missing' || cronState.enabled : null} instantEnabled={instantChatOn} busy={loading || provisioning} instantBlockedReason={instantChatBlockedReason}
          cloudGen={config.cloudGen} onChangeCloudGen={(key, patch) => void handleCloudGenChange(key, patch)}
          worker={capabilityWorker} push={capabilityPush} instantCapabilityBlocked={instantChatBlocker === 'Worker太旧' ? '后台版本暂不支持，需要更新' : ''} onOpenPush={() => onSelectWorkspace?.('push')}
          characters={characters} characterGroups={characterGroups} onConfigureCharacter={isConnected ? onConfigureCharacter : undefined} onToggleEnabled={() => void handleToggleMasterSwitch()} onToggleInstant={() => void handleToggleInstantChat()}
          onToggleCron={() => {
            // 缺钥匙时补钥匙的表单在维护页，带用户过去。
            if (cronState?.kind === 'token-missing') { setFeatureTab('connection'); onSelectWorkspace?.('features'); }
            handleCronTriggerClick();
          }} onOpenMaintenance={() => { setFeatureTab('connection'); onSelectWorkspace?.('features'); }} />
      </AmsgConnectionGate>
      </AmsgVisitedPanel>
    </div>
    <div hidden={workspaceSection !== 'push'} className="amsg-section-body">
      <AmsgVisitedPanel active={isOpen && workspaceSection === 'push'}>
      <AmsgConnectionGate connected={isConnected} onConnect={() => onSelectWorkspace?.('config')}>
      <div className="amsg-notification-controls space-y-4">{pushBody}</div>
      {workspaceSection === 'push' && <PushSubscriptionPanel workspace active={!covered && isConnected} addToast={addToast} testResult={testPushResult}>
        <details className="amsg-faq amsg-details border-t border-slate-100"><summary className={`${COLLAPSE_ROW_CLASS} min-h-[56px] text-sm text-slate-700`}>常见问题<AmsgIcon name="chevron" className="amsg-details-chevron ml-auto" /></summary><div className="space-y-1 pb-4 text-xs leading-[18px] text-slate-500"><h5 className="pt-1 text-[13px] font-semibold text-slate-600">显示已连接，但未收到通知？</h5><p>请先点击「发送测试通知」并查看手机通知栏。连接状态仅说明配置情况，系统权限、后台运行限制和网络也会影响通知显示。</p><h5 className="pt-3 text-[13px] font-semibold text-slate-600">更换设备后，旧设备是否仍会收到通知？</h5><p>同一身份仅登记一个接收位置，后登记的设备会替换之前的设备。如需切换回来，请在原设备重新连接通知。</p></div></details>
      </PushSubscriptionPanel>}
      </AmsgConnectionGate>
      </AmsgVisitedPanel>
    </div>
    <div hidden={workspaceSection !== 'features' && workspaceSection !== 'config'} className="amsg-section-body">
      <AmsgVisitedPanel active={isOpen && (workspaceSection === 'features' || workspaceSection === 'config')}>
      <AmsgTabBar tabs={modernTabs} selected={featureTab} onSelect={setFeatureTab} label="后台管理分区" prefix={`${tabPrefix}-features`} />
      {modernTabs.map(tab => <div key={tab.id} role="tabpanel" id={`${tabPrefix}-features-panel-${tab.id}`} aria-labelledby={`${tabPrefix}-features-tab-${tab.id}`} hidden={featureTab !== tab.id} className="amsg-feature-content space-y-4">
        <AmsgVisitedPanel active={isOpen && (workspaceSection === 'features' || workspaceSection === 'config') && featureTab === tab.id}>
        {tab.id === 'connection' && connectionContent}
        {tab.id === 'migration' && migrationContent}
        {tab.id === 'cloud' && dataContent}
        {tab.id === 'advanced' && <div><p className="mx-1 mb-2 text-xs leading-[18px] text-slate-500">仅在手动部署或排查网页推送时需要打开。</p><div className={CARD_CLASS}><AmsgNavRow onClick={onOpenVapid} title="推送凭据（VAPID）" />{advancedBody}</div></div>}
        </AmsgVisitedPanel>
      </div>)}
      </AmsgVisitedPanel>
    </div>
  </>;
  const inGuide = view === 'guide' && reconfigure !== 'backend' && (!workspaceSection || (connectionVisible && !existingSetup && guideStep > 0));
  const closeButton = (
    <button
      onClick={onClose}
      className={MODAL_SECONDARY_BUTTON_CLASS}
    >
      返回设置
    </button>
  );

  return (
    <>
    <SettingsDetailPage
      isOpen={isOpen}
      hidden={covered || pauseConfirmOpen || relayConfirmOpen}
      title={workspaceSection ? '' : '主动消息设置'}
      onClose={onClose}
      footer={!inGuide ? undefined : (
        <>
          {guideStep === 0 ? closeButton : (
            <button
              onClick={backWithinSettings}
              disabled={loading || provisioning}
              className={MODAL_SECONDARY_BUTTON_CLASS}
            >
              上一步
            </button>
          )}
          {/* 第 1 步没连上就不放行：后面几步都要问这台后端，跳过去只会看到一排开不了的开关。 */}
          {/* 问答小步答了才放行；教程小步直接放行。 */}
          <button
            onClick={() => {
              if (guideStep === 0) startFirstDeploy();
              else if (inDeployQuestion) setDeploySubStep(step => step + 1);
              else if (guideStep < GUIDE_STEPS.length) setGuideStep(step => step + 1);
              else { setView('panel'); setReconfigure(null); reconfigureOrigin.current = null; setGuideStep(0); onSelectWorkspace?.('overview'); }
            }}
            disabled={loading || provisioning || (inDeployQuestion ? !deployQuestionAnswered : guideStep === 1 && !canContinueConnection)}
            className={MODAL_PRIMARY_BUTTON_CLASS}
          >
            {guideStep === 0 ? '开始配置'
              : inDeployQuestion ? '下一步'
              : guideStep === 1 ? (canContinueConnection ? '下一步' : reconfigure === 'review' ? '验证后继续' : '部署后继续')
              : guideStep === 2 ? (pushStatus?.hasSubscription ? '下一步' : '暂时跳过')
              : guideStep === 3 ? '下一步'
              : '完成'}
          </button>
        </>
      )}
    >
      <div ref={topRef} className={`space-y-4 text-sm text-slate-600 ${workspaceSection ? 'amsg-modern-content' : ''}`}>
        <AmsgRescueSettingsBanner />
        {configLoadError ? (
          <div role="alert" className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 text-xs text-amber-700 space-y-2">
            <p>{configLoadError}</p>
            <button type="button" onClick={() => void refresh().catch(() => {})} className="relative before:absolute before:-inset-x-2 before:-inset-y-2.5 before:content-[''] font-bold underline">
              重试读取配置
            </button>
          </div>
        ) : null}
        {workspaceSection ? workspaceContent : inGuide ? guideContent : panelContent}
      </div>
    </SettingsDetailPage>
    {/* 最终确认独立于配置子页，返回优先取消确认。 */}
    <ConfirmDialog
      isOpen={pauseConfirmOpen}
      title="暂停后台任务"
      message="暂停后，到点的主动消息、离开后消息和见面提醒均不发送，云端生成不受影响。恢复后仅补发延迟一小时以内的，更早的作废，每天或每周重复的顺延至下一次。"
      confirmText="暂停"
      variant="warning"
      onConfirm={() => void applyCronTrigger(false)}
      onCancel={() => setPauseConfirmOpen(false)}
    />
    <RelayConsentDialog
      isOpen={relayConfirmOpen}
      onConfirm={() => {
        setRelayConfirmOpen(false);
        void saveRelay(true, true);
      }}
      onCancel={() => setRelayConfirmOpen(false)}
    />
    {confirmDialog}
    </>
  );
};

export default React.memo(ActiveMsgGlobalSettingsModal);
