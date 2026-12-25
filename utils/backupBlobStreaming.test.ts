import { expect, it } from 'vitest';
import { readBlobsIndex, restoreBlobsFromZip } from './backupBlobs';
import JSZip from 'jszip';
import { BackupCorruptError, createDamagedPictureGuard } from './backupFormat';
import { createLegacyArchive, writeBlobsToZip } from '../test/fixtures/legacyBackupWriter';

it('图片索引与 ZIP 目录声明的长度不同，读取索引时就拒绝恢复', async () => {
    const zip = { file: (name: string) => name === 'blobs/index.json'
        ? { async: async () => JSON.stringify([{ id: 'a', type: 'image/png', size: 2 }]) }
        : { uncompressedSize: 1, async: async () => new Uint8Array([1]) } };
    await expect(readBlobsIndex(zip as any)).rejects.toThrow('大小与索引不符');
});

it('四张图片并行读取，第二张发生 I/O 错误时仅第一张写库', async () => {
    const entries = ['a','b','c','d'].map(id => ({ id, size: 1, type: 'image/png' }));
    const reads: string[] = [], writes: string[] = [];
    const zip = { file: (name: string) => ({ uncompressedSize: 1, async: async () => {
        reads.push(name);
        if (name === 'blobs/b') throw new DOMException('file gone','NotReadableError');
        return new Uint8Array([1]);
    } }) };
    await expect(restoreBlobsFromZip(zip as any, entries, async token => { writes.push(token); })).rejects.toThrow('file gone');
    expect(reads).toHaveLength(4);
    expect(writes).toEqual(['blobref:a']);
});

it('遇到一张坏图后原 ZIP 又失效时中止', async () => {
    let gone = false;
    const zip = { file: () => ({ async: async () => {
        if (gone) throw new DOMException('file gone', 'NotReadableError');
        return new Uint8Array([1]);
    } }) };
    const guard = createDamagedPictureGuard(zip as any);
    const damaged = () => Promise.reject(new BackupCorruptError('CRC'));
    expect(await guard(damaged)).toBeNull();
    gone = true;
    await expect(guard(damaged)).rejects.toThrow();
});

it('旧包里的图片二进制还原后与原字节相同', async () => {
    const zip = createLegacyArchive();
    const original = new Blob([new Uint8Array([137, 80, 78, 71, 0, 255])], { type: 'image/png' });
    const token = 'blobref:test_backup_stream';
    await writeBlobsToZip(zip, [token], async () => original);
    const output = await zip.generateBlob();
    const loaded = await JSZip.loadAsync(await output.arrayBuffer(), { checkCRC32: true });
    const entries = await readBlobsIndex(loaded as any);
    const restored: Blob[] = [];
    await restoreBlobsFromZip(loaded as any, entries, async (_, blob) => { restored.push(blob); });
    expect(restored).toHaveLength(1);
    expect(restored[0].type).toBe('image/png');
    expect([...new Uint8Array(await restored[0].arrayBuffer())]).toEqual([137, 80, 78, 71, 0, 255]);
});
