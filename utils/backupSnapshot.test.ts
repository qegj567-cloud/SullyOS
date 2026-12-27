// @vitest-environment jsdom
// 不变量：备份是导出那一刻的快照（docs/backup-pipeline.md「基本原则」）。导出整合包，在本机增加、修改、删除各类内容，再恢复，
// 逐表逐键与导出时比较，多出、缺少或不同都是 bug；再按启动顺序重开一次，仍然不变。
// 表从库里枚举，设置键从代码里收集，加表、加键不用改这里。例外只认代码里的登记（privateLocalExcluded 等）。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHAPES, inline, nextSerial, plain, record, stored } from '../test/fixtures/backupSamples';
import { openCollaborationSpace } from '../features/collaboration/store';
import { collectBlobRefs } from './backupBlobs';
import { isBackupImage } from './backupExport';
import { isMediaAsset, MATERIAL_STORES } from './backupMediaAssets';
import { BEAUTY_AUTHOR_KEYS } from './beautyAuthorBackup';
import { openSpaceDB } from './db';
import { isLocalDocumentKey } from './localDocumentKeys';
import { LOCAL_DOCUMENT_DB, nativeLocalStorage as native } from './localDocuments';
import { mergeDiaryDrafts, PENDING_DIARIES } from './localDocumentBackup';
import { MIRRORED_KEYS } from './lsMirror';
import { LOCAL_ONLY_ASSETS, privateLocalExcluded } from './userSpaceBackup';
import { commitSpaceRows } from './userSpaceData';
import { createSpaceStorage, isSharedSpaceKey } from './userSpaces';
import { LEGACY_MARKET_KEY } from './vrWorld/marketStore';

type Mode = 'text_only' | 'media_only' | 'full';
const OTHER = 'u_probe';
const PREFIX = `sully_space:${OTHER}:`;
const physical = (space: string, key: string) => space === 'default' || isSharedSpaceKey(key) ? key : PREFIX + key;

// ---------------------------------------------------------------- 本机存着什么：直接读浏览器的库，不经过应用自己的读法

const request = <T,>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
async function readDatabase(name: string) {
    const db = await request(indexedDB.open(name)), stores: Record<string, Array<[IDBValidKey, any]>> = {};
    for (const table of Array.from(db.objectStoreNames)) {
        const store = db.transaction(table).objectStore(table), [keys, rows] = await Promise.all([request(store.getAllKeys()), request(store.getAll())]);
        stores[table] = keys.map((key, index) => [key, rows[index]]);
    }
    db.close();
    return stores;
}
/** 图片池与调用记录不进备份：前者按引用核对内容，后者是本机的调用记录。 */
const SKIPPED_STORES = new Set(['blob_assets', 'api_call_log']);
const spaceOfDatabase = (name: string) => /^(AetherOS_Data|SullyOS_Collaboration)(?:__(u_\w+))?$/.exec(name);

type Snapshot = Map<string, string>;
/** 每条记录、每个设置、每张被引用的图片一项，值是可以直接比较的文字。 */
async function snapshot(): Promise<Snapshot> {
    const found: Snapshot = new Map(), refs = new Set<string>();
    /** 图片池：编号 → 文件，或指向内容相同的另一个编号。 */
    const pool = new Map((await readDatabase('AetherOS_Data')).blob_assets.map(([key, row]) => [key as string, row]));
    const local = new Map(Array.from({ length: native!.length }, (_, index) => native!.key(index)!).map(key => [key, native!.getItem(key)]));
    for (const { name } of await indexedDB.databases()) {
        const match = spaceOfDatabase(name!);
        if (!match && name !== LOCAL_DOCUMENT_DB) continue;
        for (const [table, rows] of Object.entries(await readDatabase(name!))) {
            if (SKIPPED_STORES.has(table)) continue;
            for (const [key, row] of rows) {
                if (!match) { local.set(row.key, row.value); continue; }
                if (table === 'assets' && LOCAL_ONLY_ASSETS.includes(row.id)) continue;
                const text = JSON.stringify(await plain(row));
                collectBlobRefs(text, refs);
                found.set(`${match[2] ?? 'default'} / ${match[1] === 'AetherOS_Data' ? '' : 'collab_'}${table} / ${JSON.stringify(key)}`, text);
            }
        }
    }
    for (const [key, value] of local) {
        const logical = key.replace(/^sully_space:[^:]+:/, '');
        if (value === null || privateLocalExcluded(logical) || /^sully_(?:user_spaces|active_user_space|space_deletions)_v1$/.test(key)) continue;
        collectBlobRefs(value, refs);
        found.set(`${/^sully_space:([^:]+):/.exec(key)?.[1] ?? (isSharedSpaceKey(key) ? '共用' : 'default')} / 设置 / ${logical}`, value);
    }
    for (const ref of refs) {
        const row = pool.get(ref.slice('blobref:'.length)), blob: Blob | undefined = row?.blob ?? pool.get(row?.sharedBlobId)?.blob;
        found.set(`图片 / ${ref}`, blob ? `${blob.type} ${await blob.text()}` : '没有内容');
    }
    return found;
}
const short = (value: string) => value.length > 160 ? `${value.slice(0, 160)}…` : value;
/** 与导出时不同的项，一次列全。 */
function differences(before: Snapshot, after: Snapshot, only: (name: string) => boolean = () => true) {
    const found: string[] = [];
    for (const [name, value] of before) if (only(name) && after.get(name) !== value) {
        const now = after.get(name);
        const at = now === undefined ? 0 : Math.max(0, [...value].findIndex((char, index) => char !== now[index]) - 40);
        found.push(now === undefined ? `缺少 ${name}` : `不同 ${name}\n    导出时 ${short(value.slice(at))}\n    恢复后 ${short(now.slice(at))}`);
    }
    for (const [name, value] of after) if (only(name) && !before.has(name)) found.push(`多出 ${name} ${short(value)}`);
    return found.sort();
}

// ---------------------------------------------------------------- 应用：每次打开都是一份全新的模块状态，等于刷新页面

/** 页面刷新后不会留下来的监听，关闭应用时一起去掉。 */
const listeners: Array<() => void> = [];
for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    target.addEventListener = (type: string, listener: any, options?: any) => {
        add(type, listener, options);
        listeners.push(() => target.removeEventListener(type, listener, options));
    };
}
async function boot() {
    vi.resetModules();
    Object.defineProperty(window, 'localStorage', { configurable: true, value: native });
    const { installSpaceStorage, prepareSpaceDocuments } = await import('./userSpaces');
    installSpaceStorage();
    // 与 appEntry.tsx 相同的顺序：开主库、装入本机设置、核对用户目录，再挂载应用（其中先跑 initLocalStorageMirror）
    await (await import('./db')).openDB();
    await prepareSpaceDocuments((await import('./lsMirror')).MIRRORED_KEYS);
    await (await import('./userSpaceData')).restoreSpaceCatalog();
    const { OSProvider, useOS } = await import('../context/OSContext');
    let os: ReturnType<typeof useOS> | undefined;
    function Capture() { os = useOS(); return null; }
    const root = createRoot(document.createElement('div'));
    root.render(createElement(OSProvider, { children: createElement(Capture) }));
    await vi.waitFor(() => expect(os?.isDataLoaded).toBe(true), { timeout: 60_000, interval: 10 });
    return {
        get os() { return os!; },
        /** abrupt：恢复完立刻刷新，页面来不及再拍一次镜像。 */
        async close(abrupt = false) {
            if (!abrupt) await (await import('./lsMirror')).snapshotLocalStorageMirror();
            await (await import('./localDocuments')).flushLocalDocuments();
            root.unmount();
            for (const remove of listeners.splice(0)) remove();
        },
    };
}
async function withApp<T>(work: (os: Awaited<ReturnType<typeof boot>>['os']) => Promise<T>, abrupt = false): Promise<T> {
    const app = await boot();
    try { return await work(app.os); } finally { await app.close(abrupt); }
}
/** 重新打开应用。有几位用户就逐位切换过去打开一遍，最后回到第一位。 */
async function restart(ids = ['default']) {
    for (const id of [...ids.slice(1), ids[0]]) {
        if (ids.length > 1) native!.setItem('sully_active_user_space_v1', id);
        await withApp(async () => undefined);
    }
}
const pack = (mode: Mode, userScope: 'current' | 'all') => withApp(async os => new File([await os.exportSystem(mode, { userScope })], `${mode}.zip`));
/** 包里的后端地址按「连接后端」恢复，才与导出时完全一致。 */
const restore = (file: File) => withApp(os => os.importSystem(file, { confirmBackendRestore: () => true }), true);

// ---------------------------------------------------------------- 样本

/** 代码里出现过的设置键：读写 localStorage 的字面量，加上各份登记表里的键。 */
const settingKeys = (() => {
    const found = new Set<string>(MIRRORED_KEYS);
    const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); continue; }
            if (!/\.tsx?$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
            const text = readFileSync(full, 'utf8');
            for (const [, key] of text.matchAll(/(?:localStorage|storage)\.(?:getItem|setItem|removeItem)\(\s*['"`]([^'"`$]+)['"`]/g)) found.add(key);
            for (const [, key] of text.matchAll(/\b[A-Z0-9_]*KEY[A-Z0-9_]*(?::\s*string)?\s*=\s*['"`]([a-z][^'"`\s$]*)['"`]/g)) found.add(key);
            for (const [, key] of text.matchAll(/['"`]([a-z][\w.:-]*[_.:-][\w.:-]*)['"`]/gi)) if (isSharedSpaceKey(key) || isLocalDocumentKey(key)) found.add(key);
        }
    };
    for (const dir of ['utils', 'apps', 'components', 'context', 'features', 'hooks']) walk(path.join(__dirname, '..', dir));
    // 只写了前半截的键（后面拼角色编号）补成完整的
    // space_selection: 是同名共用设置里按用户分开存的那一半，写共用设置时由应用自己写出；
    // 彼方活动室存档和彼方 API 的旧键在启动后各自迁进 vr_settings 表，按表里那条核对
    return [...found].map(key => /[_:.]$/.test(key) ? `${key}char-1` : key).filter(key => key !== LEGACY_MARKET_KEY && !key.startsWith('vr_world_api') && !key.startsWith('space_selection:') && !privateLocalExcluded(key) && !/^sully_(?:user_spaces|active_user_space|space_deletions)_v1$|^sully_space:/.test(key)).sort();
})();

/** 真实导出过的设置值；没有的键用通用样本。 */
const realSettings: Record<string, string> = JSON.parse(readFileSync(path.join(__dirname, '../test/fixtures/legacy-backups/source.json'), 'utf8')).local;
/** 应用打开时会按形状整理的几项，写成整理过的样子。 */
const SETTING_SHAPES: Record<string, unknown> = {
    os_realtime_config: { weatherEnabled: true, weatherCity: '某城', newsEnabled: false, cacheMinutes: 30, weatherCities: { 'char-1': '杭州' } },
    'aetheros.mcp.servers': [{ id: 'm1', name: '工具', url: 'https://mcp.example.test', token: 'SECRET-mcp', charIds: ['char-1'] }, { id: 'm2', name: '另一个', url: 'https://mcp2.example.test', charIds: [] }],
    sullyos_backup_reminder: { intervalDays: 14, lastBackupAt: 1, lastRemindedAt: 2, firstSeenAt: 3 },
    [PENDING_DIARIES]: [{ id: 'd1', content: '待写一' }, { id: 'd2', content: '待写二' }],
};
const settingSample = (key: string, space: string) => (JSON.stringify(SETTING_SHAPES[key]) ?? realSettings[key] ?? JSON.stringify({ probe: key })).replaceAll('char-1', `char-1-${space}`);

const databases = async (space: string): Promise<Array<[prefix: string, db: IDBDatabase]>> => [['', await openSpaceDB(space)], ['collab_', await openCollaborationSpace(space)]];
const keyPathsOf = (db: IDBDatabase, table: string) => [db.transaction(table).objectStore(table).keyPath].flat() as string[];
/** 换一个主键，成为另一条记录。 */
const renamed = (row: any, field: string, suffix: string | number) => {
    const value = typeof row[field] === 'number' ? row[field] + (typeof suffix === 'number' ? suffix : 90) : `${row[field]}-${suffix}`;
    return { ...row, [field]: value, ...(row.manifest && field === 'id' && { manifest: { ...row.manifest, id: value } }) };
};
async function samples(space: string, prefix: string, db: IDBDatabase, table: string): Promise<any[]> {
    const paths = keyPathsOf(db, table), last = paths[paths.length - 1];
    const rows: any[] = await SHAPES[prefix + table]?.() ?? [{ ...Object.fromEntries(paths.map(name => [name, 'probe'])), ...await record(), when: new Date(1_700_000_000_000 + nextSerial()) }];
    // 至少三条，改、删、不动各轮得到。后面几条只换少数几张图，造得快些
    for (let copy = 1; rows.length < 3 || copy === 1; copy++) {
        const row = renamed(rows[0], last, copy);
        rows.push('cover' in row ? { ...row, cover: inline(), token: await stored(), file: new Blob([`file-${nextSerial()}`], { type: 'audio/mpeg' }) } : row);
    }
    // 角色编号不能与别的用户相同
    return prefix + table === 'characters' ? rows.map(row => ({ ...row, id: `${row.id}-${space}`, name: '角色', memories: [] })) : rows;
}
async function seed(space: string) {
    for (const [prefix, db] of await databases(space)) for (const table of Array.from(db.objectStoreNames)) {
        if (!SKIPPED_STORES.has(table)) await commitSpaceRows(db, { [table]: await samples(space, prefix, db, table) });
    }
}
const seedSettings = (space: string, keys = settingKeys) => { const storage = createSpaceStorage(native!, space); for (const key of keys) storage.setItem(key, settingSample(key, space)); };

/** 改一条记录：换文字、换图、换掉里面的文件，去掉一个字段，多出一个字段。主键不动。 */
async function changed(table: string, row: any) {
    if (table === 'custom_apps') return { ...row, disabled: !row.disabled, code: '改过' };
    if (table === 'memory_vectors') return { ...row, vector: [9, 9] };
    if (table === 'memory_links') return { ...row, weight: 0.5 };
    if (table === 'custom_app_data') return { ...row, value: '"改过"' };
    if (table === 'assets') return { ...row, data: row.data?.blob ? { ...row.data, blob: new Blob(['改过'], { type: 'audio/mpeg' }) } : row.data?.version ? { version: 1, items: [] } : Array.isArray(row.data) ? [] : '改过' };
    const { nested, works, ...rest } = row;
    return { ...rest, extra: '多出的字段', text: '改过', ...('content' in row && { content: '改过' }), ...('blob' in row && { blob: new Blob(['改过']) }),
        ...('cover' in row && { cover: inline(), token: await stored() }), ...(row.file instanceof Blob && { file: new Blob(['x'.repeat(row.file.size)], { type: row.file.type }) }) };
}
/** 改一个设置，仍是同一种形状，应用照样读得懂。 */
function changedSetting(value: string): string {
    let parsed: any;
    try { parsed = JSON.parse(value); } catch { return `${value}改`; }
    if (typeof parsed === 'boolean') return String(!parsed);
    if (typeof parsed === 'number') return String(parsed + 1);
    if (Array.isArray(parsed)) return JSON.stringify(parsed.slice(1));
    return parsed && typeof parsed === 'object' ? JSON.stringify({ ...parsed, probe: '改过' }) : `${value}改`;
}

/** 本机存着的设置：没有应用在跑，直接改浏览器的存储。 */
async function editSettings(edit: (settings: Map<string, string | null>) => void) {
    const db = await request(indexedDB.open(LOCAL_DOCUMENT_DB));
    const rows = await request(db.transaction('documents').objectStore('documents').getAll());
    const documents = new Map<string, any>(rows.map(row => [row.key, row]));
    const settings = new Map<string, string | null>([...Array.from({ length: native!.length }, (_, index) => native!.key(index)!).map(key => [key, native!.getItem(key)] as const), ...rows.map(row => [row.key, row.value] as const)]);
    const before = new Map(settings);
    edit(settings);
    const store = db.transaction('documents', 'readwrite').objectStore('documents');
    for (const [key, value] of settings) {
        if (value === before.get(key)) continue;
        // 应用删掉一个收在文档库里的设置时，留一条空记录
        if (documents.has(key)) await request(store.put({ ...documents.get(key), value }));
        else if (value === null) native!.removeItem(key);
        else native!.setItem(key, value);
    }
    db.close();
}

/**
 * 在本机乱改一遍：每张表按 round 轮流改一部分、删一部分、留一部分，再加新的；设置同样。
 * 三轮下来每条记录、每个设置都被改过一次、删过一次。
 */
async function disturb(space: string, round: number) {
    for (const [prefix, db] of await databases(space)) for (const table of Array.from(db.objectStoreNames)) {
        if (SKIPPED_STORES.has(table)) continue;
        const paths = keyPathsOf(db, table), stored = (await readRows(db, table)).filter(row => table !== 'assets' || !LOCAL_ONLY_ASSETS.includes(row.id));
        const added = stored.slice(0, 1).map(row => renamed({ ...row, ...('cover' in row && { cover: inline() }) }, paths[paths.length - 1], 'added'));
        const kept = [];
        for (const [index, row] of stored.entries()) if ((index + round) % 3 !== 2) kept.push((index + round) % 3 ? await changed(prefix + table, row) : row);
        const local = (await readRows(db, table)).filter(row => table === 'assets' && LOCAL_ONLY_ASSETS.includes(row.id));
        await commitSpaceRows(db, { [table]: [...local, ...kept, ...added] }, true);
    }
}
/** 镜像跟着设置走：用户在应用里改设置时，应用随后就会重拍一次。 */
async function refreshMirror(space: string) {
    const db = await openSpaceDB(space), row = await request(db.transaction('assets').objectStore('assets').get('ls_mirror_v1'));
    if (!row) return;
    const data = Object.fromEntries(MIRRORED_KEYS.map(key => [key, native!.getItem(physical(space, key))]).filter(([, value]) => value !== null));
    await commitSpaceRows(db, { assets: [{ ...row, data: { savedAt: Date.now(), data } }] });
}
const readRows = (db: IDBDatabase, table: string) => request(db.transaction(table).objectStore(table).getAll());
const disturbSettings = (spaces: string[], round: number, absent: string[]) => editSettings(settings => {
    for (const [index, key] of [...settings.keys()].sort().entries()) {
        const logical = key.replace(/^sully_space:[^:]+:/, '');
        if (privateLocalExcluded(logical) || KEEP_SETTINGS.has(logical) || settings.get(key) === null || /^sully_(?:user_spaces|active_user_space|space_deletions)_v1$/.test(key)) continue;
        if ((index + round) % 3) settings.set(key, (index + round) % 3 === 1 ? changedSetting(settings.get(key)!) : null);
    }
    for (const space of spaces) for (const key of [...absent, 'sullyos_added_later']) settings.set(physical(space, key), settingSample(key, space));
});
/** 改了会让测试自己打不开应用，或立刻退回别处的设置：首次启动确认。 */
const KEEP_SETTINGS = new Set(['sullyos_disclaimer_accepted']);

async function wipe() {
    Object.defineProperty(window, 'localStorage', { configurable: true, value: native });
    native!.clear();
    for (const { name } of await indexedDB.databases()) {
        const db = await request(indexedDB.open(name!));
        for (const table of Array.from(db.objectStoreNames)) await request(db.transaction(table, 'readwrite').objectStore(table).clear());
        db.close();
    }
}

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    // 按断网跑：应用启动后的后台请求（如彼方信号坠落处补回归属）回来时会改自己的重试记录，回得慢就落在导出和核对之间
    const fetchLocal = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        /^https?:/.test(input instanceof Request ? input.url : String(input)) ? Promise.reject(new TypeError('测试不联网')) : fetchLocal(input, init));
    await wipe();
}, 60_000);
afterEach(async () => { await wipe(); vi.unstubAllGlobals(); }, 60_000);

/** 每次重开都重新装一遍全部模块，一例要开四五次应用。 */
const SLOW = 400_000;
const users = (ids: string[]) => ids.map((id, index) => ({ id, name: ['甲', '乙'][index] }));
/** 造好数据、打开过一次、导出，记下导出那一刻的样子。round 决定哪一批设置在导出时还不存在。 */
async function prepare(ids: string[], round: number, modes: Mode[], scope: 'current' | 'all' = 'all') {
    // 备份里没有美化作者身份时保留本机的，是登记过的例外（beautyAuthorBackup.test.ts 核对），这里让它一直在包里
    const absent = settingKeys.filter((key, index) => index % 4 === round % 4 && !BEAUTY_AUTHOR_KEYS.includes(key));
    const present = settingKeys.filter(key => !absent.includes(key));
    if (ids.length > 1) native!.setItem('sully_user_spaces_v1', JSON.stringify(users(ids)));
    for (const id of ids) { await seed(id); seedSettings(id, present); }
    await restart(ids);
    const packs: Partial<Record<Mode, File>> = {};
    for (const mode of modes) packs[mode] = await pack(mode, scope);
    return { packs: packs as Record<Mode, File>, before: await snapshot(), absent };
}


/** 只在本机这一份备份之外的内容：另一位用户的一切。 */
const belongsTo = (space: string) => (name: string) => name.startsWith(`${space} /`);
/** 待写日记和本机的队列合并：导入不能让已有的重试任务消失，也不能让包里的那些自动对外投递（localDocumentBackup.ts 的 mergeDiaryDrafts）。 */
function mergeDiaries(before: Snapshot, disturbed: Snapshot): Snapshot {
    const merged = new Map(before);
    for (const [name, value] of before) if (name.endsWith(`设置 / ${PENDING_DIARIES}`)) merged.set(name, mergeDiaryDrafts(value, disturbed.get(name) ?? null));
    for (const [name, value] of disturbed) if (name.endsWith(`设置 / ${PENDING_DIARIES}`) && !before.has(name)) merged.set(name, value);
    return merged;
}

/**
 * 文字备份不动本机的媒体：同一条记录里换过的图和文件留着，整行就是一张图、一段音频的应用数据和协同附件即使包里没有也留着。
 * 本身就是图片素材的记录和相册，本机多出来的也留着。样本里会被换掉的是 cover、token、file 三处和歌曲的内容（changed）。
 */
function withLocalMedia(before: Snapshot, disturbed: Snapshot): Snapshot {
    const kept = new Map(before);
    for (const [name, value] of disturbed) {
        const [, table] = name.split(' / ');
        if (table === '设置' && isBackupImage(value)) kept.set(name, value); // 整项就是一张图，如看板图
        if (name.endsWith(' / 设置 / os_theme') && before.has(name)) { // 桌面上后来加的图片贴纸
            const saved = JSON.parse(before.get(name)!), packed = saved.desktopDecorations ?? [];
            const added = (JSON.parse(value).desktopDecorations ?? []).filter((item: any) => item.type === 'image' && !packed.some((other: any) => other.id === item.id));
            if (added.length) kept.set(name, JSON.stringify({ ...saved, desktopDecorations: [...added, ...packed] }));
        }
        if (name.startsWith('图片 / ') || table === '设置') continue;
        const local = JSON.parse(value), saved = before.has(name) ? JSON.parse(before.get(name)!) : undefined;
        if (table === 'collab_assets' || !saved && (table === 'assets' ? isMediaAsset(local) : MATERIAL_STORES.has(table) || table === 'gallery')) kept.set(name, value);
        else if (table === 'assets' && saved?.data?.blob && local.data?.blob) kept.set(name, JSON.stringify({ ...saved, data: { ...saved.data, blob: local.data.blob } }));
        else if (saved && 'cover' in saved && 'cover' in local) kept.set(name, JSON.stringify({ ...saved, cover: local.cover, token: local.token, file: local.file }));
    }
    return kept;
}

async function disturbAll(ids: string[], round: number, absent: string[]) {
    for (const id of ids) await disturb(id, round);
    await disturbSettings(ids, round, absent);
    for (const id of ids) await refreshMirror(id);
    return snapshot();
}

describe.each([[['default']], [['default', OTHER]]])('整合包，本机用户 %j', ids => {
    it.each([0, 1, 2])('改、删、加之后恢复，与导出时完全一致，重开后也一样（第 %i 轮）', async round => {
        const { packs, before, absent } = await prepare(ids, round, ['full']);
        const disturbed = await disturbAll(ids, round, absent);
        // 确认真的改乱了：每张表、大半设置都不同
        expect(differences(before, disturbed).length).toBeGreaterThan(before.size / 3);
        const expected = mergeDiaries(before, disturbed);
        await restore(packs.full);
        expect(differences(expected, await snapshot()), '恢复后').toEqual([]);
        await restart(ids);
        expect(differences(expected, await snapshot()), '重开后').toEqual([]);
    }, SLOW);
});

it('只带当前用户的整合包：当前用户回到导出时，不在包里的用户完全不变', async () => {
    const ids = ['default', OTHER];
    const { packs, before, absent } = await prepare(ids, 1, ['full'], 'current');
    const disturbed = await disturbAll(ids, 1, absent);
    const expected = mergeDiaries(before, disturbed);
    await restore(packs.full);
    for (const step of ['恢复后', '重开后']) {
        const now = await snapshot();
        expect(differences(expected, now, belongsTo('default')), step).toEqual([]);
        expect(differences(disturbed, now, belongsTo(OTHER)), step).toEqual([]);
        // 共用设置也属于包外的用户：包里有的换回来，包里没有的留着
        expect(differences(expected, now, belongsTo('共用')).filter(line => !line.startsWith('多出')), step).toEqual([]);
        expect(differences(disturbed, now, belongsTo('共用')).filter(line => line.startsWith('缺少')), step).toEqual([]);
        await restart();
    }
}, SLOW);

it('导出之后新建的用户不在包里，恢复后完全不变', async () => {
    const { packs, before, absent } = await prepare(['default'], 2, ['full']);
    native!.setItem('sully_user_spaces_v1', JSON.stringify(users(['default', OTHER])));
    await seed(OTHER); seedSettings(OTHER, settingKeys.filter(key => !isSharedSpaceKey(key)));
    await restart();
    const disturbed = await disturbAll(['default'], 2, absent);
    await restore(packs.full);
    const expected = mergeDiaries(before, disturbed), now = await snapshot();
    expect(differences(expected, now, belongsTo('default'))).toEqual([]);
    expect(differences(disturbed, now, belongsTo(OTHER))).toEqual([]);
}, SLOW);

describe.each([[['default']], [['default', OTHER]]])('文字包加媒体包，本机用户 %j', ids => {
    it('先后恢复到空设备，与整合包一致', async () => {
        const { packs, before } = await prepare(ids, 0, ['text_only', 'media_only', 'full']);
        await wipe();
        await restore(packs.full); await restart(ids);
        const full = await snapshot();
        await wipe();
        await restore(packs.text_only); await restart(ids);
        await restore(packs.media_only); await restart(ids);
        const parts = await snapshot();
        expect(differences(full, parts)).toEqual([]);
        expect(differences(mergeDiaries(before, new Map()), parts)).toEqual([]);
    }, SLOW);

    it('先后恢复到改乱过的本机：文字与整合包一致，本机现有的图片和文件不动', async () => {
        const { packs, before, absent } = await prepare(ids, 0, ['text_only', 'media_only']);
        const disturbed = await disturbAll(ids, 0, absent);
        await restore(packs.text_only); await restart(ids);
        await restore(packs.media_only); await restart(ids);
        const now = await snapshot(), expected = withLocalMedia(mergeDiaries(before, disturbed), disturbed);
        const picture = (name: string) => name.startsWith('图片 / ');
        expect(differences(expected, now, name => !picture(name))).toEqual([]);
        // 用得到的图片都有内容；样本设置里有几张图恢复之前就没有内容
        expect([...now].filter(([name, value]) => picture(name) && value === '没有内容' && before.get(name) !== value && disturbed.get(name) !== value)).toEqual([]);
    }, SLOW);
});

it('正文恰好是 JSON 时逐字保留：缩进、换行、长数字和重复的键都不改写', async () => {
    const text = '{\n    "name": "设定",\n    "id": 12345678901234567890,\n    "ratio": 1.0,\n    "name": "后一个"\n}';
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, {
        characters: [{ id: 'char-json', name: '角色', memories: [], systemPrompt: text }],
        messages: [{ id: 1, charId: 'char-json', role: 'user', type: 'text', timestamp: 1, content: text }],
        worldbooks: [{ id: 'book', title: '世界书', content: text }],
        diaries: [{ id: 'diary', charId: 'char-json', date: '2026-01-01', content: text }],
    });
    native!.setItem('sullyos_probe_setting_v1', text);
    await restart();
    const full = await pack('full', 'all'), before = await snapshot();
    await wipe();
    await restore(full);
    expect(differences(before, await snapshot())).toEqual([]);
});

it('正文是 JSON 又夹着图片时，只动图片那几处，其余逐字保留', async () => {
    const image = 'data:image/png;base64,' + btoa('夹在 JSON 里的图'.length + 'x'), text = '{\n    "id": 12345678901234567890,\n    "ratio": 1.0,\n    "cover": "' + image + '",\n    "name": "一", "name": "二"\n}';
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [{ id: 'char-json', name: '角色', memories: [], systemPrompt: text }], worldbooks: [{ id: 'book', title: '世界书', content: text }] });
    await restart();
    const full = await pack('full', 'all'), only = await pack('text_only', 'all'), media = await pack('media_only', 'all'), before = await snapshot();
    for (const files of [[full], [only, media]]) {
        await wipe();
        for (const file of files) await restore(file);
        expect(differences(before, await snapshot())).toEqual([]);
    }
});

it('角色编号已经更换的媒体包：新设备上迁入独立用户之后再导入，停下说明原因，本机什么都不变', async () => {
    await seed('default');
    await restart();
    const text = await pack('text_only', 'all'), media = await pack('media_only', 'all');
    // 新设备：默认用户只有内置角色，备份迁入成另一位用户
    await wipe();
    await restart();
    await withApp(os => os.importSystem(text, { asNewUsers: true }), true);
    await restart([native!.getItem('sully_active_user_space_v1')!]);
    const before = await snapshot();
    await withApp(async os => { await expect(os.importSystem(media, { confirmRestore: () => true })).rejects.toThrow('角色编号已更换'); });
    expect(differences(before, await snapshot())).toEqual([]);
}, SLOW);

describe('单独存放、另走一条路进包的设置同样按快照恢复', () => {
    const LOCATION = 'os_user_location_privacy_v1';
    const place = (name: string) => JSON.stringify({ enabled: true, provider: 'basic', regions: [{ id: 'r', name, latitude: 30, longitude: 120, radiusKm: 1 }] });
    const location = () => native!.getItem(LOCATION) ?? readDocument(LOCATION);
    const readDocument = async (key: string) => (await readDatabase(LOCAL_DOCUMENT_DB)).documents.find(([, row]) => row.key === key)?.[1].value ?? null;

    it('真实定位设置：导出时的内容回来', async () => {
        native!.setItem(LOCATION, place('导出时'));
        await restart();
        const before = await location(), full = await pack('full', 'all');
        await withApp(async () => { localStorage.setItem(LOCATION, place('后来改的')); });
        await restore(full);
        expect(JSON.parse((await location())!)).toEqual(JSON.parse(before!));
    }, SLOW);

    it('真实定位设置：导出时没有的，恢复后清掉', async () => {
        await restart();
        const full = await pack('full', 'all');
        await withApp(async () => { localStorage.setItem(LOCATION, place('后来加的')); });
        await restore(full);
        expect(await location()).toBeNull();
    }, SLOW);

    it('主动消息的开关：回到导出时的样子，导出时没有的清掉', async () => {
        const config = async () => (await import('./activeMsgStore')).ActiveMsgStore;
        const switches = () => withApp(async () => { const { instantChatEnabled, cloudGen } = await (await config()).getGlobalConfig(); return { instantChatEnabled, cloudGen }; });
        await withApp(async () => { await (await config()).saveGlobalConfig({ workerUrl: 'https://worker.example.test', instantChatEnabled: false }); });
        const before = await switches(), full = await pack('full', 'all');
        await withApp(async () => { await (await config()).saveGlobalConfig({ instantChatEnabled: true, cloudGen: { dream: { enabled: false, notify: false } } as any }); });
        await restore(full);
        expect(await switches()).toEqual(before);
    }, SLOW);
});
