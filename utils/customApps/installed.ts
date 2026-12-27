// 已安装自定义 App 的共享状态：桌面和应用管理读同一份列表，一处改了另一处立刻跟着变。设计见 docs/custom-apps.md。
//
// 列表项是摘要，不带代码：一个包的代码最多 20 MB，不能让所有包常驻内存。运行、查看源码时按标识单独读整行。
// 第一次有人订阅时才读库（docs/performance.md「启动」）；之后的增删改写库成功后直接改内存里的列表，不再整表重读。
// 每个页面会话固定属于一个用户空间，切换空间和恢复备份都会整页重载（docs/user-spaces.md「实现边界」），
// 所以模块级的列表不会带着上一个空间的数据。
import { useSyncExternalStore } from 'react';
import { DB } from '../db';
import { packageHas } from '../iosPackage';
import { runExclusive } from '../webLock';
import { PACKAGE_ICON_MAX_BYTES, STORAGE_DEFAULT_QUOTA_BYTES, clampCustomAppQuota } from './limits';
import { CUSTOM_APP_RESTRICTED_MESSAGE, CUSTOM_APP_UNSUPPORTED_MESSAGE, customAppFingerprint, customAppReviewStatus, type CustomAppReviewList, type CustomAppReviewStatus } from './review';
import { fetchCustomAppReviewList, loadCustomAppReviewListForLaunch, readStoredCustomAppReviewList } from './reviewList';
import { asUnreviewedCustomApp, carryCustomAppGrants, restoreHeldGrants, withEditedGrants, withHeldGrants, type CustomAppGrantsOutcome } from './grantCarry';
import { editCustomAppSecret } from './grantEdits';
import { customAppSecretKey, keepCustomAppSecrets } from './network';
import type { CustomAppGrants, CustomAppHeldGrants, CustomAppManifest, CustomAppModelLimits, CustomAppNetworkSecret, CustomAppPackage, InstalledCustomApp } from './types';

export interface CustomAppSummary {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  icon: string;
  /** 用户换过图标，可以恢复成包里的。 */
  iconCustomized: boolean;
  source: InstalledCustomApp['source'];
  /** 存着的包指纹；还没算过（比如刚恢复备份）时没有。 */
  fingerprint?: string;
  disabled: boolean;
  installedAt: number;
  updatedAt: number;
  /** 生效的配额：没单独调过就是默认值。 */
  storageQuotaBytes: number;
  permissions: CustomAppManifest['permissions'];
  /** 包里标成必需的权限；没标就是空数组。 */
  requiredPermissions: CustomAppManifest['permissions'];
  modelPurposes: CustomAppManifest['modelPurposes'];
  /** 写入入口；没申请写入就是空数组。 */
  writePurposes: NonNullable<CustomAppManifest['writePurposes']>;
  /** HTML 卡片里允许的外部图片地址；没登记就是空数组。 */
  imageUrls: NonNullable<CustomAppManifest['imageUrls']>;
  /** 包自带的桌面组件（连同模板）；没登记就是空数组。模板每个不超过十几 KB，留在摘要里给桌面和组件库用。 */
  widgets: NonNullable<CustomAppManifest['widgets']>;
  /** 登记的联网请求；没登记就是空数组。 */
  requests: NonNullable<CustomAppManifest['requests']>;
  /** 登记的密钥，filled 是用户填过没有。值不进摘要。 */
  secrets: (CustomAppNetworkSecret & { filled: boolean })[];
  /** 供聊天里的角色发起的快捷方式；没登记就是空数组。 */
  shortcuts: NonNullable<CustomAppManifest['shortcuts']>;
  /** app.js 的 UTF-8 字节数。 */
  codeBytes: number;
  /** 已经给出的授权；一项都没给过时是空对象。 */
  grants: CustomAppGrants;
  /** 更新后没能自动沿用、等用户决定的授权。能不能提供给用户用 grantCarry.ts 的 heldGrantsOffer 判断。 */
  heldGrants?: CustomAppHeldGrants;
  /** 用户调过的调模型上限；没调过的项不在里面。 */
  modelLimits: CustomAppModelLimits;
}

export interface InstalledCustomAppsSnapshot {
  apps: CustomAppSummary[];
  /** 第一次读库完成之前是 false，这时 apps 是空数组，不代表没装。 */
  loaded: boolean;
}

/** UTF-8 字节数。代码可能有几十 MB，逐个数码元，不另外编码出一份。 */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { bytes += 4; i++; } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

const toSummary = (app: InstalledCustomApp): CustomAppSummary => ({
  id: app.id,
  name: app.manifest.name,
  version: app.manifest.version,
  author: app.manifest.author,
  description: app.manifest.description,
  icon: app.icon,
  iconCustomized: app.packageIcon !== undefined,
  source: app.source,
  ...(app.fingerprint !== undefined ? { fingerprint: app.fingerprint } : {}),
  disabled: app.disabled,
  installedAt: app.installedAt,
  updatedAt: app.updatedAt,
  storageQuotaBytes: app.storageQuotaBytes ?? STORAGE_DEFAULT_QUOTA_BYTES,
  permissions: app.manifest.permissions,
  requiredPermissions: app.manifest.requiredPermissions ?? [],
  modelPurposes: app.manifest.modelPurposes,
  writePurposes: app.manifest.writePurposes ?? [],
  imageUrls: app.manifest.imageUrls ?? [],
  widgets: app.manifest.widgets ?? [],
  requests: app.manifest.requests ?? [],
  secrets: (app.manifest.secrets ?? []).map((secret) => ({ ...secret, filled: !!app.secretValues?.[customAppSecretKey(secret)] })),
  shortcuts: app.manifest.shortcuts ?? [],
  codeBytes: utf8Length(app.code),
  grants: app.grants ?? {},
  ...(app.heldGrants ? { heldGrants: app.heldGrants } : {}),
  modelLimits: app.modelLimits ?? {},
});

// 按安装时间排：桌面补位和应用管理的列表都是先装的在前。
const byInstalledAt = (a: CustomAppSummary, b: CustomAppSummary) => a.installedAt - b.installedAt || a.id.localeCompare(b.id);

let snapshot: InstalledCustomAppsSnapshot = { apps: [], loaded: false };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/**
 * 私聊提示词里的快捷方式清单或状态可能变了时发，detail 是开着开关的角色标识。
 * 主动消息的云端快照里烤着这两段，utils/amsgStateSync.ts 听到后重传（docs/custom-apps.md「供角色使用」）。
 */
export const CUSTOM_APP_PROMPT_CHANGED_EVENT = 'custom-app-prompt-changed';

function announcePromptChanged(apps: CustomAppSummary[]) {
  const characterIds = [...new Set(apps.flatMap((app) => app.grants.shortcutCharacters ?? []))];
  if (characterIds.length && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<string[]>(CUSTOM_APP_PROMPT_CHANGED_EVENT, { detail: characterIds }));
  }
}

/** 这个 App 写着的状态变了。 */
export const announceCustomAppStatusChanged = (id: string) => announcePromptChanged(snapshot.apps.filter((app) => app.id === id));

function publish(apps: CustomAppSummary[]) {
  const before = snapshot;
  snapshot = { apps: [...apps].sort(byInstalledAt), loaded: true };
  for (const listener of listeners) listener();
  // 改动前后的两份都算：关掉开关、卸载时只有改动前的那份还写着是哪些角色。第一次读库不算变化。
  if (before.loaded) announcePromptChanged([...before.apps, ...snapshot.apps].filter((app) => !(before.apps.includes(app) && snapshot.apps.includes(app))));
}

/** 读库一次；失败时清掉，下一个订阅者或动作再试。 */
function ensureLoaded(): Promise<void> {
  loading ??= DB.getCustomApps().then(
    (all) => publish(all.map(toSummary)),
    (error) => { loading = null; throw error; },
  );
  return loading;
}

/** 读出已安装列表（读过就直接给内存里的那份）。 */
export const loadInstalledCustomApps = (): Promise<CustomAppSummary[]> => ensureLoaded().then(() => snapshot.apps);

export function subscribeInstalledCustomApps(listener: () => void): () => void {
  listeners.add(listener);
  ensureLoaded().catch((error) => console.warn('[customApps] 读取已安装列表失败', error));
  return () => { listeners.delete(listener); };
}

export const getInstalledCustomAppsSnapshot = (): InstalledCustomAppsSnapshot => snapshot;

const noApps: InstalledCustomAppsSnapshot = { apps: [], loaded: false };
const emptySnapshot = () => noApps;
const skipSubscription = () => () => {};

export function useInstalledCustomApps(enabled = true): InstalledCustomAppsSnapshot {
  const getSnapshot = enabled ? getInstalledCustomAppsSnapshot : emptySnapshot;
  return useSyncExternalStore(enabled ? subscribeInstalledCustomApps : skipSubscription, getSnapshot, getSnapshot);
}

/**
 * 这个 App 现在打不打得开：没停用，iOS 包只运行过审的，App Store 构建一个都不运行（docs/ios-package.md）。
 * 桌面图标、桌面组件、应用管理的「打开」、私聊里的「打开」按钮、供角色使用共用这一道闸；撤销提示、带标版本这类再细的判断在运行页启动前做。
 */
export const canOpenCustomApp = (app: Pick<CustomAppSummary, 'disabled' | 'source'>): boolean =>
  packageHas('customApps') && !app.disabled && (app.source === 'reviewed' || packageHas('unreviewedCustomApps'));

/**
 * 桌面上一个 App 组件怎么画：App 装着、还登记着这个组件、能打开就画内容；停用了、这台设备上打不开（iOS 包里没过审、
 * 带敏感内容标签等）画占位，原位留着；App 不在了或不再登记这个组件就不画。网页版里审核被撤销的 App 照样打得开，组件照常画。
 */
export type CustomAppWidgetState = 'content' | 'disabled' | 'unavailable' | 'none';

export function customAppWidgetState(app: Pick<CustomAppSummary, 'disabled' | 'source' | 'widgets'> | undefined, widgetId: string): CustomAppWidgetState {
  if (!app || !app.widgets.some((widget) => widget.id === widgetId)) return 'none';
  if (app.disabled) return 'disabled';
  return canOpenCustomApp(app) ? 'content' : 'unavailable';
}

/** 占位上的那一行字。 */
export const CUSTOM_APP_WIDGET_PLACEHOLDER_TEXT: Record<'disabled' | 'unavailable', string> = {
  disabled: '应用已停用',
  unavailable: '应用不可用',
};

/**
 * 私聊里 App 写的一条消息下面要不要画「打开」按钮，origin 是消息上的来源标记（metadata.initiatedBy）。
 * 按它找已安装的 App 和入口：入口登记了 openButton、目标是私聊、App 现在打得开才画。卸载了、入口没了都不画。
 * 来源标记可能来自别人的备份，按不可信的形状检查。返回按钮要用的 App 标识、名字和那笔写入的编号；不画时是 null。
 */
export function customAppOpenButton(origin: unknown, apps: readonly CustomAppSummary[]): { appId: string; name: string; writeId: string } | null {
  if (typeof origin !== 'object' || origin === null) return null;
  const { appId, purposeId, writeId } = origin as Record<string, unknown>;
  if (typeof appId !== 'string' || typeof purposeId !== 'string' || typeof writeId !== 'string' || !writeId) return null;
  const app = apps.find((item) => item.id === appId);
  if (!app || !canOpenCustomApp(app)) return null;
  const purpose = app.writePurposes.find((item) => item.id === purposeId);
  if (purpose?.openButton !== true || (purpose.target !== 'chat.text' && purpose.target !== 'chat.html')) return null;
  return { appId, name: app.name, writeId };
}

/** 写库成功后把这一行换进列表（没有就加上）。 */
const replaceInList = (app: InstalledCustomApp) =>
  publish([...snapshot.apps.filter((item) => item.id !== app.id), toSummary(app)]);

/** 已装 App 的包指纹。用户换过图标的用包里原来那张（packageIcon）：换图标不改变它是不是过审的那个包。 */
export const installedCustomAppFingerprint = (app: InstalledCustomApp): Promise<string> =>
  customAppFingerprint({ manifest: app.manifest, code: app.code, icon: app.packageIcon ?? app.icon });

/**
 * 过审与否只看指纹在名单里的状态；没有名单当作没有任何过审的包。撤销的和没审过的一样按未审算。
 * 带敏感标签的在网页版与安卓包按过审算；iOS 包里记作未审：桌面不画、打不开，行和数据原样留着，备份导回网页版再按名单恢复。
 * 标签不存进已装记录，要显示时拿指纹对本机名单现查（docs/custom-apps.md）。
 */
export function reviewSourceOf(fingerprint: string, list: CustomAppReviewList | null): InstalledCustomApp['source'] {
  const status = list ? customAppReviewStatus(fingerprint, list) : 'none';
  return status === 'reviewed' || (status === 'restricted' && packageHas('restrictedCustomApps')) ? 'reviewed' : 'file';
}

// 改一行都是先读整行、改完再整行写回，几处同时改同一个 App 会互相盖掉（安装时刚好拉到新名单、整表核对就是这种），所以全部排队一个接一个做，别的标签页也算。
const inRowQueue = <T>(run: () => Promise<T>): Promise<T> => runExclusive('sully-custom-app-rows', run);

/** iOS 包拒装时抛出，message 可以直接给用户看。 */
export class CustomAppInstallRefusedError extends Error {}

/** 安装时用哪份名单。iOS 包只认这次新拉到的；更新带着授权的 App 和打开 App 一样，限时内拉到的用新的，否则用本机存的；其余用本机存的。 */
async function reviewListForInstall(id: string): Promise<CustomAppReviewList | null> {
  if (!packageHas('unreviewedCustomApps')) return fetchCustomAppReviewList();
  const existing = await DB.getCustomApp(id);
  return existing?.grants || existing?.heldGrants ? (await loadCustomAppReviewListForLaunch()).list : readStoredCustomAppReviewList();
}

/**
 * 安装。同标识已装着就是更新：保留安装时间、停用状态、配额（存储和调模型次数）、用户换的图标和全部数据，换掉包的内容。
 * 填过的密钥留下 id 和主机都没变的。给过的授权按 grantCarry.ts 沿用或留底，grantsOutcome 是结果。
 * 过没过审按这个包的指纹对名单定，不由调用方说了算（docs/custom-apps.md「审核」）。
 * iOS 包只装过审的包，装不了时抛出的报错可以直接给用户看。
 */
export async function installCustomApp(pkg: CustomAppPackage): Promise<InstalledCustomApp & { grantsOutcome: CustomAppGrantsOutcome }> {
  if (!packageHas('customApps')) throw new CustomAppInstallRefusedError(CUSTOM_APP_UNSUPPORTED_MESSAGE);
  const fingerprint = await customAppFingerprint(pkg);
  const id = pkg.manifest.id;
  const list = await reviewListForInstall(id);
  if (!packageHas('unreviewedCustomApps')) {
    // iOS 包只装过审的包（docs/ios-package.md，审核指南 4.7）。只认这次新拉到的名单：
    // 本机存的那份可能是撤销之前的，拿它放行等于让撤销的包还能装
    if (!list) throw new CustomAppInstallRefusedError('审核名单获取失败，请稍后再试');
    if (customAppReviewStatus(fingerprint, list) === 'restricted' && !packageHas('restrictedCustomApps')) throw new CustomAppInstallRefusedError(CUSTOM_APP_RESTRICTED_MESSAGE);
    if (reviewSourceOf(fingerprint, list) !== 'reviewed') throw new CustomAppInstallRefusedError('此版本仅支持安装通过审核的应用');
  }
  return inRowQueue(async () => {
    await ensureLoaded();
    const existing = await DB.getCustomApp(id);
    const now = Date.now();
    const secretValues = keepCustomAppSecrets(existing?.secretValues, pkg.manifest.secrets);
    const next = {
      id,
      manifest: pkg.manifest,
      code: pkg.code,
      icon: pkg.icon,
      source: reviewSourceOf(fingerprint, list),
      fingerprint,
      installedAt: existing?.installedAt ?? now,
      updatedAt: now,
      disabled: existing?.disabled ?? false,
      ...(existing?.storageQuotaBytes !== undefined ? { storageQuotaBytes: existing.storageQuotaBytes } : {}),
      ...(existing?.modelLimits !== undefined ? { modelLimits: existing.modelLimits } : {}),
      ...(existing?.fullscreen ? { fullscreen: true } : {}),
      ...(secretValues ? { secretValues } : {}),
      // 用户换过图标的继续显示他选的那张，新包的图标只换掉留底。
      ...(existing?.packageIcon !== undefined ? { icon: existing.icon, packageIcon: pkg.icon } : {}),
    };
    const { app, outcome } = existing
      ? carryCustomAppGrants({ ...existing, fingerprint: existing.fingerprint ?? await installedCustomAppFingerprint(existing) }, next, list)
      : { app: next, outcome: 'none' as const };
    await DB.saveCustomApp(app);
    replaceInList(app);
    return { ...app, grantsOutcome: outcome };
  });
}

/** 卸载：包和它的全部数据一起删。 */
export const uninstallCustomApp = (id: string): Promise<void> => inRowQueue(async () => {
  await ensureLoaded();
  await DB.deleteCustomApp(id);
  publish(snapshot.apps.filter((item) => item.id !== id));
});

/** 改已安装那一行的几个字段；这个 App 已经不在了就什么都不做。 */
const updateInstalled = (id: string, change: (app: InstalledCustomApp) => InstalledCustomApp): Promise<void> => inRowQueue(async () => {
  await ensureLoaded();
  const app = await DB.getCustomApp(id);
  if (!app) return;
  const next = change(app);
  await DB.saveCustomApp(next);
  replaceInList(next);
});

/** 界面和运行中的 App 手里拿着的是哪一版。 */
type CustomAppVersion = Pick<CustomAppSummary, 'id' | 'fingerprint'>;

/**
 * 改只对某一版包成立的东西：授权、留底、按登记主机填的密钥。别的标签页可能已经把它更新成另一个包，
 * 拿着旧版那一份写回去，等于把给旧包的授权交给新包。对不上就不写，把列表换成库里的，报错给发起的那一处。
 */
const updateSameVersion = (version: CustomAppVersion, change: (app: InstalledCustomApp) => InstalledCustomApp): Promise<void> => updateInstalled(version.id, (app) => {
  if (app.fingerprint === version.fingerprint) return change(app);
  replaceInList(app);
  // 运行中的 App 只收到短码，原因在这里留一份
  const error = new Error(`应用 ${version.id} 已在别处更新，未写入`);
  console.warn('[customApps]', error);
  throw error;
});

export const setCustomAppDisabled = (id: string, disabled: boolean): Promise<void> => updateInstalled(id, (app) => ({ ...app, disabled }));

// 和包里的图标同一个上限，按 base64 之后的长度算。
const USER_ICON_MAX_LENGTH = Math.ceil(PACKAGE_ICON_MAX_BYTES / 3) * 4 + 64;

/** 用户给 App 换图标。只收内嵌图片，和包里的图标一样只会进 <img src>。包里原来的图标在第一次换时留底。 */
export async function setCustomAppIcon(id: string, icon: string): Promise<void> {
  if (!icon.startsWith('data:image/')) throw new Error('请选择图片文件');
  if (icon.length > USER_ICON_MAX_LENGTH) throw new Error('图片过大，请选择较小的图片');
  await updateInstalled(id, (app) => ({ ...app, icon, packageIcon: app.packageIcon ?? app.icon }));
}

/** 恢复成包里的图标。 */
export const resetCustomAppIcon = (id: string): Promise<void> =>
  updateInstalled(id, ({ packageIcon, ...app }) => (packageIcon === undefined ? app : { ...app, icon: packageIcon }));

/** 配额夹在可调范围里，按整字节存。 */
export { clampCustomAppQuota };

export const setCustomAppQuota = (id: string, bytes: number): Promise<void> =>
  updateInstalled(id, (app) => ({ ...app, storageQuotaBytes: clampCustomAppQuota(bytes) }));

/**
 * 整份换掉授权记录。运行中的 App 新拿到授权、用户在权限页收回授权都走这里。
 * 库里这一行已经不是过审的（运行中被撤销了），运行页手里那份授权里的「不再询问」「不再提醒」和同意过连接的主机不写回去。留底跟着变，见 grantCarry.ts。
 */
export const setCustomAppGrants = (version: CustomAppVersion, grants: CustomAppGrants): Promise<void> =>
  updateSameVersion(version, (app) => withEditedGrants(app, grants));

/**
 * 用户点了「沿用上次的授权」。返回恢复之后的整份授权；没有恢复返回 null：
 * 名单刚确认这个包是另一位作者的（列表随之刷新，那一块不再显示），或者这个 App 已经不在了。
 */
export async function restoreHeldCustomAppGrants(version: CustomAppVersion): Promise<CustomAppGrants | null> {
  let grants: CustomAppGrants | null = null;
  await updateSameVersion(version, (app) => {
    const next = restoreHeldGrants(app, readStoredCustomAppReviewList());
    if (next) grants = next.grants ?? {};
    return next ?? app;
  });
  return grants;
}

/** 用户不沿用上次的授权，留底删掉；以后用到时照常问。 */
export const discardHeldCustomAppGrants = (version: CustomAppVersion): Promise<void> => updateSameVersion(version, (app) => withHeldGrants(app, undefined));

/** 用户给这个 App 填的密钥，只给宿主发请求用，不能交给界面以外的任何地方。 */
export const readCustomAppSecrets = async (id: string): Promise<Record<string, string>> => (await DB.getCustomApp(id))?.secretValues ?? {};

/** 改一把密钥，给空的就是删掉。包里没登记这把就什么都不做。用户看着旧版登记的主机填的，不能存到新版改绑的主机名下。 */
export const setCustomAppSecret = (version: CustomAppVersion, secretId: string, value: string): Promise<void> =>
  updateSameVersion(version, (app) => {
    const secret = app.manifest.secrets?.find((item) => item.id === secretId);
    return secret ? { ...app, secretValues: editCustomAppSecret(app.secretValues, secret, value) } : app;
  });

export const setCustomAppModelLimits = (id: string, modelLimits: CustomAppModelLimits): Promise<void> =>
  updateInstalled(id, (app) => ({ ...app, modelLimits }));

export const setCustomAppFullscreen = (id: string, fullscreen: boolean): Promise<void> => updateInstalled(id, (app) => ({ ...app, fullscreen }));

/** 清空这个 App 自己存的数据，包和设置不动。摘要里不含用量，列表不变，显示用量的地方自己重读。 */
export async function clearCustomAppData(id: string): Promise<void> {
  await DB.clearCustomAppData(id);
  announceCustomAppStatusChanged(id);
}

export interface CustomAppReviewResult {
  app: InstalledCustomApp;
  fingerprint: string;
  status: CustomAppReviewStatus;
  /** 这次核对让来源变了：up 升为过审，down 降回未审。 */
  changed?: 'up' | 'down';
}

/**
 * 拿包的指纹对名单，把结果记进 source（docs/custom-apps.md「审核」）。没算过指纹的顺手算好存下。
 * 降回未审时写入的「不再询问」、识图和语音合成的「不再提醒」、同意过连接的主机整份作废。这个 App 已经不在了返回 null。
 */
export const applyCustomAppReview = (id: string, list: CustomAppReviewList | null): Promise<CustomAppReviewResult | null> =>
  inRowQueue(async () => {
    await ensureLoaded();
    const app = await DB.getCustomApp(id);
    if (!app) return null;
    const fingerprint = app.fingerprint ?? await installedCustomAppFingerprint(app);
    const status: CustomAppReviewStatus = list ? customAppReviewStatus(fingerprint, list) : 'none';
    const source = reviewSourceOf(fingerprint, list);
    if (source === app.source && fingerprint === app.fingerprint) {
      // 别的标签页更新过它：这里的列表还是旧版，跟上
      if (snapshot.apps.find((item) => item.id === id)?.fingerprint !== fingerprint) replaceInList(app);
      return { app, fingerprint, status };
    }
    const checked: InstalledCustomApp = { ...app, fingerprint, source };
    const next = source === 'file' ? asUnreviewedCustomApp(checked) : checked;
    await DB.saveCustomApp(next);
    replaceInList(next);
    return { app: next, fingerprint, status, ...(source !== app.source ? { changed: source === 'reviewed' ? 'up' as const : 'down' as const } : {}) };
  });
