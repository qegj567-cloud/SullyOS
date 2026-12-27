import {SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS} from './scheduleAppearance';
import {BUBBLE_HOOKS,VOICE_HOOKS} from './bubbleCss';
export const PSYCHE_SELECTOR_GROUPS = [{
  label: '心象卡全部结构',
  selectors: ['.sully-psyche', '.sully-psyche-card', '.sully-psyche-title', '.sully-psyche-preview', '.sully-psyche-body'],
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

export const WHITEBOX_SELECTOR_GROUPS = [
  ...PSYCHE_SELECTOR_GROUPS,
  {label:'引用的外框、姓名与原文', selectors:replySelectors},
  {label:'App 卡片外壳、卡面与封面',selectors:['.sully-chat-card','.sully-chat-card-surface','.sully-chat-card-content','.sully-chat-card-face','.sully-chat-card-media','.sully-chat-card-banner']},
  {
    label: '整屏与顶栏',
    selectors: [
      '.sully-chat-root', '.sully-chat-messages', '.sully-chat-header', '.sully-chat-back', '.sully-chat-avatar',
      '.sully-chat-header-row', '.sully-chat-identity', '.sully-chat-info', '.sully-chat-name', '.sully-chat-status', '.sully-chat-buffs',
      '.sully-chat-original-name', '.sully-chat-buff-chips', '.sully-chat-buff-signature', '.sully-chat-buff-panel', '.sully-chat-buff-detail',
      '.sully-chat-token', '.sully-chat-token-unit', '.sully-chat-trigger',
    ],
  },
  {
    label: '输入与功能面板',
    selectors: ['.sully-chat-inputbar', '.sully-chat-composer', '.sully-chat-input-wrap', '.sully-chat-voice-button', '.sully-chat-emoji-button', '.sully-chat-textarea', '.sully-chat-actions-button', '.sully-chat-send-button', '.sully-chat-emoji-suggestions', '.sully-chat-auto-reply', '.sully-chat-panel', '.sully-chat-panel button', '.sully-chat-action-page', '.sully-chat-action-voice'],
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
    ],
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


export const WHITEBOX_SCOPE_REGEX=/^(?:\.sully-chat(?:\b|-)|\.sully-bubble(?:\b|-)|\.sully-voice-bar(?:\b|-)|\.sully-emoji-msg\b|\.sully-collaboration-file(?:\b|-)|\.sully-schedule-change(?:\b|-)|\.sully-psyche(?:\b|-))/;
export const WHITEBOX_SCOPE_HINT='.sully-chat-* / .sully-bubble-* / .sully-voice-bar* / .sully-psyche* / .sully-emoji-msg / .sully-collaboration-file* / .sully-schedule-change*';
export const CHAT_CARD_KINDS = ['social_card','chat_forward','xhs_card','score_card','music_card','mcd_card','luckin_card','html_card','news_card','vr_card','trpg_card','novel_card','world_card','sim_card','phone_card','webpage_card','theater_card','room_card','life_card','contract_card','group_topic_card','transfer','collaboration_file'] as const;
export const WHITEBOX_OPTIONAL_CARD_REFERENCE = `【可选 App 卡片接口参考：只在用户要求时输出对应 CSS】
data-card-kind 可取：${CHAT_CARD_KINDS.join('、')}。例如 .sully-chat-card[data-card-kind="music_card"]。data-role 区分 user/assistant/system。
score_card 的 data-card-variant 包括 quiz_card、guidebook_card、whiteday_card、like520_card、qixi_event_card、christmas_event_card、diary_card、lifesim_reset_card；日记和结算也可能由 system 发送。
乐谱未指定封面时可用 .sully-chat-card[data-card-kind="score_card"] .sully-chat-card-media[data-default-cover="true"]，保留作者已选的封面。
时光契约票根使用独立的 .sully-chat-contract-card[data-card-kind="contract_card"]，保留所选信笺主题。
统一外壳 .sully-chat-card-surface，内容区 .sully-chat-card-content；在指定卡片上声明 --sully-card-background、--sully-card-color、--sully-card-border、--sully-card-radius、--sully-card-shadow 可调整外壳，内部背景需要按内容区另行覆盖。不要在根节点声明这些变量而无意重画所有卡片。
HTML 卡片的内容处于沙盒 iframe，只能调整外壳和尺寸。正式文件附件保留文件名、类型与打开入口。日程回执使用 .sully-schedule-change*，系统提示与互动使用 .sully-chat-system / .sully-chat-interaction。
`;
export const WHITEBOX_LAYOUT_REFERENCE = `【布局说明与设计自由度】
输入栏 data-panel 表示 none、actions、emojis、chars 或 voice。私聊加号菜单按 .sully-chat-action-page [data-action-icon="transfer"] 定位图标，精简菜单会改变顺序。图标值有 collaboration、meetup、transfer、poke、image、settings、reroll、schedule、away-message、active-msg-2、mcd、luckin、html-mode-toggle、thinking-settings、chrome-css、archive、memory-link、favorites、export-chat、send-voice。替换图形时只处理图标内的直接子 svg，保留文字、状态角标、禁用态和可点区域。
.sully-chat-header 是 position:relative，头像、名字、状态、闪电和 token 可在其中重新布局；顶栏头像 .sully-chat-avatar 是 img，不能在它上面做伪元素。顶栏挂饰需要溢出时设 overflow:visible。
标准顶栏 .sully-chat-name 按聊天备注开关显示名字或备注。备注生效且与原名不同时可用 .sully-chat-original-name{display:block!important} 另显原名。用量在 .sully-chat-token，单位在 .sully-chat-token-unit。.sully-chat-trigger 的 data-icon 为 lightning 或 stop，换图须区分生成和停止。
情绪签名可用 .sully-chat-buff-signature{display:inline-flex!important} 显示第一条，配合 .sully-chat-buffs:has(.sully-chat-buff-signature) .sully-chat-buff-chips{display:none!important} 收起胶囊。要在一行显示全部情绪，给 .sully-chat-buff-signature 设置 display:block!important;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis，配合 .sully-chat-buff-signature[data-labels]>span{display:none} 和 .sully-chat-buff-signature::before{content:attr(data-labels)} 读取以「 | 」分隔的情绪。签名点开 .sully-chat-buff-panel 全部情绪，详情用 .sully-chat-buff-detail。保留至少一种入口，用户关闭情绪栏时不补假内容。
.sully-chat-buffs button 是情绪胶囊，带内联样式；覆盖时需要 !important。输入行使用 .sully-chat-composer，输入框用 .sully-chat-input-wrap / .sully-chat-textarea。输入框内有麦克风时保持横向排列，用 .sully-chat-voice-button 定位麦克风，.sully-chat-emoji-button 定位表情键。用户可把语音键只放在＋菜单；只在 .sully-chat-input-wrap:has(> .sully-chat-voice-button) 下为麦克风留位。＋菜单末页的「发语音」按钮使用独立的 .sully-chat-action-voice。避免用 button:last-child 或 textarea 的父节点猜测按钮功能，保持麦克风可见可点。表情联想和自动回复倒计时是输入栏外的同级区域，不依赖元素序号定位。
每轮头像在上方时，显示默认隐藏的 .sully-chat-turn-avatar-slot、隐藏 .sully-chat-message-avatar，给 .sully-chat-message-group-first 留出顶部空间，并清零 .sully-chat-message-content 的左右 margin。已有头像贴图 .sully-chat-avatar-frame 可隐藏以免重叠。
云端即时对话那轮最后一条气泡下方的工具记录胶囊为 .sully-chat-tool-trace，位于气泡列内、时间之上；「布局 → 显示工具调用」可关掉。
自定义 App 写进私聊的消息下方的「打开」按钮为 .sully-chat-app-open，位于气泡列内、卡片之外。
「布局 → 时间位置」可以选择气泡下方、头像下方或上方居中。气泡下方挂载位为 .sully-chat-timestamp-slot，头像下方的 .sully-chat-avatar-timestamp 紧随可见头像，上方居中的整行容器为 .sully-chat-time-divider。三种模式的时间文字均为 .sully-chat-timestamp。
不限于换颜色：可设计渐变、图案、图片背景、多层叠加、异形切角、描边、内外阴影、文字层级和伪元素挂饰，重新组织顶栏视觉。静态 blur/backdrop-filter 可用，持续动画仅用 transform/opacity 并尊重 prefers-reduced-motion。
`;
export const WHITEBOX_DESIGN_RULES=`白框默认沿用聊天背景、顶栏、输入栏和双方消息与头像的结构，内容样式只要求四类：普通聊天、语音条、转账、心象（折叠/展开）。如果用户只要求其中一部分，就只设计该部分。各部件使用上方各自的稳定选择器；用户之后单换气泡、头像框、背景或心象时，对应样式会交给新选择。
需要夜间压暗壁纸时，把壁纸和遮罩分开画。例如壁纸放在 .sully-chat-root，遮罩用独立的 ::before 或 ::after，在 @media (prefers-color-scheme: dark) 中设置半透明底色。让遮罩位于消息和按钮下方，并设置 pointer-events:none。需要换壁纸时仍生效的遮罩放在背景部件的命名 CSS 块之外。
其他 App 卡片仅在用户明确点名时增加样式；未点名保留原样，不需要逐项覆盖，也不要主动用通用卡片样式重画它们。点名的卡片可用 .sully-chat-card[data-card-kind="对应类型"] 精确定位，子类型用 data-card-variant；不要依赖 Tailwind 类或 nth-child。HTML 卡片仍不能跨 iframe 修改内容。
心象使用 .sully-psyche-card/title/preview/body，保留折叠与展开的可读性。图片、表情保持比例。
转账 data-status 为 pending/accepted/returned，金额与接收/退回操作不可隐藏。详情操作区用 .sully-chat-transfer-detail-actions 定位，避免通过查找后代按钮区分各行。语音应覆盖加载、播放与字幕。
360—430px 窄屏，长文本换行；顶栏保留 var(--safe-top)，输入栏保留安全区。覆盖内联样式时使用 !important。禁止全局 body/html/* 选择器和持续模糊动画，禁止隐藏返回、发送及操作按钮。
头像装饰放 .sully-chat-avatar-wrap::after，pointer-events:none；容器 overflow:visible，裁剪仅作用于图片。组首头像使用 .sully-chat-turn-avatar-slot，不依赖元素序号。
`;
export const WHITEBOX_AI_PROMPT=`你是 SullyOS 糯米机的聊天白框设计师。以下是完整接口说明，供理解可定制范围，并不要求把所有接口都写进作品。\n${WHITEBOX_SELECTOR_GROUPS.map(group=>group.label+'：'+group.selectors.join('、')).join('\n')}\n${WHITEBOX_LAYOUT_REFERENCE}\n${WHITEBOX_OPTIONAL_CARD_REFERENCE}\n【实际输出要求】\n${WHITEBOX_DESIGN_RULES}\n直接输出可用的 CSS，可以带少量注释，不需要长篇解释。\n我想要的风格：______`;
