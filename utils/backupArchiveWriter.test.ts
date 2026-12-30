import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { constants, gzipSync } from 'node:zlib';

// 假临时文件：每次写入隔一拍才落盘（模拟磁盘 IO），可整体暂停；落盘时复制一份，原片即可释放。
const temp = vi.hoisted(() => ({
    supported: true,
    failAfterWrites: Infinity,
    gate: null as Promise<void> | null,
    persisted: 0,
    files: [] as Array<{ chunks: Uint8Array[]; closed: boolean; removed: boolean }>,
    onWrite: undefined as (() => void) | undefined,
    /** 关流后磁盘上的内容变成什么样，用来模拟写坏 */
    damage: undefined as ((bytes: Uint8Array<ArrayBuffer>) => void) | undefined,
}));
vi.mock('./backupTempFile', () => ({
    isBackupTempFileSupported: async () => temp.supported,
    createBackupTempFile: async () => {
        const state = { chunks: [] as Uint8Array[], closed: false, removed: false };
        temp.files.push(state);
        let writes = 0;
        return {
            name: 'export-test.tmp',
            async openWritable() {
                return new WritableStream<Uint8Array>({
                    async write(chunk) {
                        temp.onWrite?.();
                        if (temp.gate) await temp.gate;
                        await new Promise(resolve => setTimeout(resolve, 0));
                        if (++writes > temp.failAfterWrites) {
                            throw Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
                        }
                        state.chunks.push(chunk.slice());
                        temp.persisted += chunk.byteLength;
                    },
                    close() { state.closed = true; },
                });
            },
            async getFile() {
                if (!state.closed) throw new Error('getFile before close');
                const file = new File(state.chunks as BlobPart[], 'export-test.tmp');
                if (!temp.damage) return file;
                const bytes = new Uint8Array(await file.arrayBuffer());
                temp.damage(bytes);
                return new File([bytes], 'export-test.tmp');
            },
            async remove() { state.removed = true; },
        };
    },
}));

import { configure } from '@zip.js/zip.js';
import { openBackupArchiveWriter } from './backupArchiveWriter';
import { openBackupZip } from './backupZipReader';

/**
 * 数据源：记录 zip.js 实际从里面拉走了多少字节、第一次被拉是什么时候。
 * 按 64KB 一块往外给，和浏览器的 Blob.stream() 相当；Node 的 Blob.stream() 会把整段缓冲一次给出，量不出背压。
 */
class CountingBlob extends Blob {
    pulled = 0;
    onFirstPull?: () => void;
    stream(): ReadableStream<Uint8Array<ArrayBuffer>> {
        return new ReadableStream<Uint8Array<ArrayBuffer>>({
            pull: async controller => {
                if (!this.pulled) this.onFirstPull?.();
                if (this.pulled >= this.size) { controller.close(); return; }
                const piece = new Uint8Array(await this.slice(this.pulled, this.pulled + 64 * 1024).arrayBuffer());
                this.pulled += piece.byteLength;
                controller.enqueue(piece);
            },
        }, { highWaterMark: 0 });
    }
}

const MB = 1024 * 1024;
const macrotask = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
    temp.supported = true;
    temp.failAfterWrites = Infinity;
    temp.gate = null;
    temp.persisted = 0;
    temp.files = [];
    temp.onWrite = undefined;
    temp.damage = undefined;
});

describe('写入器有界', () => {
    // 读走但还没落盘的字节 = zip.js 内部各级缓冲 + 交给输出未写完的部分。无上限缓冲时，
    // 输出一暂停它就会把整个 16MB 数据源读进内存；守住背压时只差几块。
    const IN_FLIGHT_LIMIT = 2 * MB;

    it.each(['STORE', 'DEFLATE'] as const)('%s：输出暂停或变慢时，读走未落盘的字节不超过上限', async compression => {
        const writer = await openBackupArchiveWriter();
        const source = new CountingBlob([randomBytes(16 * MB)]); // 随机数据压不动，DEFLATE 输入输出也近似等长
        let peak = 0;
        // 先放它写过 4MB 再卡住输出：一开始就卡的话 zip.js 停在写本地头那一步，还没开始读数据源。
        let release!: () => void;
        let paused!: () => void;
        const pausedOnce = new Promise<void>(resolve => { paused = resolve; });
        temp.onWrite = () => {
            peak = Math.max(peak, source.pulled - temp.persisted);
            if (temp.persisted > 4 * MB && !release) {
                temp.gate = new Promise<void>(resolve => { release = resolve; });
                paused();
            }
        };
        const adding = writer.add('big.bin', source, { compression });
        await pausedOnce;
        const pulledAtPause = source.pulled;
        for (let i = 0; i < 50; i++) await macrotask(); // 输出卡住期间给 zip.js 足够多的机会往前读
        const pulledWhilePaused = source.pulled - temp.persisted;
        temp.gate = null;
        release();
        await adding;

        expect(pulledAtPause).toBeGreaterThan(4 * MB);
        expect(pulledWhilePaused).toBeLessThan(IN_FLIGHT_LIMIT);
        expect(peak).toBeLessThan(IN_FLIGHT_LIMIT);
        expect(source.pulled).toBe(16 * MB);
        await (await writer.close()).dispose();
    }, 60_000);
});

describe('条目顺序加入', () => {
    it('二进制流写满磁盘时删除临时文件并保留配额错误', async () => {
        temp.failAfterWrites = 1;
        const archive = await openBackupArchiveWriter();
        const source = new ReadableStream<Uint8Array>({ pull: controller => controller.enqueue(new Uint8Array(1024 * 1024)) });
        await expect(archive.add('vectors.bin', source, { compression: 'STORE' })).rejects.toMatchObject({ name: 'QuotaExceededError' });
        await archive.abort();
        expect(temp.files.every(file => file.removed)).toBe(true);
    });
    it('上一项没写完时加下一项直接报错；下一项开始读时上一项已全部落盘', async () => {
        const writer = await openBackupArchiveWriter();
        const first = new CountingBlob([randomBytes(3 * MB)]);
        const second = new CountingBlob([randomBytes(MB)]);
        let persistedWhenSecondStarted = -1;
        second.onFirstPull = () => { persistedWhenSecondStarted = temp.persisted; };

        const adding = writer.add('a.bin', first, { compression: 'STORE' });
        await expect(writer.add('b.bin', second, { compression: 'STORE' })).rejects.toThrow('逐项加入');
        await adding;
        const afterFirst = temp.persisted;
        await writer.add('b.bin', second, { compression: 'STORE' });

        expect(afterFirst).toBeGreaterThan(3 * MB);
        // 后一项开始读数据时，前一项的数据和描述符都已落盘（中间只多了后一项自己的本地头）
        expect(persistedWhenSecondStarted).toBeGreaterThanOrEqual(afterFirst);
        const archive = await writer.close();
        const reader = await openBackupZip(archive.blob);
        expect(Object.keys(reader.files)).toEqual(['a.bin', 'b.bin']);
    }, 30_000);
});

describe('往返', () => {
    const FOUR_MB = 4 * MB;
    // 多字节字符跨在 4MB（按 UTF-8 字节）边界上；另有一个 emoji 跨在 JSZip 的 16K 码元切块边界上。
    const straddling = 'a'.repeat(FOUR_MB - 1) + '中' + 'b'.repeat(10) + '😀';
    const chunkEdge = 'x'.repeat(16 * 1024 - 1) + '😀👍🏽' + '小明的备份';

    it.each(['STORE', 'DEFLATE'] as const)('%s：文字与二进制逐字节一致，压缩包可由读取适配层读回', async compression => {
        const progress: Array<{ entries: number; bytes: number }> = [];
        const writer = await openBackupArchiveWriter({ onProgress: p => progress.push(p) });
        expect(writer.onDisk).toBe(true);
        const bytes = Uint8Array.from({ length: 2 * MB + 7 }, (_, i) => (i * 13 + (i >>> 8)) & 255);
        const blobBytes = randomBytes(MB + 3);

        await writer.add('spaces/a/messages.0.json', straddling, { compression });
        await writer.add('stores/中文路径.json', chunkEdge, { compression });
        await writer.add('shared/u8.bin', bytes, { compression });
        await writer.add('shared/blob.bin', new Blob([blobBytes]), { compression });
        await writer.add('empty.txt', '', { compression });
        const archive = await writer.close();

        expect(temp.files).toHaveLength(1);
        expect(archive.size).toBe(archive.blob.size);
        expect(archive.size).toBe(temp.persisted);
        const reader = await openBackupZip(archive.blob);
        expect(await reader.file('spaces/a/messages.0.json')!.async('string')).toBe(straddling);
        expect(await reader.file('stores/中文路径.json')!.async('string')).toBe(chunkEdge);
        expect(await reader.file('shared/u8.bin')!.async('uint8array')).toEqual(bytes);
        expect(Buffer.from(await reader.file('shared/blob.bin')!.async('uint8array')).equals(blobBytes)).toBe(true);
        expect(await reader.file('empty.txt')!.async('string')).toBe('');
        if (compression === 'DEFLATE') expect(reader.files['spaces/a/messages.0.json'].compressedSize).toBeLessThan(FOUR_MB / 10);
        else expect(reader.files['shared/u8.bin'].compressedSize).toBe(bytes.byteLength);

        expect(progress.map(p => p.entries)).toEqual([1, 2, 3, 4, 5, 5]);
        expect(progress.every((p, i) => !i || p.bytes >= progress[i - 1].bytes)).toBe(true);
        expect(progress.at(-1)!.bytes).toBe(archive.size);

        expect(temp.files[0].removed).toBe(false);
        await archive.dispose();
        expect(temp.files[0].removed).toBe(true);
    }, 60_000);
});

describe('写到一半出错', () => {
    it('输出报错：add 抛出原始错误，临时文件被删，之后不能再加入或关闭', async () => {
        temp.failAfterWrites = 3;
        const writer = await openBackupArchiveWriter();
        const failure = writer.add('big.bin', new Blob([randomBytes(2 * MB)]), { compression: 'STORE' });

        await expect(failure).rejects.toMatchObject({ name: 'QuotaExceededError', message: 'The quota has been exceeded.' });
        expect(temp.files[0].removed).toBe(true);
        await expect(writer.add('next.json', '{}')).rejects.toThrow('已失败');
        await expect(writer.close()).rejects.toThrow('已失败');
    }, 30_000);

    it('调用方自己出错时 abort 删掉临时文件', async () => {
        const writer = await openBackupArchiveWriter();
        await writer.add('a.json', '{}');
        await writer.abort();
        expect(temp.files[0].removed).toBe(true);
        await expect(writer.add('b.json', '{}')).rejects.toThrow('已失败');
    });
});

describe('降级判定', () => {
    const writeSmall = async () => {
        const writer = await openBackupArchiveWriter();
        await writer.add('user-spaces.json', '{"format":"sully-user-spaces","name":"小明😀"}');
        await writer.add('shared/x.bin', new Blob([new Uint8Array([1, 2, 3])]), { compression: 'STORE' });
        return { writer, archive: await writer.close() };
    };

    it('写内存超过 256 MiB 时整次失败，报错写明怎么做', async () => {
        temp.supported = false;
        const writer = await openBackupArchiveWriter();
        const chunk = new Uint8Array(8 * 1024 * 1024);
        let sent = 0;
        const source = new ReadableStream<Uint8Array>({ pull: controller => { if (sent++ > 40) controller.close(); else controller.enqueue(chunk); } });
        await expect(writer.add('shared/model.bin', source, { compression: 'STORE' })).rejects.toThrow(/256 MiB.*纯文字备份.*导出模型/);
        await writer.abort();
    }, 60_000);

    it('OPFS 不可用时写内存，结果可读，dispose 不出错', async () => {
        temp.supported = false;
        const { writer, archive } = await writeSmall();

        expect(writer.onDisk).toBe(false);
        expect(temp.files).toHaveLength(0);
        expect(archive.blob.type).toBe('application/zip');
        const reader = await openBackupZip(archive.blob);
        expect(JSON.parse(await reader.file('user-spaces.json')!.async('string')).name).toBe('小明😀');
        expect(Array.from(await reader.file('shared/x.bin')!.async('uint8array'))).toEqual([1, 2, 3]);
        await expect(archive.dispose()).resolves.toBeUndefined();
    });
});

it('重名条目报错，不影响继续写', async () => {
    const writer = await openBackupArchiveWriter();
    await writer.add('x.json', 'original');
    await expect(writer.add('x.json', 'overwritten')).rejects.toThrow('备份文件重复：x.json');
    await writer.add('y.json', 'next');
    const reader = await openBackupZip((await writer.close()).blob);
    expect(await reader.file('x.json')!.async('string')).toBe('original');
    expect(await reader.file('y.json')!.async('string')).toBe('next');
    await expect(writer.add('z.json', 'late')).rejects.toThrow('已写完');
});

/**
 * iOS / Safari 16.4、16.5 的 CompressionStream（WebKit 254021）：收尾时只交出前 16 KiB，剩下的丢掉，不报错。
 * Z_NO_FLUSH 的输出就是收尾之前已经交出的部分。
 */
class Safari164CompressionStream {
    readable: ReadableStream<Uint8Array>;
    writable: WritableStream<Uint8Array>;
    constructor() {
        const chunks: Uint8Array[] = [];
        const stream = new TransformStream<Uint8Array, Uint8Array>({
            transform(chunk) { chunks.push(chunk.slice()); },
            flush(controller) {
                const input = Buffer.concat(chunks);
                const before = gzipSync(input, { level: 5, finishFlush: constants.Z_NO_FLUSH }).length;
                controller.enqueue(new Uint8Array(gzipSync(input, { level: 5 }).subarray(0, before + 16 * 1024)));
            },
        });
        this.readable = stream.readable;
        this.writable = stream.writable;
    }
}

describe('系统压缩丢尾巴', () => {
    // WebKit 修复这个问题时用的样本：压缩后的最后一块超过 16 KiB。
    const sample = JSON.stringify(Array.from({ length: 10_000 }, (_, i) => i)).slice(0, 35_579);
    const native = globalThis.CompressionStream;
    beforeEach(() => configure({ CompressionStream: Safari164CompressionStream as unknown as typeof CompressionStream }));
    afterEach(() => configure({ CompressionStream: native }));

    it('样本确实会被旧系统截断', () => {
        const before = gzipSync(sample, { level: 5, finishFlush: constants.Z_NO_FLUSH }).length;
        expect(gzipSync(sample, { level: 5 }).length).toBeGreaterThan(before + 16 * 1024);
    });

    it('写包不经过系统压缩，内容完整', async () => {
        const writer = await openBackupArchiveWriter();
        await writer.add('spaces/default/assets.2.json', sample);
        await writer.add('spaces/default/messages.0.json', new Blob([sample]));
        const reader = await openBackupZip((await writer.close()).blob);
        expect(await reader.file('spaces/default/assets.2.json')!.async('string')).toBe(sample);
        expect(await reader.file('spaces/default/messages.0.json')!.async('string')).toBe(sample);
    });
});

describe('写完读回核对', () => {
    /** 找到这段内容，改掉它中间的一个字节，文件大小不变。 */
    const flipInside = (content: Uint8Array) => (bytes: Uint8Array<ArrayBuffer>) => {
        const at = Buffer.from(bytes.buffer).indexOf(content);
        expect(at).toBeGreaterThan(0);
        bytes[at + (content.length >> 1)] ^= 1;
    };

    it('不压缩的条目坏了一个字节：报错、写明是哪一项，删掉临时文件', async () => {
        const picture = randomBytes(300_000);
        temp.damage = flipInside(picture);
        const writer = await openBackupArchiveWriter();
        await writer.add('shared/picture.bin', picture, { compression: 'STORE' });
        const error = await writer.close().then(() => undefined, reason => reason);
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toContain('核对未通过');
        expect(error.cause.message).toContain('shared/picture.bin');
        expect(temp.files[0].removed).toBe(true);
    });

    it('压缩的条目坏了：同样报错', async () => {
        const writer = await openBackupArchiveWriter();
        await writer.add('a.json', randomBytes(200_000).toString('base64'));
        temp.damage = bytes => bytes.fill(0, 50_000, 50_100);
        await expect(writer.close()).rejects.toThrow('核对未通过');
    });

    it('写在内存里的也核对；核对期间报告进度，最后一次是全部读完', async () => {
        temp.supported = false;
        const seen: Array<[number, number]> = [];
        const writer = await openBackupArchiveWriter({ onVerify: (done, total) => seen.push([done, total]) });
        for (let i = 0; i < 5; i++) await writer.add(`${i}.bin`, randomBytes(MB), { compression: 'STORE' });
        const archive = await writer.close();
        expect(seen.length).toBeGreaterThan(1);
        expect(seen.every(([done, total], i) => total === archive.size && (!i || done >= seen[i - 1][0]))).toBe(true);
        expect(seen.at(-1)).toEqual([archive.size, archive.size]);
    });

    it('单个大条目读到一半取消：不等它读完', async () => {
        const controller = new AbortController();
        const seen: number[] = [];
        const writer = await openBackupArchiveWriter({ signal: controller.signal, onVerify: done => {
            seen.push(done);
            if (done > 2 * MB) controller.abort(new DOMException('已取消', 'AbortError'));
        } });
        await writer.add('model.bin', randomBytes(24 * MB), { compression: 'STORE' });
        await expect(writer.close()).rejects.toMatchObject({ name: 'AbortError' });
        expect(Math.max(...seen)).toBeLessThan(12 * MB);
        expect(temp.files[0].removed).toBe(true);
    });

    it('核对途中取消：抛出取消原因，删掉临时文件', async () => {
        const controller = new AbortController();
        const writer = await openBackupArchiveWriter({ signal: controller.signal, onVerify: () => controller.abort(new DOMException('已取消', 'AbortError')) });
        for (let i = 0; i < 3; i++) await writer.add(`${i}.bin`, randomBytes(MB), { compression: 'STORE' });
        await expect(writer.close()).rejects.toMatchObject({ name: 'AbortError' });
        expect(temp.files[0].removed).toBe(true);
    });
});
