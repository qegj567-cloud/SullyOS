import type { DreamArchetype, DreamCatArchetype, DreamLog, LostDream } from '../types';

export const DREAM_CATS: DreamCatArchetype[] = [
    'sweet', 'nightmare', 'flower', 'flying', 'falling', 'starry',
    'ocean', 'childhood', 'anxiety', 'forgotten', 'prophetic', 'lucid', 'deepsleep',
];

// 新系列的藏品与梦的变形规则一一对应。藏品只提供形状和动作灵感，不把道具硬塞进每一首诗。
export const LOST_DREAMS = {
    loop: {
        label: '回环梦', relic: '莫比乌斯环车票', hint: '终点站印着出发地。', mood: '重来、绕远、似曾相识',
    },
    reflection: {
        label: '镜像梦', relic: '双生手镜', hint: '两张脸各睡在镜子的一面。', mood: '倒影、互换、陌生的自己',
    },
    rewind: {
        label: '倒带梦', relic: '逆行胶卷', hint: '把夏天倒回第一格。', mood: '逆行、错过、旧日重现',
    },
    nested: {
        label: '梦中梦', relic: '套娃钥匙', hint: '钥匙齿里藏着更小的门。', mood: '假醒、里外颠倒、无穷的房间',
    },
    crosstalk: {
        label: '串频梦', relic: '耳朵电台', hint: '枕头底下有两个人在说梦话。', mood: '串音、听错、不同年代的声音',
    },
    vanish: {
        label: '消隐梦', relic: '透明橡皮', hint: '擦掉的字都落在身体里。', mood: '褪色、空位、忘记名字',
    },
    eclipse: {
        label: '日食梦', relic: '食光怀表', hint: '两根指针相遇时，太阳眨了一次眼。', mood: '遮蔽、失重、光突然消失',
    },
} as const satisfies Record<LostDream, { label: string; relic: string; hint: string; mood: string }>;

export const LOST_KEYS = Object.keys(LOST_DREAMS) as LostDream[];
export type DreamSeries = 'cats' | 'lost';
export const SERIES = {
    cats: { title: '喵梦盲盒', keys: DREAM_CATS, hidden: 'deepsleep' },
    lost: { title: '梦的失物招领', keys: LOST_KEYS, hidden: 'eclipse' },
} as const;

export const isLostDream = (key: unknown): key is LostDream =>
    typeof key === 'string' && Object.hasOwn(LOST_DREAMS, key);
export const isDreamType = (key: unknown): key is DreamArchetype =>
    isLostDream(key) || DREAM_CATS.some(a => a === key);
export const dreamSeries = (key?: DreamArchetype): DreamSeries => isLostDream(key) ? 'lost' : 'cats';
function pick<T>(items: T[]): T {
    return items[Math.floor(Math.random() * items.length)];
}

// 先按原掉率抽隐藏款，再在本系列内避开最近三次的常规梦。
export function rollArchetype(series: DreamSeries, logs: Pick<DreamLog, 'archetype'>[] = []): DreamArchetype {
    const { keys, hidden } = SERIES[series];
    if (Math.random() < 1 / 12) return hidden;
    const recent = logs.filter(l => dreamSeries(l.archetype) === series).slice(0, 3).map(l => l.archetype);
    return pick(keys.filter(a => a !== hidden && !recent.includes(a)));
}
