// 撤销审核的提示：打开一个审核被撤销、还没确认过的 App 时，在启动它的代码之前弹出。设计见 docs/custom-apps.md「审核」。
// 点外面关不掉：用户得在「继续作为未审 App 使用」和「导出数据并停用」里选一个，按返回就是不打开这个 App。
// 撤销原因是审核人写的文字，经网络来，只当纯文本显示。
// iOS 包只运行过审的 App（docs/ios-package.md），没有「继续作为未审 App 使用」，换成「返回」。
import React, { useState } from 'react';
import { CONFIRM_CANCEL_BUTTON_CLASS, ConfirmDialogCard, confirmButtonClass } from '../os/ConfirmDialog';
import { useModalOpenMarker } from '../../utils/modalOpenMarker';
import { shareOrDownloadBlob } from '../../utils/shareExport';
import { buildCustomAppDataExport } from '../../utils/customApps/dataExport';
import { setCustomAppDisabled } from '../../utils/customApps/installed';
import { acknowledgeCustomAppRevoke } from '../../utils/customApps/reviewList';
import { trackCustomAppRevokeNoticeAnswer } from '../../utils/customAppAnalytics';
import { packageHas } from '../../utils/iosPackage';
import type { InstalledCustomApp } from '../../utils/customApps/types';

interface Props {
  app: InstalledCustomApp;
  fingerprint: string;
  reason: string;
  /** 用户选了继续使用：App 照未审的规矩启动。 */
  onContinue(): void;
  /** 数据导出了、App 停用了：退出运行页。 */
  onStopped(): void;
  /** iOS 包里的「返回」：不打开这个 App。 */
  onBack(): void;
}

const CustomAppRevokedNotice: React.FC<Props> = ({ app, fingerprint, reason, onContinue, onStopped, onBack }) => {
  const canContinue = packageHas('unreviewedCustomApps');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useModalOpenMarker(true);

  const keepUsing = () => {
    acknowledgeCustomAppRevoke(fingerprint);
    trackCustomAppRevokeNoticeAnswer('continue');
    onContinue();
  };

  // 导出取消或失败时不停用，留在提示上：用户要的是先拿到数据再停
  const exportAndDisable = async () => {
    setBusy(true);
    setNote('');
    try {
      let saved: boolean;
      try {
        const { blob, fileName } = await buildCustomAppDataExport(app);
        saved = await shareOrDownloadBlob({ blob, fileName, preferDownloadOnWeb: true }) !== 'cancelled';
      } catch {
        trackCustomAppRevokeNoticeAnswer('export-failed');
        setNote('导出失败，App 未停用');
        return;
      }
      if (!saved) {
        trackCustomAppRevokeNoticeAnswer('export-cancelled');
        setNote('已取消导出，App 未停用');
        return;
      }
      try {
        await setCustomAppDisabled(app.id, true);
      } catch {
        trackCustomAppRevokeNoticeAnswer('disable-failed');
        setNote('数据已导出，停用失败，可在应用管理里停用');
        return;
      }
      trackCustomAppRevokeNoticeAnswer('exported');
      onStopped();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" className="absolute inset-0 z-40 flex items-center justify-center p-4 bg-black/40">
      <ConfirmDialogCard
        title={`「${app.manifest.name}」的审核已撤销`}
        variant="warning"
        actions={<>
          {canContinue
            ? <button onClick={keepUsing} disabled={busy} className={CONFIRM_CANCEL_BUTTON_CLASS}>继续作为未审 App 使用</button>
            : <button onClick={onBack} disabled={busy} className={CONFIRM_CANCEL_BUTTON_CLASS}>返回</button>}
          <button onClick={() => void exportAndDisable()} disabled={busy} className={confirmButtonClass('info')}>
            {busy ? '正在导出…' : '导出数据并停用'}
          </button>
        </>}
      >
        <p>{canContinue ? '请谨慎使用，或停止使用并导出数据。' : '此版本仅支持运行通过审核的应用，可以导出数据并停用。'}</p>
        {reason.trim() && (
          <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2">
            <p className="text-xs font-bold text-slate-500">撤销原因</p>
            <p className="mt-1 whitespace-pre-wrap break-words text-slate-700">{reason}</p>
          </div>
        )}
        {note && <p className="mt-3 text-xs font-bold text-red-600">{note}</p>}
      </ConfirmDialogCard>
    </div>
  );
};

export default CustomAppRevokedNotice;
