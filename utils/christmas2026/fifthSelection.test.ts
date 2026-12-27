import { describe, expect, it } from 'vitest';
import { nightFields } from './fifthResponse';
import { allocate, batchTask, letterPickLimit } from './fifthScript';

const pool = [
    { id: 'm7', month: '2026-01', text: '看流星', rank: 1 },
    { id: 'm2', month: '2026-03', text: '去赶海', rank: 1 },
    { id: 'm1', month: '2026-07', text: '吃火锅', rank: 1 },
    { id: 'm9', month: '2026-07', text: '吃，火锅。', rank: 2 },
];
const scenes = { shop: '给冰块织毛衣', portrait: '收集打哈欠的声音' };

describe('第五分钟 · 开场选材', () => {
    it('从开场回复读取明确编号，跳过坏值，按出现顺序去掉重复编号和同一件事', () => {
        const letter = [' M1 ', null, { id: 'm2', reason: 'm7' }, 2, 'm404', { id: 'M9' }, false];
        const reply = nightFields(JSON.stringify({ plan: { ...scenes, letter }, shop: { title: '百货' } }), 'opening');
        expect(nightFields(JSON.stringify({data:reply}),'opening')).toEqual(reply);
        expect(allocate(pool, reply?.plan)).toEqual({
            shop: [], portrait: [], cinema: [], awards: [], theatre: [], letter: ['m1','m2'], ideas: scenes, year: [],
        });
    });

    it('数字对应原始编号，不能按月内顺位或本轮的数组位置取材', () => {
        const letter = [3, 7, { id: '2' }, { id: 1 }, 1.5, -1, 0];
        expect(allocate(pool, { ...scenes, letter, skip: [' M2 '] })?.letter).toEqual(['m7', 'm1']);
        expect(allocate(pool, { ...scenes, letter: [3] })).toBeUndefined();
    });

    it.each(['m2、 M7，m1', '["m2","m7","m1"]', '[m2, m7, m1]', '2 7 1'])(
        '整个字符串是明确编号列表时可以读取 %s', letter => {
            expect(allocate(pool, { ...scenes, letter })?.letter).toEqual(['m2','m7','m1']);
        },
    );

    it('不从正文、日期、嵌套结构或无效编号猜材料，不补选未被点到的回忆', () => {
        for (const letter of [
            undefined, [null, false, {}, ['m7']], ['m100', { id: 'M3' }], { rank: 1 }, { id: 'm1 m2' },
            'm1，我一直记得', '请选 m7', ['7月1号', '2026-01', 'm1-m7', '1.0', '+2'], { id: { id: 'm1' } },
        ]) expect(allocate(pool, { ...scenes, letter })).toBeUndefined();
        expect(allocate(pool, { ...scenes, letter: ['m1'], skip: ['m1'] })).toBeUndefined();
        expect(allocate(pool, { ...scenes, letter: ['喜欢 m7', 'm2', { text: 'm1' }] })?.letter).toEqual(['m2']);
    });

    it('新票明确不选片段时仍可继续，一家店的场面格式错误不影响其余选材', () => {
        expect(allocate(pool,{...scenes,letter:[]})).toMatchObject({letter:[],year:[],ideas:scenes});
        expect(allocate(pool,{...scenes,us:'总是约早了。',cinema:[],letter:['m7']})).toMatchObject({letter:['m7'],ideas:scenes});
    });

    it('新票兼容明确字符串化的空清单，不能把缺项、坏值或伪造编号当成空选', () => {
        for (const letter of ['[]', ' [ ] ', '\n[\t\r\n ]\n']) {
            const reply = nightFields(JSON.stringify({plan:{...scenes,letter}}),'opening');
            expect(allocate(pool,reply?.plan)).toEqual(allocate(pool,{...scenes,letter:[]}));
        }
        expect(allocate(pool,scenes)).toBeUndefined();
        for (const letter of ['', ' ', 'null', '[null]', '[,]', '[[]]', '["m404"]', '[] 解释', '选 []', '[""]', '[\u00a0]']) {
            expect(allocate(pool,{...scenes,letter})).toBeUndefined();
        }
        expect(allocate(pool,{shop:[],portrait:[],cinema:[],awards:[],theatre:[],letter:'[]'})).toBeUndefined();
    });

    it('去重后仍然最多挑 12 条，不按编号排序', () => {
        const many = Array.from({ length: 15 }, (_, i) => ({ ...pool[0], id: 'm' + (i+1), text: '事件' + i }));
        const order = many.map(m => m.id).reverse();
        const letter = [null, order[0], ...order];
        expect(allocate(many, { ...scenes, letter })?.letter).toEqual(order.slice(0, letterPickLimit));
    });

    it('旧版各店各用编号数组，不能混入新版宽容的编号写法或缺少栏目', () => {
        const old = { shop: ['m1'], portrait: ['m7'], cinema: [], awards: [], theatre: [], letter: ['m2'] };
        expect(allocate(pool, old)).toEqual(old);
        for (const letter of [['m2', null], [2], [{ id: 'm2' }], [' M2 '], 'm2']) {
            expect(allocate(pool, { ...old, letter })).toBeUndefined();
        }
        expect(allocate(pool, { ...old, shop: undefined })).toBeUndefined();
        expect(allocate(pool, { ...old, portrait: 'm7' })).toBeUndefined();
    });

    it('开场明确区分同名的选材场面和店铺成稿', () => {
        const task = batchTask(['shop', 'portrait'], true, 'plan');
        expect(task).toContain('外层同名字段');
        expect(task).toContain('字符串内的引语');
        expect(batchTask(['cinema'], false, 'ideas')).not.toContain('外层同名字段');
    });
});
