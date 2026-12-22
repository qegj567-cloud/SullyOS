// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Bazaar } from './Bazaar';
import { bazaarFields, skinKeys } from './bazaarScript';
import { parseShop, type StoreText } from './catalog';
import { sampleShop } from './fifthSamples.testdata';

const demo = sampleShop('shop', true);
const old = Object.fromEntries(Object.entries(demo).filter(([key]) => !(key in bazaarFields)));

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
    function fill(id: string, value: string) {
        const input = get(id);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value);
        act(() => { input.dispatchEvent(new Event('input', { bubbles: true })); });
    }
    return { el, onDone, get, click, fill, close: () => act(() => root.unmount()) };
}

describe('百货的两件限量款', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('旧票根保留第一件，不补赠品、试用或互评，正面和底部都没有入口', () => {
        expect(parseShop('shop', old)).toEqual(old);
        expect(parseShop('shop', { ...old, shell: '__proto__', peerShell: 'pot', peerReview: {},
            peerReply: 'https://example.org', peerTitle: '<i>', peerAppeal: 'A'.repeat(49), roastA: 'x'.repeat(421) })).toEqual(old);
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

    it('两款分别试用、申诉。互评、当面对质、退不同货各有回音', () => {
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
            click('rebut', 'vote-a');
            expect(el.textContent).toContain(demo.comebackA);
            expect(el.textContent).toContain(demo.comebackB);
            expect(el.textContent).toContain(demo.verdictA);
            expect(el.querySelector('.bz-parcel [data-skin]')?.getAttribute('data-skin')).toBe(demo.shell);
            click('vote-b');
            expect(el.textContent).not.toContain(demo.verdictA);
            expect(el.textContent).toContain(demo.verdictB);
            expect(el.querySelector('.bz-parcel [data-skin]')?.getAttribute('data-skin')).toBe(demo.peerShell);
            expect(get('done').previousElementSibling?.id).toBe('chat');
            click('done');
            expect(onDone).toHaveBeenCalledWith(demo.title + ' × ' + demo.peerTitle + ' · 已申诉 · 退回B款');
        } finally { close(); }
    });

    it('重新称重仍使用当前款的外壳和价格，保留试用与申诉进度', () => {
        const { el, get, click, close, onDone } = open();
        try {
            for (const key of ['mine','peer']) {
                const skin = key === 'mine' ? demo.shell : demo.peerShell;
                const price = key === 'mine' ? demo.price : demo.peerPrice;
                click(key, 'test', 'appeal', 'weigh');
                expect(get('weigh').querySelector('[data-skin]')?.getAttribute('data-skin')).toBe(skin);
                expect(get('weigh').textContent).toContain(price);
                expect(el.querySelector('.bz-test [data-skin]')?.getAttribute('data-skin')).toBe(skin);
                expect(get('appeal').getAttribute('aria-expanded')).toBe('true');
            }
            expect(onDone).not.toHaveBeenCalled();
        } finally { close(); }
    });

    it('六种外壳都能上架署名手作。空白不代写，换回原装后还能找回手作版', () => {
        const { el, get, click, fill, close } = open();
        const drawings = new Set<string>();
        try {
            click('design');
            fill('name', '  ');
            click('list');
            expect(get('list').hasAttribute('disabled')).toBe(true);
            for (const shell of skinKeys) {
                click('design', 'skin-' + shell);
                fill('name', '手作' + shell);
                click('list');
                drawings.add(get('peer').querySelector('svg')!.innerHTML);
                expect(el.querySelector('h1')!.textContent).toBe('手作' + shell);
                expect(el.querySelector('.bz-paper p')).toBeNull();
                for (const id of ['test', 'weigh', 'appeal', 'duel', 'next']) expect(get(id)).toBeNull();
            }
            expect(drawings.size).toBe(skinKeys.length);
            const handMade = el.querySelector('h1')!.textContent;
            click('original');
            expect(el.querySelector('h1')!.textContent).toBe(demo.peerTitle);
            expect(get('duel')).not.toBeNull();
            click('original');
            expect(el.querySelector('h1')!.textContent).toBe(handMade);
            expect(get('duel')).toBeNull();
        } finally { close(); }
    });

    it('即使旧票根没有第二件也能上架手作，只显示玩家填写的内容，不能借用互评或伪造原装款', () => {
        vi.stubGlobal('fetch', vi.fn());
        const text = { ...old };
        const { el, get, fill, click, close, onDone } = open(text);
        try {
            click('design', 'skin-tin');
            fill('name', '私藏的醋罐头');
            fill('pitch', '私藏一年');
            fill('fault', '私藏的大牙酸掉了 <b>1</b>');
            click('list', 'mine', 'next');
            for (const id of ['test', 'appeal', 'original', 'duel', 'next']) expect(get(id)).toBeNull();
            for (const word of ['私藏的醋罐头', '私藏一年', '私藏的大牙酸掉了 <b>1</b>']) expect(el.textContent).toContain(word);
            expect(el.querySelector('.bz-paper p b')).toBeNull();
            expect(el.textContent).not.toContain(demo.roastA);
            click('done');
            expect(onDone).toHaveBeenCalledWith(demo.title + ' × 自制款');
            expect(fetch).not.toHaveBeenCalled();
            expect(text).toEqual(old);
        } finally { close(); }
    });
});
