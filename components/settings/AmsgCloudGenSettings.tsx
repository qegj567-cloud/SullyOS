import React, { useEffect, useState } from 'react';
import OsSwitch from '../os/Switch';
import type { ActiveMsg2GlobalConfig } from '../../types';
import { CLOUD_GEN_PURPOSE_META, CLOUD_GEN_VISIBLE_PURPOSES, type CloudGenPurpose } from '../../utils/cloudGen/types';
import { resolveCloudGenFeatureSwitches, type CloudGenFeatureSwitches } from '../../utils/cloudGen/settings';
import { isCloudGenHintOff, setCloudGenHintOff, subscribeCloudGenSheet } from '../../utils/cloudGen/hint';
import { CARD_CLASS, CARD_HEADER_CLASS, CARD_TITLE_CLASS, ROW_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';

export type CloudGenConfig = NonNullable<ActiveMsg2GlobalConfig['cloudGen']>;

/** 改一个功能的一个开关，其余功能原样带上：saveGlobalConfig 只做浅合并，`cloudGen` 得整份写回。 */
export const mergeCloudGenSwitch = (
  saved: ActiveMsg2GlobalConfig['cloudGen'],
  purpose: CloudGenPurpose,
  patch: Partial<CloudGenFeatureSwitches>,
): CloudGenConfig => ({ ...saved, [purpose]: { ...saved?.[purpose], ...patch } });

/** 在页面里定位开关用的 id（功能总览的能力表点行时跳过来）。 */
export const cloudGenSwitchId = (prefix: string, purpose: CloudGenPurpose | 'instant') =>
  purpose === 'instant' ? `${prefix}-instant-switch` : `${prefix}-cloud-gen-${purpose}-switch`;

type Props = {
  prefix: string;
  /** 私聊这一行就是原来的全局即时对话开关（instantChatEnabled）。 */
  instantOn: boolean;
  instantDisabled: boolean;
  onToggleInstant: () => void;
  cloudGen: ActiveMsg2GlobalConfig['cloudGen'];
  disabled: boolean;
  onChangeCloudGen: (purpose: CloudGenPurpose, patch: Partial<CloudGenFeatureSwitches>) => void;
};

// 全站开关不收 id，套一层带 id 的壳给能力表定位（AmsgOverview 的 focusSwitch 会找壳里的开关）。
// 从属于上一行的子开关（完成时通知、后台任务）：整行连同分隔线一起缩进，标题降一档颜色。
export const SUB_ROW_CLASS = 'ml-5 flex min-h-[48px] items-center gap-3 border-t border-slate-100 py-2.5';
export const SUB_ROW_TITLE_CLASS = 'min-w-0 flex-1 text-sm leading-5 text-slate-600';

const Switch = ({ id, label, checked, disabled, onClick }: { id?: string; label: string; checked: boolean; disabled: boolean; onClick: () => void }) =>
  <span id={id} className="inline-flex"><OsSwitch size="sm" checked={checked} aria-label={label} disabled={disabled} onChange={onClick} /></span>;

/**
 * 「云端生成」按功能的开关列表：私聊一个开关；日程、人格模拟、梦境、见面各有「云端生成」和「完成时通知」。
 * 功能关着时「完成时通知」置灰但保留原值，重新打开还是原来的选择。
 */
export default function AmsgCloudGenSettings({ prefix, instantOn, instantDisabled, onToggleInstant, cloudGen, disabled, onChangeCloudGen }: Props) {
  // 「本功能不再提醒」存在这台设备的 localStorage；说明页那边点了也会经 subscribeCloudGenSheet 通知过来。
  const [hintOff, setHintOff] = useState(() => CLOUD_GEN_VISIBLE_PURPOSES.filter(isCloudGenHintOff));
  useEffect(() => subscribeCloudGenSheet(() => setHintOff(CLOUD_GEN_VISIBLE_PURPOSES.filter(isCloudGenHintOff))), []);

  return <section aria-labelledby={`${prefix}-cloud-gen-title`} className={CARD_CLASS}>
    <div className={CARD_HEADER_CLASS}><h4 id={`${prefix}-cloud-gen-title`} className={CARD_TITLE_CLASS}>云端生成</h4></div>
    <div className={ROW_CLASS}>
      <h4 className={`${ROW_TITLE_CLASS} min-w-0 flex-1`}>私聊</h4>
      <Switch id={cloudGenSwitchId(prefix, 'instant')} label="私聊云端生成" checked={instantOn} disabled={instantDisabled} onClick={onToggleInstant} />
    </div>
    {CLOUD_GEN_VISIBLE_PURPOSES.map((purpose) => {
      const { label } = CLOUD_GEN_PURPOSE_META[purpose];
      const switches = resolveCloudGenFeatureSwitches({ cloudGen }, purpose);
      // 不包外层容器：行的分隔线靠 first: 判断，包一层每组第一行就丢了上分隔线。
      return <React.Fragment key={purpose}>
        <div className={ROW_CLASS}>
          <h4 className={`${ROW_TITLE_CLASS} min-w-0 flex-1`}>{label}</h4>
          <Switch id={cloudGenSwitchId(prefix, purpose)} label={`${label}云端生成`} checked={switches.enabled} disabled={disabled} onClick={() => onChangeCloudGen(purpose, { enabled: !switches.enabled })} />
        </div>
        <section aria-label={`${label}完成时通知`} className={SUB_ROW_CLASS}>
          <h4 className={SUB_ROW_TITLE_CLASS}>完成时通知</h4>
          <Switch label={`${label}完成时通知`} checked={switches.notify} disabled={disabled || !switches.enabled} onClick={() => onChangeCloudGen(purpose, { notify: !switches.notify })} />
        </section>
        {hintOff.includes(purpose) && <button type="button" className="mb-2 ml-5 block min-h-[36px] text-left text-xs font-semibold text-primary-text" onClick={() => setCloudGenHintOff(purpose, false)}>恢复云端生成提醒</button>}
      </React.Fragment>;
    })}
  </section>;
}
