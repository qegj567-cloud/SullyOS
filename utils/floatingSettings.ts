import { AppID } from '../types';

export const NAV_ENABLED_KEY = 'sully_navigation_ball_enabled_v1';
export const NAV_SLOTS_KEY = 'sully_navigation_ball_slots_v1';
export const NAV_APPEARANCE_KEY = 'sully_navigation_ball_appearance_v1';
export const SETTINGS_SHORTCUTS = {
  navigation: '悬浮球设置', appearance: '外观急救', backup: '备份与恢复', api: 'API 配置',
  audio: '语音与写歌', extensions: '扩展连接', amsg2: '主动消息 2.0',
  'chat-presets': '切换聊天 API 预设', vision: '独立识图', video: '视频理解',
  voice: '角色语音', stt: '语音识别', location: '真实定位',
} as const;
export type SettingsShortcutId = keyof typeof SETTINGS_SHORTCUTS;
export const settingsParent: Partial<Record<SettingsShortcutId, SettingsShortcutId>> = {
  'chat-presets': 'api', vision: 'api', video: 'api', voice: 'audio', stt: 'audio', location: 'extensions',
};
export const settingsShortcutSection = (id: SettingsShortcutId) => settingsParent[id] ?? id;
export function isSettingsShortcut(id?: string): id is SettingsShortcutId {
  return !!id && Object.hasOwn(SETTINGS_SHORTCUTS, id);
}

/** Device setting summary for cold-start statistics and Sully-11. Never return slot labels or target IDs. */
export function readFloatingSettingsUsage() {
  try {
    if (localStorage.getItem(NAV_ENABLED_KEY) !== '1') return '悬浮球关闭';
    const raw: unknown = JSON.parse(localStorage.getItem(NAV_SLOTS_KEY) || 'null');
    const configured = Array.isArray(raw) && raw.slice(0, 4).some(slot =>
      slot?.appId === AppID.Settings && typeof slot.entryId === 'string' && isSettingsShortcut(slot.entryId));
    return configured ? '已配置设置槽位' : '未配置设置槽位';
  } catch { return '读取失败'; }
}
