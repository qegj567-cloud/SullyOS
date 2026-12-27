import {validateScopedCss} from './scopedCss';

export interface ChatProfileAppearance { customCss: string }
export const PROFILE_SCOPE = /^\.chat-profile-[\w-]+\b/;
export const PROFILE_SELECTORS = [
    '.chat-profile-dialog', '.chat-profile-sheet', '.chat-profile-sky', '.chat-profile-tabs button[aria-selected="true"]',
    '.chat-profile-tabs button[data-tab="设定"]', '.chat-profile-scroll', '.chat-profile-current', '.chat-profile-portrait', '.chat-profile-identity h2', '.chat-profile-remark',
    '.chat-profile-thought', '.chat-profile-emotions', '.chat-profile-emotion-editor', '.chat-profile-page-heading', '.chat-profile-editor',
    '.chat-profile-memory', '.chat-profile-schedule', '.chat-profile-schedule li[aria-current="time"]', '.chat-profile-close',
    '.chat-profile-tabs', '.chat-profile-tab', '.chat-profile-identity', '.chat-profile-name', '.chat-profile-divider', '.chat-profile-caption',
    '.chat-profile-emotion', '.chat-profile-emotion-title', '.chat-profile-seal', '.chat-profile-emotion-desc', '.chat-profile-page-name', '.chat-profile-page-title',
    '.chat-profile-schedule-tools', '.chat-profile-schedule-item', '.chat-profile-schedule-time', '.chat-profile-schedule-title', '.chat-profile-schedule-badge',
    '.chat-profile-schedule-location', '.chat-profile-schedule-desc', '.chat-profile-empty', '.chat-profile-text-field', '.chat-profile-expand', '.chat-profile-text-dialog',
    '.chat-profile-tab-label', '.chat-profile-remark-label', '.chat-profile-thought-text', '.chat-profile-thought-editor', '.chat-profile-field', '.chat-profile-input', '.chat-profile-save', '.chat-profile-cancel',
    '.chat-profile-delete', '.chat-profile-hint', '.chat-profile-schedule-zone', '.chat-profile-schedule-settings', '.chat-profile-schedule-theater',
    '.chat-profile-text-header', '.chat-profile-text-title', '.chat-profile-text-input', '.chat-profile-text-done',
];
/** 名片各类名的中文说明，键不带点。登记新类名时在这里补一条，漏了 systemBeautyNames.test.ts 会失败。 */
const PROFILE_CLASS_LABELS: Record<string, string> = {
    'chat-profile-dialog': '角色名片弹窗', 'chat-profile-sheet': '名片卡面', 'chat-profile-sky': '名片背景装饰', 'chat-profile-scroll': '名片内容区', 'chat-profile-close': '名片关闭键',
    'chat-profile-tabs': '名片栏目栏', 'chat-profile-tab': '名片栏目按钮', 'chat-profile-current': '名片当前栏目', 'chat-profile-identity': '名片角色信息', 'chat-profile-portrait': '名片头像', 'chat-profile-name': '名片角色名',
    'chat-profile-remark': '名片备注', 'chat-profile-divider': '名片分隔装饰', 'chat-profile-caption': '名片小节说明', 'chat-profile-thought': '名片心声',
    'chat-profile-emotions': '名片情绪列表', 'chat-profile-emotion': '名片单条情绪', 'chat-profile-emotion-title': '名片情绪名称', 'chat-profile-seal': '名片情绪标记', 'chat-profile-emotion-desc': '名片情绪说明', 'chat-profile-emotion-editor': '名片情绪编辑框',
    'chat-profile-page-heading': '名片栏目头部', 'chat-profile-page-name': '名片栏目上方角色名', 'chat-profile-page-title': '名片栏目标题', 'chat-profile-editor': '名片设定栏目', 'chat-profile-memory': '名片对话校准键',
    'chat-profile-schedule': '名片日程栏目', 'chat-profile-schedule-tools': '名片日程工具行', 'chat-profile-schedule-item': '名片日程条目', 'chat-profile-schedule-time': '名片日程时间', 'chat-profile-schedule-title': '名片日程活动',
    'chat-profile-schedule-badge': '名片当前日程标记', 'chat-profile-schedule-location': '名片日程地点', 'chat-profile-schedule-desc': '名片日程描述', 'chat-profile-empty': '名片暂无日程提示',
    'chat-profile-text-field': '名片设定输入框', 'chat-profile-expand': '名片设定展开键', 'chat-profile-text-dialog': '名片设定全屏编辑窗',
    'chat-profile-tab-label': '名片栏目按钮文字', 'chat-profile-remark-label': '名片备注栏目名', 'chat-profile-thought-text': '名片心声正文', 'chat-profile-thought-editor': '名片心声编辑框', 'chat-profile-field': '名片编辑栏目',
    'chat-profile-input': '名片编辑输入框', 'chat-profile-save': '名片编辑保存键', 'chat-profile-cancel': '名片编辑取消键', 'chat-profile-delete': '名片编辑删除键', 'chat-profile-hint': '名片提示文字',
    'chat-profile-schedule-zone': '名片日程时区', 'chat-profile-schedule-settings': '名片日程设置键', 'chat-profile-schedule-theater': '名片小剧场按钮',
    'chat-profile-text-header': '名片全屏编辑窗头部', 'chat-profile-text-title': '名片全屏编辑窗标题', 'chat-profile-text-input': '名片全屏编辑窗输入框', 'chat-profile-text-done': '名片全屏编辑窗完成键',
};
/** 按类名查中文说明，带不带开头的点都可以；没有登记的类名返回 undefined。 */
export const describeProfileClass = (className: string): string | undefined => {
    const name = className.replace(/^\./, '');
    return Object.prototype.hasOwnProperty.call(PROFILE_CLASS_LABELS, name) ? PROFILE_CLASS_LABELS[name] : undefined;
};
export function validateProfileAppearance(value: unknown): ChatProfileAppearance {
    const css = (value as Partial<ChatProfileAppearance> | null)?.customCss;
    if (typeof css !== 'string' || css.length > 8 * 1024 * 1024 || /<\/?(?:style|script|html|iframe)\b/i.test(css)) throw Error('角色名片 CSS 无效');
    const check = validateScopedCss(css, PROFILE_SCOPE, '.chat-profile-*');
    if (!check.isValid) throw Error(check.errors.slice(0,3).join('；'));
    return {customCss:css};
}
