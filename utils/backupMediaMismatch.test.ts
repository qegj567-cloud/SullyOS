// @vitest-environment jsdom
// 媒体备份与本机对不上时：只补对得上的记录，不凭空加用户，并把没恢复的数量告诉用户。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { readRestoreDamagedAssets, type UnmatchedMedia } from './backupImportPolicy';
import { openBackupZip } from './backupZipReader';
import { DB, openSpaceDB } from './db';
import { putSharedImage } from './spaceAssets';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow } from './userSpaceData';
import { listUserSpaces, saveUserSpaces, SPACE_DELETIONS_KEY } from './userSpaces';

const image = 'data:image/png;base64,QUJD';
const both = [{ id: 'default', name: '甲' }, { id: 'u_mismatch', name: '乙' }];
const picture = (text: string) => putSharedImage(new Blob([text], { type: 'image/png' }));

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    vi.stubGlobal('FileReader', undefined); // jsdom 的读取器不认 Node 的 Blob，改走 arrayBuffer
    localStorage.clear();
    for (const { id } of both) {
        const db = await openSpaceDB(id);
        await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    }
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function restore(file: Blob) {
    const zip = await openBackupZip(file), unmatched: UnmatchedMedia[] = [], beforeWrite = vi.fn();
    try { await importUserSpaces(zip, false, { onUnmatchedMedia: value => { unmatched.push(value); }, onBeforeWrite: beforeWrite }); }
    finally { await zip.close(); }
    return { unmatched, beforeWrite };
}
/** 甲、乙各一个角色，头像都存在共享图片池里。 */
async function archive() {
    saveUserSpaces(both);
    const avatars = { default: await picture('甲的头像'), u_mismatch: await picture('乙的头像') };
    for (const [id, avatar] of Object.entries(avatars)) await commitSpaceRows(await openSpaceDB(id), { characters: [{ id: `char_${id}`, name: '角色', avatar }] });
    const file = await exportUserSpaces('media_only', 'all');
    await commitSpaceRows(await openSpaceDB('u_mismatch'), { characters: [] }, true);
    await commitSpaceRows(await openSpaceDB('default'), { blob_assets: [], characters: [{ id: 'char_default', name: '角色', avatar: '' }] }, true);
    return { file, avatars };
}

it('单用户：本机没有对应角色时记下数量，刷新后提示', async () => {
    let os!: ReturnType<typeof useOS>;
    function Capture() { os = useOS(); return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { characters: [{ id: 'kept', name: '在本机', avatar: image }, { id: 'gone', name: '已不在', avatar: image }, { id: 'plain', name: '没有图片' }] });
    const file = new File([await os.exportSystem('media_only')], 'media.zip');
    await commitSpaceRows(db, { characters: [{ id: 'kept', name: '在本机', avatar: '' }] }, true);
    await os.importSystem(file);
    expect(await readSpaceRow(db, 'characters', 'kept')).toMatchObject({ avatar: image });
    expect(await readSpaceRow(db, 'characters', 'gone')).toBeUndefined();
    expect(readRestoreDamagedAssets()).toEqual({ total: 0, items: [], unmatched: { characters: 1, users: 0 } });
    const logged = warn.mock.calls.flat().join('\n');
    expect(logged).toContain('characters 表 1 条');
    expect(logged).not.toContain('已不在');
});

it('多用户：本机没有对应角色时回报数量', async () => {
    const { file } = await archive();
    await commitSpaceRows(await openSpaceDB('u_mismatch'), { characters: [] }, true);
    expect((await restore(file)).unmatched).toEqual([{ characters: 1, users: 0 }]);
});

it.each([
    ['本机从来没有的用户', null],
    ['已经删完的用户', JSON.stringify({ u_mismatch: { characters: [], retired: {}, assets: [], done: true } })],
])('%s：跳过它，其余用户照常补图', async (_name, journal) => {
    const { file, avatars } = await archive();
    saveUserSpaces([{ id: 'default', name: '改过的名字' }]);
    if (journal) localStorage.setItem(SPACE_DELETIONS_KEY, journal);
    const { unmatched } = await restore(file);
    expect(unmatched).toEqual([{ characters: 0, users: 1 }]); // 用户不在本机，它的角色不另外计数
    expect(await readSpaceRow(await openSpaceDB('default'), 'characters', 'char_default')).toMatchObject({ avatar: avatars.default });
    expect(listUserSpaces()).toEqual([{ id: 'default', name: '改过的名字' }]);
    expect(localStorage.getItem(SPACE_DELETIONS_KEY)).toBe(journal);
    // 被跳过的用户的图片也不写进图片池。
    expect(await DB.getBlobAsset(avatars.default.slice('blobref:'.length))).not.toBeNull();
    expect(await DB.getBlobAsset(avatars.u_mismatch.slice('blobref:'.length))).toBeNull();
});

it('包里的用户都不在本机时说明原因，不写库', async () => {
    const { file } = await archive();
    saveUserSpaces([{ id: 'u_other', name: '丙' }]);
    const zip = await openBackupZip(file), onBeforeWrite = vi.fn();
    await expect(importUserSpaces(zip, false, { onBeforeWrite }).finally(() => zip.close())).rejects.toThrow('媒体备份中的用户不在本机，请先导入对应的文字备份');
    expect(onBeforeWrite).not.toHaveBeenCalled();
    expect(listUserSpaces()).toEqual([{ id: 'u_other', name: '丙' }]);
});

it('删到一半的用户仍要先删完', async () => {
    const { file } = await archive();
    localStorage.setItem(SPACE_DELETIONS_KEY, JSON.stringify({ u_mismatch: { characters: [], retired: {}, assets: [] } }));
    const zip = await openBackupZip(file), onBeforeWrite = vi.fn();
    await expect(importUserSpaces(zip, false, { onBeforeWrite }).finally(() => zip.close())).rejects.toThrow('该用户正在删除');
    expect(onBeforeWrite).not.toHaveBeenCalled();
});
