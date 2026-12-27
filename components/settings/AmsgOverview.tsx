import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ActiveMsg2GlobalConfig, CharacterGroup, CharacterProfile } from '../../types';
import { CaretRight } from '@phosphor-icons/react';
import AmsgCharacterList from './AmsgCharacterList';
import AmsgCapabilityTable from './AmsgCapabilityTable';
import { buildAmsgCapabilityRows, type AmsgCapabilityInput, type AmsgCapabilityRow } from '../../utils/amsgCapabilities';
import { isAmsg2EnabledForChar } from '../../utils/amsg2Tasks';
import { collectMcpFireServers } from '../../utils/mcpClient';
import { ActiveMsgClient } from '../../utils/activeMsgClient';
import { CLOUD_GEN_PURPOSES, CLOUD_GEN_SWITCHES, type CloudGenPurpose, type CloudGenSwitchKey } from '../../utils/cloudGen/types';
import { resolveCloudGenFeatureSwitches, type CloudGenFeatureSwitches } from '../../utils/cloudGen/settings';
import AmsgCloudGenSettings, { cloudGenSwitchId, SUB_ROW_CLASS, SUB_ROW_TITLE_CLASS } from './AmsgCloudGenSettings';
import Switch from '../os/Switch';
import { CARD_CAPTION_CLASS, CARD_CLASS, ROW_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';

type Props = {
  connected: boolean;
  active: boolean;
  enabled: boolean;
  /**
   * 后台任务（Worker 的定时触发）开着没有。null＝这台 Worker 读不到（旧版或没连上），开关不显示。
   * 关掉后定时主动消息、离开后消息、见面离开提醒的云端任务到点不发，即时对话照常；恢复后只补发晚到一小时以内的。
   */
  cronEnabled: boolean | null;
  instantEnabled: boolean;
  busy: boolean;
  instantBlockedReason: string | null;
  /** 能力表用的探测结果；即时对话被挡的短原因单独给，脚注里那句长的不适合进表格。 */
  worker: AmsgCapabilityInput['worker'];
  push: AmsgCapabilityInput['push'];
  instantCapabilityBlocked: string;
  /** 日程 / 人格模拟 / 梦境 / 见面 / 哔哔 / 查手机 / 记忆整理的云端生成开关（ActiveMsg2GlobalConfig.cloudGen） */
  cloudGen: ActiveMsg2GlobalConfig['cloudGen'];
  onChangeCloudGen: (key: CloudGenSwitchKey, patch: Partial<CloudGenFeatureSwitches>) => void;
  characters: CharacterProfile[];
  characterGroups: CharacterGroup[];
  onToggleEnabled: () => void;
  onToggleInstant: () => void;
  onToggleCron: () => void;
  onOpenMaintenance?: () => void;
  onOpenPush?: () => void;
  onConfigureCharacter?: (id: string) => void;
};

export default function AmsgOverview({ connected, active, enabled, cronEnabled, instantEnabled, busy, instantBlockedReason, worker, push, instantCapabilityBlocked, cloudGen, onChangeCloudGen, characters, characterGroups, onToggleEnabled, onToggleInstant, onToggleCron, onOpenMaintenance, onOpenPush, onConfigureCharacter }: Props) {
  const prefix = useId();
  const characterList = useRef<HTMLDivElement>(null);
  // MCP 存在 localStorage，换角色列表或回到总览时重读一次就够了。
  const mcpServers = useMemo(() => active ? collectMcpFireServers().length : 0, [active]);
  // 只读探测，和交任务时问的是同一份缓存。总开关暂停时不问（暂停期间不向 Worker 发请求）。
  // 旧 Worker 可能只认识其中几项，按功能各问各的；null = 还在问。
  const [cloudGenSupports, setCloudGenSupports] = useState<Partial<Record<CloudGenPurpose, AmsgCapabilityInput['cloudGenSupport']>> | null>(null);
  useEffect(() => {
    if (!active || !connected || !enabled || worker !== 'ok') return;
    let live = true;
    setCloudGenSupports(null);
    // 逐个问：第一次把 Worker 的答案取回来，后面几项读的是同一份，不会各发一次请求。
    (async () => {
      const entries: Array<[CloudGenPurpose, AmsgCapabilityInput['cloudGenSupport']]> = [];
      for (const purpose of CLOUD_GEN_PURPOSES) entries.push([purpose, await ActiveMsgClient.probeCloudGenSupportDetailed(purpose)]);
      return entries;
    })()
      .then(entries => { if (live) setCloudGenSupports(Object.fromEntries(entries)); })
      .catch(error => { console.warn('[AmsgOverview] 云端生成能力探测出错', error); if (live) setCloudGenSupports({}); });
    return () => { live = false; };
  }, [active, connected, enabled, worker]);
  const cloudGenSwitches = CLOUD_GEN_SWITCHES.map(row => ({ ...row, ...resolveCloudGenFeatureSwitches({ cloudGen }, row.key) }));
  const cloudGenOn = cloudGenSwitches.filter(item => item.enabled);
  // 开着的功能里有一项 Worker 不认识，这一行就提示更新。
  const cloudGenSupport = cloudGenSupports
    ? cloudGenOn.flatMap(item => item.purposes).map(purpose => cloudGenSupports[purpose] ?? 'unknown').find(outcome => outcome !== 'supported') ?? 'supported'
    : 'checking';
  const cloudGenNotify = cloudGenSwitches.some(item => item.enabled && item.notify);
  const cloudGenOnKeys = cloudGenOn.map(item => item.key);
  const capabilityRows = useMemo(() => buildAmsgCapabilityRows({
    enabled: connected && enabled, worker, push, cronPaused: cronEnabled === false, instantOn: instantEnabled, instantBlocked: instantCapabilityBlocked,
    cloudGenOn: cloudGenOnKeys, cloudGenNotify, cloudGenSupport,
    scheduleChars: characters.filter(isAmsg2EnabledForChar).length,
    awayChars: characters.filter(character => character.awayMessage?.enabled).length,
    dateChars: characters.filter(character => character.dateLeaveReminder?.enabled).length,
    mcpServers,
    // cloudGenOnKeys 每次渲染都是新数组，按内容比较。
  }), [connected, enabled, worker, push, cronEnabled, instantEnabled, instantCapabilityBlocked, cloudGenOnKeys.join(), cloudGenNotify, cloudGenSupport, characters, mcpServers]);
  const focusSwitch = (id: string) => {
    const target = document.getElementById(id);
    // 云端生成那几行的 id 在开关外面那层壳上
    const control = target?.matches('[role="switch"]') ? target : target?.querySelector<HTMLElement>('[role="switch"]');
    target?.scrollIntoView?.({ block: 'nearest' });
    control?.focus({ preventScroll: true });
  };
  // 红叉按原因去对应的开关或页面；其余按这一行自己的设置位置。
  const selectCapability = ({ id, cause }: AmsgCapabilityRow) => {
    const target = cause ?? id;
    if (target === 'master') focusSwitch(`${prefix}-master-switch`);
    else if (target === 'cron') focusSwitch(`${prefix}-cron-switch`);
    else if (target === 'worker') onOpenMaintenance?.();
    else if (target === 'push') onOpenPush?.();
    else if (target === 'instant') focusSwitch(cloudGenSwitchId(prefix, 'instant'));
    else if (target === 'cloudGen') focusSwitch(cloudGenSwitchId(prefix, 'schedule'));
    else if (target === 'schedule') characterList.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  };
  const paused = connected && !enabled;
  return <div className="flex flex-col gap-5">
    <div className="flex flex-col gap-3">
    <section aria-label="全局功能" data-amsg-overview-controls="" className={CARD_CLASS}>
      <div className={ROW_CLASS}>
        <h4 className={`${ROW_TITLE_CLASS} min-w-0 flex-1`}>主动消息 2.0 总开关</h4>
        <Switch size="sm" id={`${prefix}-master-switch`} aria-label="主动消息 2.0 总开关" aria-describedby={`${prefix}-master-description`} checked={connected && enabled} disabled={busy || !connected} onChange={() => onToggleEnabled()} />
      </div>
      {cronEnabled !== null && <section aria-labelledby={`${prefix}-cron-title`} className={SUB_ROW_CLASS}>
        <h4 id={`${prefix}-cron-title`} className={`${SUB_ROW_TITLE_CLASS} ${paused ? '!text-slate-500' : ''}`}>后台任务</h4>
        <Switch size="sm" id={`${prefix}-cron-switch`} aria-label="后台任务" aria-describedby={`${prefix}-cron-description`} checked={cronEnabled} disabled={busy || !connected || !enabled} onChange={() => onToggleCron()} />
      </section>}
    </section>
    <AmsgCloudGenSettings prefix={prefix} instantOn={instantEnabled} instantDisabled={busy || !connected || !enabled || (!instantEnabled && !!instantBlockedReason)} onToggleInstant={onToggleInstant}
      cloudGen={cloudGen} disabled={busy || !connected || !enabled} onChangeCloudGen={onChangeCloudGen} />
    {/* 暂停、未就绪的原因统一由下方能力表的红字说明，这里只留几句简介。 */}
    <div className={`${CARD_CAPTION_CLASS} !mt-0`}>
      <p id={`${prefix}-master-description`}>主动消息：由 TA 定时联系你。</p>
      <p>云端生成：由你的后台在云端生成内容，切到后台、锁屏也不会中断。</p>
      {cronEnabled !== null && <p id={`${prefix}-cron-description`}>后台任务：到点发送主动消息、离开后消息和见面提醒。</p>}
      <details className="group">
        <summary className="-my-1 inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1 font-semibold text-primary-text [&::-webkit-details-marker]:hidden">云端生成和主动消息有什么区别？<CaretRight size={14} aria-hidden="true" className="transition-transform group-open:rotate-90" /></summary>
        <div className="space-y-2 pb-1"><p>主动消息是由 TA 定时联系你；云端生成是将私聊回复、日程、人格模拟、梦境、见面回复、哔哔动态、查手机内容，以及记忆整理等原本在页面中完成的工作，改由你的后台完成。云端生成并非即时回复，模型等待时间与 API 费用不变。</p><p>云端生成属于 2.0，关闭 2.0 总开关后将一并暂停，恢复为本机生成。私聊的角色默认跟随此处的开关，可单独关闭；角色的主动消息开关独立设置。「完成时通知」决定对应内容生成完成时是否发送通知，不开启时返回应用后也可查看。</p><p>如仅需云端生成、不希望收到主动消息，可关闭后台任务。暂停期间到点的消息不会发送；重新开启后仅补发延迟一小时以内的，更早的作废，不会集中补发。</p><p>全局暂停会保留连接和角色选择，恢复后继续沿用。</p></div>
      </details>
    </div>
    </div>
    <AmsgCapabilityTable rows={capabilityRows} onSelect={selectCapability} />
    <div ref={characterList}><AmsgCharacterList characters={characters} groups={characterGroups} active={active && connected} onConfigure={onConfigureCharacter} /></div>
  </div>;
}
