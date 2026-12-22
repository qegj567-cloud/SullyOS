import {trackEvent} from './analytics';

// Only code-owned enum values leave this boundary; never names, codes, CSS or IDs.
const events = {
  library: '打开装扮收藏', maker: '打开装扮制作器', import: '导入装扮完成',
  apply: '应用装扮完成', save: '保存装扮完成', share: '分享装扮',
  submit: '提交美化审核', update: '更新本机装扮完成',
} as const;
const categories = {
  chat:'聊天装扮', appearance:'桌面主题', whitebox:'白框', bubbles:'气泡',
  avatar:'头像框', background:'聊天背景', psyche:'心象', sound:'提示音',
  collaboration:'协同工作', schedule:'日程表', journal:'交换日记', outfit:'搭配',
  file:'文件', image:'图片', css:'CSS', code:'分享码', catalog:'公开装扮库', new:'首次投稿', revision:'更新投稿',
} as const;
export function trackBeauty(action: string, category: unknown) {
  if (!Object.prototype.hasOwnProperty.call(events, action) || typeof category !== 'string' || !Object.prototype.hasOwnProperty.call(categories, category)) return;
  trackEvent(events[action as keyof typeof events], {分类: categories[category as keyof typeof categories]});
}

export function trackWhiteboxSave(stage: 'start' | 'validation' | 'write') {
  if (stage === 'start') trackEvent('尝试保存白框预设');
  if (stage === 'validation') trackEvent('白框预设保存失败', {阶段: '检查草稿'});
  if (stage === 'write') trackEvent('白框预设保存失败', {阶段: '写入收藏'});
}
const pickActions = {start: '开始选择美化元素', use: '使用所选美化元素', copy: '复制美化元素给 AI', cancel: '取消选择美化元素'} as const;
export function trackElementPick(action: keyof typeof pickActions, editor: string) {
  const label = editor === 'whitebox' ? '白框' : editor === 'bubbles' ? '气泡' : editor === 'psyche' ? '心象' : null;
  if (label && Object.prototype.hasOwnProperty.call(pickActions, action)) trackEvent(pickActions[action], {编辑器: label});
}
export function trackBeautyInbox(action: 'open' | 'success' | 'failure') {
  if (action === 'open') trackEvent('打开美化作者收件箱');
  if (action === 'success' || action === 'failure') {
    trackEvent('拉取美化作者收件箱', {结果: action === 'success' ? '成功' : '失败'});
  }
}

export function trackBeautyWithdraw(result: 'success' | 'failure') {
  if (result === 'success' || result === 'failure') {
    trackEvent('撤回美化审核', {结果: result === 'success' ? '成功' : '失败'});
  }
}
