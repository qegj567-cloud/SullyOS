/**
 * 系统界面（桌面、底栏、状态栏、悬浮球、锁屏等）里可供美化定位的稳定类名：分组清单、中文说明和作用域。
 * 命名规则和各界面的覆盖范围见 docs/system-beauty-names.md。聊天里的名字在 chatWhitebox.ts，角色名片的在 chatProfileAppearance.ts。
 *
 * 这里的名字写进过用户的作品后就不能改名或删除，只能新增（beautyNamesSnapshot.ts 有一份快照）；类名本身不带样式。
 */
import { LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS } from './launcherWidgetCss';

const classNamesOf = (selectors: readonly string[]) => [...new Set(selectors.flatMap(selector => selector.match(/\.[\w-]+/g) || []))];

/** 分组清单，形状和 WHITEBOX_SELECTOR_GROUPS 相同，每条都是单个类名。 */
export const SYSTEM_SELECTOR_GROUPS: ReadonlyArray<{ label: string; selectors: readonly string[] }> = [
    {
        label: '桌面整体、页面与网格',
        selectors: ['.launcher-desktop', '.launcher-pages', '.launcher-page', '.launcher-grid', '.launcher-cell', '.launcher-cell-app',
            '.sully-launcher-glow', '.sully-launcher-sticker', '.sully-launcher-dots', '.sully-launcher-dot'],
    },
    {
        label: '应用图标（桌面与底栏共用）',
        selectors: ['.sully-app-icon', '.sully-app-icon-tile', '.sully-app-icon-image', '.sully-app-icon-glyph', '.sully-app-icon-label', '.sully-app-icon-badge'],
    },
    { label: '底栏', selectors: ['.sully-dock-area', '.sully-dock', '.sully-dock-item'] },
    {
        label: '桌面组件的占格与组件内部',
        selectors: ['.launcher-widget-slot', '.launcher-widget-face', '.launcher-widget-placeholder',
            ...classNamesOf(LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS.flatMap(group => [...group.selectors]))],
    },
    {
        label: '整理模式',
        selectors: ['.launcher-editing', '.launcher-edit-bar', '.launcher-edit-button', '.launcher-edit-item', '.launcher-widget-remove',
            '.launcher-drag-ghost', '.launcher-drop-slot', '.launcher-drop-preview', '.launcher-dock-drop'],
    },
    {
        label: '其他桌面形态（仅整体）与其组件页',
        selectors: ['.special-home-pages', '.special-home-front', '.homely-desktop', '.sully-launcher-companion', '.sully-launcher-mobilegame', '.sully-launcher-tamagotchi',
            '.special-widget-board', '.widget-horizon', '.special-board-tools'],
    },
    { label: '壁纸', selectors: ['.sully-shell-wallpaper', '.sully-shell-wash'] },
    {
        label: '状态栏',
        selectors: ['.sully-statusbar', '.sully-statusbar-time', '.sully-statusbar-icons', '.sully-statusbar-model', '.sully-statusbar-signal',
            '.sully-statusbar-battery', '.sully-statusbar-battery-value', '.sully-statusbar-battery-icon', '.sully-statusbar-battery-level', '.sully-statusbar-charging',
            '.sully-statusbar-model-badge', '.sully-statusbar-error'],
    },
    {
        label: '悬浮球与快捷导航面板',
        selectors: ['.navigation-ball', '.navigation-ball-toggle', '.navigation-ball-face', '.navigation-ball-panel', '.sully-nav-ball-item',
            '.navigation-ball-action-icon', '.sully-nav-ball-label', '.navigation-ball-target-kind'],
    },
    {
        label: '迷你播放器',
        selectors: ['.sully-floating-ball', ...['ball', 'panel', 'handle', 'cover', 'title', 'subtitle', 'action', 'state', 'progress'].map(part => `.sully-mini-player-${part}`)],
    },
    {
        label: '锁屏',
        selectors: ['.sully-lockscreen', ...['overlay', 'time', 'subtitle', 'notice', 'notice-icon', 'notice-title', 'notice-time', 'notice-desc', 'hint'].map(part => `.sully-lockscreen-${part}`),
            '.companion-themed-lock'],
    },
    { label: '确认弹窗', selectors: ['.sully-confirm', '.sully-confirm-title', '.sully-confirm-desc', '.sully-confirm-actions', '.sully-confirm-action', '.sully-confirm-cancel'] },
    {
        label: '群聊列表',
        selectors: ['.sully-group-list', ...['header', 'header-top', 'header-row', 'back', 'title', 'create', 'item', 'avatar', 'name', 'note', 'empty'].map(part => `.sully-group-list-${part}`)],
    },
];

/** 每个登记类名的中文说明，键不带点。登记新类名时在这里补一条，漏了 systemBeautyNames.test.ts 会失败。 */
const SYSTEM_CLASS_LABELS: Record<string, string> = {
    'launcher-desktop': '桌面', 'launcher-pages': '桌面翻页区', 'launcher-page': '桌面单页', 'launcher-grid': '桌面网格', 'launcher-cell': '桌面格子', 'launcher-cell-app': '应用图标所在格子',
    'sully-launcher-glow': '桌面背景光斑', 'sully-launcher-sticker': '桌面贴纸', 'sully-launcher-dots': '桌面页码栏', 'sully-launcher-dot': '桌面页码圆点',
    'sully-app-icon': '应用图标与名称整体', 'sully-app-icon-tile': '应用图标底板', 'sully-app-icon-image': '应用图标图片', 'sully-app-icon-glyph': '应用图标内置图案', 'sully-app-icon-label': '应用名称', 'sully-app-icon-badge': '应用未读角标',
    'sully-dock-area': '底栏所在区域', 'sully-dock': '底栏', 'sully-dock-item': '底栏图标位',
    'launcher-widget-slot': '组件占用的格子', 'launcher-widget-face': '组件外框', 'launcher-widget-placeholder': '组件无法显示提示',
    'sully-widget': '桌面组件', 'sully-widget-card': '组件卡片', 'sully-widget-template': '模板组件外框', 'sully-widget-header': '组件头部', 'sully-widget-avatar': '组件头像', 'sully-widget-badge': '组件角标',
    'sully-widget-title': '组件标题', 'sully-widget-text': '组件正文', 'sully-widget-time': '组件时间', 'sully-widget-emoji': '组件表情', 'sully-widget-meta': '组件附加信息', 'sully-widget-label': '组件栏目名',
    'sully-widget-value': '组件数值', 'sully-widget-row': '组件条目', 'sully-widget-placeholder': '组件暂无内容提示', 'sully-widget-glyph': '组件图标',
    'launcher-editing': '整理中的桌面', 'launcher-edit-bar': '整理模式顶栏', 'launcher-edit-button': '整理模式按钮', 'launcher-edit-item': '整理中的图标与组件', 'launcher-widget-remove': '组件删除键',
    'launcher-drag-ghost': '拖动中的图标或组件', 'launcher-drop-slot': '拖动落点所在格子', 'launcher-drop-preview': '拖动落点提示框', 'launcher-dock-drop': '可放入图标的底栏',
    'special-home-pages': '特殊桌面与组件页整体', 'special-home-front': '特殊桌面首页', 'homely-desktop': '居家桌面', 'sully-launcher-companion': '陪伴桌面', 'sully-launcher-mobilegame': '手游桌面', 'sully-launcher-tamagotchi': '电子宠物桌面',
    'special-widget-board': '特殊桌面的组件页', 'widget-horizon': '组件页背景', 'special-board-tools': '组件页工具栏',
    'sully-shell-wallpaper': '壁纸', 'sully-shell-wash': '壁纸遮罩',
    'sully-statusbar': '状态栏', 'sully-statusbar-time': '状态栏时间', 'sully-statusbar-icons': '状态栏右侧图标区', 'sully-statusbar-model': '自定义 App 生成中图标', 'sully-statusbar-signal': '信号图标',
    'sully-statusbar-battery': '电量整体', 'sully-statusbar-battery-value': '电量数字', 'sully-statusbar-battery-icon': '电池图标', 'sully-statusbar-battery-level': '电池电量填充', 'sully-statusbar-charging': '充电标记',
    'sully-statusbar-model-badge': '自定义 App 生成中图标（状态栏隐藏时）', 'sully-statusbar-error': '查看报错按钮',
    'navigation-ball': '悬浮球与面板整体', 'navigation-ball-toggle': '悬浮球', 'navigation-ball-face': '悬浮球图案', 'navigation-ball-panel': '快捷导航面板', 'sully-nav-ball-item': '快捷导航按钮',
    'navigation-ball-action-icon': '快捷导航图标', 'sully-nav-ball-label': '快捷导航名称', 'navigation-ball-target-kind': '快捷导航目标说明',
    'sully-floating-ball': '迷你播放器整体', 'sully-mini-player-ball': '收起的迷你播放器', 'sully-mini-player-panel': '展开的迷你播放器', 'sully-mini-player-handle': '播放器拖动条', 'sully-mini-player-cover': '播放器封面',
    'sully-mini-player-title': '播放器歌名', 'sully-mini-player-subtitle': '播放器歌手', 'sully-mini-player-action': '播放器按钮', 'sully-mini-player-state': '播放状态图标', 'sully-mini-player-progress': '播放进度条',
    'sully-lockscreen': '锁屏', 'sully-lockscreen-overlay': '锁屏遮罩', 'sully-lockscreen-time': '锁屏时间', 'sully-lockscreen-subtitle': '锁屏时间下方文字', 'sully-lockscreen-notice': '锁屏消息提醒',
    'sully-lockscreen-notice-icon': '锁屏提醒图标', 'sully-lockscreen-notice-title': '锁屏提醒发送人', 'sully-lockscreen-notice-time': '锁屏提醒时间', 'sully-lockscreen-notice-desc': '锁屏提醒内容', 'sully-lockscreen-hint': '锁屏解锁提示',
    'companion-themed-lock': '陪伴主题锁屏',
    'sully-confirm': '确认弹窗', 'sully-confirm-title': '确认弹窗标题', 'sully-confirm-desc': '确认弹窗正文', 'sully-confirm-actions': '确认弹窗按钮区', 'sully-confirm-action': '确认弹窗确认键', 'sully-confirm-cancel': '确认弹窗取消键',
    'sully-group-list': '群聊列表页', 'sully-group-list-header': '群聊列表顶栏', 'sully-group-list-header-top': '群聊列表顶栏上方留白', 'sully-group-list-header-row': '群聊列表顶栏内容行', 'sully-group-list-back': '群聊列表返回键',
    'sully-group-list-title': '群聊列表页标题', 'sully-group-list-create': '创建群聊按钮', 'sully-group-list-item': '群聊条目', 'sully-group-list-avatar': '群聊头像', 'sully-group-list-name': '群聊名称', 'sully-group-list-note': '群聊成员数', 'sully-group-list-empty': '暂无群聊提示',
};

/** 按类名查中文说明，带不带开头的点都可以；没有登记的类名返回 undefined。 */
export const describeSystemClass = (className: string): string | undefined => {
    const name = className.replace(/^\./, '');
    return Object.prototype.hasOwnProperty.call(SYSTEM_CLASS_LABELS, name) ? SYSTEM_CLASS_LABELS[name] : undefined;
};

/**
 * 系统样式的选择器必须以清单里的某个类名开头，后面可以接属性、伪类和后代。
 * 名字后面接反斜杠或非 ASCII 字符也不算：`.sully-statusbar\-hidden` 解开转义就是另一个类名。
 * 按完整名字匹配而不是按前缀：sully-statusbar-hidden / -compact 是挂在 <html> 上的状态类，以它们开头等于选中整个页面。
 */
export const SYSTEM_SCOPE_REGEX = new RegExp(`^\\.(?:${classNamesOf(SYSTEM_SELECTOR_GROUPS.flatMap(group => [...group.selectors])).map(name => name.slice(1)).join('|')})(?![\\w\\\\\\u0080-\\uFFFF-])`);
export const SYSTEM_SCOPE_HINT = '系统界面可用类名（如 .launcher-desktop / .sully-app-icon / .sully-dock / .sully-statusbar）';
