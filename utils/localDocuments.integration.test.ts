import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import JSZip from 'jszip';

const native = localStorage;
const key = 'sully_music_local_album_v1';
const prefix = 'sully_space:u_two:';
const second = 'chat_draft_friend';
const oldAlbum = JSON.stringify([{ id: 43, local: true, localAssetKey: 'song-1', localLyrics: '保留歌词' }]);
const mirrorId = 'ls_mirror_v1';

beforeEach(() => {
    native.clear();
    vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetModules(); });

async function start() {
    vi.resetModules();
    vi.stubGlobal('localStorage', native);
    const spaces = await import('./userSpaces');
    const docs = await import('./localDocuments');
    vi.stubGlobal('localStorage', spaces.createSpaceStorage(spaces.rawSpaceStorage!, spaces.SESSION_SPACE_ID));
    const mirror = await import('./lsMirror');
    await spaces.prepareSpaceDocuments(mirror.MIRRORED_KEYS);
    return { spaces, docs, mirror, db: (await import('./db')).DB };
}

it('旧镜像只回填一次，删除过的专辑不复活，镜像不再重复保存作品和缓存', async () => {
    const { db, docs, mirror } = await start();
    const setOldMirror = () => db.saveAssetRaw(mirrorId, {
        data: { [key]: oldAlbum, os_available_models: '["ignored"]', os_last_active_char_id: 'last' },
    });
    await setOldMirror();
    await mirror.healLocalStorageMirror();
    expect(localStorage.getItem(key)).toBe(oldAlbum);
    expect(native.getItem(key)).toBeNull();
    expect(localStorage.getItem('os_available_models')).toBeNull();
    await mirror.snapshotLocalStorageMirror();
    expect((await db.getAssetRaw(mirrorId)).data).toEqual({ os_last_active_char_id: 'last' });
    localStorage.removeItem(key);
    await docs.flushLocalDocuments();
    await setOldMirror();
    const fresh = await start();
    await fresh.mirror.healLocalStorageMirror();
    expect(localStorage.getItem(key)).toBeNull();
    expect(native.getItem(key)).toBeNull();
});

it.each(['full', 'text_only'] as const)('%s 真实迁入、跨面具导出、删除后恢复、重开都不经过原生大键', async mode => {
    native.setItem('sully_user_spaces_v1', JSON.stringify([{ id: 'default', name: '甲' }, { id: 'u_two', name: '乙' }]));
    native.setItem(key, oldAlbum);
    native.setItem(prefix + second, '乙的未发送草稿');
    native.setItem(prefix + 'sully_music_api_cache_v1', '过期歌单');
    native.setItem('sully_char_lyric_v1_1', '旧缓存');
    const { docs, spaces } = await start();
    const { exportUserSpaces, importUserSpaces } = await import('./userSpaceBackup');
    const write = native.setItem.bind(native);
    vi.spyOn(native, 'setItem').mockImplementation((name, value) => {
        if (name.endsWith(key) || name.endsWith(second)) throw new DOMException('full', 'QuotaExceededError');
        write(name, value);
    });
    localStorage.setItem('sullyos_endpoint_models_v1', '{"cache":"模型缓存"}');
    localStorage.setItem('chat_draft_1', '打开后才写入');
    const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, 'all')).arrayBuffer());
    const manifest = await zip.file('user-spaces.json')!.async('string');
    expect(manifest).not.toMatch(/过期歌单|模型缓存|旧缓存|sully_music_api_cache_v1|sullyos_endpoint_models_v1|sully_char_lyric_v1/);
    expect(JSON.parse(manifest).spaces.find((s: any) => s.id === 'u_two').local[second]).toBe('乙的未发送草稿');
    localStorage.removeItem(key);
    localStorage.removeItem('chat_draft_1');
    spaces.createSpaceStorage(spaces.rawSpaceStorage!, 'u_two').removeItem(second);
    await docs.flushLocalDocuments();
    await importUserSpaces(zip);
    const fresh = await start();
    expect(JSON.parse(localStorage.getItem(key)!)[0].localLyrics).toBe('保留歌词');
    expect(localStorage.getItem('chat_draft_1')).toBe('打开后才写入');
    expect(localStorage.getItem(second)).toBeNull();
    await fresh.docs.prepareLocalDocumentsForSpaces(['u_two']);
    expect(fresh.spaces.readSpaceLocal('u_two')[second]).toBe('乙的未发送草稿');
    expect(native.getItem(prefix + second)).toBeNull();
    expect(native.getItem(key)).toBeNull();
});

it('写入失败时把原因和键名记进报错日志，不带内容', async () => {
    await start();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const full = new DOMException('空间不足', 'QuotaExceededError');
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw full; });
    localStorage.setItem(second, '没发出去的话');
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    expect(logged.mock.calls).toEqual([['[LocalDocuments] 本机数据没有保存：chat_draft_…（6 字符）', full]]);
    const { describeConsoleErrorArgs } = await import('./networkFailureDiagnosis');
    expect(describeConsoleErrorArgs(logged.mock.calls[0]).message).toMatch(/chat_draft_….*空间不足/);
});
