// 自定义 App 调宿主接口的总入口：主应用收到 App 的 call 后只经过这里。
// 授权、次数上限和「什么算用户触发」的规则都在这个文件里，设计见 docs/custom-apps.md「开放接口」「调模型」「识图与语音合成」。
//
// 调用方是不可信的 App 代码：method 和每个参数都要检查。读数据、发请求、弹确认都是注入进来的，
// 这里只管「能不能做、要不要问、算哪一类」。

import {
  AUDIO_DATA_MAX_LENGTH,
  CHAT_RECENT_DEFAULT,
  CHAT_RECENT_MAX,
  MEMORY_QUERY_MAX_LENGTH,
  MEMORY_RECALL_PER_DAY_DEFAULT,
  MEMORY_RECALL_PER_MINUTE,
  MODEL_BATCH_MAX,
  MODEL_INPUT_MAX_LENGTH,
  MODEL_KIND_LIMITS,
  MODEL_MAX_MESSAGES,
  NETWORK_PER_DAY,
  NETWORK_PER_MINUTE,
  SPEECH_TEXT_MAX_LENGTH,
  STATUS_TEXT_MAX_LENGTH,
  USER_TAP_WINDOW_MS,
  VISION_IMAGE_MAX_LENGTH,
  VISION_PROMPT_MAX_LENGTH,
  WRITE_AUTO_PER_DAY_DEFAULT,
  WRITE_BATCH_MAX,
} from './limits';
import { HostApiError, type HostErrorCode } from './protocol';
import { readCustomAppAudio, type CustomAppAudioData } from './audioData';
import { stripInvisibleChars } from './shortcutText';
import { WRITE_TARGET_RULES, type CustomAppWriteCard } from './writeTargets';
import {
  buildNetworkRequest, customAppSecretKey, networkHost, networkSecretIds, networkValueNames, previewNetworkRequest, readNetworkValues,
  type CustomAppNetworkCall, type CustomAppNetworkPreview,
} from './network';
import { markSignalShownInPlace } from '../requestFailure';
import { modelPurposeKind } from './types';
import { cleanCustomAppWidgetValues, customAppWidgetText } from './widgets';
import type {
  CustomAppCharacter,
  CustomAppChatMessage,
  CustomAppGrants,
  CustomAppLaunch,
  CustomAppManifest,
  CustomAppModelKind,
  CustomAppModelLimits,
  CustomAppModelPurpose,
  CustomAppNetworkSecret,
  CustomAppPickedImage,
  CustomAppOwnWorldbookEntry,
  CustomAppPermission,
  CustomAppWorldbookEntry,
  CustomAppWritePurpose,
  CustomAppWriteTarget,
  InstalledCustomApp,
} from './types';

export interface CustomAppModelMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * 交给数据层去发的一次模型请求。include* 是这个 App 已获授权的范围，拼提示词时不得超出。
 * 聊天记录不由宿主往里带：App 要用就自己先调 chat.recent（那边有它自己的授权），再放进 messages。
 */
export interface CustomAppModelRequest {
  purpose: CustomAppModelPurpose;
  system: string;
  messages: CustomAppModelMessage[];
  /** App 要的输出上限；不传就用对话 API 设的那个。数据层按对话 API 的设置封顶。 */
  maxTokens?: number;
  /** 以这个角色的身份生成；不指定就是只有 system 和 messages 的普通请求。 */
  characterId?: string;
  includeUserProfile: boolean;
  includeMemory: boolean;
  /** App 被关掉时中止。 */
  signal: AbortSignal;
  /**
   * App 要流式结果时才有：正文每多出一段就调一次，参数是新增的那段。思考内容不给。
   * 拼起来等于最后返回的完整正文；用户的接口没开流式时，结束前一次给完。
   */
  onText?: (delta: string) => void;
}

/** 读数据和发请求。找不到角色时返回 null；其余失败抛 HostApiError。 */
export interface CustomAppHostData {
  character(id: string): Promise<CustomAppCharacter | null>;
  userProfile(): Promise<{ name: string; persona: string }>;
  recentChat(characterId: string, limit: number): Promise<CustomAppChatMessage[]>;
  recallMemory(characterId: string, query: string): Promise<string[]>;
  /** 日度记忆，旧的在前；from、to 是 YYYY-MM-DD，含两端，不给就不限。 */
  dailyMemories(characterId: string, from?: string, to?: string): Promise<{ date: string; content: string }[]>;
  /** 月度总结，旧的在前。 */
  monthlyMemories(characterId: string): Promise<{ month: string; content: string }[]>;
  /** 角色对用户的印象，拼成提示词里那种文字；没有时是 null。 */
  impression(characterId: string): Promise<string | null>;
  /** 角色挂载的、自定义 App 场景里模型可能看到的世界书条目。 */
  worldbookEntries(characterId: string): Promise<CustomAppWorldbookEntry[]>;
  /** 这个 App 写过、现在还在的世界书条目。 */
  ownWorldbookEntries(): Promise<CustomAppOwnWorldbookEntry[]>;
  /** 角色的纪念日，不带约定。 */
  anniversaries(characterId: string): Promise<{ title: string; date: string }[]>;
  /** 以这个角色（或不指定角色）发请求时，有没有可用的对话 API。 */
  hasModelApi(characterId?: string): boolean;
  generate(request: CustomAppModelRequest): Promise<string>;
  /** 用户配好了识图 API 没有。 */
  hasVisionApi(): boolean;
  /** 用用户的识图 API 看一张图，返回回答的文字。 */
  describeImage(request: CustomAppVisionRequest): Promise<string>;
  /** 这个角色配了音色、用户配了语音服务，能合成语音。 */
  canSpeak(characterId: string): boolean;
  /** 用这个角色的音色合成一段语音，返回宿主播放用的地址。地址不交给 App。 */
  synthesizeSpeech(request: { characterId: string; text: string; signal: AbortSignal }): Promise<string>;
  /** 写之前的检查（角色还在不在、哔哔打开过没有），不满足抛 HostApiError。在消耗名额、弹确认之前跑。 */
  checkWrite(target: CustomAppWriteTarget, characterId: string | undefined): Promise<void>;
  /** 执行一次写入并记账，返回这笔写入的编号。 */
  write(request: CustomAppWriteRequest): Promise<string>;
}

/** 交给数据层的一次识图。image 是校验过的 data:image 内嵌图片。 */
export interface CustomAppVisionRequest {
  purpose: CustomAppModelPurpose;
  image: string;
  /** App 的提问；不给就让模型描述这张图。 */
  prompt?: string;
  signal: AbortSignal;
}

/** 宿主的播放：语音合成和 App 自带的声音都由宿主播，App 拿不到音频。实现在 hostAudio.ts。 */
export interface CustomAppHostAudio {
  /** 播一段合成好的语音，播完（或被停掉）才返回；新的一段开始时停掉上一段。播不出来抛 HostApiError。 */
  speak(url: string): Promise<void>;
  stopSpeech(): void;
  /** 播 App 自带的一段声音（校验过的数据，类型由宿主定），开始播了返回编号。 */
  play(sound: CustomAppAudioData, options: { volume: number; loop: boolean }): Promise<number>;
  /** 停一路；不给编号停全部。 */
  stop(id?: number): void;
  /** App 关掉：全部停掉。 */
  dispose(): void;
}

/** 联网用到的宿主能力：发请求（networkSend.ts），读写用户填的密钥（installed.ts）。 */
export interface CustomAppHostNetwork {
  /** 失败一律抛 network_failed。App 被关掉时中止。 */
  send(call: CustomAppNetworkCall, signal: AbortSignal): Promise<{ status: number; text: string }>;
  /** 用户给这个 App 填过的密钥，键是 customAppSecretKey。 */
  loadSecrets(): Promise<Record<string, string>>;
  saveSecret(secretId: string, value: string): Promise<void>;
}

/** 用户放行之后交给数据层的一次写入。目标和身份只来自入口，fields 是宿主校验、剥过看不见字符的内容。 */
export interface CustomAppWriteRequest {
  purpose: CustomAppWritePurpose;
  characterId?: string;
  /** 确认框里显示的原文，记进写入记录。 */
  text: string;
  fields: Record<string, string>;
  /** 这次有没有弹确认问过用户。 */
  asked: boolean;
  /** HTML 卡片才有。 */
  card?: CustomAppWriteCard;
}

/** 确认框里的一笔。 */
export interface CustomAppWriteItem {
  characterId?: string;
  text: string;
  /** HTML 卡片才有：预览里不加载的登记图片、消毒去掉了几处。 */
  card?: CustomAppWriteCard;
}

/** 写入的确认框。items 至少一笔，同一个入口一次写几笔时逐笔列出、一次答完。canSkip：过审的 App 才有「这个入口以后不再询问」。 */
export interface CustomAppWriteConfirm {
  purpose: CustomAppWritePurpose;
  items: CustomAppWriteItem[];
  canSkip: boolean;
}

/** 按角色给的几项和它们在授权记录里的字段。包里把它们标成必需时，挑角色的那一下连它们一起给。 */
const CHARACTER_GRANT_FIELDS = { 'chat.read': 'chatRead', 'memory.recall': 'memoryRecall', 'calendar.read': 'calendarRead' } as const;
export type CustomAppCharacterPermission = keyof typeof CHARACTER_GRANT_FIELDS;

export type CustomAppGrantRequest =
  | { permission: 'user.profile' }
  | { permission: CustomAppCharacterPermission; characterId: string };

export interface CustomAppPickOptions {
  /** 挑了就一起授权的项，选择器上要写明。 */
  bundle: CustomAppCharacterPermission[];
  /** 启动前的必需项：取消就不启动。 */
  required: boolean;
  /** 弹窗里另有「沿用上次的授权」，只在启动前问必需项、又有留底时。 */
  restorable?: boolean;
}

/** 一次挑几个角色。offer：包里申请了、没标成必需的按角色权限，选择器上各给一个默认不勾的选项。 */
export interface CustomAppPickManyOptions {
  bundle: CustomAppCharacterPermission[];
  offer: CustomAppCharacterPermission[];
}

/** 用户在启动前的弹窗里点了「沿用上次的授权」。用独有的值，和角色标识、同意与否都不会混。 */
export const RESTORE_HELD_GRANTS = Symbol('restore-held-grants');

/** 宿主画的确认界面。全部画在 App 够不着的那一层；没人点的超时由实现方按拒绝处理。 */
export interface CustomAppHostUi {
  /** 用户取消时返回 null。 */
  pickCharacter(options: CustomAppPickOptions): Promise<string | null | typeof RESTORE_HELD_GRANTS>;
  /** 一次挑几个，按勾选的先后排；extra 是用户另外勾上、对这几位一起授权的项。取消时返回 null。 */
  pickCharacters(options: CustomAppPickManyOptions): Promise<{ ids: string[]; extra: CustomAppCharacterPermission[] } | null>;
  /** required：启动前的必需项，拒绝就不启动。restorable 同 CustomAppPickOptions。 */
  confirmGrant(request: CustomAppGrantRequest, required: boolean, restorable?: boolean): Promise<boolean | typeof RESTORE_HELD_GRANTS>;
  /**
   * timeout：胶囊一直没人点。和拒绝同样处理，只在统计上分开。
   * 三种胶囊上都有「这次打开期间都同意」（session）；识图和语音合成带了 canSkip（过审的 App）时另有「不再提醒」（always）。
   * batch：sully.model.confirm 的一批角色，每位一次，合成一颗胶囊问；这时不带 characterId。
   */
  confirmModel(request: { purpose: CustomAppModelPurpose; characterId?: string; batch?: string[]; canSkip?: boolean }): Promise<'once' | 'session' | 'always' | 'deny' | 'timeout'>;
  /** sully.images.pick()：宿主的选图弹窗，用户取消返回 null。 */
  pickImage(): Promise<CustomAppPickedImage | null>;
  /**
   * 写入前的确认，盖在 App 上、不设超时。always：放行并且这个入口以后不再询问。
   * dismissed：App 关掉时还没答，和拒绝同样处理，只在统计上分开。
   */
  confirmWrite(request: CustomAppWriteConfirm): Promise<'allow' | 'always' | 'deny' | 'dismissed'>;
  /** 联网缺密钥时请用户填。用户取消返回 null。 */
  askNetworkSecret(secret: CustomAppNetworkSecret): Promise<string | null>;
  /** 第一次连某个主机前的目标提示。dismissed：App 关掉时还没答，和拒绝同样处理，只在统计上分开。 */
  confirmNetworkHost(host: string): Promise<'allow' | 'deny' | 'dismissed'>;
  /** 带填值的请求每次发之前的确认。session：这次打开期间同一条请求不再问。 */
  confirmNetworkRequest(request: { label: string; preview: CustomAppNetworkPreview }): Promise<'once' | 'session' | 'deny' | 'dismissed'>;
  /** 用户触发的调用碰到保险上限，问用户要不要继续。 */
  confirmOverLimit(kind: 'rate' | 'daily', modelKind: CustomAppModelKind): Promise<boolean>;
  /** 自动触发的次数今天用完了。每种调用类型一次运行里只会调一次。 */
  notifyAutoLimit(modelKind: CustomAppModelKind): void;
  /** 有模型请求在跑，状态栏据此亮指示。 */
  setModelBusy(busy: boolean): void;
  /** 调模型失败（不含 App 关掉时的中止）：宿主在顶部写明原因。App 照旧只收到短码。 */
  notifyModelFailed(modelKind: CustomAppModelKind, error: unknown): void;
}

/**
 * 每日计数的几个数。auto、user 是对话的自动和用户触发；识图、语音合成另记两对；
 * recall 是单独调召回记忆的次数，autoWrite 是自动触发的写入次数，network 是联网次数。除了对话的两个，没有过就没有这一项。
 */
export type CustomAppUsageKey = 'auto' | 'user' | 'recall' | 'autoWrite' | 'visionAuto' | 'visionUser' | 'speechAuto' | 'speechUser' | 'network';
export type CustomAppUsageCounts = { auto: number; user: number } & Partial<Record<Exclude<CustomAppUsageKey, 'auto' | 'user'>, number>>;

/** 今天已经调了多少次，跨启动保留。 */
export interface CustomAppModelUsage {
  get(): CustomAppUsageCounts;
  add(kind: CustomAppUsageKey): void;
}

/** 三种调用类型各自的每日计数记在哪两个数上。 */
const USAGE_KEYS: Record<CustomAppModelKind, { auto: CustomAppUsageKey; user: CustomAppUsageKey }> = {
  chat: { auto: 'auto', user: 'user' },
  vision: { auto: 'visionAuto', user: 'visionUser' },
  speech: { auto: 'speechAuto', user: 'speechUser' },
};

/** 给使用统计看的经过。只有固定的类别，不带 App、角色、用途和任何内容。 */
export type CustomAppHostEvent =
  /** many：一次挑几个的那种。offered：选择器上有没有可以顺带授权的选项，extra：用户勾了没有。 */
  | { type: 'pick'; picked: boolean; many?: { offered: boolean; extra: boolean } }
  /** 启动前问必需的权限，问了才有这一条。 */
  | { type: 'launch-gate'; passed: boolean }
  | { type: 'grant'; permission: CustomAppGrantRequest['permission']; allowed: boolean }
  | { type: 'model-confirm'; answer: 'once' | 'session' | 'always' | 'deny' | 'timeout'; modelKind: CustomAppModelKind; batch?: true }
  /** 请求没发出去就被拦下。 */
  | { type: 'model-blocked'; code: HostErrorCode; modelKind: CustomAppModelKind }
  | { type: 'model-done'; kind: 'auto' | 'user'; ok: boolean; modelKind: CustomAppModelKind }
  /** 写入在确认之前就被拒。目标和触发方式在认出入口之后才有。 */
  /** grantDenied：写记忆宫殿时用户拒绝了读取记忆的授权（code 是 denied），和自动入口拒绝过后不再问分开。 */
  | { type: 'write-blocked'; code: HostErrorCode; grantDenied?: true; target?: CustomAppWriteTarget; trigger?: 'user' | 'auto'; source: InstalledCustomApp['source'] }
  /** 写入走到确认（或免确认）之后的结局。stored：真去写了的结果，被拒绝的没有。 */
  | {
      type: 'write';
      answer: 'allow' | 'always' | 'deny' | 'dismissed' | 'no-ask';
      /** duplicate：写记忆宫殿时和已有记忆太像，被跳过、什么都没写。partial：一次写几笔，只写成了一部分。 */
      stored?: 'ok' | 'failed' | 'limit' | 'duplicate' | 'partial';
      /** 一次写几笔的那种，整批一条。 */
      batch?: true;
      target: CustomAppWriteTarget;
      trigger: 'user' | 'auto';
      source: InstalledCustomApp['source'];
    }
  /** 写入确认上的「让 AI 判断」，每点一次、收场时一条。answered：判断还在跑时用户直接答复了，请求中止；closed：App 被关掉。 */
  | { type: 'write-judge'; target: CustomAppWriteTarget; result: 'done' | 'failed' | 'answered' | 'closed' }
  /** 判断过的写入确认被用户答复。judge 是最后一次判断的结果。 */
  | { type: 'write-judged-answer'; judge: 'done' | 'failed'; allowed: boolean }
  /** 拒绝写入后顶部出了「已拒绝 · 举报」胶囊。 */
  | { type: 'report-pill' }
  /** 联网的目标提示和带填值确认被答复。不带主机、地址和请求 id。 */
  | { type: 'network-host'; answer: 'allow' | 'deny' | 'dismissed' }
  | { type: 'network-confirm'; answer: 'once' | 'session' | 'deny' | 'dismissed' }
  /** 联网请求没发出去就被拦下。code 为 denied 是这次运行里拒绝过、不再问；missingSecret：用户没给密钥。 */
  | { type: 'network-blocked'; code: HostErrorCode; missingSecret?: true }
  /** 联网请求发出去之后的结局，HTTP 状态不看，有响应就算 ok。 */
  | { type: 'network-done'; ok: boolean };

export interface CustomAppHostOptions {
  manifest: CustomAppManifest;
  /** 只有过审的 App 才认「写入不再询问」。 */
  source: InstalledCustomApp['source'];
  grants: CustomAppGrants;
  modelLimits?: CustomAppModelLimits;
  /** 授权有变化时落库。 */
  saveGrants(grants: CustomAppGrants): Promise<void>;
  /** 有上次的授权可以沿用时才给：恢复并落库，返回恢复之后的整份授权；这个 App 已经不在了返回 null。 */
  restoreHeldGrants?(): Promise<CustomAppGrants | null>;
  storage: { call(method: string, args: unknown[]): Promise<unknown> };
  data: CustomAppHostData;
  ui: CustomAppHostUi;
  /** 宿主的播放。不给就放不出声音：朗读和 App 自带的声音报 unavailable。 */
  audio?: CustomAppHostAudio;
  usage: CustomAppModelUsage;
  /** 联网。不给就报 unavailable。 */
  network?: CustomAppHostNetwork;
  track?: (event: CustomAppHostEvent) => void;
  now?: () => number;
  /** 这次是怎么打开的，sully.launch() 原样给 App。只由宿主填；不给就是从桌面或应用管理打开。 */
  launch?: CustomAppLaunch;
  /** 跳到某个角色的私聊。跳走就离开了运行页，App 按关闭的流程收尾。 */
  openChat?: (characterId: string) => void;
}

/** 桥交过来的这次调用的情况，见 hostBridge.ts 的 CustomAppCallContext。part 只有经桥的调用才有。 */
type CallContext = { tap: boolean; taps?: number; part?: (value: unknown) => void };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const invalid = () => new HostApiError('invalid_argument');
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** 识图收的图片：和渲染器 img src 同一组位图格式，base64 内嵌。不收网络地址：没过审的包不能借宿主联网。 */
const VISION_IMAGE_PATTERN = /^data:image\/(png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+={0,2}$/;

export function createCustomAppHost(options: CustomAppHostOptions) {
  const { manifest, storage, data, ui, usage, audio } = options;
  const now = options.now ?? Date.now;
  const track = options.track ?? (() => undefined);
  const blocked = (code: HostErrorCode, modelKind: CustomAppModelKind) => {
    track({ type: 'model-blocked', code, modelKind });
    return new HostApiError(code);
  };
  let grants = options.grants;
  const launch: CustomAppLaunch = options.launch ?? { source: 'launcher' };

  // 用户这次运行里拒绝过的授权不再重复问，下次打开再问；否则 App 可以一直弹确认弹到用户点同意。
  const deniedThisRun = new Set<string>();
  // 「这次打开期间都同意」，按用途加角色记。
  const modelApprovedThisRun = new Set<string>();
  // sully.model.confirm 问过、还没用掉的调用，键同上，每个键一次。值是那次确认算用户触发还是自动触发，用掉时按它计数。
  // 最多留一批：再问一批（不管哪个用途、用户同不同意）就全部作废，免得一下点按换来的次数越攒越多、之后没人点也能用
  const confirmedCalls = new Map<string, 'auto' | 'user'>();
  // 用户刚在宿主的选择器或授权弹窗里点过同意：这也是一次真实的点按，而且渲染器看不到（弹窗画在宿主这一层）。
  // 「点按钮 → 挑角色 → 调模型」这种流程里，挑完时渲染器记的那次点按多半已经过期，靠这一笔接上。同样一次只抵一次。
  let hostTapAt = Number.NEGATIVE_INFINITY;
  const hasHostTap = () => now() - hostTapAt <= USER_TAP_WINDOW_MS;
  const takeHostTap = () => {
    const fresh = hasHostTap();
    hostTapAt = Number.NEGATIVE_INFINITY;
    return fresh;
  };
  // 写入的名额：最近一次真实点按给的那一次，不设时限、写一次用掉，和调模型的资格互不占用。
  // App 里的点按和宿主弹窗里的点按共用这一个名额，新点按覆盖旧的，任何时刻最多一次；
  // 分开记的话，挑角色那一下会一直攒着，等到「一次点按连写两笔」时被第二笔用上。
  // 渲染器报来的是点按总数，比上次看到的大就说明之后有过新的点按。
  let writeTapsSeen = 0;
  let writeQuota = false;
  const noteHostTap = () => {
    hostTapAt = now();
    writeQuota = true;
  };
  /** 手头有没有没用掉的写入名额，不消耗。 */
  const hasWriteQuota = (taps: number | undefined) => {
    if (taps !== undefined && taps > writeTapsSeen) {
      writeTapsSeen = taps;
      writeQuota = true;
    }
    return writeQuota;
  };
  const takeWriteQuota = (taps: number | undefined) => {
    const had = hasWriteQuota(taps);
    writeQuota = false;
    return had;
  };
  // 对话、识图、语音合成共用：同一时间只有一个请求在跑，确认胶囊不会叠起来。
  let modelBusy = false;
  let abortModel: AbortController | undefined;
  let picking = false;
  let pickingImage = false;
  const autoLimitNotified = new Set<CustomAppModelKind>();
  // 以下两项按调用类型分开记，各管各的上限
  const recentUserCalls: Record<CustomAppModelKind, number[]> = { chat: [], vision: [], speech: [] };
  let recentRecalls: number[] = [];
  // 用户在保险上限的提示里点了继续，今天再多给这么多次；只记在这次运行里。
  const userDailyExtra: Record<CustomAppModelKind, number> = { chat: 0, vision: 0, speech: 0 };

  // 联网不和对话、识图、语音合成共用「同一时间一个请求」，可以并发；App 关掉时一起中止
  const networkAbort = new AbortController();
  // 「这次打开期间都同意」的请求 id
  const networkApprovedThisRun = new Set<string>();
  let recentNetwork: number[] = [];
  let secretValues: Record<string, string> | undefined;

  const requirePermission = (permission: CustomAppPermission) => {
    if (!manifest.permissions.includes(permission)) throw new HostApiError('permission_not_declared');
  };

  /** manifest 里登记过的桌面组件；没登记报 invalid_argument。 */
  const registeredWidget = (id: unknown) => {
    const widget = typeof id === 'string' ? manifest.widgets?.find((item) => item.id === id) : undefined;
    if (!widget) throw invalid();
    return widget;
  };

  // 改授权排队串行做：两项确认同时回来时，后一项要在前一项的结果上改。
  let saving: Promise<void> = Promise.resolve();
  const updateGrants = (change: (current: CustomAppGrants) => CustomAppGrants) => {
    saving = saving.catch(() => undefined).then(async () => {
      const next = change(grants);
      await options.saveGrants(next);
      grants = next;
    });
    return saving;
  };
  const withItem = (list: string[] | undefined, item: string) => (list?.includes(item) ? list : [...(list ?? []), item]);

  const required = manifest.requiredPermissions ?? [];
  const bundle = (Object.keys(CHARACTER_GRANT_FIELDS) as CustomAppCharacterPermission[]).filter((permission) => required.includes(permission));
  const hasBundle = (current: CustomAppGrants, id: string) => bundle.every((permission) => !!current[CHARACTER_GRANT_FIELDS[permission]]?.includes(id));

  /** 把挑中的角色记进授权，连同这几项按角色权限。 */
  const grantPicked = (ids: string[], permissions: CustomAppCharacterPermission[]) => updateGrants((current) => {
    const next = { ...current, characters: ids.reduce(withItem, current.characters ?? []) };
    for (const permission of permissions) {
      const field = CHARACTER_GRANT_FIELDS[permission];
      next[field] = ids.reduce(withItem, current[field] ?? []);
    }
    return next;
  });

  /** 让用户挑一个角色并记进授权；包里标成必需的按角色权限连着一起给。取消或角色已经不在了返回 null。 */
  const pickAndGrant = async (requiredPick: boolean, restorable = false) => {
    const id = await ui.pickCharacter({ bundle, required: requiredPick, ...(restorable ? { restorable } : {}) });
    if (id === RESTORE_HELD_GRANTS) return id;
    const character = id === null ? null : await data.character(id);
    track({ type: 'pick', picked: !!character });
    if (!character) return null;
    // 启动前问必需权限的那一下不算点按：App 的代码还没启动，用户不是在回应它的请求，算了的话 App 一启动就握着一次调模型的资格和一次写入名额
    if (!requiredPick) noteHostTap();
    await grantPicked([character.id], bundle);
    return character;
  };

  /**
   * 一次挑几个。聊天、记忆、纪念日这几项按角色的授权逐个弹的话，挑四位就要再点八九次，所以放在同一个选择器里给用户勾；
   * 默认不勾，没勾的照旧用到时再问。
   */
  const pickManyAndGrant = async () => {
    const offer = (Object.keys(CHARACTER_GRANT_FIELDS) as CustomAppCharacterPermission[]).filter((permission) => manifest.permissions.includes(permission) && !bundle.includes(permission));
    const answer = await ui.pickCharacters({ bundle, offer });
    const extra = offer.filter((permission) => answer?.extra.includes(permission));
    const characters = (await Promise.all((answer?.ids ?? []).map((id) => data.character(id)))).flatMap((character) => (character ? [character] : []));
    const picked = characters.length > 0;
    track({ type: 'pick', picked, many: { offered: offer.length > 0, extra: picked && extra.length > 0 } });
    if (!picked) return null;
    noteHostTap();
    await grantPicked(characters.map(({ id }) => id), [...bundle, ...extra]);
    return characters;
  };

  /** 已经给过的角色里还在的那些。 */
  const grantedCharacters = async () => {
    const found = await Promise.all((grants.characters ?? []).map((id) => data.character(id)));
    return found.flatMap((character) => (character ? [character] : []));
  };

  /**
   * 启动前把包里标成必需的权限问齐，有一项没给就返回 false，App 不启动。
   * 这样用户自己划隐私的边界（不想给就不用这个 App），App 也不用为每一项被拒绝写兜底。
   */
  const ensureRequired = async (): Promise<boolean> => {
    let asked = false;
    const finish = (passed: boolean) => {
      if (asked) track({ type: 'launch-gate', passed });
      return passed;
    };
    // 更新后有上次的授权可以沿用时，缺什么的那个弹窗里顺带给出这个选择，不另弹一个。
    // 沿用之后从头再看一遍还缺什么：上次给的不一定盖得住这一版标成必需的。沿用过或者没恢复成，就只剩逐项问。
    let restore = options.restoreHeldGrants;
    const takeRestored = async () => {
      const run = restore!;
      restore = undefined;
      try {
        grants = (await run()) ?? grants;
      } catch (error) {
        console.error('[custom-app] 恢复上次的授权失败', error);
      }
    };
    for (;;) {
      if (required.includes('user.profile') && !grants.userProfile) {
        asked = true;
        const allowed = await ui.confirmGrant({ permission: 'user.profile' }, true, !!restore);
        if (allowed === RESTORE_HELD_GRANTS) { await takeRestored(); continue; }
        track({ type: 'grant', permission: 'user.profile', allowed });
        if (!allowed) return finish(false);
        await updateGrants((current) => ({ ...current, userProfile: true }));
      }
      // 至少要有一个还在的、必需的按角色权限也给全了的角色
      if (required.includes('characters') && !(await grantedCharacters()).some((character) => hasBundle(grants, character.id))) {
        asked = true;
        const picked = await pickAndGrant(true, !!restore);
        if (picked === RESTORE_HELD_GRANTS) { await takeRestored(); continue; }
        if (!picked) return finish(false);
      }
      return finish(true);
    }
  };

  const requirePickedCharacter = (value: unknown): string => {
    if (typeof value !== 'string' || !value) throw invalid();
    // 没被挑过的角色一律不认，连确认都不弹：App 不该知道用户没给它的角色。
    if (!grants.characters?.includes(value)) throw new HostApiError('character_not_granted');
    return value;
  };

  // 同一项授权正在问的时候又来要，等同一个结果，不再弹第二个确认。
  const asking = new Map<string, Promise<void>>();

  /**
   * 已经给过就放行；没给过就问一次，同意了记下来。
   * noteTap：同意算一次宿主弹窗里的点按。手动入口写记忆宫殿时顺带弹的授权不算，免得它替这笔写入补上点按。
   */
  const requireGrant = (request: CustomAppGrantRequest, { noteTap = true }: { noteTap?: boolean } = {}): Promise<void> => {
    const perCharacter = 'characterId' in request;
    // 用户资料不按角色，用不到 field，下面都先看 perCharacter
    const field = CHARACTER_GRANT_FIELDS[perCharacter ? request.permission : 'chat.read'];
    const granted = perCharacter ? grants[field]?.includes(request.characterId) : grants.userProfile;
    if (granted) return Promise.resolve();
    const key = `${request.permission}|${perCharacter ? request.characterId : ''}`;
    if (deniedThisRun.has(key)) return Promise.reject(new HostApiError('denied'));
    let pending = asking.get(key);
    if (!pending) {
      pending = (async () => {
        const allowed = (await ui.confirmGrant(request, false)) === true;
        track({ type: 'grant', permission: request.permission, allowed });
        if (!allowed) {
          deniedThisRun.add(key);
          throw new HostApiError('denied');
        }
        if (noteTap) noteHostTap();
        await updateGrants((current) =>
          perCharacter ? { ...current, [field]: withItem(current[field], request.characterId) } : { ...current, userProfile: true },
        );
      })().finally(() => asking.delete(key));
      asking.set(key, pending);
    }
    return pending;
  };

  /** 认出这次调用的用途：必须登记过，而且是这个接口的那种类型。 */
  const findPurpose = (id: unknown, kind: CustomAppModelKind) => {
    const purpose = manifest.modelPurposes.find((item) => item.id === id);
    if (!purpose || modelPurposeKind(purpose) !== kind) throw new HostApiError('unknown_purpose');
    return purpose;
  };

  const readModelArgs = (raw: unknown) => {
    if (!isRecord(raw)) throw invalid();
    const purpose = findPurpose(raw.purpose, 'chat');
    const system = raw.system === undefined ? '' : raw.system;
    if (typeof system !== 'string') throw invalid();
    // prompt 是「只有一条用户消息」的简写
    const rawMessages = raw.messages === undefined && typeof raw.prompt === 'string' ? [{ role: 'user', content: raw.prompt }] : raw.messages;
    if (!Array.isArray(rawMessages) || rawMessages.length === 0 || rawMessages.length > MODEL_MAX_MESSAGES) throw invalid();
    let length = system.length;
    const messages = rawMessages.map((item: unknown): CustomAppModelMessage => {
      if (!isRecord(item) || (item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string' || !item.content) throw invalid();
      length += item.content.length;
      return { role: item.role, content: item.content };
    });
    if (length > MODEL_INPUT_MAX_LENGTH) throw new HostApiError('input_too_long');
    const maxTokens = raw.maxTokens;
    if (maxTokens !== undefined && (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 1)) throw invalid();
    const characterId = raw.character === undefined ? undefined : requirePickedCharacter(raw.character);
    return { purpose, system, messages, maxTokens, characterId };
  };

  /**
   * 召回会给命中的记忆记一次访问、加强它们之间的关联，和聊天里的召回一样；不设上限的话 App 在循环里调就能把访问次数刷歪。
   * 额度自成一份，不跟调模型的上限挂钩。到了直接拒、不问用户：它不花对话 API 的额度，不值得为它弹窗。
   */
  const checkRecallLimits = () => {
    recentRecalls = recentRecalls.filter((time) => time > now() - 60_000);
    const perDay = options.modelLimits?.recallPerDay ?? MEMORY_RECALL_PER_DAY_DEFAULT;
    if (recentRecalls.length >= MEMORY_RECALL_PER_MINUTE || (usage.get().recall ?? 0) >= perDay) throw new HostApiError('limit_reached');
  };

  /**
   * 次数上限，按调用类型各算各的。自动触发的到顶直接拒；用户触发的碰到保险上限，问用户要不要继续。
   * count：接下来要调几次，一批按人数一次查完。确认过、还没用掉的那些也占着每日的次数。
   */
  const checkModelLimits = async (modelKind: CustomAppModelKind, kind: 'auto' | 'user', count = 1) => {
    const limits = MODEL_KIND_LIMITS[modelKind];
    const limit = (item: typeof limits.auto) => options.modelLimits?.[item.field] ?? item.fallback;
    const held = modelKind === 'chat' ? [...confirmedCalls.values()].filter((value) => value === kind).length : 0;
    const needed = (usage.get()[USAGE_KEYS[modelKind][kind]] ?? 0) + held + count;
    if (kind === 'auto') {
      if (needed <= limit(limits.auto)) return;
      if (!autoLimitNotified.has(modelKind)) {
        autoLimitNotified.add(modelKind);
        ui.notifyAutoLimit(modelKind);
      }
      throw blocked('limit_reached', modelKind);
    }
    const dailyLimit = limit(limits.userDaily);
    if (needed > dailyLimit + userDailyExtra[modelKind]) {
      if (!(await ui.confirmOverLimit('daily', modelKind))) throw blocked('limit_reached', modelKind);
      userDailyExtra[modelKind] += dailyLimit;
    }
    recentUserCalls[modelKind] = recentUserCalls[modelKind].filter((time) => time > now() - 60_000);
    if (recentUserCalls[modelKind].length + count > limit(limits.userMinute)) {
      if (!(await ui.confirmOverLimit('rate', modelKind))) throw blocked('limit_reached', modelKind);
      recentUserCalls[modelKind] = [];
    }
  };

  /** 确认记在「用途 + 角色」上：识图不带角色，就是按用途记；对话和语音合成按用途加角色记。 */
  const approvalKeyOf = (purpose: CustomAppModelPurpose, characterId?: string) => `${purpose.id}|${characterId ?? ''}`;

  /**
   * 单次调用和一批的确认共用的开头：用户触发的认定、声明和实际对不上就拒、没有可用的服务就拒、同一时间一个。
   * ready：用户这边有没有可用的服务，没有就报 unavailableCode，排在查次数和弹确认之前，不计数。
   * confirmed：sully.model.confirm 已经问过的一次。点按在那时认过了，这里不再要，触发方式照那时的算。
   */
  const withModelSlot = async <T>(
    call: { modelKind: CustomAppModelKind; purpose: CustomAppModelPurpose; rendererTap: boolean; confirmed?: 'auto' | 'user'; ready: () => boolean; unavailableCode: HostErrorCode },
    run: (kind: 'auto' | 'user') => Promise<T>,
  ): Promise<T> => {
    const { modelKind, purpose, confirmed } = call;
    const tap = call.rendererTap || hasHostTap();
    // 声明成用户触发却没有对应的点按：直接拒，不占自动触发的名额，安装页上写的和实际做的才对得上。
    if (!confirmed && purpose.trigger === 'user' && !tap) throw blocked('not_user_triggered', modelKind);
    const kind = confirmed ?? (tap ? 'user' : 'auto');
    // 发不出去的请求不该弹确认、占次数
    if (!call.ready()) throw blocked(call.unavailableCode, modelKind);
    // 从这里到请求结束算「在跑」，等用户确认的这段也算，确认胶囊不会叠起来。
    if (modelBusy) throw blocked('busy', modelKind);
    // 宿主弹窗那次点按到这里才用掉：上面两项被拒时留着给下一次。中间没有 await，不会被别的调用抢走
    if (!confirmed && !call.rendererTap) takeHostTap();
    modelBusy = true;
    try {
      return await run(kind);
    } finally {
      modelBusy = false;
    }
  };

  /** 弹胶囊问用户，已经同意过的不问。batch 是 sully.model.confirm 的一批角色，合成一颗问。 */
  const approveModel = async (
    modelKind: CustomAppModelKind, kind: 'auto' | 'user', request: { purpose: CustomAppModelPurpose; characterId?: string; batch?: string[] },
  ) => {
    const { purpose, characterId, batch } = request;
    const keys = batch ? batch.map((id) => approvalKeyOf(purpose, id)) : [approvalKeyOf(purpose, characterId)];
    // 三种都认「这次打开期间都同意」。另外，对话认应用管理里关掉的「每次都先问我」；
    // 识图、语音合成认过审 App 在胶囊上点的「不再提醒」（「每次都先问我」管不到它们）。
    const canSkip = modelKind !== 'chat' && options.source === 'reviewed';
    const noAskKey = modelKind === 'speech' ? keys[0] : purpose.id;
    const skip = keys.every((key) => modelApprovedThisRun.has(key)) || (modelKind === 'chat'
      ? !!grants.modelNoAsk
      : canSkip && !!grants.mediaNoAsk?.includes(noAskKey));
    if (skip) return;
    // 拒绝过的自动调用这次运行里不再问；用户亲手点的每次都可以重新决定。
    if (kind === 'auto' && keys.some((key) => deniedThisRun.has(`model|${key}`))) throw blocked('denied', modelKind);
    const answer = await ui.confirmModel({ purpose, characterId, ...(batch ? { batch } : {}), ...(modelKind === 'chat' ? {} : { canSkip }) });
    track({ type: 'model-confirm', answer, modelKind, ...(batch ? { batch: true as const } : {}) });
    if (answer === 'deny' || answer === 'timeout') {
      for (const key of keys) deniedThisRun.add(`model|${key}`);
      throw new HostApiError('denied');
    }
    if (answer === 'session') for (const key of keys) modelApprovedThisRun.add(key);
    if (answer === 'always' && canSkip) await updateGrants((current) => ({ ...current, mediaNoAsk: withItem(current.mediaNoAsk, noAskKey) }));
  };

  /** 对话、识图、语音合成共用的一条路：发出去就计数、App 关掉时中止。send 是真正发请求的那一步，拿到中止信号。 */
  const runModelCall = <T>(call: {
    modelKind: CustomAppModelKind;
    purpose: CustomAppModelPurpose;
    characterId?: string;
    rendererTap: boolean;
    ready: () => boolean;
    unavailableCode: HostErrorCode;
    send: (signal: AbortSignal) => Promise<T>;
  }): Promise<T> => {
    const { modelKind, purpose, characterId } = call;
    const key = approvalKeyOf(purpose, characterId);
    const confirmed = confirmedCalls.get(key);
    return withModelSlot({ ...call, confirmed }, async (kind) => {
      // 确认过的一次，次数上限在那时已经按整批查过。这里再查的话，没有新的点按 App 也能反复弹「是否继续」
      if (!confirmed) {
        await checkModelLimits(modelKind, kind);
        await approveModel(modelKind, kind, { purpose, characterId });
      }
      confirmedCalls.delete(key);
      // 发出去就计数，失败的也算：额度多半已经花了，也免得 App 靠反复失败绕开上限。
      usage.add(USAGE_KEYS[modelKind][kind]);
      if (kind === 'user') recentUserCalls[modelKind].push(now());
      ui.setModelBusy(true);
      const abort = new AbortController();
      abortModel = abort;
      markSignalShownInPlace(abort.signal);
      try {
        const result = await call.send(abort.signal);
        track({ type: 'model-done', kind, ok: true, modelKind });
        return result;
      } catch (error) {
        track({ type: 'model-done', kind, ok: false, modelKind });
        if (!abort.signal.aborted) ui.notifyModelFailed(modelKind, error);
        throw error;
      } finally {
        abortModel = undefined;
        ui.setModelBusy(false);
      }
    });
  };

  /**
   * sully.model.confirm：接下来要以这几位的身份各调一次对话，一颗胶囊问完。同意后每位有一次不再弹胶囊、也不再要点按的调用，
   * 发出去就用掉。再问一批时上一批剩下的先作废，用户拒绝了新的一批也不会接着用旧的。
   */
  const confirmBatch = async (raw: unknown, rendererTap: boolean) => {
    requirePermission('model');
    if (!isRecord(raw)) throw invalid();
    const purpose = findPurpose(raw.purpose, 'chat');
    if (!Array.isArray(raw.characters) || raw.characters.length === 0 || raw.characters.length > MODEL_BATCH_MAX) throw invalid();
    // 不用 map：它跳过数组里的空位，胶囊上会少一位、次数却多一次
    const batch = Array.from(raw.characters, (id) => requirePickedCharacter(id));
    if (new Set(batch).size !== batch.length) throw invalid();
    if ((await Promise.all(batch.map((id) => data.character(id)))).includes(null)) throw new HostApiError('character_not_granted');
    return withModelSlot({
      modelKind: 'chat', purpose, rendererTap, ready: () => batch.every((id) => data.hasModelApi(id)), unavailableCode: 'no_api',
    }, async (kind) => {
      confirmedCalls.clear();
      await checkModelLimits('chat', kind, batch.length);
      await approveModel('chat', kind, { purpose, batch });
      for (const id of batch) confirmedCalls.set(approvalKeyOf(purpose, id), kind);
    });
  };

  const generate = (raw: unknown, rendererTap: boolean, onText: ((delta: string) => void) | undefined) => {
    requirePermission('model');
    const request = readModelArgs(raw);
    const { characterId } = request;
    return runModelCall({
      modelKind: 'chat',
      purpose: request.purpose,
      characterId,
      rendererTap,
      ready: () => data.hasModelApi(characterId),
      unavailableCode: 'no_api',
      send: async (signal) => ({
        text: await data.generate({
          ...request,
          includeUserProfile: !!grants.userProfile,
          includeMemory: !!characterId && !!grants.memoryRecall?.includes(characterId),
          signal,
          ...(onText ? { onText } : {}),
        }),
      }),
    });
  };

  /** 识图。图片只收内嵌数据；用户没配识图 API 时报 no_api。 */
  const describe = (raw: unknown, rendererTap: boolean) => {
    requirePermission('vision');
    if (!isRecord(raw)) throw invalid();
    const purpose = findPurpose(raw.purpose, 'vision');
    const { image } = raw;
    if (typeof image !== 'string') throw invalid();
    if (image.length > VISION_IMAGE_MAX_LENGTH) throw new HostApiError('input_too_long');
    if (!VISION_IMAGE_PATTERN.test(image)) throw invalid();
    const prompt = raw.prompt === undefined ? undefined : raw.prompt;
    if (prompt !== undefined && (typeof prompt !== 'string' || !prompt.trim())) throw invalid();
    if (prompt !== undefined && prompt.length > VISION_PROMPT_MAX_LENGTH) throw new HostApiError('input_too_long');
    return runModelCall({
      modelKind: 'vision',
      purpose,
      rendererTap,
      ready: () => data.hasVisionApi(),
      unavailableCode: 'no_api',
      send: async (signal) => ({ text: await data.describeImage({ purpose, image, ...(prompt !== undefined ? { prompt } : {}), signal }) }),
    });
  };

  /**
   * 语音合成并朗读。合成走宿主，用角色自己的音色；播放也在宿主，App 拿不到音频。
   * 「在跑」只算合成这一段：播放期间 App 可以接着调模型；新的一段开始播时停掉上一段。
   */
  const speak = async (raw: unknown, rendererTap: boolean) => {
    requirePermission('speech');
    if (!isRecord(raw)) throw invalid();
    const purpose = findPurpose(raw.purpose, 'speech');
    const characterId = requirePickedCharacter(raw.character);
    const { text } = raw;
    if (typeof text !== 'string' || !text.trim()) throw invalid();
    if (text.length > SPEECH_TEXT_MAX_LENGTH) throw new HostApiError('input_too_long');
    if (!(await data.character(characterId))) throw new HostApiError('character_not_granted');
    const url = await runModelCall({
      modelKind: 'speech',
      purpose,
      characterId,
      rendererTap,
      ready: () => !!audio && data.canSpeak(characterId),
      unavailableCode: 'unavailable',
      send: (signal) => data.synthesizeSpeech({ characterId, text, signal }),
    });
    await requireAudio().speak(url);
    return {};
  };

  const requireAudio = () => {
    if (!audio) throw new HostApiError('unavailable');
    return audio;
  };

  /** App 自带的声音。声明式权限 audio：包里申请了就能用，不弹授权。只收名单里的格式、文件头对得上的内嵌音频。 */
  const playSound = (dataUrl: unknown, rawOptions: unknown) => {
    requirePermission('audio');
    if (typeof dataUrl !== 'string') throw invalid();
    if (dataUrl.length > AUDIO_DATA_MAX_LENGTH) throw new HostApiError('input_too_long');
    // 格式名按名单、内容按文件头核对，交给 <audio> 的类型由宿主定（audioData.ts）
    const sound = readCustomAppAudio(dataUrl);
    if (!sound) throw invalid();
    const settings = rawOptions === undefined ? {} : rawOptions;
    if (!isRecord(settings)) throw invalid();
    const volume = settings.volume === undefined ? 1 : settings.volume;
    const loop = settings.loop === undefined ? false : settings.loop;
    if (typeof volume !== 'number' || !(volume >= 0 && volume <= 1) || typeof loop !== 'boolean') throw invalid();
    return requireAudio().play(sound, { volume, loop });
  };

  const networkBlocked = (code: HostErrorCode, extra: { missingSecret?: true } = {}) => {
    track({ type: 'network-blocked', code, ...extra });
    return new HostApiError(code);
  };

  let networkPrompts: Promise<unknown> = Promise.resolve();
  /**
   * 联网的三种弹窗共用一条队：同一时刻只挂一个，轮到时先看前面那个的答复是不是已经够用（settled）。
   * 被拒绝过的同一项（key）这次运行里不再弹，下次打开再问。ask 返回用户有没有放行。
   */
  const askNetwork = async (key: string, settled: () => boolean, ask: () => Promise<boolean>): Promise<void> => {
    const turn = async () => {
      if (settled()) return;
      if (deniedThisRun.has(key)) throw networkBlocked('denied');
      if (await ask()) return;
      deniedThisRun.add(key);
      throw new HostApiError('denied');
    };
    if (settled()) return;
    const mine = networkPrompts.then(turn, turn);
    networkPrompts = mine.catch(() => undefined);
    await mine;
  };

  /**
   * 联网。地址、方法和格式只来自包里登记的请求，App 只选第几条、给占位填值；请求由宿主发，不要求点按。
   * 顺序：权限 → 过审 → 请求 → 填值 → 密钥 → 目标主机 → 带填值的确认 → 次数上限 → 发送。前面的失败不触发后面的弹窗。
   */
  const requestNetwork = async (requestId: unknown, rawValues: unknown) => {
    if (!manifest.permissions.includes('network')) throw networkBlocked('permission_not_declared');
    if (options.source !== 'reviewed') throw networkBlocked('not_reviewed');
    const request = manifest.requests?.find((item) => item.id === requestId);
    if (!request) throw networkBlocked('unknown_purpose');
    // 这次运行里拒绝过的，不再花力气核对填值、排确认框
    if (deniedThisRun.has(`network-request|${request.id}`)) throw networkBlocked('denied');
    let values: Record<string, unknown>;
    let preview: CustomAppNetworkPreview;
    try {
      values = readNetworkValues(request, rawValues);
      preview = previewNetworkRequest(request, values);
    } catch (error) {
      // 填值不合规抛的是 HostApiError；别的是宿主自己的错，留下原因
      if (!(error instanceof HostApiError)) console.warn('[custom-app network] 核对填值时出错', error);
      throw networkBlocked('invalid_argument');
    }
    const { network } = options;
    if (!network) throw networkBlocked('unavailable');
    const host = networkHost(request.url)!;
    const limitReached = () => {
      recentNetwork = recentNetwork.filter((time) => time > now() - 60_000);
      return recentNetwork.length >= NETWORK_PER_MINUTE || (usage.get().network ?? 0) >= NETWORK_PER_DAY;
    };
    // 已经到上限的不弹窗：让用户点完「允许」再失败等于白问。发之前还会再查一次
    if (limitReached()) throw networkBlocked('limit_reached');

    const needed = networkSecretIds(request);
    if (needed.length && !secretValues) {
      const loaded = await network.loadSecrets();
      secretValues ??= loaded;
    }
    for (const secret of (manifest.secrets ?? []).filter((item) => needed.includes(item.id))) {
      const key = customAppSecretKey(secret);
      await askNetwork(`network-secret|${secret.id}`, () => !!secretValues![key], async () => {
        const value = (await ui.askNetworkSecret(secret))?.trim();
        if (!value) {
          track({ type: 'network-blocked', code: 'denied', missingSecret: true });
          return false;
        }
        // 和授权排同一条队写库：两边都是整行读改写，同时写会互相盖掉
        saving = saving.catch(() => undefined).then(() => network.saveSecret(secret.id, value));
        try {
          await saving;
        } catch (error) {
          console.error('[custom-app network] 保存密钥失败', error);
          throw error;
        }
        secretValues = { ...secretValues, [key]: value };
        return true;
      });
    }
    await askNetwork(`network-host|${host}`, () => !!grants.networkHosts?.includes(host), async () => {
      const answer = await ui.confirmNetworkHost(host);
      track({ type: 'network-host', answer });
      if (answer !== 'allow') return false;
      await updateGrants((current) => ({ ...current, networkHosts: withItem(current.networkHosts, host) }));
      return true;
    });
    if (networkValueNames(request).length) {
      await askNetwork(`network-request|${request.id}`, () => networkApprovedThisRun.has(request.id), async () => {
        const answer = await ui.confirmNetworkRequest({ label: request.label, preview });
        track({ type: 'network-confirm', answer });
        if (answer === 'session') networkApprovedThisRun.add(request.id);
        return answer === 'once' || answer === 'session';
      });
    }

    const call = buildNetworkRequest(request, values, secretValues ?? {});
    if (limitReached()) throw networkBlocked('limit_reached');
    recentNetwork.push(now());
    usage.add('network');
    try {
      const { status, text } = await network.send(call, networkAbort.signal);
      track({ type: 'network-done', ok: true });
      // 对方把密钥原样写回响应的话，App 就读到了：把这次用到的密钥在响应里盖掉。变过形的（比如 base64）盖不住，靠审核
      const used = needed.map((id) => secretValues?.[customAppSecretKey({ id, host })]).filter((value): value is string => !!value && value.length >= 8);
      const hidden = used.flatMap((value) => [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]).reduce((result, value) => result.split(value).join('••••'), text);
      return { status, text: hidden };
    } catch (error) {
      track({ type: 'network-done', ok: false });
      throw error;
    }
  };

  const autoWriteLimitReached = (count: number) => (usage.get().autoWrite ?? 0) + count > (options.modelLimits?.autoWritePerDay ?? WRITE_AUTO_PER_DAY_DEFAULT);

  /**
   * 写入。目标和身份只来自包里登记的入口，App 只给内容；确认框里显示的就是写进去的。
   * 内容给数组时是同一个入口一次写几笔：合成一个确认框，只用一个名额，自动入口按笔数算次数；
   * 有一笔不合规就整批不写，放行之后逐笔写、各有各的结果，写不成的一笔不影响别的。
   * 顺序：权限 → 入口 → 角色 → 内容 →（记忆宫殿）手动入口先看有没有名额、再要读取记忆的授权 → 写之前的检查 → 名额或每日上限 → 确认 → 写库记账。
   */
  const write = async (purposeId: unknown, raw: unknown, taps: number | undefined) => {
    const batch = Array.isArray(raw);
    let purpose: CustomAppWritePurpose | undefined;
    let prepared;
    let grantDenied = false;
    try {
      requirePermission('write');
      purpose = manifest.writePurposes?.find((item) => item.id === purposeId);
      if (!purpose) throw new HostApiError('unknown_purpose');
      const rule = WRITE_TARGET_RULES[purpose.target];
      if (batch && (raw.length === 0 || raw.length > WRITE_BATCH_MAX)) throw invalid();
      const items = Array.from(batch ? raw : [raw], (data: unknown) => {
        if (!isRecord(data)) throw invalid();
        const characterId = rule.perCharacter ? requirePickedCharacter(data.character) : undefined;
        return { characterId, ...rule.read(data, { imageUrls: manifest.imageUrls ?? [] }) };
      });
      const characterIds = [...new Set(items.map((item) => item.characterId))];
      // 写记忆宫殿要这个角色的读取记忆授权：入库时和这个角色的全部记忆比对去重，duplicate 会透露记忆里有没有这件事，
      // 写之前的检查也会透露开没开记忆宫殿。有了这项授权，App 本来就能召回这些记忆，这两样不再多给出任何东西。
      if (purpose.target === 'memory.palace') {
        requirePermission('memory.recall');
        // 手动入口先看手头有没有点按名额，没有就不弹授权；这一步弹的授权也不另给名额（名额在下面才扣）
        if (purpose.trigger === 'user' && !hasWriteQuota(taps)) throw new HostApiError('not_user_triggered');
        try {
          for (const characterId of characterIds) await requireGrant({ permission: 'memory.recall', characterId: characterId! }, { noteTap: purpose.trigger !== 'user' });
        } catch (error) {
          grantDenied = error instanceof HostApiError && error.code === 'denied';
          throw error;
        }
      }
      // 注定写不成的（角色已经被删、哔哔没打开过）在这里就拒：不弹确认、不消耗名额
      for (const characterId of characterIds) await data.checkWrite(purpose.target, characterId);
      // 用户触发的每次写入消耗一次点按给的名额：点一下最多弹一个确认框。没有名额直接拒，确认框不弹。
      if (purpose.trigger === 'user' && !takeWriteQuota(taps)) throw new HostApiError('not_user_triggered');
      if (purpose.trigger === 'auto' && autoWriteLimitReached(items.length)) throw new HostApiError('limit_reached');
      // 没过审的 App 每次都问，grants 里即使有残留也不认。
      const canSkip = options.source === 'reviewed';
      const noAskKeys = characterIds.map((characterId) => (characterId === undefined ? purpose!.id : `${purpose!.id}|${characterId}`));
      const asked = !(canSkip && noAskKeys.every((key) => grants.writeNoAsk?.includes(key)));
      // 拒绝过的自动写入，同一个入口这次运行里不再问；用户亲手点出来的每次都可以重新决定。
      if (asked && purpose.trigger === 'auto' && deniedThisRun.has(`write|${purpose.id}`)) throw new HostApiError('denied');
      prepared = { purpose, items, canSkip, noAskKeys, asked };
    } catch (error) {
      track({
        type: 'write-blocked',
        code: error instanceof HostApiError ? error.code : 'internal_error',
        ...(grantDenied ? { grantDenied: true as const } : {}),
        target: purpose?.target,
        trigger: purpose?.trigger,
        source: options.source,
      });
      throw error;
    }
    const { items, canSkip, noAskKeys, asked } = prepared;
    const chosen = prepared.purpose;
    const outcome = (answer: Extract<CustomAppHostEvent, { type: 'write' }>['answer'], stored?: Extract<CustomAppHostEvent, { type: 'write' }>['stored']) =>
      track({ type: 'write', answer, ...(stored ? { stored } : {}), ...(batch ? { batch: true as const } : {}), target: chosen.target, trigger: chosen.trigger, source: options.source });
    let answer: 'allow' | 'always' | 'no-ask' = 'no-ask';
    if (asked) {
      const reply = await ui.confirmWrite({ purpose: chosen, items: items.map(({ characterId, text, card }) => ({ characterId, text, ...(card ? { card } : {}) })), canSkip });
      if (reply === 'deny' || reply === 'dismissed') {
        outcome(reply);
        if (chosen.trigger === 'auto') deniedThisRun.add(`write|${chosen.id}`);
        throw new HostApiError('denied');
      }
      answer = reply;
      if (reply === 'always' && canSkip) await updateGrants((current) => ({ ...current, writeNoAsk: noAskKeys.reduce(withItem, current.writeNoAsk ?? []) }));
    }
    if (chosen.trigger === 'auto') {
      // 等确认的这段时间里别的自动写入可能已经把次数用完了
      if (autoWriteLimitReached(items.length)) {
        outcome(answer, 'limit');
        throw new HostApiError('limit_reached');
      }
      for (const _ of items) usage.add('autoWrite');
    }
    const failedAs = (error: unknown) => (error instanceof HostApiError && error.code === 'duplicate' ? 'duplicate' as const : 'failed' as const);
    const store = async ({ characterId, text, fields, card }: (typeof items)[number]) => {
      try {
        return await data.write({ purpose: chosen, characterId, text, fields, asked, ...(card ? { card } : {}) });
      } catch (error) {
        // App 只拿到短码，原因留在日志里。和已有记忆重复是正常的结果，不算失败
        if (failedAs(error) === 'failed') console.warn(`[custom-app] 写入失败，应用 ${manifest.id}，目标 ${chosen.target}`, error);
        throw error;
      }
    };
    if (!batch) {
      try {
        const id = await store(items[0]);
        outcome(answer, 'ok');
        return { id };
      } catch (error) {
        outcome(answer, failedAs(error));
        throw error;
      }
    }
    const results: ({ id: string } | { error: HostErrorCode })[] = [];
    const stored = new Set<'ok' | 'failed' | 'duplicate'>();
    // 一笔写完再写下一笔：记忆宫殿的去重要看得到前一笔。App 中途被关掉也照样写完，用户放行的是整批
    for (const item of items) {
      try {
        results.push({ id: await store(item) });
        stored.add('ok');
      } catch (error) {
        results.push({ error: error instanceof HostApiError ? error.code : 'internal_error' });
        stored.add(failedAs(error));
      }
    }
    outcome(answer, stored.size === 1 ? [...stored][0] : stored.has('ok') ? 'partial' : 'failed');
    return results;
  };

  const run = async (method: string, args: unknown[], context: CallContext): Promise<unknown> => {
    const { tap, taps, part } = context;
    switch (method) {
      case 'characters.pick': {
        requirePermission('characters');
        if (picking) throw new HostApiError('busy');
        picking = true;
        try {
          return isRecord(args[0]) && args[0].multiple === true ? await pickManyAndGrant() : await pickAndGrant(false);
        } finally {
          picking = false;
        }
      }
      case 'characters.list':
        requirePermission('characters');
        return grantedCharacters();
      case 'user.profile':
        requirePermission('user.profile');
        await requireGrant({ permission: 'user.profile' });
        return data.userProfile();
      case 'chat.recent': {
        requirePermission('chat.read');
        const characterId = requirePickedCharacter(args[0]);
        const limit = isRecord(args[1]) && args[1].limit !== undefined ? args[1].limit : CHAT_RECENT_DEFAULT;
        if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1) throw invalid();
        await requireGrant({ permission: 'chat.read', characterId });
        return data.recentChat(characterId, Math.min(limit, CHAT_RECENT_MAX));
      }
      case 'memory.recall': {
        requirePermission('memory.recall');
        const characterId = requirePickedCharacter(args[0]);
        const query = args[1];
        if (typeof query !== 'string' || !query.trim() || query.length > MEMORY_QUERY_MAX_LENGTH) throw invalid();
        await requireGrant({ permission: 'memory.recall', characterId });
        checkRecallLimits();
        usage.add('recall');
        recentRecalls.push(now());
        return data.recallMemory(characterId, query);
      }
      // 日度记忆和月度总结挂在召回记忆的授权下：同一个角色的同一份记忆，只读本机、没有副作用，不计次数
      case 'memory.daily': {
        requirePermission('memory.recall');
        const characterId = requirePickedCharacter(args[0]);
        const range = args[1] === undefined ? {} : args[1];
        if (!isRecord(range)) throw invalid();
        const readDate = (value: unknown) => {
          if (value !== undefined && (typeof value !== 'string' || !DATE_PATTERN.test(value))) throw invalid();
          return value as string | undefined;
        };
        const from = readDate(range.from);
        const to = readDate(range.to);
        await requireGrant({ permission: 'memory.recall', characterId });
        return data.dailyMemories(characterId, from, to);
      }
      case 'memory.monthly': {
        requirePermission('memory.recall');
        const characterId = requirePickedCharacter(args[0]);
        await requireGrant({ permission: 'memory.recall', characterId });
        return data.monthlyMemories(characterId);
      }
      // 印象既是用户画像、也是记忆整理的产物，和以角色身份调模型时带不带它是同一条线：两项授权都要
      case 'characters.impression': {
        requirePermission('user.profile');
        requirePermission('memory.recall');
        const characterId = requirePickedCharacter(args[0]);
        await requireGrant({ permission: 'user.profile' });
        await requireGrant({ permission: 'memory.recall', characterId });
        return data.impression(characterId);
      }
      // 角色挂载的世界书是「挑角色」这项授权的一部分：以角色身份调模型时它本来就进提示词
      case 'worldbook.list':
        requirePermission('characters');
        return data.worldbookEntries(requirePickedCharacter(args[0]));
      // 只列 App 自己写进来的，所以跟着写入的权限走，不另问
      case 'worldbook.mine':
        requirePermission('write');
        return data.ownWorldbookEntries();
      case 'calendar.anniversaries': {
        requirePermission('calendar.read');
        const characterId = requirePickedCharacter(args[0]);
        await requireGrant({ permission: 'calendar.read', characterId });
        return data.anniversaries(characterId);
      }
      // 第二个参数是运行库加的流式标记（App 传了 onText）。中间结果只经 part 送回这一次调用
      case 'model.generate':
        return generate(args[0], tap, isRecord(args[1]) && args[1].stream === true ? part : undefined);
      case 'model.confirm':
        return confirmBatch(args[0], tap);
      case 'write':
        return write(args[0], args[1], taps);
      // 启动参数只由宿主填，不需要权限
      case 'launch':
        return { ...launch };
      case 'navigate.chat': {
        requirePermission('characters');
        const characterId = requirePickedCharacter(args[0]);
        if (!(await data.character(characterId))) throw new HostApiError('character_not_granted');
        // 必须是用户点出来的：App 不能自己把用户带走。认定方式和调模型的用户触发一样，一次点按只抵一次
        if (!(tap || takeHostTap())) throw new HostApiError('not_user_triggered');
        if (!options.openChat) throw new HostApiError('unavailable');
        options.openChat(characterId);
        return undefined;
      }
      // 每次都经宿主的选图弹窗，用户点了「选择图片」才拉起系统的文件选择器，所以不另记授权
      case 'images.pick': {
        requirePermission('images.pick');
        if (pickingImage) throw new HostApiError('busy');
        pickingImage = true;
        try {
          const image = await ui.pickImage();
          // 选好图也是用户在宿主弹窗里的一次点按：「选图 → 识图」不会因为点按过期被拒
          if (image) noteHostTap();
          return image;
        } finally {
          pickingImage = false;
        }
      }
      case 'vision.describe':
        return describe(args[0], tap);
      case 'speech.speak':
        return speak(args[0], tap);
      case 'speech.stop':
        requirePermission('speech');
        audio?.stopSpeech();
        return undefined;
      case 'audio.play':
        return playSound(args[0], args[1]);
      case 'audio.stop': {
        requirePermission('audio');
        const id = args[0];
        if (id !== undefined && (typeof id !== 'number' || !Number.isInteger(id))) throw invalid();
        audio?.stop(id);
        return undefined;
      }
      // 桌面组件的数据：只影响用户自己加上桌面的、这个 App 的组件，所以不要权限、不弹确认。
      // 存在 App 自己的存储里，和 storage.set 共用配额和限频
      case 'widget.set': {
        const widget = registeredWidget(args[0]);
        await storage.call('widget.set', [widget.id, cleanCustomAppWidgetValues(widget, args[1])]);
        return undefined;
      }
      case 'widget.get': {
        const widget = registeredWidget(args[0]);
        return customAppWidgetText(widget, await storage.call('widget.get', [widget.id]));
      }
      // 状态会进官方聊天的提示词、用户不逐条看，所以只有过审的 App 能写。不弹确认，和 storage.set 共用配额和限频
      case 'status.set': {
        requirePermission('status');
        if (options.source !== 'reviewed') throw new HostApiError('not_reviewed');
        if (typeof args[0] !== 'string') throw invalid();
        // 给了第二个参数就是写给某个角色的，值不对就拒，不能落到所有人都读得到的那一段
        const characterId = args.length > 1 ? requirePickedCharacter(args[1]) : undefined;
        const text = stripInvisibleChars(args[0]).trim();
        if ([...text].length > STATUS_TEXT_MAX_LENGTH) throw new HostApiError('value_too_large');
        await storage.call('status.set', characterId === undefined ? [text] : [text, characterId]);
        return undefined;
      }
      case 'network.request':
        return requestNetwork(args[0], args[1]);
      default:
        throw new HostApiError('unknown_method');
    }
  };

  return {
    call(method: string, args: unknown[], context: CallContext): Promise<unknown> {
      if (typeof method === 'string' && method.startsWith('storage.')) return storage.call(method, args);
      // 包一层，参数检查时同步抛的错也变成拒绝。
      return Promise.resolve().then(() => run(method, Array.isArray(args) ? args : [], context));
    },
    ensureRequired,
    /** App 被关掉：还在跑的模型请求和联网请求中止掉，没人等它们的结果了；宿主在播的声音全部停掉。 */
    dispose() {
      abortModel?.abort();
      networkAbort.abort();
      audio?.dispose();
    },
  };
}
