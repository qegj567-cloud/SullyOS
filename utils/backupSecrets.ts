/**
 * 备份里的 API 密钥：登记表、导出时去掉、恢复时留下本机已有的。设计见 docs/backup-pipeline.md「API 密钥」。
 *
 * 「导出文件包含 API 密钥」关掉时，每条导出路径都经过这里去掉登记过的字段，
 * 包头记 `apiKeysStripped: true`。恢复这样的备份时，先把本机现有的密钥抄一份，设置和表行都在写入之前填进
 * 仍为空的位置，中途失败时库里不会留下密钥已空的记录；本机没有的就空着等用户重填。迁入为独立用户不填回，免得把别的用户的密钥带进新空间。
 *
 * 写在网址里的密钥（utils/urlSecrets.ts）不用逐个字段登记：登记过的本地设置里，整个值是网址的都算设置；
 * 数据库的行里混着正文，只认和登记过的密钥放在同一个对象里的网址（如 baseUrl 与 apiKey）。正文和图片的网址不动。
 *
 * 只认登记过的位置，不按字段名在全库里猜：恢复时要按位置把本机的值填回去，猜出来的位置填不回。
 * 新加存密钥的地方，在下面三张表里登记一行，backupSecrets.test.ts 的覆盖测试会提醒。
 */
import { addressKeyOf } from './backendAddresses';
import { USER_LOCATION_STORAGE_KEY } from './userLocationPrivacy';
import { readBackupField } from './backupFormat';
import { storageKeys } from './storageKeyList';
import { sameAddress, secretAddresses, stripUrlSecrets } from './urlSecrets';

/**
 * 字段匹配规则：拿「字段名路径」去比，数组下标不算，对象键用点连起来，
 * 如 `visionApi.apiKey`、`customHeaders.value`、`config.apiKey`。`'whole'` 表示整个值都是密钥。
 */
type SecretRule = RegExp | 'whole';
/** 没有密钥字段、但网址里可能带密钥的设置。 */
const URL_ONLY = /(?!)/;

/** 各处的 API 配置：主对话、识图、语音、预设、副 API、角色独立 API……字段名都以 apiKey 结尾。 */
const API_KEY = /apiKey$/i;

/** 本地设置键（localStorage）。导出和两种格式的恢复都按这张表处理，旧的单用户格式里的同名字段见 SINGLE_FIELDS。 */
export const LOCAL_SECRET_KEYS: Readonly<Record<string, SecretRule>> = {
    os_api_config: API_KEY,
    os_api_presets: API_KEY,
    check_phone_api: API_KEY,
    study_api_config: API_KEY,
    world_home_api: API_KEY,
    vr_world_api: API_KEY,
    os_memory_palace_config: API_KEY,
    os_realtime_config: /(?:ApiKey|AppSecret|\.cookie|XsecToken)$/i,
    os_remote_vector_config: /^supabaseAnonKey$/,
    os_cloud_backup_config: /^(?:password|githubToken)$/,
    push_vapid_v1: /^vapidPrivateKey$/,
    // 自定义 App 的联网代理：{ url, key }
    sullyos_custom_app_proxy_v1: /^key$/,
    // Latch 的密钥能锁定和解锁手机；同一项里的预设名是缓存，没有密钥时用不上，整份去掉
    sullyos_latch_v1: 'whole',
    'aetheros.mcp.servers': /^(?:token|proxyKey|customHeaders\.value)$/,
    sully_music_cfg_v1: /^cookie$/,
    [USER_LOCATION_STORAGE_KEY]: /^(?:amapKey|geoapifyKey)$/,
    browser_brave_key: 'whole',
    sully_firecrawl_api_key_v1: 'whole',
    'sully:tikhub:key:v1': 'whole',
    sully_video_parse_key_v1: 'whole',
    vr_po_admin_token: 'whole',
    'qqBridge:token': 'whole',
    'qqBridge:wsUrl': URL_ONLY,
    sully_proxy_worker_url_v1: URL_ONLY,
    vr_po_base: URL_ONLY,
    amsg2_detached_workers_v1: URL_ONLY,
    // 登录会话，拿到就能以用户的身份访问
    'sully:weibo-session:v1': 'whole',
    'sully:weibo-session:v2': 'whole',
    os_xhs_spider_v3_session: 'whole',
    'aetheros.luckin.mcpToken': 'whole',
    'aetheros.mcd.mcpToken': 'whole',
    // 美化作者身份没有密码就用不了，整份去掉，恢复时本机那份保留。
    'sully-beauty-author-identity-v1': 'whole',
    'sully-beauty-author-session-v1': 'whole',
    // 主动消息 2.0 待上传的凭据（含 API 密钥）和凭据指纹，跟着密钥一起去掉。
    amsg2_pending_llm_creds: 'whole',
    amsg2_llm_cred_fingerprints: 'whole',
};

/** 按名字规律共用的键（与 userSpaces.ts 的 isSharedSpaceKey 同一套规律）。 */
const LOCAL_SECRET_PATTERNS: ReadonlyArray<readonly [RegExp, SecretRule]> = [
    [/(?:^|_)api_key$/, 'whole'],
    [/(?:^|_)api_config$/, API_KEY],
    [/(?:^|_)proxy_url$/, URL_ONLY],
];

export function localSecretRule(key: string): SecretRule | undefined {
    if (Object.hasOwn(LOCAL_SECRET_KEYS, key)) return LOCAL_SECRET_KEYS[key];
    return LOCAL_SECRET_PATTERNS.find(([pattern]) => pattern.test(key))?.[1];
}

/**
 * 数据库表。`rows` 限定只看哪几行（按主键），不写就每行都看。
 * 协同工作库的表加 `collab_` 前缀，与多用户格式的表名一致。
 * `assets` 的 `ls_mirror_v1`（本地设置的镜像）按本地设置键逐项处理，见 stripStoreRow。
 */
export const STORE_SECRETS: Readonly<Record<string, { rows?: readonly string[]; fields: RegExp }>> = {
    characters: { fields: API_KEY },
    worlds: { fields: API_KEY },
    life_sim: { fields: API_KEY },
    vr_settings: { rows: ['api'], fields: API_KEY },
    assets: { rows: ['friend_feed_api', 'desktop_pet_api'], fields: API_KEY },
    collab_settings: { fields: API_KEY },
    // 用户给自定义 App 填的密钥，键是「密钥 id|主机」
    custom_apps: { fields: /^secretValues\./ },
};

const LS_MIRROR_ID = 'ls_mirror_v1';


/**
 * 旧的单用户格式里按字段名存的设置：值是某个本地设置键原样的内容（字符串）或对应的规则。
 * `*Local` / `eventNotifFlags` 这类「键 → 原始字符串」的字段在 SINGLE_KEY_MAPS 里按键处理。
 */
const SINGLE_FIELDS: Readonly<Record<string, string | RegExp>> = {
    apiConfig: 'os_api_config',
    apiPresets: 'os_api_presets',
    checkPhoneApi: 'check_phone_api',
    realtimeConfig: 'os_realtime_config',
    memoryPalaceConfig: 'os_memory_palace_config',
    studyApiConfig: 'study_api_config',
    cloudBackupConfig: 'os_cloud_backup_config',
    remoteVectorConfig: 'os_remote_vector_config',
    pushVapid: 'push_vapid_v1',
    beautyAuthorLocal: 'sully-beauty-author-identity-v1',
    userLocationSettings: USER_LOCATION_STORAGE_KEY,
    browserConfig: /^braveKey$/,
    collaborationSettings: API_KEY,
};
const SINGLE_KEY_MAPS = ['worldHomeLocal', 'luckinLocal', 'mcdLocal', 'mcpLocal', 'vrPostOffice', 'eventNotifFlags', 'memoryPalaceFlags', 'localSettings'] as const;

// ── 按规则遍历 ──

/** 具体位置的一段：对象键、数组元素（有 id 按 id，有 name 按 name，否则按下标）、JSON 文本里面。 */
type Segment = string | { id: string | number } | { name: string } | { index: number } | { json: 1 };
type Secrets = Record<string, string>;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value)
    && !(value instanceof Date) && !ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer)
    && !(typeof Blob !== 'undefined' && value instanceof Blob);

function elementSegment(item: unknown, index: number): Segment {
    const record = item as Record<string, unknown> | null;
    if (typeof record?.id === 'string' || typeof record?.id === 'number') return { id: record.id };
    if (typeof record?.name === 'string') return { name: record.name };
    return { index };
}

const looksLikeJson = (text: string) => /^\s*[[{]/.test(text);

/**
 * 按规则把匹配到的字段交给 leaf，返回改过的副本；什么都没改就原样返回同一个引用。
 * json：遇到像 JSON 的字符串时进去找（本地设置的值、assets 行里存成文本的配置）。
 * rowMode：数据库的行，网址只认和密钥同在一个对象里的。
 */
function mapSecrets(value: unknown, rule: RegExp, json: boolean, leaf: (path: Segment[], current: string) => string, rowMode = false,
    names: string[] = [], path: Segment[] = []): unknown {
    if (typeof value === 'string') {
        if (!rowMode && stripUrlSecrets(value) !== value) return leaf(path, value);
        if (!json || !looksLikeJson(value)) return value;
        let parsed: unknown;
        try { parsed = JSON.parse(value); } catch { return value; }
        const next = mapSecrets(parsed, rule, json, leaf, rowMode, names, [...path, { json: 1 }]);
        return next === parsed ? value : JSON.stringify(next);
    }
    if (Array.isArray(value)) {
        let out: unknown[] | undefined;
        value.forEach((item, index) => {
            const next = mapSecrets(item, rule, json, leaf, rowMode, names, [...path, elementSegment(item, index)]);
            if (next !== item) (out ??= value.slice())[index] = next;
        });
        return out ?? value;
    }
    if (!isPlainObject(value)) return value;
    let out: Record<string, unknown> | undefined;
    const isSecret = (key: string, child: unknown): child is string => typeof child === 'string' && rule.test([...names, key].join('.'));
    const config = rowMode && Object.entries(value).some(([key, child]) => isSecret(key, child));
    for (const [key, child] of Object.entries(value)) {
        const childNames = [...names, key];
        const childPath = [...path, key];
        const next = isSecret(key, child) || config && typeof child === 'string' && stripUrlSecrets(child) !== child
            ? leaf(childPath, child)
            : mapSecrets(child, rule, json, leaf, rowMode, childNames, childPath);
        if (next !== child) (out ??= { ...value })[key] = next;
    }
    return out ?? value;
}

/** 网址只去掉里面的密钥，其余密钥整个置空。 */
const blank = (_path: Segment[], current: string) => {
    const url = stripUrlSecrets(current);
    return url !== current ? url : '';
};

function collect(value: unknown, rule: RegExp, json: boolean, rowMode = false): Secrets {
    const found: Secrets = {};
    mapSecrets(value, rule, json, (path, current) => {
        if (current) found[JSON.stringify(path)] = current;
        return current;
    }, rowMode);
    return found;
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === '';

/** 密钥填进空位；带密钥的网址，只在包里那条正好是它去掉密钥的样子时才换回本机的。 */
const fillSecret = (current: unknown, secret: string) => {
    const url = stripUrlSecrets(secret);
    return (url !== secret ? current === url : isEmpty(current)) ? secret : current;
};

/** 沿具体位置走到底，空着就填上；父级不在了就不填（备份里本来就没有这份配置）。 */
function fillAt(node: unknown, path: Segment[], secret: string): unknown {
    if (!path.length) return fillSecret(node, secret);
    const [segment, ...rest] = path;
    if (typeof segment === 'string') {
        if (!isPlainObject(node)) return node;
        const child = node[segment];
        if (rest.length && isEmpty(child)) return node;
        const next = fillAt(child, rest, secret);
        return next === child ? node : { ...node, [segment]: next };
    }
    if ('json' in segment) {
        if (typeof node !== 'string') return node;
        let parsed: unknown;
        try { parsed = JSON.parse(node); } catch { return node; }
        const next = fillAt(parsed, rest, secret);
        return next === parsed ? node : JSON.stringify(next);
    }
    if (!Array.isArray(node)) return node;
    const index = 'index' in segment ? segment.index
        : 'id' in segment ? node.findIndex(item => (item as any)?.id === segment.id)
        : node.findIndex(item => (item as any)?.name === segment.name);
    if (index < 0 || index >= node.length) return node;
    const next = fillAt(node[index], rest, secret);
    if (next === node[index]) return node;
    const out = node.slice();
    out[index] = next;
    return out;
}

/** 沿位置往下走，取出一路上的对象，最里面的在前。 */
function holders(node: unknown, path: Segment[]): Record<string, unknown>[] {
    const found: Record<string, unknown>[] = [];
    for (const segment of path) {
        if (isPlainObject(node)) found.unshift(node);
        if (typeof segment === 'string') node = isPlainObject(node) ? node[segment] : undefined;
        else if ('json' in segment) { try { node = JSON.parse(String(node)); } catch { return found; } }
        else node = Array.isArray(node) ? 'index' in segment ? node[segment.index] : node.find(item => 'id' in segment ? item?.id === segment.id : item?.name === segment.name) : undefined;
    }
    return found;
}
/** 这个位置的密钥会发到的地址：先看同一个对象，没有再看外层（MCP 的自定义请求头）。 */
function addressesAt(root: unknown, path: Segment[]): Record<string, string> {
    const secret = [...path].reverse().find((segment): segment is string => typeof segment === 'string') ?? '';
    for (const holder of holders(root, path)) {
        const found = secretAddresses(holder, secret);
        if (Object.keys(found).length) return found;
    }
    return {};
}

/** 抄下来的密钥，连同当时的地址。 */
interface SavedSecrets { secrets: Secrets; addresses: Record<string, Record<string, string>> }
const saveSecrets = (value: unknown, secrets: Secrets): SavedSecrets =>
    ({ secrets, addresses: Object.fromEntries(Object.keys(secrets).map(path => [path, addressesAt(value, JSON.parse(path))])) });

/**
 * 填回本机的密钥。备份里的地址与本机不同时不填：一家的密钥用在另一家的地址上本来就无效，还会把它发给对方。
 * 备份里没有地址的照旧填。onRefused 在有密钥因此空着时调用。
 */
function fill(value: unknown, { secrets, addresses }: SavedSecrets, onRefused: () => void): unknown {
    let out = value;
    for (const [key, secret] of Object.entries(secrets)) {
        const path = JSON.parse(key) as Segment[], next = fillAt(out, path, secret);
        if (next === out) continue;
        const moved = stripUrlSecrets(secret) === secret && Object.entries(addressesAt(out, path))
            .some(([name, address]) => address.trim() !== '' && !sameAddress(address, addresses[key][name] ?? ''));
        if (moved) onRefused(); else out = next;
    }
    return out;
}

/** 提示里给用户看的设置类别，其余的都是模型接口。 */
const LABELS: Readonly<Record<string, string>> = {
    'qqBridge:token': 'QQ 桥接', vr_po_admin_token: '邮局', 'aetheros.mcp.servers': 'MCP 服务器', os_realtime_config: '实时感知', os_remote_vector_config: '远端记忆库',
    sullyos_latch_v1: 'Latch', os_cloud_backup_config: '云端备份', sully_music_cfg_v1: '音乐代理', sullyos_custom_app_proxy_v1: '自定义 App 联网代理',
};
const labelOf = (key: string) => LABELS[key] ?? '模型接口';

// ── 导出：去掉 ──

/**
 * 定位设置开着高德 / Geoapify 时 Key 是必填的，去掉 Key 的设置恢复时校验不过，整份恢复都会失败。
 * 这种情况整份定位设置不带，恢复时本机的定位设置原样保留。
 */
const unusableWithoutSecret = (key: string, value: any) => key === USER_LOCATION_STORAGE_KEY
    && value?.enabled === true && (value.provider === 'amap' || value.provider === 'geoapify');

/** 一个本地设置键的值去掉密钥。返回 undefined 表示整个键都不该导出。 */
export function stripLocalValue(key: string, value: string): string | undefined {
    const rule = localSecretRule(key);
    if (!rule) return value;
    if (rule === 'whole') return undefined;
    if (key === USER_LOCATION_STORAGE_KEY) {
        try { if (unusableWithoutSecret(key, JSON.parse(value))) return undefined; } catch { /* 读不出来就照常处理 */ }
    }
    return mapSecrets(value, rule, true, blank) as string;
}

/** 已经解析成对象的本地设置（如定位设置）按那个键的规则去掉密钥。返回 undefined 表示整个不该导出。 */
export function stripLocalSetting<T>(key: string, value: T): T | undefined {
    const rule = localSecretRule(key);
    if (!rule) return value;
    if (rule === 'whole' || unusableWithoutSecret(key, value)) return undefined;
    return mapSecrets(value, rule, false, blank) as T;
}

/** 「本地设置键 → 原始字符串」的一组设置去掉密钥：整个是密钥的键直接不要。 */
export function stripLocalEntries(entries: Record<string, string>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(entries)) {
        const stripped = typeof value === 'string' ? stripLocalValue(key, value) : value;
        if (stripped !== undefined) out[key] = stripped;
    }
    return out;
}

/** 一行表数据去掉密钥（协同库的表名加 collab_ 前缀）。返回副本，不改传进来的行。 */
export function stripStoreRow<T>(store: string, row: T): T {
    const record = row as Record<string, unknown> | null;
    if (!record || typeof record !== 'object') return row;
    if (store === 'assets' && record.id === LS_MIRROR_ID && isPlainObject(record.data) && isPlainObject(record.data.data)) {
        return { ...record, data: { ...record.data, data: stripLocalEntries(record.data.data as Record<string, string>) } } as T;
    }
    const entry = STORE_SECRETS[store];
    if (!entry || (entry.rows && !entry.rows.includes(String(record.id)))) return row;
    return mapSecrets(row, entry.fields, !!entry.rows, blank, true) as T;
}

// ── 恢复：抄下本机的，写入之前填好 ──

export interface SecretTarget {
    /** 这个用户空间看到的本地设置（共用键和私有键都在里面）。 */
    storage?: Storage | null;
    db?: IDBDatabase | null;
    collab?: IDBDatabase | null;
}

export interface SecretSnapshot {
    /** 本地设置键 → 整个值（整个是密钥的键）或各位置上的值 */
    local: Record<string, string | SavedSecrets>;
    /** 表名 → 主键字段名，和「主键 → 各位置上的值」 */
    stores: Record<string, { keyPath: string; rows: Map<IDBValidKey, SavedSecrets> }>;
    /** 整个是密钥的键，它的地址当时的值 */
    addresses: Record<string, string>;
    /** 因为地址不同没有填回的设置类别，给恢复结果提示用 */
    unfilled: Set<string>;
}

function storeOf(target: SecretTarget, store: string): [IDBDatabase, string] | undefined {
    const collab = store.startsWith('collab_');
    const db = collab ? target.collab : target.db;
    const table = collab ? store.slice('collab_'.length) : store;
    return db && db.objectStoreNames.contains(table) ? [db, table] : undefined;
}

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
});

/** 恢复前把本机现有的密钥抄一份（只读）。 */
export async function captureLocalSecrets(target: SecretTarget): Promise<SecretSnapshot> {
    const snapshot: SecretSnapshot = { local: {}, stores: {}, addresses: {}, unfilled: new Set() };
    const storage = target.storage;
    if (storage) {
        for (const key of storageKeys(storage)) {
            const rule = localSecretRule(key);
            const value = rule ? storage.getItem(key) : null;
            if (!rule || !value) continue;
            if (rule === 'whole') {
                snapshot.local[key] = value;
                const address = addressKeyOf(key);
                if (address) snapshot.addresses[key] = storage.getItem(address) ?? '';
                continue;
            }
            const found = collect(value, rule, true);
            if (Object.keys(found).length) snapshot.local[key] = saveSecrets(value, found);
        }
    }
    for (const [store, entry] of Object.entries(STORE_SECRETS)) {
        const located = storeOf(target, store);
        if (!located) continue;
        const [db, table] = located;
        const rows = new Map<IDBValidKey, SavedSecrets>();
        const tx = db.transaction(table, 'readonly');
        const objectStore = tx.objectStore(table);
        const keyPath = objectStore.keyPath as string;
        const visit = (row: any) => {
            const found = collect(row, entry.fields, !!entry.rows, true);
            if (Object.keys(found).length) rows.set(row[keyPath], saveSecrets(row, found));
        };
        if (entry.rows) {
            for (const id of entry.rows) {
                const request = objectStore.get(id);
                request.onsuccess = () => { if (request.result) visit(request.result); };
            }
        } else {
            const request = objectStore.openCursor();
            request.onsuccess = () => {
                const cursor = request.result;
                if (!cursor) return;
                visit(cursor.value);
                cursor.continue();
            };
        }
        await done(tx);
        if (rows.size) snapshot.stores[store] = { keyPath, rows };
    }
    return snapshot;
}

/**
 * 写入前算出每个设置填好本机密钥后的最终值，中途写不下也不会留下密钥已空的设置。整个是密钥的键备份里没有，补上本机的。
 * 数据库的行由 fillStoreRows 填。
 */
export function fillLocalEntries(entries: Record<string, string>, snapshot: SecretSnapshot | undefined, accepts: (key: string) => boolean = () => true): Record<string, string> {
    if (!snapshot) return entries;
    const out = { ...entries };
    for (const [key, saved] of Object.entries(snapshot.local)) {
        const refused = () => { snapshot.unfilled.add(labelOf(key)); };
        if (typeof saved === 'string') {
            const address = out[addressKeyOf(key) ?? ''];
            // 地址换成了别处的，本机的这份也不能留
            if (isEmpty(out[key]) && address && !sameAddress(address, snapshot.addresses[key] ?? '')) { out[key] = ''; refused(); }
            else if (isEmpty(out[key]) && accepts(key)) out[key] = saved;
        } else if (!isEmpty(out[key])) out[key] = fill(out[key], saved, refused) as string;
    }
    return out;
}

/** 旧的单用户格式里按字段恢复的设置，同样先填好再写。 */
export async function fillSingleBackupSettings(data: Record<string, any>, snapshot: SecretSnapshot): Promise<void> {
    for (const [field, key] of Object.entries(SINGLE_FIELDS)) {
        const saved = typeof key === 'string' ? snapshot.local[key] : undefined;
        if (!saved || typeof saved !== 'object' || !data[field]) continue;
        data[field] = await readBackupField(data[field]); // 预设这类数组在包里是分片，这时还没读入
        data[field] = JSON.parse(fill(JSON.stringify(data[field]), saved, () => { snapshot.unfilled.add(labelOf(key as string)); }) as string);
    }
    for (const field of SINGLE_KEY_MAPS) if (isPlainObject(data[field])) data[field] = fillLocalEntries(data[field] as Record<string, string>, snapshot, () => false);
}

/**
 * 单用户格式的设置当成「键 → 原始字符串」交给 change，再按原来的字段写回。只经过已经是对象或文字的字段：
 * 预设这类数组在包里是分片，里面也没有后端地址。
 */
export function mapSingleSettings(data: Record<string, any>, change: (entries: Record<string, string>) => Record<string, string>): void {
    for (const [field, key] of Object.entries(SINGLE_FIELDS)) {
        if (typeof key !== 'string' || !isPlainObject(data[field])) continue;
        const text = JSON.stringify(data[field]), next = change({ [key]: text })[key];
        if (next === undefined) delete data[field]; else if (next !== text) data[field] = JSON.parse(next);
    }
    for (const field of SINGLE_KEY_MAPS) if (isPlainObject(data[field])) data[field] = change(data[field] as Record<string, string>);
}

/** 一批表行在写库之前填好本机的密钥，返回新的一批。备份里带了值的位置不动。 */
export function fillStoreRows<T>(store: string, rows: T[], snapshot: SecretSnapshot | undefined): T[] {
    const saved = snapshot?.stores[store];
    if (!saved) return rows;
    return rows.map(row => {
        const secrets = saved.rows.get((row as any)?.[saved.keyPath]);
        return secrets ? fill(row, secrets, () => { snapshot!.unfilled.add(labelOf(store)); }) as T : row;
    });
}

/**
 * 整表替换期间要留着的本机记录：表是先清空再一页页写的，写到一半失败时，还没轮到的角色已不在库里，
 * 用同一份备份重试也抄不到密钥。所以清空时留下带密钥的记录，写到它们时覆盖，全部写完再删掉备份里没有的。
 */
export class PendingSecretRows {
    private readonly keyPath: string;
    private readonly pending: Set<IDBValidKey>;
    constructor(store: string, snapshot: SecretSnapshot | undefined) {
        const saved = snapshot?.stores[store];
        this.keyPath = saved?.keyPath ?? 'id';
        this.pending = new Set(saved?.rows.keys());
    }
    /** 清空时留下的主键。 */
    get keys(): IDBValidKey[] { return [...this.pending]; }
    written(rows: readonly any[]): void { for (const row of rows) this.pending.delete(row?.[this.keyPath]); }
    /** 整张表写完后调用。 */
    async removeRest(db: IDBDatabase, table: string): Promise<void> {
        if (!this.pending.size) return;
        const tx = db.transaction(table, 'readwrite');
        for (const key of this.pending) tx.objectStore(table).delete(key);
        await done(tx);
    }
}

/** 恢复写完后，把抄下来的密钥填回仍为空的本地设置（定位这类由各自的流程写入的）。备份里带了值的位置不动。 */
export function restoreLocalSecrets(storage: Storage | null | undefined, snapshot: SecretSnapshot): void {
    if (!storage) return;
    for (const [key, saved] of Object.entries(snapshot.local)) {
        const current = storage.getItem(key);
        if (typeof saved === 'string') {
            const address = addressKeyOf(key) && storage.getItem(addressKeyOf(key)!);
            if (isEmpty(current) && (!address || sameAddress(address, snapshot.addresses[key] ?? ''))) storage.setItem(key, saved);
            continue;
        }
        if (isEmpty(current)) continue;
        const next = fill(current, saved, () => { snapshot.unfilled.add(labelOf(key)); }) as string;
        if (next !== current) storage.setItem(key, next);
    }
}
