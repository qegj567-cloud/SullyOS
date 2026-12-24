/**
 * 本地曲库：用户从系统文件选择器导入的音频文件。
 *
 * 文件原样存进独立的 IndexedDB 库（不解码、不转 base64），播放时按条取出 Blob 交给 object URL。
 * 曲目信息和文件分两张表放，列曲目时不碰文件本身。
 * 这个库不进备份、各用户空间共用，原因见 docs/local-music.md。
 */
import type { Song } from '../context/MusicContext';
import { readPickedFile } from './blobBytes';

export const LOCAL_MUSIC_DB = 'sully-local-music';

/**
 * 选音频文件用的 accept。iOS 的文件选择器只认 `audio/*` 时会把 m4a、wav、aac 等文件全部置灰，
 * 必须同时写明扩展名才能选中（模拟器实测，见 docs/ios-package.md）。
 */
export const AUDIO_FILE_ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.aiff,.aif,.caf';
const TRACKS = 'tracks';
const FILES = 'files';

export interface LocalTrack {
    /** 负数：和网易云歌曲 id（正数）共用 Song.id，不能撞上。 */
    id: number;
    name: string;
    type: string;
    size: number;
    addedAt: number;
}

let database: Promise<IDBDatabase> | undefined;

function open(): Promise<IDBDatabase> {
    if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(LOCAL_MUSIC_DB, 1);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(TRACKS, { keyPath: 'id' });
            request.result.createObjectStore(FILES);
        };
        request.onerror = () => { database = undefined; reject(request.error); };
        request.onblocked = () => { database = undefined; reject(new Error('本地音乐正在另一个页面中使用，请关闭后重试')); };
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => { db.close(); database = undefined; };
            resolve(db);
        };
    });
    return database;
}

function completed(tx: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error('本地音乐保存已中止'));
    });
}

function result<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/** 曲名默认取文件名去掉扩展名。 */
export const trackNameFromFile = (fileName: string): string =>
    fileName.replace(/\.[^./\\]+$/, '').trim() || fileName;

/**
 * 逐个文件写入，每个文件一个事务：中途配额不够时，前面已导入的照常保留，错误抛给调用方。
 * 单个文件读不出时跳过它，记进 failed，后面的继续。
 * 系统选择器偶尔会放进非音频文件，带了别的 MIME 的跳过；没有 MIME 的交给播放器去认。
 */
export async function importLocalTracks(files: Iterable<File>): Promise<{ imported: LocalTrack[]; failed: Array<{ name: string; reason: string }> }> {
    const db = await open();
    const base = Date.now();
    const imported: LocalTrack[] = [], failed: Array<{ name: string; reason: string }> = [];
    let seq = 0;
    for (const file of files) {
        if (file.type && !file.type.startsWith('audio/')) continue;
        let blob: Blob;
        try { blob = await readPickedFile(file); }
        catch (error) {
            console.warn(`[localMusic] 第 ${imported.length + failed.length + 1} 个文件读取失败，已跳过`, error);
            failed.push({ name: file.name, reason: error instanceof Error && error.message ? error.message : '文件内容无法读取' });
            continue;
        }
        const track: LocalTrack = {
            id: -(base * 1000 + seq++),
            name: trackNameFromFile(file.name),
            type: file.type,
            size: blob.size,
            addedAt: base,
        };
        const tx = db.transaction([TRACKS, FILES], 'readwrite');
        tx.objectStore(TRACKS).add(track);
        tx.objectStore(FILES).add(blob, track.id);
        await completed(tx);
        imported.push(track);
    }
    return { imported, failed };
}

/** 按导入顺序列出（id 越接近 0 越早导入）。 */
export async function listLocalTracks(): Promise<LocalTrack[]> {
    const db = await open();
    const tracks = await result<LocalTrack[]>(db.transaction(TRACKS, 'readonly').objectStore(TRACKS).getAll());
    return tracks.sort((a, b) => b.id - a.id);
}

export async function readLocalTrackFile(id: number): Promise<Blob | undefined> {
    const db = await open();
    return result<Blob | undefined>(db.transaction(FILES, 'readonly').objectStore(FILES).get(id));
}

export async function deleteLocalTrack(id: number): Promise<void> {
    const db = await open();
    const tx = db.transaction([TRACKS, FILES], 'readwrite');
    tx.objectStore(TRACKS).delete(id);
    tx.objectStore(FILES).delete(id);
    await completed(tx);
}

export const localTrackToSong = (track: LocalTrack): Song => ({
    id: track.id,
    name: track.name,
    artists: '',
    album: '',
    albumPic: '',
    duration: 0,
    fee: 0,
    local: true,
    localFileId: track.id,
    localMimeType: track.type || undefined,
});
