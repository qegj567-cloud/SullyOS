import { describe, expect, it } from 'vitest';
import {
    describeBarcodeRegion,
    mapOpenFoodFactsProduct,
    normalizeBarcode,
    scaleFoodMetrics,
} from './foodBarcodeApi';
import { searchChinaQuickFoods } from './chinaFoodQuickDb';

describe('foodBarcodeApi & chinaFoodQuickDb', () => {
    it('normalizeBarcode 与中国大陆 69x 条码属地识别准确', () => {
        expect(normalizeBarcode('690-1285-991240')).toBe('6901285991240');
        expect(normalizeBarcode('12345')).toBeNull();
        expect(describeBarcodeRegion('6923450656181')).toContain('中国大陆');
        expect(describeBarcodeRegion('4901330502911')).toContain('日本');
    });

    it('mapOpenFoodFactsProduct 自动将千焦 kJ 折算为 kcal 并将钠克数折算为毫克', () => {
        const mapped = mapOpenFoodFactsProduct('6921168593910', {
            product_name_zh: '有机纯牛奶',
            brands: '金典, 伊利',
            serving_size: '250ml',
            nutriments: {
                'energy-kj_100g': 305,
                proteins_100g: 3.6,
                fat_100g: 4.4,
                carbohydrates_100g: 5.0,
                sodium_100g: 0.065, // 65 mg
            },
        });
        expect(mapped).not.toBeNull();
        expect(mapped?.name).toBe('有机纯牛奶');
        expect(mapped?.brand).toBe('金典');
        expect(mapped?.basis).toBe('100g');
        expect(mapped?.defaultAmount).toBe(250);
        expect(mapped?.metrics.kcal).toBe(Math.round(305 / 4.184));
        expect(mapped?.metrics.protein).toBe(3.6);
        expect(mapped?.metrics.sodium).toBe(65);

        const scaled250 = scaleFoodMetrics(mapped!.metrics, 2.5);
        expect(scaled250.protein).toBe(9);
        expect(scaled250.sodium).toBe(163);
    });

    it('searchChinaQuickFoods 支持中式早点与快餐别名检索', () => {
        const soy = searchChinaQuickFoods('豆浆');
        expect(soy.length).toBeGreaterThan(0);
        expect(soy[0].metrics.protein).toBeGreaterThan(0);

        const doubleCheese = searchChinaQuickFoods('双吉');
        expect(doubleCheese.length).toBe(1);
        expect(doubleCheese[0].name).toContain('双层吉士');
    });
});
