import type { BankFullState, BankTransaction, CafeShiftStory } from '../../types';
import { isExpense, ledgerTotals } from '../bankLedger';
import { roundMoney } from '../format';
import { addLocalDays, getCalendarDayDifference } from '../localDate';
import { composeShift } from './cafeShiftScenes';

export const dailyReceiptReward = 24;
export const shiftDecisionReward = 12;

const staffPairKey = (a: string, b: string) => JSON.stringify([a, b].sort());

export function closeCafeLedger(txs: BankTransaction[], budget: number, date: string): CafeShiftStory['closing'] {
    const from = addLocalDays(date, -14);
    const days = new Map<string, number>();
    for (const tx of txs) {
        if (tx.dateStr >= from && tx.dateStr < date && isExpense(tx))
            days.set(tx.dateStr, roundMoney((days.get(tx.dateStr) || 0) + tx.amount));
    }
    const amounts = [...days.values()].sort((a, b) => a - b);
    const middle = Math.floor(amounts.length / 2);
    const median = amounts.length % 2 ? amounts[middle] : (amounts[middle - 1] + amounts[middle]) / 2;
    const ceiling = amounts.length >= 3 ? roundMoney(median * 1.25) : 100;
    const reference = Math.min(Math.max(0, budget), ceiling);
    const records = txs.filter((tx) => tx.dateStr === date);
    const totals = ledgerTotals(records);
    const surplus = totals.expense > 0 ? Math.max(0, roundMoney(reference - totals.expense)) : 0;
    return { ...totals, recorded: records.length > 0, reference, surplus };
}

export function printShift(state: BankFullState, date: string, closing: CafeShiftStory['closing']): CafeShiftStory {
    const studio = state.shop.patisserieStudio!;
    const staffIds = new Set(state.shop.staff.map((s) => s.id));
    const roster = state.shop.staff;
    const day = Math.abs(getCalendarDayDifference('2000-01-01', date) || 0);
    const lead = roster.find((s) => s.id === studio.dutyStaffId) || roster[0] || { id: 'paper-bag-lead', name: '代班纸袋团子', ownerCharId: undefined };
    const partners = roster.filter((s) => s.id !== lead.id);
    const partner = partners[day % Math.max(1, partners.length)];
    const actors = partner ? [lead, partner] : [lead];
    const cast = actors.map(({ name, ownerCharId }) => ({ name, ownerCharId }));
    const realStaffIds = actors.map((a) => a.id).filter((id) => staffIds.has(id));
    const share = closing.reference > 0 ? closing.surplus / closing.reference : 0;
    const mood = !closing.expense || !closing.reference ? 'quiet' : share < 0.15 ? 'scrappy' : share < 0.4 ? 'steady' : 'festive';
    const past = (studio.dailyZines || []).flatMap((z) => (z.shift && z.dateStr < date ? [z.shift] : []));
    const lines = composeShift(date, mood, lead, partner || { id: 'paper-bag', name: '隔壁来帮忙的纸袋团子' }, past);
    return {
        mood,
        ...lines,
        ...(realStaffIds.length === 2 ? { actorIds: realStaffIds } : {}),
        cast,
        closing,
    };
}

export function resolveShiftChoice(state: BankFullState, date: string, choiceIndex: number): BankFullState {
    const studio = state.shop.patisserieStudio;
    const issue = studio?.dailyZines?.find((z) => z.dateStr === date);
    const shift = issue?.shift;
    const choice = shift?.choices?.[choiceIndex];
    if (!studio || !issue || !shift || !choice || shift.chosenIndex !== undefined) return state;

    const claimBonus = !shift.bonusClaimed;
    const nextRelations = { ...studio.petRelations };
    if (choice.relationDelta && shift.actorIds?.length === 2) {
        const [a, b] = shift.actorIds;
        if (state.shop.staff.some((s) => s.id === a) && state.shop.staff.some((s) => s.id === b)) {
            const key = staffPairKey(a, b);
            nextRelations[key] = Math.max(0, Math.min(100, (nextRelations[key] || 0) + choice.relationDelta));
        }
    }

    const updatedShift: CafeShiftStory = {
        ...shift,
        chosenIndex: choiceIndex,
        bonusClaimed: true,
        body: choice.body,
    };

    return {
        ...state,
        shop: {
            ...state.shop,
            actionPoints: state.shop.actionPoints + (claimBonus ? shiftDecisionReward : 0),
            patisserieStudio: {
                ...studio,
                petRelations: nextRelations,
                dailyZines: studio.dailyZines!.map((z) => (z.dateStr === date ? { ...z, shift: updatedShift } : z)),
            },
        },
    };
}
