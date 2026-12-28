// @vitest-environment node
// 规范包：外壳是自己写的，app.js 沿用作者压好的数据。
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { inflateRawSync } from 'node:zlib';
import { canonicalPackage } from './canonical';
import { readCustomAppPackage } from '../../../utils/customApps/package';
import { customAppFingerprint } from '../../../utils/customApps/review';
import { PNG, crc32, manifest, rawEntries } from './testFixture';

type Bytes = Uint8Array<ArrayBuffer>;
const CODE = `\uFEFF// 中文注释 \u{1F600}\n${'sully.storage.get("k");\n'.repeat(200)}`;

/** 作者用各种工具压的 zip：级别、先后不同，还带着多余的文件和注释。 */
async function authorZip(level: number, code = CODE): Promise<Bytes> {
    const zip = new JSZip();
    zip.file('说明.txt', '不进规范包');
    zip.file('icon.png', PNG);
    zip.file('app.js', new TextEncoder().encode(code));
    zip.file('manifest.json', JSON.stringify(manifest));
    return await zip.generateAsync({ type: 'uint8array', comment: '注释', ...(level ? { compression: 'DEFLATE', compressionOptions: { level } } : {}) }) as Bytes;
}

/** app.js 在 zip 里压着的数据，和它在文件中的位置。 */
function packedCode(zip: Uint8Array) {
    const buf = Buffer.from(zip);
    let at = buf.readUInt32LE(buf.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')) + 16);
    while (buf.toString('latin1', at + 46, at + 46 + buf.readUInt16LE(at + 28)) !== 'app.js') {
        at += 46 + buf.readUInt16LE(at + 28) + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    }
    const local = buf.readUInt32LE(at + 42);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    return { method: buf.readUInt16LE(at + 10), data: buf.subarray(start, start + buf.readUInt32LE(at + 20)) };
}

/** 手工拼的包：app.js 的压缩数据照给的写。size 是声明的原大小。 */
function zipWithCode(data: Uint8Array, size: number): Bytes {
    const body = Buffer.from(JSON.stringify(manifest));
    const files = [
        { name: 'manifest.json', method: 0, data: body, size: body.length, crc: crc32(body) },
        { name: 'app.js', method: 8, data: Buffer.from(data), size, crc: 0 },
    ];
    const [locals, centrals]: [Buffer[], Buffer[]] = [[], []];
    let offset = 0;
    for (const file of files) {
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0);
        common.writeUInt16LE(file.method, 4);
        common.writeUInt32LE(file.crc, 10);
        common.writeUInt32LE(file.data.length, 14);
        common.writeUInt32LE(file.size, 18);
        common.writeUInt16LE(file.name.length, 22);
        const tail = Buffer.alloc(14);
        tail.writeUInt32LE(offset, 10);
        const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, Buffer.from(file.name), file.data]);
        centrals.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, tail, Buffer.from(file.name)]));
        locals.push(local);
        offset += local.length;
    }
    const end = Buffer.alloc(18);
    end.writeUInt16LE(2, 4);
    end.writeUInt16LE(2, 6);
    end.writeUInt32LE(Buffer.concat(centrals).length, 8);
    end.writeUInt32LE(offset, 12);
    return new Uint8Array(Buffer.concat([...locals, ...centrals, Buffer.from('PK\x05\x06', 'latin1'), end]));
}

describe('规范包', () => {
    it.each([['只存不压', 0], ['压得最松', 1], ['压得最紧', 9]])('作者的 zip %s：沿用压好的那段数据，外壳只有三个条目，读回来内容和指纹不变', async (_name, level) => {
        const zip = await authorZip(level);
        const { packed, pkg } = await canonicalPackage(zip);
        expect(packedCode(packed)).toEqual(packedCode(zip));
        expect(rawEntries(packed).map(([name]) => name)).toEqual(['manifest.json', 'app.js', 'icon.png']);

        const original = await readCustomAppPackage(new Blob([zip]));
        expect(pkg).toEqual(original);
        const again = await readCustomAppPackage(new Blob([packed]));
        expect(await customAppFingerprint(again)).toBe(await customAppFingerprint(original));
        // 各条目的 CRC 由这里重新算，和内容对得上
        await expect(JSZip.loadAsync(packed, { checkCRC32: true })).resolves.toBeDefined();
        // 提交超时后重试，读到的已经是规范包：再打一次字节不变，对得上锁定的哈希
        expect((await canonicalPackage(packed)).packed).toEqual(packed);
    });

    it('app.js 的压缩数据被截断，或末尾夹带别的内容：拒掉', async () => {
        const { data } = packedCode(await authorZip(6));
        const size = inflateRawSync(data).length;
        expect((await canonicalPackage(zipWithCode(data, size))).pkg.code).toBe(CODE.slice(1));
        for (const bad of [data.subarray(0, -4), Buffer.concat([data, Buffer.from('夹带的内容')])]) {
            await expect(canonicalPackage(zipWithCode(bad, size))).rejects.toThrow('app.js 解压失败，包可能已经损坏');
        }
    });

    it('解压后超过上限的在中途停下，不看 zip 里声明的大小', async () => {
        const { data } = packedCode(await authorZip(9, ' '.repeat(21 * 1024 * 1024)));
        await expect(canonicalPackage(zipWithCode(data, 100))).rejects.toThrow('app.js 解压后超过 20 MB');
    });
});
