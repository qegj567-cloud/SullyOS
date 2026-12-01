// 自定义 App 的隔离框。设计见 docs/custom-apps.md「运行环境」。
// 组件挂着 App 就在跑，卸载就整套销毁：没有后台。
// 虚拟模块里是运行库和渲染器两段脚本，只在这个组件所在的懒加载分包里引入，不进首屏。
import React, { useEffect, useMemo, useRef } from 'react';
import { rendererSource, runtimeSource } from 'virtual:custom-app-sandbox';
import { SANDBOX_ATTRIBUTE, buildSandboxDocument, createSandboxNonce } from '../../utils/customApps/frames';
import { PORT_HANDOFF, type CustomAppStopReason } from '../../utils/customApps/protocol';
import { createHostBridge, type CustomAppLogEntry } from '../../utils/customApps/hostBridge';
import { createCustomAppStorage } from '../../utils/customApps/storage';
import { STORAGE_DEFAULT_QUOTA_BYTES } from '../../utils/customApps/limits';
import type { InstalledCustomApp } from '../../utils/customApps/types';

interface Props {
  app: InstalledCustomApp;
  onStopped(reason: CustomAppStopReason): void;
  onLog(entry: CustomAppLogEntry): void;
}

const CustomAppSandbox: React.FC<Props> = ({ app, onStopped, onLog }) => {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<{ dispose(): void } | null>(null);
  const handlers = useRef({ onStopped, onLog });
  handlers.current = { onStopped, onLog };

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
    bridgeRef.current = createHostBridge({
      port: channel.port1,
      workerSource: `${runtimeSource}\n;${app.code}`,
      storage: createCustomAppStorage(app.id, app.storageQuotaBytes ?? STORAGE_DEFAULT_QUOTA_BYTES),
      onStopped: (reason) => handlers.current.onStopped(reason),
      onLog: (entry) => handlers.current.onLog(entry),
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
