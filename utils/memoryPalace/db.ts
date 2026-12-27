/**
 * Memory Palace — IndexedDB CRUD 操作
 *
 * 封装 6 张表的增删改查，复用主 db.ts 的 openDB()。
 */

import { openDB } from '../db';
import { createSpaceStorage, listUserSpaces, rawSpaceStorage } from '../userSpaces';
import type {
    MemoryNode, MemoryVector, MemoryLink, MemoryBatch,
    TopicBox, Anticipation, MemoryRoom, BoxStatus, AnticipationStatus,
    EventBox, RoomPlate, PlateRoom, DigestReport, RemoteVectorConfig,
} from './types';
import { DIGEST_REPORT_KEEP, EVENT_BOX_SEAL_THRESHOLD } from './types';
import { bm25Index } from './bm25Index';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { compactMemoryLink } from './linkPrecision';
import type { VectorIndexEntry as VectorBackupIndexEntry } from '../backupFormat';

// ─── Store 名称常量 ────────────────────────────────────

const STORE_MEMORY_NODES   = 'memory_nodes';
const STORE_MEMORY_VECTORS = 'memory_vectors';
const STORE_MEMORY_LINKS   = 'memory_links';
const STORE_MEMORY_BATCHES = 'memory_batches';
const STORE_TOPIC_BOXES    = 'topic_boxes';
const STORE_ANTICIPATIONS  = 'anticipations';
const STORE_EVENT_BOXES    = 'event_boxes';
const STORE_ROOM_PLATES    = 'room_plates';
const STORE_DIGEST_REPORTS = 'digest_reports';

// ─── 通用辅助 ──────────────────────────────────────────

/** 通用 getAll by index */
async function getAllByIndex<T>(
    storeName: string, indexName: string, value: IDBValidKey
): Promise<T[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const store = tx.objectStore(storeName);
        const index = store.index(indexName);
        const req = index.getAll(IDBKeyRange.only(value));
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

/** 通用 put */
async function put<T>(storeName: string, data: T): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(data);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

/** 通用 get by key */
async function getByKey<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

/** 通用 delete by key */
async function deleteByKey(storeName: string, key: IDBValidKey): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

/**
 * 把一个 IDB 请求包成 Promise。只能在同一事务里接着 await 别的请求：
 * 中间插进事务外的异步（网络、别的事务、动态 import），事务会因为没有待办请求而提前提交。
 */
export function txRequest<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * 在一个读写事务里跑 body，整笔要么全部提交、要么全部回滚。
 * body 抛错会中止事务并把这个错误原样抛给调用方；事务完整提交后才 resolve。
 */
export async function runMemoryTransaction(
    storeNames: string[],
    body: (tx: IDBTransaction) => Promise<void>,
): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeNames, 'readwrite');
        let failure: unknown;
        let settled = false;
        tx.oncomplete = () => {
            if (failure) reject(failure);
            // body 还没跑完事务就提交了：它中途等了事务之外的东西（网络、定时器、另一个事务），之后的写入进不了这一笔
            else if (!settled) reject(new Error('记忆写入未在同一次操作中完成'));
            else resolve();
        };
        // 没等结果的写入失败时，还在等的读请求先收到中止错误；事务自己记的才是起因
        tx.onabort = () => reject(tx.error ?? failure ?? new Error('记忆写入未完成，已回滚'));
        let run: Promise<void>;
        try { run = body(tx); } catch (error) { run = Promise.reject(error); }
        run.then(() => { settled = true; }, error => {
            failure = error;
            try { tx.abort(); } catch { /* 事务已经因请求失败自行中止 */ }
        });
    });
}

/** 通用 getAll (全表) */
async function getAll<T>(storeName: string): Promise<T[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

// ─── MemoryNode CRUD ──────────────────────────────────

/** 读取远程向量配置（轻量，仅 localStorage 读取） */
function getRemoteVectorConfig(): { enabled: boolean; supabaseUrl: string; supabaseAnonKey: string; initialized: boolean } | null {
    try {
        const raw = localStorage.getItem('os_remote_vector_config');
        if (!raw) return null;
        const c = JSON.parse(raw);
        return (c.enabled && c.initialized) ? c : null;
    } catch { return null; }
}

/** save 后自动同步已向量化节点的 metadata 到远程 */
function syncNodeMetadataToRemote(node: MemoryNode): void {
    if (!node.embedded) return;
    const rc = getRemoteVectorConfig();
    if (!rc) return;
    // 懒加载 + fire-and-forget
    import('./supabaseVector').then(({ upsertVector }) => {
        // 只更新 metadata（room/importance/tags/mood/content），需要拿到向量
        getByKey<MemoryVector>(STORE_MEMORY_VECTORS, node.id).then(vec => {
            if (!vec) return;
            // ensureFloat32 兼容旧 number[] / 新 Uint8Array / 内存中的 Float32Array
            // 三种形态，都解码成 Float32Array 喂给 supabase。
            const vector = ensureFloat32(vec.vector);
            upsertVector(rc, node.id, node.charId, vector, node, vec.dimensions, vec.model).catch(() => {});
        });
    }).catch(() => {});
}

/**
 * 用户能在界面上改的那几项。后台整理写回前拿它跟开始时读到的那份比：
 * 不一样就说明整理期间用户动过这条，整理结果作废（见 MemoryNodeDB.commitGuarded）。
 */
export function memoryEditKey(node: MemoryNode): string {
    return JSON.stringify([
        node.charId, node.eventBoxId, node.content, node.room, node.createdAt,
        node.importance, node.mood, node.tags, node.pinnedUntil ?? null,
    ]);
}

/** 后台整理对一条已有记忆的写回 */
export interface GuardedMemoryEdit {
    /** 整理开始时读到的那份（整理自己的改动不能先改在它身上） */
    snapshot: MemoryNode;
    /** 整理要改的字段。不给 = 只核对这条还在且没被改过（给派生结果当源用） */
    patch?: Partial<MemoryNode>;
    /** 同时写入的向量；只在这条核对通过时写 */
    vector?: MemoryVector;
    /**
     * 比对什么，默认 'edits'（用户能改的那几项都要没变）。
     * 'content'：只看正文，给只依赖正文的向量用；'exists'：只要还在，给用户自己的保存用（以这次保存为准）。
     */
    check?: 'edits' | 'content' | 'exists';
}

/** 后台整理由几条源记忆产出的新记忆（合并、反刍出的困惑等） */
export interface GuardedDerivedNode {
    /** 源记忆 id，必须都出现在同一次调用的 edits 里；任何一条被删或被改，这条就不写 */
    sourceIds: string[];
    node: MemoryNode;
    vector?: MemoryVector;
}

export interface GuardedCommitResult {
    /** 核对通过（还在、没被用户改过）的源记忆 id */
    intactIds: Set<string>;
    /** 实际写回的节点（只改了 patch 字段的最新那份） */
    written: MemoryNode[];
    /** 实际写入的派生节点 */
    derived: MemoryNode[];
}

/** 新记忆记下进库的时刻。自己开事务、确定写的是新记忆的（剧情归档、剧情转记忆）直接用它，其余走 putMemoryNode。 */
export const withAddedAt = (node: MemoryNode): MemoryNode => ({ ...node, addedAt: node.addedAt ?? Date.now() });

/**
 * 写一条记忆：库里还没有的记下进库时刻（addedAt），已有的是更新，沿用原来那份的，原来没有就一直没有。
 * 提取落后于聊天，日记、剧情、第三方应用写入的也可以带着过去的日期，消化和门牌挑「这段时间新增的」要按进库算
 * （memoryDate.ts 的 isMemoryAddedAfter）。整库恢复备份不经过这里，原样写回。
 * imported：成批搬进来的旧记忆（外部导入、旧记忆迁移、记忆文件导入）不记，否则下一次消化会把它们全当成新近的经历。
 * 记忆文件里带着的是源角色那边的进库时刻，与这个角色上次消化到哪无关，同样不要。
 */
export async function putMemoryNode(nodes: IDBObjectStore, node: MemoryNode, { imported = false } = {}): Promise<MemoryNode> {
    const existing = await txRequest<MemoryNode | undefined>(nodes.get(node.id));
    const next = existing || imported ? { ...node, addedAt: existing?.addedAt } : withAddedAt(node);
    if (next.addedAt === undefined) delete next.addedAt;
    nodes.put(next);
    return next;
}

export const MemoryNodeDB = {
    /**
     * 后台整理（消化、向量化、摘便利贴、门牌回填打标…）的写回入口。
     *
     * 整理照常跑、不拦用户删改，代价由写回这一步承担：在同一个读写事务里重读每条源记忆，
     * - 读不到（用户删了）→ 跳过，不把它写回来；
     * - 用户可改的内容跟开始时那份不一样（用户改了）→ 这条的整理结果作废，保持未整理，下一轮再处理；
     * - 其余只把 patch 里的字段盖到库里最新那份上，不拿开始时的旧对象整份 put。
     * 派生结果只要有一条源没通过就整条不写，免得被删的内容换个形式活在新记忆里。
     */
    commitGuarded: async (edits: GuardedMemoryEdit[], derived: GuardedDerivedNode[] = []): Promise<GuardedCommitResult> => {
        const result: GuardedCommitResult = { intactIds: new Set(), written: [], derived: [] };
        if (!edits.length && !derived.length) return result;
        await runMemoryTransaction([STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], async tx => {
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const vectors = tx.objectStore(STORE_MEMORY_VECTORS);
            const fresh = await Promise.all(edits.map(edit => txRequest<MemoryNode | undefined>(nodes.get(edit.snapshot.id))));
            edits.forEach((edit, i) => {
                const current = fresh[i];
                if (!current || current.charId !== edit.snapshot.charId) return;
                const check = edit.check ?? 'edits';
                if (check === 'edits' && memoryEditKey(current) !== memoryEditKey(edit.snapshot)) return;
                if (check === 'content' && current.content !== edit.snapshot.content) return;
                result.intactIds.add(current.id);
                if (edit.patch) {
                    const next: MemoryNode = { ...current, ...edit.patch, id: current.id, charId: current.charId };
                    nodes.put(next);
                    result.written.push(next);
                }
                if (edit.vector) vectors.put({ ...edit.vector, vector: vecForStorage(edit.vector.vector) });
            });
            for (const item of derived) {
                if (!item.sourceIds.every(id => result.intactIds.has(id))) continue;
                const node = await putMemoryNode(nodes, item.node);
                if (item.vector) vectors.put({ ...item.vector, vector: vecForStorage(item.vector.vector) });
                result.derived.push(node);
            }
        });
        const saved = [...result.written, ...result.derived];
        if (!saved.length) return result;
        bm25Index.onNodesSaved(saved);
        // 带向量的由调用方随新向量一起推远端；只改元数据的照 save() 的做法同步
        const withVector = new Set(edits.filter(edit => edit.vector).map(edit => edit.snapshot.id));
        for (const node of result.written) if (!withVector.has(node.id)) syncNodeMetadataToRemote(node);
        for (const charId of new Set(saved.map(node => node.charId))) notifyMemoryNodesChanged(charId);
        return result;
    },

    /** A vectorized batch is all-or-nothing: never expose new text with missing/old vectors. */
    saveVectorizedMany: async (entries: { node: MemoryNode; vector: MemoryVector }[], options?: { imported?: boolean }): Promise<void> => {
        if (!entries.length) return;
        await runMemoryTransaction([STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], async tx => {
            await Promise.all(entries.map(({ node }) => putMemoryNode(tx.objectStore(STORE_MEMORY_NODES), node, options)));
            for (const { vector } of entries) tx.objectStore(STORE_MEMORY_VECTORS).put({ ...vector, vector: vecForStorage(vector.vector) });
        });
        bm25Index.onNodesSaved(entries.map(entry => entry.node));
        for (const charId of new Set(entries.map(entry => entry.node.charId))) notifyMemoryNodesChanged(charId);
    },
    save: async (node: MemoryNode) => {
        await runMemoryTransaction([STORE_MEMORY_NODES], async tx => { await putMemoryNode(tx.objectStore(STORE_MEMORY_NODES), node); });
        // 写入验证：确认数据真的持久化了
        const verify = await getByKey<MemoryNode>(STORE_MEMORY_NODES, node.id);
        if (!verify) {
            console.error(`❌ [MemoryNodeDB] WRITE VERIFICATION FAILED for ${node.id}`);
            throw new Error(`Memory node write failed: ${node.id}`);
        }
        // BM25 倒排索引：内部按 contentSig 判断是否需要重新 tokenize，
        // touchAccess 之类只改 metadata 的写入会被自动跳过。
        bm25Index.onNodeSaved(node);
        syncNodeMetadataToRemote(node);
        notifyMemoryNodesChanged(node.charId);
    },

    getById: (id: string) => getByKey<MemoryNode>(STORE_MEMORY_NODES, id),

    delete: async (id: string) => {
        await deleteByKey(STORE_MEMORY_NODES, id);
        bm25Index.onNodeDeleted(id);
        notifyMemoryNodesChanged();
    },

    getByCharId: (charId: string) =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId),

    /** 全部角色合计某个房间有多少条记忆，只走 room 索引 count()，不读行。年度报告用。 */
    countByRoom: async (room: MemoryRoom): Promise<number> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const req = db.transaction(STORE_MEMORY_NODES, 'readonly').objectStore(STORE_MEMORY_NODES)
                .index('room').count(IDBKeyRange.only(room));
            req.onsuccess = () => resolve(req.result || 0);
            req.onerror = () => reject(req.error);
        });
    },

    getByRoom: (charId: string, room: MemoryRoom): Promise<MemoryNode[]> =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId)
            .then(nodes => nodes.filter(n => n.room === room)),

    getUnembedded: (charId: string): Promise<MemoryNode[]> =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId)
            .then(nodes => nodes.filter(n => !n.embedded)),

    /** @deprecated 旧话题盒 ID 查询，保留以兼容残留数据；新代码请用 getByEventBoxId */
    getByBoxId: (boxId: string) =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'boxId', boxId),

    /** 按 EventBox ID 查询所属记忆节点（含 live + archived + summary） */
    getByEventBoxId: (eventBoxId: string) =>
        getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'eventBoxId', eventBoxId),

    /** 批量保存 */
    saveMany: async (nodes: MemoryNode[], options?: { imported?: boolean }): Promise<void> => {
        if (!nodes.length) return;
        await runMemoryTransaction([STORE_MEMORY_NODES], async tx => {
            await Promise.all(nodes.map(node => putMemoryNode(tx.objectStore(STORE_MEMORY_NODES), node, options)));
        });
        bm25Index.onNodesSaved(nodes);
        for (const charId of new Set(nodes.map(node => node.charId))) notifyMemoryNodesChanged(charId);
    },

    /** 批量将已向量化节点的最新元数据（如手动修改后的日期、房间、标签）同步到远端 Supabase */
    syncRemoteMetadataMany: (nodes: MemoryNode[], remoteConfigOverride?: RemoteVectorConfig): void => {
        const embeddedNodes = nodes.filter(n => n.embedded);
        if (embeddedNodes.length === 0) return;
        const rc = (remoteConfigOverride?.enabled && remoteConfigOverride.initialized)
            ? remoteConfigOverride
            : getRemoteVectorConfig();
        if (!rc) return;
        import('./supabaseVector').then(async ({ upsertVectorBatch }) => {
            const items: {
                memoryId: string;
                charId: string;
                vector: Float32Array;
                node: MemoryNode;
                dimensions: number;
                model?: string;
            }[] = [];
            for (const node of embeddedNodes) {
                const vec = await getByKey<MemoryVector>(STORE_MEMORY_VECTORS, node.id);
                if (!vec) continue;
                items.push({
                    memoryId: node.id,
                    charId: node.charId,
                    vector: ensureFloat32(vec.vector),
                    node,
                    dimensions: vec.dimensions,
                    model: vec.model,
                });
            }
            for (let i = 0; i < items.length; i += 20) {
                await upsertVectorBatch(rc, items.slice(i, i + 20)).catch(() => {});
            }
        }).catch(() => {});
    },

    /** 更新访问记录（检索后调用） */
    touchAccess: async (id: string): Promise<void> => {
        const node = await getByKey<MemoryNode>(STORE_MEMORY_NODES, id);
        if (!node) return;
        node.lastAccessedAt = Date.now();
        node.accessCount += 1;
        await put<MemoryNode>(STORE_MEMORY_NODES, node);
        syncNodeMetadataToRemote(node);
    },
};

// ─── Float32Array 工具 ───────────────────────────────
//
// 历史包袱：早期版本把 Float32Array 用 Array.from() 转成普通 number[] 存进
// IndexedDB，结果每个 number 是 V8 的 boxed double（约 50 字节），1024 维
// 向量在磁盘上膨胀到 ~50 KB / 条，10k 向量就 500 MB+。
//
// 现在改成存 Uint8Array（直接拿 Float32 的底层字节）：4 字节 / 维度无损，
// ~12-13× 缩盘，读取时一行 new Float32Array(buf) 零拷贝转回去，余弦相似度
// 算出来字节级一致 — 召回效果与旧格式完全等同。
//
// 旧 number[] 数据读取时会被透明地转为 Float32Array，下次 saveMany 写回会
// 自动持久化为 Uint8Array；getAllByCharId 还会顺手做批量迁移。

/** 解码任一储存形态为 Float32Array（零拷贝走 Uint8Array.buffer 路径） */
export function ensureFloat32(vec: number[] | Float32Array | Uint8Array): Float32Array {
    if (vec instanceof Float32Array) return vec;
    if (vec instanceof Uint8Array) {
        // IndexedDB 结构化克隆给的是新 ArrayBuffer，可以直接 view 不用复制。
        return new Float32Array(vec.buffer, vec.byteOffset, vec.byteLength >>> 2);
    }
    // 旧 number[] 路径
    return new Float32Array(vec);
}

/**
 * 把 memory_vectors 的原始记录归一化成「Float32 原始字节拼成的一根 bin + 索引」，供 v2 备份的
 * 向量二进制旁路使用（见 utils/backupFormat.ts）。vector 可能是 Uint8Array（已迁移）/ Float32Array /
 * 遗留 number[]，必须先过 ensureFloat32 统一——遗留 number[] 不归一化直接当字节读会写出无效数据（R4·F4）。
 * dimensions 用实际 f32 长度，钉死 byteLength === dimensions*4 不变量（导入端据此校验）。
 */
export function encodeVectorsForBackup(
    rawVectors: Array<{ memoryId?: string; charId?: string; dimensions?: number; model?: string; vector?: unknown }>,
): { bin: Uint8Array; index: VectorBackupIndexEntry[] } {
    const index: VectorBackupIndexEntry[] = [];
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

type RawBackupVector = {
    memoryId?: string;
    charId?: string;
    dimensions?: number;
    model?: string;
    vector?: unknown;
};

/**
 * 低内存向量备份编码：调用方提供一个可重复执行的分批扫描器，本函数第一遍只统计总字节数
 * 和索引，第二遍才把每批字节拷进最终 bin。这样 4500+ 条旧 number[] 向量不会与最终 bin
 * 同时整表驻留；峰值约为「最终紧凑 bin + 一个小批次」，备份格式仍与旧版完全一致。
 *
 * 两遍之间若数据发生变化会中止并给出明确错误，避免生成索引与 bin 错位的损坏备份。
 */
export async function encodeVectorsForBackupChunked(
    scanBatches: (onBatch: (batch: RawBackupVector[]) => void) => Promise<void>,
): Promise<{ bin: Uint8Array; index: VectorBackupIndexEntry[] }> {
    const index: VectorBackupIndexEntry[] = [];
    let totalBytes = 0;

    await scanBatches((batch) => {
        const encoded = encodeVectorsForBackup(batch);
        for (const entry of encoded.index) {
            index.push({ ...entry, byteOffset: entry.byteOffset + totalBytes });
        }
        totalBytes += encoded.bin.byteLength;
    });

    const bin = new Uint8Array(totalBytes);
    let byteCursor = 0;
    let indexCursor = 0;

    await scanBatches((batch) => {
        const encoded = encodeVectorsForBackup(batch);
        if (byteCursor + encoded.bin.byteLength > bin.byteLength) {
            throw new Error('备份期间记忆向量发生变化，请等待记忆宫殿处理完成后重试。');
        }
        for (const entry of encoded.index) {
            const expected = index[indexCursor++];
            if (!expected
                || expected.memoryId !== entry.memoryId
                || expected.charId !== entry.charId
                || expected.dimensions !== entry.dimensions
                || expected.model !== entry.model
                || expected.byteOffset !== byteCursor + entry.byteOffset
                || expected.byteLength !== entry.byteLength) {
                throw new Error('备份期间记忆向量发生变化，请等待记忆宫殿处理完成后重试。');
            }
        }
        bin.set(encoded.bin, byteCursor);
        byteCursor += encoded.bin.byteLength;
    });

    if (byteCursor !== totalBytes || indexCursor !== index.length) {
        throw new Error('备份期间记忆向量发生变化，请等待记忆宫殿处理完成后重试。');
    }
    return { bin, index };
}

/** 编码为 IndexedDB 存储形态（Uint8Array of Float32 raw bytes） */
export function vecForStorage(vec: number[] | Float32Array | Uint8Array): Uint8Array {
    if (vec instanceof Uint8Array) return vec;
    const f32 = vec instanceof Float32Array ? vec : new Float32Array(vec);
    return new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
}

/** 该向量是否还是旧 number[] 形态（用于判断是否需要迁移写回） */
function isLegacyVec(vec: unknown): boolean {
    return Array.isArray(vec);
}

/**
 * 「这个用户空间的向量表已经完整扫过一遍」的本机记录，值是扫完的时间戳。
 * localStorage 按用户空间隔离，每个空间各有一份；它描述的是这台设备的状态，不进备份。
 */
export const VECTOR_COMPACT_SCAN_KEY = 'mp_vector_compact_scan_v1';
// 记录只在 7 天内有效：万一有哪条写入旧格式的路径没让记录作废，最迟一周后也会重扫一次。
const VECTOR_COMPACT_SCAN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let vectorCompactScanEpoch = 0;

function isVectorCompactScanFresh(): boolean {
    try {
        const at = Number(localStorage.getItem(VECTOR_COMPACT_SCAN_KEY));
        const age = Date.now() - at;
        return at > 0 && age >= 0 && age < VECTOR_COMPACT_SCAN_TTL_MS;
    } catch { return false; }
}

/**
 * 恢复或导入开始写库前调用：备份可能带进旧格式向量，所有空间的记录一并作废，下次启动重新扫。
 * 正在跑的那一轮扫描也不再留记录——它扫过的位置之后还可能被写入。
 */
export function invalidateVectorCompactScan(): void {
    vectorCompactScanEpoch++;
    if (!rawSpaceStorage) return;
    try {
        for (const { id } of listUserSpaces()) createSpaceStorage(rawSpaceStorage, id).removeItem(VECTOR_COMPACT_SCAN_KEY);
    } catch { /* 目录读不出来时，记录靠 7 天时效自行失效 */ }
}

// ─── MemoryVector CRUD ────────────────────────────────

/** Snapshot keys only. Read each upload page with its matching nodes in a single transaction. */
export async function getUploadKeys(): Promise<IDBValidKey[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const req = db.transaction(STORE_MEMORY_VECTORS).objectStore(STORE_MEMORY_VECTORS).getAllKeys();
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

export async function getUploadPage(keys: IDBValidKey[]): Promise<(MemoryVector & { node: MemoryNode })[]> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_MEMORY_VECTORS, STORE_MEMORY_NODES]);
        const pairs = keys.map(key => ({
            vector: tx.objectStore(STORE_MEMORY_VECTORS).get(key),
            node: tx.objectStore(STORE_MEMORY_NODES).get(key),
        }));
        tx.oncomplete = () => resolve(pairs.flatMap(({ vector, node }) =>
            vector.result && node.result && (!vector.result.charId || vector.result.charId === node.result.charId)
                ? [{ ...vector.result, node: node.result, charId: node.result.charId }] : []));
        tx.onabort = () => reject(tx.error || new Error('读取本地向量失败'));
    });
}

export const MemoryVectorDB = {
    save: async (vec: MemoryVector) => {
        const stored = { ...vec, vector: vecForStorage(vec.vector) };
        await put<MemoryVector>(STORE_MEMORY_VECTORS, stored);
        // 写入验证
        const verify = await getByKey<MemoryVector>(STORE_MEMORY_VECTORS, vec.memoryId);
        if (!verify) {
            console.error(`❌ [MemoryVectorDB] WRITE VERIFICATION FAILED for ${vec.memoryId}`);
            throw new Error(`Memory vector write failed: ${vec.memoryId}`);
        }
    },

    getByMemoryId: async (memoryId: string): Promise<MemoryVector | undefined> => {
        const v = await getByKey<MemoryVector>(STORE_MEMORY_VECTORS, memoryId);
        if (!v) return undefined;
        return { ...v, vector: ensureFloat32(v.vector) };
    },

    delete: (memoryId: string) => deleteByKey(STORE_MEMORY_VECTORS, memoryId),

    /**
     * 获取角色的全部向量 — 优先使用 charId 索引直查，避免全表扫描。
     * 向量出 DB 层一律是 Float32Array。读到旧 number[] 形态会顺手在背景
     * 重写为 Uint8Array，以渐进释放磁盘空间（首次访问后省 ~12×）。
     *
     * 迁移用的是 IDB cursor.update() 而不是先快照再 put — 后者会跟用户
     * 并发的 vec.save() 撞车（快照里是旧向量、save 写入新向量、迁移后再
     * 用旧向量覆盖 = 静默数据丢失）。cursor 在同一个 readwrite tx 里读改
     * 写，IDB 自动顺序化，无论谁先到都能保留最新数据。
     *
     * 兼容旧数据（无 charId 字段）：回退到 memory_nodes 联合查询。
     */
    getAllByCharId: async (charId: string): Promise<MemoryVector[]> => {
        // 后台游标迁移 — 按 charId 索引扫这个角色的向量记录，发现还是
        // number[] 形态的就 cursor.update() 写回 Uint8Array。
        const migrateLegacyByCharId = (charId: string): void => {
            (async () => {
                try {
                    const db = await openDB();
                    const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
                    const store = tx.objectStore(STORE_MEMORY_VECTORS);
                    const idx = store.index('charId');
                    const req = idx.openCursor(IDBKeyRange.only(charId));
                    req.onsuccess = () => {
                        const cursor = req.result;
                        if (!cursor) return;
                        const v = cursor.value;
                        // 此时 cursor.value 是 IDB 当前最新值，如果用户刚 save
                        // 过，这里读到的已是 Uint8Array，会被下面的检查跳过。
                        if (isLegacyVec(v.vector)) {
                            cursor.update({ ...v, vector: vecForStorage(v.vector) });
                        }
                        cursor.continue();
                    };
                } catch (e) {
                    console.warn('[MemoryVectorDB] cursor migration failed', e);
                }
            })();
        };

        // 尝试通过 charId 索引直查（新数据路径）
        try {
            const indexed = await getAllByIndex<MemoryVector>(STORE_MEMORY_VECTORS, 'charId', charId);
            if (indexed.length > 0) {
                if (indexed.some(v => isLegacyVec(v.vector))) {
                    migrateLegacyByCharId(charId);
                }
                return indexed.map(v => ({ ...v, vector: ensureFloat32(v.vector) }));
            }
        } catch {
            // 索引不存在（旧版本 DB），走兼容路径
        }

        // 兼容旧数据回退：通过 memory_nodes 联合查询
        const nodes = await getAllByIndex<MemoryNode>(STORE_MEMORY_NODES, 'charId', charId);
        const embeddedIds = new Set(nodes.filter(n => n.embedded).map(n => n.id));
        if (embeddedIds.size === 0) return [];

        const allVectors = await getAll<MemoryVector>(STORE_MEMORY_VECTORS);
        const matched = allVectors.filter(v => embeddedIds.has(v.memoryId));

        // 回填 charId + 顺手把旧 number[] 升级到 Uint8Array — 这里也走
        // cursor.update 避免覆盖并发 save。primaryKey 直查每条记录的 cursor。
        if (matched.length > 0) {
            (async () => {
                try {
                    const db = await openDB();
                    const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
                    const store = tx.objectStore(STORE_MEMORY_VECTORS);
                    for (const m of matched) {
                        const req = store.openCursor(IDBKeyRange.only(m.memoryId));
                        req.onsuccess = () => {
                            const cursor = req.result;
                            if (!cursor) return;
                            const cur = cursor.value;
                            const needsCharId = !cur.charId;
                            const needsMigration = isLegacyVec(cur.vector);
                            if (needsCharId || needsMigration) {
                                cursor.update({
                                    ...cur,
                                    charId: cur.charId || charId,
                                    vector: vecForStorage(cur.vector),
                                });
                            }
                        };
                    }
                } catch (e) {
                    console.warn('[MemoryVectorDB] charId backfill failed', e);
                }
            })();
        }

        return matched.map(v => ({ ...v, charId, vector: ensureFloat32(v.vector) }));
    },

    /** 批量保存 */
    saveMany: async (vectors: MemoryVector[]): Promise<void> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
            const store = tx.objectStore(STORE_MEMORY_VECTORS);
            for (const vec of vectors) {
                store.put({ ...vec, vector: vecForStorage(vec.vector) });
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    /**
     * 一次性扫描整个向量表，把还停留在 number[] 老格式的记录全部升级为
     * Uint8Array 紧凑存储。OSContext 启动时调用一次；用户首次进 App 后
     * 12× 释放磁盘。已经是新格式的记录会被跳过，重复调用幂等无副作用。
     *
     * 用 cursor.update() 而不是先快照再 put 避免并发 save 数据丢失。
     *
     * 分批 tx：每批 500 条用一个独立 readwrite tx，批间 setTimeout(50)
     * 让其他向量搜索/save tx 有机会插队，避免 10k 向量的重度用户感受到
     * 长达 10s 的全局停顿。
     *
     * @param onProgress 收到 (migrated, scanned) 的回调，用于上层 UI 显示进度
     * @returns 实际被升级的记录数
     */
    scanAndMigrateLegacy: async (
        onProgress?: (migrated: number, scanned: number) => void,
    ): Promise<number> => {
        const BATCH_SIZE = 500;
        let migrated = 0;
        let scanned = 0;
        let lastKey: IDBValidKey | null = null;
        let done = false;

        while (!done) {
            const batch = await new Promise<{
                migrated: number; scanned: number; lastKey: IDBValidKey | null; done: boolean;
            }>(async (resolve, reject) => {
                try {
                    const db = await openDB();
                    const tx = db.transaction(STORE_MEMORY_VECTORS, 'readwrite');
                    const store = tx.objectStore(STORE_MEMORY_VECTORS);
                    const range = lastKey !== null
                        ? IDBKeyRange.lowerBound(lastKey, true)  // exclusive 跳过已扫的
                        : undefined;
                    const req = store.openCursor(range);
                    let bMig = 0, bScan = 0;
                    let bLast: IDBValidKey | null = lastKey;
                    let bDone = false;

                    req.onsuccess = () => {
                        const cursor = req.result;
                        if (!cursor) { bDone = true; return; }
                        if (bScan >= BATCH_SIZE) return; // 不再 continue，等 tx 自己关
                        const v = cursor.value;
                        bScan++;
                        bLast = cursor.primaryKey;
                        if (isLegacyVec(v.vector)) {
                            cursor.update({ ...v, vector: vecForStorage(v.vector) });
                            bMig++;
                        }
                        cursor.continue();
                    };
                    req.onerror = () => reject(req.error);
                    tx.oncomplete = () => resolve({
                        migrated: bMig, scanned: bScan, lastKey: bLast, done: bDone,
                    });
                    tx.onerror = () => reject(tx.error);
                } catch (e) { reject(e); }
            });

            migrated += batch.migrated;
            scanned += batch.scanned;
            lastKey = batch.lastKey;
            done = batch.done;

            if (onProgress) onProgress(migrated, scanned);

            // 让其他 IDB tx 有机会插队
            if (!done) await new Promise(r => setTimeout(r, 50));
        }
        return migrated;
    },

    /**
     * 开机用的扫描入口：这个空间近期完整扫过就直接跳过，否则照常整表扫。
     * 手动「优化资源存储」直接调 scanAndMigrateLegacy，不看这条记录。
     */
    scanAndMigrateLegacyIfNeeded: async (
        onProgress?: (migrated: number, scanned: number) => void,
    ): Promise<number> => {
        if (isVectorCompactScanFresh()) return 0;
        const epoch = vectorCompactScanEpoch;
        const migrated = await MemoryVectorDB.scanAndMigrateLegacy(onProgress);
        // 走到这里说明整表扫完且没有报错；中途失败会直接抛出去，不留记录。
        if (epoch === vectorCompactScanEpoch) {
            try { localStorage.setItem(VECTOR_COMPACT_SCAN_KEY, String(Date.now())); } catch { /* 记不下来就下次再扫 */ }
        }
        return migrated;
    },
};

// ─── MemoryLink CRUD ──────────────────────────────────

export const MemoryLinkDB = {
    save: (link: MemoryLink) => put<MemoryLink>(STORE_MEMORY_LINKS, compactMemoryLink(link)),

    delete: (id: string) => deleteByKey(STORE_MEMORY_LINKS, id),

    getBySourceId: (sourceId: string) =>
        getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'sourceId', sourceId),

    getByTargetId: (targetId: string) =>
        getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'targetId', targetId),

    /** 从这些节点连出去的线一共多少条，只走 sourceId 索引 count()，不读行。年度报告用。 */
    countBySourceIds: async (ids: string[]): Promise<number> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_MEMORY_LINKS, 'readonly');
            const index = tx.objectStore(STORE_MEMORY_LINKS).index('sourceId');
            let total = 0;
            for (const id of ids) {
                const req = index.count(IDBKeyRange.only(id));
                req.onsuccess = () => { total += req.result; };
            }
            tx.oncomplete = () => resolve(total);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error ?? new Error('记忆关联没有数完'));
        });
    },

    /** 获取与某节点相关的所有链接（source 或 target） */
    getByNodeId: async (nodeId: string): Promise<MemoryLink[]> => {
        const [asSource, asTarget] = await Promise.all([
            getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'sourceId', nodeId),
            getAllByIndex<MemoryLink>(STORE_MEMORY_LINKS, 'targetId', nodeId),
        ]);
        // 去重（同一条 link 不会同时出现在两个结果中，因为 sourceId ≠ targetId）
        const seen = new Set<string>();
        const result: MemoryLink[] = [];
        for (const link of [...asSource, ...asTarget]) {
            if (!seen.has(link.id)) {
                seen.add(link.id);
                result.push(link);
            }
        }
        return result;
    },

    /** 批量保存 */
    saveMany: async (links: MemoryLink[]): Promise<void> => {
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_MEMORY_LINKS, 'readwrite');
            const store = tx.objectStore(STORE_MEMORY_LINKS);
            for (const link of links) {
                store.put(compactMemoryLink(link));
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },

    /** Only round weights, never prune edges. Each batch updates the live cursor
     * value in one transaction, so concurrent strengthening is not overwritten
     * by an older snapshot. A failed batch can safely be retried. */
    compactStrengths: async (onProgress?: (changed: number, scanned: number) => void): Promise<number> => {
        let lastKey: IDBValidKey | undefined;
        let changed = 0;
        let scanned = 0;
        for (;;) {
            const db = await openDB();
            const batch = await new Promise<{ count: number; changed: number; lastKey?: IDBValidKey }>((resolve, reject) => {
                const tx = db.transaction(STORE_MEMORY_LINKS, 'readwrite');
                const req = tx.objectStore(STORE_MEMORY_LINKS).openCursor(
                    lastKey === undefined ? undefined : IDBKeyRange.lowerBound(lastKey, true),
                );
                let count = 0;
                let updated = 0;
                let key = lastKey;
                req.onsuccess = () => {
                    const cursor = req.result;
                    if (!cursor) return;
                    const original = cursor.value;
                    const compacted = compactMemoryLink(original);
                    if (compacted !== original) { cursor.update(compacted); updated++; }
                    key = cursor.primaryKey;
                    if (++count < 500) cursor.continue();
                };
                tx.oncomplete = () => resolve({ count, changed: updated, lastKey: key });
                tx.onerror = tx.onabort = () => reject(tx.error || new Error('记忆连接整理未完成'));
            });
            changed += batch.changed;
            scanned += batch.count;
            lastKey = batch.lastKey;
            onProgress?.(changed, scanned);
            if (batch.count < 500) return changed;
            await new Promise(resolve => setTimeout(resolve, 0));
        }
    },
};

// ─── MemoryBatch CRUD ─────────────────────────────────

export const MemoryBatchDB = {
    save: (batch: MemoryBatch) => put<MemoryBatch>(STORE_MEMORY_BATCHES, batch),

    getByCharId: (charId: string) =>
        getAllByIndex<MemoryBatch>(STORE_MEMORY_BATCHES, 'charId', charId),
};

// ─── TopicBox CRUD ────────────────────────────────────

export const TopicBoxDB = {
    save: (box: TopicBox) => put<TopicBox>(STORE_TOPIC_BOXES, box),

    getById: (id: string) => getByKey<TopicBox>(STORE_TOPIC_BOXES, id),

    getByCharId: (charId: string) =>
        getAllByIndex<TopicBox>(STORE_TOPIC_BOXES, 'charId', charId),

    /** 获取角色当前 open 的盒子（最多一个） */
    getOpenBox: async (charId: string): Promise<TopicBox | undefined> => {
        const boxes = await getAllByIndex<TopicBox>(STORE_TOPIC_BOXES, 'charId', charId);
        return boxes.find(b => b.status === 'open');
    },

    /** 按状态过滤 */
    getByStatus: (charId: string, status: BoxStatus): Promise<TopicBox[]> =>
        getAllByIndex<TopicBox>(STORE_TOPIC_BOXES, 'charId', charId)
            .then(boxes => boxes.filter(b => b.status === status)),
};

// ─── EventBox CRUD ────────────────────────────────────

/** 整合期间原料被改、被删或盒子被别的整合更新：这次结果作废，原内容不动。后台压缩据此只记 warn、下轮再试。 */
export class MemoryCommitConflictError extends Error {
    name = 'MemoryCommitConflictError';
}

export const EventBoxDB = {
    /**
     * Summary/vector, member flags and box lists commit together (manual regeneration and automatic compression).
     * `previousSummary`: the old summary the LLM was fed (incremental compression). If it was edited or deleted meanwhile, abort.
     */
    commitRegeneration: async (
        snapshot: EventBox,
        sources: MemoryNode[],
        entry: { node: MemoryNode; vector: MemoryVector },
        name: string,
        now: number,
        previousSummary?: MemoryNode,
        staleLiveIds: string[] = [],
    ): Promise<{ box: EventBox; archived: MemoryNode[] }> => {
        const db = await openDB();
        const committed = await new Promise<{ box: EventBox; archived: MemoryNode[] }>((resolve, reject) => {
            const tx = db.transaction([STORE_EVENT_BOXES, STORE_MEMORY_NODES, STORE_MEMORY_VECTORS], 'readwrite');
            let failure: unknown;
            let result: { box: EventBox; archived: MemoryNode[] };
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(failure || tx.error);
            tx.onabort = () => reject(failure || tx.error || new Error('整合保存失败，原内容已保留'));
            const boxes = tx.objectStore(STORE_EVENT_BOXES);
            const nodes = tx.objectStore(STORE_MEMORY_NODES);
            const boxRequest = boxes.get(snapshot.id);
            const reads = sources.map(source => nodes.get(source.id));
            const summaryRequest = previousSummary ? nodes.get(previousSummary.id) : null;
            const staleReads = staleLiveIds.map(id => nodes.get(id));
            let pending = reads.length + staleReads.length + 1 + (summaryRequest ? 1 : 0);
            const finish = () => {
                if (--pending) return;
                try {
                    const fresh = boxRequest.result as EventBox | undefined;
                    if (!fresh || fresh.charId !== snapshot.charId) throw new MemoryCommitConflictError('事件盒已删除，整合未保存');
                    if (fresh.summaryNodeId !== snapshot.summaryNodeId || fresh.lastCompressedAt !== snapshot.lastCompressedAt) {
                        throw new MemoryCommitConflictError('事件盒已被其他整合更新，请重新整合');
                    }
                    const members = new Set([...fresh.archivedMemoryIds, ...fresh.liveMemoryIds]);
                    const current = reads.map(read => read.result as MemoryNode | undefined);
                    if (!sources.length || current.some((node, i) => !node || node.isBoxSummary
                        || !members.has(node.id) || memoryEditKey(node) !== memoryEditKey(sources[i]))) {
                        throw new MemoryCommitConflictError('原始记忆已被修改、移出或删除，请重新整合；原总结已保留');
                    }
                    const summaryNow = summaryRequest?.result as MemoryNode | undefined;
                    if (previousSummary && (!summaryNow || memoryEditKey(summaryNow) !== memoryEditKey(previousSummary))) {
                        throw new MemoryCommitConflictError('原总结已被修改或删除，本次整合未保存');
                    }
                    const included = new Set(sources.map(source => source.id));
                    // Live-pool ids the caller skipped (node missing or already archived): drop the missing ones and
                    // retire the archived ones, otherwise they pin the pool above the compression threshold forever.
                    // Re-read here so a node restored or re-added meanwhile stays live.
                    const dropped = new Set<string>();
                    const retired: string[] = [];
                    staleLiveIds.forEach((id, i) => {
                        if (included.has(id) || !fresh.liveMemoryIds.includes(id)) return;
                        const node = staleReads[i].result as MemoryNode | undefined;
                        if (!node) dropped.add(id);
                        else if (node.archived && (!node.eventBoxId || node.eventBoxId === snapshot.id)) { dropped.add(id); retired.push(id); }
                    });
                    const archived = current.map(node => ({ ...node!, archived: true }));
                    const hasNewArchive = current.some(node => !node!.archived) || fresh.liveMemoryIds.some(id => included.has(id));
                    const archivedMemoryIds = [...new Set([...fresh.archivedMemoryIds, ...included, ...retired])];
                    const box: EventBox = {
                        ...fresh, name, tags: entry.node.tags, summaryNodeId: entry.node.id,
                        // Members added while the API was running were not summarized: leave them live.
                        liveMemoryIds: fresh.liveMemoryIds.filter(id => !included.has(id) && !dropped.has(id)),
                        archivedMemoryIds,
                        compressionCount: fresh.compressionCount + (hasNewArchive ? 1 : 0),
                        sealed: fresh.sealed || archivedMemoryIds.length >= EVENT_BOX_SEAL_THRESHOLD,
                        updatedAt: now, lastCompressedAt: now,
                    };
                    for (const node of archived) nodes.put(node);
                    putMemoryNode(nodes, entry.node).catch(error => { failure ??= error; try { tx.abort(); } catch { /* 事务已经中止 */ } });
                    tx.objectStore(STORE_MEMORY_VECTORS).put({ ...entry.vector, vector: vecForStorage(entry.vector.vector) });
                    boxes.put(box);
                    result = { box, archived };
                } catch (error) { failure = error; tx.abort(); }
            };
            boxRequest.onsuccess = finish;
            if (summaryRequest) summaryRequest.onsuccess = finish;
            for (const read of [...reads, ...staleReads]) read.onsuccess = finish;
        });
        bm25Index.onNodesSaved([...committed.archived, entry.node]);
        for (const node of committed.archived) syncNodeMetadataToRemote(node);
        notifyMemoryNodesChanged(snapshot.charId);
        return committed;
    },
    save: (box: EventBox) => put<EventBox>(STORE_EVENT_BOXES, box),

    getById: (id: string) => getByKey<EventBox>(STORE_EVENT_BOXES, id),

    delete: (id: string) => deleteByKey(STORE_EVENT_BOXES, id),

    getByCharId: (charId: string) =>
        getAllByIndex<EventBox>(STORE_EVENT_BOXES, 'charId', charId),

    /** 批量保存（merge/compression 场景用） */
    saveMany: async (boxes: EventBox[]): Promise<void> => {
        if (boxes.length === 0) return;
        const db = await openDB();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_EVENT_BOXES, 'readwrite');
            const store = tx.objectStore(STORE_EVENT_BOXES);
            for (const box of boxes) store.put(box);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },
};

// ─── RoomPlate CRUD（房间门牌） ───────────────────────

/** 门牌主键：一角色一房间一块 */
export function plateId(charId: string, room: PlateRoom): string {
    return `${charId}:${room}`;
}

export const RoomPlateDB = {
    save: (plate: RoomPlate) => put<RoomPlate>(STORE_ROOM_PLATES, plate),

    get: (charId: string, room: PlateRoom) =>
        getByKey<RoomPlate>(STORE_ROOM_PLATES, plateId(charId, room)),

    getByCharId: (charId: string) =>
        getAllByIndex<RoomPlate>(STORE_ROOM_PLATES, 'charId', charId),

    delete: (charId: string, room: PlateRoom) =>
        deleteByKey(STORE_ROOM_PLATES, plateId(charId, room)),
};

/**
 * 「门牌被后台改写过了」的窗口事件（`detail: { charId, rooms }`）。
 *
 * 给云端整理用的：结果晚几分钟才回来，那时用户多半正开着记忆宫殿。门牌已经写进
 * IndexedDB，界面却还挂着提交前那份——不派这个事件的话得关掉再打开才看得见，看上去
 * 就像整理压根没跑。名字放在门牌读写这一层，派发方和监听方都别手抄字符串。
 */
export const ROOM_PLATES_UPDATED_EVENT = 'room-plates-updated';

/**
 * 读一块门牌，没有就现造一块空的（不落库，由调用方决定要不要存）。
 *
 * 住在这儿是因为两条整理路径（本地的 roomPlates、上云的 roomPlateCloud）都要它，
 * 而新门牌的初始形态——尤其是 `version: 0` 这个乐观锁起点——两边必须一模一样。
 */
export async function loadOrCreatePlate(charId: string, room: PlateRoom): Promise<RoomPlate> {
    const existing = await RoomPlateDB.get(charId, room);
    if (existing) return existing;
    return {
        id: plateId(charId, room),
        charId,
        room,
        entries: [],
        updatedAt: Date.now(),
        version: 0,
    };
}

/**
 * 每块门牌一条落库队列（见 mutatePlate）。
 *
 * 键是门牌主键，所以上限是「角色数 × 4」，用不着回收；存的也只是一个已 settle 的 Promise。
 */
const plateWriteQueues = new Map<string, Promise<unknown>>();

/**
 * 改一块门牌：**现读一份 → 改 → 整块存回去**，同一块门牌上的改动排队走，不并发。
 *
 * 门牌是「整块对象存回去」的形状，而动它的路有四条，彼此完全不知道对方存在：
 * 云端整理结果落地、本地整理落库、送达保证兜底并入、以及门牌面板上用户手改。任意两条
 * 撞在一起就是后写的把先写的整块盖掉——用户刚敲的字没了，或者一整轮整理的成果没了，
 * 而两边日志都显示成功。各自在自己那条路里排队是不够的（面板原先就是这么做的），
 * 队伍必须是**按门牌**的一条，所有路共用。
 *
 * `change` 要是纯的——只回答「这份门牌该改成什么样」，回 null 表示不用改。要往界面上
 * 说话、要记日志的，在外面等这个 promise 落定之后再说。
 *
 * @returns 存进去的那一份；`change` 回 null（不用改）时是 null。落库出错照常抛。
 */
export async function mutatePlate(
    charId: string,
    room: PlateRoom,
    change: (plate: RoomPlate) => RoomPlate | null,
): Promise<RoomPlate | null> {
    const key = plateId(charId, room);
    const run = async (): Promise<RoomPlate | null> => {
        const fresh = await loadOrCreatePlate(charId, room);
        const next = change(fresh);
        if (!next) return null;
        await RoomPlateDB.save(next);
        return next;
    };
    // 前一次的成败不影响后一次排上队（两个分支都是 run），但队尾要吞掉异常——
    // 不吞的话一次落库失败会变成后面每一次的 unhandled rejection。
    const write = (plateWriteQueues.get(key) ?? Promise.resolve()).then(run, run);
    plateWriteQueues.set(key, write.catch(() => {}));
    return write;
}

// ─── DigestReport CRUD（消化日志） ────────────────────

export const DigestReportDB = {
    /** 保存并修剪：每角色只留最近 DIGEST_REPORT_KEEP 条 */
    save: async (report: DigestReport): Promise<void> => {
        await put<DigestReport>(STORE_DIGEST_REPORTS, report);
        try {
            const all = await getAllByIndex<DigestReport>(STORE_DIGEST_REPORTS, 'charId', report.charId);
            if (all.length > DIGEST_REPORT_KEEP) {
                const overflow = all
                    .sort((a, b) => b.createdAt - a.createdAt)
                    .slice(DIGEST_REPORT_KEEP);
                for (const old of overflow) {
                    await deleteByKey(STORE_DIGEST_REPORTS, old.id);
                }
            }
        } catch { /* 修剪失败不影响本条保存 */ }
    },

    /** 按时间倒序（最新在前） */
    getByCharId: (charId: string): Promise<DigestReport[]> =>
        getAllByIndex<DigestReport>(STORE_DIGEST_REPORTS, 'charId', charId)
            .then(list => list.sort((a, b) => b.createdAt - a.createdAt)),

    delete: (id: string) => deleteByKey(STORE_DIGEST_REPORTS, id),
};

// ─── Anticipation CRUD ────────────────────────────────

export const AnticipationDB = {
    save: (ant: Anticipation) => put<Anticipation>(STORE_ANTICIPATIONS, ant),

    getById: (id: string) => getByKey<Anticipation>(STORE_ANTICIPATIONS, id),

    delete: (id: string) => deleteByKey(STORE_ANTICIPATIONS, id),

    getByCharId: (charId: string) =>
        getAllByIndex<Anticipation>(STORE_ANTICIPATIONS, 'charId', charId),

    getByStatus: (charId: string, status: AnticipationStatus): Promise<Anticipation[]> =>
        getAllByIndex<Anticipation>(STORE_ANTICIPATIONS, 'charId', charId)
            .then(ants => ants.filter(a => a.status === status)),

    getActive: (charId: string) =>
        AnticipationDB.getByStatus(charId, 'active'),
};
