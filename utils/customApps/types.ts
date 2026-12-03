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
