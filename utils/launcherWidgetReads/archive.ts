/**
 * 桌面组件「档案」一组的数据库读法。桌面是热路径（docs/performance.md），每个读法只取要显示的那一点：
 *
 * - 学习进度、冒险进度：课程带整本教材、跑团带全部日志，单条就大。读 widgetDigest 覆盖索引的键（openKeyCursor），
 *   记录本身不读。缺摘要的旧记录（升级前的数据、旧备份恢复出来的）在这里补一次，之后保存时由 db.ts 维护。
 * - 攻略进度：一局几十 KB，按 charId_lastPlayedAt 索引倒着取这个角色最近的一局，只读这一条。
 * - 记忆便利贴：置顶的走 charId_pinnedUntil 索引只取没过期的那几条；没有置顶时在 charId 索引上
 *   count 一下、按小时种子 advance 到某一条，只读到挑中的那条为止。
 * - 哔哔新动态：整份数据是一行 JSON，摘要存在同一行里。行本身还是要读出来（IndexedDB 不能只读一个字段），
 *   省掉的是整份解析校验和读全部角色。缺摘要时按哔哔自己的读法完整读一次，算好写回。
 * - API 用量：调用记录一次调用一行，每行带 usageDigest 摘要索引。只读这一天时间范围内的索引键现算，记录本身不读。
 */
import { DB, openDB, API_CALL_DIGEST_INDEX, WIDGET_DIGEST_INDEX, courseWidgetDigest, gameWidgetDigest, type ApiCallUsageDigest, type ApiUsageDay, type CourseWidgetDigest, type GameWidgetDigest } from '../db';
import type { GameSession, GuidebookSession, StudyCourse } from '../../types';
import type { MemoryNode } from '../memoryPalace/types';
import { FRIEND_FEED_KEY, normalizePublicFriendFeed, parseFriendFeed } from '../friendFeed';
import { getLocalDayRange } from '../localDate';
import {
    EMPTY_API_USAGE,
    friendFeedWidgetDigest,
    isFriendFeedWidgetDigest,
    isShowableMemory,
    memoryHourSeed,
    seededOffset,
    type FriendFeedWidgetDigest,
} from '../launcherWidgetData/archive';

const isDigestKey = (value: unknown): value is unknown[] => Array.isArray(value)
    && value.every(part => typeof part === 'string' || (typeof part === 'number' && !Number.isNaN(part)));

/**
 * 某张表里摘要时间最新的那条记录的摘要。先比一下「表里几条」和「索引里几条」，对不上说明有记录缺摘要，
 * 补完再读；两次 count 都不读记录内容。
 */
async function readLatestDigest<T>(storeName: string, rebuild: (row: any) => T): Promise<T | null> {
    const db = await openDB();
    if (!db.objectStoreNames.contains(storeName)) return null;
    const readTop = () => new Promise<{ key: T | null; complete: boolean }>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        if (!store.indexNames.contains(WIDGET_DIGEST_INDEX)) { resolve({ key: null, complete: true }); return; }
        const index = store.index(WIDGET_DIGEST_INDEX);
        const total = store.count();
        const covered = index.count();
        const cursor = index.openKeyCursor(null, 'prev');
        let key: T | null = null;
        cursor.onsuccess = () => { key = cursor.result ? cursor.result.key as T : null; };
        tx.oncomplete = () => resolve({ key, complete: total.result === covered.result });
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
    const first = await readTop();
    if (first.complete) return first.key;
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        const request = tx.objectStore(storeName).openCursor();
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            if (!isDigestKey(cursor.value?.widgetDigest)) cursor.update({ ...cursor.value, widgetDigest: rebuild(cursor.value) });
            cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
    return (await readTop()).key;
}

/** 最近学的课程。旧课程没有学习时间，补摘要时拿创建时间顶上。 */
export const readLatestCourseDigest = () =>
    readLatestDigest<CourseWidgetDigest>('courses', (course: StudyCourse) => courseWidgetDigest(course, course.createdAt));

/** 最近玩的一局跑团（按 lastPlayedAt，与跑团列表同一个排序）。 */
export const readLatestGameDigest = () =>
    readLatestDigest<GameWidgetDigest>('games', (game: GameSession) => gameWidgetDigest(game));

/** 某个角色最近的一局攻略。 */
export async function readLatestGuidebookSession(charId: string): Promise<GuidebookSession | null> {
    const db = await openDB();
    if (!db.objectStoreNames.contains('guidebook')) return null;
    return new Promise((resolve, reject) => {
        const tx = db.transaction('guidebook', 'readonly');
        const store = tx.objectStore('guidebook');
        let session: GuidebookSession | null = null;
        if (store.indexNames.contains('charId_lastPlayedAt')) {
            const request = store.index('charId_lastPlayedAt').openCursor(IDBKeyRange.bound([charId, -Infinity], [charId, Infinity]), 'prev');
            request.onsuccess = () => { session = request.result?.value ?? null; };
        }
        tx.oncomplete = () => resolve(session);
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

/**
 * 便利贴上那一条：有没过期的置顶就从置顶里挑，否则从这个角色的全部记忆里挑。挑法都是按小时种子，
 * 同一小时内不换。挑中的是已归档的就往后顺延，到底了从头接着找。
 */
export async function readMemoryNote(charId: string, now: number): Promise<MemoryNode | null> {
    const db = await openDB();
    if (!db.objectStoreNames.contains('memory_nodes')) return null;
    const seed = memoryHourSeed(charId, now);
    return new Promise((resolve, reject) => {
        const tx = db.transaction('memory_nodes', 'readonly');
        const store = tx.objectStore('memory_nodes');
        let picked: MemoryNode | null = null;

        const pickAny = () => {
            const byChar = store.index('charId');
            const range = IDBKeyRange.only(charId);
            const counted = byChar.count(range);
            counted.onsuccess = () => {
                const count = counted.result;
                if (!count) return;
                const offset = seededOffset(seed, count);
                // 看 [skip, skip + limit) 这一段；没找到且 wrapTo 不为 0 就从头再看 wrapTo 条
                const scan = (skip: number, limit: number, wrapTo: number) => {
                    const request = byChar.openCursor(range);
                    let started = skip === 0, visited = 0;
                    request.onsuccess = () => {
                        const cursor = request.result;
                        if (cursor && !started) { started = true; cursor.advance(skip); return; }
                        if (!cursor || visited >= limit) { if (wrapTo) scan(0, wrapTo, 0); return; }
                        visited++;
                        if (isShowableMemory(cursor.value)) { picked = cursor.value; return; }
                        cursor.continue();
                    };
                };
                scan(offset, count - offset, offset);
            };
        };

        if (store.indexNames.contains('charId_pinnedUntil')) {
            // 没置顶的记录 pinnedUntil 是 null，取不出合法键，本来就不在这个索引里
            const pinnedRequest = store.index('charId_pinnedUntil').getAll(IDBKeyRange.bound([charId, now], [charId, Infinity], true, false));
            pinnedRequest.onsuccess = () => {
                const pinned = (pinnedRequest.result as MemoryNode[]).filter(isShowableMemory);
                if (pinned.length) picked = pinned[seededOffset(seed, pinned.length)];
                else pickAny();
            };
        } else pickAny();

        tx.oncomplete = () => resolve(picked);
        tx.onerror = tx.onabort = () => reject(tx.error);
    });
}

const EMPTY_FEED_DIGEST: FriendFeedWidgetDigest = { v: 1, unread: 0, posts: [] };

/** 哔哔的摘要。正常情况下写哔哔时已经算好；缺了就完整读一次、算好写回同一行。 */
export async function readFriendFeedDigest(): Promise<FriendFeedWidgetDigest> {
    const db = await openDB();
    const row = await new Promise<{ id: string; data?: string; widgetDigest?: unknown } | undefined>((resolve, reject) => {
        const request = db.transaction('assets', 'readonly').objectStore('assets').get(FRIEND_FEED_KEY);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
    if (!row) return EMPTY_FEED_DIGEST;
    if (isFriendFeedWidgetDigest(row.widgetDigest)) return row.widgetDigest;
    // 与 readFriendFeed 同一套读法：解析校验，再按当前角色把公共广场归一化
    const state = parseFriendFeed(row.data ?? null);
    normalizePublicFriendFeed(state, await DB.getAllCharacters());
    const digest = friendFeedWidgetDigest(state);
    await new Promise<void>(resolve => {
        const tx = db.transaction('assets', 'readwrite');
        const store = tx.objectStore('assets');
        const current = store.get(FRIEND_FEED_KEY);
        // 期间哔哔被别处改过就不写，下次写哔哔时自然带上新摘要
        current.onsuccess = () => { if (current.result && current.result.data === row.data) store.put({ ...current.result, widgetDigest: digest }); };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    });
    return digest;
}

/** 某一天（设备本地日期）的调用汇总，从这一天的索引键现算。 */
export async function readApiUsageDay(dateKey: string): Promise<ApiUsageDay> {
    const day = getLocalDayRange(dateKey);
    const db = await openDB();
    if (!day || !db.objectStoreNames.contains('api_call_log')) return EMPTY_API_USAGE;
    return new Promise((resolve, reject) => {
        const usage = { ...EMPTY_API_USAGE };
        const request = db.transaction('api_call_log', 'readonly').objectStore('api_call_log').index(API_CALL_DIGEST_INDEX)
            .openKeyCursor(IDBKeyRange.bound([day.start], [day.end], false, true));
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { resolve(usage); return; }
            const [, superseded, , failed, tokens] = cursor.key as ApiCallUsageDigest;
            // 被顶替的那轮没有自己的请求，不算一次调用
            if (!superseded) { usage.calls += 1; usage.failures += failed; usage.tokens += tokens; }
            cursor.continue();
        };
        request.onerror = () => reject(request.error);
    });
}
