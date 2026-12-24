// 自定义 App 的运行页：宿主画的标题栏 + 下面整块隔离框；全屏时标题栏收成右上角一颗按钮。设计见 docs/custom-apps.md。
// 标题栏、菜单和各种提示层都画在主应用这一层，App 够不着。App 的名字、图标、manifest 来自不可信的包，
// 这里只当文本显示，图标只进 <img src>。
import React, { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { CircleNotch, Copy, DotsThree, X } from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import { DB } from '../utils/db';
import { useLocalBackHandler } from '../hooks/useLocalBackHandler';
import BackButton from '../components/os/BackButton';
import CustomAppSandbox from '../components/customApps/CustomAppSandbox';
import CustomAppSource from '../components/customApps/CustomAppSource';
import CustomAppIcon from '../components/customApps/CustomAppIcon';
import CustomAppPromptLayer from '../components/customApps/CustomAppPromptLayer';
import CustomAppRevokedNotice from '../components/customApps/CustomAppRevokedNotice';
import { checkCustomAppBeforeLaunch, type CustomAppLaunchCheck } from '../utils/customApps/reviewSync';
import { CUSTOM_APP_RESTRICTED_MESSAGE } from '../utils/customApps/review';
import { trackCustomAppRevokeNoticeShown } from '../utils/customAppAnalytics';
import { clearCustomAppRunning, markCustomAppRunning } from '../utils/customApps/running';
import { setCustomAppFullscreen } from '../utils/customApps/installed';
import type { CustomAppStopReason } from '../utils/customApps/protocol';
import type { CustomAppLogEntry } from '../utils/customApps/hostBridge';
import type { InstalledCustomApp } from '../utils/customApps/types';
import { trackCustomAppFullscreen, trackCustomAppStopped } from '../utils/customAppAnalytics';

const LOG_LIMIT = 200;
const STOP_REASON_TEXT: Record<CustomAppStopReason, string> = {
  'node-limit': '页面元素过多',
  'message-rate': '发送消息过于频繁',
  'worker-error': '启动失败，可在右上角菜单的运行日志中查看报错',
  'unresponsive': '长时间没有响应',
};

interface LogLine extends CustomAppLogEntry { time: number }

const clock = (time: number) => new Date(time).toLocaleTimeString('zh-CN', { hour12: false });

/** 盖在隔离框上的提示卡。 */
const Notice: React.FC<{ title: string; detail?: string; extra?: React.ReactNode; children: React.ReactNode }> = ({ title, detail, extra, children }) => (
  <div className="absolute inset-0 z-20 flex items-center justify-center p-6 bg-black/30">
    <div className="w-full max-w-xs rounded-2xl bg-white p-5 text-center shadow-2xl">
      <p className="text-base font-bold text-slate-800 break-words">{title}</p>
      {detail && <p className="mt-1 text-sm text-slate-500">{detail}</p>}
      {extra}
      <div className="mt-4 flex gap-3">{children}</div>
    </div>
  </div>
);
const noticeButton = 'flex-1 py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform';

const CustomAppRunner: React.FC = () => {
  const { activeCustomAppId, closeApp, addToast, openAppManager, customAppLaunch, consumeCustomAppLaunch } = useOS();
  // 这次是怎么打开的：挂载时取走一次，这次运行里不变，「重新启动」也沿用。
  // 运行页没有按 App 标识设 key，运行页开着时换了 activeCustomAppId 不会重新取；打开 App 的入口（桌面、应用管理、聊天、组件）都在运行页外面，每次打开都是新挂载
  const [launch] = useState(customAppLaunch);
  useEffect(() => { consumeCustomAppLaunch(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // undefined：还在读；null：没装这个 App
  const [app, setApp] = useState<InstalledCustomApp | null | undefined>(undefined);
  const [runKey, setRunKey] = useState(0);
  const [stopReason, setStopReason] = useState<CustomAppStopReason | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [panel, setPanel] = useState<'menu' | 'source' | 'logs' | null>(null);
  // App 的页面上现在有没有它自己画的菜单入口（docs/custom-apps.md「运行页」）
  const [menuAnchor, setMenuAnchor] = useState(false);
  // 审核被撤销、用户还没确认过：先弹提示，App 的代码等用户选完再启动
  const [revoked, setRevoked] = useState<CustomAppLaunchCheck['revoked']>(undefined);
  // iOS 包：没过审或核对不了、或者带敏感标签，不启动（docs/ios-package.md）；记着原因选提示
  const [blocked, setBlocked] = useState<CustomAppLaunchCheck['blockedReason'] | null>(null);

  // 日志放在 ref 里：App 刷日志时不让整页跟着重渲染，只有日志页开着才按帧刷新。
  const logsRef = useRef<LogLine[]>([]);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const [, refreshLogs] = useReducer((n: number) => n + 1, 0);
  const refreshScheduled = useRef(false);

  useEffect(() => {
    let alive = true;
    if (!activeCustomAppId) { setApp(null); return; }
    // 启动之前先拿指纹对一遍审核名单，来源按这次的结果定（docs/custom-apps.md「审核」）；停用的不启动，不用对
    DB.getCustomApp(activeCustomAppId).then(async (found) => {
      const checked: CustomAppLaunchCheck | null = found && !found.disabled ? await checkCustomAppBeforeLaunch(found) : null;
      if (!alive) return;
      const next = checked?.app ?? found ?? null;
      setApp(next);
      setFullscreen(next?.fullscreen === true);
      setRevoked(checked?.revoked);
      setBlocked(checked?.blocked ? checked.blockedReason ?? 'unreviewed' : null);
      if (checked?.revoked) trackCustomAppRevokeNoticeShown();
    }).catch(() => { if (alive) setApp(null); });
    return () => { alive = false; };
  }, [activeCustomAppId]);

  const running = !!app && !app.disabled && !stopReason && !revoked && !blocked;

  // 「运行中」标记：挂隔离框之前写，正常退出清掉。进后台时也清，手机系统在后台杀掉页面不算 App 的错，
  // 只有前台运行中崩掉才留得下这笔。用 layout effect 保证写在隔离框开始加载之前。
  useLayoutEffect(() => {
    if (!running || !app) return;
    const entry = { id: app.id, name: app.manifest.name };
    markCustomAppRunning(entry);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clearCustomAppRunning();
      else markCustomAppRunning(entry);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', clearCustomAppRunning);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', clearCustomAppRunning);
      clearCustomAppRunning();
    };
  }, [running, app]);

  const handleLog = useCallback((entry: CustomAppLogEntry) => {
    const logs = logsRef.current;
    logs.push({ ...entry, time: Date.now() });
    if (logs.length > LOG_LIMIT) logs.splice(0, logs.length - LOG_LIMIT);
    if (panelRef.current !== 'logs' || refreshScheduled.current) return;
    refreshScheduled.current = true;
    requestAnimationFrame(() => {
      refreshScheduled.current = false;
      refreshLogs();
    });
  }, []);
  const handleStopped = useCallback((reason: CustomAppStopReason) => {
    trackCustomAppStopped(reason);
    setStopReason(reason);
  }, []);

  const restart = () => {
    setStopReason(null);
    setPanel(null);
    setMenuAnchor(false);
    setRunKey((key) => key + 1);
  };

  const copyLogs = () => {
    const text = logsRef.current.map((line) => `[${clock(line.time)}] ${line.level}: ${line.text}`).join('\n');
    // 非安全上下文里没有 clipboard，按失败处理
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(
      () => addToast('日志已复制', 'success'),
      () => addToast('复制失败，可以长按日志手动选取', 'error'),
    );
  };

  // 源码页自己注册返回；菜单和日志页在这里注册。
  useLocalBackHandler(() => { setPanel(null); return true; }, 30, panel === 'menu' || panel === 'logs');

  if (app === undefined) {
    return (
      <div className="h-full w-full bg-white flex items-center justify-center">
        <CircleNotch size={28} className="text-slate-300 animate-spin" />
      </div>
    );
  }

  if (revoked && app) {
    return (
      <div className="h-full w-full bg-white relative">
        <CustomAppRevokedNotice app={app} fingerprint={revoked.fingerprint} reason={revoked.reason} onContinue={() => setRevoked(undefined)} onStopped={closeApp} onBack={closeApp} />
      </div>
    );
  }

  if (blocked && app && !app.disabled) {
    return (
      <div className="h-full w-full bg-slate-50 flex flex-col items-center justify-center gap-4 p-6 text-center" style={{ paddingTop: 'var(--chrome-top)' }}>
        <p className="text-sm text-slate-600">{blocked === 'restricted' ? CUSTOM_APP_RESTRICTED_MESSAGE : '此版本仅支持运行通过审核的应用'}</p>
        <button onClick={closeApp} className="px-6 py-2.5 rounded-full bg-primary-fill text-on-primary text-sm font-bold active:scale-95 transition-transform">
          返回
        </button>
      </div>
    );
  }

  if (app === null || app.disabled) {
    return (
      <div className="h-full w-full bg-slate-50 flex flex-col items-center justify-center gap-4 p-6 text-center" style={{ paddingTop: 'var(--chrome-top)' }}>
        <p className="text-sm text-slate-600">
          {app === null ? '未找到此 App，可能已被卸载。' : `「${app.manifest.name}」已停用，可以在应用管理里重新启用。`}
        </p>
        <button onClick={closeApp} className="px-6 py-2.5 rounded-full bg-primary-fill text-on-primary text-sm font-bold active:scale-95 transition-transform">
          返回
        </button>
      </div>
    );
  }

  const name = app.manifest.name;
  const unreviewed = app.source === 'file';
  // 过审的 App 页面上有自己的菜单入口时，全屏的系统按钮让出右上角。入口是否在每个页面都点得到由审核把关；
  // 没审过的 App 一律保留系统按钮
  const appOwnsMenu = !unreviewed && menuAnchor && !stopReason;
  const toggleFullscreen = () => {
    const next = !fullscreen;
    setFullscreen(next);
    trackCustomAppFullscreen(next);
    // 存不上只影响下次打开时的样子
    setCustomAppFullscreen(app.id, next).catch(() => {});
  };
  const menuTop = fullscreen ? 'calc(var(--chrome-top) + 3rem)' : 'calc(var(--chrome-top) + 3.25rem)';
  const menuItems: Array<[string, () => void]> = [
    [fullscreen ? '退出全屏' : '全屏', toggleFullscreen],
    ['查看源码', () => setPanel('source')],
    ['运行日志', () => setPanel('logs')],
    ['重新启动', restart],
    ['应用管理', () => openAppManager(app.id)],
    ['关闭', closeApp],
  ];

  return (
    <div className="h-full w-full bg-white flex flex-col relative">
      {/* 全屏：标题栏收起，只留状态栏那一条的高度，App 的内容不会顶到状态栏和刘海下面。 */}
      {fullscreen && <div className="shrink-0" style={{ height: 'var(--chrome-top)' }} />}
      <div hidden={fullscreen} className="sully-side-bleed bg-white border-b border-slate-100 shrink-0 z-10" style={{ paddingTop: 'var(--chrome-top)' }}>
        <div className="h-14 flex items-center gap-2 px-4">
          <button onClick={closeApp} aria-label="关闭" className="relative before:absolute before:-inset-1 before:content-[''] p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
            <X size={22} weight="bold" className="text-slate-600" />
          </button>
          <div className="flex-1 min-w-0 flex items-center justify-center gap-2">
            <CustomAppIcon name={name} icon={app.icon} className="w-7 h-7 rounded-lg text-sm" />
            <span className="min-w-0 truncate text-base font-semibold text-slate-800">{name}</span>
            {unreviewed && (
              <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">未经审核</span>
            )}
          </div>
          <button onClick={() => setPanel(panel === 'menu' ? null : 'menu')} aria-label="更多" className="p-2 -mr-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
            <DotsThree size={24} weight="bold" className="text-slate-600" />
          </button>
        </div>
      </div>

      {/* 横屏的左右刘海同样由宿主让开，隔离框不伸进去；确认弹窗的遮罩照旧铺满 */}
      <div className="sully-side-inset -ml-[var(--safe-left,0px)] -mr-[var(--safe-right,0px)] flex-1 min-h-0 relative bg-white">
        <CustomAppSandbox
          key={runKey}
          app={app}
          launch={launch}
          onStopped={handleStopped}
          onRequiredDenied={closeApp}
          onLog={handleLog}
          onMenu={() => setPanel('menu')}
          onMenuAnchor={setMenuAnchor}
        />
        <CustomAppPromptLayer appId={app.id} unreviewed={unreviewed} />
        {stopReason && (
          <Notice
            title={`「${name}」已停止运行`}
            detail={STOP_REASON_TEXT[stopReason]}
            extra={stopReason === 'worker-error' && (
              <button onClick={() => setPanel('logs')} className="relative before:absolute before:-inset-x-2 before:-inset-y-2 before:content-[''] mt-3 text-sm font-bold text-slate-700 underline underline-offset-2">
                查看日志
              </button>
            )}
          >
            <button onClick={closeApp} className={`${noticeButton} bg-slate-100 text-slate-600`}>关闭</button>
            <button onClick={restart} className={`${noticeButton} bg-primary-fill text-on-primary`}>重新启动</button>
          </Notice>
        )}
      </div>

      {/* 全屏时的出口。画在宿主这一层、压在隔离框和各种确认之上：App 盖不住也拿不掉它，退出不依赖 App 自己画返回键。
          只有过审且页面上有自己菜单入口的 App 能让它收起，入口一消失就回来。 */}
      {fullscreen && !appOwnsMenu && (
        <button
          onClick={() => setPanel(panel === 'menu' ? null : 'menu')}
          aria-label="更多"
          className="before:absolute before:-inset-1 before:content-[''] absolute right-[max(0.75rem,var(--safe-right,0px))] z-[26] flex h-8 w-8 items-center justify-center rounded-full bg-black/40 text-white active:scale-90 transition-transform"
          style={{ top: 'calc(var(--chrome-top) + 0.5rem)' }}
        >
          <DotsThree size={22} weight="bold" />
        </button>
      )}

      {panel === 'menu' && (
        <div className="absolute inset-0 z-30" onClick={() => setPanel(null)}>
          <div
            className="absolute right-[max(0.75rem,var(--safe-right,0px))] w-44 overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl bg-white shadow-xl border border-slate-100"
            style={{ top: menuTop, maxHeight: `calc(100% - ${menuTop} - max(0.5rem, var(--safe-bottom, 0px)))` }}
            onClick={(event) => event.stopPropagation()}
          >
            {/* 全屏时标题栏不在，是哪个 App、审没审过写在菜单顶上 */}
            {fullscreen && (
              <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-500">{name}</span>
                {unreviewed && <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">未经审核</span>}
              </div>
            )}
            {menuItems.map(([label, action]) => (
              <button
                key={label}
                onClick={() => { setPanel(null); action(); }}
                className="block w-full px-4 py-3 text-left text-sm text-slate-700 active:bg-slate-100"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {panel === 'source' && <CustomAppSource app={app} onClose={() => setPanel(null)} />}

      {panel === 'logs' && (
        <div className="sully-side-inset absolute inset-0 z-30 flex flex-col bg-slate-50">
          <div className="sully-side-bleed bg-white border-b border-slate-100 shrink-0" style={{ paddingTop: 'var(--chrome-top)' }}>
            <div className="h-14 flex items-center gap-2 px-4">
              <BackButton onClick={() => setPanel(null)} className="text-slate-600" />
              <h1 className="flex-1 min-w-0 truncate text-lg font-semibold text-slate-800">运行日志</h1>
              <button
                onClick={copyLogs}
                disabled={logsRef.current.length === 0}
                className="flex items-center gap-1 rounded-full bg-primary-fill px-3 py-1.5 text-xs font-bold text-on-primary active:scale-95 transition-transform disabled:opacity-40"
              >
                <Copy size={14} weight="bold" /> 复制全部
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 select-text">
            {logsRef.current.length === 0 ? (
              <p className="pt-10 text-center text-sm text-slate-500">暂无日志</p>
            ) : (
              logsRef.current.map((line, index) => (
                <div key={index} className="flex gap-2 border-b border-slate-100 py-1.5 font-mono text-[11px] leading-relaxed">
                  <span className="shrink-0 text-slate-500">{clock(line.time)}</span>
                  <span className={`shrink-0 w-10 ${line.level === 'error' ? 'text-red-600' : line.level === 'warn' ? 'text-amber-700' : 'text-slate-500'}`}>{line.level}</span>
                  <span className="min-w-0 whitespace-pre-wrap break-all text-slate-700">{line.text}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomAppRunner;
