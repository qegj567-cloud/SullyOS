// 自定义 App 的隔离框。设计见 docs/custom-apps.md「运行环境」。
// 组件挂着 App 就在跑，卸载就整套销毁：没有后台。
// 虚拟模块里是运行库和渲染器两段脚本，只在这个组件所在的懒加载分包里引入，不进首屏。
import React, { useEffect, useMemo, useRef } from 'react';
import { rendererSource, runtimeSource } from 'virtual:custom-app-sandbox';
import { SANDBOX_ATTRIBUTE, buildSandboxDocument, createSandboxNonce } from '../../utils/customApps/frames';
import { PORT_HANDOFF, type CustomAppStopReason } from '../../utils/customApps/protocol';
import { createHostBridge, type CustomAppLogEntry } from '../../utils/customApps/hostBridge';
import { createCustomAppStorage } from '../../utils/customApps/storage';
import { createCustomAppHost } from '../../utils/customApps/hostApi';
import { createCustomAppHostData, type CustomAppHostState } from '../../utils/customApps/hostData';
import { createCustomAppPromptUi } from '../../utils/customApps/prompts';
import { customAppModelUsage } from '../../utils/customApps/modelUsage';
import { getInstalledCustomAppsSnapshot, setCustomAppGrants } from '../../utils/customApps/installed';
import { STORAGE_DEFAULT_QUOTA_BYTES } from '../../utils/customApps/limits';
import type { InstalledCustomApp } from '../../utils/customApps/types';
import { useOS } from '../../context/OSContext';
import { createCustomAppUsageTracker } from '../../utils/customAppAnalytics';

interface Props {
  app: InstalledCustomApp;
  onStopped(reason: CustomAppStopReason): void;
  onLog(entry: CustomAppLogEntry): void;
  /** 包里标成必需的权限用户没给全，App 没有启动。 */
  onRequiredDenied(): void;
}

const CustomAppSandbox: React.FC<Props> = ({ app, onStopped, onLog, onRequiredDenied }) => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<{ dispose(): void } | null>(null);
  const handlers = useRef({ onStopped, onLog, onRequiredDenied });
  handlers.current = { onStopped, onLog, onRequiredDenied };
  // App 运行期间角色、用户资料和 API 配置都可能变，宿主接口每次调用时现取。
  const { characters, userProfile, apiConfig, apiPresets, addToast } = useOS();
  const hostState = useRef<CustomAppHostState>({ characters, userProfile, apiConfig, apiPresets });
  hostState.current = { characters, userProfile, apiConfig, apiPresets };
  const toast = useRef(addToast);
  toast.current = addToast;

  // nonce 每次挂载换一个；重新启动由父组件换 key 重新挂载。
  const srcDoc = useMemo(() => buildSandboxDocument(rendererSource, createSandboxNonce()), []);

  useEffect(() => () => {
    bridgeRef.current?.dispose();
    bridgeRef.current = null;
  }, []);

  const handleLoad = () => {
    const target = frameRef.current?.contentWindow;
    // 只交一次端口：外层文档只认第一次交来的，之后再 load 也不重建。
    if (!target || bridgeRef.current) return;
    const channel = new MessageChannel();
    target.postMessage(PORT_HANDOFF, '*', [channel.port2]);
    const name = app.manifest.name;
    // 授权和上限以已安装列表里的为准：运行页手里的这一行是打开时读的，重新启动时上一轮新给的授权不在里面，
    // 拿它起步的话下一次保存会把那些授权冲掉。
    const current = getInstalledCustomAppsSnapshot().apps.find((item) => item.id === app.id);
    const tracker = createCustomAppUsageTracker();
    const ui = createCustomAppPromptUi({ id: app.id, name, icon: app.icon }, (text) => toast.current(text, 'info'));
    const host = createCustomAppHost({
      manifest: app.manifest,
      grants: current?.grants ?? app.grants ?? {},
      modelLimits: current?.modelLimits ?? app.modelLimits,
      saveGrants: (grants) => setCustomAppGrants(app.id, grants),
      storage: createCustomAppStorage(app.id, app.storageQuotaBytes ?? STORAGE_DEFAULT_QUOTA_BYTES),
      data: createCustomAppHostData({ id: app.id, name }, () => hostState.current),
      ui,
      usage: customAppModelUsage(app.id),
      track: tracker.track,
    });
    let disposed = false;
    let bridge: { dispose(): void } | undefined;
    // 先把包里标成必需的权限问齐，再启动 App 的代码；没给全就不启动。
    host.ensureRequired().then(
      (passed) => {
        if (disposed) return;
        if (!passed) {
          handlers.current.onRequiredDenied();
          return;
        }
        bridge = createHostBridge({
          port: channel.port1,
          workerSource: `${runtimeSource}\n;${app.code}`,
          host,
          onStopped: (reason) => handlers.current.onStopped(reason),
          onLog: (entry) => handlers.current.onLog(entry),
        });
      },
      () => { if (!disposed) handlers.current.onStopped('worker-error'); },
    );
    bridgeRef.current = {
      dispose() {
        disposed = true;
        bridge?.dispose();
        host.dispose();
        // 没答的确认全部按拒绝结算，胶囊和弹窗跟着 App 一起消失。
        ui.dispose();
        // 晚一拍再汇总：上面中止的请求、按拒绝结算的确认要先各自记完。
        setTimeout(tracker.flush, 0);
      },
    };
  };

  return (
    <iframe
      ref={frameRef}
      title={app.manifest.name}
      sandbox={SANDBOX_ATTRIBUTE}
      srcDoc={srcDoc}
      onLoad={handleLoad}
      className="block w-full h-full border-0 bg-white"
    />
  );
};

export default CustomAppSandbox;
