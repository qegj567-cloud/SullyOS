/**
 * 云端生成按功能的开关（存在主动消息 2.0 全局配置的 `cloudGen` 上，随备份走）。
 * 缺省值见 CLOUD_GEN_PURPOSE_META。标了 silent 的后台整理用途都看「记忆整理」（`memory`）那一个，没有通知。
 */

import type { ActiveMsg2GlobalConfig } from '../../types';
import { CLOUD_GEN_PURPOSE_META, MEMORY_CLOUD_GEN_SWITCH, type CloudGenSwitchKey } from './types';

export interface CloudGenFeatureSwitches {
  /** 这个功能交不交云端生成。 */
  enabled: boolean;
  /** 云端生成完成时弹不弹通知。 */
  notify: boolean;
}

/** 从一份全局配置里取开关（同步，界面渲染用）。 */
export const resolveCloudGenFeatureSwitches = (
  config: Pick<ActiveMsg2GlobalConfig, 'cloudGen'> | null | undefined,
  key: CloudGenSwitchKey,
): CloudGenFeatureSwitches => {
  if (key === MEMORY_CLOUD_GEN_SWITCH || CLOUD_GEN_PURPOSE_META[key].silent) {
    return { enabled: config?.cloudGen?.[MEMORY_CLOUD_GEN_SWITCH]?.enabled ?? true, notify: false };
  }
  const saved = config?.cloudGen?.[key];
  return {
    enabled: saved?.enabled ?? true,
    notify: saved?.notify ?? CLOUD_GEN_PURPOSE_META[key].defaultNotify,
  };
};

/** 读当前保存的开关；配置读不出来时按缺省值。 */
export const getCloudGenFeatureSwitches = async (key: CloudGenSwitchKey): Promise<CloudGenFeatureSwitches> => {
  try {
    const { ActiveMsgStore } = await import('../activeMsgStore');
    return resolveCloudGenFeatureSwitches(await ActiveMsgStore.getGlobalConfig(), key);
  } catch (error) {
    console.warn(`[cloud-gen] 云端生成开关读取失败，${key} 按缺省值处理`, error);
    return resolveCloudGenFeatureSwitches(null, key);
  }
};
