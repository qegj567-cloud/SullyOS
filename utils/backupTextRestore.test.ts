// 恢复仅文字备份时留住本机媒体的细节；每张表都留得住由 backupMediaComplete.test.ts 核对。
import { Blob as NodeBlob } from 'node:buffer';
import JSZip from 'jszip';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fillImages } from './backupImagePatch';
import { withLocalMedia } from './backupTextRestore';
import { openSpaceDB } from './db';
import { openCollaborationSpace } from '../features/collaboration/store';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow, readSpaceStore } from './userSpaceData';

const picture = (text: string) => `data:image/png;base64,${btoa(text)}`;
const archive = async () => JSZip.loadAsync(await (await exportUserSpaces('text_only', 'current')).arrayBuffer());
const wipe = async () => { for (const db of [await openSpaceDB('default'), await openCollaborationSpace('default')]) await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).map(name => [name, []])), true); };
beforeEach(async () => { vi.stubGlobal('Blob', NodeBlob); localStorage.clear(); await wipe(); });
afterEach(async () => { vi.restoreAllMocks(); await wipe(); vi.unstubAllGlobals(); });

it('只补图：备份里没有的图片字段和纯图片数组也留着，正文里嵌的 JSON 只填空位', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(picture);
    const keep = (row: unknown, local: unknown) => withLocalMedia('groups', local, row);
    expect(keep({ name: '导出时', avatar: '' }, { name: '后来', avatar: a, background: b, mood: '后来的文字' })).toEqual({ name: '导出时', avatar: a, background: b });
    expect(keep({ photos: ['', ''], none: [] }, { photos: [a, b, c], none: [c] })).toEqual({ photos: [a, b, c], none: [c] });
    expect(keep({ avatar: 'https://example.test/a.png' }, { avatar: a })).toEqual({ avatar: 'https://example.test/a.png' });
    expect(keep({ text: '{ "cover": "",  "name": "设定" }' }, { text: JSON.stringify({ cover: a, extra: b }) })).toEqual({ text: `{ "cover": "${a}",  "name": "设定" }` });
    // 媒体备份补图不走这条规则：没有的字段不新增
    expect(fillImages({ name: 'x' }, { avatar: a })).toEqual({ name: 'x' });
});

it('编号被另一条记录重用、App 换过版本的，不带本机的图', () => {
    const message = { id: 1, charId: 'c', role: 'user', type: 'image', timestamp: 1, content: '' };
    expect(withLocalMedia('messages', { ...message, content: picture('x') }, message).content).toBe(picture('x'));
    expect(withLocalMedia('messages', { ...message, timestamp: 2, content: picture('x') }, message).content).toBe('');
    const app = { id: 'demo', code: '一', icon: '' };
    expect(withLocalMedia('custom_apps', { ...app, icon: picture('x') }, app).icon).toBe(picture('x'));
    expect(withLocalMedia('custom_apps', { ...app, code: '二', icon: picture('x') }, app).icon).toBe('');
});

it('模型：本机正在用的继续用，本机没有时才用包里的，另一种格式的不收进衣柜', () => {
    const vrm = (assetId: string, name = assetId) => ({ format: 'vrm', assetId, name }), live2d = (assetId: string) => ({ format: 'live2d', assetId });
    const models = (local: object, row: object) => { const { videoAvatar, videoAvatarWardrobe } = withLocalMedia<any>('characters', { id: 'c', ...local }, { id: 'c', ...row }); return [videoAvatar, videoAvatarWardrobe]; };
    const [a, b, c] = [vrm('a'), vrm('b'), live2d('c')];
    expect(models({ videoAvatar: c }, { videoAvatar: a, videoAvatarWardrobe: [b] })).toEqual([c, []]);
    expect(models({ videoAvatar: b }, { videoAvatar: a, videoAvatarWardrobe: [c] })).toEqual([b, [a]]);
    expect(models({ videoAvatar: b, videoAvatarWardrobe: [vrm('a', '本机改的')] }, { videoAvatar: a })).toEqual([b, [a]]);
    expect(models({ videoAvatar: { ...vrm('a', '本机改的'), cover: picture('x') } }, { videoAvatar: { ...a, cover: '' } })).toEqual([{ ...a, cover: picture('x') }, undefined]);
    expect(models({ videoAvatar: a }, {})).toEqual([a, undefined]);
    expect(models({}, { videoAvatar: a, videoAvatarWardrobe: [b] })).toEqual([a, [b]]);
    expect(models({}, {})).toEqual([undefined, undefined]);
});

/** 三百条记录，每条一张本机的图；导出后都改过文字，另加一条后来的。 */
async function library(table: 'messages' | 'groups') {
    const db = await openSpaceDB('default');
    const row = (index: number, text: string) => table === 'messages'
        ? { id: index + 1, charId: 'c', role: 'user', type: 'text', timestamp: index, content: text, metadata: { photo: picture(`${index}`) } }
        : { id: `g${String(index).padStart(3, '0')}`, name: text, avatar: picture(`${index}`) };
    const rows = (text: string, count = 300) => Array.from({ length: count }, (_, index) => row(index, text));
    await commitSpaceRows(db, { [table]: rows('导出时') });
    const zip = await archive();
    await commitSpaceRows(db, { [table]: rows('后来', 301) });
    return { db, zip, expected: rows('导出时') };
}

it.each(['messages', 'groups'] as const)('%s：写到一半失败，用同一文件重试，文字回到导出时、图一张不少', async table => {
    const { db, zip, expected } = await library(table);
    const put = IDBObjectStore.prototype.put;
    let left = 150;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args) {
        if (this.name === table && left-- === 0) throw new DOMException('配额不足', 'QuotaExceededError');
        return put.apply(this, args);
    });
    await expect(importUserSpaces(zip)).rejects.toThrow('配额不足');
    vi.restoreAllMocks();
    const pictures = (await readSpaceStore(db, table)).slice(0, 300).map(row => row.avatar ?? row.metadata.photo);
    expect(pictures).toEqual(expected.map((row: any) => row.avatar ?? row.metadata.photo));
    await importUserSpaces(zip);
    expect(await readSpaceStore(db, table)).toEqual(expected);
});

it('没有按编号排好序的聊天分片同样留住本机的图', async () => {
    const { db, zip, expected } = await library('messages');
    const [path] = JSON.parse(await zip.file('user-spaces.json')!.async('string')).spaces[0].stores.messages;
    zip.file(path, JSON.stringify(JSON.parse(await zip.file(path)!.async('string')).reverse()));
    await importUserSpaces(zip);
    expect(await readSpaceStore(db, 'messages')).toEqual(expected);
});

it('记忆三表没有图，不逐条读本机记录', async () => {
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { memory_nodes: [{ id: 'n', charId: 'c', content: '导出时' }], memory_links: [{ id: 'l', sourceId: 'n', targetId: 'n' }] });
    const zip = await archive(), get = vi.spyOn(IDBObjectStore.prototype, 'get');
    await importUserSpaces(zip);
    expect(get.mock.contexts.map(store => (store as IDBObjectStore).name).filter(name => name.startsWith('memory_'))).toEqual([]);
});

it('本机有一条记录读不出来时照常恢复，写一条日志', async () => {
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { groups: [{ id: 'bad', name: '导出时', avatar: picture('1') }, { id: 'good', name: '导出时', avatar: picture('2') }] });
    const zip = await archive(), get = IDBObjectStore.prototype.get, warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(function (this: IDBObjectStore, key) {
        const request = get.call(this, key);
        if (this.name !== 'groups' || key !== 'bad') return request;
        const failed = { error: new DOMException('missing file', 'NotReadableError') } as any;
        request.onsuccess = () => failed.onerror({ preventDefault: () => undefined });
        return failed;
    });
    await importUserSpaces(zip);
    vi.mocked(IDBObjectStore.prototype.get).mockRestore();
    expect(await readSpaceStore(db, 'groups')).toEqual([{ id: 'bad', name: '导出时', avatar: '' }, { id: 'good', name: '导出时', avatar: picture('2') }]);
    expect(warn.mock.calls.flat().join(' ')).toContain('本机记录无法读取，原有图片未能保留：groups');
});

it('以前的文字备份带着内容置空的协同附件：本机的附件不动', async () => {
    const collab = await openCollaborationSpace('default');
    const file = (id: string) => ({ id, createdAt: 1, blob: new Blob([`附件 ${id}`], { type: 'text/plain' }) });
    await commitSpaceRows(collab, { assets: [file('packed'), file('later')] });
    const zip = await archive(), manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
    manifest.spaces[0].stores.collab_assets = ['spaces/default/collab_assets.0.json'];
    zip.file('user-spaces.json', JSON.stringify(manifest));
    zip.file('spaces/default/collab_assets.0.json', JSON.stringify([{ id: 'packed', createdAt: 1, blob: null }]));
    await importUserSpaces(zip);
    for (const id of ['packed', 'later']) expect(await (await readSpaceRow(collab, 'assets', id))?.blob.text()).toBe(`附件 ${id}`);
});
