/**
 * 设置里会收到用户凭据或聊天内容的后端，每个后端的地址和配套密钥算一组。恢复备份时，包里的地址与本机不同就要先问
 * （设置页「连接备份中的后端」）：连接就整组用包里的，「仅导入数据」就整组保留本机的，不会一半用本机一半用备份。
 * 不问就换，本机的 cookie 和密钥之后会发到备份提供者的服务器；只换地址不管密钥，备份里的密钥会发到本机的服务器。
 * 主动消息的 Worker 存在另一个库里，走同一个确认（activeMsgStore.ts 的 backupHasBackendConnection）。
 */
import { DEFAULT_PROXY_WORKER, isLegacyProxyWorkerUrl } from './proxyWorker';
import { repoName } from './githubClient';
import { sameAddress, stripUrlSecrets } from './urlSecrets';
import { isBifangBase } from './vrWorld/bifangConfig';

type Reader = Pick<Storage, 'getItem'>;
interface BackendGroup {
    /**
     * 存地址的键 → 地址在 JSON 里的位置；空数组表示整个值就是地址。
     * 位置只有一层的，整个键都属于这个后端；更深的嵌在大设置里，只有最外层那个子对象属于它，同一个键里的其他设置照常恢复。
     * 光看一个字段认不出去处的，给一个函数从整份设置算出来，整个键都属于这个后端。
     */
    addresses: Readonly<Record<string, readonly string[] | ((config: any) => string[])>>;
    /** 另存一处的配套密钥。 */
    secrets?: readonly string[];
}
/**
 * 云备份存到哪里，两种方式的设置都看，切换过去就会用上。同一家网盘的地址人人相同，要连账号一起比；GitHub 没有地址可填，按仓库比，
 * 填了令牌还没连接过的只知道是 GitHub。位置固定，逐个对应着比较。
 */
const cloudBackupPlaces = (config: any): string[] => [
    config?.webdavUrl ? String(config.webdavUrl).trim().replace(/\/+$/, '') + (config.username ? `/（${config.username}）` : '') : '',
    config?.githubOwner || config?.githubToken ? `https://github.com/${config.githubOwner ? `${config.githubOwner}/${repoName(config)}`.toLowerCase() : ''}` : '',
];
const GROUPS: readonly BackendGroup[] = [
    { addresses: { sully_proxy_worker_url: [], sully_proxy_worker_url_v1: [] } }, // 联网代理：微博、小红书、音乐的 cookie，各服务的密钥
    { addresses: { sullyos_custom_app_proxy_v1: ['url'] } }, // 自定义 App 的联网代理：代管的联网密钥
    { addresses: { 'qqBridge:wsUrl': [] }, secrets: ['qqBridge:token'] }, // QQ 桥接：令牌和聊天内容
    { addresses: { vr_po_base: [] }, secrets: ['vr_po_admin_token'] }, // 邮局：设备身份、信件、管理员口令
    { addresses: { sully_music_cfg_v1: ['workerUrl'] } }, // 音乐代理：网易云 cookie
    { addresses: { os_realtime_config: ['xhsMcpConfig', 'serverUrl'] } }, // 小红书接口：登录 cookie
    { addresses: { os_remote_vector_config: ['supabaseUrl'] } }, // 远端记忆库：记忆正文，新增和修改时自动上传
    { addresses: { os_cloud_backup_config: cloudBackupPlaces } }, // 云备份：整份备份
];
/** 用户自己添加的 MCP 服务器，每台是一组：地址、代理地址、令牌、代理密钥和自定义请求头都在同一条里。 */
const MCP = 'aetheros.mcp.servers', MCP_SELECTION = `space_selection:${MCP}`;

const groupsOf = (entries: object): BackendGroup[] => [...GROUPS,
    ...Object.keys(entries).filter(key => /(?:^|_)proxy_url$/.test(key)).map(key => ({ addresses: { [key]: [] } }))];
/** 只存密钥的键，它的地址在哪个键里。 */
export const addressKeyOf = (secretKey: string): string | undefined =>
    Object.keys(GROUPS.find(group => group.secrets?.includes(secretKey))?.addresses ?? {})[0];

const parse = (value: unknown): any => { try { return JSON.parse(String(value)); } catch { return undefined; } }; // 读不出来的没有地址可比
const at = (path: readonly string[], value: unknown): unknown => path.length ? path.reduce((node, field) => node?.[field], parse(value)) : value;
const placesOf = (path: BackendGroup['addresses'][string], value: unknown): unknown[] => typeof path === 'function' ? path(parse(value)) : [at(path, value)];
const plain = (address: unknown) => typeof address === 'string' ? stripUrlSecrets(address).trim().replace(/\/+$/, '') : '';

/** 应用自带的官方地址，不是谁的私人服务器，换成它不用问。 */
const isOfficial = (url: string): boolean => {
    const origin = /^https?:\/\/[^/]+/i.exec(url)?.[0] ?? '';
    return origin === DEFAULT_PROXY_WORKER || isLegacyProxyWorkerUrl(origin) || isBifangBase(url);
};
/** 包里的地址与本机不同、又不是官方的。去掉了写在网址里的密钥，可以直接列给用户看。 */
function foreign(theirs: unknown, mine: unknown): string[] {
    const address = plain(theirs);
    return address && !sameAddress(address, plain(mine)) && !isOfficial(address) ? [address] : [];
}
const foreignIn = (group: BackendGroup, entries: Record<string, unknown>, storage: Reader): string[] => Object.entries(group.addresses)
    .flatMap(([key, path]) => {
        const mine = placesOf(path, storage.getItem(key));
        return typeof entries[key] === 'string' ? placesOf(path, entries[key]).flatMap((theirs, index) => foreign(theirs, mine[index])) : [];
    });

interface Server { id?: string; url?: unknown; proxyUrl?: unknown }
const servers = (value: unknown): Server[] => {
    const list = typeof value === 'string' ? parse(value) : undefined;
    return Array.isArray(list) ? list.filter(item => item && typeof item === 'object') : [];
};
function foreignServers(theirs: unknown, mine: unknown): Array<{ server: Server; addresses: string[] }> {
    const local = servers(mine);
    return servers(theirs).map(server => {
        const same = local.find(item => item.id === server.id);
        return { server, addresses: [...foreign(server.url, same?.url), ...foreign(server.proxyUrl, same?.proxyUrl)] };
    }).filter(({ addresses }) => addresses.length > 0);
}

/** 这组设置里与本机不同、要先问过才能连接的后端地址。 */
export const foreignBackendAddresses = (entries: Record<string, unknown>, storage: Reader): string[] => [
    ...groupsOf(entries).flatMap(group => foreignIn(group, entries, storage)),
    ...foreignServers(entries[MCP], storage.getItem(MCP)).flatMap(({ addresses }) => addresses),
];

/** 几个键整个换成本机的样子，本机没有的去掉。 */
export function keepLocalKeys<T extends Record<string, unknown>>(entries: T, storage: Reader, keys: readonly string[]): T {
    const out: Record<string, unknown> = { ...entries };
    for (const key of keys) {
        const mine = storage.getItem(key);
        if (mine === null) delete out[key]; else out[key] = mine;
    }
    return out as T;
}

/**
 * 不连接包里的后端：地址与本机不同的那几组换成本机的样子，其余照旧。结果就当作包里的内容去恢复，写入和清理都不用再区分。
 * MCP 服务器：地址与本机同编号那条不同的（包括本机没有的）不要，本机原有的都留下；地址相同的用包里的。
 * shared 是包里各用户共用的设置。每位用户能用哪些服务器的选择另存在自己的设置里，要对照它才知道留下了哪几台。
 */
export function keepLocalBackends<T extends Record<string, unknown>>(entries: T, storage: Reader, shared: Record<string, unknown> = entries): T {
    let out: Record<string, unknown> = { ...entries };
    for (const group of groupsOf(entries)) {
        if (!foreignIn(group, entries, storage).length) continue;
        const nested = Object.entries(group.addresses).filter((entry): entry is [string, readonly string[]] => typeof entry[1] !== 'function' && entry[1].length > 1);
        out = keepLocalKeys(out, storage, [...Object.keys(group.addresses).filter(key => !nested.some(([name]) => name === key)), ...group.secrets ?? []]);
        for (const [key, [part]] of nested) {
            const config = parse(out[key]), mine = at([part], storage.getItem(key));
            if (mine === undefined) delete config[part]; else config[part] = mine;
            out[key] = JSON.stringify(config);
        }
    }
    const refused = foreignServers(shared[MCP], storage.getItem(MCP)).map(({ server }) => JSON.stringify(server));
    if (refused.length) {
        const accepted = servers(shared[MCP]).filter(server => !refused.includes(JSON.stringify(server)));
        const kept = servers(storage.getItem(MCP)).filter(server => !accepted.some(item => item.id === server.id));
        if (entries[MCP] !== undefined) out[MCP] = JSON.stringify([...accepted, ...kept]);
        const mine = shared === entries ? undefined : parse(storage.getItem(MCP_SELECTION));
        if (mine) {
            const selection = { ...parse(entries[MCP_SELECTION]) };
            for (const { id } of kept) if (id) { if (Object.hasOwn(mine, id)) selection[id] = mine[id]; else delete selection[id]; }
            out[MCP_SELECTION] = JSON.stringify(selection);
        }
    }
    return out as T;
}
