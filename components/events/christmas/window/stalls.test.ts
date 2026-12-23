// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Shops } from './Shops';
import {
    counter, finish, lookOf, pieces, places, prediction, rewrite, scene, sitter,
} from './stalls';
import type { Draft, ShopContext, Visit, Place, Voice } from './stalls';

const make = (place: Place, voice: Voice = 'quiet'): ShopContext => ({
    place, name: '冬冬', user: '小鹿', voice,
});
const changes = ['same','early','swap'] as const;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const dispose: (() => void)[] = [];
afterEach(() => { dispose.splice(0).reverse().forEach(fn => fn()); });

// Recreate the controlled props from serialized data on every interaction.
// Do not rely on ephemeral component state to restore a shop.
function mount(ctx: ShopContext, initial?: Draft) {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const calls: string[] = [];
    const visits: Visit[] = [];
    let draft = initial;
    const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const saved = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = true;
    function render() {
        root.render(createElement(Shops, { ...ctx, draft,
            onDraft(value) { draft = clone(value); calls.push('draft'); render(); },
            onBoundary(choice) { calls.push(choice); },
            onComplete(v) { visits.push(clone(v)); },
        }));
    }
    act(render);
    dispose.push(() => {
        act(() => root.unmount());
        host.remove();
        env.IS_REACT_ACT_ENVIRONMENT = saved;
    });
    function click(id: string) {
        const selector = id === 'next' ? '[data-stall-next]' : `[data-stall-action="${id}"]`;
        const el = host.querySelector<HTMLButtonElement>(selector);
        expect(el, `${ctx.place} requires ${id}`).toBeTruthy();
        act(() => el!.click());
    }
    function enter(text: string) {
        const input = host.querySelector<HTMLInputElement>('[data-stall-input]')!;
        act(() => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
    }
    const reveal = () => counter[ctx.place].open.forEach(() => click('open'));
    return { host, visits, calls, click, enter, reveal, draft: () => draft!, text: () => host.textContent ?? '' };
}

describe('五店 · 从外壳到第一次带走', () => {
    it.each(places)('%s 的未揭晓文字不挂入页面，展开后可倒翻，刷新不丢页', place => {
        const ctx = { ...make(place), script: { title: '仅揭晓后', part1: '第一页的声音', part3: '尾页的声音', result: '最后一声' } };
        const ui = mount(ctx);
        expect(ui.text()).not.toContain('仅揭晓后');
        expect(ui.text()).not.toContain('第一页的声音');
        ui.click('open');
        expect(ui.text()).toContain('第一页的声音');
        if (place !== 'portrait') expect(ui.text()).not.toContain('尾页的声音');
        const restored = mount(ctx, ui.draft());
        expect(restored.text()).toBe(ui.text());
        restored.click('more');
        restored.click('back');
        restored.reveal();
        expect(restored.text()).toContain('尾页的声音');
        expect(restored.text()).not.toContain('最后一声');
        restored.click('play');
        expect(restored.text()).toContain('最后一声');
        restored.click('complete');
        expect(restored.visits).toHaveLength(1);
        expect(restored.visits[0]).toMatchObject({ place, choice: 'play', result: '最后一声' });
    });

    it('五条单站和二十条有序双站的剧情可独立进入，第二轮新店不冒充重访', () => {
        const routes = places.flatMap(place => [ [place], ...places.filter(p => p !== place).map(p => [place,p]) ]);
        expect(new Set(routes.map(r => r.join('/'))).size).toBe(25);
        let replays = 0, extra = 0;
        for (const route of routes) {
            let first: Visit | undefined;
            for (const place of route) {
                const ctx: ShopContext = { ...make(place), first };
                const v: Visit = finish(ctx, {}, 'play').finished!.visit;
                expect(v.place).toBe(place);
                expect(v.lead.length).toBeGreaterThan(8);
                expect(v.result).toBe(scene(ctx).result);
                const same = clone(v);
                for (const change of changes) {
                    const r = rewrite({ ...ctx, previous: v }, {}, change).finished!;
                    expect(r.visit.rewrite).toBe(change);
                    expect(r.visit.lead).toBe(v.lead);
                    expect(r.visit.result === v.result).toBe(change === 'same');
                    expect(r.visit.prop === v.prop).toBe(change === 'same');
                    expect(r.visit.event === v.event).toBe(change === 'same');
                    replays++;
                }
                expect(v).toEqual(same);
                first ??= v;
            }
            for (const place of places.filter(p => !route.includes(p))) {
                const v = finish({ ...make(place), first }, {}, 'play').finished!.visit;
                expect(v.rewrite).toBeUndefined();
                extra++;
            }
        }
        expect({ replays, extra }).toEqual({ replays: 135, extra: 80 });
    });

    it.each(places)('%s 的角色差异体现在进店动作，普通角色没有萨利的称呼和往事', place => {
        const voices: Voice[] = ['sully','quiet','grand','friend'];
        expect(new Set(voices.map(v => scene(make(place,v)).scene)).size).toEqual(4);
        for (const v of voices.slice(1)) {
            const s = scene(make(place,v));
            expect(Object.values(s).join('')).not.toMatch(/小满|萨利|谈恋爱|这辈子|上次你/);
        }
    });
});

describe('接受修正和停演', () => {
    it.each(places)('%s 的原话、输入与被推翻的解读不会进纠正或换题的草稿、纪念物和二周目', place => {
        const script = Object.fromEntries(['title','scene','part1','part2','part3','lead','result','interlude',
            'play','correct','drop','same','early','swap','guess','match','miss'].map(k => [k, '已屏蔽的题材']));
        const ctx = { ...make(place), script };
        for (const choice of ['correct','drop'] as const) {
            const ui = mount(ctx);
            ui.click('open');
            expect(ui.text()).toContain('已屏蔽的题材');
            if (choice === 'correct') ui.click('more');
            ui.click(choice);
            if (choice === 'correct') {
                ui.enter('换成今天的热栗子');
                ui.click('approve');
                expect(ui.text()).toContain('换成今天的热栗子');
            }
            expect(ui.calls.slice(-2)).toEqual(['draft',choice]);
            expect(ui.text()).not.toContain('已屏蔽的题材');
            expect(JSON.stringify(ui.draft())).not.toContain('已屏蔽的题材');
            ui.click('complete');
            const previous = ui.visits[0];
            expect(previous.choice).toBe(choice);
            for (const change of changes) {
                const again = { ...ctx, previous };
                expect(prediction(again)).not.toContain('已屏蔽的题材');
                const d = rewrite(again, {}, change);
                expect(JSON.stringify(d)).not.toContain('已屏蔽的题材');
                if (choice === 'correct') expect(d.finished?.visit.correction).toBe('换成今天的热栗子');
                if (choice === 'drop') expect(d.finished?.visit.prop).toContain('灯');
            }
        }
    });

    it('恶意字符串只作纯文本。逐字段缺失回退，未选分支不会进入纪念物', () => {
        const ctx = { ...make('shop'), script: { scene: '<img src=x onerror=alert(1)>', part1: '', swap: '换牌尚未发生' } };
        const ui = mount(ctx);
        expect(ui.text()).toContain('<img');
        expect(ui.host.querySelector('img')).toBeNull();
        ui.click('next');
        expect(ui.text()).toContain('灵感来源');
        ui.click('more');
        ui.click('correct');
        ui.enter('<script>坏标签</script>');
        ui.click('approve');
        expect(ui.host.querySelector('script')).toBeNull();
        expect(ui.text()).toContain('<script>');
        expect(JSON.stringify(ui.draft())).not.toContain('换牌尚未发生');
    });
});

describe('可亲手改写的动作', () => {
    it.each(places)('%s 在原动作之后停住，照旧读存档，另两种干预更新物件和台词', place => {
        const ctx = make(place);
        const previous = { ...finish(ctx,{},'play').finished!.visit, lead: '铃响前的准备动作', result: '首轮原声' };
        for (const change of changes) {
            const ui = mount({ ...ctx, previous, script: { guess: '我猜会抢先', match: '猜到了', miss: '猜错啦',
                same:'还是这一版', result:'不该读的伪原声', early:'抢先的新戏', swap:'交换的新戏' } });
            expect(ui.text()).toContain(previous.lead);
            expect(ui.text()).toContain('我猜会抢先');
            expect(ui.text()).not.toContain(previous.result);
            ui.click(change);
            expect(ui.text()).toContain(change === 'early' ? '猜到了' : '猜错啦');
            expect(ui.text()).not.toContain('不该读的伪原声');
            expect(ui.text().includes(previous.result)).toBe(change === 'same');
            ui.click('complete');
            expect(ui.visits[0].result).toBe({ same: '首轮原声', early: '抢先的新戏', swap: '交换的新戏' }[change]);
        }
    });

    it('每一页均可单独按铃，重读仍保留最后一条投诉，换题就收起', () => {
        const ui = mount(make('shop'));
        ui.click('open');
        ui.click('more');
        ui.click('complain');
        expect(ui.text()).toContain('仅供想象');
        ui.click('open');
        ui.click('more');
        ui.click('complain');
        ui.click('open');
        ui.click('more');
        ui.click('back');
        ui.click('more');
        expect(ui.text()).toContain('要不要都行');
        ui.click('open');
        ui.click('more');
        ui.click('list');
        expect(ui.draft().finished!.visit.event).toContain('投诉了注意事项');
    });

    it('一对四层肖像可拆开、只换一处。猜错帽子和猜中都会接戏', () => {
        const ctx = make('portrait');
        const ui = mount(ctx);
        ui.click('customize');
        const selects = ui.host.querySelectorAll('select');
        expect(selects).toHaveLength(4);
        act(() => {
            selects[3].value='2';
            selects[3].dispatchEvent(new Event('change',{bubbles:true}));
        });
        ui.reveal();
        expect(ui.host.querySelectorAll('svg[role=img]')).toHaveLength(2);
        ui.click('more');
        ui.click('split');
        expect(ui.host.querySelector('[data-split=true]')).toBeTruthy();
        ui.click('reason-1');
        ui.click('replace');
        ui.click('reason-0');
        ui.click('replace');
        ui.click('play');
        const previous = ui.draft().finished!.visit;
        expect(previous.pair![1][3]).toBe(2);
        expect(previous.pair![0].slice(1)).toEqual(sitter.quiet.slice(1));
        const expected = lookOf(ctx,{})[0][2];
        for (const guess of [expected, (expected + 1) % 3]) {
            const v = rewrite({ ...ctx, previous }, { guess }, 'early').finished!.visit;
            expect(v.line).toContain(guess === expected ? '一样的帽子摞' : '不一样的帽子');
            expect(v.event).toContain(pieces[2][guess]);
        }
    });

    it('剪掉一格只保留下张的正文，拒绝颁奖后不复述奖名，纸偶确实拿到了代写台词', () => {
        const cinema = mount({ ...make('cinema'), script: { part1: '不保留的胶片', part2: '留下的胶片' } });
        cinema.reveal();
        cinema.click('more');
        cinema.click('pause');
        cinema.click('frame-0');
        cinema.click('cut');
        expect(cinema.text()).toContain('留下的胶片');
        expect(cinema.text()).not.toContain('不保留的胶片');
        const award = mount(make('awards'));
        award.reveal();
        award.click('more');
        award.click('decline');
        expect(award.text()).toContain('空白绶带');
        expect(award.text()).not.toContain('最佳空座');
        const theatre = mount(make('theatre'));
        theatre.reveal();
        theatre.click('customize');
        theatre.enter('再给我一盏灯！');
        theatre.click('play');
        theatre.click('move');
        expect(theatre.draft().finished?.visit.line).toBe('再给我一盏灯！');
    });
});

describe('五店的引导层次', () => {
    it.each(places)('%s 翻页不继承工具栏，每页一个主动作且始终可拒聊', place => {
        const ui = mount(make(place));
        const find = (id: string) => ui.host.querySelector('[data-stall-action="'+id+'"]');
        for (let i = 0; i <= counter[place].open.length; ++i) {
            expect(ui.host.querySelectorAll('[data-stall-next]')).toHaveLength(1);
            expect(find('drop')).toBeTruthy();
            expect(find('correct')).toBeNull();
            expect(find('back')).toBeNull();
            expect(ui.host.querySelectorAll('[data-stall-action]').length).toBeLessThanOrEqual(4);
            if (i) {
                ui.click('more');
                expect(find('correct')).toBeTruthy();
                expect(find('back')).toBeTruthy();
                expect(find('more')?.getAttribute('aria-expanded')).toBe('true');
            }
            ui.click('next');
        }
        expect(ui.host.querySelector('[data-stall-event]')?.textContent).toContain(ui.draft().finished!.visit.event);
        expect(find('complete')).toBeTruthy();
    });

    it.each(places)('%s 重访不先弹出编辑项，三种做法都能直接选；自写内容可预览', place => {
        const ctx = make(place);
        const previous = finish(ctx,{},'play').finished!.visit;
        const ui = mount({ ...ctx, previous });
        expect(ui.host.querySelectorAll('.six-replay > button')).toHaveLength(3);
        expect(ui.host.querySelector('input')).toBeNull();
        ui.click('customize');
        if (place === 'portrait') ui.click('hat-1');
        else ui.enter('我抢到了。');
        ui.click('customize');
        expect(ui.text()).toContain(place === 'portrait' ? pieces[2][1] : '我抢到了。');
        ui.click('early');
        expect(ui.host.querySelector('[data-stall-event]')?.textContent).toContain('抢先');
        if (place !== 'portrait') expect(ui.draft().finished!.visit.line).toBe('我抢到了。');
    });
});

describe('五种纸件', () => {
    it.each(places)('%s 按页印制，长正文保留为独立可读文本，装饰与主动作分开', place => {
        const long = '这是在雪地里遇到的小插曲。'.repeat(27);
        const ui = mount({ ...make(place), script: { part1: long, title: '今晚的约会' } });
        expect(ui.host.querySelector('[data-stock]')).toBeNull();
        ui.click('open');
        const target = ui.host.querySelector('[data-stock="' + place + '"] .six-leaf')!;
        expect(target.querySelector('p')?.textContent).toBe(long);
        expect(target.querySelector('.six-imprint svg')?.getAttribute('aria-hidden')).toBe('true');
        expect(target.querySelector('button')).toBeNull();
        expect(target.querySelectorAll('p svg')).toHaveLength(0);
        if (place === 'cinema' || place === 'shop') {
            const stamp = place === 'cinema' ? '[data-punched=true]' : '[data-printed=true]';
            expect(target.querySelectorAll(stamp)).toHaveLength(1);
            ui.click('open');
            expect(ui.host.querySelectorAll(stamp)).toHaveLength(place === 'cinema' ? 2 : 1);
        }
        expect(ui.host.querySelectorAll('[data-stall-next]')).toHaveLength(1);
    });
});
