// 仅登记视图，不触发用户目录或数据库读取。故障诊断必须能在存储不可访问时加载。
const views = new WeakMap<Storage, () => string[]>();

export function registerStorageKeys(storage: Storage, keys: () => string[]) {
    views.set(storage, keys);
}

/** 视图的 length 和 key(i) 都需要合并多处存储。枚举时只合并一次。 */
export function storageKeys(storage: Storage): string[] {
    return views.get(storage)?.() ?? Array.from({ length: storage.length }, (_, i) => storage.key(i)!);
}
