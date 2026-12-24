import React, { useEffect, useState } from 'react';
import { ApiSecretInput } from './ApiInput';
import ConfirmDialog from '../os/ConfirmDialog';
import Switch from '../os/Switch';
import { FIELD_CLASS, FIELD_HELP_CLASS, FIELD_LABEL_CLASS, ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { ActiveMsgStore } from '../../utils/activeMsgStore';
import { AMSG_GLOBAL_CONFIG_EVENT } from '../../utils/amsgGlobalGate';
import {
  fetchRelayUsage, getRelayDeploymentSource, hasRelayConsent, isRelayTokenWellFormed, RELAY_CONSENT_VERSION,
  type RelayProxyFeature, type RelayUsageResult, type RelayUsageWindow,
} from '../../utils/amsgRelay';
import { formatBytes } from '../../utils/format';
import { packageHas } from '../../utils/iosPackage';
import { isCustomProxyWorker } from '../../utils/proxyWorker';
import { trackRelayConsent, trackRelaySwitch } from '../../utils/proxyRelayAnalytics';
import type { ActiveMsg2GlobalConfig } from '../../types';

type RelaySwitch = 'amsg2' | RelayProxyFeature;

/** 非官方渠道不能用官方中转；判定前（checking）也先当不能用，免得开关闪一下可点。 */
export function useRelayDeployment(): 'checking' | 'official' | 'other' {
  const [deployment, setDeployment] = useState<'checking' | 'official' | 'other'>('checking');
  useEffect(() => {
    let cancelled = false;
    void getRelayDeploymentSource().then((source) => {
      if (!cancelled) setDeployment(source === 'official' ? 'official' : 'other');
    });
    return () => { cancelled = true; };
  }, []);
  return deployment;
}

const WARNING_CLASS = 'block text-xs leading-[18px] text-orange-700';

export const RelayUnofficialNotice: React.FC = () => (
  <span className={WARNING_CLASS}>为防止二改中修改过的逻辑产生未经认证的流量（可能会被判定为滥用），非官方版本不能使用官方中转。</span>
);

/**
 * 打开任意一项中转前的提醒，一次讲全所有功能，读过就不再弹（`relayConsentVersion`）。
 * 中转要在中间解开 TLS 才能转发，所以强制读 5 秒，确认后才存盘。
 */
export const RelayConsentDialog: React.FC<{ isOpen: boolean; onConfirm: () => void; onCancel: () => void }> = ({ isOpen, onConfirm, onCancel }) => {
  const cancel = () => { trackRelayConsent(false); onCancel(); };
  useLocalBackHandler(() => { cancel(); return true; }, 60, isOpen);
  // 只写这份构建有的功能，和下面的开关列表同一判断；去掉几项不算数据范围变大，不动 RELAY_CONSENT_VERSION
  const cookieApps = [packageHas('xiaohongshu') && '小红书', packageHas('neteaseMusic') && '网易云'].filter(Boolean).join('、');
  return (
    <ConfirmDialog
      isOpen={isOpen}
      title="打开大陆连接优化前请阅读"
      message={(
        // 共用弹窗的正文默认是小号浅灰字；这份提醒要逐条读完，字号、颜色都提一档，重点加粗
        <ul className="list-disc pl-5 space-y-2.5 text-left text-[15px] leading-relaxed font-medium text-slate-700">
          <li>已打开的功能，请求会先发送至<strong className="font-bold text-slate-900">维护者在美国的中转服务器</strong>，再转发至你的 Worker 或官方网络代理。</li>
          <li>中转过程需要解密，<strong className="font-bold text-slate-900">技术上可以看到经过的全部内容</strong>：主动消息 2.0 的聊天、提示词、API Key 和后端密钥；点单的 token 和订单；{cookieApps && `${cookieApps}的登录 Cookie；`}搜索词、链接，以及 Notion、飞书的密钥和笔记。中转<strong className="font-bold text-slate-900">不保存这些内容</strong>，也不会转发你的 IP。</li>
          <li>需先在 SullyOS 的 Discord 群中，使用<strong className="font-bold text-slate-900">已验证的账号</strong>发送 /中转令牌 领取令牌。中转<strong className="font-bold text-slate-900">仅按账号、按天记录流量和请求次数</strong>，保存 90 天，可随时查询。令牌 30 天未使用会失效，可随时重新领取。</li>
          <li>中转由<strong className="font-bold text-slate-900">维护者自费搭建</strong>，不保证一直可用，但会尽力维护。每一项均可单独关闭，关闭后恢复直连。</li>
          <li className="text-red-600 marker:text-red-600"><strong className="font-bold">中转只允许正常使用这些功能。恶意滥用会被禁止使用中转，严重的会被移出社区！</strong></li>
          <li>如介意，请勿打开。</li>
        </ul>
      )}
      confirmText="我已了解，打开"
      cancelText="暂不打开"
      variant="warning"
      confirmDelaySeconds={5}
      onConfirm={() => { trackRelayConsent(true); onConfirm(); }}
      onCancel={cancel}
    />
  );
};

const usageText = (usage: RelayUsageWindow) =>
  `上传 ${formatBytes(usage.up) || '0 B'} · 下载 ${formatBytes(usage.down) || '0 B'} · ${usage.requests} 次请求`;

/** 令牌输入框和近 30 天用量。打开面板、令牌变了各查一次，不轮询。 */
export const RelayTokenField: React.FC<{
  token?: string;
  onApply: (token: string) => void;
  /** 查不查用量：面板没显示、或 2.0 总开关暂停时不发请求 */
  queryUsage: boolean;
  /** 连其他联网功能的用量一起显示 */
  showProxyUsage?: boolean;
}> = ({ token, onApply, queryUsage, showProxyUsage }) => {
  const [usage, setUsage] = useState<RelayUsageResult | null>(null);
  const ready = isRelayTokenWellFormed(token);
  useEffect(() => {
    setUsage(null);
    if (!queryUsage || !ready || !token) return;
    let cancelled = false;
    // 稍等一下再查，免得边粘贴边发请求
    const timer = setTimeout(() => {
      void fetchRelayUsage(token).then((result) => { if (!cancelled) setUsage(result); });
    }, 600);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [queryUsage, ready, token]);
  return (
    <div>
      <span className={FIELD_LABEL_CLASS}>中转令牌</span>
      <ApiSecretInput
        value={token || ''}
        onApply={next => onApply(next.trim())}
        placeholder="在 Discord 群中发送 /中转令牌 领取"
        className={`${FIELD_CLASS} font-mono`}
      />
      {!ready ? (
        <span className={`${WARNING_CLASS} mt-1.5 mx-1`}>填写令牌后才会使用中转，当前仍为直连</span>
      ) : usage?.kind === 'ok' ? (
        <span className={`block ${FIELD_HELP_CLASS}`}>
          近 30 天：{usageText(usage.last30)}
          {showProxyUsage && usage.proxy ? <><br />其他功能：{usageText(usage.proxy)}</> : null}
        </span>
      ) : usage?.kind === 'invalid-token' ? (
        <span className={`${WARNING_CLASS} mt-1.5 mx-1`}>令牌无效或已过期，请在群中重新发送 /中转令牌</span>
      ) : usage?.kind === 'error' ? (
        <span className={`block ${FIELD_HELP_CLASS}`}>暂时无法查询用量</span>
      ) : null}
    </div>
  );
};

const ROWS: { id: RelaySwitch; label: string; help?: string; shown?: () => boolean }[] = [
  { id: 'amsg2', label: '主动消息 2.0' },
  { id: 'ordering', label: '瑞幸、麦当劳点单' },
  { id: 'xhs', label: '小红书', shown: () => packageHas('xiaohongshu') },
  { id: 'music', label: '网易云音乐', shown: () => packageHas('neteaseMusic') },
  { id: 'search', label: '搜索与笔记', help: '联网搜索、新闻、链接内容、Notion、飞书' },
];

/** 设置里的「大陆连接优化」：哪些功能走中转、共用的令牌。行为见 docs/amsg2-relay.md。 */
export default function RelaySettingsSection() {
  const deployment = useRelayDeployment();
  const [config, setConfig] = useState<ActiveMsg2GlobalConfig | null>(null);
  const [pending, setPending] = useState<RelaySwitch | null>(null);
  useEffect(() => {
    let alive = true;
    void ActiveMsgStore.getGlobalConfig().then((next) => { if (alive) setConfig(next); }).catch(() => {});
    // 2.0 的面板里也能开关中转、改令牌，存盘后这里跟着变
    const onChanged = (event: Event) => {
      const next = (event as CustomEvent<ActiveMsg2GlobalConfig>).detail;
      if (next) setConfig(next);
    };
    window.addEventListener(AMSG_GLOBAL_CONFIG_EVENT, onChanged);
    return () => { alive = false; window.removeEventListener(AMSG_GLOBAL_CONFIG_EVENT, onChanged); };
  }, []);

  const allowed = deployment === 'official';
  const isOn = (id: RelaySwitch) => allowed && Boolean(id === 'amsg2' ? config?.useRelay : config?.relayFeatures?.[id]);
  const rows = ROWS.filter(row => row.shown?.() ?? true);
  const anyOn = rows.some(row => isOn(row.id));

  const save = async (id: RelaySwitch, on: boolean, consented = false) => {
    // 按存盘的现值合并，别拿这里的快照盖掉另一处刚改的
    const current = await ActiveMsgStore.getGlobalConfig();
    setConfig(await ActiveMsgStore.saveGlobalConfig({
      ...(id === 'amsg2' ? { useRelay: on } : { relayFeatures: { ...current.relayFeatures, [id]: on } }),
      ...(consented ? { relayConsentVersion: RELAY_CONSENT_VERSION } : {}),
    }));
    trackRelaySwitch(id, on);
  };

  return <>
    <div className="space-y-4">
      <p className="text-xs leading-[18px] text-slate-500">适用于大陆网络无法连接或经常中断的情况，请求经维护者的中转服务器转发。</p>
      {deployment === 'other' ? <RelayUnofficialNotice /> : null}
      <div>
        {rows.map(row => (
          <div key={row.id} className={ROW_CLASS}>
            <div className="min-w-0 flex-1">
              <span className={ROW_TITLE_CLASS}>{row.label}</span>
              {row.help ? <span className={ROW_SUB_CLASS}>{row.help}</span> : null}
            </div>
            <Switch
              aria-label={row.label}
              checked={isOn(row.id)}
              disabled={!allowed || !config}
              onChange={(next) => {
                if (next && !hasRelayConsent(config)) setPending(row.id);
                else void save(row.id, next);
              }}
            />
          </div>
        ))}
      </div>
      {allowed && isCustomProxyWorker() && rows.some(row => row.id !== 'amsg2' && isOn(row.id)) ? (
        <span className={WARNING_CLASS}>已填写自定义网络代理，除主动消息 2.0 外的各项会直接连接你自己的代理，不经过中转。</span>
      ) : null}
      {anyOn ? (
        <RelayTokenField
          token={config?.relayToken}
          onApply={(relayToken) => { void ActiveMsgStore.saveGlobalConfig({ relayToken }).then(setConfig); }}
          queryUsage
          showProxyUsage
        />
      ) : null}
    </div>
    {/* 放在 space-y 容器外面：里面的外边距会把全屏遮罩顶下来一截 */}
    <RelayConsentDialog
      isOpen={pending !== null}
      onConfirm={() => { const id = pending!; setPending(null); void save(id, true, true); }}
      onCancel={() => setPending(null)}
    />
  </>;
}
