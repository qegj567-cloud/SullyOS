/**
 * 造旧的单用户备份包，测「旧包仍能恢复」用。应用只读不写这种格式，写它的代码都在这里。
 * 真实导出过的固定样本在 legacy-backups/，这里用来按用例临时造特定内容的包。
 */
import type { useOS } from '../../context/OSContext';
import { CollaborationStore, openCollaborationSpace } from '../../features/collaboration/store';
import type { CharacterProfile, FullBackupData, OSTheme } from '../../types';
import { exportAmsg2GlobalConfig } from '../../utils/activeMsgStore';
import { collectFriendFeedMedia, isActivityTextAsset, withoutPetObservation } from '../../utils/activityBackup';
import { openBackupArchiveWriter } from '../../utils/backupArchiveWriter';
import { blobEntryPath, BLOBS_INDEX_FILE, collectBlobRefs, type BackupBlobIndexEntry } from '../../utils/backupBlobs';
import { deepCloneForExport, stripBackupImages, VOICE_BACKUP_MARKER } from '../../utils/backupExport';
import { loadAllBackupFields, openLegacyBackup, shardFileName, VECTOR_BIN_FILE, VECTOR_INDEX_FILE, type BackupManifest, type VectorIndexEntry } from '../../utils/backupFormat';
import { imagePatch, isImagePatchStore, localImagePatches } from '../../utils/backupImagePatch';
import { buildBackupChannelMeta } from '../../utils/backupImportPolicy';
import { isMediaAsset, isTextAsset } from '../../utils/backupMediaAssets';
import { missingBackupAssetFiles, type BackupMissingAsset } from '../../utils/backupMissingAssets';
import { backupPageRowLimit } from '../../utils/backupPageReader';
import { stripLocalEntries, stripLocalSetting, stripStoreRow } from '../../utils/backupSecrets';
import { getBlobForRef } from '../../utils/blobRef';
import { collectCharacterCompanionVoiceAssetIds } from '../../utils/companionPresets';
import { isCompanionVoiceAssetId } from '../../utils/companionVoiceAssets';
import { DB, openDB } from '../../utils/db';
import { exportDecorationMedia } from '../../utils/decorationMediaBackup';
import { stickerCard, stickerCardMedia } from '../../utils/desktopPet/stickerCard';
import { legacyStickerLinks, portableEmojiRow } from '../../utils/emojiBackup';
import { readFriendFeed } from '../../utils/friendFeed';
import { HOME3D_LOCAL_KEYS } from '../../utils/home3DBackup';
import { homeWidgetMediaOnly } from '../../utils/homeWidgetMedia';
import { collectLocalDocuments, filterBackupMirror, isPortableDocument, MUSIC_DOCUMENT_KEYS } from '../../utils/localDocumentBackup';
import { migrateLegacyAssetDocuments } from '../../utils/legacyDocumentMigration';
import { migrateLegacyWhiteboxPresets } from '../../utils/legacyWhiteboxPresets';
import { ensureFloat32 } from '../../utils/memoryPalace/db';
import { isMemoryProgressKey } from '../../utils/memoryPalace/backupProgress';
import { isPhotoMediaStore, photoMediaRow } from '../../utils/photoMediaRows';
import { HELP_HISTORY_KEY, helpMediaHistory, helpTextHistory } from '../../utils/sullyHelpBackup';
import { exportUserLocationSettings } from '../../utils/userLocationBackup';
import { userProfileMedia } from '../../utils/userProfileMedia';
import { readSpaceStore } from '../../utils/userSpaceData';
import { isOpaqueStore, privateLocalExcluded } from '../../utils/userSpaceBackup';
import { SESSION_SPACE_ID, storageKeys } from '../../utils/userSpaces';
import { COMPANION_VOICE_BACKUP_DIR, mayIncludeVoiceAsset, shouldIncludeVoiceRelatedAssetInBackup, VOICE_BACKUP_DIR, VOICE_MESSAGE_ASSET_PREFIX, ASSET_BLOB_BACKUP_DIR, type VoiceBackupBlobMarker } from '../../utils/voiceMessageBackup';
import { VOICE_FAVORITE_AUDIO_PREFIX } from '../../utils/voiceFavorites';
import { MARKET_RECORD_ID, readMarketForBackup } from '../../utils/vrWorld/marketStore';
import { migrateLegacyVRApi } from '../../utils/vrWorld/vrApi';
import { collectSARLocalBackup } from './legacySarBackup';

type Mode = 'full' | 'text_only' | 'media_only';

// ── 分片与清单 ──

export const BACKUP_FORMAT_VERSION = 3;

/** 分片阈值。注意这里的「Len」量的是 JS 字符串长度（UTF-16 码元数），正是 RangeError 盯的那个量，
 *  不是 UTF-8 字节数——用它当阈值刚好守住「单根字符串别逼近 512M」。 */
export interface ShardLimits {
    /** 单片字符串长度软上限：攒到这个长度就 flush 一片 */
    maxLen: number;
    /** 单片条数软上限：攒到这么多条就 flush 一片（防超多小记录挤进一片） */
    maxItems: number;
    /** 单条记录序列化硬上限：单条就超它 → 干净报错中止导出，绝不退回 RangeError */
    hardMaxLen: number;
}

export const DEFAULT_SHARD_LIMITS: ShardLimits = {
    maxLen: 32 * 1024 * 1024,        // 32M 码元，远低于 ~512M 上限
    maxItems: 5000,
    hardMaxLen: 256 * 1024 * 1024,   // 256M 码元
};

/** 写端：往 zip 里塞文本文件，或二进制（Uint8Array）文件。二进制直写，绝不经 base64 大字符串。 */
export interface ZipFileWriter {
    flushIfNeeded?(): Promise<void> | undefined;
    /** 等排队的条目全部写完。 */
    flush?(): Promise<void>;
    /** Optional native Blob path: keep large media out of the JS byte heap. */
    fileBlob?(name: string, data: Blob, options?: {
        compression?: 'STORE' | 'DEFLATE';
        /** 写完后回报实际字节数。索引里的大小以它为准，Blob.size 不一定可靠（blobBytes.ts）。 */
        onWritten?: (bytes: number) => void;
    }): void;
    file(name: string, data: string | Uint8Array, options?: {
        base64?: boolean;
        compression?: 'STORE' | 'DEFLATE';
        compressionOptions?: { level?: number };
    }): void;
}

export interface WriteV2Options {
    mode?: string;
    createdAt?: number;
    assetCount?: number;
    limits?: ShardLimits;
    onYield?: () => Promise<void>;
    /** 向量二进制旁路：调用方（OSContext）已把 memory_vectors 归一化拼成 bin + index 时传进来。
     *  写进 memory_vectors.bin（二进制直写）+ .index.json，并在 manifest.vectors 记 count/byteLength。
     *  传了这个就不要再把 memoryVectors 放进 backupData（否则会被当普通数组又分片一遍）。 */
    vectors?: { bin: Uint8Array; index: VectorIndexEntry[] };
    /** 单空间流式导出已写好 bin 和 index，此处只补清单。 */
    prewrittenVectors?: BackupManifest['vectors'];
    /**
     * 已由调用方增量写进 zip 的数组字段。大数据量导出可用 createV2ArrayFieldWriter 一批批写，
     * 不必先把整个 store 攒进 backupData；writeV2Backup 收尾时会把这些统计合进 manifest。
     */
    prewrittenStores?: Record<string, { parts: number; count: number }>;
    /**
     * 通用文本钩子：每段真正落包的 JSON 文本（分片里的每条记录 + metadata.json）都过一遍。
     * v3 导出方靠它收集 blobref 令牌——只有这一层见得到「实际写进包里的字符串」，在上游
     * 对象树上另扫一遍既贵又可能与真实序列化结果不一致（令牌可能藏在嵌套 JSON 字符串里，
     * 序列化后逐字可见）。manifest / 向量 bin·index 不含用户字段值，不过钩。
     */
    onSerialized?: (json: string) => void;
}

export interface V2ArrayFieldWriter {
    /** 同步追加，供单个 IndexedDB 游标事务内使用；不能在事务回调里 await。 */
    appendSync(items: any[]): void;
    /** 追加一批记录；调用返回后，调用方即可释放这批原始对象。 */
    append(items: any[]): Promise<void>;
    /** 冲掉最后不足一片的缓冲并返回 manifest 统计；每个 writer 只能 finish 一次。 */
    finish(): Promise<{ parts: number; count: number }>;
}

/**
 * 增量数组分片写入器。与 writeV2Backup 的普通数组路径使用同一套序列化/阈值规则，
 * 但允许调用方从 IndexedDB 游标分批喂数据，峰值内存只与单批和单片大小有关。
 */
export function createV2ArrayFieldWriter(
    zip: ZipFileWriter,
    field: string,
    options: Pick<WriteV2Options, 'limits' | 'onYield' | 'onSerialized'> = {},
): V2ArrayFieldWriter {
    const limits = options.limits || DEFAULT_SHARD_LIMITS;
    const onYield = options.onYield;
    const onSerialized = options.onSerialized;
    let buf: string[] = [];
    let bufLen = 0;
    let parts = 0;
    let writtenCount = 0;
    let inputIndex = 0;
    let finished = false;

    const flush = () => {
        if (buf.length === 0) return;
        zip.file(shardFileName(field, parts), '[' + buf.join(',') + ']');
        parts++;
        buf = [];
        bufLen = 0;
    };

    const pushOne = (item: any): number => {
        if (finished) throw new Error(`备份分片 ${field} 已结束，不能继续写入。`);
        let s: string;
        try {
            s = JSON.stringify(item);
        } catch (e: any) {
            throw new Error(`备份序列化失败（${field} 第 ${inputIndex} 条）：${e?.message || e}`);
        }
        inputIndex++;
        // JSON.stringify(undefined) === undefined；与旧 v1 JSON 语义一致地跳过空洞。
        if (s === undefined) return 0;
        onSerialized?.(s);
        if (s.length > limits.hardMaxLen) {
            throw new Error(
                `备份中有单条记录过大（${field}，约 ${Math.round(s.length / 1048576)}M 字符），` +
                `超出安全上限，已中止导出以免生成损坏的备份包。`,
            );
        }
        let flushes = 0;
        // 单条超过软上限时让它独占一片，避免与前一批记录粘成更大的临时字符串。
        if (s.length >= limits.maxLen && buf.length > 0) { flush(); flushes++; }
        buf.push(s);
        bufLen += s.length;
        writtenCount++;
        if (bufLen >= limits.maxLen || buf.length >= limits.maxItems) { flush(); flushes++; }
        return flushes;
    };

    const appendSync = (items: any[]) => {
        for (const item of items) pushOne(item);
    };

    const append = async (items: any[]) => {
        for (const item of items) {
            const flushes = pushOne(item);
            if (flushes > 0 && onYield) await onYield();
        }
    };

    const finish = async () => {
        if (finished) throw new Error(`备份分片 ${field} 被重复结束。`);
        const hadBufferedItems = buf.length > 0;
        flush();
        if (hadBufferedItems && onYield) await onYield();
        finished = true;
        return { parts, count: writtenCount };
    };

    return { appendSync, append, finish };
}

/**
 * 把已攒好的 backupData 写成 v2 分片布局，返回 manifest。
 *
 * 会「消费」backupData：数组字段写完即把该字段置 undefined 释放引用，方便大数组尽早被 GC。
 * 调用方不应在调用后再读 backupData。
 */
export async function writeV2Backup(
    zip: ZipFileWriter,
    backupData: Record<string, any>,
    options: WriteV2Options = {},
): Promise<BackupManifest> {
    const limits = options.limits || DEFAULT_SHARD_LIMITS;
    const onYield = options.onYield;
    const manifestStores: Record<string, { parts: number; count: number }> = {
        ...(options.prewrittenStores || {}),
    };

    const shardArrayField = async (field: string, arr: any[]) => {
        if (Object.prototype.hasOwnProperty.call(manifestStores, field)) {
            throw new Error(`备份字段 ${field} 同时使用了增量写入和普通写入，已中止以免生成重复分片。`);
        }
        const writer = createV2ArrayFieldWriter(zip, field, { limits, onYield, onSerialized: options.onSerialized });
        await writer.append(arr);
        // count 用「实际写入条数」而非 arr.length：writer 会跳过 JSON.stringify(undefined)
        // 得到的空洞，避免导入端「拼出条数 === count」校验误判损坏。
        manifestStores[field] = await writer.finish();
    };

    // 一遍扫 backupData：数组字段分片（写完释放），其余非数组字段进 metadata。
    const metaFields: Record<string, any> = {};
    for (const key of Object.keys(backupData)) {
        const value = backupData[key];
        if (Array.isArray(value)) {
            await shardArrayField(key, value);
            backupData[key] = undefined; // 释放引用，已落 zip
        } else {
            metaFields[key] = value;
        }
    }

    const metaJson = JSON.stringify(metaFields);
    options.onSerialized?.(metaJson);
    zip.file('metadata.json', metaJson);

    // 流式写入的向量已经有 bin 和 index。持有完整向量载荷的调用方在此写入相同布局。
    let vectorsMeta = options.prewrittenVectors;
    if (options.vectors) {
        if (vectorsMeta) throw new Error('记忆向量重复打包');
        // embedding 浮点字节近似随机数据，DEFLATE 几乎压不小，却会在手机上消耗大量 CPU/内存。
        // 直接 STORE 保持字节无损，索引和其它 JSON 仍走外层压缩。
        zip.file(VECTOR_BIN_FILE, options.vectors.bin, { compression: 'STORE' });
        zip.file(VECTOR_INDEX_FILE, JSON.stringify(options.vectors.index));
        vectorsMeta = { count: options.vectors.index.length, byteLength: options.vectors.bin.byteLength };
    }

    const manifest: BackupManifest = {
        formatVersion: BACKUP_FORMAT_VERSION,
        mode: options.mode,
        createdAt: options.createdAt,
        stores: manifestStores,
        vectors: vectorsMeta,
        assetCount: options.assetCount,
    };
    zip.file('manifest.json', JSON.stringify(manifest));
    return manifest;
}

/** 一次读全：返回交给 importFullData 的整份数据。恢复流程用 openLegacyBackup 按需读，测试要看全部内容时用它。manifest 可以是改过的，用来测清单有误。 */
export async function assembleV2Backup(zip: any, manifest: BackupManifest, options: Parameters<typeof openLegacyBackup>[1] = {}): Promise<Record<string, any>> {
    const text = JSON.stringify(manifest);
    const reader = { ...zip, file: (name: string) => name === 'manifest.json' ? { async: async () => text } : zip.file(name) };
    return loadAllBackupFields(await openLegacyBackup(reader, options));
}

// ── 图片、语音和活动记录 ──

/**
 * 把收集到的令牌对应的 Blob 逐个直写 zip（blobs/<id>，STORE 不压缩），
 * 收尾写 blobs/index.json。一个都没写成时不落索引文件，产物与「无 blob 的包」同形。
 *
 * 解析不到的令牌（图已丢）跳过并计入 missing——死令牌会原样留在 JSON 里，恢复端
 * 渲染为空图，与 v2「置空串」的用户可见结果等价，但这里能把丢图数量如实报给调用方。
 * 字符集不合法的「令牌」同样计入 missing：它写不进合法的 zip 路径，而 extractRefs
 * 收集来的令牌结构上不会命中这条，命中即调用方传了未经收集器的裸字符串。
 *
 * 支持 fileBlob 的写入器只排队 Blob 引用，压缩时才读字节；旧写入器仍使用字节旁路。
 */
export async function writeBlobsToZip(
    zip: ZipFileWriter,
    tokens: Iterable<string>,
    getBlob: (token: string) => Promise<Blob | null>,
    opts: {
        onYield?: () => Promise<void>;
        onProgress?: (done: number, total: number) => void;
    } = {},
): Promise<{ written: number; missing: string[] }> {
    // 排序让产物字节稳定（同一份数据两次导出 diff 得出来），也方便测试断言。
    const list = [...tokens].sort();
    const entries: BackupBlobIndexEntry[] = [];
    const missing: string[] = [];
    let done = 0;

    for (const token of list) {
        done++;
        const id = token.startsWith('blobref:') ? token.slice('blobref:'.length) : '';
        if (!/^[A-Za-z0-9_]+$/.test(id)) {
            missing.push(token);
            opts.onProgress?.(done, list.length);
            continue;
        }
        const blob = await getBlob(token);
        if (!blob) {
            missing.push(token);
            opts.onProgress?.(done, list.length);
            continue;
        }
        const entry: BackupBlobIndexEntry = { id, type: blob.type || '', size: blob.size };
        if (zip.fileBlob) zip.fileBlob(blobEntryPath(id), blob, { compression: 'STORE', onWritten: bytes => { entry.size = bytes; } });
        else zip.file(blobEntryPath(id), new Uint8Array(await blob.arrayBuffer()), { compression: 'STORE' });
        await zip.flushIfNeeded?.();
        entries.push(entry);
        opts.onProgress?.(done, list.length);
        if (opts.onYield) await opts.onYield();
    }

    if (entries.length > 0) {
        await zip.flush?.();
        zip.file(BLOBS_INDEX_FILE, JSON.stringify(entries));
    }
    return { written: entries.length, missing };
}

const isVoiceAsset = (asset: any): boolean => typeof asset?.id === 'string' && (isCompanionVoiceAssetId(asset.id)
    || asset.id.startsWith(VOICE_FAVORITE_AUDIO_PREFIX) || asset.id.startsWith(VOICE_MESSAGE_ASSET_PREFIX) && asset.data?.favorite === true);
const safeVoiceFilename = (id: string, index: number): string => {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || `voice_${index}`;
    return `${safeId}_${index}.bin`;
};

/** Synchronous cursor-safe export. Queue the Blob itself; read it only when its
 * ZIP entry is compressed. Marker semantics match the legacy byte writer. */
export function externalizeVoiceMessageBlob(
    value: unknown,
    index: number,
    writeBlob: (path: string, blob: Blob) => void,
): void {
    const asset = value as any;
    if (typeof asset?.id !== 'string' || asset.id.startsWith('tts_') || !asset.data || !(asset.data.blob instanceof Blob)) return;
    const blob = asset.data.blob;
    const backupDir = isCompanionVoiceAssetId(asset.id) ? COMPANION_VOICE_BACKUP_DIR : isVoiceAsset(asset) ? VOICE_BACKUP_DIR : ASSET_BLOB_BACKUP_DIR;
    const path = `${backupDir}/${safeVoiceFilename(asset.id, index)}`;
    writeBlob(path, blob);
    asset.data.blob = { [VOICE_BACKUP_MARKER]: true, path, mimeType: blob.type || 'audio/mpeg', size: blob.size } satisfies VoiceBackupBlobMarker;
}

/**
 * Mutates the export clone in place. Dedicated favorite audio rows, the legacy
 * per-chat favorite shape, and companion-preset dependencies are externalized;
 * shared `tts_*` entries remain reproducible cache and are never copied.
 */
export async function externalizeVoiceMessageBlobs(
    assets: unknown,
    writeFile: (path: string, bytes: Uint8Array) => void | Promise<void>,
): Promise<number> {
    if (!Array.isArray(assets)) return 0;

    let written = 0;
    for (let index = 0; index < assets.length; index++) {
        const asset = assets[index] as any;
        if (!isVoiceAsset(asset) || !asset.data || !(asset.data.blob instanceof Blob)) continue;

        const blob = asset.data.blob;
        const backupDir = isCompanionVoiceAssetId(asset.id) ? COMPANION_VOICE_BACKUP_DIR : VOICE_BACKUP_DIR;
        const path = `${backupDir}/${safeVoiceFilename(asset.id, index)}`;
        await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
        asset.data.blob = {
            [VOICE_BACKUP_MARKER]: true,
            path,
            mimeType: blob.type || 'audio/mpeg',
            size: blob.size,
        } satisfies VoiceBackupBlobMarker;
        written++;
    }
    return written;
}

export function exportActivityTextAsset(item: { id: string; data: unknown }): ActivityTextAsset | undefined {
    // The feed has its own typed section, including its text-only image stripping.
    // 字体库（font_library_*）是媒体：跟整合备份和媒体包走，不进纯文字备份，见 docs/font-library.md。
    if (!isActivityTextAsset(item.id) || item.id === 'friend_feed_v1') return undefined;
    if (typeof item.data !== 'string') throw new Error('活动文字存档格式不正确，请保留原存档');
    const payload=JSON.parse(withoutPetObservation({id:item.id,data:item.data}).data);
    return { id: item.id, data: JSON.stringify(stripBackupImages(payload)) };
}

export type BackupObjectPath = Array<string | number>;

export function extractImagesInPlace(
    root: unknown,
    resolveImage: (dataUrl: string, path: BackupObjectPath) => string,
): void {
    if (root === null || typeof root !== 'object') return;

    // onPath：当前正在遍历的这条路径上的祖先节点（用来判循环）。
    // done：已经处理完的节点（共享子图第二次碰到就跳过）。
    const onPath = new WeakSet<object>();
    const done = new WeakSet<object>();
    const stack: Array<{ node: object; path: BackupObjectPath }> = [{ node: root as object, path: [] }];

    // 处理一个属性/元素：data:image 字符串原地换成路径，对象/数组入栈续遍历，
    // 碰到还在当前路径上的节点（回边）即循环引用，抛错。定义一次，不在循环里反复重建。
    const visit = (container: any, key: string | number, v: unknown, parentPath: BackupObjectPath) => {
        if (typeof v === 'string') {
            if (v.startsWith('data:image/')) container[key] = resolveImage(v, [...parentPath, key]);
        } else if (v !== null && typeof v === 'object') {
            if (onPath.has(v as object)) throw new Error('备份数据存在循环引用，无法导出');
            if (!done.has(v as object)) stack.push({ node: v as object, path: [...parentPath, key] });
        }
    };

    while (stack.length) {
        // peek 而不是 pop：第一次见到这个节点时入栈它的孩子并留着自己当「出栈标记」，
        // 等孩子都处理完再次轮到它时，把它移出 onPath、记为 done。
        const frame = stack[stack.length - 1];
        const { node, path } = frame;
        if (done.has(node)) { stack.pop(); continue; }
        if (onPath.has(node)) {
            stack.pop();
            onPath.delete(node);
            done.add(node);
            continue;
        }
        onPath.add(node);

        if (Array.isArray(node)) {
            for (let i = 0; i < node.length; i++) visit(node, i, node[i], path);
        } else {
            const obj = node as Record<string, unknown>;
            for (const key in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, key)) visit(obj, key, obj[key], path);
            }
        }
    }
}

export type BackupMalformedImageReason = 'empty-content' | 'invalid-characters-or-padding' | 'invalid-length';

export type BackupImageDataUrlParseResult =
    | { ok: true; extension: string; base64: string }
    | { ok: false; reason: 'unsupported-header' | BackupMalformedImageReason };

export type MalformedBackupImageDiagnostic = {
    location: string;
    reason: BackupMalformedImageReason;
    originalLength: number;
};

/**
 * 把旧数据里的 data:image URL 拆成能安全交给 JSZip `{ base64: true }` 的正文。
 *
 * JSZip 的 base64 解码是惰性的：`zip.file()` 不会报错，直到最终 `generateAsync()`
 * 才抛 `Invalid base64 input, bad content length.`。因此不能靠包在 `file()` 外面的
 * try/catch 兜底，必须在素材进入 ZIP 队列前完成与 JSZip 契约一致的校验。
 */
export function parseImageDataUrlForBackup(value: string): BackupImageDataUrlParseResult {
    const match = value.match(/^data:image\/([a-zA-Z0-9]+);base64,([\s\S]*)$/i);
    if (!match) return { ok: false, reason: 'unsupported-header' };

    // FileReader 产出的 data URL 没有空白；兼容少量经过换行排版的老数据，交给
    // JSZip 前统一去掉空白，避免校验口径和它内部的清洗口径不一致。
    const base64 = match[2].replace(/\s/g, '');
    if (!base64) return { ok: false, reason: 'empty-content' };
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        return { ok: false, reason: 'invalid-characters-or-padding' };
    }
    if (base64.length % 4 !== 0) return { ok: false, reason: 'invalid-length' };

    return {
        ok: true,
        extension: match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase(),
        base64,
    };
}


/** 逐行写一张表的分片。 */
export async function streamBackupArrayStore(zip: ZipFileWriter, storeName: string, field: string, options: {
    transform?: (item: any, index: number) => any;
    onSerialized?: (json: string) => void;
} = {}): Promise<{ parts: number; count: number }> {
    const writer = createV2ArrayFieldWriter(zip, field, {
        limits: { maxLen: 4 * 1024 * 1024, maxItems: backupPageRowLimit(storeName, 500), hardMaxLen: 256 * 1024 * 1024 },
        onSerialized: options.onSerialized,
    });
    for (const [index, item] of (await readTable(storeName)).entries()) writer.appendSync([options.transform ? options.transform(item, index) : item]);
    return writer.finish();
}

/**
 * 把 memory_vectors 的原始记录归一化成「Float32 原始字节拼成的一根 bin + 索引」。vector 可能是
 * Uint8Array / Float32Array / 遗留 number[]，先过 ensureFloat32 统一：number[] 直接当字节读会写出无效数据。
 * dimensions 用实际 f32 长度，保证 byteLength === dimensions*4（导入端据此校验）。
 */
export function encodeVectorsForBackup(
    rawVectors: Array<{ memoryId?: string; charId?: string; dimensions?: number; model?: string; vector?: unknown }>,
): { bin: Uint8Array; index: VectorIndexEntry[] } {
    const index: VectorIndexEntry[] = [];
    const parts: Uint8Array[] = [];
    let offset = 0;
    for (const v of rawVectors) {
        if (!v || !v.vector || !v.memoryId) continue;
        const f32 = ensureFloat32(v.vector as number[] | Float32Array | Uint8Array);
        const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
        parts.push(bytes);
        index.push({
            memoryId: v.memoryId,
            charId: (v.charId ?? '') as string,
            dimensions: f32.length,
            model: v.model,
            byteOffset: offset,
            byteLength: bytes.byteLength,
        });
        offset += bytes.byteLength;
    }
    const bin = new Uint8Array(offset);
    let p = 0;
    for (const part of parts) { bin.set(part, p); p += part.byteLength; }
    return { bin, index };
}

/** 记忆向量：全部字节连成一个文件，另写一份索引。 */
export async function streamBackupVectors(zip: ZipFileWriter): Promise<{ count: number; byteLength: number }> {
    const blocks: BlobPart[] = [], index: VectorIndexEntry[] = [];
    let byteLength = 0;
    for (const row of await readTable('memory_vectors')) {
        const vector = Object.prototype.toString.call(row.vector) === '[object Uint8Array]' ? row.vector : ensureFloat32(row.vector);
        const bytes = new Uint8Array(vector.buffer.slice(vector.byteOffset, vector.byteOffset + vector.byteLength) as ArrayBuffer);
        index.push({ memoryId: row.memoryId, charId: row.charId ?? '', dimensions: bytes.length / 4, model: row.model, byteOffset: byteLength, byteLength: bytes.length });
        blocks.push(bytes);
        byteLength += bytes.length;
    }
    zip.fileBlob!(VECTOR_BIN_FILE, new Blob(blocks), { compression: 'STORE' });
    zip.file(VECTOR_INDEX_FILE, JSON.stringify(index));
    return { count: index.length, byteLength };
}

/** 收齐条目再写成一个真实的 ZIP。 */
export function createLegacyArchive() {
    const entries = new Map<string, { data: string | Uint8Array | Blob; options?: { compression?: 'STORE' | 'DEFLATE' } }>();
    const zip: Required<Pick<ZipFileWriter, 'fileBlob'>> & ZipFileWriter = {
        file(name, data, options) { entries.set(name, { data: options?.base64 ? Uint8Array.from(atob(data as string), char => char.charCodeAt(0)) : data, options }); },
        fileBlob(name, data, options) { entries.set(name, { data, options }); options?.onWritten?.(data.size); },
    };
    return { ...zip, async generateBlob(): Promise<Blob> {
        const writer = await openBackupArchiveWriter();
        for (const [name, { data, options }] of entries) await writer.add(name, data, options);
        return (await writer.close()).blob;
    } };
}

// ── 整份导出 ──

const readTable = async (name: string): Promise<any[]> => {
    const db = await openDB();
    return db.objectStoreNames.contains(name) ? readSpaceStore(db, name) : [];
};

/** 表 → 包里的字段名。单条的状态表另外处理。 */
const TABLE_FIELDS: Record<string, string> = {
    characters: 'characters', assets: 'assets', character_groups: 'characterGroups', messages: 'messages', themes: 'customThemes', emojis: 'savedEmojis',
    emoji_categories: 'emojiCategories', gallery: 'galleryImages', diaries: 'diaries', tasks: 'tasks', anniversaries: 'anniversaries', room_todos: 'roomTodos',
    room_notes: 'roomNotes', groups: 'groups', journal_stickers: 'savedJournalStickers', social_posts: 'socialPosts', courses: 'courses', games: 'games',
    worldbooks: 'worldbooks', story_theaters: 'storyTheaters', story_theater_presets: 'storyTheaterPresets', story_theater_masks: 'storyTheaterMasks',
    novels: 'novels', songs: 'songs', bank_transactions: 'bankTransactions', xhs_activities: 'xhsActivities', xhs_owned_posts: 'xhsOwnedPosts', xhs_stock: 'xhsStockImages',
    quizzes: 'quizSessions', guidebook: 'guidebookSessions', scheduled_messages: 'scheduledMessages', handbook: 'handbooks', trackers: 'trackers',
    tracker_entries: 'trackerEntries', hotnews_snapshots: 'hotNewsSnapshots', vr_novels: 'vrNovels', vr_annotations: 'vrAnnotations', cc_custom_parts: 'customCreatorParts',
    vr_letters: 'vrLetters', vr_settings: 'vrSettings', vr_scripts: 'vrScripts', vr_plays: 'vrStagedPlays', vr_presets: 'vrPresets', worlds: 'worlds',
    world_episodes: 'worldEpisodes', life_records: 'lifeRecords', med_plans: 'medPlans', life_record_settings: 'lifeRecordSettings', workout_routines: 'workoutRoutines',
    custom_apps: 'customApps', custom_app_data: 'customAppData', custom_app_writes: 'customAppWrites',
};
/** 整行原样写出的表：旧图留在 JSON 里，不抽成文件。 */
const NO_IMAGE_TABLES = new Set(['memory_nodes', 'memory_links', 'topic_boxes', 'anticipations', 'event_boxes', 'room_plates', 'digest_reports', 'bank_transactions',
    'scheduled_messages', 'memory_batches', 'hotnews_snapshots', 'xhs_owned_posts', 'character_groups', 'story_theaters', 'story_theater_presets', 'med_plans',
    'life_record_settings', 'custom_app_data', 'custom_app_writes']);
/** 只有分片格式带、最早的单个 JSON 不带的表。 */
const SHARDED_ONLY_FIELDS: Record<string, string> = {
    memory_nodes: 'memoryNodes', memory_links: 'memoryLinks', topic_boxes: 'topicBoxes', anticipations: 'anticipations', event_boxes: 'eventBoxes',
    room_plates: 'roomPlates', digest_reports: 'digestReports', daily_schedule: 'dailySchedules', memory_batches: 'memoryBatches',
    pixel_home_assets: 'pixelHomeAssets', pixel_home_layouts: 'pixelHomeLayouts',
};
/** 媒体包里改用别的字段名：旧版本遇到原字段名会整表替换。 */
const MEDIA_FIELDS: Record<string, string> = { characters: 'mediaAssets', custom_apps: 'customAppIcons', tracker_entries: 'trackerPhotos', story_theater_masks: 'storyMaskAvatars' };
const MEDIA_TABLES = ['gallery', 'emojis', 'emoji_categories', 'journal_stickers', 'user_profile', 'characters', 'messages', 'themes', 'assets', 'bank_data',
    'pixel_home_assets', 'pixel_home_layouts', 'daily_schedule', 'cc_custom_parts', 'custom_apps', 'tracker_entries', 'story_theater_masks'];
const SINGLE_ROW_TABLES = ['user_profile', 'bank_data', 'life_sim', 'vr_music', 'vr_guestbook'];

/** 按键名带走的设置。没有值的键不写。 */
const pick = (keys: readonly string[]): Record<string, string> | undefined => {
    const found = keys.flatMap(key => { const value = localStorage.getItem(key); return value === null ? [] : [[key, value] as const]; });
    return found.length ? Object.fromEntries(found) : undefined;
};
const local = (key: string): string | undefined => localStorage.getItem(key) ?? undefined;
const parsed = (key: string): any => { const raw = localStorage.getItem(key); try { return raw === null ? undefined : JSON.parse(raw); } catch { return undefined; } };
/** 以某个前缀开头、按角色存的一组设置。 */
const byCharacter = (prefix: string, read: (raw: string) => unknown): any => {
    const found = storageKeys(localStorage).filter(key => key.startsWith(prefix) && key.length > prefix.length).map(key => [key.slice(prefix.length), read(localStorage.getItem(key)!)]);
    return found.length ? Object.fromEntries(found) : undefined;
};
const DESKTOP_SKIN = ['companion_frame_style_v1', 'companion_layout_v1', 'tama_style_v2', 'mg_style_v1', 'tama_board_fg', 'tama_accent_hue', 'tama_board_img'];
const BEAUTY_PREFERENCES = ['sully-beauty-usage-v1', 'sully-beauty-repo-status-v1', 'sully-beauty-author-defaults-v1',
    'sullyos_chat_wardrobe_update_v2_seen', 'sullyos_chat_wardrobe_guide_v2_done', 'sully-beauty-catalog-notice-v1', 'sully-beauty-author-notice-v1'];

/** 各处「本机配置」字段，两代格式都带。 */
const localSections = () => ({
    vrPostOffice: pick(['vr_po_device', 'vr_po_base']),
    vrSignal: pick(['signal_my_authorship', 'signal_my_lines', 'signal_notice_ack']),
    worldHomeLocal: pick(['world_home_api', 'world_custom_styles']),
    luckinLocal: pick(['aetheros.luckin.mcpToken', 'aetheros.luckin.mcpEnabled']),
    mcdLocal: pick(['aetheros.mcd.mcpToken', 'aetheros.mcd.mcpEnabled']),
    home3DLocal: pick(HOME3D_LOCAL_KEYS) ?? {},
    mcpLocal: pick(['aetheros.mcp.servers', 'aetheros.mcp.useNativeTools', 'aetheros.mcp.allowCloudDestructive']),
    userLocationSettings: exportUserLocationSettings(),
    chatSubtitleByChar: byCharacter('chat_translate_subtitle_', JSON.parse) ?? {},
});
const beautyPreferences = () => ({ version: 1, values: Object.fromEntries(BEAUTY_PREFERENCES.flatMap(key => localStorage.getItem(key) === null ? [] : [[key, key.endsWith('-v1') && parsed(key) || local(key)]])) });

/** 最早一代的 data.json：全部数据放在一个 JSON 里，只有正文和本机配置。 */
export async function readLegacyFullData(options: { includeBackendConnection?: boolean } = {}): Promise<Partial<FullBackupData>> {
    await migrateLegacyWhiteboxPresets(DB);
    await migrateLegacyAssetDocuments();
    await migrateLegacyVRApi();
    const tables = Object.fromEntries(await Promise.all([...Object.keys(TABLE_FIELDS), ...SINGLE_ROW_TABLES].map(async name => [name, await readTable(name)] as const)));
    filterBackupMirror(tables.assets.find(row => row.id === 'ls_mirror_v1'));
    tables.assets = tables.assets.map(withoutPetObservation);
    const [profile] = tables.user_profile;
    const bank = (id: string) => tables.bank_data.find(row => row.id === id);
    return {
        ...Object.fromEntries(Object.entries(TABLE_FIELDS).map(([table, field]) => [field, tables[table]])),
        userProfile: profile && { ...profile, id: undefined },
        bankState: bank('main_state') && { ...bank('main_state'), id: undefined },
        bankDollhouse: bank('dollhouse_state')?.data || undefined,
        lifeSimState: tables.life_sim[0] || null,
        vrMusicRoom: tables.vr_music[0],
        vrGuestbook: tables.vr_guestbook[0],
        ...localSections(),
        amsg2GlobalConfig: await exportAmsg2GlobalConfig(options),
        beautyAuthorLocal: parsed('sully-beauty-author-identity-v1'),
        beautyPreferences: beautyPreferences(),
        desktopSkinLocal: pick(DESKTOP_SKIN),
    } as Partial<FullBackupData>;
}

/** 设置字段去掉密钥，与 backupSecrets.ts 里恢复时填回的位置一一对应。 */
const SECRET_FIELDS: Record<string, string> = {
    apiConfig: 'os_api_config', apiPresets: 'os_api_presets', checkPhoneApi: 'check_phone_api', realtimeConfig: 'os_realtime_config', memoryPalaceConfig: 'os_memory_palace_config',
    studyApiConfig: 'study_api_config', cloudBackupConfig: 'os_cloud_backup_config', remoteVectorConfig: 'os_remote_vector_config', pushVapid: 'push_vapid_v1',
    beautyAuthorLocal: 'sully-beauty-author-identity-v1', userLocationSettings: 'os_user_location_privacy_v1',
};
function stripSettings(data: Record<string, any>): void {
    for (const [field, key] of Object.entries(SECRET_FIELDS)) if (data[field]) {
        const value = stripLocalSetting(key, data[field]);
        if (value === undefined) delete data[field]; else data[field] = value;
    }
    if (data.browserConfig?.braveKey) data.browserConfig = { ...data.browserConfig, braveKey: '' };
    if (data.collaborationSettings) data.collaborationSettings = stripStoreRow('collab_settings', data.collaborationSettings);
    for (const field of ['worldHomeLocal', 'luckinLocal', 'mcdLocal', 'mcpLocal', 'vrPostOffice', 'eventNotifFlags', 'memoryPalaceFlags']) if (data[field]) data[field] = stripLocalEntries(data[field]);
}

type LegacyApp = Pick<ReturnType<typeof useOS>, 'theme' | 'customIcons' | 'appearancePresets' | 'apiConfig' | 'apiPresets' | 'memoryPalaceConfig'>;

/** 分片格式的整份导出，内容与最后一个还会写它的版本相同。os 是正在运行的应用，外观取自它的运行状态。 */
export async function exportLegacyBackup(os: LegacyApp, mode: Mode, options: { includeApiKeys?: boolean; includeBackendConnection?: boolean } = {}): Promise<Blob> {
    const { includeApiKeys = true, includeBackendConnection = false } = options;
    const text = mode !== 'media_only', pictures = mode !== 'text_only', mediaOnly = mode === 'media_only';
    const zip = createLegacyArchive();
    const missing: BackupMissingAsset[] = [];
    let assetCount = 0;
    const assetPaths = new Map<string, string>();
    const tokens = new Set<string>();
    const onSerialized = pictures ? (json: string) => collectBlobRefs(json, tokens) : undefined;

    /** 内嵌的旧图抽成 assets/ 下的文件，坏的置空。 */
    const extract = <T>(value: T): T => {
        extractImagesInPlace(value, dataUrl => {
            const known = assetPaths.get(dataUrl);
            if (known) return known;
            const image = parseImageDataUrlForBackup(dataUrl);
            if (!image.ok) return image.reason === 'unsupported-header' ? dataUrl : '';
            const path = `assets/asset_${Date.now()}_${assetCount++}.${image.extension}`;
            zip.file(path, image.base64, { base64: true, compression: 'STORE' });
            assetPaths.set(dataUrl, path);
            return path;
        });
        return value;
    };
    /** 文字包置空图片，通话截图改记已过期。 */
    const strip = (value: any): any => {
        const stripped = stripBackupImages(value);
        const markExpired = (item: any): void => {
            if (Array.isArray(item)) { item.forEach(markExpired); return; }
            const metadata = item && typeof item === 'object' && item.metadata;
            if (!metadata || typeof metadata !== 'object' || !Object.hasOwn(metadata, 'cameraSnapshotRef')) return;
            delete metadata.cameraSnapshotRef;
            metadata.cameraSnapshotExpired = true;
        };
        markExpired(stripped);
        return stripped;
    };

    const keys = storageKeys(localStorage), clone = <T>(value: T): T => deepCloneForExport(value);
    const profile = await DB.getAsset('spark_social_profile'), market = await readMarketForBackup();
    const portable = Object.fromEntries(keys.filter(isPortableDocument).map(key => [key, localStorage.getItem(key)!]));
    const data: Record<string, any> = {
        timestamp: Date.now(), version: 3, ...buildBackupChannelMeta(),
        friendFeedMedia: mediaOnly ? collectFriendFeedMedia(await readFriendFeed()) : undefined,
        localDocuments: collectLocalDocuments(mode, portable),
        theme: clone(mediaOnly ? homeWidgetMediaOnly(os.theme) : os.theme),
        customIcons: clone(os.customIcons), appearancePresets: clone(os.appearancePresets),
        socialAppData: {
            charHandles: parsed('spark_char_handles') ?? {}, userProfile: profile ? JSON.parse(profile) : undefined, userId: local('spark_user_id'),
            userBg: await DB.getAsset('spark_user_bg') || undefined, retention: parsed('spark_post_retention_v1'),
        },
        roomCustomAssets: JSON.parse(await DB.getAsset('room_custom_assets_list') || '[]'),
        mediaAssets: [],
        ...(mode === 'text_only' && {
            friendFeed: await readFriendFeed(),
            helpDeskHistory: helpTextHistory(await DB.getAssetRaw(HELP_HISTORY_KEY) ?? []),
            contentFavoritesIndex: await DB.getAssetRaw('content_favorites_index_v1'),
        }),
        ...(mode === 'full' && { beautyAuthorLocal: parsed('sully-beauty-author-identity-v1'), beautyPreferences: beautyPreferences() }),
        ...(text && {
            apiConfig: os.apiConfig, apiPresets: os.apiPresets, memoryPalaceConfig: os.memoryPalaceConfig, realtimeConfig: parsed('os_realtime_config'),
            checkPhoneApi: parsed('check_phone_api'), studyApiConfig: parsed('study_api_config'), studyTutorPresets: parsed('study_tutor_presets'),
            cloudBackupConfig: parsed('os_cloud_backup_config'), remoteVectorConfig: parsed('os_remote_vector_config'), pushVapid: parsed('push_vapid_v1'),
            chatInputPreferences: parsed('sully-chat-input-preferences-v1'), usageReminderEnabled: local('os_usage_reminder_v1') !== 'off',
            appLockSettings: parsed('os_app_lock_settings_v1'),
            sarLocalState: collectSARLocalBackup({ getItem: key => key === 'vr_fishing_market_v1' ? market : localStorage.getItem(key), setItem: () => undefined, removeItem: () => undefined }),
            memoryPalaceProgress: pick(keys.filter(isMemoryProgressKey)) ?? {},
            memoryPalaceHighWaterMarks: byCharacter('mp_lastMsgId_', Number),
            memoryPalaceFlags: pick(keys.filter(key => key.startsWith('mp_personality_tried_'))),
            chatTranslateSourceLang: local('chat_translate_source_lang'), chatTranslateTargetLang: local('chat_translate_lang'),
            chatTranslateEnabledByChar: byCharacter('chat_translate_enabled_', raw => raw === 'true'), chatTranslateExpandedByChar: byCharacter('chat_translate_expanded_', raw => raw === 'true'),
            chatTranslateStyleByChar: byCharacter('chat_translate_style_', String), chatTranslateSourceLangByChar: byCharacter('chat_translate_source_lang_', String),
            chatTranslateTargetLangByChar: byCharacter('chat_translate_lang_', String),
            chatArchivePrompts: parsed('chat_archive_prompts'), chatActiveArchivePromptId: local('chat_active_archive_prompt_id'),
            characterRefinePrompts: parsed('character_refine_prompts'), characterActiveRefinePromptId: local('character_active_refine_prompt_id'),
            scheduleAppTheme: local('schedule_app_theme'), handbookLifestreamDepth: local('handbook_lifestream_depth'), groupchatContextLimit: parsed('groupchat_context_limit'),
            browserConfig: local('browser_brave_key') || local('browser_use_real_search')
                ? { braveKey: local('browser_brave_key'), useRealSearch: local('browser_use_real_search') === undefined ? undefined : local('browser_use_real_search') === 'true' } : undefined,
            bm25Mode: local('bm25_mode'), lastActiveCharId: local('os_last_active_char_id'), storyTheaterAppearance: local('sully_story_theater_appearance_v1'),
            eventNotifFlags: pick(keys.filter(key => key.startsWith('sullyos_') && !privateLocalExcluded(key))),
            dreamCollection: parsed('os_dream_collection'), gotchiAccentHue: local('tama_accent_hue'),
            ...localSections(),
            amsg2GlobalConfig: await exportAmsg2GlobalConfig({ includeBackendConnection }),
        }),
        desktopSkinLocal: pick(DESKTOP_SKIN),
    };

    // 协同工作在另一个库里：文字包带窗口、消息和设置，媒体包只带文件。
    const collab = await openCollaborationSpace(SESSION_SPACE_ID);
    Object.assign(data, { collaborationBackupVersion: 1, collaborationBackupMode: mode }, text && {
        collaborationSessions: await readSpaceStore(collab, 'sessions'), collaborationMessages: await readSpaceStore(collab, 'messages'),
        collaborationCategories: await readSpaceStore(collab, 'categories'), collaborationSettings: await CollaborationStore.loadSettings(),
    });
    if (pictures) data.collaborationAssetIndex = (await readSpaceStore(collab, 'assets')).flatMap((asset: any, index: number) => {
        if (!(asset.blob instanceof Blob)) { missing.push({ id: 'collaboration:' + asset.id, locations: ['协同工作附件'] }); return []; }
        const path = `collaboration/assets/${String(index).padStart(5, '0')}-${asset.id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120)}.bin`;
        zip.fileBlob!(path, asset.blob, { compression: 'STORE' });
        return [{ id: asset.id, path, mimeType: asset.blob.type || 'application/octet-stream', size: asset.blob.size, createdAt: asset.createdAt }];
    });
    if (!includeApiKeys) { stripSettings(data); data.apiKeysStripped = true; }

    // 壁纸在运行时是 blob: 地址，换回存着的那份；文字包不带。
    for (const [field, asset] of [['wallpaper', 'wallpaper'], ['lockWallpaper', 'lock_wallpaper']] as const) {
        if (data.theme?.[field]?.startsWith('blob:')) data.theme[field] = pictures ? await DB.getAsset(asset) || '' : '';
    }
    if (pictures) {
        for (const value of [data.socialAppData, data.sarLocalState, data.roomCustomAssets, data.theme, data.customIcons, data.appearancePresets,
            ...MUSIC_DOCUMENT_KEYS.map(key => data.localDocuments?.[key])]) if (value) extract(value);
    } else {
        // 预设贴纸是应用自带的 SVG，文字包也带着
        const presets = new Map((data.theme as OSTheme)?.desktopDecorations?.filter(item => item.type === 'preset').map(item => [item.id, item.content]));
        Object.assign(data, stripBackupImages(data));
        const theme = data.theme as OSTheme | undefined;
        if (theme?.desktopDecorations) theme.desktopDecorations = theme.desktopDecorations.map(item => presets.has(item.id) ? { ...item, content: presets.get(item.id)! } : item);
    }

    const db = await openDB();
    const prewrittenStores: BackupManifest['stores'] = {};
    const limits = { maxLen: 4 * 1024 * 1024, maxItems: 1000, hardMaxLen: 256 * 1024 * 1024 };
    const patches = mediaOnly ? createV2ArrayFieldWriter(zip, 'imagePatches', { limits, onSerialized }) : undefined;
    const addPatch = (store: string, keyPath: string | string[] | null, row: any) => {
        if (store === 'assets') { if (!isTextAsset(row)) return; row = withoutPetObservation(row); }
        const patch = imagePatch(store, keyPath, row, onSerialized!, false);
        if (patch) patches!.appendSync([extract(patch)]);
    };
    if (patches) {
        if (market !== null) addPatch('vr_settings', 'id', { id: MARKET_RECORD_ID, raw: market });
        for (const table of Array.from(collab.objectStoreNames)) if (isImagePatchStore('collab_' + table)) {
            for (const row of await readSpaceStore(collab, table)) addPatch('collab_' + table, collab.transaction(table).objectStore(table).keyPath, row);
        }
        const settings = localImagePatches(Object.fromEntries(keys.filter(key => !privateLocalExcluded(key)).map(key => [key, localStorage.getItem(key) ?? ''])), onSerialized!);
        if (settings) data.localImagePatches = extract(settings);
    }
    const textAssets = mode === 'text_only' ? createV2ArrayFieldWriter(zip, 'textAssets', { limits }) : undefined;
    const stickerLinks = legacyStickerLinks(await DB.getEmojis());
    const voiceIds = collectCharacterCompanionVoiceAssetIds(await readTable('characters'));
    const settingsAsset = (id: string) => ['wallpaper', 'lock_wallpaper', 'launcherWidgetImage', 'custom_font_data', 'spark_social_profile', 'spark_user_bg', 'room_custom_assets_list'].includes(id)
        || /^(?:widget_|deco_|icon_|appearance_preset_)/.test(id);
    const packAsset = (row: any, index: number): any => {
        if (mode === 'text_only') {
            if (isTextAsset(row) && !isActivityTextAsset(row.id) && !settingsAsset(row.id) && row.id !== HELP_HISTORY_KEY && row.id !== 'content_favorites_index_v1') textAssets!.appendSync([stripBackupImages(row)]);
            return exportActivityTextAsset(row);
        }
        if (mode === 'full' && row.id === 'desktop_pet_v1') return withoutPetObservation(row);
        if (mediaOnly && row.id === HELP_HISTORY_KEY) return { id: row.id, data: helpMediaHistory(row.data) };
        if (mediaOnly ? row.id === 'ls_mirror_v1' || !isMediaAsset(row) : settingsAsset(row.id)) return undefined;
        if (!mayIncludeVoiceAsset(row.id, true) || isCompanionVoiceAssetId(row.id) && !voiceIds.has(row.id) || !shouldIncludeVoiceRelatedAssetInBackup(row, true)) return undefined;
        externalizeVoiceMessageBlob(row, index, (path, blob) => zip.fileBlob!(path, blob, { compression: 'STORE' }));
        return extract(row);
    };
    const packMediaRow = (table: string, row: any): any => {
        if (table === 'characters') {
            const c = row as CharacterProfile;
            return {
                charId: c.id, vectorPet: c.chibiStudio?.vectorPet, decoration: exportDecorationMedia(c), avatar: c.avatar, companionAvatar: c.companionAvatar,
                companionTouchSettings: c.companionTouchSettings, sprites: c.sprites, dateSkinSets: c.dateSkinSets, activeSkinSetId: c.activeSkinSetId,
                customDateSprites: c.customDateSprites, spriteConfig: c.spriteConfig,
                roomItems: Object.fromEntries((c.roomConfig?.items ?? []).filter((item: any) => /^(?:data:|blobref:)/.test(item.image ?? '')).map((item: any) => [item.id, item.image])),
                backgrounds: { chat: c.chatBackground, date: c.dateBackground, dateEntry: c.dateEntryBackground, roomWall: c.roomConfig?.wallImage, roomFloor: c.roomConfig?.floorImage },
            };
        }
        if (table === 'custom_apps') return row.icon ? { id: row.id, icon: row.icon, packageIcon: row.packageIcon } : undefined;
        if (isPhotoMediaStore(table)) return photoMediaRow(table, row);
        if (table === 'messages') {
            if (stickerCard(row)) {
                const { id, charId, role, type, timestamp } = row;
                return { id, charId, role, type, timestamp, content: '', metadata: stickerCardMedia(row.metadata.scoreCard) };
            }
            return row.type === 'image' || row.type === 'emoji' || row.metadata?.cameraSnapshotRef || row.metadata?.cameraSnapshotExpired === true ? row : undefined;
        }
        return row;
    };
    const tableFields = { ...TABLE_FIELDS, ...SHARDED_ONLY_FIELDS };
    for (const table of [...Object.keys(tableFields), ...SINGLE_ROW_TABLES]) {
        const rows = await readTable(table);
        if (patches && isImagePatchStore(table)) {
            const { keyPath } = db.transaction(table).objectStore(table);
            for (const row of rows) if (row.id !== MARKET_RECORD_ID) addPatch(table, keyPath, includeApiKeys ? row : stripStoreRow(table, row));
        }
        if (mediaOnly && !MEDIA_TABLES.includes(table)) continue;
        const field = mode === 'text_only' && table === 'assets' ? 'activityTextAssets' : mediaOnly && MEDIA_FIELDS[table] || tableFields[table];
        if (field) {
            prewrittenStores[field] = await streamBackupArrayStore(zip, table, field, { onSerialized, transform: (stored, index) => {
                if (table === 'vr_settings' && stored.id === MARKET_RECORD_ID) return undefined; // 只随 sarLocalState 走
                if (table === 'assets') {
                    if (stored.id === 'ls_mirror_v1') delete stored.data?.data?.vr_fishing_market_v1;
                    filterBackupMirror(stored, data.localDocuments, SESSION_SPACE_ID, !!data.sarLocalState);
                }
                let row = portableEmojiRow(table, stored, stickerLinks);
                if (!includeApiKeys) row = stripStoreRow(table, row);
                if (table === 'assets') return packAsset(row, index);
                if (mediaOnly) row = packMediaRow(table, row);
                if (!row) return undefined;
                if (mode === 'text_only') return isOpaqueStore(table) ? { ...row, ...stripBackupImages({ icon: row.icon, packageIcon: row.packageIcon }) } : isImagePatchStore(table) ? strip(row) : row;
                return NO_IMAGE_TABLES.has(table) ? row : extract(row);
            } });
            delete data[field];
            continue;
        }
        if (mediaOnly && table === 'user_profile') { if (rows[0]) data.userProfileMedia = extract(userProfileMedia(rows[0])); continue; }
        const packed = rows.map(row => includeApiKeys ? row : stripStoreRow(table, row)).map(row => pictures ? extract(row) : strip(row));
        if (table === 'bank_data') {
            const main = packed.find(row => row.id === 'main_state');
            data.bankState = main && { ...main, id: undefined };
            data.bankDollhouse = packed.find(row => row.id === 'dollhouse_state')?.data;
        } else data[({ user_profile: 'userProfile', life_sim: 'lifeSimState', vr_music: 'vrMusicRoom', vr_guestbook: 'vrGuestbook' } as Record<string, string>)[table]] = packed[0];
    }
    if (patches) prewrittenStores.imagePatches = await patches.finish();
    if (textAssets) prewrittenStores.textAssets = await textAssets.finish();
    const prewrittenVectors = text ? await streamBackupVectors(zip) : undefined;
    await writeV2Backup(zip, data, { mode, createdAt: Date.now(), assetCount, prewrittenVectors, prewrittenStores, onSerialized });
    const { missing: lost } = await writeBlobsToZip(zip, tokens, getBlobForRef);
    missing.push(...lost.map(token => ({ id: token.slice('blobref:'.length), locations: [] })));
    for (const [name, content] of missingBackupAssetFiles(missing)) zip.file(name, content);

    return zip.generateBlob();
}
