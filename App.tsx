import RemoteVectorUpgradeNotice from './components/RemoteVectorUpgradeNotice';
import UserSpaceNotice from './components/user/UserSpaceNotice';

import React from 'react';
import { ContractActivityProvider } from './components/schedule/ContractActivityFooter';
import { OSProvider } from './context/OSContext';
import { MusicProvider } from './context/MusicContext';
import PhoneShell from './components/PhoneShell';
import BuildBadge from './components/BuildBadge';
import CanaryDot from './components/CanaryDot';
import DevDebugPanel from './components/DevDebugPanel';
import Amsg2DebugPanel from './components/Amsg2DebugPanel';
import VRBroadcast from './components/VRBroadcast';
import WorldBroadcast from './components/WorldBroadcast';
import ChatBroadcast from './components/ChatBroadcast';
import InstantChatSendHelp from './components/chat/InstantChatSendHelp';
import WebUpdateNotice from './components/WebUpdateNotice';
import AmsgOwnerConflictNotice from './components/AmsgOwnerConflictNotice';
import AmsgRescueAlert from './components/AmsgRescueAlert';
import { installDevDebugLifecycleCapture } from './utils/devDebug';

const App: React.FC = () => {
  React.useEffect(() => {
    // 常驻监听前后台 / 焦点 / 网络事件；抓不抓由 devDebug 的 lifecycle 类勾选决定
    installDevDebugLifecycleCapture();
  }, []);

  return (
    <>
      {/* 高度跟着 --app-height：键盘弹出时收到键盘上方，全屏网页版还要铺到窗口下面那截 home 条区域，所以不写 bottom。
          带 transform，App 里的 fixed 元素都按这块定位。 */}
      <div
        className="fixed inset-x-0 top-0 z-0 overflow-hidden"
        style={{ height: 'var(--app-height, 100lvh)', transform: 'translateZ(0)' }}
      >
        <OSProvider>
          <ContractActivityProvider>
            <MusicProvider>
              <PhoneShell />
            </MusicProvider>
          </ContractActivityProvider>
          {/* 挂在 Provider 里面才能直接读 characters（省掉轮询 IndexedDB），
              面板自身用 portal 渲染到 body，绕开上面那层 transform 对 fixed 定位的影响。 */}
          <Amsg2DebugPanel />
          {/* 挂在 Provider 里是为了假模型区能走 updateApiConfig；面板自己 portal 到 body。 */}
          <DevDebugPanel />
          <WebUpdateNotice />
          <AmsgOwnerConflictNotice />
          <UserSpaceNotice />
          <RemoteVectorUpgradeNotice />
        </OSProvider>
      </div>
      <BuildBadge />
      <CanaryDot />
      <VRBroadcast />
      <WorldBroadcast />
      <ChatBroadcast />
      <InstantChatSendHelp />
      {/* 救援模式安全警告：全局只挂这一处，自己进浏览器顶层盖住一切。 */}
      <AmsgRescueAlert />
    </>
  );
};

export default App;
