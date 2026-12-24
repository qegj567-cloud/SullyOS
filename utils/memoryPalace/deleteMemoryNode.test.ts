// @vitest-environment jsdom
import { settleTurns } from '../testSettle';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../db';
import type { CharacterProfile, MemoryFragment } from '../../types';
import { EventBoxDB, MemoryLinkDB, MemoryNodeDB, MemoryVectorDB, runMemoryTransaction } from './db';
import { deleteMemoryNode } from './deleteMemoryNode';
import { LINKED_ARCHIVE_DELETED } from './linkedArchiveDeletion';
import type { EventBox, MemoryLink, MemoryNode } from './types';

afterEach(() => { vi.restoreAllMocks(); });

const day = (d: number) => new Date(2026, 11, d, 12).getTime();

function makeNode(id: string, charId: string, extra: Partial<MemoryNode> = {}): MemoryNode {
    return {
        id, charId, content: `${id} 的内容`, room: 'living_room', tags: [], importance: 5, mood: '',
        embedded: true, createdAt: day(5), lastAccessedAt: 1, accessCount: 0, ...extra,
    };
}

/**
 * 场景：target 是某事件盒的归档成员，盒摘要还没固化日期区间；
 * target 有向量、两条关联边（一进一出），角色日度档案里有一条指向它的备份。
 */
async function seed(prefix: string) {
    const charId = `${prefix}-char`;
    const ids = {
        target: `${prefix}-target`, sibling: `${prefix}-sibling`, summary: `${prefix}-summary`,
        other: `${prefix}-other`, box: `${prefix}-box`,
    };
    const box: EventBox = {
        id: ids.box, charId, name: '雨夜还伞', tags: [], summaryNodeId: ids.summary,
        liveMemoryIds: [], archivedMemoryIds: [ids.target, ids.sibling], compressionCount: 1,
        createdAt: 1, updatedAt: 1, lastCompressedAt: 1,
    };
    const nodes = [
        makeNode(ids.target, charId, { eventBoxId: ids.box, archived: true, createdAt: day(7) }),
        makeNode(ids.sibling, charId, { eventBoxId: ids.box, archived: true, createdAt: day(9) }),
        makeNode(ids.summary, charId, { eventBoxId: ids.box, isBoxSummary: true, createdAt: day(10) }),
        makeNode(ids.other, charId),
    ];
    const links: MemoryLink[] = [
        { id: `${prefix}-out`, sourceId: ids.target, targetId: ids.other, type: 'temporal', strength: 0.5 },
        { id: `${prefix}-in`, sourceId: ids.other, targetId: ids.target, type: 'person', strength: 0.5 },
        { id: `${prefix}-unrelated`, sourceId: ids.sibling, targetId: ids.other, type: 'causal', strength: 0.5 },
    ];
    const memories: MemoryFragment[] = [
        { id: 'linked', date: '2026-12-07', summary: '最初的快照', mood: 'palace', palaceMemoryId: ids.target },
        { id: 'unrelated', date: '2026-12-07', summary: '其他记忆', palaceMemoryId: ids.other },
    ];
    await DB.saveCharacter({ id: charId, name: '小明', memories } as CharacterProfile);
    await MemoryNodeDB.saveMany(nodes);
    for (const node of nodes) {
        await MemoryVectorDB.save({ memoryId: node.id, charId, vector: [1, 0], dimensions: 2, model: 'test' });
    }
    await MemoryLinkDB.saveMany(links);
    await EventBoxDB.save(box);
    return { charId, ids, box, nodes, links, memories };
}

/** 五类数据的当前快照，用于比对「什么都没变」 */
async function snapshot(seeded: Awaited<ReturnType<typeof seed>>) {
    const { charId, ids, nodes, links } = seeded;
    return {
        nodes: await Promise.all(nodes.map(node => MemoryNodeDB.getById(node.id))),
        vector: await MemoryVectorDB.getByMemoryId(ids.target),
        links: await Promise.all(links.map(link => MemoryLinkDB.getByNodeId(link.sourceId))),
        box: await EventBoxDB.getById(ids.box),
        memories: (await DB.getCharacter(charId))?.memories,
    };
}

describe('deleteMemoryNode', () => {
    it('removes the node, its vector, its links, its event box reference and the linked archive together', async () => {
        const seeded = await seed('full');
        const { charId, ids, memories } = seeded;
        const event = vi.fn();
        window.addEventListener(LINKED_ARCHIVE_DELETED, event);
        try {
            const deleted = await deleteMemoryNode(ids.target, { archiveChoice: 'delete' });
            expect(deleted?.id).toBe(ids.target);
        } finally { window.removeEventListener(LINKED_ARCHIVE_DELETED, event); }

        expect(await MemoryNodeDB.getById(ids.target)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(ids.target)).toBeUndefined();
        expect(await MemoryVectorDB.getByMemoryId(ids.other)).toBeDefined();
        expect((await MemoryLinkDB.getByNodeId(ids.target))).toEqual([]);
        expect((await MemoryLinkDB.getByNodeId(ids.other)).map(link => link.id)).toEqual(['full-unrelated']);

        const box = (await EventBoxDB.getById(ids.box))!;
        expect(box.archivedMemoryIds).toEqual([ids.sibling]);
        expect(box.summaryNodeId).toBe(ids.summary);
        // 摘要在成员离盒前固化了原本覆盖的事件日期（7 日到 9 日），不随成员减少漂移
        expect((await MemoryNodeDB.getById(ids.summary))!.summaryDateRange).toEqual({ start: day(7), end: day(9) });

        expect((await DB.getCharacter(charId))?.memories).toEqual(memories.slice(1));
        expect(event).toHaveBeenCalledTimes(1);
    });

    it('keeps the archive snapshot and only unlinks it when asked to keep', async () => {
        const { charId, ids } = await seed('keep');
        await deleteMemoryNode(ids.target, { archiveChoice: 'keep' });
        const saved = (await DB.getCharacter(charId))!.memories!;
        expect(saved[0]).toEqual({ id: 'linked', date: '2026-12-07', summary: '最初的快照', mood: 'palace' });
        expect(await MemoryNodeDB.getById(ids.target)).toBeUndefined();
    });

    it('deletes the box when the last member leaves', async () => {
        const charId = 'lonely-char';
        await MemoryNodeDB.save(makeNode('lonely', charId, { eventBoxId: 'lonely-box' }));
        await EventBoxDB.save({
            id: 'lonely-box', charId, name: '只有一条', tags: [], summaryNodeId: null,
            liveMemoryIds: ['lonely'], archivedMemoryIds: [], compressionCount: 0,
            createdAt: 1, updatedAt: 1, lastCompressedAt: null,
        });
        await deleteMemoryNode('lonely');
        expect(await EventBoxDB.getById('lonely-box')).toBeUndefined();
    });

    it('returns null and touches nothing when the node does not exist', async () => {
        expect(await deleteMemoryNode('missing-node')).toBeNull();
    });

    it('leaves every store untouched when a linked archive appears without a choice', async () => {
        const seeded = await seed('no-choice');
        const before = await snapshot(seeded);
        await expect(deleteMemoryNode(seeded.ids.target)).rejects.toThrow('重新删除');
        expect(await snapshot(seeded)).toEqual(before);
    });

    it('rolls back box, link and archive changes if a later write fails', async () => {
        const seeded = await seed('mid-fail');
        const before = await snapshot(seeded);
        const originalDelete = IDBObjectStore.prototype.delete;
        vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
            if (this.name === 'memory_vectors') throw new Error('模拟向量删除失败');
            return originalDelete.call(this, key);
        });
        await expect(deleteMemoryNode(seeded.ids.target, { archiveChoice: 'delete' })).rejects.toThrow('模拟向量删除失败');
        vi.restoreAllMocks();
        expect(await snapshot(seeded)).toEqual(before);
    });
});

describe('runMemoryTransaction', () => {
    it('rejects when the body waits on something outside the transaction', async () => {
        await expect(runMemoryTransaction(['memory_nodes'], async tx => {
            tx.objectStore('memory_nodes').put(makeNode('split-first', 'split-char'));
            await settleTurns(10);
        })).rejects.toThrow('未在同一次操作中完成');
    });

    it('aborts when the body throws synchronously', async () => {
        await expect(runMemoryTransaction(['memory_nodes'], ((tx: IDBTransaction) => {
            tx.objectStore('memory_nodes').put(makeNode('sync-throw', 'split-char'));
            throw new Error('同步出错');
        }) as never)).rejects.toThrow('同步出错');
        expect(await MemoryNodeDB.getById('sync-throw')).toBeFalsy();
    });
});
