import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share, type ShareOptions } from '@capacitor/share';
import type { RestoredListenerEvent } from '@capacitor/app';
import { retainBrowserDownload } from './backupArchive';
import { ANDROID_BACKUP_SHARE_KEY, getBackupReminderState, markBackupDone } from './backupReminder';
import type { ShareCardOptions } from './pngShare';
import { stripImageMetadataInText } from './imageMetadata';

export interface ShareOrDownloadOptions {
    /** 有可导入内容的分享入口：打开 PNG 分享卡编辑器，并保留原格式导出。 */
    card?: ShareCardOptions;
    /** 文件文本内容（目前导出都是文本，如 JSON / txt）。 */
    content: string;
    /** 带扩展名的文件名，如 `worldbook.json`。 */
    fileName: string;
    /** MIME 类型，默认 `application/json`。 */
    mimeType?: string;
    /** 系统 / Web 分享面板标题，默认取文件名。 */
    shareTitle?: string;
}

export interface ShareOrDownloadBlobOptions {
    card?: ShareCardOptions;
    blob: Blob;
    fileName: string;
    shareTitle?: string;
    /** 大型 ZIP 在原生 WebView 中分片转 base64 并追加写盘，避免一次性读入导致 OOM。 */
    nativeChunked?: boolean;
    /** Android may recreate the WebView while the system backup is being shared. */
    systemBackup?: boolean;
    /** 网页端明确显示为“下载”的入口跳过 Web Share；原生 App 仍使用系统分享。 */
    preferDownloadOnWeb?: boolean;
    /** 调用方在自己的界面上提示失败：分享出错只记警告，不再进「查看报错」，免得同一次失败出现两处。 */
    handlesFailure?: boolean;
}

const NATIVE_WRITE_CHUNK_SIZE = 3 * 1024 * 1024;

let androidShareOpen = false;

async function shareNativeFile(options: ShareOptions, systemBackup = false): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') { await Share.share(options); return; }
    if (androidShareOpen) throw new Error('请先完成当前文件分享');
    androidShareOpen = true;
    // A restored Share result only contains the plugin/method name. Keep its purpose
    // on this device and replace an abandoned marker before *any* other file share.
    try {
        if (systemBackup) localStorage.setItem(ANDROID_BACKUP_SHARE_KEY, String(Date.now()));
        else localStorage.removeItem(ANDROID_BACKUP_SHARE_KEY);
    } catch { /* Sharing still works when local storage is unavailable. */ }
    try {
        await Share.share(options);
    } finally {
        androidShareOpen = false;
        try { localStorage.removeItem(ANDROID_BACKUP_SHARE_KEY); } catch { /* storage unavailable */ }
    }
}

export function handleRestoredBackupShare(result: RestoredListenerEvent): void {
    if (result.pluginId !== 'Share' || result.methodName !== 'share' || androidShareOpen) return;
    let startedAt: number;
    try {
        startedAt = Number(localStorage.getItem(ANDROID_BACKUP_SHARE_KEY));
        localStorage.removeItem(ANDROID_BACKUP_SHARE_KEY);
    } catch { return; }
    // 进程被回收说明用户已切去目标 App；新进程里插件丢了 stopped 标记，回执总是 Share canceled，照样算交出。
    if (!result.success && !isShareCancelled(result.error)) return;
    if (Number.isFinite(startedAt) && startedAt > 0 && startedAt > getBackupReminderState().lastBackupAt) {
        markBackupDone();
    }
}

// Capacitor's iOS and Android plugins reject with this message (without AbortError).
const isShareCancelled = (error: any): boolean => error?.name === 'AbortError'
    || /^share cancel(?:ed|led)$/i.test(String(error?.message || '').trim());

const blobToBase64 = (blob: Blob): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
        const dataUrl = String(reader.result || '');
        const comma = dataUrl.indexOf(',');
        if (comma < 0) reject(new Error('文件编码失败'));
        else resolve(dataUrl.slice(comma + 1));
    };
    reader.onerror = () => reject(reader.error || new Error('文件读取失败'));
    reader.readAsDataURL(blob);
});

const base64ToBlob = (value: string, mimeType: string): Blob => {
    const base64 = value.includes(',') ? value.slice(value.indexOf(',') + 1) : value;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: mimeType });
};

/** Fetch a downloadable blob, using native HTTP as a CORS-free fallback in Capacitor. */
export async function fetchBlobForShare(sourceUrl: string, fallbackMimeType = 'application/octet-stream', options?: RequestInit & { __sullyHandlesFailure?: boolean }): Promise<Blob> {
    try {
        const response = await fetch(sourceUrl, options);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        if (!blob.size) throw new Error('文件为空');
        return blob;
    } catch (webError) {
        if (!Capacitor.isNativePlatform() || !/^https?:\/\//i.test(sourceUrl)) throw webError;
        const response = await CapacitorHttp.request({ url: sourceUrl, method: 'GET', responseType: 'blob' });
        if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
        const blob = base64ToBlob(String(response.data || ''), String(response.headers?.['content-type'] || fallbackMimeType));
        if (!blob.size) throw new Error('文件为空');
        return blob;
    }
}

/**
 * 保存二进制媒体：原生壳写缓存并调系统分享，移动浏览器优先 Web Share，
 * 桌面浏览器才使用 a.download。WebView 普遍不可靠的裸 download 点击只作为末级兜底。
 */
export async function shareOrDownloadBlob(options: ShareOrDownloadBlobOptions): Promise<'shared' | 'downloaded' | 'cancelled'> {
    const { blob, fileName, shareTitle = fileName, nativeChunked = false, preferDownloadOnWeb = false } = options;
    const reportFailure = options.handlesFailure ? console.warn : console.error;
    if (!(blob instanceof Blob) || blob.size === 0) throw new Error('文件为空，无法保存');
    if (options.card) {
        const { openShareCardDialog } = await import('../components/share/ShareCardDialog');
        return openShareCardDialog(options, options.card);
    }

    const nativePlatform = Capacitor.isNativePlatform();
    let nativeFailure: unknown = null;
    if (nativePlatform) {
        const tempName = `${fileName}.${Date.now()}.part`;
        try {
            if (nativeChunked && blob.size > NATIVE_WRITE_CHUNK_SIZE) {
                for (let start = 0, index = 0; start < blob.size; start += NATIVE_WRITE_CHUNK_SIZE, index += 1) {
                    const data = await blobToBase64(blob.slice(start, Math.min(start + NATIVE_WRITE_CHUNK_SIZE, blob.size)));
                    if (index === 0) {
                        await Filesystem.writeFile({ path: tempName, data, directory: Directory.Cache });
                    } else {
                        await Filesystem.appendFile({ path: tempName, data, directory: Directory.Cache });
                    }
                }
                await Filesystem.rename({ from: tempName, to: fileName, directory: Directory.Cache });
            } else {
                await Filesystem.writeFile({
                    path: fileName,
                    data: await blobToBase64(blob),
                    directory: Directory.Cache,
                });
            }
            const uriResult = await Filesystem.getUri({ directory: Directory.Cache, path: fileName });
            await shareNativeFile({ title: shareTitle, files: [uriResult.uri] }, options.systemBackup);
            return 'shared';
        } catch (error: any) {
            // 原生壳的系统备份拉起分享面板就算交出：Android 插件对弹窗式的保存/发送也报 Share canceled，和关掉面板分不出来。
            if (isShareCancelled(error)) return options.systemBackup ? 'shared' : 'cancelled';
            reportFailure('Native Blob Share Error', error);
            nativeFailure = error;
            if (nativeChunked) {
                try { await Filesystem.deleteFile({ path: tempName, directory: Directory.Cache }); } catch { /* best effort */ }
            }
        }
    }

    if (!nativePlatform) retainBrowserDownload(blob);
    try {
        const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
        const canShareFile = typeof navigator !== 'undefined'
            && !preferDownloadOnWeb
            && typeof navigator.share === 'function'
            && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }));
        if (canShareFile) {
            await navigator.share({ title: shareTitle, files: [file] });
            return 'shared';
        }
    } catch (error: any) {
        // Web Share 只在关掉面板时报 AbortError、选了目标才 resolve，取消分得清，系统备份也照实报取消。
        if (isShareCancelled(error)) return 'cancelled';
        const expectedPermissionFallback = error?.name === 'NotAllowedError'
            || /permission denied|not allowed|user activation/i.test(String(error?.message || error));
        if (!expectedPermissionFallback) reportFailure('Web Blob Share Error', error);
    }

    // 原生壳绝不能伪装成“浏览器已下载”：WebView 的 a.download 正是最常见的无反应来源。
    if (nativePlatform) {
        throw nativeFailure instanceof Error ? nativeFailure : new Error('无法拉起系统文件分享');
    }

    downloadBlob(blob, fileName);
    return 'downloaded';
}

function downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 一次交出几张图：能分享就合成一次系统分享，不能就逐个下载。大文件走 shareOrDownloadBlob。 */
export async function shareOrDownloadImages(files: File[], shareTitle: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
    if (Capacitor.isNativePlatform()) {
        const uris: string[] = [];
        for (const file of files) {
            await Filesystem.writeFile({ path: file.name, data: await blobToBase64(file), directory: Directory.Cache });
            uris.push((await Filesystem.getUri({ path: file.name, directory: Directory.Cache })).uri);
        }
        try {
            await shareNativeFile({ title: shareTitle, files: uris });
            return 'shared';
        } catch (error) {
            if (isShareCancelled(error)) return 'cancelled';
            throw error;
        }
    }
    try {
        if (navigator.canShare?.({ files })) {
            await navigator.share({ title: shareTitle, files });
            return 'shared';
        }
    } catch (error) {
        if (isShareCancelled(error)) return 'cancelled';
        // Chromium 一次最多分享 10 个文件、合计 50 MB，超了 canShare 照样返回 true，到 share 才拒绝，这时改成下载
        console.warn('Web Share Images', error);
    }
    for (const file of files) {
        downloadBlob(file, file.name);
        // 连着点得太快，有的浏览器只下得到最后一个
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    return 'downloaded';
}

/**
 * 强制拉起分享的文件导出：原生（Capacitor Share）→ Web Share API → 浏览器下载兜底。
 *
 * SullyOS 常被包成移动端 WebView / 原生壳，这类环境里 `<a download>` 往往不触发任何东西，
 * 直接下载会「点了没反应 = 导不出来」。所以先尝试调起系统 / 浏览器的分享面板把文件送出去，
 * 只有在既没有原生分享、也没有 Web Share 能力时，才退回到浏览器下载。
 *
 * 与 apps/Character.tsx 的角色卡导出保持一致的三级兜底策略。
 *
 * @returns `'shared'` 已调起分享面板；`'downloaded'` 走了浏览器下载兜底。
 */
export async function shareOrDownloadFile(options: ShareOrDownloadOptions & { card?: undefined }): Promise<'shared' | 'downloaded'>;
export async function shareOrDownloadFile(options: ShareOrDownloadOptions): Promise<'shared' | 'downloaded' | 'cancelled'>;
export async function shareOrDownloadFile(options: ShareOrDownloadOptions): Promise<'shared' | 'downloaded' | 'cancelled'> {
    const { fileName, mimeType = 'application/json', shareTitle = fileName } = options;
    // 内嵌的图片可能是照片原文件，交出去之前去掉拍摄地点等附带信息（docs/png-sharing.md）
    const content = await stripImageMetadataInText(options.content);
    if (options.card) return shareOrDownloadBlob({ blob: new Blob([content], { type: mimeType }), fileName, shareTitle, card: options.card });

    // 1) 原生平台：写缓存 → 取 URI → 调起系统分享面板。
    const nativePlatform = Capacitor.isNativePlatform();
    let nativeFailure: unknown = null;
    if (nativePlatform) {
        try {
            await Filesystem.writeFile({
                path: fileName,
                data: content,
                directory: Directory.Cache,
                encoding: Encoding.UTF8,
            });
            const uriResult = await Filesystem.getUri({
                directory: Directory.Cache,
                path: fileName,
            });
            await shareNativeFile({
                title: shareTitle,
                files: [uriResult.uri],
            });
            return 'shared';
        } catch (e) {
            // 原生插件失败后仍尝试 Web Share；若也不可用则明确报错，不伪装成已下载。
            console.error('Native Export Error', e);
            nativeFailure = e;
        }
    }

    // 2) Web Share API（移动端浏览器 / 支持的 WebView）。
    try {
        const file = new File([content], fileName, { type: mimeType });
        const canShareFile = typeof navigator !== 'undefined'
            && typeof navigator.share === 'function'
            && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] }));

        if (canShareFile) {
            await navigator.share({
                title: shareTitle,
                files: [file],
            });
            return 'shared';
        }
    } catch (e: any) {
        // 用户取消（AbortError）与不支持的情况都继续走下载兜底，保证一定能拿到文件。
        if (e?.name !== 'AbortError') {
            console.error('Web Share Export Error', e);
        }
    }

    if (nativePlatform) {
        throw nativeFailure instanceof Error ? nativeFailure : new Error('无法拉起系统文件分享');
    }

    // 3) 浏览器下载兜底。
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return 'downloaded';
}
