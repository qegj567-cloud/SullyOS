/**
 * Memory Palace — 向量化 + 存储 + 去重
 *
 * 将提取出的 MemoryNode 批量向量化，
 * 与已有向量做去重（余弦 > 0.9 跳过），
 * 然后存入 memory_nodes 和 memory_vectors。
 */

import { throwIfAborted } from '../abortSignal';
import type { EmbeddingConfig, MemoryNode, MemoryVector, RemoteVectorConfig } from './types';
import { MemoryNodeDB, MemoryVectorDB, ensureFloat32, getUploadPage } from './db';
import { cosineSimilarity } from './embedding';
import { getMemoryEmbeddings } from './memoryEmbeddings';
import { upsertVector as remoteUpsert } from './supabaseVector';

const DEDUP_THRESHOLD = 0.9;

export type VectorBatchCommit = (entries: { node: MemoryNode; vector: MemoryVector }[]) => Promise<void>;

export interface VectorizeAndStoreResult {
    stored: number;
    skipped: number;
    /** 实际写进库的节点 id，顺序同入参 */
    storedIds: string[];
    /** 和已有记忆（或同批更早一条）太像、没写进库的节点 id */
    skippedIds: string[];
}

/**
 * 向量化并存储记忆节点
 *
 * 流程：
 * 1. 批量向量化 nodes 的 content
 * 2. 与已有向量做去重（cosine > 0.9 的跳过）
 * 3. 保存 MemoryNode (embedded=true) + MemoryVector
 *
 * skipDedup 保留给那些"入口就保证不会重"的路径用（比如 EventBox 压缩后写回
 * summary 节点 —— summary 是 LLM 新合成的唯一结果，不会和已有记忆撞）。
 * 迁移路径**不要**传 skipDedup —— 语义去重能挡掉 sub-batch 之间对同一件事的
 * 重复提取（比如"7-12 号某天回忆起 3 号那件事"）。
 */
export async function vectorizeAndStore(
    nodes: MemoryNode[],
    embeddingConfig: EmbeddingConfig,
    remoteVectorConfig?: RemoteVectorConfig,
    options: {
        skipDedup?: boolean;
        /** Limit existing semantic matches when the caller knows the memory date and meaning. */
        dedupCandidateIds?: ReadonlySet<string>;
        /** Commit related state in the same local transaction; remote publish still follows success only. */
        commit?: VectorBatchCommit;
        /**
         * 给库里已有的记忆补向量（后台整理用）。传入的 nodes 就是开始时读到的那份：
         * 写回时重读，期间被删或正文被改过的不写、保持 embedded:false 等下一轮，
         * 其余只改 embedded，不拿旧对象整份写回。
         */
        existingOnly?: boolean;
        /** 成批搬进来的旧记忆：不记进库时刻（见 db.ts 的 putMemoryNode） */
        imported?: boolean;
    } = {},
): Promise<VectorizeAndStoreResult> {
    if (nodes.length === 0) return { stored: 0, skipped: 0, storedIds: [], skippedIds: [] };

    // 1. 批量向量化
    const vectors = await getMemoryEmbeddings(nodes, embeddingConfig);
    throwIfAborted(embeddingConfig.signal); // 停止后不写库
    if (vectors.length !== nodes.length || vectors.some(vector => !vector.length || !Array.from(vector).every(Number.isFinite))) {
        throw new Error('Embedding 返回的向量不完整或无效，本次未写入记忆');
    }

    // 2. 加载已有向量用于去重（EventBox summary / 迁移等场景跳过）
    const charId = nodes[0].charId;
    let existingVectors: MemoryVector[] = [];
    if (!options.skipDedup) {
        if (!options.dedupCandidateIds) existingVectors = await MemoryVectorDB.getAllByCharId(charId);
        else if (options.dedupCandidateIds.size) {
            const candidates = await getUploadPage([...options.dedupCandidateIds]);
            existingVectors = candidates.filter(item => item.charId === charId);
        }
    }

    const skippedIds: string[] = [];
    const entries: { node: MemoryNode; vector: MemoryVector }[] = [];

    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        const vector = vectors[i];

        // 去重检查 — ensureFloat32 兼容三种存储形态（number[] / Float32Array
        // / Uint8Array），同时保护 cosineSimilarity 不被 Uint8Array 误读字节当数。
        const queryF32 = ensureFloat32(vector);
        const isDuplicate = !options.skipDedup && existingVectors.some(
            ev => cosineSimilarity(queryF32, ensureFloat32(ev.vector)) > DEDUP_THRESHOLD
        );

        if (isDuplicate) {
            console.log(`♻️ [VectorStore] Skipping duplicate memory: ${node.id}`);
            skippedIds.push(node.id);
            continue;
        }

        // 3. 保存
        const memoryVector: MemoryVector = {
            memoryId: node.id,
            charId: node.charId,
            vector,
            dimensions: embeddingConfig.dimensions,
            model: embeddingConfig.model,
        };
        entries.push({ node: { ...node, embedded: true }, vector: memoryVector });

        // 将新向量也加入已有列表，后续去重时可以检测同批次内的重复
        existingVectors.push(memoryVector);
    }

    let committed = entries;
    if (options.commit) await options.commit(entries);
    else if (options.existingOnly) {
        const byId = new Map(nodes.map(node => [node.id, node]));
        const { written } = await MemoryNodeDB.commitGuarded(entries.map(entry => ({
            snapshot: byId.get(entry.node.id)!, check: 'content', patch: { embedded: true }, vector: entry.vector,
        })));
        const writtenById = new Map(written.map(node => [node.id, node]));
        committed = entries.filter(entry => writtenById.has(entry.node.id))
            .map(entry => ({ ...entry, node: writtenById.get(entry.node.id)! }));
    } else await MemoryNodeDB.saveVectorizedMany(entries, { imported: options.imported });
    const committedIds = new Set(committed.map(entry => entry.node.id));
    for (const node of nodes) if (committedIds.has(node.id)) node.embedded = true;
    // Only publish remote state after the local batch committed successfully.
    if (remoteVectorConfig?.enabled && remoteVectorConfig.initialized) {
        for (const { node, vector } of committed) {
            remoteUpsert(remoteVectorConfig, node.id, node.charId, ensureFloat32(vector.vector), node, embeddingConfig.dimensions, embeddingConfig.model).catch(() => {});
        }
    }

    const storedIds = committed.map(entry => entry.node.id);
    console.log(`✅ [VectorStore] Stored ${storedIds.length}, skipped ${skippedIds.length} duplicates`);
    return { stored: storedIds.length, skipped: skippedIds.length, storedIds, skippedIds };
}

export interface UpdateStoredMemoryNodeResult {
    node: MemoryNode;
    /** 只有正文发生变化时才会为 true。 */
    reembedded: boolean;
}

/**
 * 统一的记忆节点编辑保存入口。
 *
 * - 正文未变化：只保存 room/tags/importance/mood 等 metadata，不调用 Embedding API。
 * - 正文发生变化：沿用原 memoryId 重新生成并覆盖向量，避免“新文字 + 旧向量”。
 */
export async function updateStoredMemoryNode(
    nodeId: string,
    updates: Partial<MemoryNode>,
    embeddingConfig?: EmbeddingConfig,
    remoteVectorConfig?: RemoteVectorConfig,
): Promise<UpdateStoredMemoryNodeResult> {
    const existing = await MemoryNodeDB.getById(nodeId);
    if (!existing) throw new Error('该记忆已不存在');

    const updated: MemoryNode = { ...existing, ...updates, id: existing.id, charId: existing.charId };
    if (!updated.content.trim()) throw new Error('记忆内容不能为空');
    const contentChanged = updated.content !== existing.content;

    if (!contentChanged) {
        await MemoryNodeDB.save(updated);
        if (
            updated.embedded
            && remoteVectorConfig?.enabled
            && remoteVectorConfig.initialized
            && (typeof localStorage === 'undefined' || !localStorage.getItem('os_remote_vector_config'))
        ) {
            MemoryNodeDB.syncRemoteMetadataMany([updated], remoteVectorConfig);
        }
        return { node: updated, reembedded: false };
    }

    if (!embeddingConfig?.baseUrl || !embeddingConfig.apiKey || !embeddingConfig.model) {
        throw new Error('请先配置 Embedding API，修改正文后需要同步更新向量');
    }

    updated.embedded = false;
    let saved: MemoryNode | undefined;
    await vectorizeAndStore(
        [updated],
        embeddingConfig,
        remoteVectorConfig,
        {
            skipDedup: true,
            // 等向量期间后台整理可能写过别的字段（消化标记、归档），只盖用户这次改的；
            // 期间被删了就不写回来。用户这次的保存以它为准，所以不比对内容。
            commit: async entries => {
                const { written } = await MemoryNodeDB.commitGuarded([{
                    snapshot: existing, check: 'exists', vector: entries[0].vector,
                    patch: { ...updates, id: existing.id, charId: existing.charId, embedded: true },
                }]);
                saved = written[0];
                if (!saved) throw new Error('该记忆已不存在');
            },
        },
    );
    return { node: saved!, reembedded: true };
}

/**
 * 归一化模型名，用于「是否同一个底层模型」的比对。
 *
 * 去掉计费档位前缀 `Pro/`（硅基流动的付费独占算力档，底层权重与免费版
 * 完全相同：`Pro/BAAI/bge-m3` 与 `BAAI/bge-m3` 是同一个 bge-m3）。
 *
 * 这样硅基 `Pro/BAAI/bge-m3` → 火山 `BAAI/bge-m3` 这类「同一开源模型、
 * 仅换服务商/档位」的切换不会触发无谓重建（向量空间一致）。
 */
function normalizeModelName(model: string): string {
    return model
        .replace(/^Pro\//i, '')   // 硅基付费档前缀
        .trim()
        .toLowerCase();
}

/**
 * 检测当前 embedding 模型是否与已有向量的模型一致。
 * 如果不一致，说明用户换了模型，需要重新向量化。
 *
 * 注意：只比对「模型本体」，`Pro/BAAI/bge-m3` 与 `BAAI/bge-m3` 视为同一个模型，
 * 跨服务商切换同一开源模型（如硅基 → 火山的 bge-m3）不会触发无谓重建。
 *
 * @returns 'match' | 'mismatch' | 'empty' (无已有向量)
 */
export async function checkModelConsistency(
    charId: string,
    currentModel: string,
): Promise<'match' | 'mismatch' | 'empty'> {
    const existing = await MemoryVectorDB.getAllByCharId(charId);
    if (existing.length === 0) return 'empty';

    // 取第一条有 model 字段的向量做比对（旧数据可能没有 model 字段）
    const sample = existing.find(v => v.model);
    if (!sample) return 'match'; // 旧数据无 model 字段，不触发重建，兼容过渡

    return normalizeModelName(sample.model!) === normalizeModelName(currentModel)
        ? 'match'
        : 'mismatch';
}

/**
 * 重新向量化：用新模型重新 embedding 所有已有记忆。
 * 保留 MemoryNode 不动，只替换 MemoryVector。
 */
export async function rebuildAllVectors(
    charId: string,
    embeddingConfig: EmbeddingConfig,
    remoteVectorConfig?: RemoteVectorConfig,
): Promise<{ rebuilt: number }> {
    const nodes = await MemoryNodeDB.getByCharId(charId);
    const embeddedNodes = nodes.filter(n => n.embedded);

    if (embeddedNodes.length === 0) return { rebuilt: 0 };

    console.log(`🔄 [VectorStore] 开始重建 ${embeddedNodes.length} 条向量（${embeddingConfig.model}）...`);

    // 批量 embedding
    const vectors = await getMemoryEmbeddings(embeddedNodes, embeddingConfig);

    // 一次替换：等 embedding 期间被删的不留孤儿向量，正文被改过的（编辑时已重算过新向量）不拿旧正文的向量盖回去。
    const { intactIds } = await MemoryNodeDB.commitGuarded(embeddedNodes.map((node, i) => ({
        snapshot: node,
        check: 'content',
        vector: { memoryId: node.id, charId, vector: vectors[i], dimensions: embeddingConfig.dimensions, model: embeddingConfig.model },
    })));

    // 同步到远程
    if (remoteVectorConfig?.enabled && remoteVectorConfig.initialized) {
        embeddedNodes.forEach((node, i) => {
            if (intactIds.has(node.id)) remoteUpsert(remoteVectorConfig, node.id, charId, vectors[i], node, embeddingConfig.dimensions, embeddingConfig.model).catch(() => {});
        });
    }

    console.log(`✅ [VectorStore] 重建完成：${intactIds.size} 条向量已更新为 ${embeddingConfig.model}`);
    return { rebuilt: intactIds.size };
}
