import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    PatisserieManifest,
    buildDefaultSelection,
    buildRandomSelection,
    resolvePatisserieAssetUrl,
    paintSlots, partTint, selectedCakeColors,
} from './bankPatisseriePsd';
import BankMochiPetSvg, {
    MOCHI_PRESET_TEMPLATES,
    rollRandomFantasyMochi,
} from '../components/bank/BankMochiPetSvg';
import CafeLoungeView from '../components/bank/CafeLoungeView';
import BankGameMenu from '../components/bank/BankGameMenu';
import { migrateBankStateToV3 } from './bank/bankMigration';
import { openCafeDay } from './bank/cafeWeatherAndZine';
import BankPatisserieStudio from '../components/bank/BankPatisserieStudio';
import { loadPatisserieManifest } from './bankPatisseriePsd';

const PUBLIC_ROOT = path.resolve(__dirname, '../public');
const MANIFEST_PATH = path.join(PUBLIC_ROOT, 'bank/patisserie/manifest.json');

describe('bankPatisseriePsd & patisserie pack integrity', () => {
    const manifest: PatisserieManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

    it('restores legacy recipe colors per selected part and keeps cream and trim independent', () => {
        const layers = { cake_s07: 'cake_s07_p01', cake_s09: 'cake_s09_p02' };
        const colors = selectedCakeColors(layers, { cream: '#ffeecc', cake_s09_p02: '#cc99aa' });
        expect(colors).toEqual({ cake_s07_p01: '#ffeecc', cake_s09_p02: '#cc99aa' });
        expect(partTint('cake_s07_p02', colors)).toBeUndefined();
        delete colors.cake_s07_p01;
        expect(partTint('cake_s07_p01', colors)).toBeUndefined();
        expect(partTint('cake_s09_p02', colors)).toBe('#cc99aa');
    });
    it('十个配方槽位把前排奶油放在水果之后，同一裱花色用于前后两层', () => {
        const stack = paintSlots(manifest.categories.cake);
        const aroundFruit = stack.slice(7, 10);
        expect(aroundFruit.map(s => s.key)).toEqual(['cake_s07', 'cake_s08', 'cake_s07']);
        for (const front of aroundFruit[2].items) {
            expect(fs.existsSync(path.join(PUBLIC_ROOT, front.src))).toBe(true);
            expect(front.src).toBe(aroundFruit[0].items.find(p => p.id === front.id)?.frontSrc);
            expect(partTint(front.id, { cream: '#9988aa' })).toBe('#9988aa');
        }
        expect(partTint('cake_s08_p04', { cream: '#9988aa' })).toBeUndefined();
        expect(partTint('cake_s00_p00', { plate: '#abcdef' })).toBeUndefined();
        expect(partTint('cake_s01_p00', { sponge: 'invalid' })).toBeUndefined();
        expect(paintSlots(manifest.categories.drink)).toBe(manifest.categories.drink.slots);
    });

    it('contains cake, drink, and coffee categories with valid PNG files on disk', () => {
        expect(manifest.canvasSize).toBe(600);

        for (const catKey of ['cake', 'drink', 'coffee'] as const) {
            const cat = manifest.categories[catKey];
            expect(cat.slots.length).toBeGreaterThanOrEqual(6);
            let hasRequiredSlot = false;
            for (const slot of cat.slots) {
                if (slot.required) hasRequiredSlot = true;
                expect(slot.items.length).toBeGreaterThan(0);
                for (const item of slot.items) {
                    const diskFile = path.join(PUBLIC_ROOT, item.src);
                    expect(fs.existsSync(diskFile)).toBe(true);
                    expect(fs.statSync(diskFile).size).toBeGreaterThan(100);
                }
            }
            expect(hasRequiredSlot).toBe(true);
        }
    });

    it('cake category includes the 10 modular slots including solid base and topmost foreground bottom cream', () => {
        const cakeSlots = manifest.categories.cake.slots;
        expect(cakeSlots.length).toBe(10);
        expect(cakeSlots.slice(2, 4).map(s => s.key)).toEqual(['cake_s03', 'cake_s02']);
        expect(Object.values(buildDefaultSelection(manifest.categories.cake)).filter(Boolean)).toEqual([
            'cake_s00_p01', 'cake_s01_p02', 'cake_s03_p00', 'cake_s02_p04',
        ]);
    });

    it('buildDefaultSelection and buildRandomSelection always populate required slots', () => {
        for (const catKey of ['cake', 'drink', 'coffee'] as const) {
            const spec = manifest.categories[catKey];
            const defSel = buildDefaultSelection(spec);
            const randSel = buildRandomSelection(spec);
            for (const slot of spec.slots) {
                if (slot.required) {
                    expect(defSel[slot.key]).toBeTruthy();
                    expect(randSel[slot.key]).toBeTruthy();
                }
            }
        }
    });

    it('resolvePatisserieAssetUrl preserves data URLs and prefixes relative paths cleanly', () => {
        expect(resolvePatisserieAssetUrl('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
        expect(resolvePatisserieAssetUrl('bank/patisserie/cake/cake_s01_p00.png')).toMatch(/\/bank\/patisserie\/cake\/cake_s01_p00\.png$/);
    });

    it('drink category includes unified gentle curve swirls & stirrer sticks, coffee includes Sully black cat mug, and no slot has duplicate item names', () => {
        for (const catKey of ['cake', 'drink', 'coffee'] as const) {
            for (const slot of manifest.categories[catKey].slots) {
                const names = slot.items.map(i => i.name);
                expect(new Set(names).size).toBe(names.length);
            }
        }

        expect(manifest.categories.drink.slots.map(slot => slot.key)).toEqual(
            Array.from({ length: 8 }, (_, i) => 'drink_s0' + i),
        );
        const coffeeShellSlot = manifest.categories.coffee.slots.find(slot => slot.key === 'coffee_s06');
        expect(coffeeShellSlot).toBeTruthy();
        const shellNames = coffeeShellSlot!.items.map(i => i.name);
        expect(shellNames).toContain('墨镜黑猫奶白陶瓷杯外罩');
        expect(shellNames).toContain('墨镜黑猫贴标玻璃杯');
    });

    it('BankMochiPetSvg renders clean minimalist SVG for all presets and random fantasy chimeras', () => {
        expect(MOCHI_PRESET_TEMPLATES.length).toBeGreaterThanOrEqual(8);
        for (const preset of MOCHI_PRESET_TEMPLATES) {
            const svg = renderToStaticMarkup(
                React.createElement(BankMochiPetSvg, { config: preset.config }),
            );
            expect(svg).toContain('<svg');
            expect(svg).not.toContain('undefined');
            expect(svg).not.toContain('NaN');
        }
        for (let i = 0; i < 10; i++) {
            const chimera = rollRandomFantasyMochi();
            const svg = renderToStaticMarkup(
                React.createElement(BankMochiPetSvg, { config: chimera }),
            );
            expect(svg).toContain('<svg');
            expect(svg).not.toContain('undefined');
            expect(svg).not.toContain('NaN');
        }
    });

    it('BankPatisserieStudio renders full interactive workbench once manifest is cached', async () => {
        const prevFetch = globalThis.fetch;
        try {
            globalThis.fetch = (async () => ({
                ok: true,
                status: 200,
                json: async () => manifest,
            })) as any;
            await loadPatisserieManifest();
            const html = renderToStaticMarkup(
                React.createElement(BankPatisserieStudio, {
                    shopState: {
                        actionPoints: 100,
                        shopName: 'Sully甜品屋',
                        shopLevel: 1,
                        appeal: 100,
                        background: '',
                        staff: [],
                        unlockedRecipes: [],
                    },
                    initialCategory: 'cake',
                    onOpenLounge: () => {},
                    onToast: () => {},
                    onRequestConfirm: async () => true,
                    currencySymbol: '¥',
                    onUpdateShop: async () => {},
                }),
            );
            expect(html).toContain('圆鼓甜品');
            expect(html).toContain('微弧冰饮');
            expect(html).toContain('黑猫咖啡');
            expect(html).toContain('当前蛋糕');
            expect(html).toContain('草莓鲜奶');
            expect(html).toContain('做好了');
            expect(html).toContain('推荐搭配');
            expect(html).toContain('糕胚夹心');
            expect(html).not.toContain('画师PSD工具');
            expect(html).not.toContain('菜单售价');
            expect(html).not.toMatch(/undefined|NaN/);
            const date = '2026-12-04';
            const state = openCafeDay(migrateBankStateToV3(null,[],date),[],[],date,1);
            const issues = state.shop.patisserieStudio!.dailyZines!;
            issues[0].shift!.genre = '二次元整活';
            issues.push({ ...issues[0], id: 'archive', dateStr: '2026-12-03' });
            state.shop.guestbook = Array.from({ length: 12 }, (_, idx) => ({
                id: `gb-${idx}`,
                authorName: `食客${idx}`,
                content: `好吃${idx}`,
                isChar: idx === 0,
                timestamp: 1000 + idx,
            }));
            const lounge = renderToStaticMarkup(React.createElement(CafeLoungeView, {
                shop:state.shop, characters:[{ id: 'c1', name: '小禾', avatar: '' } as any], onCook:()=>{}, onServe:()=>{}, onTaste:async()=>{},
                onDeleteIssue:()=>{}, onStar:()=>{},
            }));
            expect(lounge.match(/class="cafe-tag"/g)).toHaveLength(4);
            expect(lounge).toContain('Petit Patisse');
            expect(lounge).toContain('aria-label="草莓鲜奶"');
            expect(lounge).toContain('cake_s08_p02');
            expect(lounge).toContain('✦ 刷新情报 · 40 币');
            expect(lounge).toContain('今日甜言');
            expect(lounge).toContain('MOCHI SHIFT DIARY');
            expect(lounge).toContain('昨日收支与备料单');
            expect(lounge).toContain('翻阅往期值班手记');
            expect(lounge).toContain('第 1 / 3 页 · 共 12 条');
            expect(lounge.match(/class="cafe-guestbook-item"/g)).toHaveLength(5);
            expect(lounge).not.toContain('二次元整活');
            expect(lounge).not.toContain('围观手记');
            expect(lounge).not.toContain('小店剪报');
            expect(lounge).not.toContain('请 TA 品鉴');
            expect(lounge).not.toContain('（AI）');
            expect(lounge).not.toContain('邀请串门留评的角色');
            expect(lounge).not.toContain('手账斜贴');
            expect(lounge).not.toMatch(/undefined|NaN|twemoji/);
            expect(lounge).toContain('bank/patisserie/cake');
            expect(lounge).not.toMatch(/<g[^>]*class="[^"]*(?:animate|bob)[^"]*"[^>]*transform=/);

            const menuProps = {
                state,
                characters: [],
                dollhouse: { rooms: [], activeRoomId: null },
                onUpdate: async (fn: (prev: typeof state) => typeof state) => fn(state),
                onDeposit: async () => {},
                onFeed: async () => {},
                onHire: async () => {},
                onFire: async () => {},
                onRehire: async () => {},
                onDeleteStaff: async () => {},
                onEdit: () => {},
                onAddGoal: () => {},
                onDeleteGoal: async () => {},
                onLayout: () => {},
                onEvent: () => {},
                onToast: () => {},
                onRoom: () => {},
            };
            const manageHtml = renderToStaticMarkup(
                React.createElement(BankGameMenu, { ...menuProps, room: false }),
            );
            expect(manageHtml).toContain('云朵甜盒 · 使用中');
            expect(manageHtml).toContain('进入团子休息室');
            expect(manageHtml).not.toMatch(/undefined|NaN/);

            const staffRoomHtml = renderToStaticMarkup(
                React.createElement(BankGameMenu, { ...menuProps, room: true }),
            );
            expect(staffRoomHtml).toContain('团子休息室');
            expect(staffRoomHtml).toContain('每日抽卡招募');
            expect(staffRoomHtml).toContain('捏新团子入职');
            expect(staffRoomHtml).not.toMatch(/undefined|NaN/);

        } finally {
            globalThis.fetch = prevFetch;
        }
    });

    it('privacy guardrail: BankPatisserieStudio never sends user-entered recipeName or petName into analytics events', () => {
        const studioSource = fs.readFileSync(
            path.resolve(__dirname, '../components/bank/BankPatisserieStudio.tsx'),
            'utf8',
        );
        const calls = studioSource.match(/onTrackEvent\?\.\([^)]*\)/g) || [];
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
            expect(call).not.toMatch(/recipeName|finalName|servedTitle|guestName|petDraftName|companionName/);
        }
    });
});
