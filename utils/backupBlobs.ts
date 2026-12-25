// 旧的单用户备份里图片的二进制（纯逻辑，不碰 React / DOM / IndexedDB，node 测试直接测）。
//
// v3 包：blobref 令牌原样留在 JSON 里，二进制是 blobs/<id>，blobs/index.json 记 id → { type, size }，
// 导入时按原 id 写回，令牌身份保住。v2 包：data: 图片抽成 assets/ 下的文件，JSON 里是路径，写库前换回来。
//
// collectBlobRefs 两种格式共用：从序列化后的文本里认令牌，嵌套在 JSON 字符串里的也逐字可见，不需要字段名单。

import { extractRefs, DEFAULT_PREFIX } from '@rei-standard/blob-store';
import { indexSizeMatches } from './blobBytes';
import { createDamagedPictureGuard, type ZipFileReader } from './backupFormat';

/** blob 旁路索引在 zip 里的固定文件名。v2 老包没有这个文件（读端以此区分，无需看版本号）。 */
export const BLOBS_INDEX_FILE = 'blobs/index.json';

/** 单个 blob 在 zip 里的条目路径。id 已被字符集校验约束，不会拼出越界路径。 */
export const blobEntryPath = (id: string) => `blobs/${id}`;

/** 与 SDK 令牌 id 的字符集一致（extractRefs / GC 的边界字符集）。 */
const ID_CHARSET = /^[A-Za-z0-9_]+$/;

export interface BackupBlobIndexEntry {
    id: string;
    /** Blob 的 mime（如 image/png）。可能为空串（存入时就没有 type），恢复时原样重建。 */
    type: string;
    /** 字节数。导入端校验 zip 条目实际字节数与它一致，抓截断的包。 */
    size: number;
}

/** 从一段已序列化的 JSON 文本里提取全部 blobref 令牌，去重收进 into。 */
export function collectBlobRefs(serialized: string, into: Set<string>): void {
    for (const ref of extractRefs(serialized)) into.add(ref);
}

/**
 * 读并校验 blobs/index.json。文件不存在返回 []（v2 老包 / 纯文字包）。
 * 所有校验（结构、字符集、声明的条目文件都在）在返回前完成——调用方拿到非空结果时
 * 可以放心开始写回，不会出现「校验到一半才发现缺文件」的半程状态。
 */
export async function readBlobsIndex(zip: ZipFileReader): Promise<BackupBlobIndexEntry[]> {
    const indexFile = zip.file(BLOBS_INDEX_FILE);
    if (!indexFile) return [];

    let parsed: unknown;
    const indexText = await indexFile.async('string'); // 读取放在 try 外面：读文件失败、内存不足原样抛出
    try {
        parsed = JSON.parse(indexText);
    } catch {
        throw new Error('损坏的备份包：blobs/index.json 解析失败，已中止导入（数据未改动）。');
    }
    if (!Array.isArray(parsed)) {
        throw new Error('损坏的备份包：blobs/index.json 不是数组，已中止导入（数据未改动）。');
    }

    for (const e of parsed as BackupBlobIndexEntry[]) {
        if (!e || typeof e.id !== 'string' || !ID_CHARSET.test(e.id)
            || typeof e.type !== 'string'
            || !Number.isSafeInteger(e.size) || e.size < 0) {
            throw new Error('损坏的备份包：blobs/index.json 含非法条目，已中止导入（数据未改动）。');
        }
        const file = zip.file(blobEntryPath(e.id));
        if (!file) {
            throw new Error(`损坏的备份包：索引声明了 blobs/${e.id}，但 zip 中缺少该文件，已中止导入（数据未改动）。`);
        }
        if (file.uncompressedSize !== undefined && !indexSizeMatches(e.size, file.uncompressedSize)) {
            throw new Error(`损坏的备份包：blobs/${e.id} 大小与索引不符，已中止导入（数据未改动）。`);
        }
    }
    return parsed as BackupBlobIndexEntry[];
}

/**
 * 把 blobs/* 逐个还原成带 mime 的 Blob，经 restore 按原令牌 id 写回宿主存储。
 * 单个条目在包里坏了（CRC 不符、解压失败）按缺图处理：不写回、报给 onDamaged、继续下一个，
 * 引用它的令牌在恢复后渲染为空图——一张坏图不该挡住其余数据的恢复。每次遇到时会先确认
 * 备份文件本身还读得到（见 createDamagedPictureGuard），读不到就按读文件失败中止。
 * 其余失败（读文件失败、内存不足、写库失败）直接上抛，调用方应中止整个导入——此时主数据
 * （JSON 分片）尚未写库，已写回的部分 blob 只是暂时的孤儿，由孤儿 GC 收口，不构成数据损坏。
 * 字节数与索引声明不符视为包被截断，同样上抛。
 */
export async function restoreBlobsFromZip(
    zip: ZipFileReader,
    entries: BackupBlobIndexEntry[],
    restore: (token: string, blob: Blob) => Promise<void>,
    opts: {
        restoreBatch?: (pictures: { id: string; blob: Blob }[]) => Promise<void>;
        onYield?: () => Promise<void>;
        onProgress?: (done: number, total: number, id: string) => void;
        onDamaged?: (entry: BackupBlobIndexEntry) => void;
    } = {},
): Promise<number> {
    let done = 0;
    let handled = 0;
    const skipDamaged = createDamagedPictureGuard(zip);
    async function read(entry: BackupBlobIndexEntry) {
        const file = zip.file(blobEntryPath(entry.id));
        if (!file) {
            // readBlobsIndex 已验过文件都在；走到这说明调用方传了未经校验的索引。
            throw new Error(`损坏的备份包：缺少 blobs/${entry.id}，已中止导入。`);
        }
        return file.async('uint8array');
    }
    for (let start = 0; start < entries.length;) {
        // Legacy adapters may have no ZIP directory sizes. Read those and large
        // files alone. A failed read always follows the ordered single-file path.
        let end = start;
        let byteTotal = 0;
        while (end < entries.length && end - start < 4) {
            const entry = entries[end];
            const size = zip.file(blobEntryPath(entry.id))?.uncompressedSize;
            if (size === undefined || size !== entry.size || byteTotal + size > 1024 * 1024) break;
            byteTotal += size;
            end++;
        }
        if (end === start) end++;
        const batch = entries.slice(start, end);
        const reads = await Promise.allSettled(batch.map(read));
        const asBlob = (bytes: Uint8Array, type: string) => {
            const part = bytes.buffer instanceof ArrayBuffer
                ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes.slice().buffer;
            return new Blob([part], { type: type || '' });
        };
        if (opts.restoreBatch && batch.length > 1 && reads.every((result, i) => result.status === 'fulfilled'
            && result.value.byteLength === batch[i].size && ID_CHARSET.test(batch[i].id))) {
            // Preserve normal single-entry validation and errors outside this fast path.
            await opts.restoreBatch(reads.map((result, i) => {
                if (result.status === 'rejected') throw result.reason;
                return { id: batch[i].id, blob: asBlob(result.value, batch[i].type) };
            }));
            done += batch.length;
            for (const entry of batch) {
                handled++;
                opts.onProgress?.(handled, entries.length, entry.id);
            }
            if (opts.onYield) await opts.onYield();
            start = end;
            continue;
        }
        for (const [i, entry] of batch.entries()) {
            handled++;
            const result = reads[i];
            const bytes = result.status === 'fulfilled' ? result.value : await skipDamaged<Uint8Array>(() => Promise.reject(result.reason));
            if (!bytes) {
                opts.onDamaged?.(entry);
                opts.onProgress?.(handled, entries.length, entry.id);
                continue;
            }
            if (!indexSizeMatches(entry.size, bytes.byteLength)) {
                throw new Error(
                    `损坏的备份包：blobs/${entry.id} 实际 ${bytes.byteLength} 字节、索引声明 ${entry.size} 字节，` +
                    '备份可能被截断，已中止导入。',
                );
            }
            await restore(DEFAULT_PREFIX + entry.id, asBlob(bytes, entry.type));
            done++;
            opts.onProgress?.(handled, entries.length, entry.id);
            if (opts.onYield) await opts.onYield();
        }
        start = end;
    }
    return done;
}

const estimateBase64Bytes = (base64: string) => {
    const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor(base64.length * 3 / 4) - padding);
};

/**
 * v1/v2 备份的图片是 zip 里的 assets/* 文件，JSON 里只留 `assets/<文件名>` 路径。
 * 就地把 root 里的这些路径换回 data URL。包里没有的文件保留原路径；包里坏了的也保留原路径并报给 onDamaged。
 * skipDamaged 传 createDamagedPictureGuard 的结果，一次恢复共用一个。
 */
// Called only for parsed JSON message pages. Blob references stay small on
// restore; legacy assets/ paths can expand into much larger base64 strings.
export function hasLegacyPicture(value: unknown): boolean {
    return legacyPictureBytes(value, () => undefined) > 0;
}

/** Upper bound for the UTF-16 data URLs added by hydration, including nested
 * references. Unknown lengths must be isolated, even when repeated. */
export function legacyPictureBytes(value: unknown, sizeOf: (path: string) => number | undefined): number {
    const expanded = (path: string) => 64 + 8 * Math.ceil((sizeOf(path) ?? Infinity) / 3);
    if (typeof value === 'string') return value.startsWith('assets/') ? expanded(value) : 0;
    if (!value || typeof value !== 'object') return 0;
    let bytes = 0;
    const pending: object[] = [value];
    while (pending.length) {
        const node = pending.pop()! as Record<string, unknown>;
        for (const key in node) {
            if (!Object.prototype.hasOwnProperty.call(node, key)) continue;
            const item = node[key];
            if (typeof item === 'string' && item.startsWith('assets/')) {
                bytes += expanded(item);
                if (!Number.isFinite(bytes)) return Infinity;
            }
            if (item && typeof item === 'object') pending.push(item);
        }
    }
    return bytes;
}

export function createRestoreImageCache() {
    const images = new Map<string, string>();
    let bytes = 0;
    const limit = 8 * 1024 * 1024;
    return {
        get: (name: string) => images.get(name),
        put(name: string, data: string) {
            const cost = data.length * 2;
            if (cost > limit || images.has(name)) return;
            while (bytes + cost > limit) {
                const first = images.entries().next().value;
                if (!first) break;
                images.delete(first[0]);
                bytes -= first[1].length * 2;
            }
            images.set(name, data);
            bytes += cost;
        },
    };
}

export async function restoreAssetFilesInPlace(
    zip: { file(name: string): { async(type: 'base64'): Promise<string>; uncompressedSize?: number; compressedSize?: number } | null },
    root: any,
    hooks: {
        cache?: ReturnType<typeof createRestoreImageCache>;
        skipDamaged: <T>(read: () => Promise<T>) => Promise<T | null>;
        /** 读每个文件之前：文件名、目录里记的大小、这次要处理的文件数 */
        onFile?: (filename: string, size: number | undefined, fileCount: number) => void;
        onRestored?: (filename: string, size: number, fileCount: number) => void;
        onDamaged?: (filename: string) => void;
        onYield?: () => Promise<void>;
    },
): Promise<void> {
    type Ref = { parent: any; key: string | number };
    const refsByFile = new Map<string, Ref[]>();
    const seen = new WeakSet<object>();
    const stack: any[] = [root];
    const visit = (parent: any, key: string | number) => {
        const v = parent[key];
        if (typeof v === 'string' && v.startsWith('assets/')) {
            const filename = v.slice('assets/'.length);
            const refs = refsByFile.get(filename) || [];
            refs.push({ parent, key });
            refsByFile.set(filename, refs);
        } else if (v && typeof v === 'object') {
            stack.push(v);
        }
    };
    while (stack.length) {
        const node = stack.pop();
        if (node === null || typeof node !== 'object') continue;
        if (seen.has(node)) continue;
        seen.add(node);
        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) visit(node, i);
        } else {
            for (const k in node) {
                if (Object.prototype.hasOwnProperty.call(node, k)) visit(node, k);
            }
        }
    }

    const fileCount = refsByFile.size;
    // The same per-group budget as blobs/. Settle all reads, then run the
    // damaged-picture guard in order so a lost file cannot become a skipped image.
    type Picture = { filename: string; refs: Ref[]; file: NonNullable<ReturnType<typeof zip.file>> };
    const group: Picture[] = [];
    let bytes = 0;
    async function flush() {
        const reads = await Promise.allSettled(group.map(async ({ file }) => file.async('base64')));
        for (const [i, { filename, refs }] of group.entries()) {
            const result = reads[i];
            const base64 = result.status === 'fulfilled' ? result.value
                : await hooks.skipDamaged<string>(() => Promise.reject(result.reason));
            if (base64 === null) {
                console.warn(`Failed to restore asset: assets/${filename}`);
                hooks.onDamaged?.(filename);
            } else {
                const ext = (filename.split('.').pop() || 'png').toLowerCase();
                const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
                    : ext === 'gif' ? 'image/gif'
                    : ext === 'webp' ? 'image/webp'
                    : 'image/png';
                const dataUri = `data:${mime};base64,${base64}`;
                hooks.cache?.put(filename, dataUri);
                for (const ref of refs) ref.parent[ref.key] = dataUri;
                hooks.onRestored?.(filename, estimateBase64Bytes(base64), fileCount);
            }
        }
        bytes = 0;
        group.length = 0;
        if (hooks.onYield) await hooks.onYield();
    }
    for (const [filename, refs] of refsByFile) {
        const cached = hooks.cache?.get(filename);
        if (cached !== undefined) {
            for (const ref of refs) ref.parent[ref.key] = cached;
            continue;
        }
        const fileInZip = zip.file(`assets/${filename}`);
        const size = fileInZip?.uncompressedSize ?? Infinity;
        if (group.length && bytes + size > 1024 * 1024) await flush();
        hooks.onFile?.(filename, fileInZip?.uncompressedSize || fileInZip?.compressedSize, fileCount);
        if (!fileInZip) {
            console.warn(`Missing asset in backup: assets/${filename}`);
            continue;
        }
        group.push({filename, refs, file: fileInZip});
        bytes += size;
        if (group.length === 4 || bytes >= 1024 * 1024) await flush();
    }
    if (group.length) await flush();
}
