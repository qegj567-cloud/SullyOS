import type { BankMochiPetConfig, ShopStaff } from '../../types';

export interface RecruitmentCandidate {
    id: string;
    name: string;
    rarity: NonNullable<ShopStaff['recruitRarity']>;
    weight: number;
    title: string;
    bio: string;
    config: BankMochiPetConfig;
}

/**
 * 12 只限定招募团子池（总权重 100：SR 70 / SSR 25 / UR 5，按 SR -> SSR -> UR 顺序排列以稳定分位抽样）
 * 原有 5 只 ID（toast / plum / snow / ink / star）完整保留，兼容已有存档中的应聘信记录。
 */
export const candidates: RecruitmentCandidate[] = [
    // === SR (总权重 70: 12 + 12 + 12 + 12 + 11 + 11) ===
    {
        id: 'toast',
        name: '吐司边',
        rarity: 'SR',
        weight: 12,
        title: '出炉铃冲锋员',
        bio: '只要听到出炉铃，就抱着比自己还大的面包夹冲在最前面。',
        config: { bodyColor: 'apricot', pattern: 'shiba', ears: 'lop_ears', face: 'bean', fantasyBack: 'shiba_tail', staffProp: 'chef_hat' },
    },
    {
        id: 'plum',
        name: '梅子扣',
        rarity: 'SR',
        weight: 12,
        title: '折花外带担当',
        bio: '把围裙口袋塞满彩色糖纸，专门给客人的外带杯叠小花。',
        config: { bodyColor: 'sakura', pattern: 'solid', ears: 'bunny', face: 'whiskers', fantasyBack: 'none', staffProp: 'head_berry' },
    },
    {
        id: 'maid_puff',
        name: '蕾丝泡芙',
        rarity: 'SR',
        weight: 12,
        title: '地下甜品偶像',
        bio: '梦想把小店唱成女仆甜品屋，连端冰水都要加一段爱心施法台词。',
        config: { bodyColor: 'sakura', pattern: 'calico', ears: 'cat', face: 'bean', fantasyBack: 'none', staffProp: 'maid_headband' },
    },
    {
        id: 'matcha_lop',
        name: '宇治垂耳',
        rarity: 'SR',
        weight: 12,
        title: '慢半拍筛粉师',
        bio: '筛抹茶粉时两只长耳朵会跟着节拍晃动，一被催单就缩成绿团子。',
        config: { bodyColor: 'mint', pattern: 'solid', ears: 'lop_ears', face: 'whiskers', fantasyBack: 'none', staffProp: 'chef_hat' },
    },
    {
        id: 'pudding_bear',
        name: '焦糖布丁熊',
        rarity: 'SR',
        weight: 11,
        title: '烤箱巡逻学徒',
        bio: '每天守在烤箱窗口偷闻焦糖香，午休时会把自己摊成一颗圆布丁。',
        config: { bodyColor: 'custard', pattern: 'panda', ears: 'bear', face: 'panda_eyes', fantasyBack: 'none', staffProp: 'bowtie' },
    },
    {
        id: 'choux_hedge',
        name: '脆皮可可刺',
        rarity: 'SR',
        weight: 11,
        title: '酥皮品控专员',
        bio: '背上顶着刚出炉的菠萝泡芙壳，谁偷吃边角料就往谁鼻尖抖糖霜。',
        config: { bodyColor: 'cream', pattern: 'hedgehog_puff', ears: 'bear', face: 'bean', fantasyBack: 'shiba_tail', staffProp: 'head_berry' },
    },

    // === SSR (总权重 25: 7 + 6 + 6 + 6) ===
    {
        id: 'snow',
        name: '雪顶绵',
        rarity: 'SSR',
        weight: 7,
        title: '金奖奶泡眠师',
        bio: '睡醒时头顶那撮蓬蓬卷毛，和拿过奖的海盐奶泡一模一样。',
        config: { bodyColor: 'mint', pattern: 'sheep_wool', ears: 'sheep_horns', face: 'bean', fantasyBack: 'angel_wings', staffProp: 'bowtie' },
    },
    {
        id: 'ink',
        name: '晚墨',
        rarity: 'SSR',
        weight: 6,
        title: '夜班手冲馆长',
        bio: '把夜班小夹灯别在帽檐上，打烊前总要给晚归的人留一壶热手冲。',
        config: { bodyColor: 'sesame', pattern: 'penguin', ears: 'chick_tuft', face: 'beak', fantasyBack: 'devil_wings', staffProp: 'chef_hat' },
    },
    {
        id: 'boss_croissant',
        name: '可颂少爷',
        rarity: 'SSR',
        weight: 6,
        title: '冷面墨镜保镖',
        bio: '戴着墨镜在门口镇场子，嘴上说在巡视领地，其实偷偷给每杯拿铁多加奶。',
        config: { bodyColor: 'sesame', pattern: 'solid', ears: 'cat', face: 'pixel_shades', fantasyBack: 'shiba_tail', staffProp: 'bowtie' },
    },
    {
        id: 'coral_fizz',
        name: '海盐小龙',
        rarity: 'SSR',
        weight: 6,
        title: '雪克冰雾调饮师',
        bio: '一摇雪克杯身边就会飘起凉丝丝的海盐气泡，专治夏日下午犯困。',
        config: { bodyColor: 'mint', pattern: 'solid', ears: 'dragon_antlers', face: 'whiskers', fantasyBack: 'angel_wings', staffProp: 'maid_headband' },
    },

    // === UR (总权重 5: 3 + 2) ===
    {
        id: 'star',
        name: '星匙',
        rarity: 'UR',
        weight: 3,
        title: '星屑糖霜幻想家',
        bio: '抹完最后一道糖霜时，仙女棒尾尖会在瓷盘边缘落下一颗亮晶晶的糖星。',
        config: { bodyColor: 'taro', pattern: 'solid', ears: 'unicorn_horn', face: 'violet_cat', fantasyBack: 'star_wand_tail', staffProp: 'halo' },
    },
    {
        id: 'moon_seraph',
        name: '月桂炽天使',
        rarity: 'UR',
        weight: 2,
        title: '云端晨光主厨',
        bio: '只在甜点香气最温柔的屋檐下投递履历，白翼掠过的地方连苦美式都会回甘。',
        config: { bodyColor: 'custard', pattern: 'sheep_wool', ears: 'unicorn_horn', face: 'violet_cat', fantasyBack: 'angel_wings', staffProp: 'halo' },
    },
];

export function drawCandidate(random = Math.random()) {
    let cursor = random * candidates.reduce((sum, c) => sum + c.weight, 0);
    for (const candidate of candidates) {
        cursor -= candidate.weight;
        if (cursor < 0) return candidate;
    }
    return candidates[candidates.length - 1];
}
