import {SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS} from './scheduleAppearance';
import {BUBBLE_HOOKS,VOICE_HOOKS} from './bubbleCss';
import type {Toast} from '../types';
import {packageHas} from './iosPackage';
export const PSYCHE_SELECTOR_GROUPS = [{
  label: '心象卡全部结构',
  selectors: ['.sully-psyche', '.sully-psyche-card', '.sully-psyche-title', '.sully-psyche-subtitle', '.sully-psyche-status', '.sully-psyche-preview', '.sully-psyche-body',
    '.sully-psyche-parallel', '.sully-psyche-parallel-pair', '.sully-psyche-parallel-original', '.sully-psyche-parallel-translation',
    '.sully-psyche-translation-tools', '.sully-psyche-view-switch', '.sully-psyche-translation-error'],
}, {
  label: '心象操作键与操作菜单（菜单是独立弹窗，选择器前不加卡片）',
  selectors: ['.sully-psyche-actions-button', '.sully-psyche-actions', '.sully-psyche-actions-title', '.sully-psyche-actions-item', '.sully-psyche-actions-cancel'],
}] as const;


const replySelectors = ['.sully-chat-reply', '.sully-chat-reply-name', '.sully-chat-reply-text'];

export const BUBBLE_SELECTOR_GROUPS = [
  {
    label: '两侧气泡',
    selectors: BUBBLE_HOOKS,
  },
  {
    label: '语音条',
    selectors: VOICE_HOOKS,
  },
  {
    label: '引用的外框、姓名与原文',
    selectors: replySelectors.flatMap(hook => [`.sully-bubble-ai ${hook}`, `.sully-bubble-user ${hook}`]),
  },
] as const;

/**
 * 各种消息卡片共用的内部部件，类名是 sully-chat-card-<部件>，靠卡片整体的 data-card-kind 区分是哪种卡片。部件本身不带样式。
 * 每个部件该标在哪种信息上，见 docs/chat-decoration.md「卡片内部部件」。
 */
export const CHAT_CARD_PARTS = {
  header:'卡片头部', body:'卡片中部', footer:'卡片底部', label:'卡片栏目名', title:'卡片标题', subtitle:'卡片副标题',
  desc:'卡片描述', quote:'卡片引文', item:'卡片条目', time:'卡片时间', value:'卡片数值', price:'卡片价格', badge:'卡片角标',
  icon:'卡片图标', avatar:'卡片头像', cover:'卡片封面图片', note:'卡片补充说明', source:'卡片来源标记', action:'卡片按钮',
} as const;

/** 「＋」面板功能按钮上 data-chat-action 的取值与对应功能，私聊和群聊共用。源码里的取值由 chatWhitebox.test.ts 核对。 */
export const CHAT_ACTIONS = {
  collaboration:'协同工作', meetup:'见面', transfer:'转账', 'red-packet':'红包', poke:'戳一戳', image:'相册', games:'小游戏', settings:'设置', reroll:'重新生成',
  schedule:'日程与情绪', 'away-message':'离开后消息', 'active-message':'主动消息', mcd:'麦当劳', luckin:'瑞一杯', html:'HTML 模式', thinking:'展示思考',
  decoration:'聊天装扮', archive:'记忆归档', 'memory-link':'对话校准', favorites:'收藏', records:'聊天记录管理', voice:'发语音',
} as const;

/**
 * 聊天里各种弹窗共用的内部部件，类名是 sully-chat-dialog-<部件>，靠弹窗整体与遮罩上的 data-chat-dialog 区分是哪个弹窗。部件本身不带样式。
 * 每个部件该标在什么上，见 docs/chat-decoration.md「弹窗与提示条」。
 */
export const CHAT_DIALOG_PARTS = {
  backdrop:'弹窗遮罩', header:'弹窗头部', title:'弹窗标题', subtitle:'弹窗副标题', close:'弹窗关闭键', body:'弹窗内容区', footer:'弹窗底部按钮区',
  section:'弹窗分组', 'section-header':'弹窗分组标题行', 'section-title':'弹窗分组标题', 'section-desc':'弹窗分组说明', label:'弹窗栏目名', desc:'弹窗正文', note:'弹窗补充说明', callout:'弹窗提示块',
  item:'弹窗条目', 'item-title':'弹窗条目名称', 'item-desc':'弹窗条目说明', icon:'弹窗图标', avatar:'弹窗头像', image:'弹窗图片', badge:'弹窗标签', value:'弹窗数值', time:'弹窗时间',
  input:'弹窗输入框', 'input-wrap':'弹窗输入框外框', switch:'弹窗开关', slider:'弹窗滑杆', choice:'弹窗选项', 'choice-group':'弹窗选项轨道', check:'弹窗勾选标记',
  primary:'弹窗主按钮', secondary:'弹窗次要按钮', danger:'弹窗危险按钮', action:'弹窗小按钮',
} as const;

/** data-chat-dialog 的取值与对应弹窗，私聊和群聊共用。源码里的取值由 chatWhitebox.test.ts 核对。 */
export const CHAT_DIALOGS = {
  'message-options':'消息操作', 'edit-message':'编辑消息', settings:'聊天设置', transfer:'发起转账', 'context-range':'原文读取范围',
  'archive-settings':'记忆归档设置', 'archive-legacy':'旧版归档提醒', 'archive-prompt':'编辑归档提示词', 'vectorize-confirm':'存入记忆宫殿', 'vectorize-result':'记忆处理完成',
  'memory-result':'记忆整理完成', 'digest-result':'认知消化结果', schedule:'日程与情绪', 'schedule-item':'日程项操作', waterline:'手动线校准', 'memory-self-check':'记忆自查提醒',
  'add-category':'新建表情分类', 'rename-category':'重命名分类', 'category-options':'分类操作', 'delete-category':'删除分类', 'category-visibility':'分类可见角色',
  'emoji-options':'表情包操作', 'rename-emoji':'修改表情包名称', 'delete-emoji':'删除表情包', 'emoji-export':'导出表情', 'emoji-health':'排查表情包',
  forward:'转发聊天记录', 'forward-records':'转发记录展开页', 'record-manager':'聊天记录管理', 'history-cleanup':'清理聊天记录', 'history-search':'查找聊天记录',
  'active-message':'主动消息设置', 'active-pacing':'主动频率', 'away-message':'离开后消息', 'psyche-settings':'心象设置', 'subtitle-settings':'外挂字幕设置', 'subtitle-save':'字幕保存提醒',
  'photo-send':'发送相册图片', 'voice-input':'语音输入', location:'当前定位', 'send-help':'发送异常说明', 'cloud-gen':'云端生成说明', 'luckin-location':'瑞一杯定位', 'luckin-help':'瑞一杯使用说明',
  'buff-list':'全部情绪', 'buff-detail':'情绪详情', 'delete-buff':'删除情绪状态',
  'group-settings':'群组设置', 'red-packet':'发送红包', 'red-packet-detail':'红包详情', 'group-help':'群聊记忆规则', 'dialogue-voice':'对话配音', 'html-prompt':'HTML 模式提示词',
} as const;
export type ChatDialogId = keyof typeof CHAT_DIALOGS;

/** 操作菜单里 data-chat-dialog-item 的取值与对应操作。同一个菜单里每个按钮不同类，靠它单独定位。 */
export const CHAT_DIALOG_ITEMS = {
  calibrate:'对话校准', select:'多选', reply:'引用', edit:'编辑内容', copy:'复制文字', favorite:'收藏', 'make-voice':'转换语音', 'download-voice':'下载语音',
  'favorite-voice':'收藏语音', delete:'删除', rename:'修改名称', export:'导出', visibility:'设置可见角色',
} as const;

/** 屏幕上方状态胶囊 data-pill 的取值与对应功能。说明会进复制给 AI 的文字，App Store 构建也看得到，所以 app 不写「自定义应用」。 */
export const PILLS = {
  memory:'记忆整理', topic:'公共话题整理', reply:'后台回复', vr:'彼方动态', world:'家园动态', dream:'梦境生成', persona:'人格模拟', cloud:'云端生成', app:'应用生成',
} as const;

/** 聊天提示条 data-chat-strip 的取值与对应内容。 */
export const CHAT_STRIPS = {
  quote:'引用回复', mcd:'麦当劳', luckin:'瑞一杯', route:'本地生成说明', voice:'语音播放', dubbing:'群聊配音',
} as const;

/** 多选操作栏 data-selection-action 的取值与对应按钮。 */
export const SELECTION_ACTIONS = {favorite:'合并收藏', forward:'转发', delete:'删除'} as const;

/** 浮动提示 data-toast 的取值与对应类型。取值直接来自 Toast.type，类型增减时这里要跟着登记。 */
export const TOASTS: Record<Toast['type'],string> = {success:'成功', error:'失败', info:'普通'};

export const WHITEBOX_SELECTOR_GROUPS = [
  ...PSYCHE_SELECTOR_GROUPS,
  {label:'引用的外框、姓名与原文', selectors:replySelectors},
  {label:'App 卡片整体、外壳、底板与封面区域',selectors:['.sully-chat-card','.sully-chat-card-surface','.sully-chat-card-content','.sully-chat-card-face','.sully-chat-card-media','.sully-chat-card-banner','.sully-chat-contract-card','.sully-chat-call-card','.sully-chat-packet','.sully-chat-meter-fill','.sully-chat-qr-surface']},
  {label:'App 卡片内部部件',selectors:Object.keys(CHAT_CARD_PARTS).map(part=>`.sully-chat-card-${part}`)},
  {label:'契约票根内部',selectors:['.tc-chat-ticket',...['head','brand','badge','title','meta','seal','note','foot'].map(part=>`.tc-chat-ticket-${part}`)]},
  {label:'七夕卡内部',selectors:['.qixi-chat-card',...['body','eyebrow','title','en','summary','pair','stats','nodes','footer','orbit','moon'].map(part=>`.qixi-chat-card__${part}`)]},
  {label:'HTML 与音乐卡片共用的外层、HTML 卡片源码栏',selectors:['.sully-html-wrap','.sully-html-source-bar','.sully-html-source-toggle','.sully-html-copy-button']},
  {
    label: '整屏与顶栏',
    selectors: [
      '.sully-chat-root', '.sully-chat-messages', '.sully-chat-header', '.sully-chat-back', '.sully-chat-avatar',
      '.sully-chat-header-row', '.sully-chat-identity', '.sully-chat-info', '.sully-chat-name', '.sully-chat-status', '.sully-chat-buffs',
      '.sully-chat-original-name', '.sully-chat-buff-chips', '.sully-chat-buff-signature', '.sully-chat-buff-panel', '.sully-chat-buff-detail',
      '.sully-chat-token', '.sully-chat-token-unit', '.sully-chat-trigger', '.sully-chat-online-status', '.sully-chat-custom-status', '.sully-chat-extra-action', '.sully-chat-task-badge',
      '.sully-chat-selection-bar', '.sully-chat-selection-cancel', '.sully-chat-selection-count',
      '.sully-chat-selection-check', '.sully-chat-selection-actions', '.sully-chat-selection-action',
    ],
  },
  {
    label: '输入与功能面板',
    selectors: ['.sully-chat-inputbar', '.sully-chat-composer', '.sully-chat-input-wrap', '.sully-chat-voice-button', '.sully-chat-emoji-button', '.sully-chat-textarea', '.sully-chat-actions-button', '.sully-chat-send-button', '.sully-chat-emoji-suggestions', '.sully-chat-auto-reply', '.sully-chat-panel', '.sully-chat-panel button', '.sully-chat-action-page', '.sully-chat-action', '.sully-chat-action-icon', '.sully-chat-action-label', '.sully-chat-action-voice',
      '.sully-chat-page-dot', '.sully-chat-badge-dot', '.sully-chat-emoji-categories', '.sully-emoji-thumb',
      '.sully-chat-bubble-search', '.sully-chat-bubble-chip', '.sully-chat-bubble-pill', '.sully-chat-bubble-danger', '.sully-chat-swatch-dot',
      '.sully-chat-switch-title', '.sully-chat-switch-item', '.sully-chat-switch-avatar', '.sully-chat-switch-badge', '.sully-chat-switch-name', '.sully-chat-switch-description'],
  },
  {
    label: '输入栏展开状态与功能图标',
    selectors: ['.sully-chat-inputbar[data-panel]', '.sully-chat-action-page [data-action-icon]'],
  },
  {
    label: '消息布局',
    selectors: [
      '.sully-chat-message', '.sully-chat-message-user', '.sully-chat-message-ai',
      '.sully-chat-message-group-first', '.sully-chat-message-group-last', '.sully-chat-message-module',
      '.sully-chat-system', '.sully-chat-interaction', '.sully-chat-message-content', '.sully-chat-message-sender', '.sully-chat-message-avatar-slot',
      '.sully-chat-message-avatar', '.sully-chat-message-avatar-img', '.sully-chat-turn-avatar-slot',
      '.sully-chat-turn-avatar', '.sully-chat-avatar-wrap', '.sully-chat-avatar-frame',
      '.sully-chat-time-divider', '.sully-chat-day-divider', '.sully-chat-timestamp-slot', '.sully-chat-timestamp', '.sully-chat-tool-trace', '.sully-chat-app-open', '.sully-chat-avatar-timestamp', '.sully-chat-psyche-row',
      '.sully-chat-send-progress', '.sully-chat-output-limit-note', '.sully-chat-output-limit-hint',
    ],
  },
  {
    label: '戳一戳、系统提示与加载历史',
    selectors: ['.sully-chat-poke', '.sully-chat-system-notice', '.sully-chat-history-load', '.sully-chat-history-older', '.sully-chat-history-newer', '.sully-chat-history-end', '.sully-chat-history-return', '.sully-chat-history-latest'],
  },
  {
    label: '气泡、表情与语音',
    selectors: [
      ...BUBBLE_SELECTOR_GROUPS[0].selectors, '.sully-emoji-msg', ...BUBBLE_SELECTOR_GROUPS[1].selectors,
    ],
  },
  {
    label: '转账主卡、回执与详情',
    selectors: ['card', 'receipt', 'header', 'icon', 'brand', 'watermark', 'amount', 'note', 'recipient', 'status', 'overlay', 'dialog', 'detail-header', 'detail-body', 'detail-actions', 'detail-amount', 'detail-note', 'compose', 'accept', 'return'].map(part => `.sully-chat-transfer-${part}`),
  },
  {
    label: '正式文件附件',
    selectors: [
      '.sully-collaboration-file', '.sully-collaboration-file-icon', '.sully-collaboration-file-meta',
      '.sully-collaboration-file-name', '.sully-collaboration-file-detail', '.sully-collaboration-file-action',
    ],
  },
  {label:'弹窗整体与内部部件（弹窗大多在聊天界面之外，选择器前不加 .sully-chat-root）',selectors:['.sully-chat-dialog',...Object.keys(CHAT_DIALOG_PARTS).map(part=>`.sully-chat-dialog-${part}`)]},
  {label:'转发记录展开页的消息',selectors:['.sully-chat-forward-message','.sully-chat-forward-sender','.sully-chat-forward-bubble']},
  {label:'浮动提示与状态胶囊（在聊天界面之外，选择器前不加 .sully-chat-root）',selectors:['.sully-toast','.sully-toast-icon','.sully-toast-text','.sully-pill','.sully-pill-icon','.sully-pill-title','.sully-pill-note','.sully-pill-dots']},
  {label:'聊天提示条与等待回复',selectors:['.sully-chat-strip','.sully-chat-strip-title','.sully-chat-strip-desc','.sully-chat-strip-action','.sully-chat-strip-close',
    '.sully-chat-typing','.sully-chat-typing-avatar','.sully-chat-typing-bubble','.sully-chat-typing-note','.sully-chat-typing-dot','.sully-chat-generation']},
  {
    label: '日程修改回执',
    selectors: SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS[2].selectors,
  },
] as const;

/** 每个登记类名的中文说明，键不带点。登记新类名时在这里补一条，漏了 chatWhitebox.test.ts 会失败。 */
const CHAT_CLASS_LABELS: Record<string,string> = {
  ...Object.fromEntries(Object.entries(CHAT_CARD_PARTS).map(([part,label])=>[`sully-chat-card-${part}`,label])),
  ...Object.fromEntries(Object.entries(CHAT_DIALOG_PARTS).map(([part,label])=>[`sully-chat-dialog-${part}`,label])),
  'sully-chat-dialog':'弹窗整体', 'sully-chat-forward-message':'转发记录消息行', 'sully-chat-forward-sender':'转发记录发言人与时间', 'sully-chat-forward-bubble':'转发记录气泡',
  'sully-toast':'浮动提示', 'sully-toast-icon':'浮动提示图标', 'sully-toast-text':'浮动提示文字',
  'sully-pill':'状态胶囊', 'sully-pill-icon':'状态胶囊图标', 'sully-pill-title':'状态胶囊文字', 'sully-pill-note':'状态胶囊进度说明', 'sully-pill-dots':'状态胶囊跳动圆点',
  'sully-chat-strip':'聊天提示条', 'sully-chat-strip-title':'聊天提示条标题', 'sully-chat-strip-desc':'聊天提示条说明', 'sully-chat-strip-action':'聊天提示条按钮', 'sully-chat-strip-close':'聊天提示条关闭键',
  'sully-chat-typing':'等待回复整行', 'sully-chat-typing-avatar':'等待回复头像', 'sully-chat-typing-bubble':'等待回复气泡', 'sully-chat-typing-note':'等待回复状态文字', 'sully-chat-typing-dot':'等待回复圆点', 'sully-chat-generation':'生成状态提示',
  'sully-chat-selection-check':'多选勾选圆圈', 'sully-chat-selection-actions':'多选操作栏', 'sully-chat-selection-action':'多选操作按钮',
  'sully-chat-root':'聊天界面', 'sully-chat-messages':'消息区', 'sully-chat-header':'顶栏', 'sully-chat-header-row':'顶栏内容行', 'sully-chat-back':'顶栏返回键',
  'sully-chat-avatar':'顶栏头像', 'sully-chat-identity':'顶栏角色信息', 'sully-chat-info':'顶栏文字区', 'sully-chat-name':'顶栏名字', 'sully-chat-status':'顶栏状态行',
  'sully-chat-original-name':'顶栏角色原名', 'sully-chat-token-unit':'Token 用量单位',
  'sully-chat-buff-chips':'顶栏情绪标签组', 'sully-chat-buff-signature':'顶栏情绪签名', 'sully-chat-buff-panel':'全部情绪面板', 'sully-chat-buff-detail':'单条情绪详情',
  'sully-chat-online-status':'在线状态', 'sully-chat-custom-status':'自定义状态', 'sully-chat-buffs':'情绪栏', 'sully-chat-token':'Token 用量', 'sully-chat-trigger':'生成按钮',
  'sully-chat-extra-action':'顶栏附加按钮', 'sully-chat-task-badge':'顶栏处理中标签', 'sully-chat-selection-bar':'多选栏', 'sully-chat-selection-cancel':'多选取消键', 'sully-chat-selection-count':'多选数量',
  'sully-chat-inputbar':'底部输入栏', 'sully-chat-composer':'输入框与按键行', 'sully-chat-input-wrap':'输入框外框', 'sully-chat-textarea':'输入框文字区', 'sully-chat-voice-button':'语音键',
  'sully-chat-emoji-button':'表情键', 'sully-chat-actions-button':'加号键', 'sully-chat-send-button':'发送键', 'sully-chat-emoji-suggestions':'表情联想', 'sully-chat-auto-reply':'自动回复倒计时',
  'sully-chat-panel':'功能面板', 'sully-chat-action-page':'加号功能页', 'sully-chat-action':'加号功能按钮', 'sully-chat-action-icon':'加号功能图标', 'sully-chat-action-label':'加号功能名称', 'sully-chat-action-voice':'发语音按钮', 'sully-chat-page-dot':'分页圆点', 'sully-chat-badge-dot':'状态圆点',
  'sully-chat-emoji-categories':'表情分类栏', 'sully-emoji-thumb':'表情缩略图', 'sully-chat-bubble-search':'气泡搜索框', 'sully-chat-bubble-chip':'内置气泡选项', 'sully-chat-bubble-pill':'自制气泡选项',
  'sully-chat-bubble-danger':'气泡删除确认键', 'sully-chat-swatch-dot':'气泡色点', 'sully-chat-switch-title':'切换会话标题', 'sully-chat-switch-item':'会话条目', 'sully-chat-switch-avatar':'会话头像', 'sully-chat-switch-badge':'会话未读角标', 'sully-chat-switch-name':'会话名字', 'sully-chat-switch-description':'会话简介',
  'sully-chat-message':'消息行', 'sully-chat-message-user':'用户消息行', 'sully-chat-message-ai':'角色消息行', 'sully-chat-message-group-first':'每轮首条消息', 'sully-chat-message-group-last':'每轮末条消息',
  'sully-chat-message-module':'HTML／音乐卡片消息行', 'sully-chat-message-content':'消息内容列', 'sully-chat-message-sender':'发言人名', 'sully-chat-message-avatar-slot':'消息头像所在区域', 'sully-chat-message-avatar':'消息头像',
  'sully-chat-message-avatar-img':'消息头像图片', 'sully-chat-turn-avatar-slot':'每轮上方头像所在区域', 'sully-chat-turn-avatar':'每轮上方头像', 'sully-chat-avatar-wrap':'头像与头像框整体', 'sully-chat-avatar-frame':'头像框贴图',
  'sully-chat-time-divider':'居中时间行', 'sully-chat-day-divider':'日期分隔', 'sully-chat-timestamp-slot':'气泡下方时间区域', 'sully-chat-timestamp':'消息时间', 'sully-chat-avatar-timestamp':'头像下方时间',
  'sully-chat-tool-trace':'工具记录', 'sully-chat-app-open':'应用打开按钮', 'sully-chat-psyche-row':'心象独立行', 'sully-chat-send-progress':'发送进度', 'sully-chat-output-limit-note':'回复截断提示条', 'sully-chat-output-limit-hint':'回复截断的处理建议',
  'sully-chat-system':'系统消息整行', 'sully-chat-system-notice':'系统提示条', 'sully-chat-interaction':'戳一戳整行', 'sully-chat-poke':'戳一戳提示条', 'sully-chat-history-load':'加载历史按钮', 'sully-chat-history-older':'加载较早消息', 'sully-chat-history-newer':'加载较新消息', 'sully-chat-history-end':'历史到头提示', 'sully-chat-history-return':'返回来源页按钮', 'sully-chat-history-latest':'回到当前消息按钮',
  'sully-chat-reply':'引用块', 'sully-chat-reply-name':'引用对象', 'sully-chat-reply-text':'引用原文',
  'sully-bubble-user':'用户气泡', 'sully-bubble-ai':'角色气泡', 'sully-bubble-group-first':'每轮首个气泡', 'sully-bubble-group-last':'每轮末个气泡', 'sully-bubble-tail-visible':'带尾巴的气泡', 'sully-bubble-tail-hidden':'无尾巴的气泡', 'sully-emoji-msg':'表情包消息',
  'sully-voice-bar':'语音条', 'sully-voice-bar-shell':'语音条外层', 'sully-voice-bar-button':'语音播放键', 'sully-voice-bar-toggle':'语音文字开关', 'sully-voice-bar-loading':'语音加载状态', 'sully-voice-bar-placeholder':'未生成的语音条',
  'sully-voice-bar-transcript':'语音文字', 'sully-voice-bar-wave':'语音波形区域', 'sully-voice-bar-wave-segment':'语音波形单根线条',
  'sully-psyche':'心象整体', 'sully-psyche-card':'心象卡面', 'sully-psyche-title':'心象标题', 'sully-psyche-subtitle':'心象副标题', 'sully-psyche-status':'心象状态', 'sully-psyche-preview':'心象速览', 'sully-psyche-body':'心象正文',
  'sully-psyche-parallel':'心象双语对照', 'sully-psyche-parallel-pair':'心象对照段落', 'sully-psyche-parallel-original':'心象对照原文', 'sully-psyche-parallel-translation':'心象对照译文',
  'sully-psyche-translation-tools':'心象翻译栏', 'sully-psyche-view-switch':'心象译文切换', 'sully-psyche-translation-error':'心象翻译报错',
  'sully-psyche-actions-button':'心象操作键', 'sully-psyche-actions':'心象操作菜单', 'sully-psyche-actions-title':'心象操作菜单标题', 'sully-psyche-actions-item':'心象操作菜单选项', 'sully-psyche-actions-cancel':'心象操作菜单取消键',
  'sully-chat-card':'卡片整体', 'sully-chat-card-surface':'卡片外壳', 'sully-chat-card-content':'卡片全部内容', 'sully-chat-card-face':'卡片底板', 'sully-chat-card-media':'卡片封面区域', 'sully-chat-card-banner':'卡片横幅',
  'sully-chat-contract-card':'契约票根整体', 'sully-chat-call-card':'通话回忆卡', 'sully-chat-packet':'群红包', 'sully-chat-meter-fill':'进度条', 'sully-chat-qr-surface':'二维码底板',
  'tc-chat-ticket':'契约票根底板', 'tc-chat-ticket-head':'契约票根头部', 'tc-chat-ticket-brand':'契约票根品牌名', 'tc-chat-ticket-badge':'契约票根状态标签', 'tc-chat-ticket-title':'契约票根标题',
  'tc-chat-ticket-meta':'契约票根类型与日期', 'tc-chat-ticket-seal':'契约票根封蜡栏', 'tc-chat-ticket-note':'契约票根留言', 'tc-chat-ticket-foot':'契约票根底部',
  'qixi-chat-card':'七夕卡底板', 'qixi-chat-card__body':'七夕卡全部内容', 'qixi-chat-card__eyebrow':'七夕卡栏目名', 'qixi-chat-card__title':'七夕卡标题', 'qixi-chat-card__en':'七夕卡英文副标题',
  'qixi-chat-card__summary':'七夕卡回忆区', 'qixi-chat-card__pair':'七夕卡双方名字', 'qixi-chat-card__stats':'七夕卡经历统计', 'qixi-chat-card__nodes':'七夕卡鹊桥节点', 'qixi-chat-card__footer':'七夕卡底部',
  'qixi-chat-card__orbit':'七夕卡轨道装饰', 'qixi-chat-card__moon':'七夕卡月亮装饰',
  'sully-html-wrap':'HTML／音乐卡片外层', 'sully-html-source-bar':'HTML 源码栏', 'sully-html-source-toggle':'HTML 源码展开键', 'sully-html-copy-button':'HTML 源码复制键',
  'sully-chat-transfer-card':'转账卡', 'sully-chat-transfer-receipt':'转账回执', 'sully-chat-transfer-header':'转账标题行', 'sully-chat-transfer-icon':'转账图标', 'sully-chat-transfer-brand':'转账品牌名', 'sully-chat-transfer-watermark':'转账水印',
  'sully-chat-transfer-amount':'转账金额', 'sully-chat-transfer-note':'转账留言', 'sully-chat-transfer-recipient':'转账收款方', 'sully-chat-transfer-status':'转账状态', 'sully-chat-transfer-overlay':'转账详情遮罩', 'sully-chat-transfer-dialog':'转账详情',
  'sully-chat-transfer-detail-header':'转账详情头部', 'sully-chat-transfer-detail-body':'转账详情正文', 'sully-chat-transfer-detail-actions':'转账详情操作区', 'sully-chat-transfer-detail-amount':'转账详情金额', 'sully-chat-transfer-detail-note':'转账详情留言',
  'sully-chat-transfer-compose':'发起转账', 'sully-chat-transfer-accept':'转账接收键', 'sully-chat-transfer-return':'转账退回键',
  'sully-collaboration-file':'文件附件', 'sully-collaboration-file-icon':'文件图标', 'sully-collaboration-file-meta':'文件文字区', 'sully-collaboration-file-name':'文件名', 'sully-collaboration-file-detail':'文件类型与大小', 'sully-collaboration-file-action':'文件打开图标',
  'sully-schedule-change':'日程修改回执', 'sully-schedule-change-head':'日程回执头部', 'sully-schedule-change-mark':'日程回执勾选标记', 'sully-schedule-change-kicker':'日程回执标题', 'sully-schedule-change-count':'日程修改数量', 'sully-schedule-change-list':'日程修改列表',
  'sully-schedule-change-row':'日程修改条目', 'sully-schedule-change-time':'日程修改时间', 'sully-schedule-change-before':'修改前的日程', 'sully-schedule-change-arrow':'日程修改箭头', 'sully-schedule-change-after':'修改后的日程', 'sully-schedule-change-shine':'日程回执光效',
};

/** 按类名查中文说明，带不带开头的点都可以；没有登记的类名返回 undefined。 */
export const describeChatClass = (className:string):string|undefined => {
  const name=className.replace(/^\./,'');
  return Object.prototype.hasOwnProperty.call(CHAT_CLASS_LABELS,name)?CHAT_CLASS_LABELS[name]:undefined;
};

export const WHITEBOX_SCOPE_REGEX=/^(?:\.sully-chat(?:\b|-)|\.sully-bubble(?:\b|-)|\.sully-voice-bar(?:\b|-)|\.sully-emoji-(?:msg|thumb)\b|\.sully-html(?:\b|-)|\.sully-collaboration-file(?:\b|-)|\.sully-schedule-change(?:\b|-)|\.sully-psyche(?:\b|-)|\.(?:tc-chat-ticket|qixi-chat-card|sully-toast|sully-pill)(?![a-z\d]))/;
export const WHITEBOX_SCOPE_HINT='.sully-chat-* / .sully-bubble-* / .sully-voice-bar* / .sully-psyche* / .sully-emoji-msg / .sully-emoji-thumb / .sully-html* / .sully-collaboration-file* / .sully-schedule-change* / .tc-chat-ticket* / .qixi-chat-card* / .sully-toast* / .sully-pill*';
export const CHAT_CARD_KINDS = ['social_card','social_profile_card','chat_forward','xhs_card','score_card','music_card','mcd_card','luckin_card','html_card','news_card','vr_card','trpg_card','novel_card','world_card','sim_card','phone_card','webpage_card','theater_card','room_card','life_card','contract_card','group_topic_card','app_shortcut_card','friend_feed_card','friend_feed_share_card','sully_help_card','call_card','transfer','collaboration_file','invite_card'] as const;
// 复制给 AI 的说明只写这份构建有的卡片和按钮；名称登记（CHAT_CARD_KINDS、选择器分组）对所有构建相同
export const WHITEBOX_OPTIONAL_CARD_REFERENCE = `【可选 App 卡片接口参考：只在用户要求时输出对应 CSS】
data-card-kind 可取：${CHAT_CARD_KINDS.filter(kind=>kind!=='app_shortcut_card'||packageHas('customApps')).join('、')}。例如 .sully-chat-card[data-card-kind="music_card"]。data-role 区分 user/assistant/system。
score_card 的 data-card-variant 包括 quiz_card、guidebook_card、whiteday_card、like520_card、qixi_event_card、christmas_event_card、year_review_card、diary_card、lifesim_reset_card，以及桌宠发来的 pet_sticker_pack、pet_postcard、pet_view_card；日记和结算也可能由 system 发送。
卡片内部的文字和图片用部件类名定位，写成 .sully-chat-card[data-card-kind="music_card"] .sully-chat-card-title。部件名在各种卡片间通用：${Object.entries(CHAT_CARD_PARTS).map(([part,label])=>`-${part} ${label.replace(/^卡片/,'')}`).join('、')}。部件含义固定：品牌名、栏目名和数值前的名称用 -label，主文字用 -title，标题下的一行、作者或说话人用 -subtitle，状态短词和标签用 -badge，图片本身或无图时的占位用 -cover。每种卡片只带有自己用到的部件；同一部件出现多次时，用 .sully-chat-card-header / -body / -item / -footer 限定位置。部件上常有内联颜色，覆盖时使用 !important。
通话回忆使用独立的 .sully-chat-call-card[data-card-kind="call_card"]，外面没有 .sully-chat-card，内部部件名相同。群红包的底板为 .sully-chat-packet，卡片整体的 data-card-kind 是 transfer。
时光契约票根使用独立的 .sully-chat-contract-card[data-card-kind="contract_card"]，保留所选信笺主题；内部类名以 .tc-chat-ticket- 开头。七夕卡（data-card-variant="qixi_event_card"）的内部类名以 .qixi-chat-card__ 开头。
卡片从外到内为：整体 .sully-chat-card、外壳 .sully-chat-card-surface、全部内容 .sully-chat-card-content、绘制底色的底板 .sully-chat-card-face。在指定卡片上声明 --sully-card-background、--sully-card-color、--sully-card-border、--sully-card-radius、--sully-card-shadow 可调整外壳，内部背景需要在 .sully-chat-card-content 内另行覆盖。不要在根节点声明这些变量而无意重画所有卡片。
HTML 卡片的内容处于沙盒 iframe，只能调整外层和尺寸，下方的源码栏为 .sully-html-source-bar。.sully-html-wrap 与 .sully-chat-message-module 由 HTML 卡片和音乐卡片共用；仅调整 HTML 卡片时使用 .sully-chat-card[data-card-kind="html_card"]。正式文件附件保留文件名、类型与打开入口。日程回执使用 .sully-schedule-change*，系统提示与互动使用 .sully-chat-system / .sully-chat-interaction。
乐谱未指定封面时可用 .sully-chat-card[data-card-kind="score_card"] .sully-chat-card-media[data-default-cover="true"]，保留作者已选的封面。
`;
const listIds=(labels:Record<string,string>)=>Object.entries(labels).map(([id,label])=>`${id} ${label}`).join('、');
export const WHITEBOX_LAYOUT_REFERENCE = `【布局说明与设计自由度】
输入栏 data-panel 表示 none、actions、emojis、chars 或 voice。私聊加号菜单按 .sully-chat-action-page [data-action-icon="transfer"] 定位图标，精简菜单会改变顺序。图标值有 collaboration、meetup、transfer、poke、image、settings、reroll、schedule、away-message、active-msg-2、mcd、luckin、html-mode-toggle、thinking-settings、chrome-css、archive、memory-link、favorites、export-chat、send-voice。替换图形时只处理图标内的直接子 svg，保留文字、状态角标、禁用态和可点区域。
.sully-chat-header 是 position:relative，头像、名字、状态、闪电和 token 可在其中重新布局；顶栏头像 .sully-chat-avatar 是 img，不能在它上面做伪元素。顶栏挂饰需要溢出时设 overflow:visible。
标准顶栏 .sully-chat-name 按聊天备注开关显示名字或备注。备注生效且与原名不同时可用 .sully-chat-original-name{display:block!important} 另显原名。用量在 .sully-chat-token，单位在 .sully-chat-token-unit。.sully-chat-trigger 的 data-icon 为 lightning 或 stop，换图须区分生成和停止。
情绪签名可用 .sully-chat-buff-signature{display:inline-flex!important} 显示第一条，配合 .sully-chat-buffs:has(.sully-chat-buff-signature) .sully-chat-buff-chips{display:none!important} 收起胶囊。要在一行显示全部情绪，给 .sully-chat-buff-signature 设置 display:block!important;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis，配合 .sully-chat-buff-signature[data-labels]>span{display:none} 和 .sully-chat-buff-signature::before{content:attr(data-labels)} 读取以「 | 」分隔的情绪。签名点开 .sully-chat-buff-panel 全部情绪，详情用 .sully-chat-buff-detail。保留至少一种入口，用户关闭情绪栏时不补假内容。
.sully-chat-buffs button 是情绪胶囊，带内联样式；覆盖时需要 !important。输入行使用 .sully-chat-composer，输入框用 .sully-chat-input-wrap / .sully-chat-textarea。输入框内有麦克风时保持横向排列，用 .sully-chat-voice-button 定位麦克风，.sully-chat-emoji-button 定位表情键。用户可把语音键只放在＋菜单；只在 .sully-chat-input-wrap:has(> .sully-chat-voice-button) 下为麦克风留位。＋菜单末页的「发语音」按钮使用独立的 .sully-chat-action-voice。＋菜单每个功能按钮为 .sully-chat-action，内含 .sully-chat-action-icon 与 .sully-chat-action-label；指定某个功能时写 .sully-chat-action[data-chat-action="transfer"]，可取 ${listIds(CHAT_ACTIONS)}。避免用 button:last-child 或 textarea 的父节点猜测按钮功能，保持麦克风可见可点。表情联想和自动回复倒计时是输入栏外的同级区域，不依赖元素序号定位。
每轮头像在上方时，显示默认隐藏的 .sully-chat-turn-avatar-slot、隐藏 .sully-chat-message-avatar，给 .sully-chat-message-group-first 留出顶部空间，并清零 .sully-chat-message-content 的左右 margin。已有头像贴图 .sully-chat-avatar-frame 可隐藏以免重叠。
云端即时对话那轮最后一条气泡下方的工具记录胶囊为 .sully-chat-tool-trace，位于气泡列内、时间之上；「布局 → 显示工具调用」可关掉。
${packageHas('customApps')?'应用写进私聊的消息下方的「打开」按钮为 .sully-chat-app-open，位于气泡列内、卡片之外。\n':''}「布局 → 时间位置」可以选择气泡下方、头像下方或上方居中。气泡下方挂载位为 .sully-chat-timestamp-slot，头像下方的 .sully-chat-avatar-timestamp 紧随可见头像，上方居中的整行容器为 .sully-chat-time-divider。三种模式的时间文字均为 .sully-chat-timestamp。
弹窗、浮动提示和状态胶囊大多在 .sully-chat-root 之外，选择器直接以自己的类名开头，不继承根节点上的变量和字色；需要共用配色时，把变量同时声明在 .sully-chat-dialog 等类名上。
转账详情（.sully-chat-transfer-dialog）、心象操作菜单（.sully-psyche-actions）和角色名片各用自己的类名，其余弹窗共用 .sully-chat-dialog（整体）与 .sully-chat-dialog-backdrop（遮罩），只改某一个时加 data-chat-dialog，例如 .sully-chat-dialog[data-chat-dialog="message-options"] .sully-chat-dialog-item。可取 ${listIds(CHAT_DIALOGS)}。语音输入、发送异常说明和外挂字幕设置是原生弹窗，遮罩写 .sully-chat-dialog::backdrop。schedule-item 嵌在 schedule 里、subtitle-save 嵌在 subtitle-settings 里，只改外层时在选择器末尾加 :not([data-chat-dialog="schedule-item"] *) 或 :not([data-chat-dialog="subtitle-save"] *)。
操作菜单里的单个按钮用 data-chat-dialog-item 指定：.sully-chat-dialog-item[data-chat-dialog-item="delete"]，可取 ${listIds(CHAT_DIALOG_ITEMS)}。选中的选项、已勾选的圆圈带 data-selected="true"。开关为 .sully-chat-dialog-switch，打开时带 aria-checked="true"，圆钮是里面的 span。聊天设置的分组是 .sully-chat-dialog-section。
浮动提示 .sully-toast 用 data-toast 区分，可取 ${listIds(TOASTS)}。状态胶囊 .sully-pill 用 data-pill 区分，可取 ${listIds(PILLS)}。聊天提示条 .sully-chat-strip 用 data-chat-strip 区分，可取 ${listIds(CHAT_STRIPS)}。
多选时消息旁的圆圈为 .sully-chat-selection-check，底部操作栏为 .sully-chat-selection-actions，按钮为 .sully-chat-selection-action，用 data-selection-action 区分，可取 ${listIds(SELECTION_ACTIONS)}。确认弹窗属于系统界面，不在白框范围内。
不限于换颜色：可设计渐变、图案、图片背景、多层叠加、异形切角、描边、内外阴影、文字层级和伪元素挂饰，重新组织顶栏视觉。静态 blur/backdrop-filter 可用，持续动画仅用 transform/opacity 并尊重 prefers-reduced-motion。
`;
export const WHITEBOX_DESIGN_RULES=`白框默认沿用聊天背景、顶栏、输入栏和双方消息与头像的结构，内容样式只要求四类：普通聊天、语音条、转账、心象（折叠/展开）。如果用户只要求其中一部分，就只设计该部分。各部件使用上方各自的稳定选择器；用户之后单换气泡、头像框、背景或心象时，对应样式会交给新选择。
需要夜间压暗壁纸时，把壁纸和遮罩分开画。例如壁纸放在 .sully-chat-root，遮罩用独立的 ::before 或 ::after，在 @media (prefers-color-scheme: dark) 中设置半透明底色。让遮罩位于消息和按钮下方，并设置 pointer-events:none。需要换壁纸时仍生效的遮罩放在背景部件的命名 CSS 块之外。
其他 App 卡片仅在用户明确点名时增加样式；未点名保留原样，不需要逐项覆盖，也不要主动用通用卡片样式重画它们。点名的卡片可用 .sully-chat-card[data-card-kind="对应类型"] 精确定位，子类型用 data-card-variant，内部元素用 .sully-chat-card-title 等部件类名；不要依赖 Tailwind 类或 nth-child。HTML 卡片仍不能跨 iframe 修改内容。
弹窗、浮动提示、状态胶囊和多选栏仅在用户要求时设计。弹窗里的文字、输入框和说明按浅色底配深色字，改底色时要同时改 -desc、-note、-item-desc、-input、-callout 等文字与底色，保证可读；弹窗的宽高、定位、滚动与 display 保持原样，关闭键、按钮和报错文字不可隐藏。
心象使用 .sully-psyche-card/title/preview/body，保留折叠与展开的可读性。图片、表情保持比例。
转账 data-status 为 pending/accepted/returned，金额与接收/退回操作不可隐藏。详情操作区用 .sully-chat-transfer-detail-actions 定位，避免通过查找后代按钮区分各行。语音应覆盖加载、播放与字幕。
360—430px 窄屏，长文本换行；顶栏保留 var(--safe-top)，输入栏保留安全区。覆盖内联样式时使用 !important。禁止全局 body/html/* 选择器和持续模糊动画，不要使用 @import，禁止隐藏返回、发送及操作按钮。
手机横屏时可用高度约为竖屏的一半，左右有刘海时 .sully-chat-root 的左右内边距由应用设定，作品写的不生效。.sully-chat-inputbar 保持在文档流中，不要写成 position:absolute 或 position:fixed 再靠 .sully-chat-messages 的 padding-bottom 留位：横屏展开面板或弹出键盘时应用会将该内边距清零，最后一条消息会被输入栏挡住；悬浮外观用外边距、圆角和阴影实现。竖屏弹出键盘时也可能命中 @media (orientation: landscape)，不要用它区分横竖屏。data-sully-* 属性和 .sully-side-* 类名是应用内部用的，不要依赖。
头像装饰放 .sully-chat-avatar-wrap::after，pointer-events:none；容器 overflow:visible，裁剪仅作用于图片。组首头像使用 .sully-chat-turn-avatar-slot，不依赖元素序号。
`;
export const WHITEBOX_AI_PROMPT=`你是 SullyOS 糯米机的聊天白框设计师。以下是完整接口说明，供理解可定制范围，并不要求把所有接口都写进作品。\n${WHITEBOX_SELECTOR_GROUPS.map(group=>group.label+'：'+group.selectors.join('、')).join('\n')}\n${WHITEBOX_LAYOUT_REFERENCE}\n${WHITEBOX_OPTIONAL_CARD_REFERENCE}\n【实际输出要求】\n${WHITEBOX_DESIGN_RULES}\n直接输出可用的 CSS，可以带少量注释，不需要长篇解释。\n我想要的风格：______`;
