import type { BarcodeFoodItem, DietMetricKey } from '../types';
import { sanitizeDietMetrics } from './lifeAiParser';

const KJ_PER_KCAL = 4.184;

/**
 * 提取并校验 8~14 位商品条码（兼容中国大陆 690~699 EAN-13、EAN-8、UPC-A 等）。
 */
export function normalizeBarcode(raw: string): string | null {
    const digits = (raw || '').replace(/\D+/g, '');
    if (digits.length < 8 || digits.length > 14) return null;
    return digits;
}

/**
 * 识别条码所属地区提示文案（帮助用户确认扫码结果）。
 */
export function describeBarcodeRegion(barcode: string): string {
    const p3 = parseInt(barcode.slice(0, 3), 10);
    if (p3 >= 690 && p3 <= 699) return '中国大陆商品条码 (GS1-69x)';
    if (p3 === 471) return '中国台湾商品条码';
    if (p3 === 489) return '中国香港商品条码';
    if ((p3 >= 450 && p3 <= 459) || (p3 >= 490 && p3 <= 499)) return '日本商品条码 (JAN)';
    if (p3 === 880) return '韩国商品条码';
    if (p3 >= 0 && p3 <= 139) return '北美/通用 UPC-EAN 条码';
    if (p3 >= 300 && p3 <= 379) return '法国商品条码';
    if (p3 >= 400 && p3 <= 440) return '德国商品条码';
    return '国际标准商品条码';
}

/**
 * 判断当前浏览器环境是否原生支持 BarcodeDetector 实时/静态扫码。
 */
export function hasNativeBarcodeDetector(): boolean {
    return typeof window !== 'undefined' && typeof (window as any).BarcodeDetector === 'function';
}

export async function detectBarcodeFromImageSource(source: ImageBitmapSource): Promise<string | null> {
    if (!hasNativeBarcodeDetector()) return null;
    try {
        const Detector = (window as any).BarcodeDetector;
        const detector = new Detector({
            formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
        });
        const results = await detector.detect(source);
        if (Array.isArray(results) && results.length > 0) {
            for (const r of results) {
                const code = normalizeBarcode(String(r?.rawValue || ''));
                if (code) return code;
            }
        }
        return null;
    } catch {
        return null;
    }
}

export async function detectBarcodeFromFile(file: Blob): Promise<string | null> {
    if (!hasNativeBarcodeDetector() || typeof createImageBitmap !== 'function') return null;
    try {
        const bmp = await createImageBitmap(file);
        try {
            return await detectBarcodeFromImageSource(bmp);
        } finally {
            bmp.close?.();
        }
    } catch {
        return null;
    }
}

/**
 * 解析 Open Food Facts API v2 返回的 nutriments（自动兼容千焦 kJ 折算千卡 kcal、钠 g->mg 或盐折算钠）。
 */
export function mapOpenFoodFactsProduct(barcode: string, product: Record<string, any>): BarcodeFoodItem | null {
    if (!product || typeof product !== 'object') return null;
    const rawName = String(
        product.product_name_zh
        || product.product_name_zh_hans
        || product.product_name
        || product.generic_name_zh
        || product.generic_name
        || '',
    ).trim();
    const brand = String(product.brands || '').split(',')[0]?.trim() || undefined;
    const nutr = (product.nutriments && typeof product.nutriments === 'object') ? product.nutriments : {};

    const hasPer100g = [
        'energy-kcal_100g', 'energy-kj_100g', 'energy_100g',
        'carbohydrates_100g', 'proteins_100g', 'fat_100g',
    ].some(k => Number.isFinite(Number(nutr[k])));

    const suffix = hasPer100g ? '_100g' : '_serving';
    const num = (key: string): number | undefined => {
        const v = Number(nutr[key]);
        return Number.isFinite(v) && v >= 0 ? v : undefined;
    };

    let kcal = num(`energy-kcal${suffix}`);
    if (kcal === undefined) {
        const kj = num(`energy-kj${suffix}`) ?? num(`energy${suffix}`);
        if (kj !== undefined) kcal = Math.round(kj / KJ_PER_KCAL);
    }

    let sodiumMg: number | undefined;
    const sodiumG = num(`sodium${suffix}`);
    if (sodiumG !== undefined) {
        // Open Food Facts 标准单位中 sodium_100g 为克(g)，若异常大于 50 说明原录入已是 mg
        sodiumMg = sodiumG > 50 ? Math.round(sodiumG) : Math.round(sodiumG * 1000);
    } else {
        const saltG = num(`salt${suffix}`);
        if (saltG !== undefined) sodiumMg = Math.round(saltG * 393.4);
    }

    const caffeineVal = num(`caffeine${suffix}`);
    const caffeineMg = caffeineVal !== undefined
        ? (caffeineVal > 10 ? Math.round(caffeineVal) : Math.round(caffeineVal * 1000))
        : undefined;

    const metrics = sanitizeDietMetrics({
        kcal,
        carb: num(`carbohydrates${suffix}`),
        protein: num(`proteins${suffix}`),
        fat: num(`fat${suffix}`),
        fiber: num(`fiber${suffix}`),
        sugar: num(`sugars${suffix}`),
        sodium: sodiumMg,
        caffeine: caffeineMg,
    });

    if (!rawName && Object.keys(metrics).length === 0) {
        return null;
    }

    const servingRaw = String(product.serving_size || '').trim();
    const gramMatch = servingRaw.match(/(\d+(?:\.\d+)?)\s*(?:g|ml|克|毫升)/i);
    const defaultAmount = hasPer100g
        ? (gramMatch ? Math.min(1000, Math.max(10, Math.round(Number(gramMatch[1])))) : 100)
        : 1;

    return {
        barcode,
        name: rawName || (brand ? `${brand} 包装食品` : `条码商品 ${barcode}`),
        brand,
        basis: hasPer100g ? '100g' : 'serving',
        servingHint: servingRaw || (hasPer100g ? '每 100g / 100ml' : '每 1 份'),
        defaultAmount,
        metrics,
        source: 'openfoodfacts',
        updatedAt: Date.now(),
    };
}

/**
 * 查询开源公开食品库 Open Food Facts（ODbL 开放数据库，支持全球及中国 69x 条码，CORS 直连，不带任何身份凭证）。
 */
export async function lookupOpenFoodFacts(barcodeRaw: string, signal?: AbortSignal): Promise<BarcodeFoodItem | null> {
    const barcode = normalizeBarcode(barcodeRaw);
    if (!barcode) throw new Error('请输入 8～14 位有效商品条码数字');

    const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code,product_name,product_name_zh,product_name_zh_hans,generic_name,generic_name_zh,brands,serving_size,nutriments`;
    const res = await fetch(url, {
        method: 'GET',
        credentials: 'omit',
        headers: { Accept: 'application/json' },
        signal,
    });
    if (res.status === 404) return null;
    if (!res.ok) {
        throw new Error(`公开食品库响应异常 (${res.status})`);
    }
    const json = await res.json().catch(() => null);
    if (!json || json.status === 0 || !json.product) {
        return null;
    }
    return mapOpenFoodFactsProduct(barcode, json.product);
}

/**
 * 按实际食用克数/份数缩放营养指标。
 */
export function scaleFoodMetrics(
    base: Partial<Record<DietMetricKey, number>>,
    factor: number,
): Partial<Record<DietMetricKey, number>> {
    const safeFactor = Number.isFinite(factor) && factor > 0 ? Math.min(50, factor) : 1;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(base)) {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0) {
            out[k] = k === 'kcal' || k === 'sodium' || k === 'caffeine'
                ? Math.round(n * safeFactor)
                : Math.round(n * safeFactor * 10) / 10;
        }
    }
    return sanitizeDietMetrics(out);
}
