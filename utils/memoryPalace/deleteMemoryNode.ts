/**
 * Memory Palace — 删除一条记忆的公共入口
 *
 * 本机部分在同一个读写事务里完成：节点、它的向量、两端任一端是它的关联边、
 * 事件盒里的引用（必要时连带固化盒摘要日期、清掉空盒）、角色日度档案里指向它的备份。
 * 任何一步失败整笔回滚，库里什么都不变。
 *
 * 云端向量的删除是网络请求，放进事务会让事务提前提交，所以在本机提交成功后再发，
 * 不等结果、失败也不影响本机结果。
 */

import type { CharacterProfile } from '../../types';
import { MemoryNodeDB, runMemoryTransaction, txRequest } from './db';
import { bm25Index } from './bm25Index';
import { detachFromEventBoxInTx } from './eventBox';
import {
    applyLinkedArchiveDeletion,
    LINKED_ARCHIVE_DELETED,
    type LinkedArchiveDeletionChoice,
    type LinkedArchiveDeletionDetail,
} from './linkedArchiveDeletion';
import { notifyMemoryNodesChanged } from './nodeChanges';
import type { MemoryNode, RemoteVectorConfig } from './types';

export interface DeleteMemoryNodeOptions {
    /**
     * 角色日度档案里有这条记忆的备份时怎么处理：'delete' 连备份一起删，'keep' 断开关联、保留原始快照。
     * 有备份却没给选择时整笔回滚并抛错，避免替用户做决定。
     */
    archiveChoice?: LinkedArchiveDeletionChoice;
    /** 已启用并初始化时，本机删除提交后再顺带删云端向量（不等结果） */
    remoteVectorConfig?: RemoteVectorConfig;
}

/** deleteMemoryNodeInTx 要用到的表，调用方开事务时带上 */
export const MEMORY_NODE_DELETE_STORES = ['memory_nodes', 'memory_vectors', 'memory_links', 'event_boxes'];

/**
 * 在调用方的事务里删掉一条记忆：节点、向量、两端的关联边、事件盒里的引用。
 * 返回因此改动过的盒摘要节点（没有则为 null），提交后由调用方同步云端。
 */
export async function deleteMemoryNodeInTx(tx: IDBTransaction, node: MemoryNode): Promise<MemoryNode | null> {
    const summary = (await detachFromEventBoxInTx(tx, node))?.summary ?? null;

    const links = tx.objectStore('memory_links');
    const [asSource, asTarget] = await Promise.all([
        txRequest(links.index('sourceId').getAllKeys(IDBKeyRange.only(node.id))),
        txRequest(links.index('targetId').getAllKeys(IDBKeyRange.only(node.id))),
    ]);
    for (const key of new Set([...asSource, ...asTarget])) links.delete(key);

    tx.objectStore('memory_vectors').delete(node.id);
    tx.objectStore('memory_nodes').delete(node.id);
    return summary;
}

/**
 * 彻底删除一条记忆。返回删掉的节点；节点本来就不存在时返回 null、什么都不做。
 */
export async function deleteMemoryNode(
    nodeId: string,
    options: DeleteMemoryNodeOptions = {},
): Promise<MemoryNode | null> {
    const { archiveChoice, remoteVectorConfig } = options;
    let deleted = null as MemoryNode | null;
    let summary = null as MemoryNode | null;
    let archiveChanged = false;

    await runMemoryTransaction(
        [...MEMORY_NODE_DELETE_STORES, 'characters'],
        async tx => {
            const node = await txRequest<MemoryNode | undefined>(tx.objectStore('memory_nodes').get(nodeId));
            if (!node) return;

            const characters = tx.objectStore('characters');
            const character = await txRequest<CharacterProfile | undefined>(characters.get(node.charId));
            if (character?.memories?.some(memory => memory.palaceMemoryId === nodeId)) {
                if (!archiveChoice) throw new Error('此记忆刚刚新增了日度档案关联，请重新删除并选择是否同步删除');
                characters.put({ ...character, memories: applyLinkedArchiveDeletion(character.memories, nodeId, archiveChoice) });
                archiveChanged = true;
            }

            summary = await deleteMemoryNodeInTx(tx, node);
            deleted = node;
        },
    );
    if (!deleted) return null;

    bm25Index.onNodeDeleted(nodeId);
    if (summary) MemoryNodeDB.syncRemoteMetadataMany([summary]);
    if (archiveChanged && archiveChoice && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent<LinkedArchiveDeletionDetail>(LINKED_ARCHIVE_DELETED, {
            detail: { charId: deleted.charId, nodeId, choice: archiveChoice },
        }));
    }
    notifyMemoryNodesChanged(deleted.charId);
    if (remoteVectorConfig?.enabled && remoteVectorConfig.initialized) {
        import('./supabaseVector')
            .then(({ deleteVector }) => deleteVector(remoteVectorConfig, nodeId))
            .catch(() => {});
    }
    return deleted;
}
