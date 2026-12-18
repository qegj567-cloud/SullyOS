import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';

// 假的 Documents：每次追加隔一拍才落地（模拟桥上往返），记下每次传了多少字节、同时有几次在途。
const fs = vi.hoisted(() => ({
    files: new Map<string, Buffer>(),
    writes: [] as Array<{ op: 'write' | 'append'; path: string; bytes: number }>,
    inflight: 0,
    maxInflight: 0,
    /** stat 报的大小比实际多几个字节，用来模拟写坏 */
    statDelta: 0,
    /** 第几次追加时报错（从 1 数） */
    failAppendAt: Infinity,
    /** 追加开始时调用，测试可以在这里中止 */
    onAppend: undefined as (() => void) | undefined,
}));
vi.mock('./backupTempFile', () => ({
    isBackupTempFileSupported: async () => { throw new Error('写原生文件时不该探测 OPFS'); },
    checkBackupSpace: async () => null,
    createBackupTempFile: async () => { throw new Error('写原生文件时不该建 OPFS 临时文件'); },
}));
vi.mock('@capacitor/filesystem', () => {
    const land = async (op: 'write' | 'append', path: string, data: string) => {
        fs.inflight++;
        fs.maxInflight = Math.max(fs.maxInflight, fs.inflight);
        try {
            const bytes = Buffer.from(data, 'base64');
            fs.writes.push({ op, path, bytes: bytes.length });
            if (op === 'append') fs.onAppend?.();
            await new Promise(resolve => setTimeout(resolve, 1));
            if (op === 'append' && fs.writes.filter(w => w.op === 'append').length >= fs.failAppendAt) {
                throw new Error('No space left on device');
            }
            fs.files.set(path, op === 'write' ? bytes : Buffer.concat([fs.files.get(path) ?? Buffer.alloc(0), bytes]));
        } finally {
            fs.inflight--;
        }
    };
    return {
        Directory: { Documents: 'DOCUMENTS' },
        Filesystem: {
            writeFile: async ({ path, data }: { path: string; data: string }) => { await land('write', path, data); return { uri: path }; },
            appendFile: ({ path, data }: { path: string; data: string }) => land('append', path, data),
            stat: async ({ path }: { path: string }) => {
                const file = fs.files.get(path);
                if (!file) throw new Error('File does not exist');
                return { size: file.length + fs.statDelta };
            },
            rename: async ({ from, to }: { from: string; to: string }) => {
                fs.files.set(to, fs.files.get(from)!);
                fs.files.delete(from);
            },
            deleteFile: async ({ path }: { path: string }) => {
                if (!fs.files.delete(path)) throw new Error('File does not exist');
            },
        },
    };
});

import { NATIVE_APPEND_BYTES, openBackupArchiveWriter } from './backupArchiveWriter';
import { createBackupArchive } from './backupArchive';
import { openBackupZip } from './backupZipReader';

const MB = 1024 * 1024;
const TARGET = { path: '自动备份/SullyOS-自动备份-20261205-093000.zip' };
const PARTIAL = `${TARGET.path}.partial`;

const withToBase64 = (on: boolean) => {
    const proto = Uint8Array.prototype as Uint8Array & { toBase64?: () => string };
    if (on) proto.toBase64 = function (this: Uint8Array) { return Buffer.from(this.buffer, this.byteOffset, this.byteLength).toString('base64'); };
    else delete proto.toBase64;
};

beforeEach(() => {
    fs.files.clear();
    fs.writes = [];
    fs.inflight = 0;
    fs.maxInflight = 0;
    fs.statDelta = 0;
    fs.failAppendAt = Infinity;
    fs.onAppend = undefined;
    withToBase64(true);
});

describe('写进 Documents', () => {
    it('每次追加不超过 1 MiB、同时只有一次在途；写完核对大小再改成正式文件名，内容读得回来', async () => {
        const writer = await openBackupArchiveWriter({ nativeFile: TARGET });
        expect(writer.onDisk).toBe(true);
        const big = randomBytes(3 * MB + 5);
        await writer.add('shared/big.bin', new Blob([big as BlobPart]), { compression: 'STORE' });
        for (let i = 0; i < 50; i++) await writer.add(`stores/small.${i}.json`, `{"i":${i},"name":"小明"}`);
        const file = await writer.close();

        expect(file).toEqual({ path: TARGET.path, size: fs.files.get(TARGET.path)!.length });
        expect(fs.files.has(PARTIAL)).toBe(false);
        expect(fs.writes[0]).toMatchObject({ op: 'write', path: PARTIAL });
        expect(fs.writes.slice(1).every(w => w.op === 'append' && w.path === PARTIAL)).toBe(true);
        expect(Math.max(...fs.writes.map(w => w.bytes))).toBeLessThanOrEqual(NATIVE_APPEND_BYTES);
        // 五十个小条目攒在一起写，不是一项一次
        expect(fs.writes.length).toBeLessThanOrEqual(Math.ceil(file.size / NATIVE_APPEND_BYTES) + 1);
        expect(fs.maxInflight).toBe(1);

        const reader = await openBackupZip(new Blob([fs.files.get(TARGET.path)! as BlobPart]));
        expect(Buffer.from(await reader.file('shared/big.bin')!.async('uint8array')).equals(big)).toBe(true);
        expect(await reader.file('stores/small.49.json')!.async('string')).toBe('{"i":49,"name":"小明"}');
    }, 30_000);

    it('没有原生 toBase64 时改用 FileReader，结果一样', async () => {
        withToBase64(false);
        class FakeFileReader {
            result: string | null = null;
            error: unknown = null;
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            readAsDataURL(blob: Blob) {
                void blob.arrayBuffer().then(buffer => {
                    this.result = `data:application/octet-stream;base64,${Buffer.from(buffer).toString('base64')}`;
                    this.onload?.();
                });
            }
        }
        vi.stubGlobal('FileReader', FakeFileReader);
        try {
            const writer = await openBackupArchiveWriter({ nativeFile: TARGET });
            const bytes = randomBytes(MB + 100);
            await writer.add('a.bin', bytes, { compression: 'STORE' });
            await writer.close();
            const reader = await openBackupZip(new Blob([fs.files.get(TARGET.path)! as BlobPart]));
            expect(Buffer.from(await reader.file('a.bin')!.async('uint8array')).equals(bytes)).toBe(true);
        } finally {
            vi.unstubAllGlobals();
        }
    }, 30_000);

    it('磁盘上的大小对不上：报错，删掉半截文件，不改名', async () => {
        fs.statDelta = 4;
        const writer = await openBackupArchiveWriter({ nativeFile: TARGET });
        await writer.add('a.json', '{}');
        await expect(writer.close()).rejects.toThrow('大小不符');
        expect(fs.files.size).toBe(0);
    });

    it('追加报错：原样抛出，删掉半截文件', async () => {
        fs.failAppendAt = 2;
        const writer = await openBackupArchiveWriter({ nativeFile: TARGET });
        await expect(writer.add('big.bin', new Blob([randomBytes(3 * MB) as BlobPart]), { compression: 'STORE' })).rejects.toThrow('No space left');
        expect(fs.files.size).toBe(0);
        await expect(writer.close()).rejects.toThrow('已失败');
    }, 30_000);

    it('中途中止：等在途的那次追加落地后删掉半截文件，之后不会再写出东西', async () => {
        const controller = new AbortController();
        fs.onAppend = () => controller.abort(new DOMException('让路', 'AbortError'));
        const writer = await openBackupArchiveWriter({ nativeFile: TARGET, signal: controller.signal });
        await expect(writer.add('big.bin', new Blob([randomBytes(4 * MB) as BlobPart]), { compression: 'STORE' })).rejects.toBeTruthy();
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(fs.files.size).toBe(0);
    }, 30_000);

    it('调用方自己 abort 也删掉半截文件', async () => {
        const writer = await openBackupArchiveWriter({ nativeFile: TARGET });
        await writer.add('big.bin', new Blob([randomBytes(2 * MB) as BlobPart]), { compression: 'STORE' });
        expect(fs.files.has(PARTIAL)).toBe(true);
        await writer.abort();
        expect(fs.files.size).toBe(0);
    }, 30_000);
});

describe('单空间打包器', () => {
    it('给了原生文件就用 generateFile 收尾，不建 OPFS 临时文件', async () => {
        const zip = createBackupArchive(undefined, TARGET);
        expect(zip.noTempFiles).toBe(true);
        zip.file('manifest.json', '{"version":3}');
        await expect(zip.generateBlob()).rejects.toThrow('generateFile');
        const zip2 = createBackupArchive(undefined, TARGET);
        zip2.file('manifest.json', '{"version":3}');
        const file = await zip2.generateFile();
        expect(file.path).toBe(TARGET.path);
        const reader = await openBackupZip(new Blob([fs.files.get(TARGET.path)! as BlobPart]));
        expect(await reader.file('manifest.json')!.async('string')).toBe('{"version":3}');
    });
});
