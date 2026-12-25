import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { createBackupArchive } from './backupArchive';

it('跨 1 MiB 输出块保留所有媒体字节，JSON 有压缩，中文路径可由旧 ZIP 引擎读取', async () => {
    const zip = createBackupArchive();
    const data = Uint8Array.from({ length: 2200000 }, (_, i) => (i * 13 + (i >>> 8)) & 255);
    zip.file('assets/测试.bin', data, { compression: 'STORE' });
    const json = JSON.stringify({ text: '保留全部记忆'.repeat(10000) });
    zip.file('stores/test.json', json);
    data[0] = 255; // 加入时就要留下自己的一份
    const output = await zip.generateBlob();
    expect(output.type).toBe('application/zip');
    expect(output.size).toBeLessThan(2250000);
    const read = await JSZip.loadAsync(await output.arrayBuffer(), { checkCRC32: true });
    const bytes = await read.file('assets/测试.bin')!.async('uint8array');
    expect(bytes.length).toBe(2200000);
    expect(bytes[0]).toBe(0);
    expect(await read.file('stores/test.json')!.async('string')).toBe(json);
});

it('文件路径冲突不能静默覆盖', () => {
    const zip = createBackupArchive();
    zip.file('x', 'original');
    expect(() => zip.file('x', 'overwritten')).toThrow(/重复/);
});
