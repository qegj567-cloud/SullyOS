// 用链接安装：粘贴安装链接或指纹，下载过审的包，交给应用管理的安装页。设计见 docs/custom-apps.md「安装的几条路」。
// 带着 ?install-app= 打开网页时也是这个弹窗，预先填好指纹、直接开始，之后的路完全一样。
// 撤销原因是审核人写的文字，经网络来，只当纯文本显示。
import React, { useEffect, useRef, useState } from 'react';
import Modal from '../os/Modal';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { CustomAppLinkError, fetchReviewedCustomAppPackage, parseCustomAppInstallInput } from '../../utils/customApps/installLink';
import { trackCustomAppLinkInstall, type CustomAppLinkEntry } from '../../utils/customAppAnalytics';
import type { CustomAppPackage } from '../../utils/customApps/types';

interface Props {
  entry: CustomAppLinkEntry;
  /** 启动参数带来的指纹：打开就开始下载。 */
  fingerprint?: string;
  onClose(): void;
  /** 下载到、核对过的包，进安装页。 */
  onPackage(pkg: CustomAppPackage): void;
}

const CustomAppLinkInstall: React.FC<Props> = ({ entry, fingerprint, onClose, onPackage }) => {
  const [text, setText] = useState(fingerprint ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; revokeReason?: string } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const start = async (input: string) => {
    const parsed = parseCustomAppInstallInput(input);
    if (!parsed) {
      trackCustomAppLinkInstall(entry, 'invalid-input');
      setError({ message: '链接无效' });
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      const pkg = await fetchReviewedCustomAppPackage(parsed, controller.signal);
      if (controller.signal.aborted) return;
      trackCustomAppLinkInstall(entry, 'review');
      onPackage(pkg);
    } catch (caught) {
      // 中止就是用户点了取消，那边已经记过
      if (controller.signal.aborted) return;
      const failure = caught instanceof CustomAppLinkError ? caught : null;
      trackCustomAppLinkInstall(entry, failure?.reason ?? 'download-failed');
      setError(failure ? { message: failure.message, revokeReason: failure.revokeReason } : { message: '下载失败，请稍后再试' });
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setBusy(false);
      }
    }
  };

  // 下载中关掉弹窗、或者离开了应用管理，就是取消：中止请求，这次不进安装页
  const abort = () => {
    if (!controllerRef.current) return;
    controllerRef.current.abort();
    controllerRef.current = null;
    trackCustomAppLinkInstall(entry, 'cancelled');
  };
  const close = () => { abort(); onClose(); };

  useEffect(() => {
    if (fingerprint) void start(fingerprint);
    return abort;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // 应用管理自己的返回在层级 20，弹窗盖在上面要先关它
  useLocalBackHandler(() => { close(); return true; }, 40, true);

  return (
    <Modal
      isOpen
      title="用链接安装"
      onClose={close}
      footer={<>
        <button onClick={close} className="flex-1 py-3 rounded-2xl bg-slate-100 text-sm font-bold text-slate-600 active:scale-[0.98] transition-transform">取消</button>
        <button
          onClick={() => void start(text)}
          disabled={busy || !text.trim()}
          className="flex-1 py-3 rounded-2xl bg-primary text-sm font-bold text-white active:scale-[0.98] transition-transform disabled:opacity-40"
        >
          {busy ? '正在下载…' : '下一步'}
        </button>
      </>}
    >
      <input
        value={text}
        onChange={(event) => { setText(event.target.value); setError(null); }}
        onKeyDown={(event) => { if (event.key === 'Enter' && !busy && text.trim()) void start(text); }}
        disabled={busy}
        autoFocus={!fingerprint}
        placeholder="安装链接或指纹"
        aria-label="安装链接或指纹"
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-primary disabled:opacity-60"
      />
      {error && (
        <div className="mt-3">
          <p className="text-xs font-bold text-red-500">{error.message}</p>
          {error.revokeReason?.trim() && (
            <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2">
              <p className="text-xs font-bold text-slate-500">撤销原因</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-xs text-slate-700">{error.revokeReason}</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

export default CustomAppLinkInstall;
