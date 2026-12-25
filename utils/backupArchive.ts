import { openBackupArchiveWriter, type BackupArchiveEntryOptions, type BackupArchiveFile } from './backupArchiveWriter';

// 导出的临时文件从生成起一直持锁，直到用完释放。交出去的 Blob 还有人拿着（分享到一半、正在上传、又导出了一次）就不删；
// 没人记得释放的，等 Blob 被回收时删。
const exportedFiles = typeof FinalizationRegistry === 'function'
    ? new FinalizationRegistry<() => Promise<void>>(dispose => discard(dispose))
    : undefined;
const releaseFiles = new WeakMap<Blob, { dispose: () => Promise<void>; shelf: Array<() => Promise<void>> }>();
/** 交给浏览器下载的最近两份各自的删除动作，旧的在前。备份和表情包各留各的：导出几个表情包不能挤掉正在下载的大备份。 */
const keptBackups: Array<() => Promise<void>> = [], keptPacks: Array<() => Promise<void>> = [];
const discard = (dispose: () => Promise<void>) => { void dispose().catch(error => console.warn('[backup] 临时文件清理失败', error)); };

/**
 * 浏览器的 <a download> 没有完成信号，离开页面后下载也可能还没结束，手动下载链接也可能稍后才点。
 * 留着最近两份：刚导出的，和可能还在写盘的上一份；再来一份才删最早的。
 * 这两份不再等回收：靠变量引用着 Blob 不够，只写不读的变量会被压缩器删掉。
 * 由公共的网页保存流程调用（shareExport.ts）；只管背后是临时文件的，普通 Blob 不受影响，也不会把它们顶掉。
 */
export function retainBrowserDownload(blob: Blob) {
    const file = releaseFiles.get(blob);
    if (!file || file.shelf.includes(file.dispose)) return;
    exportedFiles?.unregister(blob);
    file.shelf.push(file.dispose);
    if (file.shelf.length > 2) discard(file.shelf.shift()!);
}

/** 把写好的归档交给调用方。写在内存里的没有文件要删，不登记。WebKit 319985：落在磁盘上的文件直接上传会发出 0 字节，切片是绕法（不复制数据）。 */
export function exportedBlob(file: BackupArchiveFile, onDisk: boolean, shelf = keptBackups): Blob {
    const blob = file.blob.slice(0, file.size, 'application/zip');
    if (!onDisk) return blob;
    exportedFiles?.register(blob, file.dispose, blob);
    releaseFiles.set(blob, { dispose: file.dispose, shelf });
    return blob;
}

/** 系统分享和上传知道自己什么时候用完，用完就删，不等回收。 */
export async function releaseBackupBlob(blob: Blob) {
    const file = releaseFiles.get(blob);
    if (!file) return;
    if (file.shelf.includes(file.dispose)) file.shelf.splice(file.shelf.indexOf(file.dispose), 1);
    exportedFiles?.unregister(blob);
    releaseFiles.delete(blob);
    await file.dispose();
}

/** 小体积归档（表情包导出）：先收齐条目，再按加入的顺序写成一个 ZIP。 */
export function createBackupArchive() {
    const entries = new Map<string, { blob: Blob; options?: BackupArchiveEntryOptions }>();
    const fileBlob = (name: string, blob: Blob, options?: BackupArchiveEntryOptions) => {
        if (entries.has(name)) throw new Error(`备份文件重复：${name}`);
        entries.set(name, { blob, options });
    };
    return {
        fileBlob,
        file: (name: string, data: string | Uint8Array, options?: BackupArchiveEntryOptions) => fileBlob(name, new Blob([data as BlobPart]), options),
        async generateBlob(): Promise<Blob> {
            const writer = await openBackupArchiveWriter({ limitMemoryFallback: true });
            try {
                for (const [name, { blob, options }] of entries) await writer.add(name, blob, options);
                return exportedBlob(await writer.close(), writer.onDisk, keptPacks);
            } catch (error) {
                await writer.abort();
                throw error;
            }
        },
    };
}
