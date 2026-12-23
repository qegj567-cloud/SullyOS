// 应用市场的目录：过审且作者同意公开的 App。设计见 docs/custom-apps.md「安装与分享」。
//
// 目录和图标都来自审核后端，当不可信输入读：整份格式不对就不要，条目不合规的丢掉，文字截断后只当纯文本显示。
// 拉取和审核名单一样不带凭据和来源页；拉到的存一份在本机，断网时照样能看。
// 存的那份是设备状态：sullyos_notice_ 前缀让各用户空间共用、不随迁入独立用户带走，
// 备份由 userSpaceBackup.ts 的 privateLocalExcluded 排除（下次拉取就有）。
// 装还是走链接安装那一条路（installLink.ts），这里只负责列出来。
import { packageHas } from '../iosPackage';
import { PACKAGE_MAX_BYTES } from './limits';
import { matchesSearch } from '../textSearch';
import { CUSTOM_APP_PERMISSIONS, type CustomAppPermission } from './types';
import { CUSTOM_APP_REVIEW_URL, FINGERPRINT_PATTERN, normalizeCustomAppContentFlags, type CustomAppContentFlag } from './review';
import type { CustomAppSummary } from './installed';

export const CUSTOM_APP_CATALOG_KEY = 'sullyos_notice_custom_app_catalog_v1';

/** 和 manifest.ts 校验包标识的规则一致。 */
const APP_ID_PATTERN = /^[a-z0-9][a-z0-9.-]{2,63}$/;
/** 文字上限和 manifest 的一致：过审的包本来就不会超，超了说明不是包里的原文。 */
const TEXT_LIMITS = { name: 30, version: 20, author: 40, description: 300 } as const;
/** 目录最多留这么多条，存进本机也不至于太大。 */
export const CATALOG_MAX_APPS = 300;
/** 每个 App 最多几张截图，和审核后端收图的上限一致。 */
export const CATALOG_MAX_SCREENSHOTS = 4;
/** 截图按图片字节的 sha256 小写十六进制编号。 */
const SCREENSHOT_HASH_PATTERN = /^[0-9a-f]{64}$/;
/** 和送审时的上限一致。 */
const UPDATE_NOTES_MAX = 500;
/** 后端给每位作者的公开编号，随机生成，和账号没有计算关系。 */
const AUTHOR_KEY_PATTERN = /^[0-9a-f]{32}$/;

export interface CustomAppCatalogEntry {
  fingerprint: string;
  appId: string;
  name: string;
  version: string;
  author: string;
  description: string;
  zipBytes: number;
  approvedAt: number;
  /** 当前生效的截图编号，按顺序。 */
  screenshots: string[];
  /** 审核人打的敏感标签；空数组是普通过审。带标的只在网页版与安卓包列出，默认折叠。 */
  contentFlags: CustomAppContentFlag[];
  /** 这一版的更新内容。以下几项后端可能不给，没有时详情页不显示对应的区块。 */
  updateNotes?: string;
  /** 申请的权限。空数组是没有申请，undefined 是不知道，两者不能混。 */
  permissions?: CustomAppPermission[];
  requiredPermissions?: CustomAppPermission[];
  /** 作者的公开编号，找「同一作者的其他 App」用。署名是作者自己填的，会重名，不能拿来认人。 */
  authorKey?: string;
}

export interface CustomAppCatalog {
  v: 1;
  /** 无标和带标的合在一起，每个 App 一条。 */
  apps: CustomAppCatalogEntry[];
}

/** 按字符截断，不把一个表情切成两半。 */
const cut = (text: string, max: number) => Array.from(text).slice(0, max).join('');

// 截图是附加内容：字段缺了、类型不对都只当没有，不连累整条（截图上线前存在本机的目录也没有这个字段）
const parseScreenshots = (raw: unknown): string[] => Array.isArray(raw)
  ? [...new Set(raw.filter((item): item is string => typeof item === 'string' && SCREENSHOT_HASH_PATTERN.test(item)))].slice(0, CATALOG_MAX_SCREENSHOTS)
  : [];

const parsePermissions = (raw: unknown): CustomAppPermission[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const known = CUSTOM_APP_PERMISSIONS.filter((permission) => raw.includes(permission));
  // 申请了但一个都不认识（后端比这份构建新）：按不知道处理，不能显示成没有申请
  return known.length || !raw.length ? known : undefined;
};

function parseEntry(raw: unknown, contentFlags: CustomAppContentFlag[]): CustomAppCatalogEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const { fingerprint, appId, zipBytes, approvedAt } = item;
  if (typeof fingerprint !== 'string' || !FINGERPRINT_PATTERN.test(fingerprint)) return null;
  if (typeof appId !== 'string' || !APP_ID_PATTERN.test(appId)) return null;
  if (typeof zipBytes !== 'number' || !Number.isInteger(zipBytes) || zipBytes < 0 || zipBytes > PACKAGE_MAX_BYTES) return null;
  if (typeof approvedAt !== 'number' || !Number.isFinite(approvedAt)) return null;
  const text: Partial<Record<keyof typeof TEXT_LIMITS, string>> = {};
  for (const [field, max] of Object.entries(TEXT_LIMITS) as [keyof typeof TEXT_LIMITS, number][]) {
    const value = item[field] ?? (field === 'description' ? '' : undefined);
    if (typeof value !== 'string') return null;
    text[field] = cut(value.trim(), max);
  }
  if (!text.name || !text.version || !text.author) return null;
  return { fingerprint, appId, name: text.name, version: text.version, author: text.author, description: text.description ?? '', zipBytes, approvedAt, screenshots: parseScreenshots(item.screenshots), contentFlags,
    // 附加内容，缺了、类型不对都只当没有
    updateNotes: typeof item.updateNotes === 'string' ? cut(item.updateNotes.trim(), UPDATE_NOTES_MAX) || undefined : undefined,
    permissions: parsePermissions(item.permissions),
    requiredPermissions: parsePermissions(item.requiredPermissions),
    authorKey: typeof item.authorKey === 'string' && AUTHOR_KEY_PATTERN.test(item.authorKey) ? item.authorKey : undefined };
}

/** restrictedApps 里的一条：标签取自条目，一个认得的都没有就整条不要（说不清它该不该在 iOS 包里出现）。 */
function parseRestrictedEntry(raw: unknown): CustomAppCatalogEntry | null {
  const flags = raw && typeof raw === 'object' ? normalizeCustomAppContentFlags((raw as Record<string, unknown>).contentFlags) : null;
  return flags?.length ? parseEntry(raw, flags) : null;
}

/**
 * 读目录：格式不对返回 null，条目不合规的丢掉。
 * 无标的在 apps，带标的在 restrictedApps（不认识这个键的旧客户端就看不到带标的）；旧目录没有 restrictedApps 当它是空的。
 * 两边合起来，同一个 App 有几个过审版本时只留最新通过的那个，免得列表里出现两行同名的；按通过时间新的在前。
 */
export function parseCustomAppCatalog(raw: unknown): CustomAppCatalog | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { v, apps, restrictedApps } = raw as Record<string, unknown>;
  if (v !== 1 || !Array.isArray(apps)) return null;
  const entries = [
    ...apps.map((item) => parseEntry(item, [])),
    ...(Array.isArray(restrictedApps) ? restrictedApps.map(parseRestrictedEntry) : []),
  ];
  const latest = new Map<string, CustomAppCatalogEntry>();
  for (const entry of entries) {
    if (!entry) continue;
    const kept = latest.get(entry.appId);
    if (!kept || entry.approvedAt > kept.approvedAt) latest.set(entry.appId, entry);
  }
  return { v: 1, apps: [...latest.values()].sort((a, b) => b.approvedAt - a.approvedAt).slice(0, CATALOG_MAX_APPS) };
}

/** 存进本机时照接口的样子分开放，读回来走同一个解析，标签不丢。 */
const toStored = (catalog: CustomAppCatalog) => ({
  v: 1,
  apps: catalog.apps.filter((entry) => entry.contentFlags.length === 0),
  restrictedApps: catalog.apps.filter((entry) => entry.contentFlags.length > 0),
});

/** 本机存的那份；没有或读不出来时是 null。读出来照样再过一遍。 */
export function readStoredCustomAppCatalog(): CustomAppCatalog | null {
  try {
    return parseCustomAppCatalog(JSON.parse(localStorage.getItem(CUSTOM_APP_CATALOG_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

/**
 * 拉一次目录，成功就存进本机。失败、格式不对返回 null，本机那份不动。
 * 服务器回 304（目录没变）时用本机那份。App Store 构建不带自定义 App，不发请求。
 */
export async function fetchCustomAppCatalog(): Promise<CustomAppCatalog | null> {
  if (!packageHas('customApps')) return null;
  try {
    const response = await fetch(`${CUSTOM_APP_REVIEW_URL}/catalog`, {
      // 每次找服务器确认有没有变，没变不整份重下
      cache: 'no-cache',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      // 拉不到由应用市场自己写明，不进全局的报错提示
      __sullyHandlesFailure: true,
    } as RequestInit);
    if (response.status === 304) return readStoredCustomAppCatalog();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const catalog = parseCustomAppCatalog(await response.json());
    if (!catalog) console.warn('[customApps] 应用市场目录格式不对');
    else {
      try { localStorage.setItem(CUSTOM_APP_CATALOG_KEY, JSON.stringify(toStored(catalog))); } catch { /* 存不下只是断网时没得看 */ }
    }
    return catalog;
  } catch (error) {
    console.warn('[customApps] 拉取应用市场目录失败', error);
    return null;
  }
}

/** 目录里一个 App 的图标。没有图标时后端回 404，由界面换成名字首字。 */
export const customAppCatalogIconUrl = (fingerprint: string): string => `${CUSTOM_APP_REVIEW_URL}/icons/${fingerprint}`;

/** 目录里一张截图。 */
export const customAppCatalogScreenshotUrl = (sha256: string): string => `${CUSTOM_APP_REVIEW_URL}/screenshots/${sha256}`;

export type CustomAppCatalogInstallState = 'install' | 'installed' | 'update';

/** 本机的版本号比目录里的新：逐段比数字，段里没有数字的按 0。 */
const isNewerVersion = (local: string, listed: string): boolean => {
  const parts = (version: string) => version.split('.').map((part) => Number(/\d+/.exec(part)?.[0] ?? 0));
  const [a, b] = [parts(local), parts(listed)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
};

/**
 * 目录里的 App 和本机装的对一下：同标识没装是 install，装的就是这个包是 installed，否则是 update。
 * 本机那个还没算过指纹（刚恢复备份）时按版本号比。本机的版本号更新时（作者自己在用还没过审的新版）不算有更新，免得点一下装回旧版；
 * 本机那个是这台设备不能运行的未审版（iOS 包）时照样算有更新，否则没有办法换成过审的。
 */
export function customAppCatalogInstallState(entry: CustomAppCatalogEntry, installed: readonly (Pick<CustomAppSummary, 'id' | 'fingerprint' | 'version'> & Partial<Pick<CustomAppSummary, 'source'>>)[]): CustomAppCatalogInstallState {
  const app = installed.find((item) => item.id === entry.appId);
  if (!app) return 'install';
  if (app.fingerprint === entry.fingerprint) return 'installed';
  if (isNewerVersion(app.version, entry.version) && (app.source === 'reviewed' || packageHas('unreviewedCustomApps'))) return 'installed';
  return app.fingerprint === undefined && app.version === entry.version ? 'installed' : 'update';
}

/** 市场里的搜索：按名字、作者、简介匹配。 */
export const searchCustomAppCatalog = (entries: readonly CustomAppCatalogEntry[], query: string): CustomAppCatalogEntry[] =>
  entries.filter((entry) => matchesSearch(`${entry.name} ${entry.author} ${entry.description}`, query));

/** 同一作者的其他 App。没有作者编号时是空的，不退回按署名比：冒用署名的会被归到一起。 */
export const customAppsBySameAuthor = (entries: readonly CustomAppCatalogEntry[], entry: CustomAppCatalogEntry): CustomAppCatalogEntry[] =>
  entry.authorKey === undefined ? [] : entries.filter((item) => item.authorKey === entry.authorKey && item.appId !== entry.appId);
