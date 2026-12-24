/**
 * 用户从系统选来的文件存库前换成自己的一份。
 * 部分安卓文件管理器给的 File 存进 IndexedDB 后 size 是 0，内容却能完整读出，按 size 判断的地方（备份索引、显示的大小）都会出错。
 * 不知道是选来时就不准还是存库时才丢的，所以凡是 File 都重建，不按 size 挑。重建用流，由浏览器存放，不把整份读进脚本内存。
 * 页面里生成的 Blob 大小可靠，原样返回。
 */
export async function ownBlobBytes(blob: Blob): Promise<Blob> {
    if (blob.size && !(typeof File !== 'undefined' && blob instanceof File)) return blob;
    try {
        if (typeof blob.stream !== 'function' || typeof Response === 'undefined') return new Blob([await blob.arrayBuffer()], { type: blob.type });
        return await new Response(blob.stream(), blob.type ? { headers: { 'Content-Type': blob.type } } : undefined).blob();
    } catch (cause) {
        // 内存或空间不足不是文件的问题，原样抛出
        const { name, message } = cause as { name?: string; message?: string };
        if (name === 'RangeError' || name === 'QuotaExceededError' || /memory|allocation/i.test(message ?? '')) throw cause;
        throw new Error('文件内容无法读取，请重新选择文件', { cause });
    }
}

/**
 * 备份索引里记的大小与实际字节数是否相符。读包时 ZIP 条目自己的长度和 CRC 已经核对过，这里只防索引与文件对错号。
 * 索引记 0 而文件有内容，是导出时照抄了不准的 Blob.size，以实际内容为准。
 */
export const indexSizeMatches = (declared: number, actual: number): boolean => declared === actual || declared === 0;
