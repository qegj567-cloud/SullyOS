// 恢复后的内容与导出时一致：坏图不顶掉好图，用户写的文字不会被当成打包标记。
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { hashBlob } from '@rei-standard/blob-store';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow } from './userSpaceData';

const clear = async () => {
    localStorage.clear();
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true);
    return db;
};
beforeEach(clear);
afterEach(clear);
const pack = async (mode: 'full' | 'text_only' = 'full') => JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());

it.each([['池里坏的那份先写', 'a', 'b'], ['完好的那份先写', 'b', 'a']])('图片池里坏掉的文件不顶掉别处同一张好图：%s', async (_name, pooledId, goodId) => {
    const db = await openSpaceDB('default'), good = 'data:image/png;base64,' + btoa('good-picture');
    const hash = (await hashBlob(new Blob(['good-picture'], { type: 'image/png' }))).replace(/[^0-9a-f]/g, '').slice(-64);
    await commitSpaceRows(db, {
        blob_assets: [{ id: 'pool_' + hash, blob: new Blob(['broken'], { type: 'image/png' }) }, { id: 'img_a', sharedBlobId: 'pool_' + hash, type: 'image/png' }],
        groups: [{ id: pooledId, avatar: 'blobref:img_a' }, { id: goodId, avatar: good }, { id: 'c', avatar: good }],
    });
    expect(await DB.getBlobPicture('img_a')).toMatchObject({ hash });
    const zip = await pack();
    await clear();
    await importUserSpaces(zip);
    for (const id of [goodId, 'c']) expect((await readSpaceRow(db, 'groups', id)).avatar).toBe(good);
    expect(await (await DB.getBlobAsset('img_a'))?.text()).toBe('broken'); // 导出时就是坏的，照原样
});

it('池里的文件完好时，同一张图在包里仍只有一份', async () => {
    const db = await openSpaceDB('default'), text = 'same-picture';
    await DB.putBlobAsset('img_same', new Blob([text], { type: 'image/png' }));
    await commitSpaceRows(db, { groups: [{ id: 'a', avatar: 'blobref:img_same' }, { id: 'b', avatar: 'data:image/png;base64,' + btoa(text) }] });
    expect(Object.keys((await pack()).files).filter(name => /^shared\/.+/.test(name))).toHaveLength(1);
});

it.each(['full', 'text_only'] as const)('%s：正文是带打包标记样子的 JSON，恢复时不拒绝、不改写', async mode => {
    const db = await openSpaceDB('default');
    const texts = [
        '{ "__spaceDate": "不是日期" }', '{ "when": {"__spaceDate": "2026-01-01T00:00:00.000Z"}, "n": 1.0 }',
        '{ "__spaceBinary": "shared/none.bin", "arrayType": "Nope" }', '[ {"__spaceDataURL": "shared/none.bin", "header": "data:text/plain;base64,"} ]',
        '{ "__spaceDataURL": {"a": 1} }', JSON.stringify({ inner: '{ "__spaceDate": "嵌了两层" }' }),
    ];
    const rows = texts.map((text, index) => ({ id: index + 1, charId: 'c', role: 'user', type: 'text', timestamp: index, content: text }));
    const real = { id: 'g', at: new Date(5), avatar: mode === 'full' ? 'data:image/png;base64,' + btoa('pic') : '', json: '{ "pic": "' + (mode === 'full' ? 'data:image/png;base64,' + btoa('pic') : '') + '", "n": 1.0 }' };
    await commitSpaceRows(db, { messages: rows, worldbooks: texts.map((content, index) => ({ id: 'w' + index, content })), groups: [real] });
    localStorage.setItem('sullyos_probe_setting_v1', texts[0]);
    const zip = await pack(mode);
    await clear();
    await importUserSpaces(zip);
    for (const [index, text] of texts.entries()) {
        expect((await readSpaceRow(db, 'messages', index + 1)).content).toBe(text);
        expect((await readSpaceRow(db, 'worldbooks', 'w' + index)).content).toBe(text);
    }
    expect(localStorage.getItem('sullyos_probe_setting_v1')).toBe(texts[0]);
    expect(await readSpaceRow(db, 'groups', 'g')).toEqual(real);
});

it('不在字符串里的标记不合法仍在写库前整体拒绝', async () => {
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { groups: [{ id: 'g', at: new Date(5) }] });
    const zip = await pack(), name = Object.keys(zip.files).find(file => file.includes('/groups.'))!;
    zip.file(name, JSON.stringify([{ id: 'g', at: { __spaceDate: '坏的' } }]));
    await expect(importUserSpaces(zip)).rejects.toThrow('备份日期无效');
    expect((await readSpaceRow(db, 'groups', 'g')).at).toEqual(new Date(5));
});
