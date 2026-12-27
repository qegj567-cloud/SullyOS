// 更新 App 时，用户之前给过的授权怎么办：哪些还作数、自动沿用还是留底等用户点一次、留底什么时候没。
// 只有纯函数，读写库在 installed.ts。设计见 docs/custom-apps.md「更新后的授权」。
import { parseWriteNoAsk, revokeCustomAppCharacter } from './grantEdits';
import { networkHost } from './network';
import { canonicalJson, customAppAuthorRelation, customAppReviewStatus, type CustomAppReviewList } from './review';
import { modelPurposeKind, type CustomAppGrants, type CustomAppHeldGrants, type CustomAppManifest, type CustomAppPermission, type CustomAppShortcutScene, type InstalledCustomApp } from './types';

type GrantField = keyof CustomAppGrants;

// ─── 用户当时同意的是什么 ───

/** 这项授权放行的、不会再问用户的全部东西，每样一条文字。包里没有申请对应的东西就是空的。 */
type Scope = (manifest: CustomAppManifest, item: string) => string[];

const needs = (...permissions: CustomAppPermission[]): Scope => (manifest) =>
  (permissions.every((permission) => manifest.permissions.includes(permission)) ? [permissions.join('+')] : []);

/** 分角色记的「不再询问」要新包仍然申请挑角色才用得上。 */
const canReach = (manifest: CustomAppManifest, key: string) => parseWriteNoAsk(key).characterId === undefined || manifest.permissions.includes('characters');

/** 开了「供角色使用」的聊天里会多出来的东西：支持这个场合的快捷方式，和 App 写的状态。别的场合支持不支持不影响这个聊天，不比。 */
const shownInChat = (scene: CustomAppShortcutScene): Scope => (manifest) => [
  ...(manifest.shortcuts ?? []).filter((shortcut) => shortcut.scenes.includes(scene)).map(({ scenes: _scenes, ...shortcut }) => canonicalJson(shortcut)),
  ...(manifest.permissions.includes('status') ? ['status'] : []),
];

/**
 * 每一项授权各自放行了什么。更新后还作不作数只按这张表比，授权的种类有增加就在这里补一行（不补编译不过）。
 * App 改名、换图标不影响：不多放行任何东西，作者由登记确认。
 * 入口、用途、请求和快捷方式按整条登记比：文案、触发方式、目标、身份、地址里任何一处变了，用户当时看到的就不是它。
 */
const GRANT_SCOPES: Record<GrantField, Scope> = {
  characters: needs('characters'),
  userProfile: needs('user.profile'),
  chatRead: needs('characters', 'chat.read'),
  memoryRecall: needs('characters', 'memory.recall'),
  calendarRead: needs('characters', 'calendar.read'),
  // 关掉「每次询问」放行的是全部对话用途
  modelNoAsk: (manifest) => manifest.modelPurposes.filter((purpose) => modelPurposeKind(purpose) === 'chat').map(canonicalJson),
  mediaNoAsk: (manifest, key) => (canReach(manifest, key) ? manifest.modelPurposes.filter((purpose) => purpose.id === parseWriteNoAsk(key).purposeId).map(canonicalJson) : []),
  // 卡片能加载的外部图片也在放行的范围里，每个地址算一样：不再询问之后，用户看不到新登记的地址
  writeNoAsk: (manifest, key) => {
    const purpose = manifest.writePurposes?.find((item) => item.id === parseWriteNoAsk(key).purposeId);
    if (!purpose || !canReach(manifest, key)) return [];
    return [canonicalJson(purpose), ...(purpose.target === 'chat.html' ? manifest.imageUrls ?? [] : [])];
  },
  // 同意过主机之后，发往它的不带填值的请求不再询问
  networkHosts: (manifest, host) => (manifest.requests ?? []).filter((request) => networkHost(request.url) === host).map(canonicalJson),
  shortcutCharacters: (manifest, id) => (needs('characters')(manifest, id).length ? shownInChat('chat.private')(manifest, id) : []),
  shortcutGroups: shownInChat('group.groupChat'),
};
const GRANT_FIELDS = Object.keys(GRANT_SCOPES) as GrantField[];

/** 逐项筛一遍授权记录。返回的只有真给过的：空名单、false 都去掉。 */
function filterGrants(grants: CustomAppGrants | undefined, keep: (field: GrantField, item: string) => boolean): CustomAppGrants {
  const kept: Record<string, string[] | true> = {};
  for (const field of GRANT_FIELDS) {
    const value = grants?.[field];
    if (Array.isArray(value)) {
      const items = value.filter((item) => keep(field, item));
      if (items.length) kept[field] = items;
    } else if (value === true && keep(field, '')) kept[field] = true;
  }
  return kept as CustomAppGrants;
}

const isEmpty = (grants: CustomAppGrants) => Object.keys(grants).length === 0;

const mergeGrants = (a: CustomAppGrants | undefined, b: CustomAppGrants): CustomAppGrants => {
  const merged: Record<string, unknown> = { ...a };
  for (const field of GRANT_FIELDS) {
    const [mine, theirs] = [a?.[field], b[field]];
    if (Array.isArray(theirs)) merged[field] = [...new Set([...(Array.isArray(mine) ? mine : []), ...theirs])];
    else if (theirs) merged[field] = true;
  }
  return merged as CustomAppGrants;
};

/**
 * 换成新包之后还作数的授权：新包仍然申请，而且它现在放行的每一样，用户当时都同意过。
 * 少了几样照样算（范围只会更小），多了或改了一样就不算，下次用到重新问。changed：有这样被去掉的。
 */
export function grantsStillAgreed(grants: CustomAppGrants | undefined, from: CustomAppManifest, to: CustomAppManifest): { grants: CustomAppGrants; changed: boolean } {
  let changed = false;
  const kept = filterGrants(grants, (field, item) => {
    const now = GRANT_SCOPES[field](to, item);
    if (!now.length) return false;
    const agreed = GRANT_SCOPES[field](from, item);
    const same = now.every((entry) => agreed.includes(entry));
    if (!same) changed = true;
    return same;
  });
  return { grants: kept, changed };
}

// ─── 未审的 App 不留的几项 ───

/** 写入的「不再询问」、识图和语音合成的「不再提醒」、同意过连接的主机只有过审的 App 才认；App 不是过审的就不留这几项，以后重新过审也不恢复。 */
export const withoutReviewedGrants = ({ writeNoAsk: _write, mediaNoAsk: _media, networkHosts: _hosts, ...rest }: CustomAppGrants): CustomAppGrants => rest;

/** 把留底换成这一份；空的就整个去掉。 */
export function withHeldGrants(app: InstalledCustomApp, held: CustomAppHeldGrants | undefined): InstalledCustomApp {
  const { heldGrants: _old, ...rest } = app;
  return held && !isEmpty(held.grants) ? { ...rest, heldGrants: held } : rest;
}

/** 记成未审，给过的授权和留底里只给过审 App 的几项一起去掉。 */
export const asUnreviewedCustomApp = (app: InstalledCustomApp): InstalledCustomApp => withHeldGrants(
  { ...app, source: 'file', ...(app.grants ? { grants: withoutReviewedGrants(app.grants) } : {}) },
  app.heldGrants && { ...app.heldGrants, grants: withoutReviewedGrants(app.heldGrants.grants) },
);

// ─── 留底 ───

/**
 * 能让用户「沿用上次的授权」的那一份；没有留底，或者名单确认其中有给另一位作者的包的，返回 null。
 * authorConfirmed：名单确认全部是给同一位作者的包的。不能确认时照样可以沿用，由用户决定，界面上写明。
 */
export function heldGrantsOffer(app: Pick<InstalledCustomApp, 'fingerprint' | 'heldGrants'>, list: CustomAppReviewList | null): { grants: CustomAppGrants; authorConfirmed: boolean } | null {
  const { fingerprint, heldGrants: held } = app;
  if (!held) return null;
  const relations = held.from.map((given) => (fingerprint ? customAppAuthorRelation(given, fingerprint, list) : 'unknown'));
  return relations.includes('different') ? null : { grants: held.grants, authorConfirmed: relations.every((relation) => relation === 'same') };
}

/** 用户点了「沿用上次的授权」：并进现在的授权，留底用完就没了。留底已经不能提供（名单刚确认是另一位作者的）时返回 null。 */
export function restoreHeldGrants(app: InstalledCustomApp, list: CustomAppReviewList | null): InstalledCustomApp | null {
  if (!app.heldGrants) return app;
  const offer = heldGrantsOffer(app, list);
  return offer && withHeldGrants({ ...app, grants: mergeGrants(app.grants, offer.grants) }, undefined);
}

/**
 * 改授权记录，留底跟着变：已经重新给了的不再列；刚收回的角色，留底里它名下的也去掉，不然点一次沿用又回来了。
 */
export function withEditedGrants(app: InstalledCustomApp, edited: CustomAppGrants): InstalledCustomApp {
  const grants = app.source === 'reviewed' ? edited : withoutReviewedGrants(edited);
  const next = { ...app, grants };
  if (!app.heldGrants) return next;
  const held = (app.grants?.characters ?? []).filter((id) => !grants.characters?.includes(id)).reduce(revokeCustomAppCharacter, app.heldGrants.grants);
  const given = (field: GrantField, item: string) => {
    const value = grants[field];
    return Array.isArray(value) ? value.includes(item) : value === true;
  };
  return withHeldGrants(next, { ...app.heldGrants, grants: filterGrants(held, (field, item) => !given(field, item)) });
}

// ─── 更新 ───

const passedReview = (fingerprint: string, list: CustomAppReviewList | null): boolean =>
  !!list && ['reviewed', 'restricted'].includes(customAppReviewStatus(fingerprint, list));

/** 新包能不能直接沿用旧包的授权：就是同一个包，或者两版都过审（没被撤销）、登记的是同一位作者。 */
const isVerifiedUpdate = (from: string, to: string, list: CustomAppReviewList | null): boolean =>
  from === to || (passedReview(from, list) && passedReview(to, list) && customAppAuthorRelation(from, to, list) === 'same');

/**
 * 这次更新里，旧版给过的授权怎么了：none 旧版没有授权；kept 全部沿用；partial 沿用了，但有几项的内容变了要重新问；
 * held 留底等用户点一次；reset 没有沿用也没有留底。
 */
export type CustomAppGrantsOutcome = 'none' | 'kept' | 'partial' | 'held' | 'reset';

/**
 * 更新时的授权。existing 是装着的那一行（指纹要已经算好），next 是换好新包、还没带授权的那一行。
 * 留底总是相对现在装着的包：每次更新都再筛一遍，中间某一版改过的入口，以后改回来也不恢复。
 */
export function carryCustomAppGrants(existing: InstalledCustomApp & { fingerprint: string }, next: InstalledCustomApp & { fingerprint: string }, list: CustomAppReviewList | null): { app: InstalledCustomApp; outcome: CustomAppGrantsOutcome } {
  // 名单里旧版已经不算过审，本机那一行可能还没来得及降级：先照降级办，结果不能取决于核对和更新谁先跑
  const old = passedReview(existing.fingerprint, list) ? existing : asUnreviewedCustomApp(existing);
  const agreed = grantsStillAgreed(old.grants, existing.manifest, next.manifest);
  const verified = isVerifiedUpdate(existing.fingerprint, next.fingerprint, list);
  // 留底里有给另一位作者的，就到此为止，不跟着现在这位作者的更新往下传
  const before = heldGrantsOffer(old, list) ? old.heldGrants : undefined;
  let held = before && { ...before, grants: grantsStillAgreed(before.grants, existing.manifest, next.manifest).grants };
  if (!verified && !isEmpty(agreed.grants)) {
    held = { grants: held ? mergeGrants(held.grants, agreed.grants) : agreed.grants, from: [...new Set([...(held?.from ?? []), existing.fingerprint])] };
  }
  let app = withHeldGrants({ ...next, ...(verified && !isEmpty(agreed.grants) ? { grants: agreed.grants } : {}) }, held);
  if (app.source === 'file') app = asUnreviewedCustomApp(app);
  if (!heldGrantsOffer(app, list)) app = withHeldGrants(app, undefined);
  const had = !isEmpty(filterGrants(existing.grants, () => true));
  const outcome = !had ? 'none' : verified ? (agreed.changed ? 'partial' : 'kept') : app.heldGrants ? 'held' : 'reset';
  return { app, outcome };
}
