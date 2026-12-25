// 自定义 App 的隔离框。设计见 docs/custom-apps.md「运行环境」。
// 组件挂着 App 就在跑，卸载就整套销毁：没有后台。
// 虚拟模块里是运行库和渲染器两段脚本，只在这个组件所在的懒加载分包里引入，不进首屏。
import React, { useEffect, useMemo, useRef } from 'react';
import { rendererSource, runtimeSource } from 'virtual:custom-app-sandbox';
import { SANDBOX_ATTRIBUTE, buildSandboxDocument, createSandboxNonce } from '../../utils/customApps/frames';
import { PORT_HANDOFF, type CustomAppStopReason } from '../../utils/customApps/protocol';
import { startCustomAppSession, type CustomAppLogEntry } from '../../utils/customApps/hostBridge';
import { createCustomAppStorage } from '../../utils/customApps/storage';
import { createCustomAppHost } from '../../utils/customApps/hostApi';
import { createCustomAppHostData, type CustomAppHostState } from '../../utils/customApps/hostData';
import { createCustomAppPromptUi } from '../../utils/customApps/prompts';
import { customAppModelUsage } from '../../utils/customApps/modelUsage';
import { createCustomAppAudio } from '../../utils/customApps/hostAudio';
import { heldGrantsOffer } from '../../utils/customApps/grantCarry';
import { readStoredCustomAppReviewList } from '../../utils/customApps/reviewList';
import { getInstalledCustomAppsSnapshot, readCustomAppSecrets, restoreHeldCustomAppGrants, setCustomAppGrants, setCustomAppSecret } from '../../utils/customApps/installed';
import { sendCustomAppRequest } from '../../utils/customApps/networkSend';
import { STORAGE_DEFAULT_QUOTA_BYTES } from '../../utils/customApps/limits';
import type { CustomAppLaunch, InstalledCustomApp } from '../../utils/customApps/types';
import { HELD_GRANTS_REFUSED_TEXT } from './CustomAppHeldGrants';
import { useOpenCharacterChat } from '../launcher/widgetData';
import { useOS } from '../../context/OSContext';
import { createCustomAppUsageTracker, trackCustomAppHeldGrants } from '../../utils/customAppAnalytics';

interface Props {
  app: InstalledCustomApp;
  /** sully.launch() 给 App 的启动参数。 */
  launch: CustomAppLaunch;
  onStopped(reason: CustomAppStopReason): void;
  onLog(entry: CustomAppLogEntry): void;
  /** 包里标成必需的权限用户没给全，App 没有启动。 */
  onRequiredDenied(): void;
  /** App 画的菜单入口被点了。 */
  onMenu(): void;
  /** App 页面上有没有菜单入口。 */
  onMenuAnchor(present: boolean): void;
}

const CustomAppSandbox: React.FC<Props> = ({ app, launch, onStopped, onLog, onRequiredDenied, onMenu, onMenuAnchor }) => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<{ dispose(): void } | null>(null);
  const handlers = useRef({ onStopped, onLog, onRequiredDenied, onMenu, onMenuAnchor });
  handlers.current = { onStopped, onLog, onRequiredDenied, onMenu, onMenuAnchor };
  // App 运行期间角色、用户资料和 API 配置都可能变，宿主接口每次调用时现取。
  const { characters, userProfile, apiConfig, apiPresets, addToast } = useOS();
  const hostState = useRef<CustomAppHostState>({ characters, userProfile, apiConfig, apiPresets });
  hostState.current = { characters, userProfile, apiConfig, apiPresets };
  const toast = useRef(addToast);
  toast.current = addToast;
  // 跳到私聊会离开运行页，隔离框随之卸载，按关闭 App 的同一套收尾
  const openCharacterChat = useOpenCharacterChat();
  const openChat = useRef(openCharacterChat);
  openChat.current = openCharacterChat;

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
    // 列表里要是另一个包（别的标签页更新过，这边的列表还没跟上），就只认这一行。
    const current = getInstalledCustomAppsSnapshot().apps.find((item) => item.id === app.id && item.fingerprint === app.fingerprint);
    const tracker = createCustomAppUsageTracker();
    const data = createCustomAppHostData({ id: app.id, name, source: app.source }, () => hostState.current);
    // 写入确认上的「让 AI 判断」直接走数据层，不经 host：不占调模型次数，App 也调不到
    const ui = createCustomAppPromptUi({ id: app.id, name, icon: app.icon }, (text) => toast.current(text, 'info'), {
      available: () => data.hasModelApi(),
      run: data.judgeWrite,
    }, tracker.track);
    const host = createCustomAppHost({
      manifest: app.manifest,
      source: app.source,
      grants: current?.grants ?? app.grants ?? {},
      modelLimits: current?.modelLimits ?? app.modelLimits,
      saveGrants: (grants) => setCustomAppGrants(app, grants),
      ...(current && heldGrantsOffer(current, readStoredCustomAppReviewList()) ? {
        restoreHeldGrants: async () => {
          const grants = await restoreHeldCustomAppGrants(app);
          if (grants) trackCustomAppHeldGrants('restored', 'launch');
          else toast.current(HELD_GRANTS_REFUSED_TEXT, 'info');
          return grants;
        },
      } : {}),
      storage: createCustomAppStorage(app.id, app.storageQuotaBytes ?? STORAGE_DEFAULT_QUOTA_BYTES),
      data,
      ui,
      usage: customAppModelUsage(app.id),
      // 朗读和 App 自带的声音由宿主播；App 关掉时 host.dispose 全部停掉
      audio: createCustomAppAudio(),
      network: {
        send: sendCustomAppRequest,
        loadSecrets: () => readCustomAppSecrets(app.id),
        saveSecret: (secretId, value) => setCustomAppSecret(app, secretId, value),
      },
      track: tracker.track,
      launch,
      openChat: (characterId) => openChat.current(characterId),
    });
    bridgeRef.current = startCustomAppSession({
      port: channel.port1,
      workerSource: `${runtimeSource}\n;${app.code}`,
      host,
      ui,
      flush: tracker.flush,
      onStopped: (reason) => handlers.current.onStopped(reason),
      onLog: (entry) => handlers.current.onLog(entry),
      onRequiredDenied: () => handlers.current.onRequiredDenied(),
      onMenu: () => handlers.current.onMenu(),
      onMenuAnchor: (present) => handlers.current.onMenuAnchor(present),
    });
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
