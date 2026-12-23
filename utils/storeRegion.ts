import { getIosStoreRegion, getIosSystemRegion } from './iosAppIdentity';

/**
 * 这台设备在哪个地区：App Store 商店地区优先，读不到时看系统地区。只在 iOS 安装包里有意义。
 * 商店地区随时会变，苹果要求现用现读、不落盘、不和用户信息放在一起，也不用于画像和广告追踪。
 */
export interface StoreRegions {
    /** App Store 商店地区，alpha-3。这次没读到时是本次运行里上一次读到的，从没读到过是空串。 */
    store: string;
    /** store 是不是这一次真的读到的。 */
    storeFresh: boolean;
    /** 系统设置里的地区，alpha-2；读不到是空串。 */
    system: string;
}

const READ_TIMEOUT_MS = 1000;

async function read(what: string, source: () => Promise<string>): Promise<string> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            source(),
            new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('读取超时')), READ_TIMEOUT_MS); }),
        ]);
    } catch (error) {
        console.warn(`[store-region] 读取${what}失败`, error);
        return '';
    } finally {
        clearTimeout(timer);
    }
}

function browserRegion(): string {
    try {
        return new Intl.Locale(navigator.language).region ?? '';
    } catch (error) {
        console.warn('[store-region] 无法从系统语言得到地区', error);
        return '';
    }
}

// 本次运行里最近一次读到的商店地区，只放内存。偶尔一次没读到就改用系统地区的话，
// 商店和系统地区不同的人会突然换一套规则。
let lastStore = '';
let warnedEmptyStore = false;

/** 读一次商店地区，不限时，失败时抛出。 */
export async function readStoreRegion(): Promise<string> {
    const store = await getIosStoreRegion();
    if (store) lastStore = store;
    else if (!warnedEmptyStore) {
        warnedEmptyStore = true;
        console.warn('[store-region] 系统没有给出商店地区');
    }
    return store;
}

/** 读商店地区和系统地区，最多等 1 秒，不抛错。 */
export async function readStoreRegions(): Promise<StoreRegions> {
    const [store, system] = await Promise.all([read('商店地区', readStoreRegion), read('系统地区', getIosSystemRegion)]);
    return { store: store || lastStore, storeFresh: !!store, system: system || browserRegion() };
}

let startup: Promise<StoreRegions> | undefined;

/**
 * 启动时的那一次读取：入口模块一加载就发起，和打开数据库同时进行，年龄确认（utils/ageSignal.ts）等的是同一个结果。
 * 首次启动确认页还没通过时不发起，通过后才读。
 * 限时内没读到、取结果时已经读到的，用读到的值。
 */
export async function startupStoreRegions(): Promise<StoreRegions> {
    const regions = await (startup ??= readStoreRegions());
    return { ...regions, store: regions.store || lastStore };
}

/** 本次运行里读到过的商店地区，不发起读取；没有时是空串。 */
export const knownStoreRegion = (): string => lastStore;

export const effectiveRegion = ({ store, system }: Pick<StoreRegions, 'store' | 'system'>): string => store || system;
