import { ApiInput, ApiTextarea } from './ApiInput';
import { ArrowsClockwise } from '@phosphor-icons/react';
import { CARD_CLASS, FIELD_CLASS, FIELD_HELP_CLASS, FIELD_LABEL_CLASS } from '../os/fieldStyles';
import { MODAL_DANGER_SOFT_BUTTON_CLASS, MODAL_PRIMARY_BUTTON_CLASS, MODAL_SECONDARY_BUTTON_CLASS } from '../os/Modal';
import React, { useEffect, useState } from 'react';
import SettingsDetailPage from './SettingsDetailPage';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { generateVapidKeyPair } from '../../utils/vapidGen';
import { loadPushVapid, savePushVapid, clearPushVapid } from '../../utils/pushVapid';
import { trackEvent } from '../../utils/analytics';
import { IS_PACKAGED_APP } from '../../utils/iosPackage';
import { DEVICE } from '../../utils/platformWording';

// 标签行右侧的「复制 / 显示」文字按钮；和标签对齐，所以抵掉标签的下边距。
const KEY_ACTION_CLASS = 'relative before:absolute before:-inset-x-1.5 before:-top-3.5 before:-bottom-1.5 mb-1.5 text-xs font-semibold hover:opacity-80';

interface PushVapidSettingsModalProps {
  open: boolean;
  onClose: () => void;
  addToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

/**
 * 推送凭据 (VAPID) 配置面板.
 *
 * 这对密钥是主动消息 2.0 Worker 签推送用的: 一键部署时自动沿用, 手动部署时照着填进
 * Worker env. 入口归于主动消息 2.0 的高级配置，不用本机副本判断原生通知状态.
 *
 * 私钥也存 localStorage 方便复制到 CF Worker env, 这里不当成一次性密钥处理.
 */
export const PushVapidSettingsModal: React.FC<PushVapidSettingsModalProps> = ({ open, onClose, addToast }) => {
  const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });

  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!open) return;
    const v = loadPushVapid();
    setPublicKey(v.vapidPublicKey);
    setPrivateKey(v.vapidPrivateKey);
    setShowPrivateKey(false);
  }, [open]);

  const persist = (pub: string, priv: string) => {
    savePushVapid({ vapidPublicKey: pub, vapidPrivateKey: priv });
  };

  const handleGenerate = async () => {
    const saved = loadPushVapid();
    const hasExisting = Boolean(
      publicKey.trim() || privateKey.trim() || saved.vapidPublicKey.trim() || saved.vapidPrivateKey.trim(),
    );
    if (hasExisting) {
      const ok = await requestConfirm({
        title: '重新生成 VAPID 密钥对？',
        message: '新密钥对会覆盖现有密钥并立即保存。重新部署 Worker 后，旧设备的推送订阅都会失效，需要重新开启推送。',
        confirmText: '确认重新生成',
        variant: 'warning',
      });
      if (!ok) return;
    }
    setGenerating(true);
    try {
      const kp = await generateVapidKeyPair();
      setPublicKey(kp.publicKey);
      setPrivateKey(kp.privateKey);
      persist(kp.publicKey, kp.privateKey);
      setShowPrivateKey(true);
      addToast('已生成新的 VAPID 密钥对', 'success');
      // 只报「这次生成成没成」。不带「之前配没配过」——那等于上报凭据配置状态。
      trackEvent('生成 VAPID 密钥对', { result: 'success' });
    } catch (e) {
      const err = e as { message?: string } | null;
      addToast(err?.message ?? '生成失败', 'error');
      // 只报「失败了」这一件事：报错原文可能带路径，留在 toast / console 里就够。
      trackEvent('生成 VAPID 密钥对', { result: 'error' });
    } finally {
      setGenerating(false);
    }
  };

  const handleClear = async () => {
    const ok = await requestConfirm({
      title: '清空 VAPID 密钥对？',
      message: '重新部署后的 Worker 将使用新的密钥对，旧设备的推送订阅需要重建。',
      confirmText: '确认清空',
      variant: 'danger',
    });
    if (!ok) {
      trackEvent('清空 VAPID 密钥对', { confirmed: false });
      return;
    }
    trackEvent('清空 VAPID 密钥对', { confirmed: true });
    clearPushVapid();
    setPublicKey('');
    setPrivateKey('');
    addToast('VAPID 已清空', 'success');
  };

  const handleCopyPublicKey = async () => {
    if (!publicKey) return;
    await navigator.clipboard.writeText(publicKey);
    addToast('公钥已复制', 'success');
    trackEvent('复制 VAPID 公钥');
  };

  const handleCopyPrivateKey = async () => {
    if (!privateKey) {
      addToast('私钥尚未生成', 'error');
      return;
    }
    await navigator.clipboard.writeText(privateKey);
    addToast('私钥已复制', 'success');
    trackEvent('复制 VAPID 私钥');
  };

  const handleCopyEnv = async () => {
    let pub = publicKey.trim();
    let priv = privateKey.trim();
    if (!pub || !priv) {
      await handleGenerate();
      const v = loadPushVapid();
      pub = v.vapidPublicKey;
      priv = v.vapidPrivateKey;
      if (!pub || !priv) return;
    }
    const lines = [
      `VAPID_PUBLIC_KEY=${pub}`,
      `VAPID_PRIVATE_KEY=${priv}`,
      `# 可选：`,
      `# VAPID_EMAIL=mailto:you@example.com`,
    ];
    await navigator.clipboard.writeText(lines.join('\n'));
    addToast('env 已复制（含真实密钥）', 'success');
    trackEvent('复制 Worker env 清单');
  };

  const handleSave = () => {
    persist(publicKey.trim(), privateKey.trim());
    addToast('推送凭据已保存', 'success');
    onClose();
  };

  const maskedPrivateKey = privateKey
    ? privateKey.slice(0, 4) + '•'.repeat(Math.max(8, privateKey.length - 8)) + privateKey.slice(-4)
    : '';

  return (
    <>
    <SettingsDetailPage
      isOpen={open}
      title="推送凭据 (VAPID)"
      onClose={onClose}
      /* 左上返回就是「不保存离开」，底部不再放「取消」，一个面板只留一个出口 */
      footer={
        <button type="button" onClick={handleSave} className={MODAL_PRIMARY_BUTTON_CLASS}>
          保存
        </button>
      }
    >
      <div className="space-y-4">

        {/* 说明放在白色卡片里：浅灰提示块在页面灰底上几乎看不出边界 */}
        <div className={`${CARD_CLASS} py-4 text-[13px] leading-5 text-slate-600`}>
          <p className="mb-2 font-semibold text-slate-700">部署与维护后端时使用</p>
          <p className="mb-2">一键部署会自动准备这对密钥。此处没有本机副本，不代表 App 的通知通道不可用。</p>
          <p>
            {IS_PACKAGED_APP ? '' : '浏览器'}订阅 push 用<b>公钥</b>; Worker 签名 push 用<b>私钥</b>.
            主动消息 2.0 部署 Worker 时<b>使用此密钥对</b> ——
            Worker 上的公钥与{IS_PACKAGED_APP ? '' : '浏览器'}订阅绑定的公钥不一致时, 推送会被拒绝 (403).
          </p>
          <p className="mt-1">
            生成或更改后, 你的 Cloudflare Worker 环境变量 (<code>VAPID_PUBLIC_KEY</code> + <code>VAPID_PRIVATE_KEY</code>) 也需同步更新, 否则签名校验会失败.
          </p>
        </div>

        {/* 公钥、私钥同在一张卡片里，输入框外不再套框 */}
        <div className={`${CARD_CLASS} space-y-4 py-5`}>
          <div>
            <div className="flex items-center justify-between">
              <label className={FIELD_LABEL_CLASS}>VAPID 公钥</label>
              {publicKey && (
                <button type="button" onClick={() => void handleCopyPublicKey()} className={`${KEY_ACTION_CLASS} text-primary-text`}>
                  复制
                </button>
              )}
            </div>
            <ApiInput
              type="text"
              value={publicKey}
              onChange={(e) => setPublicKey(e.target.value)}
              placeholder="BA…（点击下方「生成新密钥对」自动生成）"
              className={`${FIELD_CLASS} font-mono`}
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className={FIELD_LABEL_CLASS}>VAPID 私钥</label>
              {privateKey && (
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setShowPrivateKey((s) => !s)} className={`${KEY_ACTION_CLASS} text-slate-500`}>
                    {showPrivateKey ? '隐藏' : '显示'}
                  </button>
                  <button type="button" onClick={() => void handleCopyPrivateKey()} className={`${KEY_ACTION_CLASS} text-primary-text`}>
                    复制
                  </button>
                </div>
              )}
            </div>
            {showPrivateKey ? (
              <ApiTextarea
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                rows={3}
                placeholder="点击下方「生成新密钥对」自动生成"
                className={`${FIELD_CLASS} font-mono resize-none leading-relaxed`}
              />
            ) : (
              <div className="w-full min-h-[44px] rounded-2xl bg-white px-4 py-2.5 text-sm font-mono text-slate-500 shadow-sm ring-1 ring-slate-200 select-none break-all">
                {maskedPrivateKey || '尚未生成'}
              </div>
            )}
            <p className={FIELD_HELP_CLASS}>
              私钥保存在当前{DEVICE}{IS_PACKAGED_APP ? '上' : '中'}，方便部署或更新 Worker 时随时复制。
            </p>
          </div>
          {/* 次要按钮的 slate-100 底和页面底色几乎一样，放在卡片白底上才看得出是按钮 */}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void handleGenerate()} disabled={generating} className={MODAL_PRIMARY_BUTTON_CLASS}>
              {generating ? '生成中…' : publicKey ? <><ArrowsClockwise size={16} weight="bold" />重新生成密钥对</> : '生成新密钥对'}
            </button>
            <button type="button" onClick={() => void handleCopyEnv()} disabled={generating} className={MODAL_SECONDARY_BUTTON_CLASS}>
              复制 env 清单
            </button>
          </div>
        </div>

        {(publicKey || privateKey) && (
          <button type="button" onClick={() => void handleClear()} className={MODAL_DANGER_SOFT_BUTTON_CLASS}>
            清空 VAPID（重新部署后需重建推送订阅）
          </button>
        )}
      </div>
    </SettingsDetailPage>
    {confirmDialog}
    </>
  );
};
