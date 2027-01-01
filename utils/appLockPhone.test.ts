/** 锁手机：真机由 Latch 锁，糯米机里同时锁上勾选的 App（docs/app-lock.md「锁手机」）。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ messages: [] as any[], characters: [] as any[] }));
vi.mock('./db', () => ({ DB: {
    saveMessage: vi.fn(async (message: any) => h.messages.push(message)),
    getCharacter: vi.fn(async (id: string) => h.characters.find(c => c.id === id)),
    getUserProfile: vi.fn(async () => ({ name: '小明' })),
} }));

import { installFakeLatch } from '../test/fixtures/fakeLatch';
import { AppID } from '../types';
import { APP_LOCK_SETTINGS_KEY, findAppLock, PHONE_LOCK_KEY, readAppLocks, readPhoneLockState, type PhoneLock } from './appLock';
import { APP_LOCK_PHONE_NOTE_SOURCE, APP_LOCK_SOURCE, applyAppLockDirectives, releaseAllAppLocksByUser, syncPhoneLock, type AppLockAction } from './appLockActions';
import { extractAppLockDirectives } from './appLockParse';
import { getAppLockPromptContext } from './appLockPromptContext';
import { fetchMissingSiteLists, phoneLockReference, readPhoneLockReference } from './latch';
import { activeLatch, connectLatch, disconnectLatch, parseLatchKey, readLatchConnection, refreshLatchPresets } from './latchConnection';
import { saveUserSpaces, SESSION_SPACE_ID } from './userSpaces';

const MIN = 60_000;
const char = { id: 'c1', name: '阿澈', appLockEnabled: true };
const other = { id: 'c2', name: '小满', appLockEnabled: true };
const lockableApps = [{ id: AppID.VRWorld, name: '彼方' }, { id: AppID.Music, name: '音乐' }];
const LOCK: AppLockAction = { op: 'lock', kind: 'phone', target: '默认', minutes: 45, note: '写作业' };
const UNLOCK: AppLockAction = { op: 'unlock', kind: 'phone' };

let latch: ReturnType<typeof installFakeLatch>;
let now: number;
const apply = (directives: AppLockAction[], over: Partial<Parameters<typeof applyAppLockDirectives>[0]> = {}) =>
    applyAppLockDirectives({ char, directives, messageTime: now, characters: [char, other], lockableApps, ...over });
const notices = () => h.messages.map(m => m.content);
const release = (over = {}) => releaseAllAppLocksByUser({ characters: [char, other], apps: lockableApps, userProfile: { name: '小明' } as any, ...over });
/** Worker 或别的页面替角色上的锁，本机还不知道。 */
const placeOwn = (over: { id?: string; minutes?: number; charId?: string; spaceId?: string } = {}) => latch.place({
    id: over.id ?? 'cloud-1', presetId: 'p-study', until: new Date(now + (over.minutes ?? 40) * MIN).toISOString(),
    reference: phoneLockReference(over.spaceId ?? SESSION_SPACE_ID, over.charId ?? 'c1'),
});
const phoneLock = () => readAppLocks().find(l => l.kind === 'phone') as PhoneLock | undefined;

beforeEach(async () => {
    localStorage.clear();
    h.messages.length = 0;
    h.characters = [char, other];
    now = Date.now();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: [AppID.VRWorld, AppID.Settings], chat: true }));
    latch = installFakeLatch();
    await connectLatch('latch-key');
    latch.requests.length = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('上锁', () => {
    it('真机锁到绝对时刻，同时锁上勾选的 App；聊天窗口和没勾的不锁，设置混进名单也不锁', async () => {
        await apply([LOCK]);
        expect(latch.lock).toMatchObject({ until: new Date(now + 45 * MIN).toISOString(), note: '写作业', presetId: 'p-study' });
        expect(phoneLock()).toMatchObject({ byCharId: 'c1', until: now + 45 * MIN, lockId: latch.lock!.id, preset: '学习', spaceId: 'default', apps: [AppID.VRWorld] });
        expect(readPhoneLockReference(latch.lock!.reference)).toEqual({ spaceId: 'default', charId: 'c1' });
        const locks = readAppLocks();
        expect(findAppLock(locks, 'app', AppID.VRWorld, now)).toMatchObject({ kind: 'phone' });
        for (const id of [AppID.Music, AppID.Settings]) expect(findAppLock(locks, 'app', id, now)).toBeNull();
        expect(findAppLock(locks, 'chat', 'c1', now)).toBeNull();
        expect(h.messages).toEqual([expect.objectContaining({ content: '阿澈 锁了『手机』45 分钟，白名单预设「学习」', metadata: { source: APP_LOCK_SOURCE } })]);
    });

    it('锁单个 App 不碰真机', async () => {
        await apply([{ op: 'lock', kind: 'app', target: '彼方', minutes: 45 }]);
        expect(latch.requests).toEqual([]);
        expect(readAppLocks()).toHaveLength(1);
    });

    it('还没发出上锁请求时用户停止了回复：不再发，真机没被锁过', async () => {
        const controller = new AbortController();
        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', async (url: any, init: any) => {
            if (String(url).endsWith('/presets')) controller.abort();
            return inner(url, init);
        });
        await apply([LOCK], { signal: controller.signal });
        expect(latch.calls('POST', /./)).toEqual([]);
        expect(h.messages).toEqual([]);
    });

    it('撞上自己那把、还没改成覆盖时停止：原来那把留着', async () => {
        await apply([LOCK]);
        const first = latch.lock;
        const controller = new AbortController();
        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', async (url: any, init: any) => {
            const response = await inner(url, init);
            if (String(url).endsWith('/locks')) controller.abort();
            return response;
        });
        await apply([{ ...LOCK, minutes: 90 } as AppLockAction], { signal: controller.signal });
        expect(latch.lock).toEqual(first);
        expect(phoneLock()?.lockId).toBe(first!.id);
    });

    it('每个请求都带上自行处理失败的标记，不点亮「查看报错」', async () => {
        const inner = globalThis.fetch, flags: unknown[] = [];
        vi.stubGlobal('fetch', async (url: any, init: any) => { flags.push(init.__sullyHandlesFailure); return inner(url, init); });
        await apply([LOCK, UNLOCK]);
        await syncPhoneLock();
        await refreshLatchPresets();
        expect(flags.length).toBeGreaterThan(5);
        expect(new Set(flags)).toEqual(new Set([true]));
    });

    it('一个 App 都没勾时也能锁手机', async () => {
        localStorage.removeItem(APP_LOCK_SETTINGS_KEY);
        await apply([LOCK]);
        expect(phoneLock()?.apps).toEqual([]);
    });

    it('预设名按去掉标签字符后的样子对回真实预设，对不上算失败', async () => {
        await apply([{ ...LOCK, target: '工作/办公' } as AppLockAction]);
        expect(latch.lock?.presetId).toBe('p-work');
        latch.lock = null;
        await apply([{ ...LOCK, target: '打游戏', minutes: 50 } as AppLockAction], { char: other });
        expect(latch.lock).toBeNull();
        expect(notices().at(-1)).toBe('小满 没有锁上手机：没有找到对应的白名单预设');
    });

    it('别的应用或 AI 上的锁不覆盖，糯米机里也不锁', async () => {
        const theirs = latch.place();
        const [result] = await apply([LOCK]);
        expect(result).toMatchObject({ status: 'failed', reason: 'occupied' });
        expect(latch.lock).toEqual(theirs);
        expect(readAppLocks()).toEqual([]);
        expect(h.messages).toEqual([expect.objectContaining({ content: '阿澈 没有锁上手机：手机上已有其他锁定', metadata: { source: APP_LOCK_PHONE_NOTE_SOURCE } })]);
    });

    it('另一个角色的锁不覆盖，自己那把可以改时长', async () => {
        await apply([LOCK]);
        const first = latch.lock!.id;
        await apply([{ ...LOCK, minutes: 60 } as AppLockAction], { char: other });
        expect(latch.lock!.id).toBe(first);
        await apply([{ ...LOCK, minutes: 90 } as AppLockAction]);
        expect(latch.lock).toMatchObject({ until: new Date(now + 90 * MIN).toISOString() });
        expect(latch.lock!.id).not.toBe(first);
        expect(readAppLocks()).toEqual([expect.objectContaining({ lockId: latch.lock!.id, until: now + 90 * MIN })]);
    });

    it('响应丢了用同样的请求重发一次，只锁一次', async () => {
        latch.loseResponses = 1;
        await apply([LOCK]);
        const posts = latch.calls('POST', /^\/locks$/);
        expect(posts).toHaveLength(2);
        expect(posts[0]).toEqual(posts[1]);
        expect(phoneLock()?.lockId).toBe('lock-1');
    });

    it('同一条消息重放得到同一把锁；那把已经结束时不再记成生效', async () => {
        await apply([LOCK]);
        const id = latch.lock!.id;
        localStorage.removeItem(PHONE_LOCK_KEY);
        await apply([LOCK]);
        expect(phoneLock()?.lockId).toBe(id);

        localStorage.removeItem(PHONE_LOCK_KEY);
        h.messages.length = 0;
        latch.lock = null;
        const [result] = await apply([LOCK]);
        expect(result).toEqual({ status: 'skipped', reason: 'ended' });
        expect(readAppLocks()).toEqual([]);
        expect(h.messages).toEqual([]);
    });

    it('一条回复里锁、解、再锁，最后是锁着的；再写一遍同样的不重新锁', async () => {
        await apply([LOCK, UNLOCK, LOCK, LOCK]);
        expect(latch.lock).not.toBeNull();
        expect(phoneLock()?.lockId).toBe(latch.lock!.id);
        expect(latch.calls('POST', /^\/locks$/)).toHaveLength(2);
    });

    it('推送没送达时系统提示如实写明', async () => {
        latch.push = 'failed';
        await apply([LOCK]);
        expect(notices()[0]).toContain('推送未送达');
        expect(phoneLock()).toBeDefined();
    });

    it('连不上、密钥失效：糯米机里也不锁，密钥失效记到连接上', async () => {
        latch.offline = true;
        await apply([LOCK]);
        latch.offline = false;
        latch.key = 'changed';
        await apply([LOCK]);
        expect(readAppLocks()).toEqual([]);
        expect(notices()).toEqual(['阿澈 没有锁上手机：未收到 Latch 的响应', '阿澈 没有锁上手机：Latch 密钥已失效']);
        expect(readLatchConnection()?.invalid).toBe(true);
        expect(activeLatch()).toBeNull();
    });

    it('没开开关、没连接、送到时已过期的不请求 Latch', async () => {
        await apply([LOCK], { char: { ...char, appLockEnabled: false } });
        await apply([LOCK], { messageTime: now - 60 * MIN });
        disconnectLatch();
        await apply([LOCK]);
        expect(latch.requests).toEqual([]);
        expect(h.messages).toEqual([]);
    });

    it('锁的途中用户停止了回复：锁上之后马上解开，不留记录', async () => {
        const controller = new AbortController();
        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', async (url: any, init: any) => {
            if (String(url).endsWith('/locks')) controller.abort();
            return inner(url, init);
        });
        await apply([LOCK, { op: 'lock', kind: 'chat', target: '自己', minutes: 10 }], { signal: controller.signal });
        expect(latch.lock).toBeNull();
        expect(readAppLocks()).toEqual([]);
        expect(h.messages).toEqual([]);
    });
});

describe('没收到答复', () => {
    it('两次响应都丢了，靠状态里的 reference 和到期时刻认出已经锁上', async () => {
        latch.loseResponses = 2;
        expect(await apply([LOCK])).toEqual([expect.objectContaining({ status: 'applied' })]);
        expect(phoneLock()).toMatchObject({ lockId: latch.lock!.id, until: now + 45 * MIN, apps: [AppID.VRWorld] });
        expect(notices()).toEqual(['阿澈 锁了『手机』45 分钟，白名单预设「学习」']);
    });

    it('改时长时丢了响应，认得出是新的那把', async () => {
        await apply([LOCK]);
        latch.loseResponses = 2;
        await apply([{ ...LOCK, minutes: 90 } as AppLockAction]);
        expect(phoneLock()).toMatchObject({ lockId: latch.lock!.id, until: now + 90 * MIN });
    });

    it('状态也读不到：不说没有锁上，写明无法确定；读得到之后认领', async () => {
        latch.loseResponses = 2;
        latch.statusDown = true;
        const [result] = await apply([LOCK]);
        expect(result).toMatchObject({ status: 'failed', reason: 'unknown' });
        expect(notices()).toEqual(['阿澈 尝试锁定手机，但未收到 Latch 的确认，暂时无法确定手机是否已锁定']);
        await syncPhoneLock();
        expect(phoneLock()).toBeUndefined();
        latch.statusDown = false;
        await syncPhoneLock();
        expect(phoneLock()).toMatchObject({ lockId: latch.lock!.id, byCharId: 'c1', preset: '学习', note: '写作业', apps: [AppID.VRWorld] });
        expect(notices().at(-1)).toBe('阿澈 锁了『手机』45 分钟，白名单预设「学习」');
        expect(h.messages.at(-1).metadata.source).toBe(APP_LOCK_SOURCE);
    });

    it('读预设很慢时，上锁请求照样有重发的机会', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const inner = globalThis.fetch;
        vi.stubGlobal('fetch', async (url: any, init: any) => {
            // 预设第一次超时，第二次才回来，耗掉五秒多；上锁第一次也没等到
            if (String(url).endsWith('/presets')) vi.setSystemTime(Date.now() + 5_500);
            if (String(url).endsWith('/locks')) vi.setSystemTime(Date.now() + 4_000);
            return inner(url, init);
        });
        latch.loseResponses = 1;
        await apply([LOCK]);
        vi.useRealTimers();
        expect(latch.calls('POST', /^\/locks$/)).toHaveLength(2);
        expect(phoneLock()?.lockId).toBe(latch.lock!.id);
    });

    it('解锁丢了响应：已经解开就算解开；状态也读不到时写明无法确定', async () => {
        await apply([LOCK]);
        latch.loseResponses = 2;
        expect(await apply([UNLOCK])).toEqual([expect.objectContaining({ status: 'applied', op: 'unlock' })]);
        expect(readAppLocks()).toEqual([]);
    });
});

describe('云端已经执行过的', () => {
    const delivered = (over = {}) => ({ ...LOCK, phone: { ok: true, lockId: 'cloud-1', until: now + 40 * MIN, preset: '学习', push: 'sent', ...over } }) as AppLockAction;

    it('只补本机那一半，按云端给的到期时刻和编号记，不再上锁', async () => {
        placeOwn();
        await apply([delivered()]);
        expect(latch.requests).toEqual([]);
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-1', until: now + 40 * MIN, apps: [AppID.VRWorld] });
        await apply([delivered()]);
        expect(h.messages).toHaveLength(1);
    });

    it('云端没锁成：本机不锁、不再尝试，只写原因', async () => {
        await apply([{ ...LOCK, phone: { ok: false, reason: 'network' } }]);
        expect(latch.requests).toEqual([]);
        expect(readAppLocks()).toEqual([]);
        expect(notices()).toEqual(['阿澈 没有锁上手机：未收到 Latch 的响应']);
    });

    it('先同步认领、后收到指令，和先收到指令、后同步，结果相同，都只写一条提示', async () => {
        for (const steps of [[() => syncPhoneLock(), () => apply([delivered()])], [() => apply([delivered()]), () => syncPhoneLock()]]) {
            localStorage.removeItem(PHONE_LOCK_KEY);
            h.messages.length = 0;
            placeOwn();
            for (const step of steps) await step();
            await syncPhoneLock();
            expect(phoneLock()).toMatchObject({ lockId: 'cloud-1', until: now + 40 * MIN, byCharId: 'c1', apps: [AppID.VRWorld] });
            expect(h.messages.filter(m => m.metadata.source === APP_LOCK_SOURCE)).toHaveLength(1);
            expect(h.messages).toHaveLength(1);
        }
    });

    it('认领之后、指令送到之前锁已经结束：不把它重新记成生效', async () => {
        placeOwn();
        await syncPhoneLock();
        latch.lock = null;
        await syncPhoneLock();
        await apply([delivered()]);
        expect(readAppLocks()).toEqual([]);
        expect(notices()).toEqual(['阿澈 锁了『手机』40 分钟，白名单预设「学习」', '阿澈 设下的手机锁定已提前结束']);
    });

    it('先后两条的第一条晚到：不把新的那把换成旧的', async () => {
        placeOwn({ id: 'cloud-2', minutes: 90 });
        await syncPhoneLock();
        await apply([delivered()]);
        await apply([delivered({ lockId: 'cloud-2', until: now + 90 * MIN })]);
        await syncPhoneLock();
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-2', until: now + 90 * MIN, apps: [AppID.VRWorld] });
        expect(h.messages.filter(m => m.metadata.source === APP_LOCK_SOURCE)).toHaveLength(2);
        expect(notices().join()).not.toMatch(/取代|提前结束/);
    });

    it('送到时那把锁已经在别处结束：同步后清掉', async () => {
        await apply([delivered()]);
        await syncPhoneLock();
        expect(readAppLocks()).toEqual([]);
        expect(notices().at(-1)).toBe('阿澈 设下的手机锁定已提前结束');
    });

    it('送到时已过期：真机确实锁过，留下记录，不记成生效', async () => {
        await apply([delivered({ until: now - MIN })]);
        expect(readAppLocks()).toEqual([]);
        expect(notices()[0]).toContain('阿澈 锁了『手机』45 分钟');
    });

    it('云端晚到的解锁解开的是更早的一把：现在这把不动', async () => {
        await apply([LOCK]);
        await apply([{ ...UNLOCK, phone: { ok: true, lockId: 'stale', push: 'sent' } }]);
        await syncPhoneLock();
        expect(phoneLock()?.lockId).toBe(latch.lock!.id);
    });

    it('用户停止的回复：真机锁上、本机没记过的解开；已经记着的不动', async () => {
        placeOwn();
        await syncPhoneLock([delivered()]);
        expect(latch.lock).toBeNull();
        expect(readAppLocks()).toEqual([]);
        await apply([LOCK]);
        await syncPhoneLock([{ ...LOCK, phone: { ok: true, lockId: phoneLock()!.lockId, push: 'sent' } }]);
        expect(latch.lock).not.toBeNull();
        expect(phoneLock()).toBeDefined();
    });

    it('云端报密钥失效：手机自己核实，本机的还能用就不标失效', async () => {
        const failed: AppLockAction = { ...LOCK, phone: { ok: false, reason: 'key' } };
        await apply([failed]);
        await syncPhoneLock([failed]);
        expect(readLatchConnection()?.invalid).toBeUndefined();
        latch.key = 'changed';
        await syncPhoneLock([failed]);
        expect(readLatchConnection()?.invalid).toBe(true);
    });
});

describe('解锁与同步', () => {
    it('不带参数的解锁包含手机；别的角色解不开', async () => {
        await apply([LOCK, { op: 'lock', kind: 'chat', target: '自己', minutes: 10 }]);
        await apply([{ op: 'unlock' }, UNLOCK], { char: other });
        expect(latch.lock).not.toBeNull();
        await apply([{ op: 'unlock' }]);
        expect(latch.lock).toBeNull();
        expect(readAppLocks()).toEqual([]);
        expect(notices().at(-1)).toBe('阿澈 解开了自己设下的全部锁：手机、和阿澈的聊天窗口');
    });

    it('本机没有记录的，角色也解得开自己那把；别人的锁不动', async () => {
        placeOwn();
        expect(await apply([UNLOCK])).toEqual([expect.objectContaining({ status: 'applied', op: 'unlock' })]);
        expect(latch.lock).toBeNull();
        const theirs = latch.place();
        expect(await apply([UNLOCK, { op: 'unlock' }])).toEqual([{ status: 'skipped', reason: 'not-locked' }, { status: 'skipped', reason: 'not-locked' }]);
        expect(latch.lock).toEqual(theirs);
    });

    it('手机没解开时其余的锁照解，手机和连带的 App 保持锁着', async () => {
        await apply([LOCK, { op: 'lock', kind: 'chat', target: '自己', minutes: 10 }]);
        latch.offline = true;
        await apply([{ op: 'unlock' }]);
        expect(readAppLocks()).toEqual([expect.objectContaining({ kind: 'phone', apps: [AppID.VRWorld] })]);
        expect(notices().at(-1)).toBe('阿澈 解开了自己设下的锁：和阿澈的聊天窗口，但没有解开手机：未收到 Latch 的响应，手机仍处于锁定状态');
    });

    it('没锁手机的角色解开全部锁时，连不上 Latch 也不提手机', async () => {
        await apply([{ op: 'lock', kind: 'chat', target: '自己', minutes: 10 }]);
        latch.offline = true;
        await apply([{ op: 'unlock' }]);
        expect(readAppLocks()).toEqual([]);
        expect(notices().at(-1)).toBe('阿澈 解开了自己设下的全部锁：和阿澈的聊天窗口');
    });

    it('已经在 Latch 里结束的，解锁照样算解开', async () => {
        await apply([LOCK]);
        latch.lock = null;
        expect(await apply([UNLOCK])).toEqual([expect.objectContaining({ status: 'applied', op: 'unlock' })]);
        expect(readAppLocks()).toEqual([]);
    });

    it('同步：还在就不动，被取代就清掉并告诉角色，读不到状态时保持原样', async () => {
        await apply([LOCK]);
        await syncPhoneLock();
        expect(phoneLock()).toBeDefined();
        latch.place();
        latch.offline = true;
        await syncPhoneLock();
        expect(phoneLock()).toBeDefined();
        latch.offline = false;
        await syncPhoneLock();
        expect(readAppLocks()).toEqual([]);
        expect(notices().at(-1)).toBe('阿澈 设下的手机锁定已被其他锁定取代');
    });

    it('同步：角色在云端改了时长，只写新的时长，不说被取代', async () => {
        await apply([LOCK]);
        placeOwn({ id: 'cloud-2', minutes: 90 });
        await syncPhoneLock();
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-2', until: now + 90 * MIN });
        expect(notices()).toEqual(['阿澈 锁了『手机』45 分钟，白名单预设「学习」', '阿澈 锁了『手机』90 分钟，白名单预设「学习」']);
    });

    it('同步和上锁同时进行：读到的旧状态不会清掉刚锁上的', async () => {
        await Promise.all([syncPhoneLock(), apply([LOCK]), syncPhoneLock()]);
        expect(phoneLock()?.lockId).toBe(latch.lock!.id);
        expect(h.messages).toHaveLength(1);
    });

    it('本机没有这个角色（多半是共用密钥的另一份糯米机锁的）：只列出来，不结束、不写提示、不连带锁 App，用户能一键解除', async () => {
        placeOwn({ charId: 'elsewhere' });
        for (let i = 0; i < 2; i++) await syncPhoneLock();
        expect(latch.calls('POST', /./)).toEqual([]);
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-1', byCharId: 'elsewhere', apps: [] });
        expect(findAppLock(readAppLocks(), 'app', AppID.VRWorld, now)).toBeNull();
        expect(h.messages).toEqual([]);
        expect(await release()).toEqual({ released: 1, phone: 'done' });
        expect(latch.lock).toBeNull();
        expect(h.messages).toEqual([]);
    });

    it('角色的开关已经关掉：同步照常认领，处理到那条云端指令时才结束', async () => {
        h.characters = [{ ...char, appLockEnabled: false }];
        placeOwn();
        await syncPhoneLock();
        expect(latch.calls('POST', /./)).toEqual([]);
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-1', apps: [AppID.VRWorld] });
        const action: AppLockAction = { ...LOCK, phone: { ok: true, lockId: 'cloud-1', until: now + 40 * MIN, push: 'sent' } };
        expect(await apply([action], { char: h.characters[0] })).toEqual([{ status: 'skipped', reason: 'disabled' }]);
        expect(latch.lock).toBeNull();
        await syncPhoneLock([]);
        expect(readAppLocks()).toEqual([]);
        expect(notices()).toEqual(['阿澈 锁了『手机』40 分钟，白名单预设「学习」', '阿澈 设下的手机锁定已提前结束']);
    });

    it('开关关着时，指令只结束它自己那一把', async () => {
        const later = placeOwn({ id: 'cloud-2' });
        const action: AppLockAction = { ...LOCK, phone: { ok: true, lockId: 'cloud-1', until: now + 40 * MIN, push: 'sent' } };
        await apply([action], { char: { ...char, appLockEnabled: false } });
        expect(latch.lock).toEqual(later);
    });

    it('已经记着的锁，关掉开关后不受影响', async () => {
        await apply([LOCK]);
        h.characters = [{ ...char, appLockEnabled: false }];
        await syncPhoneLock();
        expect(latch.lock).not.toBeNull();
        expect(phoneLock()).toBeDefined();
    });
});

describe('别的用户空间', () => {
    const SPACE = 'u_other';
    beforeEach(() => saveUserSpaces([{ id: 'default', name: '小明' }, { id: SPACE, name: '小明二号' }]));
    /** 换一个空间重新打开应用：会话所属的空间在加载模块时定下。 */
    const reopenIn = async (spaceId: string) => {
        localStorage.setItem('sully_active_user_space_v1', spaceId);
        vi.resetModules();
        return { ...await import('./appLock'), ...await import('./appLockActions') };
    };

    it('看得到手机锁，不锁这里的 App，编号相同的角色也不算上锁的那个', async () => {
        placeOwn({ spaceId: SPACE });
        await syncPhoneLock();
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-1', spaceId: SPACE, byCharId: 'c1' });
        expect(findAppLock(readAppLocks(), 'app', AppID.VRWorld, now)).toBeNull();
        expect(h.messages).toEqual([]);
        expect(getAppLockPromptContext(char, now).locks).toEqual([]);
        expect(await apply([UNLOCK, LOCK])).toEqual([{ status: 'skipped', reason: 'not-locked' }, expect.objectContaining({ status: 'failed', reason: 'occupied' })]);
        expect(latch.lock?.id).toBe('cloud-1');
    });

    it('切回上锁的空间时补上提示并连带锁上 App', async () => {
        placeOwn({ spaceId: SPACE });
        await syncPhoneLock();
        const there = await reopenIn(SPACE);
        await there.syncPhoneLock();
        expect(notices()).toEqual(['阿澈 锁了『手机』40 分钟，白名单预设「学习」']);
        expect(there.findAppLock(there.readAppLocks(), 'app', AppID.VRWorld, now)).toMatchObject({ kind: 'phone' });
    });

    it('一键解除和断开连接都结束它；提示等切回那个空间时补', async () => {
        for (const over of [{}, { phoneOnly: true }]) {
            h.messages.length = 0;
            placeOwn({ spaceId: SPACE, id: `cloud-${Object.keys(over).length}` });
            await syncPhoneLock();
            expect(await release(over)).toEqual({ released: 1, phone: 'done' });
            expect(latch.lock).toBeNull();
            expect(readAppLocks()).toEqual([]);
            expect(h.messages).toEqual([]);
            const there = await reopenIn(SPACE);
            await there.syncPhoneLock();
            expect(notices()).toEqual(['小明 在设置里解除了 阿澈 设下的锁：手机']);
            expect(readPhoneLockState().notes).toEqual([]);
        }
    });

    it('本机没有那个空间：只列出来、能解除，不留下补不出去的提示', async () => {
        placeOwn({ spaceId: 'u_elsewhere' });
        await syncPhoneLock();
        expect(latch.calls('POST', /./)).toEqual([]);
        expect(phoneLock()).toMatchObject({ lockId: 'cloud-1', apps: [] });
        expect(await release()).toEqual({ released: 1, phone: 'done' });
        expect(readPhoneLockState().notes).toEqual([]);
    });
});

describe('reference', () => {
    it('往返得到同一个空间和角色，别的应用的认不出来', () => {
        expect(readPhoneLockReference(phoneLockReference('u_1a', 'char-1'))).toEqual({ spaceId: 'u_1a', charId: 'char-1' });
        for (const reference of [null, undefined, '', 'sullyos:', 'focus-app:default:c1']) expect(readPhoneLockReference(reference)).toBeNull();
    });

    it('平时的编号不截断，超长的截到一百字以内', () => {
        const space = `u_${crypto.randomUUID()}`, charId = `char-${Date.now()}-0.12345678901234567`;
        expect(readPhoneLockReference(phoneLockReference(space, charId))).toEqual({ spaceId: space, charId });
        expect(phoneLockReference(space, 'x'.repeat(300))).toHaveLength(100);
    });
});

describe('用户一键解除与断开', () => {
    it('手机锁一起结束', async () => {
        await apply([LOCK]);
        expect(await release()).toEqual({ released: 1, phone: 'done' });
        expect(latch.lock).toBeNull();
        expect(readAppLocks()).toEqual([]);
        expect(notices().at(-1)).toBe('小明 在设置里解除了 阿澈 设下的锁：手机');
    });

    it('断网时糯米机里的锁照样解开，手机锁留着条目、不再锁任何 App，可以再点一次', async () => {
        await apply([LOCK, { op: 'lock', kind: 'chat', target: '自己', minutes: 10 }]);
        latch.offline = true;
        expect(await release()).toEqual({ released: 1, phone: 'locked' });
        const locks = readAppLocks();
        expect(locks).toEqual([expect.objectContaining({ kind: 'phone', apps: [] })]);
        expect(findAppLock(locks, 'app', AppID.VRWorld, now)).toBeNull();
        expect(notices().at(-1)).toBe('小明 在设置里解除了 阿澈 设下的锁：和阿澈的聊天窗口');
        latch.offline = false;
        expect(await release()).toEqual({ released: 1, phone: 'done' });
        expect(latch.lock).toBeNull();
    });

    it('打开设置时刚认领到的锁也能解', async () => {
        placeOwn();
        const synced = syncPhoneLock();
        expect(await release()).toEqual({ released: 1, phone: 'done' });
        await synced;
        expect(latch.lock).toBeNull();
        expect(readAppLocks()).toEqual([]);
    });

    it('一键解除之后，锁上它的那条云端消息才到：不再写「锁了」，也不写「已提前结束」', async () => {
        await apply([LOCK]);
        placeOwn(); // 角色在云端又改了时长，本机还不知道
        await release();
        h.messages.length = 0;
        await apply([{ ...LOCK, phone: { ok: true, lockId: 'cloud-1', until: now + 40 * MIN, push: 'sent' } }]);
        await syncPhoneLock();
        expect(readAppLocks()).toEqual([]);
        expect(h.messages).toEqual([]);
    });

    it('断开连接时本机没有记录也去问一次：糯米机的结束并告诉角色，别人的不动，问不到时说得清', async () => {
        placeOwn();
        expect(await release({ phoneOnly: true })).toEqual({ released: 1, phone: 'done' });
        expect(latch.lock).toBeNull();
        expect(notices()).toEqual(['小明 在设置里解除了 阿澈 设下的锁：手机']);

        const theirs = latch.place();
        expect(await release({ phoneOnly: true })).toEqual({ released: 0, phone: 'done' });
        expect(latch.lock).toEqual(theirs);

        placeOwn();
        latch.offline = true;
        expect(await release({ phoneOnly: true })).toEqual({ released: 0, phone: 'unknown' });
        expect(h.messages).toHaveLength(1);
    });

    it('断开连接只结束手机锁，别的锁不动', async () => {
        await apply([LOCK, { op: 'lock', kind: 'chat', target: '自己', minutes: 10 }]);
        await release({ phoneOnly: true });
        expect(latch.lock).toBeNull();
        expect(readAppLocks()).toEqual([expect.objectContaining({ kind: 'chat' })]);
    });
});

describe('连接与白名单', () => {
    it('取出密钥：纯密钥和带密钥的 MCP 网址', () => {
        expect(parseLatchKey(' aB-1_x ')).toBe('aB-1_x');
        expect(parseLatchKey('https://api.latchmcp.cn/mcp/aB-1_x?a=1')).toBe('aB-1_x');
        for (const bad of ['', 'https://api.latchmcp.cn/mcp', '两个 词', 'https://example.com/aB']) expect(parseLatchKey(bad), bad).toBeNull();
    });

    it('密钥无效或连不上时不保存，并分得清是哪一种', async () => {
        disconnectLatch();
        await expect(connectLatch('wrong')).rejects.toMatchObject({ code: 'invalid_key' });
        latch.offline = true;
        await expect(connectLatch('latch-key')).rejects.toMatchObject({ code: 'no_response' });
        expect(readLatchConnection()).toBeNull();
    });

    it('更新预设时连不上保留原来的', async () => {
        latch.offline = true;
        expect(await refreshLatchPresets()).toBeNull();
        expect(readLatchConnection()).toEqual({ key: 'latch-key', presets: ['学习', '工作|[办公]'] });
    });

    it('只列出还没放行的名单：父域名已在的、跟随通用的都不列', async () => {
        const access = activeLatch()!;
        const missing = () => fetchMissingSiteLists(access, latch.presets, 'os.example.com');
        expect(await missing()).toEqual(['', 'p-work']);
        latch.sites.push('example.com');
        expect(await missing()).toEqual(['p-work']);
        latch.presets[1].allowedSites.push('os.example.com');
        expect(await missing()).toEqual([]);
        latch.sites[0] = 'ample.com';
        expect(await missing()).toEqual(['']);
    });
});

describe('提示词', () => {
    const teaching = () => getAppLockPromptContext({ ...char, appLockProactive: true }, now).teaching;

    it('没连接时与没有这个功能时逐字相同', () => {
        disconnectLatch();
        expect(teaching()).toBe(`

### 上锁
你可以锁住对方手机里的某个 App，或者和某个联系人的聊天窗口，到点自动解开。需要时在回复末尾单独一行写：
- 锁 App：[[ACTION:LOCK | app | 彼方 | 45 | 先去睡觉，明天再玩]]
- 锁聊天窗口：[[ACTION:LOCK | chat | 自己 | 30 | 我要冷静一下]]
- 提前解开一把：[[ACTION:UNLOCK | app | 彼方]]
- 解开你设下的全部锁：[[ACTION:UNLOCK]]
四段依次是类型（app 或 chat）、目标、分钟数、留言。分钟数最多 1440；留言会显示在锁住的页面上，可以不写。
能锁的 App 只有这些：彼方。
锁聊天窗口时目标写联系人的名字；写「自己」就是锁你和对方的这个窗口。
你只能解开自己上的锁。
锁不锁、锁多久，你可以按情况自己决定，但要有分寸：锁是真的会拦住对方的，别动不动就锁，也别拿它闹着玩。
`);
    });

    it('连接后教锁手机，写出来的例子都认得，预设名不破坏标签', () => {
        const text = teaching();
        expect(text).toContain('现有的白名单：学习、工作/办公。');
        expect(extractAppLockDirectives(text).malformedCount).toBe(0);
        expect(extractAppLockDirectives('[[ACTION:LOCK | phone | 工作/办公 | 30]]').directives).toEqual([{ op: 'lock', kind: 'phone', target: '工作/办公', minutes: 30 }]);
    });

    it('只连了 Latch、什么都没勾也教；密钥失效后不教', async () => {
        localStorage.removeItem(APP_LOCK_SETTINGS_KEY);
        expect(teaching()).toContain('你可以锁住对方的整台手机');
        expect(teaching()).not.toContain('| app |');
        latch.key = 'changed';
        await refreshLatchPresets();
        expect(teaching()).toBe('');
    });

    it('状态里报手机锁', async () => {
        await apply([LOCK]);
        expect(getAppLockPromptContext(char, now).locks).toEqual([{ label: '手机', until: now + 45 * MIN }]);
    });
});
