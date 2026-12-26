/**
 * 瑞幸点单用到的设备坐标（docs/user-location.md「瑞幸点单」）。
 *
 * 坐标只留在这个模块的内存里：发给瑞幸的请求由 callLuckinTool 在发出前填上，返回的结果先去掉
 * 请求回显和精确距离再交出去。提示词、给模型的工具结果、聊天记录和备份因此都拿不到它。
 * 门店自己的坐标是公开信息，照样保留，刷新后结账用的就是它。
 */

export interface LuckinCoordinates { longitude: number; latitude: number }

let sessionLocation: LuckinCoordinates | null = null;
/** 用户为这次点单选的位置；结束点单时传 null。刷新后自然丢掉。 */
export const setLuckinSessionLocation = (location: LuckinCoordinates | null): void => { sessionLocation = location; };
export const hasLuckinSessionLocation = (): boolean => sessionLocation !== null;

export const coordinatesOf = (value: any): LuckinCoordinates | undefined => {
    const longitude = Number(value?.longitude ?? NaN), latitude = Number(value?.latitude ?? NaN);
    return Number.isFinite(longitude) && Number.isFinite(latitude) ? { longitude, latitude } : undefined;
};

/** 去掉参数或工具定义里的经纬度：它们只由宿主填，模型给的不作数。 */
export const omitCoordinates = (value: any): any => {
    if (!value || typeof value !== 'object') return value;
    const { longitude: _longitude, latitude: _latitude, ...rest } = value;
    return rest;
};

/** 查门店和下单要带位置。本次点单的定位优先；没有时用调用方给的门店坐标，两样都没有返回 null。 */
export const fillLuckinLocation = (toolName: string, args: Record<string, any>): Record<string, any> | null => {
    if (!/queryShopList|createOrder/i.test(toolName)) return args;
    const location = sessionLocation ?? coordinatesOf(args);
    return location ? { ...args, ...location } : null;
};

const COORDINATE_KEY = /^(?:longitude|latitude|lng|lon|lat)$/i;
const near = (a: LuckinCoordinates, b: LuckinCoordinates) => Math.abs(a.longitude - b.longitude) < 1e-4 && Math.abs(a.latitude - b.latitude) < 1e-4;
/** 几家门店的精确距离加上门店坐标，能算回用户的位置；只留整公里。 */
const wholeKilometres = (distance: number) => Math.max(1, Math.round(distance));

function scrubText(text: string, known: LuckinCoordinates[]): string {
    let out = text.replace(/(distance["']?\s*[:=]\s*["']?)(\d+(?:\.\d+)?)/gi, (_, label: string, distance: string) => label + wholeKilometres(Number(distance)));
    for (const value of known.flatMap(({ longitude, latitude }) => [longitude, latitude])) {
        // 小数点后两位约一公里，更细的才算精确位置；按前缀匹配，四舍五入和截断过的回显也认得出。
        const prefix = /^-?(\d+)\.(\d\d)/.exec(String(value));
        if (prefix) out = out.replace(new RegExp(`(^|[^\\d.])${prefix[1]}\\.${prefix[2]}\\d+`, 'g'), '$1***');
    }
    return out;
}

/** 去掉工具结果里的用户位置。只有门店记录留得住坐标，与已知设备坐标重合的不算门店。 */
export function withoutDeviceLocation(value: any, known: LuckinCoordinates[]): any {
    if (typeof value === 'string') return scrubText(value, known);
    if (Array.isArray(value)) return value.map(item => withoutDeviceLocation(item, known));
    if (!value || typeof value !== 'object') return value;
    const own = coordinatesOf(value);
    const isStore = typeof value.deptName === 'string' && value.orderId === undefined && value.orderIdStr === undefined
        && !!own && !known.some(location => near(location, own));
    const out: any = {};
    for (const [key, item] of Object.entries(value)) {
        if (COORDINATE_KEY.test(key)) { if (isStore) out[key] = item; continue; }
        if (/^distance/i.test(key)) {
            // 瑞幸的 distance 单位是千米；别的写法认不准单位，不留
            const distance = key === 'distance' ? Number(item ?? NaN) : NaN;
            if (Number.isFinite(distance)) out.distance = wholeKilometres(distance);
            continue;
        }
        out[key] = withoutDeviceLocation(item, known);
    }
    return out;
}

/** 工具结果交给调用方之前过这里：调用方只会拿到不带用户位置的那份。 */
export const redactLuckinResult = (value: any, args: Record<string, any>): any =>
    withoutDeviceLocation(value, [sessionLocation, coordinatesOf(args)].filter((item): item is LuckinCoordinates => !!item));

/** 早先的聊天记录里存过设备坐标。升级数据库、恢复备份和写备份包都经过这一条规则。 */
export function withoutLuckinLocation<T>(message: T): T {
    const source: any = message;
    if (source?.type !== 'luckin_card' || !source.metadata) return message;
    const { luckinLoc, luckinToolRawText: _raw, ...metadata } = source.metadata;
    const known = [luckinLoc, metadata.luckinToolArgs, metadata.luckinOrderContext].map(coordinatesOf)
        .filter((item): item is LuckinCoordinates => !!item);
    for (const key of ['luckinToolArgs', 'luckinOrderContext']) if (metadata[key]) metadata[key] = omitCoordinates(metadata[key]);
    for (const key of ['luckinToolResult', 'luckinToolError']) if (metadata[key]) metadata[key] = withoutDeviceLocation(metadata[key], known);
    return { ...source, metadata };
}

/**
 * 清掉库里已存的坐标。在升级事务里跑：只此一次，早于任何读取，每个用户的库第一次打开时各清各的。
 * 只走 [charId, type] 索引的键，每个角色跳两步，别的消息一条都不读；读写出错的那条跳过并记日志，不让升级中止、库打不开。
 */
export function clearLuckinLocations(store: IDBObjectStore): void {
    const failed = (id: IDBValidKey, error: unknown) => console.error('[DB] 清除点单记录里的坐标失败', id, error);
    const guard = (id: IDBValidKey, request: IDBRequest) => {
        request.onerror = event => { event.preventDefault(); event.stopPropagation(); failed(id, request.error); };
        return request;
    };
    if (!store.indexNames.contains('charId_type')) { failed('charId_type', new Error('索引不存在')); return; }
    const scan = store.index('charId_type').openKeyCursor();
    scan.onerror = event => { event.preventDefault(); event.stopPropagation(); failed('charId_type', scan.error); };
    scan.onsuccess = () => {
        const cursor = scan.result;
        if (!cursor) return;
        const [charId, type] = cursor.key as [IDBValidKey, IDBValidKey];
        const position = indexedDB.cmp(type, 'luckin_card');
        if (position < 0) { cursor.continue([charId, 'luckin_card']); return; }
        if (position > 0) { cursor.continue([charId, []]); return; } // 数组排在所有字符串之后，直接到下一个角色
        const id = cursor.primaryKey, read = guard(id, store.get(id));
        read.onsuccess = () => {
            try { guard(id, store.put(withoutLuckinLocation(read.result))); } catch (error) { failed(id, error); }
        };
        cursor.continue();
    };
}

/** 刷新后结账：从查过的门店里找所选那家自己的坐标。 */
export function findLuckinStoreLocation(deptId: number | string, messages: Array<{ metadata?: any }>): LuckinCoordinates | undefined {
    const search = (value: any): LuckinCoordinates | undefined => {
        if (!value || typeof value !== 'object') return undefined;
        if (!Array.isArray(value) && value.deptId !== undefined && String(value.deptId) === String(deptId)) {
            const own = coordinatesOf(value);
            if (own) return own;
        }
        for (const item of Object.values(value)) {
            const found = search(item);
            if (found) return found;
        }
        return undefined;
    };
    for (let i = messages.length - 1; i >= 0; i--) {
        const found = search(messages[i].metadata?.luckinToolResult);
        if (found) return found;
    }
    return undefined;
}
