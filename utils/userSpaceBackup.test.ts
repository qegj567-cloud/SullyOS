import { beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { AuthoredLive2DMotion, Live2DTouchGroup } from '../types';
import { editMotionTuning, readMotionTuning, writeMotionTuning } from './live2dMotionTuning';
import sampleMotion from '../skills/live2d-motion-authoring/examples/gentle-nod.motion3.json';
import { DB, openSpaceDB } from './db';
import { MCP_UNASSIGNED_CHATS, saveUserSpaces, readSpaceLocal, createSpaceStorage, SPACE_DELETIONS_KEY, isUserSpaceDeleting } from './userSpaces';
import { commitSpaceRows, readSpaceRow, readSpaceStore, inheritSpaceCharacters } from './userSpaceData';
import { LEGACY_MARKET_KEY, MARKET_RECORD_ID, readMarketRaw } from './vrWorld/marketStore';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { openBackupZip } from './backupZipReader';
import { putSharedImage, isSharedAssetReferenced } from './spaceAssets';
import { openCollaborationSpace } from '../features/collaboration/store';
import type { BackupMissingAsset } from './backupMissingAssets';
import { USER_LOCATION_STORAGE_KEY } from './userLocationPrivacy';
import { exportUserLocationSettings } from './userLocationBackup';
import { HELP_HISTORY_KEY } from './sullyHelpBackup';
import { DATE_STYLE_PRESETS } from './dateStylePresets';
import { outingWriter } from './companion/archive';
import { isVisibleChatMessage } from './chatMessageVisibility';
import { pickVoiceHydrationTargets } from './chatPerfHelpers';
import { getBackupReminderState, markBackupDone, setBackupReminderIntervalDays, shouldShowBackupReminder } from './backupReminder';
import { NAV_APPEARANCE_KEY, NAV_SLOTS_KEY } from './floatingSettings';
import { canMigrateLocalKey } from './independentUserRemap';
import { MIRRORED_KEYS } from './lsMirror';
import { SELF_PET_ID } from './desktopPet/self';
import { releasedPets } from './desktopPet/petRecord';
import { storyReceipt } from './storySummaryBoxes';

beforeEach(async () => {
    localStorage.clear();
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_backup', name: '乙' }]);
    for (const id of ['default', 'u_backup']) {
        const db = await openSpaceDB(id);
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).filter(n => n !== 'blob_assets').map(n => [n, []])), true);
    }
});

it('迁入独立用户时虚构剧情的分支、草稿和实际向量片共用新的剧情分区', async () => {
    const original = await openSpaceDB('default');
    const thread = 'story-theater:child';
    const root = { id: 'root', title: '原剧情', writesToCharacterMemory: false, archives: [] };
    const past = { date: '2020-02-03', convertedAt: 42, destination: 'palace', memoryIds: ['past-node'], skipped: 0, asRealPast: true };
    const note = { date: '2026-12-28', convertedAt: 43, destination: 'palace', memoryIds: ['note-node'], skipped: 0, creationNote: true };
    const child = { ...root, id: 'child', title: '分支剧情',
        branch: { rootId: 'root', parentId: 'root', name: '梦境', storyDate: '十年前', forkFloor: 0 },
        archives: [{ id: 'archive', strategy: 'vector', fromMessageId: 12, toMessageId: 12, memoryNodeIds: ['memory'],
            memoryConversions: { actor: past }, creationNotes: { actor: note } }],
        pendingArchiveReview: { id: 'pending', fromMessageId: 13, toMessageId: 13,
            items: [{ id: 'review-1', content: '保留的草稿', storyDate: '立春' }] },
    };
    await commitSpaceRows(original, { characters: [{ id: 'actor', name: '演员' }], story_theaters: [root, child], messages: [12, 13].map(id => ({
        id, charId: thread, role: 'assistant', content: '原文', timestamp: id, type: 'text',
        metadata: { source: 'story_theater', theaterId: 'child', theaterStoryDate: '立春' },
    })), memory_nodes: [{ id: 'memory', charId: thread, content: '独立记忆' },
        { id: 'past-node', charId: 'actor', content: '往事' }, { id: 'note-node', charId: 'actor', content: '纪念' }],
    memory_vectors: [{ memoryId: 'memory', charId: thread, dimensions: 2, vector: new Uint8Array(new Float32Array([1, 2]).buffer) }] });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'all')).arrayBuffer());
    const [imported] = await importUserSpaces(zip, false, { asNewUsers: true });
    const restored = await openSpaceDB(imported.id);
    const stories = await readSpaceStore(restored, 'story_theaters');
    const next = stories.find(item => item.branch);
    const nextRoot = stories.find(item => !item.branch);
    expect(next.id).not.toBe('child');
    expect(nextRoot.id).not.toBe('root');
    expect(next.branch).toEqual({ ...child.branch, rootId: nextRoot.id, parentId: nextRoot.id });
    expect(next.pendingArchiveReview).toEqual(child.pendingArchiveReview);
    const [actor] = await readSpaceStore(restored, 'characters');
    expect(actor.id).not.toBe('actor');
    const converted = storyReceipt(next.archives[0], actor.id, 'memory')!;
    const keptNote = storyReceipt(next.archives[0], actor.id, 'creationNote')!;
    for (const [actual, old, content] of [[converted, past, '往事'], [keptNote, note, '纪念']] as const) {
        expect(actual.memoryIds).not.toEqual(old.memoryIds);
        expect(actual).toEqual({ ...old, memoryIds: actual.memoryIds });
        expect(await readSpaceRow(restored, 'memory_nodes', actual.memoryIds[0])).toMatchObject({ charId: actor.id, content });
    }
    const nextThread = 'story-theater:' + next.id;
    expect((await readSpaceRow(restored, 'messages', 13)).charId).toBe(nextThread);
    expect((await readSpaceRow(restored, 'messages', 12)).metadata.theaterId).toBe(next.id);
    const nodeId = next.archives[0].memoryNodeIds[0];
    expect(nodeId).not.toBe('memory');
    expect((await readSpaceRow(restored, 'memory_nodes', nodeId)).charId).toBe(nextThread);
    const vector = await readSpaceRow(restored, 'memory_vectors', nodeId);
    expect(vector.charId).toBe(nextThread);
    expect(Array.from(new Float32Array(vector.vector.buffer))).toEqual([1, 2]);
});

describe('彼方存档按用户空间备份', () => {
    const mirror = (raw: string) => ({ id: 'ls_mirror_v1', data: { data: { [LEGACY_MARKET_KEY]: raw } } });
    const market = (raw: string | null) => ({ id: MARKET_RECORD_ID, raw });
    const row = (db: IDBDatabase) => readSpaceRow(db, 'vr_settings', MARKET_RECORD_ID);

    it.each(['full', 'text_only'] as const)('%s 只带每个空间的有效存档，按范围处理内嵌图片', async mode => {
        const first = await openSpaceDB('default'), second = await openSpaceDB('u_backup');
        const image = 'data:image/png;base64,QUJD';
        const raw = (name: string, photo = image) => JSON.stringify({ name, photo });
        localStorage.setItem(LEGACY_MARKET_KEY, raw('过期'));
        await commitSpaceRows(first, { vr_settings: [market(raw('甲'))] });
        await commitSpaceRows(second, { assets: [mirror(raw('乙'))] });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'all')).arrayBuffer());
        expect(await zip.file('user-spaces.json')!.async('string')).not.toContain(LEGACY_MARKET_KEY);
        await commitSpaceRows(first, { vr_settings: [market('本机')] });
        await commitSpaceRows(second, { assets: [mirror('本机镜像')] });
        await importUserSpaces(zip);
        const photo = mode === 'full' ? image : '';
        expect(await readMarketRaw()).toBe(raw('甲', photo));
        expect(await row(second)).toEqual(market(raw('乙', photo)));
        for (const id of ['default', 'u_backup']) expect(readSpaceLocal(id)[LEGACY_MARKET_KEY]).toBeUndefined();
    });

    it('圣诞合照按用户筛选，文字保留照片编号，媒体只补图，独立用户改用新编号', async () => {
        const first = await openSpaceDB('default'), second = await openSpaceDB('u_backup');
        const print = (name: string) => putSharedImage(new Blob([name], { type: 'image/png' }));
        const one = await print('甲合照'), two = await print('乙合照');
        const raw = (photo: string, seed = 21) => JSON.stringify({ seed, kanataChristmas: { version: 1, completed: ['caian', 'aiven'], photo } });
        await commitSpaceRows(first, { vr_settings: [market(raw(one))] });
        await commitSpaceRows(second, { vr_settings: [market(raw(two))] });
        const archive = async (mode: 'full' | 'text_only' | 'media_only', scope: 'current' | 'all') =>
            JSZip.loadAsync(await (await exportUserSpaces(mode, scope)).arrayBuffer());
        const full = await archive('full', 'current'), text = await archive('text_only', 'all');
        const media = await archive('media_only', 'all'), personal = await archive('media_only', 'current');
        const images = async (zip: JSZip) => JSON.parse(await zip.file('user-spaces.json')!.async('string')).blobs.map((item: any) => item.id);
        expect(await images(personal)).toEqual([one.slice(8)]);
        expect(await images(text)).toEqual([]);
        expect((await images(media)).sort()).toEqual([one.slice(8), two.slice(8)].sort());
        for (const db of [first, second]) await commitSpaceRows(db, { vr_settings: [market(null)] });
        for (const ref of [one, two]) await DB.deleteBlobAsset(ref.slice(8));
        await importUserSpaces(text);
        expect(await row(second)).toEqual(market(raw(two)));
        expect(await DB.getBlobAsset(two.slice(8))).toBeNull();
        await commitSpaceRows(first, { vr_settings: [market(raw(one, 43))] });
        await importUserSpaces(media);
        expect(await row(first)).toEqual(market(raw(one, 43)));
        expect(await (await DB.getBlobAsset(two.slice(8)))?.text()).toBe('乙合照');
        const [imported] = await importUserSpaces(full, false, { asNewUsers: true });
        const copied = JSON.parse((await row(await openSpaceDB(imported.id))).raw).kanataChristmas.photo;
        expect(copied).not.toBe(one);
        expect(await (await DB.getBlobAsset(copied.slice(8)))?.text()).toBe('甲合照');
    });

    it('旧键只属于原空间，清空标记优先于旧键，媒体包不覆盖进度', async () => {
        const first = await openSpaceDB('default'), second = await openSpaceDB('u_backup');
        await commitSpaceRows(first, { vr_settings: [market(null)] });
        localStorage.setItem(LEGACY_MARKET_KEY, '过期');
        createSpaceStorage(localStorage, 'u_backup').setItem(LEGACY_MARKET_KEY, '未能解析的原串');
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
        const images = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'all')).arrayBuffer());
        await importUserSpaces(zip);
        expect(await row(first)).toEqual(market(null));
        expect(await row(second)).toEqual(market('未能解析的原串'));
        await commitSpaceRows(second, { vr_settings: [market('最新进度')] });
        await importUserSpaces(images);
        expect(await row(second)).toEqual(market('最新进度'));
        const mixed = JSON.parse(await images.file('user-spaces.json')!.async('string'));
        const page = 'spaces/u_backup/vr_settings.0.json';
        mixed.spaces.find((space: any) => space.id === 'u_backup').stores.vr_settings = [page];
        images.file(page, JSON.stringify([market('夹带的存档')]));
        images.file('user-spaces.json', JSON.stringify(mixed));
        await expect(importUserSpaces(images)).rejects.toThrow('备份数据表无效');
        expect(await row(second)).toEqual(market('最新进度'));
    });

    it('旧多用户包直接入库，无存档覆盖本机时不让旧镜像复活', async () => {
        const first = await openSpaceDB('default'), second = await openSpaceDB('u_backup');
        await commitSpaceRows(first, { assets: [mirror('过期')], vr_settings: [market('过期')] });
        const raw = JSON.stringify({ text: '乙'.repeat(2800000) });
        const zip = new JSZip();
        zip.file('user-spaces.json', JSON.stringify({ format: 'sully-user-spaces', version: 1, mode: 'full', blobs: [], spaces: [
            { id: 'default', name: '甲', stores: { vr_settings: [] }, local: {} },
            { id: 'u_backup', name: '乙', stores: {}, local: { [LEGACY_MARKET_KEY]: raw } },
        ] }));
        const write = localStorage.setItem.bind(localStorage);
        const guard = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
            if (key.endsWith(LEGACY_MARKET_KEY)) throw new DOMException('空间已满', 'QuotaExceededError');
            write(key, value);
        });
        try { await importUserSpaces(zip); } finally { guard.mockRestore(); }
        expect(await row(first)).toEqual(market(null));
        expect(await row(second)).toEqual(market(raw));
        expect(readSpaceLocal('u_backup')[LEGACY_MARKET_KEY]).toBeUndefined();
    });
});

it('更新公告的中断标记不随备份或独立用户迁移，恢复保留本机状态', async () => {
    const key = 'sullyos_notice_update_popup_progress_v1';
    localStorage.setItem(key, 'sullyos_update_20261216_desktop_pet_seen');
    expect(canMigrateLocalKey(key)).toBe(false);
    expect(MIRRORED_KEYS).not.toContain(key);
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
    expect(await zip.file('user-spaces.json')!.async('string')).not.toContain(key);
    localStorage.setItem(key, 'local-notice');
    await importUserSpaces(zip);
    expect(localStorage.getItem(key)).toBe('local-notice');
});

it('恢复多用户 ZIP 保留打包之后完成的备份时间，并恢复包内的提醒频率', async () => {
    const now = Date.now();
    const stale = now - 10 * 86400000;
    markBackupDone(stale);
    setBackupReminderIntervalDays(1);
    const reader = await openBackupZip(await exportUserSpaces('full', 'all'));
    try {
        markBackupDone(now);
        setBackupReminderIntervalDays(7);
        await importUserSpaces(reader);
        expect(getBackupReminderState()).toMatchObject({ intervalDays: 1, lastBackupAt: now });
        expect(shouldShowBackupReminder(now)).toBe(false);
    } finally { await reader.close(); }
});

it.each([
    ['full', 'all'], ['text_only', 'current'], ['media_only', 'all'],
] as const)('%s / %s 导出不带悬浮球外观，恢复保留本机各自的颜色和图片', async (mode, scope) => {
    const appearance = JSON.stringify({ color: '#123456', image: 'data:image/webp;base64,QUJD' });
    const second = createSpaceStorage(localStorage, 'u_backup');
    localStorage.setItem(NAV_APPEARANCE_KEY, appearance);
    localStorage.setItem(NAV_SLOTS_KEY, '["Chat"]');
    expect(second.getItem(NAV_APPEARANCE_KEY)).toBeNull();
    second.setItem(NAV_APPEARANCE_KEY, '{"color":"#abcdef"}');
    expect(MIRRORED_KEYS).not.toContain(NAV_APPEARANCE_KEY);
    expect(canMigrateLocalKey(NAV_APPEARANCE_KEY)).toBe(false);

    const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, scope)).arrayBuffer());
    const manifest = await zip.file('user-spaces.json')!.async('string');
    expect(manifest).not.toContain(NAV_APPEARANCE_KEY);
    localStorage.setItem(NAV_APPEARANCE_KEY, '{"color":"#111111"}');
    second.setItem(NAV_APPEARANCE_KEY, appearance);
    localStorage.removeItem(NAV_SLOTS_KEY);
    await importUserSpaces(zip);
    expect(localStorage.getItem(NAV_APPEARANCE_KEY)).toBe('{"color":"#111111"}');
    expect(second.getItem(NAV_APPEARANCE_KEY)).toBe(appearance);
    expect(localStorage.getItem(NAV_SLOTS_KEY)).toBe(mode === 'media_only' ? null : '["Chat"]');
});

it('备份中夹带的悬浮球图片不会写入现有用户或迁入新用户', async () => {
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    manifest.spaces[0].local[NAV_APPEARANCE_KEY] = '{"image":"data:image/webp;base64,QUJD"}';
    zip.file('user-spaces.json', JSON.stringify(manifest));
    await importUserSpaces(zip);
    expect(localStorage.getItem(NAV_APPEARANCE_KEY)).toBeNull();
    const [imported] = await importUserSpaces(zip, false, { asNewUsers: true });
    expect(readSpaceLocal(imported.id)[NAV_APPEARANCE_KEY]).toBeUndefined();
});

it('整合备份可以中途取消、重新导出并还原角色', async () => {
    const controller = new AbortController();
    const db = await openSpaceDB('default');
    const character = { id: 'mobile-backup', name: '旧手机角色' };
    await commitSpaceRows(db, { characters: [character] });
    const reason = new Error('用户中途取消');
    await expect(exportUserSpaces('full', 'current', () => controller.abort(reason), {includeBackendConnection:false,includeApiKeys:false}, undefined, controller.signal)).rejects.toBe(reason);
    const retry = new AbortController();
    const reader = await openBackupZip(await exportUserSpaces('full', 'current', undefined, {includeBackendConnection:false,includeApiKeys:false}, undefined, retry.signal));
    try {
        await commitSpaceRows(db, { characters: [] }, true);
        expect(await readSpaceStore(db, 'characters')).toEqual([]);
        await importUserSpaces(reader);
        expect(await readSpaceStore(db, 'characters')).toContainEqual(expect.objectContaining(character));
    } finally {
        await reader.close();
    }
});

const touchGroups: Live2DTouchGroup[] = [
    { label: '刘海', elementIds: ['part:hair', 'drawable:ArtMesh10'], part: 'hair' },
    { label: '配饰', elementIds: ['drawable:ArtMesh13'] },
];
const nodParameters = sampleMotion.Curves.map(({ Id }) => {
    const range = Id === 'ParamAngleY' ? 30 : 1;
    return { id: Id, min: -range, max: range, defaultValue: 0 };
});
const tunedNod = writeMotionTuning(editMotionTuning(readMotionTuning(sampleMotion as AuthoredLive2DMotion, nodParameters),
    { type: 'key', id: 'ParamAngleY', index: 6, value: -4 }));
const authoredAction = {
    id: 'custom-motion-hair', kind: 'motion', name: '轻轻点头', source: 'custom', file: '', permission: 'manual', tags: [],
    authoredMotion: tunedNod, parameterIds: tunedNod.Curves.map(curve => curve.Id),
} as const;
const touchModel = {
    version: 1, format: 'live2d', assetId: 'touch-calibration-model', modelPath: 'test.model3.json',
    fileName: 'test', byteLength: 4, fileCount: 1, importedAt: 1, actions: [authoredAction], lipSyncParameterIds: [],
    touchBindings: [{ elementId: 'part:hair', zone: 'head', part: 'hair', source: 'ai' }],
    touchGroups,
    touchRegions: [{ id: 'face', zone: 'face', part: 'face', shape: 'ellipse', x: .5, y: .4, width: .2, height: .2 }],
    activeWardrobeActionId: 'scarf',
} as const;

it('单个 Live2D 的独立模型 ZIP 恢复原模型文件与校准，可直接在新角色配置中读取', async () => {
    const { readdir, readFile } = await import('node:fs/promises');
    const { fileURLToPath } = await import('node:url');
    const { join } = await import('node:path');
    const { createHash } = await import('node:crypto');
    const { saveLive2DModelFromZip } = await import('./live2dModelStore');
    const { createAvatarModelBackup, restoreAvatarModelBackup } = await import('./avatarModelBackup');
    // Use the shipped Cubism files as a user-imported ZIP. A built-in reference alone has no source Blob.
    const root = fileURLToPath(new URL('../public/sully/live2d-2k/', import.meta.url));
    const zip = new JSZip();
    for (const file of await readdir(root)) {
        if (/\.json$|\.moc3$/.test(file)) zip.file(file, await readFile(join(root, file)));
    }
    zip.file('Sully.2048/texture_00.png', await readFile(join(root, 'Sully.2048/texture_00.png')));
    const original = await zip.generateAsync({ type: 'blob' });
    const loaded = await saveLive2DModelFromZip(new File([original], 'model.zip'));
    const calibrated = { ...loaded, actions: [...loaded.actions, authoredAction], touchBindings: [...touchModel.touchBindings], touchGroups, touchRegions: [...touchModel.touchRegions] };
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [{ id: 'source-model-owner', name: '模型角色', videoAvatar: calibrated }] });
    const portable = await createAvatarModelBackup();
    await commitSpaceRows(db, { characters: [{ id: 'destination-model-owner', name: '模型角色' }] }, true);
    await DB.deleteBlobAsset(calibrated.assetId);
    const changed = vi.fn();
    const result = await restoreAvatarModelBackup(portable, undefined, changed);
    expect(result).toEqual({ skipped: 0 });
    expect((await DB.getCharacter('destination-model-owner'))?.videoAvatar).toEqual(calibrated);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ id: 'destination-model-owner', videoAvatar: calibrated }), calibrated);
    const restored = await DB.getBlobAsset(calibrated.assetId);
    const checksum = async (blob: Blob) => createHash('sha256').update(new Uint8Array(await blob.arrayBuffer())).digest('hex');
    expect(restored).toBeTruthy();
    expect(await checksum(restored!)).toBe(await checksum(original));
});

it.each([
    ['text_only', 'current'], ['full', 'current'], ['text_only', 'all'], ['full', 'all'],
] as const)('%s / %s 备份实际恢复当前和衣柜模型的精细触摸校准', async (mode, scope) => {
    const db = await openSpaceDB('default');
    const secondDb = await openSpaceDB('u_backup');
    const spare = { ...touchModel, assetId: 'touch-spare', touchBindings: [], touchGroups: [], touchRegions: [] };
    const char = { id: 'touch-owner', name: '角色', videoAvatar: touchModel, videoAvatarWardrobe: [spare] };
    for (const model of [touchModel, spare]) await DB.putBlobAsset(model.assetId, new Blob(['moc3']));
    await commitSpaceRows(db, { characters: [char] });
    const secondChar = { id: 'second-touch-owner', name: '另一位角色', videoAvatar: spare };
    await commitSpaceRows(secondDb, { characters: [secondChar] });
    const zip = await openBackupZip(await exportUserSpaces(mode, scope));
    try {
        await commitSpaceRows(db, { characters: [] }, true);
        await commitSpaceRows(secondDb, { characters: [] }, true);
        await DB.deleteBlobAsset(touchModel.assetId);
        await importUserSpaces(zip);
        expect(await DB.getCharacter(char.id)).toMatchObject(char);
        const others = await readSpaceStore(secondDb, 'characters');
        if (scope === 'all') expect(others).toEqual([expect.objectContaining(secondChar)]);
        else expect(others).toEqual([]);
        expect(await (await DB.getBlobAsset(touchModel.assetId))?.text()).toBe(mode === 'full' ? 'moc3' : undefined);
    } finally { await zip.close(); }
});

it('迁入独立用户时分配新角色与模型素材 ID，保留 Cubism 模型自己的校准编号', async () => {
    const db = await openSpaceDB('default');
    const { touchGroups: expectedGroups, ...legacyModel } = touchModel;
    const legacy = { ...legacyModel, assetId: 'old-live2d', touchRegions: [{ ...legacyModel.touchRegions[0], id: 'hair' }] };
    await commitSpaceRows(db, { characters: [{ id: 'hair', name: '测试角色', videoAvatar: touchModel, videoAvatarWardrobe: [legacy] }] });
    for (const config of [touchModel, legacy]) await DB.putBlobAsset(config.assetId, new Blob(['moc3']));
    const reader = await openBackupZip(await exportUserSpaces('full', 'current'));
    try {
        const [space] = await importUserSpaces(reader, false, { asNewUsers: true });
        const [copied] = await readSpaceStore(await openSpaceDB(space.id), 'characters');
        expect(copied.id).not.toBe('hair');
        expect(copied.videoAvatar.assetId).not.toBe(touchModel.assetId);
        expect(copied.videoAvatarWardrobe[0].assetId).not.toBe(legacy.assetId);
        expect(copied.videoAvatar.touchGroups).toEqual(expectedGroups);
        expect(copied.videoAvatar.actions).toEqual(touchModel.actions);
        expect(copied.videoAvatar.touchBindings).toEqual(touchModel.touchBindings);
        expect(copied.videoAvatarWardrobe[0]).not.toHaveProperty('touchGroups');
        expect(copied.videoAvatarWardrobe[0].touchBindings).toEqual(legacy.touchBindings);
        expect(copied.videoAvatarWardrobe[0].touchRegions).toEqual(legacy.touchRegions);
    } finally { await reader.close(); }
});

it.each([false, true])('没有补丁的旧媒体包补回模型文件并保留本机校准（本机已清空分组：%s）', async clearGroups => {
    const db = await openSpaceDB('default');
    const spare = { ...touchModel, assetId: 'wardrobe-model', activeWardrobeActionId: 'ribbon' };
    const char = { id: 'touch-owner', name: '角色', videoAvatar: touchModel, videoAvatarWardrobe: [spare] };
    await commitSpaceRows(db, { characters: [char] });
    for (const model of [touchModel, spare]) await DB.putBlobAsset(model.assetId, new Blob(['moc3']));
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    const path = manifest.spaces[0].stores.characters[0];
    const [exported] = JSON.parse(await zip.file(path)!.async('string'));
    for (const config of [exported.videoAvatar, ...exported.videoAvatarWardrobe]) {
        expect(config.actions).toEqual([]);
        expect(config).not.toHaveProperty('touchBindings');
        expect(config).not.toHaveProperty('touchGroups');
        expect(config).not.toHaveProperty('touchRegions');
    }
    // Older media ZIPs contain the full model configuration, including ellipses.
    zip.file(path, JSON.stringify([{ ...exported, videoAvatar: touchModel, videoAvatarWardrobe: [spare] }]));
    delete manifest.spaces[0].imagePatches;
    zip.file('user-spaces.json', JSON.stringify(manifest));
    const newBindings = [{ elementId: 'part:hands', zone: 'hand', part: 'hand', source: 'manual' }];
    const currentGroups = clearGroups ? [] : [{ label: '袖口', elementIds: ['part:hands'] }];
    const edited = { ...authoredAction, name: '改过的动作', authoredMotion: { ...sampleMotion, Curves: sampleMotion.Curves.slice(0, 1),
        Meta: { ...sampleMotion.Meta, CurveCount: 1, TotalSegmentCount: 12, TotalPointCount: 13 } }, parameterIds: ['ParamAngleY'] };
    const current = { ...spare, actions: [edited], touchBindings: newBindings, touchGroups: currentGroups, touchRegions: [], activeWardrobeActionId: 'other' };
    const shelved = { ...touchModel, actions: [], touchBindings: undefined, touchGroups: undefined, touchRegions: undefined };
    await commitSpaceRows(db, { characters: [{ ...char, videoAvatar: current, videoAvatarWardrobe: [shelved] }] });
    await DB.deleteBlobAsset(spare.assetId);
    const reader = await openBackupZip(await zip.generateAsync({ type: 'blob' }));
    try {
        await importUserSpaces(reader);
        const restored = await DB.getCharacter(char.id);
        expect(restored?.videoAvatar).toMatchObject({ assetId: spare.assetId, touchBindings: newBindings, touchGroups: currentGroups, touchRegions: [], activeWardrobeActionId: 'ribbon' });
        expect(restored?.videoAvatarWardrobe?.map(model => model.assetId)).toEqual([touchModel.assetId]);
        expect(restored?.videoAvatar).toMatchObject({ actions: [edited] });
        expect(restored?.videoAvatarWardrobe?.[0]).toMatchObject({ actions: [] });
        expect(restored?.videoAvatarWardrobe?.[0]).not.toHaveProperty('touchBindings');
        expect(restored?.videoAvatarWardrobe?.[0]).not.toHaveProperty('touchGroups');
        expect(restored?.videoAvatarWardrobe?.[0]).not.toHaveProperty('touchRegions');
        expect(await (await DB.getBlobAsset(spare.assetId))?.text()).toBe('moc3');
    } finally { await reader.close(); }
});

it.each([
    ['full', 'current'],
    ['text_only', 'all'],
] as const)('%s 备份恢复零点日程和凌晨独白', async (mode, scope) => {
    const charId = 'night-reader';
    const date = '2026-12-11';
    const schedule = {
        id: `${charId}_${date}`, charId, date, generatedAt: Date.parse('2026-12-11T00:01:00+08:00'),
        slots: [
            { startTime: '00:00', activity: '读完这一页再睡' },
            { startTime: '08:00', activity: '到图书馆还书' },
        ],
        flowNarrative: { preDawn: '还醒着，手边的书刚翻开。', morning: '出门前带上那本书。' },
    };
    await DB.saveDailySchedule(schedule);
    const reader = await openBackupZip(await exportUserSpaces(mode, scope));
    try {
        await DB.deleteDailySchedule(charId, date);
        expect(await DB.getDailySchedule(charId, date)).toBeNull();
        await importUserSpaces(reader);
        expect(await DB.getDailySchedule(charId, date)).toEqual(schedule);
    } finally {
        await reader.close();
    }
});

it('reopens recorded audio locally, and restores the transcript and camera timeline from portable backup', async () => {
    const charId = 'voice-camera-archive', writer = outingWriter(charId, 'outing');
    const voice = await DB.saveMessage({ charId, role: 'user', type: 'text', timestamp: 1500, content: '请听', metadata: { userVoice: 'recorded' } },
        { originalText: '请听', blob: new Blob(['original microphone bytes'], { type: 'audio/wav' }) });
    const observation = { text: '镜头扫过招牌', from: 1000, to: 2000 };
    const clip = await writer.summary(observation);
    expect(await writer.summary(observation)).toBe(clip);
    expect(await (await DB.getMessageVoice(voice))?.blob?.text()).toBe('original microphone bytes');
    const zip = await exportUserSpaces('full', 'current');
    await DB.deleteMessages([voice, clip]); await importUserSpaces(await openBackupZip(zip));
    const rows = await DB.getCompanionMessages(charId, 'outing');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ timestamp: 1000, metadata: { clipFrom: 1000, clipTo: 2000 } });
    expect(rows[0].content).toContain('同行视频摘要'); expect(isVisibleChatMessage(rows[0], true)).toBe(true);
    expect(await DB.getMessageVoice(voice)).toBeNull();
    const messages = await DB.getMessagesByCharId(charId);
    expect(pickVoiceHydrationTargets(messages.filter(m => m.role === 'user'), () => false, new Set()).map(m => m.id)).toEqual([voice]);
    await DB.deleteMessages(rows.map(m => m.id));
    expect(await DB.getCompanionMessages(charId)).toEqual([]);
    expect((await DB.getMessagesByCharId(charId)).find(m => m.id === voice)?.content).toBe('请听');
});

it('彼方读书卡随文字备份迁入独立用户后，保留书、批注、原句与本轮段落的关联', async () => {
    const db = await openSpaceDB('default');
    const charId = 'library-reader', novelId = 'library-book', noteId = 'library-note';
    const source = '镜中的我变成了狗。纸条上印着 blobref:printed_in_a_novel。', note = '那双耳朵太熟悉了。';
    const meta = { vrCard:true, room:'library', novelId, novelTitle:'镜子', activity:'翻书', segRange:[0,1], readingTotalSegments:1, readingSummary:'书中角色变成了狗。',
        annotationIds:[noteId], annotationExcerpts:[note], annotationRefs:[{ id:noteId, segIdx:0, text:note, sourceQuote:source }] };
    await commitSpaceRows(db, {
        characters:[{ id:charId, name:'读者', memories:[], vrState:{enabled:true, novelBookmarks:{[novelId]:1}} }],
        vr_novels:[{id:novelId,title:'镜子',segments:[{idx:0,text:source,chars:source.length}]}],
        vr_annotations:[{id:noteId,novelId,segIdx:0,authorId:charId,content:note}],
        messages:[{id:81,charId,role:'assistant',type:'vr_card',timestamp:1000,content:source,metadata:meta}],
    });
    const zip = await openBackupZip(await exportUserSpaces('text_only','current'));
    const [independent] = await importUserSpaces(zip, false, {asNewUsers:true});
    const other = await openSpaceDB(independent.id);
    const card = await readSpaceRow(other,'messages',81);
    const restoredBook = await readSpaceRow(other,'vr_novels',card.metadata.novelId);
    const restoredNote = await readSpaceRow(other,'vr_annotations',card.metadata.annotationRefs[0].id);
    expect(card.charId).not.toBe(charId);
    expect(restoredBook.segments[0].text).toBe(source);
    expect(card.content).toBe(source);
    expect(restoredNote).toMatchObject({novelId:restoredBook.id,authorId:card.charId,content:note});
    expect(card.metadata).toMatchObject({ readingSummary:meta.readingSummary, segRange:[0,1], annotationRefs:[{segIdx:0,text:note,sourceQuote:source}] });
});

it.each(['full', 'media_only', 'text_only'] as const)('round-trips independent character camera compositions through a %s backup', async mode => {
    const db = await openSpaceDB('default');
    const callPlacements = { video: { x: 18, y: 9, scale: 2, angle: -90 }, companion: { x: -2, y: 5, scale: 0.75, angle: 19 } };
    const char = { id: 'framed', name: '演示', memories: [], companionAvatar: { version: 1, source: 'date', videoCallCameraChoice: 'chibi', callPlacements } };
    await commitSpaceRows(db, { characters: [char] });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());
    await commitSpaceRows(db, { characters: [{ ...char, companionAvatar: undefined }] });
    await importUserSpaces(zip);
    const restored = (await readSpaceStore(db, 'characters')).find(c => c.id === char.id);
    // 构图是设置，不是图片：媒体包不改它
    expect(restored.companionAvatar?.callPlacements).toEqual(mode === 'media_only' ? undefined : callPlacements);
    expect(restored.companionAvatar?.videoCallCameraChoice).toBe(mode === 'media_only' ? undefined : 'chibi');
    });

it('restores the companion selections and regional video profiles from an all-users backup', async () => {
    const settings = {
        companionDialogueApi: { baseUrl: 'https://chat.example/v1', model: 'demo', apiKey: 'local-test' },
        companionKeepAwake: false, companionContinueAway: false, companionQuickReply: true,
        companionQuickApi: { baseUrl: 'https://quick.example/v1', model: 'quick-demo', apiKey: 'quick-test' },
        companionSttProvider: 'elevenlabs', companionTtsProvider: 'fishaudio', companionVideoProvider: 'minimax-overseas',
        companionVideoProfiles: { 'minimax-overseas': { provider: 'minimax-overseas', baseUrl: 'https://api.minimax.io/v1', model: 'demo', apiKey: 'video-test' } },
    };
    localStorage.setItem('os_api_config', JSON.stringify(settings));
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
    localStorage.removeItem('os_api_config');
    await importUserSpaces(zip);
    expect(JSON.parse(localStorage.getItem('os_api_config')!)).toEqual(settings);
});

describe('companion experience backup round trips', () => {
    it('合并后的立绘管理仍沿用原数据：整合导出恢复背景、默认立绘、皮肤、自定义情绪和共享图片', async () => {
        const ref = await putSharedImage(new Blob(['date-artwork-roundtrip'], { type: 'image/png' }));
        const original = { id: 'date-artwork', name: '立绘备份', memories: [], dateBackground: 'https://example.com/scene.jpg', dateEntryBackground: ref,
            sprites: { normal: ref, chibi: ref }, customDateSprites: ['excited'], activeSkinSetId: 'winter',
            dateSkinSets: [{ id: 'winter', name: '冬装', sprites: { excited: ref, happy: 'https://example.com/happy.png' } }] };
        for (const scope of ['current', 'all'] as const) {
            await commitSpaceRows(await openSpaceDB('default'), { characters: [original] }, true);
            const archive = await exportUserSpaces('full', scope);
            await commitSpaceRows(await openSpaceDB('default'), { characters: [] }, true);
            const zip = await openBackupZip(archive);
            try { await importUserSpaces(zip); } finally { await zip.close(); }
            expect(await DB.getCharacter(original.id)).toMatchObject(original);
            expect(await (await DB.getBlobAsset(ref.slice(8)))!.text()).toBe('date-artwork-roundtrip');
        }
    });
    it('入口背景的链接随文字迁入，本地上传随媒体包补回匹配角色', async () => {
        const db = await openSpaceDB('default');
        const image = await putSharedImage(new Blob(['entry-file'], { type: 'image/png' }));
        const url = 'https://example.com/entry.jpg';
        const roles = [{ id: 'local', name: '本地图', dateEntryBackground: image }, { id: 'link', name: '链接图', dateEntryBackground: url }];
        await commitSpaceRows(db, { characters: roles }, true);
        const text = await openBackupZip(await exportUserSpaces('text_only', 'current'));
        try {
            const [space] = await importUserSpaces(text, false, { asNewUsers: true });
            const imported = await readSpaceStore(await openSpaceDB(space.id), 'characters');
            expect(imported.find(row => row.name === '链接图')?.dateEntryBackground).toBe(url);
            expect(imported.find(row => row.name === '本地图')?.dateEntryBackground).toBe('');
        } finally { await text.close(); }
        const media = await openBackupZip(await exportUserSpaces('media_only', 'current'));
        try {
            await commitSpaceRows(db, { characters: [{ id: 'local', name: '保留本地名字', dateEntryBackground: '' }, { id: 'other', name: '其他角色' }] }, true);
            await DB.deleteBlobAsset(image.slice(8));
            await importUserSpaces(media);
            expect(await DB.getCharacter('local')).toMatchObject({ name: '保留本地名字', dateEntryBackground: image });
            expect(await (await DB.getBlobAsset(image.slice(8)))!.text()).toBe('entry-file');
            expect(await DB.getCharacter('link')).toBeFalsy();
            expect((await DB.getCharacter('other'))?.dateEntryBackground).toBeUndefined();
        } finally { await media.close(); }
    });
    const role = {
        id: 'date-backup', name: '陪伴备份', memories: [],
        dateActionChoicesEnabled: true, dateAvatarOnly: true,
        dateStyleConfig: { style: 'lyrical', tone: 'push_pull', pov: 'first-you', sceneSeed: '私人场景', extra: '私人补充', digDeeper: false },
        dateExtraPresets: [
            { id: 'legacy', name: '旧预设', content: '旧补充' },
            { id: 'full', name: '完整预设', content: '新补充', experience: { style: 'plain', tone: 'daily_warm', sceneSeed: '', extra: '新补充', digDeeper: false } },
            ...DATE_STYLE_PRESETS.map(style => ({ id: `style-${style.id}`, name: style.label, content: '', experience: { style: style.id } })),
        ],
    };
    it.each(['full', 'text_only'] as const)('%s 实际导出再恢复个人和全部用户，完整保留新旧预设', async mode => {
        for (const scope of ['current', 'all'] as const) {
            const row = { id: 123, charId: role.id, role: 'assistant', type: 'text', content: '角色正文', timestamp: 1, metadata: { source: 'date', dateActionChoices: [{ kind: 'daily', text: '尚未选择的建议' }] } };
            await commitSpaceRows(await openSpaceDB('default'), { characters: [role], messages: [row] }, true);
            const archive = await exportUserSpaces(mode, scope);
            await commitSpaceRows(await openSpaceDB('default'), { characters: [{ ...role, dateStyleConfig: {}, dateExtraPresets: [] }] }, true);
            const zip = await openBackupZip(archive);
            try { await importUserSpaces(zip); } finally { await zip.close(); }
            const restored = (await readSpaceStore(await openSpaceDB('default'), 'characters'))[0];
            expect(restored.dateStyleConfig).toEqual(role.dateStyleConfig);
            expect(restored.dateExtraPresets).toEqual(role.dateExtraPresets);
            expect(restored).toMatchObject({ dateActionChoicesEnabled: true, dateAvatarOnly: true });
            const restoredRow = (await readSpaceStore(await openSpaceDB('default'), 'messages'))[0];
            expect(restoredRow.content).toBe('角色正文');
            expect(restoredRow.metadata.dateActionChoices).toEqual(row.metadata.dateActionChoices);
        }
    });
    it('迁入独立用户保留体验，媒体补图不覆盖目标用户的文字配置', async () => {
        await commitSpaceRows(await openSpaceDB('default'), { characters: [role] }, true);
        const text = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current')).arrayBuffer());
        const media = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());
        const imported = await importUserSpaces(text, false, { asNewUsers: true });
        expect(imported).toHaveLength(1);
        const copy = (await readSpaceStore(await openSpaceDB(imported[0].id), 'characters'))[0];
        expect(copy.dateExtraPresets).toEqual(role.dateExtraPresets);
        expect(copy.dateStyleConfig).toEqual(role.dateStyleConfig);
        expect(copy).toMatchObject({ dateActionChoicesEnabled: true, dateAvatarOnly: true });
        const changed = { ...role, dateAvatarOnly: false, dateStyleConfig: { ...role.dateStyleConfig, sceneSeed: '目标用户的新场景' } };
        await commitSpaceRows(await openSpaceDB('default'), { characters: [changed] }, true);
        await importUserSpaces(media);
        expect((await readSpaceStore(await openSpaceDB('default'), 'characters'))[0]).toMatchObject({ dateAvatarOnly: false, dateStyleConfig: { sceneSeed: '目标用户的新场景' } });
    });
});

describe('saved location settings in space backups', () => {
    const config = { enabled: true, provider: 'geoapify' as const, geoapifyKey: 'fixture-key', characterIds: ['fixture-role'],
        regions: [{ id: 'home', name: '家', latitude: 31, longitude: 121, radiusKm: 2 }] };
    const view = (id: string) => createSpaceStorage(localStorage, id);
    const read = (id: string) => exportUserLocationSettings(view(id));
    const archive = async (mode: 'full' | 'text_only' | 'media_only', scope: 'current' | 'all' = 'all') =>
        JSZip.loadAsync(await (await exportUserSpaces(mode, scope)).arrayBuffer());

    it.each(['full', 'text_only'] as const)('restores each user’s audience with shared settings in %s backups', async mode => {
        view('default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify(config));
        view('u_backup').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify({ ...config, characterIds: [] }));
        const zip = await archive(mode);
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        expect(manifest.userLocation.audiences).toEqual({ default: config.characterIds, u_backup: [] });
        expect(manifest.userLocation.settings).not.toHaveProperty('characterIds');
        localStorage.clear();
        await importUserSpaces(zip);
        expect(read('default')).toEqual(config);
        expect(read('u_backup')).toEqual({ ...config, characterIds: [] });
    });
    it('preserves all-within-space selection without exporting or overwriting other user audiences', async () => {
        const { characterIds: _, ...all } = config;
        view('default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify(all));
        view('u_backup').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify({ ...config, characterIds: ['other-private-role'] }));
        const zip = await archive('text_only', 'current');
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        expect(manifest.userLocation.audiences).toEqual({ default: null });
        expect(JSON.stringify(manifest)).not.toContain('other-private-role');
        view('default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify({ enabled: false, regions: [], characterIds: [] }));
        await importUserSpaces(zip);
        expect(read('default')).toEqual(all);
        expect(read('u_backup')?.characterIds).toEqual(['other-private-role']);
    });
    it.each(['missing', 'invalid', 'extra'] as const)('rejects %s audience before replacing records', async defect => {
        view('default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify(config));
        const zip = await archive('full');
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        if (defect === 'missing') delete manifest.userLocation.audiences.u_backup;
        if (defect === 'invalid') manifest.userLocation.audiences.default = 'all';
        if (defect === 'extra') manifest.userLocation.audiences.u_unknown = null;
        zip.file('user-spaces.json', JSON.stringify(manifest));
        await DB.saveCharacter({ id: 'location-fixture', name: '保留' } as any);
        await expect(importUserSpaces(zip)).rejects.toThrow('真实定位授权范围');
        expect((await DB.getCharacter('location-fixture'))?.name).toBe('保留');
        expect(read('default')).toEqual(config);
    });
    it('media, legacy and independent-user imports preserve destination location settings', async () => {
        view('default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify(config));
        const zip = await archive('full'), media = await archive('media_only');
        expect(JSON.parse(await media.file('user-spaces.json')!.async('string')).userLocation).toBeUndefined();
        const destination = { enabled: false, regions: [], characterIds: [] };
        view('default').setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify(destination));
        await importUserSpaces(media);
        expect(read('default')).toEqual(destination);
        const imported = await importUserSpaces(zip, false, { asNewUsers: true });
        expect(read('default')).toEqual(destination);
        for (const space of imported) expect(read(space.id)?.characterIds).toEqual([]);
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        delete manifest.userLocation;
        zip.file('user-spaces.json', JSON.stringify(manifest));
        await importUserSpaces(zip);
        expect(read('default')).toEqual(destination);
    });
    it('does not upload an apparently complete archive when saved settings are unreadable', async () => {
        localStorage.setItem(USER_LOCATION_STORAGE_KEY, '{broken');
        await expect(exportUserSpaces('text_only', 'all')).rejects.toThrow('真实定位设置无法读取');
    });
});

describe('space backup and asset ownership', () => {
    it('exports intact records and files despite missing images, reporting their users and locations without changing live data', async () => {
        const missing = 'blobref:img_missing_backup_test';
        const available = await putSharedImage(new Blob(['remaining-image'], { type: 'image/png' }));
        const original = { id: 'missing-owner', name: '小夏', avatar: missing, sprites: { chibi: available }, memories: [] };
        await commitSpaceRows(await openSpaceDB('default'), {
            characters: [original],
            messages: [{ id: 1, charId: original.id, type: 'text', content: '不应出现在诊断清单的聊天正文', metadata: { cameraSnapshotRef: missing } }],
            assets: [{ id: 'appearance_preset_rose', data: JSON.stringify({ name: '玫瑰主题', theme: { customCss: `.card{background:url("${missing}")}` }, apiKey: 'do-not-log-this-key' }) }],
        });
        await commitSpaceRows(await openSpaceDB('u_backup'), { characters: [{ id: 'other-owner', name: '小秋', avatar: missing, memories: [] }] });
        localStorage.setItem('os_theme', JSON.stringify({ wallpaper: missing }));
        const report = vi.fn<(items: BackupMissingAsset[]) => void>();
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all', undefined, {includeBackendConnection:false,includeApiKeys:false}, report)).arrayBuffer());
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        expect(manifest.missingAssets).toHaveLength(1);
        expect(report).toHaveBeenCalledWith(manifest.missingAssets);
        expect(manifest.blobs.map((item: any) => item.id)).toEqual([available.slice(8)]);
        expect(await zip.file(manifest.blobs[0].path)!.async('string')).toBe('remaining-image');
        const text = await zip.file('缺失素材清单.txt')!.async('string');
        expect(text).toContain('甲'); expect(text).toContain('乙'); expect(text).toContain('小夏'); expect(text).toContain('小秋');
        expect(text).toContain('头像'); expect(text).toContain('聊天拍照'); expect(text).toContain('玫瑰主题'); expect(text).toContain('壁纸');
        expect(text).not.toContain('不应出现在诊断清单的聊天正文'); expect(text).not.toContain('do-not-log-this-key');
        expect(JSON.parse(await zip.file('diagnostics/missing-assets.json')!.async('string')).items).toEqual(manifest.missingAssets);
        expect(await DB.getCharacter(original.id)).toMatchObject(original);
        await commitSpaceRows(await openSpaceDB('default'), { characters: [], messages: [] }, true);
        await importUserSpaces(zip);
        expect(await DB.getCharacter(original.id)).toMatchObject(original);
        expect((await readSpaceStore(await openSpaceDB('default'), 'messages'))[0].content).toBe('不应出现在诊断清单的聊天正文');
        expect(await (await DB.getBlobAsset(available.slice(8)))!.text()).toBe('remaining-image');
    });
    it.each(['full', 'media_only'] as const)('limits missing-asset diagnostics to the exported users and includes missing custom models (%s)', async mode => {
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'model-owner', name: '模型角色', videoAvatar: { format: 'vrm', assetId: 'vrm_missing', builtIn: false } }] });
        await commitSpaceRows(await openSpaceDB('u_backup'), { characters: [{ id: 'excluded', name: '不导出的用户角色', avatar: 'blobref:excluded_missing' }] });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        expect(manifest.missingAssets).toEqual([{ id: 'vrm_missing', locations: [expect.stringContaining('视频模型 → 素材文件')] }]);
        expect(await zip.file('缺失素材清单.txt')!.async('string')).not.toContain('excluded_missing');
    });
    it('text-only backups ignore stripped missing assets and healthy archives have no missing-assets report', async () => {
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'missing-text', name: '文字角色', avatar: 'blobref:missing_text' }] });
        const report = vi.fn();
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current', undefined, {includeBackendConnection:false,includeApiKeys:false}, report)).arrayBuffer());
        expect(zip.file('缺失素材清单.txt')).toBeNull(); expect(report).toHaveBeenCalledWith([]);
        expect(JSON.parse(await zip.file('user-spaces.json')!.async('string')).missingAssets).toBeUndefined();
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'missing-text', name: '文字角色', avatar: '' }] });
        const full = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        expect(full.file('diagnostics/missing-assets.json')).toBeNull();
    });
    it('does not disguise a database read failure as an absent asset or report a completed backup', async () => {
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'read-error', avatar: 'blobref:cannot_read' }] });
        const read = vi.spyOn(DB, 'getBlobPicture').mockRejectedValue(new Error('storage unavailable'));
        const report = vi.fn();
        try {
            await expect(exportUserSpaces('full', 'current', undefined, {includeBackendConnection:false,includeApiKeys:false}, report)).rejects.toThrow('storage unavailable');
            expect(report).not.toHaveBeenCalled();
        } finally { read.mockRestore(); }
    });
    it('restores a completed deletion from a full backup but rejects a pending deletion before writing', async () => {
        await commitSpaceRows(await openSpaceDB('u_backup'), { characters: [{ id: 'restore', name: '保留', memories: [] }] });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
        localStorage.setItem(SPACE_DELETIONS_KEY, JSON.stringify({ u_backup: { done: false } }));
        await expect(importUserSpaces(zip)).rejects.toThrow('先完成');
        await commitSpaceRows(await openSpaceDB('u_backup'), { characters: [] }, true);
        localStorage.setItem(SPACE_DELETIONS_KEY, JSON.stringify({ u_backup: { done: true } }));
        await importUserSpaces(zip);
        expect(isUserSpaceDeleting('u_backup')).toBe(false);
        expect((await readSpaceStore(await openSpaceDB('u_backup'), 'characters'))[0].name).toBe('保留');
    });
    it('packs shared bytes once across users and restores independent histories and collaboration', async () => {
        const token = await putSharedImage(new Blob(['shared-image'], { type: 'image/png' }));
        for (const id of ['default', 'u_backup']) {
            await commitSpaceRows(await openSpaceDB(id), {
                characters: [{ id: `c_${id}`, name: id, avatar: token, memories: [] }],
                messages: [{ id: 1, charId: `c_${id}`, content: `${id} private`, role: 'user' }],
                user_profile: [{ id: 'me', name: id, avatar: token, bio: '' }],
            });
        }
        await commitSpaceRows(await openCollaborationSpace('u_backup'), { sessions: [{ id: 'session', charId: 'c_u_backup', title: '乙的协同' }] });
        localStorage.setItem('os_user_location_privacy_v1', JSON.stringify({ enabled: false, regions: [], lastFix: { latitude: 12, longitude: 34 } }));
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
        expect(Object.keys(zip.files).filter(p => p.startsWith('shared/') && !zip.files[p].dir)).toHaveLength(1);
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        expect(manifest.spaces).toHaveLength(2);
        expect(JSON.stringify(manifest)).not.toContain('latitude');
        await commitSpaceRows(await openSpaceDB('u_backup'), { messages: [] }, true);
        await importUserSpaces(zip);
        expect((await readSpaceStore(await openSpaceDB('u_backup'), 'messages'))[0].content).toBe('u_backup private');
        expect((await readSpaceStore(await openSpaceDB('default'), 'messages'))[0].content).toBe('default private');
        expect((await readSpaceStore(await openCollaborationSpace('u_backup'), 'sessions'))[0].title).toBe('乙的协同');
    });
    it('current export excludes other users and a truncated archive leaves live data unchanged', async () => {
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'keep', memories: [] }] });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        expect(manifest.spaces.map((s: any) => s.id)).toEqual(['default']);
        zip.remove(manifest.spaces[0].stores.characters[0]);
        await expect(importUserSpaces(zip)).rejects.toThrow('分片缺失');
        expect((await DB.getCharacter('c'))?.name).toBe('keep');
    });
    it('asks to update the app when the archive carries a table this version does not have', async () => {
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'keep', memories: [] }] });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        manifest.spaces[0].stores.table_from_newer_version = [];
        zip.file('user-spaces.json', JSON.stringify(manifest));
        await expect(importUserSpaces(zip)).rejects.toThrow('请先将 App 更新到最新版');
        expect((await DB.getCharacter('c'))?.name).toBe('keep');
    });
    it('restores through the on-demand zip reader the import entry uses, and rejects a tampered archive before writing', async () => {
        const token = await putSharedImage(new Blob(['shared-image'], { type: 'image/png' }));
        await commitSpaceRows(await openSpaceDB('default'), {
            characters: [{ id: 'c', name: '备份里的角色 🐱', avatar: token, memories: [] }],
            messages: [{ id: 1, charId: 'c', content: 'TAMPER-TARGET 你好 👋', role: 'user' }],
        });
        const archive = await exportUserSpaces('full', 'current');
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'live', memories: [] }], messages: [] }, true);

        // 分片是压缩过的，改不到明文；把它按 STORE 重新打包再改一个字节，只有 CRC 对不上。
        const stored = await JSZip.loadAsync(await archive.arrayBuffer());
        const bytes = await stored.generateAsync({ type: 'uint8array', compression: 'STORE' });
        const at = Buffer.from(bytes).indexOf('TAMPER-TARGET');
        expect(at).toBeGreaterThan(0);
        bytes[at] ^= 0x01;
        const tampered = await openBackupZip(new Blob([bytes as BlobPart]));
        await expect(importUserSpaces(tampered)).rejects.toThrow(/损坏的备份包/);
        expect((await DB.getCharacter('c'))?.name).toBe('live');
        await tampered.close();

        const reader = await openBackupZip(archive);
        await importUserSpaces(reader);
        await reader.close();
        expect(await DB.getCharacter('c')).toMatchObject({ name: '备份里的角色 🐱', avatar: token });
        expect((await readSpaceStore(await openSpaceDB('default'), 'messages'))[0].content).toBe('TAMPER-TARGET 你好 👋');
    });
    it('skips a corrupt shared picture like a missing one, reports it, and still restores everything else', async () => {
        const good = await putSharedImage(new Blob(['good-shared-image'], { type: 'image/png' }));
        const bad = await putSharedImage(new Blob(['BROKEN-SHARED-IMAGE-0123456789'], { type: 'image/png' }));
        const inline = `data:image/png;base64,${Buffer.from('BROKEN-INLINE-IMAGE-0123456789').toString('base64')}`;
        await commitSpaceRows(await openSpaceDB('default'), {
            characters: [{ id: 'c', name: '备份里的角色', avatar: good, chatBackground: bad, dateBackground: inline, memories: [] }],
            messages: [{ id: 1, charId: 'c', content: '你好 👋', role: 'user' }],
        });
        const archive = await exportUserSpaces('full', 'current');
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'live', memories: [] }], messages: [] }, true);
        for (const token of [good, bad]) await DB.deleteBlobAsset(token.slice(8));

        const bytes = await (await JSZip.loadAsync(await archive.arrayBuffer())).generateAsync({ type: 'uint8array', compression: 'STORE' });
        const intact = bytes.slice();
        for (const needle of ['BROKEN-SHARED-IMAGE', 'BROKEN-INLINE-IMAGE']) {
            const at = Buffer.from(bytes).indexOf(needle);
            expect(at, needle).toBeGreaterThan(0);
            bytes[at] ^= 0x01;
        }

        // 读文件失败、内存不足不是图片损坏：整个恢复在写库前中止，报出原错误。
        const healthy = await openBackupZip(new Blob([intact as BlobPart]));
        const manifest = JSON.parse(await healthy.file('user-spaces.json')!.async('string'));
        const badPath = manifest.blobs.find((entry: any) => entry.id === bad.slice(8)).path;
        for (const thrown of [new DOMException('file is gone', 'NotReadableError'), new RangeError('Array buffer allocation failed')]) {
            const onBeforeWrite = vi.fn(), onDamagedAsset = vi.fn();
            const flaky = { file: (name: string) => (name === badPath ? { async: () => Promise.reject(thrown) } : healthy.file(name)) };
            await expect(importUserSpaces(flaky, false, { onBeforeWrite, onDamagedAsset })).rejects.toBe(thrown);
            expect(onBeforeWrite).not.toHaveBeenCalled();
            expect(onDamagedAsset).not.toHaveBeenCalled();
            expect((await DB.getCharacter('c'))?.name).toBe('live');
        }

        const damaged: string[] = [];
        const source = await openBackupZip(new Blob([bytes as BlobPart]));
        await importUserSpaces(source, false, { onDamagedAsset: id => { damaged.push(id); } });
        await source.close();
        // 共享图片按素材编号上报，行里内嵌的图片按它在包里的路径上报。
        expect(damaged).toHaveLength(2);
        expect(damaged).toContain(bad.slice(8));
        expect(damaged.find(id => id !== bad.slice(8))).toMatch(/^shared\/[a-zA-Z0-9_-]+\.bin$/);
        // 坏图没写进库，引用原样留着（显示为空）；内嵌的坏图变成空串；好图和文字都回来了。
        expect(await DB.getCharacter('c')).toMatchObject({ name: '备份里的角色', avatar: good, chatBackground: bad, dateBackground: '' });
        expect(await DB.getBlobAsset(bad.slice(8))).toBeNull();
        expect(await (await DB.getBlobAsset(good.slice(8)))!.text()).toBe('good-shared-image');
        expect((await readSpaceStore(await openSpaceDB('default'), 'messages'))[0].content).toBe('你好 👋');

        // 反证：没被改坏的同一个包，两张图都恢复，没有上报。
        await commitSpaceRows(await openSpaceDB('default'), { characters: [], messages: [] }, true);
        const onDamagedAsset = vi.fn();
        await importUserSpaces(healthy, false, { onDamagedAsset });
        await healthy.close();
        expect(onDamagedAsset).not.toHaveBeenCalled();
        expect(await (await DB.getBlobAsset(bad.slice(8)))!.text()).toBe('BROKEN-SHARED-IMAGE-0123456789');
        expect((await DB.getCharacter('c'))?.dateBackground).toBe(inline);
    });
    it('treats pictures as unreadable, not damaged, when the archive file itself stops being readable', async () => {
        const token = await putSharedImage(new Blob(['a-shared-image'], { type: 'image/png' }));
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: '备份里的角色', avatar: token, memories: [] }] });
        const archive = await exportUserSpaces('full', 'current');
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'live', memories: [] }] }, true);
        await DB.deleteBlobAsset(token.slice(8));

        // 文件被系统收回后不报错、只给出全零数据：读到共享图片的那一刻起每次读都是零。
        class VanishingBlob extends Blob {
            gone = false;
            slice(start?: number, end?: number, contentType?: string): Blob {
                const part = super.slice(start, end, contentType);
                return this.gone ? new Blob([new Uint8Array(part.size)]) : part;
            }
        }
        const blob = new VanishingBlob([await archive.arrayBuffer()]);
        const reader = await openBackupZip(blob);
        const zip = { file: (name: string) => {
            const entry = reader.file(name);
            return entry && name.startsWith('shared/') ? { ...entry, async: (type: any) => { blob.gone = true; return entry.async(type); } } : entry;
        } };
        const onBeforeWrite = vi.fn(), onDamagedAsset = vi.fn();
        const error = await importUserSpaces(zip, false, { onBeforeWrite, onDamagedAsset }).catch(e => e);
        expect(error).toBeInstanceOf(DOMException);
        expect(error.name).toBe('NotReadableError');
        expect(error.message).toContain('备份文件已无法读取');
        expect(onDamagedAsset).not.toHaveBeenCalled();
        expect(onBeforeWrite).not.toHaveBeenCalled();
        expect((await DB.getCharacter('c'))?.name).toBe('live');
        expect(await DB.getBlobAsset(token.slice(8))).toBeNull();
    });
    it('两个补图入口均保留同号其他聊天、已有图片和本地编辑', async () => {
        const db = await openSpaceDB('default');
        const source = [1,2,3,4,5].map(id => ({
            id, charId: 'c', role: 'user', timestamp: id, type: 'image', content: `data:image/png;base64,QUJ${id}`,
            metadata: { label: 'old' },
        }));
        await commitSpaceRows(db, { messages: source }, true);
        const media = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());
        const target = [
            { ...source[0], content: '', metadata: { label: 'edited' } },
            { ...source[1], charId: 'other', type: 'text', content: 'keep' },
            { ...source[2], content: 'newer image' },
            { ...source[3], groupId: 'other-group', content: '' },
        ];
        for (const restore of [
            () => importUserSpaces(media),
            () => DB.importFullData({ collaborationBackupMode: 'media_only', messages: structuredClone(source) } as any),
        ]) {
            await commitSpaceRows(db, { messages: target }, true);
            await restore();
            expect(await readSpaceStore(db, 'messages')).toEqual([{ ...target[0], content: source[0].content }, ...target.slice(1)]);
        }
    });

    it('多空间包第二遍读角色首片失败时保留该表，原包可重试', async () => {
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, { characters: [{ id: 'restore', name: 'backup' }] }, true);
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        const path = JSON.parse(await zip.file('user-spaces.json')!.async('string')).spaces[0].stores.characters[0];
        await commitSpaceRows(db, { characters: [{ id: 'live', name: 'original' }] }, true);
        let writing = false;
        const fault = { file(name: string) {
            if (writing && name === path) return { async: async () => { throw new DOMException('file gone', 'NotReadableError'); } };
            return zip.file(name);
        } };
        await expect(importUserSpaces(fault, false, { onBeforeWrite: () => { writing = true; } })).rejects.toThrow('file gone');
        expect(await readSpaceStore(db, 'characters')).toEqual([{ id: 'live', name: 'original' }]);
        await importUserSpaces(zip);
        expect(await readSpaceStore(db, 'characters')).toEqual([{ id: 'restore', name: 'backup' }]);
    });

    it('calls the pre-write hook only after the archive passes every check, before live data changes', async () => {
        await DB.putBlobAsset('img_hook_order', new Blob(['backup-image'], { type: 'image/png' }));
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'backup', avatar: 'blobref:img_hook_order', memories: [] }] });
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
        expect(JSON.parse(await zip.file('user-spaces.json')!.async('string')).blobs.map((b: any) => b.id)).toContain('img_hook_order');
        await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'live', memories: [] }] }, true);
        await DB.deleteBlobAsset('img_hook_order');
        expect(await DB.getBlobAsset('img_hook_order')).toBeNull();
        // Throwing from the hook stops the import there, so unchanged data proves nothing was written before it.
        const onBeforeWrite = vi.fn(() => { throw new Error('stop at hook'); });
        const broken = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
        broken.remove(JSON.parse(await broken.file('user-spaces.json')!.async('string')).spaces[0].stores.characters[0]);
        const onRolledBack = vi.fn();
        await expect(importUserSpaces(broken, false, { onBeforeWrite, onRolledBack })).rejects.toThrow('分片缺失');
        expect(onBeforeWrite).not.toHaveBeenCalled();
        await expect(importUserSpaces(zip, false, { onBeforeWrite, onRolledBack })).rejects.toThrow('stop at hook');
        expect(onBeforeWrite).toHaveBeenCalledOnce();
        expect((await DB.getCharacter('c'))?.name).toBe('live');
        expect(await DB.getBlobAsset('img_hook_order')).toBeNull();
        // A normal restore overwrites existing users, so a failure there is never reported as rolled back.
        expect(onRolledBack).not.toHaveBeenCalled();
        await importUserSpaces(zip, false, { onBeforeWrite: () => {} });
        expect((await DB.getCharacter('c'))?.name).toBe('backup');
        expect(await (await DB.getBlobAsset('img_hook_order'))!.text()).toBe('backup-image');
    });
    it('retains assets used only by another user when deleting the old owner', async () => {
        const token = await putSharedImage(new Blob(['other-owner'], { type: 'image/png' }));
        await commitSpaceRows(await openSpaceDB('u_backup'), { characters: [{ id: 'other', avatar: token }] });
        await DB.deleteBlobAsset(token.slice(8));
        expect(await isSharedAssetReferenced(token.slice(8))).toBe(true);
        expect(await DB.getBlobAsset(token.slice(8))).not.toBeNull();
    });
    it('inherits new IDs, independent worldbooks and reusable visuals', async () => {
        const token = await putSharedImage(new Blob(['inherit'], { type: 'image/png' }));
        await commitSpaceRows(await openSpaceDB('u_backup'), {
            characters: [{ id: 'source', name: 'C', avatar: token, memories: [{ id: 'memory' }], mountedWorldbooks: [{ id: 'w', name: 'book', content: 'setting' }] }],
            worldbooks: [{ id: 'w', name: 'book', content: 'setting' }],
        });
        const [copy] = await inheritSpaceCharacters('u_backup', ['source']);
        expect(copy.id).not.toBe('source'); expect(copy.avatar).toBe(token); expect(copy.memories).toEqual([]);
        expect(copy.mountedWorldbooks?.[0].id).not.toBe('w');
        expect((await readSpaceStore(await openSpaceDB('u_backup'), 'characters'))[0].memories).toHaveLength(1);
    });
});

it('restores all consultation text and fills only matching missing attachments from a media backup', async () => {
    const image = await putSharedImage(new Blob(['desk-image'], { type: 'image/png' }));
    const rows = Array.from({ length: 203 }, (_, i) => ({
        id: 'test-' + i, scope: { category: 'app', topic: '音乐' }, characterId: 'a', role: 'user', consultationId: i < 201 ? 'first' : 'next',
        content: '原话' + i, ...(i < 2 && { attachment: { kind: 'image', name: '旧附件名', url: image } }),
    }));
    await DB.saveAssetRaw(HELP_HISTORY_KEY, rows);
    const archive = async (mode: 'text_only' | 'media_only') => JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());
    const media = await archive('media_only');
    const manifest = JSON.parse(await media.file('user-spaces.json')!.async('string'));
    const mediaPage = await media.file(manifest.spaces[0].stores.assets[0])!.async('string');
    expect(mediaPage).not.toMatch(/原话|旧附件名/);
    const text = await archive('text_only');
    await DB.deleteAsset(HELP_HISTORY_KEY);
    await importUserSpaces(text);
    const restored = await DB.getAssetRaw(HELP_HISTORY_KEY);
    expect(restored).toHaveLength(203);
    expect(restored[0].attachment.url).toBe('');
    await DB.saveAssetRaw(HELP_HISTORY_KEY, restored.slice(1).map((row: any) => ({ ...row, content: '更新后的原话' })));
    await importUserSpaces(media);
    const merged = await DB.getAssetRaw(HELP_HISTORY_KEY);
    expect(merged).toHaveLength(202);
    expect(merged[0]).toMatchObject({ id: 'test-1', content: '更新后的原话', attachment: { name: '旧附件名', url: image } });
    expect(merged.at(-1).consultationId).toBe('next');
}, 15000);

it('text backup preserves vector types while stripping nested image strings', async () => {
    await commitSpaceRows(await openSpaceDB('default'), {
        memory_vectors: [{ memoryId: 'v', vector: new Float32Array([0.25, 0.5]) }],
        assets: [{ id: 'nested', data: JSON.stringify({ image: 'data:image/png;base64,eA==', text: 'keep' }) }],
    });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    expect(manifest.version).toBe(2);
    const sidecar = manifest.spaces[0].stores.memory_vectors[0] + '.bin';
    const original = await zip.file(sidecar)!.async('uint8array');
    zip.file(sidecar, original.subarray(0, original.length - 1));
    const beforeWrite = vi.fn();
    await expect(importUserSpaces(zip, false, { onBeforeWrite: beforeWrite })).rejects.toThrow(/向量/);
    expect(beforeWrite).not.toHaveBeenCalled();
    zip.file(sidecar, original);
    await commitSpaceRows(await openSpaceDB('default'), { assets: [] }, true); // 恢复到没有这些内容的设备，本机有的图会留下
    await importUserSpaces(zip);
    expect((await readSpaceStore(await openSpaceDB('default'), 'memory_vectors'))[0].vector).toEqual(new Float32Array([0.25, 0.5]));
    expect(JSON.parse(await DB.getAssetRaw('nested'))).toEqual({ image: '', text: 'keep' });
});
it('restores inline images nested in each users local desktop settings', async () => {
    const theme = JSON.stringify({ wallpaper: 'data:image/png;base64,eA==' });
    localStorage.setItem('os_theme', theme);
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    localStorage.setItem('os_theme', '{}');
    await importUserSpaces(zip);
    expect(localStorage.getItem('os_theme')).toBe(theme);
});
it('特殊皮肤组件页随整合与文字备份恢复，支持独立用户迁入，媒体包只补本机同名实例', async () => {
    const token = await putSharedImage(new Blob(['widget-picture'], { type: 'image/png' }));
    const photo = 'widget:photo#shared', card = 'widget:anniversary#day';
    const theme = {
        homeShortcuts: { homely: { 'homely-call': 'music' } },
        homeWidgetPage: {
            launcherMusicVisible: false,
            launcherLayouts: { portrait: { items: [{ id: card, col: 0, row: 1, page: 0 }] } },
            launcherWidgetInstances: {
                [photo]: { config: { image: token } },
                [card]: { config: { image: token, style: 'classic' } },
            },
        },
    };
    localStorage.setItem('os_theme', JSON.stringify(theme));
    const full = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    const text = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current')).arrayBuffer());
    const media = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'all')).arrayBuffer());
    const saved = JSON.parse(await media.file('user-spaces.json')!.async('string'));
    const mediaTheme = JSON.parse(saved.spaces.find((space: any) => space.id === 'default').local.os_theme);
    expect(mediaTheme).not.toHaveProperty('homeShortcuts');
    expect(mediaTheme.homeWidgetPage).toEqual({ launcherWidgetInstances: {
        [photo]: { config: { image: token } }, [card]: { config: { image: token } },
    } });
    const [copy] = await importUserSpaces(full, false, { asNewUsers: true });
    const imported = JSON.parse(readSpaceLocal(copy.id).os_theme);
    const copyRef = imported.homeWidgetPage.launcherWidgetInstances[card].config.image;
    expect(copyRef).toMatch(/^blobref:/);
    expect(await (await DB.getBlobAsset(copyRef.slice('blobref:'.length)))!.text()).toBe('widget-picture');
    expect(imported).toEqual(JSON.parse(JSON.stringify(theme).replaceAll(token, copyRef)));
    localStorage.removeItem('os_theme');
    await importUserSpaces(text);
    const local = JSON.parse(localStorage.getItem('os_theme')!);
    expect(local).toEqual(JSON.parse(JSON.stringify(theme).replaceAll(token, '')));
    local.homeShortcuts.homely['homely-call'] = 'chat';
    local.homeWidgetPage.launcherMusicVisible = true;
    local.homeWidgetPage.launcherLayouts.portrait.items[0].col = 2;
    local.homeWidgetPage.launcherWidgetInstances[card].config.style = 'paper';
    delete local.homeWidgetPage.launcherWidgetInstances[photo];
    localStorage.setItem('os_theme', JSON.stringify(local));
    await importUserSpaces(media);
    local.homeWidgetPage.launcherWidgetInstances[card].config.image = token;
    expect(JSON.parse(localStorage.getItem('os_theme')!)).toEqual(local);
});
it('media backup restores feed images and saved voices without overwriting newer posts', async () => {
    const token = await putSharedImage(new Blob(['feed-photo'], { type: 'image/png' }));
    const feed = { version: 1, circles: [], posts: [{ id: 'p', authorId: 'user', authorName: '我', text: 'old text', createdAt: 123, circleId: 'public', audienceIds: [], comments: [], images: [{url: token, thumbnail: token}] }] };
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { assets: [
        { id: 'friend_feed_v1', data: JSON.stringify(feed) },
        { id: 'voice_msg_saved', data: { favorite: true, blob: new Blob(['favorite']) } },
        { id: 'voice_msg_temporary', data: { blob: new Blob(['temporary']) } },
    ] });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    const page = await zip.file(manifest.spaces[0].stores.assets[0])!.async('string');
    expect(page).not.toContain('old text'); expect(page).not.toContain('voice_msg_temporary');
    feed.posts[0].text = 'new text'; feed.posts[0].images = [{ url: '', thumbnail: '' }];
    await commitSpaceRows(db, { assets: [{ id: 'friend_feed_v1', data: JSON.stringify(feed) }] });
    await importUserSpaces(zip);
    expect(JSON.parse(await DB.getAssetRaw('friend_feed_v1')).posts[0]).toMatchObject({ text: 'new text', images: [{ url: token }] });
    expect(await (await DB.getAssetRaw('voice_msg_saved')).blob.text()).toBe('favorite');
});
it('media restoration preserves text and metadata on camera messages', async () => {
    const db = await openSpaceDB('default');
    const token = await putSharedImage(new Blob(['photo'], { type: 'image/png' }));
    await commitSpaceRows(db, {
        messages: [{ id: 1, charId: 'c', role: 'user', type: 'text', content: 'private text', metadata: { cameraSnapshotRef: token, memo: 'private memo' } }],
        characters: [{ id: 'c', name: 'C', memories: [], home3D: { version: 1, rooms: [{ id: 'r' }], records: [{ text: 'old home text' }] } }],
        anniversaries: [{id:'a',title:'old',coverImage:token},{id:'deleted',title:'removed',coverImage:token}],
        daily_schedule: [{ id: 'schedule', charId: 'c', coverImage: token, slots: ['old plan'] }],
    });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    const page = await zip.file(manifest.spaces[0].stores.messages[0])!.async('string');
    await commitSpaceRows(db,{anniversaries:[{id:'a',title:'new',coverImage:''}]},true);
    expect(JSON.parse(await zip.file(manifest.spaces[0].stores.anniversaries[0])!.async('string'))).toEqual([
        {id:'a',coverImage:token},{id:'deleted',coverImage:token}
    ]);
    expect(page).not.toContain('private text'); expect(page).not.toContain('private memo');
    await commitSpaceRows(db, { characters: [{ id: 'c', name: 'C', memories: [], home3D: { version: 1, rooms: [], records: [{ text: 'new home text' }] } }], daily_schedule: [{ id: 'schedule', charId: 'c', coverImage: '', slots: ['new plan'] }] });
    await importUserSpaces(zip);
    expect((await readSpaceStore(db, 'messages'))[0]).toMatchObject({ content: 'private text', metadata: { memo: 'private memo', cameraSnapshotRef: token } });
    expect((await DB.getCharacter('c'))?.home3D).toEqual({ version: 1, rooms: [], records: [{ text: 'new home text' }] });
    expect(await readSpaceStore(db,'anniversaries')).toEqual([{id:'a',title:'new',coverImage:token}]);
    expect((await readSpaceStore(db, 'daily_schedule'))[0]).toMatchObject({ coverImage: token, slots: ['new plan'] });
});
it('deduplicates inline activity canvases but restores their required data URL representation', async () => {
    const dataUrl = 'data:image/png;base64,eA==';
    await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: 'canvas', specialMomentRecords: { event: { customData: { charChibi: { dataUrl } } } } }], assets: [{ id: 'nested', data: JSON.stringify({ img: dataUrl }) }] });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    expect(Object.keys(zip.files).filter(p => p.startsWith('shared/') && !zip.files[p].dir)).toHaveLength(1);
    await importUserSpaces(zip);
    expect((await DB.getCharacter('c'))?.specialMomentRecords?.event.customData?.charChibi).toEqual({ dataUrl });
    expect(JSON.parse(await DB.getAssetRaw('nested')).img).toBe(dataUrl);
});
it('exports only the selected users tool audiences, including legacy default selections', async () => {
    localStorage.setItem('aetheros.mcp.servers', JSON.stringify([{ id: 'tool', charIds: ['default-c'], url: 'https://example.test' }]));
    const view = createSpaceStorage(localStorage, 'u_backup');
    view.setItem('aetheros.mcp.servers', JSON.stringify([{ id: 'tool', charIds: ['other-c'], url: 'https://example.test' }]));
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    expect(JSON.stringify(manifest)).not.toContain('other-c');
    expect(JSON.stringify(manifest)).toContain('default-c');
});
it('只恢复另一位用户时，包带来的新工具对默认用户是暂不分配，默认用户原来的选择不变', async () => {
    const key = 'aetheros.mcp.servers';
    const view = (id: string) => createSpaceStorage(localStorage, id);
    const old = { id: 'old', url: 'https://old.test', charIds: ['default-c'] };
    view('u_backup').setItem(key, JSON.stringify([{ ...old, charIds: [] }, { id: 'new', url: 'https://new.test', charIds: ['other-c'] }]));
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    manifest.spaces = manifest.spaces.filter((space: any) => space.id === 'u_backup');
    zip.file('user-spaces.json', JSON.stringify(manifest));
    localStorage.removeItem(key); localStorage.removeItem(`space_selection:${key}`);
    view('default').setItem(key, JSON.stringify([old]));

    await importUserSpaces(zip, true);
    const chats = (id: string) => Object.fromEntries(JSON.parse(view(id).getItem(key)!).map((s: any) => [s.id, s.charIds]));
    expect(chats('default')).toEqual({ old: ['default-c'], new: [...MCP_UNASSIGNED_CHATS] });
    expect(chats('u_backup')).toEqual({ old: [], new: ['other-c'] });
});
it('aborts an entire space transaction if a later row has an invalid key', async () => {
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [{ id: 'good', name: 'keep' }] });
    await expect(commitSpaceRows(db, { characters: [{ id: 'new' }, { id: {} }] }, true)).rejects.toBeTruthy();
    expect((await readSpaceStore(db, 'characters')).map(c => c.id)).toEqual(['good']);
});

it('inherits voice bytes by reference without losing the original voice', async () => {
    const voiceId = 'companion-touch-voice:source:one';
    const source = await openSpaceDB('u_backup');
    await commitSpaceRows(source, {
        characters: [{ id: 'voice-source', name: 'Voice', memories: [], companionTouchSettings: { enabledZones: ['head'], reactions: { head: [{ id: 'r', text: 'hello', voiceAssetId: voiceId }] } } }],
        assets: [{ id: voiceId, data: { blob: new Blob(['voice-bytes'], {type:'audio/mpeg'}), mimeType: 'audio/mpeg', savedAt: 1 } }],
    });
    const [copy] = await inheritSpaceCharacters('u_backup', ['voice-source']);
    const copiedId = copy.companionTouchSettings!.reactions.head![0].voiceAssetId!;
    const original = (await readSpaceStore(source, 'assets')).find(row => row.id === voiceId).data;
    const inherited = await DB.getAssetRaw(copiedId);
    expect(copiedId).not.toBe(voiceId); expect(original.blob).toBeUndefined();
    expect(inherited.blobRef).toBe(original.blobRef);
    expect(await (await DB.getBlobAsset(inherited.blobRef.slice(8)))!.text()).toBe('voice-bytes');
});


it('identifies missing preset recordings, then copies surviving audio and lines through backup and restore', async () => {
    const source = await openSpaceDB('u_backup');
    const missing = 'companion-startup-voice:absent', good = 'companion-touch-voice:legacy-present';
    const startup = { line: '早上好', translation: 'Morning', voiceLanguage: 'en', voiceAssetId: missing, voiceGeneratedAt: 1 };
    const reactions = { head: [{ id: 'a', text: '晚安', voiceAssetId: missing }, { id: 'b', text: '你好', voiceAssetId: good }] };
    const settings = { startupPresets: [{ name: '清晨', startup }], reactions,
        touchPresets: [{ name: '摸头', reactions }] };
    await DB.putBlobAsset(good, new Blob(['playable'], { type: 'audio/mpeg' }));
    await commitSpaceRows(source, { characters: [{ id: 'mixed-role', name: '阿白', voiceId: 'voice-model', memories: [], companionTouchSettings: settings }],
        assets: [{ id: missing, data: { blobRef: 'blobref:b_missing_audio' } }] });
    await expect(inheritSpaceCharacters('u_backup', ['mixed-role'])).rejects.toThrow(/阿白.*当前触摸反馈.*清晨.*摸头/);
    expect(await readSpaceStore(await openSpaceDB('default'), 'characters')).toHaveLength(0);
    const [copy] = await inheritSpaceCharacters('u_backup', ['mixed-role'], { skipMissingVoices: true });
    expect((await readSpaceStore(source, 'characters'))[0].companionTouchSettings).toEqual(settings);
    const zip = await exportUserSpaces('full', 'current');
    const archive = await JSZip.loadAsync(await zip.arrayBuffer());
    const manifest = JSON.parse(await archive.file('user-spaces.json')!.async('string'));
    const audioId = copy.companionTouchSettings!.reactions.head![1].voiceAssetId!;
    const { blobRef } = await DB.getAssetRaw(audioId);
    const audioEntry = manifest.blobs.find((asset: { id: string }) => asset.id === blobRef.slice(8));
    expect(await archive.file(audioEntry.path)!.async('string')).toBe('playable');
    await importUserSpaces(await openBackupZip(zip));
    const [restored] = await readSpaceStore(await openSpaceDB('default'), 'characters');
    expect(restored).toMatchObject({ id: copy.id, voiceId: 'voice-model' });
    const copied = restored.companionTouchSettings;
    expect(copied.startupPresets[0].startup).toEqual({ line: '早上好', translation: 'Morning', voiceLanguage: 'en' });
    expect(copied.reactions.head[0]).toEqual({ id: 'a', text: '晚安' });
    expect(copied.touchPresets[0].reactions).toEqual(copied.reactions);
    const voice = await DB.getAssetRaw(copied.reactions.head[1].voiceAssetId);
    expect(await (await DB.getBlobAsset(voice.blobRef.slice(8)))?.text()).toBe('playable');
});

it('restores inherited chat, memory and voice configuration from an actual full export', async () => {
    localStorage.setItem('chat_original_photo_notice_dismissed', '1');
    const source = await openSpaceDB('u_backup');
    await commitSpaceRows(source, { characters: [{ id: 'transfer-role', name: 'Transfer', memories: [{ palaceMemoryId: 'transfer-memory', summary: 'remember' }], voiceId: 'voice-setting' }], messages: [{ id: 3, charId: 'transfer-role', role: 'user', type: 'text', content: 'history', timestamp: 123 }], memory_nodes: [{ id: 'transfer-memory', charId: 'transfer-role', content: 'remember' }] });
    const [copy] = await inheritSpaceCharacters('u_backup', ['transfer-role'], { chat: true, memory: true });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'current')).arrayBuffer());
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [], messages: [], memory_nodes: [] }, true);
    await importUserSpaces(zip);
    expect(localStorage.getItem('chat_original_photo_notice_dismissed')).toBe('1');
    expect((await readSpaceStore(db, 'characters')).find(c => c.id === copy.id).voiceId).toBe('voice-setting');
    expect((await readSpaceStore(db, 'messages')).find(m => m.charId === copy.id).content).toBe('history');
    expect((await readSpaceStore(db, 'memory_nodes')).find(m => m.charId === copy.id).content).toBe('remember');
});

it.each(['full', 'text_only'] as const)('restores calendar dates, completed tasks and shared appearance from %s export', async mode => {
    const db = await openSpaceDB('default');
    const task = { id: 'calendar-task', title: '生活待办', deadline: '2026-11-27', isCompleted: true, supervisorId: '', tone: 'gentle', createdAt: 1 };
    const anniversary = { id: 'calendar-anniversary', title: '纪念日', date: '2026-11-27', charId: '' };
    await commitSpaceRows(db, { tasks: [task], anniversaries: [anniversary] });
    localStorage.setItem('os_theme', JSON.stringify({ scheduleAppTheme: 'soft' }));
    const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());
    await commitSpaceRows(db, { tasks: [], anniversaries: [] }, true);
    localStorage.setItem('os_theme', JSON.stringify({ scheduleAppTheme: 'cyber' }));
    await importUserSpaces(zip);
    expect(await readSpaceStore(db, 'tasks')).toEqual([task]);
    expect(await readSpaceStore(db, 'anniversaries')).toEqual([anniversary]);
    expect(JSON.parse(localStorage.getItem('os_theme')!).scheduleAppTheme).toBe('soft');
});

it('restores manually edited emotion input and preserves a later explicit deletion in backup', async () => {
    const { editCharacterEmotion } = await import('./emotionEditing');
    const buff = { id: 'manual-emotion', name: 'old', label: '旧情绪', intensity: 1 as const };
    await DB.saveCharacter({ id: 'emotion-backup', name: '情绪备份', activeBuffs: [buff], buffInjection: '旧情绪' } as any);
    await editCharacterEmotion('emotion-backup', buff, { label: '期待', description: '约好见面', intensity: 2 });
    for (const remove of [false, true]) {
        if (remove) await editCharacterEmotion('emotion-backup', (await DB.getCharacter('emotion-backup'))!.activeBuffs![0], null);
        const expected = await DB.getCharacter('emotion-backup');
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current')).arrayBuffer());
        await commitSpaceRows(await openSpaceDB('default'), { characters: [] }, true);
        await importUserSpaces(zip);
        const restored = (await DB.getCharacter('emotion-backup'))!;
        expect(restored.activeBuffs).toEqual(expected!.activeBuffs);
        expect(restored.buffInjection).toBe(expected!.buffInjection);
        if (remove) expect(restored.buffInjection).toBe('');
    }
});

it('keeps text-only decoration backups readable and allows new imports after restore', async () => {
    const { DECORATION_STORE, readLibraryDecorations, saveLibraryDecoration } = await import('./decorationLibrary');
    const old = { format: 'sullyos-chat-decoration', version: 1, name: '旧装扮', _libraryId: 'old-outfit', parts: {
        background: {image: 'data:image/png;base64,YQ==', style: 'plain'}, sound: {src:'data:audio/wav;base64,YQ==',volume:0.5}, css: '.sully-chat-root{color:red}'
    }};
    await DB.saveAsset(DECORATION_STORE, JSON.stringify([old]));
    const zip = await openBackupZip(await exportUserSpaces('text_only','current'));
    await DB.saveAsset(DECORATION_STORE, '[]');
    await importUserSpaces(zip);
    const list = await readLibraryDecorations();
    expect(list[0]).toMatchObject({_libraryId:'old-outfit',parts:{background:{image:null},sound:null,css:old.parts.css}});
    await saveLibraryDecoration({format:'sullyos-chat-decoration',version:1,name:'新装扮',parts:{css:'.sully-chat-root{color:blue}'}},{kind:'imported'});
    expect((await readLibraryDecorations()).map(p=>p.name)).toEqual(['新装扮','旧装扮']);
    await zip.close();
});

it('exports and restores around malformed inline images, reports damage and preserves the source', async () => {
    const bad = 'data:image/png;base64,%%%';
    await DB.saveAsset('appearance_preset_broken', JSON.stringify({name:'旧外观',image:bad,text:'保留文字'}));
    let missing: BackupMissingAsset[] = [];
    const blob = await exportUserSpaces('full','current',undefined,{includeBackendConnection:false,includeApiKeys:false},items=>{missing=items;});
    expect(missing).toEqual([expect.objectContaining({reason:'damaged'})]);
    expect(JSON.stringify(missing)).not.toContain(bad);
    expect(JSON.parse((await DB.getAsset('appearance_preset_broken'))!).image).toBe(bad);
    const zip = await openBackupZip(blob);
    await importUserSpaces(zip);
    expect(JSON.parse((await DB.getAsset('appearance_preset_broken'))!)).toMatchObject({text:'保留文字',image:''});
    await zip.close();
});

describe('自定义 App 在多用户备份里原样进出', () => {
    const icon = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 1, 2, 3]).toString('base64')}`;
    // 代码和数据都是第三方写的：长得像 JSON、像备份标记、带 data: / blobref: 的文本都要原样回来，
    // 不能被打包拆开改写，也不能让恢复时的检查把整份备份拒掉。
    const app = {
        id: 'demo.notes', source: 'file', installedAt: 1, updatedAt: 2, disabled: false, icon,
        code: '{"__spaceDate":"not-a-date"}',
        manifest: { id: 'demo.notes', name: '便签', version: '1.0.0', author: '小明', description: '[1, 2]', api: 1, permissions: [], requiredPermissions: [], modelPurposes: [] },
    };
    const record = (key: string, value: unknown) => {
        const text = JSON.stringify(value);
        return { appId: app.id, key, value: text, size: new TextEncoder().encode(key + text).length, updatedAt: 3 };
    };
    const rows = [
        record('data:cover', 'data:image/png;base64,AAAA'),
        record('notes', { when: { __spaceDate: 'not-a-date' }, file: { __spaceBinary: 'shared/x.bin' }, img: 'data:image/png;base64,AAAA', raw: '[1, 2]', ref: 'blobref:pool_none' }),
        record('[1, 2]', ['blobref:pool_none']),
    ];
    // 写入记录里的内容原文是 App 给的，和数据一样可能长得像备份标记或内嵌图片。
    const writes = [
        { id: 'w1', appId: app.id, appName: '便签', purposeId: 'say', purposeLabel: '替你说一句', target: 'chat.text', trigger: 'user', asked: true, createdAt: 4, content: 'data:image/png;base64,AAAA', characterId: 'c1', effects: [{ kind: 'message', id: '1' }] },
        { id: 'w2', appId: app.id, appName: '便签', purposeId: 'say', purposeLabel: '替你说一句', target: 'chat.text', trigger: 'auto', asked: false, createdAt: 5, content: '{"__spaceDate":"not-a-date"}', effects: [], undoneAt: 6 },
    ];
    const seed = async () => commitSpaceRows(await openSpaceDB('default'), { custom_apps: [app], custom_app_data: rows, custom_app_writes: writes }, true);
    const restored = async (spaceId = 'default') => {
        const db = await openSpaceDB(spaceId);
        return { apps: await readSpaceStore(db, 'custom_apps'), data: await readSpaceStore(db, 'custom_app_data'), writes: await readSpaceStore(db, 'custom_app_writes') };
    };
    const sortRows = (list: any[]) => [...list].sort((a, b) => a.key.localeCompare(b.key));

    it.each(['full', 'text_only'] as const)('%s 导出再恢复，只有文字包清空图标', async mode => {
        await seed();
        const zip = await openBackupZip(await exportUserSpaces(mode, 'current'));
        await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [], custom_app_data: [], custom_app_writes: [] }, true);
        try { await importUserSpaces(zip); } finally { await zip.close(); }
        const { apps, data, writes: restoredWrites } = await restored();
        expect(apps).toEqual([{ ...app, icon: mode === 'text_only' ? '' : icon }]);
        expect(sortRows(data)).toEqual(sortRows(rows));
        expect(restoredWrites).toEqual(writes);
    });

    it('媒体包只补已装 App 的图标：文字包之后恢复，代码和更新过的数据不动，没装的 App 不建出来', async () => {
        const other = { ...app, id: 'demo.other', manifest: { ...app.manifest, id: 'demo.other' } };
        await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [app, other], custom_app_data: rows }, true);
        const text = await openBackupZip(await exportUserSpaces('text_only', 'current'));
        const media = await openBackupZip(await exportUserSpaces('media_only', 'current'));
        try {
            const manifest = JSON.parse(await media.file('user-spaces.json')!.async('string'));
            expect(Object.keys(manifest.spaces[0].stores)).not.toContain('custom_app_data');

            await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [], custom_app_data: [] }, true);
            await importUserSpaces(text);
            expect((await restored()).apps.map(row => row.icon)).toEqual(['', '']);

            // 文字包恢复之后，App 又攒了新数据，另一个 App 被卸载。
            const newer = [...rows.slice(1), record('fresh', '媒体包之后才写的')];
            const db = await openSpaceDB('default');
            await commitSpaceRows(db, { custom_app_data: newer }, true);
            await commitSpaceRows(db, { custom_apps: [{ ...app, icon: '' }] }, true);

            await importUserSpaces(media);
            const { apps, data } = await restored();
            expect(apps).toEqual([app]);
            expect(sortRows(data)).toEqual(sortRows(newer));
        } finally { await text.close(); await media.close(); }
    });

    it('用户换过图标的 App：文字包清空两张图，媒体包把用户选的和包里原来的一起补回来', async () => {
        const mine = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 9, 9, 9]).toString('base64')}`;
        const customized = { ...app, icon: mine, packageIcon: icon };
        await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [customized], custom_app_data: [] }, true);
        const text = await openBackupZip(await exportUserSpaces('text_only', 'current'));
        const media = await openBackupZip(await exportUserSpaces('media_only', 'current'));
        try {
            await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [], custom_app_data: [] }, true);
            await importUserSpaces(text);
            expect((await restored()).apps).toEqual([{ ...customized, icon: '', packageIcon: '' }]);
            await importUserSpaces(media);
            expect((await restored()).apps).toEqual([customized]);
        } finally { await text.close(); await media.close(); }
    });

    it.each([false, true])('恢复时清洗包里的行（迁入为独立用户：%s）：长期授权清掉、上限夹回、来源记成文件，manifest 不合法的连同数据不入库', async asNewUsers => {
        const broken = { ...app, id: 'demo.broken', manifest: { ...app.manifest, id: 'demo.broken', api: 999 } };
        const malicious = { ...app, source: 'reviewed', grants: { characters: ['c1'], modelNoAsk: true, writeNoAsk: ['say|c1'] }, modelLimits: { autoPerDay: 1e9, userPerMinute: 1 } };
        await commitSpaceRows(await openSpaceDB('default'), {
            custom_apps: [malicious, broken],
            custom_app_data: [...rows, { ...rows[0], appId: broken.id }],
            custom_app_writes: [...writes, { ...writes[0], id: 'w-broken', appId: broken.id }],
        }, true);
        const zip = await openBackupZip(await exportUserSpaces('full', 'current'));
        try {
            await commitSpaceRows(await openSpaceDB('default'), { custom_apps: [], custom_app_data: [], custom_app_writes: [] }, true);
            const onOutdatedCustomApps = vi.fn();
            const [space] = await importUserSpaces(zip, false, { asNewUsers, onOutdatedCustomApps });
            expect(onOutdatedCustomApps.mock.calls).toEqual([[[app.manifest.name]]]);
            const { apps, data, writes: restoredWrites } = await restored(space.id);
            expect(apps).toEqual([{ ...app, grants: { characters: ['c1'] }, modelLimits: { autoPerDay: 200, userPerMinute: 5 } }]);
            expect(sortRows(data)).toEqual(sortRows(rows));
            expect(restoredWrites).toEqual(writes);
        } finally { await zip.close(); }
    });

    it('迁入为独立用户：写入记录里的角色和数据编号跟着换，每条都指向迁过来的数据；普通恢复原样不动', async () => {
        const origin = { appId: app.id, purposeId: 'p', writeId: 'w-all' };
        const memory = { id: 'mem-app-0001', date: '2026-01-01', summary: '一起散步', mood: 'custom_app', initiatedBy: origin };
        const feed = { posts: [{ id: 'post-0001', circleId: 'public', authorId: 'user', text: '动态', createdAt: 1, initiatedBy: origin,
            comments: [{ id: 'cmt-0001', authorId: 'c1', authorName: '甲', text: '评论', createdAt: 2 }] }] };
        const effects = [
            { kind: 'message', id: '123' },
            { kind: 'memory', id: JSON.stringify(['c1', memory.id]) },
            { kind: 'memory_node', id: 'mn_app_0001' },
            { kind: 'worldbook', id: 'wb-app-0001' },
            { kind: 'bank_transaction', id: 'tx-app-0001' },
            { kind: 'life_record', id: 'life-app-0001' },
            { kind: 'anniversary', id: 'anni-0001' },
            { kind: 'friend_post', id: 'post-0001' },
            { kind: 'friend_comment', id: JSON.stringify(['post-0001', 'cmt-0001']) },
        ];
        const all = { id: 'w-all', appId: app.id, appName: '便签', purposeId: 'p', purposeLabel: '写', target: 'memory.daily', trigger: 'user', asked: true, createdAt: 4, content: '正文', characterId: 'c1', effects };
        const unknown = { ...all, id: 'w-unknown', effects: [{ kind: 'palace_node', id: 'x' }] };
        await commitSpaceRows(await openSpaceDB('default'), {
            characters: [{ id: 'c1', name: '甲', memories: [memory] }],
            messages: [{ id: 123, charId: 'c1', role: 'user', type: 'text', content: '你好', timestamp: 1, metadata: { source: 'custom_app', initiatedBy: origin } }],
            memory_nodes: [{ id: 'mn_app_0001', charId: 'c1', content: '记忆', room: 'living_room', tags: [], importance: 5, mood: 'neutral', embedded: false, createdAt: 1, lastAccessedAt: 1, accessCount: 0, origin: 'system' }],
            worldbooks: [{ id: 'wb-app-0001', title: '条目', content: '正文', category: '书', initiatedBy: origin }],
            bank_transactions: [{ id: 'tx-app-0001', type: 'expense', amount: 1, category: 'general', note: '咖啡', timestamp: 1, dateStr: '2026-01-01', initiatedBy: origin }],
            life_records: [{ id: 'life-app-0001', module: 'diet', kind: 'meal', date: '2026-01-01', timestamp: 1, payload: { text: '面' }, initiatedBy: origin }],
            anniversaries: [{ id: 'anni-0001', title: '见面', date: '2026-01-01', kind: 'once', charId: 'c1', initiatedBy: origin }],
            assets: [{ id: 'friend_feed_v1', data: JSON.stringify(feed) }],
            custom_apps: [app], custom_app_writes: [all, unknown],
        }, true);
        const zip = await openBackupZip(await exportUserSpaces('full', 'current'));
        try {
            const [space] = await importUserSpaces(zip, false, { asNewUsers: true });
            const db = await openSpaceDB(space.id);
            const [char] = await readSpaceStore(db, 'characters');
            expect(char.id).not.toBe('c1');
            const writes = await readSpaceStore(db, 'custom_app_writes');
            const migrated = writes.find(row => row.id === 'w-all');
            expect(migrated.characterId).toBe(char.id);
            expect(migrated.cannotUndo).toBeUndefined();
            const id = (kind: string) => migrated.effects.find((effect: { kind: string }) => effect.kind === kind).id;
            // 每条 effect 都对得上迁过来的那份数据
            expect((await readSpaceStore(db, 'messages')).find(row => String(row.id) === id('message'))?.charId).toBe(char.id);
            const [memoryChar, memoryId] = JSON.parse(id('memory'));
            expect(memoryChar).toBe(char.id);
            expect(char.memories.map((item: { id: string }) => item.id)).toContain(memoryId);
            // 记忆宫殿节点迁入时换了新编号，记录跟着换
            expect(id('memory_node')).not.toBe('mn_app_0001');
            expect((await readSpaceStore(db, 'memory_nodes')).find(row => row.id === id('memory_node'))?.charId).toBe(char.id);
            expect((await readSpaceStore(db, 'worldbooks')).map(row => row.id)).toContain(id('worldbook'));
            expect((await readSpaceStore(db, 'bank_transactions')).map(row => row.id)).toContain(id('bank_transaction'));
            expect((await readSpaceStore(db, 'life_records')).map(row => row.id)).toContain(id('life_record'));
            expect((await readSpaceStore(db, 'anniversaries')).map(row => row.id)).toContain(id('anniversary'));
            const migratedFeed = JSON.parse((await readSpaceStore(db, 'assets')).find(row => row.id === 'friend_feed_v1').data);
            expect(migratedFeed.posts.map((post: { id: string }) => post.id)).toContain(id('friend_post'));
            const [postId, commentId] = JSON.parse(id('friend_comment'));
            expect(migratedFeed.posts.find((post: { id: string }) => post.id === postId).comments.map((comment: { id: string }) => comment.id)).toContain(commentId);
            // 换不了编号的那笔：留着可以看，记成不能撤销
            expect(writes.find(row => row.id === 'w-unknown')).toEqual({ ...unknown, characterId: char.id, cannotUndo: true });

            // 普通恢复不换编号，写入记录原样回来
            await commitSpaceRows(await openSpaceDB('default'), { custom_app_writes: [] }, true);
            await importUserSpaces(zip);
            expect(await readSpaceStore(await openSpaceDB('default'), 'custom_app_writes')).toEqual([all, unknown]);
        } finally { await zip.close(); }
    });

    it('迁入为独立用户时同样原样带过去', async () => {
        await seed();
        const zip = await openBackupZip(await exportUserSpaces('full', 'current'));
        try {
            const [space] = await importUserSpaces(zip, false, { asNewUsers: true });
            const { apps, data } = await restored(space.id);
            expect(apps).toEqual([app]);
            expect(sortRows(data)).toEqual(sortRows(rows));
        } finally { await zip.close(); }
    });
});

it('restores diary facts and routine photos while preserving later edits during media repair', async () => {
    const db = await openSpaceDB('default');
    const photo = await putSharedImage(new Blob(['one'], {type:'image/png'}));
    const other = await putSharedImage(new Blob(['two'], {type:'image/png'}));
    const routine = {id:'stretch', title:'拉伸', moves:[{id:'arm', name:'抬手', thumbRefs:[photo, other]}]};
    const fact = {id:'dinner', module:'diet', date:'2026-01-01', photoRef:photo, payload:{text:'晚饭'}};
    const diarySettings = {id:'main', exerciseWeeklyGoal:7, exercisePlans:[{id:'run',activity:'慢跑',duration:'30分钟'}]};
    const session = {id:'run-1',module:'exercise',kind:'band_summary',date:'2026-01-01',payload:{activeKcal:120,countsAsWorkout:false}};
    await commitSpaceRows(db, {workout_routines:[routine], life_records:[fact,session], life_record_settings:[diarySettings]});
    const textOnly = await openBackupZip(await exportUserSpaces('text_only','all'));
    const full = await openBackupZip(await exportUserSpaces('full','current'));
    const media = await openBackupZip(await exportUserSpaces('media_only','current'));
    try {
        const copies = await importUserSpaces(textOnly, false, {asNewUsers:true});
        expect(copies).toHaveLength(2);
        const copy = await openSpaceDB(copies[0].id);
        expect(await readSpaceStore(copy,'life_record_settings')).toEqual([diarySettings]);
        expect(await readSpaceStore(copy,'life_records')).toContainEqual(expect.objectContaining({payload:session.payload}));
        expect((await readSpaceStore(copy,'life_records'))[0]).toMatchObject({payload:{text:'晚饭'},photoRef:''});
        expect((await readSpaceStore(copy,'workout_routines'))[0].moves[0]).toMatchObject({name:'抬手',thumbRefs:['','']});
        await commitSpaceRows(db, {workout_routines:[], life_records:[], life_record_settings:[]}, true);
        await importUserSpaces(full);
        expect((await readSpaceStore(db, 'life_records'))[0]).toMatchObject(fact);
        expect(await readSpaceStore(db,'life_record_settings')).toEqual([diarySettings]);
        await commitSpaceRows(db,{life_record_settings:[{...diarySettings,exercisePlans:[]}]},true);
        expect((await readSpaceStore(db, 'workout_routines'))[0]).toMatchObject(routine);
        await commitSpaceRows(db, {workout_routines:[{...routine, moves:[{id:'arm', name:'改过动作名', thumbRefs:['','']}, {id:'new', name:'新动作'}]}]}, true);
        await importUserSpaces(media);
        expect((await readSpaceStore(db,'life_record_settings'))[0].exercisePlans).toEqual([]);
        expect((await readSpaceStore(db, 'workout_routines'))[0].moves).toEqual([
            {id:'arm', name:'改过动作名', thumbRefs:[photo, other]}, {id:'new', name:'新动作'},
        ]);
    } finally { await full.close(); await media.close(); await textOnly.close(); }
});

it('repairs cafe avatars from an all-user archive without restoring removed staff or rolling back the menu', async () => {
    const db = await openSpaceDB('default');
    const avatar = await putSharedImage(new Blob(['avatar'], { type: 'image/png' }));
    const state = { id: 'main_state', shop: { actionPoints: 10, staff: [{ id: 'kept', avatar }, { id: 'removed', avatar }] } };
    await commitSpaceRows(db, { bank_data: [state] }, true);
    const archive = await openBackupZip(await exportUserSpaces('media_only', 'all'));
    try {
        const shop = { actionPoints: 777, staff: [{ id: 'kept', name: '店长', avatar: '' }], unlockedRecipes: ['tea'] };
        await commitSpaceRows(db, { bank_data: [{ id: 'main_state', shop }] }, true);
        await importUserSpaces(archive);
        expect((await readSpaceStore(db, 'bank_data'))[0].shop).toEqual({ ...shop, staff: [{ ...shop.staff[0], avatar }] });
    } finally { await archive.close(); }
});

describe('随行桌宠按用户空间导出和恢复',()=>{
    it('全部用户备份保留本人的造型和已收回名单，迁入时同行角色随新编号恢复',async()=>{
        const {emptyPets,parsePets,setPetReleased,togglePet}=await import('./desktopPet/state');
        const {AppID}=await import('../types');
        const state=emptyPets();
        togglePet(state,SELF_PET_ID);togglePet(state,'pet-a');togglePet(state,'pet-b');
        state.enabled=true;
        setPetReleased(state,SELF_PET_ID,false);setPetReleased(state,'pet-a',false);
        state.pets['pet-b'].peek=true;
        state.corpora={[SELF_PET_ID]:{hello:['我来啦']}};
        state.cards=[{s:0,c:[SELF_PET_ID,'pet-a'],t:10,v:1}];
        state.pets[SELF_PET_ID].outing={kind:'travel',name:'结伴',index:0,start:1,ends:100,roll:0,score:0,fallback:1,mate:'pet-a'};
        state.journal=[{id:'entry',timestamp:1,appId:AppID.DesktopPet,appLabel:'结伴',trigger:'task',
            experience:{kind:'afterTrip',label:'海岛',companion:'pet-a'},lines:[]}];
        const mine={updatedAt:1,project:{hairColor:'#123456'},img:'data:image/png;base64,QUJD'};
        const other={updatedAt:1,project:{hairColor:'#654321'}};
        await DB.saveUserProfile({name:'甲',avatar:'',bio:'',chibiStudio:{vectorPet:mine}});
        await DB.saveCharacter({id:'pet-a',name:'阿梨'} as any);
        await DB.saveCharacter({id:'pet-b',name:'阿桃'} as any);
        await DB.saveAsset('desktop_pet_v1',JSON.stringify(state));
        await DB.saveMessage({charId:'pet-a',role:'user',type:'score_card',content:'合影',
            metadata:{scoreCard:{type:'pet_postcard',title:'海岛',text:'合影',recipe:state.cards[0]}}});
        const second=await openSpaceDB('u_backup');
        await commitSpaceRows(second,{user_profile:[{id:'me',name:'乙',chibiStudio:{vectorPet:other}}]},false);
        const zip=await JSZip.loadAsync(await (await exportUserSpaces('full','all')).arrayBuffer());
        await DB.saveAsset('desktop_pet_v1',JSON.stringify(emptyPets()));
        await commitSpaceRows(second,{user_profile:[]},true);
        await importUserSpaces(zip);
        const restored=parsePets(await DB.getAsset('desktop_pet_v1'));
        expect(restored).toMatchObject({active:state.active,recalledIds:[SELF_PET_ID,'pet-a']});
        expect(releasedPets(restored)).toEqual(['pet-b']);
        expect(restored.pets['pet-b'].peek).toBe(true);
        expect((await DB.getUserProfile())?.chibiStudio?.vectorPet).toEqual(mine);
        expect((await readSpaceStore(second,'user_profile'))[0].chibiStudio.vectorPet).toEqual(other);
        const [copy]=await importUserSpaces(zip,true,{asNewUsers:true});
        const db=await openSpaceDB(copy.id);
        const chars=await readSpaceStore(db,'characters');
        expect(chars).toHaveLength(2);
        const mate=chars.find(c=>c.name==='阿梨')!.id;
        const visible=chars.find(c=>c.name==='阿桃')!.id;
        expect(mate).not.toBe('pet-a');
        expect(visible).not.toBe('pet-b');
        expect((await readSpaceStore(db,'user_profile'))[0].chibiStudio.vectorPet).toEqual(mine);
        const pets=JSON.parse((await readSpaceStore(db,'assets')).find(row=>row.id==='desktop_pet_v1').data);
        expect(pets.active).toEqual([SELF_PET_ID,mate,visible]);
        expect(pets.recalledIds).toEqual([SELF_PET_ID,mate]);
        expect(pets.pets[visible].peek).toBe(true);
        expect(pets.pets[mate].peek).toBeUndefined();
        expect(releasedPets(pets)).toEqual([visible]);
        expect(pets.corpora).toEqual(state.corpora);
        expect(pets.cards[0].c).toEqual([SELF_PET_ID,mate]);
        expect(pets.pets[SELF_PET_ID].outing.mate).toBe(mate);
        expect(pets.journal[0].experience.companion).toBe(mate);
        expect((await readSpaceStore(db,'messages'))[0].metadata.scoreCard.recipe.c).toEqual([SELF_PET_ID,mate]);
    });

    it('桌宠补图只填对应版本的空位，保留新造型，衣柜原图仅回到同名藏品', async () => {
        const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
        const slot = { updatedAt: 18, img: png, project: { edits: { top: { texture: png, color: '#123456' } } } };
        const char = { id: 'pet-a', name: '阿梨', chibiStudio: { vectorPet: slot } };
        const uuid = '65630c8c-85b1-488a-b644-15c16133e141';
        const item = 'vector_closet_v1_' + uuid;
        const image = 'vector_closet_image_v1_' + uuid + '_cloth-28:whole';
        const orphan = image.replace('65630c8c', '75630c8c');
        await DB.saveCharacter(char as any);
        const mine = {...slot,project:{...slot.project,artwork:{hair:{items:[{name:'本地名称'},{name:'原图文件.png',png}]}}}};
        await DB.saveUserProfile({name:'私人昵称',avatar:'',bio:'私人简介',chibiStudio:{vectorPet:mine}});
        await DB.saveAsset(item, '{"name":"花领"}');
        const groups = JSON.stringify({version:1,categories:['节日','未使用'],assignments:{[uuid]:'节日'}});
        await DB.saveAsset('vector_closet_groups_v1',groups);
        await DB.saveAsset(image, png);
        await DB.saveAsset(orphan, png);
        await DB.saveAsset('desktop_pet_api', JSON.stringify({ config: { apiKey: 'pet-local-secret' } }));
        const media = await JSZip.loadAsync(await (await exportUserSpaces('media_only', 'current')).arrayBuffer());
        const mediaManifest = JSON.parse(await media.file('user-spaces.json')!.async('string'));
        const userPage = await media.file(mediaManifest.spaces[0].stores.user_profile[0])!.async('string');
        expect(userPage).not.toMatch(/私人昵称|私人简介|原图文件|本地名称|color|#123456/);
        const text = await JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current', undefined,
            { includeBackendConnection: false, includeApiKeys: false })).arrayBuffer());
        const manifest = JSON.parse(await text.file('user-spaces.json')!.async('string'));
        for (const path of manifest.spaces[0].stores.assets) {
            const content = await text.file(path)!.async('string');
            expect(content).not.toContain('pet-local-secret');
            expect(content).not.toContain('vector_closet_image_v1_');
        }
        await DB.saveAsset('vector_closet_groups_v1','');
        await importUserSpaces(text);
        expect((await DB.getCharacter(char.id))?.chibiStudio?.vectorPet).toEqual(slot);
        await commitSpaceRows(await openSpaceDB('default'), { characters: [], user_profile: [], assets: [] }, true); // 恢复到没有这些内容的设备，本机有的图会留下
        await importUserSpaces(text);
        expect(await DB.getAsset('vector_closet_groups_v1')).toBe(groups);
        expect((await DB.getCharacter(char.id))?.chibiStudio?.vectorPet?.img).toBe('');
        expect((await DB.getUserProfile())?.chibiStudio?.vectorPet?.img).toBe('');
        await importUserSpaces(media);
        expect((await DB.getCharacter(char.id))?.chibiStudio?.vectorPet).toEqual(slot);
        expect((await DB.getUserProfile())?.chibiStudio?.vectorPet).toEqual(mine);
        expect(await DB.getAsset(image)).toBe(png);
        expect(await DB.getAsset('vector_closet_groups_v1')).toBe(groups);
        expect(await DB.getAsset(orphan)).toBeFalsy();
        const changed = { updatedAt: 19, img: '', project: { edits: { top: { texture: '', color: '#987654' } } } };
        await DB.saveCharacter({ ...char, chibiStudio: { vectorPet: changed } } as any);
        await commitSpaceRows(await openSpaceDB('default'),{user_profile:[{id:'me',name:'新名字',chibiStudio:{vectorPet:changed}}]},false);
        await importUserSpaces(media);
        expect((await DB.getCharacter(char.id))?.chibiStudio?.vectorPet).toEqual(changed);
        expect(await DB.getUserProfile()).toMatchObject({name:'新名字',chibiStudio:{vectorPet:changed}});
    });
    it.each(['text_only','full'] as const)('%s 往返保留阵容、API 与矢量工程，其他空间独立',async mode=>{
        const {emptyPets,parsePets,togglePet}=await import('./desktopPet/state');
        const state=emptyPets();togglePet(state,'pet-a');state.enabled=true;
        state.theme='#1e7ab6';
        // 旧版存档没有收回名单，放出时仍应显示全部出勤成员。
        delete state.recalledIds;
        const {depart,buyGear,pack}=await import('./desktopPet/raising');
        const {settle}=await import('./desktopPet/state');
        const member={id:'pet-a',name:'阿梨'};
        buyGear(state,0);pack(state,member.id,{food:7,gear:0});
        depart(state,member,'travel',0,undefined,1000,()=>0.99);
        settle(state,3600000);depart(state,member,'study',1,undefined,3600001);
        expect(state.cards).toHaveLength(1);
        expect(state.cards![0].s).toBe(26); // 东岸夜邮线的满月堰
        expect(state.pets['pet-a'].prints).toEqual([52]);
        state.corpora={'pet-a':{hello:['一起去吧。']}};
        state.stillIds=['pet-a'];
        state.cards![0].note='堰上的月亮。';
        state.cards![0].story='满月的时候，水里也有一座小桥。';
        const cardData={type:'pet_postcard',title:'满月堰',recipe:state.cards![0],text:'给你带了纪念品'};
        const quoteData={type:'pet_view_card',title:'桌面',mode:'image',text:'今天的桌面真热闹'};
        for(const [role,data] of [['user',cardData],['assistant',quoteData]] as const){
            await DB.saveMessage({charId:'pet-a',role,type:'score_card',content:data.text,metadata:{scoreCard:data}});
        }
        await DB.saveAsset('desktop_pet_v1',JSON.stringify({...state,observation:{charId:'pet-a',mode:'interval',minutes:3,apps:['launcher']}}));
        await DB.saveAsset('desktop_pet_api',JSON.stringify({presetId:'fixture',config:{baseUrl:'https://fixture.invalid',apiKey:'fixture',model:'fake/pet'}}));
        const project={format:'sully-vector-studio',version:19,selected:{fronthair:'fronthair_centerpart2',earhair:'earhair_16',back2:'back2_retouch4',eyes:'eyes_01'},
            figure:{body:'02',ears:'longWing'},rearHairLight:false,hairBase:false,
            hairColor:'#ceb8f0',hairGradient:'darkTop',hairGradientStrength:65,eyesOverHair:false,
            edits:{
                fronthair_centerpart2:{center:{gradient:'flat'},left:{gradientStrength:0}},
                eyes_01:{'left-iris':{source:'eyes_iris09'},'right-upper':{source:'eyes_upper12'},'left-lower':{source:'eyes_lower02'}},
            },hiddenFeatures:{eyes:true,effects:true}};
        await DB.saveCharacter({id:'pet-a',name:'阿梨',chibiStudio:{vectorPet:{project,updatedAt:10}}} as any);
        const legacy={format:project.format,version:17,selected:{fronthair:'fronthair_03'},hairColor:'#704030'};
        await DB.saveCharacter({id:'pet-old',name:'旧造型',chibiStudio:{vectorPet:{project:legacy,updatedAt:9}}} as any);
        const other=await openSpaceDB('u_backup');
        await commitSpaceRows(other,{assets:[{id:'desktop_pet_v1',data:'other-space'}]},false);
        const zip=await JSZip.loadAsync(await (await exportUserSpaces(mode,'current')).arrayBuffer());
        await DB.saveAsset('desktop_pet_v1','changed');await DB.saveAsset('desktop_pet_api','null');
        await importUserSpaces(zip);
        const restored=await DB.getAsset('desktop_pet_v1');
        expect(JSON.parse(restored!)).toEqual(state);
        expect(releasedPets(parsePets(restored))).toEqual(state.active);
        expect(parsePets(restored).theme).toBe('#1e7ab6');
        expect(JSON.parse((await DB.getAsset('desktop_pet_api'))!).presetId).toBe('fixture');
        const cards=(await DB.getMessagesByCharId('pet-a')).filter(m=>m.type==='score_card');
        expect(cards.map(m=>[m.role,m.metadata?.scoreCard])).toEqual([['user',cardData],['assistant',quoteData]]);
        expect((await DB.getCharacter('pet-a'))?.chibiStudio?.vectorPet?.project).toEqual(project);
        expect((await DB.getCharacter('pet-old'))?.chibiStudio?.vectorPet?.project).toEqual(legacy);
        expect((await readSpaceStore(other,'assets')).find(a=>a.id==='desktop_pet_v1').data).toBe('other-space');
        const media=await JSZip.loadAsync(await (await exportUserSpaces('media_only','current')).arrayBuffer());
        await DB.saveAsset('desktop_pet_v1','keep');await importUserSpaces(media);
        expect(await DB.getAsset('desktop_pet_v1')).toBe('keep');
    });
});
