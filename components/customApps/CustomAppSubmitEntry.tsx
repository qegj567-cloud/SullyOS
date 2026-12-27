// 应用内送审的入口。协同工作的「App 制作」和应用市场都只用这一个组件：判断能不能送审、画入口、打开送审页。
// 能不能送审：iOS 包没有「App 制作」也不能导入包，手里没有可送审的包；自部署的站点仍去 Discord 送审，
// 送审凭证交给任意网址有被冒用的风险。不满足时什么都不画，服务端另按来源再拦一次（docs/custom-apps.md「在应用里送审」）。
import React, { Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { getRelayDeploymentSource } from '../../utils/amsgRelay';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import type { CustomAppSubmitEntryPoint } from '../../utils/customAppAnalytics';
import type { CustomAppPackage } from '../../utils/customApps/types';
import { packageHas } from '../../utils/iosPackage';

const CustomAppSubmitCenter = React.lazy(() => import('./CustomAppSubmitCenter'));

export const canSubmitCustomApps = async (): Promise<boolean> =>
  packageHas('customApps') && packageHas('customAppMaker') && await getRelayDeploymentSource() === 'official';

interface Props {
  /** 从哪进的，只用于统计。 */
  from: CustomAppSubmitEntryPoint;
  /** 打开后直接填好这个包；不传就打开「我的送审」。点入口时才取。 */
  getPackage?: () => CustomAppPackage;
  /** 送审页关掉之后；关掉时还没走完的操作有了结果，会再调一次。 */
  onClosed?: () => void;
  /** 画入口按钮，点按时调 open。 */
  children: (open: () => void) => React.ReactNode;
}

const CustomAppSubmitEntry: React.FC<Props> = ({ from, getPackage, onClosed, children }) => {
  const [allowed, setAllowed] = useState(false);
  const [opened, setOpened] = useState<{ pkg?: CustomAppPackage } | null>(null);
  const close = () => { setOpened(null); onClosed?.(); };
  useEffect(() => {
    let alive = true;
    void canSubmitCustomApps().then((ok) => { if (alive) setAllowed(ok); });
    return () => { alive = false; };
  }, []);
  // 送审页自己登记的在这之上（60）；它还在下载时，返回不能落到下面的页面
  useLocalBackHandler(() => { close(); return true; }, 59, opened !== null);
  if (!allowed) return null;
  return (
    <>
      {children(() => setOpened({ pkg: getPackage?.() }))}
      {/* 挂到前台应用的容器上：铺满应用区，也不沾入口所在页面的样式（协同窗口有自己的主题和自定义 CSS）。
          层级 40：压住应用自己（淡入动画让它自成一层），又低于提示条、通话横条和悬浮球；iOS 主屏幕网页版上这个容器不隔层，层级会直接和它们比 */}
      {opened && createPortal(
        <div className="absolute inset-0 isolate z-40">
          <Suspense fallback={<div className="grid h-full place-items-center bg-slate-50 text-sm text-slate-500">正在加载…</div>}>
            <CustomAppSubmitCenter from={from} initialPackage={opened.pkg} onClose={close} onLateChange={onClosed} />
          </Suspense>
        </div>,
        document.querySelector('[data-sully-foreground-app]') ?? document.body,
      )}
    </>
  );
};

export default CustomAppSubmitEntry;
