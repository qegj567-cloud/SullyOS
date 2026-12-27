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

/** 只在内置白框应用成功后调用。作品名、来源和编号均不作为事件参数。 */
export function trackBuiltinWhiteboxApplied(id: unknown) {
  switch (id) {
    case 'builtin-silver-halo': trackEvent('应用内置银晕白框'); break;
    case 'builtin-snow-knit': trackEvent('应用内置黑猫织雪白框'); break;
  }
}

export function trackWhiteboxSave(stage: 'start' | 'validation' | 'write') {
  if (stage === 'start') trackEvent('尝试保存白框预设');
  if (stage === 'validation') trackEvent('白框预设保存失败', {阶段: '检查草稿'});
  if (stage === 'write') trackEvent('白框预设保存失败', {阶段: '写入收藏'});
}
const pickActions = {start: '开始选择美化元素', use: '使用所选美化元素', copy: '复制美化元素给 AI', cancel: '取消选择美化元素'} as const;
const pickEditors = {whitebox: '白框', bubbles: '气泡', psyche: '心象', profile: '角色名片', schedule: '日程卡', journal: '交换日记', widgets: '组件样式', system: '系统样式'} as const;
/** unnamed 只随使用和取消上报：这一次有没有点到过没有可用名称的元素，用来看名单还缺多少。 */
export function trackElementPick(action: keyof typeof pickActions, editor: string, unnamed = false) {
  const label = Object.prototype.hasOwnProperty.call(pickEditors, editor) ? pickEditors[editor as keyof typeof pickEditors] : null;
  if (!label || !Object.prototype.hasOwnProperty.call(pickActions, action)) return;
  trackEvent(pickActions[action], action === 'use' || action === 'cancel' ? {编辑器: label, 遇到无名称元素: unnamed === true ? '是' : '否'} : {编辑器: label});
}
export function trackElementPickFailure(reason: 'load' | 'deleted') {
  if (reason === 'load' || reason === 'deleted') trackEvent('美化元素选择失败', {原因: reason === 'load' ? '加载失败' : '原聊天已删除'});
}
const rejectReasons = {invalid: '校验未通过', loaded: '复核未通过'} as const;
/** 系统样式没能应用到界面上。不带具体规则和 CSS。 */
export function trackSystemStyleRejected(reason: keyof typeof rejectReasons) {
  if (Object.prototype.hasOwnProperty.call(rejectReasons, reason)) trackEvent('系统样式未生效', {原因: rejectReasons[reason]});
}
const importedCssCategories = {
  whitebox: '白框', bubbles: '气泡', avatar: '头像框', background: '聊天背景', psyche: '心象', profile: '角色名片',
  collaboration: '协同工作', date: '见面界面', story: '剧情界面', schedule: '日程表', journal: '交换日记', widgets: '组件样式',
} as const;
/** 导入别人的作品时，样式没通过检查而被拒绝。不带选择器和 CSS。 */
export function trackBeautyImportRejected(category: string) {
  if (Object.prototype.hasOwnProperty.call(importedCssCategories, category)) trackEvent('美化导入被拒', {分类: importedCssCategories[category as keyof typeof importedCssCategories]});
}
/** 导入的作品含 @import 时的询问结果。不带域名。 */
export function trackBeautyRemoteStyle(allowed: boolean) {
  if (typeof allowed === 'boolean') trackEvent('询问加载外部样式', {结果: allowed ? '允许' : '取消'});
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
