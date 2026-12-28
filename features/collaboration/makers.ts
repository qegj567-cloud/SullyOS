import {BUBBLE_SELECTOR_GROUPS,WHITEBOX_SELECTOR_GROUPS,PSYCHE_SELECTOR_GROUPS,WHITEBOX_DESIGN_RULES,WHITEBOX_OPTIONAL_CARD_REFERENCE,WHITEBOX_LAYOUT_REFERENCE,WHITEBOX_SCOPE_REGEX,WHITEBOX_SCOPE_HINT} from '../../utils/chatWhitebox';
import type {
  BubbleStyle,
  ChatTheme,
  CharacterProfile,
  LauncherCustomWidget,
  OSTheme,
  Worldbook,
} from '../../types';
import { JOURNAL_CSS_SCOPE_HINT, JOURNAL_CSS_SCOPE_REGEX, JOURNAL_CUSTOM_CSS_SELECTOR_GROUPS } from '../../utils/journalAppearance';
import { SCHEDULE_CSS_SCOPE_HINT, SCHEDULE_CSS_SCOPE_REGEX, SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS } from '../../utils/scheduleAppearance';
import { INSTALLED_APPS, LAUNCHER_WIDGET_ALLOWED_APPS, LAUNCHER_WIDGET_OMITTED_APPS } from '../../constants';
import { LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS, validateLauncherWidgetCss } from '../../utils/launcherWidgetCss';
import { SAMPLE_CUSTOM_WIDGET, validateCustomWidget, WIDGET_TEMPLATE_BANNED_TAGS, WIDGET_TEMPLATE_FIELDS } from '../../utils/launcherWidgetTemplate';
import { validateScopedCss } from '../../utils/scopedCss';
import { importedCssProblemText, inspectImportedCss, type ImportedCssCategory } from '../../utils/importedCssCheck';
import { BUBBLE_CSS_SCOPE, BUBBLE_CSS_HINT, BUBBLE_CSS_GUIDE } from '../../utils/bubbleCss';
import { parseStandardWorldbook, readWorldbookEntries, SULLY_WORLDBOOK_FORMAT, WORLDBOOK_POSITION_LABELS } from '../../utils/worldbook';
import { CUSTOM_APP_DEV_GUIDE_RULES, CUSTOM_APP_SAMPLE } from '../../utils/customApps/devGuide';
import { PACKAGE_CODE_MAX_BYTES } from '../../utils/customApps/limits';
import { validateManifest } from '../../utils/customApps/manifest';
import { validateCustomAppCode } from '../../utils/customApps/package';
import { CUSTOM_APP_UNSUPPORTED_MESSAGE } from '../../utils/customApps/review';
import type { CustomAppPackage } from '../../utils/customApps/types';
import { packageHas } from '../../utils/iosPackage';
import { CUSTOM_APP_PERMISSION_TEXT, CUSTOM_APP_SCENE_TEXT, CUSTOM_APP_SHORTCUTS_TEXT, CUSTOM_APP_TRIGGER_TEXT, customAppPurposesOf, customAppWriteTargetText } from '../../components/customApps/CustomAppPermissions';
import type {
  CollaborationAttachment,
  CollaborationInstallableArtifact,
  CollaborationMakerKind,
} from './types';
import { collaborationId } from './types';

export type CollaborationMakerTarget = 'character' | 'optional-character' | 'global' | 'new-character';

export interface CollaborationMakerDefinition {
  kind: CollaborationMakerKind;
  label: string;
  shortLabel: string;
  description: string;
  target: CollaborationMakerTarget;
  accent: string;
  prompt: string;
}

const protocol = (kind: CollaborationMakerKind, schema: string, notes: string) => `### 当前制作任务（最高优先级）
用户选择了「${kind}」制作。先在自然回复中说明你的设计判断；定稿时必须再输出一个可安装作品块：

\`\`\`sully-artifact
kind: ${kind}
title: 作品名
---
${schema}
\`\`\`

横线后必须是严格 JSON，不能写注释、不能省略双引号。不要把内部块格式解释给用户。
${notes}`;

const bubbleSchema = `{
  "name": "主题名",
  "user": { "textColor": "#ffffff", "backgroundColor": "#6366f1", "borderRadius": 20, "opacity": 1 },
  "ai": { "textColor": "#1e293b", "backgroundColor": "#ffffff", "borderRadius": 20, "opacity": 1 },
  "customCss": ".sully-chat-root :is(.sully-bubble-user, .sully-bubble-ai) { box-shadow: 0 3px 10px #2222; }"
}`;

const formatSelectorGroups = (groups: ReadonlyArray<{ label: string; selectors: readonly string[] }>): string => groups
  .map(group => `${group.label}：${group.selectors.join('、')}`)
  .join('\n');

const cssDesignBrief = (surface: string, selectorGroups: ReadonlyArray<{ label: string; selectors: readonly string[] }>, extra: string): string => `
你要交付的是一套完整、可直接安装的「${surface}」视觉系统，不是只换背景色。先从用户描述中提炼 3—5 个设计关键词，在自然回复里简短说明材质、层级、排版和动效判断；随后在作品 JSON 中给出完整 CSS。

设计质量要求：
1. 建立一致的颜色、圆角、阴影、间距和字体层级；优先在根选择器声明专属 CSS 变量，后续复用。
2. 同时覆盖默认态、分组首尾态、用户/角色两侧以及实际存在的功能状态；不要只做一张静态示意图。
3. 面向约 360—430px 的手机窄屏，长标题、长消息、刘海安全区与触控面积都要可用；必要时补 @media，但媒体查询中的规则仍必须从公开选择器起笔。
4. 允许后代、子元素、属性、伪类与 ::before/::after；装饰伪元素必须 pointer-events:none。禁止 body、html、:root、裸标签和通配符开头，禁止外链脚本。每条规则单独编写，不要使用嵌套规则（大括号内再写规则）、& 选择器和 @import，否则无法安装或会在安装时询问用户。
5. 覆盖项目默认/内联样式时用 !important，但不要无差别滥用。持续动画只允许 transform/opacity，尊重 @media (prefers-reduced-motion: reduce)。
6. 不得隐藏返回、发送、上传、输入、下载等关键操作，不得用负位移或透明度让它们实际不可达。文字与背景要有足够对比度。
7. 只使用下面列出的真实稳定选择器，不得猜测类名；无需每个选择器都强行写规则，但设计涉及的区域必须覆盖完整。

全部可用选择器：
${formatSelectorGroups(selectorGroups)}

${extra}`;

/** 模板组件点击后能打开的 App，制作提示词和安装校验用同一份（定义在 constants.tsx）。 */
export { LAUNCHER_WIDGET_ALLOWED_APPS };

// 校验规则逐条对应 utils/launcherWidgetTemplate.ts 的 validateCustomWidget；改那边的规则时同步这里。
const LAUNCHER_WIDGET_BRIEF = `你要交付的是一个桌面「模板组件」：一段 HTML 加一段 CSS，用 {{占位符}} 取数据，安装后出现在普通桌面与特殊主题第二页的组件库的「自制」分组里。先在自然回复里简短说明布局、配色和每个尺寸怎么排；定稿时输出作品块，横线后的 JSON 就是模板对象本身。上面作品块里的 JSON 是一份能通过校验的示例（2x2 竖排、4x2 横排），照着它的结构写，id、name 和内容都换成你自己的。

【字段】
- id：模板的唯一标识，只能用小写字母、数字、- 和 _，1 到 32 个字符。用同一个 id 再次安装会替换旧模板。
- name：组件库里显示的名字，1 到 30 个字。
- sizes：可选尺寸，1 到 6 个，写成「宽x高」（小写 x，例如 "2x2"），单位是桌面格子，宽 1 到 4、高 1 到 6，第一个是默认尺寸。竖屏桌面是 4 列 6 行；横屏桌面只有 4 行，高超过 4 的尺寸在横屏下不可选，所以至少给一个高不超过 4 的尺寸。
- html：组件内容，最多 20000 个字符。
- css：组件样式，最多 50000 个字符；不需要样式时写 ""。
- open：可选，点击组件后打开的 App 的 id，只能从文末清单里选；填 chat 时打开这个组件所指定角色的聊天。不需要点击打开时去掉这一项。

【渲染环境】
- 模板渲染在隔离的框里：不运行任何脚本，禁止一切联网，组件里的链接和按钮都点不到，整个组件只响应一次点击（打开 open 指定的 App）。
- 框里除了你的 html 和 css，只有几条基础样式：html 和 body 撑满组件、没有 margin 和 padding、overflow:hidden、背景透明；所有元素 box-sizing:border-box；默认字体是系统无衬线字体；color-scheme 固定为 light。
- 不能引用外链字体和图片，引了也会被拦下、什么都不显示。图片只能用 data: 内嵌或角色头像占位符，字体只能用系统字体或 data: 内嵌字体。
- body 带 data-size 属性（例如 data-size="2x2"）和 CSS 变量 --widget-w、--widget-h（宽高的格数，不带单位的数字）。按尺寸换排版写 [data-size="4x2"] .card{...}；需要按格数算长度时写 calc(var(--widget-w) * 12px)。

【占位符】只能用下表里的，写成 {{键}}。值会当纯文本转义后替换进去，拿不到数据时替换成空字符串。
${WIDGET_TEMPLATE_FIELDS.map(field => `- {{${field.key}}}：${field.label}${field.sample ? `（示例：${field.sample}）` : ''}`).join('\n')}
用到 char、chat、schedule、mood 开头的占位符时，用户可以给每个组件指定角色，不指定时跟随当前角色。

【校验规则】任何一条不满足都会安装失败：
1. html 里不能有这些标签：${WIDGET_TEMPLATE_BANNED_TAGS.map(tag => `<${tag}>`).join(' ')}。样式只写在 css 字段里；SVG 动画元素（set、animate 这类）也不能用，要做动画请写在 css 里。
2. html 里不能有 onclick、onerror 这类 on 开头的事件属性，也不能有 srcdoc 属性；html 的任何地方都不能出现 javascript: 或 vbscript:。
3. 地址只能是 data: 开头的内嵌内容，或者恰好一个 {{char.avatar}}。这条管 src、srcset、href、xlink:href、poster、background、action、formaction、ping、data 这些属性，也管 html 里的 url()。SVG 里引用自己文档中的元素可以用片段：href="#id"、xlink:href="#id"、fill="url(#id)" 都行。
4. 占位符放进属性时必须带双引号，例如 src="{{char.avatar}}"、class="ann ann-{{anniversary.state}}"。html 里只要出现等号后面直接跟 {{ 就会被拒。
5. html 的 style 属性里只允许 url({{char.avatar}}) 这一种占位符写法，例如 style="background-image:url({{char.avatar}})"，其他占位符不能进 style 属性。
6. css 里不能有任何占位符；不能用 @import、expression()、image-set()、src()、image()，不能出现 javascript: 和 </style；url() 里只能是 data: 开头的内嵌图片或字体，或者 url(#id) 这样的片段引用。拆开写（加注释、CSS 转义）也会被认出来。
7. 想按数据换样式，就把占位符放进 class 或 data- 属性，再在 css 里写对应的选择器。例如 html 写 <div class="ann" data-state="{{anniversary.state}}">，css 写 .ann[data-state="today"]{...}。
8. 不能用上表以外的占位符。

【设计要求】
1. 桌面卡面按声明的宽高比显示（1x1 是正方形，4x2 是横向 2:1）。给每个尺寸单独考虑排版；1x1、2x1 这类小尺寸只放最关键的一两项。
2. 文字一律不许溢出：单行用 white-space:nowrap、overflow:hidden、text-overflow:ellipsis，多行用 -webkit-line-clamp；flex 子项加 min-width:0。
3. 组件格子本身是透明的，背景、圆角和阴影都要画在你自己的最外层元素上（height:100% 撑满）。用户的壁纸各不相同，文字和背景要有足够对比度。
4. 数据可能是空的（还没有角色、此刻没有日程、没有纪念日）。用 :empty、[src=""] 或 data- 属性处理空白，别留下孤零零的分隔符或空图框。
5. 持续动画只用 transform 和 opacity，并在 @media (prefers-reduced-motion: reduce) 里关掉。

【可以填进 open 的 App id】
${INSTALLED_APPS.filter(app => LAUNCHER_WIDGET_ALLOWED_APPS.includes(app.id)).map(app => `${app.id}（${app.name}）`).join('、')}`;

// App 的作品块和其他种类不同：横线后先是 manifest 的 JSON，再隔一行这个分隔线写源码原文。
// 整份源码塞进 JSON 字符串要大量转义，模型容易写坏。
const CUSTOM_APP_SOURCE_DIVIDER = '--- app.js ---';
const CUSTOM_APP_SOURCE_LINE = /^--- app\.js ---[ \t\r]*$/m;

const CUSTOM_APP_DELIVERY = `### 当前制作任务（最高优先级）
用户选择了「custom-app」制作。先在自然回复里简短说明这个 App 做什么、申请了哪些权限以及为什么需要，登记了写入入口的再说明会写到哪里；定稿时必须再输出一个可安装作品块：

\`\`\`sully-artifact
kind: custom-app
title: App 名字
---
${JSON.stringify(CUSTOM_APP_SAMPLE.manifest, null, 2)}
${CUSTOM_APP_SOURCE_DIVIDER}
${CUSTOM_APP_SAMPLE.code.trim()}
\`\`\`

横线后先写 manifest，必须是严格 JSON，不能写注释、不能省略双引号；再单独一行写「${CUSTOM_APP_SOURCE_DIVIDER}」，下面是 app.js 的完整源码原文，不用转义，也不要再套代码块。源码里不能出现连续三个反引号，需要时用字符串拼接代替。上面的示例是一个能安装的完整 App，照着它的结构写，id、名字和内容都换成你自己的。
每次修改都输出完整的 manifest 和完整的源码，不要只给改动的片段。改版时 id 保持不变，version 往上加。不要把内部块格式解释给用户。

${CUSTOM_APP_DEV_GUIDE_RULES}`;

const ALL_COLLABORATION_MAKERS: CollaborationMakerDefinition[] = [
  {
    kind: 'bubble-theme', label: '气泡制作', shortLabel: '气泡', target: 'character', accent: '#7c3aed',
    description: '角色与用户两侧气泡、语音条和装饰。',
    prompt: protocol('bubble-theme', bubbleSchema, cssDesignBrief('聊天气泡与语音条', BUBBLE_SELECTOR_GROUPS, BUBBLE_CSS_GUIDE + '\nuser/ai 基础字段必须与 customCss 同一套设计语言；气泡尾巴、同一轮消息的首尾衔接、长文本和语音波形都要有明确处理。')),
  },
  {
    kind: 'whitebox-css', label: '白框制作', shortLabel: '白框', target: 'character', accent: '#ec4899',
    description: '聊天外壳与普通聊天、语音条、转账、心象；其他卡片按需设计。',
    prompt: protocol('whitebox-css', '{ "css": ".sully-chat-root{...}" }', cssDesignBrief('聊天白框、消息布局与整屏外壳', WHITEBOX_SELECTOR_GROUPS, WHITEBOX_LAYOUT_REFERENCE + WHITEBOX_OPTIONAL_CARD_REFERENCE + '\n【实际输出要求：完整接口清单不等于必须逐项输出】\n' + WHITEBOX_DESIGN_RULES + '转账与头像框选择器已经在真实聊天页面开放，可直接使用，不需要用户另行添加白名单。转账主卡/回执用 data-status 区分 pending/accepted/returned（回执无 pending）。头像框画在 .sully-chat-avatar-wrap::after，使用透明背景图、pointer-events:none，容器 overflow:visible；圆角或 clip-path 只作用于 .sully-chat-message-avatar-img。已有贴图 .sully-chat-avatar-frame 可隐藏避免叠加。顶栏头像是 img，不可用伪元素。顶栏已预留安全区；需要贴顶时使用 var(--safe-top)。若做“每轮头像在上方”，显示 .sully-chat-turn-avatar-slot、隐藏 .sully-chat-message-avatar，并同步调整组首留白和消息列边距。')),
  },
  {
    kind: 'appearance-preset', label: '当前界面美化', shortLabel: '整套界面', target: 'global', accent: '#2563eb',
    description: '生成一套可保存、可恢复的 SullyOS 外观预设。',
    prompt: protocol('appearance-preset', `{
  "theme": {
    "hue": 260, "saturation": 75, "lightness": 62, "darkMode": false,
    "contentColor": "#f7f5ff", "skin": "default", "desktopVariant": "paper", "statusBarMode": "standard",
    "chatAvatarShape": "circle", "chatAvatarSize": "medium", "chatEmojiSize": "small",
    "chatAvatarMode": "grouped", "chatAvatarPlacement": "beside", "chatAvatarVisibility": "both",
    "chatAvatarAlign": "bottom", "chatAvatarOffsetY": 0, "chatBubbleFontSize": 15,
    "chatBubbleLineHeight": 1.5, "chatBubbleIndent": 48, "chatSnapToEdge": false,
    "chatModuleAlign": "center", "chatChromeStyle": "soft", "chatHeaderStyle": "gradient",
    "chatInputStyle": "rounded", "chatBackgroundStyle": "mesh", "chatBubbleStyle": "modern",
    "chatMessageSpacing": "default", "chatShowTimestamp": "always", "chatTimestampPosition": "below", "chatHeaderAlign": "left",
    "chatHeaderDensity": "default", "chatStatusStyle": "subtle", "chatSendButtonStyle": "circle",
    "chatHideHeaderBuffs": false, "chatHideToolTrace": false
  }
}`, `这是原生字段预设，不接受自造 CSS 或不存在的键。要把色相、明暗、桌面皮肤、聊天顶栏/输入栏/气泡、头像、间距和时间戳做成同一套视觉方向，不要逐字段随机选择。
可用枚举：skin=default|animalcrossing|mobilegame|tamagotchi|companion；desktopVariant=paper|nostalgia；statusBarMode=standard|compact|hidden；chatAvatarShape=circle|rounded|square；chatAvatarSize=small|medium|large；chatEmojiSize=small|medium|large；chatAvatarMode=grouped|every_message；chatAvatarPlacement=beside|above_group；chatAvatarVisibility=both|hide_ai|hide_user|hide_both；chatAvatarAlign=bottom|top|center；chatModuleAlign=anchor|center；chatChromeStyle=soft|flat|floating|pixel；chatHeaderStyle=default|minimal|gradient|wechat|telegram|discord|pixel；chatInputStyle=default|rounded|flat|wechat|ios|telegram|discord|pixel；chatBackgroundStyle=plain|grid|paper|mesh；chatBubbleStyle=modern|flat|outline|shadow|wechat|ios；chatMessageSpacing=compact|default|spacious；chatShowTimestamp=always|hover|never；chatTimestampPosition=below|below_avatar|top_center；chatHeaderAlign=left|center；chatHeaderDensity=compact|default|airy；chatStatusStyle=subtle|pill|dot；chatSendButtonStyle=circle|pill|minimal。
只写界面视觉字段，不写 API、角色内容、记忆、壁纸数据或任何凭据。`),
  },
  {
    kind: 'journal-css', label: '日记本美化', shortLabel: '日记本', target: 'global', accent: '#db2777',
    description: '交换日记的纸张、时间线、日期与编辑页。',
    prompt: protocol('journal-css', '{ "css": ".sully-journal-root{...}" }', cssDesignBrief('交换日记 App', JOURNAL_CUSTOM_CSS_SELECTOR_GROUPS, '必须覆盖日记本选择页、日记列表、书写双页和底部工具，而不是只美化纸张。装饰层不能遮住正文、返回键、美化入口、新建按钮或输入区。')),
  },
  {
    kind: 'schedule-css', label: '日程卡美化', shortLabel: '日程卡', target: 'global', accent: '#d97706',
    description: '桌面、房间与聊天共用的日程卡片。',
    prompt: protocol('schedule-css', '{ "css": ".sully-schedule-root{...}" }', cssDesignBrief('日程卡与修改回执', SCHEDULE_CUSTOM_CSS_SELECTOR_GROUPS, '可在 .sully-schedule-root 声明并复用 --schedule-bg、--schedule-text、--schedule-accent、--schedule-accent-soft、--schedule-base、--schedule-line。要同时处理当前事项、普通事项、长描述、紧凑小组件和聊天内修改回执。')),
  },
  {
    kind: 'psyche-css', label: '心象卡制作', shortLabel: '心象卡', target: 'character', accent: '#0891b2',
    description: '角色思考过程的折叠卡片外观。',
    prompt: protocol('psyche-css', '{ "css": ".sully-psyche-card{...}" }', cssDesignBrief('心象折叠卡', PSYCHE_SELECTOR_GROUPS, '心象卡要区分标题、折叠速览和展开正文；必须兼顾短念头与长段落，并确保展开内容仍清晰可读。')),
  },
  {
    kind: 'launcher-widget', label: '桌面组件', shortLabel: '桌面组件', target: 'global', accent: '#0d9488',
    description: '用占位符取数据的桌面组件模板，可以声明多种尺寸。',
    prompt: protocol('launcher-widget', JSON.stringify(SAMPLE_CUSTOM_WIDGET, null, 2), LAUNCHER_WIDGET_BRIEF),
  },
  {
    kind: 'launcher-widget-css', label: '桌面组件样式', shortLabel: '组件样式', target: 'global', accent: '#65a30d',
    description: '普通桌面和特殊主题第二页内置组件的格子、卡片和文字样式。',
    prompt: protocol('launcher-widget-css', '{ "css": ".sully-widget-card{...}" }', cssDesignBrief('普通桌面和特殊主题第二页的内置组件', LAUNCHER_WIDGET_CSS_SELECTOR_GROUPS, '组件格子 .sully-widget 本身透明，卡片外观在 .sully-widget-card 上；聊天快捷入口、最近消息、角色此刻、本月收支和纪念日用的是卡片和部件类名，时钟、日程、音乐、月历、照片等其他组件只能通过 .sully-widget[data-widget-kind="…"] 加后代选择器定位，覆盖它们的内联样式要用 !important。卡片的 data-widget-look 跟随桌面外观（paper 纸感、acnh 动森、glass 毛玻璃、reduced 减弱模糊），要分别检查对比度。同一种组件有多个尺寸，用 data-widget-size 区分 1x1、2x1 这类小尺寸的排版。自制模板组件的内容在隔离框里，这份样式改不到。\n这份样式不能联网：不能用 @import、image-set()、src()、image()、expression()，不能出现 javascript:；url() 里只能放 data: 开头的内嵌图片或字体，或者 url(#id) 这样的片段引用，外链图片和字体都会被拒。不支持嵌套规则和 & 选择器：每条规则都单独写、从 .sully-widget 或 .sully-widget-* 起笔；@media、@supports、@container、@layer 里可以放普通规则。这些检查在解开注释和 CSS 转义之后做，拆开写也会被拒。')),
  },
  {
    kind: 'character-card', label: '角色卡制作', shortLabel: '角色卡', target: 'new-character', accent: '#4f46e5',
    description: '创建一位新的角色，保留项目原生字段。',
    prompt: protocol('character-card', `{
  "name": "角色名",
  "description": "给用户看的简短介绍",
  "systemPrompt": "完整角色核心设定",
  "worldview": "角色所在世界与共同事实"
}`, '必须把角色的动机、边界、语言习惯和关系立场写具体。不要输出 API、密钥、运行时记忆或界面美化字段。'),
  },
  {
    kind: 'worldbook', label: '世界书制作', shortLabel: '世界书', target: 'optional-character', accent: '#059669',
    description: '制作一个分类下的多条目世界书，并可整组挂载。',
    prompt: protocol('worldbook', `{
  "category": "世界书分类名",
  "format": "${SULLY_WORLDBOOK_FORMAT}",
  "version": 1,
  "worldbook": { "entries": {
    "0": {
      "comment": "条目标题", "content": "完整设定正文",
      "key": ["主要触发词"], "keysecondary": [],
      "constant": false, "selective": false, "selectiveLogic": 0,
      "order": 100, "position": 1, "disable": false,
      "probability": 100, "useProbability": false,
      "depth": 4, "role": null, "scanDepth": 4,
      "caseSensitive": false, "matchWholeWords": false
    }
  } }
}`, '每个作品块代表一个分组。category 是安装到糯米机时的分组名。新作使用糯米机 v1 JSON，将条目写在 worldbook.entries。新建条目省略 uid，comment 作为本机标题。改编导入作品时保留原有的 uid，使原注释仅用于编辑。position 的 0 至 6 依次表示角色设定前、角色设定后、作者注释顶部、作者注释底部、聊天记录指定深度、示例消息前、示例消息后。只有 position=4 时 role 才使用 0/System、1/User、2/Assistant。常驻条目 constant=true 且 key=[]，关键词条目 constant=false 并填写 key。'),
  },
  {
    kind: 'custom-app', label: 'App 制作', shortLabel: 'App', target: 'global', accent: '#0284c7',
    description: '可安装到桌面的小应用。',
    prompt: CUSTOM_APP_DELIVERY,
  },
];

// The all-in-one appearance preset overpromises what one generated artifact can
// safely control. Keep its definition only so older saved works still preview,
// validate and install; do not expose it as a new-work maker.
export const COLLABORATION_MAKERS = ALL_COLLABORATION_MAKERS.filter(
  definition => definition.kind !== 'appearance-preset'
    // iOS 包只装过审的 App，不带「App 制作」（docs/ios-package.md）：不让做新的，旧作品仍能预览
    && (definition.kind !== 'custom-app' || packageHas('customAppMaker')),
);

export const COLLABORATION_MAKER_MAP = Object.fromEntries(
  ALL_COLLABORATION_MAKERS.map(definition => [definition.kind, definition]),
) as Record<CollaborationMakerKind, CollaborationMakerDefinition>;

export const getCollaborationMakerPrompt = (kind?: CollaborationMakerKind): string => (
  kind ? COLLABORATION_MAKER_MAP[kind].prompt : ''
);

// shortcut: 源码里出现三个反引号会被当成块结束，提示词已让模型避开；真有 App 非用不可（比如要生成 Markdown 代码块）时，给 custom-app 换成带长度标记的围栏
const INSTALLABLE_BLOCK = /```sully-artifact\s*\n([\s\S]*?)```/gi;

/** custom-app 横线后的部分 → { manifest, code }；没有源码分隔线时返回 null，manifest 不是 JSON 时抛出。 */
const parseCustomAppPayload = (text: string): Record<string, unknown> | null => {
  const divider = CUSTOM_APP_SOURCE_LINE.exec(text);
  if (!divider) return null;
  return {
    manifest: JSON.parse(text.slice(0, divider.index)),
    code: text.slice(divider.index + divider[0].length).trim(),
  };
};

export const parseInstallableArtifactBlocks = (response: string): {
  visibleText: string;
  artifacts: CollaborationInstallableArtifact[];
} => {
  const artifacts: CollaborationInstallableArtifact[] = [];
  const visibleText = response.replace(INSTALLABLE_BLOCK, (raw, blockText: string) => {
    const divider = blockText.indexOf('\n---');
    if (divider < 0) return raw;
    const header = blockText.slice(0, divider).trim();
    const payloadText = blockText.slice(divider + 4).trim();
    const values = Object.fromEntries(header.split('\n').map(line => {
      const colon = line.indexOf(':');
      return colon < 0 ? ['', ''] : [line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim()];
    }).filter(([key]) => key));
    const kind = values.kind as CollaborationMakerKind;
    if (!COLLABORATION_MAKER_MAP[kind]) return raw;
    try {
      const payload = kind === 'custom-app' ? parseCustomAppPayload(payloadText) : JSON.parse(payloadText);
      if (!payload || Array.isArray(payload) || typeof payload !== 'object') return raw;
      artifacts.push({ kind, title: values.title || COLLABORATION_MAKER_MAP[kind].label, payload });
      return '';
    } catch {
      return raw;
    }
  }).trim();
  return { visibleText, artifacts };
};

export const materializeInstallableArtifact = (artifact: CollaborationInstallableArtifact): {
  attachment: CollaborationAttachment;
  blob: Blob;
} => {
  const blob = new Blob([JSON.stringify(artifact)], { type: 'application/vnd.sullyos.installable+json' });
  return {
    blob,
    attachment: {
      id: collaborationId('attachment'),
      assetId: collaborationId('asset'),
      kind: 'installable',
      installableKind: artifact.kind,
      name: artifact.title,
      mimeType: blob.type,
      size: blob.size,
      createdAt: Date.now(),
      // App 改版要在上一版的基础上改：把它按作品块的写法放进附件正文，下一轮随附件进上下文
      ...(artifact.kind === 'custom-app' ? {
        extractedText: `${JSON.stringify(artifact.payload.manifest, null, 2)}\n${CUSTOM_APP_SOURCE_DIVIDER}\n${String(artifact.payload.code ?? '')}`,
      } : {}),
    },
  };
};

const psycheSelector = /^\.sully-psyche\b/;

const cssOf = (artifact: CollaborationInstallableArtifact): string => (
  typeof artifact.payload.css === 'string' ? artifact.payload.css : ''
);

const worldbookEntriesOf = (payload: Record<string, unknown>): unknown[] => {
  const { entries: rawEntries } = readWorldbookEntries(payload);
  if (Array.isArray(rawEntries)) return rawEntries;
  if (rawEntries && typeof rawEntries === 'object') return Object.values(rawEntries as Record<string, unknown>);
  // Compatibility for artifacts generated before worldbooks became grouped packages.
  if (!payload.format && typeof payload.content === 'string') return [payload];
  return [];
};

const CSS_CATEGORIES: Partial<Record<CollaborationMakerKind, ImportedCssCategory>> = {
  'bubble-theme': 'bubbles', 'whitebox-css': 'whitebox', 'journal-css': 'journal', 'schedule-css': 'schedule', 'psyche-css': 'psyche', 'launcher-widget-css': 'widgets',
};
/** 作品里的 CSS，安装前和导入装扮走同一道检查（utils/importedCssGate.ts）。 */
export const installableCss = (artifact: CollaborationInstallableArtifact): Array<{ category: ImportedCssCategory; css: string }> => {
  const category = CSS_CATEGORIES[artifact.kind];
  const css = artifact.kind === 'bubble-theme' ? artifact.payload.customCss : artifact.payload.css;
  return category && typeof css === 'string' ? [{ category, css }] : [];
};

export const validateInstallableArtifact = (artifact: CollaborationInstallableArtifact): string[] => {
  const errors: string[] = [];
  const requireCss = (regex: RegExp, hint: string) => {
    const css = cssOf(artifact);
    if (!css.trim()) errors.push('作品中缺少可用的 CSS。');
    else errors.push(...validateScopedCss(css, regex, hint).errors);
  };
  if (artifact.kind === 'bubble-theme') {
    const css = typeof artifact.payload.customCss === 'string' ? artifact.payload.customCss : '';
    if (!artifact.payload.user || !artifact.payload.ai) errors.push('气泡主题缺少 user 或 ai 两侧样式。');
    if (css) errors.push(...validateScopedCss(css, BUBBLE_CSS_SCOPE, BUBBLE_CSS_HINT).errors);
  } else if (artifact.kind === 'whitebox-css') requireCss(WHITEBOX_SCOPE_REGEX, WHITEBOX_SCOPE_HINT);
  else if (artifact.kind === 'journal-css') requireCss(JOURNAL_CSS_SCOPE_REGEX, JOURNAL_CSS_SCOPE_HINT);
  else if (artifact.kind === 'schedule-css') requireCss(SCHEDULE_CSS_SCOPE_REGEX, SCHEDULE_CSS_SCOPE_HINT);
  else if (artifact.kind === 'psyche-css') requireCss(psycheSelector, '.sully-psyche*');
  else if (artifact.kind === 'launcher-widget-css') {
    const css = cssOf(artifact);
    if (!css.trim()) errors.push('作品中缺少可用的 CSS。');
    else errors.push(...validateLauncherWidgetCss(css).errors);
  } else if (artifact.kind === 'launcher-widget') {
    const result = validateCustomWidget(artifact.payload, { allowedApps: LAUNCHER_WIDGET_ALLOWED_APPS, omittedApps: LAUNCHER_WIDGET_OMITTED_APPS });
    if (!result.ok) errors.push(result.error);
  } else if (artifact.kind === 'custom-app') {
    // 制作器做出来的是没过审的包，iOS 包装不了：备份恢复来的旧作品照样能预览，安装按钮由这条报错挡住
    if (!packageHas('customAppMaker')) errors.push(packageHas('customApps') ? '此版本仅支持安装通过审核的应用' : CUSTOM_APP_UNSUPPORTED_MESSAGE);
    try { installableToCustomAppPackage(artifact); } catch (error) { errors.push((error as Error).message); }
  }
  else if (artifact.kind === 'appearance-preset' && (!artifact.payload.theme || typeof artifact.payload.theme !== 'object')) errors.push('外观预设缺少 theme 配置。');
  else if (artifact.kind === 'character-card') {
    if (typeof artifact.payload.name !== 'string' || !artifact.payload.name.trim()) errors.push('角色卡缺少名字。');
    if (typeof artifact.payload.systemPrompt !== 'string' || !artifact.payload.systemPrompt.trim()) errors.push('角色卡缺少核心设定。');
  } else if (artifact.kind === 'worldbook') {
    if (typeof artifact.payload.category !== 'string' || !artifact.payload.category.trim()) errors.push('世界书缺少分类名。');
    let entries: unknown[];
    try { entries = worldbookEntriesOf(artifact.payload); }
    catch (error) { return [...errors, (error as Error).message]; }
    if (entries.length === 0) errors.push('世界书缺少条目。');
    entries.forEach((entry, index) => {
      const value = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
      const entryTitle = typeof value.comment === 'string' ? value.comment : value.title;
      if (typeof entryTitle !== 'string' || !entryTitle.trim()) errors.push(`世界书第 ${index + 1} 条缺少标题 comment。`);
      if (typeof value.content !== 'string' || !value.content.trim()) errors.push(`世界书第 ${index + 1} 条缺少正文。`);
      if (value.position !== undefined && (typeof value.position !== 'number' || value.position < 0 || value.position > 6)) errors.push(`世界书第 ${index + 1} 条的注入位置无效。`);
    });
  }
  if (!errors.length) for (const { category, css } of installableCss(artifact)) {
    const { problem } = inspectImportedCss(css, category);
    if (problem) errors.push(importedCssProblemText(problem));
  }
  return errors;
};

const DEFAULT_BUBBLE: BubbleStyle = {
  textColor: '#1e293b', backgroundColor: '#ffffff', borderRadius: 20, opacity: 1,
};

const normalizeBubbleSide = (value: unknown): BubbleStyle => {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    ...DEFAULT_BUBBLE,
    ...Object.fromEntries(Object.entries(source).filter(([, entry]) => ['string', 'number'].includes(typeof entry))),
    textColor: typeof source.textColor === 'string' ? source.textColor : DEFAULT_BUBBLE.textColor,
    backgroundColor: typeof source.backgroundColor === 'string' ? source.backgroundColor : DEFAULT_BUBBLE.backgroundColor,
    borderRadius: typeof source.borderRadius === 'number' ? source.borderRadius : DEFAULT_BUBBLE.borderRadius,
    opacity: typeof source.opacity === 'number' ? source.opacity : 1,
  } as BubbleStyle;
};

export const installableToChatTheme = (artifact: CollaborationInstallableArtifact): ChatTheme => ({
  id: collaborationId('theme'),
  name: String(artifact.payload.name || artifact.title).slice(0, 50),
  type: 'custom',
  user: normalizeBubbleSide(artifact.payload.user),
  ai: normalizeBubbleSide(artifact.payload.ai),
  customCss: typeof artifact.payload.customCss === 'string' ? artifact.payload.customCss : '',
});

const APPEARANCE_KEYS: Array<keyof OSTheme> = [
  'hue', 'saturation', 'lightness', 'darkMode', 'contentColor', 'skin', 'desktopVariant', 'statusBarMode',
  'chatAvatarShape', 'chatAvatarSize', 'chatEmojiSize', 'chatAvatarMode', 'chatAvatarPlacement',
  'chatBubbleStyle', 'chatMessageSpacing', 'chatShowTimestamp', 'chatTimestampPosition', 'chatHeaderStyle', 'chatInputStyle',
  'chatChromeStyle', 'chatBackgroundStyle', 'chatHeaderAlign', 'chatHeaderDensity', 'chatStatusStyle',
  'chatSendButtonStyle', 'chatHideHeaderBuffs', 'chatHideToolTrace',
  'chatAvatarVisibility', 'chatAvatarAlign', 'chatAvatarOffsetY', 'chatBubbleFontSize',
  'chatBubbleLineHeight', 'chatBubbleIndent', 'chatSnapToEdge', 'chatModuleAlign',
];

export const installableToThemePatch = (artifact: CollaborationInstallableArtifact): Partial<OSTheme> => {
  const source = artifact.payload.theme && typeof artifact.payload.theme === 'object'
    ? artifact.payload.theme as Record<string, unknown>
    : {};
  const patch: Partial<OSTheme> = {};
  APPEARANCE_KEYS.forEach(key => {
    if (source[key] !== undefined && ['string', 'number', 'boolean'].includes(typeof source[key])) {
      (patch as Record<string, unknown>)[key] = source[key];
    }
  });
  return patch;
};

export const installableToCharacterPatch = (artifact: CollaborationInstallableArtifact): Partial<CharacterProfile> => ({
  name: String(artifact.payload.name || artifact.title).trim().slice(0, 80),
  description: typeof artifact.payload.description === 'string' ? artifact.payload.description : '',
  systemPrompt: typeof artifact.payload.systemPrompt === 'string' ? artifact.payload.systemPrompt : '',
  worldview: typeof artifact.payload.worldview === 'string' ? artifact.payload.worldview : undefined,
});

export const installableToWorldbooks = (artifact: CollaborationInstallableArtifact): Worldbook[] => {
  const now = Date.now();
  const payload = artifact.payload;
  const entries = worldbookEntriesOf(payload);
  const normalizedEntries = entries.map((entry, index) => {
    const value = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
    return {
      ...value,
      comment: String(value.comment || value.title || `条目 ${index + 1}`).slice(0, 100),
    };
  });
  const category = typeof payload.category === 'string' && payload.category.trim()
    ? payload.category.trim().slice(0, 50)
    : artifact.title.trim().slice(0, 50) || '协同制作';
  const document = readWorldbookEntries(payload).native
    ? { format: SULLY_WORLDBOOK_FORMAT, version: 1, worldbook: { entries: normalizedEntries } }
    : { entries: normalizedEntries };
  return parseStandardWorldbook(JSON.stringify(document), category, now);
};

/** 桌面组件作品 → 校验后的干净模板对象；不合格时抛出给用户看的报错。 */
export const installableToLauncherWidget = (artifact: CollaborationInstallableArtifact): LauncherCustomWidget => {
  const result = validateCustomWidget(artifact.payload, { allowedApps: LAUNCHER_WIDGET_ALLOWED_APPS, omittedApps: LAUNCHER_WIDGET_OMITTED_APPS });
  if (!result.ok) throw new Error(result.error);
  return result.widget;
};

/** App 作品 → 校验后的包，交给应用管理的安装页；不合格时抛出给用户看的报错。 */
export const installableToCustomAppPackage = (artifact: CollaborationInstallableArtifact): CustomAppPackage => {
  const result = validateManifest(artifact.payload.manifest);
  if (!result.ok) throw new Error(result.error);
  const code = typeof artifact.payload.code === 'string' ? artifact.payload.code : '';
  const codeError = validateCustomAppCode(code);
  if (codeError) throw new Error(codeError);
  return { manifest: result.manifest, code, icon: '' };
};

/** @deprecated Prefer installableToWorldbooks; retained for older single-entry callers. */
export const installableToWorldbook = (artifact: CollaborationInstallableArtifact): Worldbook => (
  installableToWorldbooks(artifact)[0]
);

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
const safeStyleText = (value: string): string => value.replace(/<\/style/gi, '<\\/style');

export const buildInstallablePreviewDocument = (artifact: CollaborationInstallableArtifact): string => {
  // 桌面组件模板只在 InstallablePreview 里经 TemplateWidgetFrame 预览，这里不带它的 css
  const css = artifact.kind === 'bubble-theme' ? String(artifact.payload.customCss || '') : artifact.kind === 'launcher-widget' ? '' : cssOf(artifact);
  const title = escapeHtml(artifact.title);
  const common = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>html,body{margin:0;min-height:100%;font-family:system-ui,'Microsoft YaHei',sans-serif;color:#25314a}*{box-sizing:border-box}body{background:#eef1f7}.phone{width:min(100%,430px);min-height:100vh;margin:auto;background:#f7f8fc;overflow:hidden}.label{font-size:10px;letter-spacing:.16em;text-transform:uppercase;opacity:.5}</style><style>${safeStyleText(css)}</style></head><body>`;
  if (artifact.kind === 'bubble-theme' || artifact.kind === 'whitebox-css') {
    const theme = artifact.kind === 'bubble-theme' ? installableToChatTheme(artifact) : null;
    const userStyle = theme ? `background:${theme.user.backgroundColor};color:${theme.user.textColor};border-radius:${theme.user.borderRadius}px;opacity:${theme.user.opacity}` : '';
    const aiStyle = theme ? `background:${theme.ai.backgroundColor};color:${theme.ai.textColor};border-radius:${theme.ai.borderRadius}px;opacity:${theme.ai.opacity}` : '';
    return `${common}<main class="phone sully-chat-root"><header class="sully-chat-header" style="height:88px;padding:30px 16px 12px;display:flex;align-items:center;gap:10px;background:white"><button class="sully-chat-back">‹</button><div class="sully-chat-avatar" style="width:38px;height:38px;border-radius:50%;background:#c4b5fd"></div><div><b class="sully-chat-name">Noir</b><div class="sully-chat-status" style="font-size:11px;opacity:.55">沉浸式协同</div></div><span class="sully-chat-token" style="margin-left:auto;font-size:10px">WORK</span></header><section style="padding:36px 18px"><div class="sully-chat-message sully-chat-message-ai"><div class="sully-chat-message-content"><div class="sully-bubble-ai" style="${aiStyle};display:inline-block;padding:12px 15px;max-width:82%">我把细节都收好了。先看这一版。</div></div></div><div class="sully-chat-message sully-chat-message-user" style="margin-top:18px;text-align:right"><div class="sully-chat-message-content"><div class="sully-bubble-user" style="${userStyle};display:inline-block;padding:12px 15px;max-width:82%">好，我喜欢这个方向。</div></div></div></section><footer class="sully-chat-inputbar" style="position:fixed;bottom:0;width:min(100%,430px);padding:14px;background:white"><div style="height:42px;border-radius:22px;background:#f1f3f8"></div></footer></main></body></html>`;
  }
  if (artifact.kind === 'journal-css') return `${common}<main class="phone sully-journal-root" style="padding:46px 20px"><div class="label">EXCHANGE JOURNAL</div><article class="sully-journal-paper" style="margin-top:18px;padding:28px 24px;min-height:560px;background:#fffdf8;box-shadow:0 18px 50px #5b49601f"><div class="sully-journal-date">2026 · 08 · 29</div><h1 class="sully-journal-title">留给今天的一页</h1><p class="sully-journal-body">她把没有说完的话写在这里。窗外很安静，纸页上留下了一点柔软的光。</p><div class="sully-journal-timeline">22:31 · Noir</div></article></main></body></html>`;
  if (artifact.kind === 'schedule-css') return `${common}<main class="phone" style="padding:70px 18px"><section class="sully-schedule-root sully-schedule-card" style="--schedule-bg:#21192b;--schedule-text:#f8f3ff;--schedule-accent:#c9a7ff;background:var(--schedule-bg);color:var(--schedule-text);border-radius:24px;padding:20px"><header class="sully-schedule-header"><div class="label">TODAY</div><h2>Noir 的日程</h2></header><div class="sully-schedule-list"><div class="sully-schedule-item sully-schedule-item-current" style="padding:14px;border-left:3px solid var(--schedule-accent)"><b class="sully-schedule-time">22:30</b><div class="sully-schedule-activity">整理协同作品</div><small class="sully-schedule-description">检查预览并把作品归档。</small></div><div class="sully-schedule-item" style="padding:14px"><b class="sully-schedule-time">23:20</b><div class="sully-schedule-activity">夜间阅读</div></div></div></section></main></body></html>`;
  if (artifact.kind === 'psyche-css') return `${common}<main class="phone" style="padding:90px 20px"><div class="sully-psyche"><section class="sully-psyche-card" style="padding:18px;border-radius:18px;background:#211b38;color:#f5e9c9;border:1px solid #e7c27666"><div class="sully-psyche-title">心象 · ECHO</div><p class="sully-psyche-preview">她说喜欢……那就再把边缘收得更干净一点。</p><div class="sully-psyche-body">先确认保存位置，再交给她使用。</div></section></div></main></body></html>`;
  if (artifact.kind === 'launcher-widget-css') {
    // 结构照 components/launcher/WidgetCard.tsx 与各信息组件实际渲染出的 DOM；外层 div 对应桌面格子 LauncherGridCell
    const cell = (kind: string, size: string, span: string, inner: string) => `<div class="sully-widget" data-widget-kind="${kind}" data-widget-size="${size}" style="width:100%;align-self:center;aspect-ratio:${size.replace('x', '/')};${span}">${inner}</div>`;
    const card = (kind: string, size: string, layout: string, inner: string) => `<button type="button" class="sully-widget-card" data-widget-kind="${kind}" data-widget-size="${size}" data-widget-look="glass" style="position:relative;width:100%;height:100%;overflow:hidden;text-align:left;border-radius:${size.endsWith('x1') ? 24 : 28}px;color:#fff;font:inherit;background:rgba(255,255,255,.10);border:1px solid rgba(255,255,255,.14);box-shadow:0 8px 32px rgba(0,0,0,.15);${layout}">${inner}</button>`;
    const avatar = (size: number, radius: string, badge = '') => `<span class="sully-widget-avatar" style="position:relative;flex-shrink:0;display:block;width:${size}px;height:${size}px"><span style="position:absolute;inset:0;border-radius:${radius};background:rgba(255,255,255,.18);border:1.5px solid rgba(255,255,255,.28);display:grid;place-items:center;font-weight:700">N</span>${badge}</span>`;
    const badge = '<span class="sully-widget-badge" style="position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:#ef4444;color:#fff;font-size:10px;font-weight:700;display:inline-flex;align-items:center;justify-content:center">2</span>';
    const chatPreview = card('chatPreview', '4x2', 'display:flex;align-items:center;gap:14px;padding:16px', `${avatar(68, '16px', badge)}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:6px"><span class="sully-widget-header" style="display:flex;align-items:center;gap:6px"><span class="sully-widget-title" style="flex:1;font-size:14px;font-weight:700">Noir</span><span class="sully-widget-time" style="font-size:10px;opacity:.6">21:18</span></span><span style="font-size:12.5px;line-height:1.6"><span class="sully-widget-text">今天也辛苦啦，早点休息。</span></span></span>`);
    const charStatus = card('charStatus', '2x2', 'display:flex;flex-direction:column;gap:8px;padding:14px', `<span class="sully-widget-header" style="display:flex;align-items:center;gap:8px">${avatar(32, '50%')}<span class="sully-widget-title" style="flex:1;font-size:12px;font-weight:700">Noir</span></span><span style="flex:1;display:flex;flex-direction:column;justify-content:center;gap:2px;font-size:14px"><span class="sully-widget-emoji" style="font-size:26px;line-height:1">📷</span><span class="sully-widget-text" style="font-weight:700">整理照片</span><span class="sully-widget-meta" style="font-size:10.5px;opacity:.65">21:00 · 书房</span></span><span class="sully-widget-row" style="display:inline-flex;width:fit-content;gap:4px;padding:2px 8px;border-radius:999px;font-size:10.5px;background:rgba(255,255,255,.12)"><span class="sully-widget-emoji">😪</span><span class="sully-widget-label">有点困</span></span>`);
    const bank = card('bankMonth', '2x2', 'display:flex;flex-direction:column;padding:14px', `<span class="sully-widget-title" style="font-size:11px;font-weight:600;opacity:.65">11月支出</span><span class="sully-widget-value" style="margin-top:2px;font-size:24px;font-weight:700">¥1,280</span><span style="flex:1"></span>${[['收入', '¥5,000'], ['结余', '¥3,720']].map(([name, value]) => `<span class="sully-widget-row" style="display:flex;align-items:baseline;gap:8px;padding:4px 0;border-top:1px solid rgba(255,255,255,.14)"><span class="sully-widget-label" style="font-size:10.5px;opacity:.65">${name}</span><span class="sully-widget-value" style="flex:1;text-align:right;font-size:13px;font-weight:600">${value}</span></span>`).join('')}`);
    const anniversary = card('anniversary', '2x1', 'display:flex;align-items:center;gap:8px;padding:0 14px', `<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="sully-widget-title" style="font-size:13px;font-weight:700">在一起</span><span class="sully-widget-time" style="font-size:10px;opacity:.6">2026-07-25</span></span><span style="flex-shrink:0;display:flex;align-items:baseline;gap:2px;font-size:20px;font-weight:700;line-height:1"><span class="sully-widget-label" style="font-size:11px;opacity:.65">已经</span><span class="sully-widget-value">128</span><span class="sully-widget-label" style="font-size:11px;opacity:.65">天</span></span>`);
    const shortcut = card('chatShortcut', '1x1', 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;background:transparent;border:0;box-shadow:none', `${avatar(56, '50%', badge)}<span class="sully-widget-title" style="font-size:11px">Noir</span>`);
    return `${common}<main class="phone" style="padding:56px 18px;background:linear-gradient(160deg,#59607a,#8d7f9c 55%,#c7a59a)"><div class="label" style="color:#fff">${title}</div><div style="margin-top:16px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px">${cell('chatPreview', '4x2', 'grid-column:span 4;grid-row:span 2', chatPreview)}${cell('charStatus', '2x2', 'grid-column:span 2;grid-row:span 2', charStatus)}${cell('bankMonth', '2x2', 'grid-column:span 2;grid-row:span 2', bank)}${cell('anniversary', '2x1', 'grid-column:span 2', anniversary)}${cell('chatShortcut', '1x1', '', shortcut)}</div></main></body></html>`;
  }
  if (artifact.kind === 'appearance-preset') {
    const patch = installableToThemePatch(artifact);
    const hue = typeof patch.hue === 'number' ? patch.hue : 260;
    const content = typeof patch.contentColor === 'string' ? patch.contentColor : '#f7f5ff';
    return `${common}<main class="phone" style="padding:54px 22px;background:hsl(${hue} 45% 94%)"><div class="label">${title}</div><section style="margin-top:20px;padding:22px;border-radius:28px;background:${escapeHtml(content)}"><h1 style="font-size:28px;margin:0">SullyOS</h1><p style="opacity:.58">外观预设 · 即时预览</p><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:40px">${['聊天','日记','小屋','音乐','日程','设置'].map(label => `<div style="aspect-ratio:1;border-radius:22px;background:white;display:grid;place-items:center;box-shadow:0 10px 28px #4a3d6612">${label}</div>`).join('')}</div></section></main></body></html>`;
  }
  if (artifact.kind === 'worldbook') {
    let books: Worldbook[] = [];
    try { books = installableToWorldbooks(artifact); } catch { /* validation explains malformed entries */ }
    const category = escapeHtml(String(artifact.payload.category || artifact.title));
    const rows = books.map(book => {
      const mode = book.constant ? '常驻' : `触发：${escapeHtml((book.key || []).join('、') || '未设置')}`;
      const position = WORLDBOOK_POSITION_LABELS[book.position ?? 1];
      return `<article style="padding:18px 0;border-top:1px solid #dfe4ec"><div style="display:flex;align-items:center;gap:8px"><b style="font-size:15px">${escapeHtml(book.title)}</b><span style="font-size:10px;padding:3px 7px;border-radius:999px;background:#e8f5ee;color:#17734a">${mode}</span></div><div style="margin-top:7px;font-size:11px;color:#758096">${escapeHtml(position)} · 顺序 ${book.order ?? 100}</div><p style="margin:10px 0 0;white-space:pre-wrap;font-size:13px;line-height:1.65;color:#44506a">${escapeHtml(book.content)}</p></article>`;
    }).join('');
    return `${common}<main class="phone" style="padding:46px 22px"><div class="label">SULLYOS WORLDBOOK</div><h1 style="margin:9px 0 4px;font-size:25px">${category}</h1><p style="margin:0 0 24px;color:#8791a5;font-size:12px">${books.length} 个条目 · 将作为同一分类保存</p><section style="background:white;padding:0 18px;border-radius:22px">${rows || '<p style="padding:24px;color:#9aa3b3">暂无可预览的有效条目</p>'}</section></main></body></html>`;
  }
  if (artifact.kind === 'custom-app') {
    // 只静态展示，不运行 App；语法错误由 validateInstallableArtifact 显示在预览下方并挡住安装，manifest 合法时照常展示权限和可读源码。
    // 自带的桌面组件只列名字和尺寸：模板只能经 TemplateWidgetFrame 显示，装上之前在安装页看得到预览
    const parsed = validateManifest(artifact.payload.manifest);
    const code = typeof artifact.payload.code === 'string' ? artifact.payload.code : '';
    if (parsed.ok && code.trim() && new TextEncoder().encode(code).byteLength <= PACKAGE_CODE_MAX_BYTES) {
      const { manifest } = parsed;
      const tag = (text: string) => ` <span style="font-size:10px;padding:2px 6px;border-radius:999px;background:#eef1f7;color:#5b6478">${text}</span>`;
      const permissions = manifest.permissions.map(permission => `<li>${escapeHtml(CUSTOM_APP_PERMISSION_TEXT[permission])}${manifest.requiredPermissions?.includes(permission) ? tag('必需') : ''}${customAppPurposesOf(permission, manifest.modelPurposes).length ? `<ul>${customAppPurposesOf(permission, manifest.modelPurposes).map(purpose => `<li>${escapeHtml(purpose.label)}${tag(CUSTOM_APP_TRIGGER_TEXT[purpose.trigger])}</li>`).join('')}</ul>` : ''}${permission === 'write' ? `<ul>${(manifest.writePurposes ?? []).map(purpose => `<li>${escapeHtml(purpose.label)}${tag(CUSTOM_APP_TRIGGER_TEXT[purpose.trigger])}<br><span style="color:#8791a5">${escapeHtml(customAppWriteTargetText(purpose))}</span></li>`).join('')}</ul>` : ''}${permission === 'write' && manifest.imageUrls?.length ? `<p style="margin:4px 0 0;color:#8791a5">卡片里的外部图片</p><ul>${manifest.imageUrls.map(url => `<li style="word-break:break-all;font:11px/1.5 ui-monospace,Menlo,monospace;color:#8791a5">${escapeHtml(url)}</li>`).join('')}</ul>` : ''}${permission === 'network' && manifest.requests?.length ? `<ul>${manifest.requests.map(request => `<li>${escapeHtml(request.label)}<br><span style="word-break:break-all;font:11px/1.5 ui-monospace,Menlo,monospace;color:#8791a5">${escapeHtml(`${request.method} ${request.url}`)}</span></li>`).join('')}</ul>` : ''}${permission === 'network' && manifest.secrets?.length ? `<p style="margin:4px 0 0;color:#8791a5">需填写的密钥</p><ul>${manifest.secrets.map(secret => `<li>${escapeHtml(secret.label)}<br><span style="color:#8791a5">发送至 ${escapeHtml(secret.host)}</span></li>`).join('')}</ul>` : ''}</li>`).join('')
        + (manifest.shortcuts?.length ? `<li>${CUSTOM_APP_SHORTCUTS_TEXT}<ul>${manifest.shortcuts.map(shortcut => `<li>${escapeHtml(shortcut.label)}${tag(shortcut.scenes.map(scene => CUSTOM_APP_SCENE_TEXT[scene]).join('、'))}<br><span style="color:#8791a5">${escapeHtml(shortcut.description)}${shortcut.params?.length ? `<br>参数：${escapeHtml(shortcut.params.map(param => param.label).join('、'))}` : ''}</span></li>`).join('')}</ul></li>` : '');
      return `${common}<main class="phone" style="padding:46px 22px"><h1 style="margin:0;font-size:24px">${escapeHtml(manifest.name)}</h1><p style="margin:6px 0 0;font-size:12px;color:#8791a5">${escapeHtml(manifest.author)} · v${escapeHtml(manifest.version)}</p>${manifest.description ? `<p style="white-space:pre-wrap;font-size:13px;line-height:1.65">${escapeHtml(manifest.description)}</p>` : ''}<section style="margin-top:18px;background:white;padding:14px 18px;border-radius:18px;font-size:13px;line-height:1.7"><b style="font-size:12px;color:#758096">申请的权限</b>${permissions ? `<ul style="margin:6px 0 0;padding-left:18px">${permissions}</ul>` : '<p style="margin:6px 0 0">仅使用自身的存储</p>'}</section>${manifest.widgets?.length ? `<section style="margin-top:12px;background:white;padding:14px 18px;border-radius:18px;font-size:13px;line-height:1.7"><b style="font-size:12px;color:#758096">桌面组件</b><ul style="margin:6px 0 0;padding-left:18px">${manifest.widgets.map(widget => `<li>${escapeHtml(widget.name)}${tag(escapeHtml(widget.sizes.join('、')))}</li>`).join('')}</ul></section>` : ''}<pre style="margin-top:18px;white-space:pre-wrap;word-break:break-all;font:12px/1.6 ui-monospace,Menlo,monospace;background:white;padding:16px;border-radius:18px">${escapeHtml(code)}</pre></main></body></html>`;
    }
  }
  return `${common}<main class="phone" style="padding:54px 24px"><div class="label">${escapeHtml(COLLABORATION_MAKER_MAP[artifact.kind].label)}</div><h1>${title}</h1><pre style="white-space:pre-wrap;font:14px/1.7 system-ui;background:white;padding:20px;border-radius:20px">${escapeHtml(JSON.stringify(artifact.payload, null, 2))}</pre></main></body></html>`;
};
