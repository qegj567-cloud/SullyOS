/**
 * 使用统计（自托管 umami）。
 *
 * 这个文件是「会往外发什么」的唯一出口——想知道 SullyOS 到底上报了什么，
 * 读这一个文件加上全仓库对 trackEvent 的调用就够了，没有别的通道。
 *
 * 六条硬约束，改之前先读完：
 *
 *   1. 只上报「哪个页面被打开了 / 哪个功能被用了一次」，外加一组页面加载快慢的数值
 *      （LCP / INP / CLS / FCP / TTFB，浏览器自己测出来的毫秒数，跟页面内容无关）。
 *      永远不碰对话内容、记忆、
 *      角色设定、用户设定、任何输入框里的文字、任何 API / MCP 配置值。
 *      事件属性只允许固定枚举值（房间名、模式名这种取值集合写死在代码里的东西），
 *      不允许出现任何来自用户输入或模型输出的字符串。
 *
 *   2. 加不加载统计脚本由构建时环境变量决定。两个变量没配齐 → 整个模块空转：
 *      不创建 script 标签、window.umami 不存在、所有上报都是空调用。
 *      自部署实例默认就是这个状态，一个统计请求都不会发。
 *
 *   3. 统计自己不往 localStorage / cookie 写任何记账数据。会话级节流只存内存变量，
 *      标签页一关就没了。localStorage 里只有两个键：os_analytics 存开关本身的状态
 *      （用户偏好），sullyos_notice_analytics_v1 存告知弹窗点没点过。都不是追踪状态。
 *
 *   4. 每条出站都要先过 data-before-send 那道闸门（挂在 window 上的一个函数），
 *      开关关着就返回空、当场不发。性能指标是 tracker 自己在页面隐藏时发的，
 *      不走 trackEvent，没有这道闸门的话，会话中途关掉开关拦不住它。
 *
 *   5. 要先看告知弹窗的设备（新安装，以及官方原生安装包），点掉弹窗之前一条都不发。
 *
 *   6. 原生安装包只有被识别为官方包（utils/deploymentSource.ts 判为 official）才上报。
 *      非官方和无法确认的包一个请求都不发、不弹告知弹窗、不写告知状态。统计地址随
 *      .env.capacitor 提交在仓库里，自行构建或重新签名的包不该把数据发到官方统计。
 *      识别是异步的，结果出来之前的事件只在内存里排队，不是官方就整队丢掉。
 *      网页版不按来源限制，见 isLocalHostname 的说明。
 *
 * 第 4、5 条有且只有一个例外：sendSelfHarmCardCount，美国区正式版里求助卡片出现的次数。
 * 它不看开关和告知弹窗，事件名写死、不收任何参数，其他事件不能走那里。理由见 docs/analytics.md「求助卡片」。
 *
 * 另外刻意关掉了 umami 自动发的页面访问（data-auto-pageview="false"），改成由本模块
 * 显式发一次。tracker 自己会往外发的就只剩性能指标那一条，其余全部经过 trackEvent，
 * 审计时看这一个函数加它的调用点就够。
 *
 * 官方原生安装包（iOS / 安卓）不加载远程脚本，由本模块直接向同一个收集接口发同样的事件，
 * 见 sendDirect。口径与网页版相同，只少页面性能那一条。
 */

import { Capacitor } from '@capacitor/core';
import { APP_VERSION_TAG } from './buildInfo';
import { getDeploymentSource } from './deploymentSource';
import { RELEASE_CHANNEL, type ReleaseChannel } from './releaseChannel';
import type { YearReviewCounts } from './usageStats';

/** 统计标签：版本号那半截，canary 构建加后缀。取值只有这两种，同一版同一通道的人完全一样。 */
export const analyticsTag = (channel: ReleaseChannel = RELEASE_CHANNEL): string =>
  channel === 'canary' ? `${APP_VERSION_TAG}-canary` : APP_VERSION_TAG;

// ===== 构建时开关 =====
// 两个都配齐才会加载统计脚本。官方部署在构建环境里配，自部署默认没有。
const SCRIPT_URL = (import.meta.env.VITE_UMAMI_SCRIPT_URL || '').trim();
const WEBSITE_ID = (import.meta.env.VITE_UMAMI_WEBSITE_ID || '').trim();

/** 开关状态存这里，跟 os_theme / os_api_config 一样是本地的用户偏好。 */
const SETTINGS_KEY = 'os_analytics';

/**
 * 告知弹窗的状态：'pending' 是这台设备要看弹窗但还没点，'done' 是点过了。
 * 描述的是这台设备，不进备份（utils/userSpaceBackup.ts 的 privateLocalExcluded）。
 */
export const ANALYTICS_NOTICE_KEY = 'sullyos_notice_analytics_v1';

/** 免责弹窗点过的标记，由 PhoneShell 写。启动时没有它，说明这次会弹免责，也就是新安装。 */
const DISCLAIMER_KEY = 'sullyos_disclaimer_accepted';

/**
 * 原生安装包上报时填的主机名。两个包的页面主机名都是 localhost，面板上分不开，
 * 也跟开发机撞名，所以各给一个写死的名字，面板按 Hostname 筛。不带点，撞不上真实域名。
 */
const NATIVE_HOSTNAMES: Record<string, string | undefined> = {
  ios: 'sullyos-ios',
  android: 'sullyos-android',
};

/** 收集接口地址。推法跟 tracker 一样：脚本所在目录 + /api/send。 */
const SEND_URL = `${SCRIPT_URL.split('/').slice(0, -1).join('/')}/api/send`;

/**
 * 出站闸门函数挂在 window 上的名字。umami 只认名字（`window[data-before-send]`），
 * 传不了函数引用，所以必须占一个全局键。
 */
const BEFORE_SEND_HOOK = '__sullyosAnalyticsBeforeSend';

declare global {
  interface Window {
    umami?: {
      track: (name?: string, data?: Record<string, string | number | boolean>) => void;
    };
  }
}

// ===== 开关 =====

/** 默认开启，用户可在设置里关掉（公告口径：默认开 + 随时可关）。 */
export function isAnalyticsEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return true;
    return JSON.parse(raw)?.enabled !== false;
  } catch {
    // 读不出来（隐私模式 / 存储被禁）时按开启算，跟没配置过是同一个状态。
    return true;
  }
}

export function setAnalyticsEnabled(enabled: boolean): void {
  // 关掉时把还没发出去的排队事件一起扔掉，不留到脚本加载完再发。
  if (!enabled && pendingEvents) pendingEvents = [];
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ enabled }));
  } catch {
    // 写不进去就算了：这一次会话内的开关状态由调用方的 React state 保证，
    // 下次启动回落到默认值。不值得为此打断用户。
  }
}

/** 统计功能在这次构建里是否可用（用来决定设置页要不要显示这个开关）。 */
export function isAnalyticsConfigured(): boolean {
  // 识别为非官方的原生安装包不上报（文件头第 6 条），开关在那里没有意义，一并不显示。
  return Boolean(SCRIPT_URL && WEBSITE_ID) && nativeOfficial !== false;
}

/**
 * The tracker is optional infrastructure. Its send endpoint must never be
 * surfaced as an OS/API failure when an ad blocker or the network blocks it.
 */
export function isAnalyticsRequestUrl(value: string): boolean {
  if (!SCRIPT_URL || !value) return false;
  try {
    const pageBase =
      (typeof window !== 'undefined' && window.location?.href) ||
      'https://sully.invalid/';
    const scriptUrl = new URL(SCRIPT_URL, pageBase);
    const requestUrl = new URL(value, pageBase);
    return (
      requestUrl.origin === scriptUrl.origin &&
      /^\/api\/send\/?$/.test(requestUrl.pathname)
    );
  } catch {
    return false;
  }
}

/** 浏览器有没有开 Do Not Track。开了就整个跳过，连脚本都不加载。 */
function hasDoNotTrack(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const dnt =
    (window as any).doNotTrack ??
    (navigator as any).doNotTrack ??
    (navigator as any).msDoNotTrack;
  return dnt === 1 || dnt === '1' || dnt === 'yes';
}

/**
 * 是不是维护者自己在本地跑（含局域网真机调试）。是的话不统计。
 *
 * 统计不限制域名：有人因为网络原因挂自己的域名反代官方站，那也是真实用户，
 * 得算进来。域名这一层唯一要挡的就是开发机自己——不然跑一次 build + preview，
 * 自己点的每一下都会混进正式数据里。
 *
 * 拿不到 hostname（file:// 打开之类）时按本地算，宁可少发不可错发。
 */
function isLocalHostname(): boolean {
  const host = (typeof window !== 'undefined' && window.location?.hostname) || '';
  if (!host) return true;
  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    host === '[::1]' ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

/** 在原生安装包里就返回这个平台的固定主机名，否则 undefined。 */
function nativeHostname(): string | undefined {
  try {
    return Capacitor.isNativePlatform() ? NATIVE_HOSTNAMES[Capacitor.getPlatform()] : undefined;
  } catch {
    return undefined;
  }
}

// ===== 原生安装包的来源 =====

/** 原生安装包是不是官方包。null 是还没识别完；只有 true 才上报，见文件头第 6 条。 */
let nativeOfficial: boolean | null = null;
let nativeSourceCheck: Promise<void> | undefined;

/**
 * 「要不要弹告知弹窗」什么时候问得出准话：网页版启动时就知道，原生安装包要等来源识别完。
 * 界面等它兑现后再问一次 shouldShowAnalyticsNotice。
 */
export function whenAnalyticsNoticeResolved(): Promise<void> {
  return nativeSourceCheck ?? Promise.resolve();
}

// ===== 告知弹窗 =====

/** null 是还没判过；true 是这台设备要先看告知弹窗，点掉之前一条都不发。 */
let noticePending: boolean | null = null;

function resolveNoticePending(native: boolean): boolean {
  try {
    const state = localStorage.getItem(ANALYTICS_NOTICE_KEY);
    if (state === 'done') return false;
    // 原生安装包的老用户也要看一次：他们手里的旧版从不上报，装上这一版才开始。
    if (state === 'pending' || native) return true;
    // 网页版老用户一直在上报、行为没变，不弹，也不写任何东西。
    if (localStorage.getItem(DISCLAIMER_KEY) !== null) return false;
    // 网页版新安装：先记一个 pending。免责弹窗点完、告知弹窗还没点就关掉页面的话，
    // 下次启动免责标记已经在了，没有这个 pending 就会被认成老用户直接开始上报。
    localStorage.setItem(ANALYTICS_NOTICE_KEY, 'pending');
    return true;
  } catch {
    // 读写不了就当没告知过，宁可多弹一次。
    return true;
  }
}

/** 这次启动要不要弹告知弹窗。开关关着或开了 DNT 时本来就不发，没有可告知的，不弹。 */
export function shouldShowAnalyticsNotice(): boolean {
  return noticePending === true && isAnalyticsEnabled() && !hasDoNotTrack();
}

/**
 * 告知弹窗两个按钮的落点：继续参与，或者直接关掉统计（等同于关设置里的开关）。
 * 弹窗自己不发埋点。
 */
export function answerAnalyticsNotice(participate: boolean): void {
  noticePending = false;
  try {
    localStorage.setItem(ANALYTICS_NOTICE_KEY, 'done');
  } catch {
    // 存不下就下次启动再弹一次。
  }
  // 参与：重走一遍启动门禁，弹窗前排着的事件跟在页面访问后面补发。
  if (participate) {
    initAnalytics();
    return;
  }
  setAnalyticsEnabled(false);
  // 队列是为这次弹窗开的，不参与就收掉，免得之后再攒一批永远发不出去的事件。
  pendingEvents = null;
}

// ===== 原生安装包直发 =====

/** 非空说明原生直发已经启动，值是这个平台的固定主机名。 */
let directHostname: string | undefined;
/** 服务端回的会话令牌，下一条请求带回去。只放内存，跟 tracker 一样。 */
let directCache: string | undefined;
let directDisabled = false;

/**
 * 原生安装包的出站口：直接 POST 到收集接口，不加载远程脚本（安装包里不执行包外代码，
 * 见 docs/ios-package.md）。请求体和请求头照着 tracker 发的那份写，服务端才认。
 * 发不出去就算了：不抛错、不重试、不等结果，界面不受影响。
 */
function sendDirect(name?: string, data?: Record<string, string | number | boolean>): void {
  if (!directHostname || directDisabled) return;
  try {
    const payload = {
      website: WEBSITE_ID,
      screen: `${window.screen.width}x${window.screen.height}`,
      language: navigator.language,
      title: document.title,
      hostname: directHostname,
      // 只发路径，查询串和 # 后内容不采集，跟网页版 data-exclude-search / data-exclude-hash 同一口径。
      url: window.location.pathname,
      referrer: '',
      tag: analyticsTag(),
      // 不带 name 的就是页面访问。
      ...(name ? { name, data } : {}),
    };
    fetch(SEND_URL, {
      keepalive: true,
      method: 'POST',
      credentials: 'omit',
      body: JSON.stringify({ type: 'event', payload }),
      headers: {
        'Content-Type': 'application/json',
        'x-umami-website-id': WEBSITE_ID,
        'x-umami-hostname': directHostname,
        ...(directCache === undefined ? {} : { 'x-umami-cache': directCache }),
      },
    })
      .then((res) => res.json())
      .then((body) => {
        if (!body) return;
        directDisabled = Boolean(body.disabled);
        directCache = body.cache;
      })
      .catch(() => {});
  } catch {
    // 同上：统计发不出去不该影响任何功能。
  }
}

// ===== 求助卡片的次数：唯一不受开关控制的一项 =====

/**
 * 求助卡片出现一次，报一次。美国部分州的法律要求运营方统计并公布这个次数，所以不受使用统计开关和
 * 告知弹窗控制；地区和正式包由调用方（utils/selfHarmNoticeCount.ts）判断。
 *
 * 不走 trackEvent / sendDirect：那两条受开关控制，而且带着能和同一设备其他事件关联的东西。
 * 这里不带会话令牌、屏幕、语言、标题和版本号。id 是所有设备都一样的常量：带了它，服务端就用它算访客标识，
 * 不再用 IP 和 UA 算（umami v3.2.0 src/app/api/send/route.ts），所以对不上这台设备的其他事件。
 * 不排队、不重试、不在本机存东西，失败时抛出。
 */
export async function sendSelfHarmCardCount(): Promise<void> {
  const hostname = nativeHostname();
  if (!SCRIPT_URL || !WEBSITE_ID || hostname !== NATIVE_HOSTNAMES.ios) return;
  const source = await getDeploymentSource();
  if (source !== 'official') throw new Error(`安装包来源识别为 ${source}`);
  const response = await fetch(SEND_URL, {
    keepalive: true,
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'event',
      payload: { website: WEBSITE_ID, hostname, url: '/', name: '显示求助卡片', id: 'crisis-card-count' },
    }),
  });
  if (!response.ok) throw new Error(`统计服务器返回 ${response.status}`);
}

// ===== 加载 =====

let loadAttempted = false;

/**
 * 脚本已插进页面、还没执行完的这段时间里发生的事件。
 *
 * 冷启动时本地数据加载完和统计脚本就绪几乎同时发生，先到的那一半事件以前会被
 * `window.umami?.track` 静默丢掉（实测冷启动快照只覆盖了约一半的页面访问）。
 * 这里先记下，脚本加载完先发页面访问、再按顺序补发。
 *
 * 只在内存里：不落 localStorage / IndexedDB，标签页一关就没了。脚本加载失败、
 * 用户关掉开关时整队清空。设上限是因为加载卡住时不该无限攒。
 *
 * 等告知弹窗的那段时间用的也是这个队列：点了参与才开始发，点了关闭整队丢掉。
 * 原生安装包识别来源的那段时间同样先排在这里：是官方包才往下走，不是就整队丢掉。
 */
let pendingEvents: Array<[string, Record<string, string | number | boolean> | undefined]> | null = null;
const MAX_PENDING_EVENTS = 50;

/**
 * 启动统计并发一次页面访问：网页版挂上统计脚本，原生安装包直接发。启动时调用一次，
 * 告知弹窗点了「参与」之后再调一次。
 *
 * 下面任意一条成立就直接返回，什么都不发也不创建 script 标签：
 *   - 构建时没配环境变量（自部署实例）
 *   - 本地开发 / 局域网真机调试（原生安装包的页面也在 localhost 上，但它是正式用户，不算）
 *   - 原生安装包没被识别为官方包（识别完成前只排队，结果是官方时自己再走一遍这里）
 *   - 用户在设置里关掉了
 *   - 浏览器开了 DNT
 *   - 告知弹窗还没点
 */
export function initAnalytics(): void {
  if (loadAttempted) return;
  if (typeof document === 'undefined') return;
  if (!isAnalyticsConfigured()) return;
  const native = nativeHostname();
  if (!native && isLocalHostname()) return;
  if (native && nativeOfficial !== true) {
    // 不是官方的包到此为止：不发请求、不判告知状态、不往本地写任何东西。
    if (nativeOfficial === false) return;
    if (isAnalyticsEnabled() && !hasDoNotTrack()) pendingEvents ??= [];
    nativeSourceCheck ??= getDeploymentSource().then((source) => {
      nativeOfficial = source === 'official';
      if (nativeOfficial) initAnalytics();
      else pendingEvents = null;
    });
    return;
  }
  // 排在开关和 DNT 前面：新安装的人就算这次因为它们不发，pending 也要先记下，
  // 否则以后打开开关时会被当成老用户，不告知就开始上报。
  noticePending ??= resolveNoticePending(Boolean(native));
  if (!isAnalyticsEnabled()) return;
  if (hasDoNotTrack()) return;
  if (noticePending) {
    pendingEvents ??= [];
    return;
  }
  loadAttempted = true;

  if (native) {
    directHostname = native;
    const queued = pendingEvents ?? [];
    pendingEvents = null;
    sendDirect();
    for (const [name, data] of queued) sendDirect(name, data);
    return;
  }

  const script = document.createElement('script');
  script.src = SCRIPT_URL;
  script.defer = true;
  script.setAttribute('data-website-id', WEBSITE_ID);
  // 这里刻意不挂 data-domains（umami 的主机名白名单）：挂了的话，挂自己域名
  // 反代官方站的人在浏览器里就被 tracker 挡掉了，一条数据都不会有。开发机
  // 由上面的 isLocalHostname 单独挡。
  // 上面已经自己挡过一次 DNT 了，这里再挂一道：脚本自己也认这个属性，
  // 万一以后加载路径改了，这层不会跟着一起失效。
  script.setAttribute('data-do-not-track', 'true');
  // 页面访问只记路径，URL 查询串和 # 后内容不采集。冷启动点开推送通知时，
  // URL 上挂着 ?openApp=chat&activeMsgCharId=<角色id>（见 sw-keep-alive 的
  // notificationclick），而清参数的 handleDeepLink 排在好几个 await 之后，
  // 赶不上脚本加载完就发的那次页面访问。与其赌时序，不如让 tracker 从源头不收——
  // 角色 id 是稳定标识，进了库就是跨月关联器，一次都不能漏。
  script.setAttribute('data-exclude-search', 'true');
  script.setAttribute('data-exclude-hash', 'true');
  // 关掉 tracker 自动发的页面访问，改由下面那行显式发一次——见文件头注释。
  // 这里用的是 data-auto-pageview 而不是 data-auto-track：后者会把 tracker 的整个
  // 初始化一起跳过，性能指标也就跟着不启动了。代价是 tracker 会挂上它自带的点击上报
  // （只认元素上的 data-umami-event-* 属性），仓库里一个都没有，所以它一条也发不出来——
  // 想让某个按钮自己上报请照旧调 trackEvent，别去挂那个属性，不然就绕过了这里的收敛。
  script.setAttribute('data-auto-pageview', 'false');
  // 真实用户的加载体验：LCP / INP / CLS / FCP / TTFB，由 tracker 在页面隐藏或十秒后
  // 自己发一条，跟着的上下文和页面访问那条一样（也就是被上面两行洗过的路径）。
  script.setAttribute('data-performance', 'true');
  // 每条记录（含性能那条）都带上当时的产品版本号，面板里能按版本切开看。
  // 性能数字尤其需要这个轴——两个版本的数据混在一起，「这次优化到底有没有让首屏变快」
  // 就问不出来了。值写死在 buildInfo 里，同一版的所有人是同一个字符串，不带个人特征，
  // 也就不会给 docs/analytics.md「这是假名，不是匿名」里说的那个关联窗口添新维度。
  // canary 构建挂 `v3.7-canary`，所有数据都能按通道切开（docs/canary-channel.md）。
  script.setAttribute('data-tag', analyticsTag());
  // 出站前的最后一道闸门，见文件头第 4 条。要在脚本插进 DOM 之前挂好。
  (window as unknown as Record<string, unknown>)[BEFORE_SEND_HOOK] = (
    _type: string,
    payload: unknown
  ) => (isAnalyticsEnabled() ? payload : null);
  script.setAttribute('data-before-send', BEFORE_SEND_HOOK);
  // 等告知弹窗时已经排着的事件要留着，不能在这里清掉。
  pendingEvents ??= [];
  script.addEventListener('load', () => {
    const queued = pendingEvents ?? [];
    pendingEvents = null;
    window.umami?.track();
    // 排队期间开关可能被关掉；每一条都再问一次，tracker 内部还有 before-send 闸门兜底。
    for (const [name, data] of queued) {
      if (!isAnalyticsEnabled()) break;
      window.umami?.track(name, data);
    }
  });
  script.addEventListener('error', () => {
    pendingEvents = null;
  });
  document.head.appendChild(script);
}

// Canary currently shares the stable Umami website ID. Diary and contract events
// have no independent destination on that channel.
export function trackDiaryEvent(name: string, data?: Record<string, string | number | boolean>): void {
  if (RELEASE_CHANNEL !== 'canary') trackEvent(name, data);
}

// ===== 上报 =====

/**
 * 上报一次「某个功能被用了」。
 *
 * @param name 功能名，中文，跟公告里写的一致（如「打开见面」）。用户按 F12 看到的
 *             就是这几个字，不用再对照一份英文 slug 表。
 * @param data 该功能自身的枚举选项。取值必须来自代码里写死的固定集合，
 *             不允许传用户输入、角色名、记忆内容或任何配置值。
 */
export function trackEvent(
  name: string,
  data?: Record<string, string | number | boolean>
): void {
  // 没有 window 就直接走人。埋点散在一堆工具模块里，其中有些是跟 worker 共用的叶子，
  // 会在没有 window 的环境里被 import；这里少一道判断就是把「永远安全的空调用」
  // 变成 ReferenceError。`window.umami?.` 只挡得住 umami 没加载，挡不住 window 不存在。
  if (typeof window === 'undefined') return;
  if (!isAnalyticsEnabled()) return;
  if (directHostname) {
    sendDirect(name, data);
    return;
  }
  if (window.umami) {
    window.umami.track(name, data);
    return;
  }
  // 脚本还在路上、在等告知弹窗、或者原生安装包还在识别来源，就先排队；没在加载（没配、关着、DNT、本地开发、加载失败）时队列是 null，照旧空调用。
  if (pendingEvents && pendingEvents.length < MAX_PENDING_EVENTS) {
    pendingEvents.push([name, data]);
  }
}

// ===== 数据规模档位 =====

/**
 * 已经上报过的规模档位。**只存内存**：标签页一关就没了，
 * 不落 localStorage、不落 IndexedDB、不落 cookie。
 *
 * 「每会话一次」是采集侧的口径，跟统计周期无关——想看月度还是周度，
 * 在 dashboard 的日期范围里框就行，客户端不需要知道有「月」这回事。
 */
const reportedScales = new Set<string>();

/** 每次冷启动只选一组，新增 SAR 槽位也参与同一次选择。 */
const SNAPSHOT_SLOTS = ['data-scale', 'appearance', 'char-settings', 'features', 'sar', 'contracts'] as const;
export type SnapshotSlot = (typeof SNAPSHOT_SLOTS)[number];

/**
 * 六组快照随机选一组；未选中的组不读取数据。
 * 轮转与上报标记只留在内存，不在用户设备保存统计账本。样本量足够时各组均匀出现；
 * 跨组关联仍需要同一 session 多次冷启动，不把多组重新合成一条事件。
 */
const activeSnapshotSlot: SnapshotSlot =
  SNAPSHOT_SLOTS[Math.floor(Math.random() * (RELEASE_CHANNEL === 'canary' ? SNAPSHOT_SLOTS.length - 1 : SNAPSHOT_SLOTS.length))];

/**
 * 这次冷启动轮到的是不是这一组。
 *
 * 取数那侧（analyticsSnapshot 的几个 collector，其中两个要读 IndexedDB）也该先问一句
 * 再动手，没轮到就别白跑。上报函数内部还会再问一次，两处都判不是重复——取数点漏了
 * 只是白费一次 CPU，上报点漏了就是白发一条事件。
 */
export function shouldReportSnapshot(slot: SnapshotSlot): boolean {
  return activeSnapshotSlot === slot;
}

/** 记忆条数档位。区间与公告一致。 */
export function bucketMemoryCount(count: number): string {
  if (count <= 0) return '0';
  if (count <= 100) return '1-100';
  if (count <= 500) return '101-500';
  return '500+';
}

/** 角色数档位。区间与公告一致。 */
export function bucketCharacterCount(count: number): string {
  if (count <= 0) return '0';
  if (count <= 3) return '1-3';
  if (count <= 6) return '4-6';
  if (count <= 10) return '7-10';
  return '11+';
}

/**
 * 单个角色的聊天条数档位（取所有角色里的最大值）。
 * 跟「总条数」问的不是同一件事：总数大可能只是角色多，单角色堆到上万条才是
 * 聊天列表渲染和上下文拼装真正的压力点，虚拟滚动之类的投入看的是这个。
 */
export function bucketMessageCount(count: number): string {
  if (count <= 0) return '0';
  if (count <= 500) return '1-500';
  if (count <= 2000) return '501-2000';
  if (count <= 10000) return '2001-10000';
  return '10000+';
}

/**
 * 年终报告排名用的细档边界，都按 1-2-5 的步子切，只是范围不同：
 * 消息类从 100 到 50 万，记忆类从 20 到 5000，其余小计数从 1 到 5000。
 * 报告在本机拿这几张边界表对照全体分布做插值，所以导出。
 * 这组细档只为攒 2026 年 12 月的分布，取完数后连同「数据规模」里的细档属性一起删；
 * 取数的 countYearReviewRows 和 YearReviewCounts 在 utils/usageStats.ts，报告还要用，留下。
 */
export const YEAR_REVIEW_MESSAGE_EDGES = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000] as const;
export const YEAR_REVIEW_MEMORY_EDGES = [20, 50, 100, 200, 500, 1000, 2000, 5000] as const;
export const YEAR_REVIEW_SMALL_EDGES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000] as const;

/**
 * 按给定的上边界切档：「下界-上界」（上下界相同时只写一个数），超过最后一个边界归进「N+」。
 * 边界表写死，取值仍是有限的固定枚举。
 */
export function bucketFineCount(count: number, edges: readonly number[]): string {
  if (count <= 0) return '0';
  let lower = 1;
  for (const edge of edges) {
    if (count <= edge) return lower === edge ? `${edge}` : `${lower}-${edge}`;
    lower = edge + 1;
  }
  return `${edges[edges.length - 1]}+`;
}

/** 把行数换成细档属性。数不出来的不填 0：假的 0 会把分布的低位垫高。 */
function yearReviewProps(params: { characterCount: number; memoryCount: number; yearReview: YearReviewCounts }): Record<string, string> {
  const y = params.yearReview;
  const rows: [string, number | null, readonly number[]][] = [
    ['总消息条数', y.totalMessages, YEAR_REVIEW_MESSAGE_EDGES],
    ['群聊消息条数', y.groupMessages, YEAR_REVIEW_MESSAGE_EDGES],
    ['见面消息条数', y.dateMessages, YEAR_REVIEW_MESSAGE_EDGES],
    ['记忆条数细档', params.memoryCount, YEAR_REVIEW_MEMORY_EDGES],
    ['记忆宫殿条数', y.palaceMemories, YEAR_REVIEW_MEMORY_EDGES],
    ['角色数细档', params.characterCount, YEAR_REVIEW_SMALL_EDGES],
    ['通话次数', y.calls, YEAR_REVIEW_SMALL_EDGES],
    ['日记篇数', y.diaries, YEAR_REVIEW_SMALL_EDGES],
    ['相册张数', y.galleryImages, YEAR_REVIEW_SMALL_EDGES],
    ['表情包数', y.emojis, YEAR_REVIEW_SMALL_EDGES],
    ['记账笔数', y.bankTransactions, YEAR_REVIEW_SMALL_EDGES],
    ['写歌数', y.songs, YEAR_REVIEW_SMALL_EDGES],
  ];
  const props: Record<string, string> = {};
  for (const [label, count, edges] of rows) {
    if (count !== null) props[label] = bucketFineCount(count, edges);
  }
  return props;
}

/**
 * 重试次数档位。裸计数器是开放整数，不满足「属性只能是固定枚举」这条硬约束，
 * 上报前先分桶。档位按「第 3 次」切，是因为界面上多数重试到第 3 次就会换一套补救手段。
 */
export function bucketRetryCount(count: number): string {
  if (count <= 0) return '0';
  if (count <= 2) return '1-2';
  return '3+';
}

/**
 * 小计数档位（配了几个 MCP 服务器、存了几条 API 预设这类）。
 * 裸计数是开放整数，不满足「属性只能是固定枚举」，上报前先分桶。
 * 1 单独占一档，是因为「只配了一个」和「配了一堆」是两种人：
 * 前者试了一下，后者已经把它当基础设施在用。
 */
export function bucketFewCount(count: number): string {
  if (count <= 0) return '0';
  if (count === 1) return '1';
  if (count <= 3) return '2-3';
  return '4+';
}

/**
 * 本地存储占用档位。数字来自 navigator.storage.estimate()，
 * 浏览器只回一个字节数，不涉及任何内容。用来判断要不要做数据清理 / 分片。
 */
export function bucketStorageBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 50) return '<50MB';
  if (mb < 200) return '50-200MB';
  if (mb < 1024) return '200MB-1GB';
  return '1GB+';
}

/**
 * 存储水位档位：本机数据占掉了浏览器给的配额的多少。
 * 光看字节数判断不了「会不会被系统清掉」，要跟配额比。跟「持久化许可」放在同一条里，
 * 才框得出「快满了、又没拿到许可」这批最该被催备份的人。
 * 配额本身很大：WebKit 给浏览器里的网站最多磁盘的 60%，给 App 内嵌网页（比如 iOS 安装包）最多 15%。
 * 几 GB 的数据通常只占百分之几，所以低段分得细，高段沿用原来的 50% / 80% 两道线。
 */
export function bucketStorageWatermark(usageBytes: number, quotaBytes: number): string {
  const ratio = usageBytes / quotaBytes;
  if (ratio < 0.01) return '<1%';
  if (ratio < 0.03) return '1-3%';
  if (ratio < 0.1) return '3-10%';
  if (ratio < 0.25) return '10-25%';
  if (ratio < 0.5) return '25-50%';
  if (ratio < 0.8) return '50-80%';
  return '80%+';
}

/**
 * 上报数据规模档位，每次会话最多一次。
 *
 * 全部是区间，没有一项是精确值，也没有一项来自内容本身——
 * 聊天条数是问 IndexedDB 要的 count()，存储占用是浏览器给的字节数。
 */
export function trackDataScaleOnce(params: {
  characterCount: number;
  memoryCount: number;
  maxMemoryCount: number;
  maxMessageCount: number;
  yearReview: YearReviewCounts;
  storageBytes: number | null;
  storageQuotaBytes: number | null;
  persistedStorage: boolean | null;
  standalone: boolean;
}): void {
  if (!shouldReportSnapshot('data-scale')) return;
  if (reportedScales.has('data-scale')) return;
  reportedScales.add('data-scale');
  trackEvent('数据规模', {
    角色数: bucketCharacterCount(params.characterCount),
    记忆条数: bucketMemoryCount(params.memoryCount),
    单角色最大记忆条数: bucketMemoryCount(params.maxMemoryCount),
    单角色最大聊天条数: bucketMessageCount(params.maxMessageCount),
    // 年终报告排名用的细档，取完 2026 年 12 月的分布后删。
    ...yearReviewProps(params),
    // 浏览器不给配额信息时（Safari 部分版本、隐私模式）这一项直接缺席，不猜、不填 0。
    ...(params.storageBytes === null ? {} : { 本地存储占用: bucketStorageBytes(params.storageBytes) }),
    // 占了配额的百分之多少。配额读不到、或者浏览器回了个 0（隐私模式下有这种），
    // 这一项就缺席：拿 0 去除会算出 Infinity，直接变成一条假的「80%+」。
    ...(params.storageBytes === null || !params.storageQuotaBytes
      ? {}
      : { 存储水位: bucketStorageWatermark(params.storageBytes, params.storageQuotaBytes) }),
    // 有没有拿到「系统别清我」的许可。跟上面的占用放同一条，才能看出
    // 「数据大且没许可」这批高危用户有多少；查不了的浏览器同样缺席，不猜。
    ...(params.persistedStorage === null ? {} : { 持久化许可: params.persistedStorage ? '已获得' : '未获得' }),
    全屏运行: params.standalone ? '是' : '否',
  });
}

/**
 * 上报「当前在用的是哪套外观」，每次会话最多一次。
 *
 * 这个跟「应用了某个预设」是两回事，别拿后者代替它：
 * 「应用」是流量，只在有人点那一下才响；半年前设好之后再没动过的人永远不出现。
 * 拿流量表决定砍哪个预设会砍反——表里全是爱折腾的人，最稳定的长期用户隐形。
 * 这个事件是存量：每次会话为「我现在用的这套」投一票，那张表才是「多少人在用哪个」。
 *
 * 所有取值都必须是内置预设的 id。用户自己捏的一律传 'custom'，绝不能传他起的名字。
 */
export function trackCurrentAppearanceOnce(params: Record<string, string>, specialHome?: Record<string,string>): void {
  if (!shouldReportSnapshot('appearance')) return;
  if (reportedScales.has('appearance')) return;
  reportedScales.add('appearance');
  trackEvent('当前外观', params);
  if(specialHome)trackEvent('当前特殊桌面',specialHome);
}

export function trackContractSettingsOnce(params: Record<string,string>): void {
  if (!shouldReportSnapshot('contracts') || reportedScales.has('contracts')) return;
  reportedScales.add('contracts');
  trackDiaryEvent('当前时光契约设置', params);
}

/**
 * 把一个可能被用户自定义的值收敛成可上报的枚举。
 * 命中内置清单就报那个 key，否则一律报 'custom' —— 用户填的 URL、上传的文件、
 * 自己起的名字都归到这一个值里，原文一个字都不出去。
 */
export function presetOrCustom(
  value: string | undefined | null,
  builtinKeys: readonly string[],
  fallback = 'default'
): string {
  if (!value) return fallback;
  return builtinKeys.includes(value) ? value : 'custom';
}

/** 开放数值的微调项，只报「调过没调过」，不报具体数值。 */
export function tweakedOrDefault(value: number | undefined | null): string {
  return value ? '调过' : '默认';
}

/**
 * 逐角色的布尔开关，汇总成一句话。
 *
 * 按默认值分开问，否则问错方向就等于没信息：默认关的功能问「有没有人开过」，
 * 默认开的功能问「有没有人特意关掉」——后者要是也问「有没有人开着」，
 * 答案永远是「有」。
 */
export function anyCharToggle(values: Array<boolean | undefined>, defaultOn: boolean): string {
  if (defaultOn) {
    return values.some((v) => v === false) ? '有人关掉' : '都开着';
  }
  return values.some((v) => v === true) ? '有人开' : '都没开';
}

/** 每次会话最多一次，报当前活跃角色的选择 + 全部角色的开关汇总。 */
export function trackCurrentCharSettingsOnce(params: Record<string, string>): void {
  if (!shouldReportSnapshot('char-settings')) return;
  if (reportedScales.has('char-settings')) return;
  reportedScales.add('char-settings');
  trackEvent('当前角色设置', params);
}

/**
 * 上报「现在开着哪些功能」，每次会话最多一次。
 *
 * 跟「当前外观」同样是存量事件，理由也一样：外部服务这类配置配一次就长期生效，
 * 只看「打开过配置页」这种流量点的话，半年前配好再没动过的人永远不出现，
 * 拿来判断「这功能有没有人要」会判反。
 *
 * 取值全部由 utils/analyticsFeatures.ts 收敛成枚举和档位——地址、密钥、token、
 * 账号名、服务器名一个字都不进这里。
 */
export function trackCurrentFeaturesOnce(params: Record<string, string>): void {
  if (!shouldReportSnapshot('features')) return;
  if (reportedScales.has('features')) return;
  reportedScales.add('features');
  trackEvent('当前功能启用', params);
}

/** SAR / 私聊输入 / 周年赠礼，与其他快照互斥，每会话最多一次。 */
export function trackCurrentSARFeaturesOnce(params: Record<string, string>): void {
  if (!shouldReportSnapshot('sar')) return;
  if (reportedScales.has('sar')) return;
  reportedScales.add('sar');
  trackEvent('当前SAR与聊天输入', params);
}

// ===== 本次会话聊了多少 =====
//
// 刻意不做成「每发一条打一个点」。那样服务端会攒出一份带时间戳的发送流水，
// 哪怕一个字的内容都没有，「谁在几点连着发了多少条」照样还原得出来——
// 对一个陪伴类 App 来说这是很私密的行为数据，也超出了对外说的口径。
//
// 这里只在页面切到后台时报一次**区间**，而且档位没变就不再报。
// 一次会话最多 5 条（跨过几个档位就报几次），看得出「大家一次坐下来聊多久」，
// 换不出任何时间线。一条没发过的会话不会安装监听器，也就一个点都不产生。

let sessionMessageCount = 0;
let lastReportedSessionBucket: string | null = null;
let sessionReporterInstalled = false;

/** 单次会话发送条数档位。 */
export function bucketSessionMessages(count: number): string {
  if (count <= 0) return '0';
  if (count <= 10) return '1-10';
  if (count <= 50) return '11-50';
  if (count <= 200) return '51-200';
  return '200+';
}

function reportSessionMessages(): void {
  const bucket = bucketSessionMessages(sessionMessageCount);
  // 档位没变就不重复报——切来切去也只会产生跨档那几次。
  if (bucket === lastReportedSessionBucket) return;
  lastReportedSessionBucket = bucket;
  trackEvent('私聊会话发送条数', { 条数: bucket });
}

/**
 * 记一次「用户发了条消息」。**只加内存里的计数，不发任何请求**——
 * 真正上报发生在页面切走时，且只发区间。
 */
export function noteMessageSent(): void {
  sessionMessageCount += 1;
  if (sessionReporterInstalled) return;
  if (typeof document === 'undefined') return;
  sessionReporterInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') reportSessionMessages();
  });
}

// ===== 本次会话即时对话 =====
// 给两条只报失败的即时对话事件补分母，口径同上；云端任务失败可能是刷新后才查到的上次会话那轮，所以「轮数 0、失败 1」正常。

let instantChatRounds = 0;
let instantChatFailures = 0;
let lastReportedInstantChatBuckets: string | null = null;
let instantChatReporterInstalled = false;

/** 单次会话即时对话失败轮数档位。 */
export function bucketInstantChatFailures(count: number): string {
  if (count <= 0) return '0';
  if (count === 1) return '1';
  if (count <= 5) return '2-5';
  return '6+';
}

function reportInstantChatSession(): void {
  const props = {
    轮数: bucketSessionMessages(instantChatRounds),
    失败轮数: bucketInstantChatFailures(instantChatFailures),
  };
  const buckets = `${props.轮数}|${props.失败轮数}`;
  if (buckets === lastReportedInstantChatBuckets) return;
  lastReportedInstantChatBuckets = buckets;
  trackEvent('本次会话即时对话', props);
}

function installInstantChatReporter(): void {
  if (instantChatReporterInstalled) return;
  if (typeof document === 'undefined') return;
  instantChatReporterInstalled = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') reportInstantChatSession();
  });
}

/** 记一轮交给云端的即时对话（受理成功或发送失败都算）。只加内存计数，不发请求。 */
export function noteInstantChatRound(): void {
  instantChatRounds += 1;
  installInstantChatReporter();
}

/** 记一次即时对话失败（发送失败或云端任务失败）。只加内存计数，不发请求。 */
export function noteInstantChatFailure(): void {
  instantChatFailures += 1;
  installInstantChatReporter();
}

