import { trackEvent } from './analytics';
import { isSettingsShortcut, SETTINGS_SHORTCUTS, type SettingsShortcutId } from './floatingSettings';

const outcomes = ['点击入口', '已显示', '面板载入失败', '关闭'] as const;
export function trackSettingsPanel(entry: SettingsShortcutId, outcome: typeof outcomes[number]) {
  if (isSettingsShortcut(entry) && outcomes.includes(outcome)) {
    trackEvent('悬浮球打开设置面板', { 面板: SETTINGS_SHORTCUTS[entry], 动作: outcome });
  }
}
