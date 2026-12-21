import { beforeEach, expect, it, vi, afterEach } from 'vitest';
import JSZip from 'jszip';
import { openSpaceDB } from './db';
import { saveUserSpaces, readSpaceLocal, createSpaceStorage, prepareSpaceDocuments, rawSpaceStorage, isSharedSpaceKey } from './userSpaces';
import { nativeLocalStorage, resetLocalDocuments, LocalDocuments } from './localDocuments';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { PENDING_DIARIES } from './localDocumentBackup';
import { importLegacyAsIndependentUser } from './legacyIndependentUserImport';

const album = 'sully_music_local_album_v1', state = 'sully_music_state_v1';
const image = 'data:image/png;base64,QUJD';
const song = { id: -1, local: true, localAssetKey: 'a', name: '作品', albumPic: image, localLyrics: '歌词' };
const queue = JSON.stringify({ queue: [{ ...song, albumPic: '', albumFields: ['albumPic'] }], idx: 0 });
const diary = { id: 'd', content: '待写日记' };
const caches = { os_vision_available_models: '缓存模型', sullyos_endpoint_models_v1: '缓存列表',
    sully_char_lyric_v1_a: '缓存歌词', sully_music_api_cache_v1: '缓存请求' };
const profiles = [{ id: 'default', name: '甲' }, { id: 'u_second', name: '乙' }];

beforeEach(async () => {
    nativeLocalStorage!.clear();
    await prepareSpaceDocuments([album, state]);
    await resetLocalDocuments();
    vi.stubGlobal('localStorage', createSpaceStorage(rawSpaceStorage!, 'default'));
    saveUserSpaces(profiles);
    for (const { id } of profiles) await commitSpaceRows(await openSpaceDB(id), { assets: [] }, true);
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each(['full', 'text_only', 'media_only'] as const)('多面具 %s 导出时找回旧版仅在镜像里的作品，不覆盖新值，不携带缓存', async mode => {
    const other = createSpaceStorage(rawSpaceStorage!, 'u_second');
    for (const [key, value] of Object.entries(caches)) {
        localStorage.setItem(key, value);
        other.setItem(key, value);
    }
    localStorage.setItem('chat_draft_a', ' { "a": 3 } ');
    other.setItem('groupchat_draft_a', '另一份');
    other.setItem(state, queue);
    const mirror = { ...caches, [album]: JSON.stringify([song]), [state]: '过期队列', vr_sar_simulations_v1: '[1]' };
    await commitSpaceRows(await openSpaceDB('u_second'), { assets: [{ id: 'ls_mirror_v1', data: { data: mirror } }] });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'all')).arrayBuffer());
    const serialized = await zip.file('user-spaces.json')!.async('string');
    expect(serialized).not.toMatch(/缓存模型|缓存请求|缓存列表|缓存歌词|过期队列/);
    const manifest = JSON.parse(serialized);
    expect(manifest.spaces[0].local[album]).toBeUndefined();
    expect(manifest.spaces[1].local[album]).toBeTruthy();
    await resetLocalDocuments();
    nativeLocalStorage!.clear();
    saveUserSpaces(profiles);
    if (mode === 'media_only') {
        expect(serialized).not.toMatch(/歌词|另一份|vr_sar_simulations/);
        other.setItem(album, JSON.stringify([{ ...song, albumPic: '', name: '新版' }]));
    }
    await importUserSpaces(zip);
    expect(localStorage.getItem(album)).toBeNull();
    const saved = readSpaceLocal('u_second');
    const reopened = new LocalDocuments(nativeLocalStorage!);
    await reopened.initialize({ prefix: 'sully_space:', space: 'u_second', isShared: isSharedSpaceKey,
        mirrored: new Set([album, state]), change: vi.fn(), failure: vi.fn() });
    expect(createSpaceStorage(reopened.storage(), 'u_second').getItem(album)).toBe(saved[album]);
    expect(nativeLocalStorage!.getItem('sully_space:u_second:' + album)).toBeNull();
    expect(JSON.parse(saved[album])).toEqual([{ ...song, name: mode === 'media_only' ? '新版' : '作品', albumPic: mode === 'text_only' ? '' : image }]);
    if (mode !== 'media_only') {
        expect(JSON.parse(saved[state])).toEqual(JSON.parse(queue));
        expect(saved.vr_sar_simulations_v1).toBe('[1]');
        expect(saved.groupchat_draft_a).toBe('另一份');
        expect(localStorage.getItem('chat_draft_a')).toBe(' { "a": 3 } ');
    }
});

it('明确清空的专辑不从旧镜像复活', async () => {
    const other = createSpaceStorage(rawSpaceStorage!, 'u_second');
    other.setItem(album, JSON.stringify([song]));
    other.removeItem(album);
    await commitSpaceRows(await openSpaceDB('u_second'), { assets: [
        { id: 'ls_mirror_v1', data: { data: { [album]: JSON.stringify([song]) } } },
    ] });
    const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    expect(manifest.spaces[1].local[album]).toBeUndefined();
});

it.each([true, false])('旧包恢复时把 iframe 草稿放回原空间，缓存和无归属草稿不导入，迁入独立用户 %s', async asNewUsers => {
    const zip = new JSZip();
    const a = { ...caches, 'like520_cc_draft_k_u_second:xxx': '乙的草稿', 'like520_cc_draft_k_u_second:char:小乙': '乙的角色',
        'like520_cc_draft_k_u_other:missing': '无归属' };
    const b = { [PENDING_DIARIES]: JSON.stringify([diary]) };
    zip.file('user-spaces.json', JSON.stringify({ format: 'sully-user-spaces', version: 1, mode: 'full', blobs: [],
        spaces: [{ ...profiles[0], local: a, stores: {} }, { ...profiles[1], local: b, stores: {} }] }));
    localStorage.setItem('chat_draft_mine', '本机草稿');
    createSpaceStorage(rawSpaceStorage!, 'u_second').setItem(album, '本机专辑');
    const [first, second] = await importUserSpaces(zip, false, { asNewUsers });
    expect(localStorage.getItem('chat_draft_mine')).toBe('本机草稿');
    expect(readSpaceLocal('u_second')[album]).toBe('本机专辑');
    expect(JSON.stringify(readSpaceLocal(first.id))).not.toMatch(/乙的|无归属|缓存/);
    const saved = readSpaceLocal(second.id);
    expect(saved.like520_cc_draft_k_xxx).toBe('乙的草稿');
    expect(saved.like520_cc_draft_char_小乙).toBe('乙的角色');
    expect(JSON.parse(saved[PENDING_DIARIES])).toEqual([{ ...diary, restored: true }]);
});

it('个人包迁入新用户时保留专辑、队列与草稿，旧镜像和非白名单内容不能覆盖新值', async () => {
    const [space] = await importLegacyAsIndependentUser({
        characters: [{ id: 'old', name: '旧角色' }], messages: [], mediaAssets: [],
        localDocuments: { [album]: [song], [state]: JSON.parse(queue), chat_draft_old: 'old 原文', ...caches, os_api_config: '私有配置',
            [PENDING_DIARIES]: JSON.stringify([{ id: 'old-123-abc', charId: 'old', content: 'old 日记' }]) },
        assets: [{ id: 'ls_mirror_v1', data: { data: { ...caches, [album]: '旧作品' } } }],
    } as any, undefined);
    const saved = readSpaceLocal(space.id);
    const [{ id }] = await readSpaceStore(await openSpaceDB(space.id), 'characters');
    expect(id).not.toBe('old');
    expect(saved['chat_draft_' + id]).toBe('old 原文');
    expect(JSON.parse(saved[PENDING_DIARIES])).toEqual([{ id: id + '-123-abc', charId: id, content: 'old 日记', restored: true }]);
    expect(JSON.parse(saved[album])).toEqual([song]);
    expect(JSON.parse(saved[state])).toEqual(JSON.parse(queue));
    expect(JSON.stringify(saved)).not.toMatch(/私有配置|缓存|旧作品/);
});
