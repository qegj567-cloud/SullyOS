// 启动时发现上次有自定义 App 没正常退出（多半是把页面连同自己一起撑崩了），提示一次并给一键停用。
// 设计见 docs/custom-apps.md「生命周期和资源上限」。挂在外壳里，解锁后才挂载，所以数据库已经就绪。
// 平时只读一次 localStorage；只有真留了标记才查一次库，不给启动加读取。
import React, { useEffect, useRef, useState } from 'react';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { DB } from '../../utils/db';
import { takeCustomAppRunning, type RunningCustomApp } from '../../utils/customApps/running';
import { setCustomAppDisabled } from '../../utils/customApps/installed';
import { packageHas } from '../../utils/iosPackage';
import { trackCustomAppCrashNoticeShown } from '../../utils/customAppAnalytics';

const CustomAppCrashNotice: React.FC<{ blocked: boolean }> = ({ blocked }) => {
  const { addToast } = useOS();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const [crashed, setCrashed] = useState<(RunningCustomApp & { installed: boolean }) | null>(null);
  const checked = useRef(false);

  // 挂载时立刻取走标记：等到不被别的启动弹窗挡着再取的话，用户这期间打开的 App 会写一笔新的，被误报成崩溃。
  // 取的那一刻就读下标记，之后只是等锁确认没有别的页面在跑。
  useEffect(() => {
    // iOS 包不带自定义 App（docs/ios-package.md），跑不起来也就不会留下标记，不提示
    if (checked.current || !packageHas('customApps')) return;
    checked.current = true;
    void takeCustomAppRunning().then((marker) => {
      if (!marker) return;
      DB.getCustomApp(marker.id).then(
        (found) => setCrashed({ ...marker, installed: !!found }),
        () => setCrashed({ ...marker, installed: false }),
      );
    });
  }, []);

  useEffect(() => {
    if (blocked || !crashed) return;
    const { id, name, installed } = crashed;
    setCrashed(null);
    trackCustomAppCrashNoticeShown();
    void requestConfirm({
      title: `上次「${name}」没有正常退出`,
      message: '它可能占用了太多资源，连同页面一起崩溃了。',
      variant: installed ? 'warning' : 'info',
      confirmText: installed ? '停用这个 App' : '知道了',
      cancelText: installed ? '知道了' : '',
    }).then(async (confirmed) => {
      if (!confirmed || !installed) return;
      try {
        // 走共享列表，桌面图标当场消失
        await setCustomAppDisabled(id, true);
        addToast(`已停用「${name}」`, 'success');
      } catch {
        addToast('停用失败，请稍后再试', 'error');
      }
    });
  }, [blocked, crashed, requestConfirm, addToast]);

  return <>{confirmDialog}</>;
};

export default CustomAppCrashNotice;
