// 恢复备份、迁入为独立用户时，custom_apps 的每一行入库前都过这一遍。设计见 docs/custom-apps.md「数据」。
// 备份文件可能是别人给的，行里写的授权、次数上限和来源都只是文件里的字，不能当作本机用户在安装页和应用管理里给过的。
import { validateManifest } from './manifest';
import {
  MEMORY_RECALL_PER_DAY_STEPS,
  MODEL_AUTO_PER_DAY_STEPS,
  MODEL_USER_PER_DAY_STEPS,
  MODEL_USER_PER_MINUTE_STEPS,
  WRITE_AUTO_PER_DAY_STEPS,
  clampCustomAppQuota,
} from './limits';
import type { CustomAppGrants, CustomAppModelLimits, CustomAppWriteEffect, InstalledCustomApp } from './types';

const LIMIT_STEPS: Record<keyof CustomAppModelLimits, number[]> = {
  autoPerDay: MODEL_AUTO_PER_DAY_STEPS,
  userPerDay: MODEL_USER_PER_DAY_STEPS,
  userPerMinute: MODEL_USER_PER_MINUTE_STEPS,
  recallPerDay: MEMORY_RECALL_PER_DAY_STEPS,
  autoWritePerDay: WRITE_AUTO_PER_DAY_STEPS,
};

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
 * 调模型的逐次询问只能在应用管理里关、写入的不再询问只能在确认框里勾，备份里的这两项证明不了是本机用户给的，不带过来。
 */
function cleanGrants(raw: Record<string, unknown>): CustomAppGrants {
  const grants: CustomAppGrants = {};
  for (const key of ['characters', 'chatRead', 'memoryRecall'] as const) {
    const list = raw[key];
    if (Array.isArray(list)) grants[key] = list.filter((item): item is string => typeof item === 'string');
  }
  if (typeof raw.userProfile === 'boolean') grants.userProfile = raw.userProfile;
  return grants;
}

/**
 * 返回能入库的行，以及因为不合法被丢掉的 App 标识（调用方据此丢掉它们在 custom_app_data 里的数据）。
 * 连标识都没有的行直接丢，它也不可能有对得上的数据。
 */
export function sanitizeRestoredCustomApps(rows: readonly unknown[]): { apps: InstalledCustomApp[]; droppedIds: Set<string> } {
  const apps: InstalledCustomApp[] = [];
  const droppedIds = new Set<string>();
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    const { grants, modelLimits, storageQuotaBytes, packageIcon, fullscreen, ...rest } = row;
    const checked = validateManifest(row.manifest);
    if (!checked.ok || checked.manifest.id !== row.id || typeof row.code !== 'string' || typeof row.icon !== 'string') {
      droppedIds.add(row.id);
      continue;
    }
    apps.push({
      ...(rest as unknown as InstalledCustomApp),
      manifest: checked.manifest,
      // 这几项到处被当成固定类型直接用（留底图标会被放回 icon 再调字符串方法），类型不对的不带过来
      disabled: row.disabled === true,
      ...(typeof packageIcon === 'string' ? { packageIcon } : {}),
      ...(typeof fullscreen === 'boolean' ? { fullscreen } : {}),
      // shortcut: 过审来源在本机还没法重新核验（没有分享码和审核库），一律记成文件导入；有了审核库后改成恢复时按包重新核验
      source: 'file',
      ...(isRecord(grants) ? { grants: cleanGrants(grants) } : {}),
      ...(isRecord(modelLimits) ? { modelLimits: clampModelLimits(modelLimits) } : {}),
      ...(typeof storageQuotaBytes === 'number' ? { storageQuotaBytes: clampCustomAppQuota(storageQuotaBytes) } : {}),
    });
  }
  return { apps, droppedIds };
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
