// 备份压缩包的流式写入：打开 → 一项一项顺序加入 → 关闭。每项交给 zip.js 压完写出就释放，不攒到最后；
// 输出直接写进 OPFS 临时文件，不可用时退回内存里的 Blob 片段。设计见 docs/backup-pipeline.md「写入：顺序写进临时文件」。
// 写完先整份读回核对（backupArchiveVerify.ts），通过了才交给调用方。
// 调用方给了 nativeFile 时改写 App 的 Documents 目录（iOS 自动备份，见 docs/auto-backup.md）。
import { createBackupTempFile, isBackupTempFileSupported, type BackupTempFile } from './backupTempFile';
import { Capacitor } from '@capacitor/core';
import type { ReadArchiveRange } from './backupArchiveVerify';
import { DEVICE } from './platformWording';

export type BackupArchiveEntryData = string | Uint8Array | Blob | ReadableStream<Uint8Array>;

export interface BackupArchiveEntryOptions {
    /** STORE 不压缩，默认 DEFLATE。 */
    compression?: 'STORE' | 'DEFLATE';
}

export interface BackupArchiveProgress {
    /** 已写完的条目数 */
    entries: number;
    /** 已写出的压缩包字节数 */
    bytes: number;
}

/** 写完的压缩包。blob 是磁盘上临时文件的 File，或降级时内存里的 Blob。用完必须 dispose。 */
export interface BackupArchiveFile {
    blob: Blob;
    size: number;
    /** 删临时文件、放锁；内存降级时什么都不做。可重复调用。 */
    dispose(): Promise<void>;
}

/** 写进 App 的 Documents 目录（@capacitor/filesystem）。path 相对 Documents，写的过程中先叫 `<path>.partial`。 */
export interface NativeBackupFileTarget {
    path: string;
}

/** 写好的原生文件。它就留在 Documents 里，没有要释放的临时文件，也不给 Blob。 */
export interface NativeBackupFile {
    path: string;
    size: number;
}

export interface BackupArchiveWriter<F = BackupArchiveFile> {
    /** 这次写的是磁盘（OPFS 临时文件或原生文件，true）还是内存（false），打开时定下，之后不变。 */
    readonly onDisk: boolean;
    /** 加入一项，写完才返回实际写入的内容字节数（压缩前）。上一项没返回前不能加下一项；重名报错。写出失败时整次作废并删掉临时文件。 */
    add(name: string, data: BackupArchiveEntryData, options?: BackupArchiveEntryOptions): Promise<number>;
    /** 写末尾目录、关流、读回核对，通过后交回文件；核对不过就报错并删掉这一份。之后不能再加入。 */
    close(): Promise<F>;
    /** 调用方自己中途出错时收场：作废这次写入、删掉临时文件。已关闭后调用无效（用 dispose）。 */
    abort(): Promise<void>;
}

export interface OpenBackupArchiveWriterOptions {
    signal?: AbortSignal;
    onProgress?: (progress: BackupArchiveProgress) => void;
    /** 收尾时读回核对的进度，按字节算。 */
    onVerify?: (done: number, total: number) => void;
    /** 给了就写原生文件，不碰 OPFS（连能力探测也不做：iOS 上每次 OPFS 写入都会在 tmp 留一份同样大的文件）。 */
    nativeFile?: NativeBackupFileTarget;
}

/** 写内存时整份备份的大小上限，超过就整次失败。 */
const MEMORY_FALLBACK_LIMIT = 256 * 1024 * 1024;
/** 内存降级时的输出片段大小。 */
const OUTPUT_PART_BYTES = 1024 * 1024;

/** 与压缩 Worker 之间每次交换的字节数。每块都要一来一回，zip.js 默认的 64 KiB 会让大条目把时间花在等消息上。 */
const CODEC_CHUNK_BYTES = 128 * 1024;

/** 原生文件每次追加的大小。追加要把字节转成 base64 过桥，一块越大，桥上同时压着的字符串越大。 */
export const NATIVE_APPEND_BYTES = 1024 * 1024;
/** 每追加这么多块让出一次主线程。 */
const NATIVE_YIELD_EVERY = 8;

/** 字节转 base64：有原生 toBase64 就用它，否则交给 FileReader。不手写 btoa 循环（大块会拼出巨大的中间字符串）。 */
async function bytesToBase64(bytes: Uint8Array): Promise<string> {
    const native = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
    if (typeof native === 'function') return native.call(bytes);
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            const url = String(reader.result);
            resolve(url.slice(url.indexOf(',') + 1));
        };
        reader.onerror = () => reject(reader.error ?? new Error('读取备份数据失败'));
        reader.readAsDataURL(new Blob([bytes as BlobPart]));
    });
}

/**
 * 原生文件的输出流：攒满 1 MiB 追加一次，等这次追加返回才收下一块，所以桥上最多只有一块在途。
 * 第一块用 writeFile 建文件（连带建目录），之后都是 appendFile。
 */
async function openNativeFileSink(target: NativeBackupFileTarget) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const partial = `${target.path}.partial`;
    const block = new Uint8Array(NATIVE_APPEND_BYTES);
    let used = 0;
    let appended = 0;
    let started = false;
    let inflight: Promise<void> = Promise.resolve();
    let removed = false;
    const writeBlock = async () => {
        if (removed) throw new Error('本次备份写入已中止');
        if (!used) return;
        const data = await bytesToBase64(block.subarray(0, used));
        used = 0;
        inflight = started
            ? Filesystem.appendFile({ path: partial, data, directory: Directory.Documents })
            : Filesystem.writeFile({ path: partial, data, directory: Directory.Documents, recursive: true }).then(() => undefined);
        started = true;
        await inflight;
        if (++appended % NATIVE_YIELD_EVERY === 0) await new Promise(resolve => setTimeout(resolve, 0));
    };
    return {
        partial,
        async write(chunk: Uint8Array) {
            for (let offset = 0; offset < chunk.length;) {
                const length = Math.min(block.length - used, chunk.length - offset);
                block.set(chunk.subarray(offset, offset + length), used);
                offset += length;
                used += length;
                if (used === block.length) await writeBlock();
            }
        },
        flush: writeBlock,
        /** 核对磁盘上的大小和内容，都对上了才改成正式文件名。 */
        async commit(expected: number, verify: (size: number, read: ReadArchiveRange) => Promise<void>): Promise<NativeBackupFile> {
            const { size, uri } = await Filesystem.stat({ path: partial, directory: Directory.Documents });
            if (size !== expected) throw new Error(`写出的备份大小不符（应为 ${expected} 字节，实际 ${size} 字节）。`);
            // 经 Capacitor 的本地文件地址按范围读，不走插件桥：Filesystem.readFile 只能把整个文件转成 base64 一次交回。
            const url = Capacitor.convertFileSrc(uri);
            await verify(size, async (offset, length) => {
                const response = await fetch(url, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
                if (response.status !== 206) throw new Error(`读回备份文件失败（${response.status}）`);
                return new Uint8Array(await response.arrayBuffer());
            });
            await Filesystem.rename({ from: partial, to: target.path, directory: Directory.Documents, toDirectory: Directory.Documents });
            return { path: target.path, size };
        },
        /** 等在途的那次追加落地再删，免得删完它又把文件建回来。 */
        async remove() {
            removed = true;
            await inflight.catch(() => undefined);
            used = 0;
            await Filesystem.deleteFile({ path: partial, directory: Directory.Documents }).catch(() => undefined);
        },
    };
}

/**
 * 归档仍是一项一项写，这里让读取端不用干等：add 等上一项写完就返回，这一项在后台压缩写出，读取端接着准备下一项。
 * 内存里最多是正在写的一项加正在准备的一项。写出失败在下一次 add 或 settle 时抛出；中止归档或收尾之前必须先 settle。
 */
export function overlapArchiveWrites(zip: Pick<BackupArchiveWriter<unknown>, 'add'>) {
    let writing: Promise<void> = Promise.resolve();
    return {
        async add(name: string, data: BackupArchiveEntryData, options?: BackupArchiveEntryOptions, onWritten?: (bytes: number) => void): Promise<void> {
            await writing;
            writing = zip.add(name, data, options).then(onWritten);
            writing.catch(() => undefined); // 留到下一次 add 或 settle 再抛，这里只防未处理的拒绝
        },
        settle: () => writing,
    };
}
export type OverlappedArchiveWrites = ReturnType<typeof overlapArchiveWrites>;

export function openBackupArchiveWriter(options: OpenBackupArchiveWriterOptions & { nativeFile: NativeBackupFileTarget }): Promise<BackupArchiveWriter<NativeBackupFile>>;
export function openBackupArchiveWriter(options?: OpenBackupArchiveWriterOptions & { nativeFile?: undefined }): Promise<BackupArchiveWriter>;
export function openBackupArchiveWriter(options?: OpenBackupArchiveWriterOptions): Promise<BackupArchiveWriter<BackupArchiveFile | NativeBackupFile>>;
export async function openBackupArchiveWriter(options: OpenBackupArchiveWriterOptions = {}): Promise<BackupArchiveWriter<BackupArchiveFile | NativeBackupFile>> {
    const { onProgress } = options;
    const { ZipWriter, BlobReader, Uint8ArrayReader, configure } = await import('@zip.js/zip.js');
    const { verifyBackupArchive } = await import('./backupArchiveVerify');
    // Worker 随应用打包，离线也能使用。压缩用的 WASM 已内嵌在 zip.js 里，不另给地址：
    // 单独的文件一旦加载失败，zip.js 会不作声地改用系统压缩。
    const { default: workerURI } = await import('@zip.js/zip.js/dist/zip-web-worker.js?url');
    configure({ workerURI, chunkSize: CODEC_CHUNK_BYTES });

    // 磁盘真放不下，由写入时的配额错误报出（见 docs/backup-pipeline.md「平台事实」）。
    const native = options.nativeFile ? await openNativeFileSink(options.nativeFile) : undefined;
    const onDisk = !!native || await isBackupTempFileSupported();

    let written = 0;
    let temp: BackupTempFile | undefined;
    let output: WritableStream<Uint8Array<ArrayBuffer>>;
    let finishDiskEntry: (() => Promise<void>) | undefined;
    let parts: Blob[] = [];
    let pending: Uint8Array[] = [];
    let pendingBytes = 0;
    const flush = () => {
        if (pendingBytes) parts.push(new Blob(pending as BlobPart[]));
        pending = [];
        pendingBytes = 0;
    };

    if (native) {
        // 不像 OPFS 那样每项写完就补写半块：小条目多，攒满 1 MiB 再追加，桥上来回少得多。
        output = new WritableStream<Uint8Array<ArrayBuffer>>({
            async write(chunk) {
                await native.write(chunk);
                written += chunk.byteLength;
            },
            close: () => native.flush(),
        });
    } else if (onDisk) {
        temp = await createBackupTempFile('export');
        let sink: WritableStreamDefaultWriter<BufferSource | Blob>;
        try {
            sink = (await temp.openWritable()).getWriter();
        } catch (error) {
            await temp.remove().catch(() => undefined);
            throw error;
        }
        // 等这块落盘才算写完：zip.js 等 write 返回才送下一块，内存里只有在途的几块。
        // Coalesce headers and small codec chunks, keeping at most one disk write in flight.
        const block = new Uint8Array(512 * 1024);
        let used = 0;
        finishDiskEntry = async () => {
            if (!used) return;
            await sink.write(block.subarray(0, used));
            used = 0;
        };
        output = new WritableStream<Uint8Array<ArrayBuffer>>({
            async write(chunk) {
                for (let offset = 0; offset < chunk.length;) {
                    const length = Math.min(block.length - used, chunk.length - offset);
                    block.set(chunk.subarray(offset, offset + length), used);
                    offset += length;
                    used += length;
                    if (used === block.length) {
                        await sink.write(block);
                        used = 0;
                    }
                }
                written += chunk.byteLength;
            },
            async close() {
                await finishDiskEntry!();
                await sink.close();
            },
            abort: reason => sink.abort(reason),
        });
    } else {
        output = new WritableStream<Uint8Array<ArrayBuffer>>({
            write(chunk) {
                written += chunk.byteLength;
                if (written > MEMORY_FALLBACK_LIMIT) throw new Error(`当前${DEVICE}无法使用磁盘临时文件，不能生成超过 256 MiB 的备份。可改用「纯文字备份」，并在「视频模型 · 单独备份」中导出模型；升级系统后可生成完整备份。`);
                for (let offset = 0; offset < chunk.byteLength;) {
                    const length = Math.min(OUTPUT_PART_BYTES - pendingBytes, chunk.byteLength - offset);
                    // 压缩库可能复用输出缓冲，留下的必须是自己的一份。
                    pending.push(chunk.slice(offset, offset + length));
                    pendingBytes += length;
                    offset += length;
                    if (pendingBytes === OUTPUT_PART_BYTES) flush();
                }
            },
        });
    }

    // bufferedWrite 关着、条目又是一项一项加，zip.js 才直接写进 output 并遵守背压；
    // 开缓冲或并发加入时它会改走一个没有上限的内存缓冲。
    // 不用系统的 CompressionStream：iOS / Safari 16.4、16.5 的会丢掉收尾超过 16 KiB 的部分，不报错
    //（WebKit 254021，见 docs/backup-pipeline.md「平台事实」）。级别 1 的速度与系统压缩相近，文字约多占一成以内。
    const zip = new ZipWriter(output, { useWebWorkers: typeof Worker !== 'undefined', bufferedWrite: false, useCompressionStream: false, level: 1 });
    const names = new Set<string>();
    const encoder = new TextEncoder();
    const verify = (size: number, read: ReadArchiveRange) => verifyBackupArchive({ size, read, count: entries, signal: options.signal, onProgress: options.onVerify });
    let state: 'open' | 'busy' | 'closed' | 'failed' = 'open';
    let entries = 0;

    const fail = async () => {
        state = 'failed';
        parts = [];
        pending = [];
        pendingBytes = 0;
        await temp?.remove().catch(() => undefined);
        await native?.remove();
    };
    const assertOpen = () => {
        if (state === 'busy') throw new Error('上一项尚未写完，备份条目必须逐项加入');
        if (state === 'closed') throw new Error('备份已写完，不能继续添加文件');
        if (state === 'failed') throw new Error('本次备份写入已失败，不能继续添加文件');
    };

    return {
        onDisk,
        async add(name, data, entryOptions) {
            assertOpen();
            options.signal?.throwIfAborted();
            if (names.has(name)) throw new Error(`备份文件重复：${name}`);
            names.add(name);
            state = 'busy';
            // 文字先编码成字节：JSZip 那样按码元切块编码会把跨块的 emoji 写成两半（见「平台事实」）。
            // Blob 直接作数据源，由 zip.js 边读边压，不读成 ArrayBuffer。
            const reader = data instanceof ReadableStream ? data : data instanceof Blob
                ? new BlobReader(data)
                : new Uint8ArrayReader(typeof data === 'string' ? encoder.encode(data) : data);
            let bytes: number;
            try {
                bytes = (await zip.add(name, reader, { signal: options.signal, ...(entryOptions?.compression === 'STORE' && { level: 0 }) })).uncompressedSize;
                await finishDiskEntry?.();
            } catch (error) {
                await fail();
                throw error;
            }
            if (state !== 'busy') throw new Error('本次备份写入已中止');
            state = 'open';
            entries++;
            onProgress?.({ entries, bytes: written });
            return bytes;
        },
        async close() {
            assertOpen();
            state = 'busy';
            try {
                options.signal?.throwIfAborted();
                await zip.close(); // 写末尾目录并关掉 output；不关流 OPFS 不会提交内容
                options.signal?.throwIfAborted();
                if (native) {
                    const file = await native.commit(written, verify);
                    state = 'closed';
                    onProgress?.({ entries, bytes: written });
                    return file;
                }
                let blob: Blob;
                if (temp) {
                    blob = await temp.getFile();
                    // 以磁盘上的实际大小为准：Safari 写视图时出过多写数据的问题，只数写出的字节发现不了。
                    if (blob.size !== written) throw new Error(`写出的备份大小不符（应为 ${written} 字节，实际 ${blob.size} 字节）。`);
                } else {
                    flush();
                    blob = new Blob(parts, { type: 'application/zip' });
                    parts = [];
                }
                await verify(blob.size, async (offset, length) => new Uint8Array(await blob.slice(offset, offset + length).arrayBuffer()));
                state = 'closed';
                onProgress?.({ entries, bytes: written });
                const own = temp;
                return { blob, size: blob.size, dispose: async () => { await own?.remove(); } };
            } catch (error) {
                await fail();
                throw error;
            }
        },
        async abort() {
            if (state === 'closed' || state === 'failed') return;
            await fail();
        },
    };
}
