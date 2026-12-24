import { SESSION_SPACE_ID } from '../userSpaces';
import { IS_PACKAGED_APP } from '../iosPackage';
import { HOST, REMOVE_APP } from '../platformWording';

export const LEGACY_MARKET_KEY = 'vr_fishing_market_v1';
export const MARKET_RECORD_ID = 'sar_market_v1';
const STORE = 'vr_settings';
const MIRROR = 'ls_mirror_v1';

// 原串也能带进备份抢救。null 是明确清空，和从未迁入的 undefined 不同。
type Raw = string | null;
type Change = (current: Raw) => Raw;
let enabled = false;
let snapshot: Raw | undefined;
let starting: Promise<void> | undefined;
let loadFailure: Error | undefined;
let listening = false;
let channel: BroadcastChannel | undefined;

// 应用入口先装配，再异步读库。独立素材预览、旧文件解码和注入的临时 Storage 不碰用户库。
export function enableMarketDatabase() { enabled = true; }
export function usesMarketDatabase(storage: unknown) {
    return enabled && storage === localStorage;
}

export function marketSnapshot(storage: Pick<Storage, 'getItem'>): Raw {
    if (!usesMarketDatabase(storage)) return storage.getItem(LEGACY_MARKET_KEY);
    if (snapshot === undefined) throw loadFailure ?? new Error('彼方存档尚未载入，请稍后重试。');
    return snapshot;
}

function publish(raw: Raw) {
    const changed = snapshot !== raw;
    snapshot = raw;
    if (changed && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('vr-fishing-market-updated'));
}

function channelName(spaceId: string) { return 'sully-sar-market:' + spaceId; }

// 只广播失效通知，接收端从自己的库重读，不在页面间传送存档。
export function notifyMarketChange(spaceId: string) {
    if (typeof window === 'undefined' || !window.BroadcastChannel) return;
    try {
        if (spaceId === SESSION_SPACE_ID && channel) channel.postMessage('changed');
        else {
            const sender = new window.BroadcastChannel(channelName(spaceId));
            sender.postMessage('changed');
            sender.close();
        }
    } catch { /* 页面重新可见时再同步 */ }
}

function listenForChanges() {
    if (listening || typeof window === 'undefined' || typeof document === 'undefined') return;
    listening = true;
    const reload = () => { void readMarketRaw().catch(() => { /* 写入始终重读最新记录 */ }); };
    try {
        if (window.BroadcastChannel) {
            channel = new window.BroadcastChannel(channelName(SESSION_SPACE_ID));
            channel.onmessage = reload;
        }
    } catch { /* 兼容未开放 BroadcastChannel 的 WebView */ }
    window.addEventListener('pageshow', e => { if (e.persisted) reload(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reload(); });
    if (!channel) window.addEventListener('focus', reload);
}

function checkedRaw(raw: unknown): Raw {
    if (raw === null || typeof raw === 'string') return raw;
    throw new Error('彼方存档格式异常，请先备份；未覆盖原存档。');
}

function storageError(error: unknown) {
    if ((error as { name?: string })?.name !== 'QuotaExceededError') return error;
    const failure = new Error(`${HOST}的 IndexedDB 存储空间不足，彼方存档未写入，原档已保留。请先备份，不要${IS_PACKAGED_APP ? REMOVE_APP : '清空网站数据'}。`, { cause: error });
    failure.name = 'QuotaExceededError';
    return failure;
}

/** 首次读取和迁移在同一事务内判断，两个窗口同时启动也不会拿旧值覆盖已结算的交易。 */
async function loadInitialMarket(migrate: boolean): Promise<Raw> {
    const db = await (await import('../db')).openDB();
    let legacy: Raw = null;
    const raw = await new Promise<Raw>((resolve, reject) => {
        const tx = db.transaction([STORE, 'assets'], migrate ? 'readwrite' : 'readonly');
        const records = tx.objectStore(STORE);
        const assets = tx.objectStore('assets');
        let value: Raw = null;
        const fail = (error: unknown) => { tx.abort(); reject(storageError(error)); };
        tx.onabort = () => reject(storageError(tx.error ?? new Error('彼方存档迁移未完成，旧档已保留。')));
        tx.oncomplete = () => resolve(value);
        const existing = records.get(MARKET_RECORD_ID);
        existing.onsuccess = () => {
            if (existing.result !== undefined) {
                try { value = checkedRaw(existing.result.raw); } catch (error) { fail(error); }
                // 上次可能在提交后、清理前关闭页面。读取旧键失败也不能挡住已落库的存档。
                try { legacy = localStorage.getItem(LEGACY_MARKET_KEY); } catch { /* 无需回退 */ }
                return;
            }
            const mirror = assets.get(MIRROR);
            mirror.onsuccess = () => {
                try {
                    const data = mirror.result?.data?.data;
                    const mirrored = data?.[LEGACY_MARKET_KEY];
                    legacy = localStorage.getItem(LEGACY_MARKET_KEY);
                    value = legacy ?? checkedRaw(mirrored ?? null);
                    if (!migrate || value === null) return;
                    records.put({ id: MARKET_RECORD_ID, raw: value });
                    const check = records.get(MARKET_RECORD_ID);
                    check.onsuccess = () => {
                        if (check.result?.raw !== value) fail(new Error('彼方存档迁移核对失败，旧档已保留。'));
                    };
                    if (mirrored !== undefined) {
                        delete data[LEGACY_MARKET_KEY];
                        assets.put(mirror.result);
                    }
                } catch (error) { fail(error); }
            };
        };
    });
    // 只有新库提交成功、原键也未被旧窗口改写时才移除。清理失败不影响新库的权威性。
    if (migrate && legacy !== null && raw === legacy) {
        try {
            if (localStorage.getItem(LEGACY_MARKET_KEY) === legacy) localStorage.removeItem(LEGACY_MARKET_KEY);
        } catch { /* 下次启动重试 */ }
    }
    return raw;
}

export async function initializeMarketStore(): Promise<void> {
    enableMarketDatabase();
    if (!starting) {
        listenForChanges();
        starting = loadInitialMarket(true).then(publish).catch(error => {
            starting = undefined;
            loadFailure = error instanceof Error ? error : new Error('彼方存档载入失败，旧档已保留。');
            throw error;
        });
    }
    return starting;
}

// 单行读改写，变更函数必须同步；网络、弹窗、动画均在事务外。只在 oncomplete 更新界面。
async function accessMarket(change?: Change): Promise<Raw> {
    await initializeMarketStore();
    const db = await (await import('../db')).openDB();
    return new Promise<Raw>((resolve, reject) => {
        const tx = db.transaction(STORE, change ? 'readwrite' : 'readonly');
        const records = tx.objectStore(STORE);
        const request = records.get(MARKET_RECORD_ID);
        let value: Raw = null;
        let wrote = false;
        request.onsuccess = () => {
            try {
                const current = request.result === undefined ? null : checkedRaw(request.result.raw);
                value = change ? checkedRaw(change(current)) : current;
                if (change && (value !== current || request.result === undefined)) {
                    records.put({ id: MARKET_RECORD_ID, raw: value });
                    wrote = true;
                }
            } catch (error) { tx.abort(); reject(storageError(error)); }
        };
        tx.onabort = () => reject(storageError(tx.error ?? new Error('彼方存档读写失败，请重试。')));
        tx.oncomplete = () => {
            publish(value);
            if (wrote) notifyMarketChange(SESSION_SPACE_ID);
            resolve(value);
        };
    });
}

export const readMarketRaw = () => accessMarket();
// 连迁入所需的空间也不足时，仍让用户导出旧档。只读抢救不更新快照，不开放旧键写入。
export async function readMarketForBackup() {
    try { return await readMarketRaw(); }
    catch (error) {
        if (snapshot !== undefined || (error as Error)?.name !== 'QuotaExceededError') throw error;
        return loadInitialMarket(false);
    }
}
export const updateMarketRaw = (change: Change) => accessMarket(change);
export async function refreshMarketStore() {
    await readMarketRaw();
    notifyMarketChange(SESSION_SPACE_ID);
}
