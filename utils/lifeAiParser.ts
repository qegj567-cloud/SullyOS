import type { APIConfig, DietMetricKey } from '../types';
import type { ApiCallMeta } from './apiCallLog';
import { resolveEffectiveSlot } from './apiSlots';
import { extractContent, safeFetchJson } from './safeApi';
import { MIN_FIXED_OUTPUT_TOKENS, taskMaxTokens } from './outputLimit';
import { withReasoningEffort } from './reasoningEffort';
import { resolveVisionApiEndpoint } from './visionApi';

export interface DietMetricDef {
    key: DietMetricKey;
    label: string;
    shortLabel: string;
    unit: string;
}

export const DIET_METRIC_DEFS: readonly DietMetricDef[] = [
    { key: 'carb', label: '碳水化合物', shortLabel: '碳水', unit: 'g' },
    { key: 'protein', label: '蛋白质', shortLabel: '蛋白质', unit: 'g' },
    { key: 'kcal', label: '热量', shortLabel: '热量', unit: 'kcal' },
    { key: 'fat', label: '脂肪', shortLabel: '脂肪', unit: 'g' },
    { key: 'fiber', label: '膳食纤维', shortLabel: '纤维', unit: 'g' },
    { key: 'sugar', label: '糖分', shortLabel: '糖', unit: 'g' },
    { key: 'sodium', label: '钠', shortLabel: '钠', unit: 'mg' },
    { key: 'caffeine', label: '咖啡因', shortLabel: '咖啡因', unit: 'mg' },
] as const;

export const DEFAULT_VISIBLE_DIET_METRICS: DietMetricKey[] = ['carb', 'protein'];

const VALID_METRIC_KEYS = new Set<DietMetricKey>(DIET_METRIC_DEFS.map(d => d.key));

export function normalizeVisibleDietMetrics(list?: DietMetricKey[] | null): DietMetricKey[] {
    if (!Array.isArray(list)) return DEFAULT_VISIBLE_DIET_METRICS;
    return list.filter((k): k is DietMetricKey => VALID_METRIC_KEYS.has(k));
}

export function sanitizeDietMetrics(raw: unknown): Partial<Record<DietMetricKey, number>> {
    if (!raw || typeof raw !== 'object') return {};
    const out: Partial<Record<DietMetricKey, number>> = {};
    for (const def of DIET_METRIC_DEFS) {
        const val = Number((raw as Record<string, unknown>)[def.key]);
        if (Number.isFinite(val) && val >= 0 && val <= 50000) {
            out[def.key] = Math.round(val * 10) / 10;
        }
    }
    return out;
}

export function extractLooseJson<T = Record<string, any>>(raw: string): T | null {
    if (!raw || typeof raw !== 'string') return null;
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = (fenced ? fenced[1] : raw).trim();
    const startObj = candidate.indexOf('{');
    const startArr = candidate.indexOf('[');
    const start = startObj >= 0 && startArr >= 0 ? Math.min(startObj, startArr) : Math.max(startObj, startArr);
    if (start < 0) return null;
    const openChar = candidate[start];
    const closeChar = openChar === '[' ? ']' : '}';
    const end = candidate.lastIndexOf(closeChar);
    if (end <= start) return null;
    const slice = candidate.slice(start, end + 1).replace(/,\s*([}\]])/g, '$1');
    try {
        return JSON.parse(slice) as T;
    } catch {
        return null;
    }
}

const isLocalEndpoint = (url: string): boolean => {
    try {
        const h = new URL(url).hostname.toLowerCase();
        return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '0.0.0.0' || h.endsWith('.local') || h.endsWith('.invalid');
    } catch {
        return false;
    }
};

export interface EffectiveLifeAiEndpoint {
    baseUrl: string;
    apiKey: string;
    model: string;
    apiType?: APIConfig['apiType'];
    stream?: boolean;
    /** 只有识图 API 自己设的才有；用主对话 API 时不带。 */
    reasoningEffort?: APIConfig['reasoningEffort'];
    /** 只有用主对话 API 时才带。 */
    maxTokens?: number;
}

export function resolveLifeAiEndpoint(apiConfig: APIConfig, needsVision: boolean): EffectiveLifeAiEndpoint {
    if (needsVision) {
        const vision = resolveVisionApiEndpoint(apiConfig.visionApi);
        if (vision) {
            return {
                baseUrl: vision.baseUrl.trim().replace(/\/+$/, ''),
                apiKey: vision.apiKey.trim(),
                model: vision.model.trim(),
                apiType: vision.apiType,
                stream: vision.stream ?? false,
                reasoningEffort: vision.reasoningEffort,
            };
        }
    }
    const dialogue = resolveEffectiveSlot(apiConfig);
    const baseUrl = (dialogue?.baseUrl || apiConfig.baseUrl || '').trim().replace(/\/+$/, '');
    const model = (dialogue?.model || apiConfig.model || '').trim();
    const apiKey = (dialogue?.apiKey ?? apiConfig.apiKey ?? '').trim();
    if (!baseUrl || !model || (!apiKey && !isLocalEndpoint(baseUrl))) {
        throw new Error(needsVision
            ? '请先在「设置 → API 配置」填写识图 API 或支持识图的主对话模型'
            : '请先在「设置 → API 配置」配置可用的对话模型');
    }
    return {
        baseUrl,
        apiKey,
        model,
        apiType: dialogue?.apiType ?? apiConfig.apiType,
        stream: dialogue?.stream ?? false,
        maxTokens: dialogue?.maxTokens ?? apiConfig.maxTokens,
    };
}

export async function callLifeAiCompletion(opts: {
    apiConfig: APIConfig;
    needsVision: boolean;
    purpose: string;
    prompt: string;
    imageUrls?: string[];
    timeoutMs?: number;
    signal?: AbortSignal;
}): Promise<string> {
    const endpoint = resolveLifeAiEndpoint(opts.apiConfig, opts.needsVision);
    if (endpoint.model === 'fake/demo') {
        // 应用内演示模式：结果会存进健康记录，看图的不编数据（见 utils/demoLifeAi.ts）
        const { DEMO_NO_VISION, demoLifeAiReply } = await import('./demoLifeAi');
        if (opts.needsVision) throw new Error(DEMO_NO_VISION);
        return demoLifeAiReply(opts.purpose, opts.prompt);
    }
    if (endpoint.model.startsWith('fake/')) {
        return buildFakeLifeAiReply(opts.purpose, opts.prompt);
    }
    const callMeta: ApiCallMeta = {
        appName: '生活记录',
        purpose: opts.purpose,
    };
    const images = (opts.imageUrls || []).filter(Boolean);
    const content = images.length > 0
        ? [
            { type: 'text', text: opts.prompt },
            ...images.map(url => ({ type: 'image_url', image_url: { url } })),
        ]
        : opts.prompt;

    const data = await safeFetchJson(`${endpoint.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${endpoint.apiKey || 'sk-none'}`,
            ...(endpoint.apiType === 'anthropic' ? { 'x-sully-api-type': 'anthropic' } : {}),
        },
        body: JSON.stringify(withReasoningEffort({
            model: endpoint.model,
            messages: [{ role: 'user', content }],
            temperature: 0.2,
            // 走独立识图 API 时 endpoint 不带 maxTokens，按默认发，与聊天识图一致
            max_tokens: taskMaxTokens(endpoint, MIN_FIXED_OUTPUT_TOKENS),
            stream: endpoint.stream ?? false,
        }, endpoint)),
        signal: opts.signal,
        __sullyMeta: { ...callMeta, slotStream: endpoint.stream ?? false },
    } as RequestInit, 1, opts.timeoutMs ?? 60_000, callMeta);

    const text = extractContent(data).trim();
    if (!text) throw new Error('模型未返回有效内容，请稍后重试');
    return text;
}

function buildFakeLifeAiReply(purpose: string, prompt: string): string {
    if (purpose === '包装营养成分表与条码识读') {
        return JSON.stringify({
            name: '全麦高蛋白牛乳面包',
            brand: '轻食工坊',
            barcode: '6921234567890',
            basis: '100g',
            servingHint: '每100克',
            energyKj: 1088,
            energyKcal: null,
            metrics: { carb: 38.5, protein: 11.2, fat: 4.8, fiber: 5.2, sugar: 3.1, sodium: 310, caffeine: 0 },
        });
    }
    if (purpose === '饮食营养估算') {
        const cleaned = prompt.match(/用户描述：(.+)/)?.[1]?.trim() || '家常轻食餐';
        return JSON.stringify({
            summaryText: cleaned,
            mealSlot: 'lunch',
            metrics: { kcal: 460, carb: 48, protein: 29, fat: 15, fiber: 6, sugar: 5, sodium: 620, caffeine: 0 },
        });
    }
    if (purpose === '运动健康截图识别') {
        const today = prompt.match(/默认日期：(\d{4}-\d{2}-\d{2})/)?.[1] || '2026-12-02';
        return JSON.stringify({
            date: today,
            sourceApp: '运动手环',
            steps: 7420,
            activeKcal: 325,
            exerciseMinutes: 36,
            activityName: '快走与日常活动',
            sleepDurationMin: 465,
            sleepAt: '23:35',
            wakeAt: '07:20',
        });
    }
    return JSON.stringify({
        title: '10 分钟肩背体态跟练',
        moves: [
            { name: 'W 字沉肩下拉', durationSec: 45, isRest: false, cue: '沉肩夹背，手肘向后下方收紧', tag: '热身激活', atSec: 15 },
            { name: '组间放松呼吸', durationSec: 15, isRest: true, cue: '转肩放松斜方肌，深吸慢呼', tag: '休息', atSec: 60 },
            { name: '俯身 Y-T 伸展', durationSec: 45, isRest: false, cue: '背部挺直核心收紧，拇指朝上', tag: '背部塑形', atSec: 90 },
            { name: '猫牛式胸椎放松', durationSec: 40, isRest: false, cue: '配合呼吸柔和延展脊柱', tag: '拉伸收尾', atSec: 140 },
        ],
    });
}

export interface ParsedMealResult {
    summaryText: string;
    mealSlot?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    metrics: Partial<Record<DietMetricKey, number>>;
}

export async function parseMealWithAi(opts: {
    text?: string;
    imageUrl?: string;
    apiConfig: APIConfig;
    signal?: AbortSignal;
}): Promise<ParsedMealResult> {
    const desc = (opts.text || '').trim();
    const hasImage = Boolean(opts.imageUrl);
    if (!desc && !hasImage) {
        throw new Error('请先输入饮食内容，或选择一张餐食照片');
    }
    const prompt = `你是一位温和、务实的日常饮食记录助手。请根据${hasImage ? '图片' : ''}${desc && hasImage ? '与' : ''}${desc ? '文字描述' : ''}识别这顿饭的内容，并粗略估算常见营养素（按常规一人份合理估算，不苛求精确克重）。
${desc ? `用户描述：${desc}\n` : ''}
请严格只输出一个 JSON 对象，不要附加解释：
{
  "summaryText": "简短自然的餐食名称（如：全麦鸡蛋三明治 + 冰美式）",
  "mealSlot": "breakfast | lunch | dinner | snack 中最贴切的一个",
  "metrics": {
    "kcal": 整数千卡,
    "carb": 碳水克数,
    "protein": 蛋白质克数,
    "fat": 脂肪克数,
    "fiber": 膳食纤维克数,
    "sugar": 糖克数,
    "sodium": 钠毫克数,
    "caffeine": 咖啡因毫克数
  }
}`;

    const raw = await callLifeAiCompletion({
        signal: opts.signal,
        apiConfig: opts.apiConfig,
        needsVision: hasImage,
        purpose: '饮食营养估算',
        prompt,
        imageUrls: opts.imageUrl ? [opts.imageUrl] : undefined,
    });
    const parsed = extractLooseJson<Record<string, any>>(raw);
    if (!parsed) throw new Error('未能解析模型返回的饮食估算，请重试或直接手动保存文字');
    const validSlots = new Set(['breakfast', 'lunch', 'dinner', 'snack']);
    return {
        summaryText: String(parsed.summaryText || desc || '一顿餐食').trim().slice(0, 120),
        mealSlot: validSlots.has(parsed.mealSlot) ? parsed.mealSlot : undefined,
        metrics: sanitizeDietMetrics(parsed.metrics),
    };
}

export interface ParsedNutritionLabelResult {
    name: string;
    brand?: string;
    barcode?: string;
    basis: '100g' | 'serving';
    servingHint: string;
    metrics: Partial<Record<DietMetricKey, number>>;
}

/**
 * 识读中国大陆/海外食品包装背面的「营养成分表 (NRV%)」或包装正面+条码图片：
 *  - 中国国标 GB 28050 强制标注「能量 千焦(kJ)」，自动除以 4.184 换算为 kcal；
 *  - 若同时拍到条码数字一并提取，便于写入本机条码缓存，下次扫码 0 秒直出。
 */
export async function parseNutritionLabelWithAi(opts: {
    imageUrl: string;
    nameHint?: string;
    barcodeHint?: string;
    apiConfig: APIConfig;
    signal?: AbortSignal;
}): Promise<ParsedNutritionLabelResult> {
    if (!opts.imageUrl) throw new Error('请先选择食品包装或营养成分表照片');
    const prompt = `请识别这张食品包装照片中的「营养成分表」或包装信息（重点兼容中国国标 GB 28050 每100克/每100毫升/每份 + 千焦 kJ 标注，以及海外 Nutrition Facts）。
${opts.nameHint ? `用户提示品名：${opts.nameHint}\n` : ''}${opts.barcodeHint ? `已知条码：${opts.barcodeHint}\n` : ''}
注意事项：
1. 若表中能量单位是「千焦 / kJ」，请填入 energyKj，不要把千焦当成千卡！若已标 kcal 则填 energyKcal。
2. 钠如果是毫克(mg)直接填数字；如果是克(g)请乘以1000换算为毫克。
3. 若画面中能看清 8~14 位商品条形码数字则填入 barcode，看不清填 null。
请严格只输出一个 JSON 对象：
{
  "name": "识别到的食品名称（看不出具体品名则写『包装食品』）",
  "brand": "品牌名或null",
  "barcode": "条码数字字符串或null",
  "basis": "100g 或 serving（表头写每100克/100ml填100g，写每份/每袋填serving）",
  "servingHint": "如 每100g / 每份(45g)",
  "energyKj": 千焦数值或null,
  "energyKcal": 千卡数值或null,
  "metrics": {
    "carb": 碳水克数或null,
    "protein": 蛋白质克数或null,
    "fat": 脂肪克数或null,
    "fiber": 膳食纤维克数或null,
    "sugar": 糖克数或null,
    "sodium": 钠毫克数或null,
    "caffeine": 咖啡因毫克数或null
  }
}`;

    const raw = await callLifeAiCompletion({
        signal: opts.signal,
        apiConfig: opts.apiConfig,
        needsVision: true,
        purpose: '包装营养成分表与条码识读',
        prompt,
        imageUrls: [opts.imageUrl],
    });
    const parsed = extractLooseJson<Record<string, any>>(raw);
    if (!parsed) throw new Error('未能识别包装营养成分表，请靠近营养表重新拍摄，或返回后使用「拍餐食」进行估算');

    const rawMetrics = (parsed.metrics && typeof parsed.metrics === 'object') ? { ...parsed.metrics } : {};
    const kcalDirect = Number(parsed.energyKcal ?? rawMetrics.kcal);
    const kjVal = Number(parsed.energyKj);
    if (Number.isFinite(kcalDirect) && kcalDirect > 0) {
        rawMetrics.kcal = Math.round(kcalDirect);
    } else if (Number.isFinite(kjVal) && kjVal > 0) {
        rawMetrics.kcal = Math.round(kjVal / 4.184);
    }

    const digits = String(parsed.barcode || opts.barcodeHint || '').replace(/\D+/g, '');
    const barcode = digits.length >= 8 && digits.length <= 14 ? digits : undefined;
    const basis = parsed.basis === 'serving' ? 'serving' : '100g';

    return {
        name: String(parsed.name || opts.nameHint || '包装食品').trim().slice(0, 80),
        brand: typeof parsed.brand === 'string' && parsed.brand.trim() ? parsed.brand.trim().slice(0, 40) : undefined,
        barcode,
        basis,
        servingHint: typeof parsed.servingHint === 'string' && parsed.servingHint.trim()
            ? parsed.servingHint.trim().slice(0, 30)
            : (basis === '100g' ? '每 100g' : '每 1 份'),
        metrics: sanitizeDietMetrics(rawMetrics),
    };
}

export interface ParsedBandSummary {
    date: string;
    sourceApp?: string;
    steps?: number;
    activeKcal?: number;
    exerciseMinutes?: number;
    activityName?: string;
    sleepDurationMin?: number;
    sleepAt?: string;
    wakeAt?: string;
}

export async function parseBandScreenshotWithAi(opts: {
    imageUrl: string;
    today: string;
    apiConfig: APIConfig;
    signal?: AbortSignal;
}): Promise<ParsedBandSummary> {
    if (!opts.imageUrl) throw new Error('请先选择手环或健康 App 的截图');
    const prompt = `请识别这张运动手环 / 健康 App 截图中的数据（兼容小米运动健康、华为运动健康、Apple 健身/健康、Zepp、Keep、三星健康等）。
默认日期：${opts.today}（若截图中明确显示了具体年月日则换算为 YYYY-MM-DD，否则使用默认日期）。
只提取画面中真实可见的指标，画面中没有的字段填 null。
请严格只输出一个 JSON 对象：
{
  "date": "YYYY-MM-DD",
  "sourceApp": "识别到的来源名称或运动手环",
  "steps": 步数整数或null,
  "activeKcal": 活动消耗千卡整数或null,
  "exerciseMinutes": 锻炼分钟数整数或null,
  "activityName": "若为单次运动截图则填运动名称（如室内骑行/跑步），日常圆环填null",
  "sleepDurationMin": 睡眠总分钟数整数（如 7小时30分 = 450）或null,
  "sleepAt": "入睡 HH:MM 或null",
  "wakeAt": "醒来 HH:MM 或null"
}`;

    const raw = await callLifeAiCompletion({
        signal: opts.signal,
        apiConfig: opts.apiConfig,
        needsVision: true,
        purpose: '运动健康截图识别',
        prompt,
        imageUrls: [opts.imageUrl],
    });
    const parsed = extractLooseJson<Record<string, any>>(raw);
    if (!parsed) throw new Error('未能从截图中识别出结构化健康数据，请确认截图清晰');

    const positiveInt = (v: unknown, max: number): number | undefined => {
        const n = Math.round(Number(v));
        return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
    };
    const validTime = (v: unknown): string | undefined => {
        const s = typeof v === 'string' ? v.trim() : '';
        return /^\d{1,2}:\d{2}$/.test(s) ? s.padStart(5, '0') : undefined;
    };
    const validDate = typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
        ? parsed.date.trim()
        : opts.today;

    return {
        date: validDate,
        sourceApp: typeof parsed.sourceApp === 'string' && parsed.sourceApp.trim() ? parsed.sourceApp.trim().slice(0, 30) : '运动手环',
        steps: positiveInt(parsed.steps, 200000),
        activeKcal: positiveInt(parsed.activeKcal, 20000),
        exerciseMinutes: positiveInt(parsed.exerciseMinutes, 1440),
        activityName: typeof parsed.activityName === 'string' && parsed.activityName.trim() ? parsed.activityName.trim().slice(0, 40) : undefined,
        sleepDurationMin: positiveInt(parsed.sleepDurationMin, 1440),
        sleepAt: validTime(parsed.sleepAt),
        wakeAt: validTime(parsed.wakeAt),
    };
}
