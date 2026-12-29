
export enum AppID {
  Launcher = 'launcher',
  Settings = 'settings',
  Character = 'character',
  Chat = 'chat',
  GroupChat = 'group_chat', 
  Gallery = 'gallery',
  SpaceManager = 'space_manager',
  Music = 'music',
  Browser = 'browser',
  ThemeMaker = 'thememaker', // Legacy shortcut ID; opens the embedded bubble maker, not an installed App.
  Appearance = 'appearance',
  Date = 'date',
  User = 'user',
  Journal = 'journal',
  Schedule = 'schedule',
  Room = 'room',
  CheckPhone = 'check_phone',
  DesktopPet = 'desktop_pet',
  FriendFeed = 'friend_feed',
  Social = 'social',
  Study = 'study',
  FAQ = 'faq',
  Game = 'game',
  Worldbook = 'worldbook', 
  Novel = 'novel', 
  Bank = 'bank', // New App
  XhsStock = 'xhs_stock', // XHS image stock for publishing
  SpecialMoments = 'special_moments', // Valentine's Day & future events
  XhsFreeRoam = 'xhs_free_roam', // Character autonomous XHS activity
  Songwriting = 'songwriting', // Songwriting / Lyric creation app
  Call = 'call', // 语音电话测试（MiniMax TTS）
  Companion = 'companion', // 同行：独立的持续看听 demo
  VoiceDesigner = 'voice_designer', // 捏声音 — MiniMax 音色设计器
  Guidebook = 'guidebook', // 攻略本 — 角色攻略用户小游戏
  LifeSim = 'lifesim', // 模拟人生 — 与角色共同经营的小世界
  MemoryPalace = 'memory_palace', // 记忆宫殿 — 七个房间可视化
  Handbook = 'handbook', // 手账 — 跨角色聚合的生活留痕本（LLM 代笔 + 角色生活流陪伴）
  QQBridge = 'qq_bridge', // QQ 桥接 — 通过 NapCat 把 QQ 私聊接入当前角色，共享 IndexedDB 上下文
  HotNews = 'hot_news', // 热点 — 分时段召回的多平台热榜可视化（决定角色可能聊起的话题）
  VRWorld = 'vrworld', // 彼方 — 角色自主登入的虚拟世界（定时驱动，房间里看小说/听歌/留言，产出活动卡注入聊天+记忆）
  CharCreatorDev = 'char_creator_dev', // 捏脸系统开发模式 — 仅开发模式可见，向捏人器指定类目追加自定义部件
  WorldHome = 'world_home', // 家园 — 同世界观多角色共同生活的大世界（观测驱动演绎，每角色独立 LLM 调用 + NPC 世界引擎）
  CustomApp = 'custom_app', // 自定义 App 的运行页 — 没有自己的图标，由 openCustomApp(id) 打开（docs/custom-apps.md）
  AppManager = 'app_manager', // 应用管理 — 已安装的自定义 App 的授权、停用、卸载，内置应用的开关（docs/custom-apps.md）
  AppMarket = 'app_market', // 应用市场 — 浏览、搜索和安装过审的自定义 App（docs/custom-apps.md）
  LifeRecord = 'life_record', // 生活记录 — 独立全景日历与日常健康轻打卡（饮食/锻炼跟练/饮水/睡眠/生理期/药盒/待办/记账）
}

export interface SystemLogContext {
    /** 应用版本与构建标识，随单条日志导出便于定位构建版本 */
    build?: string;
    /** 请求所属功能分类，如 llm / embedding / vector-db / amsg2 / music / tts / backup / mcp 等 */
    category?: string;
    /** 失败细分形态：blocked / timeout / offline / mixed-content / bad-url / stream-interrupted / aborted / http-status / console-error / unknown */
    failureKind?: string;
    /** 具体子操作，如 提交即时对话 (/instant-chat)、PROPFIND、tools/call:search 等 */
    operation?: string;
    method?: string;
    /** 已脱敏的请求 URL（不含中转令牌、密钥查询参数或账号口令） */
    url?: string;
    host?: string;
    /** 转发通道：direct / proxy-worker / amsg-relay / mcp-proxy / same-origin */
    via?: string;
    /** 经由代理或中转时的实际目标上游域名 */
    upstreamTarget?: string;
    /** 命中的本地配置来源说明，如「对话 API（预设：OpenRouter）」 */
    configSource?: string;
    /** 请求体中的模型标识（仅模型类请求） */
    model?: string;
    httpStatus?: number;
    statusText?: string;
    contentType?: string;
    requestId?: string;
    cfRay?: string;
    retryAfter?: string;
    cause?: string;
    durationMs?: number;
    /** 响应头到达耗时（仅已收到响应头后在流式读取阶段中断时存在） */
    headersMs?: number;
    /** no-cors 连通性复检结果（异步回填） */
    reachability?: string;
    /** 归属信息来源：explicit = 调用点显式传入；ambient = 仅取发起时的前台界面快照 */
    attributionMode?: 'explicit' | 'ambient';
    appName?: string;
    charName?: string;
    purpose?: string;
    /** 发起时 -> 失败时的页面可见性，如 visible -> hidden */
    visibility?: string;
    /** 请求在飞期间页面是否进入过后台/锁屏 */
    backgroundedDuringRequest?: boolean;
    /** 精简后的调用栈入口线索 */
    caller?: string;
}

export interface SystemLog {
    advice?: { title: string; action: string };
    /** 仅静默收入日志池供回看与复制，不主动弹出状态栏顶部红色提醒胶囊 */
    silent?: boolean;
    id: string;
    timestamp: number;
    /** 便于直接阅读的本地时间字符串（含时区偏移） */
    time?: string;
    type: 'error' | 'network' | 'system';
    source: string;
    message: string;
    context?: SystemLogContext;
    detail?: string;
}

export interface AppConfig {
  id: AppID;
  name: string;
  icon: string;
  color: string;
}

export interface DesktopDecoration {
  id: string;
  type: 'image' | 'preset';
  content: string; // data URI for image, SVG data URI or emoji for preset
  x: number;       // percentage 0-100
  y: number;       // percentage 0-100
  scale: number;   // multiplier (0.2 - 3)
  rotation: number; // degrees (-180 to 180)
  opacity: number;  // 0-1
  zIndex: number;
  flip?: boolean;
}

export type ScheduleCardPresetId =
  | 'original'
  | 'cream'
  | 'sakura'
  | 'mint'
  | 'twilight'
  | 'midnight'
  | 'custom';

/** 全局日程卡片皮肤：所有桌面组件、房间页与聊天日程弹窗共用。 */
export interface ScheduleCardAppearance {
  preset?: ScheduleCardPresetId;
  /** preset='custom' 时使用；支持颜色或 CSS 渐变。 */
  background?: string;
  textColor?: string;
  accentColor?: string;
  /** 仅允许 .sully-schedule-* 作用域的进阶美化。 */
  customCss?: string;
  /** 非原版配色时，桌面小组件仍用毛玻璃透出壁纸、沿用桌面字色，只保留配色里的强调色。 */
  desktopGlass?: boolean;
}

export type JournalAppearancePresetId =
  | 'original'
  | 'letterpress'
  | 'sakura'
  | 'forest'
  | 'midnight';

/** 交换日记 App 的全局皮肤。预设负责开箱即用，自定义 CSS 最后注入并可覆盖预设。 */
export interface JournalAppearance {
  preset?: JournalAppearancePresetId;
  /** 仅允许 .sully-journal-* 作用域，避免样式影响其它 App。 */
  customCss?: string;
}

/** 默认桌面坐标网格里的一个条目。id 是 App 的 AppID 值，或 `widget:` 开头的组件 id；坐标是左上角格子，0 起。 */
export interface LauncherLayoutItem {
  id: string;
  page: number;
  col: number;
  row: number;
  /** 只对组件有意义：这个实例在这个方向上选的宽 / 高（格数）。不写就是该组件在该方向的默认尺寸。 */
  w?: number;
  h?: number;
}

/** 一个桌面组件实例的设置。在 OSTheme.launcherWidgetInstances 里以布局条目 id 为键。 */
export interface LauncherWidgetInstance {
  config?: Record<string, string>;
}

/** 用户自带的模板组件：一段不含脚本的 HTML + CSS，用占位符取数据。 */
export interface LauncherCustomWidget {
  id: string;
  name: string;
  /** 可选尺寸，写成「宽x高」（如 "2x2"），第一个是默认尺寸。 */
  sizes: string[];
  html: string;
  css: string;
  /** 点击组件后打开的 App id；不填则点击不打开任何 App。 */
  open?: string;
}

/** 默认桌面一个方向（竖屏 / 横屏）的整套摆放。读写规则见 utils/launcherLayout.ts。 */
export interface LauncherLayout {
  items: LauncherLayoutItem[];
}

export interface OSTheme {
  /** 时光契约 App 与桌面月历共用；缺省兼容旧 schedule_app_theme。 */
  timeContractPinnedCovers?: Record<string, string>;
  scheduleAppTheme?: 'system' | 'cyber' | 'soft' | 'minimal';
  storyAppearance?: import('./utils/meetingAppearance').MeetingAppearance;
  hue: number;
  saturation: number;
  lightness: number;
  wallpaper: string;
  /** 独立锁屏壁纸；未设置时跟随桌面 wallpaper。 */
  lockWallpaper?: string;
  darkMode: boolean;
  contentColor?: string;
  /** 冷启动时是否播放整机开机过场。默认开启（undefined 视为 true）。 */
  bootAnimationEnabled?: boolean;
  /** 整机开场风格；未设置时使用水母。关闭动画时仍保留选择。 */
  bootAnimationStyle?: 'classic' | 'jellyfish';
  /** 进入聊天或切换角色时是否播放角色登场过场。默认开启。 */
  chatCharacterSwitchAnimationEnabled?: boolean;
  /** App 代码块加载较慢时是否显示加载柔光动画。默认开启；超时恢复页不受影响。 */
  appLoadingAnimationEnabled?: boolean;
  /** 桌面整体皮肤。'animalcrossing' = 动森风格（NookPhone 彩色圆角图标 + 暖色界面）；
   *  'mobilegame' = 二次元手游首页风格（角色卡 + 等级经验条 + 货币栏 + 网格卡 + 罗盘 dock）；
   *  'tamagotchi' = 电子宠物养成机（桌面即角色的小屋舞台 + 四颗糖果实体键）。默认 'default'。 */
  skin?: 'default' | 'animalcrossing' | 'mobilegame' | 'tamagotchi' | 'companion' | 'homely';
  /** 独立主题首页的常用应用。按固定入口名保存替换项，未设置的入口沿用该主题的原有动作。 */
  homeShortcuts?: Partial<Record<'homely' | 'tamagotchi' | 'mobilegame' | 'companion', Record<string, AppID>>>;
  /** 居家桌面配色；旧存档默认奶油杏橙，随主题保存。 */
  homelyPalette?: 'apricot' | 'blue' | 'rose' | 'lilac' | 'oat';
  /** 锁定居家陪伴对象；不跟随其他 App 的当前聊天角色切换。 */
  homelyLockedCharacterId?: string;
  /** 默认桌面的视觉版本：纸感是现行默认，nostalgia 是用户主动选择的最初粉绿白玻璃界面。 */
  desktopVariant?: 'paper' | 'nostalgia';
  desktopClockStyle?: 'serif' | 'bold' | 'system';
  /** 动森皮肤下，聊天 App 是否也跟随换成动森界面。默认 true（undefined 视为 true）。关掉则聊天保持原样式。 */
  acnhChatSync?: boolean;
  launcherWidgetImage?: string; // DEPRECATED: always stripped on load — never renders.
  launcherWidgets?: Record<string, string>; // slots: 'tl' | 'tr' | 'wide' | 'dsq' (legacy 'bl' / 'br' are banned)
  /** 默认桌面长按编辑后的 App / Dock / 第二页风车组件顺序。 */
  launcherAppOrder?: string[];
  launcherDockOrder?: string[];
  launcherPinwheelOrder?: Array<'music' | 'appsA' | 'appsB' | 'image'>;
  /** 默认桌面按方向保存的坐标网格布局（App 与组件，不含 Dock）；某个方向没存过时由上面几项旧字段实时推出，见 utils/launcherLayout.ts。 */
  launcherLayouts?: { portrait?: LauncherLayout; landscape?: LauncherLayout };
  /** 默认桌面组件可见性；旧存档未设置时保持显示。随主题备份。 */
  launcherMusicVisible?: boolean;
  launcherImageVisible?: boolean;
  /** 默认桌面组件实例的设置，键是布局条目 id（`widget:<kind>` 或 `widget:<kind>#<后缀>`）；带 `#` 的键同时表示这个实例在桌面上。 */
  launcherWidgetInstances?: Record<string, LauncherWidgetInstance>;
  /** 从桌面移除的默认组件 id（音乐和方图仍用上面两个开关）；布局里的坐标保留，加回时回到原位。 */
  launcherRemovedWidgets?: string[];
  /** 四种特殊皮肤共用的组件页。布局与实例独立，模板、样式沿用本主题的组件库。 */
  homeWidgetPage?: Pick<OSTheme, 'launcherLayouts' | 'launcherWidgetInstances' | 'launcherRemovedWidgets' | 'launcherMusicVisible'>;
  /** 用户自带的模板组件定义，种类 id 为 `custom:<模板 id>`。 */
  launcherCustomWidgets?: LauncherCustomWidget[];
  /** 默认桌面组件的自定义 CSS，选择器限定在 .sully-widget 作用域内，见 utils/launcherWidgetCss.ts。 */
  launcherWidgetCss?: string;
  /** 系统样式：桌面、底栏、状态栏、锁屏等系统界面的自定义 CSS，见 docs/system-style.md。 */
  systemCustomCss?: string;
  /** 自定义透明图标是否保留原始轮廓并移除系统圆角底框。默认 false。 */
  preserveCustomIconOutlines?: boolean;
  /** 默认皮肤桌面「正在播放」音乐卡片改用浅色系样式（新安装默认 true）。 */
  nowPlayingWidgetLight?: boolean;
  /** 日程卡片统一皮肤：桌面、全屏、房间与聊天内同步。 */
  scheduleCardAppearance?: ScheduleCardAppearance;
  /** 交换日记 App 全局皮肤与自定义 CSS。 */
  journalAppearance?: JournalAppearance;
  desktopDecorations?: DesktopDecoration[];
  customFont?: string;
  /** 顶部时间栏布局：安全显示（安全区下方）/ 紧凑显示（嵌入安全区）/ 完全隐藏。 */
  statusBarMode?: 'standard' | 'compact' | 'hidden';
  /** @deprecated 旧版两档开关，仅用于兼容已有存档；新设置写入 statusBarMode。 */
  hideStatusBar?: boolean;
  // Chat UI customization (global)
  chatAvatarShape?: 'circle' | 'rounded' | 'square';
  chatAvatarSize?: 'small' | 'medium' | 'large';
  /** 聊天表情包大小三挡：小 96px（默认）/ 中 128px / 大 160px（旧版尺寸）。经 --sully-emoji-size CSS 变量生效 */
  chatEmojiSize?: 'small' | 'medium' | 'large';
  chatAvatarMode?: 'grouped' | 'every_message';
  /** 头像位置：气泡旁（默认）/ 每轮消息组上方（固定每轮一次） */
  chatAvatarPlacement?: 'beside' | 'above_group';
  /** True after explicitly choosing avatar visibility or placement over the current whitebox. */
  chatAvatarLayoutManual?: boolean;
  // ── 聊天细节微调（外观 → 聊天细节）。收编自社区白框美化 CSS，全部可选，缺省 = 现状。
  //    经 utils/chatFineTuneCss.ts 生成 CSS 注入 .sully-chat-root；手动头像选择由独立优先级层生效。
  /** 头像显示：双侧 / 隐藏角色侧 / 隐藏用户侧 / 全部隐藏 */
  chatAvatarVisibility?: 'both' | 'hide_ai' | 'hide_user' | 'hide_both';
  /** 头像与气泡的对齐：底部（默认）/ 顶部 / 垂直居中 */
  chatAvatarAlign?: 'bottom' | 'top' | 'center';
  /** 头像垂直微调 px（负上正下），0/undefined = 不调 */
  chatAvatarOffsetY?: number;
  /** 气泡正文字号 px，0/undefined = 默认 */
  chatBubbleFontSize?: number;
  /** 气泡正文行距（如 1.35），0/undefined = 默认 */
  chatBubbleLineHeight?: number;
  /** 气泡与头像侧的间距 px，0/undefined = 默认（48px） */
  chatBubbleIndent?: number;
  /** 隐藏头像的一侧是否贴边（收回头像空位） */
  chatSnapToEdge?: boolean;
  /** HTML 卡片 / 心象卡片 / 音乐卡片的出现位置：缺省/'center' = 水平居中（默认），'anchor' = 贴气泡列
   *  （头像位，不随贴边/缩进挪动，即旧版观感）。经 MessageItem 布局属性生效（不走注入 CSS），
   *  同属聊天细节微调字段、可按角色覆盖 */
  chatModuleAlign?: 'anchor' | 'center';
  chatBubbleStyle?: 'modern' | 'flat' | 'outline' | 'shadow' | 'wechat' | 'ios';
  chatMessageSpacing?: 'compact' | 'default' | 'spacious';
  chatShowTimestamp?: 'always' | 'hover' | 'never';
  /** 消息组末气泡下方（默认）、可见头像正下方，或按 5 分钟分段在上方居中。 */
  chatTimestampPosition?: 'below' | 'below_avatar' | 'top_center';
  /** True after explicitly choosing timestamp visibility or position over the current whitebox. */
  chatTimestampLayoutManual?: boolean;
  chatHeaderStyle?: 'default' | 'minimal' | 'gradient' | 'wechat' | 'telegram' | 'discord' | 'pixel';
  chatInputStyle?: 'default' | 'rounded' | 'flat' | 'wechat' | 'ios' | 'telegram' | 'discord' | 'pixel';
  chatChromeStyle?: 'soft' | 'flat' | 'floating' | 'pixel';
  chatDefaultBubbleStyle?: string;
  /** Wallpaper supplied by the active whitebox, underneath independent background selections. */
  chatWhiteboxBackground?: { image: string; style: 'plain' | 'grid' | 'paper' | 'mesh'; css?: string } | null;
  chatBackground?: string;
  chatBackgroundStyle?: 'plain' | 'grid' | 'paper' | 'mesh';
  chatHeaderAlign?: 'left' | 'center';
  chatHeaderDensity?: 'compact' | 'default' | 'airy';
  chatStatusStyle?: 'subtle' | 'pill' | 'dot';
  chatSendButtonStyle?: 'circle' | 'pill' | 'minimal';
  /** 聊天「白框」自定义 CSS：作用于 .sully-chat-root 下的顶栏、输入栏与消息布局钩子。
   *  可换色 / 贴图 / 改外形 / 挪位；稳定选择器清单见 ChromeCssEditor。 */
  chatChromeCustomCss?: string;
  /** 心象外观的全局默认值；不包含显示开关或生成提示词。 */
  chatProfileAppearance?: import('./utils/chatProfileAppearance').ChatProfileAppearance;
  chatPsyche?: import('./utils/psycheAppearance').PsycheAppearance;
  /** 全局默认「白框提示音」：某角色未单独设提示音时回落到这里。src 同角色版（内置 key / 音频直链 / data:audio）。 */
  chatSound?: { src: string; volume?: number };
  /** 隐藏顶栏的情绪 buff 栏。 */
  chatHideHeaderBuffs?: boolean;
  /** 隐藏云端即时对话气泡下方的「调用了工具」胶囊。 */
  chatHideToolTrace?: boolean;
}

/** 聊天细节微调字段（外观 App「聊天细节微调」区块），可整组按角色覆盖。
 *  与 OSTheme 同名字段一一对应，经 utils/chatFineTuneCss.ts 生成 CSS。 */
export type ChatFineTuneFields = Pick<OSTheme,
  'chatAvatarVisibility' | 'chatAvatarPlacement' | 'chatAvatarLayoutManual' | 'chatAvatarAlign' | 'chatAvatarOffsetY' |
  'chatTimestampLayoutManual' |
  'chatBubbleFontSize' | 'chatBubbleLineHeight' | 'chatBubbleIndent' | 'chatSnapToEdge' |
  'chatModuleAlign'>;

export type ChatAvatarChoice = Pick<ChatFineTuneFields,
  'chatAvatarLayoutManual' | 'chatAvatarVisibility' | 'chatAvatarPlacement' | 'chatSnapToEdge'>;

/** 角色级「聊天装扮」覆盖：enabled=true 时已定义的布局字段逐个覆盖全局，
 *  未定义的字段跟随全局（合并规则见 utils/chatFineTuneCss.ts 的 mergeChatFineTune）。 */
export interface ChatFineTuneOverride extends ChatFineTuneFields {
  enabled?: boolean;
  /** Personal avatar settings may be used while the rest of a saved role layout follows global. */
  avatarWhileFollowing?: ChatAvatarChoice;
}

export interface AppearancePreset {
  id: string;
  name: string;
  createdAt: number;
  theme: OSTheme;
  customIcons?: Record<string, string>;
  chatThemes?: ChatTheme[];
  chatLayout?: ChatLayoutPreset;
}

export interface ChatLayoutPreset {
  id: string;
  name: string;
  createdAt: number;
  chatBg?: string;
  chatBgOpacity?: number;
  headerStyle?: 'default' | 'minimal' | 'immersive';
  inputStyle?: 'default' | 'rounded' | 'flat';
  avatarShape?: 'circle' | 'rounded' | 'square';
  avatarSize?: 'small' | 'medium' | 'large';
  messageLayout?: 'default' | 'compact' | 'spacious';
  showTimestamp?: 'always' | 'hover' | 'never';
  bubbleThemeId?: string;
}

export interface TranslationConfig {
  enabled: boolean;
  sourceLang: string; // e.g. '日本語' - the language messages are displayed in (选)
  targetLang: string; // e.g. '中文' - the language to translate into (译)
}

export interface VirtualTime {
  hours: number;
  minutes: number;
  day: string;
}

export type MinimaxRegion = 'domestic' | 'overseas';

// 语音合成（TTS）服务商。全局三选一：切换后聊天语音条 / 约会 / 电话统一用同一家。
export type TtsProvider = 'minimax' | 'fishaudio' | 'elevenlabs';

// 语音转文字（STT）服务商。电话麦克风收音可选任意已配置 Key 的平台（与 TTS 独立），或浏览器自带免费识别。
export type SttProvider = 'minimax' | 'fishaudio' | 'elevenlabs' | 'doubao';

/** 同行专用：本地完整 MP4 Base64 直传，与识图/对话配置分开。 */
export interface CompanionVideoApiConfig {
  /** Use the shared domestic MiniMax route while keeping these previous video settings available. */
  preferSharedMiniMax?: true;
  /** Omitted on older configurations: retain the generic Base64 video protocol. */
  provider?: 'doubao' | 'minimax' | 'minimax-overseas' | 'zhipu' | 'custom';
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface CompanionSttConfig {
  provider: 'browser' | 'doubao';
  /** Speech console API Key; not the Ark chat/video credential. */
  apiKey: string;
  resourceId: 'volc.seedasr.sauc.duration' | 'volc.seedasr.sauc.concurrent';
}

export interface VisionApiConfig {
  /** 开启后，聊天图片先由独立视觉模型转成文字，再交给主对话模型。 */
  enabled: boolean;
  apiType?: 'openai' | 'anthropic';
  baseUrl: string;
  apiKey: string;
  model: string;
  stream?: boolean;
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: import('./utils/reasoningEffort').ReasoningEffort;
  /** 绑定的预设 ID；保留内联字段作为最新快照，兼容正式版与离线恢复。 */
  presetId?: string;
  /** 绑定或刷新快照时的连接指纹；内联字段被外部直接修改后自动脱离预设。 */
  presetFp?: string;
}

/** 决策模型：只回答封闭题、返回带概率的答案，见 docs/decision-model.md。地址和模型留空用该格式的默认值。 */
/** 决策模型的用途；各自的默认开关见 utils/decisionApi.ts 的 DECISION_USE_DEFAULTS。 */
export type DecisionUse = 'study' | 'smartContext' | 'memoryLinks';

export interface DecisionApiConfig {
  format: 'gemini' | 'openrouter';
  apiKey: string;
  baseUrl: string;
  model: string;
  /** 用户按用途点过的开关；没点过的用途取默认表。 */
  uses?: Partial<Record<DecisionUse, boolean>>;
}

/** A complete dialogue endpoint, separate from TTS/vision configuration. */
export type DialogueApiConfig = Pick<APIConfig, 'baseUrl' | 'apiKey' | 'model' | 'stream' | 'temperature' | 'maxTokens' | 'reasoningEffort' | 'apiType'> & {
  /** 绑定的预设 ID；存在且指纹匹配时实时解析该预设的最新配置。 */
  presetId?: string;
  /** 绑定或刷新快照时的连接指纹；外部直接改内联值后自动视为单独填写。 */
  presetFp?: string;
};

export interface APIConfig {
  apiType?: 'openai' | 'anthropic';
  /** 主对话绑定的预设 ID；内联字段同步保留最新生效值供全仓读取与正式版兼容。 */
  presetId?: string;
  presetFp?: string;
  /** 私聊单次生成上限；未设置沿用 8000，不改变历史范围。 */
  maxTokens?: number;
  /** 推理强度；没设就是「自动」。换成各家字段见 utils/reasoningEffort.ts。 */
  reasoningEffort?: import('./utils/reasoningEffort').ReasoningEffort;
  baseUrl: string;
  apiKey: string;
  // 可选识图中转：给不支持 image_url 的主模型补视觉能力。
  visionApi?: VisionApiConfig;
  // 可选决策模型：不回退主对话 API，没配就走各接入点原来的判断。
  decisionApi?: DecisionApiConfig;
  companionVideoApi?: CompanionVideoApiConfig;
  companionVideoProfiles?: Partial<Record<NonNullable<CompanionVideoApiConfig['provider']>, CompanionVideoApiConfig>>;
  companionVideoProvider?: CompanionVideoApiConfig['provider'];
  companionDialogueApi?: DialogueApiConfig;
  companionTtsProvider?: TtsProvider;
  companionSttProvider?: SttProvider | 'browser' | 'settings';
  companionStt?: CompanionSttConfig;
  /** When enabled, generate a short acknowledgement alongside full-context preparation. */
  companionQuickReply?: boolean;
  companionKeepAwake?: boolean;
  companionContinueAway?: boolean;
  companionQuickApi?: DialogueApiConfig;
  /** Interrupt the current companion reply on new input. Older configurations default to true. */
  companionBargeIn?: boolean;
  /** 情绪 / 意识流评估副 API；全局共用，未配置时回退主对话 API。 */
  emotionApi?: DialogueApiConfig;
  /** 心象手动翻译专用；全局共用，未配置时回退主对话 API。 */
  thinkingTranslationApi?: DialogueApiConfig;
  minimaxApiKey?: string;
  minimaxGroupId?: string;
  // 'domestic' → https://api.minimaxi.com (国内站)
  // 'overseas' → https://api.minimax.io  (海外站)
  // Missing / unknown falls back to domestic.
  minimaxRegion?: MinimaxRegion;
  // 语音服务商三选一。缺省 → 'minimax'。
  ttsProvider?: TtsProvider;
  // 旧存档的 browser 表示尚需手动选择新的转写平台。
  sttProvider?: SttProvider | 'browser';
  // 鱼声 Fish Audio API Key（https://fish.audio/）。仅 ttsProvider === 'fishaudio' 时使用。
  fishAudioApiKey?: string;
  // 鱼声默认模型（s3-pro / s2.1-pro / s2-pro / s1）。缺省 → 's3-pro'。
  // 角色 voiceProfile.fishModel 优先于这个全局默认。
  fishAudioModel?: string;
  // 鱼声 S3 表演指引：开着且模型是 S3 系列时，换用教自由描述指示和成对标签的指南，合成前不再把指示收敛成固定标签。缺省开，只有显式 false 才算关。
  fishS3Directions?: boolean;
  // ElevenLabs BYOK 配置。Voice ID 存在角色 voiceProfile.elevenLabsVoiceId，避免角色串音色。
  elevenLabsApiKey?: string;
  // 缺省使用 eleven_v4；也支持 v4 Turbo、Flash v2.5、v3 和 Multilingual v2。
  elevenLabsModel?: string;
  // 请求级覆盖；v4 / v4 Turbo 只发送稳定度与相似度，保留其他模型的旧参数。
  elevenLabsStability?: number;
  elevenLabsSimilarityBoost?: number;
  elevenLabsStyle?: number;
  elevenLabsUseSpeakerBoost?: boolean;
  // 用户自定义「语音表演指南」——注入到角色 system prompt、教模型怎么写出有情绪的语音台词。
  // minimax / fishaudio / elevenlabs：聊天 + 电话共用，按 TTS 服务商分别存；
  //   留空 → 用内置默认（minimaxTts.VOICE_ACTING_GUIDE / fishAudioTts.FISH_VOICE_ACTING_GUIDE）。
  // dateVoice：见面（DateApp）专用的 [v:xxx] 语音情绪规则，与服务商无关、单独一份；
  //   留空 → 用内置默认（datePrompts.DATE_VOICE_GUIDE）。
  // 在「设置 → 语音与写歌 → 语音提示词」里二次编辑，存 localStorage（随 apiConfig）。
  voicePrompts?: {
    minimax?: string;
    fishaudio?: string;
    elevenlabs?: string;
    dateVoice?: string;
  };
  // Replicate token (r8_xxx) for ACE-Step song generation in 写歌 App.
  aceStepApiKey?: string;
  model: string;
  // Per-API streaming toggle. Some endpoints only support stream:true.
  // Missing → false (默认非流式).
  stream?: boolean;
  // Per-API temperature for chat / 约会 main calls. Missing → 0.85.
  temperature?: number;
}

export type ActiveMsg2Mode = 'fixed' | 'auto' | 'prompted';
export type ActiveMsg2Recurrence = 'none' | 'daily' | 'weekly';

export interface ActiveMsg2GlobalConfig {
  /**
   * 全局总开关：false 时保留 Worker 地址、密钥与各角色配置，暂停本机一切向云端的请求与轮询；
   * undefined / true 均为开启（兼容存量配置）。
   */
  enabled?: boolean;
  /** Confirmed by /config-check, scoped to the Worker URL that was checked. */
  anthropicMessagesSupported?: boolean;
  anthropicMessagesWorkerUrl?: string;
  userId: string;
  /** 单用户 Cloudflare Worker 地址，例如 https://amsg.your-worker.dev */
  workerUrl: string;
  /** 与 worker 约定的共享密钥；配了就每次请求带 X-Client-Token，缺/错 worker 返回 401 */
  serverToken?: string;
  /** 请求经 SullyOS 中转服务器转发（设置里叫「大陆连接优化」），见 utils/amsgRelay.ts */
  useRelay?: boolean;
  /** 中转令牌，在 SullyOS 的 Discord 群里用 /中转令牌 领取。绑着 Discord 账号，只存在本机，不随默认备份导出 */
  relayToken?: string;
  /** 哪些经官方主代理的功能也走中转，缺省都不走。路由表见 utils/proxyRelay.ts */
  relayFeatures?: Partial<Record<import('./utils/relayFeatures').RelayProxyFeature, boolean>>;
  /** 读过哪一版中转数据提醒。没有这一项的人（包括以前只为 2.0 开过中转的）再打开任何一项前要先确认一次 */
  relayConsentVersion?: number;
  /**
   * Worker 上 AMSG_MASTER_KEY 的本机副本（worker 侧用它加密任务内容）。
   * 一键部署自动存；手动部署的用户在「后台连接」的「主密钥」一栏自己填，不填也能连接。
   * 存在这里只为连接码带给新设备、重装时沿用同一把——它一换，之前加密进 D1 的任务就全解不开了，
   * 而 worker 里的值读不回来。
   */
  masterKey?: string;
  /** 上次「连接」（在 worker 端建表）成功的时间 */
  initializedAt?: number;
  /**
   * 推送投递方式：
   * - 'web-push'（缺省）：浏览器/PWA 原生 Web Push（或 APK 原生通道）
   * - 'third-party'：通过第三方推送 App（WxPusher / Bark / MeoW）转发，绕过老 iOS 无 Web Push 限制与 Google FCM 连通性问题
   */
  pushMode?: 'web-push' | 'third-party';
  /** 第三方推送 App 配置（属于个人连接信息，随 BACKEND_CONNECTION_KEYS 在不含后端连接的备份中剥离） */
  thirdPartyPush?: {
    provider: 'wxpusher' | 'bark' | 'meow';
    token: string;
    serverUrl?: string;
  };
  /**
   * 即时对话：聊天的每一轮都交给云端跑（POST /instant-chat），回复走推送回来。
   * 只在设置页那一处开关（开关本身还有连接 / 通知权限 / worker 能力三道门），
   * 关掉就是现在的本地直连生成。
   * undefined = 用户没点过：Worker 连接验证成功过就算开（判定统一走 isInstantChatSwitchedOn）。
   */
  instantChatEnabled?: boolean;
  /**
   * 云端生成（本机拼、云端代跑）按功能的两个开关。缺省时：「云端生成」都开；
   * 「完成时通知」日程关，其余开。`memory` 是「记忆整理」一行，管提取、压缩、消化和门牌整理，没有通知。
   * 取值统一走 utils/cloudGen/settings.ts。
   */
  cloudGen?: Partial<Record<import('./utils/cloudGen/types').CloudGenSwitchKey, { enabled?: boolean; notify?: boolean }>>;
  /**
   * 上一次**明确探到**的「那台 Worker 真的跑得动即时对话吗」
   * （见 ActiveMsgClient.probeInstantChatSupportDetailed）。
   *
   * 只有问到了答案才会写这里：200 + instantTick 写 true，200 但没有 instantTick 写 false。
   * 网络异常、超时、401、5xx 一律不写——那些说明的是线路或配置有问题，不是这台 Worker
   * 的能力，拿它们判死刑的话一次抖动就能把即时对话长期钉死在本地生成。
   *
   * false 时即时对话让位给本地生成，**用户开着也不走** —— 跑不动的 Worker 上这条路是
   * 发一条挂一条，让位比让他对着「已开启」干等强。发消息路上会带冷却地现探一次，
   * 用户更新完 Worker 后自己就翻回来了，不用手动去重开开关。
   *
   * undefined = 还没探过（刚装、没进过设置页），按放行处理：这一档说明我们不知道，
   * 而不是知道它不行；握手时会补探一次，之后就有准数了。
   */
  instantChatSupported?: boolean;
  /**
   * 上一次探到的「那台 Worker 贴的是哪一版 bundle」（GET /config-check 的 workerVersion，
   * 由 ActiveMsgClient.probeInstantChatSupportDetailed / probeWorkerVersion 顺手记下）。
   *
   * 和 AMSG_BUNDLE_VERSION 相等 = 那台 Worker 跑的就是本 App 认的这份代码。即时对话里
   * 需要新协议的回合（SAR 模块生效期的信封回复）靠它判断能不能上云。
   *
   * null = 问到了，但老 bundle 不报这个字段（确实旧）；undefined = 还没探过，按放行处理。
   * 和 instantChatSupported 一样只记探测结果，备份还原时不抄回来。
   */
  workerBundleVersion?: string | null;
  /**
   * 上一次探到的「这台 Worker 能不能把 LLM 凭据存成表里的一行」
   * （GET /capabilities 的 features 含 'llm-credentials'，见 ActiveMsgClient.probeLlmCredentialsSupport）。
   *
   * 达标时排程 / 即时对话只在任务里带一个引用名，换 Key 只要覆盖那一行，已排的任务
   * （含角色自己排的）下次触发自动跟上；不达标就把凭据照旧冻结进任务体。
   *
   * undefined / false 都按「不达标」处理：老路在哪台 Worker 上都跑得通，宁可多冻结
   * 一份凭据，也不要拿新写法去撞一台还不认识它的 Worker。握手时会探一次。
   */
  llmCredentialsSupported?: boolean;
  /**
   * 上一次探到的「这台 Worker 认不认 PUT /client-state 里 value: null 的删行语义」
   * （GET /capabilities 的 features 含 'client-state-delete'，见 ActiveMsgClient.probeWorkerFeatures）。
   *
   * 达标时取回旁路存的大内容后把那一行真的删掉；不达标照旧写空串、留一个空壳。
   * undefined / false 都按「不达标」处理：老 Worker 收到 null 会逐条拒掉。握手时会探一次。
   */
  clientStateDeleteSupported?: boolean;
  /**
   * 上一次问到的 GET /capabilities 特性位，连同问的是哪台 Worker（换了地址就不算数）。
   * 建连接时交给 amsg-client，冷启动第一个请求就知道能不能压缩、能不能只传内容哈希；
   * 每次握手都会重新问一遍。只记问到的答案，没问到不动它。备份还原时不抄回来。
   */
  workerFeatures?: { url: string; features: string[] };
  /**
   * 旁路存储的存量空壳已经扫过一遍的角色 id（见 activeMsgClient 的存量空壳清理）。
   * 每个角色只扫一次：扫完记进来，之后的同步不再为它多读一次云端。
   */
  sidechannelShellsSweptCharIds?: string[];
  updatedAt?: number;
}

export type ActiveMsg2ExpirePolicy = 'expire' | 'force';
export type ActiveMsg2TaskSource = 'user' | 'character';
/** scheduled=待触发/循环中；cancelled 仅短暂存在（取消即从清单移除）。到点后的
 *  一次性任务不改 status——「已发送/已作废」由消息历史现场推导，避免 React 外写角色数据。 */
export type ActiveMsg2TaskStatus = 'scheduled' | 'cancelled';

export interface ActiveMsg2TaskRecord {
  taskUuid: string;
  /** 客户端排程前自造的 uuid v4，与 push metadata 的 amsgClientTaskId 同源——送达归属匹配键。 */
  clientTaskId: string;
  mode: ActiveMsg2Mode;
  /** ISO / datetime-local 字符串，首次触发时间。 */
  firstSendTime: string;
  /**
   * 远端算出来的下一次触发时刻（对账时同步回来）。循环任务按角色所在时区的墙钟推进，
   * 本地拿固定周期自己乘出来的那个一跨夏令时就会偏一小时——显示以这份为准。
   */
  nextSendAt?: string;
  recurrenceType: ActiveMsg2Recurrence;
  /** fixed 模式的固定内容。 */
  userMessage?: string;
  promptHint?: string;
  /** 防穿帮策略；fixed 任务恒为 'force'（见 amsg2Tasks.resolveExpirePolicy）。 */
  expirePolicy: ActiveMsg2ExpirePolicy;
  source: ActiveMsg2TaskSource;
  status: ActiveMsg2TaskStatus;
  createdAt: number;
  lastError?: string;
  /** 「离开后消息」的云端任务：每个角色最多一条，对方开口后往后推，见 docs/away-message.md。 */
  away?: boolean;
  /** 「见面离开提醒」的云端任务：见面中途走开时建，回到见面或开口就取消，见 docs/date-leave-reminder.md。 */
  dateLeave?: boolean;
}

export interface ActiveMsg2CharacterConfig {
  enabled: boolean;
  /**
   * 角色关闭「聊天 · 时间感知强化」（timeAwarenessEnabled === false）时，用户是否已明确确认
   * 接受现实定时与架空剧情时间可能错乱、仍要开启主动消息 2.0。关闭 2.0 或恢复时间感知时清除。
   */
  allowWithoutTimeAwareness?: boolean;
  /**
   * 即时对话按角色单独关。undefined = 跟随全局（全局即时对话开着就默认开）；
   * false = 这个角色的聊天回到本地前台生成。与 enabled（排程开关）互相独立：
   * 可以只排程不即时，也可以只即时不排程。
   */
  instantChatEnabled?: boolean;
  /** 多任务清单（用户在面板建的和角色用工具建的并存），见 utils/amsg2Tasks.ts。 */
  tasks?: ActiveMsg2TaskRecord[];
  /** ↓ 角色级共享设置（所有任务共用）。 */
  /**
   * 「我没回的时候，TA 最多连续主动发几条」。0 = 不限；没设 = 默认值
   * （amsgLimits.DEFAULT_MAX_UNANSWERED_SENDS）。管的是角色自己排的后续
   * （含 fire 里的自排链），用户在面板里亲手排的任务不受它管；用户一回复就重新计数。
   */
  maxUnansweredSends?: number;
  /**
   * ↓「频率与额度」的其余几项（面板「主动频率」那一页），没设 = 用 utils/amsgLimits 里的默认值。
   * 两条主动消息之间至少隔几分钟（只管角色自己排的）。0 = 不额外限制。
   */
  minSendGapMinutes?: number;
  /** 每天最多主动发几次（用户手动排的也算，即时对话的回复不算）。0 / 没设 = 不限。 */
  dailySendCap?: number;
  /** 每天/每周重复的消息，用户连续几次没回就先停（回话后恢复）。0 = 不停。 */
  recurringStopAfter?: number;
  /** 同时最多排着几条（用户和角色共用）。 */
  maxActiveTasks?: number;
  /** 角色能不能自己排每天/每周重复的消息。没设 = 不能。 */
  allowSelfRecurring?: boolean;
  /** 角色能不能自己排「到点必发」（用户正在聊天也照发）的消息。没设 = 不能。 */
  allowSelfForce?: boolean;
  lastSyncedAt?: number;
  lastError?: string;
}

/** 任务「没了」的回执台账（amsg-local IDB kv，按角色一条数组）。 */
export interface Amsg2ExpiredNoticeRecord {
  /**
   * 到点没发：一次性任务 = taskUuid，循环任务 = `${taskUuid}:${occurrenceMs}`；
   * 用户手动取消 = `${taskUuid}:cancelled`（同一条任务可能两件事都发生过，各占一条）。
   */
  id: string;
  charId: string;
  occurrenceMs: number;
  mode: ActiveMsg2Mode;
  promptHint?: string;
  recurrenceType: ActiveMsg2Recurrence;
  /**
   * 这条回执是怎么来的：到点没发（缺省）还是用户在面板里手动取消。
   * 两者给角色的交代不一样——没发的可以续期补上，手动取消是用户不要了。
   */
  kind?: 'expired' | 'user-cancelled';
  /** 到点没发的原因，云端给的（见 utils/amsgFireSkipResult）。手动取消的没有。 */
  reason?: import('./utils/amsgFireSkipResult').AmsgFireSkipReason;
  /** 已注入过排程现状块（角色已知情），不再重复注入。 */
  notifiedAt?: number;
  createdAt: number;
}

export interface ActiveMsg2InboxMessage {
  messageId: string;
  charId: string;
  charName: string;
  body: string;
  previewBody?: string;
  avatarUrl?: string;
  source?: string;
  messageType?: string;
  messageSubtype?: string;
  taskId?: string | null;
  /**
   * 任务身份，由库盖在 push 顶层带下来（不是排程方写进 metadata 的）。
   * 两条排程路径——用户在面板排的、角色在 fire 里给自己排的——走的是同一份，
   * 所以防穿帮闸和任务认领都读这里，不读 metadata 里各自抄的那份。
   */
  taskUuid?: string | null;
  recurrenceType?: string | null;
  /** 本次触发的名义时刻（epoch 毫秒）。 */
  occurrenceMs?: number | null;
  metadata?: Record<string, any>;
  sentAt?: number;
  receivedAt: number;
  /**
   * 已经尝试处理过几次（见 activeMsgRuntime 的 MAX_INBOX_PROCESS_ATTEMPTS）。
   * 处理失败时消息会写回收件箱等重试，这个计数决定什么时候放弃重试、退回存原稿保底。
   */
  processAttempts?: number;
}

export interface ApiPreset {
  group?: string;
  id: string;
  name: string;
  config: APIConfig;
}

export interface CharacterBuff {
  homeBehavior?: {energy:number;approach:number;interaction:number};
  homeBehaviorAt?: number;
  id: string;
  name: string;      // internal key, e.g. 'reconciliation_fragile'
  label: string;     // display text, e.g. '脆弱的和好'
  intensity: 1 | 2 | 3;
  emoji?: string;
  color?: string;    // hex, e.g. '#f87171'
  description?: string;  // 用户可读的简短说明（给用户看的，不是给AI的）
}

// 实时上下文配置 - 让AI角色感知真实世界
export interface RealtimeConfig {
    userHolidays?: import('./utils/userHolidays').UserHolidayConfig;
  // 天气配置
  weatherEnabled: boolean;
  weatherApiKey: string;  // OpenWeatherMap API Key（可选；留空走所选免费源）
  weatherFreeSourceMigration?: 1;
  weatherFreeSource?: import('./utils/weatherSources').FreeWeatherSource;
  weatherCities?: Record<string, string>; // Per-character override; missing/blank inherits weatherCity.
    weatherCity: string;    // 城市名（如 "北京"、"Beijing"）

  // 新闻配置
  newsEnabled: boolean;
  newsApiKey?: string;
  newsPlatforms?: string[];  // hot_news 热榜平台 key 列表（默认主源，免鉴权），留空用内置默认

  // Notion 配置
  notionEnabled: boolean;
  notionApiKey: string;   // Notion Integration Token
  notionDatabaseId: string; // 日记数据库ID
  notionNotesDatabaseId?: string; // 用户笔记数据库ID（可选，让角色读取用户的日常笔记）

  // 飞书配置 (中国区 Notion 替代)
  feishuEnabled: boolean;
  feishuAppId: string;      // 飞书应用 App ID
  feishuAppSecret: string;  // 飞书应用 App Secret
  feishuBaseId: string;     // 多维表格 App Token
  feishuTableId: string;    // 数据表 Table ID

  // 小红书配置 (MCP / Skills 双模式浏览器自动化)
  xhsEnabled: boolean;
  xhsMcpConfig?: XhsMcpConfig;

  // 缓存配置
  cacheMinutes: number;
}

// 热点单条（与 realtimeContext 的 NewsItem 结构一致，单独放在 types 里避免循环依赖）
export interface HotNewsItem {
  title: string;
  source?: string;  // 平台展示名，如「微博」
  url?: string;
  desc?: string;    // 热点简介（API 的 desc 字段，可能为空）
}

// 分时段热点快照：每天每时段（0-8/8-16/16-24）最多拉一次，全角色共享
export interface HotNewsSnapshot {
  id: string;          // `${date}#${slot}`，如 2026-05-20#1
  date: string;        // YYYY-MM-DD
  slot: number;        // 0=早间 1=午间 2=晚间
  slotLabel: string;   // 早间 / 午间 / 晚间
  items: HotNewsItem[];
  platforms: string[]; // 本次召回用的平台 key 列表
  fetchedAt: number;   // 拉取时间戳
}

export interface MemoryPalaceBackupConfig {
  relativeTimeAnnotations?: boolean;
  embedding: {
    baseUrl: string;
    apiKey: string;
    model: string;
    dimensions: number;
  };
  lightLLM: DialogueApiConfig;
  rerank: {
    enabled: boolean;
    baseUrl: string;
    apiKey: string;
    model: string;
    topN: number;
  };
  /**
   * 实验管线总开关。旧备份没有这一块时按全部关闭处理，确保升级后行为不突变。
   */
  featureFlags?: MemoryPalaceFeatureFlags;
}

export interface MemoryPalaceFeatureFlags {
  recallRouter: boolean;
  interactionAdaptation: boolean;
  deepEngagement: boolean;
  /** 预留的薄事实约束层，不属于 M3 Deep Engagement。 */
  epistemicState: boolean;
}

/**
 * 角色在 ChatApp 里愿意向用户当前交流步伐靠近多少。每维 0..1；这是角色属性，
 * 不是用户状态。缺省时使用保守默认值，且不会从角色实际回复中自动学习。
 */
export interface CharacterAccommodationPolicy {
  length?: number;
  rhythm?: number;
  energy?: number;
  punctuation?: number;
  emoji?: number;
}

export interface MemoryFragment {
  id: string;
  date: string;
  summary: string;
  mood?: string;
  /** Only new automatic archives carry a palace link; summary remains an offline/legacy fallback. */
  palaceMemoryId?: string;
  /** 自定义 App 写进来的才有：哪个 App、哪个入口、哪一笔（utils/customApps/writes.ts）。 */
  initiatedBy?: import('./utils/customApps/types').CustomAppWriteOrigin;
}

export interface SpriteConfig {
  scale: number;
  x: number;
  y: number;
}

export interface SkinSet {
  id: string;
  name: string;
  sprites: Record<string, string>; // emotion -> image URL or base64
}

export interface CallRolePlacement {
  /** Translation in percent of the camera stage, scale multiplier, clockwise degrees. */
  x: number;
  y: number;
  scale: number;
  angle: number;
}

export interface CompanionAvatarConfig {
  videoCallCameraChoice?: 'date' | 'chibi' | 'model';
  version: 1;
  /** Shared desktop/video visual source: model uses VRM/Live2D; upload/date use a flat portrait. */
  source: 'model' | 'upload' | 'date';
  /** Desktop composition is independent for uploaded images and date portraits. */
  portraitConfigs?: Partial<Record<'upload' | 'date', SpriteConfig>>;
  callPlacements?: Partial<Record<'companion' | 'video', CallRolePlacement>>;
  /** Original PNG / GIF stored in blob_assets. Kept while switching sources. */
  imageRef?: string;
  fileName?: string;
  mimeType?: string;
  importedAt?: number;
  /** Uploaded portraits kept in the wardrobe. The top-level image fields point at the active item. */
  imageWardrobe?: Array<{
    id: string;
    imageRef: string;
    fileName?: string;
    mimeType?: string;
    importedAt?: number;
  }>;
  /** Independent from Date mode's active outfit; desktop and video calls share this selected outfit. */
  skinSetId?: string;
}

// 见面模式文风配置。由「场景布置」面板调整，datePrompts 构建 VN 提示词时读取，
// 改动即时生效于后续生成（system prompt 每次请求重建）。
export interface DateStyleConfig {
  /** 写作风格预设 id，见 datePrompts.DATE_STYLE_PRESETS；缺省 = cinematic（电影感） */
  style?: string;
  /** 叙事人称：third-name=「B看着A」 third-you=「B看着你」 first-you=「我看着你」；缺省 = 不注入人称指令 */
  pov?: 'third-name' | 'third-you' | 'first-you';
  /** 细节深挖引导：教模型从任意输入里挖素材 + 每轮轮换聚焦线索，对冲"没话找话"式的模型八股；缺省 = 开启 */
  digDeeper?: boolean;
  /** 当前角色所有见面共用的补充要求，原样追加进风格块。 */
  extra?: string;
  /** 互动基调独立于文风；缺省沿用人物自身。 */
  tone?: 'character' | 'daily_warm' | 'push_pull' | 'direct_affection';
  /** 用户为本场指定的情境，不代表已经发生的共同经历。 */
  sceneSeed?: string;
}

/** 一键体验只覆盖写法与情境，不覆盖人称、语音、观测或时间偏好。 */
export type DateExperienceConfig = Pick<DateStyleConfig, 'style' | 'tone' | 'digDeeper' | 'sceneSeed' | 'extra'>;
export interface DateExperiencePreset {
  id: string;
  name: string;
  /** 保留旧补充预设格式；没有 experience 时仅应用 content。 */
  content: string;
  experience?: DateExperienceConfig;
}

export interface RoomItem {
    id: string;
    name: string;
    /** rug=地毯：永远铺在最底层，角色与其它家具都压在它上面 */
    type: 'furniture' | 'decor' | 'rug';
    image: string;
    x: number;
    y: number;
    scale: number;
    rotation: number;
    isInteractive: boolean;
    descriptionPrompt?: string;
}

export interface RoomTodo {
    id: string;
    charId: string;
    date: string;
    items: { text: string; done: boolean }[];
    generatedAt: number;
}

export interface RoomNote {
    id: string;
    charId: string;
    timestamp: number;
    content: string;
    type: 'lyric' | 'doodle' | 'thought' | 'search' | 'gossip';
    relatedMessageId?: number; 
}

/** 小剧场的一拍（one beat）：一行叙述 / 动作 / 台词，emotion 是该行氛围标记（emoji 或短词）。 */
export interface TheaterLine {
    emotion?: string;   // 该行的氛围标记，渲染成小标签（一个 emoji 或 2-4 字短词）
    text: string;       // 这一拍的叙述 / 动作 / 台词
}

/**
 * 小剧场（窥视演出）。挂在某个 ScheduleSlot 上：用户点该时段的播放按钮，
 * 第三人称「上帝视角」生成角色在这个时间点的一小段行为演出，逐行播放。
 * 生成一次即缓存进 slot，可反复重看，不重复烧 token。
 */
export interface SlotTheater {
    lines: TheaterLine[];
    mood?: string;        // 整段演出的氛围一句话（可选，展示用）
    generatedAt: number;
}

export interface ScheduleSlot {
    /** 模型漏填零点时，系统补出的自由安排；位置未知。 */
    unplanned?: boolean;
    /** 时光契约读取时叠加的约定及其覆盖的原时段，写回日程前移除投影。 */
    contractSourceId?: string;
    contractReplacedSlots?: ScheduleSlot[];
    startTime: string;    // "08:00"
    activity: string;     // "晨跑"
    description?: string; // "在河边慢跑"
    emoji?: string;       // "🏃"
    location?: string;    // "河边"
    homePosition?: { kind: 'home'; roomId: string } | { kind: 'away' };
    innerThought?: string; // 该时段的内心独白，生成时由AI写好，运行时直接注入
    theater?: SlotTheater; // 该时段的小剧场（窥视演出），按需生成并缓存
}

export interface DailySchedule {
    id: string;           // `${charId}_${date}`
    charId: string;
    date: string;         // YYYY-MM-DD
    slots: ScheduleSlot[];
    generatedAt: number;
    coverImage?: string;  // 用户自定义角色看板图。生成时未指定则沿用，空串表示移除并停止沿用。
    /**
     * 角色当地凌晨、早、午、晚的独白，按 preDawn、morning、afternoon、evening 取用。
     * 旧日程可能缺少对应时段。
     */
    flowNarrative?: Record<string, string>;
}

export interface RoomGeneratedState {
    actorStatus: string;
    welcomeMessage: string;
    items: Record<string, { description: string; reaction: string }>;
    actorAction?: string; // e.g. 'idle', 'sleep'
}

export interface UserImpression {
    version: number;
    lastUpdated?: number;
    value_map: {
        likes: string[];
        dislikes: string[];
        core_values: string;
    };
    behavior_profile: {
        tone_style: string;
        emotion_summary: string;
        response_patterns: string;
    };
    emotion_schema: {
        triggers: {
            positive: string[];
            negative: string[];
        };
        comfort_zone: string;
        stress_signals: string[];
    };
    personality_core: {
        observed_traits: string[];
        interaction_style: string;
        summary: string;
    };
    mbti_analysis?: {
        type: string; 
        reasoning: string;
        dimensions: {
            e_i: number; 
            s_n: number; 
            t_f: number; 
            j_p: number; 
        }
    };
    observed_changes?: string[];
}

export interface BubbleStyle {
    textColor: string;
    backgroundColor: string;
    backgroundImage?: string;
    backgroundImageOpacity?: number;
    borderRadius: number;
    /** 四角独立圆角；未设置的角继续跟随 borderRadius，兼容旧主题。 */
    borderTopLeftRadius?: number;
    borderTopRightRadius?: number;
    borderBottomRightRadius?: number;
    borderBottomLeftRadius?: number;
    /** 自定义 CSS 伪元素尾巴的出现频率。旧主题缺省为 every，新建主题默认 last。 */
    tailMode?: 'every' | 'last' | 'none';
    opacity: number;
    
    decoration?: string;
    decorationX?: number;
    decorationY?: number;
    decorationScale?: number;
    decorationRotate?: number;

    avatarDecoration?: string;
    avatarDecorationX?: number;
    avatarDecorationY?: number;
    avatarDecorationScale?: number;
    avatarDecorationRotate?: number;

    voiceBarBg?: string;
    voiceBarActiveBg?: string;
    voiceBarBtnColor?: string;
    voiceBarWaveColor?: string;
    voiceBarTextColor?: string;
}

export interface ChatTheme {
    id: string;
    name: string;
    type: 'preset' | 'custom';
    user: BubbleStyle;
    ai: BubbleStyle;
    customCss?: string;
}

export interface PhoneCustomApp {
    id: string;
    name: string;
    icon: string;
    color: string;
    prompt: string;
    layout?: 'generic' | 'shop' | 'feed' | 'forum' | 'novel'; // 参考样板 UI 风格，默认 generic
}

export interface PhoneEvidence {
    id: string;
    type: 'chat' | 'order' | 'social' | 'delivery' | string;
    title: string;
    detail: string;
    timestamp: number;
    systemMessageId?: number;
    value?: string;
    /** 人际关系系统：本条记录归属的联系人（phoneState.contacts 里的 id） */
    contactId?: string;
}

/**
 * 人际关系系统 · 联系人。
 * 角色（机主）通讯录里的一个人，可能是神经链接里真实存在的角色（real），
 * 也可能是纯按人设虚构的路人（npc）。
 */
/** 聊天话题盒的一条总结记忆（某一侧第一人称、带主观色彩，由一段原文浓缩而来；可编辑/删除） */
export interface ConvTopic {
    id: string;
    text: string;
    createdAt: number;
    /** 这条记忆浓缩了多少条原文（信息用） */
    span?: number;
}

export interface PhoneContact {
    id: string;
    name: string;
    /** 身份/关系标签，如「辅导员」「中间人」 */
    identity?: string;
    /** identity 是否由用户手动确认；确认后自动扫描不得覆盖（即使用户选择留空） */
    identityManual?: boolean;
    /** 机主对此人的备注（用户/机主手写的「已确立事实」，对话里当真遵守，不被自动覆盖） */
    note?: string;
    /**
     * 机主通过相处「逐渐了解到」的关于此人的认识——由对话里 [[了解:…]] 累积而来。
     * 注意：这是机主的「印象/判断」，来源是对方在聊天里自己说的，**未必属实**（对方可能在编）。
     * 与 note（事实）分开存、分开注入。
     */
    learned?: string;
    /**
     * 聊天话题盒：这一侧（第一人称、带主观色彩）对这段对话的**总结记忆**。
     * 每聊满 100 条触发一次总结、追加一条；用作聊天上下文（原文从上下文里隐藏，但仍存 record.detail 供用户查看）。
     * 可长按删除/修改。
     */
    topicBox?: ConvTopic[];
    /** 已被总结归档的原文条数（水位线）：record.detail 里这之前的内容不再进上下文，只进话题盒 */
    archivedThru?: number;
    avatar?: string;
    /** 真假甄别结果：real=神经链接里真有这人；npc=纯虚构 */
    kind: 'real' | 'npc';
    /** kind==='real' 时绑定的真实角色 id（指向 characters 里的某个角色） */
    linkedCharId?: string;
    /** 机主对此人的好感度，-100..100（负=厌恶，可触发自动删友；正=亲近） */
    affinity: number;
    /** 关系状态 */
    status: 'friend' | 'pending' | 'blocked' | 'deleted';
    lastInteraction?: number;
    createdAt: number;
}

/**
 * 智能体 App · AI 服务种类。机主（被查手机的角色）自己也在玩 AI：
 * - assistant：工具型 AI 助手（豆包/通义/ChatGPT 那种），问实用 & 尴尬问题。
 * - claude：树洞型深度对话 AI（Claude 那种），说当面不会说的真心话。
 * - tavern：酒馆 / SillyTavern 式 AI 角色扮演，自己捏卡跟 AI 对戏。
 */
export type AiServiceKind = 'assistant' | 'claude' | 'tavern';

/** 智能体 App · 一段机主与 AI 的会话（被偷看到的记录） */
export interface AiSession {
    id: string;
    service: AiServiceKind;
    /** 服务/对象名：助手名(豆包) / 树洞名(Claude) / 酒馆卡片名 */
    serviceName: string;
    /** 会话标题（在聊什么） */
    title: string;
    /**
     * 对话脚本，「我:/对方:」逐行（走 parseTranscript 无损解析）。
     * assistant/claude：我=机主，对方=AI。
     * tavern：我=机主(玩家)，对方=AI 扮演的卡片角色。
     */
    transcript: string;
    /** tavern：关联的角色卡 id */
    cardId?: string;
    /** 长会话自动总结出的「前情提要」（参考 TRPG：超 100 条触发，把旧剧情压成小说梗概） */
    summaries?: { id: string; content: string; createdAt: number }[];
    /** 被折叠归档的旧原文（不删除，UI 可展开回看；总结后从 transcript 移到这里） */
    archived?: string;
    updatedAt: number;
}

/** 智能体 App · 机主在酒馆里建的角色卡 */
export interface TavernCard {
    id: string;
    name: string;
    /** 卡类型：character=单个角色卡；world=大型世界卡（跑团/修仙/西幻等） */
    kind?: 'character' | 'world';
    /** 角色人设 / 世界设定 */
    persona: string;
    /** 剧情背景 / 初始场景（酒馆的 scenario） */
    scenario?: string;
    emoji: string;
    /** 是否照着用户（查手机的人）捏的——最偷窥感的一项 */
    basedOnUser?: boolean;
    /** 这张卡照着谁捏的（现实里 TA 在意的某个人的名字）：可能是用户，也可能是 TA 人设/羁绊里更深的某个人 */
    basedOn?: string;
    createdAt: number;
}

// 「人格模拟」演出运行时脚本模型（生成后驱动播放，也用于生活记录重播）
export type SimBeatKind = 'lock' | 'thought' | 'notification' | 'app' | 'flashback' | 'end';
export interface SimBeat {
    time?: string;
    kind: SimBeatKind;
    monologue?: string;
    pace?: 1 | 2 | 3;
    vibe?: 'calm' | 'chaotic' | 'happy' | 'anxious' | 'numb' | 'tender';
    notif?: { app: string; title: string; body: string; tone?: 'push' | 'sms' | 'system' | 'flashback' };
    app?: {
        name: string;
        view: 'chat' | 'search' | 'photo' | 'music' | 'notes' | 'browser' | 'weather' | 'compose' | 'generic';
        chat?: { name: string; lines: { me: boolean; text: string }[] };
        search?: { engine?: string; queries: { q: string; deleted?: boolean }[] };
        photo?: { caption?: string; date?: string; tint?: string };
        music?: { song: string; artist: string; state?: string };
        notes?: { title?: string; items: string[] };
        browser?: { tabs: string[] };
        weather?: { city: string; temp: number; desc: string };
        compose?: { to?: string; drafts: string[]; sent?: string | null };
        text?: string;
    };
    flashback?: { label?: string; caption?: string; date?: string; tint?: string };
}
export interface SimScript {
    title: string;
    ending?: string;
    beats: SimBeat[];
    summary: string;
    buff?: { name?: string; label: string; emoji?: string; color?: string; intensity?: 1 | 2 | 3; description?: string };
}

// 「人格模拟」生成后写入「生活记录」的剧本与播放进度（角色不记得，仅作为用户的体验档案）
export interface PhoneSimLog {
    id: string;
    mode: 'daily' | 'event';
    theme: string;        // 体验内容（如「平凡的周二」）
    title: string;        // 演出标题
    summary: string;      // 收尾留白文字
    ending?: string;      // 多结局版本标签
    beatsCount: number;
    buff?: { label: string; emoji?: string; color?: string };
    memoryText?: string;  // 演出可读梗概，作为回忆发给角色时用（让角色真的"知道"发生了什么）
    timestamp: number;
    script?: SimScript;   // 完整脚本快照——存在则「生活记录」可原样重播（旧记录没有，仅可发送）
    playback?: { beatIndex: number; status: 'ready' | 'playing' | 'completed' };
    completedAt?: number; // 首次播到结尾的时间；重播不再应用情绪效果。无 playback 的旧记录视为已完成。
}

// ============================================================
//  梦境演出系统 (Dream Theater) — 偷看一场角色已经忘记的梦。
//  与「人格模拟」演出不同：梦不写实、不连贯、允许中度幻觉与矛盾，
//  以拼贴诗 / 电影字幕 / 碎片记忆的方式呈现，留白与沉默本身就是演出。
// ============================================================
export type DreamCatArchetype =
    | 'sweet'      // 甜梦
    | 'nightmare'  // 噩梦
    | 'flower'     // 花之梦
    | 'flying'     // 飞翔之梦
    | 'falling'    // 坠落之梦
    | 'starry'     // 星空之梦
    | 'ocean'      // 海之梦
    | 'childhood'  // 童年之梦
    | 'anxiety'    // 焦虑之梦
    | 'forgotten'  // 遗忘之梦
    | 'prophetic'  // 预言之梦
    | 'lucid'      // 清醒梦
    | 'deepsleep'; // 隐藏 · 深眠（无梦，沉默即是奖励）

// 两套原型不重名。剧本本身决定系列，旧剧本和收藏键无需迁移。
export type LostDream = 'loop' | 'reflection' | 'rewind' | 'nested' | 'crosstalk' | 'vanish' | 'eclipse';
export type DreamArchetype = DreamCatArchetype | LostDream;

// 一个梦境碎片 —— 不同 kind 决定它在屏幕上的排版与呈现方式
export type DreamFragmentKind =
    | 'line'       // 一句飘过的字幕
    | 'word'       // 单字 / 单词，巨大、孤立
    | 'silence'    // 留白 · 沉默（空行，长停顿）
    | 'repeat'     // 同一个词反复
    | 'dialogue'   // 极短的对话碎片
    | 'stage'      // 舞台提示（[门在微笑]）
    | 'list'       // 清单
    | 'screenplay' // 剧本片段
    | 'diary'      // 日记残页
    | 'message'    // 发给无人的消息
    | 'image';     // 象征性画面 + 配文

export interface DreamFragment {
    kind: DreamFragmentKind;
    text?: string;          // line / word / stage / diary / message / repeat 的词
    lines?: string[];       // dialogue / list / screenplay 的多行
    count?: number;         // repeat 的重复次数
    caption?: string;       // image 的配文
    date?: string;          // diary / image 的模糊日期口径
    tint?: string;          // image 的色调 hex
    emphasis?: 'whisper' | 'normal' | 'loud' | 'fade'; // 视觉强弱
    align?: 'left' | 'center' | 'right';
    pace?: 1 | 2 | 3;       // 停留时长：1 普通 / 2 稍慢 / 3 漫长
}

export interface DreamScript {
    archetype: DreamArchetype;
    /** 失物系列首次生成时的本机装帧。旧残页和喵梦没有此项。 */
    printing?: import('./apps/dream/dreamLayout').Printing;
    title?: string;         // 梦的标题（可以晦涩、诗意）
    fragments: DreamFragment[];
    afterglow?: string;     // 醒来时残留的感觉（留白，不解释）
    buff?: { name?: string; label: string; emoji?: string; color?: string; intensity?: 1 | 2 | 3; description?: string };
}

// 一场梦的留存（角色不记得，仅作为用户偷看到的档案 · 「梦的残页」）
export interface DreamLog {
    id: string;
    archetype: DreamArchetype;
    title?: string;
    afterglow?: string;
    fragmentsCount: number;
    buff?: { label: string; emoji?: string; color?: string };
    timestamp: number;
    script?: DreamScript;   // 完整快照 → 可原样重看
}

export type WorldbookPosition = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type WorldbookDepthRole = 0 | 1 | 2;
export type WorldbookSelectiveLogic = 0 | 1 | 2 | 3;

export interface WorldbookEntryConfig {
    /** Primary activation keywords. Empty for constant entries. */
    key?: string[];
    /** Optional secondary activation keywords. */
    keysecondary?: string[];
    /** Always active when true; legacy SullyOS entries default to true. */
    constant?: boolean;
    selective?: boolean;
    selectiveLogic?: WorldbookSelectiveLogic;
    order?: number;
    position?: WorldbookPosition;
    disable?: boolean;
    /** 外层分组名称：把多本世界书（category）归入同一个大组做显示与全开/全关。 */
    group?: string;
    /** 整本世界书总开关（true 为整本暂停生效）；与单条词条的 disable 分开保存，避免重开整本书时误打开作者停用的分割线或互斥分支。 */
    bookDisabled?: boolean;
    probability?: number;
    useProbability?: boolean;
    depth?: number;
    role?: WorldbookDepthRole | null;
    scanDepth?: number | null;
    caseSensitive?: boolean | null;
    matchWholeWords?: boolean | null;
    sourceUid?: number;
    /**
     * 生效场景（令牌见 utils/worldbookScenes.ts）。undefined / null = 所有场景（默认，旧数据和导入条目都是这样）；
     * 分类 id（如 'apps'）= 整个分类，含以后新增的子场景；子场景 id（如 'apps.trpg'）= 只那一个；
     * [] = 哪里都不生效。认不出的令牌忽略。
     */
    scenes?: string[] | null;
}

export interface MountedWorldbook extends WorldbookEntryConfig {
    id: string;
    title: string;
    content: string;
    category?: string;
}

export interface Worldbook extends WorldbookEntryConfig {
    id: string;
    title: string;
    content: string; 
    category: string; 
    createdAt: number;
    updatedAt: number;
    /** 自定义 App 写进来的才有：哪个 App、哪个入口、哪一笔（utils/customApps/writes.ts）。 */
    initiatedBy?: import('./utils/customApps/types').CustomAppWriteOrigin;
}

// --- NOVEL / CO-WRITING TYPES ---
export interface NovelProtagonist {
    id: string;
    name: string;
    role: string; // e.g. "Protagonist", "Villain"
    description: string;
}

export interface NovelSegment {
    id: string;
    role?: 'writer' | 'commenter' | 'analyst'; 
    type: 'discussion' | 'story' | 'analysis'; 
    authorId: string; 
    content: string;
    timestamp: number;
    focus?: string; 
    targetSegId?: string;
    meta?: {
        tone?: string;
        suggestion?: string;
        reaction?: string;
        technique?: string;
        mood?: string;
    };
}

export interface NovelBook {
    id: string;
    title: string;
    subtitle?: string; 
    summary: string;
    coverStyle: string; 
    coverImage?: string; 
    worldSetting: string;
    collaboratorIds: string[]; 
    protagonists: NovelProtagonist[];
    segments: NovelSegment[];
    createdAt: number;
    lastActiveAt: number;
}

// =====================================================================
// --- VR WORLD ("彼方") TYPES ---
// 角色自主登入的虚拟世界。定时器驱动每个角色独立调用一次 LLM，在某个房间
// 完成一次活动（v1：图书馆看小说），产出一张活动卡注入该角色的 1v1 聊天，
// 天然被上下文与记忆总结捕捉。
// =====================================================================

/** 虚拟世界里的房间。 */
export type VRRoomId = 'library' | 'music' | 'guestbook' | 'gym' | 'postoffice' | 'theater' | 'signal' | 'sar' | 'cafe';
export type VRSARActivity = 'cabinet' | 'module-shop' | 'fishing' | 'market' | 'garden';

/** 全局小说库里的一本书（所有角色共享原文，各自留批注、各自书签）。 */
export interface VRWorldNovel {
    id: string;
    title: string;
    author?: string;
    /** 书库分类的稳定 ID；旧书缺省为未分类。 */
    categoryId?: string;
    /** 简介，喂给角色当背景，也用于 UI 展示 */
    summary?: string;
    /** 原文按阅读单元切好的段落块（每块 ~数百字，便于定位批注与推进书签）。 */
    segments: VRNovelSegment[];
    /** 总字数（缓存，UI 展示用） */
    totalChars: number;
    createdAt: number;
    updatedAt: number;
}

/** Lightweight library list entry; fetch the full novel only when opening it. */
export type VRWorldNovelSummary = Omit<VRWorldNovel, 'segments'> & { segmentCount: number };

export interface VRLibraryCategory { id: string; name: string; }

/** 小说里的一个阅读单元（原文段落块）。 */
export interface VRNovelSegment {
    /** 段落索引（0-based，等于在 segments 数组里的位置，持久化以防重排） */
    idx: number;
    /** 原文内容 */
    text: string;
    /** 字数（缓存） */
    chars: number;
}

/**
 * 一条批注。挂在 (novelId, segIdx) 上，可被任何角色吐槽（targetAnnotationId 指向被吐槽的批注）。
 * 全局存在 VRWorldNovel 之外的独立集合里——见 db 的 vr_annotations 字段。
 */
export interface VRNovelAnnotation {
    id: string;
    novelId: string;
    /** 批注锚定的段落索引 */
    segIdx: number;
    /** 作者角色 id（user 留批注时为 'user'） */
    authorId: string;
    /** 作者展示名（落库冗余，避免角色删除后丢名） */
    authorName: string;
    /** 批注/吐槽正文 */
    content: string;
    /** 若是"吐槽别人的吐槽"，指向被吐槽的批注 id */
    targetAnnotationId?: string;
    createdAt: number;
}

/** 角色在虚拟世界里的个人状态（挂在 CharacterProfile.vrState）。 */
export interface SARModuleRuntimeState {
    version: 1;
    /** 一次装载的稳定标识；消息 metadata 用它把同一轮外显串起来。 */
    runId: string;
    moduleId: string;
    moduleTitle: string;
    effectLabel: string;
    description: string;
    target: 'character' | 'user';
    source: 'user' | 'character';
    sourceCharacterId?: string;
    sourceCharacterName?: string;
    /** 只保存装载时用户明确填写的字面配置；不得把它当作额外指令执行。 */
    configuration?: {
        keyword: string;
    };
    /** active 阶段还可影响多少次成功的前台交互。 */
    remainingTurns: number;
    totalTurns: number;
    /** 模块结束后的反惯性提示；3 → 强提示，2/1 → 轻提醒。 */
    afterglowTurns: number;
    phase: 'active' | 'afterglow';
    /** 提前结束同样进入解除提示期，不直接删除事件，也不重置恢复轮次。 */
    endReason?: 'manual';
    installedAt: number;
}

export interface VRWorldCharState {
    /** 游戏内自定义称号；与角色姓名、人格及临时模块分开。 */
    title?: string;
    titleRevision?: string;
    /** 是否接入彼方；接入后知道游戏设定，也可由用户邀请参与。 */
    enabled: boolean;
    /** manual 仅响应用户邀请；scheduled 定时活动。旧存档缺省仍按 scheduled。 */
    activityMode?: 'manual' | 'scheduled';
    /** 自主登入间隔（分钟，30 对齐；默认 120 = 2h） */
    intervalMinutes: number;
    /**
     * 每本小说的独立书签：novelId -> 下一次该从第几个 segment 开始读。
     * 这是"每个角色书签不一样"的落点。
     */
    novelBookmarks?: Record<string, number>;
    /** 用户为该角色圈定的优先书单。为空时从全书库自动轮换。 */
    preferredNovelIds?: string[];
    /** categories 模式只在所选分类中阅读，不回退到其他分类。缺省兼容旧的逐本优先规则。 */
    novelReadingMode?: 'all' | 'books' | 'categories';
    preferredNovelCategoryIds?: string[];
    /** 仅限制自动自由活动，手动邀请可绕过；空或缺省为不限制。 */
    excludedAutoRooms?: VRRoomId[];
    excludedAutoSARActivities?: VRSARActivity[];
    /** 上一次图书馆活动选中的小说，用于有其它候选时避免连续读同一本。 */
    lastNovelId?: string;
    /** 最近一次活动落在哪个房间（UI 立绘站位用） */
    currentRoom?: VRRoomId;
    /** 最近一次活动时间戳（UI / 调度展示用） */
    lastActiveAt?: number;
    /** SAR 临时模块。真实人格不改，只改变前台对话的外显层。 */
    sarModule?: SARModuleRuntimeState;
    /** 最近一次 SAR 自由活动，供活动室和模块触发判断展示。 */
    sarActivity?: VRSARActivity;
    /** 该角色专属 API 覆盖（用户可单独为「彼方」活动配 api）；不设则回落全局 apiConfig。 */
    api?: { baseUrl: string; apiKey: string; model: string };
    /**
     * 角色在「彼方」里的 chibi 形象（Q版小人）。启用自主登入时要求设定，可随时编辑。
     * img 不设时回退到角色立绘/头像。
     */
    chibi?: {
        /** 形象图（透明背景 PNG，来自特别时光的捏人器 transparentDataUrl） */
        img: string;
        /** 捏人器导出的完整状态，回填用于再编辑（state.selected 可作为 presets） */
        state?: any;
        /** 站位缩放（默认 1） */
        scale?: number;
        /** 垂直微调（px，负数上移，默认 0） */
        offsetY?: number;
        /** 是否水平翻转 */
        flip?: boolean;
    };
}

/** 注入聊天的 vr_card 消息的 metadata 结构。 */
export interface SARCharacterCabinetNoteMeta {
    id: string;
    actorId: string;
    actorName: string;
    targetId: string;
    targetName: string;
    targetKind: 'user' | 'character' | 'wanderer';
    variantId: string;
    variantTitle: string;
    storyId: string;
    storyTitle: string;
    title: string;
    story: string;
    notes: string;
    highlight: string;
    createdAt: number;
}

export interface VRCardMeta {
  marketActivity?: boolean;
  marketEventId?: string;
  privateWords?: string;
    vrCard: true;
    room: VRRoomId;
    /** 活动概述（steam 提示式，UI 标题） */
    activity: string;
    novelId?: string;
    novelTitle?: string;
    /** 本次读到的段落范围 [from, to)（仅 library） */
    segRange?: [number, number];
    /** Current reading window only; old cards may not carry a total or synopsis. */
    readingTotalSegments?: number;
    readingSummary?: string;
    /** 模型未返回梗概时仅展示本次阅读片段的开头。 */
    readingExcerpt?: string;
    /** 本次写下的批注 id 列表（与 vr_annotations 双向联动删除/改摘要） */
    annotationIds?: string[];
    /** 本次写下的批注摘要（保留正文，原文省略） */
    annotationExcerpts?: string[];
    /** 带段落锚点的批注引用（用于从动态点回原文跳转） */
    annotationRefs?: { id?: string; segIdx: number; text: string; sourceQuote?: string; segmentExcerpt?: string }[];
    // --- 听歌房专用 ---
    /** 本次评/听的当前歌（名 - 歌手） */
    songLabel?: string;
    /** 本次点/排进队列的自己的歌 */
    queuedLabel?: string;
    /** 此刻的行为描述（盯着跳/跟唱/给user录…；娱乐室也用） */
    behavior?: string;
    // --- 留言簿专用 ---
    /** 本次发到留言簿的话（保留正文） */
    boardPost?: string;
    /** 本次发到留言簿的所有发言（原样，含回复对象），用于同步进 1v1 聊天/记忆 */
    boardPosts?: { content: string; replyToName?: string }[];
    /** 回复了谁 */
    boardReplyToName?: string;
    /** 这条卡片是"用户在留言簿发言"广播给该 char 的 */
    userBoardPost?: boolean;
    // --- 邮局专用 ---
    /** 本次写信/回信的正文摘要 */
    letterExcerpt?: string;
    // --- 信号坠落处（跨用户接龙诗）专用 ---
    /** 这次贡献所在的诗的标题 */
    poemTitle?: string;
    /** 这次写下的那一句 */
    signalLine?: string;
    /** 这一句在诗里是第几句（1-based） */
    poemLineSeq?: number;
    /** 这首诗 roll 到的总篇幅（句数） */
    poemTargetLines?: number;
    /** 本次是「起新篇」（写标题+第一句）还是「接龙」（续一句） */
    signalIsNew?: boolean;
    /** 截至本次贡献后这首诗的全文（逐句），供卡片展示 */
    poemLinesSoFar?: string[];
    /** 所在册子的标题（如「低电量合唱」），UI 展示 */
    bookletTitle?: string;
    /** 用户参与时留给角色的耳语（不进诗，只随卡片进聊天/记忆） */
    signalWhisper?: string;
    // --- SAR 活动空间：角色自主扭蛋随笔 ---
    /** 角色自己抽取两枚芯片、给另一位玩家使用后留下的完整柜中随笔。 */
    sarCabinetNote?: SARCharacterCabinetNoteMeta;
    /** 角色自主逛模块商店时购买/装载的记录。 */
    sarModuleShop?: {
        moduleId: string;
        moduleTitle: string;
        usedOnUser: boolean;
    };
    /** 角色在彼方水域的真实程序判定结果；模型只负责反应与去向选择。 */
    fishing?: {
        catchId: string;
        speciesId: string;
        speciesName: string;
        sizeCm: number;
        quality: 1 | 2 | 3;
        weatherLabel: string;
        weatherSource: import('./utils/vrWorld/fishingClimate').FishingWeather['source'];
        decision: 'keep' | 'guestbook' | 'dm' | 'market' | 'release' | 'sell';
        sale?: { amount: number; at: number; replyIndex: number; reply: string; expression: string; sellerWords?: string };
        exactWords?: string;
    };
}

// ============================================================
// 信号坠落处（VR 房间 'signal'）—— 跨用户接龙现代诗
// ============================================================
// 复用漂流瓶（post-office worker）的匿名 deviceId / 笔名马赛克 / 限流基建，
// 但走独立的 po_poems / po_poem_lines 表。一本册子定死规格（多少首诗 /
// 每首 roll 几句 / 每句几字），所有用户的角色共写同一份「当前」诗：读到
// 的永远是最新全文，谁登入谁接一句，写满篇幅即封存进诗集。user 不参与。

/** 信号坠落处的一句（来自某用户某角色，跨实例匿名）。 */
export interface SignalPoemLine {
    seq: number;
    pen: string;
    content: string;
    createdAt: number;
    /** 仅当请求带本机 device 时由后端标注：这一句是不是「我的 char」写的（认领用，不暴露别人 device） */
    mine?: boolean;
}

/** 一首接龙诗（后端是源头，前端按需拉取）。 */
export interface SignalPoem {
    id: string;
    bookletId: string;
    title: string;
    /** 发起者拟的主题/方向（给后来者接龙做参考的一段引导） */
    brief?: string;
    /** roll 到的篇幅（总句数） */
    targetLines: number;
    /** 已有句数 */
    lineCount: number;
    status: 'open' | 'sealed';
    lines: SignalPoemLine[];
    createdAt: number;
    sealedAt?: number;
    /** 仅当请求带本机 device 时：这首诗里有几句是「我的」（>0 = 我参与过，星图打光晕） */
    mineCount?: number;
}

/** 一本册子（容器 + 规格）。 */
export interface SignalBooklet {
    id: string;
    title: string;
    subtitle?: string;
    theme?: string;
    /** 写满多少首诗算这本完成 */
    poemsTarget: number;
    /** 已封存诗数 */
    poemCount: number;
    /** 每首诗句数 roll 区间 */
    linesMin: number;
    linesMax: number;
    /** 每句字数上限 */
    charsPerLine: number;
    status: 'open' | 'done';
    createdAt: number;
}

// ============================================================
// 家园（WorldHome）—— 同世界观多角色共同生活的大世界
// ============================================================

/**
 * user 在该世界里的存在感模式：
 * - light: 轻度——只是观察角色的一个切面，角色依旧以 user 为最重要的人（与 chatapp 聊天人设一致）
 * - medium: 中度——user 是世界中普通的一份子，不特殊
 * - heavy: 重度——user 不存在 / 是透明的幽灵，演绎中完全无视（通常用于看角色之间的关系）
 */
export type WorldHomeMode = 'light' | 'medium' | 'heavy';

/**
 * 时间模式（与存在感模式 WorldHomeMode 正交，创建时单独选）：
 * - real: 真实时间——演绎进各角色的聊天与记忆（world_card），适合「真实系角色」。
 *         真实使用里中间会穿插大量真人聊天，卡片自然稀疏，不会刷屏。
 * - sim:  模拟时间——可自定义起始年月日，**不进记忆/聊天**；适合给 OC 们开小剧场图一乐。
 *         每 20 天（= 80 轮，一天四段：早/中/晚/凌晨）自动结一卷：生成一份小说体总结（含人物关系动态走向
 *         与评价），归档这 20 天原文，往后只把「该角色单方面视角的总结 + ta 最后一天 +
 *         本卷沉淀的氛围」分开喂回各角色——避免角色被迫开上帝视角。
 */
export type WorldTimeMode = 'real' | 'sim';

/** 模拟时间的起始日期（sim 模式专用）。 */
export interface WorldSimDate {
    year: number;
    month: number;
    day: number;
}

/** 世界里的 NPC：没有记忆系统，完全服务于世界观，由"世界引擎"一次 LLM 调用全部演绎。 */
export interface WorldNPC {
    id: string;
    name: string;
    /** 一句话人设（职业/性格/与谁有关） */
    persona: string;
    /** 可视化兜底 emoji（NPC 不走捏人系统） */
    emoji?: string;
}

/** 居住安排：一间小屋及其住户。不在任何小屋里的成员视为独居（各自的小屋）。 */
export interface WorldHouse {
    id: string;
    name: string;
    residentIds: string[];
}

/** 成员（或 NPC）之间的**有向**关系条：from 对 to 的看法，与 to 对 from 的可以不对等。 */
export interface WorldRelationship {
    fromId: string;
    toId: string;
    /** from 眼中这段关系的名字（我视ta为挚友 / ta是我死对头…），用户可编辑，演绎不强行改 */
    label?: string;
    /** 0-100，from 对 to 的好感/亲近度，演绎产出的 delta 会落在这里 */
    value: number;
}

/** 世界内消息（私聊/群聊通用）。fromId 可以是成员 charId 或 NPC id。 */
export interface WorldChatMessage {
    id: string;
    fromId: string;
    fromName: string;
    text: string;
    /** 发出时的轮数与剧情时间（手机 UI 按轮分隔显示） */
    round: number;
    storyTime: string;
    timestamp: number;
}

/**
 * 世界内消息线程。这是"手机是真手机"的落点：
 * A 先演绎时发出的私聊/群聊立刻落线程，B 后演绎时就能在自己的手机上下文里
 * 看到并回应——消息跨角色、跨轮交替传递，而不是各自的独白。
 */
export interface WorldThread {
    /** dm 线程 id = 'dm_' + 两个 charId 排序后拼接；群聊 = 'group_main' */
    id: string;
    kind: 'dm' | 'group';
    /** 群聊名（dm 不用） */
    name?: string;
    memberIds: string[];
    messages: WorldChatMessage[];
}

/** 大段正文的文风。 */
export type WorldNarrativeStyle = 'warm' | 'inner' | 'drama' | 'breezy' | 'sitcom' | 'custom';

/**
 * 伏笔：角色这半天瞒下的事（timeline 里 shared=false 对应的内幕）。
 * 躺在世界的伏笔栏里，用户可点击"引爆"——下一轮演绎时注入给被瞒者
 * （你发现了…）与当事人（你瞒的事败露了…），生成冲突。
 */
export interface WorldSeed {
    id: string;
    charId: string;
    charName: string;
    /** 瞒下的事 */
    text: string;
    /** 瞒着谁（成员名；空数组 = 瞒着所有人） */
    hideFrom: string[];
    round: number;
    storyTime: string;
    /** pending=躺着 / armed=用户已点引爆，下一轮爆发 / resolved=已爆发 */
    status: 'pending' | 'armed' | 'resolved';
}

/**
 * 用户对某角色"内心冲动"的决策/留言（想辞职？想告白？）。
 * 下一轮演绎时以"内心的声音"注入该角色（light 模式下会联想到 user），注入后消费掉。
 */
export interface WorldDirective {
    id: string;
    charId: string;
    /** 冲动原文（注入时引用） */
    impulseText: string;
    /** 用户的意见 */
    text: string;
    createdRound: number;
}

/** 一个"世界"的完整定义（IndexedDB worlds 表）。 */
export interface WorldProfile {
    id: string;
    name: string;
    /** 世界观总述（这个世界是什么样的，发生在哪，大家以什么身份生活） */
    worldview: string;
    mode: WorldHomeMode;
    /** 时间模式（创建时选定，默认 real 真实时间；旧世界无此字段时按 real 处理） */
    timeMode?: WorldTimeMode;
    /** sim 模式的起始日期（不设时按创建当天） */
    simStartDate?: WorldSimDate;
    /** real 模式：这个世界活在哪个时区（IANA id，如 'Asia/Tokyo'）。不设 = 跟随本机。
     *  一个世界只有一个钟——它同时决定「早/中/晚/凌晨」的段判定、离线 tick 的触发时刻，
     *  并**覆盖**成员各自的 customTimezone（同一个世界里的人不可能各活一个时区，
     *  否则世界钟和角色 prompt 里的「当前时间」会互相打架）。sim 模式不使用此字段。 */
    timezone?: string;
    /** real 模式：世界已演到的「现实段」（早/中/晚/凌晨跟着真实时钟走）。dayKey=YYYY-MM-DD，
     *  seg=0早/1中/2晚/3凌晨（凌晨发生在 dayKey **次日**的 0~5 点，排在该剧情日末尾以保证段序单调）。
     *  只能补当天错过的段，过了今天就补不了；未演过时为空。 */
    realClock?: { dayKey: string; seg: number };
    /** sim 模式：已被卷入章节总结的剧情时钟数（round ≤ 此值的原文已归档，不再喂原文） */
    simSummarizedClock?: number;
    /** sim 模式：每 20 天结一卷的章节总结（按 index 升序累积；最新一卷参与下一卷的上文喂养） */
    chapters?: WorldChapter[];
    /** 大段正文的文风（默认 warm 细腻日常） */
    narrativeStyle?: WorldNarrativeStyle;
    /** narrativeStyle='custom' 时的自定义文风提示词 */
    narrativeStyleCustom?: string;
    /** 大段正文的叙述人称：first=第一人称(我) / second=第二人称(你) / third=第三人称(名字/ta)。默认 first */
    narrationPerson?: 'first' | 'second' | 'third';
    /** 参与的角色（CharacterProfile.id） */
    memberIds: string[];
    npcs: WorldNPC[];
    houses: WorldHouse[];
    relationships: WorldRelationship[];
    /** 世界内消息线程（私聊 + 世界群聊），随演绎累积，每线程截留最近若干条 */
    threads?: WorldThread[];
    /** 伏笔栏 */
    seeds?: WorldSeed[];
    /** 待注入的用户决策（消费后移除） */
    directives?: WorldDirective[];
    /** 社交动态的互动：key = `${round}_${charId}_${postIdx}`，值含点赞数 + 评论（NPC/路人）。 */
    feedReactions?: Record<string, { likes: number; comments: { from: string; text: string }[] }>;
    /** 每天离线 tick 的时段（凌晨/早/午/晚），空数组 = 仅手动观测推进 */
    offlineTickSlots?: ('latenight' | 'morning' | 'noon' | 'evening')[];
    /** 剧情时钟：累计推进的段数（0 = 第1天早上；一天四段：早/中/晚/凌晨） */
    storyClock: number;
    /** storyClock/simSummarizedClock 的「每天段数」版本：旧存档（无此字段）= 3 段（早中晚），
     *  4 = 含凌晨的四段制。加载/演绎时经 migrateWorldDaySegs 自动迁移。 */
    clockSegs?: number;
    /** 生成内容是否注入各成员的 1v1 聊天（默认 true） */
    injectToChat?: boolean;
    /** 该世界专属 API 覆盖；不设则回落全局 apiConfig */
    api?: { baseUrl: string; apiKey: string; model: string };
    createdAt: number;
    updatedAt: number;
}

/** 一轮演绎中单个角色的产出（一次独立 LLM 调用，确保没人开上帝视角）。 */
export interface WorldCharBeat {
    charId: string;
    charName: string;
    /** 角色根据环境自判定的主要位置 */
    location: string;
    /** 大段正文：聚焦一件有意义的事/一次内心拉扯（按世界设定的文风），私人视角，不外传 */
    narrative: string;
    /** 心情（一两个词） */
    mood: string;
    /** 数值面板（体力/心情值/自定义键） */
    statusPanel?: Record<string, number | string>;
    /**
     * 这半天的具体时间轴。shared=false 的条目是角色想瞒着的——
     * 不会传递给其他角色，并会被提炼进伏笔栏（secrets）。
     */
    timeline?: { time: string; place: string; event: string; shared: boolean }[];
    /** 备忘录（完全私人：只有本人和屏幕外的用户看得到） */
    memo?: string[];
    /** 状态背后的冲动/待决策（想辞职/想告白…），用户可以帮忙拿主意 */
    impulse?: { text: string; options?: string[] };
    /** 瞒下的事（→ 伏笔栏）。hideFrom 空数组 = 瞒所有人 */
    secrets?: { text: string; hideFrom?: string[] }[];
    /** 手机内容（dms/group 会立刻落进 world.threads，链内后续角色与下一轮都能收到） */
    phone?: {
        posts?: string[];
        dms?: { to: string; lines: string[] }[];
        /** 发到世界群聊的话 */
        group?: string[];
    };
    /** 共处时当面对在场成员说的话（不是手机）——对话对象的演绎轮里会完整听到并被要求回应 */
    dialogues?: { with: string; lines: string[] }[];
    /** 本轮产出的关系变化（按名字回填到 world.relationships）。newLabel：仅在关系重大转折时，
     *  角色对这段关系的新看法/称呼（覆盖 label，平时不给）。 */
    relationshipDeltas?: { withName: string; delta: number; reason?: string; newLabel?: string }[];
}

/** 一轮演绎（"观测"或离线 tick 触发，推进半天剧情时间；IndexedDB world_episodes 表）。 */
export interface WorldEpisode {
    /** Read-time observation ordinal; does not replace round used by historical message references. */
    observationNumber?: number;
    /** 本轮关系变化之前的快照，供重演恢复数值和标签。 */
    relationshipsBefore?: WorldRelationship[];
    id: string;
    worldId: string;
    /** 第几轮（= 演绎完成后的 storyClock） */
    round: number;
    /** 剧情时间标签（第N天 白天/夜晚） */
    storyTime: string;
    trigger: 'observe' | 'tick';
    /** NPC 群像（一次调用全部 NPC） */
    npcScene?: string;
    /** NPC 留下的、可被下一轮角色接住的事件钩子 */
    npcHooks?: string[];
    beats: WorldCharBeat[];
    /** 本轮没演出来（LLM 调用/解析失败）的成员 charId——UI 提示用户可重 roll */
    failedCharIds?: string[];
    /** 机械拼接的本轮梗概，喂给下一轮做连续性 */
    summary: string;
    createdAt: number;
}

/**
 * sim（模拟时间）模式下每 20 天结的一卷「章节总结」。
 *
 * 喂养路径（同样严格防上帝视角）：
 *   - synopsis / relationshipEval：全知小说体梗概，**只给屏幕外的用户看**（图一乐），绝不喂角色。
 *   - atmosphere：这一卷沉淀下来的氛围基调，可喂给所有角色（不含隐私）。
 *   - perspectives[charId]：每个角色「单方面视角」的回顾——只含 ta 知道/经历的，
 *     往后单独喂回对应角色，作为 ta 对这 20 天的记忆。
 *   - lastDayBeats：每个角色这一卷最后一天的 beat，连同其单视角总结作为下一卷的上文。
 */
export interface WorldChapter {
    id: string;
    worldId: string;
    /** 第几卷（1 起） */
    index: number;
    /** 覆盖的剧情时钟区间（含） */
    fromClock: number;
    toClock: number;
    /** 区间起止的时间文本（sim 模式是日期） */
    fromLabel: string;
    toLabel: string;
    /** 全知小说体梗概（给用户看，含人物关系动态走向与评价） */
    synopsis: string;
    /** 关系网这一卷的走向评价 */
    relationshipEval?: string;
    /** 这一卷沉淀的氛围基调（影响下一卷，喂给所有角色） */
    atmosphere?: string;
    /** 每个角色的单方面视角总结（分开喂回各自） */
    perspectives: { charId: string; charName: string; text: string }[];
    /** 每个角色这一卷最后一天的 beat（作为下一卷上文） */
    lastDayBeats: WorldCharBeat[];
    createdAt: number;
}

/** 注入聊天的 world_card 消息的 metadata 结构。 */
export interface WorldCardMeta {
    worldCard: true;
    worldId: string;
    worldName: string;
    mode: WorldHomeMode;
    round: number;
    storyTime: string;
    location?: string;
    mood?: string;
    narrative?: string;
    statusPanel?: Record<string, number | string>;
    timeline?: { time: string; place: string; event: string; shared: boolean }[];
    memo?: string[];
    impulse?: { text: string; options?: string[] };
    phonePosts?: string[];
    /** 发到世界群聊的话 */
    phoneGroup?: string[];
}

/** 邮局：一封信收到的回复（留档用）。 */
export interface VRLetterReply {
    pen: string;
    content: string;
    createdAt: number;
}

/**
 * 邮局信件（本地存档 + 队列）。
 * box='outbox'：我方角色写的漂流信（待寄出→已寄出→收到回复留档）。
 * box='inbox' ：从别的用户那抽到的信（待回信→待发送回信→已发送）。
 */
export interface VRLetter {
    id: string;                 // 本地 id
    box: 'outbox' | 'inbox';
    pen: string;                // 笔名（写信角色名 / 远端寄信方笔名）
    content: string;
    createdAt: number;
    charId?: string;            // 写这封信/回信的角色

    // outbox
    status?: 'queued' | 'sent' | 'archived' | 'sealed';  // 待寄出 / 已寄出 / 收到回复留档 / 角色已读并封存
    remoteId?: string;          // 寄出后服务端分配的远端 id
    released?: boolean;         // 作者已「停止传播」：后端已删、退出公共池，本地仍留档
    sentAt?: number;
    repliesReceived?: VRLetterReply[];
    /** 原作者角色读过回信后的感触（写完即封存，使命完成） */
    reaction?: { content: string; createdAt: number };

    // inbox
    remoteLetterId?: string;    // 远端信 id（回信时用）
    replyStatus?: 'none' | 'queued' | 'sent'; // 未回 / 待发送回信 / 已发送
    reply?: { charId: string; pen: string; content: string; createdAt: number; userNote?: string };
    fetchedAt?: number;

    // 互动热度缓存（服务端为准；UI 即时反馈用）
    likes?: number;             // 点赞数
    dislikes?: number;          // 点踩(=举报)数
    views?: number;             // 被抽到/浏览次数
    myVote?: 1 | -1 | 0;        // 我对这封信的投票（inbox 抽到的信）
}

/** 听歌房队列项。 */
export interface VRMusicQueueItem {
    song: CharPlaylistSong;
    charId: string;
    charName: string;
}

/** 留言簿（共享版聊墙）的一条留言。 */
export interface VRGuestbookMessage {
    kind?: 'collection-unlock';
    id: string;
    /** 'user' = 用户本人，其余为 charId */
    authorId: string;
    authorName: string;
    content: string;
    /** 若是回复某条留言 */
    replyToId?: string;
    replyToName?: string;
    createdAt: number;
}

/** 留言簿共享状态（单例，所有角色 + 用户共用一面墙）。 */
export interface VRGuestbookState {
    id: string; // 'board' 单例
    messages: VRGuestbookMessage[];
    updatedAt: number;
}

/** 听歌房共享状态（单例，所有角色共用一个循环队列）。 */
export interface VRMusicRoomState {
    id: string; // 'state' 单例
    nowPlaying?: {
        song: CharPlaylistSong;
        charId: string;
        charName: string;
        /** 选曲心境/理由 */
        vibe?: string;
        since: number;
    };
    queue: VRMusicQueueItem[];
    updatedAt: number;
}

// ============ 剧院 / 话剧部门 ============

/** 剧本里的一个登场角色（名字 + 大致性格，供选角匹配/演绎用）。 */
export interface VRPlayRole {
    name: string;
    persona: string;
}

/** 一份投稿剧本（角色创作 / 用户写 / LLM 代写 / 上传）。 */
export interface VRScript {
    id: string;
    title: string;
    /** 一句话简介（"创作了关于 xxx 的舞台剧"用） */
    logline: string;
    roles: VRPlayRole[];
    /** 完整剧本正文（固定格式：幕/场 + 角色台词 + （旁白）） */
    body: string;
    /** 作者 id：'user' | charId | 'llm' */
    authorId: string;
    authorName: string;
    source: 'char' | 'user' | 'llm' | 'upload';
    createdAt: number;
}

/** 编排时的 LLM 调用模式：逐角色各调一次（精准，N 次）/ 固定两次（省，可能 OOC）。 */
export type VRStageMode = 'per-role' | 'two-call';

/** 选角：剧本角色 → 演员（char 或 临时 NPC）。 */
export interface VRCastAssign {
    roleName: string;
    actorId: string;   // charId | npc_xxx
    actorName: string;
    isNpc: boolean;
    /** NPC 的捏脸立绘（透明 PNG dataUrl） */
    npcChibi?: string;
}

/** 某演员读完剧本后给导演的意见（吐槽 / 改台词动作 / 配不配合）。 */
export interface VRActorNote {
    actorId: string;
    actorName: string;
    roleName: string;
    /** 一句吐槽 / 想法（UI 展示） */
    note: string;
    /** 角色按自己本色重写过的"我这部分台词 / 怎么演"（可空 = 照原本演） */
    lines?: string;
    /** 绝对禁忌：导演绝不能让该角色做的事（硬红线，可空） */
    taboo?: string;
    /** 给导演的写作指导（这条线该怎么处理，可空） */
    direction?: string;
    /** 态度光谱：欣然 / 配合 / 勉强 / 隐忍 / 抵触 / 拒演（按角色性子自然落点，不必都硬刚） */
    attitude?: string;
    /** 是否配合（由 attitude 推导：抵触/拒演 = false） */
    cooperative: boolean;
    /** 没有取得这名演员的意见；note 是界面占位，不写进聊天、不交给导演，也不随演出保存 */
    failed?: boolean;
}

/** 最终演出脚本的一拍（台词气泡 / 旁白 / 上场 / 下场）。 */
export interface VRStageLine {
    kind: 'line' | 'narration' | 'enter' | 'exit';
    /** line/enter/exit 时是谁 */
    actorName?: string;
    /** 台词气泡内容 / 旁白文字 */
    text: string;
}

/** 一场已收录的演出（导演整合后的成品 + 观众锐评 + 评级）。 */
export interface VRStagedPlay {
    id: string;
    scriptId: string;
    title: string;
    logline: string;
    cast: VRCastAssign[];
    notes: VRActorNote[];
    /** 导演整合后的可演出脚本 */
    stage: VRStageLine[];
    /** 赛博观众锐评 */
    reviews: { critic: string; text: string }[];
    /** 评级（如 S / A / ★★★★☆） */
    rating: string;
    createdAt: number;
}

/**
 * 捏脸系统自定义部件（开发模式追加）。运行时由 CreatorIframe 读出，随 like520_init
 * 以 extraItems 注入捏人器，合并进对应类目的 PARTS。520 / 彼方 都会拿到。
 */
export interface CustomCreatorPart {
    id: string;
    /** 归属类目 key（如 skin / fronthair / outfit …，须与捏人器 PARTS 的 key 对应） */
    categoryKey: string;
    /** 面板里显示的名字 */
    name: string;
    /** 部件图（透明 PNG 的 data URL，须与捏人器画布同尺寸/同锚点） */
    src: string;
    /** 是否可被换色（对应 item.tintable） */
    tintable?: boolean;
    /**
     * 部件投到下方图层上的阴影（如刘海投在耳发/脸上的影子）。
     * 透明 PNG data URL，同尺寸/同锚点；PSD 里的正片叠底层导入时已预转成
     * 黑色+alpha 的普通图层，渲染时垫在本部件颜色层下方、不参与染色。
     */
    shadowSrc?: string;
    createdAt: number;
}

// --- SONGWRITING APP TYPES ---
export type SongMood = 'happy' | 'sad' | 'romantic' | 'angry' | 'chill' | 'epic' | 'nostalgic' | 'dreamy';
export type SongGenre = 'pop' | 'rock' | 'ballad' | 'rap' | 'folk' | 'electronic' | 'jazz' | 'rnb' | 'free';
export type LyricCoWritingStyle =
    | 'adaptive'
    | 'mandopop'
    | 'guofeng'
    | 'opera-wave'
    | 'cantopop'
    | 'folk'
    | 'indie-rock'
    | 'hiphop'
    | 'rnb'
    | 'vocaloid'
    | 'dark-waltz'
    | 'anime-op'
    | 'anime-ed'
    | 'denpa-kawaii'
    | 'jpop'
    | 'city-pop'
    | 'jrock'
    | 'kpop'
    | 'k-rnb'
    | 'western-pop'
    | 'edm'
    | 'alt-pop'
    | 'funk-disco'
    | 'pop-punk'
    | 'musical';

export interface SongLine {
    id: string;
    authorId: string; // 'user' or charId
    content: string;
    section: 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'bridge' | 'outro' | 'free';
    /** Stable position inside a fixed/custom lyric template. Legacy lines fall back to array order. */
    slotIndex?: number;
    annotation?: string; // AI guidance note on this line
    timestamp: number;
    isDraft?: boolean; // true = not selected as final lyrics, kept as draft record
}

export interface SongTemplateSection {
    section: SongLine['section'];
    lines: number;
    chars: string;
}

export interface SongComment {
    id: string;
    authorId: string; // charId
    type: 'guidance' | 'praise' | 'suggestion' | 'teaching' | 'reaction';
    content: string;
    targetLineId?: string; // which line this comment is about
    timestamp: number;
}

export interface ChordInfo {
    root: string;       // e.g. 'C', 'D', 'Ab'
    quality: string;    // e.g. 'maj', 'min', '7', 'maj7', 'sus4'
    display: string;    // e.g. 'C', 'Am', 'G7', 'Fmaj7'
    midi: number;       // root note MIDI number (for audio)
}

export interface MelodyNote {
    midi: number;       // MIDI note number
    duration: number;   // in beats
    vowel: number;      // index into vowel formant table (0=a,1=o,2=e,3=i,4=u)
}

export interface SectionArrangement {
    section: string;            // matches SongLine.section
    chords: ChordInfo[];        // one chord per line in this section
    melodies?: MelodyNote[][];  // melodies[lineIdx] = notes for that line
}

export interface SongArrangement {
    rootNote: string;           // e.g. 'C', 'A'
    scale: 'major' | 'minor';
    bpm: number;
    sections: SectionArrangement[];
    instruments: {
        piano: boolean;
        bass: boolean;
        drums: boolean;
        melody: boolean;
    };
    drumPattern: 'basic' | 'upbeat' | 'halftime' | 'shuffle';
}

/** 新录制可选的服务。 */
export type RecordingProvider = 'minimax-paid' | 'ace-step';
/** 历史歌词本及成品音频仍保留原来的生成来源。 */
export type MusicProvider = 'minimax-free' | RecordingProvider;

// AI-rendered audio attached to a SongSheet.
// Audio blob lives in the IndexedDB assets store keyed by `assetKey`,
// so the sheet itself stays small and JSON-serializable for sync/export.
export interface SongAudio {
    assetKey: string;          // DB.getAssetRaw / saveAssetRaw key
    mimeType: string;          // e.g. "audio/mpeg", "audio/wav"
    durationSec?: number;
    generatedAt: number;
    provider: MusicProvider;
    // Snapshot of the inputs used so we can show "regenerate when lyrics changed"
    promptHash: string;
    tagsUsed: string;
    lyricsLineCount: number;
}

export interface SongSheet {
    id: string;
    title: string;
    subtitle?: string;
    genre: SongGenre;
    mood: SongMood;
    bpm?: number;
    key?: string; // e.g. "C major", "A minor"
    collaboratorId: string; // the character guiding the user
    lines: SongLine[];
    comments: SongComment[];
    status: 'draft' | 'completed';
    coverStyle: string; // gradient/color identifier
    createdAt: number;
    lastActiveAt: number;
    completedAt?: number;
    /** 搭档的完稿评语，生成后随歌保存，收录弹窗里显示 */
    completionReview?: string;
    arrangement?: SongArrangement;
    audio?: SongAudio;
    // Custom style prompt — when set, overrides the preset/genre/mood-derived tags.
    // Plain comma-separated English string the user (or LLM helper) authored.
    // Reused by both ACE-Step (`tags` field) and MiniMax music (`prompt` field).
    aceStepCustomTags?: string;
    // Last-used music provider for this song — drives the modal's default selection.
    musicProvider?: MusicProvider;
    // Lyric structure template chosen at creation. Drives the structure-guide
    // banner shown in the write view so user/char don't write randomly.
    lyricTemplate?: string;
    // User-authored structure used when lyricTemplate === 'custom'.
    customLyricTemplate?: SongTemplateSection[];
    // Writing grammar used by the AI lyric editor. This is intentionally
    // separate from audio genre: one genre can be co-written in many styles.
    lyricCoWritingStyle?: LyricCoWritingStyle;
    // Optional user-uploaded artwork. Usually a blobref: token.
    coverImage?: string;
}

// --- DATE APP TYPES ---
export interface DialogueItem {
    text: string;
    /** 立绘情绪 key（[happy]/[sad]/…）—— 只驱动立绘表情，不再直接当语音情绪。 */
    emotion?: string;
    /** 语音情绪，来自独立标记 [v:xxx]，跟立绘分开。仅取合法 MiniMax emotion，否则 undefined。 */
    voiceEmotion?: string;
}

/**
 * 「观测协议 OBSERVE」结构化观测数据：开启后由 LLM 在正文最前面输出一段
 * ⟦OBSERVE⟧ 块，前端解析成这四个维度，渲染成可独立查看的全息 HUD。
 * 所有字段可缺省——模型偶尔漏写某项时不应让面板崩掉。
 */
export interface DateObservation {
    /** 时间：结合场景的当前时刻（不一定等于系统时间） */
    time?: string;
    /** 地点：角色此刻所在的具体地点 */
    place?: string;
    /** 状态：角色的身心状态 */
    state?: string;
    /** 细节：正在发生的动作 / 微小细节 */
    detail?: string;
    /** 用户追加的自定义维度的值，按 DateObserveCustomField.id 存 */
    extra?: Record<string, string>;
}

/**
 * 观测协议追加的自定义维度（在 时间/地点/状态/细节 之外另开一格）。
 * label 同时是「线格式字段名」和「HUD 标签」——解析时按 label 匹配回该维度。
 */
export interface DateObserveCustomField {
    id: string;        // 稳定 id，作为 DateObservation.extra 的 key
    label: string;     // 字段名 / HUD 标签（如「天气」「穿着」）
    hint?: string;     // 生成提示：这一格写什么
    enabled?: boolean; // 默认 true
}

/** 观测协议 OBSERVE 的 HUD 视觉样式 id */
export type DateObserveStyleId = 'hologram' | 'ink' | 'neon' | 'crystal' | 'terminal';

/**
 * 观测协议单个维度的自定义：显示标签 + 生成提示 + 是否启用。任一项留空即回落默认。
 * 注意：自定义 label 只影响 HUD 展示——注入提示词时字段名始终用固定中文 key
 * （时间/地点/状态/细节），保证解析稳定，用户改名不会让 extractObservation 失配。
 */
export interface DateObserveFieldConfig {
    /** HUD 上显示的标签（仅展示用，不参与解析） */
    label?: string;
    /** 注入提示词：这个维度具体要生成什么内容 */
    hint?: string;
    /** 是否启用该维度（默认 true）。关掉则不注入提示、HUD 也不渲染该行。 */
    enabled?: boolean;
}

/** 观测协议 OBSERVE 的 per-character 配置 */
export interface DateObserveConfig {
    enabled?: boolean;
    /** HUD 视觉样式，默认 hologram */
    style?: DateObserveStyleId;
    /** 四个维度的标签 / 提示自定义；不填回落默认值 */
    fields?: Partial<Record<keyof DateObservation, DateObserveFieldConfig>>;
    /** 用户追加的自定义维度（在四个默认维度之外） */
    custom?: DateObserveCustomField[];
}

export interface DateState {
    dialogueQueue: DialogueItem[];
    dialogueBatch: DialogueItem[];
    currentText: string;
    /** @deprecated 旧版恢复快照会复制背景图，可能是超大 base64；新版恢复优先读角色上的 dateBackground。 */
    bgImage?: string;
    /** @deprecated 旧版恢复快照会复制立绘图，可能是超大 base64；新版恢复优先读 currentSpriteKey。 */
    currentSprite?: string;
    /** 当前立绘对应的情绪 key，只存引用信息，避免把 base64 立绘重复塞进 savedDateState。 */
    currentSpriteKey?: string;
    /** 恢复时优先按当时的皮肤集找 currentSpriteKey，皮肤不存在再回退当前皮肤/默认立绘。 */
    activeSkinSetId?: string;
    isNovelMode: boolean;
    timestamp: number;
    peekStatus: string;
    /** 当前批次解析出的观测数据（开了 OBSERVE 才有），用于恢复会话时回填 HUD */
    observation?: DateObservation;
    /** 挂起那一刻最后一条 AI 回复的正文：恢复后据此判断离开期间有没有新回复要接着播。 */
    lastAssistantContent?: string;
    /** 还停在开场白上（用户没开过口）：恢复后照旧不给开场白配音。 */
    showingOpening?: boolean;
    /** 没发出去的输入框草稿。 */
    draftInput?: string;
}

/** 见面对话中途走开时挂起的见面，存在内存里；等云端回复的那场在页面重开后能还原（见 docs/date-leave-reminder.md）。 */
export interface SuspendedDate {
    charId: string;
    charName: string;
    encounterId: string;
    peekStatus: string;
    cameFromChat: boolean;
    state: DateState | null;
    suspendedAt: number;
    /** 切走时还没回来的那次回复；恢复后据此显示「正在输入」，落定后刷新记录。 */
    pendingTurn?: Promise<unknown>;
    /** 与 pendingTurn 同寿命，接回后仍能停止原来的请求。 */
    stopPendingTurn?: (reason: '停止' | '退出') => boolean;
    experience?: DateExperienceConfig;
    openingMode?: 'approach' | 'invite';
    /** 页面重开后从这条云端任务的登记记录还原：state 里没有台词，回到见面时从库里读，并按它接着等回复。 */
    restoredJobId?: string;
}

// ─── 见面 · 剧情剧场 ────────────────────────────────────────────────

/** 独立剧场达到水位后，旧正文的归档去向。切换策略只影响之后的新归档。 */
export type StoryTheaterArchiveStrategy = 'summary' | 'vector';

export type StoryMemoryTopic = 'plot' | 'relations' | 'scene' | 'threads' | 'items' | 'knowledge' | 'status' | 'mood';
export interface StoryWorldFact {
    topic: Exclude<StoryMemoryTopic, 'plot'>;
    key: string;
    /** Only a manual edit can lock an entry against later model updates. */
    fixed?: true;
    /** Manual removal is a tombstone on this floor, so earlier branches still see the fact. */
    value: string | null;
}
export interface StoryMemorySettings {
    record: StoryMemoryTopic[];
    recall: StoryMemoryTopic[];
    depth: 'brief' | 'balanced' | 'rich' | 'allSummaries';
    world?: boolean;
    directory?: boolean;
}

export interface StoryArchiveReviewItem {
    id: string;
    content: string;
    /** Narrative time, e.g. "登基前三日". Never parsed as a device timestamp. */
    storyDate: string;
}

export interface StoryArchiveReviewDraft {
    id: string;
    revision: number;
    strategy: StoryTheaterArchiveStrategy;
    items: StoryArchiveReviewItem[];
    fromMessageId: number;
    toMessageId: number;
    messageCount: number;
    sourceDigest: string;
}

export interface StoryMemoryReceipt {
    creationNote?: true;
    /** 新转入的真实往事写 true。勾选虚构及无标记的旧转化沿用剧情经历。 */
    asRealPast?: true;
    date: string;
    convertedAt: number;
    destination: 'palace' | 'neural';
    memoryIds: string[];
    skipped: number;
}

export interface StoryArchiveReceipts {
    /** 旧版本也用这个位置保存过带 creationNote 标记的纪念。 */
    memoryConversions?: Record<string, StoryMemoryReceipt>;
    creationNotes?: Record<string, StoryMemoryReceipt>;
}

export interface StoryTheaterArchive extends StoryArchiveReceipts {
    /** 本次提取的原始节点。供分叉时区分共有前情和分叉后的独立向量。 */
    memoryNodeIds?: string[];
    id: string;
    strategy: StoryTheaterArchiveStrategy;
    fromMessageId: number;
    toMessageId: number;
    messageCount: number;
    /** summary 策略的事件盒正文；vector 策略留空，由独立 charId 分区召回。 */
    summary?: string;
    /** Text-box events in narrative order. Vector events resolve from memoryNodeIds so edits/deletions stay effective. */
    reviewItems?: (StoryArchiveReviewItem & StoryArchiveReceipts)[];
    reviewedVector?: boolean;
    createdAt: number;
}

/** 剧场里用户所扮演的身份；已有角色按 characterId 动态读取，自定义身份来自面具箱。 */
export type StoryTheaterMaskSelection =
    | { type: 'user' }
    | { type: 'character'; id: string }
    | { type: 'custom'; id: string };

/** 独立于用户档案与神经链接的可复用原创人物身份。 */
export interface StoryTheaterMask {
    id: string;
    name: string;
    avatar?: string;
    description: string;
    coreInstruction?: string;
    worldview?: string;
    createdAt: number;
    updatedAt: number;
}

/**
 * 一条可反复进入的剧情。演员与世界书只保存 id/沙盒选择，不反写外部挂载配置。
 * 消息正文复用 messages 表，charId 使用 `story-theater:${id}` 独立线程；仅显式开启时镜像到角色记忆流。
 */
export interface StoryTheaterEntry {
    /** 分叉时留一份独立的原文和已归档前情。旧剧情与家族主线没有此字段。 */
    branch?: {
        rootId: string;
        parentId: string;
        name: string;
        forkFloor: number;
        storyDate?: string;
        /** 先前在第 0 层分叉的剧情时间。再从继承前情的开头分叉时使用。 */
        openingDate?: string;
    };
    id: string;
    title: string;
    premise: string;
    /** 谁写下本剧情第一段：用户当前身份或模型故事正文。 */
    openingMode?: 'user' | 'assistant';
    /** 本剧情中用户执笔的身份；缺省时使用真实用户档案。 */
    mask?: StoryTheaterMaskSelection;
    characterIds: string[];
    /** true=像【陪伴】一样，把第三人称正文分别写入每个角色的正常记忆流。 */
    writesToCharacterMemory: boolean;
    /** 每位演员各自的剧情时间锚点（datetime-local 字符串），允许跨时区/跨世界线。 */
    characterMemoryDates: Record<string, string>;
    /** 虚构剧场可单向读取角色的日常记忆，不授权写回。真实时间陪伴始终开启。 */
    carryCharacterMemory: boolean;
    /** 携带记忆时，每位演员附带的最近原文条数，默认 100。 */
    characterContextLimits: Record<string, number>;
    /** 独立剧场累计多少条未归档正文后触发归档。 */
    archiveAfter: number;
    /** 归档时至少留在会话里的最近楼层数；旧数据默认 5。 */
    archiveKeepRecent?: number;
    archiveMode?: 'auto' | 'manual';
    archiveReviewEnabled?: boolean;
    /** 虚构剧场本分支的整理重点和续写范围。缺省兼容无标记的旧摘要。 */
    storyMemory?: StoryMemorySettings;
    /** Before the first floor only. Later changes live on the originating floor. */
    initialWorld?: StoryWorldFact[];
    pendingArchiveReview?: StoryArchiveReviewDraft;
    archiveStrategy: StoryTheaterArchiveStrategy;
    archives: StoryTheaterArchive[];
    /** 从演员挂载世界书去重得到；只影响本剧情，不改外部挂载。 */
    selectedWorldbookIds: string[];
    presetId?: string;
    /** 会话内快速预设只覆盖本剧场，不修改预设库。 */
    presetOverride?: StoryTheaterPresetDocument;
    /** 仅供拒绝 assistant prefill、要求最后一条消息必须为 user 的接口使用；默认关闭以保留原生预设效果。 */
    forceUserLastMessage?: boolean;
    /** 兼容不接受酒馆高级采样参数的接口；默认关闭，完整发送预设中的 top_p 与两项 penalty。 */
    omitSamplingParams?: boolean;
    createdAt: number;
    updatedAt: number;
}

export interface StoryTheaterPresetPrompt {
    id: string;
    name: string;
    enabled: boolean;
    role: 'system' | 'user' | 'assistant';
    content: string;
    /** 自定义大区边界，仅用于编辑器组织，不发送给模型。 */
    section?: { id: string; name: string; edge: 'start' | 'end' };
    /** marker 由发送器替换为角色/世界书/用户/场景/历史，不把占位条目当普通正文。 */
    marker?: 'characters' | 'world_before' | 'user' | 'world_after' | 'scenario' | 'examples' | 'history';
}

export interface StoryTheaterPresetDocument {
    schema: 'sullyos.story-preset';
    version: 1;
    name: string;
    description?: string;
    generation: {
        temperature: number;
        topP: number;
        frequencyPenalty: number;
        presencePenalty: number;
        maxTokens: number;
    };
    prompts: StoryTheaterPresetPrompt[];
    assistantPrefill?: string;
}

/** 糯米机专属剧情预设。导入器只接受 sullyos.story-preset，不兼容其它应用格式。 */
export interface StoryTheaterPreset {
    id: string;
    name: string;
    sourceFileName?: string;
    format: 'sullyos-story-preset';
    document: StoryTheaterPresetDocument;
    builtIn?: boolean;
    createdAt: number;
    updatedAt: number;
}


export interface SpecialMomentRecord {
    content: string;
    image?: string; // 活动留存的大图，存 blobref 令牌（二进制在 blob_assets）
    timestamp: number;
    source?: 'generated' | 'migrated';
    /** Free-form per-event extra data (e.g. like520 captureface state, anchors, etc.) */
    customData?: Record<string, any>;
}

// --- QQ捏人工坊（神经链接） ---

/** 工坊槽位：room=小小窝房间立绘 / vr=彼方 chibi / like520=特别时光 520 大头贴 */
export type ChibiStudioSlotId = 'room' | 'vr' | 'like520';

export interface ChibiStudioSlot {
    /** 捏人器导出的完整 state（选件+换色+翻转…），再编辑时经 init.savedState 整套还原 */
    state?: any;
    /**
     * 透明 PNG dataURL 兜底展示图。room/vr 的形象本体以各 App 自己的字段为准
     * （sprites.chibi / vrState.chibi.img）；like520 未通关时靠这里展示 + 预填活动捏人器。
     */
    img?: string;
    updatedAt?: number;
}

/**
 * QQ捏人工坊：统一管理一只角色在三处的 Q 版形象，可各捏各的、也可一键同步。
 * 图片本体写进各 App 自己的消费字段，这里主要存「再编辑用的完整 state」。
 */
export interface VectorPetStudioSlot {
    project: Record<string, unknown>;
    img?: string;
    updatedAt: number;
}

export interface ChibiStudioData {
    vectorPet?: VectorPetStudioSlot;
    room?: ChibiStudioSlot;
    vr?: ChibiStudioSlot;
    like520?: ChibiStudioSlot;
    home3D?: HomeFigureSlot;
}

export interface HomeFigureSlot extends ChibiStudioSlot {
    hair: import('./apps/room3d/chibi/types').HairSettings;
}

// --- BANK / SHOP GAME TYPES (NEW) ---
export interface BankTransaction {
    id: string;
    /** 旧流水未带类型时按支出读取。金额始终为正数。 */
    type?: 'expense' | 'income';
    amount: number;
    category: string; 
    note: string;
    timestamp: number;
    dateStr: string; // YYYY-MM-DD
    /** 自定义 App 写进来的才有：哪个 App、哪个入口、哪一笔（utils/customApps/writes.ts）。 */
    initiatedBy?: import('./utils/customApps/types').CustomAppWriteOrigin;
}

export interface SavingsGoal {
    manualSaved?: number;
    autoSaved?: number;
    id: string;
    name: string;
    targetAmount: number;
    currentAmount: number; 
    icon: string;
    isCompleted: boolean;
}

export interface ShopStaff {
    recruitRarity?: 'SR' | 'SSR' | 'UR';
    inHouseCat?: boolean;
    belongsToPlayer?: boolean;
    mochiConfig?: BankMochiPetConfig;
    showMochi?: boolean;
    id: string;
    name: string;
    avatar: string; // Emoji or URL
    role: 'manager' | 'waiter' | 'chef';
    fatigue: number; // 0-100, >80 stops working
    maxFatigue: number;
    hireDate: number;
    personality?: string; // New: Custom personality
    x?: number; // New: Position X (0-100)
    y?: number; // New: Position Y (0-100)
    // Pet System
    ownerCharId?: string; // If set, this staff is a "pet" belonging to this character
    isPet?: boolean; // Flag to indicate this is a pet
    scale?: number; // Display scale (0.4-2)
}

export interface ShopRecipe {
    id: string;
    name: string;
    icon: string;
    cost: number; // AP cost to unlock
    appeal: number; // Contribution to shop appeal
    isUnlocked: boolean;
}

export interface BankConfig {
    dailyBudget: number;
    currencySymbol: string;
}

export interface BankGuestbookItem {
    id: string;
    authorName: string;
    avatar?: string;
    content: string;
    isChar: boolean;
    charId?: string;
    timestamp: number;
    systemMessageId?: number; // Linked system message ID for deletion
}

// --- DOLLHOUSE / ROOM DECORATION TYPES ---
export interface DollhouseSticker {
    id: string;
    url: string;       // image URL or emoji
    x: number;         // % position within the surface
    y: number;
    scale: number;
    rotation: number;
    zIndex: number;
    surface: 'floor' | 'leftWall' | 'rightWall';
}

export interface DollhouseRoom {
    id: string;
    name: string;
    floor: number;         // 0 = ground floor, 1 = second floor
    position: 'left' | 'right';
    isUnlocked: boolean;
    layoutId: string;      // references a RoomLayout template
    wallpaperLeft?: string;  // CSS gradient or image URL
    wallpaperRight?: string;
    floorStyle?: string;     // CSS gradient or image URL
    roomTextureUrl?: string; // optional full-room overlay image
    roomTextureScale?: number;
    stickers: DollhouseSticker[];
    staffIds: string[];      // staff assigned to this room
}

export interface RoomLayout {
    id: string;
    name: string;
    icon: string;
    description: string;
    apCost: number;
    floorWidthRatio: number;   // relative width (0-1)
    floorDepthRatio: number;   // relative depth (0-1)
    hasCounter: boolean;
    hasWindow: boolean;
}

export interface DollhouseState {
    rooms: DollhouseRoom[];
    activeRoomId: string | null;   // currently zoomed-in room
    selectedLayoutId?: string;
}

export interface BankMochiPetConfig {
    bodyColor: string;
    pattern: 'solid' | 'calico' | 'shiba' | 'penguin' | 'panda' | 'sheep_wool' | 'hedgehog_puff';
    ears: 'cat' | 'bunny' | 'bear' | 'sheep_horns' | 'chick_tuft' | 'unicorn_horn' | 'dragon_antlers' | 'lop_ears';
    face: 'bean' | 'whiskers' | 'beak' | 'panda_eyes' | 'pixel_shades' | 'violet_cat';
    fantasyBack: 'none' | 'shiba_tail' | 'angel_wings' | 'devil_wings' | 'star_wand_tail';
    staffProp: 'none' | 'chef_hat' | 'maid_headband' | 'bowtie' | 'halo' | 'head_berry';
}

export interface DrinkCraftConfig {
    palette?: {
        bottom: string;
        middle: string;
        top: string;
    };
    bottomRatio?: number;
    topRatio?: number;
    ice?: 'none' | 'less' | 'regular' | 'extra';
    fizz?: number;
    sweetness?: 'zero' | 'light' | 'regular' | 'extra';
    technique?: 'layered' | 'swirled' | 'shaken';
    strokes?: Array<[number, number, number, number]>;
    latteArt?: 'none' | 'heart' | 'cat' | 'swan' | 'mochi';
}

export interface BankPatisserieCreation {
    id: string;
    category: 'cake' | 'drink' | 'coffee';
    name: string;
    layers: Record<string, string | null>;
    cakeColors?: Partial<Record<string, string>>; // Part IDs for new recipes, channel names for older ones.
    drinkCraft?: DrinkCraftConfig;
    stirred?: boolean;
    stirAmount?: number;
    price: number;
    createdAt: number;
}

export interface BankPatisserieOrder {
    id: string;
    seatLabel: string;
    guestName: string;
    isCharacter?: boolean;
    category: 'cake' | 'drink' | 'coffee';
    hintLabel: string;
    requestLine: string;
    rewardAp: number;
    fulfilled: boolean;
    servedName?: string;
    charId?: string;
    preference?: string;
    critic?: boolean;
    grade?: 'perfect' | 'good' | 'cozy';
    quote?: string;
}

export type BankPosterThemeId = 'felt' | 'craft' | 'cloud' | 'zakka' | 'band';

export interface CafeZine {
    id: string;
    dateStr: string;
    weather: string;
    headline: string;
    body: string;
    starred?: boolean;
    shift?: CafeShiftStory;
}

export interface CafeShiftChoice {
    label: string;
    body: string;
    outcomeTag: string;
    relationDelta?: number;
    actMove?: string;
    actEnd?: string;
    afterword?: string;
}

export interface CafeShiftStory {
    mood: 'quiet' | 'scrappy' | 'steady' | 'festive';
    genre?: string;
    title: string;
    prologue?: string;
    setup?: string;
    banter?: { speaker: string; line: string }[];
    choices?: CafeShiftChoice[];
    chosenIndex?: number;
    bonusClaimed?: boolean;
    actorIds?: string[];
    body: string;
    cast: { name: string; ownerCharId?: string }[];
    deliveredCharIds?: string[];
    closing: { income: number; expense: number; balance: number; recorded: boolean; reference: number; surplus: number };
}

export interface BankPatisserieStudioState {
    posterTheme?: BankPosterThemeId;
    unlockedThemes?: BankPosterThemeId[];
    unlockedPartPacks?: string[];
    discoveredStamps?: string[];
    serviceCount?: number;
    menuCount?: number;
    orderDate?: string;
    openingDate?: string;
    openingBudget?: number;
    rewardDate?: string;
    recruitment?: { date: string; candidateId: string; signed: boolean };
    receiptCount?: number;
    dutyStaffId?: string;
    companionStaffId?: string;
    staffSlots?: number;
    legacyOrders?: BankPatisserieOrder[];
    charFavorites?: Record<string, { count: number; lastDishName: string; lastQuote: string; updatedAt: number; chefSpecial?: string }>;
    petRelations?: Record<string, number>;
    dailyZines?: CafeZine[];
    completedGoalBadges?: Array<{ goalId: string; name: string; targetAmount: number; completedAt: number }>;
    layoutMode?: 'editorial' | 'collage';
    companionPet?: BankMochiPetConfig;
    companionName?: string;
    savedCreations: BankPatisserieCreation[];
    orders?: BankPatisserieOrder[];
}

export interface BankShopState {
    actionPoints: number;
    shopName: string;
    shopLevel: number;
    appeal: number; // Total Appeal
    background: string; // Custom BG
    staff: ShopStaff[];
    unlockedRecipes: string[]; // IDs
    activeVisitor?: {
        charId: string;
        message: string;
        timestamp: number;
        giftAp?: number; // Optional gift from visitor
        roomId?: string;
        x?: number;
        y?: number;
        scale?: number;
    };
    guestbook?: BankGuestbookItem[];
    dollhouse?: DollhouseState;
    patisserieStudio?: BankPatisserieStudioState;
}

export interface BankFullState {
    config: BankConfig;
    shop: BankShopState;
    goals: SavingsGoal[];
    firedStaff?: ShopStaff[]; // Fired staff pool: can rehire or permanently delete
    todaySpent: number;
    lastLoginDate: string;
    dataVersion?: number; // Migration version tracker (undefined = v0/v1 legacy)
}
// ---------------------------------

// --- CHAR MUSIC PROFILE (网易云风格 · 角色的音乐人格) ---

/** 角色本地歌单里的轻量歌曲快照 — 字段与 MusicContext 的 Song 对齐（无运行时 url） */
export interface CharPlaylistSong {
    id: number;
    name: string;
    artists: string;
    album: string;
    albumPic: string;
    duration: number;
    fee: number;
    /**
     * 'user' = 这首是从 user 那里"抄"过来的（user 在听 → char 加进自己歌单）。
     * 'discovered' = char 自己探索 / 初始化时找到的。
     * 不写默认按 'discovered' 处理（向后兼容已有数据）。
     * 用途：当 char 后续"在听"这首时，prompt 会告诉 LLM "这是从 user 那儿收来的"，
     * 让记忆/对话能自然带上这层关系，而不是当成一首中立的歌。
     */
    source?: 'user' | 'discovered';
    /** 加入歌单时间，用来排序 / 显示"最近收藏" */
    addedAt?: number;
}

export interface CharPlaylist {
    id: string;                 // 本地 id (不与网易云 playlistId 冲突)
    title: string;
    description: string;        // 角色自己写的歌单简介
    coverStyle: string;         // 渐变色标识 or 第一首歌封面
    songs: CharPlaylistSong[];
    mood?: SongMood;
    createdAt: number;
    updatedAt: number;
}

export interface CharPlayRecord {
    song: CharPlaylistSong;
    at: number;                 // 播放时间戳（真实时间）
    context?: string;           // 该时刻的心境备注，如 "失眠的时候"
}

export interface CharMusicReview {
    id: string;
    targetType: 'song' | 'user_playlist' | 'user_record';
    targetId: string;           // songId or playlistId as string
    targetTitle: string;        // 歌名 / 歌单名
    content: string;            // 评论正文
    createdAt: number;
}

/** 运行时"此刻在听" — 根据 Schedule 决定，不必持久化（可以随时 recompute） */
export interface CharCurrentListening {
    songId: number;
    songName: string;
    artists: string;
    albumPic: string;
    /** 心境 / 选曲理由（来自 slot.innerThought 或 description） */
    vibe?: string;
    startedAt: number;
}

export interface CharMusicProfile {
    /** 音乐品味简介（LLM 初始化生成） */
    bio: string;
    /** 曲风标签（可随听歌演化） */
    genreTags: string[];
    /** 偏爱的艺人 */
    signatureArtists: { name: string; artistId?: number }[];
    /** 本地歌单列表 */
    playlists: CharPlaylist[];
    /** 仿 likelist */
    likedSongIds: number[];
    /** 最近在听（仿 user/record） */
    recentPlays: CharPlayRecord[];
    /** 私人 FM 关键词种子（留给未来做 char FM） */
    fmSeed?: string;
    /** 角色对歌/user 歌单的点评 */
    reviews?: CharMusicReview[];
    /** 此刻在听（Schedule 运行时填充，UI 展示用） */
    currentListening?: CharCurrentListening;
    /** 是否允许 char 读取 user 的网易云数据（默认 true） */
    canReadUserMusic?: boolean;
    /** 初始化时间 */
    initializedAt?: number;
    updatedAt: number;
}

export type CompanionTouchZone = 'head' | 'face' | 'hand' | 'body' | 'other';
export type CompanionTouchPart = import('./utils/avatarTouchParts').AvatarTouchPart;

/** Portable Cubism motion3 timeline owned by a custom action in this model's configuration. */
export type AuthoredLive2DMotion = {
  Version: 3;
  Meta: {
    Duration: number;
    Fps: number;
    Loop: boolean;
    AreBeziersRestricted: boolean;
    FadeInTime: number;
    FadeOutTime: number;
    CurveCount: number;
    TotalSegmentCount: number;
    TotalPointCount: number;
    UserDataCount: number;
    TotalUserDataSize: number;
  };
  Curves: Array<{ Target: 'Parameter'; Id: string; Segments: number[] }>;
};

/** 当前模型公开的可命中元素。id 由种类与 Cubism 原始 ID 组成。 */
export interface Live2DTouchElement {
  id: string;
  kind: 'drawable' | 'part' | 'hitArea';
  name: string;
  parentName?: string;
}

export interface Live2DTouchBinding {
  elementId: string;
  zone: CompanionTouchZone;
  part?: CompanionTouchPart;
  /** 已有未标来源的记录按手工绑定处理。 */
  source?: 'ai' | 'manual';
}

/** 当前模型的一组真实元素。尚未指定触摸部位的分组也会保存。 */
export interface Live2DTouchGroup {
  label: string;
  elementIds: string[];
  part?: CompanionTouchPart;
}

export interface AvatarTouchRegion {
  id: string;
  zone: CompanionTouchZone;
  part?: CompanionTouchPart;
  /** Regions are normalized against this Live2D model's rendered bounds, not the screen. */
  shape: 'ellipse';
  /** Ellipse center and size, all in model-local 0..1 coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CompanionPerformancePrecision {
  /** Temporarily suspend ambient turns/glances and keep the authored pose authoritative. */
  lockAutonomy?: boolean;
  /** Keep head targets absolute after gesture/emotion overlays. */
  lockHead?: boolean;
  /** Normalized pose targets (-1..1). */
  headX?: number;
  headY?: number;
  headZ?: number;
  eyeX?: number;
  eyeY?: number;
  bodyX?: number;
  bodyY?: number;
  bodyZ?: number;
  /** Small intentional pass beyond the pose before settling, 0..0.2. */
  overshoot?: number;
  /** Time used to enter, pass and settle into the pose. */
  settleMs?: number;
}

export interface CompanionTouchReaction {
  id: string;
  /** Displayed source line. Newly generated companion packs keep this in Simplified Chinese. */
  text: string;
  /** Spoken translation kept separate from the displayed source line. */
  translation?: string;
  /** Persisted local audio generated together with this reaction. */
  voiceAssetId?: string;
  voiceMimeType?: string;
  voiceText?: string;
  voiceLanguage?: string;
  performance: {
    emotion: 'neutral' | 'happy' | 'sad' | 'angry' | 'fearful' | 'disgusted' | 'surprised' | 'calm' | 'relaxed';
    gesture: 'idle' | 'talk' | 'nod' | 'shake' | 'tilt' | 'explain' | 'wave' | 'shy' | 'lean-in' | 'lean-back';
    camera: 'close' | 'medium' | 'wide' | 'push-in' | 'pull-out';
    gaze: 'viewer' | 'left' | 'right' | 'down';
    intensity: number;
    faces?: Array<'wink' | 'grin' | 'pout' | 'blush' | 'eyes-closed' | 'smile-eyes' | 'brow-up' | 'brow-sad' | 'brow-angry'>;
    modelAction?: string;
    modelActions?: string[];
    precision?: CompanionPerformancePrecision;
  };
}

export interface CompanionStartupSettings {
  enabled: boolean;
  /** User-authored or character-generated line; never supplied by a desktop theme. */
  line: string;
  /** User-authored spoken translation. Empty means speak the source line. */
  translation?: string;
  /** Empty means the source/default language; otherwise a TTS language_boost code. */
  voiceLanguage?: string;
  performance: CompanionTouchReaction['performance'];
  /** Optional LLM-directed beats, scheduled against the actual saved voice duration. */
  performanceCues?: Array<{
    at: number;
    direction: CompanionTouchReaction['performance'];
    endDirection?: CompanionTouchReaction['performance'];
    holdMs?: number;
  }>;
  /** Source + spoken translation signature used to reject stale cue packs. */
  performanceCueText?: string;
  performanceGeneratedAt?: number;
  voiceAssetId?: string;
  voiceMimeType?: string;
  voiceText?: string;
  voiceGeneratedLanguage?: string;
  voiceGeneratedAt?: number;
  generatedAt?: number;
  updatedAt?: number;
}

export interface CompanionStartupPreset {
  id: string;
  name: string;
  startup: CompanionStartupSettings;
  createdAt: number;
  updatedAt: number;
}

export interface CompanionTouchPreset {
  id: string;
  name: string;
  enabledZones: CompanionTouchZone[];
  reactions: Partial<Record<CompanionTouchZone, CompanionTouchReaction[]>>;
  voiceLanguage?: string;
  voiceEnabled?: boolean;
  voiceGeneratedCount?: number;
  generatedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface CompanionTouchSettings {
  enabledZones: CompanionTouchZone[];
  reactions: Partial<Record<CompanionTouchZone, CompanionTouchReaction[]>>;
  /** Language used for touch-reaction translations and their persisted voice pack. */
  voiceLanguage?: string;
  startup?: CompanionStartupSettings;
  /** When true, reactions with voiceAssetId play their local pre-generated audio. */
  voiceEnabled?: boolean;
  voiceGeneratedCount?: number;
  generatedAt?: number;
  /** 多套开机演出独立保存；startup 仍是当前实际启用的兼容字段。 */
  startupPresets?: CompanionStartupPreset[];
  activeStartupPresetId?: string;
  /** 多套触摸反馈独立保存；顶层 reactions 等字段仍是当前实际启用包。 */
  touchPresets?: CompanionTouchPreset[];
  activeTouchPresetId?: string;
}

export type MemoryPalaceWaterlinePreset = 'online' | 'balanced' | 'offline' | 'custom';

export interface MemoryPalaceWaterlineConfig {
  preset: MemoryPalaceWaterlinePreset;
  /** 自定义模式保留在热区内的消息数量。 */
  hotZoneSize?: number;
  /** 自定义模式触发下一轮整理前允许积累的缓冲消息数量。 */
  bufferThreshold?: number;
}

export interface CharacterProfile {
  /** Include sent stickers in private dialogue as pictures or vision descriptions. */
  stickerVision?: boolean;
  userPersona?: import('./utils/userPersona').CharacterUserPersona;
  /** Local default for this character's dialogue; absent means follow Settings. Never shared in cards. */
  dialogueApi?: DialogueApiConfig;
  /** 应用内锁：允许这个角色上锁 / 允许主动上锁（docs/app-lock.md）。分享角色时不带。 */
  appLockEnabled?: boolean;
  appLockProactive?: boolean;
  id: string;
  name: string;
  avatar: string;
  /**
   * 视频通话使用的本地 VRM / Live2D 形象。模型二进制包保存在 IndexedDB
   * blob_assets，角色资料只保存轻量索引，避免把数 MB 的模型塞进
   * localStorage / React state。
   */
  videoAvatar?: {
      version: 1;
      format: 'vrm';
      assetId: string;
      fileName: string;
      byteLength: number;
      importedAt: number;
      /** 用户在舞台上拖拽/捏合校准的构图；偏移量是相对画布宽高的比例。 */
      framing?: {
          scale: number;
          offsetX: number;
          offsetY: number;
      };
      /** 用户手动锚定的脸部特写构图；close/push-in 镜头直接落到这里，不再按身高比例猜脸的位置。 */
      faceFraming?: {
          scale: number;
          offsetX: number;
          offsetY: number;
      };
      /** 触感陪伴桌面（companion 皮肤）的全屏构图；与通话窗口的 framing 独立保存。 */
      companionFraming?: {
          scale: number;
          offsetX: number;
          offsetY: number;
      };
      /** 陪伴桌面角色可视窗口裁剪；数值为相对舞台宽高的内缩比例。 */
      companionCrop?: {
          top: number;
          right: number;
          bottom: number;
          left: number;
      };
  } | {
      version: 1;
      format: 'live2d';
      assetId: string;
      fileName: string;
      /** 随 SullyOS 发布的静态模型；不依赖 IndexedDB，也不需要进入模型备份。 */
      builtIn?: true;
      /** 相对当前应用根目录的 model3.json；仅 builtIn 模型使用。 */
      builtinModelUrl?: string;
      /** balanced = 2K 默认纹理，hd = 4K 可选纹理。 */
      builtinQuality?: 'balanced' | 'hd';
      /** 导入模型的运行纹理档位；默认 balanced(2K)，源模型最多保留到 4K 以便切换。 */
      textureQuality?: 'balanced' | 'hd';
      /** 内置 Sully 的一次性默认构图迁移版本。 */
      builtinFramingVersion?: 1 | 2;
      /** ZIP 包内 model3.json 的完整相对路径。 */
      modelPath: string;
      byteLength: number;
      fileCount: number;
      importedAt: number;
      /** 源包格式：旧模型使用 STORE，新导入 ZIP 保留原包并按文件流式读取。 */
      runtimePackageEncoding?: 'store-v1' | 'zip-v1';
      /** 自动动作权限策略版本；2 = 安全动作默认加入 AI 动作库。 */
      actionPolicyVersion?: 2;
      /** 用户校准后的 Live2D 舞台构图；偏移量是相对画布宽高的比例。 */
      framing?: {
          scale: number;
          offsetX: number;
          offsetY: number;
      };
      /** 用户手动锚定的脸部特写构图；close/push-in 镜头直接落到这里，不再按启发式猜脸的位置。 */
      faceFraming?: {
          scale: number;
          offsetX: number;
          offsetY: number;
      };
      /** 触感陪伴桌面（companion 皮肤）的全屏构图；与通话窗口的 framing 独立保存。 */
      companionFraming?: {
          scale: number;
          offsetX: number;
          offsetY: number;
      };
      /** 陪伴桌面角色可视窗口裁剪；数值为相对舞台宽高的内缩比例。 */
      companionCrop?: {
          top: number;
          right: number;
          bottom: number;
          left: number;
      };
      /** 用户为这个 Live2D 模型单独圈选的触摸区域；未命中时仍回退模型自己的 HitArea。 */
      touchRegions?: AvatarTouchRegion[];
      /** 当前模型的真实元素与触摸部位的对应关系。旧模型可以只保留圈选区域。 */
      touchBindings?: Live2DTouchBinding[];
      /** 随当前模型校准保存的部件分组。 */
      touchGroups?: Live2DTouchGroup[];
      /** model3.json Groups 中声明的口型参数；没有声明时使用标准参数。 */
      lipSyncParameterIds: string[];
      /** 每个模型自己的动作/表情权限。AI 只能调用 permission=ai 的项目。 */
      actions: Array<{
          id: string;
          /** params = 用户自建的参数组合动作（VTube Studio 风格），不依赖模型文件。 */
          kind: 'motion' | 'expression' | 'params';
          name: string;
          file: string;
          group?: string;
          index?: number;
          authoredMotion?: AuthoredLive2DMotion;
          expressionId?: string;
          /** kind=params 时要推到的参数目标值列表。 */
          params?: Array<{ id: string; value: number }>;
          /** motion3/exp3 文件实际写入的参数；用于高质量模式判断能否安全并行动作。 */
          parameterIds?: string[];
          /** exp3 参数目标；衣橱会把这些值作为持久底层，避免表情重置顺带清掉服装。 */
          parameterValues?: Array<{
              id: string;
              value: number;
              blend?: 'Add' | 'Multiply' | 'Overwrite';
          }>;
          /** VTube Studio 中绑定的原始组合键，例如 F1 / Alt+Q。 */
          hotkey?: string;
          source?: 'model3' | 'vtube' | 'discovered' | 'custom';
          /** VTube Studio 的“清除全部表情”热键。 */
          resetExpression?: boolean;
          tags: string[];
          /** 真·衣橱动作：只允许用户手动触发，永远不会进入 LLM 动作白名单。 */
          wardrobe?: boolean;
          permission: 'ai' | 'manual' | 'blocked';
      }>;
      /** 衣橱中最后一次由用户手动选择的服装动作。 */
      activeWardrobeActionId?: string;
  };
  /** Inactive whole-model outfits. Switching swaps one entry with videoAvatar; only matching formats are shown. */
  videoAvatarWardrobe?: Array<NonNullable<CharacterProfile['videoAvatar']>>;
  /** Which character visual the tactile companion desktop should render. */
  companionAvatar?: CompanionAvatarConfig;
  /**
   * 视频通话舞台的自定义背景：`blobref:<id>` 令牌（本地图片，存 IndexedDB
   * blob_assets，备份令牌原样进包、二进制走 blobs/* 旁路）或 http(s) 图床直链。
   * 空 = 默认氛围渐变。
   */
  videoCallBackground?: string;
  /**
   * 触感陪伴桌面（companion 皮肤）的背景：`preset:<id>`（内置华丽渐变场景）、
   * `blobref:<id>` 令牌（本地图片，备份令牌原样进包、二进制走 blobs/* 旁路）
   * 或 http(s) 图床直链。空 = 默认时段天光。
   */
  companionBackground?: string;
  /** 陪伴桌面的手动主题色（#rrggbb）；留空时沿用自动取色。随角色备份。 */
  companionThemeColor?: string;
  /**
   * 触感陪伴桌面的本地反馈包。用户只在设置中主动生成一次；之后每次触碰
   * 都从这里轮播台词与演出，不再逐次请求主聊天 API。
   */
  companionTouchSettings?: CompanionTouchSettings;
  /**
   * 视频通话演出编排档位：
   * - basic / undefined：主回复模型顺手输出动作指令，不增加请求。
   * - high：情绪 Buff API 只读取角色性格与本轮定稿台词，独立排练动作。
   */
  videoCallPerformanceQuality?: 'basic' | 'high';
  /**
   * 高质量视频通话首次使用时，由副 API 从完整 ContextBuilder 上下文提炼的
   * 短表演人格。之后每轮导演只读取这份缓存（最多 200 字），不再重复携带整份人设。
   * 属本地运行派生数据；角色卡分享时剥离。
   */
  videoCallPerformancePersona?: string;
  videoCallPerformancePersonaGeneratedAt?: number;
  description: string;
  /** Only the chat title uses the remark; the canonical name stays unchanged. */
  chatShowRemark?: boolean;
  systemPrompt: string;
  worldview?: string;
  /** 角色分组：指向 CharacterGroup.id；空或指向已删分组 = 未分组。仅本地组织用，不随角色卡导出 */
  groupId?: string;
  memories: MemoryFragment[];
  refinedMemories?: Record<string, string>;
  activeMemoryMonths?: string[];
  /** 允许角色自主查阅指定月份的详细记忆，默认开启；关闭同时禁止提示与执行。 */
  monthlyRecallEnabled?: boolean;
  /** 默认隐藏 ChatApp 的按月 RECALL 指令提示；false 恢复提示，不禁用指令解析。 */
  hideMonthlyRecallPrompt?: boolean;
  
  writerPersona?: string;
  writerPersonaGeneratedAt?: number;

  mountedWorldbooks?: MountedWorldbook[];

  /** 角色对用户的私密印象；其中的性格、MBTI 和喜好属于用户，不是角色本人。 */
  impression?: UserImpression;

  bubbleStyle?: string;
  /** 聊天细节微调的角色级覆盖（聊天内「＋」→「聊天装扮」）。
   *  enabled=true 时已定义的字段逐个覆盖全局 OSTheme 同名设置，未定义的字段继续跟随全局；
   *  enabled 为 false/undefined 或整个字段缺省 = 完全跟随全局（现状零变化）。
   *  属美化类本地偏好：随完整备份走，但角色卡分享时剥离（见 utils/characterCard.ts）。 */
  chatFineTune?: ChatFineTuneOverride;
  /** ChatApp visual fields only; filtered through the decoration allowlist. */
  chatAppearance?: Partial<OSTheme>;
  chatDecorationCssIsolated?: boolean;
  /** Parts this character has selected independently of the global chat whitebox. */
  chatIndependentParts?: import('./utils/whiteboxParts').WhiteboxPart[];
  /** Explicitly followed components inside an otherwise isolated outfit. */
  chatFollowWhiteboxParts?: import('./utils/whiteboxParts').WhiteboxPart[];
  chatWhiteboxBackground?: OSTheme['chatWhiteboxBackground'];
  chatBackground?: string;
  contextLimit?: number;
  /**
   * AI 原文读取范围策略：
   * - adaptive：全自动记忆接管，最大范围从记忆宫殿水位线之后开始；
   * - manual：用户拉杆决定最多读取最近 contextLimit 条完整原文。
   */
  contextRangeMode?: 'adaptive' | 'manual';
  /**
   * 用户主动点「一键存入记忆宫殿」后，让原文范围继续跟随记忆水位线。
   * 与全自动归档开关独立；未使用该按钮的旧角色保持 undefined，不改变既有行为。
   */
  contextFollowsMemoryPalaceHwm?: boolean;
  /** 上下文范围结构版本；用于把旧版「5000 条 + 自动水位隐藏」一次性迁移到自适应模式。 */
  contextRangePolicyVersion?: number;
  /**
   * 用户额外设置的 AI 原文断点。它只能在拉杆/自适应最大范围内进一步缩小，
   * 不能突破最大范围向更早读取；一旦被移动中的最大范围越过便自动失效。
   */
  contextUserStartMessageId?: number;
  hideSystemLogs?: boolean; 
  /** 旧版归档内部隐藏线；新版 AI 原文范围不再拿它当用户断点。 */
  hideBeforeMessageId?: number; 
  
  dateBackground?: string;
  dateEntryBackground?: string;
  sprites?: Record<string, string>;
  spriteConfig?: SpriteConfig;
  customDateSprites?: string[]; // User-added custom emotion names for date mode (per-character)
  dateLightReading?: boolean;   // Light reading mode for novel/text view in date
  chatProfileAppearance?: import('./utils/chatProfileAppearance').ChatProfileAppearance;
  dateAppearance?: import('./utils/meetingAppearance').MeetingAppearance;
  dateAvatarOnly?: boolean; // Show the character avatar in the visual date scene, even over a background
  dateReadingShowAvatars?: boolean; // Show both participants' avatars beside messages in date reading mode
  dateSkinSets?: SkinSet[];     // Multiple skin sets for portrait mode
  activeSkinSetId?: string;     // Currently active skin set ID
  dateStyleConfig?: DateStyleConfig; // 见面模式文风（写作风格 / 叙事人称 / 自定义补充）
  dateExtraPresets?: DateExperiencePreset[]; // 私有体验预设；兼容旧的纯补充文本
  /** 观测协议 OBSERVE：开启后每条回复注入「时间/地点/状态/细节」结构化观测，渲染成全息 HUD（样式/字段可自定义） */
  dateObserve?: DateObserveConfig;
  /** 陪伴回复附带可编辑行动建议；默认关闭，不随文风预设切换。 */
  dateActionChoicesEnabled?: boolean;

  savedDateState?: DateState;
  specialMomentRecords?: Record<string, SpecialMomentRecord>;

  /** QQ捏人工坊（神经链接）：三处 Q 版形象的捏人器 state 与 520 兜底图，见 ChibiStudioData */
  chibiStudio?: ChibiStudioData;

  // 小红书 per-character toggle
  xhsEnabled?: boolean;

  socialProfile?: {
      handle: string;
      bio?: string;
  };

  /** 模块化 3D 小屋，独立于原有 2D 房间；随完整备份保存。 */
  home3D?: import('./apps/room3d/types').Home3DState;
  /** Local journal → shared message history migration marker. */
  homeContextBridgeVersion?: 1 | 2 | 3;
  homeDefinition?: import('./apps/room3d/homeDefinition').HomeDefinition;
  roomConfig?: {
      bgImage?: string;
      wallImage?: string;
      floorImage?: string;
      items: RoomItem[];
      wallScale?: number; 
      wallRepeat?: boolean; 
      floorScale?: number;
      floorRepeat?: boolean;
  };
  
  // deprecated: per-character assets migrated to global room_custom_assets_list with assignedCharIds

  lastRoomDate?: string;
  savedRoomState?: RoomGeneratedState;

  phoneState?: {
      records: PhoneEvidence[];
      customApps?: PhoneCustomApp[];
      simLogs?: PhoneSimLog[]; // 「生活记录」：人格模拟演出留存
      chatReadAt?: number;     // 上次打开 Messages 的时间戳，用于计算未读
      sendToChat?: boolean;    // 查手机生成的内容是否同步到私聊（默认 true）
      contacts?: PhoneContact[]; // 人际关系系统：机主的通讯录
      allowFictionalContacts?: boolean; // 是否允许生成虚构 NPC 联系人；false=只与神经链接里的真实角色来往（默认 true）
      aiAgent?: {                 // 智能体 App：偷看到的「AI 也在玩 AI」记录
          sessions: AiSession[];
          cards?: TavernCard[];  // 酒馆里建的角色卡
      };
  };

  // 「梦的残页」：在小屋里偷看到的梦境演出留存（角色不记得，仅供用户回看）
  dreamLogs?: DreamLog[];

  voiceProfile?: {
      provider?: 'minimax' | 'custom';
      voiceId?: string;
      // MiniMax 合成参数版本。缺省/legacy 保持历史效果；natural-v2 需由用户主动开启。
      minimaxParamVersion?: 'legacy' | 'natural-v2';
      // 鱼声 Fish Audio 音色：从 fish.audio 语音库复制的 reference_id。
      // 与 MiniMax 的 voiceId 不通用，单独保存，切换 provider 时各取各的。
      fishReferenceId?: string;
      // 该角色单独指定的鱼声模型（覆盖全局 fishAudioModel）。
      fishModel?: string;
      // ElevenLabs 角色音色 ID。与 MiniMax voiceId / Fish reference_id 各存各的。
      elevenLabsVoiceId?: string;
      voiceName?: string;
      source?: 'system' | 'voice_cloning' | 'voice_generation' | 'custom';
      model?: string;
      notes?: string;
      timberWeights?: { voice_id: string; weight: number }[];
      voiceModify?: { pitch?: number; intensity?: number; timbre?: number; sound_effects?: string };
      emotion?: string;
      speed?: number;
      vol?: number;
      pitch?: number;
  };

  // 聊天时间感知：默认开启，注入当前真实时间、历史消息时间戳与互动间隔。
  // 关闭后不再附加这些现实时间信息；消息存档与界面收发时间不变。
  timeAwarenessEnabled?: boolean;

  // 自定义时区（异国恋 / 角色身处异国等场景）。与「时间感知强化」完全独立、可任意组合：
  // 开启后，注入给该角色的「当前时间 / 消息时间戳 / 夜间判断」都按 customTimezone 折算，
  // 让 ta 活在自己的本地时间里，并知道与用户之间存在时差。
  customTimezoneEnabled?: boolean;
  customTimezone?: string; // IANA 时区 id，如 'Asia/Tokyo'

  // 线下时间感知（约会 / 见面 App）：默认开启，独立控制见面的当前真实时间、
  // 历史消息时间戳与互动间隔。关闭后按剧情时间衔接，不按现实间隔跳时。
  dateTimeAwarenessEnabled?: boolean;

  // ─── 生活记录注入（档案 App「生活记录」→ 聊天提示词，per-character）───
  // 总开关：默认关（opt-in）。开启后才注入「用户生活记录」section（潜意识背景约束 +
  // 各模块今日摘要 + [[LIFE:...]] 代记指令说明）。关闭时连指令说明都不给角色看。
  lifeRecordEnabled?: boolean;
  // 小开关：默认开（!== false 即开），受总开关统辖；分别控制对应模块的数据摘要与代记指令。
  lifeRecordPeriodEnabled?: boolean;    // 生理期
  lifeRecordMedEnabled?: boolean;       // 药盒
  lifeRecordExpenseEnabled?: boolean;   // 记账（打通银行 bank_transactions）
  lifeRecordTodoEnabled?: boolean;
  lifeRecordExerciseEnabled?: boolean;  // 锻炼
  lifeRecordDietEnabled?: boolean;      // 饮食与关注营养指标
  lifeRecordWaterEnabled?: boolean;     // 饮水打卡
  lifeRecordSleepEnabled?: boolean;     // 睡眠与早睡打卡
  lifeRecordCustomEnabled?: boolean;    // 自定义每日打卡项

  // Chat & Date voice TTS settings
  chatVoiceEnabled?: boolean;
  // 收到语音是否自动播放。默认关（不填 = 不自动播）：语音条照常出现，点一下才响。
  // 只管 AI 自动发来的语音；用户主动点「转换语音」/ 点空语音条生成的，仍然生成完就播。
  chatVoiceAutoPlay?: boolean;
  chatVoiceLang?: string;
  dateVoiceEnabled?: boolean;
  dateVoiceLang?: string;
  // Call (voice phone) — remembered translation language for this character
  callVoiceLang?: string;

  // Cross-session guidebook insights: what char has discovered about user across games
  guidebookInsights?: string[];

  // 情绪Buff系统
  activeMsg2Config?: ActiveMsg2CharacterConfig;
  /**
   * 离开后消息：对方多久没说话，角色就来找对方（见 docs/away-message.md）。
   * 开着主动消息 2.0 的角色走云端推送，其余在下次打开页面时本地补上。
   */
  awayMessage?: { enabled: boolean; delayMinutes?: number; /** 勿扰时段（用户时区一天中的分钟），见 awayMessageCore.AwayQuietHours */ quietHours?: { start: number; end: number; zone?: 'char' } };
  /** 见面离开提醒：见面对话中走开多久，角色在私聊里找对方（见 docs/date-leave-reminder.md）。 */
  dateLeaveReminder?: { enabled: boolean; delayMinutes?: number };
  activeBuffs?: CharacterBuff[];
  buffInjection?: string;   // 注入到systemPrompt的叙事型情绪底色描述
  emotionConfig?: {
    enabled: boolean;
    /** 旧版按角色存的情绪 API，不再读写；情绪 API 只认全局 apiConfig.emotionApi。
     *  仅供启动时的一次性迁移和导入旧备份前的提醒识别。 */
    api?: {
      baseUrl: string;
      apiKey: string;
      model: string;
    };
  };

  // 记忆宫殿 (Memory Palace)
  memoryPalaceEnabled?: boolean;
  /**
   * 是否启用"palace 提取后自动同步归档"：开启后每次 buffer 处理成功都会把新记忆按日期
   * 合成 YAML MemoryFragment 追加到 char.memories，并推 hideBeforeMessageId 自动隐藏
   * 已处理的聊天。默认 false（opt-in）——首次启用建议让用户做一次 force 历史消息同步。
   */
  autoArchiveEnabled?: boolean;
  /**
   * 角色独立的记忆水位节奏。整个角色消息时间线共用这一份配置，不区分私聊、
   * 见面、通话或剧情来源。缺省代表 online，即保持历史行为 200/100。
   * 作为 CharacterProfile 一部分随 IndexedDB 与完整备份持久化。
   */
  memoryPalaceWaterline?: MemoryPalaceWaterlineConfig;
  embeddingConfig?: {
    baseUrl: string;
    apiKey: string;
    model: string;        // 默认 text-embedding-3-small
    dimensions: number;   // 默认 1024
  };
  personalityStyle?: 'emotional' | 'narrative' | 'imagery' | 'analytical';
  ruminationTendency?: number;  // 反刍倾向 0-1，默认 0.3
  /** ChatApp 专属的语言趋同强度；不影响其他 App 的写作人格。 */
  interactionAccommodation?: CharacterAccommodationPolicy;
  memoryPalaceInjection?: string;  // 记忆宫殿检索结果，注入到 System Prompt（运行时填充，不持久化）
  roomPlatesInjection?: string;    // 房间门牌（常驻语义层），注入到 System Prompt（运行时填充，来源 room_plates 表）

  // 自我领悟词条【已冻结，只读遗留】：旧版消化把 self_room 领悟追加到这里，
  // 只进不出、无上限、无合并。新领悟的归宿已改为 self_room 门牌（room_plates），
  // 此字段不再增长；存量仍照常注入 contextBuilder，避免老角色突然"失忆"。
  selfInsights?: string[];

  // 音乐人格 — 角色自己的网易云式歌单 / 品味 / 正在听
  // 在音乐 App 里以"拜访"形式访问
  musicProfile?: CharMusicProfile;

  /**
   * 日程风格：
   * - 'lifestyle'（生活系，默认）：虚构角色，拥有日常物理生活（晨跑、做饭、逛街……）
   * - 'mindful'（意识系）：角色诚实面对自身存在，内心活动基于真实能力（回忆对话、整理想法、等待用户……），不虚构物理行为
   */
  scheduleStyle?: 'lifestyle' | 'mindful';

  /**
   * 日程 / 情绪 Buff 总开关。
   * - true：启用日程生成、意识流、情绪 buff 评估与注入（消耗副 API）。
   * - false：完全关闭，不调副 API，不注入情绪，不生成日程。
   * - undefined：向后兼容——若 scheduleStyle 已设（老用户已隐式选风格）视为开启；否则默认关闭。
   */
  scheduleFeatureEnabled?: boolean;

  /**
   * 今日日程由谁发起生成，没有这个字段按自动。
   * - 'auto'：进聊天时当天还没有日程就生成；用户当天停止过一次的，当天不再自动生成。
   * - 'manual'：只有用户点生成才生成。
   */
  scheduleGenerationMode?: 'auto' | 'manual';

  /**
   * HTML 模块模式（per-character）。
   * - htmlModeEnabled：开启后，给 LLM 注入"用 [html]...[/html] 包裹的富 HTML 卡片"提示词，
   *   AI 输出里的 [html] 块会被解析成单独的 html_card 消息（沙盒 iframe 渲染）。
   * - htmlModeCustomPrompt：用户自定义内容，**追加**在内置提示词之后（不会覆盖内置内容）。
   * - 上下文 / 归档 总结读到的 html_card 消息内容是已剥离 HTML 的纯文字摘要，避免 token 浪费。
   */
  htmlModeEnabled?: boolean;
  htmlModeCustomPrompt?: string;
  /** 可选：在日常 ChatApp 注入任务优先的协同工作规则。提示词较长，默认关闭。 */
  chatCollaborationEnabled?: boolean;
  /** 该角色专属的聊天「白框」自定义 CSS（叠加在全局 osTheme.chatChromeCustomCss 之上）。 */
  chromeCustomCss?: string;
  /** 白框「提示音」：仅当 ta 新发的消息成为会话最后一条时播放一次。src 可为内置音效 key / 音频直链 / 上传后内联的 data:audio。
   *  存储位置取决于 chatSoundBound：解绑（默认）时独立存于此字段、可单独分享；绑定时写进 chromeCustomCss 的
   *  `/* @sully-sound … *​/` 指令注释、跟白框一起分享。播放时两处择一（指令优先）。 */
  chatSound?: { src: string; volume?: number };
  /** 提示音是否「绑定」到白框：true=提示音随白框 CSS 一起分享（写进指令注释）；false/undefined=独立存于 chatSound、白框分享码保持轻量。 */
  chatSoundBound?: boolean;

  /**
   * 思考过程展示（per-character / 会话级）。
   * - true：把 LLM 返回的 reasoning_content 与 <think>...</think> 抽出来，
   *   作为 metadata.thinkingChain 落库到 assistant 消息上，
   *   MessageItem 在气泡顶部渲染可折叠"💭 思考过程"区块。
   * - false / undefined：依然按旧逻辑剥离，不展示。
   * - 仅影响开关切到 true 之后产生的新消息；旧消息没有 thinkingChain，
   *   UI 自然不会显示，符合"打开后才看"的预期。
   */
  showThinkingChain?: boolean;
  /**
   * 思考链卡片视觉风格（per-character）。
   * - 'echo' (default)：暗紫底 + 暖金描边「回响」二次元卡牌
   * - 'whisper'：米色羊皮纸「心声」轻盈版
   * - 'minimal'：无装饰单色简洁版
   * - 'ink'：宣纸底墨色 + 朱印「墨迹」水墨卷轴
   * - 'neon'：深蓝紫底 + 青光扫描线「脑域」赛博终端
   * - 'terminal'：黑底绿字等宽「内核」日志
   * - 'stellar'：深空蓝缀星「星语」夜航
   * - 'tama'：粉壳液晶点阵「心宠」拓麻歌子
   * - 'pixel'：JRPG 白粗框硬影「任务」像素对话框
   * - 'muji'：暖灰米白「独白」性冷淡留白
   * - 'ins'：白卡软影「碎碎念」feed 风
   * - 'custom'：使用 thinkingChainCustomColors 给的配色
   */
  thinkingChainStyle?: 'echo' | 'whisper' | 'minimal' | 'ink' | 'neon' | 'terminal' | 'stellar' | 'tama' | 'pixel' | 'muji' | 'ins' | 'custom';
  /** 自定义风格用的配色组（仅 thinkingChainStyle === 'custom' 生效） */
  thinkingChainCustomColors?: {
    bg?: string;       // 卡片背景
    accent?: string;   // 边框/标题点缀
    text?: string;     // 正文颜色
  };
  /** 角色自定义心象提示词。未设置模式的角色默认追加。 */
  thinkingChainCustomPrompt?: string;
  thinkingChainPromptMode?: 'append' | 'replace';
  thinkingChainPromptScope?: 'space' | 'character';
  /**
   * 心象卡片的自定义 CSS（叠加在任意风格之上，机制同气泡工坊 customCss）。
   * 选择器限定以 .sully-psyche 开头（子元素类：-card / -title / -preview / -body），
   * 由 Chat.tsx 原样 <style> 注入。
   */
  thinkingChainCustomCss?: string;

  /**
   * 虚拟世界「彼方」的个人状态：是否自主登入、登入间隔、各本小说的独立书签等。
   */
  vrState?: VRWorldCharState;
}

/**
 * 角色分组（神经链接里的"文件夹"）：纯组织用途，解决角色太多时选择列表过长的问题。
 * 注意与下面的 GroupProfile（群聊）无关——角色通过 CharacterProfile.groupId 指向分组，
 * 删除分组只会让组内角色回到「未分组」，不会删角色。
 */
export interface CharacterGroup {
    id: string;
    name: string;
    /** 排序权重（暂未在 UI 暴露，缺省按 createdAt 先后） */
    order?: number;
    createdAt?: number;
}

export interface GroupProfile {
    id: string;
    name: string;
    members: string[];
    avatar?: string;
    createdAt: number;
    /** 群聊公共话题盒：由热区以前的群消息总结而成，所有成员共享、可编辑/删除。 */
    topicBoxes?: GroupTopicBox[];
    /** 公共话题盒已覆盖到的最后一条群消息 ID；仅用于防止重复成盒，不与任何角色私聊水位混用。 */
    archivedThroughMessageId?: number;
    /** 公共话题盒整理模式：auto 满阈值自动成盒；manual 只累计，用户手动触发。默认 auto。 */
    topicArchiveMode?: 'auto' | 'manual';
    /**
     * 私聊里"近期群活动"上下文从这个群最多取最后多少条消息。
     * 不设默认 80。设大点能让活跃群更完整，设小点节省 token、避免某个活跃群把其他群挤掉。
     */
    privateContextCap?: number;
    /**
     * 群提示词里每个成员"私聊+群聊合并时间线"的条数上限（合并排序后取末 N 条）。
     * 不设默认 40。这条时间线是角色群聊表现与私聊感情衔接的关键上下文。
     */
    memberTimelineCap?: number;
    /**
     * 群回复生成模式：director = 一次调用生成整轮（默认，快、省 token）；
     * roundRobin = 每位成员单独调用一次 API，按成员顺序逐个发言（更真实、防串号，token ≈ 成员数倍）。
     */
    replyMode?: 'director' | 'roundRobin';
    /**
     * 成员独立气泡：true = 每位成员的气泡用其私聊 bubbleStyle 主题的 AI 侧；
     * false/undefined = 全员统一（现状白色）。
     */
    memberBubbleIndependent?: boolean;
    /** 用户在本群的气泡主题 id（预设或 customThemes，取 user 侧）；undefined = 现状紫色 */
    userBubbleThemeId?: string;
    /** 群聊白框自定义 CSS（.sully-chat-* 钩子），与私聊 char.chromeCustomCss 同机制 */
    chromeCustomCss?: string;
    /** 群提示音（未绑定白框时的独立存储）；绑定时以 chromeCustomCss 里的 @sully-sound 注释为准 */
    chatSound?: { src: string; volume?: number };
    /** 提示音是否绑定进白框 CSS（跟着白框分享码走） */
    chatSoundBound?: boolean;
    /** HTML 模块模式：开启后角色可输出 [html] 卡片 */
    htmlModeEnabled?: boolean;
    /** HTML 模式自定义提示词（追加在内置提示词之后） */
    htmlModeCustomPrompt?: string;
    /** 群聊心象：开启后，私聊里开着心象的成员在群里也生成心象。缺省 = 关。见 docs/group-chat.md「心象」。 */
    psycheEnabled?: boolean;
    /** 群聊译文：开启后，私聊里开着双语的成员在群里也双语输出（语种按成员自己的）。缺省 = 关。见 docs/group-chat.md「译文」。 */
    translationEnabled?: boolean;
    /** 群聊语音条：开启后，私聊里开着语音消息的成员在群里也可以发语音。缺省 = 关。见 docs/group-chat.md「语音条」。 */
    voiceEnabled?: boolean;
    /** 群友：只活在这个群里的氛围成员，不是角色。不进 members。见 docs/group-chat.md「群友 NPC」。 */
    npcs?: GroupNpc[];
}

/**
 * 群友。发言落库为 charId = id 的普通群消息。删除只打 removedAt，旧消息仍能认出名字。
 * id 形如 `npc_<随机>`，不嵌入任何角色 id（迁入为独立用户时会改写字符串里出现的角色 id）。
 */
export interface GroupNpc {
    id: string;
    name: string;
    persona: string;
    /** 头像：和群头像同一种存法（blobref 令牌，转不动时是 data URL）。没有时用首字头像。 */
    avatar?: string;
    createdAt: number;
    removedAt?: number;
}

export interface GroupTopicBox {
    id: string;
    groupId: string;
    title: string;
    summary: string;
    sourceStartMessageId: number;
    sourceEndMessageId: number;
    /** 原消息在归档设备上的日历日期（单日或起止范围）。 */
    sourceDateRange?: string;
    messageCount: number;
    participants: string[];
    /** 成盒当时收到私聊卡片的成员；成员之后退群，编辑/删除仍能同步其旧卡片。 */
    deliveredMemberIds?: string[];
    createdAt: number;
    updatedAt: number;
}

export interface CharacterExportData extends Omit<CharacterProfile, 'id' | 'memories' | 'refinedMemories' | 'activeMemoryMonths' | 'impression' | 'groupId'> {
    version: number;
    type: 'sully_character_card';
    embeddedTheme?: ChatTheme;
}

export interface UserProfile {
    /** 这个用户空间中，跟随共用设置的角色使用的心象提示词。 */
    thinkingChainPrompt?: { mode?: 'append' | 'replace'; customPrompt?: string };
    wardrobeOutfits?: import('./apps/room3d/chibi/outfitLibrary').SavedOutfit[];
    chibiStudio?: { home3D?: HomeFigureSlot; vectorPet?: VectorPetStudioSlot };
    name: string;
    avatar: string;
    bio: string;
    /** 分角色聊天头像（档案 App 设置）：charId → 头像（http(s) URL 或 data:image）。
     *  私聊里「你」的头像取 perCharAvatars[charId] || avatar（上面的整体头像作宏观默认）；
     *  群聊/其他场合仍用整体头像。删角色留下的孤儿键无害，读取端永远按当前 charId 取。 */
    perCharAvatars?: Record<string, string>;
    /**
     * 用户本人接入「彼方」的状态：捏的 chibi、此刻所在房间、在干嘛。可随时改。
     * enabled=false（登出）时，聊天里给角色的"用户在彼方"提示词随之消失。
     */
    vrState?: UserVRState;
}

export interface UserVRState {
    title?: string;
    titleRevision?: string;
    /** 是否接入彼方（登出后不再向角色注入"用户在彼方"提示） */
    enabled: boolean;
    /** 用户此刻把自己挂在哪个房间 */
    currentRoom?: VRRoomId;
    /** 用户自己写的"在彼方干嘛"，会注入聊天提示词 + 广播成行为卡片 */
    activity?: string;
    /** 最近一次更新时间 */
    updatedAt?: number;
    /** 默认关闭；开启后，在 SAR 中的角色才可以反向给用户装载模块。 */
    allowCharacterModules?: boolean;
    /** 角色装在用户身上的临时模块（5 次成功交互 + 3 次退场稳定）。 */
    sarModule?: SARModuleRuntimeState;
    /** 用户在彼方里的 chibi 形象（同角色 chibi 结构，来自 mode="user" 的捏人器） */
    chibi?: {
        img: string;
        state?: any;
        scale?: number;
        offsetY?: number;
        flip?: boolean;
    };
}

export interface Toast {
    id: string;
    message: string;
    type: 'success' | 'error' | 'info';
}

export interface XhsStockImage {
    id: string;
    url: string;           // 图床URL (must be public https)
    tags: string[];        // 标签 e.g. ['美食','咖啡','下午茶']
    addedAt: number;       // timestamp
    usedCount: number;     // 被使用次数
    lastUsedAt?: number;   // 上次使用时间
}

export interface GalleryImage {
    id: string;
    charId: string;
    url: string;
    timestamp: number;
    /** 原图来自聊天时指向消息主键；相册与收藏只关联，不再复制第三份图片。 */
    sourceMessageId?: number;
    review?: string;
    reviewTimestamp?: number;
    savedDate?: string; // YYYY-MM-DD format
    chatContext?: string[]; // Recent chat messages at time of save
}

export interface StickerData {
    id: string;
    url: string;
    x: number;
    y: number;
    rotation: number;
    scale?: number; 
}

export interface DiaryPage {
    text: string;
    paperStyle: string;
    stickers: StickerData[];
}

export interface DiaryEntry {
    id: string;
    charId: string;
    date: string;
    userPage: DiaryPage;
    charPage?: DiaryPage;
    timestamp: number;
    isArchived: boolean;
    /** 角色回复了的日记自动发到聊天后, 记录那条 score_card 消息的 id, 用于后续 edit/delete 同步 */
    chatCardMessageId?: number;
    /** 标记这条日记是"自动同步聊天"时代产生的 (本次更新后新建的). 老日记 (字段未设)
     *  才会在列表里看到手动归档按钮. 防止用户对已经在自动同步上的新日记再点归档造成重复. */
    autoSync?: boolean;
}

// ─── HANDBOOK / 手账 (跨角色聚合·零负担留痕本) ───
//
// 设计哲学（user 共识）:
//   - 主体是 user 自己的一天,LLM 读今天跨角色聊天后用 user 的口吻替 ta 写一份草稿
//     (user 不必模仿,后续会二次编辑)
//   - 即便 user 一天没说话,生活系角色们也会"过自己的小生活",自动填一两页陪伴页
//     (绝不能写成 AI 捧场 / 等 user / 想 user)
//   - 反完美主义:留白即真实,不强制每天生成,不显示连续天数,不做 streak
//   - 一日一 entry,id 直接是 'YYYY-MM-DD'
//
// Section / tag 模型留位但暂不在 UI 实装(等 user 想清楚)。
export type HandbookPageType =
    | 'user_diary'       // LLM 代笔 user 第一人称当日日记
    | 'character_life'   // 生活系角色今日的生活流(陪伴页)
    | 'user_note'        // user 自己手写/补充的一页
    | 'free';            // 自由格式,未来扩展用

export interface HandbookPage {
    id: string;
    type: HandbookPageType;
    charId?: string;          // type=character_life 时绑定的角色
    title?: string;
    content: string;          // 主体文本(也是编辑/兜底渲染用)
    /**
     * 碎片化展示:LLM 生成时若返回 JSON 数组(社媒碎碎念体),解析出来存这里。
     * 前端有 fragments 走碎片卡片渲染,无则走 content 段落渲染。
     * user 编辑后会清空 fragments,回退到 content 段落形态。
     */
    fragments?: HandbookFragment[];
    paperStyle?: string;      // 'plain' | 'grid' | 'lined' | 'dot' | 'pink' | 'dark'
    tags?: string[];          // 预留:section/标签(生理期/饮食/项目…),v1 不渲染
    generatedBy?: 'llm' | 'user';
    generatedAt?: number;
    excluded?: boolean;       // user 把这页标记为不入册
    isPinned?: boolean;
}

export interface HandbookFragment {
    id: string;
    text: string;             // 30~80 字社媒碎碎念体
    time?: string;            // 可选时段标签,如 "上午 10 点" / "下午" / "10:23"
    // ─── v2 槽位元数据 (新版式才有) ─────────────────────
    /** 来自 LayoutTemplate 的槽 id */
    slotId?: string;
    /** 槽语义角色 — 渲染时按这个分发 */
    slotRole?: SlotRole;
    /** 谁写的 — 'user' 或某 charId */
    authorKind?: 'user' | 'char';
    /** 若是反应型槽 (sticky-reaction), 引用的目标 slotId */
    refersTo?: string;
    /** 结构化数据 (todo / gratitude / mood-card 等需要) */
    payload?: SlotPayload;
}

/**
 * 结构化 slot 数据。普通文本槽不用,
 * 仅 todo/gratitude/mood-card/timeline-plan 这种"列表/打分"才填。
 */
export type SlotPayload =
    | { kind: 'todo'; items: { text: string; done?: boolean }[] }
    | { kind: 'gratitude'; items: string[] }
    | { kind: 'timeline'; items: { time: string; text: string; emoji?: string }[] }
    | { kind: 'mood'; rating: number; tag?: string }       // rating 1~5
    | { kind: 'photo'; src?: string; caption: string };   // src 由 user 贴, 也可暂缺

// ─── 单页拼贴排版 ──────────────────────────────────────
//
// v2 设计 (2026-05): "版式优先"。先 roll 一份 layout template (pre-baked JSON),
// 它已包含每个槽的 {位置, 视觉角色, 字数预算, 可写者} —— LLM 只填空,不排版。
// 角色按顺序看到 "已填的槽 + 剩余槽 + 自己人格", 选一个槽写,或 pass。
//
// 旧的 'main'|'side'|'corner'|'margin' 仍然保留 (老数据回放兼容),
// 新版式用更语义化的 SlotRole, 渲染时按 role 分发到专门组件。
//
// 坐标都用百分比,固定比例的纸面 → 任意尺寸下都不破。

/** v1 旧角色 — 仅为兼容历史 entry 数据保留, 新版式不要再产出 */
export type LayoutRole =
    | 'main'        // 主区,大块,正放或微旋转
    | 'side'        // 侧栏,中等尺寸
    | 'corner'      // 角落,小卡片,大旋转
    | 'margin';     // 页边,极小尺寸,可以纵向

/**
 * v2 槽角色 —— 一个 role = 一种 "内容类型 + 视觉皮肤 + 写作约束"。
 * Renderer 按 role 分发, prompt 按 role 出 hint。
 *
 * - hero-diary       主日记本体, 当天主叙事 (80~180 字)
 * - timeline-plan    时间表 / 今日计划 (6~10 行)
 * - todo             待办清单 (3~6 项)
 * - gratitude        今日感恩 / 三件好事 (3 项)
 * - mood-card        心情卡 + 评分 (20~50 字 + 1~5 ★)
 * - photo-caption    照片 + 短描述 (8~25 字, 图由 user 贴)
 * - sticky-reaction  反应便签 (15~50 字, char-only, 必须引用已填槽)
 * - corner-note      边角独白小字 (6~20 字)
 */
export type SlotRole =
    | 'hero-diary'
    | 'timeline-plan'
    | 'todo'
    | 'gratitude'
    | 'mood-card'
    | 'photo-caption'
    | 'sticky-reaction'
    | 'corner-note';

/** 谁能填这个槽 */
export type SlotAuthorKind = 'user' | 'char';

/**
 * 槽定义 —— template 里的一个空位, 渲染时也是 placement 的扩展。
 * 比 v1 的 LayoutPlacement 多: charBudget / eligibleAuthors / slotRole / hint
 */
export interface SlotDef {
    /** 槽 id, 在一份 template 内唯一 */
    id: string;
    /** 视觉 + 内容类型 */
    slotRole: SlotRole;
    /** 字数预算 [min, max] —— 给 LLM, 也给渲染器估高度 */
    charBudget: [number, number];
    /** 谁能填: ['user'] / ['char'] / ['user', 'char'] */
    eligibleAuthors: SlotAuthorKind[];
    /** 给 LLM 的一句话目的 (作为 prompt hint) */
    hint: string;
    /** 位置 — 整页百分比 */
    xPct: number;
    yPct: number;
    widthPct: number;
    /** 高度上限 (% of page) — 渲染器超出截断, 估高用 */
    maxHeightPct: number;
    rotate?: number;             // 默认 0
    zIndex?: number;             // 默认 10
    /** 是否本页 hero — 每页 ≤ 1, 字号最大, 视觉权重最高 */
    isHero?: boolean;
    /** 视觉皮肤变体 (例: sticky-reaction 的便签底色) */
    skinVariant?: string;
}

/** 一份预置版式 = 一组 SlotDef + 一些视觉装饰 */
export interface LayoutTemplate {
    id: string;                  // 'plan-day' / 'reflective-day' / 'photo-day' / ...
    name: string;                // 中文显示名
    /** 每页 SlotDef 列表; index 0 = page 1, 1 = page 2 ... */
    pages: SlotDef[][];
    /** 推荐使用条件提示 (orchestrator 选模板用) */
    suitFor?: string;
    /** 默认纸张底纹: 'plain' | 'grid' | 'lined' | 'dot' */
    paperStyle?: string;
}

/** v2 placement —— LayoutPlacement 的扩展, 携带 slot 元数据。
 *  老数据没有 slotRole 时, 渲染器走 v1 的 JournalFragmentCard。 */
export interface LayoutPlacement {
    pageId: string;             // 对应 HandbookPage.id
    fragmentId?: string;        // 对应 HandbookFragment.id;手写整页留空
    xPct: number;               // 0~100,左上角 x
    yPct: number;               // 0~100,左上角 y
    widthPct: number;           // 10~95,卡片宽度占页面百分比
    rotate: number;             // -10 ~ 10,角落可到 ±15
    zIndex: number;             // 越大越压上面
    role: LayoutRole;           // v1 角色 (兼容)
    /** 该页 hero — 字号最大、视觉最显眼。每页最多 1 个。 */
    isHero?: boolean;
    // ─── v2 字段 (新版式才有, 老数据为 undefined) ───
    /** 来自 template 的槽 id */
    slotId?: string;
    /** v2 语义角色 (有则按 SlotRole 分发渲染) */
    slotRole?: SlotRole;
    /** 高度上限 % */
    maxHeightPct?: number;
    /** 视觉变体 (跟随 SlotDef.skinVariant) */
    skinVariant?: string;
}

export interface HandbookLayout {
    pageNumber: number;         // 一张纸,1-based;超量时可有 page 2
    placements: LayoutPlacement[];
    generatedAt: number;
    /** v2 版式来源 template id (用于重生成时复用相同 template) */
    templateId?: string;
}

// ─── HANDBOOK TRACKER（自定义健康/生活打卡引擎）───
//
// 设计:
// - Tracker = 用户自定义的"打卡项"(生理期 / 饮食 / 喝水 / 心情 / 体重 / 服药 / 自定义……)
// - 每个 Tracker 有 schema(字段定义),系统提供模板,user 可改可建
// - TrackerEntry = 某 tracker 在某天的一条打卡记录,values 按 schema 存
// - 跟 HandbookPage 解耦:tracker 是结构化数据,page 是自由文本/碎片
//
export type TrackerFieldKind =
    | 'rating'       // 1~5 等级(滑块 / emoji 选择)
    | 'number'       // 数字(体重 / ml)
    | 'options'      // 多选 / 单选(经期流量:无/少/中/多)
    | 'photo'        // 一张图(饮食拍照)
    | 'text'         // 一句话备注
    | 'boolean';     // 是/否(今天有没有头痛)

export interface TrackerField {
    key: string;                     // values 字典里的 key
    label: string;                   // 显示名("评分" / "备注" / "流量")
    kind: TrackerFieldKind;
    required?: boolean;
    /** rating: 1~max 整数;number: 自由数字 */
    max?: number;
    min?: number;
    unit?: string;                   // 'kg' / 'ml' / '小时'
    /** options 时的可选项 */
    choices?: { value: string; label: string; emoji?: string }[];
    placeholder?: string;
}

export interface Tracker {
    id: string;
    name: string;                    // "心情" / "经期" / "今天有没有偏头痛"
    icon?: string;                   // emoji 或 sticker 名
    color: string;                   // tab/标记 底色
    schema: TrackerField[];
    createdAt: number;
    updatedAt: number;
    /** 系统预设 vs 用户自建（系统预设 user 可禁用但不可彻底删除）*/
    isBuiltin?: boolean;
    /** 在月历单元格上如何"一眼看到"今日 entry —— 默认显示主字段值 */
    cellRenderField?: string;        // schema field key
    sortOrder?: number;              // 在 tab 列表里的排序
}

export interface TrackerEntry {
    id: string;
    trackerId: string;
    date: string;                    // YYYY-MM-DD
    values: Record<string, any>;
    note?: string;
    createdAt: number;
    updatedAt: number;
}

// ─── 生活记录（档案 App「生活记录」：生理期 / 药盒 / 记账 / 锻炼）───
// 注意：内部标识用 LifeRecord，避开 PersonaSim 已占用的「生活记录 simLogs」概念。
// 记账模块不独立存储——直接读写 BankApp 的 bank_transactions；角色代记的支出
// 会额外落一条 module='expense' 的 LifeRecord（带 bankTxId）以支撑卡片确认/否决回滚。

export type LifeRecordModule = 'todo' | 'diet' | 'exercise' | 'water' | 'sleep' | 'period' | 'med' | 'expense' | 'custom';

export type DietMetricKey = 'kcal' | 'carb' | 'protein' | 'fat' | 'fiber' | 'sugar' | 'sodium' | 'caffeine';

export type LifeRecordThemeId =
    | 'mizuiro'
    | 'lilac'
    | 'sakura'
    | 'mint'
    | 'peach'
    | 'butter'
    | 'starlight'
    | 'ios'
    | 'parchment'
    | 'nocturne';

export interface MealPreset {
    id: string;
    name: string;
    mealSlot?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    metrics?: Partial<Record<DietMetricKey, number>>;
}

export interface BarcodeFoodItem {
    barcode: string;
    name: string;
    brand?: string;
    /** 营养基准：per 100g/ml 或按单份 */
    basis: '100g' | 'serving';
    servingHint?: string;
    defaultAmount?: number;
    metrics: Partial<Record<DietMetricKey, number>>;
    source?: 'openfoodfacts' | 'ai_label' | 'manual';
    updatedAt: number;
}

export interface CustomLifeTracker {
    id: string;
    name: string;
    kind: 'check' | 'number' | 'choice';
    unit?: string;
    choices?: string[];
    /** 是否在「速记」首页展示快捷打卡（默认 true） */
    showInOverview?: boolean;
    /** 是否允许注入给已开启生活记录的角色（默认 false，排便/体重等私密项不默认外露） */
    injectToChar?: boolean;
}

export interface WorkoutMove {
    id: string;
    name: string;
    durationSec: number;
    isRest?: boolean;
    cue?: string;
    tag?: string;
    /** 单张兼容姿势参考缩略图（blobref:...），原视频绝不落库 */
    thumbRef?: string;
    /** 0~4 张分步姿势参考配图（blobref:...），方便记忆起始与发力动作 */
    thumbRefs?: string[];
}

export interface WorkoutRoutine {
    id: string;
    title: string;
    totalDurationSec: number;
    sourceNote?: string;
    moves: WorkoutMove[];
    createdAt: number;
    updatedAt: number;
    lastCompletedAt?: number;
}

export interface LifeRecord {
    id: string;
    module: LifeRecordModule;
    /**
     * period: 'start' | 'end'；med: 'taken'；expense: 'expense' | 'income'；
     * exercise: 'session' | 'band_summary'；diet: 'meal'；water: 'drink'；sleep: 'sleep_log' | 'early_bed' | 'band_sleep'
     */
    kind: string;
    date: string;              // YYYY-MM-DD（事件归属日）
    timestamp: number;
    /**
     * med:      { name, planId?, time? }
     * expense:  { amount, note }（真实流水在 bank_transactions，此处仅镜像展示用）
     * exercise: { activity, duration?, note?, routineId?, steps?, activeKcal?, countsAsWorkout? }
     * diet:     { text, mealSlot?, metrics?, source? }
     * water:    { amountMl, drinkType? }
     * sleep:    { sleepAt?, wakeAt?, durationMin?, quality?, targetBedtime?, note?, source? }
     * period:   {}
     */
    payload: Record<string, any>;
    /** 顶层可选餐食或记录配图令牌（blobref:...），顶层存放以支持媒体包无损合并 */
    photoRef?: string;
    /** 'user' = 用户在生活记录 App 手动记录；否则为代记角色的 charId */
    recordedBy: string;
    recordedByName?: string;
    /**
     * 卡片复核状态（仅角色代记的记录有意义；用户手记直接 'confirmed'）：
     * active = 默认生效（用户未点卡片）；confirmed = 用户点了确认；
     * rejected = 用户否决，不再计入注入摘要，且欠该角色一条反馈。
     */
    reviewStatus: 'active' | 'confirmed' | 'rejected';
    /** 否决后待注入给代记角色的一次性反馈标记，注入后清除 */
    pendingFeedback?: boolean;
    /** expense 专用：对应 bank_transactions 里的流水 id（否决时回滚删除） */
    bankTxId?: string;
    note?: string;
    /** 自定义 App 写进来的才有：哪个 App、哪个入口、哪一笔（utils/customApps/writes.ts）。 */
    initiatedBy?: import('./utils/customApps/types').CustomAppWriteOrigin;
}

/**
 * 药盒「计划」：像设长期闹钟一样只写一次，每天按频率派生"今日待服"
 * （打卡产生 module='med' 的 LifeRecord）。
 * - planKind 'longterm'：长期在服（保健品等），无期限；
 * - planKind 'course'：短期疗程，startDate ~ endDate 之间才生效。
 * - intervalDays：服药频率，1=每天（默认）、2=每隔一天、3=每三天…
 *   锚点日取 startDate（无则取创建当天），按天数差取模判断今天是否该吃。
 * 旧数据无这些字段 → 视为长期 + 每天，行为与旧版一致。
 */
export interface MedPlan {
    id: string;
    name: string;              // 药名
    time: string;              // HH:MM
    dosage?: string;           // 剂量（"1粒" / "5mg"）
    note?: string;
    enabled: boolean;
    createdAt: number;
    planKind?: 'longterm' | 'course';
    intervalDays?: number;     // 默认 1（每天）
    carryForward?: boolean;    // 默认关。未打卡顺延，下一次间隔按实际记录日计算
    startDate?: string;        // YYYY-MM-DD（course 必填；也作为 interval 锚点）
    endDate?: string;          // YYYY-MM-DD（course 专用，含当天）
    /** 到点提醒，没有就是关。时间用上面的 time（docs/life-reminders.md）。 */
    reminder?: LifeReminderChoice;
}

/** 提醒由谁来说：'app' 是应用通知，其余是角色编号。text 是应用通知的正文，空着用默认文案。 */
export interface LifeReminderChoice {
    sender: 'app' | string;
    text?: string;
}

/** 生活记录全局设置（单例 id='main'） */
export interface LifeRecordSettings {
    id: string;                // 'main'
    cycleLength?: number;      // 平均周期天数，默认 28
    periodLength?: number;     // 平均经期天数，默认 5
    /**
     * 全局隐藏的模块（长按模块页签 →「是否不需要这个功能？」）。
     * 隐藏 = 前端不再显示 + 对所有角色断掉该模块注入与代记（优先级高于角色小开关）。
     */
    hiddenModules?: LifeRecordModule[];
    /** 锻炼周计划：每周目标次数（角色会据此监督执行） */
    exerciseWeeklyGoal?: number;
    /** 固定项目仅用于快捷录入，历史打卡保留当时的项目和时长。 */
    exercisePlans?: Array<{ id: string; activity: string; duration?: string }>;
    /** 锻炼周计划：文字规划（如"周一跑步 / 周四力量"），会注入给角色 */
    exercisePlanNote?: string;
    /** 饮食关注的营养指标白名单（未勾选指标前端隐藏、不塞入提示词；空数组 = 纯文字/图片零数字手账模式） */
    dietVisibleMetrics?: DietMetricKey[];
    /** 常吃餐食一键复刻预设 */
    mealPresets?: MealPreset[];
    /** 每日饮水目标（ml，默认 1600） */
    waterDailyGoalMl?: number;
    /** 快捷杯型列表（ml，默认 [200, 350]） */
    waterCupPresetsMl?: number[];
    /** 饮水提醒：start 到 end 之间每隔一段响一次，喝够当天目标就不再响。 */
    waterReminder?: LifeReminderChoice & { enabled: boolean; start: string; end: string; intervalMinutes: number };
    /** 早睡目标入睡时间（HH:MM，如 "23:30"） */
    sleepTargetBedtime?: string;
    /** 生活记录视觉主题 */
    uiTheme?: LifeRecordThemeId;
    /** 「今日」首页置顶主卡模块（默认 'todo' 待办，用户可自选切换为饮水/饮食/锻炼/睡眠） */
    overviewHeroModule?: 'todo' | 'water' | 'diet' | 'exercise' | 'sleep';
    /** 已扫过的商品条码本地营养缓存（避免同款牛奶/面包重复联网或重复拍表） */
    barcodeFoodCache?: Record<string, BarcodeFoodItem>;
    /** 用户自定义的每日记录模块（如排便、体重、早晚护肤、戒糖等） */
    customTrackers?: CustomLifeTracker[];
}

export interface HandbookEntry {
    id: string;               // = date 'YYYY-MM-DD'
    date: string;
    pages: HandbookPage[];
    /** 二次 LLM 生成的整页排版;一天可能跨多张纸 */
    layouts?: HandbookLayout[];
    generatedAt?: number;     // 最后一次自动生成的时间
    updatedAt: number;
}

export interface ContractAppointment {
    charId: string;
    time: string;
    activity: string;
    timeZone: string;
}

export type ContractPactKind = 'personal' | 'goal' | 'habit' | 'capsule' | 'appointment';

export interface ContractCardPayload {
    action: 'created' | 'habit_completed' | 'capsule_opened' | 'appointment_done' | 'anniversary_note' | 'pact_witness';
    entryKind: 'anniversary' | Exclude<ContractPactKind, 'personal'>;
    entryId: string;
    title: string;
    date?: string;
    time?: string;
    targetCount?: number;
    author: 'user' | 'char';
    body?: string;
    unlockDate?: string;
}

export interface Task {
    createdBy?: 'user' | 'char';
    witnessMessageId?: number;
    proposedAppointment?: ContractAppointment;
    startDate?: string;
    timeSlot?: string;
    pactKind?: ContractPactKind;
    targetCount?: number;
    checkInDates?: string[];
    capsuleNote?: string;
    witnessNote?: string;
    witnessedAt?: number;
    id: string;
    title: string;
    supervisorId: string;
    tone: 'gentle' | 'strict' | 'tsundere';
    deadline?: string;
    appointment?: ContractAppointment;
    isCompleted: boolean;
    completedAt?: number;
    createdAt: number;
}

export interface Anniversary {
    thoughtMessageId?: number;
    coverImage?: string;
    id: string;
    title: string;
    date: string;
    kind?: 'once' | 'annual' | 'elapsed';
    appointment?: ContractAppointment;
    proposedAppointment?: ContractAppointment;
    charId: string;
    aiThought?: string;
    lastThoughtGeneratedAt?: number;
    /** 自定义 App 写进来的才有：哪个 App、哪个入口、哪一笔（utils/customApps/writes.ts）。 */
    initiatedBy?: import('./utils/customApps/types').CustomAppWriteOrigin;
}

export interface SocialComment {
    id: string;
    authorName: string;
    authorAvatar?: string;
    content: string;
    likes: number;
    isCharacter?: boolean;
    authorType?: 'user' | 'character' | 'stranger';
    authorCharId?: string;
}

export interface SocialPost {
    id: string;
    authorName: string;
    authorAvatar: string;
    title: string;
    content: string;
    images: string[];
    likes: number;
    isCollected: boolean;
    isLiked: boolean;
    comments: SocialComment[];
    timestamp: number;
    tags: string[];
    bgStyle?: string;
    authorType?: 'user' | 'character' | 'stranger';
    authorCharId?: string;
}

export interface SubAccount {
    id: string;
    handle: string; 
    note: string;   
}

export interface SocialAppProfile {
    name: string;
    avatar: string;
    bio: string;
    /** Spark「我的」页展示的关注 / 粉丝 / 获赞与收藏数，用户自己填的文字（可写「12.5k」）；没填时用页面默认数字 */
    followingCount?: string;
    followerCount?: string;
    likeCount?: string;
}

export interface StudyChapter {
    id: string;
    title: string;
    summary: string;
    difficulty: 'easy' | 'normal' | 'hard';
    isCompleted: boolean;
    rawContentRange?: { start: number, end: number }; 
    content?: string; 
}

export interface StudyCourse {
    id: string;
    title: string;
    rawText: string; 
    chapters: StudyChapter[];
    currentChapterIndex: number;
    createdAt: number;
    coverStyle: string; 
    totalProgress: number; 
    preference?: string; 
}

export interface StudyTutorPreset {
    id: string;
    name: string;
    prompt: string;
}

// --- QUIZ / PRACTICE BOOK TYPES ---
export interface QuizQuestionNote {
    question: string;
    answer: string;
    timestamp: number;
}

export interface QuizQuestion {
    id: string;
    type: 'choice' | 'true_false' | 'fill_blank';
    stem: string;
    options?: string[];
    answer: string;           // For choice: "A"/"B"/etc, true_false: "true"/"false", fill_blank: the text
    explanation: string;
    userAnswer?: string;
    isCorrect?: boolean;
    notes?: QuizQuestionNote[];  // Follow-up Q&A notes per question
}

export interface QuizSession {
    id: string;
    courseId: string;
    chapterId: string;
    chapterTitle: string;
    courseTitle: string;
    questions: QuizQuestion[];
    score: number;
    totalQuestions: number;
    aiReview: string;         // AI review/commentary full text
    status: 'in_progress' | 'graded';
    createdAt: number;
    gradedAt?: number;
}

export type GameTheme = 'fantasy' | 'cyber' | 'horror' | 'modern';

export interface GameActionOption {
    label: string;
    type: 'neutral' | 'chaotic' | 'evil';
}

export interface GameLog {
    id: string;
    role: 'gm' | 'player' | 'character' | 'system';
    speakerName?: string;
    content: string;
    timestamp: number;
    diceRoll?: {
        result: number;
        max: number;
        check?: string;
        success?: boolean;
    };
    // 自动总结后，被归档折叠的日志会标记为 archived（不删除，UI 灰显折叠）
    archived?: boolean;
}

// 自动总结产出的「前情提要」存档，像写小说一样记录起因经过结果与人物关系变化
export interface GameSummary {
    id: string;
    content: string;       // 小说式总结（起因/经过/结果 + 人物关系变化）
    logCount: number;      // 本段总结覆盖了多少条日志
    logIds?: string[];     // 本段总结覆盖的日志 id（用于把原文与总结对应展示）
    createdAt: number;
}

export interface GameSession {
    id: string;
    title: string;
    theme: GameTheme;
    worldSetting: string;
    playerCharIds: string[];
    logs: GameLog[];
    status: {
        location: string;
        health: number;
        sanity: number;
        gold: number;
        inventory: string[];
    };
    sanityLocked?: boolean;
    diceDisabled?: boolean;      // 关闭骰子：行动不再自动骰 D20，默认直接成功
    // 归档模式：'auto' 满20条自动总结并送进角色 chatapp；'manual' 自动总结但不送，仅手动归档时送。
    // 旧存档无此字段，按 'manual' 处理（不污染旧角色的聊天上下文）。
    archiveMode?: 'auto' | 'manual';
    suggestedActions?: GameActionOption[];
    summaries?: GameSummary[];   // 自动总结归档的前情提要
    createdAt: number;
    lastPlayedAt: number;
}

export type MessageType = 'contract_card' | 'friend_feed_share_card' | 'friend_feed_card' | 'sully_help_card' | 'secret_note' | 'text' | 'image' | 'emoji' | 'voice' | 'collaboration_file' | 'interaction' | 'transfer' | 'system' | 'social_card' | 'chat_forward' | 'xhs_card' | 'score_card' | 'music_card' | 'mcd_card' | 'luckin_card' | 'html_card' | 'news_card' | 'vr_card' | 'trpg_card' | 'novel_card' | 'world_card' | 'sim_card' | 'phone_card' | 'webpage_card' | 'theater_card' | 'room_card' | 'life_card' | 'group_topic_card' | 'app_shortcut_card' | 'social_profile_card';

export interface Message {
    id: number;
    charId: string; 
    groupId?: string; 
    role: 'user' | 'assistant' | 'system';
    type: MessageType;
    content: string;
    timestamp: number;
    metadata?: any; 
    replyTo?: {
        id: number;
        content: string;
        name: string;
    };
}

export interface EmojiCategory {
    personalOnly?: boolean;
    id: string;
    name: string;
    isSystem?: boolean;
    allowedCharacterIds?: string[]; // If set, only these characters can see this category
}

export interface Emoji {
    /** Local-only editing source shared by the stickers made from this look. */
    chibiSource?: { version: 1; projectRef: string; pose: string; sully: boolean };
    /** Original link retained when a personal backup replaces a cached URL with a local blob. */
    backupSourceUrl?: string;
    contentHash?: string;
    builtIn?: boolean;
    name: string;
    url: string;
    categoryId?: string; 
}

export interface FullBackupData {
    /** 好友圈正文；文字备份单列，完整备份随 assets 保存。 */
    friendFeed?: import('./utils/friendFeed').FriendFeedState;
    /** Media-only patches never replace feed text or settings. */
    friendFeedMedia?: import('./utils/activityBackup').FriendFeedMediaBackup;
    /** Text records stored in assets; restore only this allowlisted subset. */
    activityTextAssets?: import('./utils/activityBackup').ActivityTextAsset[];
    /** 文字备份：assets 表里其余的文字记录（isTextAsset），没有专门字段的都在这里。 */
    textAssets?: Array<{ id: string; data?: unknown }>;
    helpDeskHistory?: import('./utils/sullyHelpHistory').HelpRecord[];
    /** 纯文字备份单独携带收藏索引，不覆盖整个资源库。 */
    contentFavoritesIndex?: unknown;
    timestamp: number;
    version: number;
    /** 导出这份备份时的版本通道（用于正式版恢复前的兼容性检查与提醒）。 */
    releaseChannel?: 'stable' | 'canary';
    /** canary 包含正式版无法安全读取的破坏性数据改动时置为 true，正式版写库前直接拦截。 */
    canaryOnly?: boolean;
    /** 导出时关了「导出文件包含 API 密钥」，登记过的密钥字段都是空的；恢复时保留本机已有的（utils/backupSecrets.ts）。 */
    apiKeysStripped?: boolean;
    theme?: OSTheme;
    apiConfig?: APIConfig;
    /** 查手机 App 独立 API；null/缺省时跟随聊天默认。 */
    checkPhoneApi?: APIConfig | null;
    pushVapid?: { vapidPublicKey: string; vapidPrivateKey: string; vapidEmail?: string; updatedAt?: number; };
    /**
     * 主动消息 2.0 的全局配置：Worker 地址、共享密钥、一键部署生成的 AMSG_MASTER_KEY、
     * 即时对话总开关。存在独立的 `ActiveMsg` 库里，所以单独占一格（见 activeMsgStore
     * 的 exportAmsg2GlobalConfig）。角色身上那份 activeMsg2Config 跟着 characters 走。
     */
    amsg2GlobalConfig?: ActiveMsg2GlobalConfig;
    /** Personal backup: saved provider/keys, hidden regions and this user's audience; never live coordinates. */
    userLocationSettings?: import('./utils/userLocationPrivacy').UserLocationConfig;
    apiPresets?: ApiPreset[];
    availableModels?: string[];
    realtimeConfig?: RealtimeConfig;  // 实时感知配置（天气/新闻/Notion）
    memoryPalaceConfig?: MemoryPalaceBackupConfig;
    customIcons?: Record<string, string>;
    appearancePresets?: AppearancePreset[];
    characters?: CharacterProfile[];
    characterGroups?: CharacterGroup[];
    groups?: GroupProfile[];
    messages?: Message[];
    storyTheaters?: StoryTheaterEntry[];
    storyTheaterPresets?: StoryTheaterPreset[];
    storyTheaterMasks?: StoryTheaterMask[];
    customThemes?: ChatTheme[];
    savedEmojis?: Emoji[]; 
    emojiCategories?: EmojiCategory[]; 
    savedJournalStickers?: {name: string, url: string}[]; 
    assets?: { id: string, data: string }[];
    galleryImages?: GalleryImage[];
    userProfile?: UserProfile;
    /** 单用户媒体补图。旧版把 userProfile 当完整档案覆盖，因此单独存放。 */
    userProfileMedia?: import('./utils/userProfileMedia').UserProfileMedia;
    diaries?: DiaryEntry[];
    tasks?: Task[];
    anniversaries?: Anniversary[];
    roomTodos?: RoomTodo[]; 
    roomNotes?: RoomNote[];
    socialPosts?: SocialPost[]; 
    courses?: StudyCourse[]; 
    games?: GameSession[];
    worldbooks?: Worldbook[]; 
    roomCustomAssets?: { id?: string; name: string; image: string; defaultScale: number; description?: string; visibility?: 'public' | 'character'; assignedCharIds?: string[] }[]; 
    
    novels?: NovelBook[];
    vrNovels?: VRWorldNovel[];          // 虚拟世界「彼方」全局小说库
    vrAnnotations?: VRNovelAnnotation[]; // 虚拟世界小说批注
    customCreatorParts?: CustomCreatorPart[]; // 捏脸系统自定义部件
    vrMusicRoom?: VRMusicRoomState;            // 听歌房共享状态
    vrGuestbook?: VRGuestbookState;            // 留言簿共享状态
    vrScripts?: VRScript[];                     // 剧院·投稿剧本库
    vrStagedPlays?: VRStagedPlay[];             // 剧院·历史舞台剧
    vrPresets?: { key: string; name: string; prompt: string; blurb?: string }[]; // 剧院·用户自定义写作风格预设
    vrLetters?: VRLetter[];                    // 邮局信件（本地存档+队列）
    vrSettings?: any[];                        // 彼方设置（独立 API + 调用记录）
    worlds?: WorldProfile[];                   // 家园·世界定义
    worldEpisodes?: WorldEpisode[];            // 家园·演绎历史
    vrPostOffice?: Record<string, string>;     // 邮局本机配置：身份 deviceId / 后端地址（存 localStorage）
    vrSignal?: Record<string, string>;         // 信号坠落处本机记录：句子归属「你·角色」+ 反复用清单（存 localStorage）
    /** SAR 公告/卡池/推演/模块商店记录。旧备份没有该字段；导入旧主历史时应清掉当前设备上的 SAR 进度，避免串档。 */
    sarLocalState?: {
        version: 1;
        club?: unknown;
        gacha?: unknown;
        simulations?: unknown;
        moduleShop?: unknown;
        fishingMarket?: unknown;
        fishingMarketRaw?: string;
        preferences?: Record<string, string>;
    };
    worldHomeLocal?: Record<string, string>;   // 家园本机配置：全局 API + 文风收藏（存 localStorage）
    luckinLocal?: Record<string, string>;      // 瑞幸：token + 启用状态（存 localStorage）
    mcdLocal?: Record<string, string>;         // 麦当劳：token + 启用状态（存 localStorage）
    home3DLocal?: Record<string, string>;    // 3D 家园显示偏好与拍照滤镜收藏
    mcpLocal?: Record<string, string>;         // 通用 MCP：用户自配的服务器列表（存 localStorage）
    chatInputPreferences?: import('./utils/chatInputPreferences').ChatInputPreferences;
    usageReminderEnabled?: boolean;            // 连续使用提醒开关（见 docs/in-use-notices.md）
    appLockSettings?: import('./utils/appLock').AppLockSettings; // 应用内锁的可锁名单；当前的锁是设备状态，不进备份（见 docs/app-lock.md）
    beautyPreferences?: import('./utils/beautyPreferencesBackup').BeautyPreferencesBackup;
    beautyAuthorLocal?: import('./utils/beautyAuthorBackup').BeautyAuthorBackup; // 仅个人完整备份，公开美化包不携带
    desktopSkinLocal?: Record<string, string>; // 桌面皮肤偏好：电子宠物/手游风的界面配色 + 看板 banner（存 localStorage；看板图令牌导出时解析为 data URL）
    songs?: SongSheet[]; // Songwriting app data
    
    // Bank Data
    bankState?: BankFullState;
    bankDollhouse?: DollhouseState;
    bankTransactions?: BankTransaction[];

    socialAppData?: {
        charHandles?: Record<string, SubAccount[]>;
        userProfile?: SocialAppProfile;
        userId?: string;
        userBg?: string;
        /** Spark 帖子保留设置（utils/sparkRetention.ts），没有这一项的旧备份恢复后按库里有没有帖子重新定默认值 */
        retention?: { maxPosts: number; keepDays: number };
    };
    
    mediaAssets?: {
        charId: string;
        vectorPet?: VectorPetStudioSlot;
        decoration?: import('./utils/decorationMediaBackup').DecorationMediaBackup;
        avatar?: string;
        companionAvatar?: CompanionAvatarConfig;
        companionTouchSettings?: CompanionTouchSettings;
        sprites?: Record<string, string>;
        dateSkinSets?: SkinSet[];
        activeSkinSetId?: string;
        customDateSprites?: string[];
        spriteConfig?: SpriteConfig;
        roomItems?: Record<string, string>;
        backgrounds?: { chat?: string; date?: string; dateEntry?: string; roomWall?: string; roomFloor?: string };
    }[];

    xhsActivities?: XhsActivityRecord[];
    xhsOwnedPosts?: XhsOwnedPost[];
    xhsStockImages?: XhsStockImage[];

    // Study Room settings
    studyApiConfig?: Partial<APIConfig>;
    studyTutorPresets?: StudyTutorPreset[];

    // Quiz / Practice Book
    quizSessions?: QuizSession[];

    // Guidebook (攻略本)
    guidebookSessions?: GuidebookSession[];

    // Chat delayed actions
    scheduledMessages?: {
        id: string;
        charId: string;
        content: string;
        dueAt: number;
        createdAt: number;
    }[];

    // LifeSim
    lifeSimState?: LifeSimState | null;

    // Memory Palace (记忆宫殿)
    memoryNodes?: any[];
    memoryVectors?: any[];
    memoryLinks?: any[];
    topicBoxes?: any[];
    anticipations?: any[];
    eventBoxes?: any[];
    roomPlates?: any[];      // 房间门牌（情景→语义固化层）
    digestReports?: any[];   // 消化日志（每角色最近 30 条）
    memoryPalaceHighWaterMarks?: Record<string, number>; // charId → lastProcessedMsgId
    localDocuments?: Record<string, unknown>; // 个人音乐、聊天草稿和待写日记，按明确的键名恢复
    memoryPalaceProgress?: Record<string, string>; // 每角色的消化进度和最近召回回执
    memoryPalaceFlags?: Record<string, string>; // mp_personality_tried_* / mp_first_archive_notice_* 等 UI 标记
    cloudBackupConfig?: CloudBackupConfig;
    remoteVectorConfig?: { enabled: boolean; supabaseUrl: string; supabaseAnonKey: string; initialized: boolean };

    // Character daily schedule (角色日程表 — daily_schedule store)
    dailySchedules?: DailySchedule[];

    // 手账（跨角色聚合留痕本 — handbook store）
    handbooks?: HandbookEntry[];

    // 手账 Tracker（健康/生活打卡引擎）
    trackers?: Tracker[];
    trackerEntries?: TrackerEntry[];

    // 生活记录（生活记录独立 App；记账走 bankTransactions）
    lifeRecords?: LifeRecord[];
    medPlans?: MedPlan[];
    lifeRecordSettings?: LifeRecordSettings[];
    workoutRoutines?: WorkoutRoutine[];

    // Memory Palace 批次处理元数据
    memoryBatches?: any[];

    // Pixel Home（小屋像素界面）
    pixelHomeAssets?: any[];
    pixelHomeLayouts?: any[];

    // 自定义 App：已安装的包和各 App 自己的数据（docs/custom-apps.md「数据」）
    customApps?: import('./utils/customApps/types').InstalledCustomApp[];
    customAppData?: import('./utils/customApps/types').CustomAppDataRecord[];
    /** 各 App 写回主应用的记录（docs/custom-apps.md「写入记录与撤销」）。 */
    customAppWrites?: import('./utils/customApps/types').CustomAppWriteRecord[];
    /** 媒体包：只带各 App 的图标（用户换过的再带上包里原图标的留底），恢复时补到本机已装、id 相同的 App 上。 */
    customAppIcons?: Array<{ id: string; icon: string; packageIcon?: string }>;
    /** 媒体包：文字包会置空的图片按「表 + 主键 + 位置」收成的补丁，和本地设置里的同类图片（docs/backup-pipeline.md「媒体包按值带图」）。 */
    imagePatches?: import('./utils/backupImagePatch').ImagePatch[];
    localImagePatches?: Record<string, unknown>;
    /** 媒体包：手账打卡照片和剧场人物头像，恢复时补到编号相同、缺图的记录上（utils/photoMediaRows.ts）。 */
    trackerPhotos?: Array<{ id: string; values: Record<string, string> }>;
    storyMaskAvatars?: Array<{ id: string; avatar: string }>;

    // Chat 设置（翻译 / 归档 / 润色 prompts）
    chatTranslateSourceLang?: string;
    chatTranslateTargetLang?: string;
    chatTranslateSourceLangByChar?: Record<string, string>;
    chatTranslateTargetLangByChar?: Record<string, string>;
    chatTranslateEnabledByChar?: Record<string, boolean>;
    chatTranslateExpandedByChar?: Record<string, boolean>;
    chatTranslateStyleByChar?: Record<string, 'bubble' | 'subtitle'>;
    chatSubtitleByChar?: Record<string, import('./utils/chatTranslationStyle').ChatSubtitleSettings>;
    chatArchivePrompts?: any;
    chatActiveArchivePromptId?: string;
    characterRefinePrompts?: any;
    characterActiveRefinePromptId?: string;

    // 其它 UI / 偏好
    scheduleAppTheme?: string;
    handbookLifestreamDepth?: string;
    groupchatContextLimit?: number;
    browserConfig?: { braveKey?: string; useRealSearch?: boolean };
    bm25Mode?: string;
    lastActiveCharId?: string;
    storyTheaterAppearance?: string;
    eventNotifFlags?: Record<string, string>;  // sullyos_* 事件通知标记
    hotNewsSnapshots?: HotNewsSnapshot[];
    dreamCollection?: Record<string, { firstAt: number; count: number }>;  // 梦境盲盒收藏册（os_dream_collection，账号级 localStorage）
    gotchiAccentHue?: string;  // 桌面电子宠物主题主色调偏好（tama_accent_hue，账号级 localStorage）

    // 独立协同工作数据库。二进制文件放在 ZIP 的 collaboration/assets/，JSON 只存索引。
    collaborationBackupVersion?: 1;
    collaborationBackupMode?: 'text_only' | 'media_only' | 'full';
    collaborationSessions?: any[];
    collaborationMessages?: any[];
    collaborationCategories?: any[];
    collaborationSettings?: any;
    collaborationAssetIndex?: {
        id: string;
        path: string;
        mimeType: string;
        size: number;
        createdAt: number;
    }[];
}

// --- CLOUD BACKUP TYPES ---
// Two providers share one config: WebDAV (legacy) and GitHub Releases (new,
// no GFW friction for most users — just paste a Personal Access Token).
export type CloudBackupProvider = 'webdav' | 'github';

export interface CloudBackupConfig {
    enabled: boolean;
    provider?: CloudBackupProvider;     // undefined = 'webdav' (back-compat)

    // WebDAV
    webdavUrl: string;          // e.g. https://dav.jianguoyun.com/dav/
    username: string;
    password: string;           // App-specific password
    remotePath: string;         // e.g. /SullyBackup/

    // GitHub Releases — uses a Personal Access Token. Owner is resolved from
    // GET /user during connect; repo defaults to 'sully-backup' (private).
    githubToken?: string;
    githubOwner?: string;
    githubRepo?: string;
    githubUseProxy?: boolean;   // route through Cloudflare Worker (for GFW)
    githubProxyConsentVersion?: number; // must be 1: user explicitly accepted proxy transit after the safety change

    lastBackupTime?: number;    // timestamp
    lastBackupSize?: number;    // bytes
}

export interface CloudBackupFile {
    name: string;
    size: number;
    lastModified: string | number; // ISO date string or epoch timestamp
    href: string;               // WebDAV: remote path. GitHub: 'releaseId:assetId'
    /** GitHub can expose an interrupted draft/release without a restorable asset set. */
    status?: 'ready' | 'incomplete';
    statusMessage?: string;
    /** Expected GitHub asset sizes, in the same order as the ids encoded in href. */
    partSizes?: number[];
    /** GitHub asset digests (`sha256:…`), same order as partSizes; missing where GitHub reports none. */
    partDigests?: (string | undefined)[];
}

// --- GUIDEBOOK (攻略本) APP TYPES ---
export interface GuidebookOption {
    text: string;
    affinity: number;
}

export interface GuidebookRound {
    id: string;
    roundNumber: number;
    scenario: string;
    options: GuidebookOption[];
    gmNarration: string;
    charInnerThought: string;
    charChoice: number;
    charReaction: string;
    charExploration?: string;
    charInsight?: string;      // what user's scoring reveals about their personality
    affinityBefore: number;
    affinityAfter: number;
    timestamp: number;
}

export interface GuidebookEndCard {
    finalAffinity: number;
    charVerdict: string;
    title: string;
    highlights: string[];
    charSummary?: string;
    charNewInsight?: string;   // the one specific thing char learned about user this session
}

export interface GuidebookSession {
    id: string;
    charId: string;
    initialAffinity: number;
    currentAffinity: number;
    maxRounds: number;
    currentRound: number;
    mode: 'manual' | 'auto';
    scenarioHint?: string;
    recentMessageCount?: number;
    rounds: GuidebookRound[];
    openingSequence?: string;
    status: 'setup' | 'opening' | 'playing' | 'ended';
    endCard?: GuidebookEndCard;
    createdAt: number;
    lastPlayedAt: number;
}

// --- XHS FREE ROAM / AUTONOMOUS ACTIVITY TYPES ---

export type XhsActionType = 'post' | 'browse' | 'search' | 'comment' | 'save_topic' | 'idle';

export interface XhsActivityRecord {
    id: string;
    characterId: string;
    timestamp: number;
    actionType: XhsActionType;
    content: {
        noteId?: string;
        title?: string;
        body?: string;
        tags?: string[];
        keyword?: string;
        savedTopics?: { title: string; desc: string; noteId?: string }[];
        notesViewed?: { noteId: string; title: string; desc: string; author: string; likes: number }[];
        commentTarget?: { noteId: string; title: string; commentId?: string };
        commentText?: string;
    };
    thinking: string;  // Character's internal monologue / reasoning
    result: 'success' | 'failed' | 'skipped';
    resultMessage?: string;
}

/**
 * 角色在共享的真实小红书账号下发布的笔记归属。
 * 独立于可清理的活动日志，作为自由活动 App 中“角色主页”的持久化数据源。
 */
export interface XhsOwnedPost {
    id: string; // `${characterId}:${noteId}`
    characterId: string;
    noteId: string;
    title: string;
    body: string;
    tags?: string[];
    publishedAt: number;
    updatedAt: number;
    xsecToken?: string;
    likes?: number;
    collects?: number;
    commentCount?: number;
    shareCount?: number;
}

export interface XhsFreeRoamSession {
    id: string;
    characterId: string;
    startedAt: number;
    endedAt?: number;
    activities: XhsActivityRecord[];
    summary?: string;  // AI-generated session summary
}

export interface XhsMcpConfig {
    enabled: boolean;
    mode?: 'local' | 'lite'; // 部署模式；不要再用 /api 路径推断（本地 Skills 与 Lite 都使用 /api）
    serverUrl: string;  // MCP: "http://localhost:18060/mcp" | Skills: "http://localhost:18061/api" | Lite Worker: "https://xhs-lite.<acct>.workers.dev/api"
    cookie?: string;    // Lite 模式：登录后的小红书完整 cookie（含 a1 / web_session）。仅 lite Worker 用。
    platform?: 'xhs' | 'rednote'; // Lite 自动识别出的国内小红书 / 全球 RedNote 后端
    rnoteApiKey?: string; // Lite 模式可选：用户自己的 Rnote Key，仅用于读取真实评论。
    loggedInUserId?: string;   // 登录用户的 user_id，连接测试成功后自动获取
    loggedInNickname?: string; // 登录用户的昵称
    userXsecToken?: string;    // 连接测试时从首页推荐自动提取的 xsec_token
}

// ============================================================
// 模拟人生 (LifeSim) Types — 真人秀沙盒版
// ============================================================

export type SimActionType =
    | 'ADD_NPC'        // 创建NPC并丢进某家庭
    | 'MOVE_NPC'       // 把NPC移到另一个家庭
    | 'TRIGGER_EVENT'  // 触发事件（吵架/联谊/出走等）
    | 'GO_SOLO'        // NPC独立成家
    | 'DO_NOTHING';    // 观望

export type SimEventType =
    | 'fight'          // 吵架
    | 'party'          // 联谊/聚会
    | 'gossip'         // 搬弄是非
    | 'romance'        // 暧昧
    | 'rivalry'        // 竞争
    | 'alliance';      // 结盟

// 事件链效果代码
export type SimEffectCode =
    | 'fight_break'           // 矛盾爆发（离家出走）
    | 'mood_drop'             // 心情低落
    | 'relationship_change'   // 关系变化
    | 'revenge_plot'          // 复仇计划
    | 'love_triangle'         // 三角恋
    | 'jealousy_spiral'       // 嫉妒螺旋
    | 'family_feud'           // 家族世仇
    | 'betrayal'              // 背叛
    | 'romantic_confession'   // 浪漫告白
    | 'gossip_wildfire'       // 八卦野火
    | 'npc_runaway'           // NPC出走
    | 'mood_breakdown'        // 情绪崩溃
    | 'secret_alliance'       // 秘密同盟
    | 'power_shift'           // 权力更迭
    | 'reconciliation';       // 和解

// NPC 内驱力
export type NPCDesire =
    | { type: 'socialize'; targetNpcId: string }
    | { type: 'revenge'; targetNpcId: string }
    | { type: 'romance'; targetNpcId: string }
    | { type: 'leave_family' }
    | { type: 'recruit'; targetNpcId: string }
    | { type: 'gossip_about'; targetNpcId: string }
    | { type: 'start_rivalry'; targetNpcId: string };

// 角色叙事层
export interface CharNarrative {
    innerThought: string;      // 角色内心独白（100字内）
    dialogue: string;          // 角色说的话/场景描写（150字内）
    commentOnWorld: string;    // 对世界状态的吐槽（50字内）
    emotionalTone: 'vengeful' | 'romantic' | 'scheming' | 'chaotic' | 'peaceful' | 'amused' | 'anxious';
}

export type SimStoryKind = 'main_plot' | 'character_drama' | 'ambient' | 'system';
export type SimStoryAttachmentKind = 'image' | 'item' | 'fanfic' | 'evidence';
export type SimStoryAttachmentRarity = 'common' | 'rare' | 'epic';

export interface SimStoryAttachmentDraft {
    kind: SimStoryAttachmentKind;
    title: string;
    summary: string;
    detail?: string;
    visualPrompt?: string;
    rarity?: SimStoryAttachmentRarity;
}

export interface SimStoryAttachment {
    id: string;
    kind: SimStoryAttachmentKind;
    title: string;
    summary: string;
    detail?: string;
    imageUrl?: string;
    rarity?: SimStoryAttachmentRarity;
}

export interface SimAction {
    id: string;
    turnNumber: number;
    actor: string;       // 'user' | char.name
    actorAvatar: string; // char.avatar or '🧑'
    actorId: string;     // 'user' | char.id | 'system' | 'autonomous'
    type: SimActionType;
    description: string;      // 自然语言，CHAR们读这个
    immediateResult: string;  // 即时后果描述
    reasoning?: string;       // 角色内心独白（完整原文）
    reactionToUser?: string;  // 角色对玩家操作的评价
    narrative?: CharNarrative; // 角色叙事层（LLM回合使用）
    chainFromId?: string;     // 由哪个事件链引发
    storyKind?: SimStoryKind;
    headline?: string;
    involvedNpcIds?: string[];
    attachments?: SimStoryAttachment[];
    timestamp: number;
}

export interface SimPendingEffect {
    id: string;
    triggerTurn: number;
    npcId?: string;
    familyId?: string;
    description: string;
    effectCode: SimEffectCode;
    effectValue?: number;
    chainFrom?: string;        // 产生此效果的事件ID
    severity?: number;         // 1-5 严重程度
    involvedNpcIds?: string[]; // 涉及的NPC
}

export interface SimNPC {
    id: string;
    name: string;
    emoji: string;       // 角色头像 emoji（后续替换为像素头像seed）
    personality: string[]; // ["暴躁","善良","好奇"]
    mood: number;        // -100 ~ 100
    familyId: string | null; // null = 独立
    profession?: SimProfession; // 纯身份标签
    gold?: number;              // 财富指标
    // 人物故事系统
    gender?: SimGender;         // 性别（每局随机）
    bio?: string;               // 人物简介（1-2句）
    backstory?: string;         // 背景故事（2-3句）
    // 内驱力系统
    desires?: NPCDesire[];      // 当前欲望
    grudges?: string[];         // 记仇对象 NPC IDs
    crushes?: string[];         // 暗恋对象 NPC IDs
    // 向后兼容旧存档（迁移时删除）
    energy?: number;
    skills?: SimSkills;
    inventory?: Record<string, number>;
    currentActivity?: SimActivity;
    activityResult?: string;
}

export interface SimFamily {
    id: string;
    name: string;
    emoji: string;       // 家庭标志 emoji
    memberIds: string[];
    relationships: Record<string, Record<string, number>>; // npcId -> npcId -> [-100,100]
    homeX: number;       // 0-100 percent
    homeY: number;
}

// ── LifeSim 基础类型 ──────────────────────────────────────────

export type SimSeason = 'spring' | 'summer' | 'fall' | 'winter';
export type SimWeather = 'sunny' | 'cloudy' | 'rainy' | 'stormy' | 'snowy' | 'windy';
export type SimTimeOfDay = 'dawn' | 'morning' | 'afternoon' | 'evening' | 'night';
export type SimProfession = 'programmer' | 'designer' | 'finance' | 'influencer' | 'lawyer' | 'freelancer' | 'barista' | 'musician'
    | 'internet_troll' | 'fanfic_writer' | 'fan_artist' | 'college_student' | 'tired_worker' | 'old_fashioned' | 'fashion_designer';

export type SimGender = 'male' | 'female' | 'nonbinary';

// 保留但不再使用的旧类型（存档兼容）
export type SimActivity = 'farming' | 'mining' | 'fishing' | 'crafting' | 'socializing' | 'resting' | 'foraging' | 'trading';
export interface SimSkills { farming: number; mining: number; fishing: number; crafting: number; social: number; foraging: number; }
export interface SimBuilding { id: string; type: string; name: string; x: number; y: number; level: number; familyId?: string; }

export interface SimFestival {
    name: string;
    season: SimSeason;
    day: number;
    emoji: string;
    description: string;
    moodBonus: number;
    relBonus: number;
    chaosChange: number;
}

// 离线回顾事件
export interface OfflineRecapEvent {
    day: number;
    season: SimSeason;
    timeOfDay: SimTimeOfDay;
    headline: string;          // 戏剧性标题
    description: string;       // 事件描述
    involvedNpcs: { name: string; emoji: string }[];
    eventType: SimEventType | SimEffectCode;
    moodChanges?: Record<string, number>;   // npcId -> delta
    relChanges?: { a: string; b: string; delta: number }[];
    chaosChange?: number;
    narrativeQuote?: string;   // 离线模板旁白
}

export interface LifeSimState {
    id: string;
    createdAt: number;
    turnNumber: number;
    currentActorId: string; // 'user' | char.id — 当前谁的回合
    families: SimFamily[];
    npcs: SimNPC[];
    actionLog: SimAction[];  // 完整历史
    pendingEffects: SimPendingEffect[];
    chaosLevel: number;      // 0-100，乱度指数
    charQueue: string[];     // 待执行的CHAR id队列（用户结束后填入）
    replayPending: SimAction[]; // 用户回来后待回放的行动
    participantCharIds?: string[]; // 允许参与本局LifeSim的外部角色
    useIndependentApiConfig?: boolean;
    independentApiConfig?: Partial<APIConfig>;
    isProcessingCharTurn: boolean;
    gameOver: boolean;
    gameOverReason?: string;
    // 时间系统
    season?: SimSeason;
    day?: number;        // 1-28
    year?: number;
    timeOfDay?: SimTimeOfDay;
    weather?: SimWeather;
    lastFestival?: string;  // 上次触发的节日名
    // 离线模拟
    lastActiveTimestamp?: number; // 上次活跃时间
    offlineRecap?: OfflineRecapEvent[]; // 离线回顾数据
    // 旧字段（存档兼容，运行时忽略）
    buildings?: SimBuilding[];
    worldInventory?: Record<string, number>;
    worldGold?: number;
}
