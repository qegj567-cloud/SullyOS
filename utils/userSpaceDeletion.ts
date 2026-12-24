import { DB, openSpaceDB } from './db';
import { prepareLocalDocumentsForSpaces, deleteSpaceDocuments } from './localDocuments';
import { openCollaborationSpace } from '../features/collaboration/store';
import { commitSpaceRows, readSpaceStore, forgetSpacePetFolder } from './userSpaceData';
import { clearUserSpaceLocal, listUserSpaces, rawSpaceStorage, readSpaceLocal, saveUserSpaces, SESSION_SPACE_ID, SPACE_DELETIONS_KEY, userSpaceSessionLock } from './userSpaces';
import { collectReferencedIds } from './spaceAssets';
import { withSharedAssetLock, canCoordinateAssetDeletion } from './sharedAssetLock';
import { retireCloudCharacter } from './amsgCloudRetirement';
import { ActiveMsgStore } from './activeMsgStore';
import { clearEmojiOriginals } from './emojiOriginals';
import { LIFE_REMINDER_MARKS_KEY, parseLifeReminderMarks } from './lifeReminderMarks';
import { deleteSpaceSafetySnapshots } from './characterSafetySnapshots';
import { IS_PACKAGED_APP } from './iosPackage';

type Deletion = {
    characters: Array<{ id: string; name: string }>;
    retired: Record<string, string[]>;
    assets: string[];
    cloudPending?: boolean;
    /** 用户已删完。这时 assets 是还没清掉的图片，下次删除用户时一并再试，清完为空。 */
    done?: boolean;
};
const readJournal = (): Record<string, Deletion> => JSON.parse(rawSpaceStorage?.getItem(SPACE_DELETIONS_KEY) || '{}');
function saveJournal(id: string, value: Deletion) {
    if (!rawSpaceStorage) throw new Error('无法保存删除进度');
    rawSpaceStorage.setItem(SPACE_DELETIONS_KEY, JSON.stringify({ ...readJournal(), [id]: value }));
}

/** Requires the UI's two confirmations. Local data is retained until cloud retirement is accepted. */
export async function deleteUserSpace(id: string, progress: (message: string) => void = () => {}) {
    if (id === SESSION_SPACE_ID) throw new Error('请先切换至其他用户，再删除该用户');
    if (!canCoordinateAssetDeletion()) throw new Error(IS_PACKAGED_APP ? '此设备暂不支持安全删除用户' : '此浏览器暂不支持安全删除用户，请使用支持 Web Locks 的浏览器');
    const run = () => withSharedAssetLock('exclusive', async () => {
        const spaces = listUserSpaces();
        if (spaces.length <= 1) throw new Error('至少需要保留一个用户');
        if (!spaces.some(s => s.id === id)) throw new Error('用户不存在');
        await prepareLocalDocumentsForSpaces([id]);
        const db = await openSpaceDB(id), collaboration = await openCollaborationSpace(id);
        let journal = readJournal()[id];
        if (!journal) {
            const characters = (await readSpaceStore(db, 'characters')).map(c => ({ id: c.id, name: c.name || '角色' }));
            // Never retire a colliding ID that another user's imported data still owns.
            for (const space of spaces.filter(s => s.id !== id)) {
                const other = await readSpaceStore(await openSpaceDB(space.id), 'characters');
                if (other.some(c => characters.some(own => own.id === c.id))) throw new Error('角色编号与其他用户重复，请先处理冲突再删除');
            }
            const poolDB = await openSpaceDB('default');
            const pool = await new Promise<IDBValidKey[]>((resolve, reject) => {
                const req = poolDB.transaction('blob_assets').objectStore('blob_assets').getAllKeys();
                req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
            });
            // 整个图片池一起在每段文本里找，不按「图片数 × 记录数」逐个搜。
            const candidates = new Set<string>(), seen = new Set<string>();
            const pending = new Set(pool.filter((key): key is string => typeof key === 'string' && !key.startsWith('pool_')));
            const collect = (value: unknown) => {
                const text = JSON.stringify(value);
                if (text) collectReferencedIds(text, pending, candidates, seen);
            };
            collect(readSpaceLocal(id));
            for (const source of [db, collaboration]) for (const table of Array.from(source.objectStoreNames)) {
                if (table === 'blob_assets') continue;
                // Stream rows: a large chat/vector archive must not be materialized as one JSON string.
                await new Promise<void>((resolve, reject) => {
                    const tx = source.transaction(table), request = tx.objectStore(table).openCursor();
                    request.onsuccess = () => {
                        const cursor = request.result;
                        if (!cursor) return;
                        try { collect(cursor.value); cursor.continue(); }
                        catch (failure) { tx.abort(); reject(failure); }
                    };
                    tx.oncomplete = () => resolve();
                    tx.onerror = tx.onabort = () => reject(tx.error || new Error('素材引用检查失败，用户数据未删除'));
                });
            }
            journal = { characters, retired: {}, assets: [...candidates] };
            // Durable tombstone also fences notifications, new sessions and inheritance while retrying.
            saveJournal(id, journal);
        }
        const connection = await ActiveMsgStore.getGlobalConfig();
        const connectionKey = JSON.stringify([connection.workerUrl, connection.userId]);
        const retired = journal.retired[connectionKey] ||= [];
        for (const character of journal.characters) {
            if (retired.includes(character.id)) continue;
            progress(`正在清理 ${character.name} 的云端数据…`);
            const result = await retireCloudCharacter(character, connection);
            if (result.status === 'failed') throw new Error(`云端清理未确认，本地存档已保留，请重试。${result.detail}`);
            if (result.status === 'unsupported') throw new Error('请先更新主动消息 Worker，再继续删除。本地存档已保留。');
            if (result.status === 'accepted') journal.cloudPending ||= !result.completed;
            retired.push(character.id); saveJournal(id, journal);
        }
        const reminderMarks = parseLifeReminderMarks(readSpaceLocal(id)[LIFE_REMINDER_MARKS_KEY]);
        if (Object.keys(reminderMarks.reminders).length > 0) {
            progress('正在关闭用药和饮水提醒…');
            const { retireLifeReminders } = await import('./lifeReminders');
            await retireLifeReminders(reminderMarks);
        }
        // The configured remote memory table is shared: delete only exact character owners.
        const remote = JSON.parse(rawSpaceStorage?.getItem('os_remote_vector_config') || 'null');
        if (remote?.initialized && remote.supabaseUrl && remote.supabaseAnonKey) {
            progress('正在清理远程记忆…');
            const { deleteCharacterVectors } = await import('./memoryPalace/supabaseVector');
            for (const character of journal.characters) await deleteCharacterVectors(remote, character.id);
        }
        progress('正在清空用户存档…');
        await ActiveMsgStore.clearCharacters(journal.characters.map(c => c.id));
        await commitSpaceRows(collaboration, Object.fromEntries(Array.from(collaboration.objectStoreNames).map(name => [name, []])), true);
        const remaining = listUserSpaces().filter(s => s.id !== id);
        const tables = Object.fromEntries(Array.from(db.objectStoreNames).filter(name => id !== 'default' || name !== 'blob_assets').map(name => [name, [] as any[]]));
        if (id === 'default') tables.assets = [{ id: 'user_spaces_catalog_v1', data: JSON.stringify(remaining) }];
        await commitSpaceRows(db, tables, true);
        await clearEmojiOriginals(id);
        await deleteSpaceSafetySnapshots(id);
        await forgetSpacePetFolder(id);
        clearUserSpaceLocal(id);
        await deleteSpaceDocuments(id);
        // Mirror first: a failed write leaves the catalog and journal available for retry.
        if (id !== 'default') await commitSpaceRows(await openSpaceDB('default'), { assets: [{ id: 'user_spaces_catalog_v1', data: JSON.stringify(remaining) }] });
        // Commit a terminal marker (asset ids only, no content) before hiding the user. Closing during
        // best-effort asset GC must not leave an invisible, impossible-to-resume deletion.
        saveJournal(id, { characters: [], retired: {}, assets: journal.assets, done: true });
        saveUserSpaces(remaining);
        return journal;
    });
    const journal = typeof navigator !== 'undefined' && navigator.locks?.request
        ? await navigator.locks.request(userSpaceSessionLock(id), { mode: 'exclusive', ifAvailable: true }, lock => {
            if (!lock) throw new Error('该用户仍在其他页面打开，请先关闭相关页面再删除');
            return run();
        }) : await run();
    // 清理自己会取素材锁，不能放进上面那把锁里。
    progress('正在检查闲置素材…');
    let assetsRetained = false;
    // 整批一起查：逐张删的话，每张都要把全部用户空间扫一遍，上千张图会卡近一小时。
    // 以前删完用户却没清掉的也一起再试。
    const leftovers = Object.entries(readJournal()).filter(([, entry]) => entry.done && entry.assets?.length);
    const assets = [...new Set([...journal.assets, ...leftovers.flatMap(([, entry]) => entry.assets)])];
    try {
        await DB.deleteUnreferencedBlobAssets(assets);
        // 清理期间用备份恢复了这个用户，它的删除记录已经去掉，不能再写回来。
        const latest = readJournal();
        for (const [space, { assets: cleared }] of leftovers) {
            if (latest[space]?.done) saveJournal(space, { ...latest[space], assets: latest[space].assets.filter(asset => !cleared.includes(asset)) });
        }
    } catch (error) {
        assetsRetained = true;
        console.warn(`[userSpace] 删除用户后清理闲置素材失败，${assets.length} 份素材暂时保留在 blob_assets 表，下次删除用户时再试`, error);
    }
    return { cloudPending: !!journal.cloudPending, assetsRetained };
}
