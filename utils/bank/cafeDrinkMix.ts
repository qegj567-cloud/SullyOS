import type { BankPatisserieCreation, DrinkCraftConfig } from '../../types';

export type DrinkCategory = 'coffee' | 'drink';
type Layers = BankPatisserieCreation['layers'];

export interface DrinkPalettePreset {
    id: string;
    name: string;
    category: DrinkCategory;
    palette: NonNullable<DrinkCraftConfig['palette']>;
    bottomRatio: number;
    topRatio: number;
    fizz: number;
    ice: NonNullable<DrinkCraftConfig['ice']>;
    sweetness: NonNullable<DrinkCraftConfig['sweetness']>;
}

export const DRINK_PALETTE_PRESETS: DrinkPalettePreset[] = [
    {
        id: 'sunset',
        name: '晚霞橘海苏打',
        category: 'drink',
        palette: { bottom: '#f25774', middle: '#ffb356', top: '#fff6d8' },
        bottomRatio: 32,
        topRatio: 22,
        fizz: 78,
        ice: 'regular',
        sweetness: 'regular',
    },
    {
        id: 'galaxy',
        name: '星夜蝶豆柠茶',
        category: 'drink',
        palette: { bottom: '#372c8a', middle: '#985ae3', top: '#d8f6fa' },
        bottomRatio: 30,
        topRatio: 26,
        fizz: 65,
        ice: 'regular',
        sweetness: 'light',
    },
    {
        id: 'peach_oolong',
        name: '白桃乌龙云乳',
        category: 'drink',
        palette: { bottom: '#ff8da7', middle: '#fff0f4', top: '#e9c496' },
        bottomRatio: 34,
        topRatio: 24,
        fizz: 0,
        ice: 'less',
        sweetness: 'regular',
    },
    {
        id: 'ocean_salt',
        name: '海盐蓝柑冰泡',
        category: 'drink',
        palette: { bottom: '#0077b6', middle: '#83d7f0', top: '#ecfbff' },
        bottomRatio: 28,
        topRatio: 20,
        fizz: 90,
        ice: 'extra',
        sweetness: 'light',
    },
    {
        id: 'dirty_amber',
        name: '冰博克琥珀Dirty',
        category: 'coffee',
        palette: { bottom: '#fff8ec', middle: '#ebd7c0', top: '#462314' },
        bottomRatio: 45,
        topRatio: 28,
        fizz: 0,
        ice: 'none',
        sweetness: 'light',
    },
    {
        id: 'matcha_dirty',
        name: '宇治抹云Dirty',
        category: 'coffee',
        palette: { bottom: '#f9f5eb', middle: '#dcefd9', top: '#2d6e3e' },
        bottomRatio: 42,
        topRatio: 26,
        fizz: 0,
        ice: 'less',
        sweetness: 'light',
    },
    {
        id: 'berry_mocha',
        name: '树莓生巧拿铁',
        category: 'coffee',
        palette: { bottom: '#b5395d', middle: '#f5e6e0', top: '#513022' },
        bottomRatio: 28,
        topRatio: 28,
        fizz: 0,
        ice: 'regular',
        sweetness: 'regular',
    },
    {
        id: 'tonic_espresso',
        name: '柑橘金汤力美式',
        category: 'coffee',
        palette: { bottom: '#f29b38', middle: '#fff6dc', top: '#3a1f13' },
        bottomRatio: 26,
        topRatio: 30,
        fizz: 82,
        ice: 'extra',
        sweetness: 'zero',
    },
];

export const ICE_OPTIONS: Array<{ id: NonNullable<DrinkCraftConfig['ice']>; label: string }> = [
    { id: 'none', label: '去冰' },
    { id: 'less', label: '少冰' },
    { id: 'regular', label: '正常冰' },
    { id: 'extra', label: '满杯冰' },
];

export const SWEETNESS_OPTIONS: Array<{ id: NonNullable<DrinkCraftConfig['sweetness']>; label: string }> = [
    { id: 'zero', label: '无糖' },
    { id: 'light', label: '微甜' },
    { id: 'regular', label: '七分甜' },
    { id: 'extra', label: '全糖' },
];

export const LATTE_ART_OPTIONS: Array<{ id: NonNullable<DrinkCraftConfig['latteArt']>; label: string }> = [
    { id: 'none', label: '原色奶面' },
    { id: 'heart', label: '郁金香心' },
    { id: 'cat', label: '墨镜黑猫' },
    { id: 'swan', label: '优雅天鹅' },
    { id: 'mochi', label: '胖团子脸' },
];

export function savedMix(dish?: Pick<BankPatisserieCreation, 'stirred' | 'stirAmount'>) {
    if (!dish?.stirred) return 0;
    return Number.isFinite(dish.stirAmount) ? Math.max(1, Math.min(100, Math.round(dish.stirAmount!))) : 100;
}

export function normalizeDrinkCraft(craft?: DrinkCraftConfig): DrinkCraftConfig | undefined {
    if (!craft) return undefined;
    const hasCustom =
        Boolean(craft.palette) ||
        craft.bottomRatio !== undefined ||
        craft.topRatio !== undefined ||
        (craft.ice && craft.ice !== 'regular') ||
        (craft.sweetness && craft.sweetness !== 'regular') ||
        Boolean(craft.fizz) ||
        Boolean(craft.technique) ||
        Boolean(craft.strokes?.length) ||
        (craft.latteArt && craft.latteArt !== 'none');
    if (!hasCustom) return undefined;
    const round3 = (n: number) => Math.round(Math.max(0, Math.min(1, n)) * 1000) / 1000;
    return {
        ...(craft.palette ? { palette: { ...craft.palette } } : {}),
        ...(craft.bottomRatio !== undefined ? { bottomRatio: Math.max(10, Math.min(55, Math.round(craft.bottomRatio))) } : {}),
        ...(craft.topRatio !== undefined ? { topRatio: Math.max(0, Math.min(45, Math.round(craft.topRatio))) } : {}),
        ...(craft.ice ? { ice: craft.ice } : {}),
        ...(craft.sweetness ? { sweetness: craft.sweetness } : {}),
        ...(craft.fizz ? { fizz: Math.max(0, Math.min(100, Math.round(craft.fizz))) } : {}),
        ...(craft.technique ? { technique: craft.technique } : {}),
        ...(craft.strokes?.length
            ? {
                  strokes: craft.strokes
                      .slice(-14)
                      .map(([x0, y0, x1, y1]) => [round3(x0), round3(y0), round3(x1), round3(y1)] as [number, number, number, number]),
              }
            : {}),
        ...(craft.latteArt && craft.latteArt !== 'none' ? { latteArt: craft.latteArt } : {}),
    };
}

export function appendStirStroke(
    strokes: DrinkCraftConfig['strokes'] = [],
    segment: [number, number, number, number],
): NonNullable<DrinkCraftConfig['strokes']> {
    const clamp01 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;
    const clean: [number, number, number, number] = [
        clamp01(segment[0]),
        clamp01(segment[1]),
        clamp01(segment[2]),
        clamp01(segment[3]),
    ];
    const dist = Math.hypot(clean[2] - clean[0], clean[3] - clean[1]);
    if (dist < 0.015) return strokes.slice(-14);
    return [...strokes.slice(-13), clean];
}

export function computeStrokeMixGain(segment: [number, number, number, number]): number {
    const dist = Math.hypot(segment[2] - segment[0], segment[3] - segment[1]);
    return Math.max(2, Math.min(18, Math.round(dist * 34)));
}

export function createRibbonPresetStrokes(step = 0): Array<[number, number, number, number]> {
    const presets: Array<Array<[number, number, number, number]>> = [
        [
            [0.32, 0.78, 0.56, 0.48],
            [0.56, 0.48, 0.38, 0.24],
        ],
        [
            [0.68, 0.76, 0.42, 0.5],
            [0.42, 0.5, 0.64, 0.26],
        ],
        [
            [0.28, 0.36, 0.72, 0.44],
            [0.72, 0.62, 0.3, 0.56],
        ],
    ];
    return presets[Math.abs(step) % presets.length];
}

export function deriveDrinkTags(
    category: DrinkCategory,
    amount: number,
    craft?: DrinkCraftConfig,
    layers?: Layers,
): string[] {
    const tags: string[] = [];
    const shaken = craft?.technique === 'shaken' || amount > 72;
    const swirled = !shaken && amount >= 18;
    if (shaken) {
        tags.push('雪克摇匀');
    } else if (swirled) {
        tags.push('云纹挂壁');
    } else {
        tags.push('净澈分层');
        if (category === 'coffee' && (craft?.palette || layers?.coffee_s02)) {
            tags.push('Dirty分层');
        }
    }
    if (craft?.ice === 'none') tags.push('去冰');
    if (craft?.ice === 'less') tags.push('少冰');
    if (craft?.ice === 'extra') tags.push('满杯冰');
    if (craft?.sweetness === 'zero') tags.push('无糖');
    if (craft?.sweetness === 'light') tags.push('微甜');
    if ((craft?.fizz || 0) >= 40) tags.push('气泡');
    if (craft?.latteArt && craft.latteArt !== 'none') {
        tags.push('拉花', '手绘拉花');
    }
    if (craft?.palette) tags.push('自调渐层');
    return [...new Set(tags)];
}

export function judgeDrink(
    category: DrinkCategory,
    layers: Layers,
    amount: number,
    craft?: DrinkCraftConfig,
) {
    let seed = 17;
    const sig = [
        ...Object.keys(layers)
            .sort()
            .map((key) => layers[key])
            .filter(Boolean),
        craft?.palette ? `${craft.palette.bottom}-${craft.palette.middle}-${craft.palette.top}` : '',
        craft?.ice || '',
        craft?.sweetness || '',
        craft?.technique || '',
        craft?.latteArt || '',
    ].join('|');
    for (let i = 0; i < sig.length; i++) {
        seed = (Math.imul(seed, 31) + sig.charCodeAt(i)) >>> 0;
    }

    const strokeBonus = Math.min(6, (craft?.strokes?.length || 0) * 2);
    const paletteBonus = craft?.palette ? 4 : 0;
    const shaken = craft?.technique === 'shaken' || amount > 72;
    const layered = !shaken && amount < 18;

    const ideal = shaken ? 88 : layered ? 8 : 34 + (seed % 32);
    const swirl = Math.min(42, 36 - Math.min(18, Math.round(Math.abs(amount - ideal) * 0.28)) + strokeBonus);
    const manners = Math.min(30, 23 + ((seed >>> 7) % 6) + (craft?.ice ? 2 : 0));
    const nerve = Math.min(30, 23 + (((seed >>> 13) + Math.floor(amount / 9)) % 6) + paletteBonus);
    const total = Math.min(100, swirl + manners + nerve);

    if (craft?.ice === 'none' && craft?.sweetness === 'zero') {
        const stoicLines = [
            '去冰又无糖，连团子尝了一口都开始反省昨晚偷吃曲奇的罪过。自律打工人特批满分！',
            '苦得清澈、凉得克制，这杯喝下去能直接把周一的瞌睡虫吓退三里地。',
        ];
        return {
            total,
            swirl,
            manners,
            nerve,
            title: '自律打工人清醒水',
            line: stoicLines[seed % stoicLines.length],
        };
    }

    if (layered) {
        const dirtyLines =
            category === 'coffee'
                ? [
                      '教科书级分界线！热油脂压在冰厚乳上还没来得及打招呼，必须大口闷才能喝出冷热双响。',
                      '上下两层还在客客气气用敬语，谁先拿吸管乱搅谁就输了！',
                      '这层琥珀挂壁慢得像团子起床，层次控看了当场起立鼓掌。',
                  ]
                : [
                      '楼上和楼下分得明明白白，我宣布这杯得收两份吸管观光费。',
                      '底浆稳如泰山、顶茶清透如镜，端上桌前千万憋住呼吸别晃散了！',
                      '三段颜色叠得像把晚霞装进了玻璃杯，拍照限时三十秒！',
                  ];
        return {
            total,
            swirl,
            manners,
            nerve,
            title: category === 'coffee' ? '冷热分界 · 净澈Dirty' : '三段晴空 · 净澈分层',
            line: dirtyLines[seed % dirtyLines.length],
        };
    }

    if (shaken) {
        const shakenLines =
            (craft?.fizz || 0) >= 50
                ? [
                      '气泡和冰块在雪克杯里蹦完迪了，开盖这声「呲——」简直是夏天的冲锋号！',
                      '摇得小气泡直往鼻尖蹦，团子偷抿了一口泡沫，尾巴都麻了三秒钟。',
                  ]
                : category === 'coffee'
                  ? [
                        '浓缩和鲜奶已经被摇成丝绸被子了，顶上那圈绵密泡沫刚好够我印个猫爪。',
                        '我问哪一层最好喝，整杯咖啡异口同声说「再来一杯」！',
                    ]
                  : [
                        '雪克摇得团子眼冒金星，但果香和茶底彻底拜了把子，每一口都甜度均匀！',
                        '果汁们开完圆桌会议全票通过：这杯不用挑角度，闭着眼吨吨吨都好喝。',
                    ];
        return {
            total,
            swirl,
            manners,
            nerve,
            title: (craft?.fizz || 0) >= 50 ? '雪克狂欢 · 绵密金泡' : '全杯同心 · 丝绒雪克',
            line: shakenLines[seed % shakenLines.length],
        };
    }

    const swirledLines = [
        '刚刚有一朵云顺着你的吧匙游过去了！捞不出来，算本店镇店非卖品。',
        '这道挂壁弧度跟我的尾巴尖一模一样，本团子盖章认证是大师级手腕！',
        '半融不融的流纹最勾人，喝第一口是茶香，第二口突然撞见藏在云里的甜浆。',
        '吧匙收得恰到好处——再多搅半圈就平庸了，停在这里刚刚好够发九宫格！',
    ];
    return {
        total,
        swirl,
        manners,
        nerve,
        title: '吧匙留痕 · 云纹恰好经过',
        line: swirledLines[seed % swirledLines.length],
    };
}
