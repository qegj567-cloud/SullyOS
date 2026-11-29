import { beforeEach, describe, expect, it } from 'vitest';
import { ChatPrompts, type PromptBuildOptions } from './chatPrompts';
import { APP_LOCKS_KEY, APP_LOCK_SETTINGS_KEY } from './appLock';
import { AppID } from '../types';

// 锁的教学和状态只给私聊：别的场景（家园、彼方、见面、协同、主动消息模板）复用同一套构造函数，
// 但它们的回复没人解析锁标签，教了角色就会写一个什么都不会发生的标签。

const userProfile = { name: '小明' } as any;
const lockChar = { id: 'char-lock', name: '阿澈', appLockEnabled: true } as any;

const build = (char: any, options: PromptBuildOptions = { scene: 'chat.private' }) =>
    ChatPrompts.buildSystemPromptParts(
        char, userProfile, [], [], [], [],
        undefined, undefined, undefined, undefined, undefined, undefined,
        options,
    );

beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: [AppID.VRWorld], chat: true }));
    localStorage.setItem(APP_LOCKS_KEY, JSON.stringify([
        { kind: 'app', targetId: AppID.VRWorld, byCharId: 'char-lock', until: Date.now() + 30 * 60_000, at: Date.now() },
        { kind: 'chat', targetId: 'char-lock', byCharId: 'char-lock', until: Date.now() + 10 * 60_000, at: Date.now() },
        { kind: 'app', targetId: AppID.VRWorld, byCharId: 'someone-else', until: Date.now() + 90 * 60_000, at: Date.now() },
    ]));
});

describe('应用内锁的提示词注入', () => {
    it('私聊：教学进稳定段，状态进实时段', async () => {
        const parts = await build(lockChar);
        expect(parts.stable).toContain('[[ACTION:LOCK | app | 彼方 |');
        expect(parts.stable).not.toContain('你设下的锁');
        expect(parts.volatileState).toContain('你设下的锁');
        expect(parts.volatileState).toContain('彼方：还剩约 30 分钟');
        expect(parts.volatileState).toContain('你和对方的这个聊天窗口：还剩约 10 分钟');
        // 别的角色设的锁不给这个角色看
        expect(parts.volatileState).not.toContain('90 分钟');
        expect(parts.volatileState).not.toContain('1 小时 30 分钟');
    });

    it('没开 appLockEnabled 的角色两块都没有', async () => {
        const parts = await build({ ...lockChar, appLockEnabled: false });
        expect(parts.stable).not.toContain('ACTION:LOCK');
        expect(parts.volatileState).not.toContain('你设下的锁');
    });

    it.each<[string, PromptBuildOptions]>([
        ['家园', { scene: 'apps.worldHome' }],
        ['彼方', { scene: 'apps.vrFreeRoam' }],
        ['替换了聊天规则的场景（3D 家园、协同、好友圈）', { scene: 'chat.private', appRules: '' }],
        ['主动消息模板', { forFirePack: true }],
    ])('%s：不注入', async (_label, options) => {
        const parts = await build(lockChar, options);
        expect(parts.stable).not.toContain('ACTION:LOCK');
        expect(parts.volatileState).not.toContain('你设下的锁');
    });

    it('可锁名单清空且自己没有锁时整块不出现', async () => {
        localStorage.setItem(APP_LOCK_SETTINGS_KEY, JSON.stringify({ apps: [], chat: false }));
        localStorage.setItem(APP_LOCKS_KEY, '[]');
        const parts = await build(lockChar);
        expect(parts.stable).not.toContain('ACTION:LOCK');
        expect(parts.volatileState).not.toContain('你设下的锁');
    });
});
