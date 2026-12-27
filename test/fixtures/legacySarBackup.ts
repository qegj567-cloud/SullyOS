/** 旧单用户备份里的活动室一节：从一份本机设置收集出来，供恢复测试造旧包。 */
import { SAR_CLUB_STORAGE_KEY, readSARClubState } from '../../utils/vrWorld/sarClub';
import { SAR_GACHA_STORAGE_KEY, readSARGachaState } from '../../utils/vrWorld/sarGacha';
import { SAR_MODULE_SHOP_STORAGE_KEY, readSARModuleShopState } from '../../utils/vrWorld/sarModuleShop';
import { FISHING_MARKET_STORAGE_KEY, readFishingMarketState } from '../../utils/vrWorld/fishingMarket';
import { SAR_PREFERENCES, type SARLocalBackup } from '../../utils/vrWorld/sarBackup';

const SAR_SIMULATION_STORAGE_KEY = 'vr_sar_simulations_v1';
type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const has = (storage: StorageLike, key: string) => storage.getItem(key) !== null;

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
