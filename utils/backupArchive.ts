import { throwIfAborted } from './abortSignal';
import { openBackupArchiveWriter, type BackupArchiveWriter, type BackupArchiveFile, type NativeBackupFile, type NativeBackupFileTarget } from './backupArchiveWriter';
import type { ZipFileWriter } from './backupFormat';

type FileOptions = Parameters<ZipFileWriter['file']>[2];
type BlobOptions = Parameters<NonNullable<ZipFileWriter['fileBlob']>>[2];

// Keep the handle locked for the lifetime of the returned file (including overlapping exports).
const exportedFiles = typeof FinalizationRegistry === 'function'
    ? new FinalizationRegistry<() => Promise<void>>(dispose => { void dispose().catch(() => undefined); })
    : undefined;
const releaseFiles = new WeakMap<Blob, () => Promise<void>>();
let latestBrowserDownload: Blob | undefined;

/** Browsers expose no completion event for <a download>. Keep the last file
 * alive across Settings navigation, just as we keep the latest multi-space ZIP. */
export function retainBrowserBackupDownload(blob: Blob) {
    latestBrowserDownload = blob;
}
function downloadBlob(file: BackupArchiveFile): Blob {
    const blob = file.blob.slice(0, file.size, 'application/zip');
    exportedFiles?.register(blob, file.dispose, blob);
    releaseFiles.set(blob, file.dispose);
    return blob;
}

/** Native sharing and uploads know when they have finished using the file. */
export async function releaseBackupBlob(blob: Blob) {
    if (latestBrowserDownload === blob) latestBrowserDownload = undefined;
    const dispose = releaseFiles.get(blob);
    if (!dispose) return;
    exportedFiles?.unregister(blob);
    releaseFiles.delete(blob);
    await dispose();
}

/** Queue small entries and drain them to the archive in order. Large vector data
 * goes directly from IndexedDB to the output stream with backpressure. */
export function createBackupArchive(signal?: AbortSignal, nativeFile?: NativeBackupFileTarget) {
    const entries = new Map<string, { blob: Blob; options?: BlobOptions }>();
    let started = false;
    let queuedBytes = 0;
    let writer: BackupArchiveWriter<BackupArchiveFile | NativeBackupFile> | undefined;
    let draining: Promise<void> | undefined;
    let failure: { error: unknown } | undefined;
    let stopped = false;
    let onEntry: ((bytes: number) => void) | undefined;
    async function drain() {
        writer ??= await openBackupArchiveWriter({ limitMemoryFallback: true, signal, nativeFile });
        for (const [name, entry] of entries) {
            if (stopped) break;
            const bytes = await writer.add(name, entry.blob, entry.options);
            entry.options?.onWritten?.(bytes);
            entries.delete(name);
            queuedBytes -= entry.blob.size;
            onEntry?.(entry.blob.size);
        }
    }
    async function flush(): Promise<void> {
        while (entries.size && !stopped) {
            if (failure) throw failure.error;
            draining ??= drain().catch(error => { failure = { error }; throw error; }).finally(() => { draining = undefined; });
            await draining;
        }
        if (failure) throw failure.error;
    }
    async function abort() {
        stopped = true;
        await draining?.catch(() => {});
        entries.clear();
        queuedBytes = 0;
        await writer?.abort();
    }

    const fileBlob = (name: string, blob: Blob, options?: BlobOptions) => {
        throwIfAborted(signal);
        if (failure) throw failure.error;
        if (started || stopped) throw new Error('备份已开始压缩，不能继续添加文件');
        if (entries.has(name)) throw new Error(`备份文件重复：${name}`);
        queuedBytes += blob.size;
        entries.set(name, { blob, options });
        // Start encoding chat shards while the same IndexedDB snapshot reads
        // the following rows. The outstanding byte budget still applies.
        if (!draining && name.startsWith('stores/messages.')) void flush().catch(() => {});
    };
    const file: ZipFileWriter['file'] = (name, data, options) => {
        if (options?.base64 && typeof data === 'string') {
            // Decode in aligned 64 KiB pieces instead of materializing a complete
            // image as a binary string and a second Uint8Array at the same time.
            const pieces: Blob[] = [];
            for (let offset = 0; offset < data.length; offset += 65536) {
                const decoded = atob(data.slice(offset, offset + 65536));
                const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
                pieces.push(new Blob([bytes]));
            }
            fileBlob(name, new Blob(pieces), options);
        } else {
            fileBlob(name, new Blob([data as BlobPart]), options);
        }
    };

    async function generate(onProgress?: (metadata: { percent: number }) => void): Promise<Blob | NativeBackupFile> {
        if (started) throw new Error('此备份已生成，不能重复压缩');
        started = true;
        try {
            const total = queuedBytes;
            let done = 0;
            onEntry = bytes => {
                done += bytes;
                onProgress?.({ percent: total ? 100 * done / total : 100 });
            };
            await flush();
            writer ??= await openBackupArchiveWriter({ limitMemoryFallback: true, signal, nativeFile });
            const file = await writer.close();
            // An in-flight file may still be in use by native sharing or cloud upload.
            // OPFS removes unlocked leftovers on next launch.
            onProgress?.({ percent: 100 });
            if (!('blob' in file)) return file;
            return writer.onDisk ? downloadBlob(file) : file.blob;
        } catch (error) {
            await abort();
            throw error;
        }
    }

    return {
        file,
        fileBlob,
        /** 写原生文件时，打包过程中也不建 OPFS 临时文件（见 backupStoreStreaming）。 */
        noTempFiles: !!nativeFile,
        async writeStoredStream(name: string, produce: (sink: WritableStreamDefaultWriter<Uint8Array>) => Promise<void>) {
            await flush();
            writer ??= await openBackupArchiveWriter({ limitMemoryFallback: true, signal, nativeFile });
            const channel = new TransformStream<Uint8Array, Uint8Array>();
            const sink = channel.writable.getWriter();
            const consume = writer.add(name, channel.readable, { compression: 'STORE' }).catch(error => {
                void channel.readable.cancel(error).catch(() => undefined);
                void sink.abort(error).catch(() => undefined);
                throw error;
            });
            const feed = (async () => {
                try { await produce(sink); await sink.close(); }
                catch (error) { await sink.abort(error).catch(() => undefined); throw error; }
            })();
            const [written, fed] = await Promise.allSettled([consume, feed]);
            if (written.status === 'rejected') throw written.reason;
            if (fed.status === 'rejected') throw fed.reason;
        },
        flush,
        abort,
        flushIfNeeded: () => {
            throwIfAborted(signal);
            return queuedBytes >= 4 * 1024 * 1024 ? flush() : undefined;
        },
        folder: (prefix: string) => ({
            file: (name: string, data: string | Uint8Array, options?: FileOptions) => file(`${prefix}/${name}`, data, options),
        }),
        async generateBlob(onProgress?: (metadata: { percent: number }) => void): Promise<Blob> {
            if (nativeFile) throw new Error('写原生文件的备份用 generateFile 收尾');
            return await generate(onProgress) as Blob;
        },
        /** 写原生文件时的收尾：文件已经在 Documents 里，交回路径和大小。 */
        async generateFile(onProgress?: (metadata: { percent: number }) => void): Promise<NativeBackupFile> {
            if (!nativeFile) throw new Error('未指定原生文件');
            return await generate(onProgress) as NativeBackupFile;
        },
    };
}
