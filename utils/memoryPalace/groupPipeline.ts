/**
 * Group Memory Palace — 群记忆清理
 *
 * 旧版群记忆管线给每个成员各存了一份带 groupId / groupName 的记忆。
 * 删除群时，调用 deleteGroupMemoriesByGroupId 清理所有相关记忆。
 */
import type { MemoryNode, RemoteVectorConfig } from './types';
import { deleteMemoryNode } from './deleteMemoryNode';

function readRemoteVectorConfig(): RemoteVectorConfig | undefined {
    try {
        const raw = localStorage.getItem('os_remote_vector_config');
        if (!raw) return undefined;
        const config = JSON.parse(raw) as RemoteVectorConfig;
        return (config.enabled && config.initialized) ? config : undefined;
    } catch { return undefined; }
}

/**
 * 删除某个群的所有群记忆（成员各自存的副本一并清掉）
 *
 * 群被删除时调用：扫描全表，groupId 匹配的节点逐条走 deleteMemoryNode（向量、关联、事件盒引用一并清）。
 * 开了云端向量时，本机全部删完后再在后台一条一条删云端那一份：不同时发出几百个请求，也不让解散群聊等着云端。
 * 全表扫不快但删群是低频操作，可接受。
 */
export async function deleteGroupMemoriesByGroupId(groupId: string): Promise<{ deleted: number }> {
    if (!groupId) return { deleted: 0 };
    try {
        const all = await (async () => {
            // MemoryNodeDB 没有 getAll；走通用 db 表名直查
            const db = await (await import('../db')).openDB();
            return new Promise<MemoryNode[]>((resolve, reject) => {
                const tx = db.transaction('memory_nodes', 'readonly');
                const req = tx.objectStore('memory_nodes').getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => reject(req.error);
            });
        })();
        const targets = all.filter(n => n.groupId === groupId);
        if (targets.length === 0) return { deleted: 0 };
        const remoteVectorConfig = readRemoteVectorConfig();
        for (const node of targets) {
            try {
                // 群已删除、没人可问：日度档案里若有备份，保留原始快照、只断开关联
                await deleteMemoryNode(node.id, { archiveChoice: 'keep' });
            } catch (e: any) {
                console.warn(`🗑️ [GroupPalace] 删除节点 ${node.id} 失败: ${e.message}`);
            }
        }
        if (remoteVectorConfig) {
            void (async () => {
                const { deleteVector } = await import('./supabaseVector');
                for (const node of targets) await deleteVector(remoteVectorConfig, node.id).catch(() => false);
            })().catch(() => {});
        }
        console.log(`🗑️ [GroupPalace] 删除群 ${groupId} 的群记忆 ${targets.length} 条`);
        return { deleted: targets.length };
    } catch (e: any) {
        console.warn(`🗑️ [GroupPalace] 清理群记忆失败: ${e.message}`);
        return { deleted: 0 };
    }
}
