// 自定义 App 的数据形状。设计见 docs/custom-apps.md。

/** 包可以申请的权限，和「开放接口」表一一对应。 */
export const CUSTOM_APP_PERMISSIONS = ['characters', 'user.profile', 'chat.read', 'memory.recall', 'model'] as const;
export type CustomAppPermission = (typeof CUSTOM_APP_PERMISSIONS)[number];

export interface CustomAppModelPurpose {
  id: string;
  /** 授权胶囊上显示的固定文案。 */
  label: string;
  /** user：用户点了才触发；auto：App 自动触发。 */
  trigger: 'user' | 'auto';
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
}

/** 从 zip 里读出并校验过的包。 */
export interface CustomAppPackage {
  manifest: CustomAppManifest;
  /** app.js 原文。 */
  code: string;
  /** 图标，`data:image/...` 内嵌数据；包里没有图标时是空串。 */
  icon: string;
}

/** 用户给一个 App 的授权。存在 `custom_apps` 那一行里，从文件更新这个 App 时整份清空。 */
export interface CustomAppGrants {
  /** 用户在选择器里挑给它的角色。按角色的其余授权都以在这份名单里为前提。 */
  characters?: string[];
  userProfile?: boolean;
  /** 允许读最近私聊的角色。 */
  chatRead?: string[];
  /** 允许召回记忆的角色。 */
  memoryRecall?: string[];
  /** 调模型不再逐次询问。只能由用户在权限页里打开，确认胶囊上点不出来。 */
  modelNoAsk?: boolean;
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
}

/** `sully.characters.pick()` 交给 App 的角色资料。 */
export interface CustomAppCharacter {
  id: string;
  name: string;
  /** `data:image/` 内嵌图片，没有头像时是空串。 */
  avatar: string;
  /** 角色设定。 */
  persona: string;
}

/** `sully.chat.recent()` 的一条。非文字消息换成方括号里的占位文字。 */
export interface CustomAppChatMessage {
  role: 'user' | 'character';
  text: string;
  time: number;
}

/** 主库 `custom_apps` 表的一行，主键 `id`。 */
export interface InstalledCustomApp extends CustomAppPackage {
  /** 等于 manifest.id。 */
  id: string;
  /** file：文件导入，算未审；reviewed：分享码或公开库下载，算过审。 */
  source: 'file' | 'reviewed';
  installedAt: number;
  updatedAt: number;
  disabled: boolean;
  /** 用户给这个 App 单独调的存储配额；没调过就用默认值。 */
  storageQuotaBytes?: number;
  /** 用户换过图标时，`icon` 是他选的那张，包里原来的图标（可能是空串）留在这里；没换过就没有这个字段。 */
  packageIcon?: string;
  grants?: CustomAppGrants;
  modelLimits?: CustomAppModelLimits;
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
