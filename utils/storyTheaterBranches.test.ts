import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { StoryMemoryReceipt, StoryTheaterArchive, StoryTheaterEntry } from '../types';
import { DB, openDB } from './db';
import { EventBoxDB, MemoryNodeDB, MemoryVectorDB } from './memoryPalace/db';
import type { MemoryNode } from './memoryPalace/types';
import { createStoryTheaterDraft, storyTheaterThreadId } from './storyTheater';
import { saveStoryTheaterPreservingArchives } from './storyTheaterArchive';
import { forkStoryBranch, getStoryBranchFamily } from './storyTheaterBranches';
import { deleteStoryTheaterData } from './storyTheaterDeletion';
import { remapIndependentUser } from '../test/fixtures/remapIndependentUser';
import { currentStoryAnchor } from './storyChronology';
import { readLegacyFullData } from '../test/fixtures/legacyBackupWriter';
import { assembleV2Backup, encodeVectorsForBackup, writeV2Backup } from '../test/fixtures/legacyBackupWriter';
import { storyWorldFacts } from './storyWorld';
import { storyReceipt, storySummaryBoxes, withStoryReceipt } from './storySummaryBoxes';

async function seed(legacy = false) {
    const entry = createStoryTheaterDraft();
    const threadId = storyTheaterThreadId(entry.id);
    const ids: number[] = [];
    for (let i = 0; i < 7; i++) {
        ids.push(await DB.saveMessage({ role: i % 2 ? 'assistant' : 'user', type: 'text',
            charId: threadId, content: String(i + 1), metadata: { source: 'story_theater', theaterId: entry.id,
                ...(i < 6 ? { theaterArchived: true, theaterArchiveStrategy: i < 2 ? 'summary' : 'vector' } : {}),
                ...(i === 1 ? { theaterStoryDate: '上元节', theaterWorld: [{ topic: 'items', key: '玉佩', value: '由阿云保管' }] } : {}),
                ...(i === 5 ? { theaterWorld: [{ topic: 'items', key: '玉佩', value: '未来已丢失' }] } : {}),
            },
        }));
    }
    const boxId = entry.id + '-box';
    const memories: MemoryNode[] = ['shared', 'future'].map((kind, index) => ({
        id: entry.id + kind, charId: threadId, room: 'living_room', content: kind, importance: 5, tags: [],
        mood: 'neutral', embedded: true, createdAt: 100, lastAccessedAt: 100, accessCount: 0,
        eventBoxId: boxId, archived: index === 0,
    }));
    const vectors = memories.map(node => ({
        charId: threadId, memoryId: node.id, dimensions: 2, vector: new Float32Array([1, 2]), model: 'test',
    }));
    for (const [index, node] of memories.entries()) {
        await MemoryNodeDB.save(node);
        await MemoryVectorDB.save(vectors[index]);
    }
    await EventBoxDB.save({ id: boxId, charId: threadId, name: '全局盒', tags: [],
        summaryNodeId: null, liveMemoryIds: [memories[1].id], archivedMemoryIds: [memories[0].id],
        compressionCount: 0, createdAt: 1, updatedAt: 1, lastCompressedAt: null });
    const archive = (start: number, strategy: StoryTheaterArchive['strategy']): StoryTheaterArchive => ({
        id: entry.id + '-archive-' + start, strategy, fromMessageId: ids[start], toMessageId: ids[start + 1],
        messageCount: 2, createdAt: 2,
        ...(strategy === 'summary' ? { summary: '已知前情' }
            : !legacy ? { memoryNodeIds: [memories[start / 2 - 1].id] } : {}),
    });
    entry.archives = [archive(0, 'summary'), archive(2, 'vector'), archive(4, 'vector')];
    await DB.saveStoryTheater(entry);
    return { entry, ids, memories };
}
const floors = (entry: StoryTheaterEntry) => DB.getMessagesByCharId(storyTheaterThreadId(entry.id), true);

describe('fictional story branches', () => {
    it('forks a historical floor with only complete prefix summaries and vectors; a partial box remains original text', async () => {
        const { entry, ids } = await seed();
        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '梦境' });
        const rows = await floors(fork);
        expect(fork.branch).toMatchObject({ parentId: entry.id, rootId: entry.id, forkFloor: 5, storyDate: '上元节' });
        expect(rows.map(row => row.content)).toEqual(['1', '2', '3', '4', '5']);
        expect(rows.every(row => row.metadata.theaterId === fork.id && row.metadata.theaterInheritedFloor)).toBe(true);
        expect(rows.at(-1)?.metadata.theaterArchived).toBeUndefined();
        expect(fork.archives.map(item => [item.fromMessageId, item.toMessageId])).toEqual([[rows[0].id, rows[1].id], [rows[2].id, rows[3].id]]);
        const nodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(fork.id));
        expect(nodes).toHaveLength(1);
        expect(nodes[0]).toMatchObject({ content: 'shared', archived: false, eventBoxId: null });
        expect(fork.archives[1].memoryNodeIds).toEqual([nodes[0].id]);
        expect((await MemoryVectorDB.getByMemoryId(nodes[0].id))?.charId).toBe(storyTheaterThreadId(fork.id));
        await deleteStoryTheaterData(entry);
        expect((await floors(fork)).length).toBe(5);
        expect((await MemoryNodeDB.getById(nodes[0].id))?.content).toBe('shared');
    });

    it('deletes only the selected branch and keeps its parent, same-name sibling and child', async () => {
        const { entry, ids } = await seed();
        const target = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '梦境' });
        const sibling = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[1], name: '梦境' });
        const child = await forkStoryBranch({ entryId: target.id, afterMessageId: (await floors(target))[3].id, name: '梦醒' });
        const survivors = [entry, sibling, child];
        const previous = await Promise.all(survivors.map(floors));

        await deleteStoryTheaterData(target);

        expect(await floors(target)).toEqual([]);
        expect(await MemoryNodeDB.getByCharId(storyTheaterThreadId(target.id))).toEqual([]);
        expect(getStoryBranchFamily(child, await DB.getStoryTheaters()).map(item => item.id).sort())
            .toEqual(survivors.map(item => item.id).sort());
        expect(await Promise.all(survivors.map(floors))).toEqual(previous);
        expect(await MemoryNodeDB.getByCharId(storyTheaterThreadId(child.id))).toHaveLength(1);
    });

    it('keeps legacy vector boxes at the tip; restores original floors at an earlier fork with uncertain provenance', async () => {
        const { entry, ids } = await seed(true);
        const tip = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '续篇', storyDate: '前世' });
        const early = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: '过去' });
        expect(tip.branch?.storyDate).toBe('前世');
        expect(tip.archives).toHaveLength(3);
        const tipNodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(tip.id));
        const [box] = await EventBoxDB.getByCharId(storyTheaterThreadId(tip.id));
        expect(tipNodes).toHaveLength(2);
        expect(tipNodes.every(node => node.eventBoxId === box.id)).toBe(true);
        expect(early.archives).toHaveLength(1);
        expect((await floors(early)).filter(row => !row.metadata.theaterArchived).map(row => row.content)).toEqual(['3','4']);
        expect(await MemoryNodeDB.getByCharId(storyTheaterThreadId(early.id))).toEqual([]);
        const grandchild = await forkStoryBranch({ entryId: early.id, afterMessageId: null, name: '另一场梦' });
        expect(getStoryBranchFamily(grandchild, await DB.getStoryTheaters()).map(item => item.id).sort())
            .toEqual([entry, tip, early, grandchild].map(item => item.id).sort());
        expect(grandchild.archives).toEqual([]);
        expect(await floors(grandchild)).toEqual([]);
    });

    it('shares an ancestor date exactly at its fork, before a later fork or new floor, and at a zero-floor origin', async () => {
        const { entry, ids } = await seed();
        const parent = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[1], name: '第一次', storyDate: '第三年' });
        const endpoint = await DB.saveMessage({ charId: storyTheaterThreadId(parent.id), role: 'assistant', type: 'text',
            content: '离城。', metadata: { source: 'story_theater', theaterId: parent.id } });
        const later = await forkStoryBranch({ entryId: parent.id, afterMessageId: endpoint, name: '第二次', storyDate: '第十年' });
        const rows = await floors(later);
        expect(currentStoryAnchor(later, rows.slice(0, 2))).toBe('第三年');
        expect(currentStoryAnchor(later, rows)).toBe('第十年');
        expect(rows[1].metadata.theaterStoryDate).toBe('上元节');
        const boundary = await forkStoryBranch({ entryId: later.id, afterMessageId: rows[1].id, name: '分叉当天' });
        expect(boundary.branch?.storyDate).toBe('第三年');
        const fromBeginning = await forkStoryBranch({ entryId: entry.id, afterMessageId: null, name: '轮回', storyDate: '洪荒' });
        const unchanged = await forkStoryBranch({ entryId: fromBeginning.id, afterMessageId: null, name: '还没落笔' });
        expect(unchanged.branch?.storyDate).toBe('洪荒');
        const floor = await DB.saveMessage({ charId: storyTheaterThreadId(fromBeginning.id), role: 'assistant', type: 'text',
            content: '天开了。', metadata: { source: 'story_theater', theaterId: fromBeginning.id } });
        const after = await forkStoryBranch({ entryId: fromBeginning.id, afterMessageId: floor, name: '重生', storyDate: '十万年后' });
        expect(currentStoryAnchor(after, [])).toBe('洪荒');
    });

    it('refuses real-time stories, wrong-thread floors and mode changes; rolls back the entire snapshot on write failure', async () => {
        const { entry, ids } = await seed();
        const real = { ...createStoryTheaterDraft(), writesToCharacterMemory: true };
        await DB.saveStoryTheater(real);
        await expect(forkStoryBranch({ entryId: real.id, afterMessageId: null, name: 'X' })).rejects.toThrow('虚构剧情');
        await expect(forkStoryBranch({ entryId: entry.id, afterMessageId: -1, name: 'X' })).rejects.toThrow('分叉点');
        const beforeStories = (await DB.getStoryTheaters()).length;
        const db = await openDB();
        const countMessages = async () => new Promise<number>(resolve => {
            const count = db.transaction('messages').objectStore('messages').count();
            count.onsuccess = () => resolve(count.result);
        });
        const before = await countMessages();
        const orig = IDBObjectStore.prototype.add;
        const fail = vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (this: IDBObjectStore, ...args) {
            if (this.name === 'story_theaters') throw new Error('simulated quota failure');
            return orig.apply(this, args);
        });
        try {
            await expect(forkStoryBranch({ entryId: entry.id, afterMessageId: ids.at(-1)!, name: '失败' })).rejects.toThrow('quota');
        } finally { fail.mockRestore(); }
        expect(await countMessages()).toBe(before);
        expect((await DB.getStoryTheaters()).length).toBe(beforeStories);
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: null, name: '空白' });
        await expect(saveStoryTheaterPreservingArchives({ ...child, writesToCharacterMemory: true })).rejects.toThrow('分支');
        await expect(saveStoryTheaterPreservingArchives({ ...entry, writesToCharacterMemory: true })).rejects.toThrow('分支');
    });

    it('migrates branch lineage, message ranges and new vector node IDs together into an independent user', async () => {
        const { entry, ids } = await seed();
        const child = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[3], name: 'if 线' });
        const nodes = await MemoryNodeDB.getByCharId(storyTheaterThreadId(child.id));
        child.characterIds = ['actor'];
        child.carryCharacterMemory = true;
        child.characterContextLimits = { actor: 0 };
        child.initialWorld = [{ topic: 'items', key: nodes[0].id, value: '同名道具', fixed: true }];
        const note = { ...nodes[0], id: 'note', charId: 'actor', storyOrigin: { theaterId: child.id, archiveId: child.archives[0].id,
            title: '作品', branch: 'if 线', kind: 'summary' as const } };
        const tables = { characters: [{ id: 'actor' }], story_theaters: [entry, child], messages: await floors(child), memory_nodes: [...nodes, note] };
        const migrated = remapIndependentUser(tables, {}, {}, new Map()).tables;
        const copy = migrated.story_theaters[1];
        const newActor = migrated.characters[0].id;
        expect(newActor).not.toBe('actor');
        expect(copy).toMatchObject({ carryCharacterMemory: true, writesToCharacterMemory: false,
            characterIds: [newActor], characterContextLimits: { [newActor]: 0 } });
        expect(copy.characterContextLimits).not.toHaveProperty('actor');
        expect(copy.id).not.toBe(child.id);
        expect(copy.initialWorld).toEqual(child.initialWorld);
        expect(migrated.memory_nodes.at(-1).storyOrigin).toEqual({ ...note.storyOrigin, theaterId: copy.id });
        expect(migrated.story_theaters[0].id).not.toBe(entry.id);
        expect(copy.branch).toEqual({ ...child.branch, rootId: migrated.story_theaters[0].id, parentId: migrated.story_theaters[0].id });
        expect(migrated.memory_nodes[0].charId).toBe(storyTheaterThreadId(copy.id));
        expect(migrated.messages[0].charId).toBe(storyTheaterThreadId(copy.id));
        expect(migrated.messages[0].metadata.theaterId).toBe(copy.id);
        expect(copy.archives[1].toMessageId).toBe(migrated.messages.at(-1).id);
        expect(copy.archives[1].memoryNodeIds).toEqual([migrated.memory_nodes[0].id]);
        expect(migrated.memory_nodes[0].id).not.toBe(nodes[0].id);
    });

    it('restores a saved family, private vector, inherited floor dates and unconfirmed edits from a real ZIP', async () => {
        const { entry, ids } = await seed();
        const note: StoryMemoryReceipt = { creationNote: true, date: '2026-12-27', convertedAt: 27, destination: 'palace', memoryIds: ['note'], skipped: 0 };
        entry.archives[0].reviewItems = [{ id: 'scene', content: '相识', storyDate: '除夕', memoryConversions: { actor: note } }];
        await DB.saveStoryTheater(entry);
        await saveStoryTheaterPreservingArchives({ ...entry, carryCharacterMemory: true, characterContextLimits: { actor: 0 } });
        const fork = await forkStoryBranch({ entryId: entry.id, afterMessageId: ids[4], name: '梦回', storyDate: '除夕' });
        const [inherited] = storySummaryBoxes(fork.archives);
        expect(storyReceipt(inherited, 'actor', 'creationNote')).toEqual(note);
        expect(storyReceipt(inherited, 'actor', 'memory')).toBeUndefined();
        const past: StoryMemoryReceipt = { asRealPast: true, date: '2018-02-15', convertedAt: 28, destination: 'neural', memoryIds: ['fragment'], skipped: 0 };
        fork.archives[0] = withStoryReceipt(fork.archives[0], 'scene', 'actor', 'memory', past);
        expect(fork).toMatchObject({ carryCharacterMemory: true, writesToCharacterMemory: false, characterContextLimits: { actor: 0 } });
        await saveStoryTheaterPreservingArchives({ ...entry, carryCharacterMemory: false });
        const rows = await floors(fork);
        const last = rows.at(-1)!;
        await DB.updateMessageMetadata(last.id, previous => ({ ...previous, theaterWorldManual: [{ topic: 'relations', key: '甲→乙', value: '结盟' }] }));
        fork.archiveReviewEnabled = true;
        fork.storyMemory = { record: ['plot', 'items'], recall: ['items'], depth: 'rich', directory: false };
        fork.initialWorld = [{ topic: 'status', key: '阿云', value: '驿使', fixed: true }];
        fork.pendingArchiveReview = { id: '待确认', revision: 3, strategy: 'summary', items: [
            { id: '草稿', content: '她认出了那枚玉佩', storyDate: '初雪' },
        ], fromMessageId: last.id, toMessageId: last.id, messageCount: 1, sourceDigest: 'persisted-digest' };
        await DB.saveStoryTheater(fork);
        const zip = new JSZip();
        const exported = {
            ...await readLegacyFullData(), memoryNodes: await DB.getRawStoreData('memory_nodes'),
            eventBoxes: await DB.getRawStoreData('event_boxes'),
        };
        const vectors = encodeVectorsForBackup(await DB.getRawStoreData('memory_vectors'));
        const manifest = await writeV2Backup(zip as any, exported, { mode: 'full', vectors });
        const saved = await zip.generateAsync({ type: 'uint8array' });
        await deleteStoryTheaterData(entry);
        await deleteStoryTheaterData(fork);
        const archive = await JSZip.loadAsync(saved);
        const restored = await assembleV2Backup(archive as any, manifest);
        await DB.importFullData(restored as any);
        const family = getStoryBranchFamily(fork, await DB.getStoryTheaters());
        expect(family.map(item => item.id)).toEqual([entry.id, fork.id]);
        expect(family[0].carryCharacterMemory).toBe(false);
        expect(family[1]).toMatchObject({ carryCharacterMemory: true, writesToCharacterMemory: false, characterContextLimits: { actor: 0 } });
        expect(family[1].pendingArchiveReview).toEqual(fork.pendingArchiveReview);
        expect(family[1].storyMemory).toEqual(fork.storyMemory);
        const [restoredBox] = storySummaryBoxes(family[1].archives);
        expect(storyReceipt(restoredBox, 'actor', 'memory')).toEqual(past);
        expect(storyReceipt(restoredBox, 'actor', 'creationNote')).toEqual(note);
        const [originalBox] = storySummaryBoxes(family[0].archives);
        expect(storyReceipt(originalBox, 'actor', 'memory')).toBeUndefined();
        expect(originalBox.memoryConversions?.actor).toEqual(note);
        expect(storyWorldFacts(family[1], await floors(fork))).toEqual([
            { topic: 'status', key: '阿云', value: '驿使', fixed: true },
            { topic: 'items', key: '玉佩', value: '由阿云保管' }, { topic: 'relations', key: '甲→乙', value: '结盟' },
        ]);
        expect((await floors(fork))[1].metadata.theaterStoryDate).toBe('上元节');
        expect(family[1].branch?.storyDate).toBe('除夕');
        const restoredId = family[1].archives[1].memoryNodeIds![0];
        expect((await MemoryNodeDB.getById(restoredId))?.charId).toBe(storyTheaterThreadId(fork.id));
        expect(Array.from((await MemoryVectorDB.getByMemoryId(restoredId))!.vector)).toEqual([1, 2]);
    });
});
