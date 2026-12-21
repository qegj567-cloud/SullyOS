import { SAR_FACILITY_IDS, sarFacilityGuideKey } from './sarFacilityGuides';
import { SAR_CLUB_STORAGE_KEY, readSARClubState } from './sarClub';
import { SAR_GACHA_STORAGE_KEY, readSARGachaState } from './sarGacha';
import { SAR_MODULE_SHOP_STORAGE_KEY, readSARModuleShopState } from './sarModuleShop';
import { FISHING_MARKET_STORAGE_KEY, readFishingMarketState, type FishingMarketState } from './fishingMarket';
import { readMarketForBackup, updateMarketRaw } from './marketStore';
import { isChristmasPhotoRef } from './kanataChristmasMedia';
import { stripBackupImages } from '../backupExport';

// 与 sarSimulation.ts 的公开键保持一致。这里故意不反向 import 推演执行器，
// 避免 OSContext 的备份入口把整条聊天 Prompt / LLM 管线提前拉进启动包。
const SAR_SIMULATION_STORAGE_KEY = 'vr_sar_simulations_v1';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type SARLocalBackup = {
    version: 1;
    club?: unknown;
    gacha?: unknown;
    simulations?: unknown;
    moduleShop?: unknown;
    fishingMarket?: unknown;
    fishingMarketRaw?: string;
    preferences?: Record<string, string>;
};

/** Only keep the print's identity. Media restore fills this alias without rewriting the market. */
export function sarTextBackup(backup: SARLocalBackup): SARLocalBackup {
    const stripped = stripBackupImages(backup);
    const photo = (backup.fishingMarket as FishingMarketState | undefined)?.kanataChristmas?.photo;
    if (isChristmasPhotoRef(photo)) stripped.fishingMarket.kanataChristmas.photo = photo;
    return stripped;
}

// 仅允许 SAR 自己的偏好，不能让导入内容写入任意 localStorage 键。
const SAR_PREFERENCES: Record<string, readonly string[]> = {
    vr_fishing_simple_mode: ['true', 'false'],
    vr_sar_session_theme_v1: ['dark', 'light'],
    'sar-garden-guide-v1': ['done'],
    ...Object.fromEntries(SAR_FACILITY_IDS.map(id => [sarFacilityGuideKey(id), ['done']])),
};

const has = (storage: Pick<Storage, 'getItem'>, key: string) => storage.getItem(key) !== null;

// 整合和文字包仍使用旧版的 sarLocalState 结构。每次导出只读一次已提交的市场，
// 连同商店和抽卡都从这同一份快照读取，不把大存档暂存进 localStorage。
export async function collectSARBackup(): Promise<SARLocalBackup> {
    const raw = await readMarketForBackup();
    return collectSARLocalBackup({
        getItem: key => key === FISHING_MARKET_STORAGE_KEY ? raw : localStorage.getItem(key),
        setItem: () => { throw new Error('备份期间不能修改活动室存档'); },
        removeItem: () => { throw new Error('备份期间不能修改活动室存档'); },
    });
}

// 对刚读出的备份行操作，保留镜像里的其余设置。旧版整合包可能只剩这份抢救副本。
export function takeLegacyMarketMirror(row: any): string | undefined {
    if (row?.id !== 'ls_mirror_v1') return;
    const values = row.data?.data;
    const raw = values?.[FISHING_MARKET_STORAGE_KEY];
    if (typeof raw !== 'string') return;
    delete values[FISHING_MARKET_STORAGE_KEY];
    return raw;
}

export const collectSARLocalBackup = (storage: StorageLike = localStorage): SARLocalBackup => {
    const backup: SARLocalBackup = { version: 1 };
    let source = storage;
    if (has(storage, FISHING_MARKET_STORAGE_KEY)) {
        try { backup.fishingMarket = readFishingMarketState(storage); }
        catch {
            backup.fishingMarketRaw = storage.getItem(FISHING_MARKET_STORAGE_KEY)!;
            source = { getItem: key => key === FISHING_MARKET_STORAGE_KEY ? null : storage.getItem(key), setItem: (key, value) => storage.setItem(key, value), removeItem: key => storage.removeItem(key) };
        }
    }
    if (has(storage, SAR_CLUB_STORAGE_KEY)) backup.club = readSARClubState(storage);
    const commerce = (backup.fishingMarket as ReturnType<typeof readFishingMarketState> | undefined)?.sarCommerce;
    if (has(storage, SAR_GACHA_STORAGE_KEY) || commerce?.gacha) backup.gacha = readSARGachaState(source);
    // 商店的 UI 读取会按当天刷新货架。备份只复制已保存的货架，不能在导出时额外 roll。
    if (commerce?.moduleShop) backup.moduleShop = structuredClone(commerce.moduleShop);
    else if (has(storage, SAR_MODULE_SHOP_STORAGE_KEY)) {
        try { backup.moduleShop = JSON.parse(storage.getItem(SAR_MODULE_SHOP_STORAGE_KEY)!); }
        catch { backup.moduleShop = readSARModuleShopState(source); }
    }
    if (has(storage, SAR_SIMULATION_STORAGE_KEY)) {
        try { backup.simulations = JSON.parse(storage.getItem(SAR_SIMULATION_STORAGE_KEY) || 'null'); }
        catch { backup.simulations = { version: 1, records: [] }; }
    }
    backup.preferences = {};
    for (const [key, allowed] of Object.entries(SAR_PREFERENCES)) {
        const value = storage.getItem(key);
        if (value !== null && allowed.includes(value)) backup.preferences[key] = value;
    }
    return backup;
};

const restoreLocalFields = (
    backup: SARLocalBackup | undefined,
    options: { replaceMissing: boolean },
    storage: StorageLike,
    embedded?: FishingMarketState['sarCommerce'],
) => {
    const restoreOne = (key: string, value: unknown) => {
        if (value !== undefined) storage.setItem(key, JSON.stringify(value));
        else if (options.replaceMissing) storage.removeItem(key);
    };
    for (const [key, allowed] of Object.entries(SAR_PREFERENCES)) {
        const value = backup?.preferences?.[key];
        if (typeof value === 'string' && allowed.includes(value)) storage.setItem(key, value);
        else if (options.replaceMissing) storage.removeItem(key);
    }
    restoreOne(SAR_CLUB_STORAGE_KEY, backup?.club);
    // 已随钱包原子恢复的库存不再复制回小容量存储。独立旧存档仍走原来的迁入路径。
    restoreOne(SAR_GACHA_STORAGE_KEY, embedded?.gacha ? undefined : backup?.gacha);
    restoreOne(SAR_SIMULATION_STORAGE_KEY, backup?.simulations);
    restoreOne(SAR_MODULE_SHOP_STORAGE_KEY, embedded?.moduleShop ? undefined : backup?.moduleShop);
};

function marketForRestore(backup: SARLocalBackup | undefined, current: string | null, replaceMissing: boolean) {
    if (typeof backup?.fishingMarketRaw === 'string') return { raw: backup.fishingMarketRaw };
    if (backup?.fishingMarket !== undefined) {
        const market = backup.fishingMarket as FishingMarketState;
        return { raw: JSON.stringify(market), embedded: market?.sarCommerce };
    }
    if (replaceMissing) return { raw: null };
    // A partial legacy import must also reach the authoritative migrated inventory.
    if (current !== null && (backup?.gacha !== undefined || backup?.moduleShop !== undefined)) {
        const market = readFishingMarketState({ getItem: () => current });
        if (market.sarCommerce) {
            return { raw: JSON.stringify({ ...market, sarCommerce: {
                gacha: backup.gacha !== undefined ? backup.gacha : market.sarCommerce.gacha,
                moduleShop: backup.moduleShop !== undefined ? backup.moduleShop : market.sarCommerce.moduleShop,
            } }), embedded: market.sarCommerce };
        }
    }
    return { raw: current };
}

// 旧包转独立用户等路径使用传入的内存键值表，不碰当前会话的数据库。
export const restoreSARLocalBackup = (
    backup: SARLocalBackup | undefined,
    options: { replaceMissing: boolean; skipEmbeddedCommerce?: boolean },
    storage: StorageLike = localStorage,
) => {
    const current = storage.getItem(FISHING_MARKET_STORAGE_KEY);
    const { raw, embedded } = marketForRestore(backup, current, options.replaceMissing);
    if (raw === null && options.replaceMissing) storage.removeItem(FISHING_MARKET_STORAGE_KEY);
    else if (raw !== null && raw !== current) storage.setItem(FISHING_MARKET_STORAGE_KEY, raw);
    restoreLocalFields(backup, options, storage, options.skipEmbeddedCommerce ? embedded : undefined);
};

export async function restoreSARBackup(
    backup: SARLocalBackup | undefined,
    options: { replaceMissing: boolean; keepImportedMarket?: boolean },
) {
    const replace = options.replaceMissing && !options.keepImportedMarket;
    let embedded: FishingMarketState['sarCommerce'];
    if (replace || backup?.fishingMarket !== undefined || backup?.fishingMarketRaw !== undefined
        || backup?.gacha !== undefined || backup?.moduleShop !== undefined) {
        await updateMarketRaw(current => {
            const restored = marketForRestore(backup, current, replace);
            embedded = restored.embedded;
            return restored.raw;
        });
    }
    restoreLocalFields(backup, options, localStorage, embedded);
}
