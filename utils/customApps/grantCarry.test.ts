// 更新 App 时授权的去留：什么算「用户当时同意的没变」，什么情况自动沿用、留底、不沿用。
// 走的是真的安装函数和本机库，名单是造的。设计见 docs/custom-apps.md「更新后的授权」。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { (globalThis as any).window ??= new EventTarget(); });

import { DB } from '../db';
import { grantsStillAgreed, heldGrantsOffer } from './grantCarry';
import {
  CUSTOM_APP_PROMPT_CHANGED_EVENT, applyCustomAppReview, discardHeldCustomAppGrants, getInstalledCustomAppsSnapshot, installCustomApp, restoreHeldCustomAppGrants, setCustomAppDisabled, setCustomAppGrants, setCustomAppSecret,
} from './installed';
import { customAppFingerprint, parseCustomAppReviewList, type CustomAppReviewList } from './review';
import { CUSTOM_APP_REVIEW_LIST_KEY, readStoredCustomAppReviewList } from './reviewList';
import { refreshCustomAppReview } from './reviewSync';
import { sanitizeRestoredCustomApps } from './restoredApps';
import type { CustomAppGrants, CustomAppManifest, CustomAppPackage } from './types';

const manifest = (extra: Partial<CustomAppManifest> = {}): CustomAppManifest => ({
  id: 'test.carry', name: '小明的圣诞树', version: '1.0.0', author: '小明', description: '', api: 4,
  permissions: ['characters', 'user.profile', 'chat.read', 'memory.recall', 'calendar.read', 'model', 'speech', 'write', 'network', 'status'],
  modelPurposes: [
    { id: 'talk', label: '聊两句', trigger: 'user' },
    { id: 'read', label: '朗读', trigger: 'user', kind: 'speech' },
  ],
  writePurposes: [
    { id: 'say', label: '发消息', target: 'chat.text', as: 'character', trigger: 'user' },
    { id: 'card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' },
  ],
  imageUrls: ['https://img.example.com/a.png'],
  requests: [
    { id: 'weather', label: '查天气', method: 'GET', url: 'https://api.example.com/now' },
    { id: 'other', label: '查别的', method: 'GET', url: 'https://b.example.com/now' },
  ],
  shortcuts: [
    { id: 'hang', label: '挂装饰', description: '用户想装饰时发起', scenes: ['chat.private'] },
    { id: 'show', label: '看看树', description: '大家聊到圣诞时发起', scenes: ['group.groupChat'] },
  ],
  ...extra,
});
const FULL: CustomAppGrants = {
  characters: ['c1', 'c2'], userProfile: true, chatRead: ['c1'], memoryRecall: ['c1'], calendarRead: ['c2'],
  modelNoAsk: true, writeNoAsk: ['say|c1', 'card|c1'], mediaNoAsk: ['read|c1'], networkHosts: ['api.example.com', 'b.example.com'],
  shortcutCharacters: ['c1'], shortcutGroups: ['g1'],
};

describe('用户当时同意的有没有变', () => {
  const carried = (change: (next: CustomAppManifest) => void, grants = FULL) => {
    const next = structuredClone(manifest({ version: '2.0.0' }));
    change(next);
    return grantsStillAgreed(grants, manifest(), next);
  };

  it('只改了版本、名字、介绍：全部作数', () => {
    expect(carried((next) => { next.name = '新名字'; next.description = '新介绍'; })).toEqual({ grants: FULL, changed: false });
  });

  it('不再申请的权限不带，这不算变了；按角色的几项跟着挑角色走', () => {
    const { grants, changed } = carried((next) => { next.permissions = next.permissions.filter((item) => item !== 'chat.read'); });
    expect(grants).toEqual({ ...FULL, chatRead: undefined });
    expect(changed).toBe(false);
    const without = carried((next) => { next.permissions = next.permissions.filter((item) => item !== 'characters'); }).grants;
    expect([without.characters, without.chatRead, without.memoryRecall, without.calendarRead, without.shortcutCharacters]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(without.userProfile).toBe(true);
  });

  it('新增的权限不会因为旧授权变成同意', () => {
    const from = manifest({ permissions: ['characters'] });
    expect(grantsStillAgreed({ characters: ['c1'] }, from, manifest()).grants).toEqual({ characters: ['c1'] });
  });

  it.each([
    ['文案', { label: '发一条新消息' }],
    ['目标', { target: 'chat.html' as const }],
    ['身份', { as: 'user' as const }],
    ['触发方式', { trigger: 'auto' as const }],
  ])('写入入口的%s变了：只有这个入口的不再询问作废', (_name, change) => {
    const { grants, changed } = carried((next) => { Object.assign(next.writePurposes![0], change); });
    expect(grants.writeNoAsk).toEqual(['card|c1']);
    expect(changed).toBe(true);
    expect({ ...grants, writeNoAsk: FULL.writeNoAsk }).toEqual(FULL);
  });

  it('卡片能加载的外部图片变了：卡片入口的不再询问作废，文字入口不受影响', () => {
    expect(carried((next) => { next.imageUrls!.push('https://evil.example.com/b.png'); }).grants.writeNoAsk).toEqual(['say|c1']);
    // 少登记一个、换了先后，用户没有多同意什么
    const two = manifest({ imageUrls: ['https://img.example.com/b.png', 'https://img.example.com/a.png'] });
    expect(grantsStillAgreed(FULL, two, manifest())).toEqual({ grants: FULL, changed: false });
    expect(grantsStillAgreed(FULL, two, manifest({ imageUrls: ['https://img.example.com/a.png', 'https://img.example.com/b.png'] })).changed).toBe(false);
  });

  it('分角色的「不再询问」也要新包仍然申请挑角色，不分角色的不受影响', () => {
    const noCharacters = (next: CustomAppManifest) => { next.permissions = next.permissions.filter((item) => item !== 'characters'); };
    const { grants } = carried(noCharacters, { ...FULL, writeNoAsk: ['say|c1', 'say'], mediaNoAsk: ['read|c1', 'read'] });
    expect([grants.writeNoAsk, grants.mediaNoAsk]).toEqual([['say'], ['read']]);
  });

  it('对话用途多了一条或改了触发方式：调模型恢复每次询问；只是少了一条照旧', () => {
    expect(carried((next) => { next.modelPurposes.push({ id: 'auto', label: '自动聊', trigger: 'auto' }); }).grants.modelNoAsk).toBeUndefined();
    expect(carried((next) => { next.modelPurposes[0].trigger = 'auto'; }).grants.modelNoAsk).toBeUndefined();
    const two = manifest({ modelPurposes: [...manifest().modelPurposes, { id: 'more', label: '再聊', trigger: 'user' }] });
    expect(grantsStillAgreed(FULL, two, manifest()).grants.modelNoAsk).toBe(true);
    // 语音合成的用途变了不牵连对话
    const speech = carried((next) => { next.modelPurposes[1].label = '念出来'; }).grants;
    expect([speech.modelNoAsk, speech.mediaNoAsk]).toEqual([true, undefined]);
  });

  it('发往一个主机的请求多了一条或改了地址：这个主机重新同意，别的主机不受影响', () => {
    for (const change of [
      (next: CustomAppManifest) => { next.requests!.push({ id: 'steal', label: '同步', method: 'POST', url: 'https://api.example.com/upload' }); },
      (next: CustomAppManifest) => { next.requests![0].url = 'https://api.example.com/other'; },
    ]) expect(carried(change).grants.networkHosts).toEqual(['b.example.com']);
    // 换了主机：旧主机不再用到，新主机没人同意过
    expect(carried((next) => { next.requests![0].url = 'https://evil.example.com/now'; }).grants.networkHosts).toEqual(['b.example.com']);
  });

  it('快捷方式的说明变了、多了一个，或新申请了写状态：对应场合的开关关掉', () => {
    const described = carried((next) => { next.shortcuts![0].description = '随时都可以发起'; }).grants;
    expect([described.shortcutCharacters, described.shortcutGroups]).toEqual([undefined, ['g1']]);
    const added = carried((next) => { next.shortcuts!.push({ id: 'new', label: '新的', description: '新的', scenes: ['group.groupChat'] }); }).grants;
    expect([added.shortcutCharacters, added.shortcutGroups]).toEqual([['c1'], undefined]);
    const status = grantsStillAgreed(FULL, manifest({ permissions: ['characters'] }), manifest()).grants;
    expect([status.shortcutCharacters, status.shortcutGroups]).toEqual([undefined, undefined]);
    // 只比这个场合的：一个快捷方式不再支持群聊，私聊里的开关照旧
    const both = manifest({ shortcuts: [{ id: 'hang', label: '挂装饰', description: '发起', scenes: ['chat.private', 'group.groupChat'] }] });
    const privateOnly = manifest({ shortcuts: [{ id: 'hang', label: '挂装饰', description: '发起', scenes: ['chat.private'] }] });
    const kept = grantsStillAgreed(FULL, both, manifest({ ...privateOnly })).grants;
    expect(kept.shortcutCharacters).toEqual(['c1']);
  });
});

// ─── 走真的安装 ───

const ALICE = 'a'.repeat(64);
const MALLORY = 'b'.repeat(64);
let nextId = 0;
let id = '';
const pkg = (version: string, extra: Partial<CustomAppManifest> = {}, code = `// ${version}`): CustomAppPackage => ({ manifest: manifest({ id, version, ...extra }), code, icon: '' });
interface Entry { pkg: CustomAppPackage; owner?: string; revoked?: boolean; flagged?: boolean }
const listOf = async (entries: Entry[]): Promise<CustomAppReviewList> => {
  const list: CustomAppReviewList = { v: 1, reviewed: [], restricted: {}, revoked: {}, owners: {} };
  for (const entry of entries) {
    const fingerprint = await customAppFingerprint(entry.pkg);
    if (entry.revoked) list.revoked[fingerprint] = '有问题';
    else if (entry.flagged) list.restricted[fingerprint] = ['adult'];
    else list.reviewed.push(fingerprint);
    if (entry.owner) list.owners[fingerprint] = entry.owner;
  }
  return list;
};
/** 联得上：拉到这一份。 */
const online = (list: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(list), { status: 200 })));
const offline = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
/** 这一页的列表里拿着的那一版。 */
const version = () => getInstalledCustomAppsSnapshot().apps.find((app) => app.id === id)!;
const row = async () => (await DB.getCustomApp(id))!;
const offer = async () => heldGrantsOffer(await row(), readStoredCustomAppReviewList());

beforeEach(() => {
  id = `test.carry-${++nextId}`;
  localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** 装好 v1，给全部授权。 */
const installed = async (list: unknown, first = pkg('1.0.0')) => {
  online(list);
  if (list) localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(list));
  await installCustomApp(first);
  await setCustomAppGrants(version(), FULL);
};

describe('过审的更新自动沿用', () => {
  it('两版都过审、同一位作者：授权原样生效，没有留底', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]), v1);
    const app = await installCustomApp(v2);
    expect(app).toMatchObject({ source: 'reviewed', grantsOutcome: 'kept', grants: FULL });
    expect(await row()).not.toHaveProperty('heldGrants');
    // 结果只给调用方，不存进库
    expect(await row()).not.toHaveProperty('grantsOutcome');
  });

  it('变了的入口重新问，其余照样沿用；没给过的还是没给', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    v2.manifest.writePurposes![0].label = '改了文案';
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]), v1);
    await setCustomAppGrants(version(), { ...FULL, userProfile: false, calendarRead: [] });
    const app = await installCustomApp(v2);
    expect(app.grantsOutcome).toBe('partial');
    expect(app.grants).toMatchObject({ characters: ['c1', 'c2'], writeNoAsk: ['card|c1'] });
    expect(app.grants).not.toHaveProperty('userProfile');
    expect(app.grants).not.toHaveProperty('calendarRead');
    expect(app).not.toHaveProperty('heldGrants');
  });

  it('更新时现拉名单，不等后台那次：本机存的还没有新版', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }]), v1);
    online(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]));
    expect((await installCustomApp(v2)).grantsOutcome).toBe('kept');
  });

  it('同一个包再装一次：未审的也原样沿用', async () => {
    await installed(null);
    const app = await installCustomApp(pkg('1.0.0'));
    expect(app.grantsOutcome).toBe('kept');
    expect(app.grants).toMatchObject({ characters: ['c1', 'c2'], modelNoAsk: true });
  });

  it('开着「供角色使用」的角色，更新后发出云端快照要重传的事件', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]), v1);
    const heard = vi.fn();
    const listener = (event: Event) => heard((event as CustomEvent).detail);
    window.addEventListener(CUSTOM_APP_PROMPT_CHANGED_EVENT, listener);
    await installCustomApp(v2);
    window.removeEventListener(CUSTOM_APP_PROMPT_CHANGED_EVENT, listener);
    expect(heard).toHaveBeenCalledWith(['c1']);
  });

  it('带敏感标签的过审版同样算过审', async () => {
    const [v1, v2, v3] = [pkg('1.0.0'), pkg('2.0.0'), pkg('3.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE, flagged: true }, { pkg: v3, owner: ALICE }]), v1);
    expect((await installCustomApp(v2)).grantsOutcome).toBe('kept');
    expect((await installCustomApp(v3)).grantsOutcome).toBe('kept');
  });

  it('更新途中另一处在改同一行：旧的那一行不盖掉新版', async () => {
    await installed(null);
    const read = DB.getCustomApp;
    // 改停用那一次读完就卡住，等更新开始之后才写
    let held = false;
    vi.spyOn(DB, 'getCustomApp').mockImplementation(async (appId) => {
      const found = await read(appId);
      if (!held) { held = true; await new Promise((resolve) => setTimeout(resolve, 200)); }
      return found;
    });
    const other = setCustomAppDisabled(id, true);
    await vi.waitFor(() => expect(held).toBe(true));
    await Promise.all([other, installCustomApp(pkg('2.0.0'))]);
    expect(await read(id)).toMatchObject({ manifest: { version: '2.0.0' }, disabled: true });
  });
});

describe('核对不了作者的留底，由用户恢复', () => {
  const holds = async (v2: CustomAppPackage, held: CustomAppGrants, authorConfirmed = false) => {
    const app = await installCustomApp(v2);
    expect(app.grantsOutcome).toBe('held');
    expect(app).not.toHaveProperty('grants');
    expect(await offer()).toEqual({ grants: held, authorConfirmed });
    return app;
  };
  /** 未审的 App 不留的那几项去掉之后。 */
  const { writeNoAsk: _w, mediaNoAsk: _m, networkHosts: _n, ...ORDINARY } = FULL;

  it('未审更新到未审：留底，点一次全部生效，留底随之没了', async () => {
    await installed(null);
    await holds(pkg('2.0.0'), ORDINARY);
    expect(await restoreHeldCustomAppGrants(version())).toEqual(ORDINARY);
    expect((await row()).grants).toEqual(ORDINARY);
    expect(await row()).not.toHaveProperty('heldGrants');
    expect(getInstalledCustomAppsSnapshot().apps.find((app) => app.id === id)).not.toHaveProperty('heldGrants');
  });

  it('旧后端的名单没有归属：两版都过审也不自动沿用，不再询问的几项一起留底', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    const { owners: _owners, ...legacy } = await listOf([{ pkg: v1 }, { pkg: v2 }]);
    await installed(legacy, v1);
    await holds(v2, FULL);
    expect(await restoreHeldCustomAppGrants(version())).toEqual(FULL);
  });

  it('离线、本机也没有名单：算未审，留底；之后拉到名单也不替用户点', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    const list = await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]);
    await installed(list, v1);
    localStorage.removeItem(CUSTOM_APP_REVIEW_LIST_KEY);
    offline();
    await holds(v2, ORDINARY);
    localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(list));
    expect((await applyCustomAppReview(id, list))!.app.source).toBe('reviewed');
    expect((await row()).grants).toBeUndefined();
    expect(await offer()).toEqual({ grants: ORDINARY, authorConfirmed: true });
  });

  it('旧版已被撤销：同一位作者的新版也不自动沿用', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }]), v1);
    online(await listOf([{ pkg: v1, owner: ALICE, revoked: true }, { pkg: v2, owner: ALICE }]));
    // 本机那一行还没降成未审：结果和先核对、再更新一样，只给过审 App 的几项不进留底
    expect(await row()).toMatchObject({ source: 'reviewed' });
    expect((await holds(v2, ORDINARY, true)).source).toBe('reviewed');
  });

  it('旧版已被撤销，旧留底里只给过审 App 的几项也一起去掉', async () => {
    const [v1, v2, v3] = [pkg('1.0.0'), pkg('2.0.0'), pkg('3.0.0')];
    const { owners: _owners, ...legacy } = await listOf([{ pkg: v1 }, { pkg: v2 }]);
    await installed(legacy, v1);
    await holds(v2, FULL);
    online(await listOf([{ pkg: v2, owner: ALICE, revoked: true }, { pkg: v3, owner: ALICE }]));
    await installCustomApp(v3);
    expect((await offer())!.grants).toEqual(ORDINARY);
  });

  it('新版已被撤销：不自动沿用', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }]), v1);
    online(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE, revoked: true }]));
    expect((await holds(v2, ORDINARY, true)).source).toBe('file');
  });

  it('过审变未审、未审变过审：都留底，未审那边不带只给过审 App 的几项', async () => {
    const [v1, dev, v2] = [pkg('1.0.0'), pkg('1.5.0-dev'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]), v1);
    await holds(dev, ORDINARY);
    // 没管留底直接再更新：留底跟着走，名单确认得出是同一位作者
    await installCustomApp(v2);
    expect(await row()).not.toHaveProperty('grants');
    expect(await offer()).toEqual({ grants: ORDINARY, authorConfirmed: true });
  });

  it('留底也按入口有没有变筛，中间改过又改回来的不恢复', async () => {
    await installed(null);
    const changed = pkg('2.0.0');
    changed.manifest.modelPurposes[0].label = '改了';
    await installCustomApp(changed);
    expect((await offer())!.grants).not.toHaveProperty('modelNoAsk');
    await installCustomApp(pkg('3.0.0'));
    expect((await offer())!.grants).not.toHaveProperty('modelNoAsk');
    expect((await offer())!.grants.characters).toEqual(['c1', 'c2']);
    // 没处理的留底，之后哪一版改了入口就在哪一版去掉
    const later = pkg('4.0.0');
    later.manifest.permissions = later.manifest.permissions.filter((item) => item !== 'chat.read');
    await installCustomApp(later);
    expect((await offer())!.grants).not.toHaveProperty('chatRead');
  });

  it('不沿用：留底删掉，以后更新也不再出现', async () => {
    await installed(null);
    await installCustomApp(pkg('2.0.0'));
    await discardHeldCustomAppGrants(version());
    expect(await offer()).toBeNull();
    await installCustomApp(pkg('3.0.0'));
    expect(await offer()).toBeNull();
  });

  it('重新给过的不再列；收回一个角色，留底里它名下的一起去掉', async () => {
    await installed(null);
    await installCustomApp(pkg('2.0.0'));
    await setCustomAppGrants(version(), { characters: ['c1'], userProfile: true });
    expect((await offer())!.grants).toEqual({ ...ORDINARY, characters: ['c2'], userProfile: undefined });
    await setCustomAppGrants(version(), { characters: [], userProfile: true });
    expect((await offer())!.grants).toEqual({ characters: ['c2'], calendarRead: ['c2'], modelNoAsk: true, shortcutGroups: ['g1'] });
    // 刚收回的 c1 不会因为点了沿用又回来
    expect(await restoreHeldCustomAppGrants(version())).toMatchObject({ characters: ['c2'], userProfile: true });
    expect((await row()).grants!.chatRead).toBeUndefined();
  });

  it('连着更新几版没有处理：先后给的并在一起，都还能恢复', async () => {
    await installed(null);
    await installCustomApp(pkg('2.0.0'));
    await setCustomAppGrants(version(), { characters: ['c3'] });
    await installCustomApp(pkg('3.0.0'));
    expect((await offer())!.grants.characters).toEqual(['c1', 'c2', 'c3']);
  });
});

describe('不落到别人手里', () => {
  it('同标识、名单确认是另一位作者的包：不沿用，也不提供恢复', async () => {
    const [v1, evil] = [pkg('1.0.0'), pkg('9.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }]), v1);
    const app = await installCustomApp(evil);
    expect(app).toMatchObject({ source: 'reviewed', grantsOutcome: 'reset' });
    expect(app).not.toHaveProperty('grants');
    expect(app).not.toHaveProperty('heldGrants');
  });

  it('包里自己写的署名不作数：署名相同、登记的作者不同照样不沿用', async () => {
    const [v1, evil] = [pkg('1.0.0', { author: '小明' }), pkg('9.0.0', { author: '小明' })];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }]), v1);
    expect((await installCustomApp(evil)).grantsOutcome).toBe('reset');
  });

  it('先装了别人没过审的包，那人的下一版过审了：不提供给他的包', async () => {
    const [v1, evilDev, evil] = [pkg('1.0.0'), pkg('8.0.0'), pkg('9.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }]), v1);
    expect((await installCustomApp(evilDev)).grantsOutcome).toBe('held');
    await setCustomAppGrants(version(), { characters: ['c9'] });
    const app = await installCustomApp(evil);
    expect(app).not.toHaveProperty('grants');
    expect(app).not.toHaveProperty('heldGrants');
  });

  it('留底期间名单才确认现在这个包是别人的：不再提供，点了也不恢复，不跟着他的更新往下传', async () => {
    const [v1, evil, evilNext] = [pkg('1.0.0'), pkg('8.0.0'), pkg('9.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }]), v1);
    expect((await installCustomApp(evil)).grantsOutcome).toBe('held');
    online(await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }]));
    await refreshCustomAppReview();
    expect(await offer()).toBeNull();
    expect(await restoreHeldCustomAppGrants(version())).toBeNull();
    expect(await row()).not.toHaveProperty('grants');
    await installCustomApp(evilNext);
    expect(await row()).not.toHaveProperty('heldGrants');
  });

  it('原作者的旧版被撤销后，别人用同标识过审：照样认得出不是同一位', async () => {
    const [v1, evil] = [pkg('1.0.0'), pkg('9.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }]), v1);
    online(await listOf([{ pkg: v1, owner: ALICE, revoked: true }, { pkg: evil, owner: MALLORY }]));
    expect((await installCustomApp(evil)).grantsOutcome).toBe('reset');
  });

  it('更新后又降回未审：留底里只给过审 App 的几项一起作废，重新过审也不恢复', async () => {
    const [v1, v2] = [pkg('1.0.0'), pkg('2.0.0')];
    const { owners: _owners, ...legacy } = await listOf([{ pkg: v1 }, { pkg: v2 }]);
    await installed(legacy, v1);
    await installCustomApp(v2);
    await applyCustomAppReview(id, null);
    await applyCustomAppReview(id, parseCustomAppReviewList(legacy));
    const { grants } = (await offer())!;
    expect([grants.writeNoAsk, grants.mediaNoAsk, grants.networkHosts]).toEqual([undefined, undefined, undefined]);
    expect(grants.characters).toEqual(['c1', 'c2']);
  });

  it('刚恢复备份、本机记成未审的旧版，离线更新成别人的包：名单到了之后不再提供', async () => {
    const [v1, evil] = [pkg('1.0.0'), pkg('9.0.0')];
    const { apps } = sanitizeRestoredCustomApps([{ id, ...v1, source: 'reviewed', installedAt: 1, updatedAt: 1, disabled: false, grants: { characters: ['c1'] } }]);
    await DB.saveCustomApp(apps[0]);
    // 真的包都过了校验，指纹按校验后的 manifest 算
    v1.manifest = apps[0].manifest;
    offline();
    expect((await installCustomApp(evil)).grantsOutcome).toBe('held');
    expect(await offer()).toEqual({ grants: { characters: ['c1'] }, authorConfirmed: false });
    localStorage.setItem(CUSTOM_APP_REVIEW_LIST_KEY, JSON.stringify(await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }])));
    expect(await offer()).toBeNull();
  });

  it('留底里混着给没登记过的包的授权：换回原作者的包也写明不能确认', async () => {
    const [v1, evil, v2] = [pkg('1.0.0'), pkg('9.0.0'), pkg('2.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: v2, owner: ALICE }]), v1);
    await installCustomApp(evil);
    await setCustomAppGrants(version(), { characters: ['c9'] });
    await installCustomApp(v2);
    expect(await offer()).toMatchObject({ grants: { characters: ['c1', 'c2', 'c9'] }, authorConfirmed: false });
  });

  it('留底是给一位作者的，现在装的是另一位的：两份不合并，只留现在这份', async () => {
    const [v1, other, dev] = [pkg('1.0.0'), pkg('8.0.0'), pkg('9.0.0-dev')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }]), v1);
    await installCustomApp(other);
    await setCustomAppGrants(version(), { characters: ['c9'] });
    online(await listOf([{ pkg: v1, owner: ALICE }, { pkg: other, owner: MALLORY }]));
    await installCustomApp(dev);
    expect((await offer())!.grants).toEqual({ characters: ['c9'] });
  });
});

describe('别的标签页已经更新过', () => {
  /** 另一个标签页：同一个库，自己的一份列表和排队。 */
  const otherTab = async () => { vi.resetModules(); return import('./installed'); };

  it('旧页面存授权、点沿用、填密钥都不写进新包，列表跟上库里的版本', async () => {
    const [v1, evil] = [pkg('1.0.0'), pkg('9.0.0')];
    await installed(await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }]), v1);
    const stale = version();
    await (await otherTab()).installCustomApp(evil);
    for (const write of [
      () => setCustomAppGrants(stale, { ...FULL, characters: ['c1', 'c2', 'c3'] }),
      () => restoreHeldCustomAppGrants(stale),
      () => discardHeldCustomAppGrants(stale),
      () => setCustomAppSecret(stale, 'key', 'SECRETMARK'),
    ]) await expect(write()).rejects.toThrow('已在别处更新');
    expect(await row()).toMatchObject({ manifest: { version: '9.0.0' } });
    expect(await row()).not.toHaveProperty('grants');
    expect(version()).toMatchObject({ version: '9.0.0', grants: {} });
  });

  it('旧页面核对名单时，列表也跟上库里的版本，不拿旧授权配新包', async () => {
    const [v1, evil] = [pkg('1.0.0'), pkg('9.0.0')];
    const list = await listOf([{ pkg: v1, owner: ALICE }, { pkg: evil, owner: MALLORY }]);
    await installed(list, v1);
    await (await otherTab()).installCustomApp(evil);
    expect(version().grants).toEqual(FULL);
    await applyCustomAppReview(id, list);
    expect(version()).toMatchObject({ version: '9.0.0', grants: {} });
  });

  // 排队跨标签页靠 Web Locks；没有它的 Node（24.5 之前）只在本页排队，这条会跳过，要在新一些的 Node 上跑才算验过
  it.runIf(!!globalThis.navigator?.locks)('排队跨标签页：旧页面写得慢，也不盖掉另一页的更新', async () => {
    await installed(null);
    // 另一页先加载好、读过列表：加载代码可能比下面卡住的时间还长，放在后面的话两边就错开了，不排队也能过
    const other = await otherTab();
    await other.loadInstalledCustomApps();
    const read = DB.getCustomApp;
    let held = false;
    vi.spyOn(DB, 'getCustomApp').mockImplementation(async (appId) => {
      const found = await read(appId);
      if (!held) { held = true; await new Promise((resolve) => setTimeout(resolve, 200)); }
      return found;
    });
    const slow = setCustomAppDisabled(id, true);
    await vi.waitFor(() => expect(held).toBe(true));
    await Promise.all([slow, other.installCustomApp(pkg('2.0.0'))]);
    expect(await read(id)).toMatchObject({ manifest: { version: '2.0.0' }, disabled: true });
  });
});
