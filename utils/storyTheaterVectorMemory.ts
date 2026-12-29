import type { EmbeddingConfig, EventBox, MemoryNode, RemoteVectorConfig } from './memoryPalace/types';
import type { StoryArchiveReviewItem, StoryTheaterArchive } from '../types';
import { MemoryNodeDB, txRequest } from './memoryPalace/db';
import { deleteMemoryNode, deleteMemoryNodeInTx } from './memoryPalace/deleteMemoryNode';
import { updateStoredMemoryNode } from './memoryPalace/vectorStore';
import { deleteVector as deleteRemoteVector } from './memoryPalace/supabaseVector';
import { storyTheaterThreadId } from './storyTheater';
import { bm25Index } from './memoryPalace/bm25Index';
import { notifyMemoryNodesChanged } from './memoryPalace/nodeChanges';

const storyDateHeading = '剧情时间：';

/** This is called only after the archive transaction has committed. */
export function notifyStoryVectorsSaved(threadId: string, nodes: MemoryNode[]): void {
    try {
        bm25Index.onNodesSaved(nodes);
        notifyMemoryNodesChanged(threadId);
    } catch (error) {
        console.warn('[StoryTheater] 独立向量已保存，本地索引刷新失败', error);
    }
}

export interface RemovedStoryVectors {
    removedIds: string[];
    /** 盒摘要作废后重新参与召回的其他批次条目 */
    revived: MemoryNode[];
}

/**
 * 在归档事务里删掉一批条目。有的条目已被压进事件盒的整合回忆，那份回忆含有这批旧内容，
 * 一并删除，盒里属于其他批次的条目恢复为单独召回，盒子重新开放，之后再按常规整合。
 */
export async function removeStoryVectorsInTx(tx: IDBTransaction, threadId: string, nodeIds: string[]): Promise<RemovedStoryVectors> {
    const nodes = tx.objectStore('memory_nodes'), boxes = tx.objectStore('event_boxes');
    const removedIds: string[] = [], revived: MemoryNode[] = [];
    const staleBoxes = new Set<string>();
    const load = async (id: string) => {
        const node = await txRequest<MemoryNode | undefined>(nodes.get(id));
        return node?.charId === threadId ? node : undefined;
    };
    const remove = async (id: string) => {
        const node = await load(id);
        if (!node) return;
        if (node.archived && node.eventBoxId) staleBoxes.add(node.eventBoxId);
        await deleteMemoryNodeInTx(tx, node);
        removedIds.push(id);
    };
    for (const id of nodeIds) await remove(id);
    for (const boxId of staleBoxes) {
        const stale = await txRequest<EventBox | undefined>(boxes.get(boxId));
        if (!stale) continue;
        if (stale.summaryNodeId) await remove(stale.summaryNodeId);
        // 合并进来的盒子，原来的整合回忆降级成了普通条目，只剩日期范围能认出来；它的来源条目都在这个盒里
        for (const id of stale.liveMemoryIds) {
            if ((await load(id))?.summaryDateRange !== undefined) await remove(id);
        }
        const box = await txRequest<EventBox | undefined>(boxes.get(boxId));
        if (!box) continue;
        for (const id of box.archivedMemoryIds) {
            const node = await load(id);
            if (!node) continue;
            const next = { ...node, archived: false };
            nodes.put(next);
            revived.push(next);
        }
        boxes.put({ ...box, liveMemoryIds: [...box.archivedMemoryIds, ...box.liveMemoryIds], archivedMemoryIds: [], sealed: false });
    }
    return { removedIds, revived };
}

/** 归档事务提交之后调用：更新本机索引，再删云端向量。都不影响已提交的结果。 */
export function notifyStoryVectorsRemoved(threadId: string, { removedIds, revived }: RemovedStoryVectors, remote?: RemoteVectorConfig): void {
    if (!removedIds.length) return;
    for (const id of removedIds) bm25Index.onNodeDeleted(id);
    MemoryNodeDB.syncRemoteMetadataMany(revived);
    notifyMemoryNodesChanged(threadId);
    if (!remote?.enabled || !remote.initialized) return;
    void Promise.all(removedIds.map(id => deleteRemoteVector(remote, id))).then(results => {
        const failed = results.filter(ok => !ok).length;
        if (failed) console.warn(`[StoryTheater] 云端有 ${failed} 条旧向量未删除，本机已删除`);
    });
}

/** Keep the editable date in the indexed text so recall and the timeline always read the same event. */
export function storyVectorReviewContent(item: StoryArchiveReviewItem): string {
    return item.storyDate ? storyDateHeading + item.storyDate.replace(/[\r\n]+/g, ' ') + '\n' + item.content : item.content;
}

/** The caller supplies only nodes from the selected branch. Missing/deleted nodes are omitted. */
export function storyVectorTimelineItems(archive: StoryTheaterArchive, nodes: ReadonlyMap<string, MemoryNode>): StoryArchiveReviewItem[] {
    if (archive.strategy !== 'vector') return [];
    const result: StoryArchiveReviewItem[] = [];
    for (const id of archive.memoryNodeIds || []) {
        const node = nodes.get(id);
        if (!node) continue;
        const split = node.content.startsWith(storyDateHeading) ? node.content.indexOf('\n') : -1;
        result.push(split < 0 ? { id, storyDate: '', content: node.content } : {
            id, storyDate: node.content.slice(storyDateHeading.length, split).trim(), content: node.content.slice(split + 1),
        });
    }
    return result;
}

function assertStoryPartition(entryId: string, node: MemoryNode | undefined): MemoryNode {
    if (!node) throw new Error('该剧情记忆已不存在');
    if (node.charId !== storyTheaterThreadId(entryId)) {
        throw new Error('已阻止跨剧情分区操作');
    }
    return node;
}

export async function listStoryVectorMemories(entryId: string): Promise<MemoryNode[]> {
    const partitionId = storyTheaterThreadId(entryId);
    const nodes = await MemoryNodeDB.getByCharId(partitionId);
    return nodes
        .filter(node => node.charId === partitionId)
        .sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateStoryVectorMemory(
    entryId: string,
    nodeId: string,
    content: string,
    embeddingConfig?: EmbeddingConfig,
    remoteVectorConfig?: RemoteVectorConfig,
): Promise<MemoryNode> {
    assertStoryPartition(entryId, await MemoryNodeDB.getById(nodeId));
    const result = await updateStoredMemoryNode(
        nodeId,
        { content: content.trim() },
        embeddingConfig,
        remoteVectorConfig,
    );
    return assertStoryPartition(entryId, result.node);
}

export async function deleteStoryVectorMemory(
    entryId: string,
    nodeId: string,
    remoteVectorConfig?: RemoteVectorConfig,
): Promise<{ remoteDeleted: boolean | null }> {
    assertStoryPartition(entryId, await MemoryNodeDB.getById(nodeId));
    // 云端向量这里要等结果回报给界面，所以不交给 deleteMemoryNode 代发
    await deleteMemoryNode(nodeId);

    if (!remoteVectorConfig?.enabled || !remoteVectorConfig.initialized) {
        return { remoteDeleted: null };
    }
    return { remoteDeleted: await deleteRemoteVector(remoteVectorConfig, nodeId) };
}
