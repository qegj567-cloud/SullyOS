/**
 * Memory Palace — EventBox 创建/合并/管理
 *
 * EventBox 把"同一件事"的多条记忆绑在一起。
 * 创建源：
 *  ① extraction LLM 输出 relatedTo + eventName/eventTags 时（自动）
 *  ② 用户在 UI 里"+ 添加关联"（手动）
 *
 * 召回时一旦命中盒内任一活节点，整盒（summary + 所有活节点）作为 1 个名额输出。
 * 见 ./formatter.ts 的 expandAndFormat。
 *
 * 压缩逻辑独立在 ./eventBoxCompression.ts。
 */

import type { EventBox, MemoryDateRange, MemoryNode } from './types';
import { EVENT_BOX_LIVE_HARD_CAP } from './types';
import type { EventBoxHint } from './extraction';
import { EventBoxDB, MemoryNodeDB, runMemoryTransaction, txRequest } from './db';
import { notifyMemoryNodesChanged } from './nodeChanges';
import { computeBoxArchivedDateRange, isValidMemoryDateRange, normalizeMemoryDateRange } from './memoryDate';

// ─── ID 生成 ───────────────────────────────────────────

function generateBoxId(): string {
    return `eb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// ─── 内部 helpers ──────────────────────────────────────

function newEventBox(charId: string, name: string, tags: string[]): EventBox {
    const now = Date.now();
    return {
        id: generateBoxId(),
        charId,
        name: name || '未命名事件',
        tags: tags.slice(0, 20),
        summaryNodeId: null,
        liveMemoryIds: [],
        archivedMemoryIds: [],
        compressionCount: 0,
        createdAt: now,
        updatedAt: now,
        lastCompressedAt: null,
    };
}

/**
 * 把一组 memoryId 加入 box。会更新对应 MemoryNode.eventBoxId 并保存。
 * 已在 box 内（live 或 archived）的 ID 自动跳过。
 * 返回真实新增的 memoryId 列表。
 */
async function addMemoriesToBox(box: EventBox, memoryIds: string[]): Promise<string[]> {
    const inBox = new Set([...box.liveMemoryIds, ...box.archivedMemoryIds]);
    if (box.summaryNodeId) inBox.add(box.summaryNodeId);

    const newIds = memoryIds.filter(id => !inBox.has(id));
    if (newIds.length === 0) return [];

    for (const id of newIds) {
        const node = await MemoryNodeDB.getById(id);
        if (!node) continue;
        // 跳过已被其他 box 占用的（理论上调用方应已处理跨 box）
        if (node.eventBoxId && node.eventBoxId !== box.id) continue;
        node.eventBoxId = box.id;
        // 加入活池前确保不是 archived/summary 状态
        if (!node.isBoxSummary && !node.archived) {
            box.liveMemoryIds.push(id);
        } else if (node.archived) {
            box.archivedMemoryIds.push(id);
        }
        // summary 节点不加任何池（summaryNodeId 单独管理）
        await MemoryNodeDB.save(node);
    }

    box.updatedAt = Date.now();
    await EventBoxDB.save(box);
    return newIds;
}

// loadNode 必须显式传：事务里调用要传事务内的读法，默认另开事务的话会让调用方的事务提前提交。
async function resolveBoxSummaryRangeFromDB(
    box: EventBox,
    summaryNode: MemoryNode,
    loadNode: (id: string) => Promise<MemoryNode | undefined>,
): Promise<MemoryDateRange | null> {
    if (summaryNode.summaryDateRange === null) return null;
    if (isValidMemoryDateRange(summaryNode.summaryDateRange)) {
        return normalizeMemoryDateRange(summaryNode.summaryDateRange);
    }
    if (!box.archivedMemoryIds?.length) return null;
    const loaded = await Promise.all(box.archivedMemoryIds.map(id => loadNode(id)));
    const map = new Map<string, MemoryNode>();
    for (const node of loaded) {
        if (node) map.set(node.id, node);
    }
    return computeBoxArchivedDateRange(box, id => map.get(id));
}

/**
 * 合并多个 box → 一个主 box。
 * 主 box 选取：compressionCount 多者优先，同则 createdAt 早者。
 * 其他 box 的 summaryNode（如有）会被降级为主 box 的活节点（去掉 isBoxSummary 标记），
 * 并保留其原始归档成员的事件日期区间（缺源时记 null），避免召回时误用整理当天日期。
 * 返回主 box。
 */
async function mergeBoxes(boxes: EventBox[]): Promise<EventBox> {
    if (boxes.length === 0) throw new Error('mergeBoxes: empty input');
    if (boxes.length === 1) return boxes[0];

    const sorted = [...boxes].sort((a, b) => {
        if (b.compressionCount !== a.compressionCount) return b.compressionCount - a.compressionCount;
        return a.createdAt - b.createdAt;
    });
    const primary = sorted[0];
    const others = sorted.slice(1);

    // 合并副盒的 archivedMemoryIds 之前，先固化主盒旧摘要原本覆盖的事件日期区间，
    // 避免主摘要在尚未重新整合前被副盒的归档日期拉宽。
    if (primary.summaryNodeId) {
        const primarySum = await MemoryNodeDB.getById(primary.summaryNodeId);
        if (primarySum && primarySum.summaryDateRange === undefined) {
            primarySum.summaryDateRange = await resolveBoxSummaryRangeFromDB(primary, primarySum, MemoryNodeDB.getById);
            await MemoryNodeDB.save(primarySum);
        }
    }

    for (const other of others) {
        // 1. summary 节点：降级为主 box 的活节点，同时保留副盒原本的真实事件日期区间
        if (other.summaryNodeId) {
            const sumNode = await MemoryNodeDB.getById(other.summaryNodeId);
            if (sumNode) {
                const summaryRange = await resolveBoxSummaryRangeFromDB(other, sumNode, MemoryNodeDB.getById);
                sumNode.isBoxSummary = false;
                sumNode.archived = false;
                sumNode.eventBoxId = primary.id;
                sumNode.summaryDateRange = summaryRange;
                await MemoryNodeDB.save(sumNode);
                if (!primary.liveMemoryIds.includes(sumNode.id)) {
                    primary.liveMemoryIds.push(sumNode.id);
                }
            }
        }
        // 2. archived 节点
        for (const aId of other.archivedMemoryIds) {
            const n = await MemoryNodeDB.getById(aId);
            if (n) {
                n.eventBoxId = primary.id;
                await MemoryNodeDB.save(n);
            }
            if (!primary.archivedMemoryIds.includes(aId)) {
                primary.archivedMemoryIds.push(aId);
            }
        }
        // 3. live 节点
        for (const lId of other.liveMemoryIds) {
            const n = await MemoryNodeDB.getById(lId);
            if (n) {
                n.eventBoxId = primary.id;
                await MemoryNodeDB.save(n);
            }
            if (!primary.liveMemoryIds.includes(lId)) {
                primary.liveMemoryIds.push(lId);
            }
        }
        // 4. 删除 secondary
        await EventBoxDB.delete(other.id);
        console.log(`🔀 [EventBox] 合并 ${other.id} → ${primary.id}`);
    }

    // 主 box 保留原 name/tags（不被合并方覆盖；下次 compression 时 LLM 可重命名）
    primary.updatedAt = Date.now();
    await EventBoxDB.save(primary);
    return primary;
}

// ─── 公共 API ──────────────────────────────────────────

/**
 * 把一批 (newMemory, existingMemory) 关联整理成 EventBox。
 *
 * 处理规则（按 newMemoryId 分组逐个处理）：
 *  - 收集 newMemory 自身和所有 existingMemory 当前所属的 box（去重）
 *  - 0 个 box → 用 hint 创建新 box，把 newMemory + 所有 existing 都加进去
 *  - 1 个 box → 加入该 box（缺的成员补齐）
 *  - 2+ 个 box → 合并为 1 个，再加齐成员
 *
 * @returns 被触达（创建/加入/合并）的 box ID 集合（用于后续压缩判断）
 */
export async function bindMemoriesIntoEventBox(
    charId: string,
    links: { newMemoryId: string; existingMemoryId: string }[],
    hints: EventBoxHint[],
): Promise<Set<string>> {
    const touched = new Set<string>();
    if (links.length === 0) return touched;

    // 按 newMemoryId 分组
    const grouped = new Map<string, string[]>();
    for (const { newMemoryId, existingMemoryId } of links) {
        const arr = grouped.get(newMemoryId) || [];
        if (!arr.includes(existingMemoryId)) arr.push(existingMemoryId);
        grouped.set(newMemoryId, arr);
    }

    // 索引 hints
    const hintByNew = new Map<string, EventBoxHint>();
    for (const h of hints) hintByNew.set(h.newMemoryId, h);

    for (const [newId, existingIds] of grouped) {
        const newNode = await MemoryNodeDB.getById(newId);
        if (!newNode) continue;

        // 收集所有相关 box ID（含 newNode 自己的）
        const boxIds = new Set<string>();
        if (newNode.eventBoxId) boxIds.add(newNode.eventBoxId);
        const existingNodes: MemoryNode[] = [];
        for (const eId of existingIds) {
            const n = await MemoryNodeDB.getById(eId);
            if (n) {
                existingNodes.push(n);
                if (n.eventBoxId) boxIds.add(n.eventBoxId);
            }
        }

        // 加载候选 box，区分"可写（未封盒且未满活节点硬上限）"和"已封盒/满员"
        // 活节点硬上限：LLM 压缩连续失败会让盒子无限膨胀到 40+ 条，后果是再也压不动
        //（token 爆、LLM 卡、UI 冻）。到硬上限就当成封盒处理，后续记忆开新盒。
        const openBoxes: EventBox[] = [];
        const sealedBoxes: EventBox[] = [];
        const overflowBoxes: EventBox[] = [];
        for (const id of boxIds) {
            const b = await EventBoxDB.getById(id);
            if (!b) continue;
            if (b.sealed) sealedBoxes.push(b);
            else if (b.liveMemoryIds.length >= EVENT_BOX_LIVE_HARD_CAP) overflowBoxes.push(b);
            else openBoxes.push(b);
        }

        let target: EventBox;
        if (openBoxes.length === 0) {
            // 全部相关 box 都已封盒/满员（或本来就没盒）→ 新建一个盒
            // predecessorBoxId 优先取 sealed，其次 overflow（两者都算"前任"）
            const hint = hintByNew.get(newId);
            const prevPool = [...sealedBoxes, ...overflowBoxes];
            const predecessor = prevPool.length > 0
                ? prevPool.sort((a, b) => (b.lastCompressedAt || b.updatedAt) - (a.lastCompressedAt || a.updatedAt))[0]
                : null;
            target = newEventBox(
                charId,
                hint?.eventName || (predecessor?.name || ''),
                hint?.eventTags || (predecessor?.tags || []),
            );
            if (predecessor) {
                target.predecessorBoxId = predecessor.id;
                const reason = predecessor.sealed ? '已封盒' : `活节点达硬上限 ${EVENT_BOX_LIVE_HARD_CAP}`;
                console.log(`📦 [EventBox] 前任 ${predecessor.id} ${reason}，${target.id} 作为延续新建`);
            }
            await EventBoxDB.save(target);
            console.log(`📦 [EventBox] 新建 ${target.id} "${target.name}"（${existingNodes.length + 1} 条初始成员）`);
        } else if (openBoxes.length === 1) {
            target = openBoxes[0];
        } else {
            target = await mergeBoxes(openBoxes);
        }

        // 把 newNode + existing 全部加入（existing 里已在 sealed box 的那些跳过）
        const allIds = [newId, ...existingNodes
            .filter(n => !n.eventBoxId || !sealedBoxes.some(b => b.id === n.eventBoxId))
            .map(n => n.id)];
        await addMemoriesToBox(target, allIds);
        touched.add(target.id);
    }

    return touched;
}

/**
 * 用户手动把两条记忆绑成同一个 EventBox（替代旧的 causal MemoryLink 创建）。
 * 一条已在 box → 加入；两条都没 box → 建新盒；两条在不同 box → 合并。
 */
export async function manuallyBindMemories(
    charId: string,
    idA: string,
    idB: string,
    name?: string,
    tags?: string[],
): Promise<EventBox | null> {
    const touched = await bindMemoriesIntoEventBox(
        charId,
        [{ newMemoryId: idA, existingMemoryId: idB }],
        name ? [{ newMemoryId: idA, eventName: name, eventTags: tags || [] }] : [],
    );
    const [boxId] = touched;
    if (!boxId) return null;
    return (await EventBoxDB.getById(boxId)) || null;
}

/**
 * 把一条记忆从某 EventBox 中移出（恢复为独立记忆）。
 * 用于 UI 的"解除关联"或"复活归档项"场景。
 */
export async function removeMemoryFromBox(memoryId: string): Promise<void> {
    let detached = null as DetachedFromBox | null;
    await runMemoryTransaction(['memory_nodes', 'event_boxes'], async tx => {
        const node = await txRequest<MemoryNode | undefined>(tx.objectStore('memory_nodes').get(memoryId));
        if (!node) return;
        detached = await detachFromEventBoxInTx(tx, node);
        if (detached) tx.objectStore('memory_nodes').put(detached.node);
    });
    if (!detached) return;
    const { node, summary } = detached;
    MemoryNodeDB.syncRemoteMetadataMany(summary ? [node, summary] : [node]);
    notifyMemoryNodesChanged(node.charId);
}

export interface DetachedFromBox {
    /** 摘出后的节点副本（还没写回，由调用方决定写回或直接删掉） */
    node: MemoryNode;
    /** 为保住原事件日期而改写过的盒摘要节点，已在事务里写回；提交后需同步远端元数据 */
    summary: MemoryNode | null;
}

/**
 * 在调用方的读写事务里把节点从所属事件盒摘出（事务需含 memory_nodes 和 event_boxes）。
 * 会改写盒子（空了就删盒）和必要时的盒摘要节点；节点本身只返回摘出后的副本、不写回，
 * 这样「解除关联」和「删除记忆」共用同一套摘出规则。节点不在任何盒里时返回 null。
 */
export async function detachFromEventBoxInTx(tx: IDBTransaction, node: MemoryNode): Promise<DetachedFromBox | null> {
    if (!node.eventBoxId) return null;
    const nodes = tx.objectStore('memory_nodes');
    const boxes = tx.objectStore('event_boxes');
    const loadNode = (id: string) => txRequest<MemoryNode | undefined>(nodes.get(id));
    const box = await txRequest<EventBox | undefined>(boxes.get(node.eventBoxId));
    if (!box) return { node: { ...node, eventBoxId: null }, summary: null };

    const memoryId = node.id;
    const next: MemoryNode = { ...node };
    let summary: MemoryNode | null = null;
    if (box.summaryNodeId === memoryId || node.isBoxSummary) {
        next.summaryDateRange = await resolveBoxSummaryRangeFromDB(box, node, loadNode);
    } else if (box.summaryNodeId && box.archivedMemoryIds.includes(memoryId)) {
        // 归档成员离盒前先固化摘要原本覆盖的事件日期，免得摘要日期随成员减少而漂移
        const sumNode = await loadNode(box.summaryNodeId);
        if (sumNode && sumNode.summaryDateRange === undefined) {
            summary = { ...sumNode, summaryDateRange: await resolveBoxSummaryRangeFromDB(box, sumNode, loadNode) };
            nodes.put(summary);
        }
    }
    box.liveMemoryIds = box.liveMemoryIds.filter(id => id !== memoryId);
    box.archivedMemoryIds = box.archivedMemoryIds.filter(id => id !== memoryId);
    box.updatedAt = Date.now();
    if (box.summaryNodeId === memoryId) box.summaryNodeId = null;
    next.eventBoxId = null;
    next.archived = false;
    next.isBoxSummary = false;

    // 空盒清理
    const empty = box.liveMemoryIds.length === 0
        && box.archivedMemoryIds.length === 0
        && !box.summaryNodeId;
    if (empty) boxes.delete(box.id);
    else boxes.put(box);
    return { node: next, summary };
}

/**
 * 一键把某 box 的**所有活节点**移出，变成独立记忆（archived/summary 不动）。
 * 应急出口：LLM 压缩连续失败导致活节点堆到几十条时，用户可以一键清空活池，
 * 让那些记忆回到"地上"各自独立参与召回。
 *
 * 不删记忆本身。summary / archived 保持不动（它们已经是这段事件的历史印记）。
 * 如果清完后盒里啥也没剩（summary 也没有），会把空盒删掉。
 *
 * @returns 被移出的 memoryId 列表
 */
export async function unbindAllLiveMemories(boxId: string): Promise<string[]> {
    const box = await EventBoxDB.getById(boxId);
    if (!box) return [];
    const liveIds = box.liveMemoryIds.slice();
    if (liveIds.length === 0) return [];

    for (const id of liveIds) {
        const node = await MemoryNodeDB.getById(id);
        if (node) {
            node.eventBoxId = null;
            // archived 标记保持不动——活节点理应未归档，但保守处理
            await MemoryNodeDB.save(node);
        }
    }

    box.liveMemoryIds = [];
    box.updatedAt = Date.now();

    // 空盒清理：summary 也没有 && archived 为空 → 删除
    const empty = !box.summaryNodeId && box.archivedMemoryIds.length === 0;
    if (empty) {
        await EventBoxDB.delete(box.id);
        console.log(`🧹 [EventBox] ${box.id} 活池清空后整盒为空，已删除`);
    } else {
        await EventBoxDB.save(box);
        console.log(`🧹 [EventBox] ${box.id} 清空活池：移出 ${liveIds.length} 条活节点`);
    }

    return liveIds;
}

/**
 * 复活一条 archived 记忆（重新参与召回）。
 * 不会自动重压缩，下次 4 条阈值时会再次触发。
 */
export async function reviveArchivedMemory(memoryId: string): Promise<void> {
    const node = await MemoryNodeDB.getById(memoryId);
    if (!node || !node.archived) return;
    node.archived = false;
    await MemoryNodeDB.save(node);
    if (node.eventBoxId) {
        const box = await EventBoxDB.getById(node.eventBoxId);
        if (box) {
            // 复活不会立即重做摘要；先把摘要原本覆盖的事件日期区间固化下来，避免日期范围悄悄缩窄。
            if (box.summaryNodeId && box.archivedMemoryIds.includes(memoryId)) {
                const sumNode = await MemoryNodeDB.getById(box.summaryNodeId);
                if (sumNode && sumNode.summaryDateRange === undefined) {
                    sumNode.summaryDateRange = await resolveBoxSummaryRangeFromDB(box, sumNode, MemoryNodeDB.getById);
                    await MemoryNodeDB.save(sumNode);
                }
            }
            box.archivedMemoryIds = box.archivedMemoryIds.filter(id => id !== memoryId);
            if (!box.liveMemoryIds.includes(memoryId)) {
                box.liveMemoryIds.push(memoryId);
            }
            box.updatedAt = Date.now();
            await EventBoxDB.save(box);
        }
    }
}
