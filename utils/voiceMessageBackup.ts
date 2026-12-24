/**
 * Voice favorites and saved Live2D companion-preset voices live in IndexedDB's
 * generic `assets` store as metadata plus raw Blob assets.
 * JSON.stringify(Blob) produces `{}`, so the normal JSON backup shards cannot
 * carry the audio bytes by themselves. Full/media backups externalize those
 * Blobs into ZIP entries and leave a small, JSON-safe marker in the asset row.
 * Ordinary speech keeps the existing local behavior and is not copied into
 * portable backups. Only explicit favorites and voice files referenced by a
 * saved Live2D preset are treated as archive items.
 */

import { VOICE_FAVORITE_AUDIO_PREFIX, VOICE_FAVORITES_INDEX_ASSET_ID } from './voiceFavorites';
import { VOICE_BACKUP_MARKER } from './backupExport';
import { indexSizeMatches } from './blobBytes';
export { VOICE_BACKUP_MARKER } from './backupExport';
import { isCompanionVoiceAssetId } from './companionVoiceAssets';

export const VOICE_MESSAGE_ASSET_PREFIX = 'voice_msg_';
export const VOICE_BACKUP_DIR = 'assets/voice-favorites';
/** 其他直接存着二进制的行，如生成的歌曲。不放在 assets/ 下：旧版本会把那里的路径都当图片展开。 */
export const ASSET_BLOB_BACKUP_DIR = 'asset-blobs';
export const COMPANION_VOICE_BACKUP_DIR = 'assets/companion-voices';
const LEGACY_VOICE_BACKUP_DIR = 'assets/chat-voices';

export interface VoiceBackupBlobMarker {
    [VOICE_BACKUP_MARKER]: true;
    path: string;
    mimeType: string;
    size: number;
}

type AssetRecord = {
    id?: unknown;
    data?: {
        blob?: unknown;
        [key: string]: unknown;
    };
    [key: string]: unknown;
};

type WriteBinaryFile = (path: string, bytes: Uint8Array) => void | Promise<void>;
type ReadBinaryFile = (path: string) => Promise<Uint8Array | null>;

const isVoiceAsset = (asset: AssetRecord): asset is AssetRecord & { id: string } => {
    if (typeof asset?.id !== 'string') return false;
    if (isCompanionVoiceAssetId(asset.id)) return true;
    if (asset.id.startsWith(VOICE_FAVORITE_AUDIO_PREFIX)) return true;
    return asset.id.startsWith(VOICE_MESSAGE_ASSET_PREFIX) && asset.data?.favorite === true;
};

const isRestorableVoiceAsset = (asset: AssetRecord): asset is AssetRecord & { id: string } => (
    typeof asset?.id === 'string'
    && (isCompanionVoiceAssetId(asset.id) || asset.id.startsWith(VOICE_FAVORITE_AUDIO_PREFIX) || asset.id.startsWith(VOICE_MESSAGE_ASSET_PREFIX))
);

/** A message recording may be a favorite. Never exclude it by key alone when
 * exporting favorites, as the flag lives in the value. */
export function mayIncludeVoiceAsset(id: string, includeFavorites: boolean): boolean {
    if (id.startsWith('tts_')) return false;
    return includeFavorites || !(isCompanionVoiceAssetId(id) || id === VOICE_FAVORITES_INDEX_ASSET_ID
        || id.startsWith(VOICE_FAVORITE_AUDIO_PREFIX) || id.startsWith(VOICE_MESSAGE_ASSET_PREFIX));
}

/**
 * Portable backups omit reproducible TTS cache rows and ordinary per-message
 * voice rows. The favorites index, favorite audio, and saved companion-preset
 * dependencies pass through in full/media mode.
 */
export const shouldIncludeVoiceRelatedAssetInBackup = (value: unknown, includeFavorites = true): boolean => {
    const asset = value as AssetRecord | null | undefined;
    if (!asset || typeof asset.id !== 'string') return true;
    if (!mayIncludeVoiceAsset(asset.id, includeFavorites)) return false;
    if (asset.id.startsWith(VOICE_MESSAGE_ASSET_PREFIX)) return asset.data?.favorite === true;
    return true;
};

export const isVoiceBackupBlobMarker = (value: unknown): value is VoiceBackupBlobMarker => {
    if (!value || typeof value !== 'object') return false;
    const marker = value as Partial<VoiceBackupBlobMarker>;
    return marker[VOICE_BACKUP_MARKER] === true
        && typeof marker.path === 'string'
        && (marker.path.startsWith(`${VOICE_BACKUP_DIR}/`)
            || marker.path.startsWith(`${COMPANION_VOICE_BACKUP_DIR}/`)
            || marker.path.startsWith(`${ASSET_BLOB_BACKUP_DIR}/`)
            || marker.path.startsWith(`${LEGACY_VOICE_BACKUP_DIR}/`))
        && typeof marker.mimeType === 'string'
        && Number.isSafeInteger(marker.size)
        && (marker.size as number) >= 0;
};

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
    const asset = value as AssetRecord;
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
    writeFile: WriteBinaryFile,
): Promise<number> {
    if (!Array.isArray(assets)) return 0;

    let written = 0;
    for (let index = 0; index < assets.length; index++) {
        const asset = assets[index] as AssetRecord;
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

/** 一行还原后要占的字节数，恢复按它分批。 */
export const voiceRowBytes = (row: any): number => isVoiceBackupBlobMarker(row?.data?.blob) ? row.data.blob.size : 0;

/** 单份文件损坏时跳过那一行，不影响其余内容。skip 只吞掉内容损坏，读文件失败照常抛出，见 backupFormat.ts 的 createDamagedPictureGuard。 */
export interface DamagedVoiceHandling {
    skip: <T>(read: () => Promise<T>) => Promise<T | null>;
    onDamaged: (assetId: string) => void | Promise<void>;
}

/** 写库前核对语音和歌曲文件，读完一份就丢，不留在内存里。缺文件时抛错。 */
export async function checkVoiceMessageBlobs(rows: readonly any[], readFile: ReadBinaryFile, damaged?: DamagedVoiceHandling): Promise<void> {
    for (const row of rows) if (isVoiceBackupBlobMarker(row?.data?.blob)) await restoreVoiceMessageBlobs([{ ...row, data: { ...row.data } }], readFile, damaged);
}

/** 把标记换回 Blob。损坏的那几行交给 damaged 处理并从 assets 里去掉；没传 damaged 时抛错。 */
export async function restoreVoiceMessageBlobs(
    assets: unknown,
    readFile: ReadBinaryFile,
    damaged?: DamagedVoiceHandling,
): Promise<number> {
    if (!Array.isArray(assets)) return 0;

    let restored = 0;
    const dropped = new Set<unknown>();
    for (const raw of assets) {
        const asset = raw as AssetRecord;
        if (typeof asset?.id !== 'string' || !asset.data || !isVoiceBackupBlobMarker(asset.data.blob)) continue;

        const marker = asset.data.blob;
        const read = async () => {
            const bytes = await readFile(marker.path);
            if (!bytes) throw new Error(`损坏的备份包：缺少语音文件 ${marker.path}，已中止导入。`);
            return bytes;
        };
        const bytes = await (damaged ? damaged.skip(read) : read());
        if (!bytes || !indexSizeMatches(marker.size, bytes.byteLength)) {
            if (!damaged) throw new Error(`损坏的备份包：语音文件 ${marker.path} 大小不符，已中止导入。`);
            await damaged.onDamaged(asset.id);
            dropped.add(raw);
            continue;
        }
        // Copy into a fresh ArrayBuffer: TS 5.7 models an arbitrary Uint8Array's
        // backing store as ArrayBufferLike (possibly SharedArrayBuffer), while
        // BlobPart deliberately accepts only ordinary ArrayBuffer views.
        const ownedBytes = new Uint8Array(bytes.byteLength);
        ownedBytes.set(bytes);
        asset.data.blob = new Blob([ownedBytes.buffer], { type: marker.mimeType || 'audio/mpeg' });
        restored++;
    }
    if (dropped.size) {
        let kept = 0;
        for (const row of assets) if (!dropped.has(row)) assets[kept++] = row;
        assets.length = kept;
    }
    return restored;
}
