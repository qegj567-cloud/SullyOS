import {SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS} from './scheduleAppearance';
import {BUBBLE_HOOKS,VOICE_HOOKS} from './bubbleCss';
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
      '.sully-chat-token', '.sully-chat-trigger', '.sully-chat-online-status', '.sully-chat-custom-status', '.sully-chat-extra-action',
      '.sully-chat-selection-bar', '.sully-chat-selection-cancel', '.sully-chat-selection-count',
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
    selectors: ['.sully-chat-poke', '.sully-chat-system-notice', '.sully-chat-history-load', '.sully-chat-history-older', '.sully-chat-history-newer'],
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
  {
    label: '日程修改回执',
    selectors: SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS[2].selectors,
  },
] as const;

/** 每个登记类名的中文说明，键不带点。登记新类名时在这里补一条，漏了 chatWhitebox.test.ts 会失败。 */
const CHAT_CLASS_LABELS: Record<string,string> = {
  ...Object.fromEntries(Object.entries(CHAT_CARD_PARTS).map(([part,label])=>[`sully-chat-card-${part}`,label])),
  'sully-chat-root':'聊天界面', 'sully-chat-messages':'消息区', 'sully-chat-header':'顶栏', 'sully-chat-header-row':'顶栏内容行', 'sully-chat-back':'顶栏返回键',
  'sully-chat-avatar':'顶栏头像', 'sully-chat-identity':'顶栏角色信息', 'sully-chat-info':'顶栏文字区', 'sully-chat-name':'顶栏名字', 'sully-chat-status':'顶栏状态行',
  'sully-chat-online-status':'在线状态', 'sully-chat-custom-status':'自定义状态', 'sully-chat-buffs':'情绪栏', 'sully-chat-token':'Token 用量', 'sully-chat-trigger':'生成按钮',
  'sully-chat-extra-action':'顶栏附加按钮', 'sully-chat-selection-bar':'多选栏', 'sully-chat-selection-cancel':'多选取消键', 'sully-chat-selection-count':'多选数量',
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
  'sully-chat-system':'系统消息整行', 'sully-chat-system-notice':'系统提示条', 'sully-chat-interaction':'戳一戳整行', 'sully-chat-poke':'戳一戳提示条', 'sully-chat-history-load':'加载历史按钮', 'sully-chat-history-older':'加载较早消息', 'sully-chat-history-newer':'加载较新消息',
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

export const WHITEBOX_SCOPE_REGEX=/^(?:\.sully-chat(?:\b|-)|\.sully-bubble(?:\b|-)|\.sully-voice-bar(?:\b|-)|\.sully-emoji-(?:msg|thumb)\b|\.sully-html(?:\b|-)|\.sully-collaboration-file(?:\b|-)|\.sully-schedule-change(?:\b|-)|\.sully-psyche(?:\b|-)|\.(?:tc-chat-ticket|qixi-chat-card)(?![a-z\d]))/;
export const WHITEBOX_SCOPE_HINT='.sully-chat-* / .sully-bubble-* / .sully-voice-bar* / .sully-psyche* / .sully-emoji-msg / .sully-emoji-thumb / .sully-html* / .sully-collaboration-file* / .sully-schedule-change* / .tc-chat-ticket* / .qixi-chat-card*';
export const CHAT_CARD_KINDS = ['social_card','chat_forward','xhs_card','score_card','music_card','mcd_card','luckin_card','html_card','news_card','vr_card','trpg_card','novel_card','world_card','sim_card','phone_card','webpage_card','theater_card','room_card','life_card','contract_card','group_topic_card','app_shortcut_card','friend_feed_card','friend_feed_share_card','sully_help_card','call_card','transfer','collaboration_file'] as const;
export const WHITEBOX_OPTIONAL_CARD_REFERENCE = `【可选 App 卡片接口参考：只在用户要求时输出对应 CSS】
data-card-kind 可取：${CHAT_CARD_KINDS.join('、')}。例如 .sully-chat-card[data-card-kind="music_card"]。data-role 区分 user/assistant/system。
score_card 的 data-card-variant 包括 quiz_card、guidebook_card、whiteday_card、like520_card、qixi_event_card、christmas_event_card、diary_card、lifesim_reset_card，以及桌宠发来的 pet_sticker_pack、pet_postcard、pet_view_card；日记和结算也可能由 system 发送。
卡片内部的文字和图片用部件类名定位，写成 .sully-chat-card[data-card-kind="music_card"] .sully-chat-card-title。部件名在各种卡片间通用：${Object.entries(CHAT_CARD_PARTS).map(([part,label])=>`-${part} ${label.replace(/^卡片/,'')}`).join('、')}。部件含义固定：品牌名、栏目名和数值前的名称用 -label，主文字用 -title，标题下的一行、作者或说话人用 -subtitle，状态短词和标签用 -badge，图片本身或无图时的占位用 -cover。每种卡片只带有自己用到的部件；同一部件出现多次时，用 .sully-chat-card-header / -body / -item / -footer 限定位置。部件上常有内联颜色，覆盖时使用 !important。
通话回忆使用独立的 .sully-chat-call-card[data-card-kind="call_card"]，外面没有 .sully-chat-card，内部部件名相同。群红包的底板为 .sully-chat-packet，卡片整体的 data-card-kind 是 transfer。
时光契约票根使用独立的 .sully-chat-contract-card[data-card-kind="contract_card"]，保留所选信笺主题；内部类名以 .tc-chat-ticket- 开头。七夕卡（data-card-variant="qixi_event_card"）的内部类名以 .qixi-chat-card__ 开头。
卡片从外到内为：整体 .sully-chat-card、外壳 .sully-chat-card-surface、全部内容 .sully-chat-card-content、绘制底色的底板 .sully-chat-card-face。在指定卡片上声明 --sully-card-background、--sully-card-color、--sully-card-border、--sully-card-radius、--sully-card-shadow 可调整外壳，内部背景需要在 .sully-chat-card-content 内另行覆盖。不要在根节点声明这些变量而无意重画所有卡片。
HTML 卡片的内容处于沙盒 iframe，只能调整外层和尺寸，下方的源码栏为 .sully-html-source-bar。.sully-html-wrap 与 .sully-chat-message-module 由 HTML 卡片和音乐卡片共用；仅调整 HTML 卡片时使用 .sully-chat-card[data-card-kind="html_card"]。正式文件附件保留文件名、类型与打开入口。日程回执使用 .sully-schedule-change*，系统提示与互动使用 .sully-chat-system / .sully-chat-interaction。
`;
export const WHITEBOX_LAYOUT_REFERENCE = `【布局说明与设计自由度】
.sully-chat-header 是 position:relative，头像、名字、状态、闪电和 token 可在其中重新布局；顶栏头像 .sully-chat-avatar 是 img，不能在它上面做伪元素。顶栏挂饰需要溢出时设 overflow:visible。
.sully-chat-buffs button 是情绪胶囊，带内联样式；覆盖时需要 !important。输入行使用 .sully-chat-composer，输入框用 .sully-chat-input-wrap / .sully-chat-textarea。输入框内有麦克风时保持横向排列，用 .sully-chat-voice-button 定位麦克风，.sully-chat-emoji-button 定位表情键。用户可把语音键只放在＋菜单；只在 .sully-chat-input-wrap:has(> .sully-chat-voice-button) 下为麦克风留位。＋菜单末页的「发语音」按钮使用独立的 .sully-chat-action-voice。＋菜单每个功能按钮为 .sully-chat-action，内含 .sully-chat-action-icon 与 .sully-chat-action-label；指定某个功能时写 .sully-chat-action[data-chat-action="transfer"]，可取 ${Object.entries(CHAT_ACTIONS).map(([id,label])=>`${id} ${label}`).join('、')}。避免用 button:last-child 或 textarea 的父节点猜测按钮功能，保持麦克风可见可点。表情联想和自动回复倒计时是输入栏外的同级区域，不依赖元素序号定位。
每轮头像在上方时，显示默认隐藏的 .sully-chat-turn-avatar-slot、隐藏 .sully-chat-message-avatar，给 .sully-chat-message-group-first 留出顶部空间，并清零 .sully-chat-message-content 的左右 margin。已有头像贴图 .sully-chat-avatar-frame 可隐藏以免重叠。
云端即时对话那轮最后一条气泡下方的工具记录胶囊为 .sully-chat-tool-trace，位于气泡列内、时间之上；「布局 → 显示工具调用」可关掉。
自定义 App 写进私聊的消息下方的「打开」按钮为 .sully-chat-app-open，位于气泡列内、卡片之外。
「布局 → 时间位置」可以选择气泡下方、头像下方或上方居中。气泡下方挂载位为 .sully-chat-timestamp-slot，头像下方的 .sully-chat-avatar-timestamp 紧随可见头像，上方居中的整行容器为 .sully-chat-time-divider。三种模式的时间文字均为 .sully-chat-timestamp。
不限于换颜色：可设计渐变、图案、图片背景、多层叠加、异形切角、描边、内外阴影、文字层级和伪元素挂饰，重新组织顶栏视觉。静态 blur/backdrop-filter 可用，持续动画仅用 transform/opacity 并尊重 prefers-reduced-motion。
`;
export const WHITEBOX_DESIGN_RULES=`白框默认沿用聊天背景、顶栏、输入栏和双方消息与头像的结构，内容样式只要求四类：普通聊天、语音条、转账、心象（折叠/展开）。如果用户只要求其中一部分，就只设计该部分。各部件使用上方各自的稳定选择器；用户之后单换气泡、头像框、背景或心象时，对应样式会交给新选择。
需要夜间压暗壁纸时，把壁纸和遮罩分开画。例如壁纸放在 .sully-chat-root，遮罩用独立的 ::before 或 ::after，在 @media (prefers-color-scheme: dark) 中设置半透明底色。让遮罩位于消息和按钮下方，并设置 pointer-events:none。需要换壁纸时仍生效的遮罩放在背景部件的命名 CSS 块之外。
其他 App 卡片仅在用户明确点名时增加样式；未点名保留原样，不需要逐项覆盖，也不要主动用通用卡片样式重画它们。点名的卡片可用 .sully-chat-card[data-card-kind="对应类型"] 精确定位，子类型用 data-card-variant，内部元素用 .sully-chat-card-title 等部件类名；不要依赖 Tailwind 类或 nth-child。HTML 卡片仍不能跨 iframe 修改内容。
心象使用 .sully-psyche-card/title/preview/body，保留折叠与展开的可读性。图片、表情保持比例。
转账 data-status 为 pending/accepted/returned，金额与接收/退回操作不可隐藏。详情操作区用 .sully-chat-transfer-detail-actions 定位，避免通过查找后代按钮区分各行。语音应覆盖加载、播放与字幕。
360—430px 窄屏，长文本换行；顶栏保留 var(--safe-top)，输入栏保留安全区。覆盖内联样式时使用 !important。禁止全局 body/html/* 选择器和持续模糊动画，不要使用 @import，禁止隐藏返回、发送及操作按钮。
头像装饰放 .sully-chat-avatar-wrap::after，pointer-events:none；容器 overflow:visible，裁剪仅作用于图片。组首头像使用 .sully-chat-turn-avatar-slot，不依赖元素序号。
`;
export const WHITEBOX_AI_PROMPT=`你是 SullyOS 糯米机的聊天白框设计师。以下是完整接口说明，供理解可定制范围，并不要求把所有接口都写进作品。\n${WHITEBOX_SELECTOR_GROUPS.map(group=>group.label+'：'+group.selectors.join('、')).join('\n')}\n${WHITEBOX_LAYOUT_REFERENCE}\n${WHITEBOX_OPTIONAL_CARD_REFERENCE}\n【实际输出要求】\n${WHITEBOX_DESIGN_RULES}\n直接输出可用的 CSS，可以带少量注释，不需要长篇解释。\n我想要的风格：______`;
