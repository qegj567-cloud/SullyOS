import { isChatDraft, isDisposableLocalKey, parseLegacyCreatorDraftKey } from './localDocumentKeys';
export { isChatDraft } from './localDocumentKeys';
import { hasLocalDocument } from './localDocuments';
import { DISABLED_APPS_KEY } from './disabledApps';
import { LS_LOCAL_ALBUM_KEY as ALBUM, LS_STATE_KEY as QUEUE } from './musicStorage';

export const PENDING_DIARIES = 'os_pending_diary_writes';
export const MUSIC_DOCUMENT_KEYS = [ALBUM, QUEUE];
const SAR = ['vr_sar_club_state_v1', 'vr_sar_simulations_v1', 'vr_sar_module_shop_v1', 'vr_sar_gacha_state_v1'];
export const isPortableDocument = (key: string) => MUSIC_DOCUMENT_KEYS.includes(key) || isChatDraft(key) || key === PENDING_DIARIES || key === DISABLED_APPS_KEY
    || key.startsWith('like520_cc_draft_') && !parseLegacyCreatorDraftKey(key);
type Local = Record<string, string>;
type Mode = 'text_only' | 'media_only' | 'full';

// 旧整合包的专辑和队列可能只在镜像里。只从它取明确属于作品、草稿和进度的字段。
// 调用方传入读出的行副本，不修改本机镜像。
export function filterBackupMirror(row: any, explicit?: Record<string, unknown>, spaceId?: string, explicitSAR = false): Local {
    const fallback: Local = Object.create(null);
    if (row?.id !== 'ls_mirror_v1') return fallback;
    const serialized = typeof row.data === 'string';
    const payload = serialized ? parse(row.data) : row.data;
    const values = payload?.data;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return fallback;
    for (const [key, value] of Object.entries(values)) {
        if (isDisposableLocalKey(key) || parseLegacyCreatorDraftKey(key)) delete values[key];
        else if (typeof value === 'string' && (isPortableDocument(key) || SAR.includes(key))) {
            if (explicit && Object.hasOwn(explicit, key) || spaceId && hasLocalDocument(spaceId, key)
                || explicitSAR && SAR.includes(key)) delete values[key];
            else fallback[key] = value;
        }
    }
    if (serialized) row.data = JSON.stringify(payload);
    return fallback;
}

// 旧 iframe 在默认空间写入带真实空间编号的草稿。先按源编号归位，再分配迁入的新编号。
export function partitionCreatorDrafts(spaces: { id: string; local: Local }[]) {
    const data = spaces.find(space => space?.id === 'default')?.local;
    if (!data || typeof data !== 'object') return;
    const byId = new Map(spaces.map(space => [space?.id, space?.local]));
    for (const [key, value] of Object.entries(data)) {
        const item = parseLegacyCreatorDraftKey(key);
        if (!item) continue;
        const owner = byId.get(item.spaceId);
        if (owner && typeof owner === 'object' && !Object.hasOwn(owner, item.key)) owner[item.key] = value;
        delete data[key];
    }
}

const parse = (raw: string) => {
    try { return JSON.parse(raw); } catch { return raw; } // 受损原串仍可随整合包导出
};
const songs = (key: string, value: any): any[] => {
    const items = key === ALBUM ? value : value?.queue;
    return Array.isArray(items) ? items : [];
};
const matchable = (song: any) => song?.local === true && Number.isSafeInteger(song.id)
    && typeof song.localAssetKey === 'string' && song.localAssetKey.length > 0;

// 媒体包只带歌曲封面；歌曲先解开 JSON，旧的单用户备份恢复时也用这个形状。
export function collectLocalDocuments(mode: Mode, local: Local): Record<string, unknown> | undefined {
    const result: Record<string, unknown> = Object.create(null);
    for (const [key, raw] of Object.entries(local)) {
        if (!isPortableDocument(key) || isDisposableLocalKey(key)) continue;
        if (MUSIC_DOCUMENT_KEYS.includes(key)) {
            const value = parse(raw);
            if (mode !== 'media_only') result[key] = value;
            else {
                const covers = songs(key, value).filter(song => matchable(song) && typeof song.albumPic === 'string' && song.albumPic)
                    .map(({ id, localAssetKey, albumPic }) => ({ id, local: true, localAssetKey, albumPic }));
                if (covers.length) result[key] = key === ALBUM ? covers : { queue: covers };
            }
        } else if (mode !== 'media_only') result[key] = raw;
    }
    return Object.keys(result).length ? result : undefined;
}

export function documentEntries(data: unknown): Local {
    const result: Local = Object.create(null);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return result;
    for (const [key, value] of Object.entries(data)) {
        if (!isPortableDocument(key) || isDisposableLocalKey(key)) continue;
        if (typeof value === 'string') result[key] = value;
        else if (MUSIC_DOCUMENT_KEYS.includes(key) && value && typeof value === 'object') result[key] = JSON.stringify(value);
    }
    return result;
}

// 媒体包只给已有的同一首本地作品补空缺封面。保留后来换过的封面、歌词、队列和播放位置。
export function musicCoverPatches(incoming: Local, storage: Pick<Storage, 'getItem'>): Local {
    const result: Local = Object.create(null);
    for (const key of MUSIC_DOCUMENT_KEYS) {
        if (!incoming[key]) continue;
        const local = storage.getItem(key);
        if (!local) continue;
        const saved = parse(local);
        const images = new Map<string, string>();
        for (const song of songs(key, parse(incoming[key]))) {
            if (matchable(song) && typeof song.albumPic === 'string' && song.albumPic && !song.albumPic.startsWith('assets/')) {
                images.set(JSON.stringify([song.id, song.localAssetKey]), song.albumPic);
            }
        }
        let changed = false;
        for (const song of songs(key, saved)) {
            if (!matchable(song) || song.albumPic || song.albumFields?.includes?.('albumPic')) continue;
            const pic = images.get(JSON.stringify([song.id, song.localAssetKey]));
            if (pic) { song.albumPic = pic; changed = true; }
        }
        if (changed) result[key] = JSON.stringify(saved);
    }
    return result;
}

/** 恢复文字包时，本机同一首本地作品的封面留着。 */
export function withLocalCovers(incoming: Local, storage: Pick<Storage, 'getItem'>): Local {
    const current = Object.fromEntries(MUSIC_DOCUMENT_KEYS.map(key => [key, storage.getItem(key) ?? '']));
    return { ...incoming, ...musicCoverPatches(current, { getItem: key => incoming[key] ?? null }) };
}

// 备份证明不了远端有没有收到这篇日记。保留正文，但不能让导入本身触发对外发送。
// 设备上已有的任务按原状态保留，同一 id 不重复入队。
export function mergeDiaryDrafts(incoming: string, current: string | null): string {
    const previous = current === null ? [] : parse(current);
    const entries = parse(incoming);
    if (!Array.isArray(previous) || !Array.isArray(entries)) {
        if (!current || current === incoming) return incoming;
        throw new Error('待写日记格式异常，已保留本机队列');
    }
    const ids = new Set(previous.map(item => item?.id));
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object' || ids.has(entry.id)) continue;
        previous.push({ ...entry, restored: true });
        ids.add(entry.id);
    }
    return JSON.stringify(previous);
}

export function restoreLocalDocuments(data: unknown, mirror: Local, mediaOnly: boolean, textOnly = false) {
    const entries = { ...mirror, ...documentEntries(data) };
    const local = mediaOnly ? musicCoverPatches(entries, localStorage) : textOnly ? withLocalCovers(entries, localStorage) : entries;
    for (const [key, value] of Object.entries(local)) {
        localStorage.setItem(key, key === PENDING_DIARIES ? mergeDiaryDrafts(value, localStorage.getItem(key)) : value);
    }
}
