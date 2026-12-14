import { trackEvent } from './analytics';
import { isSettingsShortcut, SETTINGS_SHORTCUTS, type SettingsShortcutId } from './floatingSettings';
import { readNavigationBallAppearance } from './navigationBallAppearance';

const outcomes = ['点击入口', '已显示', '面板载入失败', '关闭'] as const;
export function trackSettingsPanel(entry: SettingsShortcutId, outcome: typeof outcomes[number]) {
  if (isSettingsShortcut(entry) && outcomes.includes(outcome)) {
    trackEvent('悬浮球打开设置面板', { 面板: SETTINGS_SHORTCUTS[entry], 动作: outcome });
  }
}

/** 冷启动快照和十一号共用。仅区分是否自定义，不带色值或图片内容。 */
export function readBallAppearanceUsage() {
  const { color, image } = readNavigationBallAppearance();
  if (image) return color ? '改色加图' : '图片';
  return color ? '改色' : '默认';
}

const appearanceActions = ['改色', '传图', '移除图片', '恢复默认'] as const;
const appearanceResults = ['开始', '成功', '取消', '处理失败', '保存失败'] as const;
export function trackBallAppearance(action: typeof appearanceActions[number], result: typeof appearanceResults[number]) {
  const 动作 = appearanceActions.find(value => value === action);
  const 结果 = appearanceResults.find(value => value === result);
  if (!动作 || !结果) return;
  if (结果 === '处理失败' || 结果 === '保存失败') {
    trackEvent('更改悬浮球样式', { 动作, 结果: '失败', 原因: 结果 === '处理失败' ? '图片处理' : '本机保存' });
  } else {
    trackEvent('更改悬浮球样式', { 动作, 结果 });
  }
}
