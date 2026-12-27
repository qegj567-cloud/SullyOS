import { crc32 as nodeCrc32 } from 'node:zlib';
import { expect, it } from 'vitest';
import { crc32 } from './crc32';

it('各种长度和起始偏移都与标准 CRC-32 一致', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 2654435761) >>> 24);
    for (const length of [0, 1, 2, 3, 4, 5, 7, 8, 9, 4097, 69_990]) for (const start of [0, 1, 3]) {
        const part = bytes.subarray(start, start + length);
        expect(crc32(part)).toBe(nodeCrc32(part));
    }
    expect(crc32(new Uint8Array(64).fill(255))).toBe(nodeCrc32(new Uint8Array(64).fill(255)));
});
