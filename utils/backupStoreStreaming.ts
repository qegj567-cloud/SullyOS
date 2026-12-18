import { throwIfAborted } from './abortSignal';
import { DB } from './db';
import { createV2ArrayFieldWriter, VECTOR_BIN_FILE, VECTOR_INDEX_FILE, type ZipFileWriter } from './backupFormat';
import { ensureFloat32 } from './memoryPalace/db';
import { createBackupTempFile, isBackupTempFileSupported, type BackupTempFile } from './backupTempFile';
import { backupPageRowLimit } from './backupPageReader';
import type { BackupStoreScan } from './backupReadSnapshot';

type RowScan = (store: string, consume: (row: any) => unknown, acceptKey?: (key: IDBValidKey) => boolean) => Promise<void>;
const memoryLimit = 256 * 1024 * 1024;
const checkMemoryLimit = (size: number) => {
    if (size > memoryLimit) throw new Error('向量备份超过 256 MiB，需要可用的磁盘临时文件');
};

interface VectorZip extends Required<Pick<ZipFileWriter, 'fileBlob'>> {
    writeStoredStream?(name: string, produce: (sink: WritableStreamDefaultWriter<Uint8Array>) => Promise<void>): Promise<void>;
    flush?(): Promise<void>;
    /** 写原生文件的备份（iOS 自动备份）：不建 OPFS 临时文件，iOS 上每写一次都会在 tmp 留一份同样大的文件。 */
    noTempFiles?: boolean;
}

/** One read transaction. Stream raw bytes straight into the v3 ZIP, spooling only the index. */
export async function streamBackupVectors(zip: VectorZip, signal?: AbortSignal, scan: RowScan = DB.streamRawStoreData,
    onProgress?: (rows: number) => void) {
    // 向量字节能直接流进压缩包时就流；索引另存一份，能用 OPFS 就落临时文件，不能用就攒在内存（只有索引，每条约两百字节）。
    const streamBinary = !!zip.writeStoredStream && (!!zip.noTempFiles || await isBackupTempFileSupported());
    const disk = streamBinary && !zip.noTempFiles;
    const blocks: Blob[] = [], indexBlocks: Blob[] = [];
    let indexTemp: BackupTempFile | undefined;
    let indexSink: WritableStreamDefaultWriter<BufferSource | Blob> | undefined;
    let indexText: string[] = ['['];
    let indexSize = 0, count = 0, byteLength = 0;
    let lastProgress = performance.now();
    const writeIndex = async () => {
        if (!indexText.length) return;
        const block = new Blob([indexText.join('')]);
        indexText = [];
        indexSize += block.size;
        if (indexSink) await indexSink.write(block);
        else {
            checkMemoryLimit(indexSize + (streamBinary ? 0 : byteLength));
            indexBlocks.push(block);
        }
    };
    async function produce(binary?: WritableStreamDefaultWriter<Uint8Array>) {
        let buffer: Uint8Array<ArrayBuffer> | undefined;
        let used = 0;
        async function flush(bytes: Uint8Array<ArrayBuffer>[]) {
            for (const block of bytes) {
                if (binary) await binary.write(block);
                else blocks.push(new Blob([block]));
            }
            await writeIndex();
            if (onProgress && performance.now() - lastProgress >= 500) {
                onProgress(count);
                lastProgress = performance.now();
            }
        }
        await scan('memory_vectors', row => {
            throwIfAborted(signal);
            if (typeof row?.memoryId !== 'string' || !row.memoryId || !(row.vector instanceof Uint8Array
                || row.vector instanceof Float32Array || Array.isArray(row.vector))) throw new Error('记忆向量缺少编号或向量数据');
            const vector = row.vector instanceof Uint8Array ? row.vector : ensureFloat32(row.vector);
            const bytes = new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
            if (bytes.length % 4) throw new Error('记忆向量的字节数与 Float32 格式不符');
            indexText.push((count ? ',' : '') + JSON.stringify({
                memoryId: row.memoryId, charId: row.charId ?? '', dimensions: bytes.length / 4, model: row.model,
                byteOffset: byteLength, byteLength: bytes.length,
            }));
            byteLength += bytes.length;
            count++;
            if (!binary) checkMemoryLimit(indexSize + byteLength);
            const ready: Uint8Array<ArrayBuffer>[] = [];
            for (let offset = 0; offset < bytes.length;) {
                buffer ??= new Uint8Array(4 * 1024 * 1024);
                const length = Math.min(bytes.length - offset, buffer.length - used);
                buffer.set(bytes.subarray(offset, offset + length), used);
                used += length; offset += length;
                if (used === buffer.length) { ready.push(buffer); buffer = undefined; used = 0; }
            }
            if (ready.length || indexText.length >= 1024) return flush(ready);
        });
        indexText.push(']');
        await flush(buffer && used ? [buffer.subarray(0, used)] : []);
    }
    try {
        if (streamBinary) {
            if (disk) {
                indexTemp = await createBackupTempFile('export');
                indexSink = (await indexTemp.openWritable()).getWriter();
            }
            await zip.writeStoredStream!(VECTOR_BIN_FILE, produce);
            if (indexSink) {
                await indexSink.close();
                const index = await indexTemp!.getFile();
                if (index.size !== indexSize) throw new Error('向量索引临时文件写入不完整');
                zip.fileBlob(VECTOR_INDEX_FILE, index);
            } else {
                zip.fileBlob(VECTOR_INDEX_FILE, new Blob(indexBlocks));
            }
            await zip.flush!();
        } else {
            await produce();
            zip.fileBlob(VECTOR_BIN_FILE, new Blob(blocks), { compression: 'STORE' });
            zip.fileBlob(VECTOR_INDEX_FILE, new Blob(indexBlocks));
        }
        return { count, byteLength };
    } finally { await indexTemp?.remove(); }
}

/** One snapshot transaction per store, one record at a time. Transform must be
 * synchronous: waiting for external I/O inside an IDB cursor closes its tx.
 * Finished shards immediately leave the object heap through the Blob writer. */
export async function streamBackupArrayStore(
    zip: ZipFileWriter,
    storeName: string,
    field: string,
    options: {
        transform?: (item: any, index: number) => any;
        onSerialized?: (json: string) => void;
        scan?: BackupStoreScan;
        /** When retrying by primary key, exclude only IDs already omitted by transform. */
        acceptKey?: (key: IDBValidKey) => boolean;
    } = {},
): Promise<{ parts: number; count: number }> {
    const writer = createV2ArrayFieldWriter(zip, field, {
        limits: { maxLen: 4 * 1024 * 1024, maxItems: backupPageRowLimit(storeName, 500), hardMaxLen: 256 * 1024 * 1024 },
        onSerialized: options.onSerialized,
    });
    let index = 0;
    const scan: RowScan = options.scan ?? DB.streamRawStoreData;
    await scan(storeName, item => {
        writer.appendSync([options.transform ? options.transform(item, index++) : item]);
        return zip.flushIfNeeded?.();
    }, options.acceptKey);
    return writer.finish();
}
