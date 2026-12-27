// @vitest-environment jsdom
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { DB } from './db';
import { readSpaceArchive } from '../test/helpers/spaceArchive';
import { drainPendingDiaries, enqueuePendingDiary, hasPendingDiaries } from './pendingDiary';
import { PENDING_DIARIES } from './localDocumentBackup';
import { NotionManager } from './realtimeContext';

const album = 'sully_music_local_album_v1', state = 'sully_music_state_v1';
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWWQAAAAASUVORK5CYII=';
const song = { id: -11, local: true, name: '作品', localAssetKey: 'song-a', albumPic: image, localLyrics: '原歌词' };
const queue = { queue: [{ ...song, albumPic: '', localLyrics: undefined, albumFields: ['albumPic', 'localLyrics'] }], idx: 0 };
const diary = { kind: 'notion' as const, charId: 'a', charName: '甲', title: '标题', content: '日记' };
const caches = { os_available_models: '["缓存模型"]', sullyos_endpoint_models_v1: '缓存名单',
    sully_music_api_cache_v1: '缓存响应', sully_char_lyric_v1_a: '缓存歌词' };

function settings() {
    let value!: ReturnType<typeof useOS>;
    function Capture() { value = useOS(); return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    return value;
}

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    localStorage.clear();
    await DB.deleteAsset('ls_mirror_v1');
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('还没进过旧 App 的升级用户也能备份素材，彼方配置沿用密钥开关', async () => {
    const { exportSystem } = settings();
    localStorage.setItem('room_custom_assets', JSON.stringify([{ id: 'room-old', name: '旧素材', image }]));
    localStorage.setItem('spark_social_profile', JSON.stringify({ name: '旧资料', avatar: image }));
    localStorage.setItem('bank_custom_furniture_assets_v1', JSON.stringify([{ id: 'bank-old', image }]));
    localStorage.setItem('vr_world_api', JSON.stringify({ model: '旧模型', apiKey: '不能带出去的密钥' }));
    const pack = await readSpaceArchive(await exportSystem('full', { includeApiKeys: false }));
    const asset = (id: string) => pack.rows('assets').find(row => row.id === id)?.data;
    expect(asset('room_custom_assets_list')).toContain('room-old');
    expect(asset('spark_social_profile')).toContain('旧资料');
    expect(asset('bank_custom_furniture_assets_v1')).toContain('bank-old');
    expect(pack.rows('vr_settings')).toContainEqual(expect.objectContaining({ id: 'api', config: expect.objectContaining({ model: '旧模型' }) }));
    for (const key of ['room_custom_assets', 'spark_social_profile', 'bank_custom_furniture_assets_v1', 'vr_world_api']) expect(pack.manifest.spaces[0].local).not.toHaveProperty(key);
    expect(pack.text).not.toContain('不能带出去的密钥');
    expect((await DB.getVRApiConfig()).apiKey).toBe('不能带出去的密钥');
}, 20000);

it.each(['full', 'text_only', 'media_only'] as const)('个人 %s 包经实际导出和导入保留作品，缓存和其他面具的草稿不进包', async mode => {
    const { exportSystem, importSystem } = settings();
    for (const [key, value] of Object.entries(caches)) localStorage.setItem(key, value);
    localStorage.setItem(album, JSON.stringify([song]));
    localStorage.setItem(state, JSON.stringify(queue));
    localStorage.setItem('chat_draft_a', '  { "content": "原文" }');
    localStorage.setItem('groupchat_draft_b', '群草稿');
    localStorage.setItem('like520_cc_draft_k_a', '造型草稿');
    localStorage.setItem('like520_cc_draft_k_u_other:a', '外部草稿');
    await enqueuePendingDiary(diary);
    await DB.saveAssetRaw('ls_mirror_v1', { data: { ...caches, [album]: '旧歌曲' } });
    const file = new File([await exportSystem(mode)], 'backup.zip');
    const pack = await readSpaceArchive(file), { local } = pack.manifest.spaces[0];
    expect(pack.text).not.toMatch(/缓存模型|缓存名单|缓存响应|缓存歌词|旧歌曲|外部草稿/);
    expect(local[album]).toBeDefined();
    localStorage.clear();
    if (mode === 'media_only') {
        expect(JSON.stringify(local)).not.toMatch(/原歌词|草稿|日记/);
        localStorage.setItem(album, JSON.stringify([
            { ...song, albumPic: '', localLyrics: '改后' },
            { ...song, albumPic: '新封面' },
            { ...song, albumPic: '', localAssetKey: '另一个录音' },
        ]));
        localStorage.setItem(state, JSON.stringify({ queue: [], idx: 2 }));
    }
    await importSystem(file);
    for (const key of Object.keys(caches)) expect(localStorage.getItem(key)).toBeNull();
    const songs = JSON.parse(localStorage.getItem(album)!);
    if (mode === 'media_only') {
        expect(songs.map((item: any) => item.albumPic)).toEqual([image, '新封面', '']);
        expect(songs[0].localLyrics).toBe('改后');
        expect(JSON.parse(localStorage.getItem(state)!)).toEqual({ queue: [], idx: 2 });
        expect(localStorage.getItem(PENDING_DIARIES)).toBeNull();
        return;
    }
    expect(songs[0].albumPic || '').toBe(mode === 'full' ? image : '');
    expect(songs[0].localLyrics).toBe(song.localLyrics);
    expect(localStorage.getItem(state)).toBe(JSON.stringify(queue));
    expect(localStorage.getItem('chat_draft_a')).toBe('  { "content": "原文" }');
    expect(localStorage.getItem('groupchat_draft_b')).toBe('群草稿');
    expect(localStorage.getItem('like520_cc_draft_k_a')).toBe('造型草稿');
    expect(JSON.parse(localStorage.getItem(PENDING_DIARIES)!)).toMatchObject([{ ...diary, restored: true }]);
    expect(hasPendingDiaries()).toBe(false);
}, 20000);

it('旧包仅有镜像时取回作品，保留本机待写日记，导入的正文不触发再次投递', async () => {
    const { importSystem } = settings();
    const id = await enqueuePendingDiary(diary);
    const pending = JSON.stringify([{ ...diary, id }, { ...diary, id: 'foreign', content: '别处已写' }]);
    const data = { characters: [], messages: [], mediaAssets: [], availableModels: ['缓存模型'],
        localDocuments: { os_api_config: '伪造配置', [PENDING_DIARIES]: pending, ...caches },
        eventNotifFlags: { sullyos_endpoint_models_v1: '旧缓存' },
        assets: [{ id: 'ls_mirror_v1', data: { data: { ...caches, [album]: JSON.stringify([song]) } } }] };
    await importSystem(JSON.stringify(data));
    expect(JSON.parse(localStorage.getItem(album)!)).toEqual([song]);
    expect(localStorage.getItem('os_api_config')).not.toBe('伪造配置');
    for (const key of Object.keys(caches)) expect(localStorage.getItem(key)).toBeNull();
    expect(JSON.parse(localStorage.getItem(PENDING_DIARIES)!)).toMatchObject([{ ...diary, id }, { id: 'foreign', restored: true }]);
    const send = vi.spyOn(NotionManager, 'createDiaryPage').mockResolvedValue({ success: true } as any);
    await drainPendingDiaries({ notionEnabled: true, notionApiKey: 'test', notionDatabaseId: 'test' } as any);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][2].content).toBe('日记');
    expect(hasPendingDiaries()).toBe(false);
    expect(JSON.parse(localStorage.getItem(PENDING_DIARIES)!)).toMatchObject([{ id: 'foreign', restored: true }]);
});
