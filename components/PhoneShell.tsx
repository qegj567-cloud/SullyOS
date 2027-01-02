import RecalledSoundNotice from './os/RecalledSoundNotice';
import UsageReminder from './os/UsageReminder';
import ProviderConsentCard from './os/ProviderConsentCard';
import FirstUseGuide from './FirstUseGuide';
import DeploymentNotice from './os/DeploymentNotice';
import { useDeploymentNotice } from '../hooks/useDeploymentNotice';
import FeedbackInvitation from './FeedbackInvitation';
import BeautyRepoInvitation from './share/BeautyRepoInvitation';
import { useFirstUseGuideStep } from '../utils/firstUseGuide';



import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, Suspense } from 'react';
import { IMPORT_IN_PROGRESS_KEY, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { importPhaseLabel, type ImportProgressMarker } from '../utils/backupImportPolicy';
import { RestoreDamagedAssetsStartupNotice } from './BackupMissingAssetsNotice';
import { readRestoreDamagedAssets } from '../utils/backupImportPolicy';
import CustomAppCrashNotice from './customApps/CustomAppCrashNotice';
import { parseCustomAppInstallInput, hasCustomAppInstallParam, takeCustomAppInstallParam } from '../utils/customApps/installLink';
import CustomAppModelPill from './customApps/CustomAppModelPill';
import StatusBar from './os/StatusBar';
import FriendFeedNotification from './os/FriendFeedNotification';
import FeedbackReplyNotice from './community/FeedbackReplyNotice';
import OptionalOverlayBoundary from './os/OptionalOverlayBoundary';
import { SARModuleMonitor } from './sar/SARModuleMonitor';
import Launcher from '../apps/Launcher';
import { LauncherImages, useLauncherImages } from './os/launcherImages';
import { CompanionSessionSlot } from './companion/CompanionSessionSlot';
import CompanionLockChrome from './os/CompanionLockChrome';
import { loadCompanionFrameStyle } from './os/companionFrameStyles';
import { createPreloadableLazy, type PreloadableLazy } from './os/preloadableLazy';
import { setVisibleTimeout } from '../utils/visibleTimeout';
import { isUserSpaceArrival, finishUserSpaceTransition, cancelUserSpaceTransition } from '../utils/userSpaceTransition';

// 按需懒加载各 App —— 切到对应 App 时才下载/解析其代码块，首屏只加载 Launcher 与外壳，
// 大体积 App（MemoryPalace / VRWorld / Songwriting 等）不再压在主包里。
// 默认导出直接 lazy；命名导出（SpecialMomentsApp）用 .then 适配成 { default }。
// Launcher 保持静态导入：桌面常驻、需要秒开，不走懒加载。
//
// App 在用户打开/按下图标时立即加载；性能与网络条件合适时，桌面稳定后也会低优先级串行预热。
// 绝不能在冷启动阶段并发扫完整个列表：低端设备会同时下载、解压和解析几十个 chunk，
// 反而拖死用户此刻真正要打开的那个 App。
const lazyApp = createPreloadableLazy;

const Settings = lazyApp(() => import('../apps/Settings'));
const Character = lazyApp(() => import('../apps/Character'));
const Chat = lazyApp(() => import('../apps/Chat'));
const GroupChat = lazyApp(() => import('../apps/GroupChat'));
const ThemeMaker = lazyApp(() => import('./chat/LegacyBubbleMakerEntry'));
const Appearance = lazyApp(() => import('../apps/Appearance'));
const Gallery = lazyApp(() => import('../apps/Gallery'));
const SpaceManager = lazyApp(() => import('../apps/SpaceManager'));
const DateApp = lazyApp(() => import('../apps/DateApp'));
const UserApp = lazyApp(() => import('../apps/UserApp'));
const LifeRecordApp = lazyApp(() => import('../apps/LifeRecordApp'));
const JournalApp = lazyApp(() => import('../apps/JournalApp'));
const ScheduleApp = lazyApp(() => import('../apps/ScheduleApp'));
const RoomApp = lazyApp(() => import('../apps/RoomApp'));
const CheckPhone = lazyApp(() => import('../apps/CheckPhone'));
const DesktopPetApp = lazyApp(() => import('../apps/DesktopPetApp'));
const DesktopPetOverlay = React.lazy(() => import('./desktopPet/DesktopPetOverlay'));
const FriendFeedApp = lazyApp(() => import('../apps/FriendFeedApp'));
const YearReviewIntro = React.lazy(() => import('./yearReview/YearReviewIntro'));
const SocialApp = lazyApp(() => import('../apps/SocialApp'));
const StudyApp = lazyApp(() => import('../apps/StudyApp'));
const FAQApp = lazyApp(() => import('../apps/FAQApp'));
const GameApp = lazyApp(() => import('../apps/GameApp'));
const WorldbookApp = lazyApp(() => import('../apps/WorldbookApp'));
const NovelApp = lazyApp(() => import('../apps/NovelApp'));
const BankApp = lazyApp(() => import('../apps/BankApp'));
const XhsStockApp = lazyApp(() => import('../apps/XhsStockApp'));
const XhsFreeRoamApp = lazyApp(() => import('../apps/XhsFreeRoamApp'));
const BrowserApp = lazyApp(() => import('../apps/BrowserApp'));
const SongwritingApp = lazyApp(() => import('../apps/SongwritingApp'));
const MusicApp = lazyApp(() => import('../apps/MusicApp'));
const CallApp = lazyApp(() => import('../apps/CallApp'));
const CompanionApp = lazyApp(() => import('../apps/CompanionApp'));
const VoiceDesignerApp = lazyApp(() => import('../apps/VoiceDesignerApp'));
const GuidebookApp = lazyApp(() => import('../apps/GuidebookApp'));
const LifeSimApp = lazyApp(() => import('../apps/LifeSimApp'));
const MemoryPalaceApp = lazyApp(() => import('../apps/MemoryPalaceApp'));
const HandbookApp = lazyApp(() => import('../apps/HandbookApp'));
const QQBridge = lazyApp(() => import('../apps/QQBridge'));
const HotNewsApp = lazyApp(() => import('../apps/HotNewsApp'));
const VRWorldApp = lazyApp(() => import('../apps/VRWorldApp'));
const CharCreatorDevApp = lazyApp(() => import('../apps/CharCreatorDevApp'));
const CustomAppRunner = lazyApp(() => import('../apps/CustomAppRunner'));
const AppManagerApp = lazyApp(() => import('../apps/AppManagerApp'));
const AppMarketApp = lazyApp(() => import('../apps/AppMarketApp'));
const SpecialMomentsApp = lazyApp(() => import('./ValentineEvent').then(m => ({ default: m.SpecialMomentsApp })));

// 仅供「桌面稳定后的空闲串行预热」。严格 await 前一个再取下一个，且任何用户操作都会停止队列。
// 高频 App 在前；低端设备/省流量/2G 由 shouldUseIdleAppPreload 整体跳过。
const APP_IDLE_PRELOAD_ORDER: PreloadableLazy[] = [
  Chat, Character, Settings, Appearance, GroupChat, RoomApp, CheckPhone,
  JournalApp, ScheduleApp, SocialApp, MusicApp, CallApp, Gallery, DateApp, UserApp, LifeRecordApp,
  StudyApp, GameApp, NovelApp, BankApp, WorldbookApp, MemoryPalaceApp, HandbookApp,
  VRWorldApp, LifeSimApp, SongwritingApp, GuidebookApp, FAQApp, HotNewsApp,
  XhsStockApp, XhsFreeRoamApp, BrowserApp, VoiceDesignerApp, ThemeMaker, QQBridge,
  SpecialMomentsApp, CharCreatorDevApp,
];

const IDLE_PRELOAD_START_MS = 600;
const IDLE_PRELOAD_GAP_MS = 250;
let idlePreloadCursor = 0;

// AppID → 懒加载组件，供「按下即预取」复用同一个模块 Promise。
// AppID 由下方 import 引入，ES 模块提升后全模块可用。
const APP_BY_ID: Partial<Record<AppID, PreloadableLazy>> = {
  [AppID.Companion]: CompanionApp,
  [AppID.SpaceManager]: SpaceManager,
  [AppID.Settings]: Settings, [AppID.Character]: Character, [AppID.Chat]: Chat,
  [AppID.GroupChat]: GroupChat, [AppID.ThemeMaker]: ThemeMaker, [AppID.Appearance]: Appearance,
  [AppID.Gallery]: Gallery, [AppID.Date]: DateApp, [AppID.User]: UserApp, [AppID.LifeRecord]: LifeRecordApp,
  [AppID.Journal]: JournalApp, [AppID.Schedule]: ScheduleApp, [AppID.Room]: RoomApp,
  [AppID.CheckPhone]: CheckPhone, [AppID.Social]: SocialApp, [AppID.Study]: StudyApp,
  [AppID.DesktopPet]: DesktopPetApp,
  [AppID.FriendFeed]: FriendFeedApp,
  [AppID.FAQ]: FAQApp, [AppID.Game]: GameApp, [AppID.Worldbook]: WorldbookApp,
  [AppID.Novel]: NovelApp, [AppID.Bank]: BankApp, [AppID.XhsStock]: XhsStockApp,
  [AppID.XhsFreeRoam]: XhsFreeRoamApp, [AppID.Browser]: BrowserApp, [AppID.Songwriting]: SongwritingApp,
  [AppID.Music]: MusicApp, [AppID.Call]: CallApp, [AppID.VoiceDesigner]: VoiceDesignerApp,
  [AppID.Guidebook]: GuidebookApp, [AppID.LifeSim]: LifeSimApp, [AppID.MemoryPalace]: MemoryPalaceApp,
  [AppID.Handbook]: HandbookApp, [AppID.QQBridge]: QQBridge, [AppID.HotNews]: HotNewsApp,
  [AppID.VRWorld]: VRWorldApp, [AppID.CharCreatorDev]: CharCreatorDevApp, [AppID.SpecialMoments]: SpecialMomentsApp,
  [AppID.CustomApp]: CustomAppRunner, [AppID.AppManager]: AppManagerApp, [AppID.AppMarket]: AppMarketApp,
};
// AppIcon 的 pointerdown 只预取用户正在点的 App；失败时由 preloadableLazy 清缓存，点击可正常重试。
setAppPayloadWarmer((id: AppID) => APP_BY_ID[id]?.preload());

import type { NoticeNext } from './UpdateNotificationEvent';
import { shouldShowUpdateNotification, markUpdateNotificationsSeen } from '../utils/updateNoticeQueue';
import type { CanaryChangelogDay } from '../utils/canaryChangelog';
import { RELEASE_CHANNEL } from '../utils/releaseChannel';
// 公告弹窗和 canary 更新日志大多数启动用不到，按需加载；两者在离线预缓存里（scripts/static-cache-build.ts）。
// 公告没加载到就当这轮没有公告：公告关掉之前桌面暂缓挂载，不能卡在这里，下次启动再弹。
const SkipUpdateNotification: React.FC<{ onClose: () => void }> = ({ onClose }) => { useEffect(() => onClose(), [onClose]); return null; };
// 下载一直没有完成时也要放行。公告加载成功后 fallback 卸载，计时随即取消。
const UpdateNoticeTimeout: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(timer);
  }, [onClose]);
  return null;
};
const UpdateNotificationController = React.lazy(() => import('./UpdateNotificationEvent').then(
  m => ({ default: m.UpdateNotificationController }),
  () => ({ default: SkipUpdateNotification }),
));
// 日志数据先在下面的 effect 里加载完才会挂载，这里不会再等网络。
const CanaryChangelog = React.lazy(() => import('./CanaryChangelog'));
import { BackupReminderController } from './BackupReminderEvent';
import { shouldShowBackupReminder, markBackupReminderShown, daysSinceLastBackup, subscribeToBackupDone } from '../utils/backupReminder';
import { handleRestoredBackupShare } from '../utils/shareExport';
import AutoBackupSetupDialog from './AutoBackupSetupDialog';
import ConfirmDialog from './os/ConfirmDialog';
import { markTruncatedBackupNoticeSeen, shouldShowTruncatedBackupNotice, truncatingSystemName } from '../utils/truncatedBackupNotice';
import { useAutoBackup } from '../hooks/useAutoBackup';
import { isAutoBackupSupported, updateAutoBackupSettings } from '../utils/autoBackup';
import { autoBackupIntervalEventLabel, autoBackupKeepEventLabel, readAutoBackupState, shouldShowAutoBackupSetup, type AutoBackupSettings } from '../utils/autoBackupState';
import { markYearReviewIntroSeen, shouldShowYearReviewIntro } from '../utils/yearReview/opening';
import { appShortcutLaunch } from '../utils/appShortcutLaunch';
import { formatBytes } from '../utils/format';
import { trackEvent, shouldShowAnalyticsNotice, answerAnalyticsNotice, whenAnalyticsNoticeResolved } from '../utils/analytics';
import AnalyticsNoticePopup from './os/AnalyticsNoticePopup';
import LegalRevisionNotice from './legal/LegalRevisionNotice';
import { isLegalRevisionUnread } from '../utils/legalConsent';
import { AppID } from '../types';
import { shellHandlesSafeArea, shellInsetsAppSides } from '../utils/safeAreaApps';
import { App as CapApp } from '@capacitor/app';
import { StatusBar as CapStatusBar, Style as StatusBarStyle } from '@capacitor/status-bar';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { IS_IOS_PACKAGE, IS_PACKAGED_APP, packageHas } from '../utils/iosPackage';
import { isCallReturnUrl, setOngoingCall } from '../utils/callLiveActivity';
import { watchChatWallpaper } from '../utils/chatWallpaper';
import { isAndroidDevice, isIOSStandaloneWebApp, resolveStatusBarMode } from '../utils/iosStandalone';
import { canHideShellBackdropWhenSettled, useReducedBlur } from '../utils/blurPolicy';
import AppErrorBoundary from './os/AppErrorBoundary';
import AppLockScreen from './os/AppLockScreen';
import IncomingCallHost from './call/IncomingCallHost';
import AppDisabledScreen from './os/AppDisabledScreen';
import { useDisabledApps } from '../utils/disabledApps';
import { findAppLock, useAppLocks } from '../utils/appLock';
import { FifthSlot, FifthRibbon, TRIP_HEIGHT, useFifthTrip } from './events/christmas/fifth/FifthPresence';
import GlobalMiniPlayer from './os/GlobalMiniPlayer';
import NavigationBall from './os/NavigationBall';
import ElementPickerSlot from './os/ElementPickerSlot';
import SystemStyleSlot from './os/SystemStyleSlot';
import { ScheduleAppearanceHost } from './schedule/ScheduleAppearanceButton';
import PersonaSimIndicator from './os/PersonaSimIndicator';
import DreamSimIndicator from './os/DreamSimIndicator';
import CloudGenIndicator from './os/CloudGenIndicator';
import CloudGenSheet from './os/CloudGenSheet';
import ErrorDialog from './os/ErrorDialog';
import BootSequence from './os/BootSequence';
import { setAppPayloadWarmer, shouldUseIdleAppPreload } from './os/appPreload';
import { isDateLostOnReload } from '../utils/dateCloudScene';
import { isBrowserBackGuardState, listenForAppBrowserBack } from '../utils/browserBackGuard';

const DISCLAIMER_KEY = 'sullyos_disclaimer_accepted';

type ImportRecoveryMarker = ImportProgressMarker;

const getPendingImportMarker = (): ImportRecoveryMarker | null => {
  try {
    const raw = localStorage.getItem(IMPORT_IN_PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as ImportRecoveryMarker) : null;
  } catch {
    return null;
  }
};

const getImportPhaseLabel = importPhaseLabel;



const DisclaimerPopup: React.FC<{ onAccept: () => void }> = ({ onAccept }) => (
  <div className="fixed inset-0 z-[9999] flex items-center justify-center p-5 animate-fade-in">
    <div className="absolute inset-0 bg-black/40" />
    <div className="relative w-full max-w-sm bg-white text-slate-800 rounded-[2.5rem] shadow-2xl overflow-hidden animate-slide-up short:flex short:flex-col short:max-h-full">
      {/* Header */}
      <div className="shrink-0 pt-7 pb-3 short:pt-4 short:pb-2 px-6 text-center">
        <h2 className="text-lg font-extrabold text-slate-800">使用与授权说明</h2>
        <p className="text-[11px] text-slate-400 mt-1">SullyOS · 糯米机</p>
      </div>

      {/* Content */}
      <div className="px-6 pb-4 max-h-[55vh] short:max-h-none short:min-h-0 overflow-y-auto no-scrollbar space-y-3">
        <p className="text-[13px] text-slate-600 leading-relaxed">
          本项目「SullyOS·糯米机」是一个<strong className="text-slate-800">源码可见、免费使用</strong>的项目。欢迎二改，源码许可不包含官方服务的访问权限。
        </p>
        <p className="text-[13px] text-slate-600 leading-relaxed">二改权限通过官方 DC 社区授予，社区不定期开放。社区成员的二改可以自用，也可以分享给别人用：请署名原作（SullyOS）、不作商业用途、换成自己部署的后端，不冒充官方。未经另行许可，不得分发官方原版或以原版打包的整合包。</p>
        <p className="text-[13px] text-slate-600 leading-relaxed">官方服务受后端容量限制，请勿向社区外转发访问入口、邀请信息或下载资源，也请勿自行组织对外推广。二改不包含共享官方后端资源。</p>
        <p className="text-[13px] text-slate-600 leading-relaxed">完整规则以随版本提供的源码许可、二改指南与社区授权说明为准；旧版本既有许可及第三方许可分别适用。</p>
        <ul className="text-[12px] text-slate-500 leading-relaxed space-y-1.5 list-none">
          <li className="flex gap-2"><span className="shrink-0">•</span><span>在法律允许的范围内，本软件按现状提供，不附带保证；法律规定不得排除或限制的责任除外。</span></li>
          <li className="flex gap-2"><span className="shrink-0">•</span><span>用户应自行承担使用本软件的一切风险，包括但不限于数据丢失、设备损坏等。</span></li>
          <li className="flex gap-2"><span className="shrink-0">•</span><span>本软件生成的任何 AI 内容均不代表作者立场，用户需自行判断内容的准确性与合规性。</span></li>
          <li className="flex gap-2"><span className="shrink-0">•</span><span>禁止将本软件用于任何违反当地法律法规的用途。</span></li>
        </ul>

        {/* Highlighted warning */}
        <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-4 mt-3">
          <p className="text-[13px] font-bold text-red-600 text-center leading-relaxed">
            本程序完全免费！<br />
            如果你是通过<span className="underline decoration-2 decoration-red-400">付费购买</span>获得此程序的，说明你已被倒卖欺骗。<br />
            请向售卖者维权追责！
          </p>
        </div>
      </div>

      {/* Footer */}
      <div className="shrink-0 px-6 pb-7 pt-2 short:pb-4">
        <button
          onClick={onAccept}
          className="w-full py-3 bg-primary-fill text-on-primary font-bold rounded-2xl active:scale-95 transition-transform text-sm"
        >
          我已知悉，继续使用
        </button>
      </div>
    </div>
  </div>
);

const ImportRecoveryPopup: React.FC<{
  marker: ImportRecoveryMarker | null;
  onLater: () => void;
  onReimport: () => void;
}> = ({ marker, onLater, onReimport }) => {
  if (!marker) return null;

  const phaseLabel = getImportPhaseLabel(marker.phase);
  const startedAt = marker.startedAt
    ? new Date(marker.startedAt).toLocaleString('zh-CN')
    : '';
  const updatedAt = marker.updatedAt
    ? new Date(marker.updatedAt).toLocaleString('zh-CN')
    : '';
  const sourceSize = formatBytes(marker.sourceSize);
  const currentFileSize = formatBytes(marker.currentFileSize);
  const hasAssetProgress = typeof marker.assetTotal === 'number' && marker.assetTotal > 0;
  const hasItemProgress = typeof marker.itemTotal === 'number' && marker.itemTotal > 0;
  const hasError = !!marker.error;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-5 animate-fade-in">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-md" />
      <div className="relative w-full max-w-sm bg-white/95 backdrop-blur-xl rounded-[2.5rem] shadow-2xl border border-white/30 overflow-hidden animate-slide-up short:flex short:flex-col short:max-h-full">
        <div className="shrink-0 pt-7 pb-3 short:pt-4 short:pb-2 px-6 text-center">
          <h2 className="text-lg font-extrabold text-slate-800">{hasError ? '上次导入失败' : '上次导入已中断'}</h2>
          <p className="text-xs text-slate-500 mt-1">{hasError ? '错误信息已记录在本机' : '数据尚未完整恢复'}</p>
        </div>

        <div className="px-6 pb-4 space-y-3 max-h-[58vh] short:max-h-none short:min-h-0 overflow-y-auto no-scrollbar">
          <p className="text-[13px] text-slate-600 leading-relaxed">
            {hasError
              ? '系统检测到上一次导入过程中发生了错误。请重新导入同一备份文件，以免数据恢复不完整。'
              : `系统检测到上一次导入未完成，可能是${IS_PACKAGED_APP ? ' App ' : '浏览器'}或系统在导入过程中强制重启。请重新导入同一备份文件，以免数据恢复不完整。`}
          </p>
          {hasError && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-3 text-[12px] text-red-700 leading-relaxed whitespace-pre-wrap break-words select-text">
              {marker.error}
            </div>
          )}
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-[12px] text-amber-700 leading-relaxed">
            <div>中断阶段：{phaseLabel}{marker.stage ? ` · ${marker.stage}` : ''}</div>
            {marker.current && <div>当前部分：{marker.current}</div>}
            {hasItemProgress && <div>条目进度：{marker.itemDone || 0}/{marker.itemTotal}</div>}
            {hasAssetProgress && <div>素材进度：{marker.assetDone || 0}/{marker.assetTotal}</div>}
            {marker.currentFile && (
              <div className="break-all">当前文件：{marker.currentFile}{currentFileSize ? ` · ${currentFileSize}` : ''}</div>
            )}
            {startedAt && <div>开始时间：{startedAt}</div>}
            {updatedAt && <div>最后进度：{updatedAt}</div>}
            {marker.source && <div className="break-all">备份文件：{marker.source}{sourceSize ? ` · ${sourceSize}` : ''}</div>}
          </div>
        </div>

        <div className="shrink-0 px-6 pb-7 pt-2 short:pb-4 grid grid-cols-2 gap-3">
          <button
            onClick={onLater}
            className="py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95 transition-transform text-sm"
          >
            稍后再说
          </button>
          <button
            onClick={onReimport}
            className="py-3 bg-gradient-to-r from-emerald-500 to-teal-500 text-white font-bold rounded-2xl shadow-lg shadow-emerald-200 active:scale-95 transition-transform text-sm"
          >
            重新导入
          </button>
        </div>
      </div>
    </div>
  );
};

// App 懒加载占位：关键是「延迟出现」。chunk 命中缓存/快速加载只需几十毫秒，这种时长用户
// 本就无感——但 Suspense fallback 会立刻渲染，占位一闪反而把无感瞬切变成能被看见的打断
// （loading spinner 闪烁反模式）。所以前 ~220ms 一律渲染空（无感），只有真的慢才浮现。
// 刻意「零动画开销」：之前那套呼吸/涟漪/上升微尘的持续动画在 iOS 上会引起卡顿，且预热命中后
// 这屏几乎不出现 —— 收益小、代价大。现在只一次性淡入一个静态柔光点（无 infinite 动画），
// 透明底让外壳虚化壁纸透出来。前台累计等待 >15s 才显示刷新/返回兜底；
// 这只是慢加载提示，不代表 import 已经失败或死锁。
const AppLoadingFallback: React.FC<{ onReturn?: () => void; animationEnabled?: boolean }> = ({ onReturn, animationEnabled = true }) => {
  const [show, setShow] = useState(false);
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    const t = animationEnabled ? setTimeout(() => setShow(true), 220) : null;
    return () => { if (t) clearTimeout(t); };
  }, [animationEnabled]);
  useEffect(() => setVisibleTimeout(() => {
    setStalled(true);
    // 保留历史事件名，但只计前台等待；切后台/锁屏时间不再算作加载卡死。
    trackEvent('App 加载卡死超时');
  }, 15_000), []);
  if (stalled) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900/95 text-white p-6 text-center space-y-4" data-statusbar-tone="light" style={{ animation: 'appLoadIn 320ms ease-out both' }}>
        <style>{`@keyframes appLoadIn{from{opacity:0}to{opacity:1}}`}</style>
        <h2 className="text-base font-bold">加载较慢…</h2>
        <p className="text-xs text-slate-300 max-w-xs leading-relaxed">
          首次打开需下载并解析功能代码；网络波动或设备性能较低时加载可能变慢。页面仍在继续加载，若长时间未恢复，请刷新。
        </p>
        <div className="flex flex-col gap-3 w-full max-w-xs">
          <button
            type="button"
            onClick={() => { trackEvent('卡死页点刷新恢复'); window.location.reload(); }}
            className="w-full px-6 py-3 bg-red-600 rounded-full font-bold text-sm shadow-lg active:scale-95 transition-transform"
          >
            刷新恢复
          </button>
          {import.meta.env.MODE !== 'capacitor' && (
            <a href={`${import.meta.env.BASE_URL}recover.html`} className="w-full px-4 py-2 bg-slate-700 rounded-full text-xs font-bold">
              检查更新并修复
            </a>
          )}
          {onReturn && (
            <button
              type="button"
              onClick={() => { onReturn(); trackEvent('从卡死页返回桌面'); }}
              className="w-full px-4 py-2 bg-slate-700 rounded-full text-xs font-bold active:scale-95 transition-transform"
            >
              返回桌面
            </button>
          )}
        </div>
      </div>
    );
  }
  if (!show) return null;
  // 静态柔光点：仅一次性淡入，之后无任何持续动画（零运行时开销），透明底透出壁纸。
  return (
    <div className="w-full h-full flex items-center justify-center bg-transparent" style={{ animation: 'appLoadIn 280ms ease-out both' }}>
      <style>{`@keyframes appLoadIn{from{opacity:0}to{opacity:1}}`}</style>
      <div className="relative" style={{ width: 72, height: 72 }}>
        {/* 静态柔光 */}
        <div className="absolute inset-0" style={{ borderRadius: '9999px', filter: 'blur(8px)', background: 'radial-gradient(circle, hsla(var(--primary-hue),75%,72%,0.42) 0%, hsla(var(--primary-hue),70%,60%,0.10) 50%, transparent 70%)' }} />
        {/* 静态内核 */}
        <div className="absolute" style={{ left: '50%', top: '50%', width: 10, height: 10, transform: 'translate(-50%,-50%)', borderRadius: '9999px', background: 'radial-gradient(circle, #fff, hsla(var(--primary-hue),80%,75%,0.6) 60%, transparent)', boxShadow: '0 0 10px hsla(var(--primary-hue),80%,75%,0.6)' }} />
      </div>
    </div>
  );
};

const AppEnterStage: React.FC<{
  appId: AppID;
  onSettled: (appId: AppID) => void;
  children: React.ReactNode;
}> = ({ appId, onSettled, children }) => {
  // The launcher already has a complete frame. The pet stage paints its own
  // opaque background. Neither needs another full-screen opacity pass.
  const instant = appId === AppID.Launcher || appId === AppID.DesktopPet;
  const [entered, setEntered] = useState(instant);
  useLayoutEffect(() => {
    if (instant) onSettled(appId);
  }, [instant, appId, onSettled]);
  const settle = React.useCallback(() => {
    setEntered(true);
    onSettled(appId);
  }, [appId, onSettled]);
  useEffect(() => {
    if (entered) return;
    const timer = window.setTimeout(settle, 260);
    return () => window.clearTimeout(timer);
  }, [entered, settle]);

  return (
    <div
      data-app-entered={entered ? appId : undefined}
      data-sully-side-inset={shellInsetsAppSides(appId) ? '' : undefined}
      className="w-full h-full"
      style={instant ? undefined : { animation: 'appEnterFade 200ms ease-out both' }}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && e.animationName === 'appEnterFade') settle();
      }}
    >
      <style>{`@keyframes appEnterFade{from{opacity:0}to{opacity:1}}`}</style>
      {children}
    </div>
  );
};

// 通话中／见面中横条的高度（h-7），也是每条横条在 --chrome-top 里占的预留
const TOP_BANNER_REM = 1.75;

const TOAST_MARK_TONE = { success: 'bg-green-600 text-white', error: 'bg-red-600 text-white', info: 'bg-primary-fill text-on-primary' } as const;
const TOAST_MARK_PATH = { success: 'm4.5 12.75 6 6 9-13.5', error: 'M6 18 18 6M6 6l12 12', info: 'M12 11v6M12 7.5v.01' } as const;

// 提示条开头的圆形标记：成功打勾、失败打叉、普通提示是一个 i
const ToastMark: React.FC<{ type: keyof typeof TOAST_MARK_TONE }> = ({ type }) => (
  <span aria-hidden="true" className={`w-6 h-6 shrink-0 rounded-full flex items-center justify-center ${TOAST_MARK_TONE[type]} sully-toast-icon`}>
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={3.5} stroke="currentColor" className="w-[13px] h-[13px]">
      <path strokeLinecap="round" strokeLinejoin="round" d={TOAST_MARK_PATH[type]} />
    </svg>
  </span>
);

// 提示条单独订阅：一条提示出现、消失各变一次，只重画这一小块，不连带整个外壳和里面打开的 App。
const ToastStack: React.FC = () => {
  const toasts = useOSStatus(s => s.toasts);
  return (
    <div data-sully-top-notice={toasts.length > 0 || undefined} className="absolute top-12 left-0 w-full flex flex-col items-center gap-2 pointer-events-none z-[60]">
        {toasts.map(toast => (
           <div key={toast.id} data-toast={toast.type} className="animate-fade-in inline-flex items-center gap-2.5 w-max max-w-[min(85vw,320px)] pl-2 pr-4 py-2 rounded-[22px] bg-white/95 shadow-xl ring-1 ring-black/5 sully-toast">
               <ToastMark type={toast.type} />
               <span className="min-w-0 text-left text-[13px] leading-5 font-bold text-slate-800 whitespace-normal break-words [overflow-wrap:anywhere] sully-toast-text">{toast.message}</span>
           </div>
        ))}
     </div>
  );
};

const PhoneShell: React.FC = () => {
  const { theme, customIcons, isLocked, unlock, activeApp, closeApp, openApp, virtualTime, isDataLoaded, unreadMessages, characters, groups, handleBack, suspendedCall, resumeCall, suspendedDate, resumeDate, activeCharacterId, dismissError, activeCustomAppId, openAppManagerToInstallLink } = useOS();
  const errorDialog = useOSStatus(s => s.errorDialog);
  const sysIdle = useOSStatus(s => s.sysOperation.status === 'idle');
  const useIOSStandaloneLayout = isIOSStandaloneWebApp();
  const reducedBlur = useReducedBlur();
  const deploymentNotice = useDeploymentNotice();
  const [settledApp, setSettledApp] = useState<AppID>(activeApp);
  const appLocks = useAppLocks();
  const disabledApps = useDisabledApps();
  const inFifthApp = activeApp === AppID.SpecialMoments;
  const fifth = useFifthTrip(inFifthApp, isLocked || disabledApps.has(AppID.SpecialMoments) || Boolean(findAppLock(appLocks, 'app', AppID.SpecialMoments, Date.now())));
  // 通话 App 卸载时不会挂起正在打的电话。进来时没锁的那一次就不再中途换成遮罩页，否则通话直接丢；下次进来再拦。
  const callOpenedUnlockedRef = useRef(false);
  /** 同行暂离后还在后台继续，这时不响来电。 */
  const [companionActive, setCompanionActive] = useState(false);

  const launcherImages = useLauncherImages(customIcons, theme.launcherWidgetInstances, isLocked);

  // 三档顶部状态栏：安全显示 / 紧凑显示 / 隐藏。旧存档仍由 hideStatusBar 兼容解析。
  // compact 把时间放进 safe-area，本体顶栏只让出 max(safe-area, 1.5rem)，避免顶部再多一整行。
  const statusBarMode = resolveStatusBarMode(theme.statusBarMode, theme.hideStatusBar);
  useEffect(() => {
    document.documentElement.classList.toggle('sully-statusbar-hidden', statusBarMode === 'hidden');
    document.documentElement.classList.toggle('sully-statusbar-compact', statusBarMode === 'compact');
  }, [statusBarMode]);

  // 通话中／见面中横条的高度并进 --chrome-top：按 --chrome-top 让位的顶栏整体下移，横条画在多出来的那段里，
  // 盖不到 App 的返回键和右上按钮。外壳兜底的 App 见下方 paddingTop。layout effect 免得横条先压在顶栏上闪一帧。
  // iOS 包：挂起的通话继续显示在灵动岛和锁屏上；没有通话时，启动后这一次顺带清掉上次残留的。见 docs/ios-live-activity.md。
  useEffect(() => {
    setOngoingCall('suspended', suspendedCall && { charId: suspendedCall.charId, charName: suspendedCall.charName, startedAt: suspendedCall.startedAt });
  }, [suspendedCall]);
  const showCallBanner = !!suspendedCall && activeApp !== AppID.Call;
  const showDateBanner = !!suspendedDate && activeApp !== AppID.Date;
  const topBannerCount = Number(showCallBanner) + Number(showDateBanner);
  useLayoutEffect(() => {
    const rootStyle = document.documentElement.style;
    if (topBannerCount || fifth.visible) rootStyle.setProperty('--sully-top-banners',
        `calc(${topBannerCount * TOP_BANNER_REM}rem + ${fifth.visible ? TRIP_HEIGHT : 0}px)`);
    else rootStyle.removeProperty('--sully-top-banners');
    return () => { rootStyle.removeProperty('--sully-top-banners'); };
  }, [topBannerCount, fifth.visible]);

  // 冷启动「世界入场」是否已结束。结束前由 BootSequence 接管整屏（同时取代旧的黑屏 spinner）。
  const [spaceArrival] = useState(isUserSpaceArrival);
  const [bootDone, setBootDone] = useState(spaceArrival);
  // 两套开机动画都以 onDone 为退场计时器的依赖，加载期间的状态更新不能重置计时。
  const finishBoot = React.useCallback(() => setBootDone(true), []);
  useEffect(() => {
    if (!spaceArrival) return;
    if (deploymentNotice.blocked) {
      if (deploymentNotice.source !== 'checking') cancelUserSpaceTransition();
      return;
    }
    if (!isDataLoaded) return;
    if (isLocked) unlock();
    else finishUserSpaceTransition();
  }, [spaceArrival, isDataLoaded, isLocked, deploymentNotice.blocked, deploymentNotice.source, unlock]);
  const bootAnimationEnabled = theme.bootAnimationEnabled !== false;
  useEffect(() => {
    // 本次启动一旦选择跳过，就记为已经完成；用户稍后重新打开开关时不在桌面中途补播。
    if (!bootAnimationEnabled) setBootDone(true);
  }, [bootAnimationEnabled]);

  // Disclaimer popup for first-time users
  const [showDisclaimer, setShowDisclaimer] = useState(() => {
    try {
      return !localStorage.getItem(DISCLAIMER_KEY);
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!isDataLoaded) return;
    try {
      if (localStorage.getItem(DISCLAIMER_KEY)) {
        setShowDisclaimer(false);
      }
    } catch { /* ignore */ }
  }, [isDataLoaded]);

  // 使用统计的首次告知：排在免责弹窗之后，点掉之前其余启动弹窗都等着。
  const [showAnalyticsNotice, setShowAnalyticsNotice] = useState(shouldShowAnalyticsNotice);
  // 原生安装包要等来源识别完才知道弹不弹，识别完再问一次；网页版问到的和上面那次一样。
  useEffect(() => {
    void whenAnalyticsNoticeResolved().then(() => setShowAnalyticsNotice(shouldShowAnalyticsNotice()));
  }, []);

  // 「恢复完成」提示先弹，关掉后才轮到新手引导之后的更新公告等
  const [restoreNotice, setRestoreNotice] = useState(readRestoreDamagedAssets);
  const startupNoticesBlocked = deploymentNotice.blocked || showDisclaimer || showAnalyticsNotice;

  /**
   * 这次开机已经问过一轮了。
   *
   * 更新提醒可能不止一条（见 UpdateNotificationController 的队列），用户点「立刻体验」
   * 跳去别的 App 时，剩下那几条是故意不标已读、留到下次启动的。少了这道闸，弹窗一关
   * 后面版本公告的 effect 就会立刻再问一次「还有没有没看的」，然后把下一条糊在刚打开的页面上。
   */
  const updateNoticeAsked = useRef(false);

  const handleAcceptDisclaimer = () => {
    try {
      localStorage.setItem(DISCLAIMER_KEY, Date.now().toString());
    } catch { /* ignore */ }
    // 这台设备第一次用：版本公告写的是「这次更新了什么」，新用户直接记为已读；
    // 月度信留着，等新手引导完成或跳过后照弹窗链接着弹。
    markUpdateNotificationsSeen();
    setShowDisclaimer(false);
  };

  const [importRecoveryMarker, setImportRecoveryMarker] = useState<ImportRecoveryMarker | null>(() => {
    try {
      if (!localStorage.getItem(DISCLAIMER_KEY)) return null;
      return getPendingImportMarker();
    } catch {
      return null;
    }
  });
  const [importRecoveryDismissed, setImportRecoveryDismissed] = useState(false);
  const showImportRecoveryPrompt = !!importRecoveryMarker;

  useEffect(() => {
    if (startupNoticesBlocked || importRecoveryDismissed || importRecoveryMarker) return;
    const marker = getPendingImportMarker();
    if (marker) setImportRecoveryMarker(marker);
  }, [startupNoticesBlocked, importRecoveryDismissed, importRecoveryMarker]);

  // 使用统计：导入中断提醒弹出来时报一次。只带「失败/中断」和阶段这两个固定枚举，
  // marker 里的报错正文、备份文件名、当前文件名、各种进度数字一概不带。
  useEffect(() => {
    if (startupNoticesBlocked || !showImportRecoveryPrompt) return;
    const phase = importRecoveryMarker?.phase;
    // phase 是 marker 里的字符串，只认这五个已知值，其余一律归 other，避免把未知原文发出去。
    const stage = phase === 'parsing' || phase === 'assets' || phase === 'database' || phase === 'settings' || phase === 'error'
      ? phase
      : 'other';
    const hasError = !!importRecoveryMarker?.error;
    trackEvent('弹出上次导入未完成提醒', { kind: hasError ? '失败' : '中断', stage });
    trackEvent('弹出导入中断恢复提醒', {
      中断类型: hasError ? '导入失败' : '导入被中断',
      中断阶段: getImportPhaseLabel(phase),
    });
  }, [startupNoticesBlocked, showImportRecoveryPrompt, importRecoveryMarker]);

  const handleReimportFromRecovery = () => {
    setImportRecoveryDismissed(true);
    setImportRecoveryMarker(null);
    openApp(AppID.Settings);
    trackEvent('点去重新导入', { kind: importRecoveryMarker?.error ? '失败' : '中断' });
  };

  // 启动弹窗链按下面的顺序一次只出一个：首启确认 → 来源提醒 → 使用与授权说明 → 统计告知 → 导入恢复
  // → 新手引导 → 隐私政策修订提示 → 版本公告 → 年度报告开场页 → 该备份啦（iOS 包先弹一次自动备份设置）→ canary 更新日志 → 反馈/美化库邀请。
  // 每一级只看「前面还有没有没处理完的」，新加弹窗插进对应位置即可，不要再往每个条件里堆一串 show*。
  const firstUseGuideActive = useFirstUseGuideStep() !== null;
  const beforeLegalRevisionBlocked = startupNoticesBlocked || showImportRecoveryPrompt || !!restoreNotice || firstUseGuideActive;
  const [showLegalRevision, setShowLegalRevision] = useState(isLegalRevisionUnread);
  const legalRevisionOpen = !beforeLegalRevisionBlocked && showLegalRevision && isDataLoaded && !isLocked;
  const beforeUpdateBlocked = beforeLegalRevisionBlocked || showLegalRevision;

  // 本次版本首映：数据就绪且解锁后出现一次，避免按钮打开的 App 被锁屏挡在背后。
  const [showUpdateNotification, setShowUpdateNotification] = useState(false);
  const [editingFromNotice, setEditingFromNotice] = useState(false);
  const closeUpdateNotification = React.useCallback((next?: NoticeNext) => {
    if (next === 'desktop-edit') setEditingFromNotice(true);
    setShowUpdateNotification(false);
  }, []);
  // Recheck on startup transitions, not on every shell render. A day change
  // must not hide a mounted launcher without also scheduling the notice.
  const pendingUpdate = useMemo(() => !beforeUpdateBlocked && !showUpdateNotification &&
    isDataLoaded && !isLocked && shouldShowUpdateNotification(),
  [beforeUpdateBlocked, showUpdateNotification, isDataLoaded, isLocked]);

  useEffect(() => {
    if (!updateNoticeAsked.current && pendingUpdate) {
      updateNoticeAsked.current = true;
      setShowUpdateNotification(true);
    }
  }, [pendingUpdate]);
  // 年度报告开场页：开放期内每个用户空间只出一次（docs/year-review.md「入口和开放时间」）。
  // 只等这次启动该弹的那条公告：公告一次启动只弹一条，等整个队列看完，积压几条的人要开好几次才轮得到开场页。
  const beforeYearReviewBlocked = beforeUpdateBlocked || showUpdateNotification || (!updateNoticeAsked.current && pendingUpdate);
  const [showYearReviewIntro, setShowYearReviewIntro] = useState(false);
  // iOS 包从安装链接打开时先记在这里，监听与处理见下面的 installLinkReady
  const [nativeInstallLink, setNativeInstallLink] = useState<string | null>(null);
  // 停用了特别时光的人打不开报告，不出；重新启用后照常出
  const yearReviewAvailable = !disabledApps.has(AppID.SpecialMoments);
  // 和 pendingUpdate 一样只在启动状态变化时算，跨过开放日零点时才不会光挡住后面的提醒、自己却不弹
  const pendingYearReviewIntro = useMemo(() => yearReviewAvailable && !showYearReviewIntro && shouldShowYearReviewIntro(),
    [yearReviewAvailable, showYearReviewIntro, beforeYearReviewBlocked, isDataLoaded, isLocked, activeApp]);
  useEffect(() => {
    // 从公告去整理桌面的，这次启动不出，留到下次
    if (beforeYearReviewBlocked || !pendingYearReviewIntro || editingFromNotice) return;
    // 从公告、通知或安装链接直接进了某个 App 时先不盖住它，回到桌面再出
    if (!isDataLoaded || isLocked || activeApp !== AppID.Launcher || nativeInstallLink || hasCustomAppInstallParam()) return;
    setShowYearReviewIntro(true);
  }, [beforeYearReviewBlocked, pendingYearReviewIntro, editingFromNotice, isDataLoaded, isLocked, activeApp, nativeInstallLink]);
  const closeYearReviewIntro = (go: boolean) => {
    markYearReviewIntroSeen();
    setShowYearReviewIntro(false);
    trackEvent('年度报告开场页', { 操作: go ? '去看看' : '以后再说' });
    if (!go) return;
    trackEvent('打开年度报告', { 入口: '开场页' });
    appShortcutLaunch.request({ appId: AppID.SpecialMoments, entryId: 'yearReview' });
    openApp(AppID.SpecialMoments);
  };
  // 还有没看的公告就整轮让位：既防同一轮 effects 里抢先弹出，也防用户点「立刻体验」跳进 App 后被后面的提醒盖住。
  // 开场页还没出、但这一轮该出时同样让位
  const beforeBackupBlocked = beforeUpdateBlocked || showUpdateNotification || pendingUpdate || showYearReviewIntro || pendingYearReviewIntro;
  // 解锁首帧就让公告先显示，避免在遮罩后同时挂载桌面组件、解码图标和读取自定义 App。
  // 用户关闭或跳转后，即使队列还有下一条，也要允许回到桌面。
  // 修订提示后面多半紧跟着公告，同样先不挂桌面，免得挂上又卸掉。
  const deferLauncher = legalRevisionOpen || !beforeUpdateBlocked && (showUpdateNotification || (!updateNoticeAsked.current && pendingUpdate));

  // 折中预热策略：首屏/开机完全让路；桌面稳定约 600ms 后，能力足够的设备就逐个预热。
  // 每次严格等待当前 chunk 下载 + 解析完成，再空一拍取下一个。用户一按屏幕或进入 App，
  // 立刻取消所有尚未开始的任务；已经在飞的一个 import 无法中止，但最多只会与目标 App 并行一个。
  useEffect(() => {
    if (beforeUpdateBlocked || showUpdateNotification || isLocked || !bootDone || !isDataLoaded || activeApp !== AppID.Launcher) return;
    if (!updateNoticeAsked.current && shouldShowUpdateNotification()) return;
    if (!shouldUseIdleAppPreload() || idlePreloadCursor >= APP_IDLE_PRELOAD_ORDER.length) return;

    let stoppedByInteraction = false;
    let startTimer: number | null = null;
    let gapTimer: number | null = null;
    let idleHandle: number | null = null;
    const requestIdle = (callback: () => void): number => {
      if (typeof (window as any).requestIdleCallback === 'function') {
        return (window as any).requestIdleCallback(callback, { timeout: 2_000 });
      }
      return window.setTimeout(callback, 250);
    };
    const cancelScheduled = () => {
      if (startTimer !== null) window.clearTimeout(startTimer);
      if (gapTimer !== null) window.clearTimeout(gapTimer);
      if (idleHandle !== null) {
        if (typeof (window as any).cancelIdleCallback === 'function') {
          (window as any).cancelIdleCallback(idleHandle);
        } else {
          window.clearTimeout(idleHandle);
        }
      }
      startTimer = null;
      gapTimer = null;
      idleHandle = null;
    };
    const scheduleStep = (delay: number) => {
      if (stoppedByInteraction || document.visibilityState !== 'visible') return;
      gapTimer = window.setTimeout(() => {
        gapTimer = null;
        idleHandle = requestIdle(() => {
          idleHandle = null;
          void runStep();
        });
      }, delay);
    };
    const runStep = async () => {
      if (stoppedByInteraction || document.visibilityState !== 'visible') return;
      const next = APP_IDLE_PRELOAD_ORDER[idlePreloadCursor++];
      if (!next) return;
      try {
        await next.preload();
      } catch {
        // 空闲预热失败不打扰用户；真正点开时由 retryable preload 再试。
      }
      if (!stoppedByInteraction && idlePreloadCursor < APP_IDLE_PRELOAD_ORDER.length) {
        scheduleStep(IDLE_PRELOAD_GAP_MS);
      }
    };
    const stopForInteraction = () => {
      stoppedByInteraction = true;
      cancelScheduled();
    };
    const handleVisibilityChange = () => {
      cancelScheduled();
      if (document.visibilityState === 'visible' && !stoppedByInteraction) {
        startTimer = window.setTimeout(() => scheduleStep(0), IDLE_PRELOAD_START_MS);
      }
    };

    window.addEventListener('pointerdown', stopForInteraction, { capture: true, once: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);
    startTimer = window.setTimeout(() => scheduleStep(0), IDLE_PRELOAD_START_MS);

    return () => {
      stoppedByInteraction = true;
      cancelScheduled();
      window.removeEventListener('pointerdown', stopForInteraction, { capture: true });
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [activeApp, bootDone, isDataLoaded, isLocked, beforeUpdateBlocked, showUpdateNotification]);

  // 自动备份：回到前台时到点就不出声地备份一份（iOS 包，docs/auto-backup.md）
  useAutoBackup();

  // 「该备份啦」提醒 — local-first 数据只在本机，隔 N 天（默认 7，可在设置里改）没导出就弹一次。
  // iOS 包在这个位置先弹一次自动备份设置；之后自动备份每成功一次都算备份过，提醒只在它关着或一直失败时出现。
  const [showBackupReminder, setShowBackupReminder] = useState(false);
  const [showAutoBackupSetup, setShowAutoBackupSetup] = useState(false);
  // 旧系统上以前导出的备份可能不完整，提示一次。启动时就定下来：等到要弹时再看，自动备份可能刚用新版本备份过一次。
  const [truncatedBackupNotice, setTruncatedBackupNotice] = useState(shouldShowTruncatedBackupNotice);
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return;
    const restored = CapApp.addListener('appRestoredResult', handleRestoredBackupShare)
      .catch(error => { console.warn('[backup] 无法接收系统分享回执', error); });
    return () => { void restored.then(listener => { if (listener) void listener.remove(); }); };
  }, []);
  useEffect(() => {
    if (beforeBackupBlocked) return;
    if (!isDataLoaded || isLocked || truncatedBackupNotice) return;
    if (isAutoBackupSupported() && shouldShowAutoBackupSetup(readAutoBackupState())) {
      setShowAutoBackupSetup(true);
      trackEvent('弹出自动备份设置');
      return;
    }
    if (shouldShowBackupReminder()) {
      setShowBackupReminder(true);
      // 只报「从未备份 / 已过期」这一个二选一，不报具体天数、也不报用户设的提醒间隔。
      trackEvent('弹出该备份啦提醒', { state: daysSinceLastBackup() == null ? '从未备份' : '已过期' });
    } else setShowBackupReminder(false);
    return subscribeToBackupDone(() => {
      if (!shouldShowBackupReminder()) setShowBackupReminder(false);
    });
  }, [beforeBackupBlocked, isDataLoaded, isLocked, truncatedBackupNotice]);
  const closeTruncatedBackupNotice = (goBackup: boolean) => {
    markTruncatedBackupNoticeSeen();
    setTruncatedBackupNotice(false);
    if (goBackup) openApp(AppID.Settings);
  };
  const beforeChangelogBlocked = beforeBackupBlocked || truncatedBackupNotice || showBackupReminder || showAutoBackupSetup;

  // 网页带着 ?install-app=<指纹> 打开：解锁、版本公告这些都过了，再进应用管理走链接安装（docs/custom-apps.md「安装的几条路」）。
  // 排在版本公告之后，免得公告盖在安装弹窗上；参数在这一刻读走并从地址栏去掉，刷新不重复触发。
  // 只等本次要弹的那条（deferLauncher）：每次启动只弹一条，等整个队列看完（beforeBackupBlocked）的话，剩下的未读会让链接一直得不到处理。
  const installLinkTaken = useRef(false);
  const installLinkReady = !beforeUpdateBlocked && !deferLauncher && isDataLoaded && !isLocked && (bootDone || !bootAnimationEnabled);
  useEffect(() => {
    if (installLinkTaken.current || !installLinkReady) return;
    installLinkTaken.current = true;
    const fingerprint = takeCustomAppInstallParam();
    if (fingerprint) openAppManagerToInstallLink(fingerprint);
  }, [installLinkReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // iOS 包从安装链接（通用链接）打开：链接先记下，等到和上面同样的时机再进应用管理。
  // 只听 appUrlOpen：插件会把冷启动那条留到有人监听时再发，用过就清掉。getLaunchUrl 记的是原生进程里最近一条链接，
  // 页面重载（恢复备份、切换用户空间）后再读会把旧链接又弹一遍，所以不用它。
  // 关联域名只认 ?install-app= 的链接（public/.well-known/apple-app-site-association），别的地址认不出指纹，不理。
  // 同一个监听也收「点了灵动岛上的通话中」：通话挂起着就回到通话，正在通话页时 App 本来就停在那儿。
  const returnToCallRef = useRef(() => {});
  returnToCallRef.current = () => {
    trackEvent('从实时活动返回通话');
    if (suspendedCall) resumeCall();
  };
  useEffect(() => {
    if (!IS_IOS_PACKAGE) return;
    const opened = CapApp.addListener('appUrlOpen', event => {
      const fingerprint = parseCustomAppInstallInput(event.url);
      if (fingerprint) setNativeInstallLink(fingerprint);
      else if (isCallReturnUrl(event.url)) returnToCallRef.current();
    })
      .catch(error => { console.warn('[customApps] 无法接收安装链接', error); });
    return () => { void opened.then(listener => { if (listener) void listener.remove(); }); };
  }, []);
  useEffect(() => {
    if (!nativeInstallLink || !installLinkReady) return;
    setNativeInstallLink(null);
    openAppManagerToInstallLink(nativeInstallLink);
  }, [nativeInstallLink, installLinkReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const confirmAutoBackupSetup = (settings: AutoBackupSettings) => {
    updateAutoBackupSettings({ ...settings, setupDialogSeen: true });
    setShowAutoBackupSetup(false);
    trackEvent('确认自动备份设置', {
      自动备份: settings.enabled ? '开' : '关',
      频率: autoBackupIntervalEventLabel(settings),
      保留份数: autoBackupKeepEventLabel(settings),
    });
  };

  // canary 更新日志：排在启动提醒的最后，正式版里永远是空的（docs/canary-channel.md「更新日志」）。
  const [showCanaryChangelog, setShowCanaryChangelog] = useState(false);
  const canaryChangelogAsked = useRef(false);
  // 正式版不加载日志数据。canary 读完之前（null）后面的邀请先让路，免得抢在日志前面弹出。
  const [canaryChangelogDays, setCanaryChangelogDays] = useState<CanaryChangelogDay[] | null>(RELEASE_CHANNEL === 'canary' ? null : []);
  useEffect(() => {
    if (RELEASE_CHANNEL !== 'canary') return;
    import('./CanaryChangelog').then(m => setCanaryChangelogDays(m.CANARY_CHANGELOG_ON_BOOT), () => setCanaryChangelogDays([]));
  }, []);
  useEffect(() => {
    if (canaryChangelogAsked.current || !canaryChangelogDays?.length) return;
    if (beforeChangelogBlocked) return;
    if (!isDataLoaded || isLocked) return;
    canaryChangelogAsked.current = true;
    setShowCanaryChangelog(true);
  }, [beforeChangelogBlocked, isDataLoaded, isLocked, canaryChangelogDays]);
  const invitationBlocked = beforeChangelogBlocked || showCanaryChangelog || canaryChangelogDays === null;

  const dismissBackupReminder = () => {
    markBackupReminderShown();
    setShowBackupReminder(false);
    trackEvent('点知道了稍后再说');
  };
  const goBackupFromReminder = () => {
    markBackupReminderShown();
    setShowBackupReminder(false);
    openApp(AppID.Settings);
    trackEvent('点立即备份');
  };

  // Web browsers normally interpret an edge-swipe/back shortcut as leaving SullyOS.
  // While an app is open, keep one same-page history entry and translate that pop
  // into the same layered back action used by the native Android button. Nested
  // views may push their own entries above this one; landing back on our guard must
  // therefore not consume a second in-app layer.
  useEffect(() => {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;

    const guardIsCurrent = isBrowserBackGuardState(window.history.state);
    if (activeApp === AppID.Launcher) {
      if (!guardIsCurrent) return;

      // A nested view can inherit our marker. Unwind every marked same-page entry
      // and stop as soon as the original browser entry is current again.
      let disposed = false;
      const releaseGuardEntries = () => {
        if (disposed || !isBrowserBackGuardState(window.history.state)) return;
        try { window.history.back(); } catch { /* leave browser history untouched */ }
      };
      window.addEventListener('popstate', releaseGuardEntries);
      releaseGuardEntries();
      return () => {
        disposed = true;
        window.removeEventListener('popstate', releaseGuardEntries);
      };
    }

    return listenForAppBrowserBack(window, () => {
      if (!deploymentNotice.blocked) handleBack();
    });
  }, [activeApp, handleBack, deploymentNotice.blocked]);

  // Capacitor Native Handling
  useEffect(() => {
    const initNative = async () => {
        if (!deploymentNotice.blocked && Capacitor.isNativePlatform()) {
            try {
                // 以下只在安卓包里做。iOS 包保留系统状态栏、由系统按底色切换字色，应用自带的那条默认隐藏
                // （setOverlaysWebView 在 iOS 上未实现，调了会抛错）；通知权限用到时再问（见 utils/chatParser.ts）。
                // 两处取舍见 docs/ios-package.md。
                if (!IS_IOS_PACKAGE) {
                    await CapStatusBar.setOverlaysWebView({ overlay: true });
                    await CapStatusBar.hide();
                    await CapStatusBar.setStyle({ style: StatusBarStyle.Dark });

                    const permStatus = await LocalNotifications.checkPermissions();
                    if (permStatus.display !== 'granted') {
                        await LocalNotifications.requestPermissions();
                    }
                }
            } catch (e) {
                console.error("Native init failed", e);
            }
        }
    };
    initNative();

  }, [deploymentNotice.blocked]);

  // Keep one native listener through in-app navigation and provider re-renders.
  const nativeBack = useRef({isLocked, blocked: deploymentNotice.blocked, handleBack});
  useLayoutEffect(() => {
    nativeBack.current = {isLocked, blocked: deploymentNotice.blocked, handleBack};
  }, [isLocked, deploymentNotice.blocked, handleBack]);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    const registration = CapApp.addListener('backButton', () => {
      const {isLocked, blocked, handleBack} = nativeBack.current;
      if (disposed || blocked) return;
      if (isLocked) void CapApp.exitApp();
      else handleBack();
    });
    void registration.catch(() => console.log('Back button listener setup failed'));
    return () => {
      disposed = true;
      void registration.then(listener => listener.remove()).catch(() => {});
    };
  }, []);

  // Force scroll to top when app changes to prevent "push up" glitches on iOS
  useEffect(() => {
      window.scrollTo(0, 0);
  }, [activeApp]);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const wallpaper = theme.wallpaper;
    const backgroundValue = !wallpaper
      ? '#0f1115'
      : (wallpaper.startsWith('http') || wallpaper.startsWith('data:') || wallpaper.startsWith('blob:') || wallpaper.startsWith('./') || wallpaper.startsWith('/'))
        ? `url(${wallpaper})`
        : wallpaper;

    [document.documentElement, document.body].forEach((element) => {
      element.style.background = backgroundValue;
      element.style.backgroundPosition = 'center';
      element.style.backgroundSize = 'cover';
      element.style.backgroundRepeat = 'no-repeat';
    });
  }, [theme.wallpaper]);

  // 冷启动：先放「世界入场」cinematic（数据没就绪时它持续呼吸等待，绝不出现 spinner）。
  // BootSequence 在「数据就绪 + 停留够时长」后推进退场，再交还控制权给下方的锁屏/桌面。
  const releaseWallpaper = useRef<(() => void) | undefined>(undefined);
  const wallpaperRef = React.useCallback((layer: HTMLDivElement | null) => {
    releaseWallpaper.current?.();
    releaseWallpaper.current = layer && isAndroidDevice() ? watchChatWallpaper(layer) : undefined;
  }, []);

  if (!bootDone && bootAnimationEnabled) {
    return <BootSequence dataReady={isDataLoaded} wallpaper={theme.wallpaper} style={theme.bootAnimationStyle} onDone={finishBoot} />;
  }

  // 兜底：理论上 bootDone 时数据已就绪；万一未就绪（极端慢）退化为最简静态深色屏，不闪 spinner。
  if (!isDataLoaded) {
    return <div className="w-full h-full" style={{ background: '#05060f' }} />;
  }

  // Before the lock screen and all startup prompts. The dialog's own mount starts
  // the countdown, so neither the boot animation nor native identity lookup counts.
  if (deploymentNotice.blocked) {
    return <div className="w-full h-full" style={{ background: '#05060f' }}>
      {deploymentNotice.source === 'checking'
        ? <p role="status" className="p-6 text-center text-sm text-slate-300">正在确认版本来源…</p>
        : deploymentNotice.source !== 'official' && <DeploymentNotice source={deploymentNotice.source} onAccept={deploymentNotice.accept} />}
    </div>;
  }

  const getBgStyle = (wp: string) => {
      const isUrl = wp.startsWith('http') || wp.startsWith('data:') || wp.startsWith('blob:') || wp.startsWith('./') || wp.startsWith('/');
      return isUrl ? `url(${wp})` : wp;
  };

  // Keep the same host, Suspense boundary and live player when the shell unlocks.
  const petLayer = !startupNoticesBlocked && (
    <OptionalOverlayBoundary key="desktop-pets"><DesktopPetOverlay /></OptionalOverlayBoundary>
  );
  if (isLocked) {
    const lockBgImageValue = getBgStyle(theme.lockWallpaper || theme.wallpaper);
    const contentColor = theme.contentColor || '#ffffff';
    const acnhSkin = theme.skin === 'animalcrossing';
    const storedCompanionFrame = theme.skin === 'companion' ? loadCompanionFrameStyle() : null;
    const companionLockFrame = storedCompanionFrame;
    const unreadCount = Object.values(unreadMessages).reduce((a,b) => a+b, 0);
    const unreadCharId = Object.keys(unreadMessages)[0];
    const unreadChar = unreadCharId ? characters.find(c => c.id === unreadCharId) : null;
    const lockCharacter = characters.find(c => c.id === activeCharacterId) || characters[0] || null;

        // 系统样式放在锁屏外面：确认条的点按会沿 React 树冒泡，放在里面等于点了解锁
        return (<>
      <SystemStyleSlot />
      <div 
        onClick={() => {
            // Only ask once when permission is still undecided; don't keep poking blocked/denied browsers.
            // iOS 包不在解锁时申请通知权限（docs/ios-package.md「通知权限在用到时申请」）。
            if (!IS_IOS_PACKAGE && 'Notification' in window && Notification.permission === 'default') {
                Notification.requestPermission();
            }
            unlock();
        }}
        className="sully-lockscreen relative w-full h-full bg-cover bg-center cursor-pointer overflow-hidden group font-light select-none overscroll-none"
        style={{ backgroundImage: lockBgImageValue, color: contentColor, animation: 'lockReveal 600ms ease-out both' }}
      >
        {/* 锁屏柔和淡入：与开机「世界入场」退场衔接；body 背景本就是壁纸，故是无缝融入而非硬切。 */}
        <style>{`@keyframes lockReveal{from{opacity:0}to{opacity:1}}`}</style>
        {acnhSkin ? (
            <div className="sully-lockscreen-overlay absolute inset-0 transition-all duration-700 group-hover:opacity-0"
                 style={{ background: 'linear-gradient(180deg, rgba(188,231,245,0.25) 0%, rgba(255,247,176,0.15) 45%, rgba(124,186,76,0.28) 100%)' }} />
        ) : (
            <div className="sully-lockscreen-overlay absolute inset-0 bg-black/5 backdrop-blur-sm transition-all group-hover:backdrop-blur-none group-hover:bg-transparent duration-700" />
        )}

        {/* 动森彩蛋：锁屏飘叶 */}
        {acnhSkin && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
                <svg viewBox="0 0 100 100" className="absolute w-14 h-14 opacity-80 -rotate-[25deg]" style={{ left: '10%', top: '12%' }}><path d="M50 8 C78 20 88 50 78 82 C74 92 60 96 50 92 C40 96 26 92 22 82 C12 50 22 20 50 8Z" fill="#9ED25F"/><path d="M50 14 L50 88" stroke="#5c8a30" strokeWidth="3" fill="none" opacity="0.5"/></svg>
                <svg viewBox="0 0 100 100" className="absolute w-12 h-12 opacity-75 rotate-[30deg] scale-x-[-1]" style={{ right: '12%', top: '20%' }}><path d="M50 8 C78 20 88 50 78 82 C74 92 60 96 50 92 C40 96 26 92 22 82 C12 50 22 20 50 8Z" fill="#7CBA4C"/><path d="M50 14 L50 88" stroke="#4d7a2a" strokeWidth="3" fill="none" opacity="0.5"/></svg>
                <svg viewBox="0 0 100 100" className="absolute w-16 h-16 opacity-70 rotate-[12deg]" style={{ left: '16%', bottom: '14%' }}><path d="M50 8 C78 20 88 50 78 82 C74 92 60 96 50 92 C40 96 26 92 22 82 C12 50 22 20 50 8Z" fill="#5FAE6E"/><path d="M50 14 L50 88" stroke="#356b3f" strokeWidth="3" fill="none" opacity="0.5"/></svg>
            </div>
        )}

        {companionLockFrame && (
          <CompanionLockChrome
            variant={companionLockFrame}
            hours={virtualTime.hours}
            minutes={virtualTime.minutes}
            activeCharacter={lockCharacter}
            unreadCharacter={unreadChar}
            unreadCount={unreadCount}
            preserveWallpaper={Boolean(theme.lockWallpaper)}
          />
        )}

        {/* 横着的手机屏幕矮：时钟上移缩小，通知卡从它下面开始，不叠在一起 */}
        {!companionLockFrame && <div className="absolute top-24 short:top-8 w-full text-center drop-shadow-[0_2px_4px_rgba(0,0,0,0.3)]">
           <div className="sully-lockscreen-time text-8xl short:text-7xl tracking-tighter opacity-95 font-bold">
             {virtualTime.hours.toString().padStart(2,'0')}<span className="animate-pulse">:</span>{virtualTime.minutes.toString().padStart(2,'0')}
           </div>
           {acnhSkin ? (
               <div className="sully-lockscreen-subtitle text-lg tracking-widest opacity-90 mt-2 text-xs font-bold flex items-center justify-center gap-1.5">
                   <span>🍃</span><span>无人岛生活</span><span>🍃</span>
               </div>
           ) : (
               <div className="sully-lockscreen-subtitle text-lg tracking-widest opacity-90 mt-2 uppercase text-xs font-bold">SullyOS·糯米机 Simulation</div>
           )}
        </div>}

        <div key="shell-content" data-pet-lock-layer="" aria-hidden="true" {...{inert:''}}
             className="absolute inset-x-0 top-0 pointer-events-none overflow-hidden"
             style={{bottom:'var(--standalone-safe-area-bottom, 0px)'}}>
          {petLayer}
        </div>

        {!companionLockFrame && unreadCount > 0 && (
            <div className="absolute top-[40%] short:top-36 left-[max(1rem,var(--safe-left,0px))] right-[max(1rem,var(--safe-right,0px))] animate-slide-up">
                <div className={`sully-lockscreen-notice rounded-2xl p-4 shadow-lg border flex items-center gap-4 ${reducedBlur ? 'bg-slate-900/70 border-white/20' : 'bg-white/20 backdrop-blur-md border-white/10'}`}>
                    <div className="sully-lockscreen-notice-icon w-10 h-10 rounded-xl bg-green-500 flex items-center justify-center text-white shrink-0 shadow-sm">
                        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-6 h-6"><path fillRule="evenodd" d="M4.804 21.644A6.707 6.707 0 0 0 6 21.75a6.721 6.721 0 0 0 3.583-1.029c.774.182 1.584.279 2.417.279 5.322 0 9.75-3.97 9.75-9 0-5.03-4.428-9-9.75-9s-9.75 3.97-9.75 9c0 2.409 1.025 4.587 2.674 6.192.232.226.277.428.254.543a3.73 3.73 0 0 1-.814 1.686.75.75 0 0 0 .44 1.223ZM8.25 10.875a1.125 1.125 0 1 0 0 2.25 1.125 1.125 0 0 0 0-2.25ZM10.875 12a1.125 1.125 0 1 1 2.25 0 1.125 1.125 0 0 1-2.25 0Zm4.875-1.125a1.125 1.125 0 1 0 0 2.25 1.125 1.125 0 0 0 0-2.25Z" clipRule="evenodd" /></svg>
                    </div>
                    <div className="flex-1 min-w-0 text-white text-left">
                        <div className="font-bold text-sm flex justify-between">
                            <span className="sully-lockscreen-notice-title">{unreadChar ? unreadChar.name : 'Message'}</span>
                            <span className="sully-lockscreen-notice-time text-[10px] opacity-70">刚刚</span>
                        </div>
                        <div className="sully-lockscreen-notice-desc text-xs opacity-90 truncate">
                            {unreadCount > 1 ? `收到 ${unreadCount} 条新消息` : '发来了一条新消息'}
                        </div>
                    </div>
                </div>
            </div>
        )}

        {!companionLockFrame && <div className="sully-lockscreen-hint absolute bottom-12 w-full flex flex-col items-center gap-3 animate-pulse opacity-80 drop-shadow-md">
          <div className="w-1 h-8 rounded-full bg-gradient-to-b from-transparent to-current"></div>
          <span className="text-[10px] tracking-widest uppercase font-semibold">Tap to Unlock</span>
        </div>}
      </div>
    </>);
  }

  const bgImageValue = getBgStyle(theme.wallpaper);

  // 拦在渲染处而不是 openApp：通知点击、推送打开、见面返回、恢复通话都不经过 openApp（docs/app-lock.md）。
  const renderApp = () => {
    const now = Date.now();
    const appLock = findAppLock(appLocks, 'app', activeApp, now);
    // 和应用锁一样拦在渲染处：通知点击、公告跳转不都经过 openApp
    if (disabledApps.has(activeApp)) return <AppDisabledScreen />;
    if (activeApp !== AppID.Call) callOpenedUnlockedRef.current = false;
    else if (!appLock) callOpenedUnlockedRef.current = true;
    if (appLock && !callOpenedUnlockedRef.current) return <AppLockScreen lock={appLock} />;
    switch (activeApp) {
      case AppID.Settings: return <Settings />;
      case AppID.Character: return <Character />;
      case AppID.Chat: {
        // 和 Chat 内部同一条规则算出会显示的角色；被锁时 Chat 不能挂载，它一挂载就清未读、跑自动回复。
        const chatCharId = (characters.find(c => c.id === activeCharacterId) || characters[0])?.id;
        const chatLock = chatCharId ? findAppLock(appLocks, 'chat', chatCharId, now) : null;
        return chatLock ? <AppLockScreen lock={chatLock} /> : <Chat />;
      }
      case AppID.GroupChat: return <GroupChat />; 
      case AppID.ThemeMaker: return <ThemeMaker />;
      case AppID.Appearance: return <Appearance />;
      case AppID.Gallery: return <Gallery />;
      case AppID.SpaceManager: return <SpaceManager />;
      case AppID.Date: return <DateApp />; 
      case AppID.User: return <UserApp />;
      case AppID.LifeRecord: return <LifeRecordApp />;
      case AppID.Journal: return <JournalApp />; 
      case AppID.Schedule: return <ScheduleApp />;
      case AppID.Room: return <RoomApp />; 
      case AppID.CheckPhone: return <CheckPhone />;
      case AppID.DesktopPet: return <DesktopPetApp />;
      case AppID.FriendFeed: return <FriendFeedApp />;
      case AppID.Social: return <SocialApp />;
      case AppID.Study: return <StudyApp />; 
      case AppID.FAQ: return <FAQApp />; 
      case AppID.Game: return <GameApp />; 
      case AppID.Worldbook: return <WorldbookApp />;
      case AppID.Novel: return <NovelApp />; 
      case AppID.Bank: return <BankApp />;
      case AppID.XhsStock: return <XhsStockApp />;
      case AppID.XhsFreeRoam: return <XhsFreeRoamApp />;
      case AppID.Browser: return <BrowserApp />;
      case AppID.Songwriting: return <SongwritingApp />;
      case AppID.Music: return <MusicApp />;
      case AppID.Call: return <CallApp />;
      case AppID.Companion: return null; // Mounted by CompanionSessionSlot below.
      case AppID.VoiceDesigner: return <VoiceDesignerApp />;
      case AppID.Guidebook: return <GuidebookApp />;
      case AppID.LifeSim: return <LifeSimApp />;
      case AppID.MemoryPalace: return <MemoryPalaceApp />;
      case AppID.Handbook: return <HandbookApp />;
      case AppID.QQBridge: return <QQBridge />;
      case AppID.HotNews: return <HotNewsApp />;
      case AppID.SpecialMoments: return null; // The stable slot below keeps a pending night alive across switches.
      case AppID.VRWorld: return <VRWorldApp />;
      case AppID.CharCreatorDev: return <CharCreatorDevApp />;
      case AppID.CustomApp: return <CustomAppRunner />;
      case AppID.AppManager: return <AppManagerApp />;
      case AppID.AppMarket: return <AppMarketApp />;
      case AppID.Launcher:
        return deferLauncher ? null : <LauncherImages.Provider value={launcherImages}><Launcher /></LauncherImages.Provider>;
      default: return <Launcher />;
    }
  };

  // 安全区策略（方案 B）：自理名单里的 App 已全屏铺底、自己给控件让位，外壳不再加 padding；
  // 其余尚未迁移、靠外壳兜底的 App，仍由外壳用单一来源变量 --safe-* 统一让出安全区，避免顶栏怼进状态栏。
  // 自理名单见 utils/safeAreaApps.ts（迁移一个 App = 把它加进名单 + 顶栏用 --chrome-top 自己让位）。
  // TODO(safe-area-A): 把剩余「未迁移」App 逐个改为自理安全区后，移除外壳这层兜底，实现全屏无色条。
  const shellPadsSafeArea = shellHandlesSafeArea(activeApp);
  // 从一个自定义 App 切到另一个时 activeApp 不变，把标识拼进 key 让运行页整页重新挂载。
  const appStageKey = activeApp === AppID.CustomApp ? `${activeApp}:${activeCustomAppId ?? ''}` : activeApp;
  const activeCharacter = characters.find(c => c.id === activeCharacterId);
  const hasCustomChatChromeCss = Boolean(
    theme.chatChromeCustomCss ||
      (activeApp === AppID.Chat && activeCharacter?.chromeCustomCss) ||
      (activeApp === AppID.GroupChat && groups.some(g => Boolean(g.chromeCustomCss))),
  );
  const skipBackdropTransition = activeApp === AppID.Launcher || activeApp === AppID.DesktopPet;
  const shellBackdropHidden =
    activeApp !== AppID.Launcher &&
    settledApp === activeApp &&
    canHideShellBackdropWhenSettled(activeApp, {
      hasCustomChatChromeCss,
      iosStandalone: useIOSStandaloneLayout,
    });

  return (
    <div className="sully-phone-shell relative w-full h-full overflow-hidden bg-gradient-to-br from-pink-200 via-purple-200 to-indigo-200 text-slate-900 font-sans select-none overscroll-none">
       <SystemStyleSlot />
       {/* Optimized Background Layer */}
       {/* 壁纸底层：进 App 时只柔和虚化/压暗作背景，不再做缩放「过场」——
          进 App 的过渡感统一交给 App 容器的淡入（见下方 animate-fade-in 包裹层）。
          虚化直接落在静态壁纸层上，上层叠纯色柔光遮罩；不透明全屏 App 淡入稳定后隐藏底层纹理。 */}
       <div
         ref={hasCustomChatChromeCss && (activeApp === AppID.Chat || activeApp === AppID.GroupChat)
           ? wallpaperRef : undefined}
         className="sully-shell-wallpaper absolute inset-0 bg-cover bg-center transition-opacity duration-500 ease-[cubic-bezier(0.25,0.1,0.25,1)]"
         style={{
             backgroundImage: bgImageValue,
             transition: skipBackdropTransition ? 'none' : undefined,
             filter: activeApp === AppID.Launcher || reducedBlur || shellBackdropHidden ? 'none' : 'blur(24px)',
             opacity: activeApp === AppID.Launcher ? 1 : reducedBlur ? 0.25 : 0.6,
             visibility: shellBackdropHidden ? 'hidden' : undefined,
             backfaceVisibility: 'hidden',
             contain: useIOSStandaloneLayout ? undefined : 'strict'
         }}
       />
       
       <div
         className={`sully-shell-wash absolute inset-0 transition-colors duration-500 ${
           activeApp === AppID.Launcher
             ? 'bg-transparent'
             : reducedBlur
               ? 'bg-slate-50/95'
               : 'bg-white/55'
         }`}
         style={{
           visibility: shellBackdropHidden ? 'hidden' : undefined,
           transition: skipBackdropTransition ? 'none' : undefined,
         }}
       />
       
       {/* 外壳安全区两种策略：
          - 未迁移 App：外壳铺满 body（含 --app-height 多出的 +safe-bottom 溢出区），用 padding 让位安全区，
            内容只画到可见 viewport 内，home 条上方留出 safe-bottom 视觉间隙。
          - 已迁移 App（彼方/聊天/群聊/桌面）：自理安全区。外壳直接把底边收回到可见 viewport
            （bottom = --standalone-safe-area-bottom），不让那多出来的 34px 把 App 底部控件压到 home 条上。 */}
      <div
        key="shell-content"
        className="sully-shell-content absolute top-0 left-0 right-0 z-10 overflow-hidden bg-transparent overscroll-none flex flex-col"
        style={
          shellPadsSafeArea
            // 有横条时让到 --chrome-top 底下：横条在状态栏下面那段，只让出安全区的话会被它盖住
            ? { bottom: 0, paddingTop: topBannerCount || fifth.visible ? 'var(--chrome-top)' : 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }
            : { bottom: 'var(--standalone-safe-area-bottom, 0px)' }
        }
      >
          <FirstUseGuide blocked={startupNoticesBlocked || showImportRecoveryPrompt} />
          {/* App Container */}
          {/* data-sully-foreground-app：前台 App 只挂在这一个容器里（AppEnterStage 按 appStageKey 换 key），
              index.html 的状态栏字色规则只认这里面的 data-statusbar-tone，别处残留的声明不生效；
              值是当前 App 的 id，桌面（launcher）之外状态栏默认深字。
              iOS 主屏幕版平时不加 contain；新手引导占着上方时要加，App 里 fixed 的弹窗才以引导以下为界，不被它盖住 */}
          <div data-sully-foreground-app={activeApp} className="flex-1 relative overflow-hidden" style={{ contain: useIOSStandaloneLayout && !firstUseGuideActive ? undefined : 'layout style paint' }}>
            <AppErrorBoundary onCloseApp={closeApp} resetKey={`${appStageKey}:${activeCharacterId || 'none'}`}>
              <Suspense fallback={<AppLoadingFallback key={activeApp} onReturn={closeApp} animationEnabled={theme.appLoadingAnimationEnabled !== false} />}>
                {/* 除桌面和随行桌宠外，切入 App 时按 key 重新挂载并淡入。
                    关键：只动 opacity、不做 scale/translate —— 否则会把整棵（常含大量头像图片的）
                    App 子树栅格化进 transform 图层，角色列表类 App 首帧会卡顿一下（停顿一秒）。
                    时长也压短，进重 App 时不至于多等。 */}
                <AppEnterStage key={appStageKey} appId={activeApp} onSettled={setSettledApp}>
                  {renderApp()}
                </AppEnterStage>
              </Suspense>
            </AppErrorBoundary>
            {fifth.keep && <FifthSlot foreground={inFifthApp} report={fifth.report} leave={closeApp} retryRef={fifth.retryRef}>
              <AppErrorBoundary resetKey={AppID.SpecialMoments} onCloseApp={() => { fifth.report('idle'); closeApp(); }}>
                <Suspense fallback={<AppLoadingFallback onReturn={closeApp} animationEnabled={theme.appLoadingAnimationEnabled !== false}/>}>
                  <SpecialMomentsApp />
                </Suspense>
              </AppErrorBoundary>
            </FifthSlot>}
            <CompanionSessionSlot onRetainedChange={setCompanionActive} foreground={activeApp === AppID.Companion} resume={() => openApp(AppID.Companion)}
              otherCallBars={Number(Boolean(suspendedCall && activeApp !== AppID.Call)) + Number(Boolean(suspendedDate && activeApp !== AppID.Date))}>
              {retain => <AppErrorBoundary resetKey={AppID.Companion} onCloseApp={() => { retain(false); closeApp(); }}>
                <Suspense fallback={<AppLoadingFallback onReturn={closeApp} animationEnabled={theme.appLoadingAnimationEnabled !== false}/>}>
                  <CompanionApp foreground={activeApp === AppID.Companion} onRetentionChange={retain}/>
                </Suspense>
              </AppErrorBoundary>}
            </CompanionSessionSlot>
          </div>

          {/* Overlays: Status Bar (Top) —— 常驻渲染：时钟/电量条由开关+平台默认决定显隐（StatusBar 内部 resolveStatusBarMode），
              错误指示器、系统调试终端与开关无关、始终在。 */}
          <StatusBar />
          {fifth.visible && <FifthRibbon state={fifth.state} foreground={inFifthApp} retryRef={fifth.retryRef}
            leave={closeApp} resume={() => openApp(AppID.SpecialMoments)} dismiss={() => fifth.report('idle')}/>}
          
          {/* 两条横条画在 --chrome-top 末尾多出来的那段里（预留见上方 --sully-top-banners），通话条在上、见面条在下。 */}
          {showCallBanner && (
            <button
              onClick={resumeCall}
              className="absolute left-0 w-full h-7 z-[55] flex items-center justify-center gap-2 bg-emerald-500 text-white text-xs font-bold animate-pulse cursor-pointer active:bg-emerald-600 transition-colors"
              style={{ top: 'calc(var(--chrome-top) - var(--sully-top-banners, 0px))' }}
            >
              <span className="w-2 h-2 rounded-full bg-white animate-ping" />
              <span>通话中 · {suspendedCall!.charName}</span>
              <span className="opacity-70">点击返回</span>
            </button>
          )}
          {showDateBanner && (
            <button
              onClick={resumeDate}
              className="absolute left-0 w-full h-7 z-[55] flex items-center justify-center gap-2 bg-rose-400 text-white text-xs font-bold cursor-pointer active:bg-rose-500 transition-colors"
              style={{ top: `calc(var(--chrome-top) - var(--sully-top-banners, 0px)${showCallBanner ? ` + ${TOP_BANNER_REM}rem` : ''})` }}
            >
              <span>见面中 · {suspendedDate!.charName}</span>
              <span className="opacity-70">点击返回</span>
            </button>
          )}

          {/* Overlays: Global Mini Player (when music is playing in background) */}
          <GlobalMiniPlayer />
          <IncomingCallHost companionActive={companionActive} />
          <NavigationBall />
          <OptionalOverlayBoundary><ElementPickerSlot /></OptionalOverlayBoundary>
          <ScheduleAppearanceHost />
          {petLayer}
          {!disabledApps.has(AppID.FriendFeed) && (
            <OptionalOverlayBoundary>
              <FriendFeedNotification />
            </OptionalOverlayBoundary>
          )}
          {packageHas('communityFeedback') && (
            <OptionalOverlayBoundary>
              <FeedbackReplyNotice ready={installLinkReady && !showYearReviewIntro && !truncatedBackupNotice && !showBackupReminder && !showAutoBackupSetup && !showCanaryChangelog && !errorDialog} />
            </OptionalOverlayBoundary>
          )}
          {!disabledApps.has(AppID.VRWorld) && <SARModuleMonitor />}

          {/* Overlays: 人格模拟生成全局指示条 */}
          <PersonaSimIndicator />

          {/* Overlays: 梦境生成全局指示条 */}
          <DreamSimIndicator />

          {/* Overlays: 云端生成提示（三个功能共用，弹 3 秒收起；日程写好后的「进入」也在这里）与点开后的说明页 */}
          <CloudGenIndicator />
          <CloudGenSheet />

          {/* Overlays: 自定义 App 调模型的确认胶囊，和上面几颗同一位置、盖在它们上面 */}
          <CustomAppModelPill />

          {/* Overlays: Toasts (Top) */}
          <ToastStack />
       </div>

       {/* Global error dialog (长报错走它, 替代单行 toast) */}
       <RecalledSoundNotice />
       {IS_IOS_PACKAGE && <UsageReminder />}
       {IS_IOS_PACKAGE && <ProviderConsentCard />}
       <ErrorDialog
         isOpen={!!errorDialog}
         title={errorDialog?.title ?? ''}
         details={errorDialog?.details ?? ''}
         advice={errorDialog?.advice}
         onClose={dismissError}
       />

       {/* First-time disclaimer popup */}
       {showDisclaimer && <DisclaimerPopup onAccept={handleAcceptDisclaimer} />}
       {!showDisclaimer && showAnalyticsNotice && (
         <AnalyticsNoticePopup onAnswer={participate => {
           answerAnalyticsNotice(participate);
           setShowAnalyticsNotice(false);
         }} />
       )}

       {/* Interrupted import recovery reminder */}
       {!startupNoticesBlocked && showImportRecoveryPrompt && (
         <ImportRecoveryPopup
           marker={importRecoveryMarker}
           onLater={() => {
             setImportRecoveryDismissed(true);
             setImportRecoveryMarker(null);
             trackEvent('点稍后再说放着不管', { kind: importRecoveryMarker?.error ? '失败' : '中断' });
             trackEvent('导入恢复提醒选稍后再说', { 中断阶段: getImportPhaseLabel(importRecoveryMarker?.phase) });
           }}
           onReimport={handleReimportFromRecovery}
         />
       )}

       {/* 上次恢复跳过了备份包里已损坏的素材：重启后在这里提示一次 */}
       <RestoreDamagedAssetsStartupNotice damaged={restoreNotice} blocked={startupNoticesBlocked || showImportRecoveryPrompt} onClose={() => setRestoreNotice(null)} />

       {/* 隐私政策有重大修订：解锁后提示一次 */}
       {legalRevisionOpen && (
         <LegalRevisionNotice onClose={() => setShowLegalRevision(false)} />
       )}

       {/* 上次有自定义 App 没正常退出：排在导入恢复和新手引导之后提示一次 */}
       <CustomAppCrashNotice blocked={beforeUpdateBlocked} />

       {/* 版本公告队列：解锁后一次性出现 */}
       {!beforeUpdateBlocked && showUpdateNotification && (
         <Suspense fallback={<UpdateNoticeTimeout onClose={closeUpdateNotification} />}>
           <UpdateNotificationController onClose={closeUpdateNotification} />
         </Suspense>
       )}

       <FeedbackInvitation
         ready
         blocked={activeApp !== AppID.Launcher || !!suspendedCall || isDateLostOnReload(suspendedDate) || !!errorDialog || !sysIdle || invitationBlocked}
       />

       <BeautyRepoInvitation
         ready
         blocked={activeApp !== AppID.Launcher || !!suspendedCall || isDateLostOnReload(suspendedDate) || !!errorDialog || !sysIdle || invitationBlocked}
       />
       {!beforeYearReviewBlocked && showYearReviewIntro && (
         <Suspense fallback={null}>
           <YearReviewIntro onGo={() => closeYearReviewIntro(true)} onLater={() => closeYearReviewIntro(false)} />
         </Suspense>
       )}
       {/* 旧系统上导出过的备份可能不完整：排在自动备份设置和备份提醒之前 */}
       <ConfirmDialog
         isOpen={truncatedBackupNotice && !beforeBackupBlocked && isDataLoaded && !isLocked}
         title="请重新导出备份"
         message={`受 ${truncatingSystemName(navigator.userAgent)} 16.4 和 16.5 的系统缺陷影响，此前在本设备上导出的备份可能不完整，无法用于恢复。应用现已避开此问题，本机数据不受影响。请重新导出一份备份。`}
         confirmText="前往备份"
         cancelText="稍后"
         onConfirm={() => closeTruncatedBackupNotice(true)}
         onCancel={() => closeTruncatedBackupNotice(false)}
       />
       {!beforeBackupBlocked && showAutoBackupSetup && (
         <AutoBackupSetupDialog onConfirm={confirmAutoBackupSetup} />
       )}
       {/* 「该备份啦」提醒（local-first 数据只在本机，隔 N 天没导出弹一次） */}
       {!beforeBackupBlocked && showBackupReminder && (
         <BackupReminderController
           onDismiss={dismissBackupReminder}
           onGoBackup={goBackupFromReminder}
         />
       )}
       {showCanaryChangelog && canaryChangelogDays && (
         <Suspense fallback={null}><CanaryChangelog days={canaryChangelogDays} onClose={() => setShowCanaryChangelog(false)} /></Suspense>
       )}
    </div>
  );
};

export default PhoneShell;
