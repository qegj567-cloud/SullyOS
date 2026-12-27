// 私聊里 App 写的消息下面的「打开」按钮。设计见 docs/custom-apps.md「写入」的「入口登记」。
// 卡片的隔离框不跑脚本，卡片里的点击回不到宿主，所以按钮由宿主画在消息外面，带着这笔写入的编号打开 App。
// 要不要画由 utils/customApps/installed.ts 的 customAppOpenButton 判断；文案只用「打开」加 App 的名字，名字只当文本显示。
import React from 'react';
import { useOS } from '../../context/OSContext';
import { customAppOpenButton, useInstalledCustomApps } from '../../utils/customApps/installed';
import { tapArea } from '../chat/tapArea';

const CustomAppChatOpenButton: React.FC<{ origin: unknown }> = ({ origin }) => {
  const { openCustomApp } = useOS();
  const { apps } = useInstalledCustomApps();
  const button = customAppOpenButton(origin, apps);
  if (!button) return null;
  return (
    <button
      type="button"
      // 自带浅底和主题色字，深浅色白框下都看得清；放在卡片外面，卡片样式管不到它
      className="sully-chat-app-open mt-1 inline-flex max-w-full items-center rounded-full border border-slate-200/70 bg-white/80 px-2.5 py-0.5 text-[11px] font-medium leading-snug text-primary shadow-sm select-none active:opacity-70"
      onClick={(event) => {
        event.stopPropagation();
        openCustomApp(button.appId, { source: 'card', writeId: button.writeId });
      }}
    >
      {/* 点按范围只往下扩，上面是气泡 */}
      {tapArea('-mr-[100%] w-full min-w-full', 'h-8 -mt-[9px] -mb-[23px]')}
      <span className="min-w-0 truncate">打开{button.name}</span>
    </button>
  );
};

export default CustomAppChatOpenButton;
