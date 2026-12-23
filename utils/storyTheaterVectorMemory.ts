import type { EmbeddingConfig, MemoryNode, RemoteVectorConfig } from './memoryPalace/types';
import type { StoryArchiveReviewItem, StoryTheaterArchive } from '../types';
import { MemoryNodeDB } from './memoryPalace/db';
import { deleteMemoryNode } from './memoryPalace/deleteMemoryNode';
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
    if (!node) throw new Error('这条剧情记忆已经不存在了');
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
