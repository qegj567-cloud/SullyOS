// 设置页的「推送订阅状态」面板。
//
// 主动消息 2.0 最难自己发现的故障是「静默失联」：任务建得成、界面全绿、到点一条
// 消息都不来。原因通常在推送这条链路上——权限没给、订阅被浏览器吊销、或者 worker
// 上登记的订阅根本不是这台设备。这个面板把这条链路从头到尾摊开，最后一行「云端
// 登记」正是拆穿静默失联的那一行。
//
// 只读诊断走 pushSubscribeShared 的 readBrowserPushState（各推送层共用同一份判定），
// 重置走 ActiveMsgClient 的 amsg2 路径——退订、按 worker 自己的 VAPID 重订、再覆盖
// 登记回 worker。三步缺一不可，少了最后一步就是把这个面板要治的病再犯一遍。

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRinging, BellSimple, Browser, ClockCounterClockwise, Cloud, DeviceMobile, Gear, PaperPlaneTilt, Plugs, SlidersHorizontal, type Icon } from '@phosphor-icons/react';
import { MODAL_DANGER_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import { CARD_CLASS, CARD_HEADER_CLASS, CARD_TITLE_CLASS, CALLOUT_DANGER_CLASS, CALLOUT_WARNING_CLASS, INLINE_BUTTON_CLASS, ROW_CLASS } from '../os/fieldStyles';
import {
  ActiveMsgClient,
  compareRemotePushSubscription,
  fetchWorkerDiagnostics,
  readAmsgFailKind,
  type AmsgPushRegistrationState,
  type AmsgRemotePushSubscription,
  type ActiveMsg2PushStatus,
} from '../../utils/activeMsgClient';
import {
  judgePushDeliveryFailure,
  type AmsgPushDeliveryProbe,
} from '../../utils/amsgDiagnostics';
import { catchUpMissedPushesManually } from '../../utils/activeMsgRuntime';
import { AMSG_GLOBAL_CONFIG_EVENT, isAmsg2GloballyEnabled, isAmsg2WorkerActive } from '../../utils/amsgGlobalGate';
import { detectCapacitorNative, readBrowserPushState, type BrowserPushState } from '../../utils/pushSubscribeShared';
import { IS_IOS_PACKAGE } from '../../utils/iosPackage';
import {
  describeElapsed,
  describePermission,
  describeServiceWorker,
  describeSubscription,
  describeSupport,
  hasLiveFailure,
  isSupportBad,
  liveFailureKind,
} from '../../utils/pushDiagnosticsView';
import { bucketRetryCount, trackEvent } from '../../utils/analytics';
import {
  buildThirdPartyPushEndpoint,
  getThirdPartyPushProviderMeta,
  validateThirdPartyPushConfig,
  type ThirdPartyPushConfig,
} from '../../utils/amsgThirdPartyPush';

interface PushSubscriptionPanelProps {
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenSettings?: () => void;
  active?: boolean;
  workspace?: boolean;
  /** 接在状态行后面、同一张卡片里的内容（通知页放「常见问题」）。 */
  children?: React.ReactNode;
  testResult?: 'idle' | 'sending' | 'sent' | 'failed';
}

/** 连续几次僵尸失败之后，「重置订阅」升级成「深度重置」。 */
const DEEP_RESET_THRESHOLD = 3;

// 每个状态项一个对应含义的图标；没登记的名称退回通道图标。
const ROW_ICONS: Record<string, Icon> = {
  推送模式: PaperPlaneTilt, 推送平台: PaperPlaneTilt, 推送通道: PaperPlaneTilt, 通知通道: PaperPlaneTilt, 本机通道: PaperPlaneTilt,
  本地配置: SlidersHorizontal, 云端登记: Cloud, 上次投递: ClockCounterClockwise,
  通知权限: BellSimple, 系统通知权限: BellSimple, 本次通知测试: BellRinging,
  浏览器支持: Browser, 运行环境: DeviceMobile, 'Service Worker': Gear, 浏览器订阅: Plugs,
};

/** 一行状态：左图标 + 名称，右侧状态值；异常红字、待处理橙字。 */
const Row: React.FC<{ label: string; value: string; bad?: boolean; warning?: boolean }> = ({ label, value, bad, warning }) => {
  const RowIcon = ROW_ICONS[label] ?? PaperPlaneTilt;
  return <div className={ROW_CLASS}>
    <RowIcon size={18} aria-hidden="true" className="shrink-0 text-slate-400" />
    <span className="min-w-0 flex-1 text-sm text-slate-600">{label}</span>
    <span className={`max-w-[60%] min-w-0 break-words text-right text-[13px] font-semibold ${bad ? 'text-red-700' : warning ? 'text-orange-700' : 'text-slate-700'}`}>{value}</span>
  </div>;
};

// 状态行之间插的提示块（行内容自带上下内边距，提示块只补下方间距）和单独一段说明。
const DANGER_NOTE_CLASS = `${CALLOUT_DANGER_CLASS} mb-3`;
const WARNING_NOTE_CLASS = `${CALLOUT_WARNING_CLASS} mb-3`;
const PLAIN_ROW_TEXT_CLASS = 'border-t border-slate-100 py-3 text-xs leading-[18px] first:border-t-0';



const REGISTRATION_TEXT: Record<AmsgPushRegistrationState, { value: string; bad: boolean }> = {
  'worker-unset': { value: '还没填 Worker 地址', bad: true },
  unreachable: { value: '问不到（Worker 连不上，或版本太旧没这个接口）', bad: true },
  missing: { value: '没有登记', bad: true },
  'other-endpoint': { value: '登记的是别的设备', bad: true },
  matched: { value: '已登记（就是这台设备）', bad: false },
};

const PushSubscriptionPanel: React.FC<PushSubscriptionPanelProps> = ({ addToast, onOpenSettings, active = true, workspace = false, testResult, children }) => {
  const native = detectCapacitorNative();
  const [nativeStatus, setNativeStatus] = useState<ActiveMsg2PushStatus | null>(null);
  const [readError, setReadError] = useState('');
  const requestId = useRef(0);
  const [browser, setBrowser] = useState<BrowserPushState | null>(null);
  const [remote, setRemote] = useState<AmsgRemotePushSubscription | null>(null);
  const [pushMode, setPushMode] = useState<'web-push' | 'third-party'>('web-push');
  const [thirdPartyConfig, setThirdPartyConfig] = useState<ThirdPartyPushConfig | null>(null);
  // 「登记的确实是这台设备，但推送根本送不到」——只有 Worker 那侧的投递结果知道这件事。
  // null = 还没问到（没填 Worker / 连不上），那时这一行照实说「没查到」。
  const [delivery, setDelivery] = useState<AmsgPushDeliveryProbe | null>(null);
  const [workerConfigured, setWorkerConfigured] = useState(false);
  const [globallyPaused, setGloballyPaused] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [catchingUp, setCatchingUp] = useState(false);
  // 连续几次僵尸失败。不落盘：刷新页面就归零，用户不会莫名其妙看到一个红按钮。
  const [zombieStreak, setZombieStreak] = useState(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    setRefreshing(true);
    setReadError('');
    try {
      const config = await ActiveMsgClient.getGlobalConfig();
      const configured = Boolean(config?.workerUrl?.trim());
      const workerActive = isAmsg2WorkerActive(config);
      setGloballyPaused(configured && !isAmsg2GloballyEnabled(config));
      const thirdParty = config?.pushMode === 'third-party';
      // APK 与配置页共用原生通道读数，不能拿 WebView 缺少浏览器接口当作故障。
      // 各项独立失败；原生桥查不到时仍可以查看云端结果，也不伪装成「没订阅」。
      const [local, remoteResult, diagnostic] = await Promise.allSettled([
        thirdParty ? Promise.resolve(null) : native ? ActiveMsgClient.getPushStatus() : readBrowserPushState(),
        workerActive ? ActiveMsgClient.getRemotePushSubscription() : Promise.resolve(null),
        workerActive ? fetchWorkerDiagnostics() : Promise.resolve(null),
      ]);
      if (id !== requestId.current) return;
      setBrowser(!native && local.status === 'fulfilled' ? local.value as BrowserPushState | null : null);
      setNativeStatus(native && local.status === 'fulfilled' ? local.value as ActiveMsg2PushStatus | null : null);
      if (local.status === 'rejected') setReadError('暂时无法读取这台设备的通知状态，请刷新重试。');
      setPushMode(thirdParty ? 'third-party' : 'web-push');
      setThirdPartyConfig(config?.thirdPartyPush ?? null);
      setWorkerConfigured(configured);
      setRemote(remoteResult.status === 'fulfilled' ? remoteResult.value : null);
      // 「推送有没有真的送出去」是 Worker 那侧算好的（见 /debug 的 pushDelivery）。
      // 这一行和体检面板读的是同一份，不会一个说红一个说绿。
      const probe = diagnostic.status === 'fulfilled' ? diagnostic.value : null;
      setDelivery(probe?.reachable ? probe.report.storage.pushDelivery ?? null : null);
    } catch {
      if (id === requestId.current) setReadError('暂时无法读取通知配置，请刷新重试。');
    } finally {
      if (id === requestId.current) setRefreshing(false);
    }
  }, [native]);

  useEffect(() => { if (active) void refresh(); return () => { requestId.current += 1; }; }, [refresh, active]);
  useEffect(() => {
    const onGlobalCfg = () => { if (active) void refresh(); };
    window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
    return () => window.removeEventListener(AMSG_GLOBAL_CONFIG_EVENT, onGlobalCfg);
  }, [refresh, active]);

  const isThirdParty = pushMode === 'third-party';
  const tpValidation = isThirdParty ? validateThirdPartyPushConfig(thirdPartyConfig) : null;
  const thirdPartyEndpoint = isThirdParty && tpValidation?.ok && tpValidation.normalized
    ? buildThirdPartyPushEndpoint({
      provider: tpValidation.normalized.provider,
      token: tpValidation.normalized.token,
      serverUrl: tpValidation.normalized.serverOrigin,
    })
    : null;
  const thirdPartyMeta = isThirdParty ? getThirdPartyPushProviderMeta(thirdPartyConfig?.provider) : null;

  const deepMode = !native && !isThirdParty && zombieStreak >= DEEP_RESET_THRESHOLD;

  const handleReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      if (deepMode) {
        await ActiveMsgClient.deepResetPushSubscription();
      } else {
        await ActiveMsgClient.resetPushSubscription();
      }
      setZombieStreak(0);
      addToast('订阅已重建，并登记到了 Worker 上。', 'success');
      // 只报「成不成 / 是哪一档 / 之前失败了几次」，全是源码里写死的枚举。
      trackEvent(deepMode ? '深度重置推送订阅' : '重置推送订阅', {
        result: 'success',
        attempt: bucketRetryCount(zombieStreak),
      });
    } catch (error: any) {
      const failKind = readAmsgFailKind(error);
      // 僵尸端点是「重试也没用」的那一类，攒够次数把按钮升级成深度重置。
      // 别的失败（没配 VAPID、权限被拒、断网）换深度重置一点用没有，不计数。
      if (failKind === '端点僵尸') setZombieStreak((count) => count + 1);
      // 报错原文可能带 push endpoint，只留在 toast 和控制台里，不进上报。
      addToast(error?.message || '重置订阅失败。', 'error');
      trackEvent(deepMode ? '深度重置推送订阅' : '重置推送订阅', {
        result: failKind,
        attempt: bucketRetryCount(zombieStreak),
      });
    } finally {
      setResetting(false);
      await refresh();
    }
  };

  /**
   * 手动补收：去云端账本上把没收到的消息捞回来。
   *
   * 结果照实说，不含糊：捞回来几条、翻过多少条都报出来。「一条都没补回来」跟「压根没读成」
   * 是两个结论，用户拿它决定下一步该干嘛（前者说明消息不在账本上、该查别处，后者只是这趟
   * 没读成、再点一次就行），混在一起说等于什么都没说。
   */
  const handleCatchUp = async () => {
    setCatchingUp(true);
    try {
      const { written, scanned, stale } = await catchUpMissedPushesManually();
      if (written > 0) {
        // 补回来了，但同一趟里还有超窗的——两件事都得说，不然用户以为全找回来了。
        addToast(
          stale > 0
            ? `补回 ${written} 条消息，去聊天里看看。另有 ${stale} 条超过两天，拿不回来了。`
            : `补回 ${written} 条消息，去聊天里看看。`,
          'success',
        );
      } else if (stale > 0) {
        // 有本该收到的消息、但全都过了两天：说清楚是「丢了」不是「没有」——这是用户
        // 唯一一次知道这件事的机会，含糊过去他会以为链路是好的。
        addToast(`有 ${stale} 条消息超过两天没能收到，已经拿不回来了。`, 'error');
      } else if (scanned > 0) {
        // 账本上有行，但没一条是该上屏的聊天内容（思维链、工具请求这些不进聊天流）。
        addToast('云端暂存里没有未收到的聊天消息。', 'info');
      } else {
        addToast('云端暂时没有可补收的消息。', 'info');
      }
    } catch (error: any) {
      addToast(error?.message || '读取云端暂存消息失败，请稍后再试。', 'error');
    } finally {
      setCatchingUp(false);
    }
  };

  const effectiveLocalEndpoint = isThirdParty ? thirdPartyEndpoint : native ? nativeStatus?.localEndpoint : browser?.endpoint;
  const registration: AmsgPushRegistrationState = workerConfigured && !globallyPaused
    ? compareRemotePushSubscription(effectiveLocalEndpoint, remote)
    : 'worker-unset';
  const registrationText = globallyPaused
    ? { value: '总开关已暂停（不连接 Worker）', bad: false }
    : REGISTRATION_TEXT[registration];

  // 上一次推送到底送没送到。判定跟体检面板共用 judgePushDeliveryFailure——两处各写一套的话，
  // 用户会看到一个红一个绿，而这正是他判断该不该重置订阅的唯一依据。
  const deliveryVerdict = judgePushDeliveryFailure(delivery);
  const deliveryText: { value: string; bad: boolean } = globallyPaused
    ? { value: '总开关已暂停', bad: false }
    : !workerConfigured
    ? { value: '尚未配置后台', bad: false }
    : !delivery ? { value: '暂时无法读取投递记录', bad: false }
    : !delivery.probed
      ? { value: delivery.reason === 'unsupported' ? '这台 Worker 还不查' : '没查成', bad: false }
      : delivery.gone && deliveryVerdict
        ? { value: `被推送服务退回（${delivery.gone.status}）`, bad: true }
        // 有旧账但已经不算数了：说清楚「那是上一条订阅的事」，别让人以为从来没坏过。
        : { value: delivery.gone ? '这条订阅登记之后没被退回过' : '没有被退回的记录', bad: false };

  const resetLabel = resetting
    ? (deepMode ? '深度重置中…' : '重置中…')
    : isThirdParty
      ? '重新登记到 Worker'
      : (deepMode ? '深度重置' : '重置订阅');

  // 卡片头放标题和「刷新」，下面是状态行；通知页把「常见问题」作为 children 接在同一张卡片里。
  const content = (
    <>
        <div className={CARD_HEADER_CLASS}>
          <h4 className={CARD_TITLE_CLASS}>{workspace ? '设备与状态' : '链路状态'}</h4>
          <button
            type="button"
            onClick={() => {
              // 全是浏览器/设备状态的固定枚举，不含端点地址、也不含任何用户配置值
              if (browser && !native && !isThirdParty) trackEvent('刷新 Web Push 诊断', {
                permission: browser.permission,
                subscription: !browser.endpoint ? 'none' : browser.endpointDead ? 'dead' : 'active',
                swState: browser.swState === 'activated' ? 'activated' : browser.swState === 'none' ? 'none' : 'other',
                platform: browser.capacitorNative ? 'capacitor_native' : browser.iosNeedsPwa ? 'ios_needs_pwa' : 'normal',
                registration,
                // 「接口全在但这台设备就是建不出订阅」的唯一可见出口。取的是共用层那个
                // 固定枚举，不含报错原文。
                lastFailure: liveFailureKind(browser) ?? 'none',
                // 「登记全对但推送被退回」有多普遍。四个取值全是这儿写死的字面量，
                // 不带状态码原文、不带端点、不带失败原因。
                delivery: !delivery || !delivery.probed ? 'unknown'
                  : delivery.gone && deliveryVerdict ? 'gone'
                    : delivery.gone ? 'recovered' : 'clean',
              });
              void refresh();
            }}
            disabled={refreshing || resetting}
            className={INLINE_BUTTON_CLASS}
          >
            {refreshing ? '读取中…' : '刷新'}
          </button>
        </div>
      {readError && <p role="status" className={`${PLAIN_ROW_TEXT_CLASS} text-orange-700`}>{readError}</p>}

        {isThirdParty ? (
          <>
            <Row label="推送模式" value="第三方推送 App" />
            <Row label="推送平台" value={(IS_IOS_PACKAGE ? thirdPartyMeta?.shortLabel : thirdPartyMeta?.label) || 'WxPusher（推荐）'} />
            <Row
              label="本地配置"
              value={tpValidation?.ok ? '已填写' : (tpValidation?.error || '未填写')}
              bad={!tpValidation?.ok}
            />
            <Row label="云端登记" value={registrationText.value} bad={registrationText.bad} />
            <Row label="上次投递" value={deliveryText.value} bad={deliveryText.bad} />
            {registration === 'other-endpoint' && (
              <div className={DANGER_NOTE_CLASS}>
                Worker 上登记的推送地址与当前本地配置不一致——点下面的「重新登记到 Worker」即可覆盖更新。
              </div>
            )}
            {registration === 'missing' && tpValidation?.ok && (
              <div className={DANGER_NOTE_CLASS}>
                Worker 上还没有登记这条推送通道，点下面的「重新登记到 Worker」登记即可。
              </div>
            )}
          </>
        ) : native ? (
          <>
            {nativeStatus && <Row label="系统通知权限" value={nativeStatus.permission === 'granted' ? '已授权' : nativeStatus.permission === 'denied' ? '未允许 · 请到系统设置开启' : nativeStatus.permission === 'unsupported' ? '暂时无法确认' : '尚未授权'} warning={nativeStatus.permission !== 'granted'} />}
            <Row label="运行环境" value={IS_IOS_PACKAGE ? 'iOS App' : 'Android App'} />
            <Row label="通知通道" value={nativeStatus?.transport === 'unified-push' ? '第三方接收 · UnifiedPush / ntfy' : nativeStatus?.transport === 'apns' ? '系统推送（苹果 APNs）' : '第三方接收（App）'} />
            {nativeStatus ? <>
              <Row label="本机通道" value={nativeStatus.hasSubscription ? '已连接' : nativeStatus.needsDistributor ? '等待连接 ntfy' : '尚未连接'} warning={!nativeStatus.hasSubscription} />
              <Row label="云端登记" value={registrationText.value} warning={registrationText.bad} />
              {testResult && <Row label="本次通知测试" value={{ idle: '尚未测试', sending: '正在发送…', sent: '已发出 · 请查看通知栏', failed: '发送失败，请重试' }[testResult]} warning={testResult === 'failed'} />}
              <Row label="上次投递" value={deliveryText.value} bad={deliveryText.bad} />
              {nativeStatus.detail && <p className={`${PLAIN_ROW_TEXT_CLASS} text-slate-500`}>{nativeStatus.detail}</p>}
              {registration === 'other-endpoint' && <p className={`${PLAIN_ROW_TEXT_CLASS} text-orange-700`}>云端登记的是其他通知通道。若要由这台 App 接收，请在配置里重新开启通知。</p>}
              {nativeStatus.permission === 'denied' && <p className={`${PLAIN_ROW_TEXT_CLASS} text-orange-700`}>系统没有允许 App 显示通知，可以在手机的应用设置中开启。</p>}
            </> : <p role="status" className={`${PLAIN_ROW_TEXT_CLASS} text-slate-500`}>{refreshing ? '正在读取 App 通知状态…' : '状态尚未确认，请刷新或打开通知配置检查。'}</p>}
          </>
        ) : browser ? (
          <>
            <Row label="浏览器支持" value={describeSupport(browser)} bad={isSupportBad(browser)} />
            <Row label="通知权限" value={describePermission(browser.permission)} bad={browser.permission !== 'granted'} />
            <Row label="Service Worker" value={describeServiceWorker(browser)} bad={browser.swState !== 'activated'} />
            <Row
              label="浏览器订阅"
              value={describeSubscription(browser)}
              bad={!browser.endpoint || browser.endpointDead}
            />
            <Row label="推送通道" value={browser.channel} />
            <Row label="云端登记" value={registrationText.value} bad={registrationText.bad} />
            {/* 上面每一行答的都是「配好了吗」，这一行答的是「实际推出去了吗」。前面全绿
                后面照样能红——那正是「任务建得成、到点没消息」最难自己发现的一种坏法。 */}
            <Row label="上次投递" value={deliveryText.value} bad={deliveryText.bad} />

            {browser.endpoint && (
              <div className={PLAIN_ROW_TEXT_CLASS}>
                <p className="mb-1 text-slate-500">订阅端点（前 60 字符）</p>
                <p className={`text-[11px] font-mono break-all leading-relaxed ${browser.endpointDead ? 'text-red-700' : 'text-slate-500'}`}>
                  {browser.endpoint.slice(0, 60)}…
                </p>
              </div>
            )}

            {browser.capabilityGap && (
              <div className={WARNING_NOTE_CLASS}>
                {browser.capabilityGap}。
              </div>
            )}
            {/* 失败原文以前只走 toast，一闪而过就没了——而这类失败恰恰最需要照着原文
                排查。这里把它固定显示出来，直到订阅真的建起来为止。 */}
            {hasLiveFailure(browser) && browser.lastSubscribeFailure && (() => {
              const failure = browser.lastSubscribeFailure!;
              const elapsed = describeElapsed(failure.at);
              return (
                <div className={DANGER_NOTE_CLASS}>
                  <p className="font-semibold mb-1">上次建订阅失败{elapsed && `（${elapsed}）`}</p>
                  <p>{failure.text}。</p>
                  {(failure.kind === 'channel-unreachable' || failure.kind === 'no-subscription') && (
                    <p className="mt-1.5 pt-1.5 border-t border-red-200">
                      这一类<b>重试多少次都是一样的结果</b>，
                      换个浏览器、换个网络或换台设备才有用，或者在「主动消息 2.0」设置里改用「第三方推送 App（WxPusher / Bark / MeoW）」。
                    </p>
                  )}
                </div>
              );
            })()}
            {browser.endpointDead && (
              <div className={DANGER_NOTE_CLASS}>
                订阅地址变成了 <code className="font-mono">permanently-removed.invalid</code>，
                意思是浏览器把这条订阅吊销了。点下面的「重置订阅」重建一条就行。
              </div>
            )}
            {deliveryVerdict?.level === 'bad' && (
              <div className={DANGER_NOTE_CLASS}>
                <p className="font-semibold mb-1">推送被退回了</p>
                <p>{deliveryVerdict.what}。</p>
                {/* 这段解释只在坐实了的时候说：warn 那档是 Worker 问不到，上面几行本来
                    就红着，再说一句「上面都没问题」只会自相矛盾。 */}
                {deliveryVerdict.level === 'bad' && (
                  <p className="mt-1.5 pt-1.5 border-t border-red-200">
                    上面每一行<b>都没问题</b>，坏的是那条订阅本身——它在推送服务那侧已经作废了。点下面的「重置订阅」换一条新的。
                  </p>
                )}
              </div>
            )}
            {registration === 'other-endpoint' && (
              <div className={DANGER_NOTE_CLASS}>
                Worker 上登记的订阅不是这台设备——主动消息到点会推到<b>别处</b>，这台收不到。
                点「重置订阅」把它改成这台。
              </div>
            )}
            {/* 通道不通 / 内核不支持的时候不提「点重置订阅」：那一步必挂在建订阅上，
                登记根本轮不到，上面那个失败框才是这台设备真正的结论。 */}
            {registration === 'missing' && !isSupportBad(browser) && (
              <div className={DANGER_NOTE_CLASS}>
                Worker 上一份订阅都没有，到点没地方推。点「重置订阅」登记一下这台设备。
              </div>
            )}
            {browser.iosNeedsPwa && (
              <div className={WARNING_NOTE_CLASS}>
                检测到 iOS Safari，但现在不是从主屏图标启动的。
                iOS 的网页推送必须先「添加到主屏幕」、再从主屏图标打开才能用；或者去「主动消息 2.0」设置里改用「第三方推送 App」。
              </div>
            )}
          </>
        ) : (
          <p className={`${PLAIN_ROW_TEXT_CLASS} text-slate-500`}>{refreshing ? '读取中…' : '状态尚未确认，请刷新重试。'}</p>
        )}

      <div className="space-y-3 border-t border-slate-100 py-4">
        {native && !isThirdParty ? (
          onOpenSettings && <button type="button" onClick={onOpenSettings} className={MODAL_SECONDARY_BUTTON_CLASS}>打开配置与通知测试</button>
        ) : <><button
          type="button"
          disabled={globallyPaused || resetting || refreshing || (!isThirdParty && browser?.capacitorNative)}
          onClick={() => void handleReset()}
          // 有坏项时是危险按钮（红底），链路全好时只是次要操作
          className={!(globallyPaused || resetting || refreshing || (!isThirdParty && browser?.capacitorNative)) && (deepMode || (!isThirdParty && browser?.endpointDead) || registrationText.bad || deliveryText.bad)
            ? MODAL_DANGER_BUTTON_CLASS
            : MODAL_SECONDARY_BUTTON_CLASS}
        >
          {resetLabel}
        </button>
        {(!isThirdParty || deepMode) && <p className="mx-1 text-xs leading-[18px] text-slate-500">
          {!isThirdParty && '换了浏览器、换了 Worker、或者订阅被吊销之后点它。'}
          {deepMode && <>{!isThirdParty && <br/>}连着几次都没成，已经切到「深度重置」。</>}
        </p>}
        </>}

        {/* 上面那条链路修好了也追不回已经丢掉的消息——那些还在云端账本上躺着，得有人去拿。
            平时冷启动和回到前台会自动捞一次，这个按钮是给「我确实少收了东西」的时候用的：
            它连头一趟的账本存量也当补收处理，而自动那条路会把存量整批销掉（分不清哪些是
            真丢的、哪些是当时收到了只是老版本不会销账，倒出来就是重放）。 */}
        {workerConfigured && (
          <button
            type="button"
            disabled={globallyPaused || catchingUp || resetting || refreshing}
            onClick={() => void handleCatchUp()}
            className={MODAL_SECONDARY_BUTTON_CLASS}
          >
            {catchingUp ? '正在找…' : '找回没收到的消息'}
          </button>
        )}
      </div>
    </>
  );
  return <section aria-label={workspace ? '设备与状态' : '链路状态'} className={CARD_CLASS}>{content}{children}</section>;
};

export default PushSubscriptionPanel;
