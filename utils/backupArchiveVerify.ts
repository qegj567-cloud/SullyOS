// 备份写完后读回核对：逐项解开、核对 CRC，全部读得出来才算写成。设计见 docs/backup-pipeline.md「写完读回核对」。
import { Reader, ZipReader } from '@zip.js/zip.js';

/** 按字节范围读写好的文件。 */
export type ReadArchiveRange = (offset: number, length: number) => Promise<Uint8Array>;

export interface VerifyBackupArchiveOptions {
    size: number;
    read: ReadArchiveRange;
    /** 写进去的条目数，一个不能多也不能少。 */
    count: number;
    signal?: AbortSignal;
    /** 每读一个窗口报一次，按文件里的位置算；单个很大的条目读到一半也会动。 */
    onProgress?: (done: number, total: number) => void;
}

/** 每次读这么多留在内存里。条目按写入顺序核对，几百张小图不必各自读一遍盘。 */
const WINDOW_BYTES = 1024 * 1024;

class WindowReader extends Reader<void> {
    private start = 0;
    private window: Uint8Array = new Uint8Array(0);

    /** 开始逐项核对后才设：读末尾目录不算进度。 */
    onRead?: (offset: number) => void;

    constructor(size: number, private readonly read: ReadArchiveRange) {
        super(undefined);
        this.size = size;
    }

    override async readUint8Array(offset: number, length: number): Promise<Uint8Array> {
        const wanted = Math.min(length, this.size - offset);
        if (offset < this.start || offset + wanted > this.start + this.window.length) {
            const bytes = Math.min(Math.max(wanted, WINDOW_BYTES), this.size - offset);
            const window = await this.read(offset, bytes);
            if (window.length !== bytes) throw new Error(`读回的长度不符（应为 ${bytes} 字节，实际 ${window.length} 字节）`);
            this.window = window;
            this.start = offset;
            this.onRead?.(offset);
        }
        // 交出独立的一份：zip.js 会把本地文件头一直挂在条目上，交视图会连带留住整个窗口。
        return this.window.slice(offset - this.start, offset - this.start + wanted);
    }
}

/** 核对不过时抛错，cause 写明是哪一项。取消时抛出取消原因。 */
export async function verifyBackupArchive({ size, read, count, signal, onProgress }: VerifyBackupArchiveOptions): Promise<void> {
    let current = '压缩包目录';
    try {
        // 压缩包这一层与恢复时用同一套解压。
        const source = new WindowReader(size, read);
        const zip = new ZipReader(source, { useWebWorkers: false, checkSignature: true, filenameEncoding: 'utf-8' });
        const entries = await zip.getEntries();
        if (entries.length !== count) throw new Error(`应有 ${count} 项，实际 ${entries.length} 项`);
        source.onRead = offset => onProgress?.(offset, size);
        for (const entry of entries) {
            signal?.throwIfAborted();
            current = entry.filename;
            if (entry.directory) continue;
            await entry.getData(new WritableStream<Uint8Array>({ write() { /* 只核对，不留内容 */ } }), { signal });
        }
        signal?.throwIfAborted();
        await zip.close();
        onProgress?.(size, size);
    } catch (error) {
        signal?.throwIfAborted();
        // 读文件本身失败、内存不足不是写坏了，原样抛出（与 backupZipReader.ts 一致）。
        if (error instanceof DOMException || error instanceof RangeError) throw error;
        const detail = error instanceof Error ? error.message : String(error);
        throw new Error('写出的文件核对未通过，请重试。', { cause: new Error(`${current}：${detail}`, { cause: error }) });
    }
}
