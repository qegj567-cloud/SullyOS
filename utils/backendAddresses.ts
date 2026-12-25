/**
 * 设置里会收到用户凭据或聊天内容的后端地址。恢复备份时，包里的地址与本机不同就要先问（设置页「连接备份中的后端」），
 * 选「仅导入数据」时保留本机的：不问就换，本机的 cookie 和密钥之后会发到备份提供者的服务器。
 * 主动消息的 Worker 存在另一个库里，走同一个确认（activeMsgStore.ts 的 backupHasBackendConnection）。
 */
import { DEFAULT_PROXY_WORKER, isLegacyProxyWorkerUrl } from './proxyWorker';
import { sameAddress, stripUrlSecrets } from './urlSecrets';
import { isBifangBase } from './vrWorld/bifangConfig';

/** 键 → 地址在 JSON 里的位置；空数组表示整个值就是地址。 */
const ADDRESSES: Readonly<Record<string, readonly string[]>> = {
    sully_proxy_worker_url: [], sully_proxy_worker_url_v1: [], // 联网代理：微博、小红书、音乐的 cookie，各服务的密钥
    sullyos_custom_app_proxy_v1: ['url'], // 自定义 App 的联网代理：代管的联网密钥
    'qqBridge:wsUrl': [], // QQ 桥接：令牌和聊天内容
    vr_po_base: [], // 邮局：设备身份、信件、管理员口令
    sully_music_cfg_v1: ['workerUrl'], // 音乐代理：网易云 cookie
    os_realtime_config: ['xhsMcpConfig', 'serverUrl'], // 小红书接口：登录 cookie
};
const pathOf = (key: string) => Object.hasOwn(ADDRESSES, key) ? ADDRESSES[key] : /(?:^|_)proxy_url$/.test(key) ? [] : undefined;
const parse = (value: string): any => { try { return JSON.parse(value); } catch { return undefined; } }; // 读不出来的没有地址可比
const rawAddress = (path: readonly string[], value: string | null | undefined): string => {
    const found = value && path.length ? path.reduce((node, field) => node?.[field], parse(value)) : value;
    return typeof found === 'string' ? found : '';
};
const address = (path: readonly string[], value: string | null | undefined) => stripUrlSecrets(rawAddress(path, value)).trim().replace(/\/+$/, '');

/** 应用自带的官方地址，不是谁的私人服务器，换成它不用问。 */
const isOfficial = (url: string): boolean => {
    const origin = /^https?:\/\/[^/]+/i.exec(url)?.[0] ?? '';
    return origin === DEFAULT_PROXY_WORKER || isLegacyProxyWorkerUrl(origin) || isBifangBase(url);
};

/** 包里这个键带着的、与本机不同的后端地址；没有或是官方地址时为空串。 */
export function foreignBackend(key: string, value: unknown, storage: Pick<Storage, 'getItem'>): string {
    const path = pathOf(key);
    if (!path || typeof value !== 'string') return '';
    const theirs = address(path, value);
    return theirs && !sameAddress(theirs, address(path, storage.getItem(key))) && !isOfficial(theirs) ? theirs : '';
}
export const foreignBackendAddresses = (entries: Record<string, unknown>, storage: Pick<Storage, 'getItem'>): string[] =>
    Object.entries(entries).map(([key, value]) => foreignBackend(key, value, storage)).filter(Boolean);

/** 不连接包里的后端：地址换回本机的，同一份配置里的其他内容照常恢复。整个值就是地址的键去掉，本机那份不动。 */
export function keepLocalBackends<T extends Record<string, unknown>>(entries: T, storage: Pick<Storage, 'getItem'>): T {
    const out: Record<string, unknown> = { ...entries };
    for (const [key, value] of Object.entries(entries)) {
        if (!foreignBackend(key, value, storage)) continue;
        const path = pathOf(key)!, local = storage.getItem(key);
        // 自定义 App 的代理只有地址和配套的密钥，同样整份不要
        if (!path.length || key === 'sullyos_custom_app_proxy_v1') { delete out[key]; continue; }
        const next = parse(value as string), holder = path.slice(0, -1).reduce((node, field) => node[field], next);
        holder[path[path.length - 1]] = rawAddress(path, local);
        out[key] = JSON.stringify(next);
    }
    return out as T;
}
