import type { VectorIndexEntry } from './backupFormat';

const byteBudget = 4 * 1024 * 1024;

/** The v3 index is a JSON array. Parse complete objects in batches, including escaped
 * quotes, nested metadata and objects crossing UTF-8 chunk boundaries. */
async function* indexPages(file: Blob) {
    const { createSurrogatePairRepair } = await import('./backupZipReader');
    const repair = createSurrogatePairRepair();
    const decoder = new TextDecoder();
    let state: 'open' | 'first' | 'next' | 'comma' | 'end' = 'open';
    let depth = 0, quoted = false, escaped = false, partial = '';
    let objects: string[] = [];
    function* consume(text: string): Generator<VectorIndexEntry[]> {
        let start = depth ? 0 : -1;
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            if (depth) {
                if (quoted) {
                    if (escaped) escaped = false;
                    else if (ch === '\\') escaped = true;
                    else if (ch === '"') quoted = false;
                } else if (ch === '"') quoted = true;
                else if (ch === '{') depth++;
                else if (ch === '}' && --depth === 0) {
                    objects.push(partial + text.slice(start, i + 1));
                    partial = ''; start = -1; state = 'comma';
                    if (objects.length === 1024) {
                        yield JSON.parse('[' + objects.join(',') + ']');
                        objects = [];
                    }
                }
                continue;
            }
            if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t') continue;
            if (state === 'open' && ch === '[') state = 'first';
            else if ((state === 'first' || state === 'next') && ch === '{') { start = i; depth = 1; }
            else if (state === 'comma' && ch === ',') state = 'next';
            else if ((state === 'first' || state === 'comma') && ch === ']') state = 'end';
            else throw new Error('备份向量索引 JSON 格式错误');
        }
        if (start >= 0) partial += text.slice(start);
    }
    let lastYield = performance.now();
    // Blob.stream() chooses its own chunk size. Bound both the decoded string and
    // the time spent handling already-buffered pages before returning to the UI.
    const textBlock = 256 * 1024;
    for (let offset = 0; offset < file.size; offset += textBlock) {
        const bytes = new Uint8Array(await file.slice(offset, offset + textBlock).arrayBuffer());
        let text = '';
        repair.write(bytes, part => { text += decoder.decode(part, { stream: true }); });
        for (const page of consume(text)) {
            yield page;
            if (performance.now() - lastYield >= 16) {
                await new Promise(resolve => setTimeout(resolve, 0));
                lastYield = performance.now();
            }
        }
    }
    let tail = '';
    repair.end(part => { tail += decoder.decode(part, { stream: true }); });
    yield* consume(tail + decoder.decode());
    if (depth || (state as string) !== 'end') throw new Error('备份向量索引不完整');
    if (objects.length) yield JSON.parse('[' + objects.join(',') + ']') as VectorIndexEntry[];
}

type VectorManifest = { count: number; byteLength: number };

async function* vectorRanges(index: Blob, binary: Blob, meta: VectorManifest) {
    if (binary.size !== meta.byteLength) throw new Error('向量 bin 字节数与 manifest 不符');
    let count = 0;
    for await (const entries of indexPages(index)) {
        for (let start = 0; start < entries.length;) {
            const offset = entries[start].byteOffset;
            let end = offset;
            let next = start;
            for (; next < entries.length; next++) {
                const e = entries[next];
                if (![e.byteOffset, e.byteLength, e.dimensions].every(n => Number.isSafeInteger(n) && n >= 0)
                    || !e.memoryId || typeof e.memoryId !== 'string' || e.byteLength !== e.dimensions * 4
                    || e.byteOffset + e.byteLength > binary.size) throw new Error('备份向量索引的编号、维度或偏移非法');
                if (next !== start && (e.byteOffset !== end || end + e.byteLength - offset > byteBudget)) break;
                end = e.byteOffset + e.byteLength;
            }
            yield { entries: entries.slice(start, next), offset, end };
            count += next - start;
            start = next;
        }
    }
    if (count !== meta.count) throw new Error('向量条数与 manifest 不符');
}

/** pagedBlob has already checked the ZIP entry CRC. Preflight only needs index
 * bounds and counts, without reading the same multi-gigabyte file a second time. */
export async function validateVectorPages(index: Blob, binary: Blob, meta: VectorManifest) {
    let sorted = true, previous: string | undefined;
    for await (const { entries } of vectorRanges(index, binary, meta)) {
        if (!sorted) continue;
        for (const entry of entries) {
            if (previous !== undefined && entry.memoryId <= previous) { sorted = false; break; }
            previous = entry.memoryId;
        }
    }
    return sorted;
}

export async function* readVectorPages(index: Blob, binary: Blob, meta: VectorManifest) {
    for await (const { entries, offset, end } of vectorRanges(index, binary, meta)) {
        const bytes = new Uint8Array(await binary.slice(offset, end).arrayBuffer());
        if (bytes.length !== end - offset) throw new Error('备份向量读取不完整');
        yield entries.map(e => ({
            memoryId: e.memoryId, charId: e.charId, dimensions: e.dimensions, model: e.model,
            vector: bytes.slice(e.byteOffset - offset, e.byteOffset + e.byteLength - offset),
        }));
    }
}
