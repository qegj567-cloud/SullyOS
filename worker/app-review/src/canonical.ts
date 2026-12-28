// 规范包：把作者送审的 zip 换上自己写的外壳。里面只有校验过的 manifest.json、app.js 和图标三个条目。
// app.js 沿用作者压好的那段数据，不重新压缩：压缩占处理一个包所用 CPU 的大半，而 Workers 免费版的 CPU 是会耗尽的短时额度。
// 防的是 zip 的目录有第二种读法（见 docs/custom-apps.md「审核后端」），那段压缩数据本身只有一种解法。
import type { JSZipObject } from 'jszip';
import { openCustomAppPackage } from '../../../utils/customApps/package';
import { iconFile, manifestBytes } from '../../../utils/customApps/packageExport';
import type { CustomAppPackage } from '../../../utils/customApps/types';

type Bytes = Uint8Array<ArrayBuffer>;
/** zip 里「只存不压」的编号。JSZip 另外只认 deflate，别的读包时就报错。 */
const STORE = 0;

/** 条目在原包里压着的数据。JSZip 运行时有，类型声明里没有；空文件它不留数据。 */
function rawEntry(entry: JSZipObject): { method: number; data: Uint8Array } {
    const { compressedContent, compression } = (entry as unknown as { _data: { compressedContent?: Uint8Array; compression?: { magic: string } } })._data;
    return compressedContent ? { method: compression!.magic.charCodeAt(0), data: compressedContent } : { method: STORE, data: new Uint8Array(0) };
}

/**
 * 用平台自带的解压读一个条目，比 JSZip 里的 JS 实现省 CPU。边解边数，超过上限就断开。
 * 它对截断的、末尾多出内容的数据都报错，所以沿用的那段数据里不会夹带别的东西。
 */
async function readEntry(entry: JSZipObject, maxBytes: number, tooLargeMessage: string): Promise<Uint8Array> {
    const { method, data } = rawEntry(entry);
    if (method === STORE) {
        if (data.byteLength > maxBytes) throw new Error(tooLargeMessage);
        return data;
    }
    const reader = new Blob([data as Bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { value, done } = await reader.read().catch(() => { throw new Error(`${entry.name} 解压失败，包可能已经损坏`); });
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new Error(tooLargeMessage);
        }
        chunks.push(value);
    }
    return joined(chunks, total);
}

function joined(chunks: Uint8Array[], total: number): Bytes {
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
}

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
});
function crc32(bytes: Uint8Array): number {
    let c = ~0;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return ~c >>> 0;
}

/** 2026-01-01 00:00 的 DOS 日期。写死，同样的内容才得到同样的字节：提交超时后用同一张凭单重试，要对得上锁定的哈希。 */
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

interface Entry { name: string; method: number; data: Uint8Array; content: Uint8Array }

/** 写一个最简单的 zip：没有扩展字段、注释和数据描述符，本地头和目录写的完全一致。文件名都是 ASCII。 */
function writeZip(entries: Entry[]): Bytes {
    const parts: Uint8Array[] = [];
    const directory: Uint8Array[] = [];
    let offset = 0;
    let directoryBytes = 0;
    for (const { name, method, data, content } of entries) {
        const nameBytes = new TextEncoder().encode(name);
        // 两处共用的 26 字节：版本、标志、压缩方式、时间、日期、CRC、压缩后和原来的大小、名字和扩展字段的长度
        const common = new DataView(new ArrayBuffer(26));
        common.setUint16(0, 20, true);
        common.setUint16(4, method, true);
        common.setUint16(8, DOS_DATE, true);
        common.setUint32(10, crc32(content), true);
        common.setUint32(14, data.byteLength, true);
        common.setUint32(18, content.byteLength, true);
        common.setUint16(22, nameBytes.byteLength, true);
        const header = new Uint8Array(common.buffer);
        const tail = new DataView(new ArrayBuffer(14));
        tail.setUint32(10, offset, true);
        const local = [new Uint8Array([0x50, 0x4b, 3, 4]), header, nameBytes, data];
        const central = [new Uint8Array([0x50, 0x4b, 1, 2, 20, 0]), header, new Uint8Array(tail.buffer), nameBytes];
        parts.push(...local);
        directory.push(...central);
        offset += local.reduce((sum, part) => sum + part.byteLength, 0);
        directoryBytes += central.reduce((sum, part) => sum + part.byteLength, 0);
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, directoryBytes, true);
    end.setUint32(16, offset, true);
    return joined([...parts, ...directory, new Uint8Array(end.buffer)], offset + directoryBytes + 22);
}

/** 读包、校验，并换上自己的外壳。不合规时抛出给用户看的中文错误，和 readCustomAppPackage 相同。 */
export async function canonicalPackage(zip: Bytes): Promise<{ packed: Bytes; pkg: CustomAppPackage }> {
    const { pkg, codeEntry, codeBytes } = await openCustomAppPackage(new Blob([zip]), readEntry);
    const stored = (name: string, bytes: Uint8Array): Entry => ({ name, method: STORE, data: bytes, content: bytes });
    const icon = iconFile(pkg.icon);
    const packed = writeZip([
        stored('manifest.json', manifestBytes(pkg.manifest)),
        { name: 'app.js', ...rawEntry(codeEntry), content: codeBytes },
        ...(icon ? [stored(icon.name, icon.bytes)] : []),
    ]);
    return { packed, pkg };
}
