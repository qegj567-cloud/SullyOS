// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { illustrationIndex, motifs, parseShop, places, shopPrompt, type Place } from './catalog';
import { sampleShop } from './fifthSamples.testdata';
import { Shops } from './Shops';

describe('圣诞街店铺成稿', () => {
    it.each(places)('%s 的两组测试稿符合各自的生成合同', place => {
        const fields = Object.keys(JSON.parse(shopPrompt(place).split('\n').at(-1)!));
        expect(fields).not.toContain('art');
        expect(fields).not.toContain('shell');
        expect(fields).not.toContain('peerShell');
        const offline = sampleShop(place, false);
        for (const text of [offline, sampleShop(place, true)]) {
            expect(Object.keys(text)).toEqual(fields);
            expect(parseShop(place, JSON.parse(JSON.stringify(text)))).toEqual(text);
        }
        expect(JSON.stringify(offline)).not.toMatch(/小满|苏利|摄政王|通缉令|伞界以东|四十七天|十七次/);
    });
    it('拒绝串店、残缺、嵌套和危险字段，移除未登记内容，不因字段较长拒收', () => {
        const shop = sampleShop('shop', true);
        expect(parseShop('theatre', shop)).toBeNull();
        for (const reply of [undefined, '', [], '<script>', '\u202e', 'https://example.org']) {
            expect(parseShop('shop', { ...shop, reply })).toBeNull();
        }
        const longShop = { ...shop, title: '店'.repeat(120), reply: '回'.repeat(1200) };
        expect(parseShop('shop', longShop)).toEqual(longShop);
        expect(parseShop('shop', { ...shop, scratch: '未登记内容' })).toEqual(shop);
    });
    it.each(Object.keys(motifs) as Array<keyof typeof motifs>)('%s 缺少扩展、老剧本和插画枚举异常时仍能进店', place => {
        const sample = sampleShop(place, true);
        const base = Object.fromEntries(Object.entries(sample).slice(0, -5));
        expect(parseShop(place, base)).toEqual(base);
        const badExtras = Object.fromEntries(Object.keys(sample).slice(-5).map(field => [field, ['坏字段']]));
        expect(parseShop(place, { ...base, ...badExtras, art:'假图案' })).toEqual(base);
        for (const art of motifs[place]) expect(parseShop(place, { ...base, art })?.art).toBe(art);
    });
    it('本机选图优先匹配靠前的意象，无匹配时重看仍是同一张，旧款可沿用', () => {
        const rules = [/雨/,/车/,/太空/,/雪/];
        expect(illustrationIndex('太空列车开进雨里', rules)).toBe(2);
        expect(illustrationIndex('太空列车开进雨里', rules, 1)).toBe(1);
        const first = illustrationIndex('无名短片', rules);
        expect(first).toBeGreaterThanOrEqual(0);
        expect(first).toBeLessThan(rules.length);
        expect(illustrationIndex('无名短片', [...rules])).toBe(first);
    });
});

describe('圣诞街互动', () => {
    afterEach(() => vi.unstubAllGlobals());
    it.each(places)('%s 主体缺失时不补写、不能领取纪念品，仍可退回收藏', place => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const el = document.createElement('div');
        const root = createRoot(el);
        const onExit = vi.fn(), onDone = vi.fn();
        try {
            const text = { ...sampleShop(place, true), title: '' };
            act(() => root.render(createElement(Shops, { place, text, name:'苏利', user:'小满', album:true, onDone, onExit })));
            expect(el.textContent).toContain('暂时无法展示');
            expect(el.textContent).not.toContain(sampleShop(place, false).title);
            expect(el.querySelector('[data-act="shop-done"]')).toBeNull();
            act(() => el.querySelector<HTMLButtonElement>('[data-act="shop-back"]')!.click());
            expect(onExit).toHaveBeenCalledOnce();
            expect(onDone).not.toHaveBeenCalled();
        } finally {
            act(() => root.unmount());
        }
    });
    it('无扩展的旧稿可直接游玩，不补写缺失章节或开放空白入口', () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const el = document.createElement('div');
        const root = createRoot(el);
        const missing = {
            portrait: ['trial-0','trial-1','note'],
            cinema: ['outtake','alt','commentary','foley'],
            awards: ['inspect','backstage'],
            theatre: ['prop','aside','heckle','finale'],
        };
        try {
            for (const place of Object.keys(missing) as (keyof typeof missing)[]) {
                const sample = sampleShop(place, true);
                const text = Object.fromEntries(Object.entries(sample).slice(0, -5));
                act(() => root.render(createElement(Shops, { place, text, name:'苏利', user:'小满', onDone:vi.fn(), onExit:vi.fn() })));
                expect(el.textContent).toContain(sample.title);
                for (const key of missing[place]) expect(el.querySelector('[data-act="' + place + '-' + key + '"]')).toBeNull();
                expect(el.querySelector('[data-act="shop-done"]')).not.toBeNull();
            }
        } finally {
            act(() => root.unmount());
        }
    });
    it('回看时损坏的附加节目不阻断合法的原剧本', () => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const el = document.createElement('div');
        const root = createRoot(el);
        const text = sampleShop('cinema',true);
        // Simulate an old persisted object before any read-time cleanup.
        Object.assign(text, { art:'自定义', outtake:{label:'不可渲染'}, endingB: ['越界'] });
        try {
            act(() => root.render(createElement(Shops, { place:'cinema', text, name:'苏利', user:'小满', onDone:vi.fn(), onExit:vi.fn() })));
            expect(el.textContent).toContain(text.first);
            expect(el.querySelector('[data-act="cinema-outtake"]')).toBeNull();
            expect(el.querySelector('[data-act="cinema-alt"]')).toBeNull();
            expect(el.querySelector('.fs-palette')).toBeNull();
        } finally {
            act(() => root.unmount());
        }
    });
    const routes: Record<Place, [string[], string, string]> = {
        shop: [['shop-appeal'], '摄政王正在保温', '已申诉'],
        portrait: [['portrait-0','portrait-2','portrait-trial-0','portrait-trial-1','portrait-note','portrait-object'], '研究员因严重影响实验结果被调查', '调查通报'],
        cinema: [['cinema-project','cinema-project','cinema-alt','cinema-alt','cinema-commentary','cinema-foley','cinema-outtake','cinema-expose'], '手机防水', '第3格胶片'],
        awards: [['awards-vote-0','awards-vote-1','awards-vote-2','awards-inspect','awards-open','awards-reverse','awards-backstage'], '歪门斜道', '反颁'],
        theatre: [['theatre-prop','theatre-aside','theatre-object','theatre-swap','theatre-heckle','theatre-finale'], '幕布犹豫', '换手纸偶'],
    };
    it.each(places)('%s 不用选插画或自填内容，仍可读到各段并带走纪念品', place => {
        vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
        const el = document.createElement('div');
        const root = createRoot(el);
        const onDone = vi.fn();
        const onExit = vi.fn();
        function click(id: string) {
            const btn = el.querySelector<HTMLButtonElement>('[data-act="' + id + '"]')!;
            act(() => btn.click());
        }
        try {
            const text = sampleShop(place, true);
            const company = createElement('aside', { id: 'chat' }, '和同伴说两句');
            act(() => root.render(createElement(Shops, { place, text, name:'苏利', user:'小满', onDone, onExit, company })));
            expect(el.querySelector('.fs-palette, [data-act*="-art-"], textarea, [data-act=shop-design]')).toBeNull();
            if (place === 'portrait') {
                const study = el.querySelector('.fs-study')!;
                expect(study.querySelector('dl')?.textContent).toBe('观察对象小满研究员苏利');
                const find = study.querySelector('dl + p')!;
                expect(find.textContent).toBe(text.find);
                expect(find.compareDocumentPosition(study.querySelector('[data-act="portrait-lens"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
                expect(study.querySelector('[data-act="portrait-1"]')?.getAttribute('aria-pressed')).toBe('true');
                expect(study.querySelector('.fs-note')?.textContent).toBe(text.behavior);
            }
            if (place === 'cinema') {
                expect(el.querySelector('.fs-screen')?.textContent).toContain('苏利 拍给 小满');
                expect(el.querySelector('.fs-select, [data-act=cinema-alt]')).toBeNull();
                expect(el.querySelector('.fs-drizzle')).not.toBeNull();
                expect(el.textContent).toContain(text.first);
            }
            const [actions, reveal, item] = routes[place];
            for (const id of actions) {
                click(id);
                if (id === 'theatre-swap') {
                    expect(el.querySelector('textarea, [data-act=theatre-play]')).toBeNull();
                    expect(el.querySelector('.fs-script')!.textContent).toContain(text.swap);
                }
                if (id === 'cinema-project') {
                    expect(el.querySelector('.fs-drizzle')).not.toBeNull();
                    expect(el.textContent).toContain(el.querySelector('[data-act=cinema-alt]') ? text.third : text.second);
                }
                if (id === 'cinema-alt') {
                    const alt = el.querySelector('[data-act="cinema-alt"]')!.getAttribute('aria-pressed') === 'true';
                    expect(el.textContent).toContain(alt ? text.endingB : text.third);
                }
                if (id.startsWith('awards-vote-')) expect(el.textContent).toContain([text.evidenceA,text.evidenceB,text.evidenceC][Number(id.at(-1))]);
                if (id==='portrait-0' || id==='portrait-2') expect(el.querySelector('.fs-note')?.textContent).toBe(id==='portrait-0' ? text.habitat : text.call);
                if (id.startsWith('portrait-trial-')) expect(el.textContent).toContain(id.endsWith('0') ? text.experimentA : text.experimentB);
            }
            expect(el.textContent).toContain(reveal);
            expect(el.querySelector('#chat')!.compareDocumentPosition(el.querySelector('[data-act="shop-done"]')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
            click('shop-done');
            expect(onDone).toHaveBeenCalledWith(expect.stringContaining(item));
            click('shop-exit');
            expect(onExit).toHaveBeenCalledOnce();
        } finally {
            act(() => root.unmount());
        }
    });
});
