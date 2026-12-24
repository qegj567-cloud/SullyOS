// 恢复备份、迁入为独立用户时，custom_apps 的每一行入库前都过这一遍。设计见 docs/custom-apps.md「数据」。
// 备份文件可能是别人给的，行里写的授权、次数上限和来源都只是文件里的字，不能当作本机用户在安装页和应用管理里给过的。
import { validateManifest } from './manifest';
import { keepCustomAppSecrets } from './network';
import {
  CUSTOM_APP_API_VERSION,
  MEMORY_RECALL_PER_DAY_STEPS,
  MODEL_KIND_LIMITS,
  WRITE_AUTO_PER_DAY_STEPS,
  clampCustomAppQuota,
} from './limits';
import type { CustomAppGrants, CustomAppModelLimits, CustomAppWriteEffect, InstalledCustomApp } from './types';

/** 每个上限的档位：对话、识图、语音合成各三个，加上召回记忆和自动写入的每日上限。 */
const LIMIT_STEPS = Object.fromEntries([
  ...Object.values(MODEL_KIND_LIMITS).flatMap((limits) => Object.values(limits).map(({ field, steps }) => [field, steps])),
  ['recallPerDay', MEMORY_RECALL_PER_DAY_STEPS],
  ['autoWritePerDay', WRITE_AUTO_PER_DAY_STEPS],
]) as Record<keyof CustomAppModelLimits, number[]>;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** 夹到档位首尾之间；不是有限数字的项去掉，用回默认值。 */
function clampModelLimits(raw: Record<string, unknown>): CustomAppModelLimits {
  const limits: CustomAppModelLimits = {};
  for (const [key, steps] of Object.entries(LIMIT_STEPS) as [keyof CustomAppModelLimits, number[]][]) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) limits[key] = Math.round(Math.min(steps[steps.length - 1], Math.max(steps[0], value)));
  }
  return limits;
}

/**
 * 只留认得的字段：名单只收文字数组，用户资料只收布尔值。
 * 调模型的逐次询问只能在应用管理里关、写入的不再询问、识图和语音合成的不再提醒、同意过连接的主机只能在确认框里点，备份里的这几项证明不了是本机用户给的，不带过来。
 * 「供角色使用」的两份开关照按角色的授权保留：恢复后的 App 先记成未审，状态不会进提示词，带进去的只有安装页上看得到的固定文字。
 */
function cleanGrants(raw: Record<string, unknown>): CustomAppGrants {
  const grants: CustomAppGrants = {};
  for (const key of ['characters', 'chatRead', 'memoryRecall', 'calendarRead', 'shortcutCharacters', 'shortcutGroups'] as const) {
    const list = raw[key];
    if (Array.isArray(list)) grants[key] = list.filter((item): item is string => typeof item === 'string');
  }
  if (typeof raw.userProfile === 'boolean') grants.userProfile = raw.userProfile;
  return grants;
}

/** 要求的接口版本比这一版应用支持的高：不是文件坏了，换新版本应用能恢复，所以要告诉用户（docs/custom-apps.md「数据」）。 */
const outdatedAppName = (row: Record<string, unknown>): string | null => {
  const { api, name } = isRecord(row.manifest) ? row.manifest : {};
  if (typeof api !== 'number' || !Number.isInteger(api) || api <= CUSTOM_APP_API_VERSION) return null;
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 40) : String(row.id);
};

/**
 * 返回能入库的行，以及因为不合法被丢掉的 App 标识（调用方据此丢掉它们在 custom_app_data 里的数据）。
 * outdatedNames 是其中因为这一版应用太旧才丢掉的 App 名字，恢复完成后提示用户。
 * 连标识都没有的行直接丢，它也不可能有对得上的数据。
 */
export function sanitizeRestoredCustomApps(rows: readonly unknown[]): { apps: InstalledCustomApp[]; droppedIds: Set<string>; outdatedNames: string[] } {
  const apps: InstalledCustomApp[] = [];
  const droppedIds = new Set<string>();
  const outdatedNames: string[] = [];
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    // fingerprint 不往下带：文件里写的指纹可以随便填，留着就能让一个没审过的包冒充过审的那个
    const { grants, modelLimits, storageQuotaBytes, packageIcon, fullscreen, secretValues, fingerprint: _forged, ...rest } = row;
    const checked = validateManifest(row.manifest);
    if (!checked.ok || checked.manifest.id !== row.id || typeof row.code !== 'string' || typeof row.icon !== 'string') {
      droppedIds.add(row.id);
      const outdated = outdatedAppName(row);
      if (outdated) outdatedNames.push(outdated);
      console.warn(`[customApps] 恢复备份时未收入应用 ${row.id}：${!checked.ok ? checked.error : checked.manifest.id !== row.id ? '包标识与记录不一致' : '代码或图标缺失'}`);
      continue;
    }
    // 对得上登记的才留；空着的位置也留，不含密钥的备份恢复完要按位置把本机的填回来（utils/backupSecrets.ts）
    const secrets = keepCustomAppSecrets(secretValues, checked.manifest.secrets);
    apps.push({
      ...(rest as unknown as InstalledCustomApp),
      manifest: checked.manifest,
      // 这几项到处被当成固定类型直接用（留底图标会被放回 icon 再调字符串方法），类型不对的不带过来
      disabled: row.disabled === true,
      ...(typeof packageIcon === 'string' ? { packageIcon } : {}),
      ...(typeof fullscreen === 'boolean' ? { fullscreen } : {}),
      // 先记成未审；下次拉到审核名单时按重新算的指纹核对（docs/custom-apps.md「审核」），拉不到就一直按未审算
      source: 'file',
      ...(isRecord(grants) ? { grants: cleanGrants(grants) } : {}),
      ...(isRecord(modelLimits) ? { modelLimits: clampModelLimits(modelLimits) } : {}),
      ...(secrets ? { secretValues: secrets } : {}),
      ...(typeof storageQuotaBytes === 'number' ? { storageQuotaBytes: clampCustomAppQuota(storageQuotaBytes) } : {}),
    });
  }
  return { apps, droppedIds, outdatedNames };
}

/**
 * 媒体包给本机已装的 App 补图标：只在图标被文字包置空时补，用户后来换过的不动。图标算在包的指纹里：包里的图标（packageIcon ?? icon）变了，存着的指纹和核对结果都不作数，
 * 记回未审、丢掉指纹等下次拉到名单重新核对，写入的「不再询问」、识图和语音合成的「不再提醒」、同意过连接的主机跟着作废；没变的（补的是自己那张图）原样留着。
 */
export function mergeRestoredCustomAppIcon(existing: InstalledCustomApp, media: { icon: string; packageIcon?: unknown }): InstalledCustomApp {
  // 文字包恢复后又换过图标的，icon 有了，包里原图标的留底仍空着，单独补回
  const packageIcon = !existing.icon ? media.packageIcon : existing.packageIcon === '' ? media.packageIcon ?? media.icon : undefined;
  if (existing.icon && typeof packageIcon !== 'string') return existing;
  const next: InstalledCustomApp = { ...existing, icon: existing.icon || media.icon, ...(typeof packageIcon === 'string' ? { packageIcon } : {}) };
  if ((next.packageIcon ?? next.icon) === (existing.packageIcon ?? existing.icon)) return next;
  const { fingerprint: _stale, grants, ...rest } = next;
  const { writeNoAsk: _dropped, mediaNoAsk: _droppedMedia, networkHosts: _droppedHosts, ...keptGrants } = grants ?? {};
  return { ...rest, source: 'file', ...(grants ? { grants: keptGrants } : {}) };
}

type ReferenceRemap = (id: string) => string;

/** effect 的 id 是 [编号, 编号] 的 JSON（日度记忆是 [角色, 记忆]，哔哔评论是 [动态, 评论]），两段各自改。 */
const remapPair = (id: string, reference: ReferenceRemap): string | null => {
  let parsed: unknown;
  try { parsed = JSON.parse(id); } catch { return null; }
  if (!Array.isArray(parsed) || parsed.length !== 2 || !parsed.every((part) => typeof part === 'string')) return null;
  return JSON.stringify(parsed.map(reference));
};

/**
 * 迁入为独立用户时，写入记录里每种数据的编号怎么跟着改，和迁入时改那些数据本身用同一套规则（utils/independentUserRemap.ts）：
 * 私聊消息的编号是数字，迁入时不动；别的编号在原数据里都是引用字段，按引用字段改（实际换新的只有角色和记忆宫殿节点）。
 * 撤销会用到的新 kind 要在这里登记，restoredApps.test.ts 核对它和 writes.ts 的 EFFECT_DELETERS 一致。
 */
export const MIGRATED_EFFECT_IDS: Record<string, (id: string, reference: ReferenceRemap) => string | null> = {
  message: (id) => id,
  worldbook: (id, reference) => reference(id),
  memory: remapPair,
  // 记忆宫殿节点迁入时换新编号
  memory_node: (id, reference) => reference(id),
  bank_transaction: (id, reference) => reference(id),
  life_record: (id, reference) => reference(id),
  anniversary: (id, reference) => reference(id),
  friend_post: (id, reference) => reference(id),
  friend_comment: remapPair,
};

/**
 * 迁入为独立用户时改写入记录（这张表原样进出，不经通用改写）：角色编号和 effects 里的编号跟着数据一起换。
 * 有一条换不了（不认识的 kind、编号的形状不对），整笔记成不能撤销，effects 原样留着：
 * 拿旧编号去删会找不到数据，被当成已经删掉，记录显示撤销成功、数据其实还在。
 */
export function remapMigratedCustomAppWrites(rows: readonly unknown[], reference: ReferenceRemap): unknown[] {
  return rows.map((row) => {
    if (!isRecord(row)) return row;
    const next: Record<string, unknown> = { ...row };
    if (typeof row.characterId === 'string') next.characterId = reference(row.characterId);
    if (!Array.isArray(row.effects)) return next;
    const remapped = row.effects.map((effect: unknown) => {
      if (!isRecord(effect) || typeof effect.kind !== 'string' || typeof effect.id !== 'string') return null;
      const remap = Object.hasOwn(MIGRATED_EFFECT_IDS, effect.kind) ? MIGRATED_EFFECT_IDS[effect.kind] : undefined;
      const id = remap?.(effect.id, reference);
      return typeof id === 'string' ? { ...effect, id } as CustomAppWriteEffect : null;
    });
    if (remapped.every((effect) => effect !== null)) next.effects = remapped;
    else next.cannotUndo = true;
    return next;
  });
}
