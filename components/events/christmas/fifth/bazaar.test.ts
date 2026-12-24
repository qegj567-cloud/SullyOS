// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bazaar } from './Bazaar';
import { bazaarFields, skinKeys } from './bazaarScript';
import { parseShop, shopPrompt, type StoreText } from './catalog';
import { sampleShop } from './fifthSamples.testdata';

const demo: StoreText = { ...sampleShop('shop', true), shell: 'press', peerShell: 'clock' };
const old = Object.fromEntries(Object.entries(demo).filter(([key]) => !(key in bazaarFields) && key !== 'shell' && key !== 'peerShell'));

function open(text: StoreText = demo) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const el = document.createElement('div');
    const root = createRoot(el);
    const onDone = vi.fn();
    const company = createElement('aside', { id: 'chat' }, '刚才的事，你可别在街上讲。');
    act(() => root.render(createElement(Bazaar, { text, name: '苏利', user: '小满', company, onDone })));
    const get = (id: string) => el.querySelector<HTMLElement>('[data-act="shop-' + id + '"]')!;
    function click(...keys: string[]) {
        for (const id of keys) act(() => get(id).click());
    }
    return { el, onDone, get, click, close: () => act(() => root.unmount()) };
}

describe('百货的两件限量款', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('旧票根保留第一件，不补赠品、试用或互评，正面和底部都没有入口', () => {
        expect(parseShop('shop', old)).toEqual(old);
        expect(parseShop('shop', { ...old, shell: '__proto__', peerShell: 'pot', peerReview: {},
            peerReply: 'https://example.org', peerTitle: '<i>' })).toEqual(old);
        const longExtras = { peerAppeal: '诉'.repeat(120), roastA: '评'.repeat(1200) };
        expect(parseShop('shop', { ...old, ...longExtras })).toEqual({ ...old, ...longExtras });
        const partial = parseShop('shop', { ...old, peerTitle: '缺了一页的料', roastA: '别串台' })!;
        const { el, get, click, onDone, close } = open(partial);
        try {
            expect(el.textContent).toContain(old.title);
            for (const id of ['peer', 'test', 'duel', 'next']) expect(get(id)).toBeNull();
            expect(el.textContent).not.toMatch(/别串台|早朝闹钟|缺了一页|随单赠品|双人/);
            click('done');
            expect(onDone).toHaveBeenCalledWith(old.title);
        } finally { close(); }
    });

    it('第二件只展示已有的字段，互评缺一方时不能通过下一步进入', () => {
        const text = parseShop('shop', { ...demo, peerReceipt: undefined, peerTrial: [], roastB: '' })!;
        const { el, get, click, close } = open(text);
        try {
            expect(get('duel')).toBeNull();
            click('test', 'appeal', 'next');
            expect(el.textContent).toContain(demo.peerTitle);
            expect(el.textContent).toContain(demo.peerReview);
            expect(el.textContent).not.toContain(demo.receipt);
            expect(el.querySelector('.bz-test')).toBeNull();
            for (const id of ['test', 'appeal', 'duel', 'next']) expect(get(id)).toBeNull();
        } finally { close(); }
    });

    it('互评可单独阅读，缺失的对质和退货结果不会凭空补全', () => {
        const text = parseShop('shop', { ...demo, comebackB: undefined, verdictA: [] })!;
        const { el, get, click, close } = open(text);
        try {
            click('next', 'next');
            expect(el.textContent).toContain(demo.roastB);
            expect(el.textContent).not.toContain(demo.comebackA);
            for (const id of ['rebut', 'vote-a', 'vote-b']) expect(get(id)).toBeNull();
        } finally { close(); }
    });

    it.each(['a', 'b'])('两款分别试用、申诉。当面对质退 %s 后收起选择，保留回执', side => {
        const { el, get, click, close, onDone } = open();
        try {
            click('test', 'appeal');
            expect(el.textContent).toContain(demo.trial);
            expect(el.textContent).toContain(demo.receipt);
            click('next');
            expect(el.textContent).toContain(demo.peerTitle);
            expect(el.textContent).not.toContain(demo.peerReceipt);
            click('test', 'appeal');
            expect(el.textContent).toContain(demo.peerTrial);
            expect(el.textContent).toContain(demo.peerReceipt);
            click('mine');
            expect(el.textContent).toContain(demo.receipt);
            click('duel');
            expect(el.textContent).toContain(demo.roastA);
            expect(el.textContent).toContain(demo.roastB);
            expect(el.textContent).not.toContain(demo.comebackA);
            click('rebut', 'vote-' + side);
            expect(el.textContent).toContain(demo.comebackA);
            expect(el.textContent).toContain(demo.comebackB);
            expect(get('vote-a')).toBeNull();
            expect(get('vote-b')).toBeNull();
            click('mine', 'duel');
            expect(el.textContent).not.toContain(side === 'a' ? demo.verdictB : demo.verdictA);
            expect(el.textContent).toContain(side === 'a' ? demo.verdictA : demo.verdictB);
            expect(el.querySelector('.bz-parcel [data-skin]')?.getAttribute('data-skin')).toBe(side === 'a' ? demo.shell : demo.peerShell);
            expect(get('done').previousElementSibling?.id).toBe('chat');
            click('done');
            expect(onDone).toHaveBeenCalledWith(demo.title + ' × ' + demo.peerTitle + ' · 已申诉 · 退回' + side.toUpperCase() + '款');
        } finally { close(); }
    });

    it('没有手作或重复称重，换款自动展示当前款的外壳和价格', () => {
        const { el, get, click, close, onDone } = open();
        try {
            for (const key of ['mine','peer']) {
                const skin = key === 'mine' ? demo.shell : demo.peerShell;
                const price = key === 'mine' ? demo.price : demo.peerPrice;
                click(key, 'test', 'appeal');
                for (const id of ['design', 'weigh', 'original', 'list']) expect(get(id)).toBeNull();
                expect(el.querySelector('input,textarea,.bz-skins')).toBeNull();
                expect(el.querySelector('.bz-price [data-skin]')?.getAttribute('data-skin')).toBe(skin);
                expect(el.querySelector('.bz-price')?.textContent).toContain(price);
                expect(el.querySelector('.bz-test [data-skin]')?.getAttribute('data-skin')).toBe(skin);
                expect(get('appeal').getAttribute('aria-expanded')).toBe('true');
            }
            expect(onDone).not.toHaveBeenCalled();
        } finally { close(); }
    });

    it('不再索要插画代号，旧票根的六种外壳仍按原样展示', () => {
        expect(shopPrompt('shop')).not.toMatch(/shell|peerShell|手写|包装代号/);
        for (const shell of skinKeys) {
            const entry = parseShop('shop', { ...demo, shell })!;
            const { get, close } = open(entry);
            try {
                expect(get('mine').querySelector('[data-skin]')?.getAttribute('data-skin')).toBe(shell);
            } finally { close(); }
        }
    });

    it('新商品在本机按文案匹配，缺提示时同一对商品每次重看仍有各自的包装', () => {
        vi.stubGlobal('fetch', vi.fn());
        function pair(title: string, peerTitle: string) {
            const { el, close } = open({ ...old, title, pitch: '有货', peerTitle, peerPitch: '有货' });
            try {
                return Array.from(el.querySelectorAll('.bz-pair [data-skin]'), svg => svg.getAttribute('data-skin'));
            } finally { close(); }
        }
        expect(pair('私藏的醋罐头', '半夜广播')).toEqual(['tin', 'radio']);
        expect(pair('起床服务', '临时通行证')).toEqual(['clock', 'press']);
        expect(pair('盲盒', '雪花寄存')).toEqual(['box', 'jar']);
        const unseen = pair('无题', '未定');
        expect(new Set(unseen).size).toBe(2);
        expect(pair('无题', '未定')).toEqual(unseen);
        expect(fetch).not.toHaveBeenCalled();
    });
});
