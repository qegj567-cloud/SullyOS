import type { BankFullState, BankTransaction, CafeZine, CharacterProfile } from '../../types';
import { isExpense } from '../bankLedger';
import { addLocalDays } from '../localDate';
import { roundMoney, sumMoney } from '../format';
import { generateDailyOrders } from './cafeRecipeEngine';
import { closeCafeLedger, dailyReceiptReward, printShift } from './cafeShift';

export const weatherNames = {
    sunny_max: '大晴',
    sunny: '晴朗',
    cloudy: '多云',
    drizzle: '小雨',
    storm_live: '暴风雨夜场',
    fog_unlogged: '迷雾',
};
export function computeCafeWeather(
    txs: BankTransaction[],
    budget: number,
    date: string,
): keyof typeof weatherNames {
    const today = txs.filter((t) => t.dateStr === date);
    if (!today.length) return 'fog_unlogged';
    const weighted = (t: BankTransaction) =>
        t.amount *
        (/^(bills|health|education)$/.test(t.category) || /房租|水电|学费|看病|挂号|医疗/.test(t.note)
            ? 0.2
            : 1);
    const weekStart = addLocalDays(date, -7);
    const history = txs.filter((t) => t.dateStr >= weekStart && t.dateStr < date && isExpense(t));
    const mean = sumMoney(history.map(weighted)) / Math.max(1, new Set(history.map((t) => t.dateStr)).size);
    const base = budget > 0 ? budget : mean;
    const spent = sumMoney(today.filter(isExpense).map(weighted));
    const ratio = spent / Math.max(1, base);
    if (ratio < 0.35) return 'sunny_max';
    if (ratio < 0.75) return 'sunny';
    if (ratio <= 1) return mean > 0 && spent < mean * 0.8 ? 'sunny' : 'cloudy';
    return ratio < 1.35 ? 'drizzle' : 'storm_live';
}

export function depositGoal(
    state: BankFullState,
    id: string,
    amount: number,
    mode: 'manualSaved' | 'autoSaved',
    now: number,
): BankFullState {
    const goal = state.goals.find((g) => g.id === id);
    const studio = state.shop.patisserieStudio;
    if (!studio || !goal || goal.isCompleted || !Number.isFinite(amount) || amount <= 0) return state;
    const currentAmount = roundMoney(goal.currentAmount + amount);
    const updated = {
        ...goal,
        currentAmount,
        isCompleted: currentAmount >= goal.targetAmount,
        [mode]: roundMoney((goal[mode] || 0) + amount),
    };
    const badges = studio.completedGoalBadges || [];
    return {
        ...state,
        goals: state.goals.map((g) => (g.id === id ? updated : g)),
        shop: {
            ...state.shop,
            patisserieStudio: {
                ...studio,
                completedGoalBadges:
                    updated.isCompleted && !badges.some((b) => b.goalId === id)
                        ? [
                              ...badges,
                              {
                                  goalId: id,
                                  name: goal.name,
                                  targetAmount: goal.targetAmount,
                                  completedAt: now,
                              },
                          ]
                        : badges,
            },
        },
    };
}

export function buildReceiptReaction(tx: BankTransaction) {
    if (!isExpense(tx)) return '收到！团子把进账的小票仔细压平了。';
    const lines: [RegExp, string][] = [
        [/房租|水电|医疗|看病|药|学费|bills|health|education/, '照顾生活也是正经事，这张票我帮你收好。'],
        [/奶茶|咖啡|饮/, '杯底最后一颗珍珠，也在今天的小票上报到了。'],
        [/谷|周边|徽章/, '团子给新收藏让出了橱窗正中间。'],
        [/车|交通|transport/, '车票夹在围裙口袋里，下一站是小店。'],
        [/餐|饭|面|food/, '吃饱再开工，团子在餐叉旁盖了个章。'],
    ];
    return (
        lines.find(([pattern]) => pattern.test(tx.category + ' ' + tx.note))?.[1] ||
        '又记下生活的一小角，团子替你盖好了章。'
    );
}
export function retainZines(zines: CafeZine[]) {
    let regular = 0;
    let starred = 0;
    return zines.filter((z) => (z.starred ? ++starred <= 50 : ++regular <= 30));
}
export const relationKey = (a: string, b: string) => JSON.stringify([a, b].sort());
export function relationName(value: number) {
    return value < 12
        ? '互抢草莓'
        : value < 32
          ? '塑料同事'
          : value < 56
            ? '午睡搭子'
            : value < 80
              ? '默契拍档'
              : '形影不离';
}

export function openCafeDay(
    state: BankFullState,
    txs: BankTransaction[],
    chars: Pick<CharacterProfile, 'id' | 'name'>[],
    today: string,
    now: number,
): BankFullState {
    let next = state;
    const initial = state.shop.patisserieStudio!;
    if (initial.openingDate && initial.openingDate > today) return state;
    const first = initial.openingDate !== today;
    const rollover = state.lastLoginDate < today && first;
    const yesterday = addLocalDays(today, -1);
    const closingBudget = initial.openingDate === yesterday ? initial.openingBudget : undefined;
    const existingShift = initial.dailyZines?.find((z) => z.dateStr === today)?.shift;
    const closing = existingShift?.closing ?? closeCafeLedger(txs, closingBudget ?? state.config.dailyBudget, yesterday);
    const shift = existingShift ?? printShift(state, today, closing);
    const goal = state.goals.find((g) => !g.isCompleted);
    if (rollover && goal && closing.surplus)
        next = depositGoal(next, goal.id, closing.surplus, 'autoSaved', now);
    const studio = next.shop.patisserieStudio!;
    const weather = computeCafeWeather(txs, state.config.dailyBudget, today);
    const logged = txs.some((t) => t.dateStr === today);
    let rewardDate = studio.rewardDate || (studio.receiptCount ? studio.openingDate : undefined);
    let reward = 0;
    for (const [date, eligible] of [[yesterday, first && closing.recorded], [today, logged]] as const) {
        if (eligible && (!rewardDate || rewardDate < date)) {
            reward += dailyReceiptReward;
            rewardDate = date;
        }
    }
    const extra =
        logged || (studio.orderDate === today && !!studio.orders?.some((o) => o.id === today + '-4'));
    const generated = generateDailyOrders(today, weather, txs, chars, extra, shift.mood === 'festive');
    const previous = studio.orders || [];
    const orders =
        studio.orderDate === today
            ? generated.map((o) => {
                  const old = previous.find((p) => p.id === o.id);
                  return old?.fulfilled || old?.charId ? old : o;
              })
            : generated;
    const archive = studio.dailyZines || [];
    const old = archive.find((z) => z.dateStr === today);
    const relations = { ...studio.petRelations };
    const staff = next.shop.staff;
    if (first) {
        for (let a = 0; a < staff.length; a++) {
            for (let b = a + 1; b < staff.length; b++) {
                const key = relationKey(staff[a].id, staff[b].id);
                relations[key] = Math.min(100, (relations[key] || 0) + 8);
            }
        }
    }
    const headlines = {
        sunny_max: '晴光落在糖霜上',
        sunny: '窗边加开一席',
        cloudy: '云层下的试味会',
        drizzle: '雨滴替手冲计时',
        storm_live: '团子抢救蛋糕，贝斯手撑住了遮阳棚',
        fog_unlogged: '雾里亮起第一盏灯',
    };
    const note = txs
        .filter((t) => t.dateStr === today)
        .sort((a, b) => b.timestamp - a.timestamp)[0]
        ?.note.slice(0, 40);
    const pair =
        staff.length >= 2
            ? staff[0].name +
              '和' +
              staff[1].name +
              '今天是「' +
              relationName(relations[relationKey(staff[0].id, staff[1].id)] || 0) +
              '」，一起守着最后一颗草莓。'
            : '当班团子把围裙系好，在窗上写下今日招牌。';
    const weatherStory: Record<keyof typeof weatherNames, string> = {
        sunny_max: '窗框的影子刚好给餐盘画了一圈金边。',
        sunny: '第一炉刚出炉，门口的客人已经翻开了手账。',
        cloudy: '云把日头藏起来，橱窗里的草莓反倒更红了。',
        drizzle: '屋檐的雨滴打着拍子，吧台借它给手冲计时。',
        storm_live: '一阵风卷起遮阳棚，贝斯手举起琴包挡雨。团子抱着蛋糕跑回来，奶油尖还好端端的。',
        fog_unlogged: '玻璃窗外雾蒙蒙，收银夹还空着，第一张小票随时可以入场。',
    };
    const issue: CafeZine = {
        ...old,
        shift,
        id: today,
        dateStr: today,
        weather,
        headline: headlines[weather],
        body: weatherStory[weather] + pair + (note ? ' 收银夹里多了一张写着「' + note + '」的小票。' : ''),
    };
    return {
        ...next,
        lastLoginDate: today,
        shop: {
            ...next.shop,
            actionPoints: next.shop.actionPoints + (first ? 15 : 0) + reward,
            staff: rollover ? staff.map((s) => ({ ...s, fatigue: Math.max(0, s.fatigue - 30) })) : staff,
            patisserieStudio: {
                ...studio,
                orders,
                orderDate: today,
                openingDate: today,
                openingBudget: first ? state.config.dailyBudget : studio.openingBudget ?? state.config.dailyBudget,
                rewardDate,
                receiptCount: first ? 0 : studio.receiptCount || 0,
                petRelations: relations,
                dailyZines: retainZines([issue, ...archive.filter((z) => z.dateStr !== today)]),
            },
        },
    };
}
