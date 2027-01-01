import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_LOCK_MAX_MINUTES, extractAppLockDirectives } from './appLockParse';

describe('extractAppLockDirectives', () => {
    it('认规范写法并从正文剥掉标签', () => {
        const r = extractAppLockDirectives('去睡觉。\n[[ACTION:LOCK | app | 彼方 | 45 | 去睡觉，明天再玩]]');
        expect(r.cleanedText).toBe('去睡觉。');
        expect(r.directives).toEqual([{ op: 'lock', kind: 'app', target: '彼方', minutes: 45, note: '去睡觉，明天再玩' }]);
        expect(r.malformedCount).toBe(0);
    });

    it('留言可省略；四种标准写法都认', () => {
        const r = extractAppLockDirectives([
            '[[ACTION:LOCK | chat | 自己 | 30]]',
            '[[ACTION:UNLOCK | app | 彼方]]',
            '[[ACTION:UNLOCK]]',
        ].join('\n'));
        expect(r.directives).toEqual([
            { op: 'lock', kind: 'chat', target: '自己', minutes: 30 },
            { op: 'unlock', kind: 'app', target: '彼方' },
            { op: 'unlock' },
        ]);
        expect(r.cleanedText).toBe('');
    });

    it.each([
        ['单层括号', '[ACTION:LOCK | app | 彼方 | 45]'],
        ['中文括号', '【ACTION:LOCK | app | 彼方 | 45】'],
        ['漏写 ACTION', '[[LOCK | app | 彼方 | 45]]'],
        ['中文关键字', '[[上锁 | 应用 | 彼方 | 45]]'],
        ['锁定', '[[锁定｜App｜彼方｜45]]'],
        ['全角冒号与竖线', '[[ACTION：LOCK｜app｜彼方｜45]]'],
        ['分钟单位', '[[ACTION:LOCK | app | 彼方 | 45分钟]]'],
        ['min 单位', '[[ACTION:LOCK | app | 彼方 | 45 min]]'],
        ['全角数字', '[[ACTION:LOCK | app | 彼方 | ４５]]'],
        ['漏了闭合括号、独占一行', '[[ACTION:LOCK | app | 彼方 | 45'],
        ['完全没有括号、独占一行', 'ACTION:LOCK | app | 彼方 | 45'],
    ])('容错：%s', (_, tag) => {
        const r = extractAppLockDirectives(`好。\n${tag}\n晚安`);
        expect(r.directives).toEqual([{ op: 'lock', kind: 'app', target: '彼方', minutes: 45 }]);
        expect(r.cleanedText).toBe('好。\n\n晚安');
    });

    it.each(['contact', '联系人', '聊天', '窗口'])('chat 类型别名：%s', alias => {
        expect(extractAppLockDirectives(`[[LOCK | ${alias} | 小明 | 10]]`).directives)
            .toEqual([{ op: 'lock', kind: 'chat', target: '小明', minutes: 10 }]);
    });

    it.each(['[[解锁]]', '[[解除]]', '[[解除锁定]]', '[[UNLOCK]]'])('解锁关键字：%s', tag => {
        expect(extractAppLockDirectives(tag).directives).toEqual([{ op: 'unlock' }]);
    });

    it('分钟数夹到 1..1440', () => {
        expect(extractAppLockDirectives('[[LOCK | app | 彼方 | 5000]]').directives[0]).toMatchObject({ minutes: APP_LOCK_MAX_MINUTES });
        expect(extractAppLockDirectives('[[LOCK | app | 彼方 | 0.2]]').directives[0]).toMatchObject({ minutes: 1 });
    });

    it.each([
        ['缺分钟', '[[ACTION:LOCK | app | 彼方]]'],
        ['分钟为 0', '[[ACTION:LOCK | app | 彼方 | 0]]'],
        ['分钟为负', '[[ACTION:LOCK | app | 彼方 | -5]]'],
        ['分钟不是数', '[[ACTION:LOCK | app | 彼方 | 很久]]'],
        ['类型不认识', '[[ACTION:LOCK | 平板 | 彼方 | 45]]'],
        ['锁手机没写预设', '[[ACTION:LOCK | phone | 45]]'],
        ['目标为空', '[[ACTION:LOCK | app |  | 45]]'],
        ['解锁只带类型', '[[ACTION:UNLOCK | app]]'],
    ])('参数残缺算 malformed，照样剥掉：%s', (_, tag) => {
        const r = extractAppLockDirectives(`嗯。${tag}`);
        expect(r.directives).toEqual([]);
        expect(r.malformedCount).toBe(1);
        expect(r.cleanedText).toBe('嗯。');
    });

    it.each(['phone', '手机', '真机'])('锁手机的类型写 %s 都认，解锁不用写目标', (word) => {
        expect(extractAppLockDirectives(`[[ACTION:LOCK | ${word} | 学习 | 45 | 写作业]]`).directives)
            .toEqual([{ op: 'lock', kind: 'phone', target: '学习', minutes: 45, note: '写作业' }]);
        for (const tag of [`[[ACTION:UNLOCK | ${word}]]`, `[[ACTION:UNLOCK | ${word} | 学习]]`]) {
            expect(extractAppLockDirectives(tag).directives).toEqual([{ op: 'unlock', kind: 'phone' }]);
        }
        // 单层括号、没有前缀时要有竖线才算，其余的多半是叙述，不能拿来解开手机
        for (const tag of [`[UNLOCK | ${word}]`, `【解锁 | ${word}】`, `【解锁｜${word}】`]) {
            expect(extractAppLockDirectives(`好啦\n${tag}`), tag).toEqual({ cleanedText: '好啦', directives: [{ op: 'unlock', kind: 'phone' }], malformedCount: 0 });
        }
        for (const text of [`【解锁：${word}】`, `【解锁 ${word}】新成就`, `【解锁${word}】`, `他【解锁】了${word}`, `[unlock ${word}] 完成`]) {
            expect(extractAppLockDirectives(text), text).toEqual({ cleanedText: text, directives: [], malformedCount: 0 });
        }
    });

    it('叙述里的「上锁」「解除」不当指令，正文原样保留', () => {
        const text = '解除了误会就好。\n我想给你的手机上锁 30 分钟\n  [链接]  ';
        expect(extractAppLockDirectives(text)).toEqual({ cleanedText: text, directives: [], malformedCount: 0 });
    });

    it('不吞别的动作标签', () => {
        const text = '[[ACTION:TRANSFER:520]] [[ACTION:CHANGE_SCHEDULE | 18:30 | 去超市]]';
        expect(extractAppLockDirectives(text).cleanedText).toBe(text);
    });

    it('留言里多写的竖线换成斜杠，不丢字', () => {
        expect(extractAppLockDirectives('[[ACTION:LOCK | app | 彼方 | 45 | 睡觉 | 明天见]]').directives)
            .toEqual([{ op: 'lock', kind: 'app', target: '彼方', minutes: 45, note: '睡觉/明天见' }]);
    });

    it('零依赖：浏览器和 Worker 共用，不许有任何 import', () => {
        const source = readFileSync(new URL('./appLockParse.ts', import.meta.url), 'utf8');
        expect(source).not.toMatch(/^\s*import\s/m);
    });
});

describe('叙述里的括号词不当成标签', () => {
    it.each([
        '【解锁】新成就：早睡早起',
        '[锁定] 目标已进入视野',
        '【上锁】门咔哒一声关上了',
        '[unlock] achievement',
        '【解除】警报',
    ])('%s 原样保留、不产生指令', text => {
        const out = extractAppLockDirectives(text);
        expect(out.cleanedText).toBe(text);
        expect(out.directives).toEqual([]);
        expect(out.malformedCount).toBe(0);
    });

    it('单层括号、没有前缀，但参数齐全的仍然认', () => {
        expect(extractAppLockDirectives('好了【上锁 | 应用 | 彼方 | 45】').directives)
            .toEqual([{ op: 'lock', kind: 'app', target: '彼方', minutes: 45 }]);
        expect(extractAppLockDirectives('[解锁 | app | 彼方]').directives)
            .toEqual([{ op: 'unlock', kind: 'app', target: '彼方' }]);
    });

    it('双层括号或带 ACTION 前缀的，不带目标的解锁照常认', () => {
        expect(extractAppLockDirectives('[[UNLOCK]]').directives).toEqual([{ op: 'unlock' }]);
        expect(extractAppLockDirectives('[ACTION:UNLOCK]').directives).toEqual([{ op: 'unlock' }]);
    });
});
