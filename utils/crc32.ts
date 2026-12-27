/** Standard CRC-32 shared by PNG chunks and ZIP entries. */
const table = Int32Array.from({length: 256}, (_, n) => {
    for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
});
// 一次处理 8 字节：tables[k] 是一个字节后面再跟 k 个零字节的结果。备份里几 MB 的条目在主线程上核对，逐字节算会慢几倍。
const tables = [table];
for (let k = 1; k < 8; k++) tables.push(tables[k - 1].map(value => table[value & 255] ^ (value >>> 8)));
const [t0, t1, t2, t3, t4, t5, t6, t7] = tables;

export function crc32(bytes: Uint8Array): number {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let crc = -1, i = 0;
    for (const end = bytes.length - 7; i < end; i += 8) {
        const low = crc ^ view.getInt32(i, true), high = view.getInt32(i + 4, true);
        crc = t7[low & 255] ^ t6[low >>> 8 & 255] ^ t5[low >>> 16 & 255] ^ t4[low >>> 24]
            ^ t3[high & 255] ^ t2[high >>> 8 & 255] ^ t1[high >>> 16 & 255] ^ t0[high >>> 24];
    }
    for (; i < bytes.length; i++) crc = t0[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ -1) >>> 0;
}
