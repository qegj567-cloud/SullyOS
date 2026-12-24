const READ_CHUNK_BYTES = 8 * 1024 * 1024;

/**
 * 用户从系统选来的文件存库前读成自己的一份，大小以读到的字节数为准。
 * 安卓模拟器实测（Chrome、WebView 158）：来源晚一步才给出大小时 File.size 是 0，直接入库会存成空文件；来源不提供大小时，
 * 用流读会提前结束且不报错，存下截断的文件，arrayBuffer 则明确报错。所以用 arrayBuffer：知道大小时逐段读、逐段核对长度，
 * 模型和音频不必整份放进脚本内存；大小是 0 时不知道有多长，只能整份读。
 * 库里已有的 Blob 不经过这里，导出仍用流读：逐块写进归档，不必整份读进内存；曾有大小记为 0、用流能读出完整内容的旧附件，成因没有复现，保持能读出的做法。
 */
export async function ownBlobBytes(blob: Blob): Promise<Blob> {
    if (!(typeof File !== 'undefined' && blob instanceof File)) return blob;
    try {
        const { size, type } = blob;
        if (!size) return new Blob([await blob.arrayBuffer()], { type });
        const parts: Blob[] = [];
        for (let start = 0; start < size; start += READ_CHUNK_BYTES) {
            const expected = Math.min(READ_CHUNK_BYTES, size - start), bytes = await blob.slice(start, start + expected).arrayBuffer();
            if (bytes.byteLength !== expected) throw new Error(`从 ${start} 起应读 ${expected} 字节，读到 ${bytes.byteLength} 字节`);
            parts.push(new Blob([bytes]));
        }
        return new Blob(parts, { type });
    } catch (cause) {
        // 内存或空间不足不是文件的问题，原样抛出
        const { name, message } = cause as { name?: string; message?: string };
        if (name === 'RangeError' || name === 'QuotaExceededError' || /memory|allocation/i.test(message ?? '')) throw cause;
        throw new Error('文件内容无法读取，请重新选择文件', { cause });
    }
}

/** 选入文件的入口用：读到 0 字节按读取失败处理。恢复备份和导出不走这里，旧的空记录照常进出。 */
export async function readPickedFile(file: File): Promise<Blob> {
    const blob = await ownBlobBytes(file);
    if (!blob.size) throw new Error('文件内容为空或无法读取，请重新选择文件');
    return blob;
}

/**
 * 备份索引里记的大小与实际字节数是否相符。读包时 ZIP 条目自己的长度和 CRC 已经核对过，这里只防索引与文件对错号。
 * 索引记 0 而文件有内容，是导出时照抄了不准的 Blob.size，以实际内容为准。
 */
export const indexSizeMatches = (declared: number, actual: number): boolean => declared === actual || declared === 0;
