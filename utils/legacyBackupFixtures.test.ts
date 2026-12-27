// @vitest-environment jsdom
// 旧单用户格式的固定样本：应用只读不写这种格式，样本造不出新的，恢复路径靠它们守着。
// test/fixtures/legacy-backups/ 里的四份包由最后一个还会写单用户格式的版本真实导出，内容是虚构的：库里每一张表各放几条，
// 每个会随备份走的设置各一项。source.json 是导出那一刻的本机，二进制记成 { $blob, type }，图片池按编号列出。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { openCollaborationSpace } from '../features/collaboration/store';
import { collectBlobRefs } from './backupBlobs';
import { stripBackupImages } from './backupExport';
import { MATERIAL_STORES } from './backupMediaAssets';
import { LOCAL_SECRET_KEYS } from './backupSecrets';
import { DB, openSpaceDB } from './db';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { privateLocalExcluded } from './userSpaceBackup';
import { VECTOR_COMPACT_SCAN_KEY } from './memoryPalace/db';

const SAMPLES = 'test/fixtures/legacy-backups/';
type Source = { tables: Record<string, any[]>; local: Record<string, string>; blobs: Record<string, any> };

/** 应用自己写的状态：启动记号、用户目录、共用设置里按用户分开存的那一半（空的）。 */
const APP_STATE = new Set(['os_first_use_memory_guide_v1', 'sullyos_emotion_api_migrated_v1', 'signal_ownership_recovery', 'sully_user_spaces_v1', 'sully_active_user_space_v1',
    'space_selection:aetheros.mcp.servers', 'space_selection:os_realtime_config']);

async function withApp<T>(work: (os: ReturnType<typeof useOS>) => Promise<T>): Promise<T> {
    let os: ReturnType<typeof useOS> | undefined;
    function Capture() { os = useOS(); return null; }
    const root = createRoot(document.createElement('div'));
    root.render(createElement(OSProvider, { children: createElement(Capture) }));
    try {
        await vi.waitFor(() => expect(os?.isDataLoaded).toBe(true), { timeout: 30_000, interval: 10 });
        return await work(os!);
    } finally { root.unmount(); }
}
const databases = async (): Promise<Array<[string, IDBDatabase]>> => [['', await openSpaceDB('default')], ['collab_', await openCollaborationSpace('default')]];
async function wipe() {
    localStorage.clear();
    localStorage.setItem(VECTOR_COMPACT_SCAN_KEY, String(Date.now())); // 不让启动后的后台整理改写向量
    for (const [, db] of await databases()) await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
}
async function plain(value: any): Promise<any> {
    if (value instanceof Blob) return { $blob: await value.text(), type: value.type };
    if (ArrayBuffer.isView(value)) return Array.from(new Float32Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))); // 只有记忆向量
    if (Array.isArray(value)) return Promise.all(value.map(plain));
    return value && typeof value === 'object' ? Object.fromEntries(await Promise.all(Object.keys(value).sort().filter(key => value[key] !== undefined).map(async key => [key, await plain(value[key])]))) : value;
}
/** 本机现在的样子。 */
async function snapshot(): Promise<Source> {
    const tables: Source['tables'] = {}, refs = new Set<string>();
    for (const [prefix, db] of await databases()) for (const table of Array.from(db.objectStoreNames)) {
        if (table === 'blob_assets' || table === 'api_call_log') continue;
        const rows = (await readSpaceStore(db, table)).filter(row => row.id !== 'ls_mirror_v1' && row.id !== 'user_spaces_catalog_v1' && !String(row.id).startsWith('mp_hwm_'));
        if (rows.length) tables[prefix + table] = await plain(rows);
    }
    const local = Object.fromEntries(Object.keys(localStorage).filter(key => !privateLocalExcluded(key) && !APP_STATE.has(key)).sort().map(key => [key, localStorage.getItem(key)!]));
    collectBlobRefs(JSON.stringify([tables, local]), refs);
    const blobs = Object.fromEntries(await Promise.all([...refs].sort().map(async ref => [ref, await plain(await DB.getBlobAsset(ref.slice(8)))] as const)));
    return { tables, local, blobs };
}
beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    vi.stubGlobal('FileReader', undefined);
    await wipe();
});
afterEach(async () => { await wipe(); vi.unstubAllGlobals(); });



const source: Source = JSON.parse(readFileSync(SAMPLES + 'source.json', 'utf8'));
/** 样本里带着自填的后端地址，按「连接后端」恢复才与导出时完全一致。 */
const CONNECT = { confirmBackendRestore: () => true };
const restore = (name: string) => withApp(os => os.importSystem(new File([readFileSync(`${SAMPLES}${name}.zip`)], `${name}.zip`), CONNECT));
/** 对不上的表和设置键，一次看全。view 把两边整理成可比的样子。 */
const mismatches = (now: Source, view: (value: any, name: string) => any = value => value) => (['tables', 'local', 'blobs'] as const).flatMap(part =>
    [...new Set([...Object.keys(source[part]), ...Object.keys(now[part])])]
        .filter(name => JSON.stringify(view(source[part][name], name)) !== JSON.stringify(view(now[part][name], name)))
        .map(name => `${part}/${name}`));

/** 样本里的密钥都以 SECRET- 开头。整个值都是密钥的设置不写进包里，恢复后不存在或为空。 */
const withoutSecrets = (value: any, name: string) => LOCAL_SECRET_KEYS[name] === 'whole' ? '' : value && JSON.stringify(value).replace(/SECRET-[\w-]+/g, '');

it('整合包恢复后与导出时完全一致', async () => {
    await restore('full');
    expect(mismatches(await snapshot())).toEqual([]);
});

it('不含密钥的整合包：只有密钥空着，其余与导出时一致', async () => {
    await restore('full-without-keys');
    const now = await snapshot();
    expect(JSON.stringify(source)).toContain('SECRET-');
    expect(JSON.stringify(now)).not.toContain('SECRET-');
    expect(mismatches(now, withoutSecrets)).toEqual([]);
});

const AUTHOR = 'sully-beauty-author-identity-v1';
it('文字包恢复正文和设置、图片空着，再恢复媒体包后与导出时一致', async () => {
    await restore('text');
    const text = await snapshot();
    expect(Object.values(text.blobs).every(blob => blob === null)).toBe(true); // 夹在正文里的令牌留着
    // 美化作者身份只在整合包里；附件和歌曲不进文字包；通话截图改记已过期
    const strip = (value: any, name: string) => name === AUTHOR ? undefined : name === 'collab_assets' || name.startsWith('blobref:') ? null
        : JSON.stringify(stripBackupImages(name === 'assets' ? value.filter((row: any) => row.id !== 'ace_step_song_probe') : value))?.replace('"cameraSnapshotExpired":true', '"cameraSnapshotRef":""');
    expect(mismatches(text, strip)).toEqual([]);
    expect(text.tables.messages[2].metadata).toEqual({ source: 'call', cameraSnapshotExpired: true });
    await restore('media');
    expect(mismatches(await snapshot(), (value, name) => name === AUTHOR ? undefined : value)).toEqual([]);
});

it('只恢复媒体包：素材整行补上，正文表不新建', async () => {
    await restore('media');
    const now = await snapshot();
    const added = Object.keys(source.tables).filter(name => source.tables[name].some(row => now.tables[name]?.some(item => JSON.stringify(item) === JSON.stringify(row))));
    expect(added.sort()).toEqual([...MATERIAL_STORES].sort());
    expect(Object.keys(now.local).filter(key => source.local[key] !== undefined && now.local[key] === source.local[key])).toEqual([]);
});

/** 邮局的服务地址与本机不同时，要用户同意连接包里的后端才写。 */
const withoutAddress = (value: any, name: string) => name === 'vr_po_base' ? undefined : value;
it('旧包恢复后再导出、再恢复，每张表和每个设置仍与原来一致', async () => {
    await restore('full');
    // jsdom 读回的字节数组不是同一个类，换成普通数组再导出
    await commitSpaceRows(await openSpaceDB('default'), { memory_vectors: source.tables.memory_vectors }, true);
    const pack = (mode: 'full' | 'text_only' | 'media_only', options?: any) => withApp(async os => new File([await os.exportSystem(mode, options)], `${mode}.zip`));
    const full = await pack('full'), text = await pack('text_only'), media = await pack('media_only'), bare = await pack('full', { includeApiKeys: false });
    for (const files of [[full], [text, media]]) {
        await wipe();
        for (const file of files) await withApp(os => os.importSystem(file, CONNECT));
        expect(mismatches(await snapshot(), withoutAddress), files[0].name).toEqual([]);
    }
    await wipe();
    await withApp(os => os.importSystem(bare, CONNECT));
    const now = await snapshot();
    expect(JSON.stringify(now)).not.toContain('SECRET-');
    expect(mismatches(now, (value, name) => withoutAddress(withoutSecrets(value, name), name))).toEqual([]);
});
