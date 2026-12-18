import type { BankFullState, CharacterProfile, ShopStaff } from '../../types';
import { BUILTIN_SULLY_ID } from '../sullyIdentity';

export const pixelCat = {
    bodyColor: 'sesame', pattern: 'solid', ears: 'cat', face: 'violet_cat', fantasyBack: 'none', staffProp: 'bowtie',
} as const;

export function initialBankState(today: string): BankFullState {
    return {
        config: {
            dailyBudget: 100,
            currencySymbol: '¥',
        },
        shop: {
            actionPoints: 100,
            shopName: '咖啡馆',
            shopLevel: 1,
            appeal: 100,
            background: '',
            staff: [
                {
                    id: 'staff-001',
                    name: '橡素',
                    inHouseCat: true,
                    mochiConfig: pixelCat,
                    showMochi: true,
                    avatar: '',
                    role: 'manager',
                    fatigue: 0,
                    maxFatigue: 100,
                    hireDate: Date.now(),
                    x: 50,
                    y: 50,
                    personality: 'Sully的专属宠物，负责看店',
                    isPet: true,
                },
            ],
            unlockedRecipes: ['recipe-coffee-001'],
            activeVisitor: undefined,
            guestbook: [], // New
        },
        goals: [],
        todaySpent: 0,
        lastLoginDate: today,
    };
}

const oldStamps: Record<string, string> = {
    'recipe-coffee-001': 'brew',
    'recipe-cake-001': 'strawberry',
    'recipe-tea-001': 'jasmine',
    'recipe-donut-001': 'cocoa',
    'recipe-icecream-001': 'matcha',
    'recipe-pudding-001': 'caramel',
    'recipe-cocktail-001': 'soda',
};
export const defaultMochi = {
    bodyColor: 'cream',
    pattern: 'calico',
    ears: 'cat',
    face: 'whiskers',
    fantasyBack: 'none',
    staffProp: 'bowtie',
} as const;

export function migrateBankStateToV3(
    saved: BankFullState | null,
    chars: Pick<CharacterProfile, 'id' | 'name'>[],
    today: string,
) {
    const namedSully = chars.filter((c) => /^(?:sully|莎莉)$/i.test(c.name.trim()));
    const sully = chars.find((c) => c.id === BUILTIN_SULLY_ID) || (namedSully.length === 1 ? namedSully[0] : undefined);
    function restoreCat(s: ShopStaff): ShopStaff {
        if (s.id !== 'staff-001' || !s.isPet) return s;
        if (s.inHouseCat) {
            const ownerCharId = sully?.id || s.ownerCharId;
            return ownerCharId === s.ownerCharId ? s : { ...s, ownerCharId };
        }
        if (s.name !== '系统' || (s.avatar && ![
            'https://sharkpan.xyz/f/gXayCw/XT.png',
            'https://cdn.jsdelivr.net/gh/qegj567-cloud/SullyOS-assets@main/bgm/SULLY/XT.png',
        ].includes(s.avatar))) return s;
        if (s.mochiConfig && Object.entries(defaultMochi).some(([key, v]) => s.mochiConfig![key as keyof typeof defaultMochi] !== v)) return s;
        return { ...s, name: '橡素', inHouseCat: true, ownerCharId: sully?.id, mochiConfig: pixelCat, showMochi: true };
    }
    if (saved && (saved.dataVersion || 0) >= 3 && saved.shop?.patisserieStudio) {
        const staff = saved.shop.staff.map(restoreCat);
        const firedStaff = saved.firedStaff?.map(restoreCat);
        return { ...saved, shop: { ...saved.shop, staff }, ...(firedStaff ? { firedStaff } : {}) };
    }
    const defaults = initialBankState(today);
    const state = saved || defaults;
    const legacy = state as BankFullState & { pet?: { actionPoints?: number } };
    const shop = { ...defaults.shop, ...state.shop };
    const studio = shop.patisserieStudio;
    const upgrade = !!saved && (state.dataVersion || 0) < 3;
    function staffAppearance(member: ShopStaff) {
        const resident = restoreCat(member);
        if (resident !== member || member.inHouseCat) return resident;
        const stock =
            /^(?:https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/twemoji\/14\.0\.2\/72x72\/(?:1f43e|1f436|1f43b|1f430|1f427)\.png)$/.test(
                member.avatar,
            ) || !/^(https?:|data:|blob)/i.test(member.avatar);
        return {
            ...member,
            ...(stock && !member.mochiConfig ? { mochiConfig: defaultMochi, showMochi: true } : {}),
        };
    }
    const stamps = upgrade ? shop.unlockedRecipes.map((id) => oldStamps[id]).filter(Boolean) : [];
    return {
        ...defaults,
        ...state,
        dataVersion: Math.max(3, state.dataVersion || 0),
        ...(state.firedStaff ? { firedStaff: state.firedStaff.map(staffAppearance) } : {}),
        shop: {
            ...shop,
            staff: shop.staff.map(staffAppearance),
            actionPoints:
                (state.shop?.actionPoints ?? legacy.pet?.actionPoints ?? defaults.shop.actionPoints) +
                (upgrade ? 120 : 0),
            patisserieStudio: {
                savedCreations: [],
                ...(!saved ? { dutyStaffId: 'staff-001' } : {}),
                ...studio,
                staffSlots: studio?.staffSlots ?? Math.max(1, shop.staff.length),
                menuCount: studio?.menuCount ?? studio?.savedCreations?.length ?? 0,
                ...(studio?.orders?.length && !studio.orderDate ? { legacyOrders: studio.orders } : {}),
                discoveredStamps: [...new Set([...(studio?.discoveredStamps || []), ...stamps])],
            },
        },
    } satisfies BankFullState;
}
