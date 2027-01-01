import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ saveMessage: vi.fn(async (_msg: any) => 1) }));
vi.mock('./db', () => ({ DB: { saveMessage: h.saveMessage } }));

import { APP_LOCK_SETTINGS_KEY, readAppLocks, writeAppLocks, type AppLock } from './appLock';
import { APP_LOCK_SOURCE, APP_LOCK_USER_RELEASE_SOURCE, applyAppLockDirectives, releaseAllAppLocksByUser } from './appLockActions';
import { findAwayGapStart, getLastAwayAnchorAt } from './awayMessageCore';

const MIN = 60_000;
const characters = [{ id: 'c1', name: '阿澈' }, { id: 'c2', name: '小明' }];
const lockableApps = [{ id: 'vrworld', name: '彼方' }];
const char = { id: 'c1', name: '阿澈', appLockEnabled: true };

beforeEach(() => {
    localStorage.clear();
    h.saveMessage.mockClear();
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: ['vrworld'], chat: true }));
});

describe('applyAppLockDirectives', () => {
    it('执行、写回，只对成功的那几条写系统提示', async () => {
        const now = Date.now();
        const results = await applyAppLockDirectives({
            char,
            messageTime: now,
            characters,
            lockableApps,
            directives: [
                { op: 'lock', kind: 'app', target: '彼方', minutes: 45 },
                { op: 'lock', kind: 'app', target: '不存在', minutes: 45 },
                { op: 'lock', kind: 'chat', target: '小明', minutes: 10, note: '冷静' },
            ],
        });
        expect(results.map(r => r.status)).toEqual(['applied', 'skipped', 'applied']);
        expect(readAppLocks().map(l => l.targetId)).toEqual(['vrworld', 'c2']);
        expect(h.saveMessage.mock.calls.map(c => c[0])).toEqual([
            { charId: 'c1', role: 'system', type: 'system', content: '阿澈 锁了『彼方』45 分钟', metadata: { source: APP_LOCK_SOURCE } },
            { charId: 'c1', role: 'system', type: 'system', content: '阿澈 锁了『和小明的聊天窗口』10 分钟', metadata: { source: APP_LOCK_SOURCE } },
        ]);
    });
});

describe('releaseAllAppLocksByUser', () => {
    it('清掉全部锁，按角色各写一条只列它那几把；已删除的角色和已到期的锁跳过', async () => {
        const now = Date.now();
        const base = { at: now, until: now + 30 * MIN };
        const locks: AppLock[] = [
            { ...base, kind: 'app', targetId: 'vrworld', byCharId: 'c1' },
            { ...base, kind: 'chat', targetId: 'c2', byCharId: 'c1' },
            { ...base, kind: 'chat', targetId: 'c1', byCharId: 'c2' },
            { ...base, kind: 'app', targetId: 'music', byCharId: 'c1', until: now - 1 },
            { ...base, kind: 'app', targetId: 'vrworld', byCharId: 'gone' },
        ];
        writeAppLocks(locks);
        expect(await releaseAllAppLocksByUser({ characters, apps: [{ id: 'vrworld', name: '彼方' }], userProfile: { name: '小明' } as any })).toEqual({ released: 4, phone: 'done' });
        expect(readAppLocks()).toEqual([]);
        expect(h.saveMessage.mock.calls.map(c => [c[0].charId, c[0].content, c[0].metadata.source])).toEqual([
            ['c1', '小明 在设置里解除了 阿澈 设下的锁：彼方、和小明的聊天窗口', APP_LOCK_USER_RELEASE_SOURCE],
            ['c2', '小明 在设置里解除了 小明 设下的锁：和阿澈的聊天窗口', APP_LOCK_USER_RELEASE_SOURCE],
        ]);
    });
});

describe('releaseAllAppLocksByUser 的用户名', () => {
    it('给角色单独设过用户名时，这个角色的那条消息写它认得的名字', async () => {
        const now = Date.now();
        writeAppLocks([
            { kind: 'app', targetId: 'vrworld', byCharId: 'c1', at: now, until: now + 30 * MIN },
            { kind: 'app', targetId: 'vrworld', byCharId: 'c2', at: now, until: now + 30 * MIN },
        ]);
        const withPersona = [{ id: 'c1', name: '阿澈', userPersona: { name: '明明' } }, { id: 'c2', name: '小明' }];
        await releaseAllAppLocksByUser({ characters: withPersona as any, apps: lockableApps, userProfile: { name: '小明' } as any });
        expect(h.saveMessage.mock.calls.map(c => c[0].content)).toEqual([
            '明明 在设置里解除了 阿澈 设下的锁：彼方',
            '小明 在设置里解除了 小明 设下的锁：彼方',
        ]);
    });
});

describe('applyAppLockDirectives 的继承标记', () => {
    it('传进来的 metadata 合进系统提示，source 仍是应用锁', async () => {
        await applyAppLockDirectives({
            char, messageTime: Date.now(), characters, lockableApps,
            directives: [{ op: 'lock', kind: 'app', target: '彼方', minutes: 45 }],
            metadata: { source: 'active_msg_2', activeMsg2: { messageId: 'm1' } },
        });
        expect(h.saveMessage.mock.calls[0][0].metadata).toEqual({ source: APP_LOCK_SOURCE, activeMsg2: { messageId: 'm1' } });
    });
});

describe('系统提示不重置离开后消息的计时', () => {
    it.each([APP_LOCK_SOURCE, APP_LOCK_USER_RELEASE_SOURCE])('%s', source => {
        const userAt = 1_000_000;
        const messages = [
            { role: 'user', timestamp: userAt },
            { role: 'system', timestamp: userAt + 80 * MIN, metadata: { source } },
        ];
        expect(getLastAwayAnchorAt(messages)).toBe(userAt);
        expect(findAwayGapStart(messages, 90 * MIN, userAt + 100 * MIN)).toBe(userAt);
    });
});
