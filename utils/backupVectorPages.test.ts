import { expect, it, vi } from 'vitest';
import { readVectorPages, validateVectorPages } from './backupVectorPages';

it('streams UTF-8 IDs, escaped quotes, empty vectors and explicitly reordered byte ranges', async () => {
    const ids = Array.from({ length: 2101 }, (_, i) => `记忆}${i}😀"\\{`);
    const rows = ids.map((memoryId, i) => ({ memoryId, charId: '角色', dimensions: 1,
        byteOffset: (ids.length - i - 1) * 4, byteLength: 4, model: '模型' }));
    const bits = new Uint32Array(ids.length);
    bits.fill(0x7fc00001);
    rows.push({ memoryId: 'empty', charId: '', dimensions: 0, byteOffset: 0, byteLength: 0, model: '' });
    const values = [];
    for await (const page of readVectorPages(new Blob([JSON.stringify(rows)]), new Blob([bits]),
        { count: rows.length, byteLength: bits.byteLength })) values.push(...page);
    expect(values.map(v => v.memoryId)).toEqual([...ids, 'empty']);
    expect(values.slice(0, -1).every(v => new Uint32Array(v.vector.buffer)[0] === 0x7fc00001)).toBe(true);
    expect(values.at(-1)?.vector.length).toBe(0);
});

it('bounds each cached index read and gives the UI a turn when its time budget is spent', async () => {
    const ranges: number[] = [];
    class CachedIndex extends Blob {
        override slice(start?: number, end?: number) {
            const part = super.slice(start, end);
            ranges.push(part.size);
            return part;
        }
        override stream(): ReturnType<Blob['stream']> { throw new Error('Unbounded cached index stream'); }
    }
    const rows = Array.from({ length: 9000 }, (_, i) => ({ memoryId: `编号😀${i}`, dimensions: 0, byteLength: 0, byteOffset: 0 }));
    const index = new CachedIndex([JSON.stringify(rows)]);
    let elapsed = 0;
    const now = vi.spyOn(performance, 'now').mockImplementation(() => (elapsed += 17));
    const timer = vi.spyOn(globalThis, 'setTimeout');
    try {
        await validateVectorPages(index, new Blob(), { count: rows.length, byteLength: 0 });
        expect(timer.mock.calls.filter(([, delay]) => delay === 0).length).toBeGreaterThan(1);
    } finally {
        now.mockRestore();
        timer.mockRestore();
    }
    expect(ranges.length).toBeGreaterThan(1);
    expect(Math.max(...ranges)).toBeLessThanOrEqual(256 * 1024);
    expect(ranges.reduce((sum, size) => sum + size, 0)).toBe(index.size);
});

it.each(['[{},]', '[', '[] null', '[{"memoryId":"out","byteOffset":0,"dimensions":1,"byteLength":4}]'])(
    'rejects a malformed index or invalid range before a restored page is committed', async text => {
        const read = async () => {
            for await (const _page of readVectorPages(new Blob([text]), new Blob([]), { count: 0, byteLength: 0 })) { /* validate */ }
        };
        await expect(read()).rejects.toThrow();
    });
