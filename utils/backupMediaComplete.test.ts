// @vitest-environment jsdom
// 不变量：文字备份加媒体备份先后恢复，图片与原记录相同；媒体备份只填空位，不动本机后来的改动。
// 库里每一张表都跑，加表、加图片字段不用改这里。
// 确实不该带的表写进 backupImagePatch.ts 的 IMAGE_PATCH_EXEMPT，并写明理由。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { openCollaborationSpace } from '../features/collaboration/store';
import { collectBlobRefs } from './backupBlobs';
import { IMAGE_PATCH_EXEMPT, IMAGE_PATCH_IDENTITY, isImagePatchStore, pickImages } from './backupImagePatch';
import { openBackupZip } from './backupZipReader';
import { getBlobForRef } from './blobRef';
import { openSpaceDB } from './db';
import { putSharedImage } from './spaceAssets';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow, readSpaceStore } from './userSpaceData';
import { createSpaceStorage, saveUserSpaces } from './userSpaces';
import { createFishingMarketState } from './vrWorld/fishingMarket';
import { MARKET_RECORD_ID } from './vrWorld/marketStore';

type Mode = 'text_only' | 'media_only' | 'full';
/** 三种格式各走一遍；多用户另测非当前用户的空间。 */
const FORMATS = ['单用户', '多用户', '多用户的另一位用户'] as const;
type Format = typeof FORMATS[number];

let serial = 0;
const inline = () => `data:image/png;base64,${btoa(`图片`.length + `inline-${++serial}`)}`;
const stored = () => putSharedImage(new Blob([`stored-${++serial}`], { type: 'image/png' }));

/** 各种位置各放一张图：对象里、带 id 的数组里、纯图片数组里、内嵌 JSON 里、正文中间。 */
const pictures = async () => ({
    cover: inline(), token: await stored(),
    nested: { deeper: { image: await stored(), inline: inline(), caption: '说明' } },
    list: [{ id: 'a', image: inline() }, { id: 'b', image: '' }, { id: 'c', image: await stored(), note: '备注' }],
    plain: [inline(), '普通文字', await stored()],
    json: JSON.stringify({ photo: await stored(), items: [{ id: 1, photo: inline() }] }),
    text: `正文里夹着 <img src="${await stored()}"> 的一段`,
});

/** 只有对形状有要求的表才在这里写明，其余的表用通用样本。 */
const SHAPES: Record<string, () => Promise<any[]>> = {
    messages: async () => [{ id: 7, charId: 'probe', role: 'assistant', type: 'vr_card', timestamp: 7, content: JSON.stringify({ charAvatar: await stored() }), metadata: await pictures() }],
    // 应用数据表按编号分流，每一类放一行：活动记录、咨询记录、聊天收藏、界面设置，以及文字包不带的素材。
    assets: async () => [
        { id: 'home_visits_v1', data: JSON.stringify(await pictures()) },
        { id: 'sully-11-history-v1', data: [{ id: 'h', role: 'user', text: '附图', attachment: { kind: 'image', name: '图', url: inline() } }] },
        { id: 'content_favorites_index_v1', data: { version: 1, items: [{ id: 'f', snapshot: await pictures() }] } },
        { id: 'appearance_preset_probe', data: JSON.stringify({ id: 'probe', name: '预设', createdAt: 1, theme: await pictures() }) },
        { id: 'icon_probe', data: await stored() }, { id: 'spark_user_bg', data: await stored() },
        { id: 'spark_social_profile', data: JSON.stringify({ name: '我', avatar: await stored() }) },
        { id: 'room_custom_assets_list', data: JSON.stringify([{ id: 'r', name: '素材', image: await stored(), visibility: 'public' }]) },
        { id: 'probe_picture', data: await stored() },
    ],
    vr_settings: async () => [{ id: 'probe', ...await pictures() },
        { id: MARKET_RECORD_ID, raw: JSON.stringify({ ...createFishingMarketState(17), probe: await pictures() }) }],
    user_profile: async () => [{ id: 'me', name: '小明', ...await pictures() }],
    life_sim: async () => [{ id: 'main', ...await pictures() }],
    vr_music: async () => [{ id: 'state', ...await pictures() }],
    vr_guestbook: async () => [{ id: 'board', ...await pictures() }],
    bank_data: async () => [{ id: 'main_state', ...await pictures() }, { id: 'dollhouse_state', data: await pictures() }],
    collab_settings: async () => [{ id: 'main', ...await pictures() }],
};

/** 真的启动一次应用再做事：启动时会读出、整理并写回一部分记录和设置，补图要经得起这一步。 */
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
const restart = () => withApp(async () => undefined);

const spaceOf = (format: Format) => format === '多用户的另一位用户' ? 'u_probe' : 'default';
async function databases(space: string): Promise<Array<[prefix: string, db: IDBDatabase]>> {
    return [['', await openSpaceDB(space)], ['collab_', await openCollaborationSpace(space)]];
}
async function wipe() {
    localStorage.clear();
    for (const space of ['default', 'u_probe']) for (const [, db] of await databases(space)) {
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    }
}
const useCatalog = (format: Format) => {
    if (format !== '单用户') saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_probe', name: '乙' }]);
};
async function transfer(format: Format) {
    if (format === '单用户') {
        return {
            pack: (mode: Mode) => withApp(async os => new File([await os.exportSystem(mode)], `${mode}.zip`)),
            restore: (file: File) => withApp(os => os.importSystem(file)),
        };
    }
    return {
        pack: async (mode: Mode) => new File([await exportUserSpaces(mode, 'all')], `${mode}.zip`),
        restore: async (file: File) => {
            const zip = await openBackupZip(file);
            await importUserSpaces(zip).finally(() => zip.close());
        },
    };
}

type Seeded = { store: string; db: IDBDatabase; table: string; key: IDBValidKey; row: any; /** 供「删掉的记录」用例使用的那条的主键首段 */ dropped?: IDBValidKey };
/** 给库里实际存在的每一张表放样本。 */
async function seedEveryTable(space: string, withDropped = false): Promise<Seeded[]> {
    const seeded: Seeded[] = [];
    for (const [prefix, db] of await databases(space)) for (const table of Array.from(db.objectStoreNames)) {
        const store = prefix + table;
        if (!isImagePatchStore(store)) continue;
        const { keyPath } = db.transaction(table).objectStore(table);
        const paths = Array.isArray(keyPath) ? keyPath : [String(keyPath)];
        const rows = await SHAPES[store]?.() ?? [{ ...Object.fromEntries(paths.map(path => [path, 'probe'])), ...await pictures() }];
        // 单条的状态表（life_sim 之类）没有第二条记录，其余的多放一条。
        const extra = withDropped && (!SHAPES[store] || store === 'messages') ? { ...rows[0], ...await pictures(), [paths[0]]: store === 'messages' ? 8 : 'dropped' } : undefined;
        if (extra) rows.push(extra);
        await commitSpaceRows(db, { [table]: rows }, true);
        for (const row of rows) seeded.push({ store, db, table, key: Array.isArray(keyPath) ? paths.map(path => row[path]) : row[paths[0]], row, dropped: extra?.[paths[0]] });
    }
    return seeded;
}

/** 与原记录比图片：位置和值都相同，引用的文件也真的在。返回对不上的表，一次看全。 */
async function mismatches(seeded: Seeded[], bytes: Map<string, string>) {
    const failed: string[] = [];
    for (const { store, db, table, key, row } of seeded) {
        const restored = await readSpaceRow(db, table, key);
        const same = JSON.stringify(sorted(pickImages(restored))) === JSON.stringify(sorted(pickImages(row)));
        const refs = new Set<string>();
        collectBlobRefs(JSON.stringify(row), refs);
        const files = await Promise.all([...refs].map(async ref => (await (await getBlobForRef(ref))?.text()) === bytes.get(ref)));
        if (!same || !JSON.stringify(restored).includes('正文里夹着') && 'text' in row || files.includes(false)) {
            failed.push(`${store}（${restored === undefined ? '记录没有恢复' : same ? '引用的文件缺失' : '图片不同'}）`);
        }
    }
    return failed;
}
/** 恢复只保证内容，不保证键的先后。内嵌 JSON 已由 pickImages 拆开。 */
const sorted = (value: any): any => Array.isArray(value) ? value.map(sorted)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
async function readFiles(value: unknown) {
    const refs = new Set<string>();
    collectBlobRefs(JSON.stringify(value), refs);
    return new Map(await Promise.all([...refs].map(async ref => [ref, await (await getBlobForRef(ref))!.text()] as const)));
}

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined });
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    await wipe();
});
afterEach(async () => {
    await wipe();
    vi.unstubAllGlobals();
});

describe.each(FORMATS)('%s', format => {
    it('每一张表的图片都能由文字备份加媒体备份恢复', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const seeded = await seedEveryTable(spaceOf(format));
        const bytes = await readFiles(seeded.map(item => item.row));
        const text = await pack('text_only'), media = await pack('media_only'), full = await pack('full');
        for (const files of [[text, media], [full]]) {
            await wipe();
            useCatalog(format);
            for (const file of files) { await restore(file); await restart(); }
            expect(await mismatches(seeded, bytes), files.length === 1 ? '整合备份' : '文字加媒体').toEqual([]);
        }
    });

    it('每一张表都只填空位：换过的图、改过的文字、新增和删除的记录恢复媒体备份后都不变', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const seeded = await seedEveryTable(spaceOf(format), true);
        const text = await pack('text_only'), media = await pack('media_only');
        await wipe();
        useCatalog(format);
        await restore(text);
        await restart();
        // 每个空位换上新图，每段说明改掉；另加一条图片空着的记录；带 dropped 的那条删掉。
        const json = (text: string) => { try { return /^\s*[\[{]/.test(text) && JSON.parse(text); } catch { return undefined; } };
        const changed = (value: any): any => typeof value === 'string'
            ? value === '' ? inline() : json(value) ? JSON.stringify(changed(json(value))) : value.replace('说明', '改过的说明')
            : Array.isArray(value) ? value.map(changed)
            : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, changed(item)])) : value;
        const tables = new Map(seeded.map(item => [item.store, item]));
        for (const { store, db, table, dropped } of tables.values()) {
            const { keyPath } = db.transaction(table).objectStore(table), [first] = Array.isArray(keyPath) ? keyPath : [String(keyPath)];
            const rows = (await readSpaceStore(db, table)).filter(row => !dropped || row[first] !== dropped);
            const added = rows.length ? [{ ...rows[0], [first]: typeof rows[0][first] === 'number' ? 99 : 'added' }] : [];
            await commitSpaceRows(db, { [table]: [...rows.map(changed), ...added] }, true);
        }
        await restart();
        const snapshot = async () => Object.fromEntries(await Promise.all([...tables.values()].map(async ({ store, db, table }) =>
            // 本机设置的镜像由应用定时写；单用户文字备份不带素材行，缺的由媒体备份补上。
            [store, (await readSpaceStore(db, table)).filter(row => row.id !== 'ls_mirror_v1' && row.id !== 'probe_picture').map(sorted)] as const)));
        const before = await snapshot();
        await restore(media);
        const after = await snapshot();
        for (const store of Object.keys(before)) expect(after[store], store).toEqual(before[store]);
    });

    it('本地设置里的图片同样能恢复', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const storage = () => createSpaceStorage(localStorage, spaceOf(format));
        const saved: Record<string, any> = {
            vr_sar_simulations_v1: { version: 1, records: [{ id: 'sim', ...await pictures() }] },
            sullyos_probe_setting_v1: await pictures(),
        };
        const bytes = await readFiles(saved);
        for (const [key, value] of Object.entries(saved)) storage().setItem(key, JSON.stringify(value));
        const text = await pack('text_only'), media = await pack('media_only');
        await wipe();
        useCatalog(format);
        await restore(text);
        await restore(media);
        for (const [key, value] of Object.entries(saved)) expect(JSON.parse(storage().getItem(key)!), key).toEqual(value);
        for (const [ref, content] of bytes) expect(await (await getBlobForRef(ref))?.text()).toBe(content);
    });

    it('壁纸、锁屏、贴纸和组件图：启动过一次仍能补回，换过的不动', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const db = await openSpaceDB(spaceOf(format)), storage = () => createSpaceStorage(localStorage, spaceOf(format));
        const [wallpaper, lock, sticker, widget, photo] = [await stored(), await stored(), await stored(), await stored(), await stored()];
        const settings = { desktopVariant: 'paper', launcherWidgets: { tl: widget }, launcherWidgetInstances: { 'widget:photo#a': { config: { image: photo } } },
            desktopDecorations: [{ id: 'd', type: 'image', content: sticker, x: 1, y: 2, scale: 1, rotation: 0, opacity: 1, zIndex: 1 }] };
        const theme = () => JSON.parse(storage().getItem('os_theme')!);
        const row = async (id: string) => (await readSpaceRow(db, 'assets', id))?.data;
        await commitSpaceRows(db, { assets: [{ id: 'wallpaper', data: wallpaper }, { id: 'lock_wallpaper', data: lock }, { id: 'widget_tl', data: widget }] });
        storage().setItem('os_theme', JSON.stringify({ ...settings, wallpaper: '' }));
        const bytes = await readFiles([settings, wallpaper, lock]);
        const text = await pack('text_only'), media = await pack('media_only');
        const afterText = async () => { await wipe(); useCatalog(format); await restore(text); await restart(); };

        await afterText();
        await restore(media);
        expect([await row('wallpaper'), await row('lock_wallpaper'), await row('widget_tl')]).toEqual([wallpaper, lock, widget]);
        expect(theme()).toMatchObject(settings);
        for (const [ref, content] of bytes) expect(await (await getBlobForRef(ref))?.text()).toBe(content);

        await afterText();
        const changed = await stored();
        await commitSpaceRows(db, { assets: [{ id: 'lock_wallpaper', data: changed }] });
        await new Promise<void>(resolve => { const tx = db.transaction('assets', 'readwrite'); tx.objectStore('assets').delete('wallpaper'); tx.oncomplete = () => resolve(); });
        storage().setItem('os_theme', JSON.stringify({ ...theme(), hue: 7, wallpaper: 'https://example.test/a.png', lockWallpaper: '', launcherWidgets: { tl: changed } }));
        await restore(media);
        expect([await row('wallpaper'), await row('lock_wallpaper')]).toEqual([undefined, changed]);
        expect(theme()).toMatchObject({ hue: 7, wallpaper: 'https://example.test/a.png', launcherWidgets: { tl: changed } });
    });

    it('只填空着的位置：换过的图、改过的文字和已删除的记录都不动', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const db = await openSpaceDB(spaceOf(format));
        const [kept, dropped] = [{ id: 'kept', name: '旧名', ...await pictures() }, { id: 'dropped', name: '删掉的群', ...await pictures() }];
        await commitSpaceRows(db, { groups: [kept, dropped] });
        const text = await pack('text_only'), media = await pack('media_only');
        await wipe();
        useCatalog(format);
        await restore(text);
        const changed = inline();
        const local = await readSpaceRow(db, 'groups', 'kept');
        // 元素换了顺序，按 id 找回原来的位置；第一张图已经换过；多出来的元素保持空白。
        await commitSpaceRows(db, { groups: [{ ...local, name: '新名', cover: changed, list: [local.list[2], { id: 'new', image: '' }, local.list[0]] }] }, true);
        await restore(media);
        expect(await readSpaceRow(db, 'groups', 'dropped')).toBeUndefined();
        expect(await readSpaceRow(db, 'groups', 'kept')).toEqual({ ...kept, name: '新名', cover: changed, list: [kept.list[2], { id: 'new', image: '' }, kept.list[0]] });
    });

    it('编号被另一条消息重用时不填', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const db = await openSpaceDB(spaceOf(format));
        const message = { id: 9, charId: 'one', role: 'user', type: 'text', timestamp: 9, content: '原消息', metadata: { photo: inline() } };
        await commitSpaceRows(db, { messages: [message] });
        const media = await pack('media_only');
        const other = { ...message, timestamp: 10, content: '另一条', metadata: { photo: '' } };
        await commitSpaceRows(db, { messages: [other] }, true);
        await restore(media);
        expect(await readSpaceRow(db, 'messages', 9)).toEqual(other);
    });
});

it('单用户时导出的文字备份，与增加用户后导出的媒体备份可以配合使用', async () => {
    const [single, multiple] = [await transfer('单用户'), await transfer('多用户')];
    const seeded = await seedEveryTable('default');
    const bytes = await readFiles(seeded.map(item => item.row));
    const text = await single.pack('text_only');
    useCatalog('多用户');
    const media = await multiple.pack('media_only');
    await wipe();
    await single.restore(text);
    useCatalog('多用户');
    await multiple.restore(media);
    expect(await mismatches(seeded, bytes)).toEqual([]);
});

it('没有补丁的旧媒体备份照旧能恢复', async () => {
    const avatar = inline(), character = { id: 'probe', name: '角色', avatar, sprites: { normal: inline() } };
    const db = await openSpaceDB('default');
    const withoutPatches = async (file: File) => {
        const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary'));
        const rewrite = async (name: string, change: (value: any) => void) => {
            if (!zip.file(name)) return;
            const value = JSON.parse(await zip.file(name)!.async('string'));
            change(value);
            zip.file(name, JSON.stringify(value));
        };
        await rewrite('user-spaces.json', manifest => manifest.spaces.forEach((space: any) => { expect(space.imagePatches).toBeDefined(); delete space.imagePatches; }));
        await rewrite('manifest.json', manifest => { expect(manifest.stores.imagePatches.count).toBeGreaterThan(0); delete manifest.stores.imagePatches; });
        await rewrite('metadata.json', data => { delete data.localImagePatches; });
        return new File([await zip.generateAsync({ type: 'uint8array' })], file.name);
    };
    for (const format of ['单用户', '多用户'] as const) {
        await wipe();
        useCatalog(format);
        await commitSpaceRows(db, { characters: [character] });
        const { pack, restore } = await transfer(format);
        const old = await withoutPatches(await pack('media_only'));
        await commitSpaceRows(db, { characters: [{ ...character, avatar: '', sprites: { normal: '' } }] });
        await restore(old);
        expect(await readSpaceRow(db, 'characters', 'probe'), format).toMatchObject(character);
    }
});

it('豁免的表都写了理由且确实存在，自增编号的表都登记了核对字段', async () => {
    const stores = new Map<string, IDBObjectStore>();
    for (const [prefix, db] of await databases('default')) for (const table of Array.from(db.objectStoreNames)) stores.set(prefix + table, db.transaction(table).objectStore(table));
    for (const [store, reason] of Object.entries(IMAGE_PATCH_EXEMPT)) {
        expect(stores.has(store), store).toBe(true);
        expect(reason.trim(), store).not.toBe('');
    }
    const reused = [...stores].filter(([name, store]) => store.autoIncrement && isImagePatchStore(name)).map(([name]) => name);
    expect(reused.filter(name => !IMAGE_PATCH_IDENTITY[name])).toEqual([]);
});
