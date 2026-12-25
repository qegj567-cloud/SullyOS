// @vitest-environment jsdom
// 设置页、云备份用的整份导出：只有一个用户时也用同一种格式，部分备份里该留的东西都在。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { readSpaceArchive } from '../test/helpers/spaceArchive';
import { getCompanionVoiceBlob, makeCompanionVoiceAssetId } from './companionVoiceAssets';
import { DB, openSpaceDB } from './db';
import { EXPORT_TRACE_KEY } from './backupExportTrace';
import { IMPORT_IN_PROGRESS_KEY } from './backupImportPolicy';
import released from '../test/fixtures/legacy-backups/released-media-stores.json';
import { putSharedImage } from './spaceAssets';
import { commitSpaceRows, readSpaceRow } from './userSpaceData';
import { saveUserSpaces } from './userSpaces';

function app() {
    let os!: ReturnType<typeof useOS>;
    function Capture() { os = useOS(); return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    return os;
}
const clear = async () => {
    localStorage.clear();
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    return db;
};
const file = (blob: Blob) => new File([blob], 'backup.zip');

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FileReader', undefined);
    await clear();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('只有一个用户时导出同一种格式，写明是谁的数据', async () => {
    await commitSpaceRows(await openSpaceDB('default'), { user_profile: [{ id: 'me', name: '小明' }] });
    const { manifest } = await readSpaceArchive(await app().exportSystem('full'));
    expect(manifest).toMatchObject({ format: 'sully-user-spaces', mode: 'full', spaces: [{ id: 'default', name: '小明' }] });
});

it('有多个用户时按所选范围导出，默认当前用户', async () => {
    saveUserSpaces([{ id: 'default', name: '甲' }, { id: 'u_other', name: '乙' }]);
    const ids = async (options?: any) => (await readSpaceArchive(await app().exportSystem('text_only', options))).manifest.spaces.map((space: any) => space.id);
    expect(await ids()).toEqual(['default']);
    expect(await ids({ userScope: 'all' })).toEqual(['default', 'u_other']);
});

it('失败时报错带着原始错误；取消时原样抛出取消的原因；缺失的素材交给调用方', async () => {
    await commitSpaceRows(await openSpaceDB('default'), { groups: [{ id: 'g', avatar: 'blobref:img_lost' }] });
    const missing = vi.fn();
    await app().exportSystem('full', { onMissingAssets: missing });
    expect(missing).toHaveBeenCalledWith([expect.objectContaining({ id: 'img_lost' })]);

    const cause = new DOMException('读不出来', 'NotReadableError');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(DB, 'getBlobPicture').mockRejectedValue(cause);
    const failure: any = await app().exportSystem('full').catch(error => error);
    expect(failure.message).toMatch(/^导出失败: .*读不出来/);
    expect(failure.cause).toBe(cause);

    const controller = new AbortController(), reason = new DOMException('已取消', 'AbortError');
    controller.abort(reason);
    await expect(app().exportSystem('full', { signal: controller.signal })).rejects.toBe(reason);
});

it('整合包和媒体包带上角色使用的模型文件，恢复到空设备后仍在', async () => {
    await DB.putBlobAsset('vrm-1', new Blob(['模型'], { type: 'model/vrm' }));
    const character = { id: 'c', name: '角色', videoAvatar: { format: 'vrm', assetId: 'vrm-1', name: '模型.vrm' } };
    await commitSpaceRows(await openSpaceDB('default'), { characters: [character] });
    const packs = await Promise.all((['full', 'media_only'] as const).map(async mode => file(await app().exportSystem(mode))));
    for (const [index, pack] of packs.entries()) {
        const db = await clear();
        if (index) await commitSpaceRows(db, { characters: [character] }); // 媒体包只补本机已有的角色
        await app().importSystem(pack);
        expect(await (await DB.getBlobAsset('vrm-1'))?.text()).toBe('模型');
        expect((await readSpaceRow(db, 'characters', 'c')).videoAvatar).toMatchObject(character.videoAvatar);
    }
});

it('只恢复文字备份：预设贴纸完整，通话截图的位置留着等媒体备份补回', async () => {
    const db = await openSpaceDB('default'), shot = await putSharedImage(new Blob(['截图'], { type: 'image/png' }));
    const decorations = [
        { id: 'preset', type: 'preset', content: 'data:image/svg+xml,%3Csvg%2F%3E', x: 1, y: 1, scale: 1, rotation: 0, opacity: 1, zIndex: 1 },
        { id: 'photo', type: 'image', content: shot, x: 2, y: 2, scale: 1, rotation: 0, opacity: 1, zIndex: 2 },
    ];
    localStorage.setItem('os_theme', JSON.stringify({ hue: 200, desktopDecorations: decorations }));
    const message = { id: 1, charId: 'c', role: 'user', type: 'text', timestamp: 1, content: '通话', metadata: { source: 'call', cameraSnapshotRef: shot } };
    await commitSpaceRows(db, { messages: [message] });
    const text = file(await app().exportSystem('text_only')), media = file(await app().exportSystem('media_only'));
    await clear();
    const saved = () => JSON.parse(localStorage.getItem('os_theme')!).desktopDecorations;
    await app().importSystem(text);
    expect(saved()).toEqual([decorations[0], { ...decorations[1], content: '' }]);
    expect((await readSpaceRow(db, 'messages', 1)).metadata).toEqual({ source: 'call', cameraSnapshotRef: '' });
    await app().importSystem(media);
    expect(saved()).toEqual(decorations);
    expect(await readSpaceRow(db, 'messages', 1)).toEqual(message);
});

it('旧版放在图片池里的陪伴语音随整合备份带走；没人用的语音不带', async () => {
    const [used, unused] = [makeCompanionVoiceAssetId('startup', 'c'), makeCompanionVoiceAssetId('touch', 'c')];
    for (const id of [used, unused]) await DB.putBlobAsset(id, new Blob([id], { type: 'audio/mpeg' }));
    await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c', name: '角色', companionTouchSettings: { startup: { voiceAssetId: used } } }] });
    const pack = file(await app().exportSystem('full'));
    expect((await readSpaceArchive(pack)).text).not.toContain(unused);
    await clear();
    await app().importSystem(pack);
    expect(await (await getCompanionVoiceBlob(used))?.text()).toBe(used);
});

it('旧版留在本地设置里、还没迁进表的数据：文字加媒体两份备份能补齐，格式损坏的原样带走', async () => {
    const image = 'data:image/png;base64,AAAA';
    localStorage.setItem('room_custom_assets', JSON.stringify([{ id: 'r', name: '素材', image, visibility: 'public' }]));
    localStorage.setItem('sully_chrome_css_presets_v1', '{损坏');
    const text = file(await app().exportSystem('text_only')), media = file(await app().exportSystem('media_only'));
    const db = await clear();
    await app().importSystem(text);
    expect(localStorage.getItem('sully_chrome_css_presets_v1')).toBe('{损坏');
    await app().importSystem(media);
    expect(JSON.parse((await readSpaceRow(db, 'assets', 'room_custom_assets_list')).data)).toEqual([{ id: 'r', name: '素材', image, visibility: 'public' }]);
});

it('媒体包整行带走的表，已发布的旧版本都认得；多出来的图片由补丁带', async () => {
    const db = await openSpaceDB('default'), photo = await putSharedImage(new Blob(['照片'], { type: 'image/png' }));
    const photos = { tracker_entries: { id: 't', trackerId: 'x', photos: [photo], note: '打卡' }, story_theater_masks: { id: 'm', name: '路人', avatar: photo } };
    for (const [table, row] of Object.entries(photos)) await commitSpaceRows(db, { [table]: [row] });
    const text = file(await app().exportSystem('text_only')), media = file(await app().exportSystem('media_only'));
    const [space] = (await readSpaceArchive(media)).manifest.spaces;
    expect(Object.keys(space.stores).filter(store => !released.stores.includes(store))).toEqual([]);
    await clear();
    await app().importSystem(text);
    await app().importSystem(media);
    for (const [table, row] of Object.entries(photos)) expect(await readSpaceRow(db, table, row.id)).toEqual(row);

    // 有一段时间导出的媒体包整行带着这两张表，仍要读得进来
    const zip = await JSZip.loadAsync(Buffer.from(await media.arrayBuffer()).toString('binary'));
    const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    for (const [table, row] of Object.entries(photos)) {
        const path = `spaces/default/${table}.0.json`;
        manifest.spaces[0].stores[table] = [path];
        zip.file(path, JSON.stringify([row]));
    }
    zip.file('user-spaces.json', JSON.stringify(manifest));
    await app().importSystem(file(new Blob([await zip.generateAsync({ type: 'uint8array' })])));
});

it('导出留痕和「导入中」标记里没有用户名字，只写编号', async () => {
    await commitSpaceRows(await openSpaceDB('default'), { user_profile: [{ id: 'me', name: '不能进日志的名字' }], messages: [{ id: 1, charId: 'c', content: '话', timestamp: 1 }] });
    const written: string[] = [], set = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
        if (key === EXPORT_TRACE_KEY || key === IMPORT_IN_PROGRESS_KEY) written.push(value);
        set.call(this, key, value);
    });
    const pack = file(await app().exportSystem('full'));
    expect(written.join()).toContain('"space":"default"');
    const traces = written.length;
    await app().importSystem(pack);
    expect(written.slice(traces).join()).toContain('"current":"default · ');
    expect(written.join()).not.toContain('不能进日志的名字');
});
