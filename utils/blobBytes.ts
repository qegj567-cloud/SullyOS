/**
 * 用户从系统选来的文件存库前先读成自己的字节。
 * 选来的 File 只是对外部文件的引用，部分安卓文件管理器给的 File 存进 IndexedDB 后 size 是 0，内容却能完整读出；
 * 按 size 判断的地方（备份索引、配额、显示的大小）都会出错。页面里生成的 Blob 大小可靠，原样返回。
 */
export async function ownBlobBytes(blob: Blob): Promise<Blob> {
    if (blob.size && !(typeof File !== 'undefined' && blob instanceof File)) return blob;
    let bytes: ArrayBuffer;
    try { bytes = await blob.arrayBuffer(); }
    catch (cause) { throw new Error('文件内容无法读取，请重新选择文件', { cause }); }
    return new Blob([bytes], { type: blob.type });
}

/**
 * 备份索引里记的大小与实际字节数是否相符。读包时 ZIP 条目自己的长度和 CRC 已经核对过，这里只防索引与文件对错号。
 * 索引记 0 而文件有内容，是导出时照抄了不准的 Blob.size，以实际内容为准。
 */
export const indexSizeMatches = (declared: number, actual: number): boolean => declared === actual || declared === 0;
