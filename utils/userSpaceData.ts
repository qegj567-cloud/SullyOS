import { prepareInheritedHistory } from './characterTransferHistory';
import { DB, openSpaceDB } from './db';
import type { CharacterProfile } from '../types';
import { createLocalId } from './localId';
import { migrateDataUrlToRef } from './blobRef';
import { collectCharacterCompanionVoiceAssetIds, omitMissingCompanionRecordings } from './companionPresets';
import { blobStore } from './blobStore';
import { withSharedAssetLock } from './sharedAssetLock';
import { VR_LIBRARY_RECORD } from './vrWorld/library';
import { listUserSpaces, saveUserSpaces, selectUserSpace, SESSION_SPACE_ID, rawSpaceStorage, assertUserSpaceAvailable, type UserSpace } from './userSpaces';
import { flushLocalDocuments, resetLocalDocuments } from './localDocuments';
import { beginUserSpaceTransition, cancelUserSpaceTransition } from './userSpaceTransition';
import { deleteSpaceSafetySnapshots, resetAllCharacterSafetySnapshots, scheduleCharacterSafetySnapshot } from './characterSafetySnapshots';

const spaceIdFromDbName = (name: string) => name.startsWith('AetherOS_Data__') ? name.slice('AetherOS_Data__'.length) : name === 'AetherOS_Data' ? 'default' : '';

export function readSpaceRow<T = any>(db: IDBDatabase, store: string, key: IDBValidKey): Promise<T | undefined> {
    if (!db.objectStoreNames.contains(store)) return Promise.resolve(undefined);
    return new Promise((resolve, reject) => {
        const req = db.transaction(store).objectStore(store).get(key);
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
}

export function readSpaceStore<T = any>(db: IDBDatabase, store: string): Promise<T[]> {
    if (!db.objectStoreNames.contains(store)) return Promise.resolve([]);
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store), req = tx.objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
}
export async function assertUniqueSpaceCharacters(incoming: Map<string, Array<{ id: string }>>) {
    const owners = new Map<string, string>();
    const spaces = new Set([...listUserSpaces().map(s => s.id), ...incoming.keys()]);
    for (const spaceId of spaces) {
        const chars = incoming.get(spaceId) ?? await readSpaceStore(await openSpaceDB(spaceId), 'characters');
        for (const char of chars) {
            if (owners.has(char.id) && owners.get(char.id) !== spaceId) throw new Error('备份中的角色编号已属于另一个用户空间。恢复原存档请切换至原用户；从其他网址或 App 迁入请使用「设置」中的「迁入独立用户」，将自动新建用户并保留聊天和记忆。');
            owners.set(char.id, spaceId);
        }
    }
}
export function commitSpaceRows(db: IDBDatabase, tables: Record<string, any[]>, replace = false, insertOnly: string[] = []): Promise<void> {
    if (!Object.keys(tables).length) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(Object.keys(tables), 'readwrite');
        tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('用户空间保存失败'));
        try {
        for (const [name, rows] of Object.entries(tables)) {
            const store = tx.objectStore(name);
            if (replace) store.clear();
            for (const row of rows) insertOnly.includes(name) ? store.add(row) : store.put(row);
        }
        } catch (error) { tx.abort(); reject(error); }
    }).then(async () => {
        const spaceId = spaceIdFromDbName(db.name);
        if (!spaceId || !Object.prototype.hasOwnProperty.call(tables, 'characters')) return;
        if (replace) await deleteSpaceSafetySnapshots(spaceId);
        for (const row of tables.characters || []) {
            if (row?.id && typeof row.name === 'string') scheduleCharacterSafetySnapshot(spaceId, row);
        }
    });
}
/**
 * 替换模式下清空一张表。keepIds 是本机专属、导出时被滤掉的行（如 assets 的 ls_mirror_v1、user_spaces_catalog_v1），
 * 和清空放在同一个事务里补回去：之后逐页写入时中途失败，这些行也还在。
 */
export function clearSpaceTable(db: IDBDatabase, table: string, keepIds: string[] = [], firstRows: readonly unknown[] = []): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table);
        // 请求按发出顺序执行：先读出要留的行，清空完成后再写回。
        const kept = keepIds.map(id => store.get(id));
        store.clear().onsuccess = () => {
            try {
                for (const req of kept) if (req.result !== undefined) store.put(req.result);
                for (const row of firstRows) store.put(row);
            } catch (error) { tx.abort(); reject(error); }
        };
        tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('用户空间保存失败'));
    }).then(async () => {
        const spaceId = spaceIdFromDbName(db.name);
        if (spaceId && table === 'characters') await deleteSpaceSafetySnapshots(spaceId);
    });
}
const waitUntilVisible = (doc: Document) => new Promise<void>(resolve => {
    if (doc.visibilityState !== 'hidden') { resolve(); return; }
    const onChange = () => { if (doc.visibilityState !== 'hidden') { doc.removeEventListener('visibilitychange', onChange); resolve(); } };
    doc.addEventListener('visibilitychange', onChange);
});
/**
 * iOS 挂起切到后台约一分钟的页面时，进行中的写库事务会被中止且不给原因（docs/backup-pipeline.md「平台事实」）。
 * 这次尝试期间页面进过后台、失败又不是带名字的数据库错误（配额满、数据无效等），就等页面回到前台再整个重做一次。
 * 只用于可以原样重做的写入（按主键覆盖的一页、清空并补回、只增的图片）。页面一直在前台时的失败照常抛出，不会无限重试。
 */
export async function retryAfterSuspend<T>(write: () => Promise<T>, onRetry?: () => void): Promise<T> {
    const doc = typeof document === 'undefined' ? undefined : document;
    for (;;) {
        let wentHidden = doc?.visibilityState === 'hidden';
        const onChange = () => { if (doc?.visibilityState === 'hidden') wentHidden = true; };
        doc?.addEventListener('visibilitychange', onChange);
        try { return await write(); }
        catch (error) {
            if (!doc || !wentHidden || (error instanceof DOMException && error.name !== 'AbortError')) throw error;
        } finally { doc?.removeEventListener('visibilitychange', onChange); }
        await waitUntilVisible(doc);
        onRetry?.();
    }
}
export async function createUserSpace(name: string): Promise<UserSpace> {
    return withSharedAssetLock('exclusive', () => createUserSpaceUnderLease(name));
}
async function createUserSpaceUnderLease(name: string): Promise<UserSpace> {
    if (!name.trim()) throw new Error('请填写用户名称');
    const space = { id: createLocalId(), name: name.trim() };
    // createLocalId uses a hyphen separator; the catalog uses a restricted, portable ID.
    space.id = `u_${space.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const db = await openSpaceDB(space.id);
    await commitSpaceRows(db, { user_profile: [{ id: 'me', name: space.name, bio: '', avatar: '' }] });
    saveUserSpaces([...listUserSpaces(), space]);
    await persistSpaceCatalog();
    return space;
}
export async function persistSpaceCatalog() {
    const db = await openSpaceDB('default');
    await commitSpaceRows(db, { assets: [{ id: 'user_spaces_catalog_v1', data: JSON.stringify(listUserSpaces()) }] });
}
export async function restoreSpaceCatalog() {
    if (rawSpaceStorage?.getItem('sully_user_spaces_v1')) return;
    const db = await openSpaceDB('default');
    const mirror = await new Promise<any>((resolve, reject) => {
        const req = db.transaction('assets').objectStore('assets').get('user_spaces_catalog_v1');
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    if (mirror?.data) saveUserSpaces(JSON.parse(mirror.data));
}
// A missing/old native bridge must not strand an already deleted space.
export async function forgetSpacePetFolder(id:string){
    await import('./desktopPet/androidPet').then(m=>m.forgetPetScreenshotFolder(id)).catch(()=>{});
}
/** Called only by the existing explicit "reset all data" confirmation. */
export async function resetAllUserSpaces() {
    await flushLocalDocuments();
    const { deleteCollaborationSpace } = await import('../features/collaboration/store');
    const spaces = listUserSpaces();
    if (!spaces.some(s => s.id === 'default')) spaces.push({ id: 'default', name: '共享素材' });
    // Delete the shared pool last; other spaces can still resolve their files if interrupted.
    for (const space of [...spaces.filter(s => s.id !== 'default'), ...spaces.filter(s => s.id === 'default')]) {
        await deleteCollaborationSpace(space.id);
        await DB.deleteDB(space.id);
    }
    await resetAllCharacterSafetySnapshots();
    for(const space of spaces)await forgetSpacePetFolder(space.id);
    await resetLocalDocuments();
    rawSpaceStorage?.clear();
    // 随后只是刷新页面，会话存储不会自己清：里面有没完成的送审登录编号、通知要跳去的角色等
    try { window.sessionStorage.clear(); } catch (error) { console.warn('[reset] 会话存储清理失败', error); }
}
export async function switchUserSpace(id: string) {
    if (id === SESSION_SPACE_ID) return;
    const target = listUserSpaces().find(space => space.id === id);
    if (!target) throw new Error('用户空间不存在');
    await persistSpaceCatalog();
    await beginUserSpaceTransition(id, target.name);
    try { window.sessionStorage.setItem('sully_space_switch_notice', id); } catch { /* Optional reminder. */ }
    try {
    await flushLocalDocuments();
    selectUserSpace(id);
    // Database and localStorage bindings remain pinned until the old JS environment is destroyed.
    window.location.reload();
    } catch (error) { cancelUserSpaceTransition(); throw error; }
}

const EXPERIENCE_FIELDS = [
    'refinedMemories', 'activeMemoryMonths', 'impression', 'memoryPalaceInjection', 'roomPlatesInjection',
    'activeBuffs', 'buffInjection', 'selfInsights', 'guidebookInsights', 'savedDateState', 'savedRoomState',
    'lastRoomDate', 'dreamLogs', 'specialMomentRecords', 'videoCallPerformancePersona',
    'videoCallPerformancePersonaGeneratedAt', 'homeContextBridgeVersion', 'contextFollowsMemoryPalaceHwm',
    'hideBeforeMessageId', 'contextStartMessageId', 'contextUserStartMessageId', 'userPersona',
    'writerPersona', 'writerPersonaGeneratedAt',
] as const;
export function cloneCharacterForSpace(source: CharacterProfile, id: string): CharacterProfile {
    const copy = structuredClone(source) as CharacterProfile & Record<string, any>;
    const oldChibi = copy.specialMomentRecords?.like520_2026?.customData?.charChibi as { dataUrl?: string; state?: any } | undefined;
    if (oldChibi?.dataUrl) copy.chibiStudio = { ...copy.chibiStudio, like520: { ...copy.chibiStudio?.like520, state: oldChibi.state ?? copy.chibiStudio?.like520?.state, img: oldChibi.dataUrl } };
    copy.id = id; copy.memories = [];
    for (const key of EXPERIENCE_FIELDS) delete copy[key];
    delete copy.groupId;
    if (copy.activeMsg2Config) { copy.activeMsg2Config = { ...copy.activeMsg2Config, enabled: false, tasks: [] }; delete copy.activeMsg2Config.lastSyncedAt; delete copy.activeMsg2Config.lastError; }
    if (copy.musicProfile) { copy.musicProfile.reviews = []; copy.musicProfile.recentPlays = []; delete copy.musicProfile.currentListening; }
    if (copy.phoneState) copy.phoneState = { customApps: copy.phoneState.customApps, sendToChat: copy.phoneState.sendToChat, allowFictionalContacts: copy.phoneState.allowFictionalContacts, ...(copy.phoneState.aiAgent?.cards ? { aiAgent: { cards: copy.phoneState.aiAgent.cards, sessions: [] } } : {}), records: [] };
    if (copy.vrState) {
        copy.vrState.enabled = false;
        for (const key of ['novelBookmarks', 'lastNovelId', 'currentRoom', 'lastActiveAt', 'sarModule', 'sarActivity'] as const) delete copy.vrState[key];
    }
    if (copy.home3D) {
        copy.home3D.records = []; copy.home3D.activityLog = [];
        copy.home3D.socialMemberIds = []; copy.home3D.romanticPairs = []; copy.home3D.userRomanceDisabledIds = [];
        if (copy.home3D.petLife) {
            copy.home3D.petLife.events = [];
            for (const pet of copy.home3D.petLife.pets) { pet.memory = {}; pet.relations = {}; pet.bondCooldown = 0; }
        }
    }
    return copy;
}
async function externalizeImages<T>(value: T): Promise<T> {
    if (typeof value === 'string' && value.startsWith('data:image/')) return await migrateDataUrlToRef(value) as T;
    if (Array.isArray(value)) { for (let i = 0; i < value.length; i++) value[i] = await externalizeImages(value[i]); }
    else if (value && typeof value === 'object') for (const key of Object.keys(value)) {
        // Activity canvases still consume their archived data URLs directly.
        if (key !== 'specialMomentRecords') (value as any)[key] = await externalizeImages((value as any)[key]);
    }
    return value;
}
async function normalizeSourceRow(db: IDBDatabase, table: string, before: any, after: any) {
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(table, 'readwrite'), store = tx.objectStore(table), req = store.get(after.id);
        req.onsuccess = () => {
            if (JSON.stringify(req.result) !== JSON.stringify(before)) { tx.abort(); return; }
            store.put(after);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error || new Error('来源配置已变化，请重新继承'));
    });
}
export class MissingCompanionRecordingsError extends Error {}
interface InheritOptions { chat?: boolean; memory?: boolean; skipMissingVoices?: boolean }
export async function inheritSpaceCharacters(sourceId: string, ids: string[], options: InheritOptions = {}): Promise<CharacterProfile[]> {
    return withSharedAssetLock('exclusive', () => inheritSpaceCharactersUnderLease(sourceId, ids, options));
}
async function inheritSpaceCharactersUnderLease(sourceId: string, ids: string[], options: InheritOptions): Promise<CharacterProfile[]> {
    assertUserSpaceAvailable(sourceId);
    if (sourceId === SESSION_SPACE_ID) throw new Error('请选择另一个用户空间');
    const source = await openSpaceDB(sourceId), target = await openSpaceDB(SESSION_SPACE_ID);
    const originals = (await readSpaceStore<CharacterProfile>(source, 'characters')).filter(c => ids.includes(c.id));
    if (originals.length !== new Set(ids).size || !originals.length) throw new Error('来源角色已变化，请重新选择');
    const books = await readSpaceStore(source, 'worldbooks');
    const idMap = new Map(originals.map(c => [c.id, createLocalId()]));
    const groups = (await readSpaceStore(source, 'character_groups')).filter(g => originals.some(c => c.groupId === g.id));
    const groupIds = new Map(groups.map(g => [g.id, createLocalId()]));
    const sourceCategories: any[] = (await readSpaceRow(source, 'vr_settings', VR_LIBRARY_RECORD))?.categories || [];
    const selectedCategories = new Set(originals.flatMap(c => c.vrState?.preferredNovelCategoryIds || []));
    const selectedBooks = new Set(originals.flatMap(c => c.vrState?.preferredNovelIds || []));
    const novels = (await readSpaceStore(source, 'vr_novels')).filter(n => selectedBooks.has(n.id) || selectedCategories.has(n.categoryId));
    for (const novel of novels) if (novel.categoryId) selectedCategories.add(novel.categoryId);
    const categories = sourceCategories.filter(c => selectedCategories.has(c.id));
    // Missing/deleted selections also receive fresh IDs so they cannot bind to an unrelated target entry.
    const categoryIds = new Map([...selectedCategories].map(id => [id, createLocalId()]));
    const novelIds = new Map([...new Set([...selectedBooks, ...novels.map(n => n.id)])].map(id => [id, createLocalId()]));
    const parts = await readSpaceStore(source, 'cc_custom_parts');
    const themes = await readSpaceStore(source, 'themes');
    const layouts = (await readSpaceStore(source, 'pixel_home_layouts')).filter(row => idMap.has(row.charId))
        .map(row => ({ ...row, charId: idMap.get(row.charId) }));
    const pixelAssets = await readSpaceStore(source, 'pixel_home_assets');
    for (const [storeName, rows] of [['cc_custom_parts', parts], ['themes', themes], ['pixel_home_assets', pixelAssets]] as const) {
        for (const row of rows) {
            const before = JSON.stringify(row);
            await externalizeImages(row);
            if (JSON.stringify(row) !== before) await new Promise<void>((resolve, reject) => {
                const tx = source.transaction(storeName, 'readwrite'), store = tx.objectStore(storeName), req = store.get(row.id);
                req.onsuccess = () => { if (JSON.stringify(req.result) !== before) { tx.abort(); return; } store.put(row); };
                tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('来源素材已变化，请重新继承'));
            });
        }
    }
    const sourceAssets = await readSpaceStore(source, 'assets');
    const roomAssetsRow = sourceAssets.find(row => row.id === 'room_custom_assets_list');
    const sourceRoomAssets = roomAssetsRow ? JSON.parse(roomAssetsRow.data) : [];
    const roomAssets = sourceRoomAssets.filter((row: any) => !row.visibility || row.visibility === 'public' || row.assignedCharIds?.some((id: string) => idMap.has(id)));
    for (const room of roomAssets) { room.id ||= createLocalId(); await externalizeImages(room); }
    if (roomAssetsRow && JSON.stringify(sourceRoomAssets) !== roomAssetsRow.data) {
        await normalizeSourceRow(source, 'assets', roomAssetsRow, { ...roomAssetsRow, data: JSON.stringify(sourceRoomAssets) });
    }
    const inheritedAssets: any[] = [];
    const bookIds = new Map<string, string>(), copiedBooks: any[] = [];
    const dependencyMap = new Map<string, string>();
    for (const row of [...parts, ...themes, ...pixelAssets, ...roomAssets]) if (typeof row.id === 'string') dependencyMap.set(row.id, createLocalId());
    const missingVoiceIds = new Set<string>();
    for (const voiceId of collectCharacterCompanionVoiceAssetIds(originals)) {
        const row = sourceAssets.find(row => row.id === voiceId);
        const storedRef = row?.data?.blobRef;
        let blob = typeof storedRef === 'string' && storedRef.startsWith('blobref:') ? await DB.getBlobAsset(storedRef.slice(8)) : null;
        let blobRef = blob?.size && /^blobref:[A-Za-z0-9_]+$/.test(storedRef) ? storedRef : undefined;
        if (!blob?.size) {
            const inline = row?.data instanceof Blob ? row.data : row?.data?.blob;
            blob = inline instanceof Blob && inline.size ? inline : await DB.getBlobAsset(voiceId);
            if (!blob?.size) { missingVoiceIds.add(voiceId); continue; }
        }
        // A legacy voice ID contains colons. ZIP backups can follow only a regular blobref token.
        blobRef ??= await blobStore.put(blob);
        const data = { ...row?.data, blob: undefined, blobRef, mimeType: blob.type || row?.data?.mimeType };
        if (row?.data?.blobRef !== blobRef || row?.data?.blob) await normalizeSourceRow(source, 'assets', row, { id: voiceId, data });
        const nextId = `${voiceId}:${createLocalId()}`;
        dependencyMap.set(voiceId, nextId); inheritedAssets.push({ id: nextId, data });
    }
    const creatorMaps = new Set(['selected', 'itemColor', 'flipped', 'activeItemFocus']);
    const remap = (value: any, field = '', creatorMap = false): any => {
        // Only references may change: a name/prompt/CSS string equal to a theme ID is still text.
        if (typeof value === 'string') return creatorMap || field === 'id' || field === 'bubbleStyle' || /Ids?$/.test(field) ? dependencyMap.get(value) || value : value;
        if (Array.isArray(value)) return value.map(v => remap(v, field, creatorMap));
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) => [creatorMap ? dependencyMap.get(key) || key : key, remap(v, key, creatorMap || creatorMaps.has(key))]));
        return value;
    };
    const chars: CharacterProfile[] = [];
    const missingLocations: string[] = [];
    for (const original of originals) {
        const copy = cloneCharacterForSpace(original, idMap.get(original.id)!);
        copy.groupId = original.groupId ? groupIds.get(original.groupId) : undefined;
        if (copy.vrState) {
            copy.vrState.preferredNovelIds = copy.vrState.preferredNovelIds?.map(id => novelIds.get(id)!);
            copy.vrState.preferredNovelCategoryIds = copy.vrState.preferredNovelCategoryIds?.map(id => categoryIds.get(id)!);
        }
        copy.mountedWorldbooks = (copy.mountedWorldbooks || []).map(wb => {
            const oldId = wb.id;
            let newId = bookIds.get(oldId);
            if (!newId) {
                newId = createLocalId(); bookIds.set(oldId, newId);
                const book = books.find(b => b.id === oldId);
                if (book) copiedBooks.push({ ...book, id: newId });
            }
            return { ...wb, id: newId };
        });
        const remapped: CharacterProfile = remap(copy);
        const locations = omitMissingCompanionRecordings(remapped, missingVoiceIds);
        if (locations.length) missingLocations.push(`${original.name}：${locations.join('、')}`);
        chars.push(await externalizeImages(remapped));
    }
    if (missingLocations.length && !options.skipMissingVoices) {
        throw new MissingCompanionRecordingsError(`桌面陪伴录音缺失：${missingLocations.join('；')}。可到来源用户的「桌面陪伴 → 触摸设置」查看对应开场或触摸预设，重新生成语音包。也可保留来源角色，仅跳过缺失录音继续载入。`);
    }
    if (roomAssets.length) {
        const targetAssets = await readSpaceStore(target, 'assets');
        const previous = targetAssets.find(row => row.id === 'room_custom_assets_list');
        const migrated = await externalizeImages(remap(roomAssets.map((row: any) => ({ ...row, assignedCharIds: row.assignedCharIds?.filter((id: string) => idMap.has(id)).map((id: string) => idMap.get(id)) }))));
        inheritedAssets.push({ id: 'room_custom_assets_list', data: JSON.stringify([...(previous ? JSON.parse(previous.data) : []), ...migrated]) });
    }
    // Shared bytes already exist; only independent records are committed in this transaction.
    // Source image representations can be normalized without copying its experiences.
    for (const original of originals) {
        const fingerprint = JSON.stringify(original), normalized = await externalizeImages(structuredClone(original));
        if (JSON.stringify(normalized) !== fingerprint) await new Promise<void>((resolve, reject) => {
            const tx = source.transaction('characters', 'readwrite'), store = tx.objectStore('characters'), req = store.get(original.id);
            req.onsuccess = () => { if (JSON.stringify(req.result) !== fingerprint) { tx.abort(); return; } store.put(normalized); };
            tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(tx.error || new Error('来源角色已修改，请重新继承'));
        });
    }
    const history = await prepareInheritedHistory(source, target, originals, chars, options);
    await commitSpaceRows(target, {
        ...history,
        characters: chars, worldbooks: copiedBooks,
        character_groups: groups.map(g => ({ ...g, id: groupIds.get(g.id) })),
        vr_novels: novels.map(n => ({ ...n, id: novelIds.get(n.id), categoryId: categoryIds.get(n.categoryId) })),
        vr_settings: categories.length ? [{ id: VR_LIBRARY_RECORD, categories: [
            ...((await readSpaceRow(target, 'vr_settings', VR_LIBRARY_RECORD))?.categories || []),
            ...categories.map(c => ({ ...c, id: categoryIds.get(c.id) })),
        ] }] : [],
        assets: inheritedAssets,
        cc_custom_parts: await externalizeImages(remap(parts)), themes: await externalizeImages(remap(themes)),
        pixel_home_assets: await externalizeImages(remap(pixelAssets)), pixel_home_layouts: await externalizeImages(remap(layouts)),
    }, false, ['messages']);
    return chars;
}
