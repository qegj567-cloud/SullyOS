import { describe, expect, it } from 'vitest';
import {
    consumeSARModule,
    createSARModuleShopState,
    getSARModuleOffers,
    normalizeSARModuleConfiguration,
    purchaseSARModule,
    readSARModuleShopState,
    rollSARModuleOffers,
    SAR_MODULE_CATALOG,
    SAR_MODULE_DAILY_OFFER_COUNT,
    SAR_MODULE_DAILY_ROLLS,
    SAR_MODULE_SHOP_STORAGE_KEY,
} from './vrWorld/sarModuleShop';

const memoryStorage = () => {
    const values = new Map<string, string>();
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => { values.set(key, value); },
    };
};

describe('SAR 模块商店', () => {
    it('固定目录保留旧编号，追加十种不重复的表达模块', () => {
        expect(SAR_MODULE_CATALOG).toHaveLength(56);
        expect(new Set(SAR_MODULE_CATALOG.map(module => module.id)).size).toBe(SAR_MODULE_CATALOG.length);
        expect(new Set(SAR_MODULE_CATALOG.map(module => module.title)).size).toBe(SAR_MODULE_CATALOG.length);
        expect(SAR_MODULE_CATALOG[0].id).toBe('sar_module_01_古风译码器');
        expect(SAR_MODULE_CATALOG[45].id).toBe('sar_module_46_结局名称生成器');
        expect(SAR_MODULE_CATALOG.slice(46).map(module => module.title)).toEqual([
            '术力口过载', '绝交信草稿', '上班对接中', 'QQ人出没', '纯颜文字模式',
            '突然年下', '突然年上', '霸总发言权', '鹦鹉学舌', '抖音烂梗上头',
        ]);
        expect(SAR_MODULE_CATALOG.map(module => module.title)).toEqual(expect.arrayContaining([
            '古风译码器', '王庭贵族协议', '莎翁戏剧感染', '直球增压器', '结局名称生成器',
        ]));
        expect(SAR_MODULE_CATALOG.every(module => module.description && module.caianNote && module.example)).toBe(true);
    });

    it('需配置模块会把输入收紧成短字面值，普通模块不会伪造配置', () => {
        const configurable = SAR_MODULE_CATALOG.find(module => module.title === '关键词消音器')!;
        const plain = SAR_MODULE_CATALOG.find(module => !module.configuration)!;
        expect(normalizeSARModuleConfiguration(configurable, '  想\n你  ')).toEqual({
            keyword: '想 你',
        });
        expect(normalizeSARModuleConfiguration(configurable, ' \n\t ')).toBeUndefined();
        expect(normalizeSARModuleConfiguration(plain, '不该生效')).toBeUndefined();
    });

    it('每天只陈列 5 个不同模块，并提供三次额外重排', () => {
        const storage = memoryStorage();
        const now = new Date(2026, 8, 3, 8, 0, 0);
        let state = readSARModuleShopState(storage, now, () => 0.42);
        expect(getSARModuleOffers(state)).toHaveLength(SAR_MODULE_DAILY_OFFER_COUNT);
        expect(new Set(state.market.offerIds).size).toBe(SAR_MODULE_DAILY_OFFER_COUNT);
        expect(state.market.rollsRemaining).toBe(SAR_MODULE_DAILY_ROLLS);

        for (let index = 0; index < SAR_MODULE_DAILY_ROLLS; index += 1) {
            state = rollSARModuleOffers(state, () => (index + 1) / 10, storage);
        }
        expect(state.market.rollsRemaining).toBe(0);
        expect(rollSARModuleOffers(state, () => 0.9, storage)).toEqual(state);
    });

    it('跨本地日期自动刷新货架和重排次数，但保留库存', () => {
        const storage = memoryStorage();
        const dayOne = new Date(2026, 8, 3, 22, 0, 0);
        let state = readSARModuleShopState(storage, dayOne, () => 0.1);
        const offered = state.market.offerIds[0];
        state = purchaseSARModule(state, offered, { developmentMode: true, now: dayOne.getTime(), storage }).state;
        state = rollSARModuleOffers(state, () => 0.2, storage);
        expect(state.market.rollsRemaining).toBe(2);

        const nextDay = readSARModuleShopState(storage, new Date(2026, 8, 4, 1, 0, 0), () => 0.8);
        expect(nextDay.market.dayKey).toBe('2026-09-04');
        expect(nextDay.market.rollsRemaining).toBe(3);
        expect(nextDay.inventory[offered]).toBe(1);
    });

    it('试运行领取不扣票据，重复领取会叠加库存', () => {
        const storage = memoryStorage();
        let state = readSARModuleShopState(storage, new Date(2026, 8, 3), () => 0.3);
        const offered = state.market.offerIds[0];
        const first = purchaseSARModule(state, offered, { developmentMode: true, now: 1, storage });
        expect(first.ok).toBe(true);
        state = first.state;
        const second = purchaseSARModule(state, offered, { developmentMode: true, now: 2, storage });
        expect(second.state.inventory[offered]).toBe(2);
        expect(second.state.credits).toBe(0);
        expect(second.state.purchases).toHaveLength(2);
    });

    it('正式计价时会阻止余额不足，并拒绝购买非今日商品', () => {
        const state = createSARModuleShopState(new Date(2026, 8, 3), () => 0.5);
        const offered = state.market.offerIds[0];
        const notOffered = SAR_MODULE_CATALOG.find(module => !state.market.offerIds.includes(module.id))!;
        expect(purchaseSARModule(state, offered).reason).toBe('insufficient-credits');
        expect(purchaseSARModule(state, notOffered.id, { developmentMode: true }).reason).toBe('not-offered');
    });

    it('只在正式装载后消耗一枚库存', () => {
        const storage = memoryStorage();
        let state = readSARModuleShopState(storage, new Date(2026, 8, 3), () => 0.3);
        const offered = state.market.offerIds[0];
        state = purchaseSARModule(state, offered, { developmentMode: true, storage }).state;
        const consumed = consumeSARModule(state, offered, storage);
        expect(consumed.ok).toBe(true);
        expect(consumed.state.inventory[offered]).toBeUndefined();
        expect(consumeSARModule(consumed.state, offered, storage).reason).toBe('not-owned');
    });

    it('损坏或过期的市场存档会安全重建', () => {
        const storage = memoryStorage();
        storage.setItem(SAR_MODULE_SHOP_STORAGE_KEY, '{broken');
        expect(readSARModuleShopState(storage, new Date(2026, 8, 3), () => 0.4).market.offerIds).toHaveLength(5);

        storage.setItem(SAR_MODULE_SHOP_STORAGE_KEY, JSON.stringify({
            version: 1,
            credits: 12,
            inventory: {},
            purchases: [],
            market: { dayKey: '2026-09-02', offerIds: [], rollsRemaining: 0 },
        }));
        const renewed = readSARModuleShopState(storage, new Date(2026, 8, 3), () => 0.6);
        expect(renewed.market).toMatchObject({ dayKey: '2026-09-03', rollsRemaining: 3 });
        expect(renewed.market.offerIds).toHaveLength(5);
    });
});
