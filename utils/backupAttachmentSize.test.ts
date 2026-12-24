// @vitest-environment jsdom
// 选来的文件大小可能报 0 或读到一半就结束，存库前要读成自己的一份；库里和备份里已有的 0 字节记录照常进出，不能因此拒绝整份备份。
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import JSZip from 'jszip';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { CollaborationStore } from '../features/collaboration/store';
import { createBackupArchive } from './backupArchive';
import { readBlobsIndex, writeBlobsToZip } from './backupBlobs';
import { readRestoreDamagedAssets } from './backupImportPolicy';
import { openBackupZip } from './backupZipReader';
import { ownBlobBytes, readPickedFile } from './blobBytes';
import { readCollaborationSource } from '../features/collaboration/files';
import { DB, openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceRow } from './userSpaceData';

const content = '文档内容';
const bytes = new TextEncoder().encode(content).byteLength;
/** size 报 0、内容完整的 Blob。经过 IndexedDB 就会恢复正常，所以在读出的位置替换。 */
const zeroSized = (type = 'application/octet-stream') => Object.defineProperty(new Blob([content], { type }), 'size', { value: 0 });

function os() {
    let value!: ReturnType<typeof useOS>;
    function Capture() { value = useOS(); return null; }
    renderToString(createElement(OSProvider, { children: createElement(Capture) }));
    return value;
}
async function edit(file: Blob, change: (zip: JSZip) => Promise<void>) {
    const zip = await JSZip.loadAsync(Buffer.from(await file.arrayBuffer()).toString('binary'));
    await change(zip);
    return new File([await zip.generateAsync({ type: 'uint8array' })], 'backup.zip');
}
const indexOf = async (zip: JSZip) => {
    const path = 'stores/collaborationAssetIndex.000.json';
    return { path, items: JSON.parse(await zip.file(path)!.async('string')) as any[] };
};

beforeEach(async () => {
    vi.stubGlobal('Blob', NodeBlob);
    vi.stubGlobal('File', NodeFile);
    localStorage.clear();
    await CollaborationStore.importBackup({ sessions: [], messages: [], assets: [] }, { replaceAssets: true });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

/** 安卓上来源不给大小时的表现：流提前结束且不报错，arrayBuffer 读到完整内容或明确报错。 */
const cutShort = (file: File) => Object.assign(file, { stream: () => new Blob([content.slice(0, 1)]).stream() });

it('用户选来的文件存库前读成自己的一份，读不出时说明原因', async () => {
    const late = Object.defineProperty(new File([content], '说明.docx', { type: 'text/plain' }), 'size', { value: 0 });
    const owned = await ownBlobBytes(cutShort(late));
    expect(owned).not.toBeInstanceOf(File);
    expect([owned.size, owned.type, await owned.text()]).toEqual([bytes, 'text/plain', content]);
    const generated = new Blob([content]);
    expect(await ownBlobBytes(generated)).toBe(generated);

    const cause = new DOMException('gone', 'NotReadableError');
    const unreadable = (error: unknown) => Object.assign(new File([content], '丢失.docx'), { slice: () => ({ arrayBuffer: async () => { throw error; } }) });
    const lost = unreadable(cause);
    await expect(CollaborationStore.saveAsset({ id: 'lost', blob: lost, createdAt: 1 })).rejects.toMatchObject({ message: '文件内容无法读取，请重新选择文件', cause });
    expect(await CollaborationStore.getAsset('lost')).toBeNull();
    // 内存不足不是文件的问题，不能让用户去重新选文件。
    const memory = new RangeError('Array buffer allocation failed');
    await expect(ownBlobBytes(unreadable(memory))).rejects.toBe(memory);
    // 读到的比大小少：不存截断的文件。
    const short = Object.assign(new File([content], '截断.docx'), { slice: () => new Blob(['少']) });
    await expect(ownBlobBytes(short)).rejects.toThrow('文件内容无法读取，请重新选择文件');
});

it('某一段读到的长度不对就立刻报错，不再读后面的', async () => {
    const reads: number[] = [], file = new File([new Uint8Array(20 * 1024 * 1024)], '模型.vrm');
    Object.assign(file, { slice: (start: number) => { reads.push(start); return new Blob(['少']); } });
    await expect(ownBlobBytes(file)).rejects.toThrow('文件内容无法读取，请重新选择文件');
    expect(reads).toEqual([0]);
});

it('知道大小的文件逐段读，不把整份放进脚本内存', async () => {
    const megabyte = 1024 * 1024, data = new Uint8Array(20 * megabyte + 7).map((_, index) => index % 251);
    const file = new File([data], '模型.vrm', { type: 'model/gltf-binary' }), whole = vi.fn(), pieces: number[] = [];
    const slice = file.slice.bind(file);
    Object.assign(file, { arrayBuffer: whole, slice: (start: number, end: number) => { const part = slice(start, end); pieces.push(part.size); return part; } });
    const owned = await ownBlobBytes(file);
    expect(whole).not.toHaveBeenCalled();
    expect(Math.max(...pieces)).toBeLessThanOrEqual(8 * megabyte);
    expect([owned.size, owned.type]).toEqual([data.length, 'model/gltf-binary']);
    expect(Buffer.from(await owned.arrayBuffer()).equals(Buffer.from(data))).toBe(true);
});

it('选入文件时读到 0 字节按读取失败处理；恢复和导出 0 字节的旧附件照常', async () => {
    await expect(readPickedFile(new File([], '空.docx'))).rejects.toThrow('文件内容为空或无法读取，请重新选择文件');
    await expect(readCollaborationSource(new File([], '空.docx'))).rejects.toThrow('文件内容为空或无法读取，请重新选择文件');

    const old = { id: 'empty', blob: new Blob([], { type: 'text/plain' }), createdAt: 1 }, kept = { id: 'kept', blob: new Blob([content]), createdAt: 1 };
    await CollaborationStore.importBackup({ sessions: [], messages: [], assets: [old, kept] }, { replaceAssets: true });
    for (const pack of [() => os().exportSystem('full'), () => exportUserSpaces('full', 'all')]) {
        const file = new File([await pack()], 'full.zip');
        await CollaborationStore.importBackup({ sessions: [], messages: [], assets: [] }, { replaceAssets: true });
        await os().importSystem(file);
        expect((await CollaborationStore.getAsset('empty'))?.size).toBe(0);
        expect(await (await CollaborationStore.getAsset('kept'))!.text()).toBe(content);
    }
});

it('协同附件存库、提取正文和处理图片都用读好的那一份，上限按读到的大小判断', async () => {
    const source = await readCollaborationSource(cutShort(Object.defineProperty(new File([content], '说明.txt', { type: 'text/plain' }), 'size', { value: 0 })));
    expect([source.name, source.size, await new Response(source.stream()).text()]).toEqual(['说明.txt', bytes, content]);
    expect((await readCollaborationSource(new File([content], '相册.JPG'))).type).toBe('image/jpeg');

    const huge = new Uint8Array(30 * 1024 * 1024 + 1), late = Object.defineProperty(new File([huge], '大.pdf'), 'size', { value: 0 });
    await expect(readCollaborationSource(late)).rejects.toThrow('文件超过 30 MB，无法读取');
    const read = vi.fn();
    await expect(readCollaborationSource(Object.assign(new File([huge], '大.pdf'), { arrayBuffer: read, slice: read }))).rejects.toThrow('文件超过 30 MB，无法读取');
    expect(read).not.toHaveBeenCalled(); // 选来时就知道超过上限的不读
});

it('单用户备份的附件索引记实际字节数', async () => {
    vi.spyOn(CollaborationStore, 'exportBackup').mockResolvedValue({ assets: [{ id: 'doc', blob: zeroSized(), createdAt: 1 }] });
    await edit(await os().exportSystem('media_only'), async zip => {
        expect((await indexOf(zip)).items).toMatchObject([{ id: 'doc', size: bytes }]);
    });
});

it('图片旁路和多用户共享素材的索引同样记实际字节数', async () => {
    const archive = createBackupArchive();
    await writeBlobsToZip(archive, ['blobref:img_zero'], async () => zeroSized('image/png'));
    const zip = await openBackupZip(await archive.generateBlob());
    expect(await readBlobsIndex(zip)).toEqual([{ id: 'img_zero', type: 'image/png', size: bytes }]);
    await zip.close();

    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { groups: [{ id: 'g', avatar: 'blobref:img_zero' }] }, true);
    vi.spyOn(DB, 'getBlobAsset').mockImplementation(async () => zeroSized('image/png'));
    await edit(await exportUserSpaces('media_only', 'current'), async packed => {
        expect(JSON.parse(await packed.file('user-spaces.json')!.async('string')).blobs).toMatchObject([{ id: 'img_zero', size: bytes }]);
    });
});

it('索引记成 0 的附件照实际内容恢复；大小真的对不上时只跳过这一份', async () => {
    const { exportSystem, importSystem } = os();
    const db = await openSpaceDB('default');
    for (const id of ['zero', 'wrong', 'fine']) await CollaborationStore.saveAsset({ id, blob: new Blob([content]), createdAt: 1 });
    await commitSpaceRows(db, { groups: [{ id: 'g', name: '群聊' }] }, true);
    const file = await edit(await exportSystem('full'), async zip => {
        const { path, items } = await indexOf(zip);
        for (const item of items) if (item.id !== 'fine') item.size = item.id === 'zero' ? 0 : bytes + 1;
        zip.file(path, JSON.stringify(items));
    });
    await CollaborationStore.importBackup({ assets: [] }, { replaceAssets: true });
    await commitSpaceRows(db, { groups: [] }, true);
    await importSystem(file);
    expect(await (await CollaborationStore.getAsset('zero'))?.text()).toBe(content);
    expect(await (await CollaborationStore.getAsset('fine'))?.text()).toBe(content);
    expect(await CollaborationStore.getAsset('wrong')).toBeNull();
    expect(await readSpaceRow(db, 'groups', 'g')).toMatchObject({ name: '群聊' });
    expect(readRestoreDamagedAssets()).toMatchObject({ total: 1, items: [{ id: 'collaboration:wrong' }] });
});

it('附件内容在包里损坏（校验不符）时只跳过这一份，单用户与多用户都一样', async () => {
    const { exportSystem, importSystem } = os();
    const db = await openSpaceDB('default');
    const seed = async () => {
        await CollaborationStore.importBackup({ assets: [] }, { replaceAssets: true });
        for (const id of ['broken', 'fine']) await CollaborationStore.saveAsset({ id, blob: new Blob([`附件 ${id}`]), createdAt: 1 });
        await commitSpaceRows(db, { groups: [{ id: 'g', name: '群聊' }] }, true);
    };
    /** 附件不压缩，直接改掉包里的一个字节。 */
    const damage = async (file: Blob) => {
        const raw = Buffer.from(await file.arrayBuffer()), at = raw.indexOf('附件 broken');
        expect(at).toBeGreaterThan(0);
        raw[at] ^= 1;
        return new File([raw], 'backup.zip');
    };
    const check = async (damaged: unknown) => {
        expect(damaged).toContain('collaboration:broken');
        expect(await (await CollaborationStore.getAsset('fine'))?.text()).toBe('附件 fine');
        expect(await readSpaceRow(db, 'groups', 'g')).toMatchObject({ name: '群聊' });
    };
    const clear = async () => {
        await CollaborationStore.importBackup({ assets: [] }, { replaceAssets: true });
        await commitSpaceRows(db, { groups: [] }, true);
    };

    await seed();
    const single = await damage(await exportSystem('full')), multiple = await damage(await exportUserSpaces('full', 'current'));
    await clear();
    await importSystem(single);
    await check(readRestoreDamagedAssets()?.items.map(item => item.id));
    expect(await CollaborationStore.getAsset('broken')).toBeNull();

    await clear();
    const skipped: string[] = [], zip = await openBackupZip(multiple);
    await importUserSpaces(zip, false, { onDamagedAsset: id => { skipped.push(id); } }).finally(() => zip.close());
    await check(skipped);
    expect(await CollaborationStore.getAsset('broken')).toBeNull();
});
