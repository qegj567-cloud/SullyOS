// 自定义 App 的数据形状。设计见 docs/custom-apps.md。

/** 包可以申请的权限，和「开放接口」表一一对应。 */
export const CUSTOM_APP_PERMISSIONS = [
  'characters', 'user.profile', 'chat.read', 'memory.recall', 'calendar.read', 'model', 'vision', 'speech', 'images.pick', 'audio', 'write', 'network', 'status',
] as const;
export type CustomAppPermission = (typeof CUSTOM_APP_PERMISSIONS)[number];

/** 调用类型：对话、识图、语音合成。各有一项权限、一套次数上限和每日计数。 */
export type CustomAppModelKind = 'chat' | 'vision' | 'speech';
export const CUSTOM_APP_MODEL_KINDS: readonly CustomAppModelKind[] = ['chat', 'vision', 'speech'];
/** 每种调用类型对应的权限：登记了这种用途就要申请它，反过来也一样。 */
export const MODEL_KIND_PERMISSION: Record<CustomAppModelKind, CustomAppPermission> = { chat: 'model', vision: 'vision', speech: 'speech' };

export interface CustomAppModelPurpose {
  id: string;
  /** 授权胶囊上显示的固定文案。 */
  label: string;
  /** user：用户点了才触发；auto：App 自动触发。 */
  trigger: 'user' | 'auto';
  /** 识图或语音合成的用途才有；不写就是对话。 */
  kind?: 'vision' | 'speech';
}

export const modelPurposeKind = (purpose: Pick<CustomAppModelPurpose, 'kind'>): CustomAppModelKind => purpose.kind ?? 'chat';

/** 写入入口能填的目标，和 docs/custom-apps.md「写入」的目标表一一对应。 */
export const CUSTOM_APP_WRITE_TARGETS = [
  'chat.text', 'chat.html', 'worldbook.entry', 'worldbook.character', 'memory.daily', 'memory.palace', 'bank.transaction', 'life.record', 'calendar.anniversary', 'feed.post',
] as const;
export type CustomAppWriteTarget = (typeof CUSTOM_APP_WRITE_TARGETS)[number];

/** 一个写入入口。目标和身份登记死在包里，运行时 App 只能选入口、给内容。 */
export interface CustomAppWritePurpose {
  id: string;
  /** 确认框上显示的固定文案。 */
  label: string;
  target: CustomAppWriteTarget;
  /** 只有私聊的两种目标有：这条消息算谁说的。 */
  as?: 'user' | 'character';
  /** user：每次写入要消耗一次用户点按给的名额；auto：不要点按，另有每天的次数上限。 */
  trigger: 'user' | 'auto';
  /** 只有私聊的两种目标能写：这个入口写进私聊的消息下面画一个「打开」按钮，点了带着这笔写入的编号打开 App。不写就没有。 */
  openButton?: true;
}

/** `sully.launch()` 给 App 的启动参数：这次是怎么打开的。只由宿主填。 */
export type CustomAppLaunch =
  /** 从桌面图标或应用管理打开。 */
  | { source: 'launcher' }
  /** 从私聊里 App 写的消息下面的「打开」按钮打开。writeId 是写这条消息时 sully.write 返回的编号。 */
  | { source: 'card'; writeId: string }
  /** 点桌面上这个 App 的组件打开。widgetId 是 manifest 里登记的组件 id。 */
  | { source: 'widget'; widgetId: string }
  /**
   * 点聊天里角色发起的快捷方式卡片打开。args 是登记过的参数名 → 文字，角色没给的是空串；内容是角色写的，对 App 是不可信输入。
   * character 是发起的角色，只在它是挑给这个 App 的角色时给，否则（包括群友）是 null。
   * initiatorName 是卡片旁边显示的发起者名字，没挑过的角色和群友也给。callId 是这张卡片的编号，反复打开都一样。
   */
  | {
      source: 'shortcut'; callId: string; shortcutId: string; args: Record<string, string>; scene: CustomAppShortcutScene;
      character: string | null; initiatorName: string;
    };

/** 快捷方式能支持的场合，编号沿用世界书启用场景（utils/worldbookScenes.ts）。加场合要登记进接口版本。 */
export const CUSTOM_APP_SHORTCUT_SCENES = ['chat.private', 'group.groupChat'] as const;
export type CustomAppShortcutScene = (typeof CUSTOM_APP_SHORTCUT_SCENES)[number];

/** 包里登记的一个快捷方式：聊天里的角色能发起，用户点开卡片后由 App 接手。见 docs/custom-apps.md「供角色使用」。 */
export interface CustomAppShortcut {
  id: string;
  /** 卡片和提示词里显示的固定名字。 */
  label: string;
  /** 给角色看的一句说明。 */
  description: string;
  scenes: CustomAppShortcutScene[];
  /** 没有参数时不带这个字段。 */
  params?: { name: string; label: string }[];
}

/**
 * 包里登记的一个桌面组件：一份模板组件（字段同 types.ts 的 LauncherCustomWidget，不带 open），
 * 加上 App 能填的文字位。模板里用 `{{app.名字}}` 标出文字位，只能写在文字里；slots 是名字 → 默认文字。
 * 没有文字位时不带 slots。
 */
export interface CustomAppWidget {
  id: string;
  name: string;
  sizes: string[];
  html: string;
  css: string;
  slots?: Record<string, string>;
}

/**
 * 包里登记的一条联网请求。地址、方法和请求体格式登记死在包里，运行时 App 只能选第几条、给占位填值。
 * 占位：填值写 `{名字}`，密钥写 `{secret:密钥id}`；url 里只能出现在路径和查询里。解析和填值在 network.ts。
 */
export interface CustomAppNetworkRequest {
  id: string;
  /** 确认框上显示的固定文案。 */
  label: string;
  method: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  /** JSON 模板，占位只在字符串叶子里。只有 POST 能带。 */
  body?: unknown[] | Record<string, unknown>;
}

/** 包里登记的一把密钥。值由用户填、宿主代管，只会填进发往 host 的请求。 */
export interface CustomAppNetworkSecret {
  id: string;
  label: string;
  /** 主机名，小写。 */
  host: string;
}

export interface CustomAppManifest {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  /** 需要的接口版本。 */
  api: number;
  permissions: CustomAppPermission[];
  /**
   * permissions 里标成必需的几项：启动前宿主先问齐，用户不给就不启动，App 不用为「被拒绝」写兜底。
   * 只能是读取类的四项，调模型不能标。这个字段出现之前装的包没有它。
   */
  requiredPermissions?: CustomAppPermission[];
  modelPurposes: CustomAppModelPurpose[];
  /** 申请了 write 才有。这个字段出现之前装的包没有它。 */
  writePurposes?: CustomAppWritePurpose[];
  /** HTML 卡片里允许出现的外部图片地址，逐字登记。只有登记了 chat.html 入口的包才能带。 */
  imageUrls?: string[];
  /** 包自带的桌面组件。没登记就不带这个字段，旧包的 manifest 和指纹不变。 */
  widgets?: CustomAppWidget[];
  /** 联网请求，申请了 network 才有。没登记就不带这个字段，旧包的 manifest 和指纹不变。 */
  requests?: CustomAppNetworkRequest[];
  /** 联网请求用到的密钥。没登记就不带这个字段。 */
  secrets?: CustomAppNetworkSecret[];
  /** 供聊天里的角色发起的快捷方式。没登记就不带这个字段，旧包的 manifest 和指纹不变。 */
  shortcuts?: CustomAppShortcut[];
}

/** 从 zip 里读出并校验过的包。 */
export interface CustomAppPackage {
  manifest: CustomAppManifest;
  /** app.js 原文。 */
  code: string;
  /** 图标，`data:image/...` 内嵌数据；包里没有图标时是空串。 */
  icon: string;
}

/** 用户给一个 App 的授权。存在 `custom_apps` 那一行里；更新这个 App 时哪些沿用、哪些留底见 grantCarry.ts，新加一项要在那里登记它放行的是什么。 */
export interface CustomAppGrants {
  /** 用户在选择器里挑给它的角色。按角色的其余授权都以在这份名单里为前提。 */
  characters?: string[];
  userProfile?: boolean;
  /** 允许读最近私聊的角色。 */
  chatRead?: string[];
  /** 允许召回记忆、读日度记忆和月度总结的角色。 */
  memoryRecall?: string[];
  /** 允许读纪念日的角色。 */
  calendarRead?: string[];
  /** 调模型不再逐次询问。只能由用户在权限页里打开，确认胶囊上点不出来。 */
  modelNoAsk?: boolean;
  /**
   * 写入不再询问的入口，只有过审的 App 才认。按角色的目标记成「入口 id|角色 id」，不分角色的只记入口 id。
   * 恢复备份时不带过来；App 变回未审时整份作废，之后重新过审也不恢复。
   */
  writeNoAsk?: string[];
  /**
   * 识图、语音合成不再提醒的用途，只有过审的 App 才认。语音合成记成「用途 id|角色 id」，识图只记用途 id。
   * 恢复备份时不带过来；App 变回未审时和 writeNoAsk 一起作废。
   */
  mediaNoAsk?: string[];
  /** 用户同意过连接的主机，只有过审的 App 才有。恢复备份时不带过来；App 变回未审时和 writeNoAsk 一起作废。 */
  networkHosts?: string[];
  /** 「供角色使用」打开了的私聊，记角色标识。角色还在 characters 里才算数。 */
  shortcutCharacters?: string[];
  /** 「供角色使用」打开了的群聊，记群标识。 */
  shortcutGroups?: string[];
}

/** 更新后没能自动沿用的授权：不生效，等用户点一次「沿用上次的授权」。 */
export interface CustomAppHeldGrants {
  /** 只含现在这个包仍然申请、内容没变过的那些，不和生效的授权重复。 */
  grants: CustomAppGrants;
  /** 用户给出这些授权时装着的是哪几个包，没过审的也记：拿它们和现在的包逐个对作者，名单可能晚一步才拿到。 */
  from: string[];
}

/** 用户给这个 App 单独调的调模型次数上限；没调过的项用默认值。 */
export interface CustomAppModelLimits {
  /** 自动触发的每日次数。 */
  autoPerDay?: number;
  /** 用户触发的每日保险上限。 */
  userPerDay?: number;
  /** 用户触发的每分钟频率上限。 */
  userPerMinute?: number;
  /** 单独召回记忆的每日次数。和调模型的上限存在一起，随同一行进出备份。 */
  recallPerDay?: number;
  /** 自动触发的写入每日次数。 */
  autoWritePerDay?: number;
  /** 识图的三个次数上限，含义同上面对话的三个。 */
  visionAutoPerDay?: number;
  visionUserPerDay?: number;
  visionUserPerMinute?: number;
  /** 语音合成的三个次数上限。 */
  speechAutoPerDay?: number;
  speechUserPerDay?: number;
  speechUserPerMinute?: number;
}

/** `sully.images.pick()` 交给 App 的图片：宿主重新编码过的 JPEG。 */
export interface CustomAppPickedImage {
  dataUrl: string;
  width: number;
  height: number;
}

/** `sully.characters.pick()` 交给 App 的角色资料。 */
export interface CustomAppCharacter {
  id: string;
  name: string;
  /** `data:image/` 内嵌图片，没有头像时是空串。 */
  avatar: string;
  /** 角色设定。 */
  persona: string;
  /** 角色设了自定义时区时是 IANA 时区名；没设是 null，和设备一致。 */
  timeZone: string | null;
}

/** `sully.chat.recent()` 的一条。非文字消息换成方括号里的占位文字。 */
export interface CustomAppChatMessage {
  role: 'user' | 'character';
  text: string;
  time: number;
}

/** `sully.worldbook.list()` 的一条：角色挂载的、自定义 App 场景里模型可能看到的条目。book 是书名。 */
export interface CustomAppWorldbookEntry {
  book: string;
  title: string;
  keywords: string[];
  /** 常驻：不靠关键词触发。 */
  constant: boolean;
  content: string;
}

/** `sully.worldbook.mine()` 的一条：这个 App 写过、现在还在的条目。writeId 是 sully.write 当初返回的编号。 */
export interface CustomAppOwnWorldbookEntry {
  writeId: string;
  book: string;
  title: string;
  keywords: string[];
  content: string;
}

/** 主库 `custom_apps` 表的一行，主键 `id`。 */
export interface InstalledCustomApp extends CustomAppPackage {
  /** 等于 manifest.id。 */
  id: string;
  /**
   * 上一次拿包的指纹对审核名单的结果：reviewed 是指纹在过审名单里，file 是不在（没审过、被撤销，或还没对过）。
   * 安装、打开和拉到新名单时更新，见 docs/custom-apps.md「审核」。
   */
  source: 'file' | 'reviewed';
  /** 包的指纹（review.ts 的 customAppFingerprint），算一次存着免得每次重算。恢复备份时不采信，丢掉重算。 */
  fingerprint?: string;
  installedAt: number;
  updatedAt: number;
  disabled: boolean;
  /** 用户给这个 App 单独调的存储配额；没调过就用默认值。 */
  storageQuotaBytes?: number;
  /** 用户换过图标时，`icon` 是他选的那张，包里原来的图标（可能是空串）留在这里；没换过就没有这个字段。 */
  packageIcon?: string;
  grants?: CustomAppGrants;
  /** 更新后没能自动沿用的授权。不随恢复备份、迁入独立用户带过来。 */
  heldGrants?: CustomAppHeldGrants;
  modelLimits?: CustomAppModelLimits;
  /**
   * 用户给这个 App 填的密钥，键是「密钥 id|主机」（network.ts 的 customAppSecretKey），空串算没填。App 读不到。
   * 键里带着主机：包更新、恢复备份后同一个 id 改绑了别的主机，旧值就对不上，不会被发过去。
   */
  secretValues?: Record<string, string>;
  /** 用户在运行页选了全屏，下次打开照旧。 */
  fullscreen?: boolean;
}

/** 主库 `custom_app_data` 表的一行，主键 `[appId, key]`。 */
export interface CustomAppDataRecord {
  appId: string;
  key: string;
  /** JSON 文本。只存文本，备份时不会混进二进制。 */
  value: string;
  /** 键和值的 UTF-8 字节数之和，配额按它累计。 */
  size: number;
  updatedAt: number;
}

/** 写出去的数据带的来源标记：哪个 App、哪个入口、哪一笔。用户自己做的没有这个标记。 */
export interface CustomAppWriteOrigin {
  appId: string;
  purposeId: string;
  writeId: string;
}

/**
 * 自定义 App 写进日度记忆的那一条的 mood。自动归档只合并 mood 为 'palace' 的，强制归档只替换 'archive' 或没有 mood 的，
 * 用一个独有的值两边都不会动它。
 */
export const CUSTOM_APP_MEMORY_MOOD = 'custom_app';

/** 一笔写入产生的一条数据。kind 决定撤销时用哪个删除函数。 */
export interface CustomAppWriteEffect {
  kind: string;
  id: string;
}

/** 主库 `custom_app_writes` 表的一行，主键 `id`，按 `appId` 建索引。 */
export interface CustomAppWriteRecord {
  id: string;
  appId: string;
  /** 写入时的 App 名字，来自包，只当文本显示。 */
  appName: string;
  purposeId: string;
  purposeLabel: string;
  target: CustomAppWriteTarget;
  /** 入口登记的身份，只有私聊的两种目标有。存下来是因为包更新后入口可能没了，写入记录照样要说得出当时以谁的名义。 */
  as?: 'user' | 'character';
  trigger: 'user' | 'auto';
  /** 这次有没有弹确认问过用户。 */
  asked: boolean;
  createdAt: number;
  /** 确认框里显示的内容原文，已剥掉看不见的字符。 */
  content: string;
  characterId?: string;
  /** 这笔写入产生的每一条数据，按产生的先后排；撤销时倒着删。 */
  effects: CustomAppWriteEffect[];
  undoneAt?: number;
  /** 迁入为独立用户时编号没能跟着换过来：记录留着可以看，不给撤销（拿旧编号删会找不到数据、误报成功）。 */
  cannotUndo?: true;
}
