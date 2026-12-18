import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { BankFullState, BankPatisserieCreation, BankTransaction } from '../../types';
import { initialBankState, migrateBankStateToV3 } from './bankMigration';
import {
    stamps,
    evaluateCreationStats,
    generateDailyOrders,
    scoreServedCreation,
    serveCreation,
} from './cafeRecipeEngine';
import { computeCafeWeather, depositGoal, openCafeDay } from './cafeWeatherAndZine';
import { closeCafeLedger, printShift } from './cafeShift';
import { candidates, drawCandidate } from './cafeRecruitment';
import { pendingShiftOwners, deliverShiftCard } from './cafeShiftCards';
import { ChatPrompts } from '../chatPrompts';
import type { CharacterProfile, UserProfile } from '../../types';
import type { PatisserieManifest } from '../bankPatisseriePsd';
import { DB } from '../db';
import { exportUserSpaces, importUserSpaces } from '../userSpaceBackup';
import { openBackupZip } from '../backupZipReader';
import { saveUserSpaces } from '../userSpaces';

const today = '2026-12-04',
    yesterday = '2026-12-03';
const manifest: PatisserieManifest = JSON.parse(readFileSync('public/bank/patisserie/manifest.json', 'utf8'));
const tx: BankTransaction = {
    id: 'rent',
    category: 'bills',
    dateStr: today,
    amount: 150,
    note: '房租',
    timestamp: 1,
};
const chars = [{ id: 'char-1', name: '小禾' }];
function oldState(version?: number): BankFullState {
    const old = initialBankState(yesterday);
    old.dataVersion = version;
    old.shop.actionPoints = 178;
    old.shop.staff[0] = {
        ...old.shop.staff[0],
        avatar: 'data:image/png;base64,YQ==',
        name: '点点',
        ownerCharId: 'char-1',
    };
    old.firedStaff = [{ ...old.shop.staff[0], id: 'ex', avatar: 'blobref:custom' }];
    old.goals = [
        { id: 'jar', name: '耳机', currentAmount: 10, targetAmount: 500, isCompleted: false, icon: 'gift' },
    ];
    old.shop.guestbook = [{ id: 'g', authorName: '小禾', content: '保留旧留言', isChar: true, timestamp: 0 }];
    return old;
}
describe('咖啡馆旧档与每日结算', () => {
    it.each([undefined, 1, 2])('保留版本 %s 的存量并只发一次开业礼', (version) => {
        const old = oldState(version);
        const migrated = migrateBankStateToV3(old, chars, today);
        expect(migrated.shop.actionPoints).toBe(178 + 120);
        expect(migrated.shop.staff).toEqual(old.shop.staff);
        expect(migrated.firedStaff).toEqual(old.firedStaff);
        expect(migrated.goals).toEqual(old.goals);
        expect(migrated.shop.guestbook).toEqual(old.shop.guestbook);
        expect(migrateBankStateToV3(migrated, chars, today)).toEqual(migrated);
    });
    it('无账起雾，刚性支出降权而收入不冲抵支出', () => {
        expect(computeCafeWeather([], 100, today)).toBe('fog_unlogged');
        expect(computeCafeWeather([tx], 100, today)).toBe('sunny_max');
        const regular = { ...tx, category: 'food', note: '晚餐' };
        expect(computeCafeWeather([regular, { ...tx, type: 'income', amount: 9999 }], 100, today)).toBe(
            'storm_live',
        );
        expect(computeCafeWeather([{ ...tx, type: 'income' }], 100, today)).toBe('sunny_max');
    });
    it('虚高预算与收入不抬高结余，同日重复开店只发一次记账奖励', () => {
        const records = [
            { ...tx, amount: 50, dateStr: yesterday },
            { ...tx, id: 'salary', dateStr: yesterday, type: 'income' as const, amount: 999 },
        ];
        const base = migrateBankStateToV3(oldState(), chars, today);
        base.config.dailyBudget = 1000;
        expect(closeCafeLedger(records, 1000, yesterday)).toEqual(closeCafeLedger(records, 100, yesterday));
        expect(closeCafeLedger(records, 1000, yesterday)).toMatchObject({ income: 999, expense: 50, balance: 949, reference: 100, surplus: 50 });
        const opened = openCafeDay(base, records, chars, today, 1);
        expect(opened.shop.actionPoints - base.shop.actionPoints).toBe(39);
        expect(opened.goals[0]).toMatchObject({ currentAmount: 60, autoSaved: 50, isCompleted: false });
        expect(opened.shop.patisserieStudio?.orders?.[1].critic).toBe(true);
        expect(openCafeDay(opened, records, chars, today, 2)).toEqual(opened);
        expect(depositGoal(opened, 'jar', 440, 'manualSaved', 2).shop.patisserieStudio?.completedGoalBadges).toHaveLength(1);
        expect(
            openCafeDay(opened, [...records, tx], chars, today, 2).shop.patisserieStudio?.orders,
        ).toHaveLength(5);
    });
});

it('一笔大额开销不扭曲历史中位数，预算以开门日为准', () => {
    const records = [40, 40, 9000].map((amount, i) => ({ ...tx, amount, dateStr: '2026-11-' + (20 + i) }));
    records.push({ ...tx, amount: 45, dateStr: yesterday });
    expect(closeCafeLedger(records, 1000, yesterday)).toMatchObject({ reference: 50, surplus: 5 });
    const base = migrateBankStateToV3(null, chars, yesterday);
    base.config.dailyBudget = 46;
    const open = openCafeDay(base, records, chars, yesterday, 1);
    open.config.dailyBudget = 1000;
    const next = openCafeDay(open, records, chars, today, 2);
    expect(next.shop.patisserieStudio!.dailyZines![0].shift).toMatchObject({ mood: 'scrappy', closing: { reference: 46, surplus: 1 } });
    expect(next.shop.actionPoints - open.shop.actionPoints).toBe(15);
});

it('仅收入也领奖，无账和纯收入都演日常；删单再记不能重复领', () => {
    const fresh = migrateBankStateToV3(null, [], yesterday);
    const income = { ...tx, type: 'income' as const, dateStr: yesterday };
    const open = openCafeDay(fresh, [income], [], yesterday, 1);
    const empty = openCafeDay(open, [], [], yesterday, 2);
    expect(openCafeDay(empty, [income, income], [], yesterday, 3).shop.actionPoints).toBe(139);
    const next = openCafeDay(open, [income], [], today, 4);
    expect(next.shop.patisserieStudio!.dailyZines![0].shift).toMatchObject({ mood: 'quiet', closing: { surplus: 0 } });
    expect(openCafeDay(next, [], [], yesterday, 5)).toBe(next);
});

it('12只限定应聘池涵盖三种稀有度并保留旧存档ID，原装经理迁成橡素，自定义档案保留', () => {
    expect(candidates).toHaveLength(12);
    expect(new Set(candidates.map((c) => c.id)).size).toBe(12);
    for (const legacyId of ['toast', 'plum', 'snow', 'ink', 'star']) {
        expect(candidates.some((c) => c.id === legacyId)).toBe(true);
    }
    expect([0, .69, .7, .94, .95].map(n => drawCandidate(n).rarity)).toEqual(['SR', 'SR', 'SSR', 'SSR', 'UR']);
    const legacy = migrateBankStateToV3(null, [], today);
    legacy.shop.staff[0] = { ...legacy.shop.staff[0], name: '系统', inHouseCat: undefined, mochiConfig: undefined, ownerCharId: 'unrelated' };
    legacy.shop.staff[0].avatar = 'https://sharkpan.xyz/f/gXayCw/XT.png';
    legacy.firedStaff = [{ ...legacy.shop.staff[0] }];
    const custom = { ...legacy.shop.staff[0], avatar: 'https://example.com/bgm/SULLY/XT.png' };
    expect(migrateBankStateToV3({ ...legacy, shop: { ...legacy.shop, staff: [custom] } }, chars, today).shop.staff[0]).toEqual(custom);
    const migrated = migrateBankStateToV3(legacy, [...chars, { name: '莎莉', id: 'sully' }], today);
    expect(migrated.firedStaff?.[0].inHouseCat).toBe(true);
    expect(migrated.shop.staff[0]).toMatchObject({ name: '橡素', ownerCharId: 'sully', mochiConfig: { face: 'violet_cat' } });
});

it.each([[0, 'quiet'], [101, 'scrappy'], [86, 'scrappy'], [85, 'steady'], [61, 'steady'], [60, 'festive']] as const)(
    '参考额度 100、支出 %s 时排演 %s，同日调整排班保留原班底', (amount, mood) => {
        const base = migrateBankStateToV3(null, chars, yesterday);
        const records = amount ? [{ ...tx, dateStr: yesterday, amount }] : [];
        const open = openCafeDay(base, records, chars, today, 1);
        const issue = open.shop.patisserieStudio!.dailyZines![0];
        expect(issue.shift?.mood).toBe(mood);
        open.shop.staff[0].name = '换班的团子';
        expect(openCafeDay(open, records, chars, today, 2).shop.patisserieStudio!.dailyZines![0].shift).toEqual(issue.shift);
    },
);

it('游戏手记只给参演角色；重复投递复用消息，并隔离流水、转义名字', async () => {
    const base = migrateBankStateToV3(null, [], today);
    base.shop.staff[0] = { ...base.shop.staff[0], name: '<猫>', ownerCharId: 'owner-a' };
    const closing = closeCafeLedger([{ ...tx, note: '我的私密备注', amount: 617.36 }], 100, today);
    const shift = printShift(base, today, closing);
    const issue = { id: today, dateStr: today, weather: 'sunny', headline: '', body: '', shift };
    expect(pendingShiftOwners(issue, new Set(['owner-a', 'owner-b']))).toEqual(['owner-a']);
    const first = await deliverShiftCard(issue, 'owner-a');
    expect(await deliverShiftCard(issue, 'owner-a')).toBe(first);
    const message = await DB.getMessageById(first);
    expect(message).toMatchObject({ charId: 'owner-a', type: 'html_card' });
    expect(message?.metadata.htmlTextPreview).toContain('游戏里');
    expect(message?.metadata.htmlSource).toContain('&lt;猫&gt;');
    const history = ChatPrompts.buildMessageHistory([message!], 10, { id: 'owner-a', name: '小禾' } as CharacterProfile, { name: '店长' } as UserProfile, []);
    const context = JSON.stringify(history.apiMessages);
    expect(context).toContain(shift.body);
    expect(context).toContain('虚拟店员');
    expect(context).not.toMatch(/617\.36|我的私密备注|<article/);
    expect(JSON.stringify(message)).not.toMatch(/617\.36|我的私密备注/);
    shift.deliveredCharIds = ['owner-a'];
    expect(pendingShiftOwners(issue, new Set(['owner-a']))).toEqual([]);
});
describe('真实部件与茶席', () => {
    it('24 枚邮票都有实际可选的素材', () => {
        expect(stamps).toHaveLength(24);
        for (const stamp of stamps) {
            const spec = manifest.categories[stamp.category];
            const layers = Object.fromEntries(stamp.parts.map((id) => [id.split('_p')[0], id]));
            for (const id of stamp.parts)
                expect(spec.slots.some((s) => s.items.some((p) => p.id === id))).toBe(true);
            const stats = evaluateCreationStats({ category: stamp.category, layers }, spec);
            expect(stats.stamps).toContain(stamp.id);
            for (const n of [stats.sweet, stats.rich, stats.fresh, stats.photogenic])
                expect(n).toBeGreaterThanOrEqual(0);
        }
    });
    it('三档奖励和重复上餐保护，角色手账只记实际服务', () => {
        const base = openCafeDay(migrateBankStateToV3(null, chars, today), [], chars, today, 1);
        const order = {
            ...generateDailyOrders(today, 'sunny', [], chars)[0],
            category: 'cake' as const,
            preference: '草莓',
        };
        base.shop.patisserieStudio!.orders = [order];
        const dish: BankPatisserieCreation = {
            id: 'cake',
            category: 'cake',
            name: '红丝带',
            layers: { cake_s04: 'cake_s04_p00' },
            price: 48,
            createdAt: 1,
        };
        expect(scoreServedCreation(order, dish, manifest.categories.cake).reward).toBe(42);
        expect(scoreServedCreation({ ...order, critic: true }, dish, manifest.categories.cake).reward).toBe(50);
        expect(scoreServedCreation(order, { ...dish, layers: {} }, manifest.categories.cake).reward).toBe(32);
        expect(
            scoreServedCreation(order, { ...dish, category: 'coffee' }, manifest.categories.coffee).reward,
        ).toBe(24);
        const served = serveCreation(base.shop, order.id, dish, manifest.categories.cake, 2);
        expect(served.patisserieStudio?.charFavorites?.['char-1']).toMatchObject({
            count: 1,
            chefSpecial: '红丝带',
        });
        expect(serveCreation(served, order.id, dish, manifest.categories.cake, 3)).toBe(served);
    });
});
it.each(['current', 'all'] as const)(
    '实际导出 %s 整合 ZIP 再恢复咖啡馆与流水',
    async (scope) => {
        saveUserSpaces([{ id: 'default', name: '店长' }]);
        const base = migrateBankStateToV3(oldState(2), chars, today);
        const state = depositGoal(openCafeDay(base, [tx], chars, today, 1), 'jar', 29, 'manualSaved', 2);
        Object.assign(state.shop.patisserieStudio!, {
            posterTheme: 'band',
            discoveredStamps: ['forest'],
            savedCreations: [
                {
                    id: 'c',
                    category: 'cake',
                    name: '手作',
                    layers: { cake_s08: 'cake_s08_p01' },
                    createdAt: 0,
                    price: 28,
                },
                {
                    id: 'swirl',
                    category: 'drink',
                    name: '云纹试饮',
                    layers: { drink_s01: 'drink_s01_p00', drink_s02: 'drink_s02_p01' },
                    stirred: true,
                    stirAmount: 46,
                    createdAt: 0,
                    price: 28,
                },
            ],
        });
        await DB.saveBankState(state);
        await DB.saveTransaction(tx);
        const archive = await exportUserSpaces('full', scope);
        await DB.saveBankState(initialBankState(today));
        await DB.deleteTransaction(tx.id);
        const zip = await openBackupZip(archive);
        try {
            await importUserSpaces(zip);
        } finally {
            await zip.close();
        }
        expect(await DB.getBankState()).toMatchObject(JSON.parse(JSON.stringify(state)));
        expect(await DB.getAllTransactions()).toContainEqual(tx);
    },
    60000,
);
