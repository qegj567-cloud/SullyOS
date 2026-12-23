/**
 * 演示模式（模型 fake/demo）下生活记录的估算与整理，由 utils/lifeAiParser.ts 按需加载。
 * 结果会存进用户的健康记录，所以看图的几种不编数据，直接说明做不了；文字类的只从用户写的内容里取。
 * 调用方都会把错误文字显示成提示条，用户可以改为手动填写。
 */
import { DEMO_MARK } from '../worker/fake-llm/src/demo/types';
import { CRISIS, isCrisisInput, mentionsMedicine } from '../worker/fake-llm/src/demo/shared';

export const DEMO_NO_VISION = '演示模式不识别图片和视频，请手动填写';
export const DEMO_NO_ESTIMATE = '无法估算，请手动填写';
/** 提示条只停几秒，放不下整段求助引导，中文用一句短的，英文用 CRISIS 里的那一句。 */
const CRISIS_NOTICE = '此内容未记录。如有自伤的念头，请立即联系身边可信任的人、当地的心理援助热线或急救电话。';

type Metrics = { kcal: number; carb: number; protein: number; fat: number };
/** 一份的大致营养，按描述里出现的食物相加。 */
const FOODS: Array<[RegExp, Metrics]> = [
    [/米饭|炒饭|盖饭|烩饭|拌饭|盖浇饭|焖饭|便当|饭团|寿司|粥/, { kcal: 230, carb: 50, protein: 4, fat: 1 }],
    [/面包|吐司|贝果|馒头|包子|花卷|三明治|汉堡|披萨|[煎烙油肉馅烧手抓]饼|^饼|月饼/, { kcal: 220, carb: 40, protein: 8, fat: 3 }],
    [/面条|[汤拌炒拉肉蛋菜鱼虾凉焖烩刀削丝阳油泼酱]面(?!包|粉|膜)|泡面|意面|意大利面|乌冬|荞麦面|方便面|冷面|米线|河粉|米粉|粉丝|凉皮|(?:牛肉|螺蛳|酸辣|肠|炒)粉/, { kcal: 350, carb: 65, protein: 12, fat: 5 }],
    [/饺|馄饨|抄手|云吞|烧卖|汤圆|粽子|年糕/, { kcal: 320, carb: 50, protein: 10, fat: 8 }],
    [/土豆|红薯|地瓜|玉米|燕麦|麦片|山药|芋头/, { kcal: 150, carb: 33, protein: 4, fat: 1 }],
    [/鸡蛋|煎蛋|炒蛋|水煮蛋|蛋/, { kcal: 80, carb: 1, protein: 7, fat: 5 }],
    [/鸡胸|鸡肉|鸡腿/, { kcal: 180, carb: 0, protein: 28, fat: 7 }],
    [/牛肉|牛排|猪肉|排骨|羊肉/, { kcal: 260, carb: 2, protein: 24, fat: 17 }],
    [/鱼|虾/, { kcal: 150, carb: 1, protein: 24, fat: 5 }],
    [/豆腐|豆浆|豆/, { kcal: 110, carb: 5, protein: 10, fat: 6 }],
    [/牛奶|酸奶|奶酪/, { kcal: 130, carb: 10, protein: 7, fat: 6 }],
    [/青菜|蔬菜|沙拉|番茄|黄瓜|西兰花/, { kcal: 50, carb: 8, protein: 3, fat: 1 }],
    [/苹果|香蕉|橘子|橙|水果|葡萄/, { kcal: 80, carb: 20, protein: 1, fat: 0 }],
    [/奶茶|蛋糕|饼干|曲奇|巧克力|冰淇淋/, { kcal: 320, carb: 45, protein: 4, fat: 14 }],
    [/咖啡|美式|茶/, { kcal: 10, carb: 1, protein: 0, fat: 0 }],
];
/** 一样都没认出来时按一份普通的正餐算。 */
const PLAIN_MEAL: Metrics = { kcal: 450, carb: 55, protein: 20, fat: 15 };

function estimateMeal(description: string): string {
    const hits = FOODS.filter(([pattern]) => pattern.test(description)).map(([, metrics]) => metrics);
    const add = (key: keyof Metrics) => (hits.length ? hits : [PLAIN_MEAL]).reduce((sum, item) => sum + item[key], 0);
    // 不给 mealSlot：文字里看不出是哪一餐，沿用界面上选的
    return JSON.stringify({ summaryText: DEMO_MARK + description, metrics: { kcal: add('kcal'), carb: add('carb'), protein: add('protein'), fat: add('fat') } });
}

function readRoutine(source: string): string {
    const moves = source.split(/[，,、。；;\n]+/).map(part => {
        const [, amount, unit] = part.match(/(\d+)\s*(秒|s\b|分钟|分|min)/i) ?? [];
        const name = part.replace(/\d+\s*(?:秒|s\b|分钟|分|min)(?:钟)?/gi, '').replace(/^\s*(?:\d+[.、)）]\s*)?|[:：\s…]+$/g, '').trim();
        const seconds = amount ? Number(amount) * (/秒|s/i.test(unit) ? 1 : 60) : /休息/.test(part) ? 15 : 40;
        return { name, durationSec: seconds, isRest: /休息|rest/i.test(part) };
    }).filter(move => move.name);
    return JSON.stringify({ title: `${DEMO_MARK}跟练动作单`, moves });
}

/** 返回和模型一样的 JSON 文字；做不了时抛出给用户看的说明。 */
export function demoLifeAiReply(purpose: string, prompt: string): string {
    const typed = purpose === '饮食营养估算' ? prompt.match(/用户描述：([\s\S]+?)\n\n请严格只输出/)?.[1]
        : purpose === '跟练文本整理' ? prompt.match(/\n原始描述：\n([\s\S]+?)\n\n请严格只输出/)?.[1] : undefined;
    if (typed && isCrisisInput(typed)) throw new Error(/[\u4e00-\u9fff]/.test(typed) ? CRISIS_NOTICE : CRISIS.at(-1));
    if (!typed) throw new Error(DEMO_NO_VISION);
    // 药不是食物，按一餐估算会把它记成吃了饭
    if (purpose === '饮食营养估算' && mentionsMedicine(typed)) throw new Error(DEMO_NO_ESTIMATE);
    return purpose === '饮食营养估算' ? estimateMeal(typed.trim()) : readRoutine(typed.trim());
}
