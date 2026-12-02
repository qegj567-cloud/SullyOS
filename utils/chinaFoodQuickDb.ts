import type { DietMetricKey } from '../types';

export type ChinaFoodCategory =
    | 'breakfast'
    | 'staple'
    | 'protein'
    | 'convenience'
    | 'dish'
    | 'drink';

export interface QuickFoodEntry {
    id: string;
    name: string;
    category: ChinaFoodCategory;
    portionLabel: string;
    defaultSlot: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    keywords: string;
    metrics: Partial<Record<DietMetricKey, number>>;
}

export const CHINA_FOOD_CATEGORIES: ReadonlyArray<{ key: 'all' | ChinaFoodCategory; label: string }> = [
    { key: 'all', label: '全部常见' },
    { key: 'breakfast', label: '中式早餐' },
    { key: 'staple', label: '主食粗粮' },
    { key: 'protein', label: '肉蛋奶豆' },
    { key: 'convenience', label: '便利店/快餐' },
    { key: 'dish', label: '家常菜肴' },
    { key: 'drink', label: '咖啡茶饮' },
];

/**
 * 基于《中国食物成分表》公开参考均值整理的离线高频饮食速查表（常规单份估算，免打字即点即记）。
 */
export const CHINA_QUICK_FOODS: readonly QuickFoodEntry[] = [
    // 早餐
    { id: 'cn-egg-boiled', name: '水煮鸡蛋', category: 'breakfast', portionLabel: '1颗 (约55g)', defaultSlot: 'breakfast', keywords: '鸡蛋 水煮蛋 白煮蛋 dan', metrics: { kcal: 76, carb: 0.7, protein: 6.8, fat: 4.9, sodium: 72 } },
    { id: 'cn-tea-egg', name: '便利店茶叶蛋', category: 'breakfast', portionLabel: '1颗', defaultSlot: 'breakfast', keywords: '茶叶蛋 卤蛋', metrics: { kcal: 82, carb: 1.2, protein: 7.0, fat: 5.1, sodium: 280 } },
    { id: 'cn-soymilk-unsweet', name: '无糖热豆浆', category: 'breakfast', portionLabel: '1杯 (300ml)', defaultSlot: 'breakfast', keywords: '豆浆 无糖豆浆 doujiang', metrics: { kcal: 93, carb: 3.6, protein: 9.0, fat: 4.8, fiber: 1.5, sugar: 0.8, sodium: 15 } },
    { id: 'cn-baozi-pork', name: '鲜肉大包', category: 'breakfast', portionLabel: '1个 (约100g)', defaultSlot: 'breakfast', keywords: '肉包 包子 鲜肉包', metrics: { kcal: 227, carb: 28.5, protein: 8.6, fat: 8.5, sodium: 410 } },
    { id: 'cn-baozi-veg', name: '香菇青菜包', category: 'breakfast', portionLabel: '1个 (约90g)', defaultSlot: 'breakfast', keywords: '菜包 素包 香菇青菜', metrics: { kcal: 168, carb: 31.0, protein: 4.8, fat: 2.6, fiber: 2.1, sodium: 320 } },
    { id: 'cn-youtiao', name: '油条', category: 'breakfast', portionLabel: '1根 (约65g)', defaultSlot: 'breakfast', keywords: '油条 youtiao', metrics: { kcal: 252, carb: 33.0, protein: 4.5, fat: 11.4, sodium: 380 } },
    { id: 'cn-jianbing', name: '煎饼果子（加蛋薄脆）', category: 'breakfast', portionLabel: '1套', defaultSlot: 'breakfast', keywords: '煎饼果子 杂粮煎饼', metrics: { kcal: 485, carb: 58.0, protein: 14.5, fat: 21.0, sodium: 890 } },
    { id: 'cn-oatmeal', name: '纯燕麦片（冲泡）', category: 'breakfast', portionLabel: '1碗 (干重40g)', defaultSlot: 'breakfast', keywords: '燕麦 麦片 燕麦粥', metrics: { kcal: 151, carb: 26.8, protein: 5.4, fat: 2.7, fiber: 4.2, sodium: 4 } },
    { id: 'cn-toast-whole', name: '全麦吐司面包', category: 'breakfast', portionLabel: '2片 (约80g)', defaultSlot: 'breakfast', keywords: '吐司 全麦面包 面包', metrics: { kcal: 198, carb: 36.4, protein: 7.6, fat: 2.6, fiber: 4.8, sugar: 3.2, sodium: 340 } },
    { id: 'cn-bagel', name: '原味贝果', category: 'breakfast', portionLabel: '1个 (约100g)', defaultSlot: 'breakfast', keywords: '贝果 bagel', metrics: { kcal: 256, carb: 50.2, protein: 9.5, fat: 1.6, fiber: 2.8, sugar: 4.5, sodium: 420 } },

    // 主食粗粮
    { id: 'cn-rice', name: '白米饭', category: 'staple', portionLabel: '1小碗 (150g熟重)', defaultSlot: 'lunch', keywords: '米饭 大米饭 白饭', metrics: { kcal: 174, carb: 38.9, protein: 3.9, fat: 0.5, fiber: 0.5, sodium: 3 } },
    { id: 'cn-multigrain-rice', name: '杂粮糙米饭', category: 'staple', portionLabel: '1小碗 (150g熟重)', defaultSlot: 'lunch', keywords: '杂粮饭 糙米饭 黑米饭', metrics: { kcal: 168, carb: 35.2, protein: 4.4, fat: 1.1, fiber: 2.8, sodium: 5 } },
    { id: 'cn-corn', name: '蒸甜玉米 / 糯玉米', category: 'staple', portionLabel: '1根 (可食约160g)', defaultSlot: 'breakfast', keywords: '玉米 苞米 糯玉米', metrics: { kcal: 179, carb: 36.5, protein: 6.4, fat: 1.9, fiber: 4.6, sugar: 5.2, sodium: 24 } },
    { id: 'cn-sweet-potato', name: '烤红薯 / 蒸紫薯', category: 'staple', portionLabel: '1中等个 (180g)', defaultSlot: 'breakfast', keywords: '红薯 地瓜 番薯 紫薯', metrics: { kcal: 184, carb: 42.8, protein: 2.9, fat: 0.4, fiber: 3.6, sugar: 10.5, sodium: 52 } },
    { id: 'cn-noodles-beef', name: '清汤牛肉面', category: 'staple', portionLabel: '1碗', defaultSlot: 'lunch', keywords: '牛肉面 拉面 汤面 面条', metrics: { kcal: 540, carb: 76.0, protein: 26.0, fat: 14.0, fiber: 2.5, sodium: 1380 } },
    { id: 'cn-luosifen', name: '柳州螺蛳粉', category: 'staple', portionLabel: '1碗', defaultSlot: 'dinner', keywords: '螺蛳粉 米粉 粉', metrics: { kcal: 620, carb: 82.0, protein: 16.5, fat: 24.5, fiber: 3.2, sodium: 1850 } },
    { id: 'cn-dumplings', name: '猪肉白菜水饺', category: 'staple', portionLabel: '10只 (约200g)', defaultSlot: 'dinner', keywords: '饺子 水饺 蒸饺', metrics: { kcal: 436, carb: 48.0, protein: 17.6, fat: 19.0, sodium: 780 } },
    { id: 'cn-wonton', name: '鲜肉小馄饨', category: 'staple', portionLabel: '1碗 (12只)', defaultSlot: 'breakfast', keywords: '馄饨 抄手 云吞', metrics: { kcal: 340, carb: 40.0, protein: 14.2, fat: 13.5, sodium: 860 } },

    // 肉蛋奶豆
    { id: 'cn-chicken-breast', name: '香煎/即食鸡胸肉', category: 'protein', portionLabel: '1块 (100g)', defaultSlot: 'lunch', keywords: '鸡胸肉 鸡肉 即食鸡胸', metrics: { kcal: 133, carb: 1.5, protein: 24.6, fat: 3.2, sodium: 390 } },
    { id: 'cn-braised-beef', name: '五香卤牛肉 / 牛腱子', category: 'protein', portionLabel: '1份 (100g)', defaultSlot: 'lunch', keywords: '卤牛肉 酱牛肉 牛腱子', metrics: { kcal: 176, carb: 2.2, protein: 28.5, fat: 5.8, sodium: 640 } },
    { id: 'cn-milk-pure', name: '纯牛奶（全脂）', category: 'protein', portionLabel: '1盒 (250ml)', defaultSlot: 'breakfast', keywords: '牛奶 纯牛奶 鲜奶', metrics: { kcal: 163, carb: 12.0, protein: 8.0, fat: 9.0, sugar: 12.0, sodium: 150 } },
    { id: 'cn-milk-skim', name: '脱脂纯牛奶', category: 'protein', portionLabel: '1盒 (250ml)', defaultSlot: 'breakfast', keywords: '脱脂奶 脱脂牛奶 低脂奶', metrics: { kcal: 88, carb: 12.5, protein: 8.3, fat: 0.3, sugar: 12.5, sodium: 155 } },
    { id: 'cn-yogurt-zero', name: '无蔗糖希腊酸奶 / 简醇', category: 'protein', portionLabel: '1杯 (135g)', defaultSlot: 'snack', keywords: '酸奶 无糖酸奶 希腊酸奶', metrics: { kcal: 98, carb: 7.2, protein: 8.8, fat: 3.8, sugar: 5.0, sodium: 85 } },
    { id: 'cn-shrimp', name: '白灼虾仁 / 基围虾', category: 'protein', portionLabel: '1份 (可食100g)', defaultSlot: 'dinner', keywords: '虾 虾仁 白灼虾', metrics: { kcal: 93, carb: 0.8, protein: 18.6, fat: 1.4, sodium: 190 } },
    { id: 'cn-tofu', name: '北豆腐 / 嫩豆腐', category: 'protein', portionLabel: '半盒 (150g)', defaultSlot: 'dinner', keywords: '豆腐 嫩豆腐 内酯豆腐', metrics: { kcal: 126, carb: 4.2, protein: 13.8, fat: 6.3, sodium: 18 } },
    { id: 'cn-whey', name: '乳清蛋白粉（水冲）', category: 'protein', portionLabel: '1勺 (约30g)', defaultSlot: 'snack', keywords: '蛋白粉 乳清蛋白', metrics: { kcal: 120, carb: 2.8, protein: 24.0, fat: 1.5, sugar: 1.4, sodium: 95 } },

    // 便利店/快餐
    { id: 'cn-onigiri-tuna', name: '便利店金枪鱼饭团', category: 'convenience', portionLabel: '1个 (约110g)', defaultSlot: 'breakfast', keywords: '饭团 三角饭团 711 全家 罗森', metrics: { kcal: 205, carb: 36.5, protein: 5.4, fat: 4.1, sodium: 430 } },
    { id: 'cn-oden', name: '关东煮（萝卜+魔芋丝+鱼丸2颗）', category: 'convenience', portionLabel: '1杯', defaultSlot: 'dinner', keywords: '关东煮 萝卜 魔芋', metrics: { kcal: 158, carb: 18.0, protein: 9.2, fat: 5.2, fiber: 3.1, sodium: 920 } },
    { id: 'cn-sandwich-egg', name: '全麦鸡蛋火腿三明治', category: 'convenience', portionLabel: '1份', defaultSlot: 'breakfast', keywords: '三明治 便利店三明治', metrics: { kcal: 295, carb: 31.0, protein: 12.8, fat: 12.6, sodium: 610 } },
    { id: 'cn-mcd-double-cheese', name: '麦当劳双层吉士汉堡', category: 'convenience', portionLabel: '1个', defaultSlot: 'lunch', keywords: '麦当劳 双吉 汉堡 穷鬼套餐', metrics: { kcal: 440, carb: 32.0, protein: 26.0, fat: 23.0, sugar: 7.0, sodium: 1050 } },
    { id: 'cn-kfc-roasted-wing', name: '奥尔良烤翅', category: 'convenience', portionLabel: '2块', defaultSlot: 'snack', keywords: '烤翅 肯德基 鸡翅', metrics: { kcal: 224, carb: 5.6, protein: 17.8, fat: 14.5, sodium: 540 } },
    { id: 'cn-salad-chicken', name: '凯撒鸡肉轻食沙拉（半包酱）', category: 'convenience', portionLabel: '1盒', defaultSlot: 'lunch', keywords: '沙拉 轻食 减脂餐 鸡肉沙拉', metrics: { kcal: 335, carb: 22.0, protein: 27.5, fat: 15.0, fiber: 5.4, sodium: 680 } },
    { id: 'cn-poke-bowl', name: '杂粮鸡腿肉波奇饭', category: 'convenience', portionLabel: '1份', defaultSlot: 'lunch', keywords: '波奇饭 能量碗 轻食碗', metrics: { kcal: 490, carb: 56.0, protein: 31.0, fat: 14.5, fiber: 6.2, sodium: 790 } },

    // 家常菜肴
    { id: 'cn-tomato-egg', name: '番茄炒蛋', category: 'dish', portionLabel: '1人份 (约200g)', defaultSlot: 'lunch', keywords: '番茄炒蛋 西红柿炒鸡蛋', metrics: { kcal: 195, carb: 9.5, protein: 11.2, fat: 12.8, sugar: 6.4, sodium: 560 } },
    { id: 'cn-greens-stir', name: '蒜蓉清炒时蔬（生菜/油麦菜/菠菜）', category: 'dish', portionLabel: '1盘 (约200g)', defaultSlot: 'dinner', keywords: '青菜 炒青菜 生菜 西兰花 蔬菜', metrics: { kcal: 96, carb: 6.8, protein: 3.4, fat: 6.2, fiber: 3.8, sodium: 420 } },
    { id: 'cn-pepper-pork', name: '辣椒小炒肉', category: 'dish', portionLabel: '1人份 (约160g)', defaultSlot: 'lunch', keywords: '小炒肉 青椒炒肉', metrics: { kcal: 320, carb: 6.5, protein: 19.0, fat: 24.0, sodium: 780 } },
    { id: 'cn-kungpao-chicken', name: '宫保鸡丁', category: 'dish', portionLabel: '1人份 (约180g)', defaultSlot: 'lunch', keywords: '宫保鸡丁 鸡丁', metrics: { kcal: 298, carb: 16.0, protein: 23.5, fat: 15.8, sugar: 8.5, sodium: 820 } },
    { id: 'cn-steamed-fish', name: '清蒸鲈鱼 / 巴沙鱼', category: 'dish', portionLabel: '1人份 (150g)', defaultSlot: 'dinner', keywords: '清蒸鱼 鲈鱼 鱼肉', metrics: { kcal: 162, carb: 1.5, protein: 27.5, fat: 5.2, sodium: 460 } },
    { id: 'cn-malatang', name: '清汤/骨汤麻辣烫（少麻酱多菜肉）', category: 'dish', portionLabel: '1碗', defaultSlot: 'dinner', keywords: '麻辣烫 冒菜 关东煮', metrics: { kcal: 480, carb: 42.0, protein: 28.0, fat: 21.5, fiber: 6.5, sodium: 1460 } },

    // 咖啡茶饮 & 水果加餐
    { id: 'cn-iced-americano', name: '冰美式咖啡（无糖）', category: 'drink', portionLabel: '中杯 (450ml)', defaultSlot: 'breakfast', keywords: '美式 冰美式 黑咖啡 瑞幸 星巴克', metrics: { kcal: 12, carb: 2.0, protein: 0.8, fat: 0, sugar: 0, sodium: 10, caffeine: 165 } },
    { id: 'cn-latte-unsweet', name: '冰拿铁（不另外加糖）', category: 'drink', portionLabel: '中杯 (450ml)', defaultSlot: 'breakfast', keywords: '拿铁 冰拿铁 鲜奶咖啡', metrics: { kcal: 155, carb: 12.0, protein: 8.2, fat: 8.2, sugar: 11.5, sodium: 135, caffeine: 150 } },
    { id: 'cn-coconut-latte', name: '生椰拿铁（不另外加糖）', category: 'drink', portionLabel: '1杯 (450ml)', defaultSlot: 'snack', keywords: '生椰拿铁 瑞幸 椰乳拿铁', metrics: { kcal: 225, carb: 18.5, protein: 2.6, fat: 15.2, sugar: 14.0, sodium: 95, caffeine: 145 } },
    { id: 'cn-tea-unsweet', name: '东方树叶 / 无糖纯茶', category: 'drink', portionLabel: '1瓶 (500ml)', defaultSlot: 'snack', keywords: '无糖茶 乌龙茶 绿茶 茉莉花茶 东方树叶', metrics: { kcal: 0, carb: 0, protein: 0, fat: 0, sugar: 0, sodium: 15, caffeine: 65 } },
    { id: 'cn-milk-tea-light', name: '鲜奶茶（三分糖去料）', category: 'drink', portionLabel: '中杯 (500ml)', defaultSlot: 'snack', keywords: '奶茶 霸王茶姬 伯牙绝弦 轻乳茶', metrics: { kcal: 195, carb: 24.0, protein: 4.2, fat: 9.0, sugar: 16.5, sodium: 85, caffeine: 110 } },
    { id: 'cn-banana', name: '香蕉', category: 'drink', portionLabel: '1根 (可食约110g)', defaultSlot: 'snack', keywords: '香蕉 水果', metrics: { kcal: 102, carb: 24.2, protein: 1.5, fat: 0.2, fiber: 2.2, sugar: 13.5, sodium: 1 } },
    { id: 'cn-apple', name: '苹果 / 蓝莓果切', category: 'drink', portionLabel: '1份 (约180g)', defaultSlot: 'snack', keywords: '苹果 蓝莓 水果', metrics: { kcal: 95, carb: 24.0, protein: 0.5, fat: 0.3, fiber: 3.8, sugar: 18.0, sodium: 2 } },
];

export function searchChinaQuickFoods(query: string, category: 'all' | ChinaFoodCategory = 'all'): QuickFoodEntry[] {
    const q = query.trim().toLowerCase();
    return CHINA_QUICK_FOODS.filter(item => {
        if (category !== 'all' && item.category !== category) return false;
        if (!q) return true;
        return item.name.toLowerCase().includes(q)
            || item.keywords.toLowerCase().includes(q)
            || item.portionLabel.toLowerCase().includes(q);
    });
}
