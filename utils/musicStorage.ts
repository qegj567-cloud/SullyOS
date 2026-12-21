import type { Song } from '../context/MusicContext';
import { flushLocalDocuments } from './localDocuments';

export const LS_LOCAL_ALBUM_KEY = 'sully_music_local_album_v1';
export const LS_STATE_KEY = 'sully_music_state_v1';

type SharedField = 'albumPic' | 'localLyrics';
type StoredSong = Song & { albumFields?: SharedField[] };
type QueueState = { queue: Song[]; idx: number };

// 同一份录音才可以引用专辑。云端歌曲、用户导入的文件、队列独有的封面或歌词原样保留。
const matches = (song: Song, original?: Song): original is Song =>
  !!(song?.local && original?.local && song.localAssetKey && song.localAssetKey === original.localAssetKey);

export function compactMusicQueue(queue: Song[], album: Song[]): StoredSong[] {
  const byId = new Map(album.map(song => [song.id, song]));
  return queue.map((song: StoredSong) => {
    const original = byId.get(song.id);
    if (!matches(song, original) || song.albumFields) return song;
    const fields: SharedField[] = [];
    const row: StoredSong = { ...song };
    if (song.albumPic && song.albumPic === original.albumPic) {
      row.albumPic = '';
      fields.push('albumPic');
    }
    if (song.localLyrics && song.localLyrics === original.localLyrics) {
      delete row.localLyrics;
      fields.push('localLyrics');
    }
    if (fields.length) row.albumFields = fields;
    return row;
  });
}

export function expandMusicQueue(queue: StoredSong[], album: Song[]): Song[] {
  const byId = new Map(album.map(song => [song.id, song]));
  return queue.map(song => {
    if (!Array.isArray(song.albumFields)) return song;
    const original = byId.get(song.id);
    if (!matches(song, original)) return song;
    const { albumFields, ...row } = song;
    if (albumFields.includes('albumPic')) row.albumPic = original.albumPic;
    if (albumFields.includes('localLyrics')) row.localLyrics = original.localLyrics;
    return row;
  });
}

function validSongs(value: unknown): value is Song[] {
  return Array.isArray(value) && value.every(item => item && typeof item === 'object');
}

export function readMusicAlbum(raw = localStorage.getItem(LS_LOCAL_ALBUM_KEY)): Song[] {
  const album = raw === null ? [] : JSON.parse(raw);
  if (!validSongs(album)) throw new Error('专辑数据无法读取，原档已保留');
  return album;
}

export function readMusicQueue(album: Song[], raw = localStorage.getItem(LS_STATE_KEY)): QueueState {
  if (raw === null) return { queue: [], idx: -1 };
  const stored = JSON.parse(raw);
  if (!validSongs(stored?.queue)) throw new Error('播放队列无法读取，原档已保留');
  return { ...stored, queue: expandMusicQueue(stored.queue, album), idx: typeof stored.idx === 'number' ? stored.idx : -1 };
}

export function serializeMusicQueue(state: QueueState, album: Song[]): string {
  return JSON.stringify({ ...state, queue: compactMusicQueue(state.queue, album) });
}

// 从当前空间的最新完整文档读改写，保留 iOS 包里隐藏的网易云曲目。
// 新增或重录同步替换队列项，移出专辑前先展开引用，队列仍能播放原有版本。
export async function changeMusicAlbum(songOrId: Song | number, select = false) {
  const beforeAlbum = localStorage.getItem(LS_LOCAL_ALBUM_KEY);
  const beforeQueue = localStorage.getItem(LS_STATE_KEY);
  const current = readMusicAlbum(beforeAlbum);
  const state = readMusicQueue(current, beforeQueue);
  const id = typeof songOrId === 'number' ? songOrId : songOrId.id;
  const album = current.filter(item => item.id !== id);
  if (typeof songOrId !== 'number') {
    album.unshift(songOrId);
    state.queue = state.queue.map(item => item.local && item.id === id ? songOrId : item);
    if (select) {
      state.idx = state.queue.indexOf(songOrId);
      if (state.idx < 0) state.idx = state.queue.push(songOrId) - 1;
    }
  }
  const afterAlbum = JSON.stringify(album);
  const afterQueue = beforeQueue !== null || select ? serializeMusicQueue(state, album) : null;
  // 两个键同批提交。旧版同步 Storage 在第二次写入抛错时也要恢复专辑。
  if (afterAlbum !== beforeAlbum) localStorage.setItem(LS_LOCAL_ALBUM_KEY, afterAlbum);
  try {
    if (afterQueue !== null && afterQueue !== beforeQueue) localStorage.setItem(LS_STATE_KEY, afterQueue);
  } catch (error) {
    if (afterAlbum !== beforeAlbum && localStorage.getItem(LS_LOCAL_ALBUM_KEY) === afterAlbum) {
      if (beforeAlbum === null) localStorage.removeItem(LS_LOCAL_ALBUM_KEY);
      else localStorage.setItem(LS_LOCAL_ALBUM_KEY, beforeAlbum);
    }
    throw error;
  }
  await flushLocalDocuments();
}
