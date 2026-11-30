import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildAppLockStatus, buildAppLockTeaching } from './appLockPrompt';

const MIN = 60_000;
const base = { proactive: false, appNames: ['彼方', '音乐'], chatLockable: true, maxMinutes: 1440 };

describe('buildAppLockTeaching', () => {
    it('写出标签、可锁名单、时长上限和「只解自己的锁」', () => {
        const text = buildAppLockTeaching(base);
        expect(text).toContain('[[ACTION:LOCK | app | 彼方 | 45 |');
        expect(text).toContain('[[ACTION:LOCK | chat | 自己 | 30 |');
        expect(text).toContain('[[ACTION:UNLOCK | app | 彼方]]');
        expect(text).toContain('[[ACTION:UNLOCK]]');
        expect(text).toContain('彼方、音乐');
        expect(text).toContain('1440');
        expect(text).toContain('留言会显示在锁住的页面上');
        expect(text).toContain('只能解开自己上的锁');
    });

    it('主动上锁关着时要求只在对方开口时锁，开着时才放手', () => {
        expect(buildAppLockTeaching(base)).toContain('不要自己决定去锁');
        const proactive = buildAppLockTeaching({ ...base, proactive: true });
        expect(proactive).not.toContain('不要自己决定去锁');
        expect(proactive).toContain('有分寸');
    });

    it('联系人窗口不可锁时不教 chat 类型', () => {
        const text = buildAppLockTeaching({ ...base, chatLockable: false });
        expect(text).not.toContain('| chat |');
        expect(text).not.toContain('写「自己」');
        expect(text).toContain('| app | 彼方');
    });

    it('没有可锁的 App 时不教 app 类型，例子也不拿名单外的 App', () => {
        const text = buildAppLockTeaching({ ...base, appNames: [] });
        expect(text).not.toContain('| app |');
        expect(text).not.toContain('彼方');
        expect(text).toContain('| chat | 自己');
    });

    it('什么都锁不了时整段不教', () => {
        expect(buildAppLockTeaching({ ...base, appNames: [], chatLockable: false })).toBe('');
    });
});

describe('buildAppLockStatus', () => {
    const now = 1_800_000_000_000;

    it('只列没到期的锁，写相对时长不写钟点', () => {
        const text = buildAppLockStatus([
            { label: '彼方', until: now + 32 * MIN },
            { label: '音乐', until: now - MIN },
            { label: '和小明的聊天窗口', until: now + 65 * MIN },
        ], now);
        expect(text).toContain('彼方：还剩约 32 分钟');
        expect(text).toContain('和小明的聊天窗口：还剩约 1 小时 5 分钟');
        expect(text).not.toContain('音乐');
        expect(text).not.toMatch(/\d{1,2}:\d{2}/);
        expect(text).toContain('不用每句话都提');
    });

    it('没有未到期的锁时明说没有，免得角色以为没锁成的那把还在', () => {
        const text = buildAppLockStatus([{ label: '彼方', until: now }], now);
        expect(text).toContain('没有锁着任何东西');
        expect(text).not.toContain('彼方');
    });
});

it('appLockPrompt 是零依赖叶子（Worker 也要引它）', () => {
    const source = readFileSync(new URL('./appLockPrompt.ts', import.meta.url), 'utf-8');
    expect(source).not.toMatch(/^\s*import\b/m);
    expect(source).not.toMatch(/\brequire\(/);
});
