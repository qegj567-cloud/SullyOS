// @vitest-environment jsdom
// 不变量：文字备份加媒体备份先后恢复，图片与原记录相同；媒体备份只填空位，不动本机后来的改动。
// 库里每一张表都跑，加表、加图片字段不用改这里。
// 确实不该带的表写进 backupImagePatch.ts 的 IMAGE_PATCH_EXEMPT，并写明理由。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { createElement } from 'react';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { openCollaborationSpace } from '../features/collaboration/store';
import { collectBlobRefs } from './backupBlobs';
import { MATERIAL_STORES } from './backupMediaAssets';
import { IMAGE_PATCH_EXEMPT, IMAGE_PATCH_IDENTITY, isImagePatchStore, pickImages } from './backupImagePatch';
import { pendingBackupField } from './backupFormat';
import { readRestoreDamagedAssets } from './backupImportPolicy';
import { openBackupZip } from './backupZipReader';
import { sullyIconUpgradeKey } from './builtinAppearanceUpgrade';
import { calibratedDeliveryKey } from './chatDeliveryReceipts';
import { CONTENT_FAVORITES_INDEX_ASSET_ID } from './contentFavorites';
import { DECORATION_STORE, decorationAppliedKey, decorationSlotsKey, originAssets } from './decorationLibrary';
import { companionPolicyKey } from './homeCompanionPolicy';
import { homeEmotionKey } from './homeEmotionLoader';
import { HOME_VISITS_KEY } from './homeVisits';
import { WHITEBOX_PRESETS } from './legacyWhiteboxPresets';
import { VECTOR_COMPACT_SCAN_KEY } from './memoryPalace/db';
import { highWaterMarkKey } from './memoryPalace/highWaterMark';
import { USAGE_STATS_KEY } from './usageStats';
import { voiceFavoriteAudioAssetId, VOICE_FAVORITES_INDEX_ASSET_ID } from './voiceFavorites';
import { FONT_LIBRARY_INDEX_ID } from './fontLibrary';
import { HELP_HISTORY_KEY } from './sullyHelpBackup';
import { pixelCharKey, pixelHomeThemeKey } from '../apps/pixelHome/pixelHomeDb';
import { getBlobForRef } from './blobRef';
import { emptyFriendFeed } from './friendFeed';
import { defaultFriendFeedSettings, resolveFriendFeedSettings } from './friendFeedSettings';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow, readSpaceStore } from './userSpaceData';
import { createSpaceStorage, saveUserSpaces } from './userSpaces';
import { SHAPES, inline, nextSerial, pictures, plain, record, stored } from '../test/fixtures/backupSamples';
import { exportLegacyBackup } from '../test/fixtures/legacyBackupWriter';

type Mode = 'text_only' | 'media_only' | 'full';
/** 当前用户（只有一个用户时）和另一位用户各测一遍；另测旧的单用户包仍能恢复（test/fixtures/legacyBackupWriter.ts 造）。 */
const FORMATS = ['当前用户', '另一位用户', '旧的单用户'] as const;
type Format = typeof FORMATS[number];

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

const spaceOf = (format: Format) => format === '另一位用户' ? 'u_probe' : 'default';
async function databases(space: string): Promise<Array<[prefix: string, db: IDBDatabase]>> {
    return [['', await openSpaceDB(space)], ['collab_', await openCollaborationSpace(space)]];
}
async function wipe() {
    localStorage.clear();
    // 启动两秒后应用会在后台把旧格式的向量转成字节；机器慢时会赶在导出前改掉样本，而 jsdom 读回的字节数组不是同一个类，导出认不出
    localStorage.setItem(VECTOR_COMPACT_SCAN_KEY, String(Date.now()));
    for (const space of ['default', 'u_probe']) for (const [, db] of await databases(space)) {
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    }
}
const useCatalog = (format: Format) => {
    if (format === '另一位用户') saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_probe', name: '乙' }]);
};
async function transfer(format: Format) {
    if (format === '旧的单用户') {
        return {
            pack: (mode: Mode) => withApp(async os => new File([await exportLegacyBackup(os, mode)], `${mode}.zip`)),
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
        if (store === 'blob_assets' || store === 'api_call_log') continue; // 前者是图片池本身，后者不进任何备份
        const { keyPath } = db.transaction(table).objectStore(table);
        const paths = Array.isArray(keyPath) ? keyPath : [String(keyPath)];
        const rows = await SHAPES[store]?.() ?? [{ ...Object.fromEntries(paths.map(path => [path, 'probe'])), ...await record() }];
        // 单条的状态表（life_sim 之类）没有第二条记录，其余的多放一条。
        const extra = withDropped && isImagePatchStore(store) && !MATERIAL_STORES.has(store) && (!SHAPES[store] || store === 'messages') ? { ...rows[0], ...await record(), [paths[0]]: store === 'messages' ? 8 : 'dropped' } : undefined;
        if (extra) rows.push(extra);
        await commitSpaceRows(db, { [table]: rows }, true);
        for (const row of rows) seeded.push({ store, db, table, key: Array.isArray(keyPath) ? paths.map(path => row[path]) : row[paths[0]], row, dropped: extra?.[paths[0]] });
    }
    return seeded;
}

/**
 * 旧的单用户格式的已知限制：记录是 JSON，直接存在里面的二进制带不走，整合备份也一样。用户的二进制只存在 assets 和协同附件里，
 * 这两张表另外打包，不受影响；其余的表目前没有这样存的字段。
 */
const keepsBlobs = (single: boolean, store: string) => !single || store === 'assets' || store === 'collab_assets';

/** 与原记录比：图片和二进制的位置、内容都相同，引用的文件也真的在；不走补丁的表比整行。返回对不上的表，一次看全。 */
async function mismatches(seeded: Seeded[], bytes: Map<string, string>, single: boolean) {
    const failed: string[] = [];
    for (const { store, db, table, key, row } of seeded) {
        const restored = await readSpaceRow(db, table, key);
        const view = (value: any) => isImagePatchStore(store) ? plain(pickImages(value, undefined, keepsBlobs(single, store))) : plain(value);
        const same = JSON.stringify(await view(restored)) === JSON.stringify(await view(row));
        const refs = new Set<string>();
        collectBlobRefs(JSON.stringify(row), refs);
        const files = await Promise.all([...refs].map(async ref => (await (await getBlobForRef(ref))?.text()) === bytes.get(ref)));
        if (!same || !JSON.stringify(restored).includes('正文里夹着') && 'text' in row || files.includes(false)) {
            failed.push(`${store}/${JSON.stringify(key)}（${restored === undefined ? '记录没有恢复' : same ? '引用的文件缺失' : '内容不同'}）`);
        }
    }
    return failed;
}
async function readFiles(value: unknown) {
    const refs = new Set<string>();
    collectBlobRefs(JSON.stringify(value), refs);
    return new Map(await Promise.all([...refs].map(async ref => [ref, await (await getBlobForRef(ref))!.text()] as const)));
}

/** 文字包里还能找到图片的分片。第三方 App 的内容原样带走，不看。 */
async function leftImages(file: File) {
    const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary')), left: string[] = [];
    for (const [name, entry] of Object.entries(zip.files)) {
        if (entry.dir || !name.endsWith('.json') || /custom_app|customApp/.test(name)) continue;
        if (pickImages(JSON.parse(await entry.async('string'))) !== undefined) left.push(name);
    }
    return left;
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

/** 只导媒体包时不新建的表：聊天、角色、动态、日程等正文，图片只填进本机已有的记录。加表时在这里和 MATERIAL_STORES 之间选一个。 */
const BODY_STORES = `
    anniversaries anticipations bank_data bank_transactions character_groups characters collab_categories collab_messages collab_sessions collab_settings
    courses custom_app_data custom_app_writes custom_apps daily_schedule diaries digest_reports event_boxes gallery games groups
    guidebook handbook hotnews_snapshots life_record_settings life_records life_sim med_plans memory_batches memory_links memory_nodes memory_vectors
    messages novels quizzes room_notes room_plates room_todos scheduled_messages social_posts songs story_theater_masks story_theater_presets
    story_theaters tasks topic_boxes tracker_entries trackers user_profile vr_annotations vr_guestbook vr_letters vr_music vr_novels vr_plays vr_presets
    vr_scripts vr_settings workout_routines world_episodes worldbooks worlds xhs_activities xhs_owned_posts xhs_stock
`.trim().split(/\s+/);

describe.each(FORMATS)('%s', format => {
    it('每一张表的图片都能由文字备份加媒体备份恢复', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format);
        const seeded = await seedEveryTable(spaceOf(format));
        const bytes = await readFiles(seeded.map(item => item.row));
        const text = await pack('text_only'), media = await pack('media_only'), full = await pack('full');
        expect(await leftImages(text)).toEqual([]);
        for (const files of [[text, media], [full]]) {
            await wipe();
            useCatalog(format);
            for (const file of files) { await restore(file); await restart(); }
            expect(await mismatches(seeded, bytes, format === '旧的单用户'), files.length === 1 ? '整合备份' : '文字加媒体').toEqual([]);
        }
    });

    it('只恢复文字备份：每一张表和设置里本机现有的图都不动，文字回到导出时', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format), space = spaceOf(format), db = await openSpaceDB(space);
        const seeded = await seedEveryTable(space), setting = JSON.stringify(await pictures());
        const storage = createSpaceStorage(localStorage, space);
        storage.setItem('sullyos_probe_setting_v1', setting);
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '导出时', avatar: inline() }] });
        const text = await pack('text_only');

        // 导出之后：换头像、设背景、改名，多出一位角色；生成歌曲、收藏语音、导入字体、换壁纸和看板图。
        const [avatar, background, wallpaper, board] = [inline(), await stored(), await stored(), await stored()];
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '后来改的', avatar, chatBackground: background }, { id: 'c2', name: '后来加的', avatar: inline() }] });
        const audio = (name: string) => ({ blob: new Blob([name], { type: 'audio/mpeg' }), mimeType: 'audio/mpeg' });
        const media = [{ id: 'mmmusic_later', data: audio('歌曲') }, { id: voiceFavoriteAudioAssetId('later'), data: audio('收藏语音') }, { id: 'companion-touch-voice:later', data: audio('陪伴语音') },
            { id: VOICE_FAVORITES_INDEX_ASSET_ID, data: { version: 1, items: [{ id: 'later' }] } }, { id: FONT_LIBRARY_INDEX_ID, data: '[{"id":"later"}]' }, { id: 'wallpaper', data: wallpaper }];
        await commitSpaceRows(db, { assets: [...media, { id: 'later_text', data: '后来的文字记录' }] });
        storage.setItem('tama_board_img', board);
        const bytes = await readFiles([...seeded.map(item => item.row), setting, background, wallpaper, board]);

        await restore(text);
        await restart();
        expect(await mismatches(seeded, bytes, false)).toEqual([]);
        expect(JSON.parse(storage.getItem('sullyos_probe_setting_v1')!)).toEqual(JSON.parse(setting));
        expect(await readSpaceRow(db, 'characters', 'c1')).toMatchObject({ name: '导出时', avatar, chatBackground: background });
        expect(await readSpaceRow(db, 'characters', 'c2')).toBeUndefined();
        for (const row of media) expect(await plain(await readSpaceRow(db, 'assets', row.id)), row.id).toEqual(await plain(row));
        expect(storage.getItem('tama_board_img')).toBe(board);
        // 旧的单用户格式的应用数据表按编号合并，多出来的文字记录留着
        if (format !== '旧的单用户') expect(await readSpaceRow(db, 'assets', 'later_text')).toBeUndefined();
        for (const [ref, content] of bytes) expect(await (await getBlobForRef(ref))?.text()).toBe(content);
    });

    it('只恢复文字备份：导出之后才有的立绘、背景、模型和重新保存的造型都留着，包里没有的文字不留', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format), db = await openSpaceDB(spaceOf(format));
        const model = (assetId: string, extra = {}) => ({ format: 'vrm', assetId, fileName: `${assetId}.vrm`, ...extra });
        const pet = async (updatedAt: number) => ({ updatedAt, img: inline(), project: { hair: updatedAt, texture: await stored() } });
        const figure = (updatedAt: number) => ({ updatedAt, img: inline(), state: { hair: updatedAt } });
        const base = { name: '导出时', avatar: '' };
        await commitSpaceRows(db, { characters: [
            { ...base, id: 'bare' },
            { ...base, id: 'full', roomConfig: { items: [{ id: 'bed', name: '床' }] }, chatAppearance: { fontSize: 1 }, sprites: {}, dateSkinSets: [{ id: 's1', name: '一', sprites: { normal: inline() } }],
                videoAvatar: model('model_a', { name: '甲' }), companionAvatar: { version: 1, source: 'upload', imageRef: await stored(), imageWardrobe: [{ id: 'p1', imageRef: await stored() }] },
                chibiStudio: { vectorPet: await pet(1), room: figure(1) } },
        ], user_profile: [{ id: 'me', name: '小明', chibiStudio: { vectorPet: await pet(1) } }] });
        const text = await pack('text_only');

        const sprites = { normal: inline(), happy: await stored() }, room = { bgImage: await stored(), items: [{ id: 'desk', name: '桌子', image: inline() }] };
        const [first, second] = [model('model_a', { name: '后来改的' }), model('model_b')];
        const pets = { vectorPet: await pet(2), room: figure(2), vr: figure(2) }, mine = await pet(2);
        const [bare, full] = [
            { id: 'bare', name: '后来', avatar: '', mood: '后来的文字', phoneState: { records: [{ id: 'r', detail: '后来的记录' }] }, sprites, roomConfig: room, chatAppearance: { chatBackground: inline(), fontSize: 9 }, dateSkinSets: [{ id: 's9', name: '新', sprites }], photos: [inline()], videoAvatar: second, videoAvatarWardrobe: [first] },
            { id: 'full', name: '后来', avatar: '', sprites, roomConfig: { bgImage: room.bgImage, items: [{ id: 'bed', name: '改过', image: inline() }] }, chatAppearance: { chatBackground: inline(), fontSize: 9 },
                dateSkinSets: [{ id: 's2', name: '二', sprites }, { id: 's1', name: '改过', sprites }], videoAvatar: second, videoAvatarWardrobe: [first],
                companionAvatar: { version: 1, source: 'model', imageRef: await stored(), imageWardrobe: [{ id: 'p2', imageRef: await stored() }, { id: 'p1', imageRef: await stored() }] }, chibiStudio: pets },
        ];
        await commitSpaceRows(db, { characters: [bare, full], user_profile: [{ id: 'me', name: '后来', chibiStudio: { vectorPet: mine } }] });
        await restore(text);

        const { mood: _mood, phoneState: _phone, ...media } = bare;
        const plainChar = await readSpaceRow(db, 'characters', 'bare');
        expect(plainChar).toMatchObject({ ...media, name: '导出时' }); // 有图的字段整个带上，界面要读的名字和列表都在
        expect([plainChar.mood, plainChar.phoneState]).toEqual([undefined, undefined]);
        const after = await readSpaceRow(db, 'characters', 'full');
        expect(after).toMatchObject({ name: '导出时', sprites, roomConfig: { bgImage: room.bgImage, items: [{ id: 'bed', name: '床' }] }, chatAppearance: { chatBackground: full.chatAppearance.chatBackground, fontSize: 1 }, chibiStudio: pets });
        expect(after.dateSkinSets).toEqual([full.dateSkinSets![0], { id: 's1', name: '一', sprites }]);
        expect(after.companionAvatar).toMatchObject({ source: 'upload', imageRef: full.companionAvatar!.imageRef });
        expect(after.companionAvatar.imageWardrobe).toEqual(full.companionAvatar!.imageWardrobe);
        // 本机正在用的模型继续用，导出时那个收在衣柜里，设置以包里的为准
        expect([after.videoAvatar, after.videoAvatarWardrobe]).toEqual([second, [model('model_a', { name: '甲' })]]);
        expect(await readSpaceRow(db, 'user_profile', 'me')).toMatchObject({ name: '小明', chibiStudio: { vectorPet: mine } });
    });

    it('导出之后把 VRM 换成 Live2D：恢复文字备份仍用本机的，空设备先后恢复两份备份得到导出时的模型', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format), db = await openSpaceDB(spaceOf(format));
        const old = { format: 'vrm', assetId: 'model_old_vrm', fileName: 'a.vrm', sizeBytes: 3, importedAt: 1 };
        const now = { format: 'live2d', assetId: 'model_new_live2d', fileName: 'b.zip', modelPath: 'b.model3.json', actions: [] };
        const file = (text: string) => new Blob([text], { type: 'model/gltf-binary' });
        await DB.putBlobAsset(old.assetId, file('旧模型'));
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '导出时', avatar: '', videoAvatar: old, videoAvatarWardrobe: [] }] });
        const text = await pack('text_only'), media = await pack('media_only');

        // 跨格式换模型时，原来那个的文件会删掉（useCallAvatarSetup.tsx）
        await DB.deleteBlobAsset(old.assetId);
        await DB.putBlobAsset(now.assetId, file('新模型'));
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '后来', avatar: '', videoAvatar: now, videoAvatarWardrobe: [] }] });
        await restore(text);
        const kept = await readSpaceRow(db, 'characters', 'c1');
        expect(kept).toMatchObject({ name: '导出时', videoAvatar: now, videoAvatarWardrobe: [] });
        expect(await (await DB.getBlobAsset(kept.videoAvatar.assetId))?.text()).toBe('新模型');

        await wipe();
        useCatalog(format);
        await restore(text);
        await restore(media);
        expect(await readSpaceRow(db, 'characters', 'c1')).toMatchObject({ name: '导出时', videoAvatar: old });
        // 旧的单用户格式不带模型文件，要用单独的模型包
        if (format !== '旧的单用户') expect(await (await DB.getBlobAsset(old.assetId))?.text()).toBe('旧模型');
    });

    it('只恢复文字备份：导出之后添加的图片素材留着，属于已清除角色的和正文记录清掉', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format), space = spaceOf(format), db = await openSpaceDB(space), storage = createSpaceStorage(localStorage, space);
        const single = format === '旧的单用户', char = (id: string) => ({ id, name: '角色', avatar: '' });
        const decoration = (id: string) => ({ _libraryId: id, name: id, css: `.${id}{}` });
        const sticker = async (id: string) => ({ id, type: 'image', content: await stored(), x: 1, y: 1, scale: 1, rotation: 0, opacity: 1, zIndex: 1 });
        const [kept, later] = [await sticker('kept'), await sticker('later')];
        await commitSpaceRows(db, { characters: [char('char-1')], emojis: [{ name: '同名', url: await stored(), contentHash: 'old' }], themes: [{ id: 't', name: '导出时', image: inline() }],
            assets: [{ id: DECORATION_STORE, data: JSON.stringify([decoration('packed')]) }, { id: WHITEBOX_PRESETS, data: [{ name: '旧', code: '.a{}' }] }] });
        storage.setItem('os_theme', JSON.stringify({ desktopVariant: 'paper', desktopDecorations: [kept] }));
        const text = await pack('text_only');

        const image = await stored(), row = (id: string) => ({ id, name: id, image });
        const same = { name: '同名', url: image, contentHash: 'new' };
        const added: Record<string, any[]> = {
            emoji_categories: [{ id: 'cat', name: '后来的分组' }, { id: 'cat-1', name: '专属', allowedCharacterIds: ['char-1', 'char-2'] }], emojis: [{ name: '新表情', url: image, categoryId: 'cat' }, same],
            themes: [row('later')], journal_stickers: [{ name: 'later', url: image }], cc_custom_parts: [row('later')], pixel_home_assets: [row('later')],
            pixel_home_layouts: [{ charId: 'char-1', roomId: 'later', wallColor: image }], gallery: [{ id: 'later', charId: 'char-1', timestamp: 1, url: image }],
            assets: [{ id: 'appearance_preset_later', data: JSON.stringify({ id: 'later', name: '预设', createdAt: 1, theme: {} }) }, { id: pixelCharKey('char-1'), data: '{"hair":1}' }, { id: 'future_material_v1', data: JSON.stringify({ image }) }],
        };
        const orphans: Record<string, any[]> = {
            emoji_categories: [{ id: 'cat-2', name: '专属', allowedCharacterIds: ['char-2'] }], emojis: [{ name: '无主', url: image, categoryId: 'cat-2' }],
            pixel_home_layouts: [{ charId: 'char-2', roomId: 'bedroom', wallColor: image }], gallery: [{ id: 'orphan', charId: 'char-2', timestamp: 1, url: image }],
            assets: [{ id: pixelCharKey('char-2'), data: '{"hair":1}' }, { id: 'companion-touch-voice:char-2:a', data: { blob: new Blob(['语音']) } }],
        };
        const body: Record<string, any[]> = { characters: [char('char-2')], messages: [{ id: 5, charId: 'char-1', role: 'user', type: 'text', timestamp: 1, content: '后来的' }], daily_schedule: [{ id: 'later', charId: 'char-1', date: '2026-01-01', coverImage: image }], groups: [row('later')] };
        for (const rows of [added, orphans, body]) for (const [table, list] of Object.entries(rows)) await commitSpaceRows(db, { [table]: list });
        await commitSpaceRows(db, { themes: [{ id: 't', name: '后来改的', image }], assets: [{ id: DECORATION_STORE, data: JSON.stringify([decoration('later'), decoration('packed')]) }, { id: WHITEBOX_PRESETS, data: [{ name: '新', code: '.b{}' }, { name: '旧', code: '改过' }] }] });
        storage.setItem('os_theme', JSON.stringify({ desktopVariant: 'paper', desktopDecorations: [kept, later] }));
        await restore(text);

        const read = async (table: string, value: any) => { const { keyPath } = db.transaction(table).objectStore(table); return readSpaceRow(db, table, Array.isArray(keyPath) ? keyPath.map(path => value[path]) : value[String(keyPath)]); };
        for (const [table, list] of Object.entries(added)) for (const item of list) expect(await read(table, item), `${table} ${JSON.stringify(item).slice(0, 60)}`).toMatchObject(table === 'assets' ? { id: item.id } : item);
        for (const [table, list] of Object.entries(body)) for (const item of list) expect(await read(table, item), table).toBeUndefined();
        // 旧的单用户格式：表情和应用数据本来就按编号合并，不清本机的
        for (const [table, list] of Object.entries(orphans)) for (const item of list) if (!single || !/^(?:emoji|assets)/.test(table)) expect(await read(table, item), table).toBeUndefined();
        expect(await readSpaceRow(db, 'themes', 't')).toMatchObject({ name: '导出时', image });
        const data = async (id: string) => (await readSpaceRow(db, 'assets', id))!.data;
        expect(JSON.parse(await data(DECORATION_STORE)).map((item: any) => item._libraryId)).toEqual(['later', 'packed']);
        expect(await data(WHITEBOX_PRESETS)).toEqual([{ name: '新', code: '.b{}' }, { name: '旧', code: '.a{}' }]);
        expect(JSON.parse(storage.getItem('os_theme')!).desktopDecorations).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'later', content: later.content }), expect.objectContaining({ id: 'kept', content: kept.content })]));
    });

    it('十一号咨询记录：文字备份留住本机附图、再导媒体备份、只导媒体备份、空设备四种情形', async () => {
        useCatalog(format);
        const { pack } = await transfer(format), db = await openSpaceDB(spaceOf(format));
        const restore = (file: File) => withApp(os => os.importSystem(file));
        const [first, second, newer] = [await stored(), await stored(), await stored()];
        const rows = Array.from({ length: 1205 }, (_, index) => ({ id: `h${index}`, role: 'user', characterId: 'preset-sully-v2', consultationId: 'c', content: `原话${index}`,
            ...(index < 2 && { attachment: { kind: 'image', name: '截图', url: [first, second][index] } }) }));
        const history = async () => (await readSpaceRow(db, 'assets', HELP_HISTORY_KEY))?.data;
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '导出时' }], worlds: [{ id: 'w', name: '家园' }], user_profile: [{ id: 'me', name: '小明' }], assets: [{ id: HELP_HISTORY_KEY, data: rows }] });
        const text = await pack('text_only'), media = await pack('media_only');
        const zip = await JSZip.loadAsync(Buffer.from(await text.arrayBuffer()).toString('binary'));
        // 旧格式把咨询记录放在单独的分片里，轮到写它时才读入
        if (format === '旧的单用户') expect(JSON.parse(await zip.file('manifest.json')!.async('string')).stores.helpDeskHistory).toMatchObject({ count: rows.length });

        // 一、本机：第一条的附图还在，第二条换过图，另有后来的一条
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '后来改的' }], worlds: [{ id: 'w', name: '后来改的' }], user_profile: [{ id: 'me', name: '后来改的' }],
            assets: [{ id: HELP_HISTORY_KEY, data: [rows[0], { ...rows[1], content: '改过', attachment: { ...rows[1].attachment, url: newer } }, { id: 'later', role: 'user', content: '后来问的' }] }] });
        await restore(text);
        const kept = rows.map((row, index) => index === 1 ? { ...row, attachment: { ...row.attachment, url: newer } } : row);
        expect(await history()).toEqual(kept);
        // 排在它后面的表也都恢复了
        expect([(await readSpaceRow(db, 'characters', 'c1')).name, (await readSpaceRow(db, 'worlds', 'w')).name, (await readSpaceRow(db, 'user_profile', 'me')).name]).toEqual(['导出时', '家园', '小明']);
        // 二、再导入媒体备份：本机的图不换
        await restore(media);
        expect(await history()).toEqual(kept);
        // 三、只导入媒体备份：没有记录时不新建，有记录时只填空着的图
        await wipe(); useCatalog(format);
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '导出时' }] });
        await restore(media);
        expect(await history()).toBeUndefined();
        const empty = { ...rows[0], content: '本机的话', attachment: { ...rows[0].attachment, url: '' } };
        await commitSpaceRows(db, { assets: [{ id: HELP_HISTORY_KEY, data: [empty] }] });
        await restore(media);
        expect(await history()).toEqual([{ ...empty, attachment: { ...empty.attachment, url: first } }]);
        // 四、空设备：文字备份只有文字，再导入媒体备份就齐了
        await wipe(); useCatalog(format);
        await restore(text);
        expect(await history()).toEqual(rows.map(row => row.attachment ? { ...row, attachment: { ...row.attachment, url: '' } } : row));
        await restore(media);
        expect(await history()).toEqual(rows);
        expect(await (await getBlobForRef(first))?.text()).toMatch(/^stored-/);
    });

    it('只导媒体备份：素材表缺的行整行补上，正文表不新建', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format), space = spaceOf(format);
        // 角色和房间留在本机，免得素材被当成无主的跳过
        const seeded = (await seedEveryTable(space)).filter(item => item.store !== 'assets');
        const names = [...new Set(seeded.map(item => item.store))].sort();
        const undecided = names.filter(store => !MATERIAL_STORES.has(store) && !BODY_STORES.includes(store));
        expect(undecided, '新表要选择：是美化或素材就登记进 backupMediaAssets.ts 的 MATERIAL_STORES，是正文就写进 BODY_STORES').toEqual([]);
        await commitSpaceRows(await openSpaceDB(space), { characters: [{ id: 'char-1', name: '角色' }] }, true);
        const media = await pack('media_only');
        await wipe();
        useCatalog(format);
        await restore(media);
        const created: string[] = [];
        for (const { store, db, table, key, row } of seeded) {
            const restored = await readSpaceRow(db, table, key);
            if (restored === undefined) continue;
            created.push(store);
            // 名字、样式这些文字要一起回来。旧的单用户格式带不走直接存在行里的二进制（keepsBlobs）。
            const view = (value: any) => plain(keepsBlobs(format === '旧的单用户', store) ? value : { ...value, file: undefined });
            expect(await view(restored), store).toEqual(await view(row));
        }
        expect([...new Set(created)].sort()).toEqual(names.filter(store => MATERIAL_STORES.has(store)));
    });

    it('恢复文字备份后改过文字的元素仍能补图', async () => {
        useCatalog(format);
        const { pack, restore } = await transfer(format), db = await openSpaceDB(spaceOf(format));
        const group = { id: 'g', name: '群', ...await pictures() };
        await commitSpaceRows(db, { groups: [group] });
        const text = await pack('text_only'), media = await pack('media_only');
        await wipe();
        useCatalog(format);
        await restore(text);
        const local = await readSpaceRow(db, 'groups', 'g');
        const renamed = (items: any[]) => items.map(item => ({ ...item, name: '改名', label: '改名' }));
        await commitSpaceRows(db, { groups: [{ ...local, works: renamed(local.works).reverse(), stickers: renamed(local.stickers), frames: [...local.frames].reverse() }] });
        await restore(media);
        const after = await readSpaceRow(db, 'groups', 'g');
        expect(after.works).toEqual(renamed(group.works).reverse());
        expect(after.stickers).toEqual(renamed(group.stickers));
        expect(after.frames).toEqual([...group.frames].reverse());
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
            : value === null ? new Blob([`changed-${nextSerial()}`])
            : Array.isArray(value) ? value.map(changed)
            : value && typeof value === 'object' && !(value instanceof Blob) && !ArrayBuffer.isView(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, changed(item)])) : value;
        const tables = new Map(seeded.filter(item => isImagePatchStore(item.store)).map(item => [item.store, item]));
        for (const { store, db, table, dropped } of tables.values()) {
            const { keyPath } = db.transaction(table).objectStore(table), [first] = Array.isArray(keyPath) ? keyPath : [String(keyPath)];
            const rows = (await readSpaceStore(db, table)).filter(row => !dropped || row[first] !== dropped);
            const added = rows.length ? [{ ...rows[0], [first]: typeof rows[0][first] === 'number' ? 99 : 'added' }] : [];
            await commitSpaceRows(db, { [table]: [...rows.map(changed), ...added] }, true);
        }
        await restart();
        const snapshot = async () => Object.fromEntries(await Promise.all([...tables.values()].map(async ({ store, db, table }) =>
            // 本机设置的镜像由应用定时写；直接存着二进制的行文字备份不带，缺的由媒体备份补上。
            [store, await plain((await readSpaceStore(db, table)).filter(row => row.id !== 'ls_mirror_v1' && row.id !== 'ace_step_song_probe'))] as const)));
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

it.each([
    ['旧的单用户', '当前用户'], ['当前用户', '旧的单用户'],
] as const)('%s的文字备份与%s的媒体备份可以配合使用', async (textFormat, mediaFormat) => {
    const seeded = await seedEveryTable('default');
    const bytes = await readFiles(seeded.map(item => item.row));
    const pack = async (format: Format, mode: Mode) => { localStorage.clear(); useCatalog(format); return (await transfer(format)).pack(mode); };
    const text = await pack(textFormat, 'text_only'), media = await pack(mediaFormat, 'media_only');
    await wipe();
    for (const [format, file] of [[textFormat, text], [mediaFormat, media]] as const) { await (await transfer(format)).restore(file); await restart(); }
    expect(await mismatches(seeded, bytes, true)).toEqual([]);
});

it.each(['text_only', 'full'] as const)('旧分片备份的 metadata 里没有样式字段时，以清单为准：%s', async mode => {
    const { pack } = await transfer('旧的单用户'), db = await openSpaceDB('default'), collab = await openCollaborationSpace('default');
    const file = (id: string) => ({ id, createdAt: 1, blob: new Blob([id], { type: 'text/plain' }) });
    const [before, after] = [inline(), inline()];
    await commitSpaceRows(db, { characters: [{ id: 'c1', name: '导出时', avatar: before }] });
    await commitSpaceRows(collab, { assets: [file('packed')] });
    const old = await edited(await pack(mode), async zip => {
        const data = JSON.parse(await zip.file('metadata.json')!.async('string'));
        expect(data.collaborationBackupMode).toBe(mode);
        delete data.collaborationBackupMode;
        zip.file('metadata.json', JSON.stringify(data));
    });
    await commitSpaceRows(db, { characters: [{ id: 'c1', name: '后来改的', avatar: after }] });
    await commitSpaceRows(collab, { assets: [file('later')] });
    let plan: any;
    await withApp(os => os.importSystem(old, { confirmRestore: given => { plan = given; return true; } }));
    expect(plan.mode).toBe(mode); // 确认框据此写明图片动不动
    expect(await readSpaceRow(db, 'characters', 'c1')).toMatchObject({ name: '导出时', avatar: mode === 'full' ? before : after });
    expect((await readSpaceStore(collab, 'assets')).map(row => row.id)).toEqual(mode === 'full' ? ['packed'] : ['later', 'packed']);
});

it('以前恢复时留下的没有内容的歌曲和附件，媒体备份能补上；内容还在的不动', async () => {
    const [main, collab] = [await openSpaceDB('default'), await openCollaborationSpace('default')];
    const song = { id: 'ace_step_song_old', data: { blob: new Blob(['歌曲'], { type: 'audio/mpeg' }), mimeType: 'audio/mpeg' } }, attachment = { id: 'file', createdAt: 1, blob: new Blob(['附件'], { type: 'text/plain' }) };
    for (const format of ['旧的单用户', '当前用户'] as const) {
        await wipe();
        useCatalog(format);
        await commitSpaceRows(main, { assets: [song] });
        await commitSpaceRows(collab, { assets: [attachment] });
        const media = await (await transfer(format)).pack('media_only');
        for (const left of [null, {}, { __sullyChatVoiceBlobV1: true, path: 'assets/a.mp3', mimeType: 'audio/mpeg', size: 6 }]) {
            await commitSpaceRows(main, { assets: [{ ...song, data: { ...song.data, blob: left } }] });
            await commitSpaceRows(collab, { assets: [{ ...attachment, blob: left }] });
            await (await transfer(format)).restore(media);
            expect(await plain(await readSpaceRow(main, 'assets', song.id)), `${format} ${JSON.stringify(left)}`).toEqual(await plain(song));
            expect(await plain(await readSpaceRow(collab, 'assets', attachment.id)), `${format} ${JSON.stringify(left)}`).toEqual(await plain(attachment));
        }
        for (const valid of ['blobref:b_kept', 'data:audio/mpeg;base64,AA==', 'https://example.test/a.mp3', new ArrayBuffer(2)]) {
            await commitSpaceRows(main, { assets: [{ ...song, data: { ...song.data, blob: valid } }] });
            await (await transfer(format)).restore(media);
            expect((await readSpaceRow(main, 'assets', song.id)).data.blob, `${format} ${String(valid)}`).toEqual(valid);
        }
        const other = { ...song, data: { ...song.data, blob: new Blob(['换过的歌'], { type: 'audio/mpeg' }) } };
        await commitSpaceRows(main, { assets: [other] });
        await (await transfer(format)).restore(media);
        expect(await plain(await readSpaceRow(main, 'assets', song.id)), format).toEqual(await plain(other));
    }
});

/** 从文字包里去掉应用数据表的文字行，得到加这个字段之前导出的文字包。 */
const withoutTextAssets = (file: File) => edited(file, async zip => {
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect(manifest.stores.textAssets.count).toBeGreaterThan(0);
    delete manifest.stores.textAssets;
    zip.file('manifest.json', JSON.stringify(manifest));
});

/** 改动包里的内容后重新打包。 */
async function edited(file: File, change: (zip: JSZip) => Promise<void> | void) {
    const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary'));
    await change(zip);
    return new File([await zip.generateAsync({ type: 'uint8array' })], file.name);
}

describe.each(['旧的单用户', '当前用户'] as const)('应用数据表的行 · %s', format => {
    const rowOf = async (id: string) => readSpaceRow(await openSpaceDB('default'), 'assets', id);
    const setup = async () => { useCatalog(format); return { db: await openSpaceDB('default'), ...await transfer(format) }; };
    const again = async () => { await wipe(); useCatalog(format); };

    it('只导媒体备份也能搬走美化作品和素材，正文、进度和缓存不带', async () => {
        const { db, pack, restore } = await setup(), char = { id: 'char-1', name: '小夏' };
        const works = [
            { id: decorationSlotsKey(char.id), data: JSON.stringify({ css: 'local-chat-1' }) },
            ...originAssets('local-chat-1', { kind: 'imported', share: { code: 'X' } as any }),
            { id: WHITEBOX_PRESETS, data: [{ name: 'p', code: '.b{}' }] },
            { id: DECORATION_STORE, data: JSON.stringify([{ _libraryId: 'local-chat-1', image: await stored() }]) },
            { id: 'wallpaper_user_backup', data: await stored() }, { id: pixelCharKey(char.id), data: JSON.stringify({ hair: 3 }) }, { id: pixelHomeThemeKey(char.id), data: JSON.stringify({ hue: 30 }) }, { id: 'wallpaper', data: await stored() },
            { id: 'appearance_preset_p', data: JSON.stringify({ id: 'p', name: '预设', createdAt: 1, theme: { image: await stored() } }) },
            { id: 'future_feature_v1', data: JSON.stringify({ photo: await stored() }) }, // 从没登记过、带图片的新键
        ];
        const kept = [
            { id: highWaterMarkKey(char.id), data: { version: 1, value: 7 } }, { id: companionPolicyKey(char.id), data: { fingerprint: 'f', policy: {} } },
            { id: homeEmotionKey(char.id), data: { fingerprint: 'f', value: {}, at: 1 } }, { id: calibratedDeliveryKey(char.id, 'm'), data: { sent: 1 } },
            { id: USAGE_STATS_KEY, data: { version: 1 } }, { id: sullyIconUpgradeKey('friend_feed')!, data: '1' }, { id: decorationAppliedKey(char.id), data: 'local-chat-1' },
            { id: CONTENT_FAVORITES_INDEX_ASSET_ID, data: { version: 1, items: [{ id: 'f', snapshot: { text: '收藏原文', image: await stored() } }] } },
            { id: HOME_VISITS_KEY, data: JSON.stringify({ visits: [{ id: 'v', note: '串门记录', image: await stored() }] }) },
            { id: 'future_progress_v1', data: '{"done":1}' }, // 从没登记过、不带媒体的新键
        ];
        const bytes = await readFiles(works);
        await commitSpaceRows(db, { characters: [char], assets: [...works, ...kept] });
        const text = await pack('text_only'), media = await pack('media_only');
        await edited(media, async zip => { for (const file of Object.values(zip.files)) expect(await file.async('string'), file.name).not.toMatch(/收藏原文|串门记录/); });

        await again();
        await commitSpaceRows(db, { characters: [char] });
        await restore(media);
        for (const row of works) expect(await rowOf(row.id), row.id).toEqual(row);
        for (const { id } of kept) expect(await rowOf(id), id).toBeUndefined();
        for (const [ref, content] of bytes) expect(await (await getBlobForRef(ref))?.text()).toBe(content);

        // 文字备份带正文和进度，之后的媒体备份只填里面的图片；本机改过的行不动。
        await again();
        await restore(text);
        const changed = { id: decorationSlotsKey(char.id), data: '{}' };
        await commitSpaceRows(db, { assets: [changed] });
        await restore(media);
        for (const row of [...works.slice(1), ...kept, changed]) expect(await rowOf(row.id), row.id).toEqual(row);

        if (format !== '旧的单用户') return;
        await wipe();
        await restore(await withoutTextAssets(text));
        await restore(media);
        for (const row of works) expect(await rowOf(row.id), row.id).toEqual(row);
    });

    it('角色不在本机时，它的素材不新建，和其他对不上的图片一起提示', async () => {
        const { db, pack } = await setup(), ids = ['char-1', 'char-1-abc'];
        await commitSpaceRows(db, { characters: ids.map(id => ({ id, name: '角色', avatar: '' })), assets: ids.flatMap(id => [
            { id: pixelCharKey(id), data: '{"hair":1}' }, { id: `future_portrait_${id}`, data: JSON.stringify({ image: inline() }) }]),
            pixel_home_layouts: ids.map(charId => ({ charId, roomId: 'bedroom', furniture: [], wallColor: inline() })) });
        const media = await pack('media_only');
        await again();
        await commitSpaceRows(db, { characters: [{ id: ids[1], name: '角色', avatar: '' }] });
        await withApp(os => os.importSystem(media));
        for (const make of [pixelCharKey, (id: string) => `future_portrait_${id}`]) {
            expect(await rowOf(make(ids[0]))).toBeUndefined();
            expect(await rowOf(make(ids[1]))).toBeDefined();
        }
        expect((await readSpaceStore(db, 'pixel_home_layouts')).map(row => row.charId)).toEqual([ids[1]]);
        expect(readRestoreDamagedAssets()?.unmatched).toEqual({ characters: 1, users: 0 });
    });

    it('导出文字备份后换过的图也由媒体备份补上：字符串里嵌的 JSON 同样置空', async () => {
        const { db, pack, restore } = await setup();
        const row = async () => ({ id: DECORATION_STORE, data: JSON.stringify([{ id: 'd', _libraryId: 'd', name: '气泡', image: inline(), token: await stored() }]) });
        const post = async () => ({ id: 'story', name: '剧场', cover: JSON.stringify({ image: inline() }) });
        await commitSpaceRows(db, { assets: [await row()], story_theaters: [await post()] });
        localStorage.setItem('sullyos_probe_setting_v1', JSON.stringify({ image: inline() }));
        const text = await pack('text_only');
        const [latest, story, setting] = [await row(), await post(), JSON.stringify({ image: inline() })];
        await commitSpaceRows(db, { assets: [latest], story_theaters: [story] });
        localStorage.setItem('sullyos_probe_setting_v1', setting);
        const media = await pack('media_only');
        await again();
        await restore(text);
        expect(JSON.parse((await rowOf(DECORATION_STORE)).data)).toMatchObject([{ name: '气泡', image: '', token: '' }]);
        await restore(media);
        expect(await rowOf(DECORATION_STORE)).toEqual(latest);
        expect(await readSpaceRow(db, 'story_theaters', 'story')).toMatchObject(story);
        expect(localStorage.getItem('sullyos_probe_setting_v1')).toBe(setting);
    });

    it.each(['full', 'media_only'] as const)('%s 里损坏的歌曲、收藏语音和附件只跳过那一份，本机已有的留着', async mode => {
        const { db, pack } = await setup(), collab = await openCollaborationSpace('default');
        const song = (id: string, text: string) => ({ id, data: { title: id, blob: new Blob([text], { type: 'audio/mpeg' }) } });
        const file = (id: string, text: string) => ({ id, createdAt: 1, blob: new Blob([text], { type: 'text/plain' }) });
        const voice = voiceFavoriteAudioAssetId('v1');
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '包里' }], assets: [song('acestep_good', '完好的歌'), song('acestep_bad', 'BROKEN-SONG'), song('acestep_gone', 'BROKEN-LOST'), song(voice, 'BROKEN-VOICE')] });
        await commitSpaceRows(collab, { assets: [file('good', '完好的附件'), file('bad', 'BROKEN-FILE')] });
        const bytes = Buffer.from(await (await pack(mode)).arrayBuffer());
        for (let at = bytes.indexOf('BROKEN-'); at >= 0; at = bytes.indexOf('BROKEN-', at)) bytes[at] ^= 1;

        await again();
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '本机' }], assets: [song('acestep_bad', '本机的歌'), song(voice, '本机的语音')] });
        await commitSpaceRows(collab, { assets: [file('bad', '本机的附件')] });
        await withApp(os => os.importSystem(new File([bytes], 'damaged.zip')));
        expect((await readSpaceRow(db, 'characters', 'c1')).name).toBe(mode === 'full' ? '包里' : '本机');
        expect(await (await rowOf('acestep_good')).data.blob.text()).toBe('完好的歌');
        expect(await (await rowOf('acestep_bad')).data.blob.text()).toBe('本机的歌');
        expect(await (await rowOf(voice)).data.blob.text()).toBe('本机的语音');
        expect(await rowOf('acestep_gone')).toBeUndefined();
        expect(await (await readSpaceRow(collab, 'assets', 'good')).blob.text()).toBe('完好的附件');
        expect(await (await readSpaceRow(collab, 'assets', 'bad')).blob.text()).toBe('本机的附件');
        expect(readRestoreDamagedAssets()?.items.map(({ id, kind, kept }) => [id, kind, !!kept]).sort()).toEqual([
            ['acestep_bad', 'audio', true], ['acestep_gone', 'audio', false], ['collaboration:bad', 'attachment', true], [voice, 'audio', true]]);
    });

    it('歌曲文件不在包里属于结构损坏，写库前拒绝', async () => {
        const { db, pack, restore } = await setup();
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '包里' }], assets: [{ id: 'acestep_1', data: { blob: new Blob(['歌曲内容'], { type: 'audio/mpeg' }) } }] });
        const broken = await edited(await pack('full'), async zip => {
            for (const [name, entry] of Object.entries(zip.files)) if (!entry.dir && await entry.async('string') === '歌曲内容') zip.remove(name);
        });
        await again();
        await commitSpaceRows(db, { characters: [{ id: 'c1', name: '本机' }] });
        await expect(restore(broken)).rejects.toThrow();
        expect((await readSpaceRow(db, 'characters', 'c1')).name).toBe('本机');
    });
});

it('恢复歌曲：校验和写库时都不把整批内容留在内存里', async () => {
    const { pack, restore } = await transfer('旧的单用户'), db = await openSpaceDB('default');
    const size = 3 * 1024 * 1024, ids = [0, 1, 2, 3].map(index => `ace_step_song_${index}`);
    await commitSpaceRows(db, { assets: ids.map((id, index) => ({ id, data: { title: id, blob: new Blob([new Uint8Array(size).fill(index + 1)], { type: 'audio/mpeg' }) } })) });
    const file = await pack('full');
    // 旧版本把 assets/ 下的路径都当图片展开，歌曲不能放在那里。
    const names = Object.keys((await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary'))).files).filter(name => name.includes('asset-blobs/') && !name.endsWith('/'));
    expect(names).toHaveLength(ids.length);
    expect(names.filter(name => name.startsWith('assets/'))).toEqual([]);
    await wipe();

    // 每还原一首就回收一次内存，数一数之前的还有几首活着。
    setFlagsFromString('--expose_gc');
    const collect = runInNewContext('gc') as () => void;
    let songs: WeakRef<Blob>[] = [], alive = 0, events: string[] = [];
    vi.stubGlobal('Blob', class extends NodeBlob {
        constructor(...args: ConstructorParameters<typeof NodeBlob>) {
            super(...args);
            if (this.size !== size) return;
            collect();
            alive = Math.max(alive, 1 + songs.filter(song => song.deref()).length);
            songs.push(new WeakRef(this as unknown as Blob));
            events.push('读');
        }
        static [Symbol.hasInstance](value: unknown) { return NodeBlob[Symbol.hasInstance](value); }
    });
    // 浏览器读文件要跨进程，读完总在新的任务里继续；Node 的 Blob 会在同一个任务里读完，WeakRef 在任务结束前一直不放手，量不出来。
    const readBlob = NodeBlob.prototype.arrayBuffer;
    vi.spyOn(NodeBlob.prototype, 'arrayBuffer').mockImplementation(async function (this: NodeBlob) {
        const bytes = await readBlob.call(this);
        await new Promise(resolve => setImmediate(resolve));
        return bytes;
    });
    const stage = () => { const seen = { read: songs.length, alive }; songs = []; alive = 0; events = []; return seen; };
    const put = IDBObjectStore.prototype.put, write = DB.importFullData;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) { if (ids.includes(args[0]?.id)) events.push('写'); return put.apply(this, args); });
    vi.spyOn(DB, 'importFullData').mockImplementation(async (data, options) => {
        const checking = stage();
        expect(checking.read).toBe(ids.length);
        expect(checking.alive, '校验').toBeLessThanOrEqual(2);
        // 模拟的数据库会留着写进去的值，驻留份数在写库前单独翻一遍来量。
        for await (const _ of pendingBackupField((data as any).assets)!.pages!()) { /* 只取不写 */ }
        expect(stage().alive, '取用').toBeLessThanOrEqual(2);
        await write.call(DB, data, options);
        expect(events).toEqual(ids.flatMap(() => ['读', '写']));
    });
    await restore(file).finally(() => vi.restoreAllMocks());

    for (const [index, id] of ids.entries()) {
        const song = (await readSpaceRow(db, 'assets', id))!.data;
        expect([song.title, song.blob.size, new Uint8Array(await song.blob.arrayBuffer())[size - 1]]).toEqual([id, size, index + 1]);
    }
}, 60_000);

it('恢复时会补编号和默认值的数组仍能补图', async () => {
    const db = await openSpaceDB('default'), room = await stored();
    await commitSpaceRows(db, { assets: [{ id: 'room_custom_assets_list', data: JSON.stringify([{ name: '旧素材', image: room }]) }] });
    const { pack, restore } = await transfer('旧的单用户');
    const text = await pack('text_only'), media = await pack('media_only');
    await wipe();
    await restore(text);
    await restore(media);
    expect(JSON.parse((await readSpaceRow(db, 'assets', 'room_custom_assets_list'))!.data)).toMatchObject([{ name: '旧素材', image: room, visibility: 'public' }]);
});

it('恢复文字备份后保存过哔哔设置，封面仍能补回', async () => {
    const db = await openSpaceDB('default'), cover = await stored();
    const feed = async () => JSON.parse((await readSpaceRow(db, 'assets', 'friend_feed_v1'))!.data);
    await commitSpaceRows(db, { assets: [{ id: 'friend_feed_v1', data: JSON.stringify({ ...emptyFriendFeed(), settings: { ...defaultFriendFeedSettings(), coverImages: { x: cover } } }) }] });
    const { pack, restore } = await transfer('旧的单用户');
    const text = await pack('text_only'), media = await pack('media_only');
    await wipe();
    await restore(text);
    const saved = await feed();
    await commitSpaceRows(db, { assets: [{ id: 'friend_feed_v1', data: JSON.stringify({ ...saved, settings: resolveFriendFeedSettings(saved.settings) }) }] });
    await restore(media);
    expect((await feed()).settings.coverImages).toEqual({ x: cover });
});

it('看板图是图床链接时，文字备份照常带走', async () => {
    const { pack, restore } = await transfer('旧的单用户');
    localStorage.setItem('tama_board_img', 'https://example.test/board.png');
    const text = await pack('text_only');
    await wipe();
    await restore(text);
    expect(localStorage.getItem('tama_board_img')).toBe('https://example.test/board.png');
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
    for (const format of ['旧的单用户', '当前用户'] as const) {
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
