// @vitest-environment jsdom
// 部分安卓文件管理器给的文件，存库后 Blob.size 是 0，内容却能完整读出。备份不能因此写出对不上的索引，也不能因此拒绝整份备份。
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
import { ownBlobBytes } from './blobBytes';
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

it('用户选来的文件存库前换成自己的字节，读不出时说明原因', async () => {
    const owned = await ownBlobBytes(Object.defineProperty(new File([content], '说明.docx', { type: 'text/plain' }), 'size', { value: 0 }));
    expect(owned).not.toBeInstanceOf(File);
    expect([owned.size, owned.type, await owned.text()]).toEqual([bytes, 'text/plain', content]);
    const generated = new Blob([content]);
    expect(await ownBlobBytes(generated)).toBe(generated);

    const cause = new DOMException('gone', 'NotReadableError');
    const lost = Object.assign(new File([content], '丢失.docx'), { stream: () => { throw cause; } });
    await expect(CollaborationStore.saveAsset({ id: 'lost', blob: lost, createdAt: 1 })).rejects.toMatchObject({ message: '文件内容无法读取，请重新选择文件', cause });
    expect(await CollaborationStore.getAsset('lost')).toBeNull();
    // 内存不足不是文件的问题，不能让用户去重新选文件。
    const memory = new RangeError('Array buffer allocation failed');
    await expect(ownBlobBytes(Object.assign(new File([content], '大.zip'), { stream: () => { throw memory; } }))).rejects.toBe(memory);
    // 大小正常的文件不整份读进脚本内存。
    const whole = vi.fn();
    const large = Object.assign(new File([content], '说明.docx', { type: 'text/plain' }), { arrayBuffer: whole });
    expect(await (await ownBlobBytes(large)).text()).toBe(content);
    expect(whole).not.toHaveBeenCalled();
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
